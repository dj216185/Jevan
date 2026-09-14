import { z } from "zod";

/* ─────────────────────────── Corpus layers ─────────────────────────── */

/**
 * The collection is layered. `verse` points are single ślokas (cited to the
 * user), `turn` points are contiguous speech units (sent to the model as
 * context — small-to-big), `chapter` points carry per-chapter summaries.
 */
export const LayerSchema = z.enum(["verse", "turn", "chapter"]);
export type Layer = z.infer<typeof LayerSchema>;

/**
 * Speakers in the dialogue. Kept open-ended with a passthrough string because
 * the collection is authoritative and transliteration varies by edition
 * (Sanjaya / Sañjaya, Dhritarashtra / Dhṛtarāṣṭra).
 */
export const SpeakerSchema = z.string().min(1);
export type Speaker = z.infer<typeof SpeakerSchema>;

/* ───────────────────────── Retrieval routing ───────────────────────── */

/**
 * One path per intent.
 *
 * `care` is the sixth, null strategy: safety.ts short-circuits retrieval for
 * a person in crisis, and this value lets the debug panel and /api/eval report
 * honestly that no retrieval ran rather than showing an empty `semantic` pass.
 */
export const RetrievalStrategySchema = z.enum([
  "citation",
  "chapter",
  "speaker",
  "semantic",
  "thematic",
  "care",
]);
export type RetrievalStrategy = z.infer<typeof RetrievalStrategySchema>;

/** Which embedding path actually served a request. Surfaced in the debug panel. */
export const EmbeddingPathSchema = z.enum([
  "qwen3-together",
  "qwen3-deepinfra",
  "onnx-e5-small",
  "cache",
  "skipped",
]);
export type EmbeddingPath = z.infer<typeof EmbeddingPathSchema>;

/** Detected at boot by a probe query; a downgrade is logged loudly. */
export const SparseArmModeSchema = z.enum([
  "qdrant-inference",
  "match-text-fallback",
  "unavailable",
]);
export type SparseArmMode = z.infer<typeof SparseArmModeSchema>;

/* ──────────────────────────── Verse shapes ─────────────────────────── */

/** An alternate translation, for the VerseCard author switcher. */
export const TranslationAltSchema = z.object({
  author: z.string(),
  text: z.string(),
});
export type TranslationAlt = z.infer<typeof TranslationAltSchema>;

/** A word-by-word gloss entry. */
export const WordMeaningSchema = z.object({
  word: z.string(),
  meaning: z.string(),
});
export type WordMeaning = z.infer<typeof WordMeaningSchema>;

/**
 * A single verse, normalised out of whatever the Qdrant payload calls things.
 * `ref` is canonical "chapter.verse" with no padding — "2.47", never "02.047".
 */
export const VerseSchema = z.object({
  ref: z.string(),
  chapter: z.number().int().min(1).max(18),
  verse: z.number().int().min(1),
  /** Devanagari. Rendered with lang="sa" for correct shaping. */
  devanagari: z.string(),
  transliteration: z.string(),
  /** Primary English translation. Quoted verbatim when Jeewan quotes. */
  translation: z.string(),
  wordMeanings: z.array(WordMeaningSchema),
  translationsAlt: z.array(TranslationAltSchema),
  speaker: SpeakerSchema.nullable(),
  turnId: z.string().nullable(),
  chapterTitle: z.string().nullable(),
});
export type Verse = z.infer<typeof VerseSchema>;

/** A verse plus its retrieval score and provenance. */
export const VerseHitSchema = VerseSchema.extend({
  score: z.number(),
  /** Which arm surfaced it — useful when tuning the hybrid fusion. */
  via: z.enum(["dense", "sparse", "fused", "filter", "neighbour", "group"]),
});
export type VerseHit = z.infer<typeof VerseHitSchema>;

/**
 * A turn: the contiguous speech unit a verse belongs to. This is what the LLM
 * reads. A lone verse is decontextualised and the answer quality shows it.
 */
export const TurnHitSchema = z.object({
  turnId: z.string(),
  chapter: z.number().int().min(1).max(18),
  speaker: SpeakerSchema.nullable(),
  text: z.string(),
  /** Refs covered by this turn, ascending. */
  refs: z.array(z.string()),
  score: z.number(),
});
export type TurnHit = z.infer<typeof TurnHitSchema>;

/** A chapter-layer point, for ChapterNav and the CHAPTER intent. */
export const ChapterSummarySchema = z.object({
  chapter: z.number().int().min(1).max(18),
  title: z.string(),
  titleSanskrit: z.string().nullable(),
  summaryEn: z.string(),
  verseCount: z.number().int().min(0),
});
export type ChapterSummary = z.infer<typeof ChapterSummarySchema>;

/* ───────────────────────── Retrieval results ───────────────────────── */

/** Per-hit diagnostics for the debug panel: every hit, with its score. */
export const RetrievalDebugHitSchema = z.object({
  ref: z.string(),
  layer: LayerSchema,
  score: z.number(),
  arm: z.string(),
  rank: z.number().int(),
});
export type RetrievalDebugHit = z.infer<typeof RetrievalDebugHitSchema>;

/** Every retrieval path returns exactly this shape. */
export const RetrievalResultSchema = z.object({
  strategy: RetrievalStrategySchema,
  verses: z.array(VerseHitSchema),
  turns: z.array(TurnHitSchema),
  /** True when the top score is below this strategy's threshold. */
  weak: z.boolean(),
  topScore: z.number(),
  weakThreshold: z.number(),
  embeddingPath: EmbeddingPathSchema,
  sparseArmMode: SparseArmModeSchema,
  /** The query actually embedded, after rewrite. */
  effectiveQuery: z.string(),
  debugHits: z.array(RetrievalDebugHitSchema),
  timings: z.record(z.string(), z.number()),
  /** True when this result came from the speculative cache. */
  speculativeHit: z.boolean(),
});
export type RetrievalResult = z.infer<typeof RetrievalResultSchema>;

/* ──────────────────────────── Conversation ─────────────────────────── */

export const RoleSchema = z.enum(["user", "assistant"]);
export type Role = z.infer<typeof RoleSchema>;

/** The conversation language — drives the model's replies and the UI copy. */
export const LanguageSchema = z.enum(["en", "hi", "ta", "te", "ml"]);
export type Language = z.infer<typeof LanguageSchema>;

/** A citation the model emitted, validated against the retrieved set. */
export const CitationSchema = z.object({
  ref: z.string(),
  charIndex: z.number().int().min(0),
  /** False when the ref was NOT in the retrieved set — chip stripped. */
  valid: z.boolean(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  role: RoleSchema,
  content: z.string(),
  createdAt: z.number().int(),
  citations: z.array(CitationSchema).default([]),
  verses: z.array(VerseHitSchema).default([]),
  turns: z.array(TurnHitSchema).default([]),
  followups: z.array(z.string()).default([]),
  strategy: RetrievalStrategySchema.nullable().default(null),
  weak: z.boolean().default(false),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

/** Token accounting reported in the `done` event. */
export const UsageSchema = z.object({
  model: z.string(),
  promptTokens: z.number().int().min(0),
  completionTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
  /** Refs the model emitted that were not retrieved. Should always be 0. */
  fabricatedRefs: z.array(z.string()),
});
export type Usage = z.infer<typeof UsageSchema>;

/* ──────────────────────── Safety / duty of care ─────────────────────── */

export const SafetyVerdictSchema = z.enum(["ok", "crisis", "distress"]);
export type SafetyVerdict = z.infer<typeof SafetyVerdictSchema>;

export const SupportResourceSchema = z.object({
  region: z.string(),
  name: z.string(),
  contact: z.string(),
  note: z.string().nullable(),
});
export type SupportResource = z.infer<typeof SupportResourceSchema>;
