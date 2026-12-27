// Controller page (padui.mjs) with the pretend keyboard: the tab, the switch,
// presets, Custom, sliders, Undo, leaving the page and Competitive change
// nothing, and it is hidden where there is no pad.
// usage: node padui_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  return page;
}
const caps = (page) => page.$$eval("#kb .k .sub", (l) => l.map((e) => e.textContent).filter(Boolean).sort().join(" "));
const pressed = (page, sel) => page.$eval(sel, (e) => e.getAttribute("aria-pressed"));

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await open(context);
  await page.click('.tabs button[data-tab="socd"]');
  await page.click('.subtabs button[data-tab="pad"]');
  await page.waitForSelector("#padon");
  ok(!(await page.isChecked("#padon")) && !(await page.isChecked("#padtype")), "the switch and Keys still type too start off");
  ok(/Turn it off for CS2 and Valorant/.test(await page.textContent("#padbox")), "the CS2 and Valorant line");
  await page.click('[data-pad="drive"]');
  await page.waitForFunction(() => !document.querySelector("#padundo").closest(".f8-undo").classList.contains("hidden"));
  ok((await caps(page)) === "LS ← LS → LT RT", `Driving is on the picture (${await caps(page)})`);
  ok((await pressed(page, '[data-pad="drive"]')) === "true" && (await pressed(page, '[data-shape="straight"]')) === "true", "Driving and Straight show as on");
  await page.click('[data-shape="soft"]');
  await page.waitForFunction(() => document.querySelector('[data-shape="soft"]').getAttribute("aria-pressed") === "true");
  await page.$eval("#padfull", (e) => { e.value = 128; e.dispatchEvent(new Event("change")); });
  await page.waitForFunction(() => document.querySelector("#padfull").value === "128" && /2\.0\d mm/.test(document.querySelector("#padfull").nextElementSibling.textContent));
  ok(true, "Full at is written and read back");
  await page.click("#padundo");
  await page.waitForFunction(() => document.querySelector('[data-shape="straight"]').getAttribute("aria-pressed") === "true");
  ok((await page.inputValue("#padfull")) === "230", "Undo takes back the run of curve changes");

  await page.click('[data-pad="custom"]');
  await page.click("#kb .k:has-text('Space')");
  await page.selectOption("#padjob", "1");
  await page.waitForFunction(() => [...document.querySelectorAll("#kb .k .sub")].some((e) => e.textContent === "A"));
  ok((await pressed(page, '[data-pad="custom"]')) === "true", "Custom: Space is the A button");

  await page.click(".switch:has(#padon)");
  await page.waitForFunction(() => document.querySelector("#padon")?.checked && !document.querySelector("#padon").disabled);
  ok(/controller is on/i.test(await page.textContent("#status")), "switching on restarts and says so");
  // leaving the page and the Competitive setup leave it as it is
  await page.click('.tabs button[data-tab="keys"]');
  await page.click("#presettype"); // Competitive is on from the start: another setup first
  await page.waitForFunction(() => !document.querySelector("#bothall").disabled);
  await page.click("#bothall");
  await page.waitForFunction(() => document.querySelector("#bothall").disabled);
  await page.click('.tabs button[data-tab="socd"]');
  await page.click('.subtabs button[data-tab="pad"]');
  await page.waitForSelector("#padon");
  ok((await page.isChecked("#padon")) && (await caps(page)).includes("RT"), "still on, same jobs, after Competitive and leaving the page");
  const fits = await page.$eval(".app", (e) => e.scrollHeight - e.clientHeight);
  ok(fits <= 0, `fits 1280x860 without scrolling (${fits})`);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  ok(!page.errors.length, "no page errors " + page.errors.join("; "));

  for (const [query, what] of [["?pretend=small", "a small image"], ["?board=" + encodeURIComponent("Keychron Q1 HE ANSI (Soul)"), "a Keychron build"]]) {
    const p = await open(context, query);
    await p.click('.tabs button[data-tab="socd"]');
    await p.waitForTimeout(600);
    ok(await p.$eval('.subtabs button[data-tab="pad"]', (e) => e.classList.contains("hidden")), `no Controller tab on ${what}`);
    ok(!p.errors.length, "no page errors " + p.errors.join("; "));
    await p.close();
  }
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
