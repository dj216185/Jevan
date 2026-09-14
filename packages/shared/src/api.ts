import { z } from "zod";
import {
  ChapterSummarySchema,
  ChatMessageSchema,
  EmbeddingPathSchema,
  LanguageSchema,
  RetrievalStrategySchema,
  SparseArmModeSchema,
  SupportResourceSchema,
  TurnHitSchema,
  VerseHitSchema,
  VerseSchema,
} from "./domain.js";
import { PayloadProbeSchema } from "./payload.js";
import { UserProfileSchema } from "./profile.js";
import { CorpusStorySchema, MemoryItemKindSchema, MemoryViewSchema } from "./corpus.js";

/**
 * Request/response contracts for every non-streaming route. The server mounts
 * these with zValidator; the client reaches them through hc<AppType>, so a
 * route signature change is a frontend compile error rather than a 400 at 3am.
 */

/* ────────────────────────────── POST /api/chat ───────────────────────── */

export const ChatTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(8000),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

export const ChatRequestSchema = z.object({
  sessionId: z.string().min(8).max(128),
  message: z.string().min(1, "Ask Jeewan something.").max(2000),
  /**
   * Client-generated turn id. The server buffers this turn's events under it so
   * Last-Event-ID resume and GET /api/chat/:turnId/stream can find them.
   */
  turnId: z.string().min(8).max(128),
  /** Prior turns, newest last. The server trims to what the rewriter needs. */
  history: z.array(ChatTurnSchema).max(40).default([]),
  /** Set when the user clicked a follow-up chip — used for prefetch accounting. */
  fromFollowup: z.boolean().default(false),
  /**
   * The reader's own context, held in their browser and sent per request.
   * The server uses it to shape the answer and then forgets it — see the privacy
   * posture at the top of profile.ts.
   */
  profile: UserProfileSchema.nullable().default(null),
  /** The conversation language — the model answers in this language. */
  language: LanguageSchema.default("en"),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/* ─────────────────────── POST /api/speculate ─────────────────────────── */

export const SpeculateRequestSchema = z.object({
  sessionId: z.string().min(8).max(128),
  /** Partial, in-flight query text. Debounced client-side. */
  partial: z.string().min(1).max(2000),
});
export type SpeculateRequest = z.infer<typeof SpeculateRequestSchema>;

export const SpeculateResponseSchema = z.object({
  /** True when the retrieval is now warm in the server-side cache. */
  warmed: z.boolean(),
  strategy: RetrievalStrategySchema.nullable(),
  verseCount: z.number().int(),
  ms: z.number(),
});
export type SpeculateResponse = z.infer<typeof SpeculateResponseSchema>;

/* ─────────────────────────── GET /api/verse/:ref ─────────────────────── */

export const VerseParamsSchema = z.object({
  ref: z.string().regex(/^\d{1,2}[.:]\d{1,3}$/, "Expected a ref like 2.47"),
});

export const VerseResponseSchema = z.object({
  verse: VerseSchema,
  /** The turn this verse sits inside, for context. */
  turn: TurnHitSchema.nullable(),
  neighbours: z.array(VerseSchema),
});
export type VerseResponse = z.infer<typeof VerseResponseSchema>;

/* ───────────────────────── GET /api/chapter/:n ───────────────────────── */

export const ChapterParamsSchema = z.object({
  n: z.coerce.number().int().min(1).max(18),
});

export const ChapterResponseSchema = z.object({
  chapter: ChapterSummarySchema,
  verses: z.array(VerseSchema),
});
export type ChapterResponse = z.infer<typeof ChapterResponseSchema>;

/** GET /api/chapters — the whole 18-chapter index for ChapterNav. */
export const ChaptersResponseSchema = z.object({
  chapters: z.array(ChapterSummarySchema),
});
export type ChaptersResponse = z.infer<typeof ChaptersResponseSchema>;

/* ──────────────────────────── GET /api/search ────────────────────────── */

export const SearchQuerySchema = z.object({
  q: z.string().min(1).max(400),
  limit: z.coerce.number().int().min(1).max(40).default(12),
});

export const SearchResponseSchema = z.object({
  results: z.array(VerseHitSchema),
  strategy: RetrievalStrategySchema,
  embeddingPath: EmbeddingPathSchema,
  ms: z.number(),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

/* ───────────────────────────── POST /api/advice ──────────────────────── */

/**
 * Advice is a profile-to-text generation: the reader's onboarding answers
 * plus an optional focus, answered with retrieved Gita passages. The server
 * never persists the profile — it rides along on this one request exactly as
 * it does on /api/chat.
 */
export const AdviceRequestSchema = z.object({
  /** The reader's own onboarding profile. Must have content to advise on. */
  profile: UserProfileSchema,
  /**
   * Optional topic the reader wants advice about (e.g. "work stress",
   * "a decision", "anger"). When empty, the server derives the focus from the
   * profile itself (weighing / broughtYou / season).
   */
  focus: z.string().trim().max(400).optional().default(""),
  /** The conversation language — the advice is written in this language. */
  language: LanguageSchema.default("en"),
});
export type AdviceRequest = z.infer<typeof AdviceRequestSchema>;

export const AdviceResponseSchema = z.object({
  /** The advice prose, grounded in the retrieved passages. */
  advice: z.string(),
  /** The verses retrieved for this advice, in rank order. */
  verses: z.array(VerseHitSchema),
  /** The turns retrieved, for context. */
  turns: z.array(TurnHitSchema),
  strategy: RetrievalStrategySchema,
  /** True when retrieval was not confident — the advice must say so. */
  weak: z.boolean(),
  /** The effective focus the advice was generated for. */
  focus: z.string(),
  createdAt: z.number().int(),
});
export type AdviceResponse = z.infer<typeof AdviceResponseSchema>;

/* ──────────────────────────── GET /api/health ────────────────────────── */

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  version: z.string(),
  uptimeMs: z.number(),
  embedding: z.object({
    /** The path a request would take right now. */
    activePath: EmbeddingPathSchema,
    hostedProvider: z.string().nullable(),
    hostedConfigured: z.boolean(),
    circuitOpen: z.boolean(),
    consecutiveFailures: z.number().int(),
    onnxWarm: z.boolean(),
    targetDim: z.number().int(),
    cacheSize: z.number().int(),
    lastError: z.string().nullable(),
  }),
  qdrant: z.object({
    reachable: z.boolean(),
    collection: z.string(),
    pointCount: z.number().int().nullable(),
    /** Named vectors the collection actually exposes. */
    vectors: z.array(z.string()),
    sparseVectors: z.array(z.string()),
    sparseArmMode: SparseArmModeSchema,
    payloadProbe: PayloadProbeSchema.nullable(),
    lastError: z.string().nullable(),
  }),
  llm: z.object({
    provider: z.string(),
    configured: z.boolean(),
    model: z.string(),
    fastModel: z.string(),
    lastError: z.string().nullable(),
  }),
  db: z.object({
    configured: z.boolean(),
    connected: z.boolean(),
  }),
  warnings: z.array(z.string()),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/* ───────────────────────────── /api/eval ─────────────────────────────── */

export const EvalQuerySchema = z.object({
  /** Re-run only one case, by id. Handy while tuning. */
  only: z.string().optional(),
  /** Skip the LLM entirely; retrieval metrics only. Default true. */
  retrievalOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(true),
});

export const EvalCaseResultSchema = z.object({
  id: z.string(),
  query: z.string(),
  expectedStrategy: RetrievalStrategySchema,
  actualStrategy: RetrievalStrategySchema,
  strategyCorrect: z.boolean(),
  goldRefs: z.array(z.string()),
  retrievedRefs: z.array(z.string()),
  /** Did any gold ref land in the top 5? */
  hitAt5: z.boolean(),
  recallAt5: z.number(),
  /** Reciprocal rank of the first gold ref, 0 when absent. */
  reciprocalRank: z.number(),
  topScore: z.number(),
  weak: z.boolean(),
  ms: z.number(),
  embeddingPath: EmbeddingPathSchema,
});
export type EvalCaseResult = z.infer<typeof EvalCaseResultSchema>;

export const EvalResponseSchema = z.object({
  cases: z.array(EvalCaseResultSchema),
  summary: z.object({
    n: z.number().int(),
    recallAt5: z.number(),
    mrr: z.number(),
    strategyAccuracy: z.number(),
    meanMs: z.number(),
    p95Ms: z.number(),
    citationPathMeanMs: z.number(),
    weakRate: z.number(),
  }),
  /** Thresholds this run used, so a metric change is attributable. */
  thresholds: z.record(z.string(), z.number()),
  embeddingPath: EmbeddingPathSchema,
  sparseArmMode: SparseArmModeSchema,
  ranAt: z.number().int(),
});
export type EvalResponse = z.infer<typeof EvalResponseSchema>;

/* ───────────────────────────── /api/share ────────────────────────────── */

export const ShareRequestSchema = z.object({
  title: z.string().max(200).default(""),
  messages: z.array(ChatMessageSchema).min(1).max(100),
});
export type ShareRequest = z.infer<typeof ShareRequestSchema>;

export const ShareResponseSchema = z.object({
  id: z.string(),
  /** Short, same-origin URL. */
  url: z.string(),
});
export type ShareResponse = z.infer<typeof ShareResponseSchema>;

export const SharedConversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  messages: z.array(ChatMessageSchema),
  createdAt: z.number().int(),
});
export type SharedConversation = z.infer<typeof SharedConversationSchema>;

/* ─────────────────────── GET /api/corpus/story ───────────────────────── */

export const CorpusStoryResponseSchema = z.object({
  story: CorpusStorySchema,
  /** The real verses named by the story beats, so the UI shows lines not paraphrase. */
  verses: z.array(VerseSchema),
});
export type CorpusStoryResponse = z.infer<typeof CorpusStoryResponseSchema>;

/* ──────────────────────────── /api/memory ────────────────────────────── */

export const MemoryResponseSchema = z.object({
  memory: MemoryViewSchema,
});
export type MemoryResponse = z.infer<typeof MemoryResponseSchema>;

/** DELETE one remembered item, or the whole lot. */
export const MemoryDeleteSchema = z.object({
  /** Omit to forget everything for this user. */
  itemId: z.string().min(1).max(200).optional(),
  /** Delete one transparent category without disturbing the others. */
  kind: MemoryItemKindSchema.optional(),
}).refine((value) => value.itemId === undefined || value.kind === undefined, {
  message: "Choose either itemId or kind, not both.",
});
export type MemoryDelete = z.infer<typeof MemoryDeleteSchema>;

export const MemorySettingsSchema = z.object({
  enabled: z.boolean(),
});
export type MemorySettings = z.infer<typeof MemorySettingsSchema>;

export const MemoryUpsertSchema = z.object({
  itemId: z.string().min(1).max(200).optional(),
  value: z.string().trim().min(1).max(240),
});
export type MemoryUpsert = z.infer<typeof MemoryUpsertSchema>;

/* ─────────────────────── Care-path resources ─────────────────────────── */

export const SupportResourcesResponseSchema = z.object({
  resources: z.array(SupportResourceSchema),
});
export type SupportResourcesResponse = z.infer<typeof SupportResourcesResponseSchema>;

/* ────────────────────────── Error envelope ───────────────────────────── */

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    recoverable: z.boolean(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/* ───────────────────── Empty-state seed questions ────────────────────── */

/**
 * Four seeds. The third is deliberately the Sanskrit phrase from 2.47 in
 * transliteration — it exercises the lexical (BM25) arm, which the dense arm
 * alone handles poorly, and demonstrates that the hybrid fusion is real.
 */
export const SEED_QUESTIONS: readonly string[] = [
  "I have to make a decision I can't undo. What does the Gita say about acting anyway?",
  "What is chapter 12 about?",
  "karmanye vadhikaraste",
  "What did Arjuna actually ask in the first chapter?",
];
