// Soul 2.10 tools with the pretend keyboard: "What fired and why" (events in
// words, the session scorecard, a trace, "That was a misclick" sending 0xB1
// with the key, "That was meant" kept in the program), "Tournament mode in
// this profile", the Keyboard speed card (a healthy and a slow port, Soul
// AT32 before r6, from r6 and from r7, no key pressed), the Windows
// check card (with a stand-in for the Windows program), and the same pages on
// a 2.09 keyboard.
// usage: node tools_210_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py,
// or PORT=... for another port)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "", init = null) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  if (init) await page.addInitScript(init);
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
// Pages sit in groups: the sidebar opens the group, the inner tab the page
const GROUP = { socd: "game", extras: "game", lowest: "print", practice: "print", light: "keymap", check: "live", fired: "live" };
const tab = async (page, t) => {
  await page.click(`.tabs button[data-tab="${GROUP[t] || t}"]`);
  if (["game", "print", "keymap", "live"].includes(GROUP[t] || t)) await page.click(`.subtabs button[data-tab="${t}"]`);
};
const fold = (page, sel) => page.$eval(sel + " details", (e) => e.textContent);
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  // a stand-in for the Windows program: only the Windows check
  const page = await open(context, "", () => {
    window.__wc = { fixes: [], undos: [], fk: true };
    window.soulDesktop = {
      winCheck: async () => ({ ok: true, checks: [
        window.__wc.fk ? { id: "filterkeys", state: "bad", title: "Filter Keys", text: "Filter Keys is switched on: it ignores a key pressed again within 500 ms (Bounce Keys): that eats Rapid Trigger re-taps.", fix: true, fixText: "Turn Filter Keys off. Undo puts it back as it was." }
          : { id: "filterkeys", state: "ok", title: "Filter Keys", text: "Filter Keys is off.", undo: true },
        { id: "filters", state: "warn", title: "Keyboard filter drivers", text: "Another driver sits between every keyboard and Windows: keyboard (Interception)." },
        { id: "hub", state: "ok", title: "USB port", text: "The keyboard is plugged straight into the PC." }] }),
      winFix: async (id) => { window.__wc.fixes.push(id); window.__wc.fk = false; return { ok: true, note: "Filter Keys is off. Quick re-presses reach the game again." }; },
      winUndo: async (id) => { window.__wc.undos.push(id); window.__wc.fk = true; return { ok: true, note: "Filter Keys is back as it was." }; },
    };
  });

  // What fired and why
  await tab(page, "fired");
  await page.waitForSelector("#evbox #evgo");
  ok(/What fired and why/.test(await text(page, "#evbox")) && /keeps the last 256/.test(await fold(page, "#evbox")), "Test > What fired: 'What fired and why' card");
  ok(!(await page.$("#evclear, #evlist, #evbox .ev-score")), "before following: only the title, a line and the button");
  await page.click("#evgo");
  await page.waitForFunction(() => document.querySelectorAll("#evbox .ev-row").length >= 8, null, { timeout: 15000 });
  const words = await text(page, "#evlist");
  ok(/W fired early at 0\.\d\d mm, 0\.\d ms after it started moving\. A clean press\./.test(words), "a clean early press in words");
  ok(/D fired early at 0\.\d\d mm, only 0\.\d\d mm deep, and let go at once: caught as a misclick\./.test(words), "a caught misclick in words");
  ok(/S was brushed 0\.\d\d mm deep and did not fire\./.test(words), "a brush in words");
  ok(/A was held back: a neighbouring key was going down much harder/.test(words), "held back by the neighbour shadow");
  ok(/never fired: a dropped press/.test(words) && /looser now/.test(words), "a dropped press, and the key loosened");
  const score = await page.$$eval("#evbox table.ev-score tbody tr", (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent)));
  const d = score.find((r) => r[0] === "D");
  ok(d && +d[1] >= 1 && +d[5] >= 1 && +d[9] >= 1, "scorecard: D has presses, a misclick caught and a dropped press " + JSON.stringify(d));
  ok(score.find((r) => r[0] === "W")?.[3].endsWith("mm"), "scorecard: W's usual fire depth in mm");
  // a trace
  await page.click("#evbox [data-evtrace]");
  await page.waitForSelector("#evbox .ev-row svg polyline");
  const pts = await page.$eval("#evbox .ev-row svg polyline", (e) => e.getAttribute("points").split(" ").length);
  ok(pts === 32, `trace drawn: ${pts} points, the fire marked`);
  // that was a misclick: 0xB1 with that key
  const misBtn = await page.$("#evbox [data-evmis]");
  const rowKey = await misBtn.evaluate((b) => b.closest(".ev-row").querySelector("b.ev-k").textContent);
  await misBtn.click();
  await statusIs(page, new RegExp(`${rowKey} is a little stricter now`));
  await page.waitForFunction(() => /You marked .* last early press as a misclick/.test(document.querySelector("#evlist").innerText), null, { timeout: 5000 });
  ok(/You said: misclick/.test(await text(page, "#evlist")), `'That was a misclick' on ${rowKey}: sent, the keyboard's mark event shows, the row says so`);
  // that was meant: kept in the program
  const meantBefore = await page.$$eval("#evbox table.ev-score tbody tr", (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent)));
  const meantBtn = await page.$("#evbox [data-evmeant]");
  const meantKey = await meantBtn.evaluate((b) => b.closest(".ev-row").querySelector("b.ev-k").textContent);
  await meantBtn.click();
  await statusIs(page, /Noted: that .* press was meant/);
  const meantAfter = await page.$$eval("#evbox table.ev-score tbody tr", (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent)));
  const mb = meantBefore.find((r) => r[0] === meantKey), ma = meantAfter.find((r) => r[0] === meantKey);
  ok(ma && +ma[7] >= +(mb?.[7] || 0) + 1, `'That was meant' on ${meantKey}: counted in the scorecard (${mb?.[7]} -> ${ma?.[7]})`);
  await page.click("#evgo");
  ok(/off/.test(await text(page, "#evbox h4")), "stop following");
  await page.click("#evclear");
  await page.waitForFunction(() => !document.querySelector("#evbox .ev-row"));
  ok(!(await page.$("#evbox .ev-score")), "a new session starts empty");

  // Tournament mode in this profile
  await tab(page, "game");
  await page.waitForSelector("#tmprofon");
  ok(!(await page.isChecked("#tmprofon")) && /Turn on to make profile 1/.test(await text(page, "#tmprof")), "Game keys: 'Tournament mode in this profile' off");
  await page.click("#tmprof label.switch");
  await statusIs(page, /Profile 1 now turns Tournament mode on whenever it is active/);
  ok(await page.isChecked("#tmprofon") && /On now/.test(await text(page, "#tmprof")), "turned on: profile 1 marked, on now");
  await page.click("#tmprof label.switch");
  await statusIs(page, /no longer turns Tournament mode on/);
  ok(!(await page.isChecked("#tmprofon")), "and off again");

  // USB link and Windows check
  await tab(page, "board");
  await page.waitForSelector("#usbbox .usb-v");
  ok(/Your keyboard is answering every poll\./.test(await text(page, "#usbbox")) && /0\.48 ms/.test(await text(page, "#usbbox")), "USB link: healthy port in words, with the wait");
  await page.waitForSelector("#wcgo");
  await page.click("#wcgo");
  await page.waitForSelector("#wincheckbox [data-wcfix]");
  const wc = await text(page, "#wincheckbox");
  ok(/Filter Keys is switched on/.test(wc) && /Interception/.test(wc) && /straight into the PC/.test(wc), "Windows check: three findings in words");
  ok((await page.evaluate(() => window.__wc.fixes.length)) === 0, "nothing fixed before the button");
  await page.click("#wincheckbox [data-wcfix]");
  await statusIs(page, /Filter Keys is off/);
  await page.waitForSelector("#wincheckbox [data-wcundo]");
  ok((await page.evaluate(() => window.__wc.fixes.join())) === "filterkeys", "Fix sends only that fix; Undo offered");
  await page.click("#wincheckbox [data-wcundo]");
  await statusIs(page, /back as it was/);
  ok((await page.evaluate(() => window.__wc.undos.join())) === "filterkeys", "Undo");
  ok(!page.errors.length, "no page errors: " + page.errors.join(" | "));
  await page.close();

  // A slow USB port, in the browser (no Windows check card)
  const slow = await open(context, "", () => { window.__soulFakeUsb = "slow"; });
  await tab(slow, "board");
  await slow.waitForSelector("#usbbox .usb-v");
  ok(/Something on this USB port is slowing it down: try a port on the back of the PC, not a hub\./.test(await text(slow, "#usbbox")), "USB link: slow port in words");
  ok(await slow.$eval("#wincheckbox", (e) => e.classList.contains("hidden")), "browser: no Windows check card");
  ok(!slow.errors.length, "no page errors: " + slow.errors.join(" | "));
  await slow.close();

  // Soul AT32 before r6: the wait was timed a whole key scan late, so the
  // card shows the rate from INFO (8000 Hz) and no verdict or wait
  const a32old = await open(context, "", () => { window.__soulFakeUsb = "at32old"; });
  await tab(a32old, "board");
  await a32old.waitForSelector("#usbbox .usb-v");
  const oldText = await text(a32old, "#usbbox");
  ok(/The PC asks every 0\.125 ms \(8000 Hz\)\. Update Soul/.test(oldText), "older Soul AT32: the rate from INFO, an update for the wait");
  ok(!/answering every poll|slowing it down|average wait|didn't ask/.test(oldText) && !/0\.76 ms/.test(oldText), "older Soul AT32: no verdict, no wait, no missed polls");
  ok(await a32old.$eval("#usbnums", (e) => !e.open), "older Soul AT32: the why is folded away");
  ok(!a32old.errors.length, "no page errors: " + a32old.errors.join(" | "));
  await a32old.close();
  // Soul AT32 from r6 at 4000 Hz: the wait timed in the USB interrupt
  const a32 = await open(context, "", () => { window.__soulFakeUsb = "at32"; });
  await tab(a32, "board");
  await a32.waitForSelector("#usbbox .usb-v");
  const newText = await text(a32, "#usbbox");
  ok(/Your keyboard is answering every poll\./.test(newText) && /0\.14 ms/.test(newText), "Soul AT32 (r6): verdict and wait");
  await a32.click("#usbnums summary");
  ok(/asks every 0\.25 ms \(4000 Hz\)/.test(await text(a32, "#usbbox")), "Soul AT32 (r6): the rate in effect (4000 Hz), not 8000");
  ok(!a32.errors.length, "no page errors: " + a32.errors.join(" | "));
  await a32.close();

  // Soul AT32 from r7: the keyboard's own scan count x its keys, one round,
  // the polling rate, and reading -> PC (0.048 + 0.062 ms)
  const fast = await open(context, "", () => { window.__soulFakeUsb = "fast"; });
  await tab(fast, "board");
  await fast.waitForSelector("#speedfacts");
  const N = 68;   // the pretend MAD68
  const sp = await text(fast, "#usbbox");
  ok(sp.includes((4200 * N).toLocaleString("en-GB")), `Keyboard speed: ${4200 * N} key readings a second (4,200 scans x ${N} keys)`);
  ok(/0\.24 ms\s+To read all 68 keys once/.test(sp) && /8,000 Hz/.test(sp) && /0\.11 ms\s+From a key's reading to the PC/.test(sp), "Keyboard speed: one round, polling rate, reading to PC");
  if (process.env.SHOT) await (await fast.$("#usbbox")).screenshot({ path: process.env.SHOT + "-fast.png" });
  await fast.click("#usbgo");
  await fast.waitForFunction(() => /Type for 4 seconds/.test(document.querySelector("#usbbox").innerText));
  ok(await fast.isDisabled("#usbgo"), "Measure: says to type, the button waits");
  await fast.waitForFunction(() => /Measure again/.test(document.querySelector("#usbbox").innerText), null, { timeout: 15000 });
  ok(/answering every poll/.test(await text(fast, "#usbbox")), "Measure: 4 seconds added up, the verdict");
  await fast.click("#usbnums summary");
  ok(/0\.07 ms\s+The slowest of those/.test(await text(fast, "#usbbox")), "the slowest reading-to-report time in the numbers");
  if (process.env.SHOT) await fast.screenshot({ path: process.env.SHOT + "-page.png", fullPage: true });
  ok(!fast.errors.length, "no page errors: " + fast.errors.join(" | "));
  await fast.close();
  // No key pressed meanwhile: no times and no verdict, only the scan and rate
  const idle = await open(context, "", () => { window.__soulFakeUsb = "idle"; });
  await tab(idle, "board");
  await idle.waitForSelector("#speedfacts");
  const it = await text(idle, "#usbbox");
  ok(/285,600/.test(it) && !/answering every poll|to the PC, on average|0\.00 ms/.test(it) && /type for 4 seconds/.test(it), "nothing pressed: no times, no verdict, says how to measure");
  if (process.env.SHOT) await (await idle.$("#usbbox")).screenshot({ path: process.env.SHOT + "-idle.png" });
  ok(!idle.errors.length, "no page errors: " + idle.errors.join(" | "));
  await idle.close();

  // A 2.09 keyboard: says what it needs, nothing breaks
  const old = await open(context, "?pretend=2.09");
  ok(/Soul firmware 2\.09/.test(await old.textContent("#devfw")), "2.09: the sidebar says firmware 2.09");
  await tab(old, "fired");
  await old.waitForSelector("#evbox .f8-old");
  ok(/needs Soul firmware 2\.10/.test(await text(old, "#evbox")), "2.09: 'What fired and why' says it needs 2.10");
  await tab(old, "game");
  ok((await old.$$("#tmprofon")).length === 0, "2.09: no per-profile Tournament switch");
  await tab(old, "board");
  await old.waitForSelector("#usbbox .f8-old");
  ok(/needs Soul firmware 2\.10/.test(await text(old, "#usbbox")), "2.09: USB link card says it needs 2.10");
  ok(!old.errors.length, "no page errors: " + old.errors.join(" | "));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
