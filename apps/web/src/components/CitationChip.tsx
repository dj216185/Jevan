import { useCallback } from "react";
import { useJevan } from "../lib/store.js";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion.js";
import { useT } from "../i18n/index.js";

interface Props {
  ref_: string;
  known: boolean;
}

export function CitationChip({ ref_, known }: Props): JSX.Element {
  const setLinkedRef = useJevan((s) => s.setLinkedRef);
  const lit = useJevan((s) => s.litRefs.has(ref_));
  const reduced = usePrefersReducedMotion();
  const t = useT();

  const onActivate = useCallback(() => {
    setLinkedRef(ref_);
    document.getElementById(`verse-card-${ref_}`)?.scrollIntoView({
      block: "center",
      behavior: reduced ? "auto" : "smooth",
    });
  }, [ref_, setLinkedRef, reduced]);

  if (!known) return <span className="font-medium tabular-nums">{ref_}</span>;

  return (
    <button
      type="button"
      className="citation-chip"
      data-lit={lit ? "true" : "false"}
      onClick={onActivate}
      aria-label={t("verse.jumpTo", { ref: ref_ })}
      title={t("verse.named", { ref: ref_ })}
    >
      {ref_}
    </button>
  );
}
