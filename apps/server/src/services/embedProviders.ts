import { z } from "zod";
import { env } from "../env.js";

/**
 * Hosted embedding providers.
 *
 * Both Together and DeepInfra expose the OpenAI `/v1/embeddings` contract, so
 * there is exactly one request/response implementation here and the two
 * providers differ only in endpoint + key. Keeping them behind a narrow
 * interface is what lets embed.ts own the whole fallback ladder without knowing
 * anything about HTTP.
 *
 * Nothing in this module logs or trips a breaker: it reports *what went wrong*
 * with enough fidelity (status + kind) that embed.ts can decide *what to do*.
 */

export interface HostedEmbedProvider {
  readonly name: "together" | "deepinfra";
  readonly configured: boolean;
  embed(text: string, signal: AbortSignal): Promise<number[]>;
}

/**
 * Why a hosted embed failed. The distinction matters because the responses are
 * different: an `aborted` call is the caller changing their mind (do nothing),
 * a `malformed` or 5xx response is the provider being broken (fall back, and
 * count towards the circuit breaker), `unconfigured` is a permanent state that
 * should never even be attempted twice.
 */
export type HostedEmbedFailureKind =
  | "unconfigured"
  | "http"
  | "malformed"
  | "transport"
  | "aborted";

export class HostedEmbedError extends Error {
  /** HTTP status, or 0 when the request never produced a response at all. */
  readonly status: number;
  readonly kind: HostedEmbedFailureKind;
  readonly provider: HostedEmbedProvider["name"];

  constructor(
    message: string,
    opts: {
      status: number;
      kind: HostedEmbedFailureKind;
      provider: HostedEmbedProvider["name"];
      cause?: unknown;
    },
  ) {
    super(message, { cause: opts.cause });
    this.name = "HostedEmbedError";
    this.status = opts.status;
    this.kind = opts.kind;
    this.provider = opts.provider;
  }

  /**
   * True when the failure is the provider's fault and retrying later could
   * plausibly work — i.e. the class of failure a circuit breaker exists for.
   * 4xx other than 429 are our fault (bad key, bad model id) and retrying is
   * pointless, but embed.ts still counts them so we stop paying the round-trip.
   */
  get transient(): boolean {
    if (this.kind === "transport" || this.kind === "malformed") return true;
    return this.status >= 500 || this.status === 429;
  }
}

const TOGETHER_ENDPOINT = "https://api.together.xyz/v1/embeddings";
const DEEPINFRA_ENDPOINT = "https://api.deepinfra.com/v1/openai/embeddings";

/**
 * The OpenAI embeddings envelope, validated rather than trusted.
 *
 * `.finite()` is load-bearing: a single NaN slipping through would poison the
 * L2 renormalisation downstream into an all-NaN vector, which Qdrant answers
 * with an empty result set and no error — the exact failure mode this whole
 * layer is written to avoid.
 */
const EmbeddingsBodySchema = z.object({
  data: z
    .array(z.object({ embedding: z.array(z.number().finite()).min(1) }))
    .min(1),
});

/** Truncated, single-line response body for error messages. */
async function bodySnippet(res: Response): Promise<string> {
  try {
    const text = await res.text();
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > 240 ? `${flat.slice(0, 240)}…` : flat || "<empty body>";
  } catch {
    return "<unreadable body>";
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return typeof err === "string" ? err : JSON.stringify(err);
}

class OpenAiShapedProvider implements HostedEmbedProvider {
  constructor(
    readonly name: HostedEmbedProvider["name"],
    private readonly endpoint: string,
    private readonly apiKey: string | null,
  ) {}

  get configured(): boolean {
    return this.apiKey !== null && this.apiKey.trim().length > 0;
  }

  async embed(text: string, signal: AbortSignal): Promise<number[]> {
    const key = this.apiKey;
    if (key === null || key.trim().length === 0) {
      throw new HostedEmbedError(
        `${this.name} embeddings are not configured (missing API key)`,
        { status: 0, kind: "unconfigured", provider: this.name },
      );
    }

    let res: Response;
    try {
      res = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ model: env.EMBED_MODEL, input: text }),
        signal,
      });
    } catch (err) {
      // fetch rejects with the abort *reason* when the signal fires, which may
      // be any value; the signal itself is the reliable discriminator.
      if (signal.aborted) {
        throw new HostedEmbedError(`${this.name} embeddings request aborted`, {
          status: 0,
          kind: "aborted",
          provider: this.name,
          cause: err,
        });
      }
      throw new HostedEmbedError(
        `${this.name} embeddings transport failure: ${describe(err)}`,
        { status: 0, kind: "transport", provider: this.name, cause: err },
      );
    }

    if (!res.ok) {
      throw new HostedEmbedError(
        `${this.name} embeddings returned HTTP ${res.status}: ${await bodySnippet(res)}`,
        { status: res.status, kind: "http", provider: this.name },
      );
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch (err) {
      if (signal.aborted) {
        throw new HostedEmbedError(
          `${this.name} embeddings response aborted mid-body`,
          { status: res.status, kind: "aborted", provider: this.name, cause: err },
        );
      }
      throw new HostedEmbedError(
        `${this.name} embeddings returned a body that is not JSON: ${describe(err)}`,
        { status: res.status, kind: "malformed", provider: this.name, cause: err },
      );
    }

    const parsed = EmbeddingsBodySchema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue === undefined ? "unknown field" : issue.path.join(".") || "<root>";
      const why = issue === undefined ? "unknown issue" : issue.message;
      throw new HostedEmbedError(
        `${this.name} embeddings body is not OpenAI-shaped (${where}: ${why})`,
        { status: res.status, kind: "malformed", provider: this.name },
      );
    }

    // `.min(1)` guarantees an element, but noUncheckedIndexedAccess does not
    // know that, and an unchecked non-null assertion here would be a lie we
    // could not test.
    const first = parsed.data.data[0];
    if (first === undefined) {
      throw new HostedEmbedError(
        `${this.name} embeddings body contained no embedding`,
        { status: res.status, kind: "malformed", provider: this.name },
      );
    }
    return first.embedding;
  }
}

let together: OpenAiShapedProvider | null = null;
let deepinfra: OpenAiShapedProvider | null = null;

/**
 * The provider selected by EMBED_PROVIDER. Memoised so `configured` and the
 * endpoint are computed once, and so health checks and request paths always
 * report on the same object.
 */
export function getHostedProvider(): HostedEmbedProvider {
  if (env.EMBED_PROVIDER === "deepinfra") {
    deepinfra ??= new OpenAiShapedProvider(
      "deepinfra",
      DEEPINFRA_ENDPOINT,
      env.DEEPINFRA_API_KEY,
    );
    return deepinfra;
  }
  together ??= new OpenAiShapedProvider(
    "together",
    TOGETHER_ENDPOINT,
    env.TOGETHER_API_KEY,
  );
  return together;
}
