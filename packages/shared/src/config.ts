import type { RetrievalStrategy } from "./domain.js";

/**
 * Retrieval + embedding constants shared by the server AND the ingestion pipeline.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ CRITICAL: MRL TRUNCATION PARITY                                          │
 * │                                                                          │
 * │ Qwen3-Embedding-4B returns 2560 dimensions. The `gita_hybrid` collection │
 * │ was ingested with vectors truncated to the FIRST `QWEN_TARGET_DIM` dims  │
 * │ and then L2-renormalised. Query-time truncation must be byte-identical   │
 * │ in method, or every cosine score is silently wrong and recall collapses  │
 * │ without a single error being raised.                                     │
 * │                                                                          │
 * │ If you re-ingest at a different dimension, change it HERE ONLY. Both     │
 * │ sides import this constant; there is no second copy to forget.           │
 * └──────────────────────────────────────────────────────────────────────────┘
 */

/** Qdrant collection name. */
export const COLLECTION = "gita_hybrid" as const;

/** Named vector: Qwen3-Embedding-4B, MRL-truncated. */
export const VECTOR_DENSE = "dense" as const;
/** Named vector: Xenova/multilingual-e5-small (local ONNX fallback arm). */
export const VECTOR_DENSE_WEB = "dense_web" as const;
/** Named sparse vector: FastEmbed BM25 with IDF modifier. */
export const VECTOR_SPARSE = "bm25" as const;

/** Native output width of Qwen3-Embedding-4B. */
export const QWEN_NATIVE_DIM = 2560 as const;
/** MRL target width. MUST equal the ingestion-time truncation width. */
export const QWEN_TARGET_DIM = 1024 as const;
/** Width of the e5-small fallback vectors. */
export const E5_DIM = 384 as const;

/**
 * Qwen3-Embedding applies an instruction prefix to QUERIES and none to
 * DOCUMENTS. Getting this wrong costs recall silently — no error, just worse
 * neighbours. The task description is a constant because ingestion must use
 * the *same* description if it ever embeds queries for evaluation.
 */
export const QWEN_QUERY_TASK =
  "Given a question about the Bhagavad Gita, retrieve verses and passages that answer it";

/** Build the full Qwen3 query-side input. Documents are embedded bare. */
export function qwenQueryPrompt(query: string): string {
  return `Instruct: ${QWEN_QUERY_TASK}\nQuery: ${query}`;
}

/** e5 models require these literal prefixes; asymmetry is load-bearing. */
export const E5_QUERY_PREFIX = "query: " as const;
export const E5_PASSAGE_PREFIX = "passage: " as const;

/** Local ONNX fallback model id (@huggingface/transformers). */
export const E5_MODEL_ID = "Xenova/multilingual-e5-small" as const;

/** Qdrant Cloud Inference model id for the server-side sparse arm. */
export const QDRANT_BM25_MODEL = "Qdrant/bm25" as const;

/** ~910 points: 700 verses + ~192 turns + 18 chapters. Brute force is exact. */
export const CORPUS_POINT_ESTIMATE = 910 as const;

/** Retrieval fan-out. Prefetch wide, fuse, then cut to FINAL_LIMIT. */
export const PREFETCH_DENSE_LIMIT = 50 as const;
export const PREFETCH_SPARSE_LIMIT = 50 as const;
export const FINAL_LIMIT = 8 as const;
export const CITATION_NEIGHBOUR_SPAN = 1 as const;
export const THEMATIC_GROUP_LIMIT = 5 as const;
export const THEMATIC_GROUP_SIZE = 2 as const;
export const CHAPTER_COUNT = 18 as const;

/** Embedding LRU cache, keyed by normalised query string. */
export const EMBED_CACHE_SIZE = 1000 as const;
/** Hosted-provider latency budget. Exceeding it trips the ONNX fallback. */
export const EMBED_TIMEOUT_MS = 2500 as const;
/** Consecutive failures before the circuit breaker opens. */
export const CIRCUIT_FAILURE_THRESHOLD = 3 as const;
/** How long the breaker stays open before a probe request is allowed. */
export const CIRCUIT_RESET_MS = 30_000 as const;

/** Speculative retrieval: client debounce, and server-side cache TTL. */
export const SPECULATIVE_DEBOUNCE_MS = 400 as const;
export const SPECULATIVE_CACHE_TTL_MS = 120_000 as const;
export const SPECULATIVE_CACHE_SIZE = 256 as const;
export const SPECULATIVE_MIN_CHARS = 8 as const;

/** Resumability: how many turns to buffer, and for how long. */
export const TURN_BUFFER_SIZE = 128 as const;
export const TURN_BUFFER_TTL_MS = 900_000 as const;

/** Conversation memory: how many prior turns the rewriter may consult. */
export const REWRITE_CONTEXT_TURNS = 4 as const;

/** Performance targets, asserted by /api/eval and shown in the debug panel. */
export const TARGET_SOURCES_MS = 400 as const;
export const TARGET_FIRST_TOKEN_MS = 800 as const;
export const TARGET_CITATION_PATH_MS = 100 as const;

/**
 * Weak-score thresholds are PER STRATEGY because the score spaces differ.
 *
 * - `semantic` fuses two arms with RRF, so its score is a reciprocal-rank sum
 *   (two arms agreeing at rank 1 ≈ 1/61 + 1/61 ≈ 0.033), NOT a cosine.
 * - `thematic`, `speaker` and the dense-only arms return cosine similarity.
 * - `citation` and `chapter` are exact-filter paths: a hit is a hit, so the
 *   threshold is 0 and `weak` is driven purely by whether anything matched.
 *
 * These are calibration knobs, not truths. /api/eval reports the threshold it
 * ran with so a change is measurable instead of a vibe. Override per-strategy
 * with JEVAN_WEAK_<STRATEGY> env vars.
 */
export const WEAK_THRESHOLD: Record<RetrievalStrategy, number> = {
  citation: 0,
  chapter: 0,
  speaker: 0.34,
  semantic: 0.02,
  thematic: 0.34,
  care: 0,
};

/** Regexes are exported so the client can predict the citation fast path. */
export const CITATION_RE = /\b(1[0-8]|[1-9])[.:]\s?(\d{1,2})\b/;
export const CITATION_RE_GLOBAL = /\b(1[0-8]|[1-9])[.:]\s?(\d{1,2})\b/g;

/**
 * Anaphora pre-check. If a query matches none of these, it is already
 * standalone and the rewrite LLM call is skipped entirely to save latency.
 */
export const ANAPHORA_RE =
  /\b(it|its|it's|this|that|these|those|they|them|their|he|him|his|she|her|the (?:first|second|third|fourth|last|former|latter|other|same|previous)(?:\s+one)?|there|then|above|earlier|before|again|more|another|else|why|how so|what about|tell me more|go on|continue|elaborate|expand|and\??$)\b/i;
