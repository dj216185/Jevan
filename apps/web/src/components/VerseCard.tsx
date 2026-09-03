import { useEffect, useId, useRef, useState } from "react";
import { motion } from "framer-motion";
import { CaretDown } from "@phosphor-icons/react";
import type { VerseHit } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";

interface Props {
  verse: VerseHit;
  index: number;
  showScore?: boolean;
}

/** One verse, compact on a phone and set like a well-made edition when opened. */
export function VerseCard({ verse, index, showScore = false }: Props): JSX.Element {
  const t = useT();
  const linked = useJevan((s) => s.linkedRef === verse.ref);
  const reduced = usePrefersReducedMotion();
  const [author, setAuthor] = useState<string>("primary");
  const [expanded, setExpanded] = useState(false);
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);
  const instanceId = useId().replace(/:/g, "");
  const contentRef = useRef<HTMLDivElement>(null);

  const alternates = verse.translationsAlt;
  const shown = author === "primary"
    ? verse.translation
    : (alternates.find((a) => a.author === author)?.text ?? verse.translation);
  const contentId = `verse-card-content-${verse.ref.replace(/[^a-zA-Z0-9_-]/g, "-")}-${instanceId}`;

  useEffect(() => {
    if (linked) setExpanded(true);
  }, [linked]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = (): void => setMobile(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (mobile && !expanded) contentRef.current?.setAttribute("inert", "");
    else contentRef.current?.removeAttribute("inert");
  }, [expanded, mobile]);

  const body = (
    <article
      id={`verse-card-${verse.ref}`}
      data-linked={linked ? "true" : "false"}
      data-expanded={expanded ? "true" : "false"}
      className="rail-card verse-card rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-3 shadow-card sm:rounded-lg sm:p-4"
    >
      <button
        type="button"
        className="verse-card-toggle w-full rounded-lg px-1 py-1 text-left sm:hidden"
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-label={expanded ? t("verse.collapse", { ref: verse.ref }) : t("verse.expand", { ref: verse.ref })}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="flex min-h-11 items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-medium tabular-nums text-[rgb(var(--accent-deep))]">{verse.ref}</span>
              <span className="truncate text-xs text-[rgb(var(--ink-faint))]">{verse.speaker ?? verse.chapterTitle ?? ""}</span>
            </span>
            <span className="verse-card-preview mt-1 block font-serif text-[0.95rem] leading-relaxed text-[rgb(var(--ink-muted))]">{shown}</span>
          </span>
          <CaretDown className="verse-card-caret shrink-0 text-[rgb(var(--accent-deep))]" size={18} aria-hidden="true" />
        </span>
      </button>

      <header className="mb-2.5 hidden items-baseline justify-between gap-3 sm:flex">
        <span className="font-medium tabular-nums text-[rgb(var(--accent-deep))]">{verse.ref}</span>
        <span className="text-xs text-[rgb(var(--ink-faint))]">
          {verse.speaker ?? verse.chapterTitle ?? ""}
          {showScore ? ` · ${verse.score.toFixed(4)}` : ""}
        </span>
      </header>

      <div
        ref={contentRef}
        id={contentId}
        className="verse-card-disclosure"
        aria-hidden={mobile && !expanded ? true : undefined}
      >
        <div className="verse-card-disclosure-inner border-t border-[rgb(var(--rule))] pt-4 sm:border-0 sm:pt-0">
          {verse.devanagari.length > 0 ? <p lang="sa" className="mb-2 text-[1.35rem] text-[rgb(var(--ink))]">{verse.devanagari}</p> : null}
          {verse.transliteration.length > 0 ? <p className="verse-translit mb-2.5 text-[0.95rem]">{verse.transliteration}</p> : null}
          <p className="verse-translation hidden sm:block">{shown}</p>

          {alternates.length > 0 ? (
            <div role="radiogroup" aria-label={t("verse.translations")} className="mt-3 flex flex-wrap gap-1.5">
              {[{ author: "primary", label: t("verse.translations") }, ...alternates.map((a) => ({ author: a.author, label: a.author }))].map((opt) => {
                const active = author === opt.author;
                return (
                  <button
                    key={opt.author}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setAuthor(opt.author)}
                    className={"inline-flex min-h-11 items-center rounded-lg border px-3 text-xs transition-colors " + (active
                      ? "border-[rgb(var(--accent))] bg-[rgb(var(--accent)/0.12)] text-[rgb(var(--accent-deep))]"
                      : "border-[rgb(var(--rule))] text-[rgb(var(--ink-muted))] hover:border-[rgb(var(--rule-strong))]")}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {verse.wordMeanings.length > 0 ? (
            <details className="mt-3 group">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]">{t("verse.wordMeanings")}</summary>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {verse.wordMeanings.map((w, i) => (
                  <div key={`${w.word}-${i}`} className="col-span-2 grid grid-cols-subgrid">
                    <dt className="font-serif text-[rgb(var(--ink))]">{w.word}</dt>
                    <dd className="text-[rgb(var(--ink-muted))]">{w.meaning}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
        </div>
      </div>
    </article>
  );

  if (reduced) return body;

  return (
    <motion.div
      initial={{ opacity: 0, transform: "translateY(10px) scale(0.985)" }}
      animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
      transition={{ type: "spring", stiffness: 320, damping: 26, delay: Math.min(index * 0.045, 0.36) }}
    >
      {body}
    </motion.div>
  );
}
