import {
  TARGET_CITATION_PATH_MS,
  TARGET_FIRST_TOKEN_MS,
  TARGET_SOURCES_MS,
  type EvalResponse,
} from "@jevan/shared";
import { useState } from "react";
import { runEval } from "../lib/rpc.js";
import { selectLastAssistant, useJevan } from "../lib/store.js";

/** Which timing keys are held to which target. */
const TARGETS: Record<string, number> = {
  sources: TARGET_SOURCES_MS,
  firstToken: TARGET_FIRST_TOKEN_MS,
  search: TARGET_CITATION_PATH_MS,
};

export function DebugPanel(): JSX.Element | null {
  const open = useJevan((s) => s.debugOpen);
  const debug = useJevan((s) => s.debug);
  const health = useJevan((s) => s.health);
  const last = useJevan(selectLastAssistant);
  const [evalResult, setEvalResult] = useState<EvalResponse | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);

  if (!open) return null;

  const citedRefs = new Set((last?.citations ?? []).map((c) => c.ref));
  const fabricated = debug.usage?.fabricatedRefs ?? [];
  const maxMs = Math.max(1, ...Object.values(debug.timings));

  return (
    <aside className="fixed bottom-0 right-0 z-30 max-h-[70vh] w-full max-w-[30rem] overflow-y-auto border-l border-t border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-sunken))] p-3 font-mono text-[11px] text-[rgb(var(--ink-muted))] shadow-lift">
      <h2 className="mb-2 text-[rgb(var(--ink))]">debug · ⌘/ to close</h2>

      {/* The single most important correctness signal in the app: the model tried
          to cite something that was not retrieved, and the server stripped it. */}
      {fabricated.length > 0 ? (
        <p className="mb-2 rounded border border-[rgb(var(--danger))] bg-[rgb(var(--danger)/0.1)] p-2 text-[rgb(var(--danger))]">
          FABRICATED REFS STRIPPED: {fabricated.join(", ")} — the model cited verses that were not
          retrieved. Chips were withheld.
        </p>
      ) : null}

      <dl className="mb-3 grid grid-cols-[9rem_1fr] gap-x-2">
        <dt>strategy</dt>
        <dd className="text-[rgb(var(--ink))]">{debug.strategy ?? "—"}</dd>
        <dt>weak</dt>
        <dd className={debug.weak ? "text-[rgb(var(--danger))]" : ""}>{String(debug.weak)}</dd>
        {/* Per-request truth from the stage detail... */}
        <dt>embedding (request)</dt>
        <dd>{debug.stageDetails.embedding ?? "skipped"}</dd>
        <dt>search (request)</dt>
        <dd>{debug.stageDetails.searching ?? "—"}</dd>
        {/* ...versus current configuration truth from /api/health. */}
        <dt>embedding (current)</dt>
        <dd>{health?.embedding.activePath ?? "?"}</dd>
        <dt>sparse arm (current)</dt>
        <dd>{health?.qdrant.sparseArmMode ?? "?"}</dd>
        <dt>rewritten</dt>
        <dd className="break-words">
          {debug.rewritten === null
            ? "— (no anaphora, call skipped)"
            : `${debug.original ?? ""} → ${debug.rewritten}`}
        </dd>
        <dt>tokens</dt>
        <dd>
          {debug.usage === null
            ? "—"
            : `${debug.usage.promptTokens} + ${debug.usage.completionTokens} = ${debug.usage.totalTokens} (${debug.usage.model})`}
        </dd>
      </dl>

      <h3 className="mb-1 text-[rgb(var(--ink))]">timings</h3>
      <ul className="mb-3 flex flex-col gap-0.5">
        {Object.entries(debug.timings).map(([k, ms]) => {
          const target = TARGETS[k];
          const missed = target !== undefined && ms > target;
          return (
            <li key={k} className="flex items-center gap-2">
              <span className="w-20 shrink-0">{k}</span>
              <span className="h-2 flex-1 bg-[rgb(var(--ink)/0.07)]">
                <span
                  className={
                    "block h-full " +
                    (missed ? "bg-[rgb(var(--danger))]" : "bg-[rgb(var(--ink)/0.35)]")
                  }
                  style={{ width: `${Math.min(100, (ms / maxMs) * 100)}%` }}
                />
              </span>
              <span className="w-16 shrink-0 text-right tabular-nums">
                {Math.round(ms)}ms{target !== undefined ? `/${target}` : ""}
              </span>
            </li>
          );
        })}
        {Object.keys(debug.timings).length === 0 ? <li>—</li> : null}
      </ul>

      <h3 className="mb-1 text-[rgb(var(--ink))]">hits ({debug.verses.length})</h3>
      <table className="mb-3 w-full">
        <thead className="text-[rgb(var(--ink-faint))]">
          <tr>
            <th className="text-left">#</th>
            <th className="text-left">ref</th>
            <th className="text-right">score</th>
            <th className="text-left">arm</th>
            <th className="text-left">cited</th>
          </tr>
        </thead>
        <tbody>
          {debug.verses.map((v, i) => (
            <tr key={v.ref}>
              <td>{i + 1}</td>
              <td className="tabular-nums">{v.ref}</td>
              <td className="text-right tabular-nums">{v.score.toFixed(4)}</td>
              <td>{v.via}</td>
              <td>{citedRefs.has(v.ref) ? "✓" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <button
        type="button"
        disabled={evalBusy}
        onClick={() => {
          setEvalBusy(true);
          void runEval()
            .then(setEvalResult)
            .catch(() => setEvalResult(null))
            .finally(() => setEvalBusy(false));
        }}
        className="rounded border border-[rgb(var(--rule-strong))] px-2 py-1 hover:text-[rgb(var(--ink))] disabled:opacity-50"
      >
        {evalBusy ? "running 20-query gold set…" : "run /api/eval"}
      </button>
      {evalResult !== null ? (
        <p className="mt-2 text-[rgb(var(--ink))]">
          recall@5 {evalResult.summary.recallAt5.toFixed(3)} · MRR {evalResult.summary.mrr.toFixed(3)}{" "}
          · strategy {(evalResult.summary.strategyAccuracy * 100).toFixed(0)}% · citation path{" "}
          {Math.round(evalResult.summary.citationPathMeanMs)}ms
        </p>
      ) : null}

      {health !== null && health.warnings.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-1 text-[rgb(var(--danger))]">
          {health.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}
    </aside>
  );
}
