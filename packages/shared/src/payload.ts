import { z } from "zod";
import {
  type ChapterSummary,
  type Layer,
  type TranslationAlt,
  type Verse,
  type WordMeaning,
} from "./domain.js";
import { canonicalRef, refExists } from "./refs.js";

/**
 * Qdrant payload normalisation.
 *
 * The `gita_hybrid` collection is pre-existing and authoritative: this app
 * never writes to it. That means the ingestion pipeline chose the payload field
 * names, and a mismatch between what it wrote and what this app reads would
 * otherwise surface as "retrieval returns nothing" with no error anywhere.
 *
 * So every field is read through an alias list covering the conventions used by
 * the common public Gita datasets, and `probePayloadShape()` reports at boot
 * which names were actually found. A missing REQUIRED field is a loud warning
 * on /api/health, not a silent empty rail.
 */

/** Alias lists, most-canonical first. */
export const PAYLOAD_ALIASES = {
  ref: ["ref", "verse_ref", "id", "sloka_ref", "chapter_verse"],
  chapter: ["chapter", "chapter_number", "ch", "adhyaya"],
  verse: ["verse", "verse_number", "shloka_number", "sloka", "v"],
  layer: ["layer", "level", "granularity", "type"],
  devanagari: ["devanagari", "sanskrit", "shloka", "sloka", "text_sa", "verse_sa", "slok"],
  transliteration: ["transliteration", "iast", "romanized", "translit", "text_iast"],
  translation: ["translation", "translation_en", "text_en", "english", "meaning_en", "et"],
  wordMeanings: ["word_meanings", "word_meaning", "padartha", "glossary", "wbw"],
  translationsAlt: ["translations_alt", "alt_translations", "translations", "commentaries"],
  speaker: ["speaker", "who", "vaktā", "vakta"],
  turnId: ["turn_id", "turnId", "turn", "segment_id"],
  chapterTitle: ["chapter_title", "chapter_name", "adhyaya_name", "title"],
  summaryEn: ["summary_en", "summary", "chapter_summary", "description"],
  title: ["title", "name", "chapter_title", "chapter_name"],
  titleSanskrit: ["title_sa", "title_sanskrit", "name_sa", "adhyaya_name_sa"],
  verseCount: ["verse_count", "verses_count", "num_verses", "total_verses"],
  text: ["text", "content", "turn_text", "passage", "body", "translation"],
  refs: ["refs", "verse_refs", "verses", "members"],
} as const satisfies Record<string, readonly string[]>;

export type PayloadField = keyof typeof PAYLOAD_ALIASES;

/** Raw Qdrant payload: an untrusted bag. */
export type RawPayload = Record<string, unknown>;

function pick(payload: RawPayload, field: PayloadField): unknown {
  for (const key of PAYLOAD_ALIASES[field]) {
    const v = payload[key];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

/** Which alias actually matched — for the boot probe and the debug panel. */
function pickKey(payload: RawPayload, field: PayloadField): string | null {
  for (const key of PAYLOAD_ALIASES[field]) {
    const v = payload[key];
    if (v !== undefined && v !== null && v !== "") return key;
  }
  return null;
}

const asString = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : "";

const asInt = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string") {
    const n = Number.parseInt(v, 10);
    if (Number.isFinite(n)) return n;
  }
  return null;
};

/** Word meanings arrive as objects, as "word: gloss" strings, or as a map. */
function normaliseWordMeanings(v: unknown): WordMeaning[] {
  if (Array.isArray(v)) {
    return v.flatMap((entry): WordMeaning[] => {
      if (typeof entry === "string") {
        const [word, ...rest] = entry.split(/\s*[:=—–-]\s*/);
        if (!word || rest.length === 0) return [];
        return [{ word: word.trim(), meaning: rest.join(" - ").trim() }];
      }
      if (entry && typeof entry === "object") {
        const o = entry as RawPayload;
        const word = asString(o["word"] ?? o["term"] ?? o["sa"]);
        const meaning = asString(o["meaning"] ?? o["gloss"] ?? o["en"] ?? o["definition"]);
        if (!word || !meaning) return [];
        return [{ word, meaning }];
      }
      return [];
    });
  }
  if (v && typeof v === "object") {
    return Object.entries(v as RawPayload)
      .map(([word, meaning]) => ({ word, meaning: asString(meaning) }))
      .filter((w) => w.word && w.meaning);
  }
  if (typeof v === "string" && v.trim()) {
    // A single "a: b; c: d" blob.
    return v
      .split(/\s*[;|]\s*/)
      .map((chunk) => {
        const [word, ...rest] = chunk.split(/\s*[:=]\s*/);
        return { word: (word ?? "").trim(), meaning: rest.join(": ").trim() };
      })
      .filter((w) => w.word && w.meaning);
  }
  return [];
}

/** Alt translations arrive as [{author,text}], or as {author: text}. */
function normaliseTranslationsAlt(v: unknown): TranslationAlt[] {
  if (Array.isArray(v)) {
    return v.flatMap((entry): TranslationAlt[] => {
      if (!entry || typeof entry !== "object") return [];
      const o = entry as RawPayload;
      const author = asString(o["author"] ?? o["translator"] ?? o["name"] ?? o["source"]);
      const text = asString(o["text"] ?? o["translation"] ?? o["en"] ?? o["content"]);
      if (!text) return [];
      return [{ author: author || "Unattributed", text }];
    });
  }
  if (v && typeof v === "object") {
    return Object.entries(v as RawPayload)
      .map(([author, text]) => ({ author, text: asString(text) }))
      .filter((t) => t.text);
  }
  return [];
}

function normaliseRefList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((entry) => {
      if (typeof entry === "string") return entry;
      if (entry && typeof entry === "object") {
        const o = entry as RawPayload;
        return asString(o["ref"] ?? o["verse_ref"]);
      }
      return "";
    })
    .filter(Boolean);
}

/** Read the layer, defaulting to `verse` when the collection omits it. */
export function readLayer(payload: RawPayload): Layer {
  const raw = asString(pick(payload, "layer")).toLowerCase();
  if (raw === "turn" || raw === "turns" || raw === "segment") return "turn";
  if (raw === "chapter" || raw === "chapters" || raw === "adhyaya") return "chapter";
  return "verse";
}

/**
 * Derive `ref`, `chapter` and `verse` from whatever is present. Prefers the
 * explicit numeric fields; falls back to parsing a "2.47"-shaped ref string.
 */
function readRefTriple(
  payload: RawPayload,
): { ref: string; chapter: number; verse: number } | null {
  const chapter = asInt(pick(payload, "chapter"));
  const verse = asInt(pick(payload, "verse"));
  if (chapter !== null && verse !== null && refExists(chapter, verse)) {
    return { ref: canonicalRef(chapter, verse), chapter, verse };
  }
  const rawRef = asString(pick(payload, "ref"));
  const m = /(\d{1,2})\s*[.:]\s*(\d{1,3})/.exec(rawRef);
  if (m) {
    const c = Number(m[1]);
    const v = Number(m[2]);
    if (refExists(c, v)) return { ref: canonicalRef(c, v), chapter: c, verse: v };
  }
  return null;
}

/**
 * Normalise a verse-layer payload. Returns null when the point cannot be
 * identified as a real verse — better to drop one malformed point than to
 * render a card with an invented reference.
 */
export function normaliseVerse(payload: RawPayload): Verse | null {
  const triple = readRefTriple(payload);
  if (!triple) return null;
  const translation = asString(pick(payload, "translation")) || asString(pick(payload, "text"));
  if (!translation) return null;
  return {
    ref: triple.ref,
    chapter: triple.chapter,
    verse: triple.verse,
    devanagari: asString(pick(payload, "devanagari")),
    transliteration: asString(pick(payload, "transliteration")),
    translation,
    wordMeanings: normaliseWordMeanings(pick(payload, "wordMeanings")),
    translationsAlt: normaliseTranslationsAlt(pick(payload, "translationsAlt")),
    speaker: asString(pick(payload, "speaker")) || null,
    turnId: asString(pick(payload, "turnId")) || null,
    chapterTitle: asString(pick(payload, "chapterTitle")) || null,
  };
}

export interface NormalisedTurn {
  turnId: string;
  chapter: number;
  speaker: string | null;
  text: string;
  refs: string[];
}

/** Normalise a turn-layer payload. */
export function normaliseTurn(payload: RawPayload): NormalisedTurn | null {
  const turnId = asString(pick(payload, "turnId"));
  const text = asString(pick(payload, "text"));
  if (!turnId || !text) return null;
  const chapter = asInt(pick(payload, "chapter")) ?? 0;
  return {
    turnId,
    chapter: chapter >= 1 && chapter <= 18 ? chapter : 1,
    speaker: asString(pick(payload, "speaker")) || null,
    text,
    refs: normaliseRefList(pick(payload, "refs")),
  };
}

/** Normalise a chapter-layer payload. */
export function normaliseChapter(payload: RawPayload): ChapterSummary | null {
  const chapter = asInt(pick(payload, "chapter"));
  if (chapter === null || chapter < 1 || chapter > 18) return null;
  const summaryEn = asString(pick(payload, "summaryEn")) || asString(pick(payload, "text"));
  return {
    chapter,
    title: asString(pick(payload, "title")) || `Chapter ${chapter}`,
    titleSanskrit: asString(pick(payload, "titleSanskrit")) || null,
    summaryEn,
    verseCount: asInt(pick(payload, "verseCount")) ?? 0,
  };
}

/* ─────────────────────── Boot-time shape probe ─────────────────────── */

export const PayloadProbeSchema = z.object({
  /** Field -> the alias that matched in the sampled points, or null. */
  resolved: z.record(z.string(), z.string().nullable()),
  /** Required fields that resolved to nothing. Non-empty means degraded. */
  missingRequired: z.array(z.string()),
  /** Optional fields that resolved to nothing. Cosmetic degradation only. */
  missingOptional: z.array(z.string()),
  sampledPoints: z.number().int(),
  /** Layer values actually present in the collection. */
  layersSeen: z.array(z.string()),
  healthy: z.boolean(),
});
export type PayloadProbe = z.infer<typeof PayloadProbeSchema>;

const REQUIRED_VERSE_FIELDS: PayloadField[] = ["translation", "layer"];
const OPTIONAL_VERSE_FIELDS: PayloadField[] = [
  "devanagari",
  "transliteration",
  "wordMeanings",
  "translationsAlt",
  "speaker",
  "turnId",
  "chapterTitle",
];

/**
 * Inspect a sample of real points and report which payload aliases matched.
 * Called once at boot; the result is served from /api/health and rendered in
 * the debug panel, so a schema drift is visible in seconds instead of
 * presenting as mysteriously bad answers.
 */
export function probePayloadShape(samples: RawPayload[]): PayloadProbe {
  const resolved: Record<string, string | null> = {};
  const fields = [
    "ref",
    "chapter",
    "verse",
    ...REQUIRED_VERSE_FIELDS,
    ...OPTIONAL_VERSE_FIELDS,
  ] as PayloadField[];

  for (const field of fields) {
    resolved[field] = null;
    for (const sample of samples) {
      const key = pickKey(sample, field);
      if (key) {
        resolved[field] = key;
        break;
      }
    }
  }

  // ref is satisfiable either directly or via chapter+verse.
  const hasRefIdentity =
    resolved["ref"] !== null || (resolved["chapter"] !== null && resolved["verse"] !== null);

  const missingRequired = REQUIRED_VERSE_FIELDS.filter((f) => resolved[f] === null).map(String);
  if (!hasRefIdentity) missingRequired.push("ref|chapter+verse");

  const layersSeen = [...new Set(samples.map((s) => readLayer(s)))];

  return {
    resolved,
    missingRequired,
    missingOptional: OPTIONAL_VERSE_FIELDS.filter((f) => resolved[f] === null).map(String),
    sampledPoints: samples.length,
    layersSeen,
    healthy: missingRequired.length === 0,
  };
}
