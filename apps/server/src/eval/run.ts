/**
 * CLI harness for the retrieval gold set.
 *
 *   pnpm --filter @jevan/server eval
 *   pnpm --filter @jevan/server eval -- --only citation-247
 *
 * Same code path as GET /api/eval, but printed as a table you can diff between
 * runs. Retrieval changes should be argued with this output, not with vibes.
 *
 * Exits non-zero when a target is missed, so it can gate CI if you want it to.
 */
import {
  TARGET_CITATION_PATH_MS,
  TARGET_SOURCES_MS,
  compareRefs,
  type EvalCaseResult,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { GOLD_SET } from "./goldset.js";
import { qdrantBoot, sparseArmMode } from "../services/qdrant.js";
import { warmEmbedders } from "../services/embed.js";
import { classifyIntent, retrieve } from "../services/retrieve.js";
import { now } from "../lib/timings.js";

function arg(name: string): string | undefined {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i !== -1) return process.argv[i + 1] ?? "";
  const inline = process.argv.find((a) => a.startsWith(`${flag}=`));
  return inline?.slice(flag.length + 1);
}

function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

function padLeft(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : " ".repeat(n - s.length) + s;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}

async function main(): Promise<void> {
  const only = arg("only");
  const cases = only ? GOLD_SET.filter((c) => c.id === only) : GOLD_SET;

  if (cases.length === 0) {
    console.error(
      `No gold case matched --only=${only}. Known ids:\n  ${GOLD_SET.map((c) => c.id).join("\n  ")}`,
    );
    process.exit(2);
  }

  // Boot the same way the server does, so the numbers are comparable.
  const boot = await Promise.allSettled([qdrantBoot(), warmEmbedders()]);
  for (const r of boot) {
    if (r.status === "rejected") {
      log.warn("eval: boot step failed, continuing degraded", {
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      });
    }
  }

  const results: EvalCaseResult[] = [];

  // Sequential on purpose: concurrent runs contend on the embedding provider
  // and on Qdrant, which would make the per-case timings meaningless.
  for (const c of cases) {
    const started = now();
    let result;
    try {
      result = await retrieve({ query: c.query, sessionId: "eval-harness" });
    } catch (err) {
      log.error("eval: case threw", {
        id: c.id,
        error: err instanceof Error ? err.message : String(err),
      });
      results.push({
        id: c.id,
        query: c.query,
        expectedStrategy: c.expectedStrategy,
        actualStrategy: classifyIntent(c.query),
        strategyCorrect: false,
        goldRefs: [...c.goldRefs],
        retrievedRefs: [],
        hitAt5: false,
        recallAt5: 0,
        reciprocalRank: 0,
        topScore: 0,
        weak: true,
        ms: now() - started,
        embeddingPath: "skipped",
      });
      continue;
    }

    const ranked = result.verses.map((v) => v.ref);
    const top5 = ranked.slice(0, 5);
    const goldInTop5 = c.goldRefs.filter((g) => top5.includes(g));
    const firstGoldRank = ranked.findIndex((r) => c.goldRefs.includes(r));

    results.push({
      id: c.id,
      query: c.query,
      expectedStrategy: c.expectedStrategy,
      actualStrategy: result.strategy,
      strategyCorrect: result.strategy === c.expectedStrategy,
      goldRefs: [...c.goldRefs],
      retrievedRefs: ranked,
      hitAt5: goldInTop5.length > 0,
      recallAt5: c.goldRefs.length === 0 ? 0 : goldInTop5.length / c.goldRefs.length,
      reciprocalRank: firstGoldRank === -1 ? 0 : 1 / (firstGoldRank + 1),
      topScore: result.topScore,
      weak: result.weak,
      ms: now() - started,
      embeddingPath: result.embeddingPath,
    });
  }

  /* ─────────────────────────── report ─────────────────────────── */

  const n = results.length;
  const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
  const recallAt5 = mean(results.map((r) => r.recallAt5));
  const mrr = mean(results.map((r) => r.reciprocalRank));
  const strategyAccuracy = mean(results.map((r) => (r.strategyCorrect ? 1 : 0)));
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const citationCases = results.filter((r) => r.actualStrategy === "citation");

  console.log("");
  console.log(
    `${pad("case", 22)}${pad("strategy", 22)}${padLeft("R@5", 6)}${padLeft("RR", 7)}${padLeft("top", 8)}${padLeft("ms", 7)}  gold → retrieved@5`,
  );
  console.log("─".repeat(118));

  for (const r of results) {
    const strategy = r.strategyCorrect
      ? r.actualStrategy
      : `${r.actualStrategy} (want ${r.expectedStrategy})`;
    const flag = r.hitAt5 ? " " : "✗";
    const weak = r.weak ? " ~weak" : "";
    console.log(
      `${flag}${pad(r.id, 21)}${pad(strategy, 22)}` +
        `${padLeft(r.recallAt5.toFixed(2), 6)}${padLeft(r.reciprocalRank.toFixed(3), 7)}` +
        `${padLeft(r.topScore.toFixed(4), 8)}${padLeft(Math.round(r.ms).toString(), 7)}  ` +
        `${[...r.goldRefs].sort(compareRefs).join(",")} → ${r.retrievedRefs.slice(0, 5).join(",") || "—"}${weak}`,
    );
  }

  const citationMean = mean(citationCases.map((r) => r.ms));
  console.log("─".repeat(118));
  console.log(`n=${n}  recall@5=${recallAt5.toFixed(3)}  MRR=${mrr.toFixed(3)}  ` +
    `strategy=${(strategyAccuracy * 100).toFixed(0)}%  ` +
    `mean=${Math.round(mean(times))}ms  p95=${Math.round(percentile(times, 95))}ms  ` +
    `citation-path mean=${Math.round(citationMean)}ms`);
  console.log(
    `embedding=${results[0]?.embeddingPath ?? "n/a"}  sparse=${sparseArmMode()}  ` +
      `thresholds=${JSON.stringify(env.weakThresholds)}`,
  );
  console.log("");

  // Targets. Only enforced when the whole set ran — a single-case run is a
  // debugging tool, not a gate.
  if (only) return;

  const failures: string[] = [];
  if (citationCases.length > 0 && citationMean > TARGET_CITATION_PATH_MS) {
    failures.push(
      `citation path mean ${Math.round(citationMean)}ms exceeds the ${TARGET_CITATION_PATH_MS}ms target`,
    );
  }
  const nonCitationMean = mean(results.filter((r) => r.actualStrategy !== "citation").map((r) => r.ms));
  if (nonCitationMean > TARGET_SOURCES_MS) {
    failures.push(
      `retrieval mean ${Math.round(nonCitationMean)}ms exceeds the ${TARGET_SOURCES_MS}ms sources target`,
    );
  }
  const missed = results.filter((r) => !r.hitAt5).map((r) => r.id);
  if (missed.length > 0) failures.push(`no gold ref in top 5 for: ${missed.join(", ")}`);

  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL  ${f}`);
    process.exitCode = 1;
  } else {
    console.log("All gold cases hit in the top 5 and all latency targets met.");
  }
}

main().catch((err: unknown) => {
  log.error("eval harness crashed", {
    error: err instanceof Error ? (err.stack ?? err.message) : String(err),
  });
  process.exit(1);
});
