/**
 * The LLM boundary.
 *
 * DeepInfra, Groq, Anthropic, and Rewind sit behind one interface. DeepInfra is
 * the default and is called directly through its OpenAI-compatible HTTP API;
 * no proxy receives the prompt or API key.
 *
 * The API key never leaves this process. The browser talks to /api/chat and the
 * server does the upstream call, so a key cannot be scraped out of the bundle.
 */

import Groq from "groq-sdk";
import type { HealthResponse } from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";

/* ────────────────────────────── Wire-free types ───────────────────────────── */

/**
 * A prompt turn. Intentionally narrower than either vendor's message type:
 * nothing in this app sends images, tool calls, or content-part arrays, and a
 * narrow shape is what lets `buildJevanMessages` stay provider-agnostic.
 */
export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Token accounting as the provider reported it. Distinct from shared `Usage`,
 * which is the wire shape and additionally carries `fabricatedRefs` — a fact
 * only the route knows, after validating citations against the retrieved set.
 */
export interface LlmUsage {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmStreamOptions {
  messages: LlmMessage[];
  signal?: AbortSignal;
  maxTokens?: number;
  temperature?: number;
  model?: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  readonly fastModel: string;
  readonly configured: boolean;
  stream(opts: LlmStreamOptions): AsyncGenerator<string, LlmUsage, void>;
  complete(opts: LlmStreamOptions): Promise<{ text: string; usage: LlmUsage }>;
}

/* ──────────────────────────────── Error types ─────────────────────────────── */

/** 429. `retryAfterMs` is what the route puts in front of the user. */
export class LlmRateLimitedError extends Error {
  readonly retryAfterMs: number;

  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.name = "LlmRateLimitedError";
    this.retryAfterMs = retryAfterMs;
  }
}

/** No key, or the provider rejected the key (401/403). Reported by /api/health. */
export class LlmUnconfiguredError extends Error {
  constructor(message = "No LLM provider is configured") {
    super(message);
    this.name = "LlmUnconfiguredError";
  }
}

/**
 * The caller went away. `name` is "AbortError" on purpose: the route may either
 * check `instanceof LlmAbortedError` or use the platform idiom
 * (`err.name === "AbortError"`), and both must work. An abort is NOT a failure —
 * it is never recorded in health and the route emits no `error` event for it.
 */
export class LlmAbortedError extends Error {
  constructor(message = "LLM request aborted by the client") {
    super(message);
    this.name = "AbortError";
  }
}

/**
 * True for every shape an abort can take here: our own error, a DOM/undici
 * AbortError, groq-sdk's APIUserAbortError (which does NOT set `name`), or any
 * error at all raised while the caller's signal is already aborted — a socket
 * teardown we caused ourselves must not be logged as an upstream fault.
 */
/**
 * Read the signal behind a function boundary.
 *
 * A signal can flip to aborted at any point during a stream, but TypeScript's
 * control-flow analysis narrows `signal.aborted` from an earlier guard and then
 * believes a later re-check is dead code. Reading it through a call resets that
 * narrowing, which is exactly what we want for genuinely mutable external state.
 */
export function isAborted(signal?: AbortSignal): boolean {
  return signal?.aborted ?? false;
}

export function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (err instanceof LlmAbortedError) return true;
  if (signal?.aborted === true) return true;
  if (typeof err !== "object" || err === null) return false;
  const name = (err as { name?: unknown }).name;
  if (name === "AbortError" || name === "APIUserAbortError") return true;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && /request was aborted/i.test(message);
}

/* ───────────────────────────── Small utilities ────────────────────────────── */

const RETRY_AFTER_DEFAULT_MS = 5_000;
const RETRY_AFTER_MAX_MS = 120_000;
const MAX_ERROR_DETAIL_CHARS = 400;

function clampRetryAfter(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return RETRY_AFTER_DEFAULT_MS;
  return Math.min(Math.round(ms), RETRY_AFTER_MAX_MS);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function statusOf(err: unknown): number | null {
  const status = asRecord(err)?.["status"];
  return typeof status === "number" ? status : null;
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message !== "") return err.message;
  const message = asRecord(err)?.["message"];
  return typeof message === "string" && message !== "" ? message : String(err);
}

/**
 * groq-sdk exposes response headers as a case-insensitive proxy over a plain
 * object, so plain indexing is correct here — there is no Headers instance.
 */
function headerOf(err: unknown, name: string): string | null {
  const headers = asRecord(err)?.["headers"];
  if (headers === null || typeof headers !== "object") return null;
  const value = (headers as Record<string, unknown>)[name];
  return typeof value === "string" ? value : null;
}

/** `Retry-After` is either delta-seconds (possibly fractional) or an HTTP date. */
function retryAfterMsFromHeader(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) return clampRetryAfter(seconds * 1000);
  const at = Date.parse(trimmed);
  if (!Number.isNaN(at)) return clampRetryAfter(at - Date.now());
  return null;
}

/**
 * Groq's free tier frequently omits `retry-after` and puts the delay in the
 * body prose instead: "…Please try again in 7.5s" / "…in 1m52.86s". Only the
 * text after that phrase is scanned, so the token counts quoted earlier in the
 * same message (Limit 6000, Used 6000, …) cannot be misread as a duration.
 */
function retryAfterMsFromMessage(message: string): number | null {
  const marker = "try again in";
  const at = message.toLowerCase().indexOf(marker);
  if (at < 0) return null;
  const scope = message.slice(at + marker.length, at + marker.length + 40);
  const re = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/gi;
  let total = 0;
  let matched = false;
  for (let m = re.exec(scope); m !== null; m = re.exec(scope)) {
    const rawValue = m[1];
    const rawUnit = m[2];
    if (rawValue === undefined || rawUnit === undefined) continue;
    const value = Number(rawValue);
    if (!Number.isFinite(value)) continue;
    matched = true;
    switch (rawUnit.toLowerCase()) {
      case "ms":
        total += value;
        break;
      case "s":
        total += value * 1_000;
        break;
      case "m":
        total += value * 60_000;
        break;
      default:
        total += value * 3_600_000;
        break;
    }
  }
  return matched ? clampRetryAfter(total) : null;
}

/** Status -> typed error. Shared by both providers so the mapping cannot drift. */
function toLlmError(args: {
  provider: string;
  status: number | null;
  message: string;
  retryAfter: string | null;
}): Error {
  const { provider, status, message, retryAfter } = args;
  const detail = message.slice(0, MAX_ERROR_DETAIL_CHARS);

  if (status === 429) {
    const ms =
      retryAfterMsFromHeader(retryAfter) ??
      retryAfterMsFromMessage(message) ??
      RETRY_AFTER_DEFAULT_MS;
    return new LlmRateLimitedError(
      detail === "" ? `${provider} rate limit reached` : detail,
      ms,
    );
  }
  if (status === 401 || status === 403) {
    return new LlmUnconfiguredError(
      `${provider} rejected the API key (${status}): ${detail}`,
    );
  }
  if (detail !== "") return new Error(detail);
  return new Error(
    status === null
      ? `${provider} request failed`
      : `${provider} request failed with status ${status}`,
  );
}

function emptyUsage(model: string): LlmUsage {
  return { model, promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

/* ─────────────────────────────── Groq provider ────────────────────────────── */

/**
 * Groq's payload is OpenAI-shaped, but a `{ role: "system"|"user"|"assistant" }`
 * union is not assignable to its per-role message union — TypeScript will not
 * distribute the role across the members. Narrowing per message fixes that
 * without importing a vendor type into our own signatures.
 */
function toGroqMessages(messages: LlmMessage[]) {
  return messages.map((m) => {
    switch (m.role) {
      case "system":
        return { role: "system" as const, content: m.content };
      case "assistant":
        return { role: "assistant" as const, content: m.content };
      default:
        return { role: "user" as const, content: m.content };
    }
  });
}

class GroqProvider implements LlmProvider {
  readonly name = "groq";
  readonly model: string;
  readonly fastModel: string;
  readonly configured: boolean;

  #client: Groq | null = null;
  #lastError: string | null = null;

  constructor() {
    this.model = env.GROQ_MODEL;
    this.fastModel = env.GROQ_FAST_MODEL;
    const apiKey = env.GROQ_API_KEY?.trim() ?? "";
    this.configured = apiKey !== "";
    if (this.configured) {
      // maxRetries: 0 — retry policy belongs to the route, which owns the SSE
      // stream and the user-visible latency budget. A hidden SDK retry would
      // silently double a 429's token spend against a free-tier quota.
      this.#client = new Groq({ apiKey, maxRetries: 0 });
    } else {
      this.#lastError = "GROQ_API_KEY is not set";
    }
  }

  get lastError(): string | null {
    return this.#lastError;
  }

  async *stream(opts: LlmStreamOptions): AsyncGenerator<string, LlmUsage, void> {
    const client = this.#requireClient();
    const model = opts.model ?? this.model;
    if (opts.signal?.aborted === true) throw new LlmAbortedError();

    let usage = emptyUsage(model);

    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: toGroqMessages(opts.messages),
          stream: true,
          max_tokens: opts.maxTokens ?? env.LLM_MAX_TOKENS,
          temperature: opts.temperature ?? env.LLM_TEMPERATURE,
        },
        // The signal is handed to the SDK's *request* options, not merely used
        // to stop our loop. That distinction is the whole point: abandoning the
        // iterator without aborting the HTTP request leaves Groq generating —
        // we would keep paying tokens and burning rate-limit budget for an
        // answer nobody will ever read.
        { signal: opts.signal },
      );

      for await (const chunk of stream) {
        const reported = chunk.x_groq?.usage;
        if (reported !== undefined) {
          // Present only on the final chunk, and not guaranteed even then.
          usage = {
            model: chunk.model === "" ? model : chunk.model,
            promptTokens: finiteNumber(reported.prompt_tokens) ?? 0,
            completionTokens: finiteNumber(reported.completion_tokens) ?? 0,
            totalTokens: finiteNumber(reported.total_tokens) ?? 0,
          };
        }
        const text = chunk.choices[0]?.delta?.content;
        if (text) yield text;
      }
    } catch (err) {
      throw this.#toError(err, opts.signal);
    }

    // groq-sdk's stream iterator swallows AbortError and returns cleanly, so a
    // mid-stream cancellation looks exactly like a completed answer from here.
    // Without this check we would return a zeroed usage as if the turn had
    // finished and the route would emit `done` for an answer that was cut off.
    if (isAborted(opts.signal)) throw new LlmAbortedError();

    this.#lastError = null;
    return usage;
  }

  async complete(
    opts: LlmStreamOptions,
  ): Promise<{ text: string; usage: LlmUsage }> {
    const client = this.#requireClient();
    const model = opts.model ?? this.model;
    if (opts.signal?.aborted === true) throw new LlmAbortedError();

    try {
      const completion = await client.chat.completions.create(
        {
          model,
          messages: toGroqMessages(opts.messages),
          stream: false,
          max_tokens: opts.maxTokens ?? env.LLM_MAX_TOKENS,
          temperature: opts.temperature ?? env.LLM_TEMPERATURE,
        },
        { signal: opts.signal },
      );

      const reported = completion.usage;
      this.#lastError = null;
      return {
        text: completion.choices[0]?.message?.content ?? "",
        usage: {
          model: completion.model === "" ? model : completion.model,
          promptTokens: finiteNumber(reported?.prompt_tokens) ?? 0,
          completionTokens: finiteNumber(reported?.completion_tokens) ?? 0,
          totalTokens: finiteNumber(reported?.total_tokens) ?? 0,
        },
      };
    } catch (err) {
      throw this.#toError(err, opts.signal);
    }
  }

  #requireClient(): Groq {
    const client = this.#client;
    if (client === null) {
      throw new LlmUnconfiguredError(
        "GROQ_API_KEY is not set — get a free key at https://console.groq.com/keys",
      );
    }
    return client;
  }

  #toError(err: unknown, signal: AbortSignal | undefined): Error {
    if (isAbortError(err, signal)) return new LlmAbortedError();
    const mapped = toLlmError({
      provider: this.name,
      status: statusOf(err),
      message: messageOf(err),
      retryAfter: headerOf(err, "retry-after"),
    });
    return this.#record(mapped);
  }

  #record(error: Error): Error {
    this.#lastError = error.message;
    log.warn("groq request failed", { error: error.name, message: error.message });
    return error;
  }
}

/* ───────────────────────────── Anthropic provider ─────────────────────────── */

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

interface AnthropicSystemBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}

interface AnthropicTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Anthropic keeps the system prompt out of `messages`, and rejects two
 * consecutive turns of the same role, so both are normalised here rather than
 * forcing every prompt builder to know which provider is active.
 */
function splitAnthropicMessages(messages: LlmMessage[]): {
  system: AnthropicSystemBlock[];
  turns: AnthropicTurn[];
} {
  const system: AnthropicSystemBlock[] = [];
  const turns: AnthropicTurn[] = [];

  for (const message of messages) {
    if (message.role === "system") {
      system.push({ type: "text", text: message.content });
      continue;
    }
    const previous = turns[turns.length - 1];
    if (previous !== undefined && previous.role === message.role) {
      previous.content = `${previous.content}\n\n${message.content}`;
      continue;
    }
    turns.push({ role: message.role, content: message.content });
  }

  // The cache breakpoint goes on the LAST system block, which caches the whole
  // rendered prefix (tools -> system) in one entry. This is the one place the
  // frozen-prefix design pays off explicitly.
  //
  // Groq has no cache_control API and no equivalent — that is precisely WHY the
  // prompt is assembled from a byte-stable prefix rather than an interpolated
  // string: any automatic prefix caching upstream can then hit, and when it
  // does not hit the frozen prefix costs us nothing extra.
  const last = system[system.length - 1];
  if (last !== undefined) last.cache_control = { type: "ephemeral" };

  return { system, turns };
}

function anthropicPromptTokens(usage: Record<string, unknown> | null): number | null {
  if (usage === null) return null;
  const input = finiteNumber(usage["input_tokens"]);
  const created = finiteNumber(usage["cache_creation_input_tokens"]) ?? 0;
  const read = finiteNumber(usage["cache_read_input_tokens"]) ?? 0;
  if (input === null && created === 0 && read === 0) return null;
  // Billed input is the sum of the three buckets; reporting only `input_tokens`
  // would under-report a cache hit by the entire cached prefix.
  return (input ?? 0) + created + read;
}

/** One decoded SSE frame. Every field is independently optional by design. */
interface AnthropicFrame {
  text: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  stopReason: string | null;
  errorMessage: string | null;
}

const EMPTY_FRAME: AnthropicFrame = {
  text: null,
  promptTokens: null,
  completionTokens: null,
  stopReason: null,
  errorMessage: null,
};

function decodeAnthropicFrame(frame: string): AnthropicFrame {
  // `event:` lines are for humans reading a tcpdump; `data.type` is the truth.
  const payload = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (payload === "") return EMPTY_FRAME;

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    // One malformed frame must not kill an otherwise healthy stream.
    return EMPTY_FRAME;
  }

  const event = asRecord(parsed);
  const type = event?.["type"];

  switch (type) {
    case "content_block_delta": {
      const delta = asRecord(event?.["delta"]);
      const text = delta?.["text"];
      // thinking_delta and input_json_delta share this event; only text is ours.
      if (delta?.["type"] === "text_delta" && typeof text === "string") {
        return { ...EMPTY_FRAME, text };
      }
      return EMPTY_FRAME;
    }
    case "message_start": {
      const usage = asRecord(asRecord(event?.["message"])?.["usage"]);
      return {
        ...EMPTY_FRAME,
        promptTokens: anthropicPromptTokens(usage),
        completionTokens: finiteNumber(usage?.["output_tokens"]),
      };
    }
    case "message_delta": {
      const usage = asRecord(event?.["usage"]);
      const delta = asRecord(event?.["delta"]);
      const stopReason = delta?.["stop_reason"];
      return {
        ...EMPTY_FRAME,
        promptTokens: anthropicPromptTokens(usage),
        // Cumulative, not incremental — assign, never accumulate.
        completionTokens: finiteNumber(usage?.["output_tokens"]),
        stopReason: typeof stopReason === "string" ? stopReason : null,
      };
    }
    case "error": {
      const message = asRecord(event?.["error"])?.["message"];
      return {
        ...EMPTY_FRAME,
        errorMessage:
          typeof message === "string" && message !== ""
            ? message
            : "anthropic reported a stream error",
      };
    }
    default:
      return EMPTY_FRAME;
  }
}

function extractAnthropicError(body: string, status: number): string {
  try {
    const message = asRecord(asRecord(JSON.parse(body))?.["error"])?.["message"];
    if (typeof message === "string" && message !== "") return message;
  } catch {
    /* body was not JSON; fall through to the raw text */
  }
  const trimmed = body.trim();
  return trimmed === "" ? `anthropic returned HTTP ${status}` : trimmed;
}

/** OpenAI-shaped error envelope: `{ "error": { "message": "..." } }`. */
function extractOpenAiError(body: string, status: number): string {
  try {
    const message = asRecord(asRecord(JSON.parse(body))?.["error"])?.["message"];
    if (typeof message === "string" && message !== "") return message;
  } catch {
    /* body was not JSON; fall through to the raw text */
  }
  const trimmed = body.trim();
  return trimmed === "" ? `provider returned HTTP ${status}` : trimmed;
}

class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic";
  readonly model: string;
  /**
   * Anthropic exposes no second, cheaper model in .env, so rewriting and
   * follow-up generation run on the same model. Slower and dearer than Groq's
   * 8B instant path, but never wrong.
   */
  readonly fastModel: string;
  readonly configured: boolean;

  #apiKey: string;
  #lastError: string | null = null;

  constructor() {
    this.model = env.ANTHROPIC_MODEL;
    this.fastModel = env.ANTHROPIC_MODEL;
    this.#apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
    this.configured = this.#apiKey !== "";
    if (!this.configured) this.#lastError = "ANTHROPIC_API_KEY is not set";
  }

  get lastError(): string | null {
    return this.#lastError;
  }

  async *stream(opts: LlmStreamOptions): AsyncGenerator<string, LlmUsage, void> {
    const model = opts.model ?? this.model;
    const response = await this.#post(this.#body(opts, model, true), opts.signal);

    const body = response.body;
    if (body === null) {
      throw this.#record(new Error("anthropic stream returned an empty body"));
    }

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let promptTokens = 0;
    let completionTokens = 0;
    let stopReason: string | null = null;
    let emitted = false;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE frames are \n\n-delimited. Normalising CRLF on the whole buffer
        // (not just this chunk) means a boundary split across two reads still
        // resolves once the trailing "\r" and the next "\n" are both buffered.
        buffer = buffer.replace(/\r\n/g, "\n");

        for (
          let boundary = buffer.indexOf("\n\n");
          boundary !== -1;
          boundary = buffer.indexOf("\n\n")
        ) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const decoded = decodeAnthropicFrame(frame);

          if (decoded.errorMessage !== null) {
            throw this.#record(new Error(decoded.errorMessage));
          }
          if (decoded.promptTokens !== null) promptTokens = decoded.promptTokens;
          if (decoded.completionTokens !== null) {
            completionTokens = decoded.completionTokens;
          }
          if (decoded.stopReason !== null) stopReason = decoded.stopReason;
          if (decoded.text !== null && decoded.text !== "") {
            emitted = true;
            yield decoded.text;
          }
        }
      }
    } catch (err) {
      if (isAbortError(err, opts.signal)) throw new LlmAbortedError();
      if (err instanceof Error) throw err;
      throw this.#record(new Error(messageOf(err)));
    } finally {
      // A consumer that breaks out of the loop must tear the socket down, not
      // just stop reading it — same reasoning as the Groq abort path.
      await reader.cancel().catch(() => undefined);
    }

    if (opts.signal?.aborted === true) throw new LlmAbortedError();
    if (!emitted && stopReason === "refusal") {
      // Safety classifiers can decline with HTTP 200 and no content. Returning
      // an empty answer here would render as a blank message; make it an error.
      throw this.#record(new Error("anthropic declined the request (refusal)"));
    }

    this.#lastError = null;
    return {
      model,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  async complete(
    opts: LlmStreamOptions,
  ): Promise<{ text: string; usage: LlmUsage }> {
    const model = opts.model ?? this.model;
    const response = await this.#post(this.#body(opts, model, false), opts.signal);

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (err) {
      if (isAbortError(err, opts.signal)) throw new LlmAbortedError();
      throw this.#record(new Error("anthropic returned a malformed response"));
    }

    const envelope = asRecord(parsed);
    const blocks = envelope?.["content"];
    let text = "";
    if (Array.isArray(blocks)) {
      for (const raw of blocks) {
        const block = asRecord(raw);
        const value = block?.["text"];
        if (block?.["type"] === "text" && typeof value === "string") text += value;
      }
    }

    if (text === "" && envelope?.["stop_reason"] === "refusal") {
      throw this.#record(new Error("anthropic declined the request (refusal)"));
    }

    const usage = asRecord(envelope?.["usage"]);
    const promptTokens = anthropicPromptTokens(usage) ?? 0;
    const completionTokens = finiteNumber(usage?.["output_tokens"]) ?? 0;
    const reportedModel = envelope?.["model"];

    this.#lastError = null;
    return {
      text,
      usage: {
        model: typeof reportedModel === "string" && reportedModel !== ""
          ? reportedModel
          : model,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
    };
  }

  #body(
    opts: LlmStreamOptions,
    model: string,
    stream: boolean,
  ): Record<string, unknown> {
    const { system, turns } = splitAnthropicMessages(opts.messages);
    const body: Record<string, unknown> = {
      model,
      max_tokens: opts.maxTokens ?? env.LLM_MAX_TOKENS,
      messages: turns,
      stream,
    };
    if (system.length > 0) body["system"] = system;
    // `temperature` is deliberately NOT forwarded. Current Anthropic models
    // (Opus 4.7 and later, Sonnet 5, Fable 5) reject sampling parameters with a
    // 400, and ANTHROPIC_MODEL is env-configurable, so sending the Groq-side
    // LLM_TEMPERATURE would make this provider fail on exactly the models
    // someone would choose it for. Style is steered by the persona prompt.
    // `thinking` is likewise omitted so each model's own default applies:
    // explicitly disabling it is a 400 on some models and risks leaking
    // <thinking> tags into the visible answer on others.
    return body;
  }

  async #post(
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ): Promise<Response> {
    if (this.#apiKey === "") {
      throw new LlmUnconfiguredError(
        "ANTHROPIC_API_KEY is not set but LLM_PROVIDER=anthropic",
      );
    }
    if (signal?.aborted === true) throw new LlmAbortedError();

    let response: Response;
    try {
      response = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "x-api-key": this.#apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
          "content-type": "application/json",
          accept: body["stream"] === true ? "text/event-stream" : "application/json",
        },
        body: JSON.stringify(body),
        // Same contract as the Groq path: the signal must reach the transport
        // so the upstream request is genuinely cancelled, not just ignored.
        signal: signal ?? null,
      });
    } catch (err) {
      if (isAbortError(err, signal)) throw new LlmAbortedError();
      throw this.#record(
        toLlmError({
          provider: this.name,
          status: null,
          message: messageOf(err),
          retryAfter: null,
        }),
      );
    }

    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      throw this.#record(
        toLlmError({
          provider: this.name,
          status: response.status,
          message: extractAnthropicError(raw, response.status),
          retryAfter: response.headers.get("retry-after"),
        }),
      );
    }

    return response;
  }

  #record(error: Error): Error {
    this.#lastError = error.message;
    log.warn("anthropic request failed", {
      error: error.name,
      message: error.message,
    });
    return error;
  }
}

/* ───────────────────────────── Rewind provider ───────────────────────────── */

/**
 * Rewind exposes the OpenAI chat-completions contract at
 * `/v1/chat/completions/` and carries a broad model catalogue (including
 * DeepSeek, Qwen and Ling). It has no SDK dependency here — raw fetch,
 * exactly like the Anthropic provider — because the payload and stream
 * shapes are the same OpenAI envelope Groq uses.
 */

const REWIND_URL = "https://api.rewind.ai/v1/chat/completions/";

function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

/** One decoded SSE frame from an OpenAI-shaped chat-completions stream. */
interface OpenAiFrame {
  text: string | null;
  usage: LlmUsage | null;
}

function decodeOpenAiFrame(frame: string): OpenAiFrame {
  // `data:` lines carry JSON; a bare `[DONE]` line terminates the stream.
  const payload = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (payload === "" || payload === "[DONE]") return { text: null, usage: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    // One malformed frame must not kill an otherwise healthy stream.
    return { text: null, usage: null };
  }

  const envelope = asRecord(parsed);
  const choices = envelope?.["choices"];

  let text: string | null = null;
  let usage: LlmUsage | null = null;

  if (Array.isArray(choices)) {
    const first = asRecord(choices[0]);
    const delta = asRecord(first?.["delta"]);
    const value = delta?.["content"];
    if (typeof value === "string" && value !== "") text = value;
  }

  const reported = asRecord(envelope?.["usage"]);
  if (reported !== null) {
    const prompt = finiteNumber(reported["prompt_tokens"]);
    const completion = finiteNumber(reported["completion_tokens"]);
    const total = finiteNumber(reported["total_tokens"]);
    if (prompt !== null || completion !== null || total !== null) {
      usage = {
        model: "",
        promptTokens: prompt ?? 0,
        completionTokens: completion ?? 0,
        totalTokens: total ?? 0,
      };
    }
  }

  return { text, usage };
}

class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: "deepinfra" | "rewind";
  readonly model: string;
  readonly fastModel: string;
  readonly configured: boolean;

  #apiKey: string;
  #url: string;
  #lastError: string | null = null;

  constructor(args: {
    name: "deepinfra" | "rewind";
    url: string;
    apiKey: string | null;
    model: string;
    fastModel: string;
  }) {
    this.name = args.name;
    this.model = args.model;
    this.fastModel = args.fastModel;
    this.#url = args.url;
    this.#apiKey = args.apiKey?.trim() ?? "";
    this.configured = this.#apiKey !== "";
    if (!this.configured) this.#lastError = `${this.name.toUpperCase()}_API_KEY is not set`;
  }

  get lastError(): string | null {
    return this.#lastError;
  }

  async *stream(opts: LlmStreamOptions): AsyncGenerator<string, LlmUsage, void> {
    let model = opts.model ?? this.model;
    let response: Response;
    try {
      response = await this.#post(this.#body(opts, model, true), opts.signal);
    } catch (error) {
      if (!this.#canFallback(opts, model, error)) throw error;
      model = this.fastModel;
      response = await this.#post(this.#body(opts, model, true), opts.signal);
      log.warn("deepinfra primary stream failed; using fallback model", { primary: this.model, fallback: this.fastModel });
    }

    const body = response.body;
    if (body === null) {
      throw this.#record(new Error(`${this.name} stream returned an empty body`));
    }

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let usage = emptyUsage(model);
    let emitted = false;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, "\n");

        for (
          let boundary = buffer.indexOf("\n\n");
          boundary !== -1;
          boundary = buffer.indexOf("\n\n")
        ) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const decoded = decodeOpenAiFrame(frame);

          if (decoded.text !== null) {
            emitted = true;
            yield decoded.text;
          }
          if (decoded.usage !== null) {
            usage = {
              model: usage.model === "" ? model : usage.model,
              promptTokens: decoded.usage.promptTokens,
              completionTokens: decoded.usage.completionTokens,
              totalTokens: decoded.usage.totalTokens,
            };
          }
        }
      }
    } catch (err) {
      if (isAbortError(err, opts.signal)) throw new LlmAbortedError();
      if (err instanceof Error) throw err;
      throw this.#record(new Error(messageOf(err)));
    } finally {
      // A consumer that breaks out of the loop must tear the socket down, not
      // just stop reading it — same reasoning as the Groq abort path.
      await reader.cancel().catch(() => undefined);
    }

    if (opts.signal?.aborted === true) throw new LlmAbortedError();

    this.#lastError = null;
    return usage;
  }

  async complete(
    opts: LlmStreamOptions,
  ): Promise<{ text: string; usage: LlmUsage }> {
    let model = opts.model ?? this.model;
    let response: Response;
    try {
      response = await this.#post(this.#body(opts, model, false), opts.signal);
    } catch (error) {
      if (!this.#canFallback(opts, model, error)) throw error;
      model = this.fastModel;
      response = await this.#post(this.#body(opts, model, false), opts.signal);
      log.warn("deepinfra primary completion failed; using fallback model", { primary: this.model, fallback: this.fastModel });
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (err) {
      if (isAbortError(err, opts.signal)) throw new LlmAbortedError();
      throw this.#record(new Error(`${this.name} returned a malformed response`));
    }

    const envelope = asRecord(parsed);
    const choices = envelope?.["choices"];
    let text = "";
    if (Array.isArray(choices)) {
      const message = asRecord(asRecord(choices[0])?.["message"]);
      const value = message?.["content"];
      if (typeof value === "string") text = value;
    }

    const reported = asRecord(envelope?.["usage"]);
    const reportedModel = envelope?.["model"];

    this.#lastError = null;
    return {
      text,
      usage: {
        model: typeof reportedModel === "string" && reportedModel !== ""
          ? reportedModel
          : model,
        promptTokens: finiteNumber(reported?.["prompt_tokens"]) ?? 0,
        completionTokens: finiteNumber(reported?.["completion_tokens"]) ?? 0,
        totalTokens: finiteNumber(reported?.["total_tokens"]) ?? 0,
      },
    };
  }

  #body(
    opts: LlmStreamOptions,
    model: string,
    stream: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model,
      messages: opts.messages,
      max_tokens: opts.maxTokens ?? env.LLM_MAX_TOKENS,
      stream,
    };
    body["temperature"] = opts.temperature ?? env.LLM_TEMPERATURE;
    if (stream) body["stream_options"] = { include_usage: true };
    return body;
  }

  #canFallback(opts: LlmStreamOptions, model: string, error: unknown): boolean {
    return this.name === "deepinfra" && opts.model === undefined && model === this.model &&
      this.fastModel !== this.model && !(error instanceof LlmUnconfiguredError) &&
      !isAbortError(error, opts.signal);
  }

  async #post(
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ): Promise<Response> {
    if (this.#apiKey === "") {
      throw new LlmUnconfiguredError(
        `${this.name.toUpperCase()}_API_KEY is not set but LLM_PROVIDER=${this.name}`,
      );
    }
    if (signal?.aborted === true) throw new LlmAbortedError();

    let response: Response;
    try {
      response = await fetch(this.#url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.#apiKey}`,
          "content-type": "application/json",
          accept: body["stream"] === true ? "text/event-stream" : "application/json",
        },
        body: JSON.stringify(body),
        signal: signal ?? null,
      });
    } catch (err) {
      if (isAbortError(err, signal)) throw new LlmAbortedError();
      throw this.#record(
        toLlmError({
          provider: this.name,
          status: null,
          message: messageOf(err),
          retryAfter: null,
        }),
      );
    }

    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      const detail = extractOpenAiError(raw, response.status);
      throw this.#record(
        toLlmError({
          provider: this.name,
          status: response.status,
          message: detail,
          retryAfter: response.headers.get("retry-after"),
        }),
      );
    }

    return response;
  }

  #record(error: Error): Error {
    this.#lastError = error.message;
    log.warn(`${this.name} request failed`, {
      error: error.name,
      message: error.message,
    });
    return error;
  }
}

/* ──────────────────────────── Selection + health ──────────────────────────── */

/** The extra member health needs; not part of the provider contract itself. */
interface InternalProvider extends LlmProvider {
  readonly lastError: string | null;
}

let selected: InternalProvider | null = null;

/**
 * An unconfigured provider is still returned, with `configured === false` and
 * stream()/complete() throwing LlmUnconfiguredError. Booting a server that can
 * answer /api/health and say what is missing beats crashing on startup with the
 * reason buried in a container log.
 */
function resolveProvider(): InternalProvider {
  const existing = selected;
  if (existing !== null) return existing;

  const provider: InternalProvider =
    env.LLM_PROVIDER === "deepinfra"
      ? new OpenAiCompatibleProvider({
          name: "deepinfra",
          url: chatCompletionsUrl(env.DEEPINFRA_LLM_BASE_URL),
          apiKey: env.DEEPINFRA_API_KEY,
          model: env.DEEPINFRA_MODEL,
          fastModel: env.DEEPINFRA_FAST_MODEL,
        })
      : env.LLM_PROVIDER === "anthropic"
      ? new AnthropicProvider()
      : env.LLM_PROVIDER === "rewind"
        ? new OpenAiCompatibleProvider({
            name: "rewind",
            url: REWIND_URL,
            apiKey: env.REWIND_API_KEY,
            model: env.REWIND_MODEL,
            fastModel: env.REWIND_FAST_MODEL,
          })
        : new GroqProvider();

  selected = provider;
  log.info("llm provider selected", {
    provider: provider.name,
    model: provider.model,
    fastModel: provider.fastModel,
    configured: provider.configured,
  });
  return provider;
}

export function getLlm(): LlmProvider {
  return resolveProvider();
}

export function llmHealth(): HealthResponse["llm"] {
  const provider = resolveProvider();
  return {
    provider: provider.name,
    configured: provider.configured,
    model: provider.model,
    fastModel: provider.fastModel,
    lastError: provider.lastError,
  };
}
