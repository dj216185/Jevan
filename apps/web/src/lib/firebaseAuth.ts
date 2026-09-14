import {
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "firebase/auth";
import { firebaseAuth } from "./firebase.js";

export class FirebaseClientAuthError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FirebaseClientAuthError";
    this.code = code;
  }
}

function mappedError(err: unknown): FirebaseClientAuthError {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  if (err instanceof Error && err.message.includes("Firebase web configuration is incomplete")) {
    return new FirebaseClientAuthError("GOOGLE_UNAVAILABLE", "Google sign-in is not configured for this site.");
  }
  if (code === "auth/email-already-in-use") {
    return new FirebaseClientAuthError("EMAIL_TAKEN", "That email is already registered.");
  }
  if (["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password", "auth/invalid-email"].includes(code)) {
    return new FirebaseClientAuthError("INVALID_CREDENTIALS", "Email or password is incorrect.");
  }
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
    return new FirebaseClientAuthError("AUTH_CANCELLED", "Google sign-in was cancelled.");
  }
  if (code === "auth/popup-blocked") {
    return new FirebaseClientAuthError("POPUP_BLOCKED", "The browser blocked the Google sign-in window.");
  }
  if (["auth/operation-not-allowed", "auth/unauthorized-domain"].includes(code)) {
    return new FirebaseClientAuthError("GOOGLE_UNAVAILABLE", "Google sign-in is not configured for this site.");
  }
  if (code === "auth/account-exists-with-different-credential") {
    return new FirebaseClientAuthError("EMAIL_TAKEN", "That email already uses another sign-in method.");
  }
  return new FirebaseClientAuthError(
    "BAD_REQUEST",
    err instanceof Error ? err.message : "Firebase authentication failed.",
  );
}

export async function registerWithFirebase(input: {
  email: string;
  password: string;
  name: string;
}): Promise<string> {
  const auth = await firebaseAuth();
  try {
    const credential = await createUserWithEmailAndPassword(auth, input.email, input.password);
    if (input.name.trim() !== "") await updateProfile(credential.user, { displayName: input.name.trim() });
    return await credential.user.getIdToken(true);
  } catch (err) {
    throw mappedError(err);
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

export async function loginWithFirebase(input: { email: string; password: string }): Promise<string> {
  const auth = await firebaseAuth();
  try {
    const credential = await signInWithEmailAndPassword(auth, input.email, input.password);
    return await credential.user.getIdToken();
  } catch (err) {
    throw mappedError(err);
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

export async function loginWithGoogleFirebase(): Promise<{ idToken: string; isNewUser: boolean }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  let auth: Awaited<ReturnType<typeof firebaseAuth>> | null = null;
  try {
    auth = await firebaseAuth();
    const credential = await signInWithPopup(auth, provider);
    return {
      idToken: await credential.user.getIdToken(true),
      isNewUser: getAdditionalUserInfo(credential)?.isNewUser ?? false,
    };
  } catch (err) {
    throw mappedError(err);
  } finally {
    if (auth !== null) await signOut(auth).catch(() => undefined);
  }
}
