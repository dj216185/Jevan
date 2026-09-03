import { useEffect } from "react";
import { useJevan } from "../lib/store.js";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

/** ⌘K palette, ⌘/ debug, Escape closes. */
export function useHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey;
      const store = useJevan.getState();

      if (e.key === "Escape") {
        if (store.paletteOpen) store.setPaletteOpen(false);
        else if (store.navOpen) store.setNavOpen(false);
        else if (store.railOpen) store.setRailOpen(false);
        else if (store.memoryOpen) store.setMemoryOpen(false);
        else if (store.debugOpen) store.toggleDebug();
        return;
      }

      // Everything below is a chord; ignore plain typing in a field.
      if (!mod) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault(); // or the browser opens its own search bar
        store.setPaletteOpen(!store.paletteOpen);
        return;
      }
      if (e.key === "/") {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        store.toggleDebug();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
