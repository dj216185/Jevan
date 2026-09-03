import { useState } from "react";
import type { ChapterShape, CorpusStory } from "@jevan/shared";
import { useT } from "../../i18n/index.js";

interface Props {
  story: CorpusStory;
}

/**
 * The eighteen chapters as a ridge, by verse count.
 *
 * Keyboard-navigable: the columns are a single tab stop with arrow-key movement
 * between them, which is the right pattern for a chart — eighteen separate tab
 * stops would make the story a keyboard trap on the way to the Skip button.
 */
export function ChapterRidge({ story }: Props): JSX.Element {
  const t = useT();
  const [active, setActive] = useState(0);
  const chapters = story.chapters;
  const tallest = chapters.reduce((m, c) => Math.max(m, c.verses), 1);
  const current: ChapterShape | undefined = chapters[active];

  const move = (delta: number): void => {
    setActive((a) => Math.min(Math.max(a + delta, 0), Math.max(chapters.length - 1, 0)));
  };

  return (
    <figure className="m-0 w-full">
      {/* Horizontal scroll rather than squashing: eighteen 2px-wide columns
          would be unreadable on a phone. */}
      <div className="overflow-x-auto pb-1">
        <div
          role="group"
          aria-label={t("story.chaptersLabel")}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              move(1);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              move(-1);
            }
          }}
          className="flex min-w-[34rem] items-end justify-center gap-[0.45rem] rounded-md px-1"
        >
          {chapters.map((c, i) => {
            const isActive = i === active;
            return (
              <button
                key={c.chapter}
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(i)}
                aria-label={`Chapter ${c.chapter}, ${c.title}, ${c.verses} verses`}
                className="group flex flex-1 flex-col items-center gap-1.5"
              >
                <span
                  className="w-full rounded-t-[2px] transition-colors duration-200"
                  style={{
                    height: `${Math.max((c.verses / tallest) * 190, 3)}px`,
                    backgroundColor: isActive
                      ? "rgb(var(--accent))"
                      : "rgb(var(--accent) / 0.34)",
                  }}
                />
                <span
                  className={
                    "text-[0.66rem] tabular-nums transition-colors " +
                    (isActive
                      ? "text-[rgb(var(--ink))]"
                      : "text-[rgb(var(--ink-faint))]")
                  }
                >
                  {c.chapter}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* One live readout rather than eighteen tooltips — it keeps the reading
          rhythm and works identically for hover, focus and arrow keys. */}
      <figcaption
        className="mt-4 min-h-[3.5rem] text-center"
        aria-live="polite"
        aria-atomic="true"
      >
        {current === undefined ? null : (
          <>
            <p className="font-serif text-[1.05rem] text-[rgb(var(--ink))]">
              {current.chapter}. {current.title}
            </p>
            <p className="text-sm tabular-nums text-[rgb(var(--ink-muted))]">
              {t("story.chapterVerses", { n: String(current.verses) })}
            </p>
          </>
        )}
      </figcaption>
    </figure>
  );
}
