import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";

const KEY = "jevan.theme"; // the same key index.html reads before first paint

function read(): { theme: Theme; explicit: boolean } {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === "dark" || stored === "light") return { theme: stored, explicit: true };
  } catch {
    /* private mode */
  }
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  return { theme: dark ? "dark" : "light", explicit: false };
}

/** Must match --surface in index.css for each mode. */
const CHROME_COLOR: Record<Theme, string> = { light: "#FFFCF6", dark: "#2B241E" };

/**
 * Keep the mobile browser chrome in step with a MANUAL theme choice.
 *
 * index.html ships two media-scoped theme-color tags, which is correct until the
 * reader overrides the OS preference in-app — at that point the media query is
 * still matching the OS and the bar goes out of sync with the page. Writing an
 * unscoped tag wins over both.
 */
function syncChrome(theme: Theme): void {
  const id = "theme-color-active";
  let tag = document.querySelector<HTMLMetaElement>(`meta#${id}`);
  if (tag === null) {
    tag = document.createElement("meta");
    tag.id = id;
    tag.name = "theme-color";
    document.head.appendChild(tag);
  }
  tag.content = CHROME_COLOR[theme];
}

export function useTheme(): { theme: Theme; setTheme: (t: Theme) => void; toggle: () => void } {
  const [state, setState] = useState(read);

  useEffect(() => {
    document.documentElement.dataset["theme"] = state.theme;
    syncChrome(state.theme);
  }, [state.theme]);

  // Follow the OS only while the reader has never chosen explicitly.
  useEffect(() => {
    if (state.explicit) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent): void =>
      setState({ theme: e.matches ? "dark" : "light", explicit: false });
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [state.explicit]);

  const setTheme = useCallback((theme: Theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* private mode — the class still applies for this session */
    }
    setState({ theme, explicit: true });
  }, []);

  const toggle = useCallback(() => {
    setState((s) => {
      const next: Theme = s.theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* ignore */
      }
      return { theme: next, explicit: true };
    });
  }, []);

  return { theme: state.theme, setTheme, toggle };
}
