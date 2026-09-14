/**
 * Pre-deploy smoke test: runs the serverless entry (api/index.ts) through the
 * exact handler Vercel would invoke, with a production-shaped environment, so
 * boot-time crashes are caught on this machine instead of as
 * FUNCTION_INVOCATION_FAILED in prod.
 *
 * The source is imported directly (Node type stripping) because a locally
 * traced .vercel/output bundle has broken pnpm junctions on Windows; packaging
 * itself is validated by the remote build.
 *
 * Usage:
 *   vercel build --prod
 *   node --experimental-strip-types --env-file=<env file> scripts/verify-function-bundle.mjs [path ...]
 *
 * Exit code 0 means every requested path answered below 500.
 */
import { pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const entry = resolve(here, "../api/index.ts");
const targets = process.argv.slice(2);
const paths = targets.length > 0 ? targets : ["/api/health"];

const mod = await import(pathToFileURL(entry).href);
// Fetch-style contract: default export is an object with `fetch`.
const handler = mod.default?.fetch ? mod.default.fetch.bind(mod.default) : mod.default;

let failures = 0;
for (const target of paths) {
  try {
    const [method, path] = target.includes(" ") ? target.split(" ", 2) : ["GET", target];
    // Mirror vercel.json: /api/:path* rewrites to /api/index?__path=:path*.
    const sub = path.startsWith("/api/") ? path.slice("/api/".length) : path.replace(/^\/+/, "");
    const rewritten = path.startsWith("/api/")
      ? `https://smoke.local/api/index?__path=${encodeURIComponent(sub)}&path=${encodeURIComponent(sub)}`
      : `https://smoke.local${path}`;
    const response = await handler(new Request(rewritten, { method }));
    const body = await response.text();
    const ok = response.status < 500;
    console.log(`${ok ? "PASS" : "FAIL"} ${path} -> ${response.status} ${body.slice(0, 1600)}`);
    if (!ok) failures += 1;
  } catch (err) {
    failures += 1;
    console.log(`FAIL ${path} -> handler threw: ${err instanceof Error ? err.stack : String(err)}`);
  }
}

process.exit(failures > 0 ? 1 : 0);
