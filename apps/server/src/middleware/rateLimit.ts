import type { Context, MiddlewareHandler } from "hono";
import type { ApiError } from "@jevan/shared";
import { env } from "../env.js";
import { LRU } from "../lib/lru.js";

/**
 * Per-session fixed-window rate limiting, bounded by an LRU so a flood of
 * distinct session ids cannot exhaust memory.
 *
 * Deliberately generous: speculative retrieval fires while the reader is still
 * typing, so a limit tuned for "one request per question" would throttle the
 * feature that makes the app feel fast.
 */

interface Window {
  count: number;
  resetAt: number;
}

const buckets = new LRU<string, Window>(5000);

function clientKey(c: Context): string {
  const session = c.req.header("x-session-id");
  if (session !== undefined && session.length > 0) return `s:${session}`;
  const forwarded = c.req.header("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim();
  return `ip:${ip ?? c.req.header("x-real-ip") ?? "unknown"}`;
}

export function rateLimit(kind: "chat" | "general" | "auth"): MiddlewareHandler {
  const max =
    kind === "chat"
      ? env.RATE_LIMIT_MAX_CHATS
      : kind === "auth"
        ? env.RATE_LIMIT_MAX_AUTH
        : env.RATE_LIMIT_MAX_REQUESTS;
  const windowMs = env.RATE_LIMIT_WINDOW_MS;

  return async (c, next) => {
    const key = `${kind}:${clientKey(c)}`;
    const nowMs = Date.now();
    const existing = buckets.get(key);

    if (existing === undefined || existing.resetAt <= nowMs) {
      buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
      return next();
    }

    if (existing.count >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000));
      const body: ApiError = {
        error: {
          code: "RATE_LIMITED",
          message: "You're going a little fast for Jevan. Give it a moment.",
          recoverable: true,
        },
      };
      return c.json(body, 429, { "Retry-After": String(retryAfterSec) });
    }

    existing.count += 1;
    buckets.set(key, existing);
    return next();
  };
}
