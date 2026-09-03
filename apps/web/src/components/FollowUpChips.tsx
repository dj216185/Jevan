import { motion } from "framer-motion";
import { selectIsStreaming, selectLastAssistant, useJevan } from "../lib/store.js";
import { useSpeculativeRetrieval } from "../hooks/useSpeculativeRetrieval.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";

/**
 * Follow-ups are a conversation, not a menu, so they are set in the reading
 * typeface at reading size rather than as loud pills.
 */
export function FollowUpChips(): JSX.Element | null {
  const last = useJevan(selectLastAssistant);
  const send = useJevan((s) => s.send);
  const streaming = useJevan(selectIsStreaming);
  const { prefetch } = useSpeculativeRetrieval();
  const reduced = usePrefersReducedMotion();

  const items = last?.followups ?? [];
  if (items.length === 0 || streaming) return null;

  return (
    <nav className="column px-4 pb-2" aria-label="Follow-up questions">
      <ul className="flex flex-col gap-1.5">
        {items.map((item, i) => (
          <motion.li
            key={item}
            initial={reduced ? false : { opacity: 0, transform: "translateY(4px)" }}
            animate={reduced ? {} : { opacity: 1, transform: "translateY(0px)" }}
            transition={{ delay: reduced ? 0 : Math.min(0.05 * i, 0.15), duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
          >
            <button
              type="button"
              // Prefetch on hover AND on focus — a keyboard reader should get
              // exactly the same head start as someone using a mouse.
              onMouseEnter={() => prefetch(item)}
              onFocus={() => prefetch(item)}
              onClick={() => void send(item, { fromFollowup: true })}
              className="text-left font-serif text-[1.02rem] text-[rgb(var(--ink-muted))] underline decoration-[rgb(var(--accent)/0.4)] decoration-1 underline-offset-4 transition-colors hover:text-[rgb(var(--ink))]"
            >
              {item}
            </button>
          </motion.li>
        ))}
      </ul>
    </nav>
  );
}
