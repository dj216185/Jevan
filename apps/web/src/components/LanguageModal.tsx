import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight, Check } from "@phosphor-icons/react";
import type { Language } from "@jevan/shared";
import { useLanguage } from "../hooks/useLanguage.js";
import { markLanguageChosen } from "../lib/lang.js";
import { useT } from "../i18n/index.js";

interface LanguageOption {
  code: Language;
  nativeLabel: string;
  englishLabel: string;
  sublabel: string;
  scriptGlyph: string;
}

const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: "en",
    nativeLabel: "English",
    englishLabel: "English",
    sublabel: "Read verses and converse in English",
    scriptGlyph: "Aa",
  },
  {
    code: "hi",
    nativeLabel: "हिन्दी",
    englishLabel: "Hindi",
    sublabel: "गीता के श्लोक और संवाद हिन्दी में",
    scriptGlyph: "अ",
  },
  {
    code: "ta",
    nativeLabel: "தமிழ்",
    englishLabel: "Tamil",
    sublabel: "கீதை மற்றும் உரையாடல்கள் தமிழில்",
    scriptGlyph: "அ",
  },
  {
    code: "te",
    nativeLabel: "తెలుగు",
    englishLabel: "Telugu",
    sublabel: "భగవద్గీత శ్లోకాలు మరియు సంభాషణలు తెలుగులో",
    scriptGlyph: "అ",
  },
  {
    code: "ml",
    nativeLabel: "മലയാളം",
    englishLabel: "Malayalam",
    sublabel: "ഭഗവദ്ഗീത ശ്ലോകങ്ങളും സംഭാഷണങ്ങളും മലയാളത്തിൽ",
    scriptGlyph: "അ",
  },
];

const CTA_LABELS: Record<Language, string> = {
  en: "Continue in English",
  hi: "हिन्दी में आगे बढ़ें",
  ta: "தமிழில் தொடரவும்",
  te: "తెలుగులో కొనసాగించండి",
  ml: "മലയാളത്തിൽ തുടരുക",
};

export function LanguageModal({ onClose }: { onClose: () => void }): JSX.Element {
  const { lang, setLang } = useLanguage();
  const t = useT();
  const [selected, setSelected] = useState<Language>(lang);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        markLanguageChosen();
        onClose();
      } else if (e.key === "Enter") {
        setLang(selected);
        markLanguageChosen();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selected, setLang, onClose]);

  const handleSelect = (code: Language) => {
    setSelected(code);
    setLang(code);
  };

  const handleConfirm = () => {
    setLang(selected);
    markLanguageChosen();
    onClose();
  };

  return (
    <AnimatePresence>
      <div className="language-modal-backdrop fixed inset-0 z-[1000] flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="language-modal-overlay absolute inset-0 bg-[#1e0e09]/80 backdrop-blur-sm"
          onClick={handleConfirm}
        />

        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lang-modal-title"
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 16 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="language-modal-content relative w-full max-w-xl rounded-md bg-[#f6ead4] border border-[#efb768]/40 shadow-2xl p-6 sm:p-8 text-[#392b21] z-10"
        >
          <div className="text-center mb-6">
            <span className="inline-block text-2xl text-[#b84f22] mb-2" aria-hidden="true">
              ✺
            </span>
            <p className="text-xs uppercase tracking-[0.2em] font-medium text-[#8d603a] mb-1">
              {t("brand.name")} · Welcome
            </p>
            <h2 id="lang-modal-title" className="font-serif text-2xl sm:text-3xl text-[#2b1b14] font-normal">
              Choose your preferred language
            </h2>
            <p className="text-sm text-[#73523d] mt-1">
              अपनी पसंदीदा भाषा चुनें · உங்கள் விருப்பமான மொழியைத் தேர்ந்தெடுக்கவும்
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6" role="radiogroup" aria-label="Language selection">
            {LANGUAGE_OPTIONS.map((item) => {
              const isSelected = selected === item.code;
              return (
                <button
                  type="button"
                  key={item.code}
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelect(item.code)}
                  className={`language-option-card flex items-start gap-3.5 p-3.5 rounded border text-left transition-all duration-150 ${
                    isSelected
                      ? "bg-[#ecd7b7] border-[#b84f22] ring-1 ring-[#b84f22] shadow-sm"
                      : "bg-[#faebd7]/70 border-[#ddcbb1] hover:bg-[#faebd7] hover:border-[#cbab78]"
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded font-serif text-lg ${
                      isSelected
                        ? "bg-[#b84f22] text-[#fff5e5]"
                        : "bg-[#ecd7b7]/80 text-[#6a4427]"
                    }`}
                    aria-hidden="true"
                  >
                    {item.scriptGlyph}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-lg font-medium text-[#2d1b13]">
                        {item.nativeLabel}
                      </span>
                      {isSelected && (
                        <Check size={16} weight="bold" className="text-[#b84f22]" aria-hidden="true" />
                      )}
                    </div>
                    <span className="block text-xs font-sans text-[#7a5439] opacity-90">
                      {item.englishLabel}
                    </span>
                    <span className="block text-xs text-[#8c674b] mt-0.5 truncate">
                      {item.sublabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-[#efb768]/30">
            <span className="text-xs text-[#8d694e]">
              You can change language anytime from the menu.
            </span>
            <button
              type="button"
              onClick={handleConfirm}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded bg-[#b84f22] hover:bg-[#a14016] text-[#fff5e5] font-medium text-sm transition-colors shadow-sm"
            >
              <span>{CTA_LABELS[selected]}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
