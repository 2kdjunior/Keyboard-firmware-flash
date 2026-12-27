// A save and a change of profile at the same time, with the pretend keyboard:
// the save stays whole on the profile it was made on (index.html save()).
//   PORT=8818 node app/tests/saveprofile_ui.cjs   (app served there)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const file = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SET_ACT = 131, GET_ACT = 130, SET_MACROS = 141;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  // __hold(cmd): the keyboard's next answer to that command waits for __go()
  await page.route("**/fake.mjs", (r) => { const was = file("fake.mjs"), s = was
    .replace("transport.typed = typed;", "transport.typed = typed; globalThis.__st = st;")
    .replace("const transport = async (out) => {", "const transport = async (out) => { if (globalThis.__cmd === out[0]) { globalThis.__cmd = null; globalThis.__held = true; await globalThis.__gate; globalThis.__held = false; }");
    if (s.length < was.length + 100) throw new Error("fake.mjs changed");
    return r.fulfill({ contentType: "text/javascript", body: s }); });
  await page.goto(`http://127.0.0.1:${process.env.PORT || 8818}/index.html`);
  await page.evaluate(() => { window.__hold = (c) => { window.__cmd = c; window.__gate = new Promise((r) => { window.__go = r; }); }; });
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.click('.tabs [data-tab="keys"]');
  const has = (re) => page.waitForFunction((re) => new RegExp(re).test(document.querySelector("#status").textContent), re.source, { timeout: 6000 })
    .then(() => true, async () => { console.log("     status: " + await page.textContent("#status")); return false; });
  const held = () => page.waitForFunction(() => window.__held);
  const act = (p, k) => page.evaluate(([p, k]) => [...window.__st.act[p][k]], [p, k]);
  const soul = (p, k) => page.evaluate(([p, k]) => [...window.__st.soul[p][k]], [p, k]);
  const prof = (p) => page.click(`#profseg [data-prof="${p}"]`);
  const all = (p) => page.evaluate((p) => JSON.stringify([window.__st.act[p], window.__st.soul[p], window.__st.ak[p].map((b) => [...b])]), p);
  const slide = (id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.dataset.exact = "1"; e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, [id, v]);
  const edit = async (point, itp) => { await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(31).click(); await slide("ap", point); await slide("itp", itp); };

  // 1. Save on Performance, profile 2 pressed while the first write is under way
  let two = await all(1);
  await edit(32, 22);
  await page.evaluate((c) => window.__hold(c), SET_ACT);
  await page.click("#savekeys"); await held();
  await prof(1);
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__go());
  ok(await has(/Showing profile 2/), "then profile 2 is shown");
  ok((await act(0, 31))[0] === 32 && (await soul(0, 31))[4] === 22, `the save is whole on profile 1 (${(await act(0, 31))[0]}, ${(await soul(0, 31))[4]})`);
  ok((await all(1)) === two, "profile 2 is untouched");
  ok((await page.$eval("#profile", (e) => e.value)) === "1" && await page.isDisabled("#savekeys"), "nothing waits to be saved on profile 2");

  // 2. The same with a one-click setup
  const three = await all(2);
  await page.evaluate((c) => window.__hold(c), SET_ACT);
  await page.click("#presettype"); await held();
  await prof(2);
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__go());
  ok(await has(/Showing profile 3/) && (await all(2)) === three, "Typing: profile 3 is untouched");
  ok((await page.evaluate(() => window.__st.act[1].every((a) => a[1] === 0) && window.__st.soul[1].every((x) => !(x[0] & 1)))), "Typing: whole on profile 2");

  // 3. A press while the new profile is still being read: not done, and said
  two = await all(1);
  await page.evaluate((c) => window.__hold(c), GET_ACT);
  await prof(1); await held();
  await page.click("#presetmove");
  ok(await has(/Not done: the profile was just changing/), "pressed in the middle of a change: says to press again");
  await page.evaluate(() => window.__go());
  ok(await has(/Showing profile 2/) && (await all(1)) === two && (await all(2)) === three, "and nothing was written");
  await page.click("#presetmove");
  ok(await has(/Movement keys set in profile 2/), "pressed again: done");

  // 4. Two profiles pressed one after the other: the last one is shown
  await page.evaluate((c) => window.__hold(c), GET_ACT);
  await prof(2); await held(); await prof(0);
  await page.evaluate(() => window.__go());
  ok(await has(/Showing profile 1/) && (await page.inputValue("#ap")) !== "" && (await page.getAttribute('#profseg [data-prof="0"]', "aria-pressed")) === "true", "1 pressed right after 3: 1 is shown");
  await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(31).click();
  ok((await page.inputValue("#ap")) === "32", "with its own numbers");

  // 5. A double tap on the Keys page: its steps and its key on one profile
  await page.click('.tabs [data-tab="keymap"]');
  two = await all(1);
  await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(30).click();
  await page.click("#jobnew");
  await page.click('[data-jk="dt"]');
  await page.selectOption("#jobdbl", { index: 5 });
  await page.evaluate((c) => window.__hold(c), SET_MACROS);
  await page.click("#jobsave"); await held();
  await prof(1);
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__go());
  ok(await has(/Showing profile 2/) && (await all(1)) === two && (await page.evaluate(() => window.__st.ak[0].some((b) => b[2] === 6 && b[1] === 30))), "a double tap: whole on profile 1");
  ok(!errors.length, "no page errors " + errors.join(" / "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
