import { CHAPTER_COUNT, CITATION_RE, CITATION_RE_GLOBAL } from "./config.js";

/**
 * Verse-reference handling. Shared so the server's validator and the client's
 * CitationChip can never disagree about what "2.47" means.
 */

export interface ParsedRef {
  chapter: number;
  verse: number;
  ref: string;
}

/** Verses per chapter, used to reject refs that cannot exist (e.g. "2.99"). */
export const VERSES_PER_CHAPTER: readonly number[] = [
  47, 72, 43, 42, 29, 47, 30, 28, 34, 42, 55, 20, 35, 27, 20, 24, 28, 78,
];

/** Total verses in the received text. 700 — a useful ingestion sanity check. */
export const TOTAL_VERSES = VERSES_PER_CHAPTER.reduce((a, b) => a + b, 0);

/** True when chapter/verse identifies a verse that actually exists. */
export function refExists(chapter: number, verse: number): boolean {
  if (!Number.isInteger(chapter) || !Number.isInteger(verse)) return false;
  if (chapter < 1 || chapter > CHAPTER_COUNT) return false;
  const max = VERSES_PER_CHAPTER[chapter - 1];
  return max !== undefined && verse >= 1 && verse <= max;
}

/** Canonical form: no zero padding, always a dot. "02:047" -> "2.47". */
export function canonicalRef(chapter: number, verse: number): string {
  return `${chapter}.${verse}`;
}

/**
 * Parse a single ref anywhere in `input`. Accepts "2.47", "2:47", "2. 47".
 * Returns null when nothing matches or the ref cannot exist.
 */
export function parseRef(input: string): ParsedRef | null {
  const m = CITATION_RE.exec(input);
  if (!m) return null;
  const chapter = Number(m[1]);
  const verse = Number(m[2]);
  if (!refExists(chapter, verse)) return null;
  return { chapter, verse, ref: canonicalRef(chapter, verse) };
}

/** Normalise any ref-ish string to canonical form, or null. */
export function normaliseRef(input: string): string | null {
  return parseRef(input)?.ref ?? null;
}

export interface RefMatch extends ParsedRef {
  /** Index of the match in the source string. */
  index: number;
  /** The literal matched text, e.g. "2:47". */
  raw: string;
}

/**
 * Find every existing verse ref in a block of text, in order.
 * Used server-side to emit `citation` events and to validate the model's refs.
 */
export function findRefs(text: string): RefMatch[] {
  const out: RefMatch[] = [];
  const re = new RegExp(CITATION_RE_GLOBAL.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const chapter = Number(m[1]);
    const verse = Number(m[2]);
    if (!refExists(chapter, verse)) continue;
    out.push({
      chapter,
      verse,
      ref: canonicalRef(chapter, verse),
      index: m.index,
      raw: m[0],
    });
  }
  return out;
}

/** Neighbours of a ref, clamped to real chapter bounds. Used by the citation path. */
export function neighbourRefs(chapter: number, verse: number, span = 1): string[] {
  const out: string[] = [];
  for (let v = verse - span; v <= verse + span; v++) {
    if (v === verse) continue;
    if (refExists(chapter, v)) out.push(canonicalRef(chapter, v));
  }
  return out;
}

/** Ascending sort comparator for refs. "10.1" sorts after "9.33". */
export function compareRefs(a: string, b: string): number {
  const pa = parseRef(a);
  const pb = parseRef(b);
  if (!pa || !pb) return a.localeCompare(b);
  return pa.chapter - pb.chapter || pa.verse - pb.verse;
}

/** Normalise a query for cache keys: lowercase, collapse whitespace, trim. */
export function normaliseQuery(q: string): string {
  return q.toLowerCase().replace(/\s+/g, " ").trim();
}
