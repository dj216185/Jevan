import { cp, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";

const source = resolve("apps/web/dist");
const destination = resolve("dist");

try {
  await stat(source);
} catch {
  throw new Error(`Vite output was not found at ${source}.`);
}

await rm(destination, { recursive: true, force: true });
await cp(source, destination, { recursive: true });

await stat(resolve(destination, "index.html"));
