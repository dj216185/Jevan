import { QdrantClient } from "@qdrant/js-client-rest";
import {
  STORY_SPINE,
  compareRefs,
  normaliseTurn,
  normaliseVerse,
  readLayer,
  type ChapterShape,
  type CorpusStory,
  type RawPayload,
  type SpeakerShare,
  type StoryBeat,
  type Verse,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { fetchChapters } from "./qdrant.js";

/**
 * The opening data story — see the header comment on shared/src/corpus.ts.
 *
 * Every number this module produces comes from one real pass over the live
 * collection at boot. Nothing here is hard-coded, on purpose: swap the corpus
 * for a different edition and this file re-tells the story from whatever is
 * actually there, rather than quietly going stale.
 */

/**
 * A second, dedicated QdrantClient. `services/qdrant.ts` keeps its client
 * private to that module and only exposes narrow, purpose-built queries — none
 * of which is "give me every point." A full-collection scroll is a distinct
 * access pattern this module owns end to end, so it gets its own connection
 * rather than reaching into another module's internals.
 */
const client = new QdrantClient({
  url: env.QDRANT_URL,
  ...(env.QDRANT_API_KEY !== null ? { apiKey: env.QDRANT_API_KEY } : {}),
});

type ScrollOffset = string | number | Record<string, unknown> | null | undefined;

/** Comfortably above the ~910-point corpus; almost every boot is a single page. */
const SCROLL_PAGE_SIZE = 1000;
/**
 * Hard stop on pagination. The corpus is immutable and small, but a scroll
 * loop with no ceiling is exactly the kind of thing that hangs a boot forever
 * if a future re-ingest is much larger than expected or a server misbehaves.
 */
const MAX_SCROLL_PAGES = 50;

/** One full pass over the collection's raw payloads, paginating defensively. */
async function scrollAllPayloads(): Promise<RawPayload[]> {
  const out: RawPayload[] = [];
  let offset: ScrollOffset = undefined;
  for (let page = 0; page < MAX_SCROLL_PAGES; page++) {
    const res = await client.scroll(env.QDRANT_COLLECTION, {
      limit: SCROLL_PAGE_SIZE,
      offset,
      with_payload: true,
      with_vector: false,
    });
    for (const point of res.points) {
      if (point.payload) out.push(point.payload as RawPayload);
    }
    if (res.next_page_offset === null || res.next_page_offset === undefined) break;
    offset = res.next_page_offset;
  }
  return out;
}

/* ─────────────────────────── speaker canonicalisation ────────────────────── */

/**
 * The four voices in the dialogue, keyed by their diacritic-stripped, lower-
 * cased form. This is a hand-authored, closed table — not a fuzzy matcher —
 * because collapsing the WRONG two speakers together would be a worse failure
 * than leaving an unrecognised one alone.
 *
 * Two distinct kinds of variation show up in public Gita datasets:
 *  - Pure diacritics ("Sañjaya" vs "Sanjaya"), which NFD + combining-mark
 *    removal already collapses to the same key on its own.
 *  - Anglicised spelling ("Kṛṣṇa" -> "Krishna" writes the vocalic ṛ as "ri" and
 *    ṣ as "sh"), which diacritic-stripping alone does NOT normalise — the
 *    stripped IAST form ("krsna") and the popular spelling ("krishna") are
 *    genuinely different strings, so both need an explicit entry below.
 */
const SPEAKER_ALIASES: Record<string, string> = {
  sanjaya: "Sanjaya",
  sanjay: "Sanjaya",

  dhritarashtra: "Dhritarashtra",
  dhrtarastra: "Dhritarashtra", // diacritic-stripped "Dhṛtarāṣṭra"
  dhritrashtra: "Dhritarashtra",

  arjuna: "Arjuna",
  arjun: "Arjuna",

  krishna: "Krishna",
  krsna: "Krishna", // diacritic-stripped "Kṛṣṇa"
  "sri krishna": "Krishna",
  "shri krishna": "Krishna",
  "lord krishna": "Krishna",
  "the blessed lord": "Krishna", // common in Sivananda/Prabhupada-style editions
  "blessed lord": "Krishna",
  bhagavan: "Krishna",
  "sri bhagavan": "Krishna",
  "shri bhagavan": "Krishna",
};

/**
 * Collapse a raw payload speaker string to one of the canonical labels above.
 * Falls back to the trimmed original for anything unrecognised — an unknown
 * speaker is surfaced honestly rather than silently discarded or mis-merged.
 */
function canonicalSpeaker(raw: string): string {
  const key = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  return SPEAKER_ALIASES[key] ?? raw.trim();
}

/* ─────────────────────────────── beat copy ────────────────────────────────── */

interface BeatContext {
  totalVerses: number;
  totalChapters: number;
  totalTurns: number;
  speakers: SpeakerShare[];
  longestChapter: ChapterShape | null;
  shortestChapter: ChapterShape | null;
}

/**
 * The authored two-sentence-or-less copy for each beat, with every number
 * drawn from `ctx` — nothing here is typed as a literal digit. `STORY_SPINE`
 * (shared/src/corpus.ts) is the closed, six-entry list this switches on.
 */
function liveBeatBody(id: string, ctx: BeatContext): string {
  switch (id) {
    case "opening":
      return `Chapter 1 of ${ctx.totalChapters}, and not a single arrow has flown yet.`;

    case "scale":
      return (
        `${ctx.totalVerses} verses. ${ctx.totalTurns} spoken passages. ` +
        `All of it happens in the pause before a battle, between two armies who are still just standing there.`
      );

    case "speakers": {
      const [first, second] = ctx.speakers;
      if (first === undefined) return "Almost the entire text is two people talking.";
      if (second === undefined) {
        return `${first.speaker} carries ${first.verses} of these verses alone.`;
      }
      return (
        `${first.speaker} carries ${first.verses} of these verses on his own. ${second.speaker} carries ` +
        `${second.verses} more. Almost everything left belongs to the narrator, describing the whole of it ` +
        `to a king who cannot see the battlefield himself.`
      );
    }

    case "arc": {
      const { longestChapter: longest, shortestChapter: shortest } = ctx;
      if (longest === null || shortest === null) {
        return "No chapter here argues quite like the one before it.";
      }
      return (
        `Chapter ${longest.chapter} — ${longest.title} — is the longest at ${longest.verses} verses. ` +
        `Chapter ${shortest.chapter} — ${shortest.title} — takes only ${shortest.verses}.`
      );
    }

    case "turn":
      return `${ctx.totalChapters} chapters after he couldn't lift his bow, he lifts it.`;

    case "invite":
      return "Ask him about a verse, a chapter, or the thing you actually came here with.";

    default:
      // STORY_SPINE is a closed, authored list of six ids; this branch cannot
      // run against real data and exists only so the function stays total
      // under strict mode.
      return "";
  }
}

/**
 * No digit ever appears here — see the `fromCollection: false` contract below.
 * Nor does any theological claim: this app is equally for a devotee and for
 * someone reading it as philosophy, and the intro is the worst possible place
 * to take a side on what Krishna is.
 */
const FALLBACK_BEAT_BODY: Record<string, string> = {
  opening: "Arjuna looks across the battlefield at people he loves, and his body simply gives out.",
  scale: "It happens between opposing armies who are still just standing there, waiting.",
  speakers: "It is almost entirely one long exchange between two people.",
  arc: "No chapter here argues quite like the one before it.",
  turn: "It ends with him picking the bow back up.",
  invite: "Ask Jeewan anything about it — the numbers just aren't loading right now.",
};

function fallbackBeatBody(id: string): string {
  return FALLBACK_BEAT_BODY[id] ?? "";
}

function buildBeats(ctx: BeatContext): StoryBeat[] {
  return STORY_SPINE.map((spine) => ({ ...spine, body: liveBeatBody(spine.id, ctx) }));
}

function buildFallbackBeats(): StoryBeat[] {
  return STORY_SPINE.map((spine) => ({ ...spine, body: fallbackBeatBody(spine.id) }));
}

/**
 * The honest empty story: zeroed counts, no chapters, and beats that read as
 * genuinely numberless narrative rather than "0 verses" masquerading as a fact.
 * Returned when Qdrant cannot be reached at boot.
 */
function fallbackStory(): CorpusStory {
  return {
    totalVerses: 0,
    totalChapters: 0,
    totalTurns: 0,
    speakers: [],
    chapters: [],
    longestChapter: null,
    shortestChapter: null,
    verseRefsOrdered: [],
    verseSpeakerIdx: [],
    beats: buildFallbackBeats(),
    fromCollection: false,
  };
}

/* ────────────────────────────── the real build ────────────────────────────── */

async function buildStory(): Promise<CorpusStory> {
  const [payloads, chapterSummaries] = await Promise.all([scrollAllPayloads(), fetchChapters()]);

  const verses = payloads
    .filter((p) => readLayer(p) === "verse")
    .map(normaliseVerse)
    .filter((v): v is Verse => v !== null);
  const totalVerses = verses.length;

  const totalTurns = payloads.filter(
    (p) => readLayer(p) === "turn" && normaliseTurn(p) !== null,
  ).length;

  const verseCountByChapter = new Map<number, number>();
  for (const v of verses) {
    verseCountByChapter.set(v.chapter, (verseCountByChapter.get(v.chapter) ?? 0) + 1);
  }

  // Prefer the count taken directly off verse-layer points over the
  // chapter-layer payload's own verse_count field: that field is ingestion-time
  // metadata that can drift, while this count IS the actual points — it is
  // ground truth by construction.
  const chapters: ChapterShape[] = chapterSummaries.map((c) => ({
    chapter: c.chapter,
    title: c.title,
    verses: verseCountByChapter.get(c.chapter) ?? 0,
  }));
  const totalChapters = chapters.length;

  const speakerCounts = new Map<string, number>();
  for (const v of verses) {
    if (v.speaker === null) continue;
    const name = canonicalSpeaker(v.speaker);
    speakerCounts.set(name, (speakerCounts.get(name) ?? 0) + 1);
  }
  const speakers: SpeakerShare[] = [...speakerCounts.entries()]
    .map(([speaker, count]) => ({
      speaker,
      verses: count,
      share: totalVerses > 0 ? count / totalVerses : 0,
    }))
    .sort((a, b) => b.verses - a.verses || a.speaker.localeCompare(b.speaker));

  let longestChapter: ChapterShape | null = null;
  let shortestChapter: ChapterShape | null = null;
  for (const c of chapters) {
    if (longestChapter === null || c.verses > longestChapter.verses) longestChapter = c;
    if (shortestChapter === null || c.verses < shortestChapter.verses) shortestChapter = c;
  }

  const beats = buildBeats({
    totalVerses,
    totalChapters,
    totalTurns,
    speakers,
    longestChapter,
    shortestChapter,
  });

  // Per-verse speaker, ascending by ref, as an index into `speakers`. This is
  // what lets the opening story colour one dot per verse by who actually speaks
  // it; distributing dots by aggregate share would look the same and be a lie.
  const speakerOrder = new Map(speakers.map((s, i) => [s.speaker, i]));
  const ordered = [...verses].sort((a, b) => compareRefs(a.ref, b.ref));
  const verseRefsOrdered = ordered.map((v) => v.ref);
  const verseSpeakerIdx = ordered.map((v) =>
    v.speaker === null ? -1 : (speakerOrder.get(canonicalSpeaker(v.speaker)) ?? -1),
  );

  return {
    totalVerses,
    totalChapters,
    totalTurns,
    speakers,
    chapters,
    longestChapter,
    shortestChapter,
    verseRefsOrdered,
    verseSpeakerIdx,
    beats,
    fromCollection: true,
  };
}

/* ──────────────────────────────── public API ──────────────────────────────── */

let cachedStory: CorpusStory | null = null;

/**
 * Called once at boot, alongside `qdrantBoot()`. Must never throw — a story
 * that failed to build degrades to `fallbackStory()` rather than taking the
 * whole server down; `/api/health` and the boot log are how an operator finds
 * out, not a crashed process.
 */
export async function corpusBoot(): Promise<void> {
  try {
    const story = await buildStory();
    cachedStory = story;
    log.info("corpus story ready", {
      totalVerses: story.totalVerses,
      totalTurns: story.totalTurns,
      totalChapters: story.totalChapters,
      speakers: story.speakers.map((s) => `${s.speaker}:${s.verses}`),
      longestChapter: story.longestChapter?.chapter ?? null,
      shortestChapter: story.shortestChapter?.chapter ?? null,
    });
  } catch (err) {
    log.error("corpus story boot failed; the opening story will render without live numbers", {
      error: err instanceof Error ? err.message : String(err),
    });
    cachedStory = fallbackStory();
  }
}

/** Memoised for the process lifetime. Safe to call before `corpusBoot()` resolves. */
export function getStory(): CorpusStory {
  return cachedStory ?? fallbackStory();
}

/** The non-null verseRefs from the story's beats, so the route can fetch real lines. */
export function storyVerseRefs(): string[] {
  return getStory()
    .beats.map((b) => b.verseRef)
    .filter((ref): ref is string => ref !== null);
}
