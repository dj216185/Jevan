type Journey = { stage: "story" | "onboarding" | "complete"; page: number };
const KEY = "jevan.manuscript.v1";
export function readJourney(): Journey {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (value && typeof value === "object" && "stage" in value && "page" in value &&
      ["story", "onboarding", "complete"].includes(String(value.stage)) &&
      typeof value.page === "number" && Number.isInteger(value.page) && value.page >= 0 && value.page <= 8) return value as Journey;
  } catch { /* Storage is optional, including private browsing. */ }
  return { stage: "complete", page: 0 };
}
export function writeJourney(journey: Journey): void {
  try { localStorage.setItem(KEY, JSON.stringify(journey)); } catch { /* Keep reading without storage. */ }
}
