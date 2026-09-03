import {
  CITATION_NEIGHBOUR_SPAN,
  CITATION_RE,
  FINAL_LIMIT,
  SPECULATIVE_CACHE_SIZE,
  SPECULATIVE_CACHE_TTL_MS,
  SPECULATIVE_MIN_CHARS,
  findRefs,
  neighbourRefs,
  normaliseQuery,
  type RetrievalDebugHit,
  type RetrievalResult,
  type RetrievalStrategy,
  type Stage,
  type TurnHit,
  type VerseHit,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { TTLCache } from "../lib/lru.js";
import { Timings } from "../lib/timings.js";
import { embedQuery, type EmbedResult } from "./embed.js";
import {
  fetchChapter,
  fetchTurns,
  fetchVersesInChapter,
  searchByRefs,
  searchHybrid,
  searchSpeaker,
  searchThematic,
  sparseArmMode,
} from "./qdrant.js";

export interface RetrieveOptions {
  query: string;
  sessionId: string;
  signal?: AbortSignal;
  onStage?: (stage: Stage, detail?: string) => void;
}

/* ─────────────────────────── intent routing ─────────────────────────── */

const CHAPTER_RE = /\bchapter\s+(1[0-8]|[1-9])\b/i;
const SPEAKERS: ReadonlyArray<{ canonical: string; re: RegExp }> = [
  { canonical: "Arjuna", re: /\barjuna\b/i },
  { canonical: "Krishna", re: /\b(krishna|kṛṣṇa|krsna|the blessed lord|bhagavan)\b/i },
  { canonical: "Sanjaya", re: /\b(sanjaya|sañjaya)\b/i },
  { canonical: "Dhritarashtra", re: /\b(dhritarashtra|dhṛtarāṣṭra|dhritarastra)\b/i },
];
const ASKING_VERB = /\b(ask|asks|asked|say|says|said|tell|told|reply|replied|answer|answered|question|respond|responded)\b/i;
const THEMATIC_RE =
  /\b(what does the gita say about|what does it say about|how should i|teach me about|overview|summari[sz]e|summary of|themes?|the whole|in general|big picture|main idea)\b/i;
const ABSTRACT_CONCEPTS =
  /\b(dharma|karma|moksha|bhakti|yoga|grief|duty|death|detachment|renunciation|devotion|desire|fear|anger|suffering|self|soul|atman|action|knowledge|meditation|surrender|equanimity|purpose|doubt)\b/i;

/**
 * A heuristic router, not a classifier. Order matters and first match wins.
 * The ambiguous cases are called out where they arise.
 */
export function classifyIntent(query: string): Exclude<RetrievalStrategy, "care"> {
  const q = query.trim();

  // A concrete ref beats everything: "what does 2.47 mean" is a lookup.
  if (CITATION_RE.test(q)) return "citation";

  // "chapter 12" WITHOUT a verse number. A bare "12.3" was already caught above.
  if (CHAPTER_RE.test(q)) return "chapter";

  // A named speaker plus an asking/saying verb. Naming Krishna while asking a
  // thematic question ("what does Krishna teach about duty") deliberately falls
  // through to thematic, because the speaker filter would narrow it wrongly.
  if (ASKING_VERB.test(q) && SPEAKERS.some((s) => s.re.test(q))) return "speaker";

  if (THEMATIC_RE.test(q)) return "thematic";

  const words = q.split(/\s+/).filter(Boolean);
  // A short query that is essentially one abstract concept is a broad ask.
  if (words.length <= 4 && ABSTRACT_CONCEPTS.test(q)) return "thematic";

  return "semantic";
}

function detectSpeaker(query: string): string | null {
  for (const s of SPEAKERS) if (s.re.test(query)) return s.canonical;
  return null;
}

/* ───────────────────── speculative retrieval cache ──────────────────── */

/**
 * Keyed by normalised QUERY only, deliberately not by session.
 *
 * Retrieval reads a public, immutable corpus and is session-independent, so
 * sharing a warm result across sessions is both safe and the point — it is what
 * makes `sources` land almost instantly after a debounced keystroke warmed it.
 */
const specCache = new TTLCache<string, RetrievalResult>(
  SPECULATIVE_CACHE_SIZE,
  SPECULATIVE_CACHE_TTL_MS,
);

export function takeSpeculative(query: string): RetrievalResult | null {
  const hit = specCache.get(normaliseQuery(query));
  return hit ? { ...hit, speculativeHit: true } : null;
}

export async function warmSpeculative(
  query: string,
  sessionId: string,
): Promise<RetrievalResult> {
  const result = await retrieve({ query, sessionId });
  specCache.set(normaliseQuery(query), result);
  return result;
}

/* ───────────────────────────── retrieval ────────────────────────────── */

function pickWeak(strategy: RetrievalStrategy, topScore: number, count: number) {
  const threshold = env.weakThresholds[strategy];
  return { weak: count === 0 || topScore < threshold, threshold };
}

export async function retrieve(opts: RetrieveOptions): Promise<RetrievalResult> {
  const { query, signal, onStage } = opts;
  const timings = new Timings();

  const cached = takeSpeculative(query);
  if (cached) {
    log.debug("retrieval served from the speculative cache", { strategy: cached.strategy });
    return cached;
  }

  const strategy = classifyIntent(query);
  let verses: VerseHit[] = [];
  let turns: TurnHit[] = [];
  let debugHits: RetrievalDebugHit[] = [];
  let embed: EmbedResult | null = null;

  if (strategy === "citation") {
    // No embedding at all: parse the refs, add neighbours, one Qdrant round
    // trip. This is what keeps the path under 100ms.
    const matches = findRefs(query);
    const refs = new Set<string>();
    for (const m of matches) {
      refs.add(m.ref);
      for (const n of neighbourRefs(m.chapter, m.verse, CITATION_NEIGHBOUR_SPAN)) refs.add(n);
    }
    onStage?.("searching", `citation · ${matches.length} ref(s), exact filter`);
    const stop = timings.start("search");
    verses = await searchByRefs([...refs]);
    stop();
    debugHits = verses.map((v, i) => ({
      ref: v.ref,
      layer: "verse" as const,
      score: v.score,
      arm: "filter",
      rank: i + 1,
    }));
  } else if (strategy === "chapter") {
    const m = CHAPTER_RE.exec(query);
    const n = m?.[1] !== undefined ? Number(m[1]) : 1;
    onStage?.("searching", `chapter ${n} · layer filter`);
    const stop = timings.start("search");
    const [summary, chapterVerses] = await Promise.all([
      fetchChapter(n),
      fetchVersesInChapter(n),
    ]);
    stop();
    verses = chapterVerses.slice(0, FINAL_LIMIT).map((v, i) => ({
      ...v,
      score: 1 - i * 0.001,
      via: "filter" as const,
    }));
    if (summary) {
      // Present the chapter summary as a synthetic turn so the model has prose
      // context to answer from without us inventing verse-level claims.
      turns = [
        {
          turnId: `chapter-${n}`,
          chapter: n,
          speaker: null,
          text: `Chapter ${n} — ${summary.title}\n\n${summary.summaryEn}`,
          refs: verses.map((v) => v.ref),
          score: 1,
        },
      ];
    }
    debugHits = verses.map((v, i) => ({
      ref: v.ref,
      layer: "verse" as const,
      score: v.score,
      arm: "filter",
      rank: i + 1,
    }));
  } else {
    onStage?.("embedding");
    const embedStop = timings.start("embed");
    embed = await embedQuery(query, signal);
    embedStop();
    // The embedding path goes in the stage detail so the debug panel can show
    // per-request truth rather than the current global configuration.
    onStage?.("embedding", `${embed.path} · ${embed.dim}d · ${embed.vectorName}`);

    const searchStop = timings.start("search");
    if (strategy === "speaker") {
      const speaker = detectSpeaker(query) ?? "Arjuna";
      onStage?.("searching", `speaker: ${speaker} · dense`);
      const res = await searchSpeaker(embed, speaker, FINAL_LIMIT);
      verses = res.hits;
      debugHits = res.debug;
    } else if (strategy === "thematic") {
      onStage?.("searching", `grouped by turn · ${FINAL_LIMIT} verses across passages`);
      const res = await searchThematic(embed, query);
      verses = res.hits;
      debugHits = res.debug;
    } else {
      onStage?.("searching", `hybrid rrf · sparse: ${sparseArmMode()}`);
      const res = await searchHybrid(embed, query, FINAL_LIMIT);
      verses = res.hits;
      debugHits = res.debug;
    }
    searchStop();
  }

  // SMALL-TO-BIG, for every path. Collect turn ids from the verse hits and pull
  // the turn-layer points: the model reads turns, the reader cites verses.
  if (turns.length === 0) {
    const turnIds = verses.map((v) => v.turnId).filter((t): t is string => Boolean(t));
    if (turnIds.length > 0) {
      onStage?.("expanding", `${new Set(turnIds).size} turn(s)`);
      const stop = timings.start("expand");
      turns = await fetchTurns(turnIds);
      stop();
    }
  }

  const topScore = verses.length > 0 ? Math.max(...verses.map((v) => v.score)) : 0;
  const { weak, threshold } = pickWeak(strategy, topScore, verses.length);

  return {
    strategy,
    verses,
    turns,
    weak,
    topScore,
    weakThreshold: threshold,
    embeddingPath: embed?.path ?? "skipped",
    sparseArmMode: sparseArmMode(),
    effectiveQuery: query,
    debugHits,
    timings: timings.snapshot(),
    speculativeHit: false,
  };
}
