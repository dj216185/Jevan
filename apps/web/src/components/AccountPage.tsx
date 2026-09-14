import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { profileHasContent, type UserProfile } from "@jevan/shared";
import type { ApiRequestError } from "../lib/rpc.js";
import { getMe, login, loginWithGoogle, register, updateAccountProfile } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";
import { hasSeenStory } from "../lib/profile.js";
import { navigateTo } from "../lib/navigate.js";
import { useT } from "../i18n/index.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { GoogleLogo } from "@phosphor-icons/react";

const inputBase =
  "min-h-12 w-full rounded-lg border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] px-3.5 py-2.5 " +
  "outline-none placeholder:text-[rgb(var(--ink-faint))] focus-visible:border-[rgb(var(--accent))]";

type Mode = "login" | "register";

/**
 * /account — the account page.
 *
 * Logged out: a Sign in / Create account form. Logged in: who you are, the
 * profile saved to the account (shown inline), the onboarding entry point, and
 * Log out. A first-time sign-up is routed into the onboarding flow so Jeewan
 * always has a profile to work with.
 */
export function AccountPage(): JSX.Element {
  const authUser = useJevan((s) => s.authUser);
  const setAuthUser = useJevan((s) => s.setAuthUser);
  const profile = useJevan((s) => s.profile);
  const setProfile = useJevan((s) => s.setProfile);
  const resetProfile = useJevan((s) => s.resetProfile);
  const accountProfile = useJevan((s) => s.accountProfile);
  const loadAccountProfile = useJevan((s) => s.loadAccountProfile);
  const openOnboarding = useJevan((s) => s.openOnboarding);
  const replayStory = useJevan((s) => s.replayStory);
  const logout = useJevan((s) => s.logout);
  const t = useT();

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileSynced, setProfileSynced] = useState(false);
  const returnToChat = new URLSearchParams(window.location.search).get("return") === "chat";

  // The cookie may be valid even if the localStorage snapshot is stale (e.g.
  // signed in on another tab). Refresh from the server on mount, and pull the
  // account profile so the "what we know about you" section is populated.
  useEffect(() => {
    let cancelled = false;
    void getMe()
      .then((res) => {
        if (!cancelled) setAuthUser(res.user);
      })
      .catch(() => {
        /* not signed in — the 401 is expected */
      });
    void loadAccountProfile();
    return () => {
      cancelled = true;
    };
  }, [setAuthUser, loadAccountProfile]);

  const errorMessage = useCallback(
    (err: unknown): string => {
      const code = (err as ApiRequestError | undefined)?.code;
      if (code === "EMAIL_TAKEN") return t("account.errorTaken");
      if (code === "INVALID_CREDENTIALS") return t("account.errorInvalid");
      if (code === "DB_UNCONFIGURED" || code === "AUTH_UNCONFIGURED") return t("account.errorDb");
      if (code === "POPUP_BLOCKED") return t("account.errorGooglePopup");
      if (code === "GOOGLE_UNAVAILABLE") return t("account.errorGoogleUnavailable");
      return t("account.errorGeneric");
    },
    [t],
  );

  const submit = useCallback(async () => {
    if (busy) return;
    const trimmedEmail = email.trim();
    if (trimmedEmail.length === 0 || password.length === 0) {
      setError(t("account.required"));
      return;
    }
    if (mode === "register" && password.length < 8) {
      setError(t("account.passwordMin"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === "login"
          ? await login({ email: trimmedEmail, password })
          : await register({ email: trimmedEmail, password, name: name.trim() });
      setAuthUser(res.user);
      if (mode === "login" && returnToChat) {
        navigateTo("/");
        return;
      }
      if (mode === "register") {
        // First sign-up always runs the onboarding flow so Jeewan has a profile.
        // Start from a clean slate (no anonymous leftovers), then navigate
        // WITHOUT a reload — a reload wipes the store's onboardingOpen flag.
        resetProfile();
        if (onboardingAfterRegister()) return;
        openOnboarding();
        navigateTo("/");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [busy, email, password, name, mode, setAuthUser, openOnboarding, t, errorMessage, returnToChat]);

  /**
   * After a fresh registration the reader is routed into the first-run journey
   * wherever they came from. When they registered from the landing page the
   * story has not been seen yet, so it runs first and hands off into the
   * questions; otherwise the questions open directly.
   */
  const onboardingAfterRegister = (): boolean => {
    if (hasSeenStory()) return false;
    replayStory();
    navigateTo("/");
    return true;
  };

  const submitGoogle = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await loginWithGoogle();
      setAuthUser(res.user);
      if (res.isNewUser) {
        resetProfile();
        if (onboardingAfterRegister()) return;
        openOnboarding();
        navigateTo("/");
        return;
      }
      if (returnToChat) navigateTo("/");
    } catch (err) {
      if ((err as ApiRequestError | undefined)?.code !== "AUTH_CANCELLED") setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // The profile to display: what's saved to the account wins for the summary.
  const shown = accountProfile ?? profile;
  const hasProfile = profileHasContent(shown);

  return (
    <div className="min-h-dvh">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[linear-gradient(180deg,rgb(var(--wash-warm)/0.85)_0%,rgb(var(--surface))_46%,rgb(var(--surface))_100%)]" />

      <div className="mx-auto flex min-h-dvh w-full max-w-[40rem] flex-col px-5 py-5 sm:px-8 sm:py-10">
        <header className="flex min-h-16 items-center justify-between">
          <a href="/" className="inline-flex min-h-11 items-center font-serif text-[1.2rem] text-[rgb(var(--ink))] hover:text-[rgb(var(--accent-deep))]">
            {t("brand.name")}
          </a>
          <a
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
          >
            {t("account.back")}
          </a>
        </header>

        <main className="flex flex-1 flex-col justify-center py-8 sm:py-12">
          <h1 className="font-serif text-[clamp(1.9rem,5vw,2.6rem)] leading-[1.12] tracking-[-0.02em] text-[rgb(var(--ink))]">
            {t("account.title")}
          </h1>

          {authUser !== null ? (
            <div className="mt-8 rounded-2xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised)/0.9)] p-6 shadow-card backdrop-blur-sm">
              <p className="text-[rgb(var(--ink))]">
                {t("account.loggedInAs", { email: authUser.email })}
              </p>

              <p className="mt-3 text-sm text-[rgb(var(--ink-muted))]">
                {t("account.savedOnServer")}
              </p>

              {/* ── What we know about you ── */}
              <section className="mt-6">
                <h2 className="font-serif text-lg text-[rgb(var(--ink-muted))]">
                  {t("account.yourProfile")}
                </h2>
                {hasProfile ? (
                  <ProfileCards profile={shown} />
                ) : (
                  <p className="mt-2 text-[rgb(var(--ink-muted))]">
                    {t("account.noProfileYet")}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        resetProfile();
                        openOnboarding();
                        navigateTo("/");
                      }}
                      className="text-[rgb(var(--accent-deep))] underline underline-offset-4"
                    >
                      {t("account.doOnboarding")}
                    </button>
                  </p>
                )}
              </section>

              <div className="mt-6 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const saved = await loadAccountProfile();
                      if (saved === null) {
                        setError(t("account.noSavedProfile"));
                      } else {
                        setProfile({ ...profile, ...saved });
                        setError(null);
                        setProfileSynced(true);
                        window.setTimeout(() => setProfileSynced(false), 2400);
                        // Bring the cards into view so the load is unmistakable.
                        document
                          .getElementById("account-profile-cards")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }
                    } catch {
                      setError(t("account.errorGeneric"));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="btn-primary"
                >
                  {busy ? t("misc.loading") : t("account.loadProfile")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    // Push the current (browser-owned) profile to the account.
                    setBusy(true);
                    try {
                      await updateAccountProfile({ ...profile, userId: authUser.id });
                      await loadAccountProfile();
                      setError(null);
                      setProfileSynced(true);
                      window.setTimeout(() => setProfileSynced(false), 2400);
                    } catch {
                      setError(t("account.errorGeneric"));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="btn-quiet"
                >
                  {t("account.saveProfile")}
                </button>
                <button type="button" onClick={() => void logout()} className="btn-quiet">
                  {t("account.logout")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    replayStory();
                    navigateTo("/");
                  }}
                  className="btn-quiet"
                >
                  {t("account.replayStory")}
                </button>
              </div>

              {profileSynced ? (
                <p className="mt-4 text-sm text-[rgb(var(--accent-deep))]">
                  {t("account.profileSaved")}
                </p>
              ) : null}

              {error !== null ? (
                <p className="mt-4 text-sm text-[rgb(var(--danger))]">{error}</p>
              ) : null}
            </div>
          ) : (
            <div className="mt-8 rounded-2xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised)/0.9)] p-6 shadow-card backdrop-blur-sm sm:p-8">
              <div className="mb-6 grid grid-cols-2 border-b border-[rgb(var(--rule))]">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setError(null);
                  }}
                  className={
                    mode === "login"
                      ? "min-h-11 border-b-2 border-[rgb(var(--accent))] px-2 text-[rgb(var(--ink))]"
                      : "min-h-11 px-2 text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
                  }
                >
                  {t("account.signIn")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError(null);
                  }}
                  className={
                    mode === "register"
                      ? "min-h-11 border-b-2 border-[rgb(var(--accent))] px-2 text-[rgb(var(--ink))]"
                      : "min-h-11 px-2 text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
                  }
                >
                  {t("account.register")}
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void submitGoogle()}
                className="flex min-h-12 w-full items-center justify-center gap-3 rounded-lg border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-raised))] px-4 font-medium text-[rgb(var(--ink))] transition-[background-color,border-color] hover:border-[rgb(var(--ink)/0.28)] hover:bg-[rgb(var(--surface-sunken)/0.58)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <GoogleLogo size={21} weight="bold" aria-hidden="true" />
                {busy ? t("misc.loading") : t("account.google")}
              </button>

              <div className="my-5 flex items-center gap-3 text-xs text-[rgb(var(--ink-faint))]" aria-hidden="true">
                <span className="h-px flex-1 bg-[rgb(var(--rule))]" />
                <span>{t("account.orEmail")}</span>
                <span className="h-px flex-1 bg-[rgb(var(--rule))]" />
              </div>

              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit();
                }}
              >
                {mode === "register" ? (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm text-[rgb(var(--ink-muted))]">{t("account.name")}</span>
                    <input
                      type="text"
                      value={name}
                      autoComplete="name"
                      className={inputBase}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                ) : null}

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm text-[rgb(var(--ink-muted))]">{t("account.email")}</span>
                  <input
                    type="email"
                    value={email}
                    required
                    autoComplete="email"
                    className={inputBase}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm text-[rgb(var(--ink-muted))]">{t("account.password")}</span>
                  <input
                    type="password"
                    value={password}
                    required
                    minLength={8}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    className={inputBase}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>

                {error !== null ? (
                  <p className="text-sm text-[rgb(var(--danger))]">{error}</p>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary mt-2"
                >
                  {busy ? t("misc.loading") : mode === "login" ? t("account.loginBtn") : t("account.registerBtn")}
                </button>
              </form>

              <p className="mt-6 text-sm text-[rgb(var(--ink-faint))]">
                {mode === "login" ? t("account.switchToRegister") : t("account.switchToLogin")}
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/** The profile as cards, one per field, each in a format that suits the data. */
function ProfileCards({ profile }: { profile: UserProfile }): JSX.Element {
  const reduced = usePrefersReducedMotion();
  const t = useT();
  const cards: { key: string; render: () => JSX.Element }[] = [];

  if (profile.name !== "") {
    cards.push({
      key: "name",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardName")}
          </p>
          <p className="mt-1 font-serif text-[1.35rem] text-[rgb(var(--ink))]">{profile.name}</p>
        </div>
      ),
    });
  }
  if (profile.broughtYou !== "") {
    cards.push({
      key: "broughtYou",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--accent)/0.25)] bg-[rgb(var(--accent-soft))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardBroughtYou")}
          </p>
          <p className="mt-1 text-pretty text-[rgb(var(--ink))]">“{profile.broughtYou}”</p>
        </div>
      ),
    });
  }
  if (profile.season !== null) {
    const season = profile.season;
    cards.push({
      key: "season",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardSeason")}
          </p>
          <span className="mt-2 inline-block rounded-full border border-[rgb(var(--accent)/0.35)] bg-[rgb(var(--accent)/0.1)] px-3 py-1 text-sm text-[rgb(var(--accent-deep))]">
            {season.replace(/-/g, " ")}
          </span>
        </div>
      ),
    });
  }
  if (profile.stance !== null) {
    const stance = profile.stance;
    cards.push({
      key: "stance",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardStance")}
          </p>
          <p className="mt-1 text-[rgb(var(--ink))]">{stance}</p>
        </div>
      ),
    });
  }
  if (profile.wants.length > 0) {
    cards.push({
      key: "wants",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardWants")}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {profile.wants.map((w) => (
              <span
                key={w}
                className="rounded-full border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-sunken))] px-2.5 py-0.5 text-sm text-[rgb(var(--ink-muted))]"
              >
                {w}
              </span>
            ))}
          </div>
        </div>
      ),
    });
  }
  if (profile.duties.length > 0) {
    cards.push({
      key: "duties",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardDuties")}
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {profile.duties.map((d) => (
              <li key={d} className="flex items-baseline gap-2 text-[rgb(var(--ink-muted))]">
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[rgb(var(--accent))]" />
                {d}
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }
  if (profile.familiarity !== null) {
    const familiarity = profile.familiarity;
    cards.push({
      key: "familiarity",
      render: () => (
        <div className="rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-4 shadow-card">
          <p className="text-xs font-medium text-[rgb(var(--ink-faint))]">
            {t("account.cardFamiliarity")}
          </p>
          <p className="mt-1 text-[rgb(var(--ink))]">{familiarity}</p>
        </div>
      ),
    });
  }
  // `weighing` is deliberately not echoed — same rule as the onboarding summary.

  return (
    <div id="account-profile-cards" className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {cards.map((card, i) => (
        <motion.div
          key={card.key}
          initial={reduced ? false : { opacity: 0, transform: "translateY(10px)" }}
          animate={reduced ? {} : { opacity: 1, transform: "translateY(0px)" }}
          transition={{ delay: reduced ? 0 : Math.min(i * 0.05, 0.35), duration: 0.28 }}
        >
          {card.render()}
        </motion.div>
      ))}
    </div>
  );
}
