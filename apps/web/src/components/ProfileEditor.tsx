import { ONBOARDING_CARDS, type OnboardingField, type UserProfile } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { CardInput } from "./onboarding/CardInputs.js";
import { localizeCard } from "./Onboarding.js";

/**
 * Edit the profile after onboarding.
 *
 * Reuses the SAME input renderers as the onboarding cards rather than
 * reimplementing them — that is what stops the two surfaces from drifting apart
 * as fields change.
 *
 * There is no save button: every keystroke persists. Said out loud below,
 * because a missing save button otherwise reads as a bug rather than a promise.
 */
export function ProfileEditor(): JSX.Element {
  const t = useT();
  const lang = useJevan((s) => s.lang);
  const profile = useJevan((s) => s.profile);
  const setProfileField = useJevan((s) => s.setProfileField);
  const openOnboarding = useJevan((s) => s.openOnboarding);

  return (
    <div>
      <p className="text-sm text-[rgb(var(--ink-muted))]">
        {t("onboarding.editNote")}
      </p>

      <div className="mt-5 flex flex-col gap-6">
        {ONBOARDING_CARDS.map((card) => {
          // ONBOARDING_CARDS is a static array of eight entries, so every card
          // is defined; the guard keeps the type honest about the undefined path.
          const localized = localizeCard(card, lang) ?? card;
          const value = read(profile, card.field);
          return (
            <div key={card.field}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h4 className="font-serif text-[1.02rem] text-[rgb(var(--ink))]">
                  {localized.question}
                </h4>
                {filled(value) ? (
                  <button
                    type="button"
                    onClick={() => clear(setProfileField, card.field)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-xs text-[rgb(var(--ink-faint))] hover:text-[rgb(var(--danger))]"
                  >
                    {t("onboarding.clearThis")}
                  </button>
                ) : null}
              </div>
              <CardInput
                card={localized}
                value={value}
                onChange={(next) => write(setProfileField, card.field, next)}
              />
            </div>
          );
        })}
      </div>

      <div className="fade-rule my-7" />

      <button type="button" className="btn-quiet" onClick={openOnboarding}>
        {t("onboarding.redo")}
      </button>
    </div>
  );
}

type Setter = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) => void;

function read(profile: UserProfile, field: OnboardingField): unknown {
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

/** Casts are contained here; the schema validates on save. */
function write(set: Setter, field: OnboardingField, value: unknown): void {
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

function clear(set: Setter, field: OnboardingField): void {
  switch (field) {
    case "name":
    case "broughtYou":
    case "weighing":
      set(field, "");
      return;
    case "season":
      set("season", null);
      return;
    case "stance":
      set("stance", null);
      return;
    case "familiarity":
      set("familiarity", null);
      return;
    case "wants":
      set("wants", []);
      return;
    case "duties":
      set("duties", []);
      return;
    default:
      return;
  }
}

function filled(v: unknown): boolean {
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return v !== null && v !== undefined;
}
