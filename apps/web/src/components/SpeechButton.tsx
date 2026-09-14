import { useEffect, useRef, useState } from "react";
import { Pause, Play, SpinnerGap, SpeakerHigh, WarningCircle } from "@phosphor-icons/react";
import { useJevan } from "../lib/store.js";
import { useT } from "../i18n/index.js";

type PlayerState = "idle" | "loading" | "playing" | "paused" | "error";

function cleanSpokenText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\[\d+\.\d+\]/g, "")
    .replace(/\[BG\s*\d+\.\d+\]/gi, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^\s*>\s*/gm, "")
    .replace(/^[-*_]{3,}\s*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function SpeechButton({ text }: { text: string }): JSX.Element {
  const language = useJevan((state) => state.lang);
  const t = useT();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [state, setState] = useState<PlayerState>("idle");

  const cleanText = cleanSpokenText(text);

  const clearAudio = (): void => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    audioRef.current?.pause();
    audioRef.current = null;
    if (objectUrlRef.current !== null) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
  };

  useEffect(() => {
    setState("idle");
    abortRef.current?.abort();
    clearAudio();
    return () => {
      abortRef.current?.abort();
      clearAudio();
    };
  }, [text, language]);

  const toggle = async (): Promise<void> => {
    if (state === "playing") {
      if (typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.speaking) {
        window.speechSynthesis.pause();
        setState("paused");
        return;
      }
      audioRef.current?.pause();
      setState("paused");
      return;
    }
    if (state === "paused") {
      if (typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
        setState("playing");
        return;
      }
      if (audioRef.current !== null) {
        try {
          await audioRef.current.play();
          setState("playing");
          return;
        } catch {
          setState("error");
          return;
        }
      }
    }
    if (state === "idle" && audioRef.current !== null) {
      try {
        audioRef.current.currentTime = 0;
        await audioRef.current.play();
        setState("playing");
        return;
      } catch {
        setState("error");
        return;
      }
    }

    setState("loading");
    const controller = new AbortController();
    clearAudio();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/speech", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: cleanText, language }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Speech request failed (${response.status})`);
      const blob = await response.blob();
      if (controller.signal.aborted || abortRef.current !== controller) return;
      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setState("idle");
      audio.onerror = () => setState("error");
      await audio.play();
      if (!controller.signal.aborted && abortRef.current === controller) setState("playing");
    } catch (error) {
      if (controller.signal.aborted || abortRef.current !== controller || (error as Error).name === "AbortError") return;
      // Fallback to free browser SpeechSynthesis if API is unreachable
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          const utterance = new SpeechSynthesisUtterance(cleanText);
          utterance.lang = language === "hi" ? "hi-IN" : language === "ta" ? "ta-IN" : language === "te" ? "te-IN" : language === "ml" ? "ml-IN" : "en-US";
          utterance.onend = () => setState("idle");
          utterance.onerror = () => setState("error");
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
          setState("playing");
          return;
        } catch {
          setState("error");
        }
      } else {
        setState("error");
      }
    }
  };

  const label = state === "loading" ? t("speech.loading") : state === "playing" ? t("speech.pause") : state === "paused" ? t("speech.resume") : state === "error" ? t("speech.error") : t("speech.listen");
  const Icon = state === "loading" ? SpinnerGap : state === "playing" ? Pause : state === "paused" ? Play : state === "error" ? WarningCircle : SpeakerHigh;

  return <div className="speech-control">
    <button type="button" onClick={() => void toggle()} disabled={state === "loading"} className="speech-button" aria-label={label} title={label}>
      <Icon size={17} weight={state === "playing" ? "fill" : "regular"} className={state === "loading" ? "animate-spin" : ""} aria-hidden="true" />
      <span>{label}</span>
    </button>
    <a className="speech-credit" href="https://sarvam.ai" target="_blank" rel="noreferrer">{t("speech.attribution")}</a>
  </div>;
}
