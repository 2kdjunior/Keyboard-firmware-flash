// 3.0: the Keys and Game keys pages with the pretend keyboard: change a key
// by pressing, what differs and Put back, swap, the palette's tabs, layers
// after a profile change, double tap, the macro recorder, SOCD's one-click
// pairs and try-out, the game rules.
//   PORT=8814 node app/tests/keys30_ui.cjs   (app served there)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const file = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  // the test's hand instead of the pretend one: window.__down = keys held (key -> depth)
  const js = (body) => ({ contentType: "text/javascript", body });
  await page.route("**/fake.mjs", (r) => r.fulfill(js(file("fake.mjs").replace("const live = (k) => {", "const live = (k) => { if (globalThis.__down) { const t = globalThis.__down[k] || 0; return [t, t > 40 ? 1 : 0]; }"))));
  await page.route("**/remap.mjs", (r) => r.fulfill(js(file("remap.mjs").replace("if (!ctx.pretend) {", "{"))));
  const go = async (fw = "") => { await page.goto(`http://127.0.0.1:${process.env.PORT || 8814}/index.html${fw}`); await page.click("#pretend"); await page.waitForSelector("#onnow .onbox", { state: "attached" }); await page.evaluate(() => { window.__down = {}; }); };
  await go();
  const text = (s) => page.$eval(s, (e) => e.innerText.replace(/\s+/g, " ").trim());
  const has = (s, re) => page.waitForFunction(([s, re]) => new RegExp(re).test((document.querySelector(s)?.innerText || "").replace(/\s+/g, " ")), [s, re.source], { timeout: 6000 }).then(() => true, () => false);
  const key = (k) => page.locator("#kb .k").nth(k);
  const tab = async (t, sub) => { await page.click(`.tabs [data-tab="${t}"]`); if (sub) await page.click(`.subtabs [data-tab="${sub}"]`); };
  const hold = (o) => page.evaluate((o) => { window.__down = o; }, o);
  const CAPS = 30, W = 17, A = 31, D = 33;
  const shot = async (n) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${n}.png`, fullPage: true }); };

  // ---- change a key by pressing it, then the new one
  await tab("keymap");
  ok(/Every key here is as it came/.test(await text("#remapbar")), "nothing changed: says so");
  await page.click("#kmpress");
  ok(/Press the key you want to change/.test(await text("#remapbar")), "Change by pressing: asks for the key");
  await page.waitForTimeout(80);
  await hold({ [CAPS]: 200 });
  ok(await has("#remapbar", /Now press what Caps should be/), "Caps pressed on the keyboard: picked, asks what it should be");
  await page.keyboard.press("CapsLock");       // the same press, as the PC sees it
  await page.waitForTimeout(80);
  ok(/Now press what Caps/.test(await text("#remapbar")), "that press itself is not the answer");
  await hold({}); await page.waitForTimeout(120);
  await page.keyboard.press("Escape");
  ok(await has("#status", /Caps is now Esc/), "Esc pressed: Caps is now Esc");
  ok(await has("#remapbar", /Press the key you want to change/), "and it waits for the next key");
  await key(A).click();
  await page.keyboard.press("Space");
  ok(await has("#status", /A is now Space/) && await page.isVisible("#kmpress"), "a key clicked on the picture works too; Space is a key, not a click");
  await page.click("#kmpress");
  ok(await has("#remapbar", /Changed here: A → Space .*Caps → Esc/) || /Caps → Esc.*A → Space/.test(await text("#remapbar")), "the line lists both changes: " + await text("#remapbar"));
  ok(await page.$$eval("#kb .k.chg", (e) => e.length) === 2, "both keys are marked on the picture");
  await shot("remap");
  await page.click(`[data-rmback="${A}"]`);
  ok(await has("#status", /A is back to A/) && await page.$$eval("#kb .k.chg", (e) => e.length) === 1, "Put back: A is A again");
  await key(CAPS).click();
  ok(await has("#remapbar", /Caps: Esc \(came as Caps\)/), "a changed key says what it does and what it came as");
  await page.click("[data-rmback]");
  await page.click('[data-sel="none"]');
  await key(CAPS).click(); await key(A - 31 + 58).click();   // Caps and left Ctrl
  await page.click("#rmswap");
  ok(await has("#status", /Caps and Ctrl have swapped places/), "two keys picked: Swap");
  await page.click('[data-sel="none"]');
  ok(await has("#remapbar", /Caps → Ctrl .*Ctrl → Caps/), "swapped: " + await text("#remapbar"));

  // ---- the palette
  await key(W).click();
  for (const [t, name] of [["F keys and more", "F13"], ["Media and mouse", "Media play pause"], ["Number pad", "Num 7"], ["Special", "Misclick"]]) {
    await page.click(`#kcpaltabs button:text-is("${t}")`);
    ok((await page.$$eval("#kcpal button", (b) => b.map((x) => x.innerText))).includes(name), `palette, ${t}: has ${name}`);
  }
  await page.fill("#kcsearch", "volume"); ok(/No key|Audio/.test(await text("#kcpal")), "search");
  await page.fill("#kcsearch", "");
  await page.click('#kcpaltabs button:text-is("Keys")');
  // another profile's Fn layer is shown as that profile's
  await page.click('[data-layer="1"]');
  await page.click('[data-kcv="65"]').catch(() => {});
  await page.fill("#kcsearch", "f13"); await page.click("#kcpal button"); await page.fill("#kcsearch", "");
  await page.waitForFunction(() => /F13/.test(document.querySelectorAll("#kb .k .sub")[17].textContent));
  await page.evaluate(() => { const s = document.querySelector("#profile"); s.value = "1"; s.dispatchEvent(new Event("change")); });
  ok(await page.waitForFunction(() => !/F13/.test(document.querySelectorAll("#kb .k .sub")[17].textContent), null, { timeout: 4000 }).then(() => true, () => false), "profile 2: its own Fn layer is on the picture, not profile 1's");
  await page.evaluate(() => { const s = document.querySelector("#profile"); s.value = "0"; s.dispatchEvent(new Event("change")); });
  await page.waitForFunction(() => /Showing profile 1/.test(document.querySelector("#status").textContent));   // (a save before that is refused, and says so)
  await page.click('[data-layer="0"]'); await page.click('[data-sel="none"]');

  // ---- double tap
  await key(CAPS).click(); await page.click("#jobnew"); await page.click('[data-jk="dt"]');
  await page.selectOption("#jobdtap", "2"); await page.selectOption("#jobdbl", "39");
  await page.click("#jobsave");
  ok(await has("#joblist", /tap A, double tap Esc \(200 ms\)/), "double tap saved: " + await text("#joblist"));
  // ---- macro
  await page.click('[data-sel="none"]'); await key(5).click(); await page.click("#jobnew"); await page.click('[data-jk="mc"]');
  ok(/Nearly every game bans macros/.test(await text("#jobgames")) && !(await page.$("#jobhold1")), "macro: says games ban it; this firmware plays it to the end");
  await page.click("#jobrec");
  await page.keyboard.down("Shift"); await page.waitForTimeout(60); await page.keyboard.press("KeyH"); await page.keyboard.up("Shift");
  await page.waitForTimeout(120); await page.keyboard.press("KeyI"); await page.keyboard.press("Space"); await page.keyboard.down("KeyX");
  await page.click("#jobrec");
  await page.keyboard.up("KeyX");
  const steps = await text("#jobsteps"), gaps = await page.$$eval("#jobsteps small", (e) => e.map((x) => +x.textContent));
  ok(/^↓ Shift \d+ ↓ H \d+ ↑ H \d+ ↑ Shift \d+ ↓ I \d+ ↑ I \d+ ↓ Space \d+ ↑ Space \d+ ↓ X \d+ ↑ X$/.test(steps), "recorded: " + steps);
  ok(gaps[0] >= 55 && gaps[0] < 200 && gaps[3] >= 110 && gaps[3] < 300, `with the times typed (${gaps.join()} ms)`);
  await shot("macro");
  await page.click('[data-jstep="8"]');
  ok(!/X/.test(await text("#jobsteps")), "a click takes a key out");
  await page.click("#jobsave");
  ok(await has("#joblist", /macro: Shift H I Space \(0\.\d s\)/) && /tap A, double tap Esc/.test(await text("#joblist")), "macro saved, the double tap is still whole: " + await text("#joblist"));
  await page.locator("#joblist [data-jobedit]").nth(1).click();
  ok((await page.$$eval("#jobsteps button", (e) => e.length)) === 8, "Change: the macro is read back from the keyboard");
  await page.click("#jobrec"); await tab("socd");
  await page.keyboard.press("KeyQ");
  await tab("keymap");
  ok(/Record again|Record/.test(await text("#jobrec")) && (await page.getAttribute("#jobrec", "aria-pressed")) === "false", "leaving the page stops a recording");
  await page.click("#jobcancel");
  await page.click('[data-sel="none"]');

  // ---- SOCD
  await tab("socd");
  ok(/A \+ D W \+ S/.test(await text("#socdquick")) && await page.isHidden("#socdtry"), "one click for A + D and W + S");
  await page.click('[data-sq="31,33"]');
  ok(/Pair: A and D/.test(await text("#socdpick")) && await page.isVisible("#socdtry"), "A + D picked, the try-out shows");
  const get = async (o) => { await hold(o); await page.waitForTimeout(110); return text("#socdget"); };
  await get({});
  ok(await get({ [A]: 200 }) === "A" && await get({ [A]: 200, [D]: 90 }) === "D" && await get({ [A]: 200 }) === "A", "last key pressed: A, then D, then back to A");
  await page.check('input[name=prio][value="2"]');
  await get({});
  ok(await get({ [A]: 200 }) === "A" && await get({ [A]: 200, [D]: 90 }) === "A" && await get({ [A]: 100, [D]: 180 }) === "D", "deeper key, before saving: A until D is deeper");
  await page.check('input[name=prio][value="5"]');
  ok(await get({ [A]: 100, [D]: 180 }) === "neither, you stop", "neither: you stop");
  await shot("socd");
  await page.click("#socdgames > summary");
  const g = await text("#socdgames");
  ok(/Counter-Strike 2 Not allowed/.test(g) && /Valorant Allowed/.test(g) && /Rainbow Six Siege Not named in the rules/.test(g) && /Last checked/.test(g), "which games allow it, with the date");
  await hold({});
  await page.check('input[name=prio][value="1"]'); await page.click("#socdsave");
  ok(await has("#socdlist", /A \+ D/), "pair saved");

  // ---- older firmware: a macro has to be held
  await go("?pretend=2.28");
  await tab("keymap"); await key(5).click(); await page.click("#jobnew"); await page.click('[data-jk="mc"]');
  ok(await page.$("#jobhold1") !== null, "2.28 firmware: says to hold the key until the macro is done");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
