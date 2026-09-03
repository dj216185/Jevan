import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import { SpeculateRequestSchema, type SpeculateResponse } from "@jevan/shared";
import { now } from "../lib/timings.js";
import { speculate } from "../services/specCache.js";

/**
 * Speculative retrieval, fired from a 400ms debounce while the reader types.
 * Must be cheap and must never throw: a failed speculation is simply a cold
 * submit, not a user-visible error.
 */
export const speculateRoutes = new Hono().post(
  "/",
  validate("json", SpeculateRequestSchema),
  async (c) => {
    const { sessionId, partial } = c.req.valid("json");
    const started = now();
    try {
      const body: SpeculateResponse = await speculate(sessionId, partial);
      return c.json(body);
    } catch {
      const body: SpeculateResponse = {
        warmed: false,
        strategy: null,
        verseCount: 0,
        ms: Math.round((now() - started) * 100) / 100,
      };
      return c.json(body);
    }
  },
);
