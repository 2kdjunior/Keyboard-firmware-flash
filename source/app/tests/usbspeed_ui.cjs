// Polling rate on the MAD68 HE Limited (Soul 2.10, usbspeed.mjs) with the
// pretend keyboard: the row shows on the Keyboard page with the plain-words
// help, 8000 Hz can be picked and saved, the row says what runs now, and it
// goes back to 1000 Hz. On 2.09 firmware (no 0xB7) the row stays hidden.
// The bar on the Actuation page and the button in the Keyboard speed card that
// offer 8000 Hz: one press, "Don't ask again" for good, only where it can.
// usage: node usbspeed_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py;
// SHOT=/tmp/x saves pictures)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await open(context);
  await page.click('.tabs button[data-tab="board"]');
  await page.waitForSelector("#usbspeedrow[data-ready]:not(.hidden)", { timeout: 10000 });
  ok(await page.isVisible("#usbspeedrow"), "pretend MAD68: the Polling rate row shows");
  ok(await page.isHidden("#pollrow"), "the Soul AT32 rate row stays hidden");
  const why = await page.textContent("#usbspeedwhy");
  ok(why === "8000 Hz: faster. If your PC or USB port can't keep up, the keyboard goes back to 1000 Hz by itself.", "help line: " + why);
  ok(await page.inputValue("#usbspeedrate") === "1000" && /1000 Hz now/.test(await page.textContent("#usbspeednow")), "starts at 1000 Hz");
  ok(await page.isDisabled("#usbspeedsave"), "nothing to save yet");
  await page.selectOption("#usbspeedrate", "8000");
  ok(await page.isEnabled("#usbspeedsave"), "a new rate can be saved");
  await page.click("#usbspeedsave");
  await statusIs(page, /8,000 Hz saved/);
  await page.waitForFunction(() => /8000 Hz now/.test(document.querySelector("#usbspeednow").textContent));
  ok(await page.inputValue("#usbspeedrate") === "8000", "8000 Hz saved and running");
  await page.selectOption("#usbspeedrate", "1000");
  await page.click("#usbspeedsave");
  await statusIs(page, /1,000 Hz saved/);
  await page.waitForFunction(() => /1000 Hz now/.test(document.querySelector("#usbspeednow").textContent));
  ok(true, "back to 1000 Hz");
  ok(!/limit of how the board is wired/.test(await page.innerText("body")), "nothing says 1000 Hz is how the board is wired");
  ok(page.errors.length === 0, "no page errors: " + page.errors.join(" | "));

  // The offer: a new PC (nothing kept), the Actuation page
  const bar = "#fastbar", shown = (p) => p.waitForSelector(bar + ":not(.hidden)", { timeout: 10000 }).then(() => true, () => false);
  const settled = (p) => p.waitForSelector("#usbspeedrow[data-ready]", { state: "attached", timeout: 10000 });
  const pc = async (query = "", init = null) => { const c = await browser.newContext({ viewport: { width: 1180, height: 868 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 }); if (init) await c.addInitScript(init); return [c, await open(c, query)]; };
  const shot = (p, n) => process.env.SHOT && p.screenshot({ path: `${process.env.SHOT}-${n}.png` });
  {
    const [c, p] = await pc();
    ok(await shown(p), "Actuation: 8000 Hz is offered in a bar");
    const t = await p.textContent("#fasttext");
    ok(/8000 times a second instead of 1000/.test(t) && /goes back by itself/.test(t) && t.length < 200, "in two or three short sentences: " + t);
    await shot(p, "bar");
    await p.click('.tabs button[data-tab="keymap"]');
    ok(await p.isHidden(bar), "only there: not on Keys");
    await p.click('.tabs button[data-tab="keys"]');
    await p.click("#fastgo");
    await statusIs(p, /8,000 Hz saved/);
    ok(await p.isHidden(bar), "one press: picked, the bar is gone");
    await p.click('.tabs button[data-tab="board"]');
    await p.waitForFunction(() => /As fast as this keyboard can be\./.test(document.querySelector("#speedverdict")?.innerText || ""));
    ok(await p.inputValue("#usbspeedrate") === "8000" && /8000 Hz now/.test(await p.textContent("#usbspeednow")) && !(await p.$("#usb8k")), "Settings: the row and the card say 8000 Hz");
    await shot(p, "card-8000");
    ok(p.errors.length === 0, "no page errors: " + p.errors.join(" | "));
    await c.close();
  }
  {
    const [c, p] = await pc();
    await shown(p);
    await p.click("#fastno");
    await statusIs(p, /It stays at 1000 Hz/);
    ok(await p.isHidden(bar), "Don't ask again: gone");
    await p.click('.tabs button[data-tab="board"]');
    await p.waitForSelector("#speedverdict");
    ok(/can be at 1000 Hz/.test(await p.textContent("#speedverdict")) && !(await p.$("#usb8k")), "and the card does not nag either");
    ok(await p.inputValue("#usbspeedrate") === "1000", "nothing was changed on the keyboard");
    const again = await open(c);
    await settled(again);
    ok(await again.isHidden(bar), "for good: not after a new start");
    await c.close();
  }
  {
    // The card's own button, and a rate picked by hand is an answer too
    const [c, p] = await pc();
    await settled(p);
    await p.click('.tabs button[data-tab="board"]');
    await p.waitForSelector("#usb8k");
    await p.$eval("#usbbox", (e) => e.scrollIntoView());
    await shot(p, "card-1000");
    await p.click("#usb8k");
    await p.waitForFunction(() => /8000 Hz now/.test(document.querySelector("#usbspeednow").textContent) && !document.querySelector("#usb8k"));
    ok(true, "the card's button does the same");
    await p.selectOption("#usbspeedrate", "1000");
    await p.click("#usbspeedsave");
    await statusIs(p, /1,000 Hz saved/);
    await p.click('.tabs button[data-tab="keys"]');
    ok(await p.isHidden(bar), "back to 1000 Hz by hand: not asked");
    await c.close();
  }
  for (const [name, query] of [["Keychron (full speed only)", "?board=" + encodeURIComponent("Keychron Q1 HE ANSI (Soul)")], ["2.09 firmware", "?pretend=2.09"]]) {
    const [c, p] = await pc(query);
    await settled(p);
    ok(await p.isHidden(bar), name + ": nothing to offer");
    await c.close();
  }

  const old = await open(context, "?pretend=2.09");
  await old.click('.tabs button[data-tab="board"]');
  await old.waitForSelector("#usbspeedrow[data-ready]", { state: "attached", timeout: 10000 });
  ok(await old.isHidden("#usbspeedrow"), "2.09 firmware: no Polling rate row");
  ok(old.errors.length === 0, "no page errors on 2.09");

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
