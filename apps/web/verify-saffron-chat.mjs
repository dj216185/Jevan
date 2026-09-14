import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const out = "../../.impeccable/review";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const errors = [];

for (const [name, width, height] of [["chat-desktop", 1440, 960], ["chat-mobile", 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => {
    localStorage.setItem("jevan.story.seen", "1");
    localStorage.setItem("jevan.manuscript.v1", JSON.stringify({ stage: "complete", page: 0 }));
    localStorage.removeItem("jevan.theme");
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:5173/");
  await page.locator(".chat-shell").waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
  assert(await page.locator(".rath-wheel").isVisible());
  const overflow = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth, wide: [...document.querySelectorAll("body *")].map((element) => ({ tag: element.tagName, className: element.className, right: element.getBoundingClientRect().right, width: element.getBoundingClientRect().width })).filter((entry) => typeof entry.className === "string" && entry.right > innerWidth + 1).slice(0, 8) }));
  if (overflow.document > overflow.viewport + 1) console.log(JSON.stringify({ name, overflow }, null, 2));
  assert(overflow.document <= overflow.viewport + 1, `${name} overflow`);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  await page.locator(".chat-empty-state li button").first().click();
  await page.locator(".chat-user-message").waitFor();
  await page.screenshot({ path: `${out}/${name}-conversation.png`, fullPage: true });
  await context.close();
}

for (const [name, width, height] of [["onboarding-desktop", 1440, 960], ["onboarding-mobile", 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => {
    localStorage.setItem("jevan.story.seen", "1");
    localStorage.setItem("jevan.manuscript.v1", JSON.stringify({ stage: "onboarding", page: 0 }));
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:5173/");
  await page.locator(".onboarding-book").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const sound = page.getByRole("button", { name: "Turn on background music" });
  assert(await sound.isVisible());
  const box = await sound.boundingBox();
  assert(box !== null && box.width >= 44 && box.height >= 44, `${name} flute target`);
  await sound.click();
  const playingSound = page.getByRole("button", { name: "Turn off background music" });
  assert.equal(await playingSound.getAttribute("aria-pressed"), "true");
  await playingSound.click();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} overflow`);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  await page.locator(".question-actions .btn-primary").click();
  await page.waitForTimeout(280);
  await page.screenshot({ path: `${out}/${name}-turn.png`, fullPage: true });
  await context.close();
}

for (const [lang, name] of Object.entries({ en: "Jeewan", hi: "जीवन", ta: "ஜீவன்", te: "జీవన్", ml: "ജീവൻ" })) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ selectedLanguage }) => {
    localStorage.setItem("jevan.story.seen", "1");
    localStorage.setItem("jevan.manuscript.v1", JSON.stringify({ stage: "complete", page: 0 }));
    localStorage.setItem("jevan.lang", selectedLanguage);
  }, { selectedLanguage: lang });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:5173/");
  await page.locator("header h1").waitFor();
  assert.equal(await page.locator("header h1").textContent(), name, `${lang} brand name`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${lang} brand overflow`);
  await context.close();
}

const accountCases = [
  ["account-google-mobile", "en", "Continue with Google", 390, 844],
  ["account-google-desktop", "en", "Continue with Google", 1440, 960],
  ["account-google-hi", "hi", "Google के साथ जारी रखें", 390, 844],
  ["account-google-ta", "ta", "Google மூலம் தொடருங்கள்", 390, 844],
  ["account-google-te", "te", "Googleతో కొనసాగండి", 390, 844],
  ["account-google-ml", "ml", "Google ഉപയോഗിച്ച് തുടരുക", 390, 844],
];
for (const [caseName, lang, googleLabel, width, height] of accountCases) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(({ selectedLanguage }) => {
    localStorage.setItem("jevan.story.seen", "1");
    localStorage.setItem("jevan.lang", selectedLanguage);
    localStorage.removeItem("jevan.auth");
  }, { selectedLanguage: lang });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:5173/account");
  const googleButton = page.getByRole("button", { name: googleLabel });
  await googleButton.waitFor();
  const googleBox = await googleButton.boundingBox();
  assert(googleBox !== null && googleBox.height >= 44, `${lang} Google touch target`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${lang} account overflow`);
  if (lang === "en") await page.screenshot({ path: `${out}/${caseName}.png`, fullPage: true });
  if (lang === "en") {
    await googleButton.click();
    await page.getByText("Google sign-in is not available for this site yet. Use email instead.").waitFor();
  }
  await context.close();
}

await browser.close();
assert.deepEqual(errors, []);
console.log("Saffron chat and onboarding passed desktop/mobile visual checks.");
