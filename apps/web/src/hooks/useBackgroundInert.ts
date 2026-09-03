import { useEffect, type RefObject } from "react";

/** Makes siblings of an open modal inert while preserving their prior state. */
export function useBackgroundInert(open: boolean, dialog: RefObject<HTMLElement>): void {
  useEffect(() => {
    const node = dialog.current;
    const root = document.getElementById("root");
    if (!open || node === null || root === null) return;

    let branch: HTMLElement = node;
    const siblings: HTMLElement[] = [];
    while (branch.parentElement !== null) {
      const parent = branch.parentElement;
      siblings.push(...Array.from(parent.children).filter((child): child is HTMLElement => child instanceof HTMLElement && child !== branch));
      if (parent === root) break;
      branch = parent;
    }
    const previous = siblings.map((element) => ({ element, inert: element.inert, ariaHidden: element.getAttribute("aria-hidden") }));
    for (const { element } of previous) {
      element.inert = true;
      element.setAttribute("aria-hidden", "true");
    }
    return () => {
      for (const state of previous) {
        state.element.inert = state.inert;
        if (state.ariaHidden === null) state.element.removeAttribute("aria-hidden");
        else state.element.setAttribute("aria-hidden", state.ariaHidden);
      }
    };
  }, [open, dialog]);
}
