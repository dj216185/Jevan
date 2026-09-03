import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  compareRefs,
  normaliseRef,
  type Language,
  type MemoryItem,
  type MemoryItemKind,
  type MemoryReason,
  type MemoryView,
  type UserProfile,
} from "@jevan/shared";
import { env, REPO_ROOT } from "../env.js";
import { log } from "../logger.js";
import { LRU } from "../lib/lru.js";
import { deleteAccountMemory, getAccountMemory, updateAccountMemory } from "./firebase.js";

/** Anything retained must be visible, attributable, editable when user-authored, and deletable. */
export interface MemoryIdentity {
  kind: "account" | "anonymous";
  id: string;
}

export interface SessionMemory {
  version: 2;
  items: MemoryItem[];
  turns: number;
  enabled: boolean;
  updatedAt: number;
}

export const SAFE_MEMORY_KEY = /^[A-Za-z0-9_-]{8,128}$/;

const MAX_ENTRIES = 500;
const CAPS: Record<MemoryItemKind, number> = {
  topic: 12,
  verse: 40,
  personal: 6,
  pinned: 8,
};
const DAY_MS = 86_400_000;
const entries = new LRU<string, SessionMemory>(MAX_ENTRIES);
const diskWrites = new Map<string, Promise<void>>();

const TOPICS = [
  ["dharma", /\bdharma\b/i, /धर्म/u, "dharma", "धर्म"],
  ["karma", /\bkarma\b/i, /कर्म/u, "karma", "कर्म"],
  ["moksha", /\bmoksha\b/i, /मोक्ष|मुक्ति/u, "moksha", "मोक्ष"],
  ["bhakti", /\bbhakti|devotion\b/i, /भक्ति/u, "bhakti", "भक्ति"],
  ["yoga", /\byoga\b/i, /योग/u, "yoga", "योग"],
  ["grief", /\bgrief|grieving\b/i, /शोक|दुख|दुःख/u, "grief", "शोक"],
  ["duty", /\bduty\b/i, /कर्तव्य|फ़र्ज़|फर्ज़/u, "duty", "कर्तव्य"],
  ["death", /\bdeath\b/i, /मृत्यु|मौत/u, "death", "मृत्यु"],
  ["detachment", /\bdetachment\b/i, /अनासक्ति|वैराग्य/u, "detachment", "अनासक्ति"],
  ["renunciation", /\brenunciation\b/i, /संन्यास|त्याग/u, "renunciation", "संन्यास"],
  ["desire", /\bdesire\b/i, /इच्छा|कामना/u, "desire", "इच्छा"],
  ["fear", /\bfear\b/i, /भय|डर/u, "fear", "डर"],
  ["anger", /\banger\b/i, /क्रोध|गुस्सा/u, "anger", "क्रोध"],
  ["suffering", /\bsuffering\b/i, /पीड़ा|कष्ट/u, "suffering", "पीड़ा"],
  ["self", /\bthe self|atman\b/i, /आत्मा|आत्मन्/u, "the self", "आत्मा"],
  ["action", /\baction\b/i, /क्रिया/u, "action", "क्रिया"],
  ["knowledge", /\bknowledge\b/i, /ज्ञान/u, "knowledge", "ज्ञान"],
  ["meditation", /\bmeditation\b/i, /ध्यान/u, "meditation", "ध्यान"],
  ["surrender", /\bsurrender\b/i, /समर्पण/u, "surrender", "समर्पण"],
  ["equanimity", /\bequanimity\b/i, /समत्व|समभाव/u, "equanimity", "समत्व"],
  ["doubt", /\bdoubt\b/i, /संदेह|दुविधा/u, "doubt", "दुविधा"],
  ["despair", /\bdespair\b/i, /निराशा/u, "despair", "निराशा"],
  ["war", /\bwar\b/i, /युद्ध/u, "war", "युद्ध"],
  ["caste", /\bcaste\b/i, /जाति/u, "caste", "जाति"],
  ["sacrifice", /\bsacrifice\b/i, /यज्ञ|बलिदान/u, "sacrifice", "यज्ञ"],
  ["faith", /\bfaith\b/i, /श्रद्धा|विश्वास/u, "faith", "श्रद्धा"],
  ["rebirth", /\brebirth\b/i, /पुनर्जन्म/u, "rebirth", "पुनर्जन्म"],
  ["time", /\btime\b/i, /समय|काल/u, "time", "समय"],
] as const;

const ENGLISH_PERSONAL_RE =
  /\b(?:i|i'?m|im)\s+(?:am\s+)?(?:currently\s+)?(caring for [^.?!,]{3,80}|dealing with [^.?!,]{3,80}|going through [^.?!,]{3,80}|struggling with [^.?!,]{3,80}|facing [^.?!,]{3,80}|a [a-z ]{3,40}(?:student|teacher|doctor|soldier|engineer|parent|nurse|lawyer)|have to (?:make|decide) [^.?!,]{3,80}|grieving [^.?!,]{3,80})/gi;
const HINDI_PERSONAL_RE =
  /(?:मैं|मुझे|मेरी|मेरे)\s+[^।.!?\n]{0,90}(?:जूझ|गुज़र|गुजर|देखभाल|फैसला|निर्णय|चिंता|परेशान|शोक|दुखी|ज़िम्मेदार|जिम्मेदार)[^।.!?\n]{0,60}/gu;

export function accountMemoryIdentity(id: string): MemoryIdentity {
  return { kind: "account", id };
}

export function anonymousMemoryIdentity(sessionId: string, profile: UserProfile | null): MemoryIdentity {
  const proposed = profile?.userId;
  return {
    kind: "anonymous",
    id: proposed !== undefined && SAFE_MEMORY_KEY.test(proposed) ? proposed : sessionId,
  };
}

function cacheKey(identity: MemoryIdentity): string {
  return `${identity.kind}:${identity.id}`;
}

function fresh(): SessionMemory {
  return { version: 2, items: [], turns: 0, enabled: true, updatedAt: Date.now() };
}

function inferredReason(kind: MemoryItemKind): MemoryReason {
  if (kind === "verse") return "verse-cited";
  if (kind === "pinned") return "reader-pinned";
  return "reader-mentioned";
}

/** Validate current records and migrate the previous firstSeen/count-only shape. */
function parseMemory(value: unknown): SessionMemory | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw["items"]) || typeof raw["turns"] !== "number") return null;

  const items: MemoryItem[] = [];
  for (const candidate of raw["items"]) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const item = candidate as Record<string, unknown>;
    const kind = item["kind"];
    if (kind !== "topic" && kind !== "verse" && kind !== "personal" && kind !== "pinned") continue;
    if (typeof item["id"] !== "string" || typeof item["value"] !== "string") continue;
    const firstSeen = typeof item["firstSeen"] === "number" ? item["firstSeen"] : Date.now();
    const count = typeof item["count"] === "number" && item["count"] >= 1 ? Math.floor(item["count"]) : 1;
    const lastSeen = typeof item["lastSeen"] === "number" ? item["lastSeen"] : firstSeen;
    const reasonRaw = item["reason"];
    const reason: MemoryReason = reasonRaw === "reader-mentioned" || reasonRaw === "verse-cited" || reasonRaw === "reader-pinned"
      ? reasonRaw
      : inferredReason(kind);
    items.push({ id: item["id"], kind, value: item["value"], firstSeen, lastSeen, count, reason });
  }

  const turns = Number.isFinite(raw["turns"]) ? Math.max(0, Math.floor(raw["turns"] as number)) : 0;
  const updatedAt = typeof raw["updatedAt"] === "number"
    ? raw["updatedAt"]
    : items.reduce((latest, item) => Math.max(latest, item.lastSeen), Date.now());
  return {
    version: 2,
    items,
    turns,
    enabled: typeof raw["enabled"] === "boolean" ? raw["enabled"] : true,
    updatedAt,
  };
}

function memoryDir(): string | null {
  return env.SHARE_STORE_DIR === null ? null : resolve(REPO_ROOT, env.SHARE_STORE_DIR, "memory");
}

function filePath(identity: MemoryIdentity): string | null {
  if (identity.kind !== "anonymous" || !SAFE_MEMORY_KEY.test(identity.id)) return null;
  const dir = memoryDir();
  return dir === null ? null : resolve(dir, `${identity.id}.json`);
}

function expired(entry: SessionMemory): boolean {
  return entry.updatedAt + env.MEMORY_RETENTION_DAYS * DAY_MS <= Date.now();
}

function loadAnonymous(identity: MemoryIdentity): SessionMemory | null {
  const key = cacheKey(identity);
  const cached = entries.get(key);
  if (cached !== undefined) {
    if (!expired(cached)) return cached;
    entries.delete(key);
  }
  const path = filePath(identity);
  if (path === null || !existsSync(path)) return null;
  try {
    const parsed = parseMemory(JSON.parse(readFileSync(path, "utf8")) as unknown);
    if (parsed === null || expired(parsed)) {
      void unlink(path).catch(() => undefined);
      return null;
    }
    entries.set(key, parsed);
    return parsed;
  } catch (err) {
    log.warn("could not read conversational memory", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

function queueDiskWrite(identity: MemoryIdentity, entry: SessionMemory | null): Promise<void> {
  const path = filePath(identity);
  const dir = memoryDir();
  if (path === null || dir === null) return Promise.resolve();
  const key = cacheKey(identity);
  const previous = diskWrites.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    if (entry === null) {
      if (existsSync(path)) await unlink(path);
      return;
    }
    await mkdir(dir, { recursive: true });
    const temporary = resolve(dir, `.${identity.id}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(entry), "utf8");
      await rename(temporary, path);
    } catch (err) {
      if (existsSync(temporary)) await unlink(temporary).catch(() => undefined);
      throw err;
    }
  }).catch((err: unknown) => {
    log.warn("could not persist conversational memory", { error: err instanceof Error ? err.message : String(err) });
  }).finally(() => {
    if (diskWrites.get(key) === next) diskWrites.delete(key);
  });
  diskWrites.set(key, next);
  return next;
}

async function read(identity: MemoryIdentity): Promise<SessionMemory | null> {
  if (identity.kind === "account") return parseMemory(await getAccountMemory(identity.id));
  return loadAnonymous(identity);
}

async function mutate(
  identity: MemoryIdentity,
  change: (entry: SessionMemory) => SessionMemory,
): Promise<SessionMemory> {
  if (identity.kind === "account") {
    const stored = await updateAccountMemory(identity.id, env.MEMORY_RETENTION_DAYS, (current) => {
      const next = change(parseMemory(current) ?? fresh());
      return next as unknown as Record<string, unknown>;
    });
    return parseMemory(stored) ?? fresh();
  }

  const next = change(loadAnonymous(identity) ?? fresh());
  entries.set(cacheKey(identity), next);
  await queueDiskWrite(identity, next);
  return next;
}

function stableTextId(value: string): string {
  const normalized = value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
  return createHash("sha256").update(normalized).digest("base64url").slice(0, 18);
}

function touch(
  entry: SessionMemory,
  kind: MemoryItemKind,
  raw: string,
  reason: MemoryReason,
  explicitId?: string,
): void {
  const value = raw.replace(/\s+/g, " ").trim().slice(0, 240);
  if (value === "") return;
  const ref = kind === "verse" ? (normaliseRef(value) ?? value) : value;
  const id = explicitId ?? (kind === "verse" ? `verse:${ref}` : `${kind}:${stableTextId(ref)}`);
  const now = Date.now();
  const index = entry.items.findIndex((item) => item.id === id);
  if (index >= 0) {
    const existing = entry.items[index];
    if (existing === undefined) return;
    entry.items.splice(index, 1);
    entry.items.push({ ...existing, value: ref, reason, lastSeen: now, count: existing.count + 1 });
  } else {
    entry.items.push({ id, kind, value: ref, firstSeen: now, lastSeen: now, count: 1, reason });
  }
  while (entry.items.filter((item) => item.kind === kind).length > CAPS[kind]) {
    const oldest = entry.items.findIndex((item) => item.kind === kind);
    if (oldest < 0) break;
    entry.items.splice(oldest, 1);
  }
}

function learnTopics(entry: SessionMemory, question: string, language: Language): void {
  for (const [id, english, hindi, englishLabel, hindiLabel] of TOPICS) {
    if ((language === "hi" ? hindi : english).test(question)) {
      touch(entry, "topic", language === "hi" ? hindiLabel : englishLabel, "reader-mentioned", `topic:${id}`);
    }
  }
}

function learnPersonal(entry: SessionMemory, question: string, language: Language): void {
  const matches = language === "hi"
    ? [...question.matchAll(HINDI_PERSONAL_RE)].map((match) => match[0])
    : [...question.matchAll(ENGLISH_PERSONAL_RE)].map((match) => match[1]);
  for (const match of matches) {
    if (match !== undefined) touch(entry, "personal", match, "reader-mentioned");
  }
}

export async function recordTurn(
  identity: MemoryIdentity,
  args: { question: string; refs: string[]; language: Language },
): Promise<void> {
  await mutate(identity, (entry) => {
    if (!entry.enabled) return entry;
    entry.turns += 1;
    learnTopics(entry, args.question, args.language);
    learnPersonal(entry, args.question, args.language);
    for (const ref of args.refs) touch(entry, "verse", ref, "verse-cited");
    entry.updatedAt = Date.now();
    return entry;
  });
}

function topicLabel(item: MemoryItem, language: Language): string {
  if (item.kind !== "topic" || !item.id.startsWith("topic:")) return item.value;
  const id = item.id.slice("topic:".length);
  const topic = TOPICS.find(([topicId]) => topicId === id);
  return topic === undefined ? item.value : (language === "hi" ? topic[4] : topic[3]);
}

function compactEntry(entry: SessionMemory | null, language: Language): string {
  if (entry === null || entry.items.length === 0 || !entry.enabled) return "";
  const topics = entry.items.filter((item) => item.kind === "topic").map((item) => topicLabel(item, language));
  const refs = entry.items.filter((item) => item.kind === "verse").map((item) => item.value);
  const personal = entry.items.filter((item) => item.kind === "personal").map((item) => item.value);
  const pinned = entry.items.filter((item) => item.kind === "pinned").map((item) => item.value);
  const parts: string[] = [];

  if (language === "hi") {
    if (topics.length > 0) parts.push(`इस पाठक ने पहले इन विषयों पर बात की है: ${topics.join(", ")}।`);
    if (refs.length > 0) parts.push(`इस पाठक को पहले ये श्लोक दिखाए गए हैं: ${[...refs].sort(compareRefs).join(", ")}। सही होने पर इनका संदर्भ दें; इन्हें हर बार नया बताकर फिर से न समझाएँ।`);
    if (personal.length > 0) parts.push(`पाठक ने अपनी स्थिति के बारे में कहा है: ${personal.join("; ")}। इसे हल्के से ध्यान में रखें; बिना ज़रूरत खुद से इसका ज़िक्र न करें।`);
    if (pinned.length > 0) parts.push(`पाठक ने साफ़ तौर पर इन बातों को याद रखने को कहा है: ${pinned.join("; ")}।`);
  } else {
    if (topics.length > 0) parts.push(`You've already discussed with this reader: ${topics.join(", ")}.`);
    if (refs.length > 0) parts.push(`Verses already cited in this conversation: ${[...refs].sort(compareRefs).join(", ")}. Refer back to these rather than re-explaining them as though they were new.`);
    if (personal.length > 0) parts.push(`The reader has mentioned: ${personal.join("; ")}. Hold this lightly—do not bring it up unprompted, but let it inform how you answer.`);
    if (pinned.length > 0) parts.push(`The reader explicitly asked you to remember: ${pinned.join("; ")}.`);
  }
  return parts.join("\n");
}

export async function compactMemory(identity: MemoryIdentity, language: Language): Promise<string> {
  return compactEntry(await read(identity), language);
}

export async function memoryView(identity: MemoryIdentity, language: Language): Promise<MemoryView> {
  const entry = await read(identity);
  const effective = entry ?? fresh();
  const storage = identity.kind === "account" ? "firebase" : memoryDir() === null ? "session" : "disk";
  return {
    turns: effective.turns,
    items: [...effective.items].sort((a, b) => b.lastSeen - a.lastSeen || b.count - a.count),
    promptPreview: compactEntry(entry, language),
    persistent: storage !== "session",
    enabled: effective.enabled,
    storage,
    retentionDays: storage === "session" ? null : env.MEMORY_RETENTION_DAYS,
    updatedAt: entry?.updatedAt ?? null,
  };
}

export async function setMemoryEnabled(identity: MemoryIdentity, enabled: boolean): Promise<void> {
  await mutate(identity, (entry) => ({ ...entry, enabled, updatedAt: Date.now() }));
}

export async function upsertPinnedMemory(identity: MemoryIdentity, value: string, itemId?: string): Promise<void> {
  await mutate(identity, (entry) => {
    const now = Date.now();
    if (itemId !== undefined) {
      const index = entry.items.findIndex((item) => item.id === itemId && item.kind === "pinned");
      const existing = index >= 0 ? entry.items[index] : undefined;
      if (existing !== undefined) {
        entry.items.splice(index, 1, { ...existing, value: value.trim(), lastSeen: now, reason: "reader-pinned" });
      }
    } else {
      touch(entry, "pinned", value, "reader-pinned", `pinned:${randomUUID()}`);
    }
    entry.updatedAt = now;
    return entry;
  });
}

export async function forgetItem(identity: MemoryIdentity, itemId: string): Promise<void> {
  await mutate(identity, (entry) => ({
    ...entry,
    items: entry.items.filter((item) => item.id !== itemId),
    updatedAt: Date.now(),
  }));
}

export async function forgetKind(identity: MemoryIdentity, kind: MemoryItemKind): Promise<void> {
  await mutate(identity, (entry) => ({
    ...entry,
    items: entry.items.filter((item) => item.kind !== kind),
    updatedAt: Date.now(),
  }));
}

export async function forgetAll(identity: MemoryIdentity): Promise<void> {
  if (identity.kind === "account") {
    await deleteAccountMemory(identity.id);
    return;
  }
  entries.delete(cacheKey(identity));
  await queueDiskWrite(identity, null);
}

/** Move pre-login memory into the authenticated account exactly once, then remove the anonymous copy. */
export async function claimAnonymousMemory(account: MemoryIdentity, anonymous: MemoryIdentity): Promise<void> {
  if (account.kind !== "account" || anonymous.kind !== "anonymous") return;
  const source = await read(anonymous);
  if (source === null || (source.items.length === 0 && source.turns === 0)) return;
  await mutate(account, (target) => {
    for (const item of source.items) {
      const existing = target.items.find((candidate) => candidate.id === item.id);
      if (existing === undefined) target.items.push(item);
      else {
        existing.count += item.count;
        existing.firstSeen = Math.min(existing.firstSeen, item.firstSeen);
        existing.lastSeen = Math.max(existing.lastSeen, item.lastSeen);
      }
    }
    target.turns += source.turns;
    target.updatedAt = Date.now();
    target.items.sort((a, b) => a.lastSeen - b.lastSeen);
    for (const kind of ["topic", "verse", "personal", "pinned"] as const) {
      while (target.items.filter((item) => item.kind === kind).length > CAPS[kind]) {
        const oldest = target.items.findIndex((item) => item.kind === kind);
        if (oldest < 0) break;
        target.items.splice(oldest, 1);
      }
    }
    return target;
  });
  await forgetAll(anonymous);
}
