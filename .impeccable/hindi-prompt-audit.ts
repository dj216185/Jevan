import { buildCareMessages, buildJevanMessages } from "../apps/server/src/prompts/jevan.js";

const verse = {
  ref: "2.47",
  chapter: 2,
  verse: 47,
  devanagari: "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन",
  transliteration: "",
  translation: "You have a right to action alone, never to its fruits.",
  wordMeanings: [],
  translationsAlt: [],
  speaker: "Krishna",
  turnId: null,
  chapterTitle: "Sankhya Yoga",
  score: 0.9,
  via: "fused" as const,
};

const result = {
  verses: [verse],
  turns: [],
  strategy: "fused" as const,
  weak: false,
  effectiveQuery: "काम का फल",
};

const chat = buildJevanMessages({
  chapters: [],
  result,
  memory: "",
  question: "फल की चिंता कैसे छोड़ूँ?",
  profile: null,
  language: "hi",
});
const care = buildCareMessages({
  question: "मुझे बहुत अकेलापन लग रहा है",
  resources: [],
  language: "hi",
});

const checks = {
  hasHindiVoice: chat.some((message) => message.content.includes("HINDI VOICE")),
  hasSanskritSource: chat.at(-1)?.content.includes("Sanskrit: कर्मण्येवाधिकारस्ते") ?? false,
  blocksEnglishQuotes: chat.at(-1)?.content.includes("never quote the English translation") ?? false,
  hasHindiCare: care.some((message) => message.content.includes("HINDI CARE VOICE")),
};

if (Object.values(checks).some((value) => !value)) {
  throw new Error(`Hindi prompt audit failed: ${JSON.stringify(checks)}`);
}

console.log(JSON.stringify(checks));
