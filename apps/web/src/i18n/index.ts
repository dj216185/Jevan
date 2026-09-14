import type { Language } from "@jevan/shared";
import { STRINGS, type I18nKey } from "./strings.js";
import { t, useT } from "./t.js";

/** Native display labels used by the shared language picker. */
export const LANG_LABELS: Record<Language, string> = {
  en: "English",
  hi: "हिन्दी",
  ta: "தமிழ்",
  te: "తెలుగు",
  ml: "മലയാളം",
};

export { STRINGS, t, useT };
export type { I18nKey };
