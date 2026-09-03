import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, inMemoryPersistence, setPersistence, type Auth } from "firebase/auth";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

let authPromise: Promise<Auth> | null = null;

/** Firebase Auth is initialized only when the account form is used. */
export function firebaseAuth(): Promise<Auth> {
  if (authPromise !== null) return authPromise;
  authPromise = (async () => {
    if (!config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
      throw new Error("Firebase web configuration is incomplete.");
    }
    const app = getApps().length > 0 ? getApp() : initializeApp(config);
    const auth = getAuth(app);
    // The durable identity is the server's httpOnly cookie, never browser storage.
    await setPersistence(auth, inMemoryPersistence);
    return auth;
  })();
  return authPromise;
}
