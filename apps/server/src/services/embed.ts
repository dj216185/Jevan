import type { FeatureExtractionPipelineType } from "@huggingface/transformers";
import {
  CIRCUIT_FAILURE_THRESHOLD,
  CIRCUIT_RESET_MS,
  E5_DIM,
  E5_MODEL_ID,
  E5_QUERY_PREFIX,
  EMBED_CACHE_SIZE,
  QWEN_NATIVE_DIM,
  QWEN_TARGET_DIM,
  VECTOR_DENSE,
  VECTOR_DENSE_WEB,
  normaliseQuery,
  qwenQueryPrompt,
} from "@jevan/shared";
import type { EmbeddingPath, HealthResponse } from "@jevan/shared";
import { env } from "../env.js";
import { CircuitBreaker } from "../lib/circuit.js";
import { LRU } from "../lib/lru.js";
import { now } from "../lib/timings.js";
import { log } from "../logger.js";
import {
  HostedEmbedError,
  getHostedProvider,
  type HostedEmbedProvider,
} from "./embedProviders.js";

/**
 * Query embedding, with the whole fallback ladder in one place:
 *
 *   LRU cache → hosted Qwen3-Embedding-4B (MRL-truncated) → local ONNX e5-small
 *
 * Two invisible constraints govern this file, and both fail *silently* — worse
 * neighbours, no error, no stack trace:
 *
 *  1. MRL truncation parity. `gita_hybrid` was ingested by truncating the 2560-d
 *     Qwen vectors to the first QWEN_TARGET_DIM dims and L2-renormalising. Query
 *     vectors must be produced the identical way or every cosine is measured in
 *     a different space. That is why the width is a constant in @jevan/shared
 *     rather than a number typed twice.
 *  2. Prompt asymmetry. Qwen3-Embedding expects an instruction prefix on
 *     queries and none on documents; e5 expects "query: " / "passage: ". Both
 *     models happily embed the wrong form and just return a worse vector.
 *
 * The two arms write to *different named vectors* in Qdrant (`dense` vs
 * `dense_web`), so a fallback vector is never compared against Qwen vectors —
 * `vectorName` travels with the result for exactly that reason.
 */

export interface EmbedResult {
  vector: number[];
  dim: number;
  path: EmbeddingPath;
  vectorName: typeof VECTOR_DENSE | typeof VECTOR_DENSE_WEB;
  ms: number;
}

/**
 * What the cache stores. The serving `path` is deliberately NOT stored: a cache
 * hit reports path "cache" so the debug panel tells the truth about latency,
 * while `dim`/`vectorName` are preserved from the entry because they determine
 * which Qdrant vector the search must target.
 */
interface CachedEmbedding {
  vector: number[];
  dim: number;
  vectorName: EmbedResult["vectorName"];
}

type Extractor = FeatureExtractionPipelineType;

const elog = log.child({ mod: "embed" });

const cache = new LRU<string, CachedEmbedding>(EMBED_CACHE_SIZE);

/**
 * Guards the hosted arm only. Once open, requests skip straight to ONNX for
 * CIRCUIT_RESET_MS instead of each paying the full EMBED_TIMEOUT_MS budget
 * before failing — the difference between a degraded app and an unusable one.
 */
const breaker = new CircuitBreaker({
  name: "embed-hosted",
  threshold: CIRCUIT_FAILURE_THRESHOLD,
  resetMs: CIRCUIT_RESET_MS,
});

let lastError: string | null = null;
let onnxWarm = false;
let extractorPromise: Promise<Extractor> | null = null;

/**
 * True once a fallback (384-d e5) vector has been cached. The LRU has no TTL, so
 * without this a query embedded during a hosted outage would keep being served
 * from the weaker arm for the rest of the process lifetime even after the hosted
 * provider recovers. One clear on recovery costs a few re-embeds and restores
 * full recall.
 */
let fallbackCached = false;

/** Short, cheap, non-user text for boot warming. Never cached. */
const WARM_TEXT = "dharma";

/** A one-shot warning when the configured MRL width diverges from ingestion. */
let warnedDimDrift = false;
/** A one-shot warning when the hosted model stops returning Qwen's native width. */
let warnedNativeDrift = false;

function hostedPath(name: HostedEmbedProvider["name"]): EmbeddingPath {
  return name === "together" ? "qwen3-together" : "qwen3-deepinfra";
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === "string" ? err : JSON.stringify(err);
}

/**
 * Abort state is mutable and changes *between* our checks, so it must be re-read
 * every time. Reading it through a function also stops the compiler from
 * narrowing `signal.aborted` to `false` for the rest of the block after the
 * first check — a narrowing that would be wrong here for exactly that reason.
 */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal !== undefined && signal.aborted;
}

/** The value to throw when the caller's signal has already fired. */
function abortErrorFor(signal: AbortSignal | undefined): unknown {
  const reason: unknown = signal?.reason;
  if (reason !== undefined && reason !== null) return reason;
  const err = new Error("Embedding aborted by caller");
  err.name = "AbortError";
  return err;
}

/**
 * MRL truncation + L2 renormalisation, written out longhand.
 *
 * Matryoshka Representation Learning means the *leading* slice of a Qwen3
 * embedding is itself a valid embedding — but only after renormalising, because
 * dropping 1536 dimensions shortens the vector and cosine similarity against
 * unit-length stored vectors would otherwise be scaled by an arbitrary factor
 * that varies per query. Ingestion did exactly this; so do we.
 */
function truncateAndRenormalise(raw: number[]): number[] {
  const target = env.EMBED_TARGET_DIM;

  if (target !== QWEN_TARGET_DIM && !warnedDimDrift) {
    warnedDimDrift = true;
    elog.warn("EMBED_TARGET_DIM diverges from the ingestion-time MRL width", {
      configured: target,
      ingested: QWEN_TARGET_DIM,
      consequence: "cosine scores are measured in a different space; recall will drop silently",
    });
  }
  if (raw.length !== QWEN_NATIVE_DIM && !warnedNativeDrift) {
    warnedNativeDrift = true;
    elog.warn("hosted embedding width is not Qwen3-Embedding-4B's native width", {
      got: raw.length,
      expected: QWEN_NATIVE_DIM,
      model: env.EMBED_MODEL,
    });
  }
  if (raw.length < target) {
    throw new Error(
      `hosted embedding has ${raw.length} dims, fewer than the ${target}-dim MRL target`,
    );
  }

  const slice = raw.slice(0, target);
  let sumSq = 0;
  for (const v of slice) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  // A zero or non-finite norm means the provider handed us a degenerate vector;
  // dividing would produce NaNs that Qdrant answers with an empty result set.
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error(`hosted embedding has a degenerate L2 norm (${norm})`);
  }
  return slice.map((v) => v / norm);
}

/**
 * One hosted attempt, bounded by EMBED_TIMEOUT_MS.
 *
 * The timeout controller and the caller's signal are linked rather than raced
 * with Promise.race, so the underlying fetch is actually cancelled instead of
 * being left running in the background holding a socket. `timedOut` lets the
 * caller tell "the provider was too slow" (fall back) from "the user navigated
 * away" (abandon the request entirely).
 */
async function hostedEmbed(
  provider: HostedEmbedProvider,
  query: string,
  signal: AbortSignal | undefined,
): Promise<{ vector: number[]; timedOut: boolean }> {
  const ac = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort(new Error(`hosted embed exceeded ${env.EMBED_TIMEOUT_MS}ms`));
  }, env.EMBED_TIMEOUT_MS);

  const onCallerAbort = () => {
    ac.abort(signal === undefined ? undefined : signal.reason);
  };
  if (signal !== undefined) {
    if (signal.aborted) onCallerAbort();
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }

  try {
    // Qwen3-Embedding is instruction-tuned on the QUERY side only. Documents in
    // `gita_hybrid` were embedded bare, so adding the prefix here is what makes
    // the two sides comparable — and omitting it costs recall with no error.
    const raw = await provider.embed(qwenQueryPrompt(query), ac.signal);
    return { vector: truncateAndRenormalise(raw), timedOut };
  } finally {
    clearTimeout(timer);
    if (signal !== undefined) signal.removeEventListener("abort", onCallerAbort);
  }
}

/**
 * Loads the local ONNX pipeline at most once per process.
 *
 * @huggingface/transformers pulls in onnxruntime-node's native binding the
 * moment it is imported, so the import is dynamic: a deployment whose hosted
 * provider is healthy and which does not warm ONNX never pays that cost at all.
 */
function loadExtractor(): Promise<Extractor> {
  const existing = extractorPromise;
  if (existing !== null) return existing;

  const started = (async (): Promise<Extractor> => {
    const t0 = now();
    const { pipeline, env: hfEnv } = await import("@huggingface/transformers");
    hfEnv.cacheDir = env.ONNX_CACHE_DIR;
    // Models come from the hub and are then cached on disk; allowing local
    // models would silently prefer a stale ./models directory if one existed.
    hfEnv.allowLocalModels = false;
    const extractor = await pipeline("feature-extraction", E5_MODEL_ID, { dtype: "q8" });
    onnxWarm = true;
    elog.info("onnx extractor loaded", {
      model: E5_MODEL_ID,
      dtype: "q8",
      cacheDir: env.ONNX_CACHE_DIR,
      ms: Math.round(now() - t0),
    });
    return extractor;
  })();

  const guarded: Promise<Extractor> = started.catch((err: unknown) => {
    // A failed first load (no network, HF outage, unwritable cache dir) must not
    // poison the process forever — drop the memo so a later request can retry.
    if (extractorPromise === guarded) extractorPromise = null;
    throw err;
  });

  extractorPromise = guarded;
  return guarded;
}

async function onnxEmbed(query: string, signal: AbortSignal | undefined): Promise<number[]> {
  const extractor = await loadExtractor();
  // ONNX inference is a synchronous native call and cannot be interrupted, so
  // abort is honoured at the boundaries around it rather than during it.
  if (isAborted(signal)) throw abortErrorFor(signal);

  // e5's query/passage asymmetry is load-bearing: the model was trained with
  // these literal prefixes and drops noticeable recall without them.
  const out = await extractor(E5_QUERY_PREFIX + query, { pooling: "mean", normalize: true });
  const vector = Array.from(out.data as Float32Array);

  if (vector.length !== E5_DIM) {
    // Not fatal — Qdrant will reject a wrong-width vector loudly — but worth
    // saying out loud because it means the pinned model changed under us.
    elog.warn("onnx embedding width does not match the ingested dense_web width", {
      got: vector.length,
      expected: E5_DIM,
    });
  }
  // `normalize: true` already returns unit-length vectors, and unlike the Qwen
  // arm nothing is truncated, so there is no renormalisation to do here.
  return vector;
}

/**
 * Embed a query for retrieval.
 *
 * Never rejects because of provider trouble: the ONNX arm is the floor. It only
 * rejects when the caller aborts, or when even the fallback cannot load — at
 * which point the request genuinely cannot be served.
 */
export async function embedQuery(query: string, signal?: AbortSignal): Promise<EmbedResult> {
  const t0 = now();
  const key = normaliseQuery(query);

  const cached = cache.get(key);
  if (cached !== undefined) {
    const ms = now() - t0;
    elog.info("embed served", { path: "cache", dim: cached.dim, vector: cached.vectorName, ms });
    return {
      vector: cached.vector,
      dim: cached.dim,
      path: "cache",
      vectorName: cached.vectorName,
      ms,
    };
  }

  if (isAborted(signal)) throw abortErrorFor(signal);

  const provider = getHostedProvider();
  if (provider.configured && !breaker.isOpen) {
    try {
      const { vector } = await hostedEmbed(provider, query, signal);
      breaker.recordSuccess();
      lastError = null;

      if (fallbackCached) {
        // The hosted arm is healthy again; evict the weaker vectors cached while
        // it was not. See `fallbackCached`.
        cache.clear();
        fallbackCached = false;
        elog.info("hosted embed recovered; cleared fallback-arm embedding cache");
      }

      const result: EmbedResult = {
        vector,
        dim: vector.length,
        path: hostedPath(provider.name),
        vectorName: VECTOR_DENSE,
        ms: now() - t0,
      };
      cache.set(key, { vector, dim: result.dim, vectorName: VECTOR_DENSE });
      elog.info("embed served", {
        path: result.path,
        dim: result.dim,
        vector: VECTOR_DENSE,
        ms: result.ms,
      });
      return result;
    } catch (err) {
      // The caller giving up is not a provider failure: it must not count
      // towards the breaker, and there is nobody left to serve a fallback to.
      if (isAborted(signal)) throw err;

      breaker.recordFailure(err);
      lastError = describe(err);
      elog.warn("hosted embed failed; falling back to onnx", {
        provider: provider.name,
        kind: err instanceof HostedEmbedError ? err.kind : "internal",
        status: err instanceof HostedEmbedError ? err.status : 0,
        transient: err instanceof HostedEmbedError ? err.transient : false,
        circuitOpen: breaker.isOpen,
        error: lastError,
      });
    }
  } else if (!provider.configured) {
    elog.debug("hosted embedder unconfigured; using onnx fallback", {
      provider: provider.name,
    });
  } else {
    elog.debug("hosted embed circuit open; using onnx fallback", {
      provider: provider.name,
      consecutiveFailures: breaker.consecutiveFailures,
    });
  }

  const vector = await onnxEmbed(query, signal);
  const result: EmbedResult = {
    vector,
    dim: vector.length,
    path: "onnx-e5-small",
    vectorName: VECTOR_DENSE_WEB,
    ms: now() - t0,
  };
  cache.set(key, { vector, dim: result.dim, vectorName: VECTOR_DENSE_WEB });
  fallbackCached = true;
  elog.info("embed served", {
    path: result.path,
    dim: result.dim,
    vector: VECTOR_DENSE_WEB,
    ms: result.ms,
  });
  return result;
}

/**
 * Pay both cold starts at boot instead of making the first real user wait for
 * them: a TLS handshake + model load on the hosted side, and a ~40MB download
 * plus session initialisation on the ONNX side.
 *
 * Always resolves. A boot that cannot warm anything is still a boot worth
 * serving — /api/health reports the degradation.
 */
export async function warmEmbedders(): Promise<void> {
  const tasks: Promise<void>[] = [];
  const provider = getHostedProvider();

  if (provider.configured) {
    tasks.push(
      (async () => {
        const t0 = now();
        try {
          await hostedEmbed(provider, WARM_TEXT, undefined);
          breaker.recordSuccess();
          lastError = null;
          elog.info("hosted embedder warm", {
            provider: provider.name,
            model: env.EMBED_MODEL,
            ms: Math.round(now() - t0),
          });
        } catch (err) {
          // A bad key or a down provider should already be reflected in the
          // breaker before the first request arrives, not discovered by a user.
          breaker.recordFailure(err);
          lastError = describe(err);
          elog.warn("hosted embedder failed to warm", {
            provider: provider.name,
            error: lastError,
          });
        }
      })(),
    );
  } else {
    elog.warn("hosted embedder unconfigured; all retrieval will use the onnx fallback arm", {
      provider: provider.name,
      hint: `set ${provider.name === "together" ? "TOGETHER_API_KEY" : "DEEPINFRA_API_KEY"}`,
    });
  }

  if (env.EMBED_WARM_ONNX) {
    tasks.push(
      (async () => {
        try {
          // A throwaway inference, not just a load: the first forward pass
          // allocates the session's arenas and is far slower than the rest.
          await onnxEmbed(WARM_TEXT, undefined);
          elog.info("onnx fallback warm", { model: E5_MODEL_ID });
        } catch (err) {
          elog.warn("onnx fallback failed to warm", { error: describe(err) });
        }
      })(),
    );
  }

  await Promise.allSettled(tasks);
}

/** The path a request would take right now, ignoring per-query cache hits. */
function activePath(): EmbeddingPath {
  const provider = getHostedProvider();
  if (provider.configured && !breaker.isOpen) return hostedPath(provider.name);
  return "onnx-e5-small";
}

export function embedHealth(): HealthResponse["embedding"] {
  const provider = getHostedProvider();
  const path = activePath();
  return {
    activePath: path,
    // The selected provider is reported even when it has no key, so health says
    // *which* provider is misconfigured rather than just that one is.
    hostedProvider: provider.name,
    hostedConfigured: provider.configured,
    circuitOpen: breaker.isOpen,
    consecutiveFailures: breaker.consecutiveFailures,
    onnxWarm,
    // The width requests will actually produce right now — reporting the Qwen
    // MRL target while every request is being served 384-d e5 vectors would hide
    // exactly the degradation this field exists to reveal.
    // The CONFIGURED MRL truncation target, not the width of whichever arm last
    // served a request. The whole point of surfacing this is to let an operator
    // verify parity with how the collection was ingested — reporting the ONNX
    // fallback's 384 here would hide exactly the mismatch we want to expose.
    targetDim: env.EMBED_TARGET_DIM,
    cacheSize: cache.size,
    lastError: lastError ?? breaker.lastError,
  };
}
