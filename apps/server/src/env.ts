import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { QWEN_TARGET_DIM, WEAK_THRESHOLD, type RetrievalStrategy } from "@jevan/shared";

/**
 * Validated configuration.
 *
 * Deliberately does NOT throw on missing credentials. A key-less boot must still
 * come up and report the problem via /api/health — a server that refuses to
 * start gives you nothing to diagnose with. Only genuinely unparseable values
 * (PORT="abc") are fatal.
 */

const HERE = dirname(fileURLToPath(import.meta.url));

/** Walk up for the monorepo root, from src/ in dev and dist/ after a build. */
function findRepoRoot(): string {
  let dir = HERE;
  for (let i = 0; i < 6; i++) {
    if (existsSync(resolve(dir, "pnpm-workspace.yaml"))) return dir;
    dir = dirname(dir);
  }
  return resolve(HERE, "../../..");
}

const ROOT = findRepoRoot();

/**
 * Minimal .env parser. A dedicated dotenv dependency would be one more thing in
 * the runtime tree for ~20 lines of work, so this is deliberate.
 * Already-set process.env always wins, so real environment beats the file.
 */
function loadDotEnv(path: string): void {
  if (!existsSync(path)) return;
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (key in process.env) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadDotEnv(resolve(ROOT, ".env"));

/** Treat "" as absent — an empty key is not a key. */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null));

const bool = (dflt: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? dflt : /^(1|true|yes|on)$/i.test(v)));

const int = (dflt: number) =>
  z.coerce.number().int().positive().optional().default(dflt);

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: int(8787),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  LLM_PROVIDER: z.enum(["deepinfra", "groq", "anthropic", "rewind"]).default("deepinfra"),
  DEEPINFRA_LLM_BASE_URL: z.string().url().default("https://api.deepinfra.com/v1/openai"),
  DEEPINFRA_MODEL: z.string().default("deepseek-ai/DeepSeek-V4-Flash"),
  DEEPINFRA_FAST_MODEL: z.string().default("meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo"),
  GROQ_API_KEY: optionalString,
  GROQ_MODEL: z.string().default("llama-3.3-70b-versatile"),
  GROQ_FAST_MODEL: z.string().default("llama-3.1-8b-instant"),
  LLM_MAX_TOKENS: int(1200),
  LLM_TEMPERATURE: z.coerce.number().min(0).max(2).optional().default(0.4),
  ANTHROPIC_API_KEY: optionalString,
  ANTHROPIC_MODEL: z.string().default("claude-haiku-4.5"),
  REWIND_API_KEY: optionalString,
  REWIND_MODEL: z.string().default("deepseek/deepseek-v4-flash-0731"),
  REWIND_FAST_MODEL: z.string().default("inclusionai/ling-3.0-flash"),

  QDRANT_URL: z.string().default("http://127.0.0.1:6333"),
  QDRANT_API_KEY: optionalString,
  QDRANT_COLLECTION: z.string().default("gita_hybrid"),
  SPARSE_ARM_MODE: z
    .enum(["auto", "qdrant-inference", "match-text-fallback"])
    .default("auto"),

  EMBED_PROVIDER: z.enum(["together", "deepinfra"]).default("together"),
  TOGETHER_API_KEY: optionalString,
  DEEPINFRA_API_KEY: optionalString,
  EMBED_MODEL: z.string().default("Qwen/Qwen3-Embedding-4B"),
  EMBED_TARGET_DIM: int(QWEN_TARGET_DIM),
  EMBED_TIMEOUT_MS: int(2500),
  EMBED_WARM_ONNX: bool(true),
  ONNX_CACHE_DIR: z.string().default("./.onnx-cache"),

  RATE_LIMIT_WINDOW_MS: int(60_000),
  RATE_LIMIT_MAX_CHATS: int(12),
  RATE_LIMIT_MAX_REQUESTS: int(120),
  RATE_LIMIT_MAX_AUTH: int(20),
  TRIAL_ANONYMOUS_LIMIT: int(2),
  TRIAL_AUTH_LIMIT: int(3),
  REFERRAL_CODES: optionalString,
  ACCESS_COOKIE_NAME: z.string().default("jevan_access"),
  ACCESS_COOKIE_SECRET: optionalString,

  /** Firebase Admin credentials. Missing -> auth degrades while anonymous use keeps working. */
  GOOGLE_APPLICATION_CREDENTIALS: optionalString,
  /** Base64-encoded Firebase service-account JSON for serverless hosts. */
  FIREBASE_SERVICE_ACCOUNT_BASE64: optionalString,
  FIREBASE_PROJECT_ID: optionalString,
  /** Firebase session-cookie settings. */
  AUTH_COOKIE_NAME: z.string().default("jevan_auth"),
  AUTH_COOKIE_MAX_AGE_MS: z.coerce
    .number()
    .int()
    .min(300_000)
    .max(1_209_600_000)
    .optional()
    .default(604_800_000),

  SHARE_STORE_DIR: optionalString,
  SHARE_MAX_AGE_MS: int(2_592_000_000),
  /** Automatic conversational-memory retention for durable stores. */
  MEMORY_RETENTION_DAYS: int(180),
  CARE_DEFAULT_REGION: z.string().default("IN"),

  /** ElevenLabs is server-only: never expose this through a VITE_ variable. */
  ELEVENLABS_API_KEY: optionalString,
  /** George, the premade voice used in ElevenLabs' API quickstart. */
  ELEVENLABS_VOICE_ID: z.string().default("JBFqnCBsd6RMkjVDRZzb"),
  ELEVENLABS_FALLBACK_VOICE_ID: z.string().default("JBFqnCBsd6RMkjVDRZzb"),
  ELEVENLABS_MODEL_ID: z.string().default("eleven_v3"),

  /** Sarvam AI Indic TTS: preferred over ElevenLabs for Indian languages. */
  SARVAM_API_KEY: optionalString,
  SARVAM_MODEL_ID: z.string().default("bulbul:v3"),
  SARVAM_SPEAKER: z.string().default("aditya"),

  JEVAN_WEAK_SEMANTIC: optionalString,
  JEVAN_WEAK_THEMATIC: optionalString,
  JEVAN_WEAK_SPEAKER: optionalString,
});

export interface Env extends Omit<
  z.infer<typeof RawEnvSchema>,
  "JEVAN_WEAK_SEMANTIC" | "JEVAN_WEAK_THEMATIC" | "JEVAN_WEAK_SPEAKER"
> {
  weakThresholds: Record<RetrievalStrategy, number>;
}

const parsed = RawEnvSchema.safeParse(process.env);
if (!parsed.success) {
  // Unparseable config is genuinely fatal: we cannot guess what was meant.
  const issues = parsed.error.issues
    .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

const raw = parsed.data;

function overrideThreshold(base: number, value: string | null): number {
  if (value === null) return base;
  const n = Number(value);
  return Number.isFinite(n) ? n : base;
}

const weakThresholds: Record<RetrievalStrategy, number> = {
  ...WEAK_THRESHOLD,
  semantic: overrideThreshold(WEAK_THRESHOLD.semantic, raw.JEVAN_WEAK_SEMANTIC),
  thematic: overrideThreshold(WEAK_THRESHOLD.thematic, raw.JEVAN_WEAK_THEMATIC),
  speaker: overrideThreshold(WEAK_THRESHOLD.speaker, raw.JEVAN_WEAK_SPEAKER),
};

const {
  JEVAN_WEAK_SEMANTIC: _s,
  JEVAN_WEAK_THEMATIC: _t,
  JEVAN_WEAK_SPEAKER: _k,
  ...rest
} = raw;

export const env: Env = Object.freeze({ ...rest, weakThresholds });

export const VERSION: string = (() => {
  try {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
      version?: string;
    };
    return pkg.version ?? "1.0.0";
  } catch {
    return "1.0.0";
  }
})();

export const REPO_ROOT = ROOT;

/**
 * A target-dim mismatch is the single most dangerous silent misconfiguration in
 * this app: retrieval keeps working, scores stay plausible, and recall quietly
 * collapses because query vectors no longer live in the collection's space.
 * Honour the env value (the operator may have re-ingested) but say so loudly.
 */
export const TARGET_DIM_MISMATCH =
  env.EMBED_TARGET_DIM !== QWEN_TARGET_DIM
    ? `EMBED_TARGET_DIM=${env.EMBED_TARGET_DIM} disagrees with the shared QWEN_TARGET_DIM=${QWEN_TARGET_DIM}. ` +
      `Query vectors must be truncated exactly as the collection was ingested or recall collapses silently.`
    : null;
