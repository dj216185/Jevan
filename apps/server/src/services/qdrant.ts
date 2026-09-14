import {
  CHAPTER_COUNT,
  CORPUS_POINT_ESTIMATE,
  FINAL_LIMIT,
  PREFETCH_DENSE_LIMIT,
  PREFETCH_SPARSE_LIMIT,
  QDRANT_BM25_MODEL,
  THEMATIC_GROUP_LIMIT,
  THEMATIC_GROUP_SIZE,
  VECTOR_DENSE,
  VECTOR_DENSE_WEB,
  VECTOR_SPARSE,
  compareRefs,
  normaliseChapter,
  normaliseTurn,
  normaliseVerse,
  probePayloadShape,
  type ChapterSummary,
  type HealthResponse,
  type PayloadProbe,
  type RawPayload,
  type RetrievalDebugHit,
  type SparseArmMode,
  type TurnHit,
  type Verse,
  type VerseHit,
} from "@jevan/shared";
import { QdrantClient } from "@qdrant/js-client-rest";
import { env } from "../env.js";
import { log } from "../logger.js";
import type { EmbedResult } from "./embed.js";

/** The library is unreachable. The UI shows this message verbatim. */
export class QdrantUnreachableError extends Error {
  constructor(cause?: unknown) {
    super("Jeewan cannot reach the library right now.");
    this.name = "QdrantUnreachableError";
    if (cause !== undefined) this.cause = cause;
  }
}

const COLLECTION = env.QDRANT_COLLECTION;

const client = new QdrantClient({
  url: env.QDRANT_URL,
  ...(env.QDRANT_API_KEY !== null ? { apiKey: env.QDRANT_API_KEY } : {}),
});

/**
 * Every search runs with exact: true.
 *
 * The corpus is ~910 points. Brute force gives 100% recall in well under a
 * millisecond, so approximate search would trade correctness for nothing.
 * Do not "optimise" this into HNSW tuning.
 */
const EXACT = { exact: true } as const;

let reachable = false;
let pointCount: number | null = null;
let denseVectors: string[] = [];
let sparseVectors: string[] = [];
let armMode: SparseArmMode = "unavailable";
let payloadProbe: PayloadProbe | null = null;
let lastError: string | null = null;

export function sparseArmMode(): SparseArmMode {
  return armMode;
}

function fail(err: unknown): never {
  lastError = err instanceof Error ? err.message : String(err);
  reachable = false;
  throw new QdrantUnreachableError(err);
}

/** Payload filter fragments. Layer naming is normalised by the shared reader. */
const layerFilter = (layer: "verse" | "turn" | "chapter") => ({
  must: [{ key: "layer", match: { value: layer } }],
});

export async function qdrantBoot(): Promise<void> {
  try {
    const info = await client.getCollection(COLLECTION);
    reachable = true;
    pointCount = info.points_count ?? null;

    const vectorsConfig = info.config?.params?.vectors;
    denseVectors =
      vectorsConfig && typeof vectorsConfig === "object" && !("size" in vectorsConfig)
        ? Object.keys(vectorsConfig)
        : [];
    const sparseConfig = info.config?.params?.sparse_vectors;
    sparseVectors = sparseConfig ? Object.keys(sparseConfig) : [];

    if (!denseVectors.includes(VECTOR_DENSE)) {
      log.warn("named dense vector missing — the Qwen3 arm cannot run", {
        expected: VECTOR_DENSE,
        found: denseVectors,
      });
    }
    if (!denseVectors.includes(VECTOR_DENSE_WEB)) {
      log.warn("named dense_web vector missing — the ONNX fallback arm cannot run", {
        expected: VECTOR_DENSE_WEB,
        found: denseVectors,
      });
    }
    if (pointCount !== null && Math.abs(pointCount - CORPUS_POINT_ESTIMATE) > 200) {
      log.warn("collection size is far from the expected corpus size", {
        pointCount,
        expected: CORPUS_POINT_ESTIMATE,
      });
    }

    // Payload-shape probe. The collection is pre-existing, so a field-name
    // mismatch would otherwise present as "retrieval silently returns nothing".
    const sample = await client.scroll(COLLECTION, {
      limit: 24,
      with_payload: true,
      with_vector: false,
    });
    const payloads = sample.points
      .map((p) => p.payload as RawPayload | null | undefined)
      .filter((p): p is RawPayload => Boolean(p));
    payloadProbe = probePayloadShape(payloads);
    if (!payloadProbe.healthy) {
      log.error("payload probe FAILED — retrieval will return nothing useful", {
        missing: payloadProbe.missingRequired,
        resolved: payloadProbe.resolved,
        hint: "add the collection's real field names to PAYLOAD_ALIASES in packages/shared/src/payload.ts",
      });
    } else {
      log.info("payload probe ok", {
        layers: payloadProbe.layersSeen,
        missingOptional: payloadProbe.missingOptional,
      });
    }

    armMode = await detectSparseArm();
    log.info("qdrant ready", {
      collection: COLLECTION,
      pointCount,
      denseVectors,
      sparseVectors,
      sparseArmMode: armMode,
    });
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    reachable = false;
    log.error("qdrant boot failed", { error: lastError });
    throw new QdrantUnreachableError(err);
  }
}

/**
 * Prefer Qdrant Cloud Inference for the sparse arm: passing the raw query as a
 * Document lets Qdrant tokenise it server-side with the same model used at
 * ingestion, which is the only way to guarantee tokenisation and IDF parity.
 *
 * We deliberately do NOT reimplement FastEmbed's BM25 hashing in Node. Its
 * tokenizer and IDF table are not reproducible here, and a near-miss would
 * mis-score silently rather than fail loudly.
 */
async function detectSparseArm(): Promise<SparseArmMode> {
  if (env.SPARSE_ARM_MODE !== "auto") {
    log.info("sparse arm mode forced by config", { mode: env.SPARSE_ARM_MODE });
    return env.SPARSE_ARM_MODE;
  }
  if (!sparseVectors.includes(VECTOR_SPARSE)) {
    log.warn("no bm25 sparse vector in the collection — using MatchText fallback", {
      found: sparseVectors,
    });
    return "match-text-fallback";
  }
  try {
    await client.query(COLLECTION, {
      query: { text: "dharma", model: QDRANT_BM25_MODEL } as unknown as Record<string, unknown>,
      using: VECTOR_SPARSE,
      limit: 1,
      params: EXACT,
    });
    return "qdrant-inference";
  } catch (err) {
    log.warn(
      "Qdrant Cloud Inference unavailable for the sparse arm — falling back to a MatchText " +
        "filter on `translation`. Lexical recall will be weaker (no IDF weighting).",
      { error: err instanceof Error ? err.message : String(err) },
    );
    return "match-text-fallback";
  }
}

export function qdrantHealth(): HealthResponse["qdrant"] {
  return {
    reachable,
    collection: COLLECTION,
    pointCount,
    vectors: denseVectors,
    sparseVectors,
    sparseArmMode: armMode,
    payloadProbe,
    lastError,
  };
}

/* ───────────────────────────── primitives ───────────────────────────── */

interface ScoredPoint {
  payload?: Record<string, unknown> | null;
  score?: number;
}

function toVerseHits(
  points: readonly ScoredPoint[],
  via: VerseHit["via"],
): { hits: VerseHit[]; debug: RetrievalDebugHit[] } {
  const hits: VerseHit[] = [];
  const debug: RetrievalDebugHit[] = [];
  points.forEach((p, i) => {
    const verse = normaliseVerse((p.payload ?? {}) as RawPayload);
    if (!verse) return; // drop a malformed point rather than invent a reference
    const score = p.score ?? 0;
    hits.push({ ...verse, score, via });
    debug.push({ ref: verse.ref, layer: "verse", score, arm: via, rank: i + 1 });
  });
  return { hits, debug };
}

/** Citation path: no embedding, one round trip, exact ref filter. */
export async function searchByRefs(refs: string[]): Promise<VerseHit[]> {
  if (refs.length === 0) return [];
  try {
    const res = await client.scroll(COLLECTION, {
      filter: {
        must: [
          { key: "layer", match: { value: "verse" } },
          { key: "ref", match: { any: refs } },
        ],
      },
      limit: refs.length + 8,
      with_payload: true,
      with_vector: false,
    });
    const { hits } = toVerseHits(res.points as ScoredPoint[], "filter");
    // Score is meaningless on an exact filter; order by reference instead.
    return hits.sort((a, b) => compareRefs(a.ref, b.ref)).map((h) => ({ ...h, score: 1 }));
  } catch (err) {
    return fail(err);
  }
}

let chaptersCache: ChapterSummary[] | null = null;

/** The corpus is immutable, so the 18 summaries are fetched once per process. */
export async function fetchChapters(): Promise<ChapterSummary[]> {
  if (chaptersCache !== null) return chaptersCache;
  try {
    const res = await client.scroll(COLLECTION, {
      filter: layerFilter("chapter"),
      limit: CHAPTER_COUNT + 4,
      with_payload: true,
      with_vector: false,
    });
    const chapters = res.points
      .map((p) => normaliseChapter((p.payload ?? {}) as RawPayload))
      .filter((c): c is ChapterSummary => c !== null)
      .sort((a, b) => a.chapter - b.chapter);
    if (chapters.length > 0) chaptersCache = chapters;
    return chapters;
  } catch (err) {
    return fail(err);
  }
}

export async function fetchChapter(n: number): Promise<ChapterSummary | null> {
  const all = await fetchChapters();
  return all.find((c) => c.chapter === n) ?? null;
}

export async function fetchVersesInChapter(n: number): Promise<Verse[]> {
  try {
    const res = await client.scroll(COLLECTION, {
      filter: {
        must: [
          { key: "layer", match: { value: "verse" } },
          { key: "chapter", match: { value: n } },
        ],
      },
      limit: 200,
      with_payload: true,
      with_vector: false,
    });
    return res.points
      .map((p) => normaliseVerse((p.payload ?? {}) as RawPayload))
      .filter((v): v is Verse => v !== null)
      .sort((a, b) => a.verse - b.verse);
  } catch (err) {
    return fail(err);
  }
}

export async function searchSpeaker(
  embed: EmbedResult,
  speaker: string,
  limit: number,
): Promise<{ hits: VerseHit[]; debug: RetrievalDebugHit[] }> {
  try {
    const res = await client.query(COLLECTION, {
      query: embed.vector,
      using: embed.vectorName,
      limit,
      params: EXACT,
      with_payload: true,
      filter: {
        must: [
          { key: "layer", match: { value: "verse" } },
          // MatchText, not exact match: transliteration varies by edition
          // (Sanjaya / Sañjaya, Dhritarashtra / Dhṛtarāṣṭra).
          { key: "speaker", match: { text: speaker } },
        ],
      },
    });
    return toVerseHits(res.points as ScoredPoint[], "dense");
  } catch (err) {
    return fail(err);
  }
}

/**
 * The semantic path: dense + bm25, fused with RRF.
 *
 * RRF, not DBSF. This corpus is lexically self-similar — the same teaching is
 * phrased half a dozen ways across chapters — and DBSF's score normalisation
 * amplifies exactly that noise. RRF only cares about rank agreement.
 */
export async function searchHybrid(
  embed: EmbedResult,
  rawQuery: string,
  limit: number,
): Promise<{ hits: VerseHit[]; debug: RetrievalDebugHit[] }> {
  const densePrefetch = {
    query: embed.vector,
    using: embed.vectorName,
    limit: PREFETCH_DENSE_LIMIT,
    params: EXACT,
  };

  const sparsePrefetch =
    armMode === "qdrant-inference"
      ? {
          query: { text: rawQuery, model: QDRANT_BM25_MODEL } as unknown as Record<string, unknown>,
          using: VECTOR_SPARSE,
          limit: PREFETCH_SPARSE_LIMIT,
          params: EXACT,
        }
      : {
          // Fallback lexical arm: a MatchText filter on the translation field.
          // No IDF weighting, so recall is weaker — hence the boot warning.
          query: embed.vector,
          using: embed.vectorName,
          limit: PREFETCH_SPARSE_LIMIT,
          params: EXACT,
          filter: { must: [{ key: "translation", match: { text: rawQuery } }] },
        };

  try {
    const res = await client.query(COLLECTION, {
      prefetch: [densePrefetch, sparsePrefetch],
      query: { fusion: "rrf" },
      limit,
      with_payload: true,
      filter: layerFilter("verse"),
    });
    reachable = true;
    lastError = null;
    return toVerseHits(res.points as ScoredPoint[], "fused");
  } catch (hybridError) {
    // Qdrant Cloud can accept the sparse-inference probe at boot yet reject a
    // document query when it is nested inside an RRF prefetch. Retrieval should
    // degrade to the already-valid dense vector instead of losing the entire
    // answer (and a 400 validation response is not evidence that Qdrant is
    // unreachable).
    log.warn("hybrid query rejected; retrying dense-only", {
      sparseArmMode: armMode,
      error: hybridError instanceof Error ? hybridError.message : String(hybridError),
    });
    try {
      const dense = await client.query(COLLECTION, {
        query: embed.vector,
        using: embed.vectorName,
        limit,
        params: EXACT,
        with_payload: true,
        filter: layerFilter("verse"),
      });
      reachable = true;
      lastError = null;
      return toVerseHits(dense.points as ScoredPoint[], "dense");
    } catch (denseError) {
      return fail(denseError);
    }
  }
}

/**
 * Broad questions must be grouped, not flat.
 *
 * A flat top-8 on "what does the Gita say about duty" returns eight paraphrases
 * of the same teaching from eight different chapters. Grouping by turn_id forces
 * breadth across distinct passages.
 */
export async function searchThematic(
  embed: EmbedResult,
  _rawQuery: string,
): Promise<{ hits: VerseHit[]; debug: RetrievalDebugHit[] }> {
  try {
    const res = await client.queryGroups(COLLECTION, {
      query: embed.vector,
      using: embed.vectorName,
      group_by: "turn_id",
      limit: THEMATIC_GROUP_LIMIT,
      group_size: THEMATIC_GROUP_SIZE,
      params: EXACT,
      with_payload: true,
      filter: layerFilter("verse"),
    });
    const hits: VerseHit[] = [];
    const debug: RetrievalDebugHit[] = [];
    let rank = 0;
    for (const group of res.groups) {
      for (const point of group.hits) {
        const verse = normaliseVerse((point.payload ?? {}) as RawPayload);
        if (!verse) continue;
        rank += 1;
        const score = point.score ?? 0;
        hits.push({ ...verse, score, via: "group" });
        debug.push({ ref: verse.ref, layer: "verse", score, arm: "group", rank });
      }
    }
    return { hits, debug };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Small-to-big. The TURN is what the model reads; the VERSES are what it cites.
 * A lone verse is decontextualised and the answer quality visibly suffers.
 */
export async function fetchTurns(turnIds: string[]): Promise<TurnHit[]> {
  const ids = [...new Set(turnIds.filter((t) => t.length > 0))];
  if (ids.length === 0) return [];
  try {
    const res = await client.scroll(COLLECTION, {
      filter: {
        must: [
          { key: "layer", match: { value: "turn" } },
          { key: "turn_id", match: { any: ids } },
        ],
      },
      limit: ids.length + 8,
      with_payload: true,
      with_vector: false,
    });
    return res.points
      .map((p) => normaliseTurn((p.payload ?? {}) as RawPayload))
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .map((t) => ({ ...t, score: 1 }));
  } catch (err) {
    return fail(err);
  }
}

export async function fetchVerse(ref: string): Promise<Verse | null> {
  const [first] = await fetchVerses([ref]);
  return first ?? null;
}

export async function fetchVerses(refs: string[]): Promise<Verse[]> {
  const hits = await searchByRefs(refs);
  return hits.map(({ score: _score, via: _via, ...verse }) => verse);
}
