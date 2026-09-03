/**
 * Client-side navigation without a reload.
 *
 * This app has no router — routes are read from window.location.pathname in
 * App.tsx's useRoute(). Navigating with window.location.assign() reloads the
 * page, which wipes in-memory Zustand state (like the onboardingOpen flag).
 * pushState + a synthetic popstate event changes the URL AND triggers the
 * route re-read without losing store state, which is exactly what the
 * SharedConversationView "start your own" flow already does.
 */
export function navigateTo(path: string): void {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
