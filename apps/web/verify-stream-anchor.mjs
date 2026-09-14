import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const outputDirectory = "../../.impeccable/review";
await mkdir(outputDirectory, { recursive: true });
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const errors = [];

const frame = (id, event) =>
  `id: ${id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

for (const [name, width, height] of [
  ["desktop", 1440, 900],
  ["mobile", 390, 844],
]) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    localStorage.setItem("jevan.story.seen", "1");
    localStorage.setItem("jevan.manuscript.v1", JSON.stringify({ stage: "complete", page: 0 }));
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));

  let requestCount = 0;
  await page.route("**/api/chat", async (route) => {
    requestCount += 1;
    // Deliberately omit `done`: this captures the UI while the answer is still
    // streaming/reconnecting, which is the behavior this check protects.
    const paragraph =
      "The teaching begins with attention to the work immediately before us, while leaving room for uncertainty and patient reflection. ";
    let body = frame(1, { type: "stage", stage: "generating" });
    for (let index = 0; index < 22; index += 1) {
      body += frame(index + 2, { type: "delta", text: paragraph });
    }
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      headers: { "cache-control": "no-cache" },
      body,
    });
  });

  await page.goto("http://127.0.0.1:5173/");
  await page.locator(".chat-empty-state li button").first().click();
  const answer = page.locator('.chat-assistant-message[data-current="true"]');
  await answer.waitFor();
  await page.waitForFunction(() =>
    (document.querySelector('.chat-assistant-message[data-current="true"]')?.textContent?.length ?? 0) > 1_000,
  );

  const position = await page.evaluate(() => {
    const scroller = document.querySelector(".chat-scroll");
    const current = document.querySelector('.chat-assistant-message[data-current="true"]');
    if (!(scroller instanceof HTMLElement) || !(current instanceof HTMLElement)) return null;
    return {
      scrollTop: scroller.scrollTop,
      expectedTop: Math.max(0, current.offsetTop - 24),
      remaining: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
      busy: current.getAttribute("aria-busy"),
    };
  });

  assert(position !== null, `${name}: streaming answer was not rendered`);
  assert(Math.abs(position.scrollTop - position.expectedTop) <= 6,
    `${name}: answer start was not anchored near the top (${JSON.stringify(position)})`);
  assert(position.remaining > 200,
    `${name}: stream followed the newest token to the bottom (${JSON.stringify(position)})`);
  assert.equal(position.busy, "true", `${name}: streaming state was not exposed to assistive tech`);
  assert(requestCount >= 1, `${name}: chat request was not made`);
  await page.screenshot({ path: `${outputDirectory}/stream-anchor-${name}.png` });
  await context.close();
}

await browser.close();
assert.deepEqual(errors, []);
console.log("Streaming answer stays top-anchored and grows downward on desktop and mobile.");
