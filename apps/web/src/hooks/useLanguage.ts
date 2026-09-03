import { useCallback } from "react";
import type { Language } from "@jevan/shared";
import { useJevan } from "../lib/store.js";

/**
 * The conversation language, as a thin view over the store (which owns
 * persistence to `jevan.lang`, <html lang>, and the per-request send body).
 * The pre-paint script in index.html reads the same key, so a Hindi reader
 * never sees a flash of English chrome on reload.
 */
export function useLanguage(): { lang: Language; setLang: (l: Language) => void; toggle: () => void } {
  const lang = useJevan((s) => s.lang);
  const setLang = useJevan((s) => s.setLang);
  const toggle = useCallback(() => setLang(lang === "en" ? "hi" : "en"), [lang, setLang]);
  return { lang, setLang, toggle };
}
