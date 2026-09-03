import { createHash } from "node:crypto";
import { applicationDefault, cert, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getAuth, type DecodedIdToken, type UserRecord } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import type { AccountProfile, PublicUser } from "@jevan/shared";
import { env } from "../env.js";

/** Firebase Authentication sessions and the small Firestore account-profile store. */
export class FirebaseAuthError extends Error {
  constructor(
    readonly code: "AUTH_UNCONFIGURED" | "INVALID_CREDENTIALS" | "NOT_AUTHENTICATED",
    message: string,
  ) {
    super(message);
    this.name = "FirebaseAuthError";
  }
}

let app: App | null = null;
let ready = false;
let lastError: string | null = null;

function firebaseApp(): App {
  if (app !== null) return app;
  if (env.FIREBASE_PROJECT_ID === null) {
    throw new FirebaseAuthError("AUTH_UNCONFIGURED", "Firebase is not configured on this server.");
  }
  try {
    const encoded = env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    const credential = encoded === null
      ? applicationDefault()
      : cert(JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as ServiceAccount);
    app = getApps()[0] ?? initializeApp({
      credential,
      projectId: env.FIREBASE_PROJECT_ID,
    });
    lastError = null;
    return app;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw new FirebaseAuthError("AUTH_UNCONFIGURED", "Firebase is not configured on this server.");
  }
}

export async function firebaseBoot(): Promise<void> {
  const current = firebaseApp();
  try {
    await Promise.all([
      getAuth(current).listUsers(1),
      getFirestore(current).collection("accounts").limit(1).get(),
    ]);
    ready = true;
    lastError = null;
  } catch (err) {
    ready = false;
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

export function firebaseHealth(): { configured: boolean; connected: boolean; lastError: string | null } {
  return { configured: env.FIREBASE_PROJECT_ID !== null, connected: ready, lastError };
}

function toPublic(user: UserRecord): PublicUser {
  const createdAt = Date.parse(user.metadata.creationTime);
  return {
    id: user.uid,
    email: user.email ?? "",
    name: user.displayName ?? "",
    createdAt: Number.isFinite(createdAt) ? createdAt : 0,
  };
}

async function userFromClaims(claims: DecodedIdToken): Promise<PublicUser> {
  return toPublic(await getAuth(firebaseApp()).getUser(claims.uid));
}

/** Exchange a recently minted Firebase ID token for a server-only session cookie. */
export async function createFirebaseSession(
  idToken: string,
): Promise<{ cookie: string; user: PublicUser }> {
  try {
    const auth = getAuth(firebaseApp());
    const claims = await auth.verifyIdToken(idToken, true);
    if (Date.now() / 1000 - claims.auth_time > 5 * 60) {
      throw new FirebaseAuthError("INVALID_CREDENTIALS", "Recent sign-in is required.");
    }
    const [cookie, user] = await Promise.all([
      auth.createSessionCookie(idToken, { expiresIn: env.AUTH_COOKIE_MAX_AGE_MS }),
      userFromClaims(claims),
    ]);
    return { cookie, user };
  } catch (err) {
    if (err instanceof FirebaseAuthError) throw err;
    throw new FirebaseAuthError("INVALID_CREDENTIALS", "The Firebase sign-in could not be verified.");
  }
}

export async function verifyFirebaseSession(token: string): Promise<PublicUser | null> {
  try {
    const claims = await getAuth(firebaseApp()).verifySessionCookie(token, false);
    return await userFromClaims(claims);
  } catch {
    return null;
  }
}

/** `weighing` is intentionally excluded: it must never be persisted server-side. */
const NON_SENSITIVE: { [K in keyof AccountProfile]?: true } = {
  name: true,
  broughtYou: true,
  season: true,
  stance: true,
  wants: true,
  duties: true,
  familiarity: true,
  pace: true,
  completedAt: true,
  skipped: true,
  v: true,
};

export async function saveAccountProfile(userId: string, profile: AccountProfile): Promise<void> {
  const sanitized: Record<string, unknown> = { userId, updatedAt: Date.now() };
  for (const [key, value] of Object.entries(profile)) {
    if (key in NON_SENSITIVE && value !== undefined) sanitized[key] = value;
  }
  await getFirestore(firebaseApp()).collection("accounts").doc(userId).set(sanitized);
}

export async function deleteAccountProfile(userId: string): Promise<void> {
  await getFirestore(firebaseApp()).collection("accounts").doc(userId).delete();
}

export async function getAccountProfile(userId: string): Promise<AccountProfile | null> {
  const snapshot = await getFirestore(firebaseApp()).collection("accounts").doc(userId).get();
  if (!snapshot.exists) return null;
  const { updatedAt: _updated, ...profile } = snapshot.data() ?? {};
  return profile as AccountProfile;
}

/** Keep Firebase UIDs out of document paths while retaining a stable owner key. */
function memoryDocumentId(userId: string): string {
  return createHash("sha256").update(userId).digest("base64url");
}

function expiryMs(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Read signed-in conversational memory, enforcing expiry even before Firestore TTL runs. */
export async function getAccountMemory(userId: string): Promise<unknown | null> {
  const ref = getFirestore(firebaseApp()).collection("conversationMemory").doc(memoryDocumentId(userId));
  const snapshot = await ref.get();
  if (!snapshot.exists) return null;
  const data = snapshot.data() ?? {};
  const expires = expiryMs(data["expiresAt"]);
  if (expires !== null && expires <= Date.now()) {
    await ref.delete();
    return null;
  }
  return data["memory"] ?? null;
}

/**
 * A transaction prevents two tabs or server instances from dropping each
 * other's updates. The callback operates on an opaque value; memory.ts owns
 * validation and migration of that value.
 */
export async function updateAccountMemory(
  userId: string,
  retentionDays: number,
  update: (current: unknown | null) => Record<string, unknown> | null,
): Promise<Record<string, unknown> | null> {
  const db = getFirestore(firebaseApp());
  const ref = db.collection("conversationMemory").doc(memoryDocumentId(userId));
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data() ?? {};
    const expires = expiryMs(data["expiresAt"]);
    const current = expires !== null && expires <= Date.now() ? null : (data["memory"] ?? null);
    const next = update(current);
    if (next === null) {
      transaction.delete(ref);
      return null;
    }
    const now = Date.now();
    transaction.set(ref, {
      memory: next,
      updatedAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + retentionDays * 86_400_000),
    });
    return next;
  });
}

export async function deleteAccountMemory(userId: string): Promise<void> {
  await getFirestore(firebaseApp())
    .collection("conversationMemory")
    .doc(memoryDocumentId(userId))
    .delete();
}

/** Atomically spend one account preview question, idempotent per logical turn. */
export async function consumeAccountTrialQuestion(
  userId: string,
  turnId: string,
  limit: number,
): Promise<boolean> {
  const db = getFirestore(firebaseApp());
  const ref = db.collection("accountAccess").doc(memoryDocumentId(userId));
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data() ?? {};
    if (data["referralGranted"] === true) return true;
    const count = typeof data["questionCount"] === "number" ? data["questionCount"] : 0;
    const rawTurnIds = Array.isArray(data["turnIds"]) ? data["turnIds"] : [];
    const turnIds = rawTurnIds.filter((value): value is string => typeof value === "string").slice(-12);
    if (turnIds.includes(turnId)) return true;
    if (count >= limit) return false;
    transaction.set(ref, {
      questionCount: count + 1,
      turnIds: [...turnIds, turnId].slice(-12),
      updatedAt: Timestamp.now(),
    }, { merge: true });
    return true;
  });
}

/** Claim an owner-issued referral once. Replaying it for the same account is safe. */
export async function claimReferralCode(userId: string, codeHash: string): Promise<boolean> {
  const db = getFirestore(firebaseApp());
  const claimRef = db.collection("referralClaims").doc(codeHash);
  const accessRef = db.collection("accountAccess").doc(memoryDocumentId(userId));
  const owner = memoryDocumentId(userId);
  return db.runTransaction(async (transaction) => {
    const claim = await transaction.get(claimRef);
    if (claim.exists && claim.data()?.["owner"] !== owner) return false;
    if (!claim.exists) transaction.create(claimRef, { owner, claimedAt: Timestamp.now() });
    // The entitlement belongs to the Firebase account, not this browser. It
    // therefore survives logout/login, cleared cookies, and server restarts.
    transaction.set(accessRef, {
      referralGranted: true,
      referralGrantedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }, { merge: true });
    return true;
  });
}
