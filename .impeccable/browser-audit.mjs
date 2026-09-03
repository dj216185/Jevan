import { chromium } from "../apps/web/node_modules/playwright-core/index.mjs";

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
});

for (const [name, path, viewport, seed, motion] of [
  ["landing-mobile", "/home", { width: 390, height: 844 }, false, "reduce"],
  ["landing-desktop", "/home", { width: 1440, height: 1000 }, false, "reduce"],
  ["landing-depth", "/home", { width: 1440, height: 1000 }, false, "no-preference"],
  ["chat-mobile", "/", { width: 390, height: 844 }, true, "reduce"],
  ["account-mobile", "/account", { width: 390, height: 844 }, true, "reduce"],
  ["advice-mobile", "/advice", { width: 390, height: 844 }, true, "reduce"],
]) {
  const page = await browser.newPage({ viewport, colorScheme: "light", reducedMotion: motion });
  if (seed) {
    await page.addInitScript(() => localStorage.setItem("jevan.story.seen", "1"));
  }
  await page.goto(`http://127.0.0.1:5173${path}`, { waitUntil: "networkidle" });
  if (name === "landing-depth") {
    const scene = page.locator(".depth-scene");
    const box = await scene.boundingBox();
    if (box) await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.26);
  }
  await page.screenshot({ path: `.impeccable/screenshots/${name}-pw.png`, fullPage: name.startsWith("landing") });
  const metrics = await page.evaluate(() => ({
    innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    title: document.title,
    depthTransform: getComputedStyle(document.querySelector(".depth-stack") ?? document.body).transform,
  }));
  console.log(name, metrics);
  await page.close();
}

for (const [name, action] of [
  ["palette-mobile", async (page) => page.getByLabel("Find a verse").click()],
  ["chapters-mobile", async (page) => page.getByLabel("Chapters").click()],
]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: "light", reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("jevan.story.seen", "1"));
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
  await action(page);
  await page.screenshot({ path: `.impeccable/screenshots/${name}-pw.png` });
  console.log(name, await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, inertCount: document.querySelectorAll("[inert]").length })));
  await page.close();
}

{
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    isMobile: true,
    hasTouch: true,
  });
  await page.goto("http://127.0.0.1:5173/home", { waitUntil: "networkidle" });
  await page.locator(".depth-front > div").first().tap();
  await page.waitForTimeout(350);
  await page.screenshot({ path: ".impeccable/screenshots/living-scripture-touch-pw.png" });
  console.log("living-scripture-touch", await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    open: document.querySelector(".depth-stack")?.getAttribute("data-open"),
  })));
  await page.close();
}

await browser.close();
