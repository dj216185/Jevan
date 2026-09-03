import { chromium } from "../apps/web/node_modules/playwright-core/index.mjs";

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
});

const verse = {
  ref: "2.47",
  chapter: 2,
  verse: 47,
  devanagari: "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन",
  transliteration: "karmaṇy-evādhikāras te mā phaleṣu kadācana",
  translation: "You have a right to action alone, never to its fruits.",
  wordMeanings: [{ word: "कर्मणि", meaning: "in action" }],
  translationsAlt: [{ author: "Sivananda", text: "Thy right is to work only, but never with its fruits." }],
  speaker: "Krishna",
  turnId: "turn-1",
  chapterTitle: "Sankhya Yoga",
  score: 0.94,
  via: "fused",
};

async function seed(page) {
  await page.addInitScript(() => localStorage.setItem("jevan.story.seen", "1"));
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
  await page.evaluate(async (seedVerse) => {
    const { useJevan } = await import("/src/lib/store.ts");
    useJevan.getState().hydrate([{
      id: "assistant-1",
      role: "assistant",
      content: "Give the work your attention without making its outcome the measure of you. [2.47]",
      createdAt: Date.now(),
      citations: [{ ref: "2.47", charIndex: 72, valid: true }],
      verses: [seedVerse],
      turns: [],
      followups: [],
      strategy: "hybrid",
      weak: false,
    }]);
  }, verse);
  await page.locator(".verse-card").first().waitFor({ state: "attached" });
}

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: "light", reducedMotion: "no-preference", isMobile: true, hasTouch: true });
await seed(mobile);
const mobileCard = mobile.locator(".lg\\:hidden .verse-card");
const collapsed = await mobileCard.evaluate((card) => ({
  expanded: card.dataset.expanded,
  width: card.getBoundingClientRect().width,
  contentRows: getComputedStyle(card.querySelector(".verse-card-disclosure")).gridTemplateRows,
  contentHidden: card.querySelector(".verse-card-disclosure").getAttribute("aria-hidden"),
  contentInert: card.querySelector(".verse-card-disclosure").hasAttribute("inert"),
  scrollWidth: document.documentElement.scrollWidth,
}));
await mobile.screenshot({ path: ".impeccable/screenshots/verse-card-mobile-collapsed.png" });
await mobileCard.locator(".verse-card-toggle").tap();
await mobile.waitForTimeout(240);
const expanded = await mobileCard.evaluate((card) => ({
  expanded: card.dataset.expanded,
  ariaExpanded: card.querySelector(".verse-card-toggle").getAttribute("aria-expanded"),
  contentHidden: card.querySelector(".verse-card-disclosure").getAttribute("aria-hidden"),
  contentInert: card.querySelector(".verse-card-disclosure").hasAttribute("inert"),
}));
await mobile.screenshot({ path: ".impeccable/screenshots/verse-card-mobile-expanded.png", fullPage: true });

const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: "light", reducedMotion: "reduce" });
await seed(desktop);
const desktopCard = desktop.locator("aside .verse-card");
const desktopState = await desktopCard.evaluate((card) => ({
  toggleDisplay: getComputedStyle(card.querySelector(".verse-card-toggle")).display,
  contentRows: getComputedStyle(card.querySelector(".verse-card-disclosure")).gridTemplateRows,
  contentHidden: card.querySelector(".verse-card-disclosure").getAttribute("aria-hidden"),
  contentInert: card.querySelector(".verse-card-disclosure").hasAttribute("inert"),
}));
await desktop.screenshot({ path: ".impeccable/screenshots/verse-card-desktop.png" });

console.log(JSON.stringify({ collapsed, expanded, desktopState }, null, 2));
await browser.close();
