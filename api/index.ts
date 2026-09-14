import { app } from "../apps/server/dist/app.js";
import { corpusBoot } from "../apps/server/dist/services/corpus.js";
import { warmEmbedders } from "../apps/server/dist/services/embed.js";
import { firebaseBoot } from "../apps/server/dist/services/firebase.js";
import { qdrantBoot } from "../apps/server/dist/services/qdrant.js";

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
 */
export default {
  async fetch(request: Request): Promise<Response> {
    await boot;
    const url = new URL(request.url);
    const path = url.searchParams.get("__path") ?? "";
    url.searchParams.delete("__path");
    url.pathname = `/api/${path}`.replace(/\/+$/, "") || "/api";
    return app.fetch(new Request(url, request));
  },
};
