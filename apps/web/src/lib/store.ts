import { create } from "zustand";
import { readJourney, writeJourney } from "./journey.js";
import {
  emptyProfile,
  type AdviceResponse,
  type ChapterSummary,
  type ChatMessage,
  type ChatTurn,
  type HealthResponse,
  type Language,
  type MemoryItemKind,
  type MemoryView,
  type PublicUser,
  type RetrievalStrategy,
  type Stage,
  type StreamEvent,
  type TurnHit,
  type UserProfile,
  type Usage,
  type VerseHit,
  UserProfileSchema,
} from "@jevan/shared";
import {
  clearProfile,
  getUserId,
  hasOnboarded,
  hasSeenStory,
  loadProfile,
  markStorySeen,
  saveProfile,
} from "./profile.js";
import { navigateTo } from "./navigate.js";
import {
  deleteMemory,
  deleteAccountProfile,
  getAdvice,
  getChapters,
  getHealth,
  getMemory,
  getSessionId,
  savePinnedMemory as savePinnedMemoryRequest,
  updateMemorySettings,
} from "./rpc.js";
import { startChatStream, type StreamHandlers } from "./sse.js";
import { readLang, writeLang } from "./lang.js";
import { clearAuthUser, loadAuthUser, saveAuthUser } from "./auth.js";
import { getAccountProfile, logout as apiLogout, updateAccountProfile } from "./rpc.js";

export type StreamPhase = "idle" | "streaming" | "reconnecting" | "error";

export interface InlineError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface DebugSnapshot {
  strategy: RetrievalStrategy | null;
  weak: boolean;
  original: string | null;
  rewritten: string | null;
  /** Per-request truth, taken from the `stage` event's detail field. */
  stageDetails: Partial<Record<Stage, string>>;
  timings: Record<string, number>;
  usage: Usage | null;
  verses: VerseHit[];
  turns: TurnHit[];
}

const emptyDebug = (): DebugSnapshot => ({
  strategy: null,
  weak: false,
  original: null,
  rewritten: null,
  stageDetails: {},
  timings: {},
  usage: null,
  verses: [],
  turns: [],
});

/** The advice panel's slice: one composed answer at a time. */
export interface AdviceState {
  loading: boolean;
  result: AdviceResponse | null;
  error: string | null;
}

const emptyAdvice = (): AdviceState => ({ loading: false, result: null, error: null });

export interface JevanState {
  sessionId: string;
  messages: ChatMessage[];
  phase: StreamPhase;
  currentTurnId: string | null;
  lastEventId: number;
  activeStage: Stage | null;
  error: InlineError | null;
  debug: DebugSnapshot;
  debugOpen: boolean;
  paletteOpen: boolean;
  navOpen: boolean;
  railOpen: boolean;
  linkedRef: string | null;
  litRefs: Set<string>;
  autoscroll: boolean;
  chapters: ChapterSummary[];
  health: HealthResponse | null;

  /** The reader's own context. Browser is the source of truth — see profile.ts. */
  profile: UserProfile;
  memory: MemoryView | null;
  memoryOpen: boolean;
  onboardingOpen: boolean;
  storyOpen: boolean;
  /**
   * True for a first-time visitor: the store should own the journey and land
   * them on the marketing page first. Cleared once the story finishes, so it
   * stays "first visit" for the whole opening sequence even across reloads.
   */
  landingOpen: boolean;

  /**
   * Why the story opened: "first" when it is the first-run welcome (the
   * story's invite beat then hands off into the eight questions), "replay"
   * when the reader asked for it again from the account page (no handoff —
   * the story is the point). Absent when the story never opened.
   */
  entrySource: "first" | "replay" | null;

  /** The conversation language. Browser-held, sent per request — see lang.ts. */
  lang: Language;

  /** The logged-in account, or null when reading anonymously. */
  authUser: PublicUser | null;

  /** The profile saved to the account (server-side), null until loaded or absent. */
  accountProfile: UserProfile | null;

  /** Advice-from-the-Gita panel state. */
  advice: AdviceState;

  send: (text: string, opts?: { fromFollowup?: boolean }) => Promise<void>;
  retry: () => Promise<void>;
  cancel: () => void;
  applyEvent: (event: StreamEvent) => void;
  reset: () => void;
  setLinkedRef: (ref: string | null) => void;
  setAutoscroll: (on: boolean) => void;
  toggleDebug: () => void;
  setPaletteOpen: (v: boolean) => void;
  setNavOpen: (v: boolean) => void;
  setRailOpen: (v: boolean) => void;
  loadChapters: () => Promise<void>;
  loadHealth: () => Promise<void>;
  hydrate: (messages: ChatMessage[]) => void;

  setProfileField: <K extends keyof UserProfile>(key: K, value: UserProfile[K]) => void;
  setProfile: (profile: UserProfile) => void;
  resetProfile: () => void;
  completeOnboarding: (skipped: boolean) => void;
  openOnboarding: () => void;
  setMemoryOpen: (v: boolean) => void;
  setStoryOpen: (v: boolean) => void;
  /** Begin the first-run journey: landing → story → onboarding → chat. */
  startJourney: () => void;
  /** Open the opening story as a deliberate replay (no onboarding handoff). */
  replayStory: () => void;
  loadMemory: () => Promise<void>;
  memoryBusy: boolean;
  memoryError: string | null;
  forgetMemoryItem: (itemId: string) => Promise<void>;
  forgetMemoryKind: (kind: MemoryItemKind) => Promise<void>;
  setMemoryEnabled: (enabled: boolean) => Promise<void>;
  savePinnedMemory: (value: string, itemId?: string) => Promise<void>;
  forgetAll: () => Promise<void>;
  restartOnboarding: () => Promise<void>;
  setLang: (lang: Language) => void;
  setAuthUser: (user: PublicUser | null) => void;
  logout: () => Promise<void>;
  loadAccountProfile: () => Promise<UserProfile | null>;

  /** Advice panel actions. */
  requestAdvice: (focus?: string) => Promise<void>;
}

/**
 * The AbortController lives outside the store on purpose: it is not
 * serialisable, and putting it in state would trigger a re-render of the whole
 * tree on every turn for a value nothing renders.
 */
let controller: AbortController | null = null;

function newMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role,
    content,
    createdAt: Date.now(),
    citations: [],
    verses: [],
    turns: [],
    followups: [],
    strategy: null,
    weak: false,
  };
}

/** Exhaustiveness guard: adding a protocol event becomes a compile error here. */
function assertNever(x: never): never {
  throw new Error(`Unhandled stream event: ${JSON.stringify(x)}`);
}

export const useJevan = create<JevanState>()((set, get) => ({
  sessionId: getSessionId(),
  messages: [],
  phase: "idle",
  currentTurnId: null,
  lastEventId: 0,
  activeStage: null,
  error: null,
  debug: emptyDebug(),
  debugOpen: false,
  paletteOpen: false,
  navOpen: false,
  railOpen: false,
  linkedRef: null,
  litRefs: new Set<string>(),
  autoscroll: true,
  chapters: [],
  health: null,

  profile: loadProfile(),
  memory: null,
  memoryBusy: false,
  memoryError: null,
  memoryOpen: false,
  onboardingOpen: readJourney().stage === "onboarding",
  // Initialised from the durable flag rather than always true: a reader who
  // already watched the story on a prior visit should never see it again
  // unprompted. The App shell decides when onboarding follows it.
  storyOpen: readJourney().stage === "story" || !hasSeenStory(),
  // True only for a genuine first visit — nothing watched, nothing answered.
  // The App shell uses it to own the landing → story → onboarding sequence
  // instead of leaving a first-time reader stranded on the bare chat.
  landingOpen: !hasSeenStory() && !hasOnboarded() && readJourney().stage === "complete",
  entrySource: readJourney().stage === "complete" ? null : "first",

  // Browser-held preference, exactly like the theme. The pre-paint script in
  // index.html already set <html lang>, so there is no flash of English copy.
  lang: readLang(),

  authUser: loadAuthUser(),

  accountProfile: null,

  advice: emptyAdvice(),

  applyEvent: (event) => {
    switch (event.type) {
      case "stage":
        set((s) => ({
          activeStage: event.stage,
          debug:
            event.detail === undefined
              ? s.debug
              : {
                  ...s.debug,
                  stageDetails: { ...s.debug.stageDetails, [event.stage]: event.detail },
                },
        }));
        return;

      case "rewrite":
        // Never rendered in the chat UI — the debug panel is the only surface.
        set((s) => ({
          debug: { ...s.debug, original: event.original, rewritten: event.rewritten },
        }));
        return;

      case "sources":
        // Arrives BEFORE the first delta, which is what lets the rail populate
        // and the cards spring in while the prose is still streaming.
        set((s) => {
          const messages = [...s.messages];
          const last = messages.length - 1;
          const target = messages[last];
          if (target !== undefined && target.role === "assistant") {
            messages[last] = {
              ...target,
              verses: event.verses,
              turns: event.turns,
              strategy: event.strategy,
              weak: event.weak,
            };
          }
          return {
            messages,
            debug: {
              ...s.debug,
              strategy: event.strategy,
              weak: event.weak,
              verses: event.verses,
              turns: event.turns,
            },
          };
        });
        return;

      case "delta":
        set((s) => {
          const messages = [...s.messages];
          const last = messages.length - 1;
          const target = messages[last];
          if (target === undefined || target.role !== "assistant") return {};
          messages[last] = { ...target, content: target.content + event.text };
          return { messages, activeStage: null };
        });
        return;

      case "citation":
        // The server already validated this ref against the retrieved set; a
        // fabricated ref never arrives as an event at all.
        set((s) => {
          const messages = [...s.messages];
          const last = messages.length - 1;
          const target = messages[last];
          if (target === undefined || target.role !== "assistant") return {};
          const already = target.citations.some(
            (cit) => cit.ref === event.ref && cit.charIndex === event.charIndex,
          );
          if (!already) {
            messages[last] = {
              ...target,
              citations: [
                ...target.citations,
                { ref: event.ref, charIndex: event.charIndex, valid: true },
              ],
            };
          }
          const litRefs = new Set(s.litRefs);
          litRefs.add(event.ref);
          return { messages, litRefs };
        });
        return;

      case "followups":
        set((s) => {
          const messages = [...s.messages];
          const last = messages.length - 1;
          const target = messages[last];
          if (target === undefined || target.role !== "assistant") return {};
          messages[last] = { ...target, followups: event.items };
          return { messages };
        });
        return;

      case "done":
        set((s) => ({
          phase: "idle",
          activeStage: null,
          currentTurnId: null,
          debug: { ...s.debug, usage: event.usage, timings: event.timings },
        }));
        return;

      case "error":
        // Keep the partial answer on screen — never blank it.
        set({
          phase: "error",
          activeStage: null,
          error: {
            code: event.code,
            message: event.message,
            recoverable: event.recoverable,
          },
        });
        return;

      default:
        return assertNever(event);
    }
  },

  send: async (text, opts) => {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    const state = get();
    if (state.phase === "streaming") return;

    const history: ChatTurn[] = state.messages
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    const turnId = crypto.randomUUID();
    controller?.abort();
    controller = new AbortController();

    // Optimistic: the reader's words appear before any network call.
    set((s) => ({
      messages: [...s.messages, newMessage("user", trimmed), newMessage("assistant", "")],
      phase: "streaming",
      error: null,
      activeStage: null,
      currentTurnId: turnId,
      lastEventId: 0,
      debug: emptyDebug(),
      autoscroll: true,
    }));

    const handlers: StreamHandlers = {
      onEvent: (event) => get().applyEvent(event),
      onReconnecting: (reconnecting) =>
        set((s) => ({
          phase: reconnecting ? "reconnecting" : s.phase === "reconnecting" ? "streaming" : s.phase,
        })),
      onDone: () => set((s) => (s.phase === "streaming" ? { phase: "idle" } : {})),
      onFatal: (code, message) =>
        set({ phase: "error", error: { code, message, recoverable: true } }),
    };

    try {
      await startChatStream(
        {
          sessionId: state.sessionId,
          message: trimmed,
          turnId,
          history,
          fromFollowup: opts?.fromFollowup ?? false,
          // The reader's own context, shaping this answer; the server holds it
          // only for the life of this one request. See profile.ts.
          profile: state.profile,
          // The conversation language, so the model answers in the toggle's
          // language on every turn.
          language: state.lang,
        },
        handlers,
        controller.signal,
      );
    } catch {
      // startChatStream reports through handlers; an abort resolves quietly.
    }
  },

  retry: async () => {
    const state = get();
    const lastUser = [...state.messages].reverse().find((m) => m.role === "user");
    if (lastUser === undefined) return;

    // Drop the failed assistant turn (and its partial text) but keep the user's
    // message, so retrying does not duplicate the reader's bubble.
    const trimmedMessages: ChatMessage[] = [];
    for (const m of state.messages) {
      if (m.id === lastUser.id) break;
      trimmedMessages.push(m);
    }
    set({ messages: trimmedMessages, error: null, phase: "idle" });
    await get().send(lastUser.content);
  },

  cancel: () => {
    controller?.abort();
    controller = null;
    set({ phase: "idle", activeStage: null, currentTurnId: null });
  },

  reset: () =>
    set({
      messages: [],
      phase: "idle",
      error: null,
      activeStage: null,
      currentTurnId: null,
      debug: emptyDebug(),
      litRefs: new Set<string>(),
      linkedRef: null,
    }),

  setLinkedRef: (ref) => set({ linkedRef: ref }),
  setAutoscroll: (on) => set({ autoscroll: on }),
  toggleDebug: () => set((s) => ({ debugOpen: !s.debugOpen })),
  setPaletteOpen: (v) => set({ paletteOpen: v }),
  setNavOpen: (v) => set({ navOpen: v }),
  setRailOpen: (v) => set({ railOpen: v }),

  loadChapters: async () => {
    if (get().chapters.length > 0) return;
    try {
      const res = await getChapters();
      set({ chapters: res.chapters });
    } catch {
      // ChapterNav renders its own quiet empty state; not worth an error banner.
    }
  },

  loadHealth: async () => {
    try {
      set({ health: await getHealth() });
    } catch {
      set({ health: null });
    }
  },

  hydrate: (messages) =>
    set({
      messages,
      phase: "idle",
      error: null,
      litRefs: new Set(messages.flatMap((m) => m.citations.map((cit) => cit.ref))),
    }),

  setProfileField: (key, value) =>
    set((s) => {
      const profile = { ...s.profile, [key]: value };
      // Persisted on every field, not just on completion: a reader who
      // abandons onboarding halfway (closes the tab on card 3) keeps whatever
      // they already told Jeewan rather than losing it to an unsaved draft.
      saveProfile(profile);
      return { profile };
    }),

  setProfile: (profile) => {
    saveProfile(profile);
    set({ profile });
    // Keep the account copy in step when the reader is signed in, so the data
    // "follows" them rather than living only in this browser.
    const userId = get().authUser?.id;
    if (userId !== undefined) {
      void updateAccountProfile({ ...profile, userId }).catch(() => {
        /* best-effort: the local profile is the source of truth */
      });
    }
  },

  resetProfile: () => {
    // A clean slate for a brand-new account: the onboarding cards must not
    // pre-fill with whatever the anonymous session had collected.
    const profile = emptyProfile(getUserId());
    saveProfile(profile);
    set({ profile });
  },

  completeOnboarding: (skipped) =>
    set((s) => {
      writeJourney({ stage: "complete", page: 0 });
      const profile: UserProfile = { ...s.profile, completedAt: Date.now(), skipped };
      saveProfile(profile);
      // First sign-up always runs onboarding; push the result to the account so
      // it is shown to the user on the account page and follows them elsewhere.
      const userId = s.authUser?.id;
      if (userId !== undefined) {
        void updateAccountProfile({ ...profile, userId }).catch(() => {
          /* best-effort */
        });
      }
      // The first-run journey ends here — the reader is now in the chat. With
      // the story already marked seen, this is what makes the landing page a
      // once-per-browser experience.
      return { profile, onboardingOpen: false, landingOpen: false, entrySource: null };
    }),

  openOnboarding: () => {
    writeJourney({ stage: "onboarding", page: 0 });
    set({ onboardingOpen: true, storyOpen: false, landingOpen: false });
  },
  setMemoryOpen: (v) => set({ memoryOpen: v }),

  setStoryOpen: (v) => {
    // Marked seen the moment the story CLOSES, not when it opens, so a reload
    // mid-story still shows it again rather than counting a story nobody
    // actually watched.
    if (!v) { markStorySeen(); writeJourney({ stage: "complete", page: 0 }); }
    set({ storyOpen: v });
  },

  startJourney: () => {
    writeJourney({ stage: "story", page: 0 });
    // The first-run journey's front door: leave the marketing page and step
    // into the opening story, which hands off into the eight questions. Used
    // by the landing page's "Begin reading" and by a fresh registration from
    // the account page. Clearing landingOpen here is what stops the App shell
    // from redirecting straight back to the landing page.
    set({ storyOpen: true, landingOpen: false, entrySource: "first", onboardingOpen: false });
  },

  replayStory: () => {
    writeJourney({ stage: "story", page: 0 });
    // A deliberate replay from the account page: the story is the destination,
    // so finishing it lands back on the account page rather than onboarding.
    set({ storyOpen: true, landingOpen: false, entrySource: "replay", onboardingOpen: false });
  },

  loadMemory: async () => {
    set({ memoryBusy: true, memoryError: null });
    try {
      const res = await getMemory();
      set({ memory: res.memory, memoryBusy: false });
    } catch (err) {
      set({
        memory: null,
        memoryBusy: false,
        memoryError: err instanceof Error ? err.message : "Memory could not be loaded.",
      });
    }
  },

  forgetMemoryItem: async (itemId) => {
    // Set from the RESPONSE, not by filtering `memory.items` locally: the
    // server just performed the deletion and knows the resulting shape
    // exactly (counts, what else got swept with it), so the UI renders that
    // truth instead of guessing what a client-side patch would look like.
    set({ memoryBusy: true, memoryError: null });
    try {
      const res = await deleteMemory({ itemId });
      set({ memory: res.memory, memoryBusy: false });
    } catch (err) {
      set({ memoryBusy: false, memoryError: err instanceof Error ? err.message : "Memory could not be changed." });
      throw err;
    }
  },

  forgetMemoryKind: async (kind) => {
    set({ memoryBusy: true, memoryError: null });
    try {
      const res = await deleteMemory({ kind });
      set({ memory: res.memory, memoryBusy: false });
    } catch (err) {
      set({ memoryBusy: false, memoryError: err instanceof Error ? err.message : "Memory could not be changed." });
      throw err;
    }
  },

  setMemoryEnabled: async (enabled) => {
    set({ memoryBusy: true, memoryError: null });
    try {
      const res = await updateMemorySettings(enabled);
      set({ memory: res.memory, memoryBusy: false });
    } catch (err) {
      set({ memoryBusy: false, memoryError: err instanceof Error ? err.message : "Memory settings could not be saved." });
      throw err;
    }
  },

  savePinnedMemory: async (value, itemId) => {
    set({ memoryBusy: true, memoryError: null });
    try {
      const res = await savePinnedMemoryRequest(value, itemId);
      set({ memory: res.memory, memoryBusy: false });
    } catch (err) {
      set({ memoryBusy: false, memoryError: err instanceof Error ? err.message : "The note could not be saved." });
      throw err;
    }
  },

  forgetAll: async () => {
    set({ memoryBusy: true, memoryError: null });
    const signedIn = get().authUser !== null;
    try {
      const res = await deleteMemory();
      if (signedIn) await deleteAccountProfile();
    // "Forget everything" has to mean everything. Wiping the server-side
    // memory but leaving the local profile behind would let the reader's own
    // grief — typed into `weighing` — silently survive in localStorage while
    // the UI claims a clean slate. That would be a lie, so the profile is
    // cleared and reset to empty in the SAME action as the server-side wipe.
      clearProfile();
      set({ memory: res.memory, profile: emptyProfile(getUserId()), accountProfile: null, memoryBusy: false });
    } catch (err) {
      set({ memoryBusy: false, memoryError: err instanceof Error ? err.message : "Memory could not be cleared." });
      throw err;
    }
  },

  restartOnboarding: async () => {
    // The whole point: wipe everything Jeewan knows, then run the eight cards
    // again from a blank slate. The anonymous userId survives (that is what
    // keeps the next memory from colliding with nothing), exactly as forgetAll
    // already intends — but unlike forgetAll, this deliberately reopens the
    // flow instead of leaving a silently-empty profile behind.
    await get().forgetAll();
    set({
      onboardingOpen: true,
      messages: [],
      memory: null,
      advice: emptyAdvice(),
      phase: "idle",
      error: null,
    });
  },

  requestAdvice: async (focus) => {
    const { profile, lang } = get();
    set((s) => ({ advice: { ...s.advice, loading: true, error: null } }));
    try {
      const result = await getAdvice({ profile, focus, language: lang });
      set({ advice: { loading: false, result, error: null } });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Jeewan could not give advice just now.";
      set((s) => ({ advice: { ...s.advice, loading: false, error: message } }));
    }
  },

  setLang: (lang) => {
    writeLang(lang);
    document.documentElement.lang = lang;
    document.documentElement.dataset["lang"] = lang;
    set({ lang });
  },

  setAuthUser: (user) => {
    if (user === null) clearAuthUser();
    else saveAuthUser(user);
    set({ authUser: user, accountProfile: null });
  },

  loadAccountProfile: async () => {
    try {
      const { profile } = await getAccountProfile();
      if (profile === null) {
        set({ accountProfile: null });
        return null;
      }
      // The server stores a partial profile; normalise it into a full
      // UserProfile (fills v / userId / empty defaults) before using it.
      const parsed = UserProfileSchema.safeParse({ ...emptyProfile(getUserId()), ...profile });
      const full = parsed.success ? parsed.data : null;
      set({ accountProfile: full });
      return full;
    } catch {
      return null;
    }
  },

  logout: async () => {
    // Clear the cookie server-side first (JS cannot touch an httpOnly cookie),
    // then drop the local session + anonymous profile + conversation.
    try {
      await apiLogout();
    } catch {
      /* network failure — still log out locally; the cookie expires on its own */
    }
    clearAuthUser();
    clearProfile();
    set({
      authUser: null,
      profile: emptyProfile(getUserId()),
      messages: [],
      memory: null,
      phase: "idle",
      error: null,
      advice: emptyAdvice(),
    });
  },
}));

/* Narrow selectors, so a component that only needs the chapter list does not
   re-render on every streamed token. */

export const selectLastAssistant = (s: JevanState): ChatMessage | undefined =>
  [...s.messages].reverse().find((m) => m.role === "assistant");

/** Stable empty reference: a fresh [] on every call would re-trigger
    useSyncExternalStore's getSnapshot loop in VerseRail. */
const NO_VERSES: VerseHit[] = [];

export const selectCitedVerses = (s: JevanState): VerseHit[] => {
  const last = selectLastAssistant(s);
  return last?.verses ?? NO_VERSES;
};

export const selectIsStreaming = (s: JevanState): boolean =>
  s.phase === "streaming" || s.phase === "reconnecting";
