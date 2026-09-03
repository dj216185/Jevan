import { randomBytes } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function randomChars(n: number): string {
  const bytes = randomBytes(n);
  let out = "";
  for (let i = 0; i < n; i++) {
    // bytes[i] is number|undefined under noUncheckedIndexedAccess.
    const byte = bytes[i] ?? 0;
    out += ALPHABET[byte % ALPHABET.length] ?? "0";
  }
  return out;
}

/** Sortable-ish prefixed id: time component first so logs group naturally. */
export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${randomChars(8)}`;
}

/** Short, URL-safe id for share links. */
export function shortId(): string {
  return randomChars(10);
}
