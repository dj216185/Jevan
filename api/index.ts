import { app } from "../apps/server/src/app.js";

/**
 * Vercel routes every /api/* request here and preserves the original path in
 * __path. Rebuild the URL before handing the Web Request to Hono so its
 * existing /api router remains the single source of truth.
 */
export default {
  fetch(request: Request): Response | Promise<Response> {
    const url = new URL(request.url);
    const path = url.searchParams.get("__path") ?? "";
    url.searchParams.delete("__path");
    url.pathname = `/api/${path}`.replace(/\/+$/, "") || "/api";
    return app.fetch(new Request(url, request));
  },
};
