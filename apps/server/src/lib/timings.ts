import { performance } from "node:perf_hooks";

/** Monotonic clock. Never Date.now() for durations — it can jump backwards. */
export function now(): number {
  return performance.now();
}

/**
 * Real measured durations. These numbers go straight into the `done` event and
 * the debug panel, so nothing here may ever be estimated or synthesised — a
 * fabricated timing is a lie about latency.
 */
export class Timings {
  private readonly t0 = now();
  private readonly values = new Map<string, number>();

  /** Returns a stop function; call it when the span ends. */
  start(label: string): () => void {
    const started = now();
    return () => {
      this.values.set(label, now() - started);
    };
  }

  /** Milliseconds from construction to this call — for "time to first token". */
  mark(label: string): void {
    this.values.set(label, now() - this.t0);
  }

  set(label: string, ms: number): void {
    this.values.set(label, ms);
  }

  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of this.values) out[k] = Math.round(v * 100) / 100;
    out["total"] = Math.round((now() - this.t0) * 100) / 100;
    return out;
  }

  get elapsed(): number {
    return now() - this.t0;
  }
}
