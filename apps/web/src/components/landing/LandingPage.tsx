import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, Pause, Play } from "@phosphor-icons/react";
import { useT } from "../../i18n/index.js";
import { useManuscript } from "../../i18n/manuscript.js";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion.js";
import { useJevan } from "../../lib/store.js";
import { navigateTo } from "../../lib/navigate.js";
import { LanguagePicker } from "../LanguagePicker.js";
import { prepareStory } from "../../lib/storyResource.js";
import { enterManuscript } from "../../lib/manuscriptTransition.js";
import { startBackgroundScore } from "../../lib/backgroundScore.js";
import { HeroSequence } from "./HeroSequence.js";

export function LandingPage(): JSX.Element {
  const t = useT();
  const c = useManuscript();
  const reduced = usePrefersReducedMotion();
  const startJourney = useJevan((s) => s.startJourney);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { void prepareStory().catch(() => { /* The story has retry and escape controls. */ }); }, []);
  const enter = (): void => { startJourney(); navigateTo("/"); window.scrollTo(0, 0); };
  const begin = (): void => {
    if (leaving) return;
    void startBackgroundScore();
    setLeaving(true);
    window.scrollTo(0, 0);
    // Usually already warm from mount. A slow network never holds the scene
    // indefinitely; the book's own loading/retry screen takes over.
    void Promise.race([prepareStory().catch(() => null), new Promise(resolve => window.setTimeout(resolve, 1200))])
      .then(() => enterManuscript(enter, reduced));
  };

  return <div className="cinematic-landing" data-paused={paused || reduced}>
    <header className="cinema-header">
      <a href="/home" className="jevan-wordmark" aria-label={`${t("brand.name")} home`}>{t("brand.name")}<span aria-hidden="true">.</span></a>
      <nav aria-label={t("landing.navigation")}><LanguagePicker compact /><a className="cinema-account" href="/account">{t("landing.ctaAccount")}</a></nav>
    </header>
    <main>
      <section className="cinema-stage">
        <HeroSequence paused={paused} reduced={reduced} />
        <div className="cinema-shade" aria-hidden="true" />
        <div className="cinema-frame" aria-hidden="true" />
        <div className="cinema-copy">
          <p className="manuscript-eyebrow"><span aria-hidden="true" />{c.eyebrow}</p>
          <h1>{c.title}</h1>
          <p className="cinema-intro">{c.intro}</p>
          <button className="cinema-begin" type="button" disabled={leaving} onClick={begin}>{leaving ? c.loading : c.begin}<ArrowRight size={21} aria-hidden="true" /></button>
          <p className="cinema-note">{c.note}</p>
        </div>
        <div className="cinema-bottom"><span>{c.chapter}</span><a href="#the-manuscript" aria-label={c.discover}><ArrowDown size={20} aria-hidden="true" /></a>{!reduced && <button type="button" onClick={() => setPaused(!paused)} aria-pressed={paused} aria-label={paused ? c.play : c.pause}>{paused ? <Play size={15} /> : <Pause size={15} />}<span>{paused ? c.play : c.pause}</span></button>}</div>
      </section>
      <section id="the-manuscript" className="manuscript-introduction">
        <div className="intro-heading"><p className="manuscript-eyebrow">01 / {c.folio}</p><h2>{c.bridge}</h2><p>{c.bridgeBody}</p><a href="/art/ARTWORK.md" className="archive-credit">{c.archive} ↗</a></div>
        <div className="sample-folio"><span className="folio-running">श्रीमद्भगवद्गीता <span>२.४७</span></span><div className="folio-ornament" aria-hidden="true">✺</div><p lang="sa" className="sample-sanskrit">{t("landing.verseSanskrit")}</p><p className="sample-translation">{t("landing.verseTranslation")}</p><span className="folio-source">{t("landing.verseRef")}</span></div>
      </section>
      <section className="cinema-invitation"><p className="manuscript-eyebrow">{c.source}</p><h2>{c.invitation}</h2><button type="button" className="cinema-begin" onClick={begin} disabled={leaving}>{c.begin}<ArrowRight size={21} aria-hidden="true" /></button></section>
    </main>
    <footer className="cinema-footer"><span className="jevan-wordmark">{t("brand.name")}.</span><p>{t("landing.footer")}</p></footer>
  </div>;
}
