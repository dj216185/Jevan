import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { CheckCircle } from "@phosphor-icons/react";
import type { OnboardingCard } from "@jevan/shared";
import { useT } from "../../i18n/index.js";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion.js";

interface Props {
  card: OnboardingCard;
  step: number;
  total: number;
  showPayoff: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onSkip: () => void;
  onContinue: () => void;
  onEscape?: () => void;
  children: ReactNode;
}

export function CardShell({ card, step, total, showPayoff, canGoBack, onBack, onSkip, onContinue, onEscape, children }: Props): JSX.Element {
  const t = useT();
  const reduced = usePrefersReducedMotion();

  return (
    <div className="warm-panel flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-[44rem] items-center gap-4 px-5 pb-3 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-7 sm:pt-8">
        <span className="shrink-0 text-sm tabular-nums text-[rgb(var(--ink-faint))]">{step} / {total}</span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[rgb(var(--ink)/0.1)]" aria-hidden="true">
          <div className="h-full rounded-full bg-[rgb(var(--accent))] transition-[width] duration-300" style={{ width: `${(step / total) * 100}%` }} />
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-7 sm:py-12">
        <motion.div
          key={card.field}
          initial={reduced ? false : { opacity: 0, transform: "translateX(12px)" }}
          animate={reduced ? {} : { opacity: 1, transform: "translateX(0px)" }}
          transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
          className={`w-full max-w-[40rem] border-l-2 py-2 pl-5 sm:pl-8 ${card.tender === true ? "border-[rgb(var(--accent)/0.45)]" : "border-[rgb(var(--accent)/0.7)]"}`}
        >
          <h2 className="max-w-[18ch] text-balance font-serif text-[clamp(1.85rem,6vw,2.8rem)] leading-[1.1] tracking-[-0.025em] text-[rgb(var(--ink))]">{card.question}</h2>
          <p className="mt-3 max-w-[36rem] text-pretty text-[0.95rem] text-[rgb(var(--ink-muted))]">{card.subtitle}</p>

          <div className="mt-7">{children}</div>

          <div className="mt-4 min-h-[1.5rem]">
            {showPayoff ? (
              <motion.p initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} className="flex items-start gap-2 text-sm text-[rgb(var(--accent-deep))]">
                <CheckCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                {card.payoff}
              </motion.p>
            ) : null}
          </div>

          <div className="mt-8 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap sm:gap-3">
            <button type="button" className="btn-primary col-span-2 sm:col-span-1" onClick={onContinue}>{step === total ? t("onboarding.done") : t("onboarding.continue")}</button>
            <button type="button" onClick={onSkip} className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]">{t("onboarding.skipThis")}</button>
            {canGoBack ? <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm text-[rgb(var(--ink-faint))] hover:text-[rgb(var(--ink))]">{t("onboarding.back")}</button> : null}
            {onEscape !== undefined ? <button type="button" onClick={onEscape} className="col-span-2 inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm text-[rgb(var(--ink-faint))] underline underline-offset-4 hover:text-[rgb(var(--ink))] sm:ml-auto">{t("onboarding.startReadingEscape")}</button> : null}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
