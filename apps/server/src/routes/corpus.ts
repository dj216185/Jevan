import { Hono } from "hono";
import type { CorpusStoryResponse } from "@jevan/shared";
import { log } from "../logger.js";
import { getStory, storyVerseRefs } from "../services/corpus.js";
import { fetchVerses } from "../services/qdrant.js";

/**
 * GET /story — the opening data story.
 *
 * `getStory()` is a synchronous read of a value computed once at boot, so it
 * can never fail this request. Fetching the beat verses is the only part that
 * touches Qdrant live, and even that must not fail the whole response: a
 * reader who opens the app right as Qdrant hiccups should see the story with
 * its verse cards simply empty, not an error page.
 */
export const corpusRoutes = new Hono().get("/story", async (c) => {
  const story = getStory();

  let verses: CorpusStoryResponse["verses"] = [];
  try {
    verses = await fetchVerses(storyVerseRefs());
  } catch (err) {
    log.warn("could not fetch story beat verses", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const body: CorpusStoryResponse = { story, verses };
  return c.json(body);
});
