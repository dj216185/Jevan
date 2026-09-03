import { log } from "../logger.js";

/**
 * Circuit breaker for the hosted embedding provider.
 *
 * After `threshold` consecutive failures the circuit opens and callers skip the
 * provider entirely, going straight to the local fallback — which is the whole
 * point: a dead provider should cost 0ms, not 2500ms of timeout, on every
 * subsequent request. After `resetMs` it half-opens so the next call probes.
 */
export class CircuitBreaker {
  private failures = 0;
  private lastFailureAt = 0;
  private lastErrorMessage: string | null = null;
  private readonly name: string;
  private readonly threshold: number;
  private readonly resetMs: number;

  constructor(opts: { name: string; threshold: number; resetMs: number }) {
    this.name = opts.name;
    this.threshold = opts.threshold;
    this.resetMs = opts.resetMs;
  }

  get isOpen(): boolean {
    if (this.failures < this.threshold) return false;
    const elapsed = Date.now() - this.lastFailureAt;
    if (elapsed >= this.resetMs) return false; // half-open: allow one probe
    return true;
  }

  get consecutiveFailures(): number {
    return this.failures;
  }

  get lastError(): string | null {
    return this.lastErrorMessage;
  }

  recordSuccess(): void {
    if (this.failures >= this.threshold) {
      log.info("circuit closed", { breaker: this.name });
    }
    this.failures = 0;
    this.lastErrorMessage = null;
  }

  recordFailure(err: unknown): void {
    this.failures += 1;
    this.lastFailureAt = Date.now();
    this.lastErrorMessage = err instanceof Error ? err.message : String(err);
    if (this.failures === this.threshold) {
      log.warn("circuit opened", {
        breaker: this.name,
        failures: this.failures,
        resetMs: this.resetMs,
        error: this.lastErrorMessage,
      });
    }
  }
}
