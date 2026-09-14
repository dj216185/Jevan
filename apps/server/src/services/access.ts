import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { env } from "../env.js";
import { readCookie } from "../lib/cookie.js";
import { getClientIp } from "../lib/ip.js";
import { LRU } from "../lib/lru.js";
import { redactSecrets } from "../lib/redact.js";
import { log } from "../logger.js";
import { authedUserId } from "../routes/auth.js";
import { claimReferralCode, consumeAccountTrialQuestion } from "./firebase.js";

type Bucket = { count: number; resetAt: number; turnIds: Set<string> };
const questions = new LRU<string, Bucket>(10000);
const COOKIE_TTL_MS = 1000 * 60 * 60 * 24 * 365;
const ANON_COOKIE_NAME = "jevan_anon";

// Internal server-lifetime key for signing anonymous access cookies even if ACCESS_COOKIE_SECRET is omitted.
const SERVER_BOOT_SECRET = randomBytes(32).toString("hex");

function secret(): string {
  return env.ACCESS_COOKIE_SECRET ?? SERVER_BOOT_SECRET;
}

function signature(value: string, signingSecret = secret()): string {
  return createHmac("sha256", signingSecret).update(value).digest("base64url");
}

function accountKey(userId: string): string {
  return createHash("sha256").update(userId).digest("base64url");
}

function hasReferralGrant(c: Context, userId: string): boolean {
  if (env.ACCESS_COOKIE_SECRET === null) return false;
  const raw = readCookie(c, env.ACCESS_COOKIE_NAME);
  if (raw === null) return false;
  const [value, owner, sig] = raw.split(".");
  if (!value || !owner || !sig || !/^\d+$/.test(value)) return false;
  if (owner !== accountKey(userId)) return false;
  const expires = Number(value);
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = signature(`${value}.${owner}`, env.ACCESS_COOKIE_SECRET);
  if (sig.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

/** Read and verify HMAC-signed anonymous usage count from client cookie. */
function readAnonCookie(c: Context): { count: number; expires: number } | null {
  const raw = readCookie(c, ANON_COOKIE_NAME);
  if (!raw) return null;
  const [countStr, expiresStr, sig] = raw.split(".");
  if (!countStr || !expiresStr || !sig || !/^\d+$/.test(countStr) || !/^\d+$/.test(expiresStr)) {
    return null;
  }
  const count = Number(countStr);
  const expires = Number(expiresStr);
  if (!Number.isFinite(count) || !Number.isFinite(expires) || expires < Date.now()) {
    return null;
  }
  const expected = signature(`${countStr}.${expiresStr}`);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  return { count, expires };
}

function makeAnonCookie(count: number, expires: number, secure = false): string {
  const payload = `${count}.${expires}`;
  const sig = signature(payload);
  const token = `${payload}.${sig}`;
  return `${ANON_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(COOKIE_TTL_MS / 1000)}${secure ? "; Secure" : ""}`;
}

export async function consumeQuestion(
  c: Context,
  sessionId: string,
  turnId: string,
): Promise<{ allowed: boolean; authenticated: boolean }> {
  const userId = await authedUserId(c);
  const authenticated = userId !== null;

  // 1. Authenticated users (account trial limit = 3)
  if (userId !== null) {
    if (hasReferralGrant(c, userId)) return { allowed: true, authenticated: true };

    try {
      const allowed = await consumeAccountTrialQuestion(userId, turnId, env.TRIAL_AUTH_LIMIT);
      return { allowed, authenticated: true };
    } catch (err) {
      log.warn("Firestore access check failed, using resilient in-memory limiter", {
        userIdHash: accountKey(userId),
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });

      // Resilient fallback: Enforce TRIAL_AUTH_LIMIT (3) in memory, never fail open or 500 crash
      const userKey = `user:${accountKey(userId)}`;
      const now = Date.now();
      const existing = questions.get(userKey);
      const bucket = existing && existing.resetAt > now
        ? existing
        : { count: 0, resetAt: now + COOKIE_TTL_MS, turnIds: new Set<string>() };

      if (bucket.turnIds.has(turnId)) return { allowed: true, authenticated: true };
      if (bucket.count >= env.TRIAL_AUTH_LIMIT) return { allowed: false, authenticated: true };

      bucket.count += 1;
      bucket.turnIds.add(turnId);
      questions.set(userKey, bucket);
      return { allowed: true, authenticated: true };
    }
  }

  // 2. Anonymous / Guest visitors (limit = 2)
  // Multi-layer defense: Enforce on BOTH sessionId AND client IP AND signed cookie
  const limit = env.TRIAL_ANONYMOUS_LIMIT;
  const clientIp = getClientIp(c);
  const sessionKey = `session:${sessionId}`;
  const ipKey = `anon_ip:${clientIp}`;
  const now = Date.now();

  const sessionBucket = questions.get(sessionKey);
  const ipBucket = questions.get(ipKey);
  const cookieData = readAnonCookie(c);

  // Retry protection: A transport retry of the same logical turn does not spend another question
  const isRetry =
    (sessionBucket && sessionBucket.turnIds.has(turnId)) ||
    (ipBucket && ipBucket.turnIds.has(turnId));
  if (isRetry) {
    return { allowed: true, authenticated: false };
  }

  const sessionCount = sessionBucket && sessionBucket.resetAt > now ? sessionBucket.count : 0;
  const ipCount = ipBucket && ipBucket.resetAt > now ? ipBucket.count : 0;
  const cookieCount = cookieData ? cookieData.count : 0;

  // Peak usage count across all layers
  const effectiveCount = Math.max(sessionCount, ipCount, cookieCount);

  if (effectiveCount >= limit) {
    return { allowed: false, authenticated: false };
  }

  const nextCount = effectiveCount + 1;
  const resetAt = now + COOKIE_TTL_MS;

  const newSessionBucket: Bucket = {
    count: nextCount,
    resetAt,
    turnIds: sessionBucket?.turnIds ? new Set(sessionBucket.turnIds).add(turnId) : new Set([turnId]),
  };
  questions.set(sessionKey, newSessionBucket);

  const newIpBucket: Bucket = {
    count: nextCount,
    resetAt,
    turnIds: ipBucket?.turnIds ? new Set(ipBucket.turnIds).add(turnId) : new Set([turnId]),
  };
  questions.set(ipKey, newIpBucket);

  // Set tamper-proof HTTP-only cookie tracking questions spent
  c.header("Set-Cookie", makeAnonCookie(nextCount, resetAt, env.NODE_ENV === "production"));

  return { allowed: true, authenticated: false };
}

export async function redeemReferral(code: string, userId: string): Promise<string | null> {
  if (env.ACCESS_COOKIE_SECRET === null) return null;
  const normalise = (value: string): string => value.trim().replace(/^['"]|['"]$/g, "").toUpperCase();
  const configured = (env.REFERRAL_CODES ?? "").split(",").map(normalise).filter(Boolean);
  const candidate = normalise(code);
  if (configured.length === 0 || candidate.length === 0) return null;

  // Timing-safe verification: Prevent timing attacks on referral codes
  const candidateDigest = createHash("sha256").update(candidate).digest();
  let matches = false;
  for (const validCode of configured) {
    const validDigest = createHash("sha256").update(validCode).digest();
    if (candidateDigest.length === validDigest.length && timingSafeEqual(candidateDigest, validDigest)) {
      matches = true;
    }
  }
  if (!matches) return null;

  const codeHash = createHash("sha256").update(candidate).digest("base64url");
  if (!(await claimReferralCode(userId, codeHash))) return null;
  const value = String(Date.now() + COOKIE_TTL_MS);
  const owner = accountKey(userId);
  const sig = signature(`${value}.${owner}`, env.ACCESS_COOKIE_SECRET);
  return `${value}.${owner}.${sig}`;
}

export function referralIsConfigured(): boolean {
  return env.ACCESS_COOKIE_SECRET !== null && (env.REFERRAL_CODES ?? "").split(",").some((value) => value.trim().length > 0);
}

export function accessCookie(token: string, secure = false): string {
  return `${env.ACCESS_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(COOKIE_TTL_MS / 1000)}${secure ? "; Secure" : ""}`;
}
