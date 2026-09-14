import type { Language } from "@jevan/shared";
import { useJevan } from "../lib/store.js";
import { STRINGS, type I18nKey } from "./strings.js";

/**
 * Look up a copy string for a language, substituting {placeholders} from vars.
 * Falls back to English for any missing key — a key present in `en` but absent
 * in another language is already a compile error, so the fallback is defensive.
 */
export function t(lang: Language, key: I18nKey, vars?: Record<string, string>): string {
  let s: string = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  if (vars !== undefined) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, v);
    }
  }
  return s;
}

/**
 * Hook form: reads the current language off the store, returns a `t(key, vars?)`
 * bound to it. Components that call this re-render when the language toggles.
 */
export function useT(): (key: I18nKey, vars?: Record<string, string>) => string {
  const lang = useJevan((s) => s.lang);
  return (key, vars) => t(lang, key, vars);
}
