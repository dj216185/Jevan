import { useCallback, useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion.js";

const BOTTOM_SLACK_PX = 64;

/**
 * Keep the view pinned to the bottom while streaming, and stop the instant the
 * reader scrolls up.
 *
 * The rule is: we only ever re-pin when the reader brings themselves back to the
 * bottom. Anything else would be fighting them mid-sentence, which is the single
 * most irritating failure mode in a streaming UI.
 */
export function useAutoscroll<T extends HTMLElement>(
  deps: unknown[],
): { ref: React.RefObject<T>; pinned: boolean } {
  const ref = useRef<T>(null);
  const [pinned, setPinned] = useState(true);
  const reduced = usePrefersReducedMotion();
  const frame = useRef<number | null>(null);

  const atBottom = useCallback((el: HTMLElement): boolean => {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_SLACK_PX;
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;

    const onScroll = (): void => setPinned(atBottom(el));
    // Wheel/touch/keys are explicit intent: unpin immediately rather than
    // waiting for the scroll position to drift far enough to be detected.
    const onIntent = (): void => {
      if (!atBottom(el)) setPinned(false);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onIntent, { passive: true });
    el.addEventListener("touchmove", onIntent, { passive: true });
    el.addEventListener("keydown", onIntent);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onIntent);
      el.removeEventListener("touchmove", onIntent);
      el.removeEventListener("keydown", onIntent);
    };
  }, [atBottom]);

  useEffect(() => {
    if (!pinned) return;
    const el = ref.current;
    if (el === null) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
    });
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned, reduced, ...deps]);

  return { ref, pinned };
}
