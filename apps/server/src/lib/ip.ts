import type { Context } from "hono";

/**
 * Safely extracts client IP from request headers (Cloudflare, proxies, x-forwarded-for).
 */
export function getClientIp(c: Context): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf && cf.trim().length > 0) return cf.trim();

  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded && forwarded.trim().length > 0) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length > 0) return first;
  }

  const real = c.req.header("x-real-ip");
  if (real && real.trim().length > 0) return real.trim();

  return "127.0.0.1";
}
