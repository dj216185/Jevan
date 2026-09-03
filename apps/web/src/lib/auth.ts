import { PublicUserSchema, type PublicUser } from "@jevan/shared";

/**
 * The logged-in user, persisted for fast startup. Only the PUBLIC user shape is
 * stored here — the auth token lives in an httpOnly cookie that JS never reads,
 * so there is nothing sensitive in localStorage.
 *
 * `clearAuthUser` does NOT touch the cookie; that is the logout endpoint's job
 * (clearing a cookie requires the server's Set-Cookie).
 */
const AUTH_KEY = "jevan.auth";

let memoryAuth: PublicUser | null = null;

export function loadAuthUser(): PublicUser | null {
  if (memoryAuth !== null) return memoryAuth;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (raw === null) return null;
    const parsed = PublicUserSchema.safeParse(JSON.parse(raw) as unknown);
    if (parsed.success) {
      memoryAuth = parsed.data;
      return parsed.data;
    }
  } catch {
    /* corrupt or private mode */
  }
  return null;
}

export function saveAuthUser(user: PublicUser): void {
  memoryAuth = user;
  try {
    window.localStorage.setItem(AUTH_KEY, JSON.stringify(user));
  } catch {
    /* private mode — memoryAuth still carries it for this session */
  }
}

export function clearAuthUser(): void {
  memoryAuth = null;
  try {
    window.localStorage.removeItem(AUTH_KEY);
  } catch {
    /* ignore */
  }
}
