import { cp, rm, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(repositoryRoot, "apps/web/dist");
const destination = resolve(process.cwd(), "dist");

try {
  await stat(source);
} catch {
  throw new Error(`Vite output was not found at ${source}.`);
}

await rm(destination, { recursive: true, force: true });
await cp(source, destination, { recursive: true });

await stat(resolve(destination, "index.html"));
