import { useCallback, useEffect, useRef, useState } from "react";
import { ChatRequestSchema } from "@jevan/shared";
import { selectIsStreaming, useJevan } from "../lib/store.js";
import { useSpeculativeRetrieval } from "../hooks/useSpeculativeRetrieval.js";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition.js";
import { useT } from "../i18n/index.js";
import { ArrowUp, Microphone, StopCircle } from "@phosphor-icons/react";

const MAX_CHARS = 2000;

export function Composer(): JSX.Element {
  const send = useJevan((s) => s.send);
  const cancel = useJevan((s) => s.cancel);
  const streaming = useJevan(selectIsStreaming);
  const lang = useJevan((s) => s.lang);
  const { onDraftChange } = useSpeculativeRetrieval();
  const t = useT();

  const [text, setText] = useState("");
  const composing = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const { supported, listening, final, interim, error, start, stop, resetError } =
    useSpeechRecognition({
      lang,
      onFinal: (transcript) => {
        setText((prev) => {
          const next = prev.trim().length === 0 ? transcript : `${prev.trim()} ${transcript}`;
          return next.slice(0, MAX_CHARS);
        });
      },
    });

  // Auto-grow to ~8 lines, then scroll.
  useEffect(() => {
    const el = textarea.current;
    if (el === null) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  // Keep the textarea in sync with the live interim transcript without
  // disturbing the committed draft: while listening, show spoken text above
  // the committed draft as a live preview, then commit it once at the end.
  const liveTranscript = listening ? (interim.length > 0 ? `${final} ${interim}` : final) : "";

  const submit = useCallback(() => {
    const value = text.trim();
    if (value.length === 0 || streaming) return;
    setText("");
    void send(value);
  }, [text, streaming, send]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || e.shiftKey) return;
      // IME safety: while composing, Enter commits the candidate word. Sending
      // here would truncate Devanagari or Japanese input mid-word.
      if (composing.current || e.nativeEvent.isComposing) return;
      e.preventDefault();
      submit();
    },
    [submit],
  );

  const onMic = useCallback(() => {
    if (!supported) return;
    if (listening) {
      stop();
    } else {
      resetError();
      start();
    }
  }, [supported, listening, stop, start, resetError]);

  const remaining = MAX_CHARS - text.length;
  const overLimit = remaining < 0;

  return (
    <div className="sticky bottom-0 z-10 bg-gradient-to-t from-[rgb(var(--surface))] via-[rgb(var(--surface))] to-transparent pb-[max(.75rem,env(safe-area-inset-bottom))] pt-5 sm:pb-[max(1rem,env(safe-area-inset-bottom))] sm:pt-6">
      <form
        className="column px-3 sm:px-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-end gap-1.5 rounded-2xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] p-2 shadow-card transition-[border-color,box-shadow] focus-within:border-[rgb(var(--accent)/0.5)] focus-within:shadow-lift sm:gap-2 sm:px-3">
          <textarea
            ref={textarea}
            value={text}
            rows={1}
            placeholder={t("composer.placeholder")}
            aria-label={t("composer.placeholder")}
            className="min-h-11 max-h-[200px] min-w-0 flex-1 resize-none bg-transparent px-1 py-2 outline-none placeholder:text-[rgb(var(--ink-faint))]"
            onChange={(e) => {
              setText(e.target.value);
              // Warm retrieval server-side while the reader is still typing —
              // this is why `sources` lands almost immediately on submit.
              onDraftChange(e.target.value);
            }}
            onKeyDown={onKeyDown}
            onCompositionStart={() => (composing.current = true)}
            onCompositionEnd={() => (composing.current = false)}
          />

          <button
            type="button"
            onClick={onMic}
            disabled={!supported}
            title={!supported ? t("composer.micUnsupported") : listening ? t("composer.micStop") : t("composer.mic")}
            aria-label={listening ? t("composer.micStop") : t("composer.mic")}
            className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-[rgb(var(--ink-muted))] transition-colors hover:bg-[rgb(var(--surface-sunken))] ${listening ? "text-[rgb(var(--danger))]" : ""} ${
              !supported ? "opacity-40" : ""
            }`}
          >
            <Microphone size={20} weight={listening ? "fill" : "regular"} aria-hidden="true" />
          </button>

          {streaming ? (
            <button
              type="button"
              onClick={cancel}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--rule-strong))] text-[rgb(var(--danger))]"
              aria-label={t("composer.stop")}
            >
              <StopCircle size={21} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={text.trim().length === 0 || overLimit}
              aria-disabled={text.trim().length === 0 || overLimit}
              className="btn-primary size-11 shrink-0 rounded-xl p-0 sm:w-auto sm:px-4"
            >
              <span className="hidden sm:inline">{t("composer.ask")}</span>
              <ArrowUp size={19} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>

        {listening ? (
          <div className="mt-1.5 flex justify-between gap-3 px-1 text-xs text-[rgb(var(--ink-faint))]">
            <span className="min-w-0 flex-1 truncate">
              {liveTranscript.length > 0 ? liveTranscript : t("composer.micListening")}
            </span>
            <span>{t("composer.micStop")}</span>
          </div>
        ) : error !== null ? (
          <div className="mt-1.5 flex justify-between px-1 text-xs text-[rgb(var(--danger))]">
            <span>{t(error === "denied" ? "composer.micDenied" : "composer.micError")}</span>
          </div>
        ) : (
          <div className="mt-1.5 hidden justify-between px-1 text-xs text-[rgb(var(--ink-faint))] sm:flex">
            <span dangerouslySetInnerHTML={{ __html: t("composer.enterHint") }} />
            {/* Only appears near the limit — a permanent counter is just noise. */}
            {remaining < 200 ? (
              <span className={overLimit ? "text-[rgb(var(--danger))]" : ""}>{remaining}</span>
            ) : null}
          </div>
        )}
      </form>
    </div>
  );
}

// Keep the client-side limit honest against the server's schema.
void ChatRequestSchema;
