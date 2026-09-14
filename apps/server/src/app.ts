import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiError } from "@jevan/shared";
import { env } from "./env.js";
import { log } from "./logger.js";
import { rateLimit } from "./middleware/rateLimit.js";
import { authRoutes } from "./routes/auth.js";
import { accessRoutes } from "./routes/access.js";
import { chatRoutes } from "./routes/chat.js";
import { chapterRoutes, chaptersRoutes } from "./routes/chapter.js";
import { corpusRoutes } from "./routes/corpus.js";
import { evalRoutes } from "./routes/eval.js";
import { healthRoutes } from "./routes/health.js";
import { memoryRoutes } from "./routes/memory.js";
import { adviceRoutes } from "./routes/advice.js";
import { searchRoutes } from "./routes/search.js";
import { shareRoutes } from "./routes/share.js";
import { speculateRoutes } from "./routes/speculate.js";
import { speechRoutes } from "./routes/speech.js";
import { verseRoutes } from "./routes/verse.js";
import { LlmRateLimitedError, LlmUnconfiguredError } from "./services/llm.js";
import { QdrantUnreachableError } from "./services/qdrant.js";

/**
 * NO CORS MIDDLEWARE, on purpose.
 *
 * Dev and prod are both same-origin: Vite proxies /api to this server in
 * development, and in production this process serves the built frontend itself.
 * There is no cross-origin request to permit, so there is no CORS policy to get
 * wrong — and the SSE stream is never a preflighted request.
 */

const api = new Hono()
  // Rate limits are applied before the route bodies. Chat is metered separately
  // from everything else because a chat turn costs an LLM call, while a
  // speculative retrieval fires on almost every keystroke.
  .use("/chat/*", rateLimit("chat"))
  .use("/verse/*", rateLimit("general"))
  .use("/chapter/*", rateLimit("general"))
  .use("/chapters/*", rateLimit("general"))
  .use("/search/*", rateLimit("general"))
  .use("/speculate/*", rateLimit("general"))
  .use("/share/*", rateLimit("general"))
  .use("/corpus/*", rateLimit("general"))
  .use("/memory/*", rateLimit("general"))
  .use("/advice/*", rateLimit("general"))
  .use("/speech/*", rateLimit("general"))
  .use("/auth/*", rateLimit("auth"))
  .use("/access/*", rateLimit("auth"))
  // Chaining is a SINGLE expression on purpose: Hono infers the RPC type from
  // the chain, and splitting these into separate `api.route(...)` statements
  // erases that inference — which is the entire frontend contract.
  .route("/auth", authRoutes)
  .route("/access", accessRoutes)
  .route("/chat", chatRoutes)
  .route("/advice", adviceRoutes)
  .route("/speech", speechRoutes)
  .route("/verse", verseRoutes)
  .route("/chapter", chapterRoutes)
  .route("/chapters", chaptersRoutes)
  .route("/search", searchRoutes)
  .route("/speculate", speculateRoutes)
  .route("/health", healthRoutes)
  .route("/eval", evalRoutes)
  .route("/share", shareRoutes)
  .route("/corpus", corpusRoutes)
  .route("/memory", memoryRoutes);

/** The frontend does hc<AppType>("/api"), so this is the shape it compiles against. */
export type AppType = typeof api;

import { redactSecrets } from "./lib/redact.js";

function errorBody(code: string, message: string, recoverable: boolean): ApiError {
  return { error: { code, message: redactSecrets(message), recoverable } };
}

export const app = new Hono()
  .route("/api", api)
  .notFound((c) => {
    if (c.req.path.startsWith("/api")) {
      return c.json(errorBody("BAD_REQUEST", `No API route for ${c.req.path}.`, false), 404);
    }
    // Non-API 404s are handled by the static/SPA layer in production.
    return c.text("Not found", 404);
  })
  .onError((err, c) => {
    if (err instanceof HTTPException) {
      const res = err.getResponse();
      if (res.headers.get("content-type")?.includes("application/json") === true) return res;
      return c.json(errorBody("BAD_REQUEST", err.message, false), err.status);
    }
    if (err instanceof QdrantUnreachableError) {
      log.error("qdrant unreachable", { path: c.req.path });
      return c.json(errorBody("QDRANT_UNREACHABLE", err.message, true), 503);
    }
    if (err instanceof LlmRateLimitedError) {
      return c.json(errorBody("LLM_RATE_LIMITED", err.message, true), 429, {
        "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)),
      });
    }
    if (err instanceof LlmUnconfiguredError) {
      return c.json(errorBody("LLM_UNCONFIGURED", err.message, false), 503);
    }

    // A bare `TypeError: fetch failed` is what surfaces when every embedding
    // path is unavailable — the hosted provider is unreachable AND the ONNX
    // fallback cannot download its model. It is a real, recoverable outage, not
    // an internal defect, and it must not reach the client as an untyped 500.
    if (err instanceof TypeError && /fetch failed/i.test(err.message)) {
      log.error("all embedding paths unavailable", { path: c.req.path });
      return c.json(
        errorBody(
          "EMBED_FAILED",
          "Jeewan could not read your question just now. Please try again.",
          true,
        ),
        503,
      );
    }

    const sanitizedError = redactSecrets(err instanceof Error ? (err.stack ?? err.message) : String(err));
    log.error("unhandled error", {
      path: c.req.path,
      error: sanitizedError,
    });
    // Never leak stack traces or secret keys to clients in any environment.
    const clientMessage =
      env.NODE_ENV === "production"
        ? "Something went wrong on Jeewan's side."
        : redactSecrets(err instanceof Error ? err.message : String(err));
    return c.json(
      errorBody(
        "INTERNAL",
        clientMessage,
        true,
      ),
      500,
    );
  });
