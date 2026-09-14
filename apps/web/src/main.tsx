import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { t } from "./i18n/index.js";
import { useJevan } from "./lib/store.js";
import "./index.css";
import "./styles/manuscript.css";

/**
 * A crash must never be a blank white screen — that is the one failure mode with
 * no recovery path for the reader.
 */
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Jeewan crashed", error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    // Class component: no hooks. The crash screen reads the language off a
    // one-shot store snapshot — it does not need to react to toggles.
    const lang = useJevan.getState().lang;
    return (
      <div className="column px-4 py-20">
        <h1 className="font-serif text-xl">{t(lang, "crash.title")}</h1>
        <p className="mt-2 text-[rgb(var(--ink-muted))]">{t(lang, "crash.body")}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded border border-[rgb(var(--accent))] px-3 py-1.5 text-[rgb(var(--accent))]"
        >
          {t(lang, "crash.reload")}
        </button>
      </div>
    );
  }
}

const container = document.getElementById("root");
if (container === null) throw new Error("#root is missing from index.html");

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
