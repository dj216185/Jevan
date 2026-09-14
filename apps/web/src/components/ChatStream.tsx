import { useLayoutEffect, useMemo, useRef } from "react";
import { compareRefs } from "@jevan/shared";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { useT } from "../i18n/index.js";
import { Markdown } from "./Markdown.js";
import { StageIndicator } from "./StageIndicator.js";
import { VerseCard } from "./VerseCard.js";
import { SpeechButton } from "./SpeechButton.js";

/**
 * The message list.
 *
 * Jeewan's text is ink on the page: no bubble, no card, no avatar. The reader's
 * words get a soft bubble so the two voices are distinguishable without turning
 * the page into a chat client.
 */
export function ChatStream(): JSX.Element {
  const t = useT();
  const messages = useJevan((s) => s.messages);
  const phase = useJevan((s) => s.phase);
  const currentTurnId = useJevan((s) => s.currentTurnId);
  const reduced = usePrefersReducedMotion();

  const lastContent = messages[messages.length - 1]?.content ?? "";
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeAnswerRef = useRef<HTMLDivElement>(null);

  // Anchor the beginning of each new answer once. Tokens then grow downward
  // without dragging the reader to the bottom of the stream.
  useLayoutEffect(() => {
    if (currentTurnId === null) return;
    const scroller = scrollRef.current;
    const answer = activeAnswerRef.current;
    if (scroller === null || answer === null) return;
    scroller.scrollTo({
      top: Math.max(0, answer.offsetTop - 24),
      behavior: reduced ? "auto" : "smooth",
    });
  }, [currentTurnId, reduced]);

  return (
    <div ref={scrollRef} className="chat-scroll flex-1 overflow-y-auto" id="main-content">
      <div className="column flex flex-col gap-9 px-4 pb-10 pt-8 sm:px-6 sm:pt-10">
        {messages.map((m, i) => {
          const isLast = i === messages.length - 1;
          if (m.role === "user") {
            return (
              <div key={m.id} className="chat-user-row flex justify-end">
                <p className="chat-user-message max-w-[88%] rounded-2xl rounded-br-sm bg-[rgb(var(--surface-user))] px-4 py-3 sm:max-w-[78%]">
                  {m.content}
                </p>
              </div>
            );
          }

          const knownRefs = new Set(m.verses.map((v) => v.ref));
          return (
            <div
              key={m.id}
              ref={isLast ? activeAnswerRef : undefined}
              className="chat-assistant-message"
              data-current={isLast}
              aria-busy={isLast && phase !== "idle"}
            >
              <AssistantText content={m.content} knownRefs={knownRefs} animate={!reduced && isLast} />
              {isLast && m.content.length === 0 ? <StageIndicator /> : null}
              {m.content.length > 0 && (!isLast || phase === "idle") ? (
                <div className="mt-3"><SpeechButton text={m.content} /></div>
              ) : null}

              {/* Below lg there is no rail, so the same cards render inline. */}
              {m.verses.length > 0 ? (
                <div className="mt-5 flex flex-col gap-3 lg:hidden">
                  <div className="flex items-center justify-between px-1 sm:hidden">
                    <h2 className="font-serif text-base text-[rgb(var(--ink-muted))]">{t("verse.found")}</h2>
                    <span className="text-xs tabular-nums text-[rgb(var(--ink-faint))]">{m.verses.length}</span>
                  </div>
                  {[...m.verses]
                    .sort((a, b) => compareRefs(a.ref, b.ref))
                    .map((v, vi) => (
                      <VerseCard key={v.ref} verse={v} index={vi} />
                    ))}
                </div>
              ) : null}
            </div>
          );
        })}

        {/* The real accessible channel for streaming text. The per-token fade is
            decorative; a screen reader gets a single polite live region instead
            of an announcement per token. */}
        <div className="sr-only-live" aria-live="polite" aria-atomic="false">
          {phase === "idle" ? lastContent : ""}
        </div>
      </div>
    </div>
  );
}

/**
 * Split the answer into an already-rendered prefix and the newly arrived tail,
 * and animate only the tail.
 *
 * Re-animating the whole message on every delta would both look wrong (the text
 * would pulse) and cost a full re-render of every chip in the answer.
 */
function AssistantText({
  content,
  knownRefs,
  animate,
}: {
  content: string;
  knownRefs: ReadonlySet<string>;
  animate: boolean;
}): JSX.Element {
  const seen = useRef("");
  const tail = useMemo(() => {
    if (!animate) {
      seen.current = content;
      return "";
    }
    const previous = seen.current;
    seen.current = content;
    return content.startsWith(previous) ? content.slice(previous.length) : "";
  }, [content, animate]);

  // Markdown needs the whole string to parse structure correctly, so the
  // animation is applied to a trailing overlay span rather than by splitting the
  // markdown itself — splitting would break a list or an emphasis run in half.
  return (
    <div className="relative">
      <Markdown content={content} knownRefs={knownRefs} />
      {animate && tail.length > 0 ? (
        <span aria-hidden="true" className="token-in absolute inset-0 opacity-0" />
      ) : null}
    </div>
  );
}
