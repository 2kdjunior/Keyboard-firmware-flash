// Settings cost ("Fingers or settings?", settingscost.mjs) with the pretend
// keyboard: the card on Key Print > Practice starts Key Print, reads the event
// log while you play (the pretend keyboard makes up strokes for A, D, W and S
// from each key's settings), and for each movement key says in plain words
// what each setting costs in ms ("about"), with one change and "Use this".
// On the Typing quick setup (1.50 mm, no Rapid Trigger, no Intent Trigger) it
// finds costs; "Use this" writes only that one setting of that one key, never
// SOCD, and Undo puts it back. On Soul defaults it says the settings cost
// under 1 ms. Stop stops Key Print again. Hidden on firmware without the
// event log.
// usage: node settingscost_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.dialogs = [];
  page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
// Pages sit in groups: the sidebar opens the group, the inner tab the page
const GROUP = { extras: "socd", bygame: "socd", lowest: "print", practice: "print", light: "keymap", check: "live", fired: "live" };
const tab = async (page, t) => {
  await page.click(`.tabs button[data-tab="${GROUP[t] || t}"]`);
  if (["socd", "print", "keymap", "live"].includes(GROUP[t] || t)) await page.click(`.subtabs button[data-tab="${t}"]`);
};
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const D = 33, A = 31; // the pretend keyboard's A and D
const nowOf = (page, k) => page.$eval(`[data-csnow="${k}"]`, (e) => e.textContent);
const onnow = (page) => page.$eval("#onnow", (e) => e.textContent.replace(/\s+/g, " "));

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
  const page = await open(context);

  // The Typing quick setup: 1.50 mm, Rapid Trigger and Intent Trigger off
  await page.waitForFunction(() => !document.querySelector("#presettype").disabled);
  await page.click("#presettype");
  await page.waitForFunction(() => /Typing setup/.test(document.querySelector("#status").textContent));
  const socdBefore = /SOCD\s*off/.test(await onnow(page));
  await tab(page, "practice");
  await page.waitForSelector("#costbox:not(.hidden) #csgo");
  const intro = await text(page, "#costbox");
  ok(/Fingers or settings\?/.test(intro) && /numbers are about/.test(await page.$eval("#costbox details", (e) => e.textContent)), "card shown, its numbers marked as about");
  ok(!(await page.$("#csclear, #cschip")), "before the first start: only the title, a line and the button");
  ok(/never suggests or turns on SOCD/.test(await page.$eval("#costbox details", (e) => e.textContent)), "says it never suggests SOCD (CS2, FACEIT)");
  ok((await page.$eval("#kpstate", (e) => e.textContent)) === "Stopped", "Key Print not recording before");
  await page.click("#csgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  await page.waitForFunction(() => /measuring/.test(document.querySelector("#cschip")?.textContent || ""));
  ok(page.dialogs.length === 0, "measuring: Key Print started (nothing recorded before, so no warning)");
  // Wait for a suggestion on D (20 presses a key, every 2.5 s worked out)
  await page.waitForSelector(`[data-csuse="${D}"]`, { timeout: 30000 });
  const dBlock = await text(page, `[data-cskey="${D}"]`);
  console.log(dBlock.split("\n").map((l) => "     | " + l).join("\n"));
  ok(/^Your D actuation point costs you about \d+(\.\d)? ms each time you switch to D\.$/m.test(dBlock), "plain words: what D's actuation point costs on each switch to D");
  ok(/^Your D Rapid Trigger let-go costs you about \d+(\.\d)? ms each time you switch away from D\.$/m.test(dBlock), "what D's Rapid Trigger let-go costs");
  ok(/Try: (actuation|Rapid Trigger|Intent Trigger)[^\n]*\(now [^)]*\)\. About \d+(\.\d)? ms sooner[^\n]*(never fired|stopped short)/.test(dBlock), "one suggested change, with its gain and the safety check");
  ok(!/\d ms/.test(dBlock.replace(/(about|About|under) \d+(\.\d)? ms/g, "")), "every ms number is marked about");
  ok(!/SOCD|null bind/i.test(await text(page, "#cskeys")), "no key's advice mentions SOCD");
  const dBefore = await nowOf(page, D), aBefore = await nowOf(page, A);
  ok(/actuation 1\.5\d mm, Rapid Trigger off, Intent Trigger off/.test(dBefore), "D now: " + dBefore);
  const what = (await page.$eval(`[data-cskey="${D}"] .cstry b`, (e) => e.textContent)).replace(/ \(now [^)]*\)$/, "");

  // Use this: only that setting of D changes
  await page.click(`[data-csuse="${D}"]`);
  await page.waitForSelector("#csdone");
  ok((await text(page, "#csdone")).includes(what) && /Only that setting changed/.test(await text(page, "#csdone")), "says what changed: " + (await text(page, "#csdone")));
  const dAfter = await nowOf(page, D);
  const parts = (s) => s.replace(/^now: /, "").split(", ");
  const [b, a] = [parts(dBefore), parts(dAfter)];
  const changed = b.map((x, i) => x !== a[i]);
  ok(changed.filter(Boolean).length === 1 && (/^actuation/.test(what) ? changed[0] : /^Rapid/.test(what) ? changed[1] : changed[2]),
    `only the suggested setting of D changed: ${dBefore} -> ${dAfter}`);
  ok((await nowOf(page, A)) === aBefore, "A untouched");
  ok(/SOCD\s*off/.test(await onnow(page)) === socdBefore, "SOCD untouched");
  ok(/changed in profile 1\. Undo puts it back/.test(await text(page, "#status")), "status: " + (await text(page, "#status")));
  // Undo
  await page.click("#csundo");
  await page.waitForFunction((k) => /Rapid Trigger off, Intent Trigger off/.test(document.querySelector(`[data-csnow="${k}"]`).textContent) && /1\.5\d mm/.test(document.querySelector(`[data-csnow="${k}"]`).textContent), D);
  ok((await nowOf(page, D)) === dBefore && !(await page.$("#csundo")), "Undo: D back to how it was");

  // Soul defaults again (undo the Typing setup): settings cost under 1 ms
  await tab(page, "home");
  await page.click("#presetundo");
  await page.waitForFunction(() => /Typing undone/.test(document.querySelector("#status").textContent));
  await tab(page, "practice");
  await page.click("#csclear");
  await page.waitForSelector(`[data-csgood="${D}"]`, { timeout: 30000 });
  ok(/^Your D settings cost under 1 ms; the rest is your fingers\.$/.test(await text(page, `[data-csgood="${D}"]`)), "Soul defaults: " + (await text(page, `[data-csgood="${D}"]`)));
  ok(/actuation 1\.8\d mm, Rapid Trigger 0\.17 \/ 0\.17 mm, Intent Trigger at 0\.1\d mm, \d+ mm\/s/.test(await nowOf(page, D)), "D now: " + (await nowOf(page, D)));
  // Away from the page: it pauses, and comes back
  await tab(page, "socd");
  await page.waitForTimeout(800);
  await tab(page, "practice");
  ok(/measuring/.test(await text(page, "#cschip")), "still measuring after coming back");
  // Stop: Key Print stops again (the card started it)
  await page.click("#csgo");
  await page.waitForFunction(() => /Measuring stopped/.test(document.querySelector("#status").textContent));
  ok(/stopped/.test(await text(page, "#cschip")) && (await page.$eval("#kpstate", (e) => e.textContent)) === "Stopped", "Stop measuring stops Key Print again");
  ok(await page.$(`[data-csgood="${D}"]`), "the result stays after stopping");
  ok(!page.errors.length, "no page errors " + page.errors.join("; "));
  if (process.env.SHOT) await (await page.$("#costbox")).screenshot({ path: process.env.SHOT });
  await page.close();

  // Firmware without the event log (2.09): no card
  const old = await open(context, "?pretend=2.09");
  await tab(old, "practice");
  await old.waitForTimeout(500);
  ok(await old.$eval("#costbox", (e) => e.classList.contains("hidden") && !e.innerHTML), "firmware without the event log: no card");
  ok(!old.errors.length, "no page errors on older firmware " + old.errors.join("; "));
  await old.close();

  await browser.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
