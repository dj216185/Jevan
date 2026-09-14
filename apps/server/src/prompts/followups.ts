import { compareRefs, type Language, type RetrievalResult } from "@jevan/shared";
import type { LlmMessage } from "../services/llm.js";

/**
 * Follow-up suggestions.
 *
 * These are chips the reader taps, so they are the app's main navigation: a bad
 * one sends the next retrieval somewhere the corpus cannot answer, and the
 * reader learns the chips are decoration. Two constraints follow from that.
 *
 * First, they must be grounded in what was ACTUALLY retrieved this turn — a
 * question about a commentator or a verse that never came back is a dead end by
 * construction. Second, they must sound like a person still thinking, not a menu
 * of topics: "Why did Arjuna still hesitate after this?" invites a conversation,
 * "Tell me more about karma yoga" is a category label with a question mark.
 *
 * Runs on the fast model. If it returns nothing usable, `parseFollowups` yields
 * an empty array and the UI simply shows no chips — never a fabricated one.
 */

/**
 * Hard ceiling, enforced in `parseFollowups` and stated in the prompt. A chip
 * that wraps to three lines stops reading as a question you'd ask out loud, so
 * over-long suggestions are dropped rather than truncated mid-word.
 */
const MAX_FOLLOWUP_CHARS = 90;
/** Below this a "question" is a fragment ("why?", "more"), not a usable chip. */
const MIN_FOLLOWUP_CHARS = 12;
const MAX_FOLLOWUPS = 3;

/** Enough of each translation to suggest a question; not enough to bloat the prompt. */
const MAX_VERSE_SNIPPET_CHARS = 140;
/** Jeewan's answer, clipped: the opening carries what he committed to. */
const MAX_ANSWER_CHARS = 1500;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()} […]`;
}

const SYSTEM = `You write the next thing a curious reader would ask, in a conversation about the Bhagavad Gita.

Write two or three questions. One per line. Nothing else — no numbering, no bullets, no quotation marks, no heading, no closing remark.

Each question must:
- come out of what was just said and what the passages actually contain, so it names something concrete: a person in the scene, a specific verse, a word, a tension the answer left open
- be answerable from these passages or their immediate surroundings — never send the reader somewhere the text can't follow
- sound like someone still thinking out loud, and stay under ${MAX_FOLLOWUP_CHARS} characters
- be different from the question that was just answered, and different from each other

Good: Why did Arjuna still hesitate after hearing this?
Good: How does Shankara read that word?
Good: Is Sanjaya's narration meant to be trusted here?
Good: Does 2.48 soften what 2.47 demands?

Bad: Tell me more about karma yoga. (a topic, not a question, and it's a menu item)
Bad: What are the key teachings of the Bhagavad Gita? (generic, answered nowhere in particular)
Bad: Can you explain this further? (says nothing)
Bad: What does the Gita say about meditation? (nothing retrieved here speaks to it)

Write the questions now, one per line.`;

export function buildFollowupMessages(args: {
  question: string;
  answer: string;
  result: RetrievalResult;
  language: Language;
}): LlmMessage[] {
  const { question, answer, result, language } = args;

  const seenRefs = new Set<string>();
  const verseLines: string[] = [];
  for (const v of result.verses) {
    if (seenRefs.has(v.ref)) continue;
    seenRefs.add(v.ref);
    verseLines.push(`${v.ref} — ${clip(v.translation, MAX_VERSE_SNIPPET_CHARS)}`);
  }

  // Speakers are disproportionately good question material ("why does Sanjaya
  // say this?"), and the turn layer is the only place they're reliable.
  const speakers: string[] = [];
  for (const turn of result.turns) {
    const name = turn.speaker?.trim();
    if (name && name !== "" && !speakers.includes(name)) speakers.push(name);
  }

  const parts: string[] = [
    `They asked: ${clip(question, 400)}`,
    "",
    `Jeewan answered: ${clip(answer, MAX_ANSWER_CHARS)}`,
  ];

  if (verseLines.length > 0) {
    parts.push("", "Passages in front of them:", verseLines.join("\n"));
    parts.push(
      "",
      `Only these verses are available: ${[...seenRefs].sort(compareRefs).join(", ")}. Don't point at any other verse number.`,
    );
  }
  if (speakers.length > 0) {
    parts.push("", `Speaking in these passages: ${speakers.join(", ")}.`);
  }
  if (result.weak) {
    // A weak retrieval means Jeewan just admitted he may have the wrong passage.
    // Questions that presume the match was right compound the error.
    parts.push(
      "",
      "The match was weak and Jeewan said so. Ask things that would help find the right passage, rather than things that assume this was it.",
    );
  }

  const languageBrief = {
    hi: "natural Hindi in Devanagari",
    ta: "natural present-day Tamil in Tamil script",
    te: "natural present-day Telugu in Telugu script",
    ml: "natural present-day Malayalam in Malayalam script",
  } as const;
  const target = language === "en" ? null : languageBrief[language];
  const system = target === null
    ? SYSTEM
    : `${SYSTEM}\n\nWrite the suggestions as ${target}, as an Indian reader would actually ask them. Compose directly in that language; do not translate the English examples or their word order. Avoid formal textbook phrasing and keep English out unless the reader used an English term that is genuinely useful.`;

  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n") },
  ];
}

/** Leading bullet, dash, or numbering of any of the usual shapes. */
const BULLET_RE = /^\s*(?:[-*•‣◦·>–—]+|\d+[.)]|\(\d+\))\s*/;
/** A label the model prepends when it can't resist ("Q2:", "Follow-up -"). */
const LABEL_RE = /^(?:q|question|follow[\s-]?up)\s*\d*\s*[:.–-]\s+/i;
/** Matching or mismatched wrapping quotes, straight and curly, plus backticks. */
const WRAP_QUOTES_RE = /^["'`‘’“”«»]+|["'`‘’“”«»]+$/g;

/**
 * Salvage a usable chip list from whatever the fast model emitted.
 *
 * Deliberately lenient about shape and strict about content: small models
 * decorate lines with bullets and wrap them in quotes no matter how firmly the
 * prompt says otherwise, and that is cosmetic and fixable. What is not fixable
 * is a preamble line ("Here are three questions:") or a chip too long to read,
 * so those are dropped outright. Returning fewer chips — or none — is always
 * better than surfacing a broken one.
 */
export function parseFollowups(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of raw.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (line === "") continue;

    line = line.replace(BULLET_RE, "").replace(LABEL_RE, "").replace(WRAP_QUOTES_RE, "").trim();
    if (line === "") continue;

    // A trailing colon marks a header the model wrote for its own list.
    if (line.endsWith(":")) continue;
    // Must contain actual words; rules out "---", "1.", "***".
    if (!/[A-Za-zऀ-ॿ]/.test(line)) continue;
    if (line.length < MIN_FOLLOWUP_CHARS) continue;
    if (line.length > MAX_FOLLOWUP_CHARS) continue;

    // Case- and punctuation-insensitive so "Why did Arjuna hesitate?" and "why
    // did arjuna hesitate" cannot both reach the UI as separate chips.
    const key = line.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").trim();
    if (key === "" || seen.has(key)) continue;
    seen.add(key);

    out.push(line);
    if (out.length === MAX_FOLLOWUPS) break;
  }

  return out;
}
