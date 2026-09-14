import { useCallback, useEffect, useRef, useState } from "react";
import type { Language } from "@jevan/shared";

/**
 * Browser SpeechRecognition, minimal ambient types. This API is a WebKit
 * prefix — Chrome, Edge and Android support it; Firefox and Safari do not.
 * No @types package needed; we only touch the handful of members we use.
 */
interface SpeechRecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechRecognitionResultList {
  length: number;
  [index: number]: SpeechRecognitionResult;
}
interface SpeechRecognitionEvent {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}
interface SpeechRecognitionErrorEvent {
  error: "no-speech" | "aborted" | "audio-capture" | "network" | "not-allowed" | "service-not-allowed" | "bad-grammar" | "language-not-supported";
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

export type MicError = "denied" | "unsupported" | "error";

interface SpeechState {
  supported: boolean;
  listening: boolean;
  /** Committed (final) transcript of the current recording. */
  final: string;
  /** Live fragment while still listening. */
  interim: string;
  error: MicError | null;
}

/**
 * Voice-to-text via the browser's built-in SpeechRecognition. The language is
 * set per recording (`hi-IN` for Hindi, `en-IN` for English), so speaking in
 * the toggled language transcribes correctly.
 *
 * `onFinal` fires ONCE per recording, at its end (explicit stop, silence
 * timeout, or error), with everything heard — the Composer merges that into its
 * draft text. While listening, the hook exposes `final` + `interim` for live
 * display without committing.
 */
export function useSpeechRecognition(opts: {
  lang: Language;
  onFinal?: (text: string) => void;
}): SpeechState & {
  start: () => void;
  stop: () => void;
  resetError: () => void;
} {
  const { lang, onFinal } = opts;
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;
  // Accumulated final text of the CURRENT recording + last full (final+interim)
  // snapshot, so onend can commit exactly what was heard, once.
  const transcriptRef = useRef("");
  const pendingRef = useRef("");

  const [state, setState] = useState<SpeechState>(() => ({
    supported:
      typeof window !== "undefined" &&
      (window.SpeechRecognition !== undefined || window.webkitSpeechRecognition !== undefined),
    listening: false,
    final: "",
    interim: "",
    error: null,
  }));

  // The recognition instance is rebuilt per language so the `lang` prop takes
  // effect on the next recording.
  const createRecognition = useCallback((): SpeechRecognitionLike | null => {
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (Ctor === undefined) return null;
    const rec = new Ctor();
    const recognitionLocales: Record<Language, string> = {
      en: "en-IN",
      hi: "hi-IN",
      ta: "ta-IN",
      te: "te-IN",
      ml: "ml-IN",
    };
    rec.lang = recognitionLocales[lang];
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    return rec;
  }, [lang]);

  const stopMic = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, []);

  /** Commit what was heard and reset for the next recording. */
  const settle = useCallback(() => {
    const text = pendingRef.current.trim();
    transcriptRef.current = "";
    pendingRef.current = "";
    setState((s) => ({ ...s, listening: false, final: "", interim: "", error: null }));
    if (text.length > 0) onFinalRef.current?.(text);
  }, []);

  const start = useCallback(() => {
    const rec = createRecognition();
    if (rec === null) {
      setState((s) => ({ ...s, error: "unsupported" }));
      return;
    }

    // Request the microphone first so the permission prompt happens on the
    // button press (SpeechRecognition may prompt on its own, but an explicit
    // getUserMedia makes the denial path deterministic).
    void navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        streamRef.current = stream;
        recognitionRef.current = rec;

        rec.onresult = (e) => {
          let interim = "";
          let finalDelta = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            const alt = r?.[0];
            if (r === undefined || alt === undefined) continue;
            if (r.isFinal) finalDelta += alt.transcript;
            else interim += alt.transcript;
          }
          if (finalDelta.length > 0) transcriptRef.current += finalDelta;
          pendingRef.current = [transcriptRef.current, interim].filter(Boolean).join(" ");
          setState((s) => ({ ...s, listening: true, final: transcriptRef.current, interim }));
        };

        rec.onerror = (e) => {
          const err: MicError =
            e.error === "not-allowed" || e.error === "service-not-allowed" ? "denied" : "error";
          // An error also ends the session — commit anything already heard.
          setState((s) => ({ ...s, error: err, listening: false }));
        };

        rec.onend = () => {
          settle();
          stopMic();
        };

        transcriptRef.current = "";
        pendingRef.current = "";
        rec.start();
        setState((s) => ({ ...s, listening: true, final: "", interim: "", error: null }));
      })
      .catch(() => {
        setState((s) => ({ ...s, error: "denied", listening: false }));
      });
  }, [createRecognition, settle, stopMic]);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  const resetError = useCallback(() => setState((s) => ({ ...s, error: null })), []);

  // Tear down on unmount: stop recognition and release the mic without
  // committing a half-heard fragment.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      stopMic();
    };
  }, [stopMic]);

  return { ...state, start, stop, resetError };
}
