import type { Context, MiddlewareHandler } from "hono";
import type { ApiError } from "@jevan/shared";
import { env } from "../env.js";
import { LRU } from "../lib/lru.js";
import { getClientIp } from "../lib/ip.js";

/**
 * Fixed-window rate limiting bounded by an LRU so a flood of distinct clients
 * cannot exhaust memory.
 *
 * For chat and auth routes, rate limiting is strictly keyed to the client IP
 * so that header rotation (e.g. forging random x-session-id headers) cannot bypass
 * the 12 req/min chat protection.
 */

interface Window {
  count: number;
  resetAt: number;
}

const buckets = new LRU<string, Window>(10000);

function clientKey(c: Context, kind: "chat" | "general" | "auth"): string {
  const ip = getClientIp(c);
  // Chat and auth routes must always meter strictly by IP:
  if (kind === "chat" || kind === "auth") {
    return `ip:${ip}`;
  }
  const session = c.req.header("x-session-id");
  if (session !== undefined && session.length > 0) {
    return `ip:${ip}:s:${session}`;
  }
  return `ip:${ip}`;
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
    const key = `${kind}:${clientKey(c, kind)}`;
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
          message: "You're going a little fast for Jeewan. Give it a moment.",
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
