// "Always reading" on the pretend keyboard (STATS [28..31], SCAN op 22): the
// switch and the number in the Keyboard speed card, and neither on a keyboard
// that can't.
// usage: node reading_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or
// PORT=... ; SHOT=/tmp/x saves pictures)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const open = async (live) => {
    const page = await context.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.addInitScript((l) => { window.__soulFakeUsb = "fast"; if (l) window.__soulFakeLive = l; }, live);
    await page.goto(URL);
    await page.click("#pretend");
    await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
    await page.click('.tabs button[data-tab="board"]');
    await page.waitForSelector("#speedfacts");
    return page;
  };
  // (the numbers are folded: open them)
  const card = (page) => page.$eval("#usbbox", (e) => { const d = e.querySelector("#usbnums"); if (d) d.open = true; return e.innerText; });
  const measured = async (page) => {
    await page.click("#usbgo");
    await page.waitForFunction(() => /Measure again/.test(document.querySelector("#usbbox").innerText), null, { timeout: 15000 });
    return card(page);
  };

  const page = await open({ on: true });
  await page.waitForSelector("#liverow");
  ok(await page.isChecked("#liveon"), "on, as it comes");
  ok(/21,300\s*Times a second a key you press is read/.test(await measured(page)), "the number: 47 us apart is 21,300 a second");
  if (process.env.SHOT) await (await page.$("#usbbox")).screenshot({ path: `${process.env.SHOT}-live.png` });
  await page.click("#liveon");
  await page.waitForFunction(() => /Always reading is off/.test(document.querySelector("#status").innerText));
  ok(!(await page.isChecked("#liveon")) && await page.evaluate(() => window.__soulFakeLive.on === false), "turned off on the keyboard");
  ok(!/Times a second a key/.test(await card(page)), "the number measured with it on is gone");
  ok(!/Times a second a key/.test(await measured(page)), "off: nothing to say after a measurement");
  await page.click("#liveon");
  await page.waitForFunction(() => /Always reading is on/.test(document.querySelector("#status").innerText));
  ok(await page.isChecked("#liveon"), "and on again");
  ok(!page.errors.length, "no page errors: " + page.errors.join(" | "));
  await page.close();

  const old = await open(null);
  ok(!(await old.$("#liverow")) && !/Always reading/.test(await card(old)), "a keyboard that can't: no switch");
  ok(!old.errors.length, "no page errors: " + old.errors.join(" | "));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
