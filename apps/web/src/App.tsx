import { lazy, Suspense, useEffect, useState } from "react";
import { useJevan } from "./lib/store.js";
import { navigateTo } from "./lib/navigate.js";
import { useHotkeys } from "./hooks/useHotkeys.js";
import { useTheme } from "./hooks/useTheme.js";
import { AccountPage } from "./components/AccountPage.js";
import { AdvicePage } from "./components/AdvicePage.js";
// The landing page is code-split so the conversation stays focused and light.
const LandingPage = lazy(() =>
  import("./components/landing/LandingPage.js").then((m) => ({ default: m.LandingPage })),
);
import { ChapterNav } from "./components/ChapterNav.js";
import { ChatStream } from "./components/ChatStream.js";
import { CommandPalette } from "./components/CommandPalette.js";
import { Composer } from "./components/Composer.js";
import { DebugPanel } from "./components/DebugPanel.js";
import { EmptyState } from "./components/EmptyState.js";
import { ErrorNotice } from "./components/ErrorNotice.js";
import { FollowUpChips } from "./components/FollowUpChips.js";
import { Header } from "./components/Header.js";
import { MemoryPanel } from "./components/MemoryPanel.js";
import { Onboarding } from "./components/Onboarding.js";
import { OpeningStory } from "./components/OpeningStory.js";
import { SharedConversationView } from "./components/SharedConversationView.js";
import { VerseRail } from "./components/VerseRail.js";
import { RathWheel } from "./components/RathWheel.js";
import { LanguageModal } from "./components/LanguageModal.js";
import { hasChosenLanguage } from "./lib/lang.js";

/**
 * Three routes, still no router dependency. "/s/<id>" is a shared
 * conversation; "/advice" is the standalone advice page; anything else is the
 * live chat. The advice page is a full separate document, so opening it from
 * the chat (in a new tab) keeps the conversation alive underneath.
 */
function useRoute(): { shareId: string | null; advice: boolean; account: boolean; landing: boolean } {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = (): void => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const match = /^\/s\/([A-Za-z0-9_-]{6,32})$/.exec(path);
  return {
    shareId: match?.[1] ?? null,
    advice: path === "/advice",
    account: path === "/account",
    landing: path === "/home",
  };
}

export function App(): JSX.Element {
  const messages = useJevan((s) => s.messages);
  const loadHealth = useJevan((s) => s.loadHealth);
  const storyOpen = useJevan((s) => s.storyOpen);
  const onboardingOpen = useJevan((s) => s.onboardingOpen);
  const landingOpen = useJevan((s) => s.landingOpen);
  const { shareId, advice, account, landing } = useRoute();
  const [showLanguageModal, setShowLanguageModal] = useState(() => !hasChosenLanguage());
  useHotkeys();
  useTheme();

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  // Someone arriving on a share link followed it to read one specific thing.
  // Intercepting that with a landing page, a six-beat intro and eight questions
  // would be the most annoying possible first impression, so the first-run
  // journey is skipped entirely for them.
  const firstRunAllowed = shareId === null;

  // THE FIRST-RUN JOURNEY, in one place. A genuine first-time visitor is sent
  // to the marketing landing page first; "Begin reading" there hands off to
  // the opening story; the story's invite beat hands off to the eight
  // questions; and only then does the reader reach the chat. Everything is
  // driven by store state (navigateTo keeps the store alive), so a reload at
  // any point resumes the journey where it was instead of restarting it.
  useEffect(() => {
    if (!firstRunAllowed || !landingOpen || landing || account) return;
    navigateTo("/home");
  }, [firstRunAllowed, landingOpen, landing, account]);

  const renderView = (): JSX.Element => {
    // The standalone marketing landing page — its own chrome, no chat overlays.
    // During the first-run journey the store holds landingOpen, so the landing
    // page renders on ANY path — no flash of chat, no redirect loop.
    if (landing || (firstRunAllowed && landingOpen && !account && !advice)) {
      return (
        <Suspense fallback={<div className="min-h-dvh bg-[rgb(var(--surface))]" />}>
          <LandingPage />
        </Suspense>
      );
    }

    // The standalone account page renders its own chrome, exactly like /advice.
    if (account) return <AccountPage />;

    // The standalone advice page. It renders its own chrome and never shows the
    // chat overlays (or the first-run story/onboarding) — those belong to the
    // conversation surface.
    if (advice) return <AdvicePage />;

    // Onboarding wins over the opening story: a fresh sign-up routes straight
    // into the questions, and the story can still show afterwards.
    if (firstRunAllowed && onboardingOpen) return <Onboarding />;
    if (firstRunAllowed && storyOpen) return <OpeningStory />;

    return (
      <div className="chat-shell flex h-dvh flex-col">
        <RathWheel />
        <a
          href="#main-content"
          className="sr-only-live focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-[rgb(var(--surface-raised))] focus:px-3 focus:py-2"
        >
          Skip to the conversation
        </a>

        <Header />

        {shareId !== null ? (
          <SharedConversationView id={shareId} />
        ) : (
          // A CSS grid that collapses at lg, rather than JS breakpoints — the rail
          // simply stops existing on narrow screens and ChatStream renders the
          // cards inline instead.
          <div className="chat-layout grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="chat-main flex min-h-0 flex-col">
              {messages.length === 0 ? <EmptyState /> : <ChatStream />}
              <FollowUpChips />
              <ErrorNotice />
              <Composer />
            </div>
            <div className="verse-rail-shell hidden min-h-0 border-l border-[rgb(var(--rule))] lg:block">
              <VerseRail />
            </div>
          </div>
        )}

        <ChapterNav />
        <CommandPalette />
        <MemoryPanel />
        <DebugPanel />
      </div>
    );
  };

  return (
    <>
      {renderView()}
      {showLanguageModal && <LanguageModal onClose={() => setShowLanguageModal(false)} />}
    </>
  );
}
