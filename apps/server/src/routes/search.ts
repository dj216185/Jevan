import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import { SearchQuerySchema, type SearchResponse } from "@jevan/shared";
import { now } from "../lib/timings.js";
import { requireSessionId } from "../middleware/session.js";
import { retrieve } from "../services/retrieve.js";

/**
 * Non-streaming search for the Cmd+K palette.
 *
 * Routed through the same intent classifier as chat, so typing "2.47" takes the
 * citation fast path and resolves without an embedding call — the palette should
 * feel instant for a ref, not merely fast.
 */
export const searchRoutes = new Hono().get(
  "/",
  validate("query", SearchQuerySchema),
  async (c) => {
    const { q, limit } = c.req.valid("query");
    const sessionId = requireSessionId(c);
    const started = now();

    const result = await retrieve({ query: q, sessionId, signal: c.req.raw.signal });

    const body: SearchResponse = {
      results: result.verses.slice(0, limit),
      strategy: result.strategy,
      embeddingPath: result.embeddingPath,
      ms: Math.round((now() - started) * 100) / 100,
    };
    return c.json(body);
  },
);
