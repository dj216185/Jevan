import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, BookOpenText, ChatsCircle, Quotes, Sparkle, Waveform } from "@phosphor-icons/react";
import { useT } from "../../i18n/index.js";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion.js";
import { useJevan } from "../../lib/store.js";
import { navigateTo } from "../../lib/navigate.js";
import { LivingScriptureField } from "./LivingScriptureField.js";

function Reveal({ children }: { children: React.ReactNode; delay?: number; reduced: boolean }): JSX.Element {
  return <div>{children}</div>;
}

export function LandingPage(): JSX.Element {
  const t = useT();
  const reduced = usePrefersReducedMotion();
  const startJourney = useJevan((s) => s.startJourney);
  const depthRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const [depthOpen, setDepthOpen] = useState(false);

  const begin = (): void => {
    startJourney();
    navigateTo("/");
  };

  const moveDepth = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (reduced || event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    depthRef.current?.style.setProperty("--tilt-x", `${(-y * 5).toFixed(2)}deg`);
    depthRef.current?.style.setProperty("--tilt-y", `${(x * 7).toFixed(2)}deg`);
    depthRef.current?.style.setProperty("--light-x", `${((x + 0.5) * 100).toFixed(1)}%`);
    depthRef.current?.style.setProperty("--light-y", `${((y + 0.5) * 100).toFixed(1)}%`);
    if (fieldRef.current) fieldRef.current.style.transform = `translate3d(${(x * 8).toFixed(1)}px, ${(y * 6).toFixed(1)}px, 0)`;
  };

  const resetDepth = (): void => {
    depthRef.current?.style.setProperty("--tilt-x", "0deg");
    depthRef.current?.style.setProperty("--tilt-y", "0deg");
    if (fieldRef.current) fieldRef.current.style.transform = "translate3d(0, 0, 0)";
    setDepthOpen(false);
  };

  const features = [
    { icon: BookOpenText, title: t("landing.feat1Title"), body: t("landing.feat1Body") },
    { icon: Sparkle, title: t("landing.feat2Title"), body: t("landing.feat2Body") },
    { icon: Waveform, title: t("landing.feat3Title"), body: t("landing.feat3Body") },
    { icon: ChatsCircle, title: t("landing.feat4Title"), body: t("landing.feat4Body") },
  ];

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[rgb(var(--surface))] text-[rgb(var(--ink))]">
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-16 max-w-[76rem] items-center justify-between px-5 sm:px-8">
          <a href="/home" className="font-serif text-xl tracking-[-0.02em]">Jevan</a>
          <nav className="flex items-center gap-1" aria-label={t("landing.navigation")}>
            <a href="#how-it-works" className="hidden min-h-11 items-center px-3 text-sm text-[rgb(var(--ink-muted))] transition-colors hover:text-[rgb(var(--ink))] sm:inline-flex">
              {t("landing.howItWorks")}
            </a>
            <a href="/account" className="btn-quiet">{t("landing.ctaAccount")}</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="living-scripture-hero relative mx-auto grid min-h-[min(860px,100dvh)] max-w-[76rem] items-center gap-8 px-5 pb-14 pt-20 sm:gap-12 sm:px-8 sm:pb-16 sm:pt-28 lg:grid-cols-[0.95fr_1.05fr] lg:gap-14 lg:pt-24">
          <LivingScriptureField ref={fieldRef} active={depthOpen} />
          <div className="relative z-10 max-w-[37rem]">
            <motion.h1
              initial={reduced ? false : { opacity: 0, transform: "translateY(18px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{ duration: 0.48, ease: [0.23, 1, 0.32, 1] }}
              className="max-w-[13ch] break-normal font-serif text-[2.7rem] leading-[0.98] tracking-[-0.035em] [overflow-wrap:normal] sm:text-[clamp(3rem,6.2vw,5.5rem)]"
            >
              {t("landing.heroTitle")}
            </motion.h1>
            <motion.p
              initial={reduced ? false : { opacity: 0, transform: "translateY(14px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{ duration: 0.44, delay: 0.08, ease: [0.23, 1, 0.32, 1] }}
              className="mt-5 max-w-[34rem] text-pretty text-base leading-relaxed text-[rgb(var(--ink-muted))] sm:mt-7 sm:text-lg"
            >
              <span className="sm:hidden">{t("landing.heroSubMobile")}</span>
              <span className="hidden sm:inline">{t("landing.heroSub")}</span>
            </motion.p>
            <motion.div
              initial={reduced ? false : { opacity: 0, transform: "translateY(12px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              transition={{ duration: 0.4, delay: 0.16, ease: [0.23, 1, 0.32, 1] }}
              className="mt-6 grid grid-cols-[1.08fr_.92fr] gap-2 sm:mt-8 sm:flex sm:gap-3"
            >
              <button type="button" onClick={begin} className="btn-primary group px-6">
                {t("landing.ctaStart")}
                <ArrowRight aria-hidden="true" size={18} className="landing-cta-arrow" />
              </button>
              <a href="#how-it-works" className="btn-quiet justify-center px-5">{t("landing.seeExample")}</a>
            </motion.div>
            <p className="mt-4 hidden text-sm leading-relaxed text-[rgb(var(--ink-faint))] sm:block">{t("landing.noAccount")}</p>
          </div>

          <motion.div
            initial={reduced ? false : { opacity: 0, transform: "translateY(22px) rotate(0.7deg)" }}
            animate={{ opacity: 1, transform: "translateY(0px) rotate(0deg)" }}
            transition={{ duration: 0.58, delay: 0.12, ease: [0.23, 1, 0.32, 1] }}
            className="relative z-10 lg:translate-y-6"
            aria-label={t("landing.previewLabel")}
          >
            <div className="absolute -inset-10 -z-10 rounded-full bg-[rgb(var(--wash-deep)/0.7)] blur-3xl" aria-hidden="true" />
            <div
              className="depth-scene"
              onPointerEnter={(event) => { if (event.pointerType !== "touch") setDepthOpen(true); }}
              onPointerMove={moveDepth}
              onPointerLeave={(event) => { if (event.pointerType !== "touch") resetDepth(); }}
              onFocus={() => setDepthOpen(true)}
              onBlur={() => setDepthOpen(false)}
            >
              <div
                ref={depthRef}
                className="depth-stack"
                data-open={depthOpen ? "true" : "false"}
                onPointerDown={(event) => {
                  if (event.pointerType !== "touch" || (event.target as HTMLElement).closest("button, a") !== null) return;
                  setDepthOpen((value) => !value);
                }}
              >
                <div className="scripture-seal" aria-hidden="true"><span>२.४७</span></div>
                <div className="depth-plane depth-plane-question" aria-hidden="true">
                  <span>{t("landing.layerQuestion")}</span>
                  <p>{t("landing.demoQuestion")}</p>
                </div>
                <div className="depth-plane depth-plane-verse" aria-hidden="true">
                  <span>{t("landing.layerVerse")}</span>
                  <p lang="sa">{t("landing.verseSanskrit")}</p>
                </div>
                <div className="depth-front overflow-hidden rounded-[1.5rem] bg-[rgb(var(--surface-raised)/0.98)] shadow-lift">
              <div className="flex items-center justify-between border-b border-[rgb(var(--rule))] px-4 py-2.5 sm:px-5 sm:py-3">
                <span className="font-serif text-lg">Jevan</span>
                <span className="flex items-center gap-1.5 text-xs text-[rgb(var(--ink-faint))]"><span className="h-1.5 w-1.5 rounded-full bg-[rgb(var(--accent))]" />{t("landing.grounded")}</span>
              </div>
              <div className="space-y-4 p-4 sm:space-y-6 sm:p-7">
                <div className="demo-question ml-auto max-w-[82%] rounded-2xl rounded-br-sm bg-[rgb(var(--surface-user))] px-3.5 py-2.5 text-[0.82rem] leading-relaxed sm:max-w-[80%] sm:px-4 sm:py-3 sm:text-sm">{t("landing.demoQuestion")}</div>
                <div className="demo-answer max-w-[34rem]">
                  <p className="font-serif text-[1.05rem] leading-[1.55] sm:text-[1.3rem] sm:leading-[1.75]">
                    <span className="sm:hidden">{t("landing.demoAnswerMobile")}</span>
                    <span className="hidden sm:inline">{t("landing.demoAnswer")}</span>
                  </p>
                  <button type="button" onClick={begin} className="citation-chip mt-2 sm:mt-3">2.47</button>
                </div>
                <div className="demo-verse border-l-2 border-[rgb(var(--accent)/0.55)] pl-4 sm:pl-5">
                  <p lang="sa" className="font-serif text-[0.95rem] leading-[1.8] sm:text-lg">{t("landing.verseSanskrit")}</p>
                  <p className="mt-0.5 font-serif text-[0.8rem] leading-relaxed text-[rgb(var(--ink-muted))] sm:mt-1 sm:text-base">{t("landing.verseTranslation")}</p>
                  <p className="mt-1.5 text-[0.7rem] tabular-nums text-[rgb(var(--accent-deep))] sm:mt-2 sm:text-xs">{t("landing.verseRef")}</p>
                </div>
              </div>
              <div className="hidden items-center gap-3 border-t border-[rgb(var(--rule))] px-5 py-4 text-sm text-[rgb(var(--ink-faint))] sm:flex">
                <span className="flex-1">{t("composer.placeholder")}</span>
                <ArrowRight aria-hidden="true" size={18} />
              </div>
                </div>
              </div>
            </div>
            <p className="mt-5 text-center text-xs text-[rgb(var(--ink-faint))]">{t("landing.depthHint")}</p>
          </motion.div>
        </section>

        <section id="how-it-works" className="scroll-mt-10 border-y border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken)/0.65)]">
          <div className="mx-auto grid max-w-[76rem] gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[0.72fr_1.28fr] lg:items-start lg:py-28">
            <Reveal reduced={reduced}>
              <Quotes size={30} weight="thin" className="text-[rgb(var(--accent-deep))]" aria-hidden="true" />
              <h2 className="mt-5 max-w-[10ch] text-balance font-serif text-[clamp(2.2rem,4.5vw,4.3rem)] leading-[1.02] tracking-[-0.035em]">{t("landing.proofTitle")}</h2>
            </Reveal>
            <Reveal reduced={reduced} delay={0.06}>
              <p lang="sa" className="max-w-[32rem] font-serif text-[clamp(1.35rem,2.5vw,2.1rem)] leading-[2]">{t("landing.verseSanskrit")}</p>
              <p className="mt-5 max-w-[38rem] font-serif text-xl leading-relaxed text-[rgb(var(--ink-muted))] sm:text-2xl">{t("landing.verseTranslation")}</p>
              <div className="mt-8 flex items-center gap-4">
                <span className="text-sm tabular-nums text-[rgb(var(--accent-deep))]">{t("landing.verseRef")}</span>
                <span className="h-px flex-1 bg-[rgb(var(--rule-strong))]" />
              </div>
            </Reveal>
          </div>
        </section>

        <section className="mx-auto max-w-[76rem] px-5 py-20 sm:px-8 lg:py-28">
          <Reveal reduced={reduced}>
            <h2 className="max-w-[13ch] text-balance font-serif text-[clamp(2.2rem,4vw,3.8rem)] leading-[1.04] tracking-[-0.035em]">{t("landing.featuresTitle")}</h2>
          </Reveal>
          <div className="mt-12 grid border-y border-[rgb(var(--rule))] md:grid-cols-2">
            {features.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <Reveal key={feature.title} reduced={reduced} delay={reduced ? 0 : (index % 2) * 0.05}>
                  <article className={`min-h-full py-8 md:p-9 ${index % 2 === 0 ? "md:border-r md:border-[rgb(var(--rule))]" : ""} ${index > 1 ? "border-t border-[rgb(var(--rule))]" : index === 1 ? "border-t border-[rgb(var(--rule))] md:border-t-0" : ""}`}>
                    <Icon size={27} className="text-[rgb(var(--accent-deep))]" aria-hidden="true" />
                    <h3 className="mt-8 font-serif text-2xl tracking-[-0.02em]">{feature.title}</h3>
                    <p className="mt-3 max-w-[31rem] text-base leading-relaxed text-[rgb(var(--ink-muted))]">{feature.body}</p>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </section>

        <section className="px-5 pb-20 sm:px-8 lg:pb-28">
          <Reveal reduced={reduced}>
            <div className="mx-auto max-w-[70rem] overflow-hidden rounded-[1.5rem] bg-[rgb(var(--ink))] px-6 py-14 text-[rgb(var(--surface))] sm:px-12 sm:py-16 lg:flex lg:items-end lg:justify-between lg:gap-12">
              <div>
                <h2 className="max-w-[13ch] text-balance font-serif text-[clamp(2.2rem,5vw,4.5rem)] leading-[1] tracking-[-0.035em]">{t("landing.ctaTitle")}</h2>
                <p className="mt-5 max-w-[31rem] text-base leading-relaxed text-[rgb(var(--surface)/0.7)]">{t("landing.ctaBody")}</p>
              </div>
              <button type="button" onClick={begin} className="mt-8 inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-[rgb(var(--accent))] px-6 font-medium text-[#241c14] transition-transform active:translate-y-px lg:mt-0">
                {t("landing.ctaStart")}<ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-[rgb(var(--rule))] px-5 py-8 text-center text-sm text-[rgb(var(--ink-faint))]">{t("landing.footer")}</footer>
    </div>
  );
}
