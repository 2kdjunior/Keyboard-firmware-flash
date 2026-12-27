// 16,000 Hz on the pretend keyboard (command 0xBC): the choice under Polling
// rate, its one-command change, and the test's result in the Keyboard speed
// card (the PC takes both halves / only one / would not set it up).
// usage: node lanes_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or
// PORT=... ; SHOT=/tmp/x saves pictures)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const open = async (lanes) => {
    const page = await context.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.addInitScript((l) => { window.__soulFakeUsb = "fast"; if (l) window.__soulFakeLanes = l; }, lanes);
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
    await page.waitForFunction(() => /Counting for 2 seconds/.test(document.querySelector("#usbbox").innerText));
    await page.waitForFunction(() => /Type for 4 seconds/.test(document.querySelector("#usbbox").innerText), null, { timeout: 8000 });
    await page.waitForFunction(() => /Measure again/.test(document.querySelector("#usbbox").innerText), null, { timeout: 15000 });
    return card(page);
  };

  for (const [pc, re] of [
    ["together", /Your PC takes 16,000 reports a second\. Both halves come at the same moment: one key alone is no faster/],
    ["apart", /Your PC takes 16,000 reports a second\. The two halves come 0\.06 ms apart: one key alone is no faster/],
    ["one", /Your PC doesn't take the second half, so every key goes out at 8,000 Hz as before\./],
  ]) {
    const page = await open({ setting: 1, pc });
    const before = await card(page);
    ok(pc === "one" ? /8,000 Hz/.test(before) && !/16,000/.test(before) : /16,000 Hz/.test(before), pc + ": how often the PC asks");
    const t = await measured(page);
    ok(re.test(t), pc + ": " + (await page.textContent("#lanesres")));
    if (process.env.SHOT) await (await page.$("#usbbox")).screenshot({ path: `${process.env.SHOT}-${pc}.png` });
    ok(!page.errors.length, "no page errors: " + page.errors.join(" | "));
    await page.close();
  }

  // The Polling rate row: the page's own code on the page's own HTML, with a
  // keyboard on a high-speed link behind it (the pretend MAD68 has none)
  const page = await open(null);
  ok(!/16,000|second half/.test(await card(page)), "a keyboard that can't: nothing about it");
  const row = (pc, two = true) => page.evaluate(async ([pc, two]) => {
    if (two) window.__soulFakeLanes = { setting: 0, pc }; else delete window.__soulFakeLanes;
    const { createPolling } = await import("/polling.mjs");
    const { Keyboard } = await import("/protocol.mjs");
    const { fakeKeyboard } = await import("/fake.mjs");
    const info = (out) => { if (out[0] !== 0xd8) return null; const r = new Uint8Array(64); r[0] = 0xd8; r[40] = 2; r[42] = 3480 & 255; r[43] = 3480 >> 8; return r; };
    const at32 = { numKeys: 110, extra: info };
    window.__sent = [];
    const f = fakeKeyboard({ at32 }), kb = new Keyboard(async (o) => { if (o[0] === 10 || (o[0] === 0xbc && o[1])) window.__sent.push([...o.slice(0, 4)].join(" ")); return f(o); }, 110);
    window.__said = [];
    // a fresh select and button: the page's own listeners stay out of it
    for (const id of ["pollrate", "pollsave"]) { const e = document.getElementById(id), c = e.cloneNode(true); e.replaceWith(c); }
    const p = createPolling({ $: (id) => document.getElementById(id), getKb: () => kb, setBusy() {}, status: (t) => window.__said.push(t), hidGone: async () => {}, reconnect: async () => p.refresh() });
    window.__p = p;
    await p.refresh();
  }, [pc, two]);
  const opts = () => page.$$eval("#pollrate option", (o) => o.map((x) => [x.value, x.selected, x.textContent]));
  const pick = async (rate) => {
    await page.selectOption("#pollrate", String(rate));
    await page.click("#pollsave");
    await page.waitForFunction(() => /is back at/.test(window.__said.at(-1) || ""));
  };
  await row("together");
  let o = await opts();
  ok(o.map((x) => x[0]).join() === "16000,8000,4000,2000,1000" && o[1][1] && o[0][2] === "16,000 Hz (2 x 8,000 Hz)", "16,000 Hz offered, 8,000 now");
  ok(/16,000 Hz splits the keys over two keyboards, so two keys pressed at once don't wait for each other\.$/.test(await page.textContent("#pollwhy")), "one plain sentence");
  if (process.env.SHOT) await (await page.$("#pollrow")).screenshot({ path: `${process.env.SHOT}-row.png` });
  await pick(16000);
  o = await opts();
  ok(o[0][1] && (await page.evaluate(() => window.__sent.join())) === "188 1 1 0", "picked in one command: " + (await page.evaluate(() => window.__sent.join())));
  ok(/ at 8,000 Hz /.test(await page.textContent("#pollreads")), "one key's time stays that of 8,000 Hz: " + (await page.textContent("#pollreads")));
  await pick(4000);
  ok((await opts())[2][1] && (await page.evaluate(() => window.__sent.at(-1))) === "188 1 0 1", "back to 4,000 Hz in one command");
  await row("refuses");
  await page.selectOption("#pollrate", "16000");
  await page.click("#pollsave");
  await page.waitForFunction(() => /didn't accept 16,000 Hz, so the keyboard went back to 8,000 Hz/.test(document.querySelector("#pollwhy").textContent));
  ok((await opts())[1][1], "a PC that refuses: said plainly, 8,000 Hz shown");
  ok(!(await page.evaluate(() => window.__said)).some((t) => /back at 16,000/.test(t)), "and never says it is back at 16,000 Hz");
  await row("together", false);
  o = await opts();
  ok(o.length === 4 && !/16,000/.test(await page.textContent("#pollwhy")), "firmware without it: the four rates as before");
  await pick(2000);
  ok((await page.evaluate(() => window.__sent.join())).startsWith("10 4 32"), "and the old command");
  ok(!page.errors.length, "no page errors: " + page.errors.join(" | "));

  await browser.close();
  console.log(fails ? fails + " FAILED" : "all ok");
  process.exit(fails ? 1 : 0);
})();
