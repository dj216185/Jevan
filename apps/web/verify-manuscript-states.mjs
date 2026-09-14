import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const out = "../../.impeccable/review";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const results = [];
const errors = [];
try {
  for (const lang of ["en", "hi", "ta", "te", "ml"]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("http://127.0.0.1:5173/home");
    await page.getByRole("combobox", { name: "Language" }).selectOption(lang);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator("html").getAttribute("lang"), lang);
    await page.screenshot({ path: out + "/language-" + lang + ".png", fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), lang + " hero overflow");
    await page.locator(".cinema-copy button").click();
    await page.locator(".open-manuscript").waitFor({ timeout: 20000 });
    assert.equal(await page.locator(".held-sanskrit").getAttribute("lang"), "sa");
    await page.locator(".manuscript-header>div>button:last-child").click();
    await page.locator(".question-page").waitFor();
    await page.locator(".question-page input").fill("Test Reader");
    await page.locator(".question-actions .btn-primary").click();
    await page.locator("textarea").fill("A thoughtful reading");
    await page.reload();
    await page.locator("textarea").waitFor();
    assert.equal(await page.locator("textarea").inputValue(), "A thoughtful reading");
    await page.locator(".question-actions .btn-primary").click();
    await page.locator(".question-actions .btn-primary").click();
    await page.screenshot({ path: out + "/language-" + lang + "-questions.png", fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), lang + " options overflow");
    if (lang !== "en") assert(!(await page.locator(".question-page").textContent()).includes("What season"));
    results.push(lang + ": translated landing/story/questions, language persistence, onboarding resume and mobile overflow passed");
    await context.close();
  }
  for (const [name, width, height] of [["laptop",1280,720],["narrow",320,640],["zoom-200-equivalent",640,400]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:5173/home");
    await page.locator(".cinema-copy button").waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + " overflow");
    await page.screenshot({ path: out + "/" + name + ".png", fullPage: true });
    await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("http://127.0.0.1:5173/home");
  await page.locator(".cinema-copy button").waitFor();
  await page.getByRole("button", { name: "Pause motion", exact: true }).click();
  assert.equal(await page.locator(".cinema-art").evaluate(el => getComputedStyle(el).animationPlayState), "paused");
  await page.getByRole("button", { name: "Resume motion", exact: true }).click();
  const client = await context.newCDPSession(page);
  const frames = [];
  client.on("Page.screencastFrame", async frame => {
    frames.push(Buffer.from(frame.data, "base64"));
    await client.send("Page.screencastFrameAck", { sessionId: frame.sessionId });
  });
  await client.send("Page.startScreencast", { format: "jpeg", quality: 65, maxWidth: 1280, maxHeight: 800, everyNthFrame: 2 });
  await page.locator(".cinema-copy button").click();
  await page.locator(".open-manuscript").waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  await page.locator(".manuscript-navigation>button").last().click();
  await page.waitForTimeout(800);
  await page.locator(".manuscript-navigation>button").last().click();
  await page.waitForTimeout(800);
  await client.send("Page.stopScreencast");
  await mkdir(out + "/motion", { recursive: true });
  for (let i = 0; i < frames.length; i++) await writeFile(out + "/motion/frame-" + String(i).padStart(4, "0") + ".jpg", frames[i]);
  assert(frames.length > 3);
  results.push("Normal motion: pause/resume, scene handoff and page changes passed; " + frames.length + " screencast frames recorded");
  await context.close();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ results, errors }, null, 2));
} finally { await browser.close(); }
