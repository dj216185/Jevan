import { hc } from "hono/client";
import type { AppType } from "@jevan/server";
import {
  ApiErrorSchema,
  ChatRequestSchema,
  type AdviceResponse,
  type AuthResponse,
  type ChapterResponse,
  type ChaptersResponse,
  type CorpusStoryResponse,
  type ErrorCode,
  type EvalResponse,
  type HealthResponse,
  type Language,
  type MemoryItemKind,
  type MemoryResponse,
  type SearchResponse,
  type SharedConversation,
  type ShareRequest,
  type ShareResponse,
  type SpeculateResponse,
  type UserProfile,
  type VerseResponse,
} from "@jevan/shared";
import { getUserId } from "./profile.js";
import { readLang } from "./lang.js";

/* ═══════════════════════════════════════════════════════════════════════════
   THE TYPED RPC CLIENT

   Every non-streaming call in this app goes through `client`, which is typed by
   the server's own `AppType`. Nothing here describes a route by hand: the path,
   the params, the request body and the response shape are all inferred from the
   Hono app itself. Rename a route or change a response and this file stops
   compiling, which is the entire point — a signature drift becomes a build
   failure instead of a 400 in production at 3am.

   The base path is "/api" and it is RELATIVE on purpose. Vite proxies /api to
   the Hono server in dev; Hono serves this build from the same origin in prod.
   Same-origin in both environments means there is no CORS config anywhere in
   this repo, and the SSE connection is never a preflighted cross-origin request.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Same-origin API root. Shared with sse.ts so the two cannot drift apart. */
export const API_BASE = "/api";

/* ────────────────────────────── Session id ───────────────────────────── */

const SESSION_HEADER = "X-Session-Id";
const SESSION_STORAGE_KEY = "jevan.session.id";
/** Carries the durable, anonymous id from lib/profile.ts on every request. */
const USER_HEADER = "X-User-Id";
const LANGUAGE_HEADER = "X-Language";

/**
 * The wire constraint on a session id lives in @jevan/shared and is reused here
 * rather than restated, so a stored id that the server would reject can never
 * survive a reload.
 */
const SessionIdSchema = ChatRequestSchema.shape.sessionId;

let cachedSessionId: string | null = null;

function mintSessionId(): string {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto.randomUUID === "function") {
    return webCrypto.randomUUID();
  }
  // randomUUID is unavailable in insecure contexts (plain http on a LAN box),
  // which is a normal way to demo this app. getRandomValues still is.
  const bytes = new Uint8Array(16);
  webCrypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function readStoredSessionId(): string | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw === null) return null;
    return SessionIdSchema.safeParse(raw).success ? raw : null;
  } catch {
    // Storage access throws outright in some privacy modes. An in-memory id
    // still gives a coherent session for the life of the tab.
    return null;
  }
}

function writeStoredSessionId(id: string): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, id);
  } catch {
    /* Ignored: see readStoredSessionId. */
  }
}

/**
 * The current session id, minted and persisted on first use.
 *
 * Persisted rather than per-tab because the server buffers turns and warms the
 * speculative retrieval cache per session: keeping the id across a reload is
 * what lets a refresh mid-answer reattach to the turn that is still running.
 */
export function getSessionId(): string {
  if (cachedSessionId !== null) return cachedSessionId;
  const stored = readStoredSessionId();
  const id = stored ?? mintSessionId();
  cachedSessionId = id;
  if (stored === null) writeStoredSessionId(id);
  return id;
}

/**
 * Adopt an externally-owned session id (the store holds `sessionId` in state,
 * and a reset mints a new one). Keeping the header and the request body in
 * agreement matters: the server keys rate limits off the header and the
 * speculative cache off the body.
 */
export function setSessionId(id: string): void {
  if (!SessionIdSchema.safeParse(id).success) return;
  cachedSessionId = id;
  writeStoredSessionId(id);
}

/* ──────────────────────────────── Errors ─────────────────────────────── */

/**
 * A failed API call. `code` is one of @jevan/shared's ErrorCode values, so the
 * UI can map it to calm, specific copy; `recoverable` decides whether a retry
 * affordance is even offered.
 */
export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly recoverable: boolean;

  constructor(
    message: string,
    detail: { code: string; status: number; recoverable: boolean },
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = detail.code;
    this.status = detail.status;
    this.recoverable = detail.recoverable;
  }
}

/**
 * Codes for the case where the body is not our envelope at all — an HTML 502
 * page from an intermediary, say. Staying inside ErrorCode keeps the UI's
 * code-to-copy mapping exhaustive instead of falling through to a generic.
 */
function fallbackCode(status: number): ErrorCode {
  if (status === 429) return "RATE_LIMITED";
  if (status >= 400 && status < 500) return "BAD_REQUEST";
  return "INTERNAL";
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Build a typed error from a non-2xx response.
 *
 * Reads the body as text and validates it with ApiErrorSchema rather than
 * calling res.json(): a proxy error page would otherwise throw a SyntaxError
 * from inside the error path, replacing a useful message with a useless one.
 * Exported because sse.ts reports the same failures through onFatal.
 */
export async function readApiError(res: Response): Promise<ApiRequestError> {
  const raw = await res.text().catch(() => "");
  const parsed = ApiErrorSchema.safeParse(safeJson(raw));
  if (parsed.success) {
    const { code, message, recoverable } = parsed.data.error;
    return new ApiRequestError(message, { code, status: res.status, recoverable });
  }
  return new ApiRequestError(`Jeewan's server returned ${res.status}.`, {
    code: fallbackCode(res.status),
    status: res.status,
    // A 5xx or a 429 is worth trying again; a 4xx means the request itself was
    // wrong and repeating it verbatim will fail identically.
    recoverable: res.status >= 500 || res.status === 429,
  });
}

/* ──────────────────────────────── Client ─────────────────────────────── */

export const client = hc<AppType>(API_BASE, {
  // A function, not an object: both ids are read at request time. Captured
  // once at module load they would go stale the moment the session is reset,
  // and the header would then contradict the body of the very same request.
  // X-User-Id rides alongside X-Session-Id on EVERY call (not just the memory
  // ones) so the server can key conversational memory off it consistently.
  headers: () => ({
    [SESSION_HEADER]: getSessionId(),
    [USER_HEADER]: getUserId(),
    [LANGUAGE_HEADER]: readLang(),
  }),
  // Same-origin, so cookies (the httpOnly auth token) ride along by default.
  init: { credentials: "include" },
});

/* ─────────────────────────────── Wrappers ────────────────────────────── */

/** GET /api/verse/:ref — one verse, its turn, and its immediate neighbours. */
export async function getVerse(ref: string): Promise<VerseResponse> {
  const res = await client.verse[":ref"].$get({ param: { ref } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/chapter/:n — a chapter summary plus every verse in it. */
export async function getChapter(n: number): Promise<ChapterResponse> {
  // Path segments are strings on the wire; the server's z.coerce.number()
  // turns this back into a number, so the coupling stays honest either way.
  const res = await client.chapter[":n"].$get({ param: { n: String(n) } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/chapters — the 18-chapter index behind ChapterNav. */
export async function getChapters(): Promise<ChaptersResponse> {
  const res = await client.chapters.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/search — retrieval without generation, for the command palette. */
export async function search(q: string, limit?: number): Promise<SearchResponse> {
  const res = await client.search.$get({
    // Omitted rather than sent empty when absent, so the server's own default
    // limit applies instead of a client guess at it.
    query: { q, limit: limit === undefined ? undefined : String(limit) },
  });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** POST /api/advice — profile-to-text advice grounded in the Gita. */
export async function getAdvice(input: {
  profile: UserProfile;
  focus?: string;
  language?: Language;
}): Promise<AdviceResponse> {
  const res = await client.advice.$post({
    json: { profile: input.profile, focus: input.focus ?? "", language: input.language ?? "en" },
  });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/**
 * POST /api/speculate — warm the retrieval cache for a half-typed question.
 * Fire-and-forget from the caller's point of view; the payoff is a faster
 * `sources` event on the real turn.
 */
export async function speculate(
  sessionId: string,
  partial: string,
): Promise<SpeculateResponse> {
  const res = await client.speculate.$post({ json: { sessionId, partial } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/health — embedding path, Qdrant reachability, LLM configuration. */
export async function getHealth(): Promise<HealthResponse> {
  const res = await client.health.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** POST /api/share — persist a conversation and get its short URL back. */
export async function createShare(input: ShareRequest): Promise<ShareResponse> {
  const res = await client.share.$post({ json: input });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/share/:id — a shared conversation, for hydrating a read-only view. */
export async function getShare(id: string): Promise<SharedConversation> {
  const res = await client.share[":id"].$get({ param: { id } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/eval — the retrieval evaluation suite, surfaced in the debug panel. */
export async function runEval(): Promise<EvalResponse> {
  // No overrides: the server's defaults (retrieval-only, all cases) are the
  // run the debug panel wants.
  const res = await client.eval.$get({ query: {} });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/**
 * GET /api/corpus/story — the opening data story. Every number in it is
 * computed from the live collection at server boot; this call just fetches
 * that computation plus the real verses the beats point to.
 */
export async function getCorpusStory(): Promise<CorpusStoryResponse> {
  const res = await client.corpus.story.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** GET /api/memory — what Jeewan currently remembers about this reader. */
export async function getMemory(): Promise<MemoryResponse> {
  const res = await client.memory.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/**
 * DELETE /api/memory — forget one remembered item (`itemId`), or everything
 * for this user when it's omitted. Returns the memory AFTER the deletion, on
 * purpose: the server just performed it and knows the resulting shape
 * exactly, so the caller renders that truth instead of guessing at a patch.
 */
export async function deleteMemory(target?: {
  itemId?: string;
  kind?: MemoryItemKind;
}): Promise<MemoryResponse> {
  // A query param rather than a body: a DELETE with a JSON body is awkward for
  // proxies and caches, and the route validates it with MemoryDeleteSchema.
  const res = await client.memory.$delete({
    query: target ?? {},
  });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** Pause/resume both memory collection and prompt use without deleting it. */
export async function updateMemorySettings(enabled: boolean): Promise<MemoryResponse> {
  const res = await client.memory.$patch({ json: { enabled } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** Add a reader-controlled note, or edit one previously pinned. */
export async function savePinnedMemory(value: string, itemId?: string): Promise<MemoryResponse> {
  const res = await client.memory.$put({ json: { value, itemId } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/* ─────────────────────────────── Accounts ────────────────────────────── */

/** Create a Firebase account and exchange its ID token for a server session. */
export async function register(input: {
  email: string;
  password: string;
  name: string;
}): Promise<AuthResponse> {
  const { registerWithFirebase } = await import("./firebaseAuth.js");
  const idToken = await registerWithFirebase(input);
  const res = await client.auth.session.$post({ json: { idToken } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** Authenticate with Firebase and exchange its ID token for a server session. */
export async function login(input: { email: string; password: string }): Promise<AuthResponse> {
  const { loginWithFirebase } = await import("./firebaseAuth.js");
  const idToken = await loginWithFirebase(input);
  const res = await client.auth.session.$post({ json: { idToken } });
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

/** Authenticate with Google and exchange the Firebase ID token for the same secure session cookie. */
export async function loginWithGoogle(): Promise<AuthResponse & { isNewUser: boolean }> {
  const { loginWithGoogleFirebase } = await import("./firebaseAuth.js");
  const { idToken, isNewUser } = await loginWithGoogleFirebase();
  const res = await client.auth.session.$post({ json: { idToken } });
  if (!res.ok) throw await readApiError(res);
  return { ...(await res.json()), isNewUser };
}

/** POST /api/auth/logout — clear the auth cookie. */
export async function logout(): Promise<void> {
  await client.auth.logout.$post();
}

/** GET /api/auth/me — the user behind the cookie, or 401. */
export async function getMe(): Promise<AuthResponse> {
  const res = await client.auth.me.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}

export async function redeemReferral(code: string): Promise<void> {
  const res = await client.access.redeem.$post({ json: { code } });
  if (!res.ok) throw await readApiError(res);
}

/** PUT /api/auth/profile — sync the onboarding profile to the account. */
export async function updateAccountProfile(profile: Record<string, unknown>): Promise<void> {
  const res = await client.auth.profile.$put({ json: profile });
  if (!res.ok) throw await readApiError(res);
}

/** DELETE /api/auth/profile — remove the server-side onboarding profile. */
export async function deleteAccountProfile(): Promise<void> {
  const res = await client.auth.profile.$delete();
  if (!res.ok) throw await readApiError(res);
}

/** GET /api/auth/profile — the onboarding profile saved to this account, or null. */
export async function getAccountProfile(): Promise<{ profile: Record<string, unknown> | null }> {
  const res = await client.auth.profile.$get();
  if (!res.ok) throw await readApiError(res);
  return res.json();
}
