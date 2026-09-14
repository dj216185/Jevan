import { env } from "./env.js";
import { redactSecrets } from "./lib/redact.js";

/** Structured logger. Human-readable in dev, JSON in prod, secret-redacting always. */

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN = ORDER[env.LOG_LEVEL];

function fmtDev(level: Level, msg: string, fields: Record<string, unknown>): string {
  const keys = Object.keys(fields);
  if (keys.length === 0) return `${level.padEnd(5)} ${msg}`;
  const tail = keys
    .map((k) => `${k}=${typeof fields[k] === "string" ? fields[k] : JSON.stringify(fields[k])}`)
    .join(" ");
  return `${level.padEnd(5)} ${msg}  ${tail}`;
}

function make(bindings: Record<string, unknown>): Logger {
  const emit = (level: Level, rawMsg: string, fields?: Record<string, unknown>): void => {
    if (ORDER[level] < MIN) return;
    const msg = redactSecrets(rawMsg);
    const merged = redactSecrets({ ...bindings, ...(fields ?? {}) }) as Record<string, unknown>;
    const line =
      env.NODE_ENV === "production"
        ? JSON.stringify({ level, msg, time: new Date().toISOString(), ...merged })
        : fmtDev(level, msg, merged);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };

  return {
    debug: (m, f) => emit("debug", m, f),
    info: (m, f) => emit("info", m, f),
    warn: (m, f) => emit("warn", m, f),
    error: (m, f) => emit("error", m, f),
    child: (extra) => make({ ...bindings, ...extra }),
  };
}

export const log: Logger = make({});
