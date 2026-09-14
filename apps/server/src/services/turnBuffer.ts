import {
  TURN_BUFFER_SIZE,
  TURN_BUFFER_TTL_MS,
  type SequencedEvent,
  type StreamEvent,
} from "@jevan/shared";
import { TTLCache } from "../lib/lru.js";
import { log } from "../logger.js";

/**
 * Turn buffer — the mechanism behind resumability.
 *
 * Every event written to a chat stream is first appended here, then written to
 * the wire. That ordering is the whole guarantee: the buffer is a byte-for-byte
 * record of what the client was sent, so `Last-Event-ID` replay reproduces the
 * stream exactly rather than an approximation of it. A refresh mid-answer, a
 * tunnel on the train, a backgrounded mobile tab — all resume instead of losing
 * the answer.
 *
 * An in-memory TTL/LRU is deliberately sufficient here: Jeewan runs as a single
 * Node process, and a buffered turn is worthless once the process that produced
 * it is gone. THIS MODULE IS THE SEAM where Redis (or any shared log) would go
 * for a multi-instance deployment — the four functions below are the entire
 * surface a sticky-session-free implementation would have to satisfy, and
 * `subscribe` is where a pub/sub channel would replace the local Set.
 */

export interface BufferedTurn {
  turnId: string;
  sessionId: string;
  events: SequencedEvent[];
  done: boolean;
  createdAt: number;
  subscribers: Set<(e: SequencedEvent) => void>;
}

/**
 * Bounded twice over: by count (LRU) and by age (TTL). A turn nobody resumes
 * within TURN_BUFFER_TTL_MS is dead weight — the user has long since moved on.
 */
const turns = new TTLCache<string, BufferedTurn>(TURN_BUFFER_SIZE, TURN_BUFFER_TTL_MS);

export function createTurn(turnId: string, sessionId: string): BufferedTurn {
  const prior = turns.get(turnId);
  if (prior && !prior.done) {
    // A duplicate POST for a turnId already streaming (double-submit, or a
    // client retry that raced its own abort). Release everyone attached to the
    // old turn instead of leaving them waiting on a stream that will never
    // produce another event.
    finishTurn(prior);
    log.warn("turnBuffer: turnId reused while still open", { turnId, sessionId });
  }

  const turn: BufferedTurn = {
    turnId,
    sessionId,
    events: [],
    done: false,
    createdAt: Date.now(),
    subscribers: new Set(),
  };
  turns.set(turnId, turn);
  return turn;
}

export function getTurn(turnId: string): BufferedTurn | null {
  return turns.get(turnId) ?? null;
}

/**
 * Assign the next sequence number, record, then fan out.
 *
 * Sequence numbers start at 1 so that a client which has seen nothing can send
 * `Last-Event-ID: 0` (or omit it, which we read as 0) and receive everything.
 * The counter is derived from the tail rather than kept in a field so that the
 * list and the numbering cannot drift apart.
 *
 * Notification is synchronous: by the time appendEvent returns, every attached
 * reattach stream has already been handed the frame, so a `done` event can be
 * immediately followed by finishTurn without a delivery window in between.
 */
export function appendEvent(turn: BufferedTurn, event: StreamEvent): SequencedEvent {
  const tail = turn.events[turn.events.length - 1];
  const sequenced: SequencedEvent = { seq: (tail?.seq ?? 0) + 1, event };
  turn.events.push(sequenced);

  // Iterate a copy: a subscriber is allowed to unsubscribe from inside its own
  // callback (a reattach stream does exactly that when its socket has gone).
  for (const notify of [...turn.subscribers]) {
    try {
      notify(sequenced);
    } catch (err) {
      // One broken listener must never break the producer or the other
      // listeners; the turn's own stream does not go through this path.
      log.warn("turnBuffer: subscriber threw", {
        turnId: turn.turnId,
        seq: sequenced.seq,
        err: err instanceof Error ? err.message : String(err),
      });
      turn.subscribers.delete(notify);
    }
  }

  return sequenced;
}

/**
 * Mark the turn complete. Reattach streams detect this by polling `done`
 * rather than by a callback, because the subscriber signature carries events
 * only — and a cancelled turn finishes *without* a final event, so there is no
 * frame to piggyback the completion on.
 */
export function finishTurn(turn: BufferedTurn): void {
  turn.done = true;
}

/** Everything the client has not seen. `lastEventId` of 0 means "everything". */
export function eventsAfter(turn: BufferedTurn, lastEventId: number): SequencedEvent[] {
  if (lastEventId <= 0) return [...turn.events];
  return turn.events.filter((e) => e.seq > lastEventId);
}

export function subscribe(turn: BufferedTurn, fn: (e: SequencedEvent) => void): () => void {
  turn.subscribers.add(fn);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    turn.subscribers.delete(fn);
  };
}
