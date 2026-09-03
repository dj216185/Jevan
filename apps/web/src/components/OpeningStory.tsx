import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { CorpusStory, StoryBeat, Verse } from "@jevan/shared";
import type { I18nKey } from "../i18n/index.js";
import { useT } from "../i18n/index.js";
import { getCorpusStory } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { VerseDots } from "./story/VerseDots.js";
import { ChapterRidge } from "./story/ChapterRidge.js";

/**
 * Catalog key per story-beat id, so the authored headlines (from STORY_SPINE in
 * shared) can be localised without touching the shared data file.
 */
const HEADLINE_KEYS: Record<string, I18nKey> = {
  opening: "story.openingHeadline",
  scale: "story.scaleHeadline",
  speakers: "story.speakersHeadline",
  arc: "story.arcHeadline",
  turn: "story.turnHeadline",
  invite: "story.inviteHeadline",
};

/**
 * THE OPENING STORY.
 *
 * Six paced beats, shown once, telling the reader what is actually in the
 * corpus — every number computed from the live collection, never hard-coded.
 *
 * Two composition decisions carry the whole thing:
 *  - Beats 1 and 5 are framed IDENTICALLY (one verse, a lot of cream, nothing
 *    else). The rhyme between "he cannot lift his bow" and "he lifts it" is the
 *    argument; making them look the same is what makes the point without prose.
 *  - VerseDots stays MOUNTED across beats 2 and 3 so the same 700 marks recolour
 *    in place rather than cross-fading. See the note in that component.
 *
 * It is skippable from the first frame and it never blocks the product: a
 * failure to load closes it silently.
 */
export function OpeningStory(): JSX.Element | null {
  const t = useT();
  const setStoryOpen = useJevan((s) => s.setStoryOpen);
  const openOnboarding = useJevan((s) => s.openOnboarding);
  const entrySource = useJevan((s) => s.entrySource);
  const reduced = usePrefersReducedMotion();

  const [story, setStory] = useState<CorpusStory | null>(null);
  const [verses, setVerses] = useState<Verse[]>([]);
  const [index, setIndex] = useState(0);
  const scrollLock = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    void getCorpusStory()
      .then((res) => {
        if (cancelled) return;
        setStory(res.story);
        setVerses(res.verses);
      })
      .catch(() => {
        // A broken intro must never block the product.
        if (!cancelled) setStoryOpen(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setStoryOpen]);

  /**
   * When the corpus could not be read, the three data beats have nothing honest
   * to show, so they are dropped entirely rather than rendering "0 verses" as
   * though it were a fact about the Gita.
   */
  const beats: StoryBeat[] = useMemo(() => {
    if (story === null) return [];
    if (story.fromCollection) return story.beats;
    return story.beats.filter((b) => b.visual === "opening" || b.visual === "turn" || b.visual === "invite");
  }, [story]);

  const beat = beats[index];
  const atEnd = index >= beats.length - 1;

  /** Localised headline for a beat — falls back to the authored English. */
  const localizedHeadline = (b: StoryBeat): string => {
    const key = HEADLINE_KEYS[b.id];
    return key !== undefined ? t(key) : b.headline;
  };

  const next = useCallback(() => {
    setIndex((i) => Math.min(i + 1, Math.max(beats.length - 1, 0)));
  }, [beats.length]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  const finish = useCallback(
    (thenOnboard: boolean) => {
      setStoryOpen(false); // also marks the story seen, so it never nags
      if (thenOnboard) openOnboarding();
    },
    [setStoryOpen, openOnboarding],
  );

  // The first-run journey's handoff: skipping a welcome that is part of a
  // guided sequence should not dump the reader straight into the chat —
  // it should still land them on the eight questions, so the journey keeps
  // its shape. A deliberate replay (from the account page) is different:
  // there the story is the destination, so skipping returns as-is.
  const skip = useCallback(() => {
    setStoryOpen(false);
    if (entrySource === "first") openOnboarding();
  }, [setStoryOpen, openOnboarding, entrySource]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (atEnd) return;
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (e.key === "Escape") {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, skip, atEnd]);

  // Advance on scroll INTENT, without hijacking the scrollbar: one beat per
  // gesture, then a short lock so a trackpad's inertia does not skip three.
  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      if (scrollLock.current || Math.abs(e.deltaY) < 18) return;
      scrollLock.current = true;
      window.setTimeout(() => (scrollLock.current = false), 520);
      if (e.deltaY > 0 && !atEnd) next();
      else if (e.deltaY < 0) prev();
    },
    [next, prev, atEnd],
  );

  // Move focus to each new headline so a screen reader follows the narrative
  // instead of being stranded on the Skip button.
  useEffect(() => {
    headingRef.current?.focus();
  }, [index]);

  if (story === null || beat === undefined) {
    // Deliberately blank: a spinner in front of a story is worse than a beat of
    // cream, and the fetch is one small request.
    return <div className="min-h-dvh bg-[rgb(var(--surface))]" aria-busy="true" />;
  }

  const beatVerse = beat.verseRef === null ? undefined : verses.find((v) => v.ref === beat.verseRef);

  return (
    <div
      className="warm-panel relative flex min-h-dvh flex-col overflow-hidden"
      onWheel={onWheel}
    >
      <button
        type="button"
        onClick={skip}
        className="absolute right-4 top-4 z-20 rounded px-2 py-1 text-sm text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
      >
        {t("story.skip")}
      </button>

      <div className="flex flex-1 items-center justify-center px-5 py-16">
        <div className="column text-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={beat.id}
              initial={reduced ? false : { opacity: 0, transform: "translateY(16px)" }}
              animate={reduced ? {} : { opacity: 1, transform: "translateY(0px)" }}
              exit={reduced ? {} : { opacity: 0, transform: "translateY(-12px)" }}
              transition={{ duration: 0.42, ease: [0.23, 1, 0.32, 1] }}
            >
              <h2
                ref={headingRef}
                tabIndex={-1}
                className="text-balance font-serif text-beat text-[rgb(var(--ink))] outline-none"
              >
                {localizedHeadline(beat)}
              </h2>
              <p className="mx-auto mt-4 max-w-[34rem] text-pretty text-[rgb(var(--ink-muted))]">
                {beat.body}
              </p>

              <div className="mt-10">
                <BeatVisual beat={beat} story={story} verse={beatVerse} />
              </div>

              {beat.visual === "invite" ? (
                <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
                  <button type="button" className="btn-primary" onClick={() => finish(true)}>
                    {t("story.tellAboutYou")}
                  </button>
                  <button
                    type="button"
                    onClick={() => finish(false)}
                    className="rounded px-2 py-1 text-sm text-[rgb(var(--ink-muted))] underline underline-offset-4 hover:text-[rgb(var(--ink))]"
                  >
                    {t("story.justStart")}
                  </button>
                </div>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center gap-4 pb-10">
        <div className="flex items-center gap-1.5" role="presentation">
          {beats.map((b, i) => (
            <span
              key={b.id}
              className="step-dot"
              data-state={i === index ? "current" : i < index ? "done" : "todo"}
            />
          ))}
        </div>
        {!atEnd ? (
          <button type="button" className="btn-quiet" onClick={next}>
            {t("story.goOn")}
          </button>
        ) : null}
      </div>

      <p className="sr-only-live" aria-live="polite">
        {t("story.partOf", {
          n: String(index + 1),
          total: String(beats.length),
          headline: localizedHeadline(beat),
        })}
      </p>
    </div>
  );
}

/** The visual for a beat. Beats 1 and 5 share a renderer on purpose. */
function BeatVisual({
  beat,
  story,
  verse,
}: {
  beat: StoryBeat;
  story: CorpusStory;
  verse: Verse | undefined;
}): JSX.Element | null {
  switch (beat.visual) {
    case "opening":
    case "turn":
      return <HeldVerse verse={verse} />;
    case "scale":
      return <VerseDots story={story} mode="scale" />;
    case "speakers":
      return <VerseDots story={story} mode="speakers" />;
    case "arc":
      return <ChapterRidge story={story} />;
    case "invite":
      return null;
    default:
      return null;
  }
}

/**
 * One verse, held nearly alone on the page. No card, no border, no background —
 * the emptiness around it is the design.
 */
function HeldVerse({ verse }: { verse: Verse | undefined }): JSX.Element | null {
  const reduced = usePrefersReducedMotion();
  if (verse === undefined) return null;

  const lines = verse.devanagari.split(/\n+/).filter((l) => l.trim().length > 0);

  return (
    <div className="mx-auto max-w-[34rem]">
      {lines.length > 0 ? (
        <p lang="sa" className="text-[1.45rem] leading-[2.1] text-[rgb(var(--ink))]">
          {lines.map((line, i) => (
            <span
              key={i}
              className="block"
              style={
                reduced
                  ? undefined
                  : { animation: `token-in 700ms var(--ease-out) ${0.18 + i * 0.28}s both` }
              }
            >
              {line}
            </span>
          ))}
        </p>
      ) : null}

      {verse.transliteration.length > 0 ? (
        <p
          className="verse-translit mt-4 text-[0.95rem]"
          style={reduced ? undefined : { animation: "token-in 700ms var(--ease-out) 0.9s both" }}
        >
          {verse.transliteration}
        </p>
      ) : null}

      <p
        className="verse-translation mt-5 text-[1.05rem]"
        style={reduced ? undefined : { animation: "token-in 700ms var(--ease-out) 1.15s both" }}
      >
        {verse.translation}
      </p>

      <p className="mt-3 text-sm tabular-nums text-[rgb(var(--accent-deep))]">{verse.ref}</p>
    </div>
  );
}
