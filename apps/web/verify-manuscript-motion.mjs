import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const root = "../../.impeccable/review";
const corpusResponse = await fetch("http://127.0.0.1:8787/api/corpus/story", { headers: { "x-session-id": "manuscript-local-verification" } });
assert(corpusResponse.ok, "Local corpus fixture must come from a successful source response");
const corpus = await corpusResponse.text();
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
try {
  for (const [name, width, height] of [["desktop",1440,900],["mobile",390,844]]) {
    const out = root + "/motion-" + name;
    await mkdir(out, { recursive:true });
    const context = await browser.newContext({ viewport:{width,height}, reducedMotion:"no-preference" });
    const page = await context.newPage();
    await page.route("**/api/corpus/story", route => route.fulfill({ status:200, contentType:"application/json", body:corpus }));
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:5173/home");
    await page.locator(".cinema-copy button").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const client = await context.newCDPSession(page);
    const frames = [];
    client.on("Page.screencastFrame", async frame => {
      frames.push({ bytes:Buffer.from(frame.data,"base64"), time:frame.metadata.timestamp });
      try { await client.send("Page.screencastFrameAck", { sessionId:frame.sessionId }); }
      catch { /* A final frame can arrive while the page is closing. */ }
    });
    await client.send("Page.startScreencast", { format:"jpeg", quality:80, maxWidth:1440, maxHeight:900, everyNthFrame:1 });
    await page.locator(".cinema-copy button").click();
    await page.locator(".manuscript-handoff").waitFor();
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".manuscript-handoff img").count(), 1);
    await page.screenshot({ path:out + "/handoff-mid.png" });
    await page.locator(".manuscript-handoff").waitFor({ state:"detached",timeout:3000 });
    await page.screenshot({ path:out + "/handoff-end.png",fullPage:true });
    await page.locator(".manuscript-navigation>button").last().click();
    await page.waitForTimeout(700);
    await page.locator(".manuscript-navigation>button").last().click();
    await page.waitForTimeout(700);
    await page.locator(".manuscript-navigation>button").last().click();
    await page.waitForTimeout(180);
    await page.screenshot({ path:out + "/leaf-mid.png",fullPage:true });
    assert.equal(await page.locator(".folio-visual").evaluate(el => getComputedStyle(el).transform), "none");
    await page.waitForTimeout(550);
    await page.locator(".manuscript-navigation>button").first().click();
    await page.locator(".manuscript-navigation>button").first().click();
    assert.equal(await page.locator(".verse-constellation circle").count(), 700);
    await page.waitForTimeout(650);
    await client.send("Page.stopScreencast");
    const manifest = [];
    for (let i=0;i<frames.length;i++) {
      const filename = "frame-" + String(i).padStart(4,"0") + ".jpg";
      await writeFile(out + "/" + filename,frames[i].bytes);
      manifest.push("file '" + filename + "'");
      if (i+1<frames.length) manifest.push("duration " + Math.max(.01,frames[i+1].time-frames[i].time).toFixed(6));
    }
    await writeFile(out + "/frames.txt",manifest.join("\n"));
    await writeFile(out + "/timing.json",JSON.stringify(frames.map(({time})=>time)));
    assert.deepEqual(errors,[]);
    console.log(name + ": continuous image handoff, stable destination text and rapid/reverse navigation passed. " + frames.length + " timestamped frames.");
    await context.close();
  }
} finally { await browser.close(); }
