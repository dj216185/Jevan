/**
 * One-shot migration: build `gita_v2` — a byte-identical copy of `gita_hybrid`
 * plus the missing `dense_web` (384-d e5) vector — so the local ONNX fallback
 * arm can serve.
 *
 *   pnpm --filter @jevan/server migrate-gita
 *
 * Steps:
 *   1. Create `gita_v2` with the same schema as `gita_hybrid` (dense 1024d,
 *      colbert 128d multivector, bm25 sparse) PLUS dense_web 384d.
 *   2. Scroll every point of `gita_hybrid` WITH vectors (dense + bm25) and
 *      payload, and upsert them into `gita_v2` untouched.
 *   3. Embed each point's text with local e5 and write `dense_web`.
 *
 * `gita_hybrid` is left completely untouched. Idempotent: re-running on an
 * existing `gita_v2` overwrites the same ids.
 *
 * Text per layer (must match what the query path compares against):
 *   verse   -> `translation`
 *   turn    -> `text`
 *   chapter -> `summary`
 */
import { pipeline } from "@huggingface/transformers";
import { QdrantClient } from "@qdrant/js-client-rest";
import {
  E5_MODEL_ID,
  E5_PASSAGE_PREFIX,
  VECTOR_DENSE_WEB,
  readLayer,
  type RawPayload,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";

const SRC_COLLECTION = "gita_hybrid";
const DST_COLLECTION = "gita_v2";
const BATCH_SIZE = 64;
const SCROLL_PAGE = 500;

const client = new QdrantClient({
  url: env.QDRANT_URL,
  ...(env.QDRANT_API_KEY !== null ? { apiKey: env.QDRANT_API_KEY } : {}),
});

function embedTextFor(payload: RawPayload): string | null {
  const layer = readLayer(payload);
  switch (layer) {
    case "verse":
      return typeof payload["translation"] === "string"
        ? (payload["translation"] as string)
        : null;
    case "turn":
      return typeof payload["text"] === "string" ? (payload["text"] as string) : null;
    case "chapter":
      return typeof payload["summary"] === "string"
        ? (payload["summary"] as string)
        : null;
  }
}

async function ensureCollection(): Promise<void> {
  try {
    await client.getCollection(DST_COLLECTION);
    log.info("target collection already exists; reusing", { collection: DST_COLLECTION });
    return;
  } catch {
    /* collection does not exist yet — create it below */
  }

  // Mirror gita_hybrid's config exactly (probed live), plus dense_web.
  const src = await client.getCollection(SRC_COLLECTION);
  const params = src.config?.params;
  await client.createCollection(DST_COLLECTION, {
    vectors: {
      dense: {
        size: 1024,
        distance: "Cosine",
      },
      colbert: {
        size: 128,
        distance: "Cosine",
        multivector_config: { comparator: "max_sim" },
      },
      dense_web: {
        size: 384,
        distance: "Cosine",
      },
    },
    sparse_vectors: {
      bm25: { modifier: "idf" },
    },
    shard_number: params?.shard_number ?? 1,
    replication_factor: params?.replication_factor ?? 1,
    write_consistency_factor: params?.write_consistency_factor ?? 1,
    on_disk_payload: params?.on_disk_payload ?? true,
  });
  log.info("created target collection", { collection: DST_COLLECTION });
}

async function copyPoints(): Promise<number> {
  const points: {
    id: number | string;
    payload: RawPayload;
    vector: Record<string, unknown>;
  }[] = [];
  let offset: unknown = null;
  for (;;) {
    const res = await client.scroll(SRC_COLLECTION, {
      limit: SCROLL_PAGE,
      offset: offset === null ? undefined : (offset as never),
      with_payload: true,
      with_vector: true,
    });
    for (const p of res.points) {
      const vector = (p.vector ?? {}) as Record<string, unknown>;
      // colbert is configured but unused (0 points carry it) — copy dense+bm25.
      const copy: Record<string, unknown> = {};
      if (vector["dense"] !== undefined) copy["dense"] = vector["dense"];
      if (vector["bm25"] !== undefined) copy["bm25"] = vector["bm25"];
      points.push({ id: p.id, payload: p.payload as RawPayload, vector: copy });
    }
    if (res.next_page_offset === null || res.next_page_offset === undefined) break;
    offset = res.next_page_offset;
  }

  for (let i = 0; i < points.length; i += BATCH_SIZE) {
    const slice = points.slice(i, i + BATCH_SIZE);
    await client.upsert(DST_COLLECTION, {
      points: slice.map((p) => ({ id: p.id, payload: p.payload, vector: p.vector })) as never,
    });
    log.info("copied points", { done: Math.min(i + BATCH_SIZE, points.length), total: points.length });
  }
  log.info("point copy complete", { total: points.length });
  return points.length;
}

async function embedDenseWeb(total: number): Promise<void> {
  const extractor = await pipeline("feature-extraction", E5_MODEL_ID, { dtype: "q8" });
  log.info("e5 extractor loaded", { model: E5_MODEL_ID });

  let done = 0;
  let skipped = 0;
  let offset: unknown = null;
  for (;;) {
    const res = await client.scroll(DST_COLLECTION, {
      limit: SCROLL_PAGE,
      offset: offset === null ? undefined : (offset as never),
      with_payload: true,
      with_vector: false,
    });

    const upserts: { id: number | string; vector: { dense_web: number[] } }[] = [];
    for (const p of res.points) {
      const text = embedTextFor(p.payload as RawPayload);
      if (text === null || text.trim() === "") {
        skipped += 1;
        continue;
      }
      const out = await extractor(E5_PASSAGE_PREFIX + text, {
        pooling: "mean",
        normalize: true,
      });
      upserts.push({ id: p.id, vector: { dense_web: Array.from(out.data as Float32Array) } });
    }
    if (upserts.length > 0) {
      await client.updateVectors(DST_COLLECTION, { points: upserts as never });
    }
    done += upserts.length;
    log.info("embedded dense_web", { done, skipped, total });
    if (res.next_page_offset === null || res.next_page_offset === undefined) break;
    offset = res.next_page_offset;
  }
}

async function main(): Promise<void> {
  const t0 = Date.now();
  await ensureCollection();
  const total = await copyPoints();
  await embedDenseWeb(total);
  log.info("migration complete", { from: SRC_COLLECTION, to: DST_COLLECTION, total, ms: Date.now() - t0 });
}

main().catch((err: unknown) => {
  log.error("migration failed", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
