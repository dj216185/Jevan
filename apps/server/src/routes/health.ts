import { Hono } from "hono";
import { QWEN_TARGET_DIM, type HealthResponse } from "@jevan/shared";
import { TARGET_DIM_MISMATCH, VERSION, env } from "../env.js";
import { firebaseHealth } from "../services/firebase.js";
import { embedHealth } from "../services/embed.js";
import { llmHealth } from "../services/llm.js";
import { qdrantHealth } from "../services/qdrant.js";
import { now } from "../lib/timings.js";

const BOOTED_AT = now();

/**
 * The first thing a human checks when something feels wrong, so it is built to
 * be genuinely diagnostic: it names each degraded condition in a sentence
 * rather than reporting a bare boolean. Never leaks a key value.
 */
export const healthRoutes = new Hono().get("/", (c) => {
  const embedding = embedHealth();
  const qdrant = qdrantHealth();
  const llm = llmHealth();
  const db = firebaseHealth();

  const warnings: string[] = [];

  if (!qdrant.reachable) {
    warnings.push(
      `Qdrant is unreachable at ${env.QDRANT_URL}. Jeewan cannot read the library, so every ` +
        `question will fail. ${qdrant.lastError ?? ""}`.trim(),
    );
  }
  if (qdrant.payloadProbe !== null && !qdrant.payloadProbe.healthy) {
    warnings.push(
      `The collection's payload is missing required field(s): ` +
        `${qdrant.payloadProbe.missingRequired.join(", ")}. Retrieval will return nothing useful. ` +
        `Add the real field names to PAYLOAD_ALIASES in packages/shared/src/payload.ts.`,
    );
  }
  if (qdrant.payloadProbe !== null && qdrant.payloadProbe.missingOptional.length > 0) {
    warnings.push(
      `Optional payload field(s) absent, so those parts of the verse card will be empty: ` +
        `${qdrant.payloadProbe.missingOptional.join(", ")}.`,
    );
  }
  if (qdrant.sparseArmMode === "match-text-fallback") {
    warnings.push(
      `The sparse arm is running as a MatchText filter rather than Qdrant Cloud Inference BM25. ` +
        `Lexical recall is weaker (no IDF weighting) — the "karmanye vadhikaraste" style of query ` +
        `will be less reliable.`,
    );
  }
  if (qdrant.sparseArmMode === "unavailable") {
    warnings.push("The sparse arm is unavailable, so search is dense-only.");
  }
  if (!embedding.hostedConfigured) {
    warnings.push(
      `No hosted embedding key configured (EMBED_PROVIDER=${env.EMBED_PROVIDER}), so the local ` +
        `ONNX e5-small fallback is serving every request against the "dense_web" vector.`,
    );
  }
  if (embedding.circuitOpen) {
    warnings.push(
      `The hosted embedding circuit is open after ${embedding.consecutiveFailures} consecutive ` +
        `failures; the ONNX fallback is serving. ${embedding.lastError ?? ""}`.trim(),
    );
  }
  if (!llm.configured) {
    const keyName =
      llm.provider === "deepinfra"
        ? "DEEPINFRA_API_KEY"
        : llm.provider === "groq"
        ? "GROQ_API_KEY"
        : llm.provider === "anthropic"
          ? "ANTHROPIC_API_KEY"
          : "REWIND_API_KEY";
    warnings.push(
      `No LLM key configured for provider "${llm.provider}". Retrieval works but Jeewan cannot ` +
        `answer. Set ${keyName} in .env (see .env.example).`,
    );
  }
  if (!db.configured) {
    warnings.push("Firebase is not configured. Accounts are unavailable; anonymous reading still works.");
  } else if (!db.connected) {
    warnings.push("Firebase Admin could not initialize. Accounts are unavailable; anonymous reading still works.");
  }
  if (TARGET_DIM_MISMATCH !== null) warnings.push(TARGET_DIM_MISMATCH);
  if (embedding.targetDim !== QWEN_TARGET_DIM) {
    warnings.push(
      `Query vectors are truncated to ${embedding.targetDim} dims. This MUST match how the ` +
        `collection was ingested or every score is silently wrong.`,
    );
  }

  const ok =
    qdrant.reachable && (qdrant.payloadProbe === null || qdrant.payloadProbe.healthy);

  const body: HealthResponse = {
    ok,
    version: VERSION,
    uptimeMs: Math.round(now() - BOOTED_AT),
    embedding,
    qdrant,
    llm,
    db,
    warnings,
  };
  return c.json(body, ok ? 200 : 503);
});
