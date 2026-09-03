import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiError, UserProfile } from "@jevan/shared";
import { requireSessionId } from "../middleware/session.js";
import { log } from "../logger.js";
import {
  SAFE_MEMORY_KEY,
  accountMemoryIdentity,
  anonymousMemoryIdentity,
  claimAnonymousMemory,
  type MemoryIdentity,
} from "../services/memory.js";
import { authedUserId } from "./auth.js";

function malformedIdentity(): never {
  const body: ApiError = {
    error: {
      code: "BAD_REQUEST",
      message: "Malformed X-User-Id or X-Session-Id header.",
      recoverable: false,
    },
  };
  throw new HTTPException(400, { res: Response.json(body, { status: 400 }) });
}

/** Resolve one owner for chat, advice, and the memory controls. */
export async function memoryIdentityFromRequest(
  c: Context,
  profile: UserProfile | null,
): Promise<MemoryIdentity> {
  const sessionId = requireSessionId(c);
  const headerUserId = c.req.header("x-user-id");
  if (headerUserId !== undefined && headerUserId.length > 0 && !SAFE_MEMORY_KEY.test(headerUserId)) {
    malformedIdentity();
  }

  const anonymousId = headerUserId && SAFE_MEMORY_KEY.test(headerUserId)
    ? headerUserId
    : profile?.userId && SAFE_MEMORY_KEY.test(profile.userId)
      ? profile.userId
      : sessionId;
  if (!SAFE_MEMORY_KEY.test(anonymousId)) malformedIdentity();

  const anonymous = anonymousMemoryIdentity(anonymousId, null);
  const accountId = await authedUserId(c);
  if (accountId === null) return anonymous;

  const account = accountMemoryIdentity(accountId);
  try {
    await claimAnonymousMemory(account, anonymous);
  } catch (error) {
    // Memory is supplementary: a temporary Firestore failure must not block
    // an authenticated reader from asking a question.
    log.warn("memory: could not merge anonymous memory into account", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return account;
}
