import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ShareRequest, SharedConversation } from "@jevan/shared";
import { env, REPO_ROOT } from "../env.js";
import { log } from "../logger.js";
import { TTLCache } from "../lib/lru.js";
import { shortId } from "../lib/ids.js";

/**
 * Share links. In-memory by default; when SHARE_STORE_DIR is set, each
 * conversation is also written to disk so links survive a restart.
 */

const memory = new TTLCache<string, SharedConversation>(2000, env.SHARE_MAX_AGE_MS);

/**
 * The id reaches us from a URL path on GET, so it is untrusted input that we
 * then use to build a filesystem path. Validate its shape before touching disk —
 * this is the path-traversal guard.
 */
const SAFE_ID = /^[A-Za-z0-9_-]{6,32}$/;

function storeDir(): string | null {
  if (env.SHARE_STORE_DIR === null) return null;
  return resolve(REPO_ROOT, env.SHARE_STORE_DIR);
}

export async function saveShare(input: ShareRequest): Promise<SharedConversation> {
  const conversation: SharedConversation = {
    id: shortId(),
    title: input.title.trim().slice(0, 200),
    messages: input.messages,
    createdAt: Date.now(),
  };
  memory.set(conversation.id, conversation);

  const dir = storeDir();
  if (dir !== null) {
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(
        resolve(dir, `${conversation.id}.json`),
        JSON.stringify(conversation),
        "utf8",
      );
    } catch (err) {
      // A disk failure must not fail the share — the in-memory copy still works
      // for the life of this process.
      log.warn("could not persist share to disk", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return conversation;
}

export async function loadShare(id: string): Promise<SharedConversation | null> {
  if (!SAFE_ID.test(id)) return null;

  const hit = memory.get(id);
  if (hit) return hit;

  const dir = storeDir();
  if (dir === null) return null;

  try {
    const raw = await readFile(resolve(dir, `${id}.json`), "utf8");
    const parsed = JSON.parse(raw) as SharedConversation;
    const maxAge = env.SHARE_MAX_AGE_MS;
    if (Date.now() - parsed.createdAt > maxAge) return null;
    memory.set(id, parsed);
    return parsed;
  } catch {
    return null;
  }
}
