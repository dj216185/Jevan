import { UserProfileSchema, emptyProfile, type UserProfile } from "@jevan/shared";

/* ═══════════════════════════════════════════════════════════════════════════
   THE READER'S PROFILE — CLIENT-SIDE SOURCE OF TRUTH

   See the privacy posture comment at the top of packages/shared/src/profile.ts
   before touching this file. The short version: the browser owns this data.
   The server only ever sees it riding along on a single chat request and never
   persists it — so every read/write here is local, and every function in this
   module has to keep working (never throw) even when localStorage itself is
   hostile, which private browsing modes in some engines make it.

   Three keys, all namespaced under "jevan.":
     jevan.user          - durable, anonymous, client-minted id
     jevan.profile        - the UserProfile, as JSON
     jevan.story.seen     - "1" once the opening data story has been watched
   ═══════════════════════════════════════════════════════════════════════════ */

const USER_ID_KEY = "jevan.user";
const PROFILE_KEY = "jevan.profile";
const STORY_SEEN_KEY = "jevan.story.seen";

/** Reuses the wire constraint on userId rather than restating min/max here. */
const UserIdSchema = UserProfileSchema.shape.userId;

/* ────────────────────────────── Durable user id ───────────────────────── */

let cachedUserId: string | null = null;

function mintUserId(): string {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto.randomUUID === "function") {
    return webCrypto.randomUUID();
  }
  // Mirrors getSessionId()'s fallback in rpc.ts: randomUUID is unavailable in
  // insecure contexts (plain http on a LAN box), a normal way to demo this app.
  // getRandomValues still works there.
  const bytes = new Uint8Array(16);
  webCrypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function readStoredUserId(): string | null {
  try {
    const raw = window.localStorage.getItem(USER_ID_KEY);
    if (raw === null) return null;
    return UserIdSchema.safeParse(raw).success ? raw : null;
  } catch {
    // Storage access throws outright in some privacy modes.
    return null;
  }
}

function writeStoredUserId(id: string): void {
  try {
    window.localStorage.setItem(USER_ID_KEY, id);
  } catch {
    /* Ignored: getUserId()'s in-memory cache still gives a stable id for the
       life of the tab. */
  }
}

/**
 * The durable, anonymous id that keys server-side conversational memory (see
 * the server's anonymous memory identity). Minted once with crypto.randomUUID() and
 * persisted; when storage is unavailable for the whole session it still
 * returns a stable value via the module-level cache, so nothing upstream has
 * to special-case "no id yet".
 */
export function getUserId(): string {
  if (cachedUserId !== null) return cachedUserId;
  const stored = readStoredUserId();
  const id = stored ?? mintUserId();
  cachedUserId = id;
  if (stored === null) writeStoredUserId(id);
  return id;
}

/* ──────────────────────────────── Profile ─────────────────────────────── */

/**
 * In-memory mirror of the last profile this tab successfully saved. Used only
 * as a fallback when localStorage itself throws on access — it keeps the
 * reader's answers usable for the rest of the session instead of silently
 * reverting to an empty profile on every read.
 */
let memoryProfile: UserProfile | null = null;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Reads the profile straight from localStorage.
 *
 * Parsed with `safeParse`, never `parse`: a corrupt record, a hand-edited one,
 * or — most likely over time — one written by an earlier shape of this schema
 * must not crash the app on load. Any failure at all falls back to a fresh,
 * empty profile for the current user id. That silent-replace behaviour is
 * exactly why UserProfileSchema carries a version field (`v`): a future
 * migration can branch on it here instead of every old record becoming a
 * blank slate forever.
 */
export function loadProfile(): UserProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw === null) return memoryProfile ?? emptyProfile(getUserId());
    const parsed = UserProfileSchema.safeParse(parseJson(raw));
    return parsed.success ? parsed.data : emptyProfile(getUserId());
  } catch {
    // localStorage access itself threw (some private-browsing modes forbid it
    // outright). Fall back to whatever this tab already saved this session.
    return memoryProfile ?? emptyProfile(getUserId());
  }
}

/**
 * Persists the profile. Called on every field change during onboarding (not
 * just on completion) — see completeOnboarding/setProfileField in store.ts for
 * why: a reader who abandons the flow halfway keeps what they already typed.
 */
export function saveProfile(p: UserProfile): void {
  memoryProfile = p;
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* Ignored: memoryProfile still carries it for the rest of this session. */
  }
}

/**
 * Removes the stored profile and its in-memory mirror. Deliberately leaves
 * jevan.user untouched — "forget everything" clears what the reader said, not
 * the anonymous id that lets a later profile exist at all.
 */
export function clearProfile(): void {
  memoryProfile = null;
  try {
    window.localStorage.removeItem(PROFILE_KEY);
  } catch {
    /* Nothing left to roll back: the in-memory mirror is already cleared. */
  }
}

/* ─────────────────────────────── Story flag ───────────────────────────── */

/** In-memory fallback for the same reason as memoryProfile above. */
let storySeenMemory = false;

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    /* Private mode: the story replays next visit. Nagging once more beats
       permanently losing a feature nobody ever saw. */
  }
}

/** True once the opening data story has been watched (or explicitly closed). */
export function hasSeenStory(): boolean {
  return storySeenMemory || readFlag(STORY_SEEN_KEY);
}

/** Marks the story seen so it shows exactly once and never nags. */
export function markStorySeen(): void {
  storySeenMemory = true;
  writeFlag(STORY_SEEN_KEY);
}

/* ────────────────────────────── Onboarding ─────────────────────────────── */

/** True once onboarding was completed OR explicitly skipped — either ends it. */
export function hasOnboarded(): boolean {
  return loadProfile().completedAt !== null;
}
