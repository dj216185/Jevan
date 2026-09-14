import { useEffect, useRef, type ReactNode } from "react";
import { CheckCircle } from "@phosphor-icons/react";
import type { OnboardingCard } from "@jevan/shared";
import { useT } from "../../i18n/index.js";
import { useManuscript } from "../../i18n/manuscript.js";
import { LanguagePicker } from "../LanguagePicker.js";
import { FolioTurn } from "../story/FolioTurn.js";
import { AmbientFlute } from "./AmbientFlute.js";

interface Props {
  card: OnboardingCard; step: number; total: number; showPayoff: boolean; canGoBack: boolean;
  onBack: () => void; onSkip: () => void; onContinue: () => void; onEscape?: () => void; children: ReactNode;
}
export function CardShell({ card, step, total, showPayoff, canGoBack, onBack, onSkip, onContinue, onEscape, children }: Props): JSX.Element {
  const t = useT();
  const c = useManuscript();
  const previousStep = useRef(step);
  const direction = step < previousStep.current ? -1 : 1;
  useEffect(() => { previousStep.current = step; }, [step]);
  return <main className="manuscript-room onboarding-room">
    <header className="manuscript-header"><a href="/home" className="jevan-wordmark">{t("brand.name")}.</a><span className="manuscript-eyebrow">{c.personal}</span><div className="onboarding-sound-language"><AmbientFlute /><LanguagePicker compact /></div></header>
    <section className="open-manuscript onboarding-book">
      <aside className="manuscript-page narrative-page">
        <div className="folio-running"><span>{c.folio}</span><span>✧</span></div>
        <div className="folio-illustration" aria-hidden="true"><img src="/art/gita-manuscript.jpg" alt="" width="1416" height="857" /></div>
        <h2>{c.personal}</h2><p className="folio-body">{c.optional}</p><span className="folio-bottom-ornament" aria-hidden="true">✧</span>
      </aside>
      <div key={card.field} className="manuscript-page question-page">
        <div className="folio-running"><span>{c.personal}</span><span aria-label={t("story.partOf", { n: String(step), total: String(total), headline: card.question })}>{String(step).padStart(2, "0")} / {String(total).padStart(2, "0")}</span></div>
        <h2 id="onboarding-question">{card.question}</h2>
        <p className="question-subtitle">{card.subtitle}</p>
        <div className="mt-6" role="group" aria-labelledby="onboarding-question">{children}</div>
        <div className="question-payoff" aria-live="polite">{showPayoff && <><CheckCircle size={17} aria-hidden="true" /><p>{card.payoff}</p></>}</div>
        <div className="question-actions">
          <button type="button" className="btn-primary" onClick={onContinue}>{step === total ? t("onboarding.done") : t("onboarding.continue")}</button>
          <button type="button" className="btn-quiet" onClick={onSkip}>{t("onboarding.skipThis")}</button>
          {canGoBack && <button type="button" className="btn-quiet" onClick={onBack}>{t("onboarding.back")}</button>}
          {onEscape && <button type="button" className="btn-quiet" onClick={onEscape}>{t("onboarding.startReadingEscape")}</button>}
        </div>
      </div>
      <FolioTurn key={`turn-${card.field}`} direction={direction} />
    </section>
  </main>;
}
