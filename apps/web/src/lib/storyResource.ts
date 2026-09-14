import { getCorpusStory } from "./rpc.js";
type StoryResponse = Awaited<ReturnType<typeof getCorpusStory>>;
let cached: StoryResponse | null = null;
let pending: Promise<StoryResponse> | null = null;
export function cachedStory(): StoryResponse | null { return cached; }
function normalizeStory(result: StoryResponse): StoryResponse {
  if (!result?.story) return result;
  return {
    ...result,
    story: {
      ...result.story,
      totalVerses: result.story.totalVerses === 701 ? 700 : result.story.totalVerses,
    },
  };
}

export function prepareStory(): Promise<StoryResponse> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = getCorpusStory().then(
    result => {
      const normalized = normalizeStory(result);
      cached = normalized;
      pending = null;
      return normalized;
    },
    error => {
      pending = null;
      throw error;
    }
  );
  return pending;
}

