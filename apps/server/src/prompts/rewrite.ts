import { REWRITE_CONTEXT_TURNS, type ChatTurn } from "@jevan/shared";
import type { LlmMessage } from "../services/llm.js";

/**
 * Query rewriting — the step that makes follow-up questions retrievable.
 *
 * "what about the second one" embeds to nothing useful: there is no lexical or
 * semantic signal in it, so the hybrid search returns noise and the answer that
 * follows is confidently about the wrong verse. Resolving it against the last
 * few turns first ("what does 2.48 mean") is the difference between a
 * conversation and a series of unrelated searches.
 *
 * This output is NEVER shown to the user as prose — it is fed to the embedder
 * and reported in the `rewrite` event purely for transparency. So the only
 * quality bar is retrieval usefulness, and the only formatting requirement is
 * that the model emit the query and nothing else. It runs on the fast model,
 * where latency matters far more than eloquence, and `ANAPHORA_RE` skips the
 * call entirely when the query is already standalone.
 */

/**
 * Assistant turns are Jeewan's full answers and can run to a thousand tokens
 * each. Only the referents matter for pronoun resolution — which verses and
 * names were on the table — and those appear early. Clipping keeps the fast
 * model's prompt small, which is the whole point of using it.
 */
const MAX_ASSISTANT_CHARS = 700;
const MAX_USER_CHARS = 400;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()} […]`;
}

const SYSTEM = `You rewrite the last message of a conversation about the Bhagavad Gita into a standalone search query.

Resolve every pronoun, demonstrative and piece of ellipsis against the conversation: "it", "this", "that word", "the second one", "he", "there", "tell me more", "why", "go on". The result must make complete sense to someone who has not read the conversation.

Rules:
- Keep the user's own words and language wherever they still work. This is a rewrite, not a translation into your own phrasing.
- Add only what the conversation itself supplies. Never introduce a verse number, a name or a topic that does not appear above.
- Carry verse references through exactly as written, and spell out which one an ordinal points at: "the second one" becomes that actual reference.
- If the last message is already self-contained, output it unchanged.
- Never answer the question, never explain, never comment on what you did.
- One line. No quotation marks, no label, no preamble, no trailing punctuation beyond what the query needs.

Output the rewritten query and nothing else.

Example. Conversation: user asked about 2.47, then Jeewan explained acting without attachment to results. Last message: "and the next verse?" Output: what does 2.48 say about equanimity in success and failure

Example. Conversation: Jeewan described Arjuna's collapse at the start of chapter 1. Last message: "why did he do that" Output: why did Arjuna collapse and refuse to fight at the start of chapter 1

Example. Last message with no prior conversation: "what is karma yoga" Output: what is karma yoga`;

/**
 * `history` arrives newest-last. Only the final REWRITE_CONTEXT_TURNS entries
 * are consulted: anaphora reaches back a turn or two in practice, and a longer
 * window mostly adds older referents for the model to mistakenly resolve
 * against — it makes rewrites worse, not just slower.
 */
export function buildRewriteMessages(history: ChatTurn[], query: string): LlmMessage[] {
  const recent =
    history.length > REWRITE_CONTEXT_TURNS ? history.slice(-REWRITE_CONTEXT_TURNS) : history;

  const transcript = recent
    .map((turn) =>
      turn.role === "assistant"
        ? `Jeewan: ${clip(turn.content, MAX_ASSISTANT_CHARS)}`
        : `User: ${clip(turn.content, MAX_USER_CHARS)}`,
    )
    .filter((line) => !/^(?:Jeewan|User): $/.test(line));

  const conversation =
    transcript.length > 0 ? transcript.join("\n") : "(no earlier conversation)";

  return [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Conversation:\n${conversation}\n\nLast message: ${query.replace(/\s+/g, " ").trim()}\n\nRewritten query:`,
    },
  ];
}
