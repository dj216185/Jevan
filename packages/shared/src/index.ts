/**
 * @jevan/shared — the single source of truth.
 *
 * Both apps import from here. There are no duplicated interfaces anywhere in
 * this repo; if you find yourself hand-writing a type that describes data
 * crossing the wire, it belongs in this package instead.
 */
export * from "./config.js";
export * from "./domain.js";
export * from "./events.js";
export * from "./refs.js";
export * from "./payload.js";
export * from "./profile.js";
export * from "./corpus.js";
export * from "./auth.js";
export * from "./api.js";
