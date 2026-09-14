import { Hono } from "hono";
import { z } from "zod";
import { LanguageSchema, type Language } from "@jevan/shared";
import { env } from "../env.js";
import { log } from "../logger.js";
import { redactSecrets } from "../lib/redact.js";

const SpeechRequestSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
  language: LanguageSchema,
});

const sarvamLangCodes: Record<Language, string> = {
  hi: "hi-IN",
  en: "en-IN",
  ta: "ta-IN",
  te: "te-IN",
  ml: "ml-IN",
};

const elevenLabsLangCodes: Record<Language, string> = {
  en: "en",
  hi: "hi",
  ta: "ta",
  te: "te",
  ml: "ml",
};

/**
 * Strips markdown styling, blockquotes, horizontal rules, and verse citation chips
 * (e.g. `[2.47]` or `[BG 2.47]`) so only the clean, natural message given by
 * Jeewan is recited.
 */
export function cleanSpokenText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\[\d+\.\d+\]/g, "")
    .replace(/\[BG\s*\d+\.\d+\]/gi, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^\s*>\s*/gm, "")
    .replace(/^[-*_]{3,}\s*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits text into chunks of at most maxChars (default 480) along sentence boundaries.
 * Sarvam accepts at most 3 items in the inputs list per request.
 */
export function chunkForSarvam(text: string, maxChars = 480, maxItems = 3): string[] {
  if (text.length <= maxChars) return [text];
  const sentences = text.split(/(?<=[।.!?\n])\s+/);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if ((current + " " + sentence).trim().length <= maxChars) {
      current = (current + " " + sentence).trim();
    } else {
      if (current.length > 0) {
        chunks.push(current);
        if (chunks.length >= maxItems) break;
      }
      if (sentence.length > maxChars) {
        let remaining = sentence;
        while (remaining.length > maxChars && chunks.length < maxItems) {
          const slicePoint = remaining.lastIndexOf(" ", maxChars);
          const cut = slicePoint > 0 ? slicePoint : maxChars;
          chunks.push(remaining.slice(0, cut).trim());
          remaining = remaining.slice(cut).trim();
        }
        current = remaining;
      } else {
        current = sentence;
      }
    }
  }

  if (current.length > 0 && chunks.length < maxItems) {
    chunks.push(current);
  }

  return chunks.slice(0, maxItems);
}

let useFallbackVoice = false;

export const speechRoutes = new Hono().post("/", async (c) => {
  const parsed = SpeechRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: { code: "BAD_REQUEST", message: "Text and language are required.", recoverable: false } }, 400);
  }

  const cleanText = cleanSpokenText(parsed.data.text);
  if (cleanText.length === 0) {
    return c.json({ error: { code: "BAD_REQUEST", message: "No speakable text found.", recoverable: false } }, 400);
  }

  // 1. Prioritize Sarvam AI (Indic TTS)
  if (env.SARVAM_API_KEY !== null) {
    try {
      const chunks = chunkForSarvam(cleanText);
      const sarvamRes = await fetch("https://api.sarvam.ai/text-to-speech", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "api-subscription-key": env.SARVAM_API_KEY,
        },
        body: JSON.stringify({
          inputs: chunks,
          target_language_code: sarvamLangCodes[parsed.data.language] ?? "hi-IN",
          speaker: env.SARVAM_SPEAKER,
          model: env.SARVAM_MODEL_ID,
          speech_sample_rate: 22050,
          enable_preprocessing: true,
        }),
        signal: AbortSignal.timeout(25_000),
      });

      if (sarvamRes.ok) {
        const data = (await sarvamRes.json()) as { audios?: string[] };
        if (data.audios && data.audios.length > 0 && data.audios[0]) {
          const audioBuffer = Buffer.from(data.audios[0], "base64");
          return new Response(audioBuffer, {
            status: 200,
            headers: {
              "content-type": "audio/wav",
              "cache-control": "private, max-age=3600",
            },
          });
        }
      } else {
        const errBody = await sarvamRes.text().catch(() => "");
        log.error("Sarvam TTS failed", {
          status: sarvamRes.status,
          error: redactSecrets(errBody),
        });
      }
    } catch (err) {
      log.error("Sarvam TTS error", {
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  }

  // 2. Fallback to ElevenLabs if configured
  if (env.ELEVENLABS_API_KEY !== null) {
    const apiKey = env.ELEVENLABS_API_KEY;
    const requestVoice = (voiceId: string): Promise<Response> => fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          text: cleanText,
          model_id: env.ELEVENLABS_MODEL_ID,
          language_code: elevenLabsLangCodes[parsed.data.language],
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.78,
            style: 0.18,
            use_speaker_boost: true,
            speed: 0.94,
          },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );

    let upstream: Response | null = null;
    try {
      upstream = await requestVoice(useFallbackVoice ? env.ELEVENLABS_FALLBACK_VOICE_ID : env.ELEVENLABS_VOICE_ID);
      if ([400, 402, 403].includes(upstream.status) && !useFallbackVoice && env.ELEVENLABS_VOICE_ID !== env.ELEVENLABS_FALLBACK_VOICE_ID) {
        upstream = await requestVoice(env.ELEVENLABS_FALLBACK_VOICE_ID);
        if (upstream.ok) useFallbackVoice = true;
      }
      if (upstream.ok) {
        return new Response(upstream.body, {
          status: 200,
          headers: {
            "content-type": upstream.headers.get("content-type") ?? "audio/mpeg",
            "cache-control": "private, max-age=3600",
          },
        });
      }
    } catch {
      // Degrade gracefully to error response so browser speechSynthesis picks up
    }
  }

  return c.json({ error: { code: "TTS_UNAVAILABLE", message: "Voice playback is unavailable right now.", recoverable: true } }, 502);
});
