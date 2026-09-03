import { useEffect, useRef } from "react";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { useBackgroundInert } from "../hooks/useBackgroundInert.js";

export function ChapterNav(): JSX.Element | null {
  const t = useT();
  const open = useJevan((s) => s.navOpen);
  const setOpen = useJevan((s) => s.setNavOpen);
  const chapters = useJevan((s) => s.chapters);
  const loadChapters = useJevan((s) => s.loadChapters);
  const send = useJevan((s) => s.send);
  const dialog = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  useBackgroundInert(open, dialog);

  // Loaded lazily: the summaries are not needed to render the first screen.
  useEffect(() => {
    if (open) void loadChapters();
  }, [open, loadChapters]);

  useEffect(() => {
    if (!open) return;
    restoreFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || dialog.current === null) return;
      const focusable = dialog.current.querySelectorAll<HTMLElement>('button, summary, [href], [tabindex]:not([tabindex="-1"])');
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      restoreFocus.current?.focus();
    };
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div ref={dialog} tabIndex={-1} className="fixed inset-0 z-40 flex items-end outline-none sm:items-stretch" role="dialog" aria-modal="true" aria-label={t("nav.title")}>
      <div
        className="absolute inset-0 bg-[rgb(var(--ink)/0.28)]"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[rgb(var(--rule))] bg-[rgb(var(--surface))] shadow-lift animate-[sheet-in_280ms_var(--ease-drawer)_both] sm:h-full sm:max-h-none sm:max-w-[26rem] sm:rounded-none sm:border-r sm:border-t-0 sm:animate-[drawer-in_280ms_var(--ease-drawer)_both]">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-[rgb(var(--ink)/0.16)] sm:hidden" aria-hidden="true" />
        <header className="flex min-h-16 items-center justify-between border-b border-[rgb(var(--rule))] px-5">
          <h2 className="font-serif text-lg">{t("nav.title")}</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-[rgb(var(--ink-muted))] transition-colors hover:bg-[rgb(var(--surface-sunken))] hover:text-[rgb(var(--ink))]"
          >
            {t("nav.close")}
          </button>
        </header>

        <div className="overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
        {chapters.length === 0 ? (
          // A skeleton, not a spinner — it keeps the page from jumping.
          <ul className="flex flex-col gap-2" aria-hidden="true">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="h-11 rounded bg-[rgb(var(--surface-sunken))]" />
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col">
            {chapters.map((ch) => (
              <li key={ch.chapter} className="border-b border-[rgb(var(--rule))] py-1">
                <details>
                  <summary className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-1 transition-colors hover:bg-[rgb(var(--surface-sunken))]">
                    <span className="w-6 tabular-nums text-[rgb(var(--accent-deep))]">{ch.chapter}</span>
                    <span className="flex-1">
                      <span className="block">{ch.title}</span>
                      {ch.titleSanskrit !== null ? (
                        <span lang="sa" className="block text-sm text-[rgb(var(--ink-muted))]">
                          {ch.titleSanskrit}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs tabular-nums text-[rgb(var(--ink-faint))]">
                      {ch.verseCount > 0 ? `${ch.verseCount}` : ""}
                    </span>
                  </summary>
                  <div className="mt-2 pl-9">
                    <p className="text-sm text-pretty text-[rgb(var(--ink-muted))]">{ch.summaryEn}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        void send(`What is chapter ${ch.chapter} about?`);
                      }}
                      className="mt-2 inline-flex min-h-11 items-center text-sm text-[rgb(var(--accent-deep))] underline underline-offset-4"
                    >
                      {t("nav.askAbout")}
                    </button>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        </div>
      </div>
    </div>
  );
}
