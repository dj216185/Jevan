import { z } from "zod";
import {
  RetrievalStrategySchema,
  TurnHitSchema,
  UsageSchema,
  VerseHitSchema,
} from "./domain.js";

/* ══════════════════════════════════════════════════════════════════════
   THE STREAMING PROTOCOL

   POST /api/chat -> text/event-stream. One discriminated union, defined
   once, validated on both ends.

   ORDERING CONTRACT (this is the UX, not an implementation detail):

     stage(rewriting?) -> rewrite? -> stage(embedding) -> stage(searching)
       -> stage(expanding) -> SOURCES -> stage(generating)
       -> delta* interleaved with citation*
       -> followups -> done

   `sources` MUST be emitted before the first `delta`. The verse cards are on
   screen animating in while the prose is still arriving. Nobody waits for a
   finished answer to see what Jeewan is reading.
   ══════════════════════════════════════════════════════════════════════ */

export const StageSchema = z.enum([
  "rewriting",
  "embedding",
  "searching",
  "expanding",
  "generating",
]);
export type Stage = z.infer<typeof StageSchema>;

/** Typed, exhaustive error codes. Every failure is one of these. */
export const ErrorCodeSchema = z.enum([
  "EMBED_FAILED",
  "QDRANT_UNREACHABLE",
  "LLM_RATE_LIMITED",
  "LLM_FAILED",
  "LLM_UNCONFIGURED",
  "RATE_LIMITED",
  "SIGN_IN_REQUIRED",
  "ACCOUNT_TRIAL_LIMIT_REACHED",
  "BAD_REQUEST",
  "TURN_NOT_FOUND",
  "STREAM_ABORTED",
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const StageEventSchema = z.object({
  type: z.literal("stage"),
  stage: StageSchema,
  detail: z.string().optional(),
});

export const RewriteEventSchema = z.object({
  type: z.literal("rewrite"),
  original: z.string(),
  rewritten: z.string(),
});

export const SourcesEventSchema = z.object({
  type: z.literal("sources"),
  verses: z.array(VerseHitSchema),
  turns: z.array(TurnHitSchema),
  strategy: RetrievalStrategySchema,
  weak: z.boolean(),
});

export const DeltaEventSchema = z.object({
  type: z.literal("delta"),
  text: z.string(),
});

export const CitationEventSchema = z.object({
  type: z.literal("citation"),
  ref: z.string(),
  /** Offset into the assembled answer text where the ref begins. */
  charIndex: z.number().int().min(0),
});

export const FollowupsEventSchema = z.object({
  type: z.literal("followups"),
  items: z.array(z.string()),
});

export const DoneEventSchema = z.object({
  type: z.literal("done"),
  messageId: z.string(),
  usage: UsageSchema,
  /** Real measured milliseconds. Never synthesised. */
  timings: z.record(z.string(), z.number()),
});

export const ErrorEventSchema = z.object({
  type: z.literal("error"),
  code: ErrorCodeSchema,
  message: z.string(),
  recoverable: z.boolean(),
});

export const StreamEventSchema = z.discriminatedUnion("type", [
  StageEventSchema,
  RewriteEventSchema,
  SourcesEventSchema,
  DeltaEventSchema,
  CitationEventSchema,
  FollowupsEventSchema,
  DoneEventSchema,
  ErrorEventSchema,
]);

export type StreamEvent = z.infer<typeof StreamEventSchema>;
export type StageEvent = z.infer<typeof StageEventSchema>;
export type RewriteEvent = z.infer<typeof RewriteEventSchema>;
export type SourcesEvent = z.infer<typeof SourcesEventSchema>;
export type DeltaEvent = z.infer<typeof DeltaEventSchema>;
export type CitationEvent = z.infer<typeof CitationEventSchema>;
export type FollowupsEvent = z.infer<typeof FollowupsEventSchema>;
export type DoneEvent = z.infer<typeof DoneEventSchema>;
export type ErrorEvent = z.infer<typeof ErrorEventSchema>;

/** Narrow a StreamEvent by its discriminant with full type inference. */
export type StreamEventOf<T extends StreamEvent["type"]> = Extract<
  StreamEvent,
  { type: T }
>;

/* ───────────────────── SSE envelope (resumability) ──────────────────── */

/**
 * Every event carries a monotonic per-turn sequence number as the SSE `id:`.
 * A client reconnecting sends `Last-Event-ID: <seq>` and the server replays
 * everything after it from the turn buffer, so a refresh or a flaky mobile
 * connection resumes mid-answer instead of losing the whole answer.
 */
export interface SequencedEvent {
  seq: number;
  event: StreamEvent;
}

/** Serialise one event as an SSE frame. `event:` is for human debuggability. */
export function encodeSSE(seq: number, event: StreamEvent): string {
  return `id: ${seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** A comment frame. Keeps proxies from idling the connection out. */
export function encodeSSEComment(text: string): string {
  return `: ${text}\n\n`;
}

/**
 * Parse one raw SSE `data:` payload into a validated StreamEvent.
 * Returns null on malformed or unknown payloads rather than throwing, so one
 * bad frame cannot kill an otherwise healthy stream.
 */
export function parseStreamEvent(raw: string): StreamEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = StreamEventSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}
