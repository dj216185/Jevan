import { useMemo } from "react";
import type { CorpusStory } from "@jevan/shared";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion.js";

interface Props {
  story: CorpusStory;
  /** "scale" paints every dot alike; "speakers" recolours them in place. */
  mode: "scale" | "speakers";
}

/**
 * One dot per verse, laid out in 18 columns.
 *
 * PERFORMANCE: 700 nodes is exactly the range where per-element Framer Motion
 * becomes a jank machine, so the cascade and the recolour are plain CSS
 * transitions with a computed per-dot delay. One style object per circle, no JS
 * animation loop, no layout thrash.
 *
 * The component is deliberately shared between the "scale" and "speakers" beats
 * and MUST stay mounted across that transition — the same 700 marks changing
 * meaning is the best moment in the story, and a remount would replace it with
 * a fade. The parent keeps it mounted; `mode` is the only thing that changes.
 */
export function VerseDots({ story, mode }: Props): JSX.Element {
  const reduced = usePrefersReducedMotion();

  const layout = useMemo(() => {
    const chapters = story.chapters.length > 0 ? story.chapters : [];
    const tallest = chapters.reduce((m, c) => Math.max(m, c.verses), 1);
    const cols = Math.max(chapters.length, 1);

    // Viewbox in abstract units; the SVG scales to its container.
    const colGap = 9;
    const rowGap = 2.8;
    const width = cols * colGap;
    const height = tallest * rowGap;

    // Walk verses in ref order so index N is the Nth verse of the whole text,
    // which is what verseSpeakerIdx is parallel to.
    const dots: {
      key: string;
      cx: number;
      cy: number;
      speakerIdx: number;
      order: number;
      ref: string;
    }[] = [];

    let cursor = 0;
    chapters.forEach((chapter, ci) => {
      for (let v = 0; v < chapter.verses; v++) {
        const ref = story.verseRefsOrdered[cursor];
        if (ref === undefined) { cursor += 1; continue; }
        const speakerIdx = story.verseSpeakerIdx[cursor] ?? -1;
        dots.push({
          key: ref,
          cx: ci * colGap + colGap / 2,
          // Columns fill from the bottom up: it reads as accumulation.
          cy: height - v * rowGap - rowGap / 2,
          speakerIdx,
          order: cursor,
          ref,
        });
        cursor += 1;
      }
    });

    return { dots, width, height, cols };
  }, [story]);

  /**
   * A single marigold ramp plus ink for the minor voices — never a rainbow.
   * Opacity steps down alongside hue so the encoding survives greyscale and
   * colour-blindness; a colour-only encoding here would be inaccessible.
   */
  const speakerStyle = (idx: number): { fill: string; opacity: number } => {
    if (mode === "scale" || idx < 0) {
      return { fill: "rgb(var(--ink))", opacity: 0.26 };
    }
    switch (idx) {
      case 0:
        return { fill: "rgb(var(--accent))", opacity: 0.95 };
      case 1:
        return { fill: "rgb(var(--accent-deep))", opacity: 0.9 };
      case 2:
        return { fill: "rgb(var(--ink-muted))", opacity: 0.75 };
      default:
        return { fill: "rgb(var(--ink-faint))", opacity: 0.6 };
    }
  };

  const total = Math.max(layout.dots.length, 1);

  return (
    <figure className="m-0 w-full">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="h-auto w-full max-h-[52vh]"
        role="img"
        aria-label={
          mode === "scale"
            ? `${Math.min(story.totalVerses, 700)} verses arranged in ${layout.cols} columns, one column per chapter`
            : `The same ${Math.min(story.totalVerses, 700)} verses, coloured by who speaks them: ` +
              story.speakers.map((s) => `${s.speaker} ${s.verses}`).join(", ")
        }
      >
        {layout.dots.map((d) => {
          const { fill, opacity } = speakerStyle(d.speakerIdx);
          // Cascade chapter by chapter on first paint. Under reduced motion the
          // delay collapses to zero and the dots are simply present.
          const delay = reduced ? 0 : (d.order / total) * 1.5;
          return (
            <circle
              key={d.key}
              cx={d.cx}
              cy={d.cy}
              r={1.05}
              fill={fill}
              style={{
                opacity,
                transition: reduced
                  ? "none"
                  : `fill 620ms cubic-bezier(0.22,1,0.36,1) ${delay * 0.22}s, opacity 620ms ease ${delay * 0.22}s`,
                animation: reduced ? "none" : `token-in 420ms var(--ease-out) ${delay}s both`,
              }}
            >
              <title>{`${d.ref}${d.speakerIdx >= 0 ? ` · ${story.speakers[d.speakerIdx]?.speaker ?? ""}` : ""}`}</title>
            </circle>
          );
        })}
      </svg>

      {mode === "speakers" ? (
        <figcaption className="mt-5">
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            {story.speakers.map((s, i) => {
              const { fill, opacity } = speakerStyle(i);
              return (
                <li key={s.speaker} className="flex items-baseline gap-2 text-sm">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 translate-y-[-1px] rounded-full"
                    style={{ backgroundColor: fill, opacity }}
                  />
                  <span className="text-[rgb(var(--ink))]">{s.speaker}</span>
                  <span className="tabular-nums text-[rgb(var(--ink-faint))]">
                    {s.verses} · {Math.round(s.share * 100)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </figcaption>
      ) : null}
    </figure>
  );
}
