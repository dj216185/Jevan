import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { useSpeculativeRetrieval } from "../hooks/useSpeculativeRetrieval.js";
import { ArrowRight } from "@phosphor-icons/react";

export function EmptyState(): JSX.Element {
  const t = useT();
  const send = useJevan((s) => s.send);
  const { prefetch } = useSpeculativeRetrieval();

  // The four seeds in catalog order: seed 3 is the transliterated Sanskrit
  // from 2.47 (the isSanskrit styling below is keyed to that index).
  const seeds: readonly string[] = [t("empty.seed1"), t("empty.seed2"), t("empty.seed3"), t("empty.seed4")];
  const hints: readonly string[] = [t("empty.hint1"), t("empty.hint2"), t("empty.hint3"), t("empty.hint4")];

  return (
    <div className="chat-empty-state column flex flex-1 flex-col justify-start px-4 pb-28 pt-8 sm:justify-center sm:py-12">
      <img className="krishna-outline" src="/art/chat/krishna-outline.webp" alt="" width="520" height="780" aria-hidden="true" />
      <h1 className="max-w-[16ch] text-balance font-serif text-[clamp(2rem,7vw,3.25rem)] leading-[1.05] tracking-[-0.03em] text-[rgb(var(--ink))]">{t("empty.title")}</h1>
      <p className="mt-4 max-w-[35rem] text-pretty text-[rgb(var(--ink-muted))]">
        {t("empty.subtitle")}
      </p>

      {/* The advice entry point: opens in its own tab so the conversation below
          stays put. */}
      <button
        type="button"
        onClick={() => window.open("/advice", "_blank", "noopener")}
        className="mt-7 w-full max-w-[35rem] rounded-xl border border-[rgb(var(--accent)/0.35)] bg-[rgb(var(--accent-soft))] px-5 py-4 text-left transition-colors hover:border-[rgb(var(--accent))]"
      >
        <span className="block font-serif text-[1.1rem] text-[rgb(var(--accent-deep))]">
          {t("empty.adviceTitle")}
        </span>
        <span className="mt-1 block text-sm text-[rgb(var(--ink-muted))]">
          {t("empty.adviceBody")}
        </span>
      </button>

      <ul className="mt-7 max-w-[40rem] divide-y divide-[rgb(var(--rule))] border-y border-[rgb(var(--rule))]">
        {seeds.map((q, i) => {
          // The third seed is transliterated Sanskrit. Set it in serif italic and
          // label it, so a reader understands it is a phrase from the text being
          // matched lexically rather than a typo.
          const isSanskrit = i === 2;
          return (
            <li key={q}>
              <button
                type="button"
                onMouseEnter={() => prefetch(q)}
                onFocus={() => prefetch(q)}
                onClick={() => void send(q)}
                className="group flex min-h-16 w-full items-center gap-4 px-1 py-3 text-left transition-colors hover:bg-[rgb(var(--surface-sunken)/0.55)] sm:px-3"
              >
                <span className="w-6 shrink-0 text-sm tabular-nums text-[rgb(var(--accent-deep))]">0{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className={isSanskrit ? "block font-serif italic text-[1.05rem] text-[rgb(var(--ink))]" : "block text-[rgb(var(--ink))]"}>{q}</span>
                  <span className="mt-0.5 block text-xs text-[rgb(var(--ink-faint))]">{hints[i] ?? ""}</span>
                </span>
                <ArrowRight size={17} aria-hidden="true" className="disclosure-arrow shrink-0 text-[rgb(var(--ink-faint))]" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
