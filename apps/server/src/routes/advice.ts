import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  AdviceRequestSchema,
  AdviceResponseSchema,
  profileHasContent,
  type AdviceRequest,
  type AdviceResponse,
  type ApiError,
  type ChapterSummary,
  type RetrievalResult,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { buildAdviceMessages, buildCareMessages } from "../prompts/jevan.js";
import { memoryIdentityFromRequest } from "./memoryIdentity.js";
import { getLlm } from "../services/llm.js";
import { compactMemory, recordTurn } from "../services/memory.js";
import { fetchChapters } from "../services/qdrant.js";
import { retrieve } from "../services/retrieve.js";
import { assessSafety } from "../services/safety.js";

/**
 * POST /api/advice — profile-to-text advice.
 *
 * The reader's onboarding answers (plus an optional focus) are turned into one
 * composed piece of advice, grounded in retrieved Gita passages. This is NOT a
 * stream: it is a single `complete()` call, because the reader wants one
 * considered answer, not a live turn.
 *
 * The safety bypass is identical in spirit to chat: if the focus or the
 * profile-derived query reads as a crisis, advice is the wrong response. The
 * care path returns the support message with no verses and no citations.
 */

const NO_FOCUS = "what the Gita has to say that bears on their situation";

/** Build the retrieval query from the reader's profile when no focus was given. */
function deriveFocusQuery(profile: AdviceRequest["profile"]): string {
  const parts: string[] = [];
  if (profile.weighing.trim() !== "") parts.push(profile.weighing.trim());
  if (profile.broughtYou.trim() !== "") parts.push(profile.broughtYou.trim());
  if (profile.duties.length > 0) parts.push(`duty to ${profile.duties.join(", ")}`);
  switch (profile.season) {
    case "loss":
      parts.push("grief and loss");
      break;
    case "transition":
      parts.push("change and transition");
      break;
    case "early-career":
      parts.push("starting out in work and life");
      break;
    case "building":
      parts.push("being deep in the middle of work and family");
      break;
    case "caring":
      parts.push("caring for someone who depends on them");
      break;
    case "raising":
      parts.push("raising others");
      break;
    default:
      break;
  }
  for (const want of profile.wants) {
    switch (want) {
      case "comfort":
        parts.push("comfort and consolation");
        break;
      case "clarity":
        parts.push("clarity in decision-making");
        break;
      case "practice":
        parts.push("how to put this into practice");
        break;
      default:
        break;
    }
  }
  if (parts.length === 0) return NO_FOCUS;
  const joined = parts.slice(0, 3).join("; ");
  return `What does the Gita say about: ${joined}?`;
}

export const adviceRoutes = new Hono().post(
  "/",
  zValidator("json", AdviceRequestSchema, (result, c) => {
    if (result.success) return;
    const issue = result.error.issues[0];
    const payload: ApiError = {
      error: {
        code: "BAD_REQUEST",
        message: issue?.message ?? "That request could not be understood.",
        recoverable: false,
      },
    };
    return c.json(payload, 400);
  }),
  async (c) => {
    const body = c.req.valid("json");
    const logger = log.child({ route: "advice", userId: body.profile.userId });

    // No profile content = nothing to advise on. Fail fast rather than emit a
    // generic fortune-cookie.
    if (!profileHasContent(body.profile)) {
      return c.json(
        {
          error: {
            code: "BAD_REQUEST",
            message: "Complete the eight questions first so Jeewan has something to go on.",
            recoverable: false,
          },
        } as ApiError,
        400,
      );
    }

    const focus = body.focus.trim() !== "" ? body.focus.trim() : deriveFocusQuery(body.profile);
    // Authed account id wins when present (durable across devices), else the
    // profile's durable userId — same seam as chat.ts.
    const memoryIdentity = await memoryIdentityFromRequest(c, body.profile);

    /* ── 1. safety, before anything touches the corpus ── */
    const safety = assessSafety(focus, env.CARE_DEFAULT_REGION);
    if (safety.verdict === "crisis") {
      logger.info("advice: care path engaged", { matched: safety.matched });
      try {
        const llm = getLlm();
        const { text } = await llm.complete({
          messages: buildCareMessages({
            question: focus,
            resources: safety.resources,
            name: body.profile.name,
            language: body.language,
          }),
          signal: c.req.raw.signal,
        });
        return c.json({
          advice: text,
          verses: [],
          turns: [],
          strategy: "care",
          weak: false,
          focus,
          createdAt: Date.now(),
        } satisfies AdviceResponse);
      } catch (err) {
        logger.error("advice: care path failed", { err: String(err) });
        return c.json(
          {
            error: {
              code: "LLM_FAILED",
              message: "Jeewan could not respond just now. Please try again.",
              recoverable: true,
            },
          } as ApiError,
          503,
        );
      }
    }

    /* ── 2. retrieval ── */
    let result: RetrievalResult;
    try {
      result = await retrieve({
        query: focus,
        sessionId: body.profile.userId,
        signal: c.req.raw.signal,
      });
    } catch (err) {
      logger.error("advice: retrieval failed", { err: String(err) });
      const code = err instanceof Error && /QdrantUnreachable/i.test(err.message)
        ? "QDRANT_UNREACHABLE"
        : "EMBED_FAILED";
      return c.json(
        {
          error: {
            code,
            message:
              code === "QDRANT_UNREACHABLE"
                ? "The verse library is unreachable at the moment. Please try again."
                : "Jeewan could not read your request just now. Please try again.",
            recoverable: true,
          },
        } as ApiError,
        code === "QDRANT_UNREACHABLE" ? 503 : 503,
      );
    }

    /* ── 3. generate ── */
    const chaptersPromise: Promise<ChapterSummary[]> = fetchChapters().catch(() => []);
    const chapters = await chaptersPromise;
    const memory = await compactMemory(memoryIdentity, body.language).catch((err: unknown) => {
      logger.warn("advice: memory read failed", { err: String(err) });
      return "";
    });

    try {
      const llm = getLlm();
      const { text } = await llm.complete({
        messages: buildAdviceMessages({
          chapters,
          result,
          memory,
          focus,
          profile: body.profile,
          language: body.language,
        }),
        signal: c.req.raw.signal,
      });

      const response: AdviceResponse = {
        advice: text.trim(),
        verses: result.verses,
        turns: result.turns,
        strategy: result.strategy,
        weak: result.weak,
        focus,
        createdAt: Date.now(),
      };

      await recordTurn(memoryIdentity, {
        question: focus,
        refs: result.verses.map((verse) => verse.ref),
        language: body.language,
      }).catch((err: unknown) => logger.warn("advice: memory write failed", { err: String(err) }));

      // Advise exactly once per focus: record the turn so a re-ask does not
      // start from nowhere, but this route is stateless by design.
      return c.json(response);
    } catch (err) {
      logger.error("advice: generation failed", { err: String(err) });
      const code =
        err instanceof Error && /rate|limit/i.test(err.message) ? "LLM_RATE_LIMITED" : "LLM_FAILED";
      return c.json(
        {
          error: {
            code,
            message:
              code === "LLM_RATE_LIMITED"
                ? "Jeewan has hit the model provider's rate limit. Please try again shortly."
                : "Jeewan lost the thread while answering. Please try again.",
            recoverable: true,
          },
        } as ApiError,
        code === "LLM_RATE_LIMITED" ? 429 : 503,
      );
    }
  },
);
