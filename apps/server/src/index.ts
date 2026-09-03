import { serve } from "@hono/node-server";
import { QWEN_TARGET_DIM } from "@jevan/shared";
import { app } from "./app.js";
import { TARGET_DIM_MISMATCH, VERSION, env } from "./env.js";
import { log } from "./logger.js";
import { mountStatic } from "./static.js";
import { warmEmbedders } from "./services/embed.js";
import { corpusBoot } from "./services/corpus.js";
import { firebaseBoot } from "./services/firebase.js";
import { qdrantBoot } from "./services/qdrant.js";

async function main(): Promise<void> {
  log.info("jevan starting", {
    version: VERSION,
    node: process.version,
    env: env.NODE_ENV,
    llmProvider: env.LLM_PROVIDER,
    llmModel:
      env.LLM_PROVIDER === "deepinfra"
        ? env.DEEPINFRA_MODEL
        : env.LLM_PROVIDER === "groq"
        ? env.GROQ_MODEL
        : env.LLM_PROVIDER === "anthropic"
          ? env.ANTHROPIC_MODEL
          : env.REWIND_MODEL,
    embedProvider: env.EMBED_PROVIDER,
    targetDim: env.EMBED_TARGET_DIM,
    collection: env.QDRANT_COLLECTION,
  });
  if (TARGET_DIM_MISMATCH !== null) log.warn(TARGET_DIM_MISMATCH, { expected: QWEN_TARGET_DIM });

  // Warm both the hosted embedder and the ONNX fallback, and probe Qdrant, so
  // the first real user request never pays cold start. A boot failure must NOT
  // stop us listening — /api/health is how you find out what is degraded, and a
  // process that refuses to start gives you nothing to diagnose with.
  const boot = await Promise.allSettled([qdrantBoot(), warmEmbedders(), corpusBoot(), firebaseBoot()]);
  for (const outcome of boot) {
    if (outcome.status === "rejected") {
      log.error("boot step failed; continuing degraded", {
        error:
          outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
      });
    }
  }

  await mountStatic(app);

  // Bind loopback in development so a dev server is never exposed on the LAN;
  // bind all interfaces in production because a container must be reachable
  // from outside itself.
  const hostname = env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";

  const server = serve({ fetch: app.fetch, port: env.PORT, hostname }, (info) => {
    log.info(`listening on http://${hostname}:${info.port}`, {
      health: `http://${hostname}:${info.port}/api/health`,
    });
  });

  const shutdown = (signal: string): void => {
    log.info("shutting down", { signal });
    server.close(() => process.exit(0));
    // Do not hang forever on a stuck SSE connection.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  log.error("fatal startup error", {
    error: err instanceof Error ? (err.stack ?? err.message) : String(err),
  });
  process.exit(1);
});
