import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import {
  EvalQuerySchema,
  type EvalCaseResult,
  type EvalResponse,
} from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { now } from "../lib/timings.js";
import { GOLD_SET } from "../eval/goldset.js";
import { classifyIntent, retrieve } from "../services/retrieve.js";
import { sparseArmMode } from "../services/qdrant.js";

const mean = (xs: number[]): number =>
  xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}

/**
 * Fixed gold set, honest metrics, and the thresholds echoed back — so a
 * retrieval change is attributable rather than a vibe.
 */
export const evalRoutes = new Hono().get("/", validate("query", EvalQuerySchema), async (c) => {
  const { only } = c.req.valid("query");
  const cases = only !== undefined ? GOLD_SET.filter((g) => g.id === only) : GOLD_SET;
  const results: EvalCaseResult[] = [];

  // Sequential on purpose: concurrent runs contend on the embedding provider and
  // on Qdrant, which would make the per-case timings meaningless.
  for (const g of cases) {
    const started = now();
    try {
      const result = await retrieve({ query: g.query, sessionId: "eval" });
      const ranked = result.verses.map((v) => v.ref);
      const top5 = ranked.slice(0, 5);
      const goldInTop5 = g.goldRefs.filter((ref) => top5.includes(ref));
      const firstGoldRank = ranked.findIndex((ref) => g.goldRefs.includes(ref));

      results.push({
        id: g.id,
        query: g.query,
        expectedStrategy: g.expectedStrategy,
        actualStrategy: result.strategy,
        strategyCorrect: result.strategy === g.expectedStrategy,
        goldRefs: [...g.goldRefs],
        retrievedRefs: ranked,
        hitAt5: goldInTop5.length > 0,
        recallAt5: g.goldRefs.length === 0 ? 0 : goldInTop5.length / g.goldRefs.length,
        reciprocalRank: firstGoldRank === -1 ? 0 : 1 / (firstGoldRank + 1),
        topScore: result.topScore,
        weak: result.weak,
        ms: now() - started,
        embeddingPath: result.embeddingPath,
      });
    } catch (err) {
      log.error("eval case failed", {
        id: g.id,
        error: err instanceof Error ? err.message : String(err),
      });
      results.push({
        id: g.id,
        query: g.query,
        expectedStrategy: g.expectedStrategy,
        actualStrategy: classifyIntent(g.query),
        strategyCorrect: false,
        goldRefs: [...g.goldRefs],
        retrievedRefs: [],
        hitAt5: false,
        recallAt5: 0,
        reciprocalRank: 0,
        topScore: 0,
        weak: true,
        ms: now() - started,
        embeddingPath: "skipped",
      });
    }
  }

  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const citationCases = results.filter((r) => r.actualStrategy === "citation");

  const body: EvalResponse = {
    cases: results,
    summary: {
      n: results.length,
      recallAt5: mean(results.map((r) => r.recallAt5)),
      mrr: mean(results.map((r) => r.reciprocalRank)),
      strategyAccuracy: mean(results.map((r) => (r.strategyCorrect ? 1 : 0))),
      meanMs: mean(times),
      p95Ms: percentile(times, 95),
      citationPathMeanMs: mean(citationCases.map((r) => r.ms)),
      weakRate: mean(results.map((r) => (r.weak ? 1 : 0))),
    },
    thresholds: { ...env.weakThresholds },
    embeddingPath: results.find((r) => r.embeddingPath !== "skipped")?.embeddingPath ?? "skipped",
    sparseArmMode: sparseArmMode(),
    ranAt: Date.now(),
  };
  return c.json(body);
});
