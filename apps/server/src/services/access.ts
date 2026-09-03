import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { env } from "../env.js";
import { readCookie } from "../lib/cookie.js";
import { LRU } from "../lib/lru.js";
import { authedUserId } from "../routes/auth.js";
import { claimReferralCode, consumeAccountTrialQuestion } from "./firebase.js";

type Bucket = { count: number; resetAt: number; turnIds: Set<string> };
const questions = new LRU<string, Bucket>(5000);
const COOKIE_TTL_MS = 1000 * 60 * 60 * 24 * 365;

function secret(): string | null {
  return env.ACCESS_COOKIE_SECRET;
}

function signature(value: string): string | null {
  const key = secret();
  return key === null ? null : createHmac("sha256", key).update(value).digest("base64url");
}

function accountKey(userId: string): string {
  return createHash("sha256").update(userId).digest("base64url");
}

function hasReferralGrant(c: Context, userId: string): boolean {
  const raw = readCookie(c, env.ACCESS_COOKIE_NAME);
  if (raw === null) return false;
  const [value, owner, sig] = raw.split(".");
  if (!value || !owner || !sig || !/^\d+$/.test(value)) return false;
  if (owner !== accountKey(userId)) return false;
  const expires = Number(value);
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = signature(`${value}.${owner}`);
  if (expected === null) return false;
  return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export async function consumeQuestion(c: Context, sessionId: string, turnId: string): Promise<{ allowed: boolean; authenticated: boolean }> {
  const userId = await authedUserId(c);
  const authenticated = userId !== null;
  if (userId !== null) {
    if (hasReferralGrant(c, userId)) return { allowed: true, authenticated: true };
    const allowed = await consumeAccountTrialQuestion(userId, turnId, env.TRIAL_AUTH_LIMIT);
    return { allowed, authenticated: true };
  }

  const key = `session:${sessionId}`;
  const limit = env.TRIAL_ANONYMOUS_LIMIT;
  const existing = questions.get(key);
  const now = Date.now();
  const bucket = existing && existing.resetAt > now
    ? existing
    : { count: 0, resetAt: now + COOKIE_TTL_MS, turnIds: new Set<string>() };
  // A transport retry of the same logical turn must not spend another question.
  if (bucket.turnIds.has(turnId)) return { allowed: true, authenticated };
  if (bucket.count >= limit) return { allowed: false, authenticated };
  bucket.count += 1;
  bucket.turnIds.add(turnId);
  questions.set(key, bucket);
  return { allowed: true, authenticated };
}

export async function redeemReferral(code: string, userId: string): Promise<string | null> {
  if (secret() === null) return null;
  const normalise = (value: string): string => value.trim().replace(/^['"]|['"]$/g, "").toUpperCase();
  const configured = (env.REFERRAL_CODES ?? "").split(",").map(normalise).filter(Boolean);
  const candidate = normalise(code);
  if (configured.length === 0 || !configured.includes(candidate)) return null;
  const codeHash = createHash("sha256").update(candidate).digest("base64url");
  if (!(await claimReferralCode(userId, codeHash))) return null;
  const value = String(Date.now() + COOKIE_TTL_MS);
  const owner = accountKey(userId);
  const sig = signature(`${value}.${owner}`);
  return sig === null ? null : `${value}.${owner}.${sig}`;
}

export function referralIsConfigured(): boolean {
  return secret() !== null && (env.REFERRAL_CODES ?? "").split(",").some((value) => value.trim().length > 0);
}

export function accessCookie(token: string, secure = false): string {
  return `${env.ACCESS_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(COOKIE_TTL_MS / 1000)}${secure ? "; Secure" : ""}`;
}
