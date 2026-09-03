import type { Context } from "hono";

/**
 * Cookie helpers. No cookie-parser dependency — the header is a simple
 * `name=value; name2=value2` string, and Hono hands us the raw header.
 */

export function readCookie(c: Context, name: string): string | null {
  const header = c.req.header("cookie");
  if (header === undefined) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        // A malformed percent escape is an invalid cookie, not a server error.
        return null;
      }
    }
  }
  return null;
}

/**
 * The auth cookie. HttpOnly (JS cannot read it), SameSite=Lax (CSRF-resistant
 * for a same-origin SPA that never needs cross-site sends), explicit Max-Age so
 * the browser can evict it when the token expires.
 */
export function authCookie(name: string, token: string, maxAgeMs: number, secure = false): string {
  const secureAttribute = secure ? "; Secure" : "";
  return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secureAttribute}`;
}

export function clearAuthCookie(name: string, secure = false): string {
  const secureAttribute = secure ? "; Secure" : "";
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureAttribute}`;
}
