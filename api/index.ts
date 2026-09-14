import { app } from "../apps/server/dist/app.js";
import { corpusBoot } from "../apps/server/dist/services/corpus.js";
import { warmEmbedders } from "../apps/server/dist/services/embed.js";
import { firebaseBoot } from "../apps/server/dist/services/firebase.js";
import { qdrantBoot } from "../apps/server/dist/services/qdrant.js";

// google-gax leaves credential failures as floating promise rejections that
// escape every await chain. On a long-lived dev server that is survivable; in a
// serverless instance an unhandled rejection terminates the whole function
// (FUNCTION_INVOCATION_FAILED), so log it and keep the instance alive.
process.on("unhandledRejection", (reason) => {
  console.error(
    "unhandledRejection:",
    reason instanceof Error ? (reason.stack ?? reason.message) : String(reason),
  );
});

// A long-lived Node process runs these before it starts listening. Vercel does
// not execute the server entry point, so each warm function instance performs
// the same initialization once and reuses the settled promise thereafter.
const boot = Promise.allSettled([
  qdrantBoot(),
  warmEmbedders(),
  corpusBoot(),
  firebaseBoot(),
]);

/**
 * Vercel routes every /api/* request here and preserves the original path in
 * __path. Rebuild the URL before handing the Web Request to Hono so its
 * existing /api router remains the single source of truth.
 *
 * The default export MUST be an object with `fetch` — that is how the Vercel
 * Node runtime recognises a Web-Request handler. A plain exported function
 * receives a Node IncomingMessage instead (relative .url string, plain-object
 * .headers), which breaks `new URL(request.url)` and `request.headers.get()`.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    await boot;
    const url = new URL(request.url);
    const path = url.searchParams.get("__path") ?? "";
    url.searchParams.delete("__path");
    url.searchParams.delete("path");
    url.pathname = `/api/${path}`.replace(/\/+$/, "") || "/api";
    return app.fetch(new Request(url, request));
  },
};
