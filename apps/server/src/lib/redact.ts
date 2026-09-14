import { env } from "../env.js";

/**
 * High-security secret redactor.
 * Guarantees that neither configured environment secrets nor standard API key formats
 * (OpenAI, DeepInfra, Sarvam, Groq, Anthropic, Bearer tokens, private keys) can leak
 * in error responses, log outputs, or client payloads.
 */

// Gather all configured secret values from env
function getKnownSecrets(): string[] {
  const secrets: (string | null | undefined)[] = [
    env.SARVAM_API_KEY,
    env.ELEVENLABS_API_KEY,
    env.DEEPINFRA_API_KEY,
    env.GROQ_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.REWIND_API_KEY,
    env.QDRANT_API_KEY,
    env.TOGETHER_API_KEY,
    env.ACCESS_COOKIE_SECRET,
    env.FIREBASE_SERVICE_ACCOUNT_BASE64,
    env.GOOGLE_APPLICATION_CREDENTIALS,
  ];

  if (env.REFERRAL_CODES) {
    for (const code of env.REFERRAL_CODES.split(",")) {
      const trimmed = code.trim().replace(/^['"]|['"]$/g, "");
      if (trimmed.length > 3) secrets.push(trimmed);
    }
  }

  return secrets.filter((s): s is string => typeof s === "string" && s.length >= 4);
}

const KNOWN_SECRETS = getKnownSecrets();

const SENSITIVE_KEY_NAME = /key|token|secret|authorization|password|apikey|credential/i;

const RE_SK_KEYS = /\b(?:sk|gsk)[-_][a-zA-Z0-9_-]{12,}\b/gi;
const RE_BEARER = /\b(Bearer\s+)[^\s,;]+/gi;
const RE_API_KEY_HDR = /\b((?:api-subscription-key|xi-api-key|x-api-key)["']?\s*[:=]\s*["']?)[a-zA-Z0-9_\-]{12,}(["']?)/gi;
const RE_GOOGLE_KEY = /\bAIza[0-9A-Za-z-_]{35}\b/g;
const RE_PRIVATE_KEY = /-----BEGIN [A-Z ]+KEY-----[\s\S]*?-----END [A-Z ]+KEY-----/g;
const RE_KEY_PARAM = /([?&](?:api_key|apikey|key|token|secret)=)[^&\s]+/gi;

/** Sanitize a raw string against all known secrets and secret patterns. */
export function sanitizeString(text: string): string {
  if (!text) return text;
  let out = text;

  // 1. Scrub exact known secrets
  for (const secret of KNOWN_SECRETS) {
    if (out.includes(secret)) {
      out = out.replaceAll(secret, "[REDACTED_SECRET]");
    }
  }

  // 2. Scrub standard API key formats and authorization patterns
  out = out
    .replace(RE_SK_KEYS, "[REDACTED_KEY]")
    .replace(RE_BEARER, "$1[REDACTED_TOKEN]")
    .replace(RE_API_KEY_HDR, "$1[REDACTED_KEY]$2")
    .replace(RE_GOOGLE_KEY, "[REDACTED_GOOGLE_KEY]")
    .replace(RE_PRIVATE_KEY, "[REDACTED_PRIVATE_KEY]")
    .replace(RE_KEY_PARAM, "$1[REDACTED]");

  return out;
}

/** Recursively redact sensitive values from strings, objects, arrays, and errors. */
export function redactSecrets<T>(val: T): T {
  if (val === null || val === undefined) return val;

  if (typeof val === "string") {
    return sanitizeString(val) as unknown as T;
  }

  if (val instanceof Error) {
    const copy = Object.create(Object.getPrototypeOf(val)) as Error;
    copy.name = val.name;
    copy.message = sanitizeString(val.message);
    if (val.stack) copy.stack = sanitizeString(val.stack);
    return copy as unknown as T;
  }

  if (Array.isArray(val)) {
    return val.map((item) => redactSecrets(item)) as unknown as T;
  }

  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEY_NAME.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as unknown as T;
  }

  return val;
}
