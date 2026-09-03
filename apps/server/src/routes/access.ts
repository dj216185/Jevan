import { Hono } from "hono";
import { z } from "zod";
import { accessCookie, redeemReferral, referralIsConfigured } from "../services/access.js";
import { env } from "../env.js";
import { authedUserId } from "./auth.js";

function isSameOrigin(c: { req: { header: (name: string) => string | undefined } }): boolean {
  const origin = c.req.header("origin");
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    const host = c.req.header("x-forwarded-host") ?? c.req.header("host");
    const protocol = c.req.header("x-forwarded-proto") ?? url.protocol.slice(0, -1);
    return host !== undefined && url.host === host && url.protocol === `${protocol}:`;
  } catch {
    return false;
  }
}

export const accessRoutes = new Hono()
  .post("/redeem", async (c) => {
    if (!isSameOrigin(c)) return c.json({ error: { code: "BAD_REQUEST", message: "Cross-origin referral redemption refused.", recoverable: false } }, 403);
    const body = await c.req.json().catch(() => null) as { code?: unknown } | null;
    const code = z.string().trim().min(1).max(128).safeParse(body?.code);
    if (!code.success) return c.json({ error: { code: "BAD_REQUEST", message: "Enter a referral code.", recoverable: false } }, 400);
    if (!referralIsConfigured()) return c.json({ error: { code: "AUTH_UNCONFIGURED", message: "Referral access is not configured on this server yet.", recoverable: false } }, 503);
    const userId = await authedUserId(c);
    if (userId === null) return c.json({ error: { code: "NOT_AUTHENTICATED", message: "Sign in before using a referral code.", recoverable: false } }, 401);
    const token = await redeemReferral(code.data, userId);
    if (token === null) return c.json({ error: { code: "BAD_REQUEST", message: "That referral code is not valid.", recoverable: false } }, 403);
    return c.json({ ok: true }, 200, { "Set-Cookie": accessCookie(token, env.NODE_ENV === "production") });
  });
