// "Always reading" on the pretend keyboard (STATS [28..31], SCAN op 22): the
// switch and the number in the Keyboard speed card, neither on a keyboard that
// can't, and one plain line when it stopped by itself. Which keyboards have it
// is what they answer: a Soul AT32 here, a MAD68 and a Keychron.
// usage: node reading_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or
// PORT=... ; SHOT=/tmp/x saves pictures)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const open = async (live, { usb = "fast", query = "", scan = null } = {}) => {
    const page = await context.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.addInitScript(([l, u, s]) => { window.__soulFakeUsb = u; if (l) window.__soulFakeLive = l; if (s) window.__soulFakeScan = s; }, [live, usb, scan]);
    await page.goto(URL + query);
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
  // (each key learns how surely it is pressed from Soul 2.18 on: said there, and only there)
  const soul = +(await page.textContent("#devfw")).match(/(\d+)\.(\d+)/)[2];
  ok(/how surely you press it/.test(await card(page)) === soul >= 18, `the learning is ${soul >= 18 ? "" : "not "}named on Soul 2.${soul}`);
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

  const line = (p) => p.textContent("#speedverdict");
  for (const [name, o] of [["MAD68", { usb: "" }], ["Keychron", { usb: "", query: "?board=" + encodeURIComponent("Keychron Q1 HE ANSI (Soul)") }]]) {
    const p = await open(null, o);
    await p.waitForSelector("#liverow");
    ok(await p.isChecked("#liveon") && /a key you press every 0\.\d\d ms/.test(await card(p)), `${name}: has the switch, on, and a pressed key's own number`);
    await p.click("#liveon");
    await p.waitForFunction(() => /Always reading is off/.test(document.querySelector("#status").innerText));
    ok(!(await p.isChecked("#liveon")), `${name}: can be turned off`);
    ok(!p.errors.length, "no page errors: " + p.errors.join(" | "));
    await p.close();
  }
  for (const q of ["Keychron Q6 HE ISO (Soul)"]) {
    const p = await open(null, { usb: "", query: "?board=" + encodeURIComponent(q) });
    ok(!(await p.$("#liverow")), `${q}: can't, so no switch`);
    await p.close();
  }
  const off = await open({ on: true }, {});
  await off.click("#liveon");
  await off.waitForFunction(() => /Always reading is off\./.test(document.querySelector("#speedverdict").innerText));
  ok(true, "off: the verdict says it");
  await off.close();
  const mad = await open(null, { usb: "", scan: [2, 2, 0, 9, 3, 10, 3, 3] });
  ok(/^Always reading stopped by itself\. .*plug it back in/.test(await line(mad)), "MAD68: it stopped by itself, in one plain line: " + await line(mad));
  if (process.env.SHOT) await (await mad.$("#usbbox")).screenshot({ path: `${process.env.SHOT}-stopped.png` });
  await mad.close();
  const ry = await open({ on: true, bad: 2 });
  ok(/^Always reading stopped by itself\./.test(await line(ry)), "a RongYuan board: the same line");
  await ry.close();
  const early = await open({ on: true, bad: 0, early: 65 });
  ok(/As fast as/.test(await line(early)) && /read after 65 us instead of the full wait/.test(await card(early)), "a RongYuan board with its own wait: in the folded numbers");
  if (process.env.SHOT) await (await early.$("#usbbox")).screenshot({ path: `${process.env.SHOT}-early.png` });
  await early.close();

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
