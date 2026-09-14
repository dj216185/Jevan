import { compareRefs } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { selectCitedVerses, useJevan } from "../lib/store.js";
import { VerseCard } from "./VerseCard.js";

/**
 * The right rail: what Jeewan is reading, in full.
 *
 * These cards land on the `sources` event, which the server emits BEFORE the
 * first token of prose. That ordering is the intended feel, not a coincidence —
 * you watch him pick up the passages, then watch him think about them.
 */
export function VerseRail(): JSX.Element {
  const t = useT();
  const verses = useJevan(selectCitedVerses);
  const weak = useJevan((s) => s.debug.weak);
  const strategy = useJevan((s) => s.debug.strategy);
  const debugOpen = useJevan((s) => s.debugOpen);

  const ordered = [...verses].sort((a, b) => compareRefs(a.ref, b.ref));

  return (
    <aside
      className="flex h-full flex-col gap-3 overflow-y-auto px-4 py-6"
      aria-label="Cited verses"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="font-serif text-[0.95rem] text-[rgb(var(--ink-muted))]">
          {t("rail.title")}
        </h2>
        <span className="text-xs tabular-nums text-[rgb(var(--ink-faint))]">
          {ordered.length > 0 ? ordered.length : ""}
          {debugOpen && strategy !== null ? ` · ${strategy}` : ""}
        </span>
      </header>

      {weak && ordered.length > 0 ? (
        <p className="rounded border border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken))] px-3 py-2 text-xs text-[rgb(var(--ink-muted))]">
          These may not be the right passages — the match was weak. Jeewan says so in his answer too.
        </p>
      ) : null}

      {ordered.length === 0 ? (
        <p className="text-sm text-[rgb(var(--ink-faint))]">
          Verses will appear here as Jeewan reads them.
        </p>
      ) : (
        ordered.map((verse, i) => (
          <VerseCard key={verse.ref} verse={verse} index={i} showScore={debugOpen} />
        ))
      )}
    </aside>
  );
}
