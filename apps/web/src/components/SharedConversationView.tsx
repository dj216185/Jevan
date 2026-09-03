import { useEffect, useState } from "react";
import { useT } from "../i18n/index.js";
import { getShare } from "../lib/rpc.js";
import { useJevan } from "../lib/store.js";
import { ChatStream } from "./ChatStream.js";

/**
 * A shared conversation, read-only.
 *
 * Deliberately renders through the SAME ChatStream and VerseCard components as a
 * live conversation, hydrated into the same store — reusing them is what stops
 * this view from quietly rotting as the live UI evolves.
 */
export function SharedConversationView({ id }: { id: string }): JSX.Element {
  const t = useT();
  const hydrate = useJevan((s) => s.hydrate);
  const reset = useJevan((s) => s.reset);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [title, setTitle] = useState("");

  useEffect(() => {
    let cancelled = false;
    void getShare(id)
      .then((conversation) => {
        if (cancelled) return;
        hydrate(conversation.messages);
        setTitle(conversation.title);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [id, hydrate]);

  if (state === "loading") {
    return <p className="column px-4 py-16 text-[rgb(var(--ink-muted))]">{t("shared.loading")}</p>;
  }

  if (state === "missing") {
    return (
      <div className="column px-4 py-16">
        <h2 className="font-serif text-xl">{t("shared.notHere")}</h2>
        <p className="mt-2 text-[rgb(var(--ink-muted))]">
          {t("shared.expired")}
        </p>
        <a href="/" className="mt-4 inline-block text-[rgb(var(--accent-deep))] underline underline-offset-4">
          {t("shared.startYourOwn")}
        </a>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="column px-4 pt-5">
        <p className="rounded-lg border border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken))] px-3 py-2 text-sm text-[rgb(var(--ink-muted))]">
          {t("shared.banner", {
            titled: title.length > 0 ? t("shared.titled", { title }) : "",
            start: t("shared.startYourOwn"),
          })}{" "}
          <button
            type="button"
            onClick={() => {
              reset();
              window.history.pushState({}, "", "/");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }}
            className="text-[rgb(var(--accent-deep))] underline underline-offset-4"
          >
            {t("shared.startYourOwn")}
          </button>
        </p>
      </div>
      <ChatStream />
    </div>
  );
}
