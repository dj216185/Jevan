import { useMemo } from "react";
import type { Stage } from "@jevan/shared";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";

/**
 * Driven ENTIRELY by real `stage` events from the server.
 *
 * Nothing here is on a timer and no stage is ever shown that the server has not
 * reported. A progress indicator that animates through invented steps is a lie
 * about latency, and it destroys the one thing this UI is trying to earn: trust
 * that what you see is what is happening.
 */
export function StageIndicator(): JSX.Element | null {
  const t = useT();
  const stage = useJevan((s) => s.activeStage);
  const detail = useJevan((s) => (s.activeStage ? s.debug.stageDetails[s.activeStage] : undefined));
  const debugOpen = useJevan((s) => s.debugOpen);
  const reduced = usePrefersReducedMotion();

  // Per-render: t() must be called inside the component so the copy re-renders
  // when the language toggles.
  const COPY: Record<Stage, string> = useMemo(
    () => ({
      rewriting: t("stream.stage.rewriting"),
      embedding: t("stream.stage.embedding"),
      searching: t("stream.stage.searching"),
      expanding: t("stream.stage.expanding"),
      generating: t("stream.stage.generating"),
    }),
    [t],
  );

  if (stage === null) return null;

  return (
    <div
      className="flex items-center gap-2.5 py-1 text-[0.95rem] text-[rgb(var(--ink-muted))]"
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className={
          reduced
            ? "h-1.5 w-1.5 rounded-full bg-[rgb(var(--accent))]"
            : "h-1.5 w-1.5 animate-pulse rounded-full bg-[rgb(var(--accent))]"
        }
      />
      <span>{COPY[stage]}</span>
      {/* The stage detail carries per-request truth (which embedding path served
          this request, which sparse arm ran). Only shown while tuning. */}
      {debugOpen && detail !== undefined ? (
        <span className="font-mono text-xs text-[rgb(var(--ink-faint))]">{detail}</span>
      ) : null}
    </div>
  );
}
