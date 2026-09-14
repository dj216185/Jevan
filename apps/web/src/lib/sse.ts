import {
  parseStreamEvent,
  type ChatRequest,
  type ErrorCode,
  type StreamEvent,
} from "@jevan/shared";
import { API_BASE, getSessionId, readApiError } from "./rpc.js";

/* ═══════════════════════════════════════════════════════════════════════════
   THE STREAMING CLIENT

   EventSource can only issue a GET, and the chat turn is a POST with a body, so
   the SSE framing is parsed by hand here: fetch, a ReadableStream reader, and an
   incremental buffer. The request body is still typed — `ChatRequest` comes from
   @jevan/shared, the same schema the server validates with — so this file being
   hand-rolled transport does not cost any of the coupling that rpc.ts buys.

   RESUMABILITY IS THE POINT OF ALL THE MACHINERY BELOW.

   Every frame carries a monotonic per-turn `id:`. If the connection dies
   mid-answer — a tunnel, a tab throttle, a proxy idling out — the reader simply
   ends without a `done` or `error` event. That is indistinguishable from success
   unless you track it, so it is tracked: the last dispatched id is remembered
   and the stream is reattached with GET /api/chat/:turnId/stream, which replays
   everything after it. The user sees a brief "reconnecting" and then the rest of
   their answer, instead of a half-finished paragraph that never completes.
   ═══════════════════════════════════════════════════════════════════════════ */

export interface StreamHandlers {
  onEvent: (event: StreamEvent) => void;
  onReconnecting: (reconnecting: boolean) => void;
  onDone: () => void;
  onFatal: (code: string, message: string) => void;
}

/**
 * Reconnect ladder. Four rungs, then we stop: past ~7s of silence the honest
 * thing is to tell the reader the answer was lost rather than keep a spinner
 * alive. The array length IS the attempt limit — with noUncheckedIndexedAccess
 * an out-of-range rung is `undefined`, so "give up" falls out of the lookup.
 */
const RECONNECT_BACKOFF_MS: readonly number[] = [400, 900, 2000, 4000];

const RECONNECT_EXHAUSTED: { code: ErrorCode; message: string } = {
  code: "INTERNAL",
  message:
    "The connection dropped and this answer could not be resumed. Ask again and Jeewan will pick up where you left off.",
};

const STREAM_UNREADABLE: { code: ErrorCode; message: string } = {
  code: "INTERNAL",
  message: "Jeewan's server accepted the question but sent no answer stream.",
};

/** Mutable position within one logical turn, carried across reconnects. */
interface StreamCursor {
  /** Highest SSE id whose event was successfully dispatched to the handlers. */
  lastEventId: number;
  /** True while the ladder is running, so onReconnecting fires once per gap. */
  reconnecting: boolean;
  /** Rungs consumed. Reset to zero as soon as events flow again. */
  attempt: number;
}

/**
 * How one physical connection ended.
 * `truncated` is the interesting one: bytes stopped arriving without the server
 * ever saying it was finished, which is precisely when a reattach is warranted.
 */
type ReadOutcome = "complete" | "server-error" | "truncated" | "aborted";

/* ──────────────────────────── Frame parsing ──────────────────────────── */

/**
 * Parse and dispatch one complete SSE frame.
 * Returns a terminal outcome when the frame ends the turn, otherwise null.
 */
function dispatchFrame(
  frame: string,
  handlers: StreamHandlers,
  cursor: StreamCursor,
): "complete" | "server-error" | null {
  let data: string | null = null;
  let frameId: number | null = null;

  for (const line of frame.split("\n")) {
    // A frame beginning with ":" is a comment — our heartbeat, sent to stop
    // proxies from idling out a stream that is legitimately thinking.
    if (line === "" || line.startsWith(":")) continue;

    const sep = line.indexOf(":");
    const field = sep === -1 ? line : line.slice(0, sep);
    const rawValue = sep === -1 ? "" : line.slice(sep + 1);
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;

    if (field === "data") {
      // Multiple data lines in one frame join with a newline, per the spec.
      data = data === null ? value : `${data}\n${value}`;
    } else if (field === "id") {
      const seq = Number(value);
      if (Number.isFinite(seq)) frameId = seq;
    }
    // `event:` is ignored: the discriminant lives inside the payload, and
    // trusting two sources for it invites them to disagree. `retry:` is ignored
    // because the backoff ladder above is the client's decision to make.
  }

  if (data === null) return null;

  const event = parseStreamEvent(data);
  // A malformed or unrecognised payload is dropped, never thrown. One bad frame
  // must not take down a stream that is otherwise mid-answer and healthy.
  if (event === null) return null;

  if (cursor.reconnecting) {
    cursor.reconnecting = false;
    // Events are flowing again, so the ladder starts fresh. Without this reset a
    // long answer over a flaky connection would exhaust its four rungs across
    // several unrelated blips and die on the last one.
    cursor.attempt = 0;
    handlers.onReconnecting(false);
  }

  handlers.onEvent(event);

  // Advanced only after a successful dispatch: if a frame was dropped as
  // malformed, leaving the cursor behind it means a reattach replays it and the
  // client gets a second chance at the same bytes.
  if (frameId !== null) cursor.lastEventId = frameId;

  if (event.type === "done") return "complete";
  // An `error` event is terminal but NOT fatal transport: it already reached the
  // store through onEvent, carrying the `recoverable` flag that onFatal cannot
  // express. Reporting it twice would show the reader two errors for one fault.
  if (event.type === "error") return "server-error";
  return null;
}

/** Read frames off one response body until it ends, one way or another. */
async function readEventStream(
  res: Response,
  handlers: StreamHandlers,
  cursor: StreamCursor,
  signal: AbortSignal,
): Promise<ReadOutcome> {
  const body = res.body;
  if (body === null) return "truncated";

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      // Decoded chunk by chunk with stream: true so a multi-byte character
      // straddling two network chunks is not mangled. Buffering the whole
      // response would also throw away the entire per-token reading experience.
      buffer += decoder.decode(value, { stream: true });
      // CRLF is normalised on the accumulated buffer rather than per chunk, so a
      // "\r\n" split across a chunk boundary still resolves on the next pass.
      buffer = buffer.replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const terminal = dispatchFrame(frame, handlers, cursor);
        if (terminal !== null) return terminal;
        boundary = buffer.indexOf("\n\n");
      }
    }
  } catch (error) {
    if (isAbort(error, signal)) return "aborted";
    // A read that throws mid-body is the flaky-network case, not a server
    // rejection: same treatment as bytes simply stopping.
    return "truncated";
  } finally {
    // Releases the connection immediately when we stopped early on a terminal
    // frame. Already-cancelled and already-errored bodies reject here; harmless.
    void reader.cancel().catch(() => undefined);
  }

  if (signal.aborted) return "aborted";
  // Whatever is left in `buffer` is a frame with no terminating blank line —
  // incomplete by definition, and discarded per the SSE spec.
  return "truncated";
}

/* ─────────────────────────── Connection opening ───────────────────────── */

function streamHeaders(): Record<string, string> {
  return {
    Accept: "text/event-stream",
    // Intermediaries have been known to buffer or cache a text/event-stream
    // GET. Saying so explicitly costs nothing.
    "Cache-Control": "no-cache",
    "X-Session-Id": getSessionId(),
  };
}

function openChatStream(body: ChatRequest, signal: AbortSignal): Promise<Response> {
  return fetch(`${API_BASE}/chat`, {
    method: "POST",
    headers: { ...streamHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    // Same-origin, so the httpOnly auth cookie rides along on the stream.
    credentials: "include",
    signal,
  });
}

function openReattach(
  turnId: string,
  lastEventId: number,
  signal: AbortSignal,
): Promise<Response> {
  const url = `${API_BASE}/chat/${encodeURIComponent(turnId)}/stream?lastEventId=${encodeURIComponent(String(lastEventId))}`;
  return fetch(url, {
    method: "GET",
    headers: {
      ...streamHeaders(),
      // The position is sent twice, in the query string AND the header, and the
      // server accepts either. A browser sets Last-Event-ID itself when a native
      // EventSource reconnects and forbids scripts from setting it there, so the
      // header is the only channel in that path; the query string is the only
      // channel that survives a proxy which strips unknown request headers.
      "Last-Event-ID": String(lastEventId),
    },
    // A resume must never be served from the HTTP cache.
    cache: "no-store",
    credentials: "include",
    signal,
  });
}

/* ────────────────────────────── The driver ───────────────────────────── */

function isAbort(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

/** A cancellable sleep. An abort during backoff resolves at once. */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    let timer = 0;
    const finish = (): void => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    timer = window.setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** Consume a rung of the ladder. False means stop: exhausted or aborted. */
async function waitForReconnect(
  handlers: StreamHandlers,
  cursor: StreamCursor,
  signal: AbortSignal,
): Promise<boolean> {
  const wait = RECONNECT_BACKOFF_MS[cursor.attempt];
  if (wait === undefined) {
    handlers.onFatal(RECONNECT_EXHAUSTED.code, RECONNECT_EXHAUSTED.message);
    return false;
  }
  cursor.attempt += 1;
  if (!cursor.reconnecting) {
    cursor.reconnecting = true;
    handlers.onReconnecting(true);
  }
  await delay(wait, signal);
  return !signal.aborted;
}

/**
 * Drive one logical turn across however many physical connections it takes.
 * `initialOpen` is the POST for a fresh turn and a reattach for a resume; every
 * subsequent attempt is a reattach from wherever the cursor got to.
 */
async function driveStream(
  initialOpen: () => Promise<Response>,
  turnId: string,
  handlers: StreamHandlers,
  cursor: StreamCursor,
  signal: AbortSignal,
): Promise<void> {
  let open = initialOpen;
  let everOpened = false;

  for (;;) {
    if (signal.aborted) return;

    let res: Response;
    try {
      res = await open();
    } catch (error) {
      // An abort is a normal outcome — the reader pressed stop, or the component
      // unmounted. Resolve quietly; onFatal here would be a lie.
      if (isAbort(error, signal)) return;
      if (!(await waitForReconnect(handlers, cursor, signal))) return;
      // If the very first request never reached the server, there is no buffered
      // turn to reattach to and a reattach would 404. Re-issuing the original
      // POST is both safe (nothing was delivered) and the only thing that works.
      if (everOpened || cursor.lastEventId > 0) {
        open = () => openReattach(turnId, cursor.lastEventId, signal);
      }
      continue;
    }

    if (!res.ok) {
      // A status code is the server speaking, not the network failing: it is
      // authoritative. Rate limits, a bad request and an expired turn buffer all
      // arrive this way, and retrying any of them just repeats the refusal.
      const failure = await readApiError(res);
      handlers.onFatal(failure.code, failure.message);
      return;
    }
    everOpened = true;

    const outcome = await readEventStream(res, handlers, cursor, signal);
    if (outcome === "complete") {
      handlers.onDone();
      return;
    }
    // "aborted": silent by contract. "server-error": already delivered as an
    // event, and the store owns the rest of that story.
    if (outcome === "aborted" || outcome === "server-error") return;

    if (cursor.lastEventId === 0 && !everOpened) {
      handlers.onFatal(STREAM_UNREADABLE.code, STREAM_UNREADABLE.message);
      return;
    }
    if (!(await waitForReconnect(handlers, cursor, signal))) return;
    open = () => openReattach(turnId, cursor.lastEventId, signal);
  }
}

/* ─────────────────────────────── Public API ──────────────────────────── */

/**
 * Start a chat turn and stream its events.
 *
 * Resolves when the turn is finished, aborted, or has failed in a way already
 * reported through the handlers — it never rejects, so callers do not need a
 * try/catch around the happy path of asking a question.
 */
export async function startChatStream(
  body: ChatRequest,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const cursor: StreamCursor = { lastEventId: 0, reconnecting: false, attempt: 0 };
  await driveStream(
    () => openChatStream(body, signal),
    // The turn id is client-generated precisely so a resume is possible before
    // the server has told us anything at all.
    body.turnId,
    handlers,
    cursor,
    signal,
  );
}

/**
 * Rejoin a turn that is already running server-side — after a reload, or when a
 * backgrounded tab comes back. Events after `lastEventId` are replayed from the
 * server's turn buffer, so nothing already rendered is rendered twice.
 */
export async function reattachChatStream(
  turnId: string,
  lastEventId: number,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const cursor: StreamCursor = { lastEventId, reconnecting: false, attempt: 0 };
  await driveStream(
    () => openReattach(turnId, cursor.lastEventId, signal),
    turnId,
    handlers,
    cursor,
    signal,
  );
}
