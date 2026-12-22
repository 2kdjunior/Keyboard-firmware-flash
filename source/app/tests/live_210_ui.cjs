// Soul 2.10 live learning card (app/live.mjs) with the pretend keyboard:
// follows the Lowest point switch, lock, looser / stricter, the keyboard-only cheat sheet,
// "Add the keyboard-only controls to my Fn layer" with Undo, and the same
// page on a 2.09 keyboard.
// usage: node live_210_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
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
  await page.waitForSelector("#onnow .onbox", { state: "attached" }); // folded on Home
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
// The sidebar page, then its small tab
const tab = async (page, t, sub) => {
  await page.click(`.tabs button[data-tab="${t}"]`);
  if (sub) await page.click(`.subtabs [data-tab="${sub}"]`);
};
const openFold = (page, name) => page.click(`#livebox details[data-fold="${name}"] > summary`);
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });
const cardHas = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#livebox")?.innerText || ""), re.source, { timeout: 15000 });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await open(context);
  await tab(page, "print", "lowest");
  await cardHas(page, /Keys that work with Soul HE closed/);
  ok(!(await page.isVisible("#livebox .lv-cheat")), "the keyboard-only list starts folded");
  await openFold(page, "keys");
  const t0 = await text(page, "#livebox");
  ok(/off in profile 1/.test(t0) && /Normal/.test(t0), "card: learning off in profile 1, no trim");
  ok(/Fn\s*\+\s*L\s*Learn/.test(t0) && /Fn\s*\+\s*\]\s*Stricter/.test(t0) && /Fn\s*\+\s*\[\s*Looser/.test(t0) && /Fn\s*\+\s*Enter\s*Missed it/.test(t0)
    && /Fn\s*\+\s*K\s*Reset a key/.test(t0) && /Fn\s*\+\s*J\s*Noise check/.test(t0) && /Fn\s*\+\s*Bksp\s*Misclick/.test(t0), "cheat sheet: where each control is on the default Fn layer");
  ok(!(await page.$("#lvadd")), "no Add button: every control is on the keymap already");

  // Lowest point mode's own switch is the only on / off, and the card follows it
  ok(!(await page.$("#lvon")) && (await page.locator("#lpon").count()) === 1, "one on / off switch on the page");
  await page.check("#lpon");
  await statusIs(page, /Lowest point mode is on in profile 1/);
  await cardHas(page, /learning in profile 1/);
  ok(await page.isChecked("#lpon"), "Lowest point mode on: the card says learning");
  ok(await page.isVisible("#livebox .lv-cheat"), "the opened fold stays open when the card is redrawn");

  // Stricter / looser
  await page.click("#lvstricter");
  await statusIs(page, /profile 1: 1 step stricter/);
  await page.click("#lvstricter");
  await statusIs(page, /profile 1: 2 steps stricter/);
  await cardHas(page, /2 steps stricter/);
  ok(true, "Stricter twice: 2 steps stricter");
  for (let i = 0; i < 6; i++) await page.click("#lvlooser");
  await cardHas(page, /4 steps looser/);
  ok(await page.isDisabled("#lvlooser"), "Looser stops at 4 steps looser");

  // Lock
  await page.check("#lvlock");
  await statusIs(page, /Profile 1 keeps what it learned/);
  await cardHas(page, /locked in profile 1/);
  ok(/4 steps looser/.test(await text(page, "#lvtrim")), "lock keeps the trim");
  await page.uncheck("#lvlock");
  await statusIs(page, /Profile 1 learns again/);

  // Add the controls to the Fn layer (after clearing Fn + L and Fn + K) and undo
  await tab(page, "keymap");
  await page.click('[data-layer="1"]');
  const only = async (k) => { await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(k).click(); };
  for (const k of [39, 38]) {
    await only(k);
    await page.fill("#kcsearch", "transparent");
    await page.click('#kcpal [data-kcv="1"]');
  }
  await page.click('[data-layer="0"]');
  await tab(page, "print", "lowest");
  await page.waitForSelector("#lvadd");
  const t1 = await text(page, "#livebox");
  ok(/not on your keymap\s*Learn/.test(t1) && /Puts the 2 missing keys/.test(t1), "cleared Fn + L and Fn + K: Add offers 2 keys");
  await page.click("#lvadd");
  await statusIs(page, /keyboard-only controls are on your Fn layer in profile 1/);
  await cardHas(page, /Added Fn \+ K, Fn \+ L in profile 1/);
  ok(/Fn\s*\+\s*L\s*Learn/.test(await text(page, "#livebox")) && !(await page.$("#lvadd")), "Add puts them back on Fn + L and Fn + K");
  await page.click("#lvundo");
  await statusIs(page, /Fn layer in profile 1 is back as it was/);
  await page.waitForSelector("#lvadd");
  ok(true, "Undo takes them off again");

  // A taken key stays as it is
  await tab(page, "keymap");
  await page.click('[data-layer="1"]');
  await only(39);
  await page.fill("#kcsearch", "home");
  await page.click('#kcpal [data-kcv="72"]');
  await page.click('[data-layer="0"]');
  await tab(page, "print", "lowest");
  const t2 = await cardHas(page, /Fn \+ L is already used and stays as it is/).then(() => "", async () => text(page, "#livebox"));
  ok(!t2, "a used Fn key is left as it is " + t2);
  ok(!page.errors.length, "no page errors " + page.errors.join(" | "));

  // A 2.09 keyboard: the card says what it needs
  const old = await open(context, "?pretend=2.09");
  await tab(old, "print", "lowest");
  await old.waitForFunction(() => /needs Soul firmware 2\.10/.test(document.querySelector("#livebox")?.innerText || ""), null, { timeout: 15000 });
  ok(!(await old.$("#livebox input")) && !(await old.$("#lvstricter")), "2.09: card says it needs 2.10, no switches");
  ok(!old.errors.length, "no page errors (2.09) " + old.errors.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
