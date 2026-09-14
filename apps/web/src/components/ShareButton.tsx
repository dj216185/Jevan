import { useState } from "react";
import { useT } from "../i18n/index.js";
import { createShare } from "../lib/rpc.js";
import { selectIsStreaming, useJevan } from "../lib/store.js";

export function ShareButton(): JSX.Element {
  const t = useT();
  const messages = useJevan((s) => s.messages);
  const streaming = useJevan(selectIsStreaming);
  const [state, setState] = useState<"idle" | "busy" | "copied" | "manual">("idle");
  const [url, setUrl] = useState("");

  const disabled = streaming || messages.length === 0;

  const share = async (): Promise<void> => {
    setState("busy");
    try {
      const firstUser = messages.find((m) => m.role === "user");
      const res = await createShare({
        title: firstUser?.content.slice(0, 120) ?? "A conversation with Jeewan",
        messages,
      });
      const absolute = `${window.location.origin}${res.url}`;
      setUrl(absolute);
      try {
        await navigator.clipboard.writeText(absolute);
        setState("copied");
        window.setTimeout(() => setState("idle"), 2400);
      } catch {
        // Clipboard denied or unavailable — fall back to showing the URL so the
        // reader can select it themselves.
        setState("manual");
      }
    } catch {
      setState("idle");
    }
  };

  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        disabled={disabled}
        aria-disabled={disabled}
        onClick={() => void share()}
        className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm text-[rgb(var(--ink-muted))] transition-colors hover:text-[rgb(var(--ink))] disabled:cursor-not-allowed disabled:opacity-40"
      >
        {state === "busy" ? t("misc.loading") : state === "copied" ? t("share.copied") : t("share.button")}
      </button>
      {state === "manual" ? (
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t("share.copy")}
          className="w-48 rounded border border-[rgb(var(--rule))] bg-transparent px-2 py-1 text-xs"
        />
      ) : null}
    </span>
  );
}
