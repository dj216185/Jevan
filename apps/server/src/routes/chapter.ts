import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import {
  ChapterParamsSchema,
  type ApiError,
  type ChapterResponse,
  type ChaptersResponse,
} from "@jevan/shared";
import { fetchChapter, fetchChapters, fetchVersesInChapter } from "../services/qdrant.js";

/** GET /api/chapter/:n */
export const chapterRoutes = new Hono().get(
  "/:n",
  validate("param", ChapterParamsSchema),
  async (c) => {
    const { n } = c.req.valid("param");
    const [chapter, verses] = await Promise.all([fetchChapter(n), fetchVersesInChapter(n)]);
    if (chapter === null) {
      const body: ApiError = {
        error: {
          code: "TURN_NOT_FOUND",
          message: `No chapter-layer point for chapter ${n}.`,
          recoverable: false,
        },
      };
      return c.json(body, 404);
    }
    const body: ChapterResponse = { chapter, verses };
    return c.json(body);
  },
);

/** GET /api/chapters — the whole index, for ChapterNav. */
export const chaptersRoutes = new Hono().get("/", async (c) => {
  const body: ChaptersResponse = { chapters: await fetchChapters() };
  return c.json(body);
});
