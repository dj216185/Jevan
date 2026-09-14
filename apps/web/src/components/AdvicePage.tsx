import { useEffect, useMemo, useRef, useState } from "react";
import { profileHasContent } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { useTheme } from "../hooks/useTheme.js";
import { VerseCard } from "./VerseCard.js";
import { SpeechButton } from "./SpeechButton.js";
import { LanguagePicker } from "./LanguagePicker.js";

/**
 * /advice — a full page, not a slide-over.
 *
 * The Advice section lives at its own route so a reader can open it in a new
 * tab and keep their conversation underneath. It opens with a conversational,
 * first-person greeting that uses the reader's name and what they told Jeewan,
 * then asks what they want advice about.
 *
 * The background is a warm "dawn" wash — layered gradients in the app's own
 * palette (cream + marigold by day, a lifted warm dusk in dark mode), so it
 * reads as light and positive without depending on any external image asset.
 */

/** Pick the right greeting for the time of day, in Jeewan's voice. */
function greeting(name: string, localized: string): string {
  if (localized.length > 0) return localized;
  const hour = new Date().getHours();
  const time = hour < 5 ? "Up at this hour?" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : hour < 22 ? "Good evening" : "Still up, then";
  const who = name.trim() !== "" ? name.trim() : "friend";
  const openers = [
    `${time}, ${who}.`,
    `${time}, ${who} —`,
    `${time}, ${who}. I'm glad you're here.`,
  ];
  return openers[Math.floor(Math.random() * openers.length)] ?? `${time}, ${who}.`;
}

/** A gentle, warm line that varies per visit. */
function warmLine(localized: string): string {
  if (localized.length > 0) return localized;
  const lines = [
    "Sit down a moment. The Gita has something for where you are right now.",
    "Whatever brought you here today, you don't have to arrive with it fully unpacked.",
    "Let's find what the text has to say about the thing you're actually carrying.",
    "No question is too small. Share only what you are comfortable sending for an answer.",
  ];
  return lines[Math.floor(Math.random() * lines.length)] ?? lines[0] ?? "";
}

export function AdvicePage(): JSX.Element {
  const t = useT();
  const profile = useJevan((s) => s.profile);
  const advice = useJevan((s) => s.advice);
  const requestAdvice = useJevan((s) => s.requestAdvice);
  const openOnboarding = useJevan((s) => s.openOnboarding);

  const [focus, setFocus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { theme } = useTheme();

  // Stable per-visit greeting (don't reshuffle on every keystroke).
  const hello = useMemo(
    () => greeting(profile.name, t("advice.personalGreeting", { name: profile.name.trim() !== "" ? profile.name.trim() : t("advice.friend") })),
    [profile.name, t],
  );
  const line = useMemo(() => warmLine(t("advice.warmLine")), [t]);
  const hasProfile = profileHasContent(profile);
  const result = advice.result;

  useEffect(() => {
    if (hasProfile) inputRef.current?.focus();
  }, [hasProfile]);

  const ask = (): void => {
    if (advice.loading) return;
    void requestAdvice(focus.trim() !== "" ? focus.trim() : undefined);
  };

  return (
    <div className="min-h-dvh">
      {/* Dawn wash: light in both themes, slightly stronger behind the hero.
          The surface gradient uses the app's own tokens so dark mode is a warm
          dusk, never a black page. */}
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[linear-gradient(180deg,rgb(var(--wash-warm)/0.85)_0%,rgb(var(--surface))_46%,rgb(var(--surface))_100%)]" />

      {/* Soft rising-sun disc behind the greeting. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-1/2 top-[-14rem] -z-10 h-[30rem] w-[30rem] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgb(var(--accent)/0.28)_0%,rgb(var(--accent-soft))_38%,transparent_70%)]"
      />

      {/* Warm light streaks from the top corners — "sun through leaves". */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 opacity-60 [background-image:linear-gradient(115deg,transparent_38%,rgb(var(--wash-deep)/0.22)_44%,transparent_52%),linear-gradient(65deg,transparent_42%,rgb(var(--wash-deep)/0.16)_50%,transparent_58%)]"
      />

      <div className="mx-auto flex min-h-dvh w-full max-w-[46rem] flex-col px-5 py-10 sm:px-8">
        <header className="flex min-h-16 items-center justify-between">
          <a href="/" className="inline-flex min-h-11 items-center font-serif text-[1.2rem] text-[rgb(var(--ink))] hover:text-[rgb(var(--accent-deep))]">
            {t("brand.name")}
          </a>
          <div className="flex items-center gap-2">
            <LanguagePicker compact />
            <a
              href="/"
              className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
            >
              {t("advice.back")}
            </a>
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-8 sm:py-12">
          {/* ── Conversational greeting ── */}
          <h1 className="font-serif text-[clamp(1.9rem,5vw,2.9rem)] leading-[1.12] tracking-[-0.02em] text-[rgb(var(--ink))]">
            {hello}
          </h1>
          <p className="mt-5 max-w-[38rem] text-pretty text-[1.05rem] leading-relaxed text-[rgb(var(--ink-muted))]">
            {line}
          </p>

          {!hasProfile ? (
            <div className="mt-10 rounded-2xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised)/0.85)] p-6 shadow-card backdrop-blur-sm">
              <p className="text-[rgb(var(--ink))]">
                {t("advice.needProfile")}
              </p>
              <button
                type="button"
                onClick={openOnboarding}
                className="btn-primary mt-5"
              >
                {t("advice.answerQuestions")}
              </button>
            </div>
          ) : (
            <>
              {/* ── Focus input ── */}
              <label htmlFor="advice-focus" className="mt-10 text-[0.95rem] text-[rgb(var(--ink))]">
                {t("advice.whatAbout")}
              </label>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="advice-focus"
                  ref={inputRef}
                  value={focus}
                  onChange={(e) => setFocus(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") ask();
                  }}
                  placeholder={t("advice.placeholder")}
                  className="min-w-0 flex-1 rounded-xl border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-raised))] px-4 py-3 text-[1rem] text-[rgb(var(--ink))] shadow-card outline-none placeholder:text-[rgb(var(--ink-faint))] focus:border-[rgb(var(--accent))]"
                />
                <button
                  type="button"
                  onClick={ask}
                  disabled={advice.loading}
                  className="btn-primary w-full px-5 sm:w-auto"
                >
                  {advice.loading ? t("advice.reading") : t("advice.askBtn")}
                </button>
              </div>
              <p className="mt-2 text-xs text-[rgb(var(--ink-faint))]">
                {t("advice.focusHint")}
              </p>

              {/* ── Error ── */}
              {advice.error !== null ? (
                <div className="mt-8 rounded-xl border border-[rgb(var(--danger))] bg-[rgb(var(--surface-raised))] p-5 text-[rgb(var(--ink))]">
                  <p>{advice.error}</p>
                  <button
                    type="button"
                    onClick={ask}
                    className="mt-3 rounded text-[rgb(var(--accent-deep))] underline underline-offset-4"
                  >
                    {t("advice.tryAgain")}
                  </button>
                </div>
              ) : null}

              {/* ── Loading skeleton ── */}
              {advice.loading ? (
                <div className="mt-10 flex flex-col gap-4" aria-hidden="true">
                  <div className="h-4 w-3/4 rounded bg-[rgb(var(--ink)/0.08)]" />
                  <div className="h-4 w-full rounded bg-[rgb(var(--ink)/0.08)]" />
                  <div className="h-4 w-5/6 rounded bg-[rgb(var(--ink)/0.08)]" />
                  <div className="h-4 w-2/3 rounded bg-[rgb(var(--ink)/0.08)]" />
                </div>
              ) : result !== null ? (
                /* ── The advice ── */
                <section className="mt-10 flex flex-col gap-6">
                  {result.weak ? (
                    <p className="rounded-lg border border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken))] px-4 py-2.5 text-sm text-[rgb(var(--ink-muted))]">
                      {t("advice.weak")}
                    </p>
                  ) : null}

                  <div className="rounded-2xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised)/0.9)] p-6 shadow-card backdrop-blur-sm sm:p-8">
                    <div className="prose-jevan whitespace-pre-wrap text-[1.05rem] leading-relaxed">
                      {result.advice}
                    </div>
                    <div className="mt-5 border-t border-[rgb(var(--rule))] pt-4">
                      <SpeechButton text={result.advice} />
                    </div>
                  </div>

                  {result.verses.length > 0 ? (
                    <div>
                      <h2 className="mb-3 font-serif text-lg text-[rgb(var(--ink-muted))]">
                        {t("advice.versesDrewOn")}
                      </h2>
                      <div className="flex flex-col gap-4">
                        {result.verses.map((verse, i) => (
                          <VerseCard key={verse.ref} verse={verse} index={i} />
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[rgb(var(--ink-faint))]">
                      {t("advice.focusedOn", { focus: result.focus })}
                    </span>
                    <button type="button" onClick={ask} className="btn-quiet">
                      {t("advice.askAgain")}
                    </button>
                  </div>
                </section>
              ) : (
                <p className="mt-8 text-sm text-[rgb(var(--ink-faint))]">
                  {t("advice.prompt")}
                </p>
              )}
            </>
          )}
        </main>

        <footer className="border-t border-[rgb(var(--rule))] pt-5 text-center text-xs text-[rgb(var(--ink-faint))]">
          {t("advice.footer", {
            mood: theme === "dark" ? t("advice.moodDark") : t("advice.moodLight"),
          })}
        </footer>
      </div>
    </div>
  );
}
