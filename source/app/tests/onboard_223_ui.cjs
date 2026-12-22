// Soul 2.23: actuation and Rapid Trigger from the keyboard alone, with the
// pretend keyboard: the keycode names in the keymap picker, the four keys in
// the keyboard-only cheat sheet (default Fn + , . ; '), "Add the keyboard-only
// controls to my Fn layer" puts a missing one back, Performance shows what
// the keys changed on the keyboard, and a keyboard from before them (2.12)
// neither lists nor adds them.
// usage: node onboard_223_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
const DEEPER = 0xe2, HIGHER = 0xe3, RT_LESS = 0xe4, RT_MORE = 0xe5;
const W = 17, DOT = 53;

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
const tab = async (page, t, sub) => {
  await page.click(`.tabs button[data-tab="${t}"]`);
  if (sub) await page.click(`.subtabs [data-tab="${sub}"]`);
};
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });
const cardHas = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#livebox")?.innerText || ""), re.source, { timeout: 15000 });
const only = async (page, k) => { await page.click('[data-sel="none"]'); await page.locator("#kb .k").nth(k).click(); };

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await open(context);

  // 1. The keymap picker names them in plain words
  await tab(page, "keymap");
  const opts = await page.$$eval("#kc option", (os) => Object.fromEntries(os.map((o) => [o.value, o.textContent])));
  ok(/Fire later/.test(opts[DEEPER]) && /Fire sooner/.test(opts[HIGHER]) && /Rapid Trigger less sensitive/.test(opts[RT_LESS])
    && /Rapid Trigger more sensitive/.test(opts[RT_MORE]), "keycode list: Fire later / sooner, Rapid Trigger less / more sensitive " + [DEEPER, HIGHER, RT_LESS, RT_MORE].map((v) => opts[v]).join(" | "));
  await page.fill("#kcsearch", "actuation");
  const act = await page.$$eval("#kcpal [data-kcv]", (bs) => bs.map((b) => [+b.dataset.kcv, b.textContent]));
  ok(act.some(([v, t]) => v === DEEPER && t === "Fire later") && act.some(([v, t]) => v === HIGHER && t === "Fire sooner"),
    "search \"actuation\" finds Fire later and Fire sooner " + JSON.stringify(act));
  await page.fill("#kcsearch", "rapid");
  const rt = await page.$$eval("#kcpal [data-kcv]", (bs) => bs.map((b) => [+b.dataset.kcv, b.textContent]));
  ok(rt.some(([v, t]) => v === RT_LESS && t === "RT less") && rt.some(([v, t]) => v === RT_MORE && t === "RT more"),
    "search \"rapid\" finds RT less and RT more " + JSON.stringify(rt));
  await page.fill("#kcsearch", "");
  // The Fn layer picture names them on their keys
  await page.click('[data-layer="1"]');
  await page.waitForFunction((k) => /Fire later/.test(document.querySelectorAll("#kb .k")[k].textContent), DOT, { timeout: 10000 }).catch(() => {});
  const cap = await page.locator("#kb .k").nth(DOT).textContent();
  ok(/Fire later/.test(cap), "Fn layer picture: Fn + . shows Fire later (" + cap.replace(/\s+/g, " ") + ")");
  await page.click('[data-layer="0"]');

  // 2. The cheat sheet lists them where the default Fn layer has them
  await tab(page, "print", "lowest");
  await cardHas(page, /Keys that work with Soul HE closed/);
  await page.click('#livebox details[data-fold="keys"] > summary');
  const t0 = await text(page, "#livebox");
  ok(/Fn\s*\+\s*,\s*Fire sooner/.test(t0) && /Fn\s*\+\s*\.\s*Fire later/.test(t0) && /Fn\s*\+\s*;\s*Rapid Trigger more/.test(t0)
    && /Fn\s*\+\s*'\s*Rapid Trigger less/.test(t0), "cheat sheet: Fn + , sooner, Fn + . later, Fn + ; RT more, Fn + ' RT less");
  ok(!(await page.$("#lvadd")), "no Add button: every control is on the default Fn layer");

  // 3. Fn + . cleared: Add offers it and puts it back
  await tab(page, "keymap");
  await page.click('[data-layer="1"]');
  await only(page, DOT);
  await page.fill("#kcsearch", "transparent");
  await page.click('#kcpal [data-kcv="1"]');
  await page.fill("#kcsearch", "");
  await page.click('[data-layer="0"]');
  await tab(page, "print", "lowest");
  await page.waitForSelector("#lvadd");
  const t1 = await text(page, "#livebox");
  ok(/not on your keymap\s*Fire later/.test(t1) && /Puts the missing key/.test(t1), "cleared Fn + .: the card says so and Add offers 1 key");
  await page.click("#lvadd");
  await statusIs(page, /keyboard-only controls are on your Fn layer in profile 1/);
  await cardHas(page, /Added Fn \+ \. in profile 1/);
  ok(/Fn\s*\+\s*\.\s*Fire later/.test(await text(page, "#livebox")) && !(await page.$("#lvadd")), "Add puts Fire later back on Fn + .");

  // 4. Pressed on the keyboard: Performance shows the new values
  await tab(page, "keys");
  await only(page, W);
  const before = +(await page.inputValue("#ap"));
  const rtBefore = +(await page.inputValue("#rtd"));
  const pressed = await page.evaluate((k) => [k.DEEPER, k.DEEPER, k.DEEPER, k.RT_MORE].map((c) => window.pretendKeyboard.fnKey(c)),
    { DEEPER, RT_MORE });
  ok(pressed.every(Boolean), "the pretend keyboard took 3 x Fire later and 1 x RT more");
  ok(+(await page.inputValue("#ap")) === before, "Performance does not change while it is open");
  await tab(page, "home");
  await tab(page, "keys");
  await page.waitForFunction((v) => +document.querySelector("#ap").value === v, before + 18, { timeout: 10000 }).catch(() => {});
  const after = +(await page.inputValue("#ap"));
  const rtAfter = +(await page.inputValue("#rtd"));
  ok(after === before + 18 && rtAfter === rtBefore - 3, `opened again: W fires 3 steps deeper (${before} -> ${after}), RT 1 step finer (${rtBefore} -> ${rtAfter})`);
  ok(page.errors.length === 0, "no page errors " + page.errors.join(" | "));

  // 5. Locked learning or Tournament mode: refused on the keyboard
  const refused = await page.evaluate(async () => {
    const k = window.pretendKeyboard;
    const call = async (...b) => k(Uint8Array.from([...b, ...new Array(64 - b.length).fill(0)]));
    await call(0xb5, 1, 0, 1, 0); // profile 1 locked
    const locked = k.fnKey(0xe3);
    await call(0xb5, 1, 0, 0, 0);
    return [locked, k.fnKey(0xe3)];
  }).catch((e) => ["error " + e.message]);
  ok(refused[0] === false && refused[1] === true, "learning locked: refused; unlocked: taken " + JSON.stringify(refused));

  // 6. A keyboard from before them: not listed, not added
  const old = await open(context, "?pretend=2.12");
  await tab(old, "print", "lowest");
  await old.waitForFunction(() => /Keys that work with Soul HE closed/.test(document.querySelector("#livebox")?.innerText || ""), null, { timeout: 15000 });
  await old.click('#livebox details[data-fold="keys"] > summary');
  const t2 = await text(old, "#livebox");
  ok(!/Fire later|Fire sooner|Rapid Trigger (more|less)/.test(t2) && /Learn/.test(t2), "2.12: the cheat sheet leaves them out");
  await tab(old, "keymap");
  await old.click('[data-layer="1"]');
  await only(old, DOT);
  await old.fill("#kcsearch", "transparent");
  await old.click('#kcpal [data-kcv="1"]');
  await old.click('[data-layer="0"]');
  await tab(old, "print", "lowest");
  await old.waitForTimeout(800);
  ok(!(await old.$("#lvadd")), "2.12: Fn + . cleared, but no Add button for it");
  ok(await old.evaluate(() => window.pretendKeyboard.fnKey(0xe2)) === false, "2.12: the pretend keyboard has no such keys");
  ok(old.errors.length === 0, "no page errors (2.12) " + old.errors.join(" | "));

  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
