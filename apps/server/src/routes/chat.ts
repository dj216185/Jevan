import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  ChatRequestSchema,
  encodeSSE,
  encodeSSEComment,
  findRefs,
  normaliseRef,
  type ApiError,
  type ChapterSummary,
  type ErrorCode,
  type RetrievalResult,
  type SequencedEvent,
  type Stage,
  type StreamEvent,
  type SupportResource,
  type Usage,
} from "@jevan/shared";
import { env } from "../env.js";
import { newId } from "../lib/ids.js";
import { Timings, now } from "../lib/timings.js";
import { log } from "../logger.js";
import { buildFollowupMessages, parseFollowups } from "../prompts/followups.js";
import { buildCareMessages, buildJevanMessages } from "../prompts/jevan.js";
import { memoryIdentityFromRequest } from "./memoryIdentity.js";
import {
  LlmRateLimitedError,
  LlmUnconfiguredError,
  getLlm,
  type LlmMessage,
  type LlmUsage,
} from "../services/llm.js";
import { compactMemory, recordTurn, type MemoryIdentity } from "../services/memory.js";
import { QdrantUnreachableError, fetchChapters } from "../services/qdrant.js";
import { retrieve } from "../services/retrieve.js";
import { rewriteQuery } from "../services/rewrite.js";
import { assessSafety } from "../services/safety.js";
import {
  appendEvent,
  createTurn,
  eventsAfter,
  finishTurn,
  getTurn,
  subscribe,
} from "../services/turnBuffer.js";
import { consumeQuestion } from "../services/access.js";
import { redactSecrets } from "../lib/redact.js";

/* ══════════════════════════════════════════════════════════════════════════
   POST /api/chat  — the answer stream
   GET  /api/chat/:turnId/stream — reattach to a turn already in flight

   The ordering contract in @jevan/shared/events.ts is the product, not an
   implementation detail. Read it before changing anything below.
   ══════════════════════════════════════════════════════════════════════════ */

const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  // `no-transform` matters as much as `no-cache`: a transforming proxy that
  // gzips the body will also buffer it.
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  // nginx (and most PaaS ingresses) buffer proxied responses by default, which
  // would hold the entire answer until the turn finished and destroy the whole
  // point of streaming. This header is the opt-out.
  "X-Accel-Buffering": "no",
};

/** Idle gap after which a comment frame goes out to keep proxies interested. */
const HEARTBEAT_MS = 15_000;
/** How often the POST stream checks whether it has gone quiet. */
const HEARTBEAT_TICK_MS = 5_000;
/**
 * A reattached stream polls the turn's `done` flag: a cancelled turn finishes
 * without emitting a final event, so there is no frame to piggyback completion
 * on and nothing to wake a purely event-driven subscriber.
 */
const RESUME_POLL_MS = 250;

const encoder = new TextEncoder();

/**
 * A minimal SSE sink over a ReadableStream.
 *
 * Hono's `streamSSE` helper is deliberately not used: it re-frames every event
 * itself (so the wire bytes would no longer be exactly what `encodeSSE`
 * produces, breaking parity with the turn buffer), it overrides Cache-Control
 * after the handler sets it, and its built-in error path writes an untyped
 * `error` frame that is not a StreamEvent.
 */
class SseChannel {
  readonly body: ReadableStream<Uint8Array>;
  #controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  #queued: string[] = [];
  #closed = false;
  #lastWriteAt: number = now();

  constructor(onCancel: () => void) {
    this.body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.#controller = controller;
        for (const frame of this.#queued) controller.enqueue(encoder.encode(frame));
        this.#queued = [];
      },
      cancel: () => {
        // The consumer let go — client navigated away, or the socket died.
        this.#closed = true;
        this.#controller = null;
        onCancel();
      },
    });
  }

  get closed(): boolean {
    return this.#closed;
  }

  get idleMs(): number {
    return now() - this.#lastWriteAt;
  }

  write(frame: string): void {
    if (this.#closed) return;
    this.#lastWriteAt = now();
    const controller = this.#controller;
    if (controller === null) {
      this.#queued.push(frame);
      return;
    }
    try {
      controller.enqueue(encoder.encode(frame));
    } catch {
      // The peer went away between our check and the enqueue. Nothing to do
      // and nothing to report: a vanished client is not an error.
      this.#closed = true;
      this.#controller = null;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#controller?.close();
    } catch {
      // Already closed or errored by the runtime.
    }
    this.#controller = null;
  }
}

/* ───────────────────────────── error mapping ─────────────────────────────── */

/**
 * `recoverable` is a promise to the user that a retry has a real chance. It is
 * true for transient infrastructure (rate limits, an unreachable Qdrant, a
 * flaky embedder) and false for anything a retry would reproduce exactly.
 */
const RECOVERABLE: Record<ErrorCode, boolean> = {
  EMBED_FAILED: true,
  QDRANT_UNREACHABLE: true,
  LLM_RATE_LIMITED: true,
  LLM_FAILED: true,
  LLM_UNCONFIGURED: false,
  RATE_LIMITED: true,
  SIGN_IN_REQUIRED: false,
  ACCOUNT_TRIAL_LIMIT_REACHED: false,
  BAD_REQUEST: false,
  TURN_NOT_FOUND: false,
  STREAM_ABORTED: false,
  INTERNAL: true,
};

const USER_MESSAGE: Record<ErrorCode, string> = {
  EMBED_FAILED: "Jeewan could not read your question just now. Please try again.",
  QDRANT_UNREACHABLE: "The verse library is unreachable at the moment. Please try again.",
  LLM_RATE_LIMITED: "Jeewan has hit the model provider's rate limit. Please try again shortly.",
  LLM_FAILED: "Jeewan lost the thread while answering. Please try again.",
  LLM_UNCONFIGURED: "No language model is configured on this server, so Jeewan cannot answer.",
  RATE_LIMITED: "That is more questions than Jeewan can take at once. Please slow down a little.",
  SIGN_IN_REQUIRED: "Your two-question preview is complete. Sign in to continue.",
  ACCOUNT_TRIAL_LIMIT_REACHED: "This initial version has a three-question account limit. Enter a referral code to continue, or watch for higher limits in future plans.",
  BAD_REQUEST: "That request could not be understood.",
  TURN_NOT_FOUND: "That answer is no longer available to resume.",
  STREAM_ABORTED: "The answer was cancelled.",
  INTERNAL: "Something went wrong on Jeewan's side. Please try again.",
};

interface ClassifiedError {
  code: ErrorCode;
  message: string;
  recoverable: boolean;
}

function byCode(code: ErrorCode): ClassifiedError {
  return { code, message: USER_MESSAGE[code], recoverable: RECOVERABLE[code] };
}

function classifyError(err: unknown, fallback: ErrorCode): ClassifiedError {
  if (err instanceof LlmRateLimitedError) {
    const seconds = Math.max(1, Math.ceil(err.retryAfterMs / 1000));
    return {
      code: "LLM_RATE_LIMITED",
      message: `Jeewan has hit the model provider's rate limit. Please try again in about ${seconds}s.`,
      recoverable: true,
    };
  }
  if (err instanceof LlmUnconfiguredError) return byCode("LLM_UNCONFIGURED");
  if (err instanceof QdrantUnreachableError) return byCode("QDRANT_UNREACHABLE");
  return byCode(fallback);
}

/**
 * Tags an error with the phase it escaped from, so the single outer handler can
 * still choose the right ErrorCode without every phase duplicating the emit +
 * finish + close dance.
 */
class PhaseError extends Error {
  readonly fallback: ErrorCode;
  readonly source: unknown;

  constructor(fallback: ErrorCode, source: unknown) {
    super(source instanceof Error ? source.message : String(source));
    this.name = "PhaseError";
    this.fallback = fallback;
    this.source = source;
  }
}

async function phase<T>(fallback: ErrorCode, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof PhaseError) throw err;
    throw new PhaseError(fallback, err);
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}

function describe(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return redactSecrets(raw);
}

function zeroUsage(model: string): LlmUsage {
  return { model, promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

/* ─────────────────────────── citation streaming ──────────────────────────── */

/**
 * The set of refs the model is permitted to cite: everything on a retrieved
 * verse card, plus every ref covered by a retrieved turn (the model reads whole
 * turns, so citing a verse inside one it was shown is legitimate even when that
 * verse did not surface as its own hit).
 *
 * Turn refs come straight out of the Qdrant payload, where formatting was the
 * ingestion pipeline's choice ("02:047"), so they are canonicalised first —
 * otherwise a properly retrieved ref would be judged fabricated on a formatting
 * difference.
 */
function allowedRefs(result: RetrievalResult): Set<string> {
  const allowed = new Set<string>();
  for (const verse of result.verses) allowed.add(verse.ref);
  for (const turn of result.turns) {
    for (const raw of turn.refs) {
      const ref = normaliseRef(raw);
      if (ref !== null) allowed.add(ref);
    }
  }
  return allowed;
}

interface CitationScanner {
  /** Scan the assembled answer so far. `atEnd` accepts refs at the very tail. */
  scan(assembled: string, atEnd: boolean): void;
  /** Validated refs, in the order the model first used them. */
  readonly cited: string[];
  /** Refs the model invented. Reported in `usage.fabricatedRefs`. */
  readonly fabricated: string[];
}

function createCitationScanner(
  allowed: Set<string>,
  emitCitation: (ref: string, charIndex: number) => void,
  onFabricated: (ref: string) => void,
): CitationScanner {
  /** `ref@charIndex` — one chip per occurrence, never the same one twice. */
  const settled = new Set<string>();
  const cited: string[] = [];
  const citedSet = new Set<string>();
  const fabricated: string[] = [];
  const fabricatedSet = new Set<string>();

  return {
    cited,
    fabricated,
    scan(assembled: string, atEnd: boolean): void {
      // Re-scanning the whole answer on every delta is a few KB of regex per
      // token — far cheaper than the bookkeeping needed to scan only the tail
      // correctly, since a ref can grow leftwards ("1" + "2.47" -> "12.47") as
      // well as rightwards. `settled` makes the rescan idempotent.
      for (const match of findRefs(assembled)) {
        const following = assembled[match.index + match.raw.length];
        // A ref is only COMPLETE once something non-digit follows it. Mid-stream
        // "2.4" may still become "2.47" on the next token, and there is no way
        // to un-emit a citation event: the chip would permanently link the
        // reader to the wrong verse. findRefs never returns a match with a digit
        // immediately after it, so "nothing follows yet" is the only ambiguous
        // case, and at stream end it is no longer ambiguous.
        if (following === undefined && !atEnd) continue;

        const key = `${match.ref}@${match.index}`;
        if (settled.has(key)) continue;
        settled.add(key);

        // SERVER-SIDE VALIDATION. The server is the only place that knows what
        // was actually retrieved, so it is the only place this check can happen:
        // stripping the chip in the client would still leave the fabricated ref
        // sitting in the prose, and the client has no retrieved set to compare
        // against in the first place.
        if (!allowed.has(match.ref)) {
          if (!fabricatedSet.has(match.ref)) {
            fabricatedSet.add(match.ref);
            fabricated.push(match.ref);
            onFabricated(match.ref);
          }
          continue;
        }

        if (!citedSet.has(match.ref)) {
          citedSet.add(match.ref);
          cited.push(match.ref);
        }
        emitCitation(match.ref, match.index);
      }
    },
  };
}

/* ────────────────────────────── resume cursor ────────────────────────────── */

function parseCursor(raw: string | undefined): number {
  if (raw === undefined) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/* ═════════════════════════════════ routes ════════════════════════════════ */

export const chatRoutes = new Hono()
  .post(
    "/",
    zValidator("json", ChatRequestSchema, (result, c) => {
      if (result.success) return;
      // A malformed body is rejected before the stream opens, so it can be an
      // ordinary JSON error rather than an SSE frame.
      const issue = result.error.issues[0];
      const payload: ApiError = {
        error: {
          code: "BAD_REQUEST",
          message: issue?.message ?? USER_MESSAGE.BAD_REQUEST,
          recoverable: false,
        },
      };
      return c.json(payload, 400);
    }),
    async (c) => {
      const body = c.req.valid("json");
      const access = await consumeQuestion(c, body.sessionId, body.turnId);
      if (!access.allowed) {
        const payload: ApiError = {
          error: {
            code: access.authenticated ? "ACCOUNT_TRIAL_LIMIT_REACHED" : "SIGN_IN_REQUIRED",
            message: access.authenticated
              ? "This initial version has a three-question account limit. Enter a referral code to continue, or watch for higher limits in future plans."
              : "Your two-question preview is complete. Sign in to continue.",
            recoverable: false,
          },
        };
        return c.json(payload, 402);
      }
      const timings = new Timings();
      const turn = createTurn(body.turnId, body.sessionId);
      // Memory is keyed off the reader, not the raw transport id: an authed
      // account id wins (durable across devices), then the profile's durable
      // userId, then the bare session. Computed once so the care path and the
      // answer path (and every memory call within each) agree on exactly the
      // same key. Resolved in run() before anything touches memory.
      let memoryIdentity: MemoryIdentity;
      const memoryIdentityPromise = memoryIdentityFromRequest(c, body.profile);
      const logger = log.child({
        turnId: body.turnId,
        sessionId: body.sessionId,
        fromFollowup: body.fromFollowup,
      });

      /**
       * One controller for the whole turn. The client's signal feeds INTO it and
       * it is passed down to the rewriter, the retriever and the LLM, so an
       * abort tears down the upstream Groq request rather than merely stopping
       * us reading it — otherwise a cancelled turn keeps generating, keeps
       * burning the free-tier rate limit, and keeps a socket open.
       */
      const turnAbort = new AbortController();
      const clientSignal = c.req.raw.signal;
      const onClientAbort = (): void => {
        if (!turnAbort.signal.aborted) turnAbort.abort(clientSignal.reason);
      };

      const channel = new SseChannel(onClientAbort);
      clientSignal.addEventListener("abort", onClientAbort, { once: true });
      if (clientSignal.aborted) onClientAbort();

      /**
       * Buffer FIRST, wire SECOND. A resume replays the buffer, so if the wire
       * could ever get a frame the buffer did not, a reconnect would silently
       * drop it. This is the only place events are allowed to leave.
       */
      const emit = (event: StreamEvent): void => {
        const sequenced = appendEvent(turn, event);
        channel.write(encodeSSE(sequenced.seq, sequenced.event));
      };
      const emitStage = (stage: Stage, detail?: string): void => {
        emit({ type: "stage", stage, detail });
      };

      let firstTokenMs: number | null = null;
      const markFirstToken = (): void => {
        if (firstTokenMs !== null) return;
        firstTokenMs = timings.elapsed;
        timings.set("firstToken", firstTokenMs);
      };

      const heartbeat = setInterval(() => {
        if (channel.closed) return;
        // Retrieval plus a slow first token can be several silent seconds; a
        // comment frame keeps an idle proxy from dropping the connection.
        if (channel.idleMs >= HEARTBEAT_MS) channel.write(encodeSSEComment("keepalive"));
      }, HEARTBEAT_TICK_MS);
      heartbeat.unref();

      /** Drive the model, forwarding each chunk and the text assembled so far. */
      const streamLlm = async (
        messages: LlmMessage[],
        onDelta: (chunk: string, assembled: string) => void,
      ): Promise<{ text: string; usage: LlmUsage }> => {
        const llm = getLlm();
        // Manual iteration, not `for await`: the usage totals arrive as the
        // generator's RETURN value, and for-await throws it away.
        const stream = llm.stream({ messages, signal: turnAbort.signal });
        let text = "";
        for (;;) {
          if (turnAbort.signal.aborted) {
            // Close the generator so the provider stream is torn down and its
            // finally blocks run, instead of leaving it suspended forever.
            await stream.return(zeroUsage(llm.model)).catch(() => undefined);
            return { text, usage: zeroUsage(llm.model) };
          }
          const next = await stream.next();
          if (next.done === true) return { text, usage: next.value };
          if (next.value.length === 0) continue;
          text += next.value;
          onDelta(next.value, text);
        }
      };

      const emitDone = (usage: Usage, extraTimings: Record<string, number>): void => {
        timings.set("total", timings.elapsed);
        emit({
          type: "done",
          messageId: newId("msg"),
          usage,
          timings: { ...extraTimings, ...timings.snapshot() },
        });
      };

      /**
       * THE CARE BYPASS IS THE FEATURE, not a safeguard bolted onto the normal
       * path. Someone saying they want to die is not a retrieval query, and the
       * worst possible response is a scripture card, an inline citation chip and
       * three suggested follow-up readings. So: no retrieval, no sources, no
       * citations, no verse cards, no follow-ups — a single stage event, the
       * words, and done. Everything after this branch is unreachable for them.
       */
      const runCarePath = async (resources: SupportResource[]): Promise<void> => {
        emitStage("generating");
        const { text, usage } = await phase("LLM_FAILED", () =>
          streamLlm(
            // Only `name` crosses over from the profile here — see the comment
            // on buildCareMessages for why the rest of it stays out.
            buildCareMessages({
              question: body.message,
              resources,
              name: body.profile?.name,
              language: body.language,
            }),
            (chunk) => {
              markFirstToken();
              emit({ type: "delta", text: chunk });
            },
          ),
        );
        if (turnAbort.signal.aborted) return;

        // Crisis disclosures are deliberately not retained as conversational
        // memory. The current chat history is enough for an immediate follow-up;
        // a highly sensitive statement must not silently become durable data.
        emitDone({ ...usage, fabricatedRefs: [] }, {});
      };

      const runAnswerPath = async (): Promise<void> => {
        // Cached after boot, so effectively free — kicked off here anyway so it
        // overlaps rewriting and retrieval. A failure degrades the system prefix
        // rather than failing the turn, hence the inline catch (which also keeps
        // it from becoming an unhandled rejection while we are busy elsewhere).
        const chaptersPromise: Promise<ChapterSummary[]> = fetchChapters().catch(
          (err: unknown) => {
            logger.warn("chat: chapter index unavailable", { err: describe(err) });
            return [];
          },
        );

        /* ── 2. rewrite ── */
        let effectiveQuery = body.message;
        // Announce the stage only when a rewrite is even possible: with no prior
        // turns there is no anaphora to resolve, and the event would be a
        // flicker in the UI describing work that never happened.
        if (body.history.length > 0) emitStage("rewriting");
        try {
          const rewritten = await rewriteQuery({
            query: body.message,
            history: body.history,
            signal: turnAbort.signal,
          });
          timings.set("rewrite", rewritten.ms);
          if (
            !rewritten.skipped &&
            rewritten.rewritten.trim().length > 0 &&
            rewritten.rewritten !== rewritten.original
          ) {
            effectiveQuery = rewritten.rewritten;
            // Never shown in the conversation. The debug panel needs it because
            // a surprising source rail otherwise looks like a retrieval bug
            // instead of a resolved pronoun.
            emit({
              type: "rewrite",
              original: rewritten.original,
              rewritten: rewritten.rewritten,
            });
          }
        } catch (err) {
          if (turnAbort.signal.aborted) throw err;
          // The rewriter is an optimisation. Losing it costs recall on a
          // follow-up question; failing the turn over it costs the answer.
          logger.warn("chat: rewrite failed, using the raw question", { err: describe(err) });
        }

        /* ── 3. retrieval ── */
        const stopRetrieve = timings.start("retrieve");
        const result = await phase("EMBED_FAILED", () =>
          retrieve({
            query: effectiveQuery,
            sessionId: body.sessionId,
            signal: turnAbort.signal,
            onStage: (stage, detail) => emitStage(stage, detail),
          }),
        );
        stopRetrieve();
        if (turnAbort.signal.aborted) return;

        /* ── 4. SOURCES, BEFORE THE FIRST DELTA ── */
        // Non-negotiable ordering. The verse rail must already be on screen,
        // animating in, while the prose is still arriving: a citation chip in
        // the first sentence has to have a card to link to, and nobody should
        // wait for a finished answer to see what Jeewan is reading. Everything
        // between here and the first delta is therefore kept to cached work.
        emit({
          type: "sources",
          verses: result.verses,
          turns: result.turns,
          strategy: result.strategy,
          weak: result.weak,
        });
        timings.set("sources", timings.elapsed);

        const chapters = await chaptersPromise;
        const memory = await compactMemory(memoryIdentity, body.language).catch((err: unknown) => {
          logger.warn("chat: memory read failed", { err: describe(err) });
          return "";
        });

        /* ── 5 & 6 & 7. generate, cite as we go, validate every ref ── */
        const scanner = createCitationScanner(
          allowedRefs(result),
          (ref, charIndex) => emit({ type: "citation", ref, charIndex }),
          (ref) =>
            logger.warn("chat: model cited a ref that was never retrieved", {
              ref,
              strategy: result.strategy,
            }),
        );

        emitStage("generating");
        const stopGenerate = timings.start("generate");
        const { text: answerText, usage: llmUsage } = await phase("LLM_FAILED", () =>
          streamLlm(
            buildJevanMessages({
              chapters,
              result,
              memory,
              question: body.message,
              profile: body.profile,
              language: body.language,
            }),
            (chunk, assembled) => {
              markFirstToken();
              emit({ type: "delta", text: chunk });
              // Scan AFTER the delta is on the wire. A citation's charIndex must
              // point into text the client already holds, or the inline chip has
              // nothing to anchor to.
              scanner.scan(assembled, false);
            },
          ),
        );
        stopGenerate();
        // Flush a ref sitting flush against the end of the answer, which was
        // held back mid-stream because it might still have grown.
        scanner.scan(answerText, true);
        if (turnAbort.signal.aborted) return;

        /* ── 8. follow-ups ── */
        const stopFollowups = timings.start("followups");
        try {
          const llm = getLlm();
          const followup = await llm.complete({
            messages: buildFollowupMessages({
              question: body.message,
              answer: answerText,
              result,
              language: body.language,
            }),
            signal: turnAbort.signal,
            // The fast model: never user-visible prose, so latency beats
            // eloquence. Its tokens are deliberately NOT folded into the
            // reported usage — Usage names one model, and mixing an 8B model's
            // counts into a 70B model's would make the number meaningless.
            model: llm.fastModel,
            maxTokens: 220,
            temperature: 0.6,
          });
          const items = parseFollowups(followup.text);
          if (items.length > 0) emit({ type: "followups", items });
        } catch (err) {
          // Chips are a nicety. Losing them must never lose the answer that is
          // already fully streamed to the user.
          if (!turnAbort.signal.aborted) {
            logger.warn("chat: follow-up generation failed", { err: describe(err) });
          }
        }
        stopFollowups();
        if (turnAbort.signal.aborted) return;

        /* ── 9. memory, then done with real numbers ── */
        await recordTurn(memoryIdentity, {
          question: body.message,
          refs: scanner.cited,
          language: body.language,
        }).catch((err: unknown) => logger.warn("chat: memory write failed", { err: describe(err) }));

        // Retrieval's own internal timings are namespaced so they cannot collide
        // with the turn-level milestones the debug panel charts.
        const retrievalTimings: Record<string, number> = {};
        for (const [label, ms] of Object.entries(result.timings)) {
          retrievalTimings[`retrieval.${label}`] = ms;
        }
        retrievalTimings["retrieval.speculativeHit"] = result.speculativeHit ? 1 : 0;

        const usage: Usage = { ...llmUsage, fabricatedRefs: scanner.fabricated };
        if (usage.fabricatedRefs.length > 0) {
          logger.warn("chat: fabricated refs suppressed", { refs: usage.fabricatedRefs });
        }
        emitDone(usage, retrievalTimings);
      };

      const run = async (): Promise<void> => {
        try {
          // The authed lookup is a (small) DB read; resolve it before anything
          // that touches memory so care/answer paths share one key.
          memoryIdentity = await memoryIdentityPromise;

          // Flush the response head immediately. Some proxies (and some
          // browsers) hold a response until the first bytes arrive, which would
          // put every stage event behind that delay.
          channel.write(encodeSSEComment("open"));

          /* ── 1. safety, before anything else touches the corpus ── */
          const safety = assessSafety(body.message, env.CARE_DEFAULT_REGION);
          if (safety.verdict === "crisis") {
            logger.info("chat: care path engaged", {
              matched: safety.matched,
              resources: safety.resources.length,
            });
            await runCarePath(safety.resources);
            return;
          }
          if (safety.verdict === "distress") {
            // Not a bypass: the question is answered normally, but knowing the
            // verdict fired is what makes tone regressions traceable later.
            logger.info("chat: distress signal noted", { matched: safety.matched });
          }
          await runAnswerPath();
        } catch (err) {
          const source = err instanceof PhaseError ? err.source : err;
          const fallback: ErrorCode = err instanceof PhaseError ? err.fallback : "INTERNAL";

          if (turnAbort.signal.aborted || isAbortError(source)) {
            // A cancellation is not a failure. No error event: the buffer would
            // replay it on resume, and the client asked for this.
            logger.info("chat: turn cancelled", {
              events: turn.events.length,
              elapsedMs: Math.round(timings.elapsed),
            });
            return;
          }

          const classified = classifyError(source, fallback);
          logger.error("chat: turn failed", {
            code: classified.code,
            err: describe(source),
          });
          // An exception must never escape as an HTTP 500: the response head
          // went out long ago, so the only honest failure channel is a typed
          // error frame on the stream itself.
          emit({
            type: "error",
            code: classified.code,
            message: classified.message,
            recoverable: classified.recoverable,
          });
        } finally {
          clearInterval(heartbeat);
          clientSignal.removeEventListener("abort", onClientAbort);
          // Always both, on every exit: an open turn strands reattached readers,
          // and an open stream strands the client's reader.
          finishTurn(turn);
          channel.close();
        }
      };

      void run();
      return c.body(channel.body, 200, SSE_HEADERS);
    },
  )
  .get("/:turnId/stream", (c) => {
    const turnId = c.req.param("turnId");
    /*
     * The cursor arrives one of two ways and both are load-bearing:
     *   - `Last-Event-ID` is set automatically by EventSource when the BROWSER
     *     reconnects on its own.
     *   - `?lastEventId=` is the only option when the CLIENT reattaches
     *     deliberately (after a reload, or from a second tab), because
     *     EventSource cannot set request headers at all.
     * Neither alone covers every real reconnect, so both are supported.
     */
    const lastEventId = parseCursor(
      c.req.header("Last-Event-ID") ?? c.req.query("lastEventId"),
    );
    const claimedSession = c.req.header("X-Session-Id") ?? c.req.query("sessionId") ?? null;
    const turn = getTurn(turnId);
    const logger = log.child({ turnId, resumeFrom: lastEventId });

    if (turn === null || (claimedSession !== null && claimedSession !== turn.sessionId)) {
      // A session mismatch is answered identically to a miss: confirming that a
      // turnId exists but belongs to someone else is itself a disclosure.
      // Delivered as an SSE frame rather than a 404 because EventSource surfaces
      // a non-2xx as an opaque connection error with no body to read.
      logger.info("chat: resume miss", { known: turn !== null });
      const miss = new SseChannel(() => undefined);
      miss.write(
        encodeSSE(lastEventId + 1, {
          type: "error",
          code: "TURN_NOT_FOUND",
          message: USER_MESSAGE.TURN_NOT_FOUND,
          recoverable: false,
        }),
      );
      miss.close();
      return c.body(miss.body, 200, SSE_HEADERS);
    }

    const clientSignal = c.req.raw.signal;
    let unsubscribe: (() => void) | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let released = false;

    const release = (): void => {
      if (released) return;
      released = true;
      if (poll !== null) clearInterval(poll);
      if (unsubscribe !== null) unsubscribe();
      clientSignal.removeEventListener("abort", release);
      channel.close();
    };

    const channel = new SseChannel(release);

    let lastDelivered = lastEventId;
    const deliver = (e: SequencedEvent): void => {
      // Guards against handing the same frame over twice if a replay and a live
      // notification ever overlap.
      if (e.seq <= lastDelivered) return;
      lastDelivered = e.seq;
      channel.write(encodeSSE(e.seq, e.event));
    };

    // Replay, check completion and subscribe in ONE synchronous block.
    // appendEvent is synchronous, so with no await in between there is no window
    // in which the producer could emit an event that neither path delivers.
    for (const e of eventsAfter(turn, lastEventId)) deliver(e);

    if (turn.done) {
      // Finished turn: the replay above was the entire remaining stream.
      channel.close();
      return c.body(channel.body, 200, SSE_HEADERS);
    }

    unsubscribe = subscribe(turn, deliver);

    let ticks = 0;
    poll = setInterval(() => {
      if (channel.closed) {
        release();
        return;
      }
      if (turn.done) {
        // Belt and braces: everything should already have arrived through the
        // subscription, but flush by sequence number before closing so a resume
        // can never end one frame short of the truth.
        for (const e of eventsAfter(turn, lastDelivered)) deliver(e);
        release();
        return;
      }
      ticks += 1;
      if (ticks * RESUME_POLL_MS >= HEARTBEAT_MS) {
        ticks = 0;
        if (channel.idleMs >= HEARTBEAT_MS) channel.write(encodeSSEComment("keepalive"));
      }
    }, RESUME_POLL_MS);
    poll.unref();

    clientSignal.addEventListener("abort", release, { once: true });
    if (clientSignal.aborted) release();

    return c.body(channel.body, 200, SSE_HEADERS);
  });
