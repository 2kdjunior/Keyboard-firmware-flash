// "Your switches" in Test, Check keys, on the pretend keyboard.
// usage: PORT=... node switchpick_ui.cjs   (SHOT=/tmp/x saves a picture)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html");
  ok(await page.$eval("#switchbox", (e) => e.classList.contains("hidden")), "not shown without a keyboard");
  await page.click("#pretend");
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  await page.waitForSelector("#swpick", { state: "attached" });
  // (the numbers on the keys: the Actuation page's)
  const tab = (t) => page.evaluate((t) => document.querySelector(`button[data-tab="${t}"]`).click(), t);
  const point = async () => { await tab("keys"); await page.waitForTimeout(200); const t = await page.$$eval(".sub", (a) => a.map((e) => e.textContent).join(" ")); await tab("check"); return t; };
  const before = await point();
  await page.waitForSelector("#swpick");
  ok((await page.$eval("#swpick", (e) => e.value)) === "std", "Standard at first");
  await page.selectOption("#swpick", "geonraw");
  await page.waitForFunction(() => /Switches set to GEON/.test(document.body.innerText));
  ok((await page.$eval("#swpick", (e) => e.value)) === "geonraw" && !(await page.$eval("#swpick", (e) => e.disabled)), "picked");
  const after = await point();
  ok(before.trim() && before !== after, "the numbers on the keys changed: " + before.slice(0, 20) + " -> " + after.slice(0, 20));
  if (process.env.SHOT) { await page.$eval("#switchbox details", (d) => (d.open = true)); await page.screenshot({ path: process.env.SHOT + ".png" }); }
  ok(/3\.4 mm/.test(await page.$eval("#facts", (e) => e.textContent)), "3.4 mm in Settings");
  ok(!(await page.$eval("#switchbox", (e) => /[\u2013\u2014]/.test(e.textContent))), "no dashes");
  await page.selectOption("#swpick", "std");
  await page.waitForFunction(() => /Switches set to Standard/.test(document.body.innerText));
  ok((await point()) === before, "and back");
  ok(!errors.length, "no page errors: " + errors.join(" | "));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
