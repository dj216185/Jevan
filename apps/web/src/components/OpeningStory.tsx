import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Pause, Play } from "@phosphor-icons/react";
import type { CorpusStory, Verse } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useManuscript } from "../i18n/manuscript.js";
import { cachedStory, prepareStory } from "../lib/storyResource.js";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { VerseDots } from "./story/VerseDots.js";
import { ChapterRidge } from "./story/ChapterRidge.js";
import { LanguagePicker } from "./LanguagePicker.js";
import { readJourney, writeJourney } from "../lib/journey.js";
import { FolioTurn } from "./story/FolioTurn.js";
import { AmbientFlute } from "./onboarding/AmbientFlute.js";
import { setBackgroundScorePage, startBackgroundScore, stopBackgroundScore } from "../lib/backgroundScore.js";

const ORDER = ["opening", "scale", "speakers", "arc", "turn", "invite"];
export function OpeningStory(): JSX.Element {
  useEffect(() => {
    void startBackgroundScore();
  }, []);

  const t = useT();
  const c = useManuscript();
  const setStoryOpen = useJevan((s) => s.setStoryOpen);
  const openOnboarding = useJevan((s) => s.openOnboarding);
  const entrySource = useJevan((s) => s.entrySource);
  const reduced = usePrefersReducedMotion();
  const [story, setStory] = useState<CorpusStory | null>(() => cachedStory()?.story ?? null);
  const [verses, setVerses] = useState<Verse[]>(() => cachedStory()?.verses ?? []);
  const [index, setIndex] = useState(() => readJourney().page);
  const [direction, setDirection] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const [autoPlaying, setAutoPlaying] = useState(!reduced);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    const timer = window.setTimeout(() => { if (!cancelled) setError(true); }, 12000);
    void prepareStory().then((res) => {
      if (cancelled) return;
      window.clearTimeout(timer);
      setError(false);
      setStory(res.story); setVerses(res.verses);
    }).catch(() => { if (!cancelled) { window.clearTimeout(timer); setError(true); } });
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [attempt]);
  const beats = useMemo(() => story === null ? [] : story.fromCollection ? story.beats : story.beats.filter(b => ["opening", "turn", "invite"].includes(b.visual)), [story]);
  const safeIndex = Math.min(index, Math.max(0, beats.length - 1));
  const beat = beats[safeIndex];
  const atEnd = safeIndex === beats.length - 1;
  const change = useCallback((delta: number) => {
    setDirection(delta);
    setIndex(i => Math.max(0, Math.min(i + delta, beats.length - 1)));
  }, [beats.length]);
  const finish = useCallback((personal: boolean) => {
    setStoryOpen(false);
    if (personal) openOnboarding();
    else stopBackgroundScore();
  }, [setStoryOpen, openOnboarding]);
  const skip = useCallback(() => finish(entrySource === "first"), [finish, entrySource]);
  useEffect(() => {
    if (!beat || atEnd || !autoPlaying || reduced) return;
    const timer = window.setTimeout(() => change(1), 6500);
    return () => window.clearTimeout(timer);
  }, [beat, atEnd, autoPlaying, reduced, change]);
  useEffect(() => {
    if (beat) {
      writeJourney({ stage: "story", page: safeIndex });
      setBackgroundScorePage(safeIndex, beats.length);
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }, [safeIndex, beat, beats.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target;
      if (el instanceof Element && el.closest("button, a, input, textarea, select, [contenteditable], [role=group]")) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === "ArrowRight") { e.preventDefault(); change(1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); change(-1); }
      if (e.key === "Escape") skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [change, skip]);

  const n = beat ? Math.max(0, ORDER.indexOf(beat.visual)) : 0;
  const verse = beat?.verseRef ? verses.find(v => v.ref === beat.verseRef) : undefined;
  const dots = beat?.visual === "scale" || beat?.visual === "speakers";
  return <main className="manuscript-room">
    <header className="manuscript-header"><a href="/home" className="jevan-wordmark">{t("brand.name")}.</a><span className="manuscript-eyebrow">{c.folio}</span><div><AmbientFlute /><LanguagePicker compact /><button type="button" onClick={skip}>{c.skip}</button></div></header>
    {!story || !beat ? <section className="manuscript-status" aria-busy={!error}>
      <span className="folio-ornament" aria-hidden="true">✺</span>
      <h1 role={error ? "alert" : "status"}>{error ? c.error : c.loading}</h1>
      {error && <><p>{c.errorBody}</p><button className="btn-primary" onClick={() => setAttempt(a => a + 1)}>{c.retry}</button></>}
      <button className="btn-quiet" onClick={() => finish(false)}>{c.continue}</button>
    </section> : <>
      <section className={"open-manuscript spread-" + beat.visual}>
        <article className="manuscript-page narrative-page">
          <div className="folio-running"><span>{c.eyebrow}</span><span>{String(safeIndex * 2 + 1).padStart(2, "0")}</span></div>
          {(beat.visual === "opening" || beat.visual === "turn") && <div className="folio-illustration" data-scene={beat.visual} aria-hidden="true"><img src="/art/gita-manuscript.jpg" alt="" width="1416" height="857" /></div>}
          {dots && <div className="corpus-scale-number" aria-hidden="true">{Math.min(story.totalVerses, 700)}<span>{story.totalChapters} · {c.pages[3]}</span></div>}
          {beat.visual === "arc" && <div className="contents-frontispiece" aria-hidden="true">{String(story.totalChapters).padStart(2, "0")}</div>}
          <motion.div key={beat.id} initial={reduced ? false : { opacity: 0, x: direction * 16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}>
            <h2 ref={heading} tabIndex={-1}>{c.pages[n]}</h2>
            <p className="folio-body">{c.bodies[n]}</p>
          </motion.div>
          <span className="folio-bottom-ornament" aria-hidden="true">✧</span>
        </article>
        <article className="manuscript-page source-page">
          <div className="folio-running"><span>{beat.verseRef ?? c.pages[n]}</span><span>{String(safeIndex * 2 + 2).padStart(2, "0")}</span></div>
          <div className="folio-content">
            {dots ? <div className="verse-constellation"><VerseDots story={story} mode={beat.visual === "speakers" ? "speakers" : "scale"} /></div> :
            <div key={beat.id} className="folio-visual">
              {(beat.visual === "opening" || beat.visual === "turn") && <HeldVerse verse={verse} />}
              {beat.visual === "arc" && <ChapterRidge story={story} />}
              {beat.visual === "invite" && <div className="folio-invite"><span className="folio-ornament" aria-hidden="true">✺</span><h3>{c.personal}</h3><p>{c.optional}</p><button type="button" className="btn-primary" onClick={() => finish(true)}>{t("story.tellAboutYou")}<ArrowRight size={18} aria-hidden="true" /></button><button type="button" className="btn-quiet" onClick={() => finish(false)}>{c.continue}</button></div>}
            </div>}
          </div>
          <span className="folio-bottom-ornament" aria-hidden="true">✧</span>
        </article>
        <FolioTurn key={beat.id} direction={direction} />
      </section>
      <nav className="manuscript-navigation" aria-label={c.folio}>
        <button type="button" onClick={() => change(-1)} disabled={safeIndex === 0}><ArrowLeft size={18} aria-hidden="true" /><span>{c.previous}</span></button>
        <div className="folio-position"><span>{t("story.partOf", { n: String(safeIndex + 1), total: String(beats.length), headline: c.pages[n] ?? "" })}</span><div className="folio-index">{beats.map((b, i) => <button type="button" key={b.id} onClick={() => { setDirection(i > safeIndex ? 1 : -1); setIndex(i); }} aria-label={c.pages[Math.max(0, ORDER.indexOf(b.visual))]} aria-current={i === safeIndex ? "step" : undefined}><span /></button>)}</div><button type="button" className="folio-autoplay" onClick={() => setAutoPlaying((value) => !value)} aria-pressed={autoPlaying}>{autoPlaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{autoPlaying ? t("story.pauseAuto") : t("story.resumeAuto")}</button></div>
        <button type="button" onClick={() => change(1)} disabled={atEnd}><span>{c.next}</span><ArrowRight size={18} aria-hidden="true" /></button>
      </nav>
      <p className="sr-only" aria-live="polite">{safeIndex + 1} / {beats.length}: {c.pages[n]}</p>
    </>}
  </main>;
}

function HeldVerse({ verse }: { verse: Verse | undefined }): JSX.Element {
  const c = useManuscript();
  if (!verse) return <p role="status">{c.missing}</p>;
  return <div className="held-verse">
    <div className="folio-ornament" aria-hidden="true">✺</div>
    <p lang="sa" className="held-sanskrit">{verse.devanagari.replace(/\s+([।॥|]+)/g, "\u00a0$1")}</p>
    {verse.transliteration && <p className="held-transliteration" lang="sa-Latn">{verse.transliteration}</p>}
    <div className="verse-divider" aria-hidden="true" />
    <p className="held-translation" lang="en">{verse.translation}</p>
    <p className="folio-source">{c.englishSource} · {verse.ref}</p>
  </div>;
}
