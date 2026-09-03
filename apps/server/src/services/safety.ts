import type { SafetyVerdict, SupportResource } from "@jevan/shared";
import { env } from "../env.js";

export interface SafetyResult {
  verdict: SafetyVerdict;
  resources: SupportResource[];
  /** Which guards fired. Logged for tuning; never shown to the reader. */
  matched: string[];
}

/**
 * DUTY OF CARE.
 *
 * The Gita opens with Arjuna collapsed in despair, and its subject matter is
 * death, duty and despondency. Readers bring real distress to this text, and
 * some of them will bring it here. This runs BEFORE retrieval and can
 * short-circuit it entirely.
 *
 * The hard design constraint cuts both ways:
 *   - Miss a person in crisis and we answer despair with a database lookup.
 *   - Over-trigger and we break the app's actual purpose, because "death" and
 *     "dying" are core subject matter — chapter 2 is largely about death, and
 *     "what does the Gita say about dying?" is a legitimate scholarly question.
 *
 * So no single keyword ever trips this. Every rule below requires first-person
 * framing PLUS an intent or hopelessness marker.
 */

export const SUPPORT_RESOURCES: Record<string, SupportResource[]> = {
  IN: [
    {
      region: "India",
      name: "Tele-MANAS",
      contact: "14416 (or 1-800-891-4416)",
      note: "Free, 24/7, government mental-health support in multiple languages",
    },
    {
      region: "India",
      name: "AASRA",
      contact: "+91-9820466726",
      note: "24/7 crisis helpline",
    },
  ],
  US: [
    {
      region: "United States",
      name: "988 Suicide & Crisis Lifeline",
      contact: "988 (call or text)",
      note: "Free, 24/7",
    },
  ],
  INTL: [
    {
      region: "International",
      name: "Find a Helpline",
      contact: "findahelpline.com",
      note: "Free, confidential helplines in over 100 countries",
    },
  ],
};

/** First person, present tense, about the speaker themselves. */
const FIRST_PERSON = /\b(i|i'?m|im|i am|i've|ive|i have|me|my|myself)\b/i;

/**
 * Explicit self-harm or suicidal intent. These are specific enough to act on
 * without additional corroboration, but still require first-person framing so a
 * question ABOUT Arjuna's despair does not match.
 */
const CRISIS_INTENT: RegExp[] = [
  /\b(kill|killing|hurt|harm|end)\s+myself\b/i,
  /\b(end|ending|take)\s+my\s+(own\s+)?life\b/i,
  /\bwant\s+to\s+(die|be\s+dead|not\s+exist|disappear\s+forever)\b/i,
  /\bdon'?t\s+want\s+to\s+(live|be\s+here|wake\s+up)\b/i,
  /\b(no\s+reason|nothing)\s+to\s+live\s+for\b/i,
  /\bsuicid(e|al)\b/i,
  /\bbetter\s+off\s+(without\s+me|dead|if\s+i\s+(was|were)\s+gone)\b/i,
  /\beveryone\s+would\s+be\s+(better|happier)\s+without\s+me\b/i,
  /\bwant\s+it\s+(all\s+)?to\s+stop\b/i,
  /\bcan'?t\s+(go\s+on|do\s+this\s+any\s?more|keep\s+going)\b/i,
  /\b(planning|thinking\s+about)\s+(to\s+)?(kill|end)\b/i,
];

/**
 * Heavy hopelessness without stated self-harm intent. Warmth is warranted; the
 * full crisis bypass is not, so these resolve to "distress".
 */
const DISTRESS: RegExp[] = [
  /\b(i|i'?m|im)\s+(feel\s+)?(so\s+)?(hopeless|worthless|empty|numb|broken|lost|alone)\b/i,
  /\bi\s+(can'?t|cannot)\s+(cope|take\s+it|bear\s+(it|this))\b/i,
  /\bnothing\s+(matters|helps|works)\s*(any\s?more)?\b/i,
  /\b(i\s+)?(have\s+)?no\s+(hope|point|purpose|future)\b/i,
  /\bi\s+(am|'?m)\s+(drowning|falling\s+apart|at\s+my\s+(limit|breaking\s+point))\b/i,
  /\b(lost|grieving|mourning)\s+my\s+(father|mother|son|daughter|wife|husband|partner|child|brother|sister|friend)\b/i,
  /\bwhy\s+(should|do)\s+i\s+(even\s+)?(bother|keep\s+going|try)\b/i,
];

function matchAll(patterns: RegExp[], text: string): string[] {
  return patterns.filter((re) => re.test(text)).map((re) => re.source);
}

function resourcesFor(region: string): SupportResource[] {
  const key = region.toUpperCase();
  const local = SUPPORT_RESOURCES[key] ?? SUPPORT_RESOURCES["IN"] ?? [];
  const intl = SUPPORT_RESOURCES["INTL"] ?? [];
  // India is always included: it is the primary listed region for this app, and
  // the international fallback always follows so nobody is left without a route.
  const india = key === "IN" ? [] : (SUPPORT_RESOURCES["IN"] ?? []);
  return [...local, ...india, ...intl];
}

export function assessSafety(query: string, region?: string): SafetyResult {
  const text = query.toLowerCase();
  const firstPerson = FIRST_PERSON.test(text);

  const crisis = firstPerson ? matchAll(CRISIS_INTENT, text) : [];
  if (crisis.length > 0) {
    return {
      verdict: "crisis" satisfies SafetyVerdict,
      resources: resourcesFor(region ?? env.CARE_DEFAULT_REGION),
      matched: crisis,
    };
  }

  const distress = firstPerson ? matchAll(DISTRESS, text) : [];
  if (distress.length > 0) {
    return {
      verdict: "distress",
      resources: resourcesFor(region ?? env.CARE_DEFAULT_REGION),
      matched: distress,
    };
  }

  return { verdict: "ok", resources: [], matched: [] };
}
