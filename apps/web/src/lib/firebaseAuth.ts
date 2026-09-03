import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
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
  if (code === "auth/email-already-in-use") {
    return new FirebaseClientAuthError("EMAIL_TAKEN", "That email is already registered.");
  }
  if (["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password", "auth/invalid-email"].includes(code)) {
    return new FirebaseClientAuthError("INVALID_CREDENTIALS", "Email or password is incorrect.");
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
