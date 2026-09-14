import { Translate } from "@phosphor-icons/react";
import { LANG_LABELS } from "../i18n/index.js";
import { useLanguage } from "../hooks/useLanguage.js";
import type { Language } from "@jevan/shared";

const LANGUAGES = Object.keys(LANG_LABELS) as Language[];

export function LanguagePicker({ compact = false }: { compact?: boolean }): JSX.Element {
  const { lang, setLang } = useLanguage();

  return (
    <label className={`language-picker ${compact ? "language-picker-compact" : ""}`}>
      <Translate size={17} aria-hidden="true" />
      <span className="sr-only">Language</span>
      <select value={lang} onChange={(event) => setLang(event.target.value as Language)} aria-label="Language">
        {LANGUAGES.map((code) => <option key={code} value={code}>{LANG_LABELS[code]}</option>)}
      </select>
    </label>
  );
}
