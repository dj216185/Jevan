import { useCallback, useEffect, useRef, useState } from "react";
import { CITATION_RE, type VerseHit } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { search } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { useBackgroundInert } from "../hooks/useBackgroundInert.js";

const DEBOUNCE_MS = 140;

/** ⌘K — jump to any verse. */
export function CommandPalette(): JSX.Element | null {
  const t = useT();
  const open = useJevan((s) => s.paletteOpen);
  const setOpen = useJevan((s) => s.setPaletteOpen);
  const setLinkedRef = useJevan((s) => s.setLinkedRef);
  const send = useJevan((s) => s.send);
  const reduced = usePrefersReducedMotion();

  const [q, setQ] = useState("");
  const [results, setResults] = useState<VerseHit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const timer = useRef<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<Element | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const modalRoot = useRef<HTMLDivElement>(null);
  useBackgroundInert(open, modalRoot);

  useEffect(() => {
    if (!open) return;
    restoreFocus.current = document.activeElement;
    input.current?.focus();
    return () => {
      if (restoreFocus.current instanceof HTMLElement) restoreFocus.current.focus();
    };
  }, [open]);

  const run = useCallback(async (query: string) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    try {
      const res = await search(query, 12);
      if (!controller.signal.aborted) {
        setResults(res.results);
        setActive(0);
      }
    } catch {
      if (!controller.signal.aborted) setResults([]);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const value = q.trim();
    if (value.length === 0) {
      setResults([]);
      return;
    }
    // A ref-shaped query takes the citation fast path server-side, so it should
    // feel instantaneous: fire it without waiting out the debounce.
    if (CITATION_RE.test(value)) {
      void run(value);
      return;
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void run(value), DEBOUNCE_MS);
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [q, open, run]);

  const choose = useCallback(
    (verse: VerseHit) => {
      setOpen(false);
      const card = document.getElementById(`verse-card-${verse.ref}`);
      if (card !== null) {
        setLinkedRef(verse.ref);
        card.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      } else {
        void send(`What does ${verse.ref} mean?`);
      }
    },
    [setOpen, setLinkedRef, send, reduced],
  );

  if (!open) return null;

  return (
    <div ref={modalRoot} className="fixed inset-0 z-50 flex items-end justify-center sm:items-start sm:pt-[12vh]">
      <div
        ref={dialog}
        className="absolute inset-0 bg-[rgb(var(--ink)/0.3)]"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <div
        className="relative z-10 max-h-[88dvh] w-full overflow-hidden rounded-t-2xl border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-raised))] pb-[env(safe-area-inset-bottom)] shadow-lift sm:max-w-[34rem] sm:rounded-xl sm:pb-0"
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.placeholder")}
      >
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, Math.max(results.length - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const chosen = results[active];
              if (chosen !== undefined) choose(chosen);
            } else if (e.key === "Tab") {
              e.preventDefault();
              input.current?.focus();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
            }
          }}
          placeholder={t("palette.placeholder")}
          aria-label="Find a verse"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls="palette-results"
          aria-activedescendant={results[active] ? `palette-opt-${results[active]?.ref}` : undefined}
          className="min-h-14 w-full border-b border-[rgb(var(--rule))] bg-transparent px-4 py-3 outline-none placeholder:text-[rgb(var(--ink-faint))]"
        />

        <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto">
          {results.map((v, i) => (
            <li
              key={v.ref}
              id={`palette-opt-${v.ref}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(v)}
              className={
                "cursor-pointer px-4 py-2.5 " +
                (i === active ? "bg-[rgb(var(--surface-sunken))]" : "")
              }
            >
              <div className="flex items-baseline gap-3">
                <span className="tabular-nums text-[rgb(var(--accent-deep))]">{v.ref}</span>
                <span className="text-xs text-[rgb(var(--ink-faint))]">{v.speaker ?? ""}</span>
              </div>
              {/* No term highlighting: crude bolding mangles Devanagari clusters
                  and adds nothing on a translation snippet. */}
              <p className="mt-0.5 line-clamp-2 text-sm text-[rgb(var(--ink-muted))]">
                {v.translation}
              </p>
            </li>
          ))}
        </ul>

        {q.trim().length > 0 && results.length === 0 && !busy ? (
          <p className="px-4 py-4 text-sm text-[rgb(var(--ink-muted))]">
            {t("palette.noResults")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
