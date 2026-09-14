import { Hono } from "hono";
import {
  AccountProfileSchema,
  FirebaseSessionRequestSchema,
  type ApiError,
  type AuthResponse,
  type PublicUser,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { validate } from "../lib/validate.js";
import { authCookie, clearAuthCookie, readCookie } from "../lib/cookie.js";
import {
  FirebaseAuthError,
  createFirebaseSession,
  deleteAccountProfile,
  getAccountProfile,
  saveAccountProfile,
  verifyFirebaseSession,
} from "../services/firebase.js";

function errorBody(code: string, message: string, recoverable: boolean): ApiError {
  return { error: { code, message, recoverable } };
}

function handleAuthError(err: unknown): { status: 500 | 503 | 401; body: ApiError } {
  if (err instanceof FirebaseAuthError) {
    if (err.code === "AUTH_UNCONFIGURED") {
      return { status: 503, body: errorBody(err.code, "Accounts are not configured on this server.", false) };
    }
    return { status: 401, body: errorBody(err.code, err.message, false) };
  }
  log.error("auth: unexpected Firebase error", {
    error: err instanceof Error ? err.message : String(err),
  });
  return { status: 500, body: errorBody("INTERNAL", "Something went wrong on Jeewan's side.", true) };
}

/** Reject browser attempts to mint a login cookie from a different origin. */
function sameOrigin(c: { req: { header: (name: string) => string | undefined } }): boolean {
  const origin = c.req.header("origin");
  if (origin === undefined) return true;
  try {
    const originUrl = new URL(origin);
    const host = c.req.header("x-forwarded-host") ?? c.req.header("host");
    const proto = c.req.header("x-forwarded-proto") ?? originUrl.protocol.slice(0, -1);
    return host !== undefined && originUrl.host === host && originUrl.protocol === `${proto}:`;
  } catch {
    return false;
  }
}

export async function authedUser(c: {
  req: { header: (name: string) => string | undefined };
}): Promise<PublicUser | null> {
  const token = readCookie(c as never, env.AUTH_COOKIE_NAME);
  return token === null ? null : verifyFirebaseSession(token);
}

export async function authedUserId(c: {
  req: { header: (name: string) => string | undefined };
}): Promise<string | null> {
  return (await authedUser(c))?.id ?? null;
}

export const authRoutes = new Hono()
  .post("/session", validate("json", FirebaseSessionRequestSchema), async (c) => {
    if (!sameOrigin(c)) {
      return c.json(errorBody("BAD_REQUEST", "Cross-origin session exchange refused.", false), 403);
    }
    try {
      const { cookie, user } = await createFirebaseSession(c.req.valid("json").idToken);
      const response: AuthResponse = { user };
      return c.json(response, 200, {
        "Set-Cookie": authCookie(
          env.AUTH_COOKIE_NAME,
          cookie,
          env.AUTH_COOKIE_MAX_AGE_MS,
          env.NODE_ENV === "production",
        ),
      });
    } catch (err) {
      const { status, body } = handleAuthError(err);
      return c.json(body, status);
    }
  })
  .post("/logout", (c) =>
    c.json(
      { ok: true },
      200,
      { "Set-Cookie": clearAuthCookie(env.AUTH_COOKIE_NAME, env.NODE_ENV === "production") },
    ),
  )
  .get("/me", async (c) => {
    const user = await authedUser(c);
    if (user === null) {
      return c.json(errorBody("NOT_AUTHENTICATED", "You need to be signed in.", false), 401);
    }
    return c.json({ user } satisfies AuthResponse, 200);
  })
  .get("/profile", async (c) => {
    const user = await authedUser(c);
    if (user === null) {
      return c.json(errorBody("NOT_AUTHENTICATED", "You need to be signed in.", false), 401);
    }
    try {
      return c.json({ profile: await getAccountProfile(user.id) }, 200);
    } catch (err) {
      const { status, body } = handleAuthError(err);
      return c.json(body, status);
    }
  })
  .delete("/profile", async (c) => {
    const user = await authedUser(c);
    if (user === null) {
      return c.json(errorBody("NOT_AUTHENTICATED", "You need to be signed in.", false), 401);
    }
    try {
      await deleteAccountProfile(user.id);
      return c.json({ ok: true }, 200);
    } catch (err) {
      const { status, body } = handleAuthError(err);
      return c.json(body, status);
    }
  })
  .put("/profile", async (c) => {
    const user = await authedUser(c);
    if (user === null) {
      return c.json(errorBody("NOT_AUTHENTICATED", "You need to be signed in.", false), 401);
    }
    try {
      const parsed = AccountProfileSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue?.path.join(".") || "profile";
        return c.json(
          errorBody("BAD_REQUEST", issue === undefined ? "Invalid profile." : `${where}: ${issue.message}`, false),
          400,
        );
      }
      await saveAccountProfile(user.id, parsed.data);
      return c.json({ ok: true }, 200);
    } catch (err) {
      const { status, body } = handleAuthError(err);
      return c.json(body, status);
    }
  });
