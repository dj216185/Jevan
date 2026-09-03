import {
  SPECULATIVE_MIN_CHARS,
  normaliseQuery,
  type SpeculateResponse,
} from "@jevan/shared";
import { now } from "../lib/timings.js";
import { log } from "../logger.js";
import { takeSpeculative, warmSpeculative } from "./retrieve.js";

/**
 * Speculative retrieval, guarded per session.
 *
 * The retrieval itself lives in retrieve.ts (warmSpeculative writes into the
 * speculative cache; takeSpeculative claims an entry when the real turn starts).
 * What this module adds is back-pressure: a fast typist emitting a debounced
 * keystroke every SPECULATIVE_DEBOUNCE_MS would otherwise have five or six
 * embedding calls and hybrid searches in flight at once, each destined to be
 * thrown away by the next one. One in-flight run per session, and the newest
 * partial always wins — it is the one closest to what the user will send.
 *
 * takeSpeculative is re-exported so the chat path has a single import site for
 * everything speculative.
 */

export { takeSpeculative };

interface InFlight {
  controller: AbortController;
  /** Normalised partial, so identical debounce ticks share one run. */
  key: string;
  promise: Promise<SpeculateResponse>;
}

const inFlight = new Map<string, InFlight>();

/** A run that warmed nothing. Reported honestly rather than as a fake warm. */
function idle(ms: number): SpeculateResponse {
  return { warmed: false, strategy: null, verseCount: 0, ms };
}

export async function speculate(
  sessionId: string,
  partial: string,
): Promise<SpeculateResponse> {
  const query = partial.trim();

  // Below this length the partial is noise ("what is th"), and whatever it
  // warmed would be evicted or superseded long before it could be claimed.
  if (query.length < SPECULATIVE_MIN_CHARS) return idle(0);

  const key = normaliseQuery(query);
  const prior = inFlight.get(sessionId);

  if (prior) {
    // The same partial arriving twice (a retry, or two tabs on one session) is
    // one piece of work, not two.
    if (prior.key === key) return prior.promise;

    // Supersede. warmSpeculative takes no signal, so work already handed to the
    // embedder cannot be recalled — but aborting still does the thing that
    // matters: it releases the superseded caller's HTTP request immediately
    // instead of parking it behind a retrieval nobody wants the answer to any
    // more, which is what actually stops requests stacking up on a fast typist.
    prior.controller.abort();
  }

  const controller = new AbortController();
  const startedAt = now();

  const work: Promise<SpeculateResponse> = warmSpeculative(query, sessionId).then((result) => ({
    warmed: true,
    strategy: result.strategy,
    verseCount: result.verses.length,
    ms: now() - startedAt,
  }));

  const promise = Promise.race([work, superseded(controller.signal, startedAt)]).catch(
    (err: unknown) => {
      // Speculation is pure optimisation: a failure is a log line, never an
      // error the user sees. The real turn will retrieve normally.
      log.debug("speculate: warm failed", {
        sessionId,
        err: err instanceof Error ? err.message : String(err),
      });
      return idle(now() - startedAt);
    },
  );

  // The losing side of the race keeps running; swallow its eventual rejection so
  // it cannot surface as an unhandled rejection, and take the cache warming for
  // free if it does complete.
  work.catch(() => undefined);

  const entry: InFlight = { controller, key, promise };
  inFlight.set(sessionId, entry);

  // Released in a microtask, so this always runs after the set above — and only
  // when the slot is still ours, since a newer partial may already own it.
  const release = (): void => {
    if (inFlight.get(sessionId) === entry) inFlight.delete(sessionId);
  };
  void work.then(release, release);

  return promise;
}

/**
 * Resolves as soon as the run is superseded. Reports `warmed: false` because
 * *this* request never confirmed a warm cache — its successor is the one
 * entitled to make that claim.
 */
function superseded(signal: AbortSignal, startedAt: number): Promise<SpeculateResponse> {
  return new Promise<SpeculateResponse>((resolve) => {
    if (signal.aborted) {
      resolve(idle(now() - startedAt));
      return;
    }
    signal.addEventListener("abort", () => resolve(idle(now() - startedAt)), { once: true });
  });
}
