# Jeewan

A conversational web app for reading the Bhagavad Gita. **Jeewan** is a warm, unhurried
companion for the text — not a guru, not an oracle, not a chatbot. Every substantive claim
he makes traces to a verse that was actually retrieved, cited inline as `2.47`.

Two things make it more than a search box:

- **The verse cards are on screen, animating in, while the prose is still streaming.** You never
  wait for a finished answer to see what Jeewan is reading.
- **He knows who he's talking to.** An eight-card onboarding collects your own context, and a
  memory panel shows you exactly what he remembers — editable and deletable, item by item.

---

## Design: Marigold & Ink

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--surface` | `#FFFCF6` | warm charcoal `#1A1511` | warm cream near-white |
| `--surface-raised` | `#FFFFFF` | `#231C17` | cards lift off the cream |
| `--ink` | `#241C14` | `#F0E8DC` | warm near-black, never blue-black |
| `--accent` | `#E07A2C` | `#F09E4E` | marigold — the **primary**, not a garnish |
| `--accent-deep` | `#A8480F` | `#F7B774` | orange **text** on cream (contrast) |
| `--care` | `#5B5C7A` | `#A0A2C4` | duty-of-care register — deliberately *not* orange |

Every component reads these as CSS custom properties, so the whole app re-skins from
`apps/web/src/index.css` rather than from twenty files. The background is a single very
low-contrast warm glow from the top — that is the entire background treatment. No texture, no
gradient meshes, no glassmorphism.

The care palette is not orange on purpose: if the crisis path looks like the rest of the product,
it reads as another feature rather than as someone stepping out from behind the interface.

---

## Quick start

```bash
pnpm install
cp .env.example .env      # fill in DEEPSEEK_API_KEY + QDRANT_URL / QDRANT_API_KEY
pnpm dev
```

Then open <http://localhost:5173>.

`pnpm dev` builds `@jevan/shared` first (both apps import its emitted types), then runs the
Hono server on `:8787` and Vite on `:5173` in parallel. Vite proxies `/api` to the server, so
**dev and prod are both same-origin** and there is no CORS configuration anywhere in this repo.

Check `http://localhost:5173/api/health` first. It reports the embedding path in use, Qdrant
reachability, the sparse-arm mode, and the payload-shape probe — it is designed to be the first
thing you look at when something feels wrong.

---

## What runs where

```
                                 ┌──────────────────────────────────────┐
                                 │  BROWSER                             │
                                 │                                      │
   ┌─── same origin ────────────▶ │  apps/web — Vite + React 18          │
   │                             │    Zustand store, one exhaustive     │
   │                             │    switch over StreamEvent           │
   │                             │                                      │
   │    POST /api/chat           │  ┌────────────────────────────────┐  │
   │    (SSE, text/event-stream) │  │ chat column  │  verse rail     │  │
   │  ◀──── stage ───────────────┼──│ (46rem)      │  (lg and up)    │  │
   │  ◀──── sources ─────────────┼──│              │  ← cards land   │  │
   │  ◀──── delta × N ───────────┼──│ ← prose      │    BEFORE the   │  │
   │  ◀──── citation ────────────┼──│   streams    │    first delta  │  │
   │  ◀──── followups, done ─────┼──└────────────────────────────────┘  │
   │                             │                                      │
   │    hc<AppType> RPC          │  everything non-streaming goes        │
   │    (typed, compile-checked) │  through the typed Hono RPC client    │
   └─────────────────────────────└──────────────────────────────────────┘
                    │
                    ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│  apps/server — Hono on Node 22+                                               │
│                                                                               │
│   POST /api/chat ─────────────────────────────────────────────────────┐       │
│     1. safety.ts        ── runs BEFORE retrieval, can short-circuit   │       │
│     2. rewrite.ts       ── skipped entirely when there is no anaphora  │       │
│     3. retrieve.ts      ── routes by intent, one path per intent       │       │
│     4. emit "sources"   ── ◀── THE ORDERING RULE lives here            │       │
│     5. llm.ts (stream)  ── deltas + citation events as refs complete   │       │
│     6. validate refs    ── against the retrieved set, server-side      │       │
│     turnBuffer.ts       ── buffers events per turn → Last-Event-ID     │       │
│                              resume + GET /api/chat/:turnId/stream     │       │
│                                                                       │       │
│   In production this same process also serves apps/web/dist ───────────┘       │
└───────────────────────────────────────────────────────────────────────────────┘
       │                        │                            │
       ▼                        ▼                            ▼
┌──────────────┐   ┌─────────────────────────┐   ┌──────────────────────────┐
│  Groq        │   │  Qdrant "gita_hybrid"   │   │  Embeddings              │
│  (LLM)       │   │  READ-ONLY, ~910 points │   │                          │
│              │   │                         │   │  PRIMARY                 │
│  llama-3.3-  │   │  dense      1024  Qwen3 │   │   Qwen3-Embedding-4B     │
│   70b-       │   │  dense_web   384  e5    │   │   hosted (Together /     │
│   versatile  │   │  bm25     sparse, IDF   │   │   DeepInfra) → 2560 dims │
│              │   │                         │   │   truncated to 1024 +    │
│  llama-3.1-  │   │  layers: verse (700)    │   │   L2-renormalised (MRL)  │
│   8b-instant │   │          turn  (~192)   │   │                          │
│  (rewrite +  │   │          chapter  (18)  │   │  FALLBACK                │
│   followups) │   │                         │   │   local ONNX e5-small    │
│              │   │  every search exact:true│   │   384 dims → dense_web   │
└──────────────┘   └─────────────────────────┘   └──────────────────────────┘
```

**Packages**

| Path              | What it is                                                                 |
| ----------------- | -------------------------------------------------------------------------- |
| `packages/shared` | zod schemas + inferred types. **The** single source of truth. No duplicates. |
| `apps/server`     | Hono API; in production also serves the built frontend from the same origin. |
| `apps/web`        | Vite + React 18 + Tailwind + Framer Motion + Zustand.                       |

The coupling is deliberate. `apps/web` imports `AppType` from `apps/server` and talks to it
through `hc<AppType>`, so **changing a server route signature is a frontend compile error**.
There are no hand-written fetch wrappers for non-streaming calls.

---

## The streaming protocol

One endpoint, `POST /api/chat`, returning `text/event-stream`. Events are a zod discriminated
union defined once in `packages/shared/src/events.ts` and validated on the client.

```
stage(rewriting) → rewrite? → stage(embedding) → stage(searching) → stage(expanding)
  → SOURCES → stage(generating) → delta × N ⟂ citation × M → followups → done
```

**The ordering rule that creates the effect:** `sources` is emitted *before* the first `delta`.
The rail populates and the cards spring in while the prose is still arriving.

**Resumability.** Every event carries a monotonic per-turn sequence number as its SSE `id:`.
Each turn's events are buffered server-side in an in-memory LRU (`turnBuffer.ts`). A client that
drops reconnects with `Last-Event-ID` — or reattaches via `GET /api/chat/:turnId/stream` — and
gets everything after that point. A refresh or a flaky mobile connection resumes mid-answer
instead of losing the answer. The LRU is the seam where Redis goes for multi-instance.

**Cancellation.** The client's `AbortController` propagates through `req.signal` into the Groq
SDK request options, so the **upstream LLM call is actually aborted** — not merely left unread.
Stopping iteration alone would keep burning tokens and rate-limit budget.

**Citations.** As the model produces refs, the server scans the newly completed region of the
answer and emits `citation` events, so the inline chip lights up and scroll-links to a card that
is already rendered. A ref is only emitted once a non-digit follows it, so a `2.4` that is about
to become `2.47` is never emitted early.

---

## Retrieval

`retrieve.ts` routes by intent — one path per intent, all returning `RetrievalResult`.

| Intent     | Path                                                                            |
| ---------- | ------------------------------------------------------------------------------- |
| `citation` | Regex match → **skips embedding entirely**, exact `ref` filter + neighbours ±1. Targets <100ms. |
| `chapter`  | `layer="chapter"` filter, returns `summary_en`.                                   |
| `speaker`  | Dense + speaker filter.                                                          |
| `semantic` | Hybrid: dense prefetch 50 + bm25 prefetch 50, fused with **RRF**, final limit 8.  |
| `thematic` | `query_points_groups` by `turn_id`, limit 5, group size 2.                        |

Then, **for every path: small-to-big.** Collect `turn_id` from the verse hits, fetch the
`layer="turn"` points, and send the *turn* text to the model as context while citing individual
*verses*. A lone verse is decontextualised and the answer quality visibly suffers.

**Why RRF and not DBSF.** This corpus is lexically self-similar — the same teaching is phrased
half a dozen ways across chapters. DBSF's score normalisation amplifies that noise. RRF only
cares about rank agreement, which is what we actually want here.

**Why `thematic` grouping is mandatory.** A flat top-8 on a broad question returns eight
paraphrases of the same teaching from eight different chapters. Grouping by `turn_id` forces
breadth.

**Why every search is `exact: true`.** ~910 points. Brute force gives 100% recall in well under
a millisecond. There is no HNSW tuning here and there should not be.

**MRL truncation parity.** Qwen3-Embedding-4B returns 2560 dims; the collection was ingested with
vectors truncated to the first 1024 and L2-renormalised. Query-time truncation must match exactly
or every score is silently wrong. `QWEN_TARGET_DIM` lives in `packages/shared/src/config.ts`
precisely so there is one number, shared with the ingestion pipeline, and no second copy to forget.

**Qwen3 query instruction.** Qwen3-Embedding uses an instruction prefix for *queries* and none for
*documents*. Getting this wrong costs recall with no error anywhere. `qwenQueryPrompt()` applies it.

**The sparse arm.** Preferred mode passes the raw query to Qdrant as a `Document` with model
`Qdrant/bm25` so Qdrant vectorises it server-side and tokenisation parity with ingestion is
guaranteed. Support is probed at boot; if the cluster does not support Cloud Inference, the arm
falls back to a `MatchText` filter on `translation` and logs a clear warning. FastEmbed's BM25
hashing is deliberately **not** reimplemented in Node — IDF and tokenisation parity would be
unreproducible and would mis-score silently.

---

## Performance

| Target                | Where it's measured                                   |
| --------------------- | ----------------------------------------------------- |
| sources < 400 ms      | `done.timings`, shown in the DebugPanel with the target marked |
| first token < 800 ms  | same                                                  |
| citation path < 100 ms| `/api/eval` reports the mean for citation-path cases only |

Three things buy this:

- **Speculative retrieval.** The composer debounces 400 ms while you type and fires
  `POST /api/speculate`, which runs the real retrieval and caches it server-side by normalised
  query hash. On submit the vectors and hits are usually already warm, so `sources` lands almost
  immediately. The cache key is the query alone — retrieval reads a public, immutable corpus, so
  this is session-independent by design.
- **Prefetch on intent.** Hovering *or focusing* a follow-up chip prefetches its retrieval.
  Focus is included so keyboard users get the same speed as mouse users.
- **Boot warming.** The hosted embedding provider and the ONNX fallback are both warmed at boot,
  so the first real user request never pays cold start.

`/api/eval` runs a fixed 20-query gold set and reports **recall@5** and **MRR**, plus strategy
accuracy, mean/p95 latency, and the thresholds it ran with — so a retrieval change is measurable
rather than a vibe. One gold case queries the transliterated Sanskrit `karmanye vadhikaraste`
expecting 2.47: it is the regression test for the lexical arm actually working.

---

## First run: the opening story

On a first visit, six paced beats tell you what's actually in the corpus. **Every number is
computed from the live collection at boot** — nothing is hard-coded, so if the corpus is swapped
the story re-tells itself. `services/corpus.ts` scrolls the ~910 immutable points once and derives
verse counts per chapter, speaker distribution, and the longest and shortest chapters.

The arc is the honest one:

1. **It opens with a man who cannot move.** Verse 1.29, in Devanagari, held almost alone on the page.
2. **One conversation. One afternoon.** One dot per verse, 18 columns, cascading in.
3. **Almost all of it is two people talking.** The *same* dots re-colour in place by speaker.
4. **Eighteen chapters, and the ground keeps shifting.** The chapters as a ridge by verse count.
5. **It ends with him picking up the bow.** Verse 18.73, framed exactly like beat 1.
6. **You're allowed to ask it anything.**

Beat 3 is the one that matters: the same 700 marks staying mounted and changing meaning. The visual
rhyme between beats 1 and 5 — identical composition, a man who can now act — is the argument.

Skippable from the first frame, shown exactly once, and never shown to someone arriving on a
`/s/<id>` share link. If the corpus can't be read, the data beats are dropped rather than rendering
`0 verses` as though it were a fact.

## Onboarding, and what it's for

Eight cards (`ONBOARDING_CARDS` in `packages/shared/src/profile.ts`), every one skippable, with an
escape hatch on card one. Each card states its **payoff** — what visibly changes in Jeewan's answers
because you told him — and shows it after you answer. That's the mechanism that keeps eight
questions feeling like a conversation instead of a form.

The profile shapes the prompt at a specific position:

```
[0] system  frozen prefix: persona + all 18 chapter summaries   ← byte-identical every request
[1] system  your profile                                        ← changes rarely
[2] system  session memory                                      ← changes per session
[3] user    retrieved context + your question                   ← changes per turn
```

Putting the profile at `[1]` rather than inside `[0]` is what keeps the prefix stable enough for
prefix caching to be worth anything.

`weighing` — the "is anything weighing on you" card — carries one instruction above all others:
**hold it in mind, never bring it up unprompted.** A model handed personal facts without
instructions recites them back, which is exactly how this feature would feel creepy instead of
warm.

## Privacy posture

This is the most sensitive data in the app, so the rules are explicit and enforced in code:

- **The browser is the source of truth.** The profile lives in `localStorage`.
- It's sent with a chat request so the answer can be shaped by it, and the server holds it **only
  for the life of that request**.
- The sensitive `weighing` field is **never** persisted server-side, logged, or sent to an
  embedding provider. Signed-in readers may explicitly sync the other onboarding fields to
  their private Firestore account document so they can recover them on another device.
- Every field is optional, and every field is deletable from the UI.
- "Forget everything" clears the server-side memory **and** the local profile. A wipe that quietly
  kept your grief in `localStorage` would be a lie.

The memory panel shows `promptPreview` — the *literal* text injected into the system prompt, not a
summary of it. Anything the app remembers about a person should be visible to that person; a memory
you can't see or delete is a memory you didn't agree to.

Memory persists across restarts only when `SHARE_STORE_DIR` is set (it gets a `memory/`
subdirectory). Otherwise it's in-process and the panel says so.

### Firebase account setup

Account sessions support email/password and Google through Firebase Authentication. Fill the
`VITE_FIREBASE_*` web configuration and one of the server credential options in `.env`, enable
both providers in Firebase Authentication, and add the development and production hostnames under
**Authentication → Settings → Authorized domains**. Both methods exchange a short-lived Firebase
ID token for the same HTTP-only server session cookie; Firebase credentials are not persisted in
browser storage.

### ElevenLabs voice setup

Add `ELEVENLABS_API_KEY` to the server `.env` file; never expose it through a
`VITE_` variable. Jeewan defaults to the premade George voice from the ElevenLabs
API quickstart and the multilingual `eleven_v3` model so English, Hindi, Tamil,
Telugu, and Malayalam use the same voice control. Override
`ELEVENLABS_VOICE_ID` or `ELEVENLABS_MODEL_ID` when needed.

The current ElevenLabs free tier includes a limited monthly character allowance.
Free-tier output requires ElevenLabs attribution and is non-commercial. When the
key, quota, or provider is unavailable, the written answer continues to work and
the voice control reports that playback is unavailable.

---

## Duty of care
The Gita opens with Arjuna in total despair, and its themes are death, duty and despondency.
Readers will bring real distress here.

`safety.ts` runs **before** retrieval and can short-circuit it. On hopelessness, self-harm
ideation or acute crisis, Jeewan drops the scholarly register entirely, responds with plain human
warmth, and surfaces region-appropriate resources — **India: Tele-MANAS 14416, AASRA
+91-9820466726**, plus an international fallback. This path bypasses retrieval completely: no
verses, no citations, no rail. Answering that moment with a verse citation, as though it were a
database lookup, would be a failure of care.

The detector requires first-person framing plus intent or hopelessness markers. "Death" and
"dying" alone deliberately do **not** trip it — chapter 2 is largely about death, and
mis-flagging a legitimate question about it would break the app's actual purpose.

---

## Correctness: no invented verses

This is the single most important rule in the app, and it is enforced on the server, not in the
prompt alone.

Every ref the model emits is validated against the retrieved set before a `citation` event is
sent. A ref that was not retrieved gets **no citation event**, so the chip is never rendered, and
it is recorded in `usage.fabricatedRefs`. The DebugPanel shows that array as a loud warning
whenever it is non-empty. Client-side stripping alone would be insufficient — the server is the
only place that knows what was actually retrieved.

---

## Deviations from the original spec, and why

Recorded honestly so nothing here is a surprise.

1. **The LLM uses DeepInfra's direct OpenAI-compatible API.** `llm.ts` uses the same
   `deepseek-ai/DeepSeek-V4-Flash` model for answers, with `meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo`
   for rewrites, follow-ups, and pre-stream request fallback. Groq remains an option and has no `cache_control` /
   prompt-caching API.** Rather than fake it, the prompt is assembled with a byte-stable frozen
   prefix (persona + all 18 chapter summaries first, session memory next, per-turn content last)
   so any automatic prefix caching can hit and nothing volatile poisons it. An `AnthropicProvider`
   is implemented alongside it and *does* set `cache_control: {type:"ephemeral"}` on the final
   system block — set `LLM_PROVIDER=anthropic` with a key to use it. Second consequence: free-tier
   429s are the realistic failure mode, so rate-limit handling with `retry-after` → inline
   recoverable retry is load-bearing rather than decorative.
2. **`RetrievalStrategy` has a sixth value, `care`.** The spec lists five retrieval intents. The
   care path runs no retrieval at all, and reporting it as an empty `semantic` pass in the debug
   panel and in `/api/eval` would have been dishonest. On the care path no `sources` event is
   emitted and the client renders no rail.
3. **Qdrant payloads are read through an alias list, with a boot-time probe.** You confirmed the
   `gita_hybrid` collection already exists, which means the ingestion pipeline chose the payload
   field names and this app can't verify them. A mismatch would otherwise present as "retrieval
   silently returns nothing". So `payload.ts` reads every field through a list of the conventions
   used by the common public Gita datasets, and `probePayloadShape()` samples real points at boot
   and reports which names it actually found. `/api/health` marks the app degraded and names the
   missing fields. **If retrieval comes back empty, look there first** — it will tell you exactly
   which field name to add to `PAYLOAD_ALIASES`.
4. **Weak-score thresholds are per strategy.** `semantic` fuses with RRF, so its score is a
   reciprocal-rank sum (two arms agreeing at rank 1 ≈ 0.033), not a cosine. Sharing one threshold
   across cosine and RRF paths would be meaningless. Defaults live in `WEAK_THRESHOLD` and are
   overridable via `JEVAN_WEAK_*`; `/api/eval` echoes whatever it ran with.
5. **No ingestion pipeline is included**, per your answer that the collection is already populated.
   Nothing in this app ever writes to Qdrant. `QWEN_TARGET_DIM` is still exported from
   `packages/shared` as the shared constant an ingestion pipeline would import.
6. **No `dotenv` dependency.** `env.ts` contains a small `.env` parser instead, to keep the
   runtime dependency surface honest.
7. **`RetrievalStrategy` gained `care`, and Jeewan still never speaks as Krishna.** When the
   personalisation work went in, the option to have him answer in Krishna's first-person voice was
   considered and deliberately declined: the duty-of-care path and the "Shankara reads this
   differently" honesty both break if he impersonates a deity, and readers in crisis are exactly
   who that path exists for. Krishna is the source; Jeewan is the speaker.
8. **Onboarding is eight cards, which is more than a conversion-optimised flow would ask.** That
   was a deliberate call for depth over funnel. The mitigations are in the design, not the length:
   every card skippable, an escape hatch on card one, and a stated payoff per card.

---

## Errors

Every failure is inline, typed and recoverable. Never an `alert()`, never a blank screen, never
losing the partial answer already on screen.

| Condition                    | Behaviour                                                       |
| ---------------------------- | --------------------------------------------------------------- |
| Embedding provider down      | Silent fallback to local ONNX e5-small → `dense_web`. Noted in the debug panel only. |
| Qdrant unreachable           | "Jeewan cannot reach the library right now." + Retry.             |
| LLM rate limited (429)       | Inline retry preserving history, with the `retry-after` delay.   |
| Stream drops                 | Auto-reattach via `Last-Event-ID` with a subtle "reconnecting" hint. |
| Model cites an unretrieved ref | Chip stripped, flagged in the debug panel.                     |

---

## Scripts

| Command           | Effect                                                        |
| ----------------- | ------------------------------------------------------------- |
| `pnpm dev`        | Build shared, then server (`:8787`) + Vite (`:5173`) in parallel |
| `pnpm build`      | shared → web → server                                          |
| `pnpm start`      | Run the production server (serves the built frontend too)      |
| `pnpm typecheck`  | Typecheck every package                                        |

## Docker

`apps/server/Dockerfile` is multi-stage and builds the whole workspace, ending with a non-root
runtime that serves the API *and* the built frontend on one port.

```bash
docker build -f apps/server/Dockerfile -t jevan .
docker run --env-file .env -p 8787:8787 jevan
```

If you expect the ONNX fallback to serve real traffic, mount `ONNX_CACHE_DIR` as a volume — the
model downloads on first use.

## Keyboard

| Key            | Action                    |
| -------------- | ------------------------- |
| `⌘K` / `Ctrl+K`| Command palette — jump to any verse |
| `⌘/` / `Ctrl+/`| Debug panel               |
| `Enter`        | Send · `Shift+Enter` newline |
| `Esc`          | Close whatever is open    |

---

## Troubleshooting

**Retrieval returns nothing, but Qdrant is reachable.** Check `/api/health` →
`qdrant.payloadProbe`. The collection is pre-existing, so this app reads every payload field
through an alias list; the probe reports which names it actually found and which required ones
it could not. Add the real name to `PAYLOAD_ALIASES` in `packages/shared/src/payload.ts`.

**Answers feel vaguely off and scores look plausible.** Compare `health.embedding.targetDim`
against the dimension the collection was ingested at. A mismatch keeps working and quietly
destroys recall, because the query vectors no longer live in the collection's space.

**`Failed to find Response internal state key` on boot.** `@hono/node-server@1.13.7` prints this
on Node 25, which is ahead of what it supports. `engines` asks for Node 22+; use **Node 22 LTS**
for anything you care about, since this warning sits on the code path that adapts `Response`
objects and SSE streaming is exactly what would break first. It is benign in the request handler
itself — routes and error shapes verify correctly on 25 — but it is not a combination to ship on.

**`listen EPERM`.** The process could not bind a socket; that is the environment, not the app.
The server binds `127.0.0.1` in development and `0.0.0.0` in production.

**Groq 429s.** Expected on the free tier — every turn sends the persona plus 18 chapter summaries
plus ~8 passages. The UI retries inline and preserves history. If it is constant, the lever is
dropping the chapter summaries from the frozen prefix for non-chapter intents, at the cost of
prefix stability.
