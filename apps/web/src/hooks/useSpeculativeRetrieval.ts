import { useCallback, useEffect, useRef } from "react";
import { SPECULATIVE_DEBOUNCE_MS, SPECULATIVE_MIN_CHARS } from "@jevan/shared";
import { speculate } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";

/**
 * SPECULATIVE RETRIEVAL.
 *
 * While the reader types we fire the real retrieval server-side and cache it, so
 * on submit the vectors and hits are already warm and `sources` lands almost
 * immediately. Entirely best-effort: a failure just means a cold submit, so
 * nothing here ever surfaces an error.
 */
export function useSpeculativeRetrieval(): {
  onDraftChange: (text: string) => void;
  prefetch: (text: string) => void;
} {
  const sessionId = useJevan((s) => s.sessionId);
  const timer = useRef<number | null>(null);
  const lastFired = useRef<string>("");

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const fire = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed.length < SPECULATIVE_MIN_CHARS) return;
      if (trimmed === lastFired.current) return;
      lastFired.current = trimmed;
      void speculate(sessionId, trimmed).catch(() => {
        // Silent by design.
      });
    },
    [sessionId],
  );

  const onDraftChange = useCallback(
    (text: string) => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => fire(text), SPECULATIVE_DEBOUNCE_MS);
    },
    [fire],
  );

  /** PREFETCH ON INTENT: no debounce — the click may land in 150ms. */
  const prefetch = useCallback((text: string) => fire(text), [fire]);

  return { onDraftChange, prefetch };
}
