import { useEffect, useMemo, useState } from "react";
import { readJourney, writeJourney } from "../lib/journey.js";
import { localizeIndicCard } from "../i18n/onboarding.js";
import {
  ONBOARDING_CARDS,
  type Language,
  type OnboardingCard,
  type OnboardingField,
  type UserProfile,
} from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { CardShell } from "./onboarding/CardShell.js";
import { CardInput } from "./onboarding/CardInputs.js";
import { startBackgroundScore, stopBackgroundScore } from "../lib/backgroundScore.js";
import { AmbientFlute } from "./onboarding/AmbientFlute.js";
import { LanguagePicker } from "./LanguagePicker.js";

/**
 * The eight-card onboarding.
 *
 * Nothing is required, every card is skippable, and answers persist as you type
 * (setProfileField writes through to localStorage) — so abandoning halfway keeps
 * whatever was already entered rather than throwing it away.
 */
export function Onboarding(): JSX.Element {
  const lang = useJevan((s) => s.lang);
  const profile = useJevan((s) => s.profile);
  const setProfileField = useJevan((s) => s.setProfileField);
  const completeOnboarding = useJevan((s) => s.completeOnboarding);
  useEffect(() => {
    void startBackgroundScore();
    return () => stopBackgroundScore();
  }, []);

  const [step, setStep] = useState(() => Math.min(readJourney().stage === "onboarding" ? readJourney().page : 0, ONBOARDING_CARDS.length - 1));
  const [done, setDone] = useState(() => readJourney().stage === "onboarding" && readJourney().page === ONBOARDING_CARDS.length);
  useEffect(() => { writeJourney({ stage: "onboarding", page: done ? ONBOARDING_CARDS.length : step }); }, [step, done]);

  const total = ONBOARDING_CARDS.length;
  const card = localizeCard(ONBOARDING_CARDS[step], lang);

  const advance = (): void => {
    if (step + 1 >= total) setDone(true);
    else setStep(step + 1);
  };

  if (done) {
    return <Summary onFinish={() => completeOnboarding(false)} onEdit={() => { setDone(false); setStep(0); }} />;
  }

  if (card === undefined) {
    // Unreachable against the authored list, but a total function beats a crash.
    return <Summary onFinish={() => completeOnboarding(false)} onEdit={() => { setDone(false); setStep(0); }} />;
  }

  const value = readField(profile, card.field);
  const answered = hasValue(value);

  return (
    <CardShell
      card={card}
      step={step + 1}
      total={total}
      showPayoff={answered}
      canGoBack={step > 0}
      onBack={() => setStep(Math.max(step - 1, 0))}
      onSkip={advance}
      onContinue={advance}
      {...(step === 0 ? { onEscape: () => completeOnboarding(true) } : {})}
    >
      <CardInput
        card={card}
        value={value}
        autoFocus
        onChange={(next) => writeField(setProfileField, card.field, next)}
        onSubmitHint={advance}
      />
    </CardShell>
  );
}

/* ─────────────────────────── field plumbing ─────────────────────────── */

function readField(profile: UserProfile, field: OnboardingField): unknown {
  switch (field) {
    case "name":
      return profile.name;
    case "broughtYou":
      return profile.broughtYou;
    case "weighing":
      return profile.weighing;
    case "season":
      return profile.season;
    case "stance":
      return profile.stance;
    case "wants":
      return profile.wants;
    case "duties":
      return profile.duties;
    case "familiarity":
      return profile.familiarity;
    default:
      return "";
  }
}

/**
 * The cast is contained to this one function on purpose. CardInput is generic
 * over five input kinds so it cannot be statically tied to eight differently
 * typed fields; the schema validates on save, and every write below is paired
 * with the kind that produces it in ONBOARDING_CARDS.
 */
function writeField(
  set: <K extends keyof UserProfile>(key: K, value: UserProfile[K]) => void,
  field: OnboardingField,
  value: unknown,
): void {
  switch (field) {
    case "name":
    case "broughtYou":
    case "weighing":
      set(field, typeof value === "string" ? value : "");
      return;
    case "season":
      set("season", (value ?? null) as UserProfile["season"]);
      return;
    case "stance":
      set("stance", (value ?? null) as UserProfile["stance"]);
      return;
    case "familiarity":
      set("familiarity", (value ?? null) as UserProfile["familiarity"]);
      return;
    case "wants":
      set("wants", (Array.isArray(value) ? value : []) as UserProfile["wants"]);
      return;
    case "duties":
      set("duties", (Array.isArray(value) ? value.map(String) : []) as UserProfile["duties"]);
      return;
    default:
      return;
  }
}

function hasValue(v: unknown): boolean {
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return v !== null && v !== undefined;
}

/* ──────────────── onboarding card localisation ──────────────── */

/**
 * The onboarding card copy lives in @jevan/shared as English data (it is shared
 * with the server, which must explain the questions). The Hindi display strings
 * therefore live HERE, keyed by card.field and option value, and `localizeCard`
 * swaps only the display strings — field/kind/value semantics stay identical.
 */
const HINDI_CARDS: Record<
  OnboardingField,
  {
    question: string;
    subtitle: string;
    payoff: string;
    placeholder?: string;
    options?: Record<string, { label: string; hint: string }>;
  }
> = {
  name: {
    question: "जीवन आपको क्या कहकर बुलाए?",
    subtitle: "केवल आपसे बात करने के लिए। छोड़ दें तो वह दोबारा नहीं पूछेगा।",
    payoff: "वह आपसे बात करेगा, किसी स्क्रीन से नहीं।",
    placeholder: "आपका नाम",
  },
  broughtYou: {
    question: "आपको गीता तक क्या लाया?",
    subtitle: "एक वाक्य काफी है। यहाँ कोई गलत उत्तर नहीं है।",
    payoff: "वह विषय-सूची के बजाय आपके कारण से शुरू करेगा।",
    placeholder: "जिज्ञासा, कोई कठिन फ़ैसला, किसी ने सुझाया…",
  },
  weighing: {
    question: "क्या इन दिनों आप पर कोई बोझ है?",
    subtitle:
      "केवल अगर आप चाहें। पहचान बताने वाली या संवेदनशील जानकारी साझा किए बिना भी स्थिति बता सकते हैं।",
    payoff: "वह इसे ध्यान में रखेगा, बिना बिन-बुलाए उठाए।",
    placeholder: "कोई फ़ैसला, कोई हानि, कोई कर्तव्य जो आपने नहीं चुना…",
  },
  season: {
    question: "आप किस दौर में हैं?",
    subtitle: "मोटे तौर पर। पाठ अलग-अलग जगहों से अलग पढ़ा जाता है।",
    payoff: "वह जो श्लोक चुनेगा, वे आपकी असली स्थिति के अनुकूल होंगे।",
    options: {
      studying: { label: "पढ़ाई", hint: "स्कूल, विश्वविद्यालय, प्रशिक्षण" },
      "early-career": { label: "शुरुआत", hint: "काम में शुरुआती दौर" },
      building: { label: "निर्माण", hint: "उसमें गहरे — काम, परिवार, कोई चीज़" },
      raising: { label: "पालन-पोषण", hint: "बच्चे, विद्यार्थी, एक टीम" },
      caring: { label: "किसी की देखभाल", hint: "माता-पिता, साथी, बच्चा" },
      transition: { label: "बदलाव में", hint: "दो चीज़ों के बीच" },
      loss: { label: "हानि के बाद", hint: "शोक, एक अंत" },
      reflecting: { label: "पीछे देखना", hint: "हिसाब लगाना" },
      unsure: { label: "पक्का नहीं", hint: "वह भी एक उत्तर है" },
    },
  },
  stance: {
    question: "आप इस पाठ के पास कैसे आते हैं?",
    subtitle: "लाखों के लिए यह धर्मग्रंथ है, लाखों के लिए दर्शन। दोनों स्वागत योग्य हैं।",
    payoff: "उसका लहजा तय होता है — श्रद्धापूर्ण, सरल, या कठोर।",
    options: {
      devotee: { label: "धर्मग्रंथ के रूप में", hint: "यह मेरे लिए पवित्र है" },
      seeker: { label: "एक खोजी के रूप में", hint: "खुला, प्रतिबद्ध नहीं" },
      sceptic: { label: "दर्शन के रूप में", hint: "कोई भक्ति नहीं, कृपया" },
      student: { label: "एक विद्यार्थी के रूप में", hint: "मैं इसे सटीक चाहता हूँ" },
      scholar: { label: "एक विद्वान के रूप में", hint: "टीकाकारों के नाम बताएँ" },
    },
  },
  wants: {
    question: "आप इससे क्या पाने की उम्मीद कर रहे हैं?",
    subtitle: "जितने सच हों, उतने चुनें।",
    payoff: "हर उत्तर का आकार बदलता है — और उसके आगे के प्रश्न भी।",
    options: {
      comfort: { label: "कुछ जो साथ रहे", hint: "विश्लेषण से अधिक गर्माहट" },
      clarity: { label: "कुछ सोचने में मदद", hint: "एक फ़ैसला" },
      study: { label: "वास्तव में समझना", hint: "तर्क सिखाइए" },
      argument: { label: "परंपराएँ कहाँ असहमत हैं", hint: "असली बहसें" },
      practice: { label: "क्या करना है", hint: "यह जीवन में कैसे उतरता है" },
    },
  },
  duties: {
    question: "आप पर कौन निर्भर है?",
    subtitle: "गीता काफी हद तक उस कर्तव्य के बारे में है जो आपने नहीं चुना। जो सच है वह जोड़ें, जो नहीं वह छोड़ें।",
    payoff: "जब वह कर्तव्य की बात करेगा, तो आपका मतलब होगा — सूक्ष्म अर्जुन का नहीं।",
    placeholder: "कोई व्यक्ति या भूमिका जोड़ें और Enter दबाएँ",
  },
  familiarity: {
    question: "क्या आपने इसे पहले पढ़ा है?",
    subtitle: "ताकि उसे पता रहे कि समझाना है या सीधे बात पर आना है।",
    payoff: "तय करता है कि कितना शुरू से समझाया जाए।",
    options: {
      new: { label: "कभी नहीं", hint: "मुझे शुरू से शुरू कराइए" },
      heard: { label: "इसके बारे में जानता हूँ", hint: "असल में नहीं पढ़ा" },
      once: { label: "एक बार पढ़ा", hint: "कुछ समय पहले" },
      returning: { label: "बार-बार लौटता हूँ", hint: "वर्षों से रुक-रुक कर" },
      daily: { label: "नियमित पढ़ता हूँ", hint: "लगातार" },
    },
  },
};

/**
 * A localized clone of an onboarding card. Only the display strings swap; the
 * card's `field`, `kind` and option `value`s stay exactly as authored, so
 * writes and saves are untouched. Shared with ProfileEditor.
 */
export function localizeCard(
  card: OnboardingCard | undefined,
  lang: Language,
): OnboardingCard | undefined {
  if (card === undefined) return card;
  if (lang !== "hi") return localizeIndicCard(card, lang);
  const hi = HINDI_CARDS[card.field];
  if (hi === undefined) return card;
  const localized: OnboardingCard = {
    ...card,
    question: hi.question,
    subtitle: hi.subtitle,
    payoff: hi.payoff,
  };
  if (hi.placeholder !== undefined) localized.placeholder = hi.placeholder;
  if (hi.options !== undefined && card.options !== undefined) {
    localized.options = card.options.map((o) => {
      const lo = hi.options?.[o.value];
      return lo !== undefined ? { ...o, label: lo.label, hint: lo.hint } : o;
    });
  }
  return localized;
}

/* ───────────────────────────── the summary ──────────────────────────── */

/** What Jeewan now knows, in prose. A table here would feel like a receipt. */
function Summary({ onFinish, onEdit }: { onFinish: () => void; onEdit: () => void }): JSX.Element {
  const t = useT();
  const profile = useJevan((s) => s.profile);
  const setMemoryOpen = useJevan((s) => s.setMemoryOpen);
  const lang = useJevan((s) => s.lang);

  const lines = useMemo(() => {
    const out: string[] = [];
    for (const source of ONBOARDING_CARDS) {
      if (source.field === "weighing") continue;
      const card = localizeCard(source, lang);
      if (!card) continue;
      const value = readField(profile, card.field);
      if (!hasValue(value)) continue;
      const values = Array.isArray(value) ? value : [value];
      const answer = values.map(v => card.options?.find(o => o.value === v)?.label ?? String(v)).join(", ");
      out.push(card.question + " " + answer);
    }
    if (profile.weighing.length > 0) out.push(t("onboarding.holdQuietly"));
    return out;
  }, [profile, lang, t]);

  return (
    <div className="manuscript-room flex min-h-dvh flex-col items-center justify-center relative pt-12 pb-8">
      <header className="manuscript-header fixed top-0 left-0 right-0 z-10">
        <a href="/home" className="jevan-wordmark">{t("brand.name")}.</a>
        <span className="manuscript-eyebrow">✧</span>
        <div className="onboarding-sound-language">
          <AmbientFlute />
          <LanguagePicker compact />
        </div>
      </header>
      <div className="summary-folio my-auto">
        <h2 className="font-serif text-[1.6rem] text-[rgb(var(--ink))]">
          {profile.name.length > 0
            ? t("onboarding.thankYouName", { name: profile.name })
            : t("onboarding.thankYou")}
        </h2>

        {lines.length > 0 ? (
          <ul className="mt-5 flex flex-col gap-2">
            {lines.map((line) => (
              <li key={line} className="text-pretty text-[rgb(var(--ink-muted))]">
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-[rgb(var(--ink-muted))]">
            {t("onboarding.skippedNote")}
          </p>
        )}

        <div className="fade-rule my-7" />

        <p className="text-sm text-[rgb(var(--ink-faint))]">
          {t("onboarding.beforeYouStart")}
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={onFinish}>
            {t("onboarding.startReading")}
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="rounded px-2 py-1 text-sm text-[rgb(var(--ink-muted))] underline underline-offset-4 hover:text-[rgb(var(--ink))]"
          >
            {t("onboarding.changeAnswer")}
          </button>
          <button
            type="button"
            onClick={() => {
              onFinish();
              setMemoryOpen(true);
            }}
            className="rounded px-2 py-1 text-sm text-[rgb(var(--ink-faint))] hover:text-[rgb(var(--ink))]"
          >
            {t("onboarding.seeRemembers")}
          </button>
        </div>
      </div>
    </div>
  );
}
