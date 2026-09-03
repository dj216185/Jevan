import type { Language } from "@jevan/shared";
import { STRINGS, type I18nKey } from "./strings.js";
import { t, useT } from "./t.js";

/** Display labels for the language toggle button (the language you switch TO). */
export const LANG_LABELS: Record<Language, string> = {
  en: "हिन्दी",
  hi: "English",
};

export { STRINGS, t, useT };
export type { I18nKey };
