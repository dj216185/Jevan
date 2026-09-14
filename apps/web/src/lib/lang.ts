import { LanguageSchema, type Language } from "@jevan/shared";

/**
 * The persisted conversation language. Held in the browser only, exactly like
 * the theme — the server never stores it, it rides along per request.
 *
 * Both the Zustand store and the useLanguage hook read/write through this so
 * there is a single source of truth for the `jevan.lang` key (the same key the
 * pre-paint script in index.html reads before first paint).
 */
export const LANG_KEY = "jevan.lang";

export function readLang(): Language {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    const parsed = LanguageSchema.safeParse(stored);
    if (parsed.success) return parsed.data;
  } catch {
    /* private mode */
  }
  return "en";
}

export function writeLang(lang: Language): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* private mode — the language still applies for this session */
  }
}

export const LANG_CHOSEN_KEY = "jevan.lang.chosen";

export function hasChosenLanguage(): boolean {
  try {
    return localStorage.getItem(LANG_CHOSEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markLanguageChosen(): void {
  try {
    localStorage.setItem(LANG_CHOSEN_KEY, "1");
  } catch {
    /* private mode */
  }
}

