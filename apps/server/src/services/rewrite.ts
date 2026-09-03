import { ANAPHORA_RE, REWRITE_CONTEXT_TURNS, type ChatTurn } from "@jevan/shared";
import { log } from "../logger.js";
import { now } from "../lib/timings.js";
import { buildRewriteMessages } from "../prompts/rewrite.js";
import { getLlm } from "./llm.js";

export interface RewriteResult {
  original: string;
  rewritten: string;
  skipped: boolean;
  ms: number;
}

/** A refusal or a preamble instead of a bare query. */
const NOT_A_QUERY =
  /^(i\s|sure|certainly|here('| i)s|the rewritten|rewritten query|as an ai|i cannot|i can't)/i;

/**
 * Resolve pronouns and ellipsis against recent turns — but skip the network call
 * entirely when there is nothing to resolve.
 *
 * Most turns are already standalone, and a rewrite round trip on those is pure
 * added latency in front of the user's first token. The regex pre-check is the
 * cheapest possible gate.
 */
export async function rewriteQuery(args: {
  query: string;
  history: ChatTurn[];
  signal?: AbortSignal;
}): Promise<RewriteResult> {
  const started = now();
  const original = args.query.trim();
  const skip = (): RewriteResult => ({
    original,
    rewritten: original,
    skipped: true,
    ms: now() - started,
  });

  if (args.history.length === 0) return skip();
  if (!ANAPHORA_RE.test(original)) return skip();

  // Long and concrete: an anaphor inside a fully-specified question does not
  // need resolving ("How does the idea that action binds us relate to duty?").
  const words = original.split(/\s+/).filter(Boolean);
  if (words.length >= 12 && !/^(what about|and|tell me more|go on|why|how so)\b/i.test(original)) {
    return skip();
  }

  const recent = args.history.slice(-REWRITE_CONTEXT_TURNS * 2);

  try {
    const llm = getLlm();
    const { text } = await llm.complete({
      messages: buildRewriteMessages(recent, original),
      model: llm.fastModel,
      maxTokens: 80,
      temperature: 0,
      ...(args.signal ? { signal: args.signal } : {}),
    });

    const candidate = text.trim().replace(/^["'`]|["'`]$/g, "").trim();

    // Guard the output. A bad rewrite is worse than no rewrite, because it
    // silently retrieves for a question the reader did not ask.
    const tooLong = candidate.length > original.length * 3 + 40;
    if (candidate.length === 0 || tooLong || NOT_A_QUERY.test(candidate)) {
      log.debug("rewrite rejected, falling back to the original", { candidate });
      return { original, rewritten: original, skipped: false, ms: now() - started };
    }

    return { original, rewritten: candidate, skipped: false, ms: now() - started };
  } catch (err) {
    // A rewrite failure must never fail the turn — it is an optimisation.
    log.warn("rewrite failed, using the original query", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { original, rewritten: original, skipped: false, ms: now() - started };
  }
}
