import { z } from "zod";

/**
 * The reader's own context.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ PRIVACY POSTURE — read before extending this file.                       │
 * │                                                                          │
 * │ This is the most sensitive data in the app. People will type real grief   │
 * │ into `weighing`. So:                                                     │
 * │                                                                          │
 * │  - The BROWSER is the source of truth. The profile lives in localStorage. │
 * │  - It is sent with a chat request so the answer can be shaped by it, and  │
 * │    the server holds it only for the life of that request.                │
 * │  - It is never written to disk server-side, never logged, and never sent  │
 * │    to an embedding provider.                                             │
 * │  - Every field is optional. Every field is deletable from the UI.         │
 * │  - `weighing` is explicitly excluded from anything cacheable.             │
 * │                                                                          │
 * │ If you add a field, decide which of those five sentences it breaks.       │
 * └──────────────────────────────────────────────────────────────────────────┘
 */

/** How the reader approaches the text. Changes register, not content. */
export const StanceSchema = z.enum([
  "devotee", // living scripture; expects reverence
  "seeker", // open, personal, not committed to a tradition
  "sceptic", // philosophy or literature; allergic to piety
  "student", // studying it, wants precision
  "scholar", // wants commentators named and disagreements surfaced
]);
export type Stance = z.infer<typeof StanceSchema>;

/** What the reader wants out of a given answer. Changes shape and length. */
export const WantSchema = z.enum([
  "comfort", // sit with it; warmth over analysis
  "clarity", // help me decide something
  "study", // teach me the argument
  "argument", // show me where traditions disagree
  "practice", // what do I actually do
]);
export type Want = z.infer<typeof WantSchema>;

/** Season of life. Deliberately coarse — this is context, not a dossier. */
export const SeasonSchema = z.enum([
  "studying",
  "early-career",
  "building",
  "raising",
  "caring",
  "transition",
  "loss",
  "reflecting",
  "unsure",
]);
export type Season = z.infer<typeof SeasonSchema>;

/** Prior exposure. Calibrates how much gets explained from scratch. */
export const FamiliaritySchema = z.enum([
  "new", // never read it
  "heard", // knows of it, hasn't read it
  "once", // read it once
  "returning", // comes back to it
  "daily", // studies it regularly
]);
export type Familiarity = z.infer<typeof FamiliaritySchema>;

/** Answer length preference. */
export const PaceSchema = z.enum(["brief", "measured", "thorough"]);
export type Pace = z.infer<typeof PaceSchema>;

export const UserProfileSchema = z.object({
  /** Schema version, so a stored profile can be migrated rather than dropped. */
  v: z.literal(1).default(1),
  /** Durable, client-generated. Keys server-side conversational memory. */
  userId: z.string().min(8).max(128),

  // card 1
  name: z.string().trim().max(60).default(""),
  // card 2
  broughtYou: z.string().trim().max(400).default(""),
  // card 3 — the sensitive one
  weighing: z.string().trim().max(600).default(""),
  // card 4
  season: SeasonSchema.nullable().default(null),
  // card 5
  stance: StanceSchema.nullable().default(null),
  // card 6
  wants: z.array(WantSchema).max(5).default([]),
  // card 7 — who depends on the reader; relevant to duty questions
  duties: z.array(z.string().trim().max(60)).max(8).default([]),
  // card 8
  familiarity: FamiliaritySchema.nullable().default(null),

  pace: PaceSchema.default("measured"),
  /** Set when onboarding was completed or explicitly skipped. */
  completedAt: z.number().int().nullable().default(null),
  /** True when the reader skipped rather than finished. */
  skipped: z.boolean().default(false),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export function emptyProfile(userId: string): UserProfile {
  return UserProfileSchema.parse({ userId });
}

/** True when there is anything worth putting in a prompt. */
export function profileHasContent(p: UserProfile): boolean {
  return (
    p.name.length > 0 ||
    p.broughtYou.length > 0 ||
    p.weighing.length > 0 ||
    p.season !== null ||
    p.stance !== null ||
    p.wants.length > 0 ||
    p.duties.length > 0 ||
    p.familiarity !== null
  );
}

/* ───────────────────────── onboarding definitions ───────────────────────── */

/**
 * The eight cards, defined once so the client renders them and the server can
 * explain them without the two drifting.
 *
 * Each card names the PAYOFF — what visibly changes in Jevan's answers because
 * you told him. Eight questions is a lot to ask a stranger, so every card has to
 * earn itself; a card that cannot state its payoff should be cut, not shipped.
 */
export const OnboardingFieldSchema = z.enum([
  "name",
  "broughtYou",
  "weighing",
  "season",
  "stance",
  "wants",
  "duties",
  "familiarity",
]);
export type OnboardingField = z.infer<typeof OnboardingFieldSchema>;

export type OnboardingKind = "text" | "longtext" | "single" | "multi" | "chips";

export interface OnboardingOption {
  value: string;
  label: string;
  hint: string;
}

export interface OnboardingCard {
  field: OnboardingField;
  kind: OnboardingKind;
  /** Short, human, second person. Never a form label. */
  question: string;
  /** One line under the question. Sets the tone and lowers the stakes. */
  subtitle: string;
  /** What changes in Jevan's answers because of this. Shown after answering. */
  payoff: string;
  placeholder?: string;
  options?: OnboardingOption[];
  /** Marks a card as emotionally loaded — the UI softens and never pressures. */
  tender?: boolean;
}

export const ONBOARDING_CARDS: readonly OnboardingCard[] = [
  {
    field: "name",
    kind: "text",
    question: "What should Jevan call you?",
    subtitle: "Only used to talk to you. Skip it and he won't ask again.",
    payoff: "He'll speak to you, not at a screen.",
    placeholder: "Your name",
  },
  {
    field: "broughtYou",
    kind: "longtext",
    question: "What brought you to the Gita?",
    subtitle: "A sentence is plenty. There's no right answer here.",
    payoff: "He'll start from your reason instead of a table of contents.",
    placeholder: "Curiosity, a hard decision, someone recommended it…",
  },
  {
    field: "weighing",
    kind: "longtext",
    question: "Is anything weighing on you right now?",
    subtitle:
      "Only if you want to. Nothing you write here leaves your browser except to answer you — it's never stored on our side.",
    payoff: "He'll hold it in mind without bringing it up unprompted.",
    placeholder: "A decision, a loss, a duty you didn't choose…",
    tender: true,
  },
  {
    field: "season",
    kind: "single",
    question: "What season are you in?",
    subtitle: "Roughly. The text reads differently from different places.",
    payoff: "The verses he reaches for will fit where you actually stand.",
    options: [
      { value: "studying", label: "Studying", hint: "school, university, training" },
      { value: "early-career", label: "Starting out", hint: "early in the work" },
      { value: "building", label: "Building", hint: "deep in it — work, a family, a thing" },
      { value: "raising", label: "Raising", hint: "children, students, a team" },
      { value: "caring", label: "Caring for someone", hint: "a parent, a partner, a child" },
      { value: "transition", label: "In transition", hint: "between two things" },
      { value: "loss", label: "After a loss", hint: "grief, an ending" },
      { value: "reflecting", label: "Looking back", hint: "taking stock" },
      { value: "unsure", label: "Not sure", hint: "that's an answer too" },
    ],
  },
  {
    field: "stance",
    kind: "single",
    question: "How do you come to this text?",
    subtitle: "It's scripture to millions and philosophy to millions. Both are welcome.",
    payoff: "Sets his register — reverent, plain, or rigorous.",
    options: [
      { value: "devotee", label: "As scripture", hint: "it's sacred to me" },
      { value: "seeker", label: "As a seeker", hint: "open, not committed" },
      { value: "sceptic", label: "As philosophy", hint: "no piety, please" },
      { value: "student", label: "As a student", hint: "I want it precise" },
      { value: "scholar", label: "As a scholar", hint: "name the commentators" },
    ],
  },
  {
    field: "wants",
    kind: "multi",
    question: "What are you hoping to get from it?",
    subtitle: "Pick as many as are true.",
    payoff: "Changes the shape of every answer — and his follow-up questions.",
    options: [
      { value: "comfort", label: "Something to sit with", hint: "warmth over analysis" },
      { value: "clarity", label: "Help thinking something through", hint: "a decision" },
      { value: "study", label: "To actually understand it", hint: "teach me the argument" },
      { value: "argument", label: "Where the traditions disagree", hint: "the real debates" },
      { value: "practice", label: "What to do", hint: "how this lands in a life" },
    ],
  },
  {
    field: "duties",
    kind: "chips",
    question: "Who depends on you?",
    subtitle:
      "The Gita is largely about obligation you didn't choose. Add what's true, skip what isn't.",
    payoff: "When he talks about duty, he'll mean yours — not Arjuna's in the abstract.",
    placeholder: "Add a person or a role and press Enter",
    tender: true,
  },
  {
    field: "familiarity",
    kind: "single",
    question: "Have you read it before?",
    subtitle: "So he knows whether to explain or get straight to it.",
    payoff: "Decides how much gets explained from scratch.",
    options: [
      { value: "new", label: "Never", hint: "start me at the beginning" },
      { value: "heard", label: "I know of it", hint: "haven't actually read it" },
      { value: "once", label: "Read it once", hint: "a while ago" },
      { value: "returning", label: "I come back to it", hint: "on and off for years" },
      { value: "daily", label: "I study it", hint: "regularly" },
    ],
  },
];
