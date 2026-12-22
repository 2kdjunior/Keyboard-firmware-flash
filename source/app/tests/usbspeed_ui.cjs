// Polling rate on the MAD68 HE Limited (Soul 2.10, usbspeed.mjs) with the
// pretend keyboard: the row shows on the Keyboard page with the plain-words
// help, 8000 Hz can be picked and saved, the row says what runs now, and it
// goes back to 1000 Hz. On 2.09 firmware (no 0xB7) the row stays hidden.
// usage: node usbspeed_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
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

  const old = await open(context, "?pretend=2.09");
  await old.click('.tabs button[data-tab="board"]');
  await old.waitForSelector("#usbspeedrow[data-ready]", { state: "attached", timeout: 10000 });
  ok(await old.isHidden("#usbspeedrow"), "2.09 firmware: no Polling rate row");
  ok(old.errors.length === 0, "no page errors on 2.09");

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
