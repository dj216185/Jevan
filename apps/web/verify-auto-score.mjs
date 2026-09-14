import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  await context.addInitScript(() => {
    localStorage.removeItem("jevan.story.seen");
    localStorage.removeItem("jevan.manuscript.v1");
    window.__scorePlayCalls = 0;
    window.__scoreVolumes = [];
    HTMLMediaElement.prototype.play = function play() {
      window.__scorePlayCalls += 1;
      return Promise.resolve();
    };
    const volume = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "volume");
    if (volume?.get && volume.set) {
      Object.defineProperty(HTMLMediaElement.prototype, "volume", {
        configurable: true,
        get: volume.get,
        set(value) {
          window.__scoreVolumes.push(value);
          volume.set.call(this, value);
        },
      });
    }
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:5173/home");

  assert.equal(await page.locator(".cinema-slide[data-active=true]").count(), 1);
  assert((await page.locator(".cinema-slide[data-active=true] img").getAttribute("src"))?.includes("arrival"));
  await page.waitForTimeout(4200);
  assert((await page.locator(".cinema-slide[data-active=true] img").getAttribute("src"))?.includes("listening"));

  await page.getByRole("button", { name: "Begin reading", exact: true }).first().click();
  await page.locator(".open-manuscript").waitFor({ timeout: 20000 });
  assert.equal(await page.evaluate(() => window.__scorePlayCalls), 1);
  assert.equal(await page.getByRole("button", { name: "Turn off background music" }).getAttribute("aria-pressed"), "true");
  await page.getByText(/^Part 1 of /).waitFor();
  await page.waitForTimeout(6700);
  await page.getByText(/^Part 2 of /).waitFor();
  await page.waitForTimeout(700);

  const volumes = await page.evaluate(() => window.__scoreVolumes);
  assert(volumes.length > 2, "the soundtrack volume should ramp between pages");
  assert(Math.max(...volumes) > Math.min(...volumes), "later pages should be louder");
  assert(Math.max(...volumes) <= 0.58 + Number.EPSILON, "the soundtrack remains within its calm maximum");

  await context.close();
  console.log("Hero sequence, 6.5-second page travel, playback start, and rising score passed on mobile.");
} finally {
  await browser.close();
}
