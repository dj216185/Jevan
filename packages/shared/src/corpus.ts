import { z } from "zod";

/**
 * The first-open story.
 *
 * Every number in it is COMPUTED FROM THE COLLECTION at boot, not hard-coded.
 * That is the whole point: this is a story about what the data actually
 * contains, so a story beat that cannot be sourced from a real point in
 * `gita_hybrid` does not belong here. If the corpus is swapped, the story
 * re-tells itself.
 */

export const SpeakerShareSchema = z.object({
  speaker: z.string(),
  verses: z.number().int().min(0),
  /** 0–1, of the whole text. */
  share: z.number().min(0).max(1),
});
export type SpeakerShare = z.infer<typeof SpeakerShareSchema>;

export const ChapterShapeSchema = z.object({
  chapter: z.number().int().min(1).max(18),
  title: z.string(),
  verses: z.number().int().min(0),
});
export type ChapterShape = z.infer<typeof ChapterShapeSchema>;

/**
 * A single beat of the story. `verseRef` anchors the beat to a real verse so the
 * UI can show the actual line rather than a paraphrase of it.
 */
export const StoryBeatSchema = z.object({
  id: z.string(),
  /** Large, set in the serif. One idea. */
  headline: z.string(),
  /** One or two quiet sentences underneath. */
  body: z.string(),
  /** A real verse to display with this beat, if there is one. */
  verseRef: z.string().nullable(),
  /** Which visual the beat drives. The client owns how each one looks. */
  visual: z.enum(["opening", "scale", "speakers", "arc", "turn", "invite"]),
});
export type StoryBeat = z.infer<typeof StoryBeatSchema>;

export const CorpusStorySchema = z.object({
  totalVerses: z.number().int(),
  totalChapters: z.number().int(),
  /** Turn-layer points — the contiguous speech units. */
  totalTurns: z.number().int(),
  speakers: z.array(SpeakerShareSchema),
  chapters: z.array(ChapterShapeSchema),
  longestChapter: ChapterShapeSchema.nullable(),
  shortestChapter: ChapterShapeSchema.nullable(),
  /**
   * Every verse's ref, ascending. Parallel to `verseSpeakerIdx`.
   *
   * These two arrays exist so the opening story can colour ONE DOT PER VERSE by
   * who actually speaks it. Aggregate shares alone would force the UI to
   * distribute dots by ratio — which would look identical and be a fabrication.
   * ~700 entries, a little over a kilobyte gzipped; worth it to keep the
   * story's single best moment honest.
   */
  verseRefsOrdered: z.array(z.string()),
  /** Index into `speakers` for each entry of `verseRefsOrdered`; -1 if unknown. */
  verseSpeakerIdx: z.array(z.number().int()),
  beats: z.array(StoryBeatSchema),
  /** True when the numbers came from the live collection rather than fallbacks. */
  fromCollection: z.boolean(),
});
export type CorpusStory = z.infer<typeof CorpusStorySchema>;

/**
 * The narrative spine. Text is authored; every NUMBER is injected from the live
 * corpus by the server, and every `verseRef` is fetched and rendered as the real
 * verse. The arc is the honest one: it opens with a man who cannot act and ends
 * with him acting.
 */
export const STORY_SPINE: readonly Omit<StoryBeat, "body">[] = [
  {
    id: "opening",
    headline: "It opens with a man who cannot move.",
    verseRef: "1.29",
    visual: "opening",
  },
  {
    id: "scale",
    headline: "One conversation. One afternoon.",
    verseRef: null,
    visual: "scale",
  },
  {
    id: "speakers",
    headline: "Almost all of it is two people talking.",
    verseRef: null,
    visual: "speakers",
  },
  {
    id: "arc",
    headline: "Eighteen chapters, and the ground keeps shifting.",
    verseRef: null,
    visual: "arc",
  },
  {
    id: "turn",
    headline: "It ends with him picking up the bow.",
    verseRef: "18.73",
    visual: "turn",
  },
  {
    id: "invite",
    headline: "You're allowed to ask it anything.",
    verseRef: null,
    visual: "invite",
  },
];

/* ─────────────────────────── memory management ─────────────────────────── */

/**
 * What Jeewan remembers, shown to the reader in plain language and deletable
 * item by item. Anything the app retains about a person should be visible to
 * that person; a memory they cannot see or delete is a memory they did not
 * agree to.
 */
export const MemoryItemKindSchema = z.enum(["topic", "verse", "personal", "pinned"]);
export type MemoryItemKind = z.infer<typeof MemoryItemKindSchema>;

export const MemoryReasonSchema = z.enum(["reader-mentioned", "verse-cited", "reader-pinned"]);
export type MemoryReason = z.infer<typeof MemoryReasonSchema>;

export const MemoryItemSchema = z.object({
  id: z.string(),
  kind: MemoryItemKindSchema,
  /** The remembered text — a topic word, a ref, or a clause about the reader. */
  value: z.string(),
  /** When it was first recorded. */
  firstSeen: z.number().int(),
  /** The most recent turn or edit that reinforced it. */
  lastSeen: z.number().int(),
  /** How many turns have touched it. Drives the "what you keep returning to" view. */
  count: z.number().int().min(1),
  /** Human-readable provenance: memory must never feel mysterious. */
  reason: MemoryReasonSchema,
});
export type MemoryItem = z.infer<typeof MemoryItemSchema>;

export const MemoryViewSchema = z.object({
  turns: z.number().int().min(0),
  items: z.array(MemoryItemSchema),
  /** Exactly the text that gets injected into the system prompt. Shown verbatim. */
  promptPreview: z.string(),
  /** True when this memory survives a server restart. */
  persistent: z.boolean(),
  /** Whether retained memories are currently used and new ones may be learned. */
  enabled: z.boolean(),
  /** Where this reader's memory is held. */
  storage: z.enum(["firebase", "disk", "session"]),
  /** Automatic expiry window; null means this session only. */
  retentionDays: z.number().int().positive().nullable(),
  /** Last mutation time, for an honest freshness indicator. */
  updatedAt: z.number().int().nullable(),
});
export type MemoryView = z.infer<typeof MemoryViewSchema>;
