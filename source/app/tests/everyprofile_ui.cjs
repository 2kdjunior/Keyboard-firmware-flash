// "On every profile" on the Keys page with the pretend keyboard (3.1).
//   PORT=8817 node app/tests/everyprofile_ui.cjs   (app served there)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const file = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const CAPS = 30, A = 31, S = 32;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  // the pretend keyboard's memory and every keymap write, for the test to read
  await page.route("**/fake.mjs", (r) => r.fulfill({ contentType: "text/javascript", body: file("fake.mjs")
    .replace("transport.typed = typed;", "transport.typed = typed; globalThis.__st = st;")
    .replace("case CMD.SET_KEYMAP: {", "case CMD.SET_KEYMAP: { (globalThis.__writes ||= []).push(out[1]);") }));
  const go = async () => {
    await page.goto(`http://127.0.0.1:${process.env.PORT || 8817}/index.html`);
    await page.click("#pretend");
    await page.waitForSelector("#onnow .onbox", { state: "attached" });
    await page.click('.tabs [data-tab="keymap"]');
  };
  await go();
  const has = (re) => page.waitForFunction((re) => new RegExp(re).test(document.querySelector("#status").textContent), re.source, { timeout: 6000 })
    .then(() => true, async () => { console.log("     status: " + await page.textContent("#status")); return false; });
  const codes = (k) => page.evaluate((k) => window.__st.keymap.map((p) => p[0][k]), k);
  const writes = () => page.evaluate(() => (window.__writes || []).splice(0));
  const key = (k) => page.locator("#kb .k").nth(k);
  const pickOne = async (k) => { await page.click('[data-sel="none"]'); await key(k).click(); };
  const put = async (k, name) => { await pickOne(k); await page.click(`#kcpal button[title="${name}"]`); };
  const [caps, a, s] = [(await codes(CAPS))[0], (await codes(A))[0], (await codes(S))[0]];
  const ESC = 39, TAB = 41;

  ok(!(await page.isChecked("#kmeveryon")), "off by default");
  await writes();
  await put(CAPS, "Escape");
  ok(await has(/Caps on Main now does Esc\.$/), "off: the line as before");
  ok(JSON.stringify(await writes()) === "[0]" && JSON.stringify(await codes(CAPS)) === JSON.stringify([ESC, caps, caps, caps]), "off: exactly one profile written");
  ok(!(await page.isVisible("#kmeveryundo")), "off: no Undo");
  // profile 2 gets its own Caps
  await page.evaluate(([T]) => { window.__st.keymap[1][0][30] = T; window.__st.keymap[0][0][30] = window.__st.keymap[2][0][30]; }, [TAB]);
  await page.click('[data-layer="0"]');

  await page.check("#kmeveryon");
  await put(CAPS, "Escape");
  ok(await has(/Changed on 3 profiles; profile 2 has its own key there\./), "on: says where it went and who has their own");
  ok(JSON.stringify(await codes(CAPS)) === JSON.stringify([ESC, TAB, ESC, ESC]), "on: same old code changed, the other kept");
  ok(await page.isVisible("#kmeveryundo"), "it has an Undo");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.click("#kmeveryundo");
  ok(await has(/Undone/) && JSON.stringify(await codes(CAPS)) === JSON.stringify([caps, TAB, caps, caps]), "Undo restores all");

  // Put back, Clear, swap, Reset layer: the same rule
  await put(CAPS, "Escape"); await has(/Changed on 3/);
  await page.click("#remapbar [data-rmback]");
  ok(await has(/Caps is back to Caps\. Changed on/) && JSON.stringify(await codes(CAPS)) === JSON.stringify([caps, TAB, caps, caps]), "Put back goes to the same profiles");
  await pickOne(A); await page.click("#kcclear");
  ok(await has(/Changed on all 4/) && JSON.stringify(await codes(A)) === "[0,0,0,0]", "Clear key too");
  await page.click("#kmeveryundo"); await has(/Undone/);
  await page.evaluate(() => { window.__st.keymap[2][0][32] = 42; });
  await page.click('[data-sel="none"]'); await key(A).click(); await key(S).click();
  await page.click("#rmswap");
  ok(await has(/swapped places\. Changed on 3 profiles; profile 3 has its own key there\./), "swap: a profile that differs is skipped whole");
  ok(JSON.stringify(await codes(A)) === JSON.stringify([s, s, a, s]) && JSON.stringify(await codes(S)) === JSON.stringify([a, a, 42, a]), "swap written on the others");
  await page.click("#kcreset");
  ok(await has(/reset \(2 keys changed back\)\. Changed on/), "Reset layer says it too");
  ok(JSON.stringify(await codes(A)) === JSON.stringify([a, a, a, a]) && (await codes(CAPS))[1] === TAB && (await codes(S))[2] === 42, "reset keeps what was a profile's own");

  // Change by pressing
  await page.click("#kmpress");
  await key(A).click();
  await page.keyboard.press("Escape");
  ok(await has(/A is now Esc\. Changed on all 4/) && JSON.stringify(await codes(A)) === JSON.stringify([ESC, ESC, ESC, ESC]), "change by pressing too");
  await page.click("#kmpress");

  ok(await page.evaluate(() => { const l = document.querySelector("#kmline").getBoundingClientRect(); return l.height < 46; }), "the line stays one row");
  await go();
  ok(await page.isChecked("#kmeveryon"), "remembered");
  ok(!errors.length, "no page errors " + errors.join(" / "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
