import { useMemo, useState } from "react";
import { useT } from "../i18n/index.js";
import { navigateTo } from "../lib/navigate.js";
import { redeemReferral } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";

export function ErrorNotice(): JSX.Element | null {
  const t = useT();
  const error = useJevan((s) => s.error);
  const phase = useJevan((s) => s.phase);
  const retry = useJevan((s) => s.retry);
  const authUser = useJevan((s) => s.authUser);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);

  const copy: Record<string, string> = useMemo(
    () => ({
      QDRANT_UNREACHABLE: t("error.QDRANT_UNREACHABLE"),
      LLM_RATE_LIMITED: t("error.LLM_RATE_LIMITED"),
      LLM_UNCONFIGURED: t("error.LLM_UNCONFIGURED"),
      LLM_FAILED: t("error.LLM_FAILED"),
      EMBED_FAILED: t("error.EMBED_FAILED"),
      RATE_LIMITED: t("error.RATE_LIMITED"),
      SIGN_IN_REQUIRED: t("error.SIGN_IN_REQUIRED"),
      ACCOUNT_TRIAL_LIMIT_REACHED: t("error.ACCOUNT_TRIAL_LIMIT_REACHED"),
      TURN_NOT_FOUND: t("error.TURN_NOT_FOUND"),
      STREAM_ABORTED: t("error.STREAM_ABORTED"),
      BAD_REQUEST: t("error.BAD_REQUEST"),
      INTERNAL: t("error.INTERNAL"),
    }),
    [t],
  );

  if (phase === "reconnecting") {
    return (
      <div className="column px-4 pb-2">
        <p className="text-sm text-[rgb(var(--ink-faint))]" role="status">
          {t("error.reconnecting")}
        </p>
      </div>
    );
  }
  if (error === null) return null;

  const signInRequired = error.code === "SIGN_IN_REQUIRED";
  const accountLimitReached = error.code === "ACCOUNT_TRIAL_LIMIT_REACHED";

  const submitReferral = async (): Promise<void> => {
    const trimmed = code.trim();
    if (busy || trimmed.length === 0) return;
    setBusy(true);
    setReferralError(null);
    try {
      await redeemReferral(trimmed);
      await retry();
    } catch (err) {
      setReferralError(err instanceof Error ? err.message : t("access.invalidCode"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="column px-4 pb-2">
      <div
        role="status"
        className="flex flex-wrap items-center gap-3 rounded-lg border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-sunken))] px-3 py-2.5 text-sm"
      >
        <span className="min-w-0 flex-1 text-[rgb(var(--ink))]">
          {copy[error.code] ?? error.message}
        </span>

        {signInRequired ? (
          <button
            type="button"
            onClick={() => authUser === null ? navigateTo("/account?return=chat") : void retry()}
            className="btn-primary w-full sm:w-auto"
          >
            {authUser === null ? t("access.signIn") : t("access.continueQuestion")}
          </button>
        ) : accountLimitReached ? (
          <form
            className="grid w-full min-w-0 grid-cols-1 gap-2 pt-1 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              void submitReferral();
            }}
          >
            <label className="sr-only" htmlFor="referral-code">{t("access.codeLabel")}</label>
            <input
              id="referral-code"
              value={code}
              maxLength={128}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setCode(event.target.value)}
              placeholder={t("access.codePlaceholder")}
              aria-describedby={referralError === null ? undefined : "referral-error"}
              aria-invalid={referralError !== null}
              className="min-h-11 min-w-0 rounded-lg border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] px-3 text-base outline-none focus-visible:border-[rgb(var(--accent))]"
            />
            <button
              type="submit"
              disabled={busy || code.trim().length === 0}
              className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {busy ? t("access.checking") : t("access.unlock")}
            </button>
            {referralError !== null ? (
              <span id="referral-error" role="alert" className="text-sm text-[rgb(var(--danger))] sm:col-span-2">
                {referralError}
              </span>
            ) : null}
          </form>
        ) : error.recoverable ? (
          <button type="button" onClick={() => void retry()} className="rounded border border-[rgb(var(--accent))] px-2.5 py-1 text-[rgb(var(--accent-deep))]">
            {t("error.retry")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
