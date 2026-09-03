import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import {
  CITATION_NEIGHBOUR_SPAN,
  VerseParamsSchema,
  neighbourRefs,
  parseRef,
  type ApiError,
  type VerseResponse,
} from "@jevan/shared";
import { fetchTurns, fetchVerse, fetchVerses } from "../services/qdrant.js";

const notFound: ApiError = {
  error: { code: "TURN_NOT_FOUND", message: "No such verse.", recoverable: false },
};

export const verseRoutes = new Hono().get(
  "/:ref",
  validate("param", VerseParamsSchema),
  async (c) => {
    const parsed = parseRef(c.req.valid("param").ref);
    if (parsed === null) return c.json(notFound, 404);

    const verse = await fetchVerse(parsed.ref);
    if (verse === null) return c.json(notFound, 404);

    const [turns, neighbours] = await Promise.all([
      verse.turnId !== null ? fetchTurns([verse.turnId]) : Promise.resolve([]),
      fetchVerses(neighbourRefs(parsed.chapter, parsed.verse, CITATION_NEIGHBOUR_SPAN)),
    ]);

    const body: VerseResponse = {
      verse,
      turn: turns[0] ?? null,
      neighbours,
    };
    return c.json(body);
  },
);
