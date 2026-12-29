// "How much does the floor under a key give?" (pressurecheck.mjs, Test >
// Check keys) with a pretend keyboard from before 4.0 (?pretend=3.3), which
// has no Rapid Trigger +: the check must work there too. A pretend finger holds the keys;
// window.pretendFloor says how much the floor gives, window.pretendFinger
// what the finger gets wrong. A soft floor, a stiff one, one that needs a
// firm hold, one key that differs, keys picked on Actuation, a key not held
// (and skipped), a key that comes up, Esc, leaving the page, unplugged half
// way, the saved report, and no scrolling at 1280x860.
// usage: node pressurecheck_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
const A = 31, D = 33;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + "?pretend=3.3");
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  const toCheck = async () => { await page.click('.tabs button[data-tab="live"]'); await page.click('.subtabs button[data-tab="check"]'); await page.waitForSelector("#pcgo:not([disabled])"); };
  await toCheck();
  const tall = () => page.$eval(".app", (e) => e.scrollHeight - e.clientHeight);
  const text = () => page.$eval("#pressbox", (e) => e.innerText);
  const marked = (c) => page.$$eval(`#kb .k.mk-${c}`, (es) => es.length);
  const floor = (f) => page.evaluate((f) => { window.pretendFloor = f; }, f);
  const finger = (f) => page.evaluate((f) => { window.pretendFinger = f; }, f);
  const asks = (re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector("#pressbox").innerText), re.source, { timeout: 20000 });
  const said = (re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: 20000 });
  const result = () => page.waitForSelector("#pcagain", { timeout: 60000 });
  const settings = () => page.evaluate(() => { const s = window.pretendKeyboard.st; return JSON.stringify([s.soul, s.act, s.keymap, s.options]); });
  const report = async () => {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#testreport")]);
    return fs.readFileSync(await dl.path(), "utf8");
  };

  ok(await page.evaluate(() => !window.pretendKeyboard.rtp), "this pretend keyboard has no Rapid Trigger +: the check is there all the same");
  ok(/How much does the floor under a key give\?/.test(await text()) && /The pressure check, for Rapid Trigger \+\. You hold A and D down three ways\. About two minutes\./.test(await text()), "its row says what it is for, which keys, and how long");
  ok((await tall()) <= 0, `Check keys fits 1280x860 with its seventh row (${await tall()} px over)`);
  ok(!/6\. How much does the floor/.test(await report()), "report before a check: no pressure part");
  const before = await settings();

  // A soft floor: every step is asked for, for A and then D
  await floor({ give: 30, noise: 4 });
  await page.click("#pcgo");
  const steps = [];
  for (const re of [/Press A all the way down, then hold it as lightly as you can/, /Now hold A the way you hold it in a game/, /Now press A hard/, /Let go of A|Take your finger off D/, /Press D all the way down/]) steps.push(await asks(re).then(() => true, () => false));
  ok(steps.every(Boolean), "A: lightest hold, game hold, hard, let go; then D " + steps.map((x) => (x ? "y" : "n")).join(""));
  ok(/Key 2 of 2/.test(await text()) && (await marked("ask")) === 1, "it says which key of how many, and marks it on the picture");
  ok((await tall()) <= 0, `a step fits (${await tall()} px over)`);
  await result();
  let t = await text();
  ok(/A: The pressure part should work well on this key\./.test(t) && /D: The pressure part should work well on this key\./.test(t), "soft floor: should work well, on both");
  ok(/Counts past the light hold\s+Normal hold\s+Hard hold\s+Reading wanders\s+Needs/.test(t) && /A\s+(29|30|31)\.\d\s+6[4-8]\.\d\s+\d\.\d\s+12\.0/.test(t), "the numbers show: " + (t.match(/\nA\s[^\n]*/) || [""])[0].trim().replace(/\s+/g, " "));
  ok(/An estimate from a smoothed reading\. Nothing on the keyboard was changed\./.test(t), "one line says it is an estimate");
  ok((await marked("ok")) === 2 && (await marked("bad")) === 0, "picture: A and D green");
  ok(/Pressure check: Enough for the pressure part on A and D\./.test(await page.textContent("#status")), "status line: " + (await page.textContent("#status")).trim());
  ok((await tall()) <= 0, `the result fits (${await tall()} px over)`);
  await page.screenshot({ path: "/tmp/v40-pressure.png" });
  await page.click(".tuck > summary:text('How it decides')");
  ok(/at least 6 times further than it wanders/.test(await text()), "How it decides: tucked away, one click");
  await page.click("#pcclose");
  ok(/Enough for the pressure part on A and D\./.test(await text()) && !!(await page.$("#pcshow")) && (await marked("ok")) === 0, "Close: one line stays in the list, with Show the result");
  let rep = await report();
  ok(/6\. How much does the floor under a key give\? \(for Rapid Trigger \+\)[\s\S]*A: The pressure part should work well on this key\.[\s\S]*Normal hold (29|30|31)\.\d, hard hold [\s\S]*An estimate from a smoothed reading\./.test(rep), "report: part 6 with the verdicts and numbers");

  // A stiff floor
  await floor({ give: 1 });
  await page.click("#pcgo"); await result();
  t = await text();
  ok((t.match(/This key's floor is too stiff: only the off-the-floor part will help\./g) || []).length === 2 && (await marked("bad")) === 2, "stiff floor: too stiff, both, red on the picture");
  ok(/Pressure check: A: too stiff, D: too stiff\./.test(await page.textContent("#status")), "status line: " + (await page.textContent("#status")).trim());
  await page.click("#pcclose");
  ok(/only the off-the-floor part will help/.test(await report()), "report: the stiff floor");

  // Only a firm hold reaches it
  await floor({ give: 8, noise: 4 });
  await page.click("#pcgo"); await result();
  ok(((await text()).match(/should work on this key only with a firm hold\./g) || []).length === 2 && (await marked("some")) === 2, "8 counts on a restless key: only with a firm hold");

  // One key differs
  await floor({ give: 30, noise: 4, keys: { [D]: { give: 1 } } });
  await page.click("#pcagain"); await result();
  t = await text();
  ok(/A: The pressure part should work well/.test(t) && /D: This key's floor is too stiff/.test(t) && (await marked("ok")) === 1 && (await marked("bad")) === 1, "A soft, D stiff: each key gets its own answer");
  await page.click("#pcclose");
  ok(/A: gives plenty, D: too stiff\./.test(await text()), "the list's line: " + (await text()).split("\n").find((l) => /gives plenty/.test(l)));

  // A key the finger never presses: it says so, and Skip goes on
  await floor({ give: 30, noise: 4 });
  await finger({ never: [A] });
  await page.click("#pcgo");
  await asks(/A is not at the bottom yet\. Press it all the way down, or skip this key\./);
  ok(true, "a key that is not held: it says what it waits for");
  await page.click("#pcskip"); await result();
  t = await text();
  ok(!/A: /.test(t) && /D: The pressure part should work well/.test(t) && /Skipped: A\./.test(t), "Skip this key: D is measured, A is named as skipped");
  await finger({ never: [A, D] });
  await page.click("#pcagain");
  await asks(/Key 1 of 2/); await page.click("#pcskip"); await asks(/Key 2 of 2/); await page.click("#pcskip"); await result();
  ok(/No key was held, so nothing was measured\./.test(await text()) && (await marked("ok")) + (await marked("bad")) === 0, "both skipped: says nothing was measured");
  await page.click("#pcclose");

  // A key that comes up in the middle is done again
  await finger({ slip: "normal" });
  await page.click("#pcgo");
  await asks(/A came up\. Let's do that key again/);
  ok(true, "the key came up in a hold: that key again");
  await result();
  ok(/A: The pressure part should work well/.test(await text()) && !/Skipped/.test(await text()), "and then it is measured");
  await page.click("#pcclose");
  await finger(null);

  // Esc, and leaving the page
  await page.click("#pcgo"); await asks(/hold it as lightly as you can/);
  // (while a check runs the keys belong to the check: Esc held for a second goes to Cancel, as in the other checks)
  await page.keyboard.press("a");
  ok(!!(await page.$("#pccancel")), "a key typed during the check does nothing else");
  await page.keyboard.down("Escape"); await page.waitForTimeout(1100); await page.keyboard.up("Escape");
  ok(await page.evaluate(() => document.activeElement?.id === "pccancel"), "Esc held for a second: Cancel has the focus");
  await page.keyboard.press("Enter");
  await said(/Pressure check cancelled\. Nothing was changed\./);
  ok(!!(await page.$("#pcgo")) && !(await page.$("#pccancel")) && (await marked("ask")) === 0, "Esc, Enter: cancelled, the list is back");
  await page.click("#pcgo"); await asks(/hold it as lightly as you can/);
  await page.click('.subtabs button[data-tab="live"]'); await page.waitForTimeout(300);
  await page.click('.subtabs button[data-tab="check"]');
  ok(!!(await page.$("#pcgo")) && !(await page.$("#pccancel")), "leaving the page stops it");
  ok(await page.evaluate((k) => window.pretendKeyboard.st && true, A) && (await settings()) === before, "after all of it no setting on the keyboard has changed");

  // Keys picked on Actuation are the ones checked
  await page.click('.tabs button[data-tab="keys"]');
  await page.click('[data-sel="none"]');
  await (await page.evaluateHandle(() => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab").textContent === "W"))).click();
  await toCheck();
  await page.click("#pcgo"); await asks(/Press W all the way down/);
  ok(/Key 1 of 1/.test(await text()), "W picked on Actuation: the check asks for W, and only W");
  await result();
  ok(/W: The pressure part should work well/.test(await text()) && !/A: |D: /.test(await text()), "and W is what it measures");
  await page.click("#pcclose");

  // Unplugged half way
  await page.click("#pcgo"); await asks(/hold it as lightly as you can/);
  await page.evaluate(() => { window.pretendDesk = { gone: true }; });
  await said(/The pressure check stopped: the keyboard went away/);
  ok(!(await page.$("#pccancel")) && !(await page.$("#pcagain")) && (await marked("ask")) === 0, "unplugged half way: stopped, nothing left open");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" / ") : ""));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
