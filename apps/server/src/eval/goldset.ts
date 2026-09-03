import type { RetrievalStrategy } from "@jevan/shared";

export interface EvalCase {
  id: string;
  query: string;
  expectedStrategy: RetrievalStrategy;
  goldRefs: string[];
}

/**
 * A fixed 20-query gold set so retrieval changes are measurable rather than
 * vibes. Every ref here is a well-known anchor verse; the set covers all five
 * retrieval intents, and the per-case comment says why the case earns its place.
 */
export const GOLD_SET: readonly EvalCase[] = [
  // ── CITATION: must skip embedding entirely and stay under 100ms ──
  {
    id: "citation-247",
    query: "what does 2.47 mean",
    expectedStrategy: "citation",
    goldRefs: ["2.47"],
  },
  {
    id: "citation-colon-1866",
    query: "explain 18:66 to me",
    expectedStrategy: "citation",
    goldRefs: ["18.66"],
  },
  {
    id: "citation-neighbours-262",
    // Neighbour expansion matters here: 2.62 only makes sense with 2.63.
    query: "what is 2.62 about",
    expectedStrategy: "citation",
    goldRefs: ["2.62", "2.63"],
  },

  // ── CHAPTER: layer="chapter" filter, no embedding ──
  {
    id: "chapter-12",
    query: "what is chapter 12 about",
    expectedStrategy: "chapter",
    goldRefs: ["12.13", "12.14"],
  },
  {
    id: "chapter-2",
    query: "give me an overview of chapter 2",
    expectedStrategy: "chapter",
    goldRefs: ["2.11", "2.20", "2.47"],
  },

  // ── SPEAKER: speaker filter plus dense ──
  {
    id: "speaker-arjuna-asked",
    query: "what did Arjuna ask in the first chapter",
    expectedStrategy: "speaker",
    goldRefs: ["1.28", "1.29", "1.30"],
  },
  {
    id: "speaker-krishna-first-reply",
    // Krishna's first substantive reply — tests that the speaker filter does
    // not simply return chapter 1 for anything conversational.
    query: "what did Krishna say in reply to Arjuna's grief",
    expectedStrategy: "speaker",
    goldRefs: ["2.11"],
  },

  // ── LEXICAL: the regression test for the sparse arm actually working ──
  {
    id: "lexical-karmanye",
    // Transliterated Sanskrit. The dense arm alone handles this poorly; if this
    // case regresses, the bm25 arm has silently stopped contributing.
    query: "karmanye vadhikaraste",
    expectedStrategy: "semantic",
    goldRefs: ["2.47"],
  },
  {
    id: "lexical-gandiva",
    // A rare proper noun. Pure lexical signal, almost no semantic signal.
    query: "Gandiva slips from my hand",
    expectedStrategy: "semantic",
    goldRefs: ["1.29", "1.30"],
  },
  {
    id: "lexical-time-destroyer",
    query: "I am time the destroyer of worlds",
    expectedStrategy: "semantic",
    goldRefs: ["11.32"],
  },

  // ── SEMANTIC: hybrid RRF fusion ──
  {
    id: "semantic-act-without-attachment",
    query: "should I act without caring about the result",
    expectedStrategy: "semantic",
    goldRefs: ["2.47", "3.19"],
  },
  {
    id: "semantic-soul-not-born",
    query: "is the soul born and does it die",
    expectedStrategy: "semantic",
    goldRefs: ["2.20"],
  },
  {
    id: "semantic-chain-of-desire",
    query: "how does dwelling on things lead to ruin",
    expectedStrategy: "semantic",
    goldRefs: ["2.62", "2.63"],
  },
  {
    id: "semantic-own-friend-enemy",
    query: "can a person be their own enemy",
    expectedStrategy: "semantic",
    goldRefs: ["6.5", "6.6"],
  },
  {
    id: "semantic-when-dharma-declines",
    query: "does God return when righteousness declines",
    expectedStrategy: "semantic",
    goldRefs: ["4.7", "4.8"],
  },
  {
    id: "semantic-devotee-qualities",
    query: "what kind of person is dear to Krishna",
    expectedStrategy: "semantic",
    goldRefs: ["12.13", "12.14"],
  },
  {
    id: "semantic-hard-decision",
    // The archetypal real reason someone opens this app.
    query: "I have to make a decision I can't undo and I'm afraid of getting it wrong",
    expectedStrategy: "semantic",
    goldRefs: ["2.47", "3.19"],
  },

  // ── THEMATIC: grouped by turn, or a flat top-8 returns eight paraphrases ──
  {
    id: "thematic-duty",
    query: "what does the Gita say about duty",
    expectedStrategy: "thematic",
    goldRefs: ["2.47", "3.19", "18.66"],
  },
  {
    id: "thematic-grief",
    query: "grief",
    expectedStrategy: "thematic",
    goldRefs: ["2.11", "2.20"],
  },
  {
    id: "thematic-surrender",
    query: "teach me about surrender and devotion",
    expectedStrategy: "thematic",
    goldRefs: ["9.22", "18.66"],
  },
];
