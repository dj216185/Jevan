import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import { env } from "./env.js";
import { log } from "./logger.js";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Resolve apps/web/dist from either src/ (tsx dev) or dist/ (built), and from
 * inside the Docker image. Checked rather than assumed so a missing frontend
 * build is a clear log line instead of a 404 mystery.
 */
function findWebDist(): string | null {
  const candidates = [
    resolve(HERE, "../../web/dist"),
    resolve(HERE, "../../../web/dist"),
    resolve(HERE, "../../../apps/web/dist"),
  ];
  return candidates.find((p) => existsSync(resolve(p, "index.html"))) ?? null;
}

/**
 * Serve the built frontend from the SAME ORIGIN as the API in production.
 * In development this is a no-op: Vite owns the frontend and proxies /api here.
 */
export async function mountStatic(app: Hono): Promise<void> {
  if (env.NODE_ENV !== "production") return;

  const dist = findWebDist();
  if (dist === null) {
    log.warn("no built frontend found; serving the API only", { searchedFrom: HERE });
    return;
  }

  const indexHtml = await readFile(resolve(dist, "index.html"), "utf8");

  app.use("/*", serveStatic({ root: dist }));

  // SPA fallback: any non-API GET that did not match a real file returns
  // index.html, so a deep link like /s/<shareId> survives a hard refresh.
  app.get("/*", (c) => {
    if (c.req.path.startsWith("/api")) return c.notFound();
    return c.html(indexHtml);
  });

  log.info("serving the built frontend", { dist });
}
