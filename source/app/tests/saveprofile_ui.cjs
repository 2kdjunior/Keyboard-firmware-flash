// A save and a change of profile at the same time, with the pretend keyboard:
// the save stays whole on the profile it was made on (index.html save()).
//   PORT=8818 node app/tests/saveprofile_ui.cjs   (app served there)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const file = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const SET_ACT = 131, GET_ACT = 130, SET_MACROS = 141, GET_AK = 132;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  // __hold(cmd): the keyboard's next answer to that command (after skip others) waits for __go()
  // __bad: it refuses that command
  await page.route("**/fake.mjs", (r) => { const was = file("fake.mjs"), s = was
    .replace("transport.typed = typed;", "transport.typed = typed; globalThis.__st = st;")
    .replace("const transport = async (out) => {", "const transport = async (out) => { if (globalThis.__bad === out[0]) return new Uint8Array(64).fill(255); if (globalThis.__cmd === out[0] && !(globalThis.__skip-- > 0)) { globalThis.__cmd = null; globalThis.__held = true; await globalThis.__gate; globalThis.__held = false; }");
    if (s.length < was.length + 100) throw new Error("fake.mjs changed");
    return r.fulfill({ contentType: "text/javascript", body: s }); });
  await page.goto(`http://127.0.0.1:${process.env.PORT || 8818}/index.html`);
  await page.evaluate(() => { window.__hold = (c, skip = 0) => { window.__skip = skip; window.__cmd = c; window.__gate = new Promise((r) => { window.__go = r; }); }; });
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
  ok(/was not done. Press it again/.test(await page.textContent("#status")), "said again once the profile is there: the first words are gone in a moment");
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

  // 6. A save the keyboard refuses: said, and the change stays to be saved
  const bad = (c) => page.evaluate((c) => { window.__bad = c; }, c);
  await page.click('.tabs [data-tab="keys"]');
  let was = await all(1);
  await edit(40, 25); await bad(SET_ACT); await page.click("#savekeys");
  ok(await has(/Not saved/i) && (await all(1)) === was, "a refused save says so");
  ok(!(await page.isDisabled("#savekeys")) && (await page.inputValue("#ap")) === "40", "and the change is still there");
  await bad(null); await page.click("#savekeys");
  ok(await has(/^\s*Saved/) && (await act(1, 31))[0] === 40 && (await soul(1, 31))[4] === 25, "pressed again: saved");

  // 7. A profile that can't be read: the page stays on the one it shows
  await bad(GET_ACT); await prof(2);
  ok(await has(/Profile 3 could not be read/), "a profile that can't be read is said");
  await bad(null);
  ok((await page.$eval("#profile", (e) => e.value)) === "1" && (await page.getAttribute('#profseg [data-prof="1"]', "aria-pressed")) === "true", "and profile 2 is still the one shown");
  was = await all(2); await edit(44, 25); await page.click("#savekeys");
  ok(await has(/^\s*Saved/) && (await act(1, 31))[0] === 44 && (await all(2)) === was, "a save after that goes on profile 2 only");

  // 8. An unsaved change and another profile: said, never silent
  await edit(50, 25); await prof(2);
  ok(await has(/Showing profile 3\. The Actuation change is still not saved/) && (await page.textContent("#glsaved")) === "Not saved yet", "a change left behind stays, and is said");
  await page.click("#discard");

  // 9. The Keys page knows a new full press by the time it says done
  await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(36).click();
  await page.click('.tabs [data-tab="socd"]'); await page.click('.subtabs [data-tab="extras"]');
  await page.evaluate((c) => window.__hold(c, 7), GET_AK);   // the page's own read is 7 packets, the next one is the Keys page's
  await page.click("#fpadd"); await held();
  const early = await page.evaluate(() => /full press/.test(document.querySelector("#status").textContent));
  await page.evaluate(() => window.__go());
  ok(!early && await has(/full press \(from/), "a full press: done is said once the Keys page has it too");
  await page.click('.tabs [data-tab="keymap"]'); await page.click("#jobnew");
  ok(await has(/has a full press key\. A key can't have both/) && !(await page.$("#jobtap")), "and a second job on that key is refused straight away");

  // 10. Changed again while it is being saved: the first is saved, the second stays open
  await page.click('.tabs [data-tab="keys"]');
  await edit(60, 25); await page.evaluate((c) => window.__hold(c), SET_ACT); await page.click("#savekeys"); await held();
  await slide("ap", 70); await page.evaluate(() => window.__go());
  ok(await has(/Saved 1 key in profile 3\..*after that is not saved yet/) && (await act(2, 31))[0] === 60, "what was there when Save was pressed is saved, and it says the rest is not");
  ok((await page.inputValue("#ap")) === "70" && !(await page.isDisabled("#savekeys")), "the later change is still open");
  await page.click("#savekeys");
  ok(await has(/^\s*Saved 1 key in profile 3\.\s*$/) && (await act(2, 31))[0] === 70 && await page.isDisabled("#savekeys"), "and Save puts it on");

  // 11. Other keys picked while it is being saved: not called lost
  await edit(61, 25); await page.evaluate(() => { window.__said = []; new MutationObserver(() => window.__said.push(document.querySelector("#status").textContent)).observe(document.querySelector("#status"), { childList: true, characterData: true, subtree: true }); });
  await page.evaluate((c) => window.__hold(c), SET_ACT); await page.click("#savekeys"); await held();
  await page.locator("#kb .k").nth(20).click(); await page.evaluate(() => window.__go());
  // the words of the save before may still stand there: wait for this one's own
  const said = await page.waitForFunction(() => window.__said.some((t) => /^\s*Saved 1 key/.test(t)), null, { timeout: 6000 }).then(() => true, () => false);
  ok(said && (await act(2, 31))[0] === 61 && !(await page.evaluate(() => window.__said.some((t) => /is gone/.test(t)))), "picking other keys during a save does not say it is lost");

  // 12. Written, but the keyboard does not answer the check: never "Saved"
  await edit(62, 25); await bad(GET_ACT); await page.click("#savekeys");
  ok(await has(/Sent, but not checked/) && !(await page.isDisabled("#savekeys")), "not read back: not called saved, and Save can be pressed again");
  await bad(null); await page.click("#savekeys"); ok(await has(/^\s*Saved 1 key/), "and then it is");

  // 13. Another page's button reads the keys again: the open change stays
  await edit(63, 25); await page.click('.tabs [data-tab="socd"]'); await page.click('.subtabs [data-tab="extras"]');
  await page.evaluate(() => { const c = document.querySelector("#lpon"); c.checked = !c.checked; c.dispatchEvent(new Event("change")); });
  await has(/Lowest point mode is/); await page.click('.tabs [data-tab="keys"]');
  ok((await page.inputValue("#ap")) === "63" && !(await page.isDisabled("#savekeys")) && (await act(2, 31))[0] === 62, "a change not saved yet is still there after another page's save");
  ok(!errors.length, "no page errors " + errors.join(" / "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
