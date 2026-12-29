// "How much does the floor under a key give?" (pressurecheck.mjs, Test >
// Check keys) with a pretend keyboard from before 4.0 (?pretend=3.3), which
// has no Rapid Trigger +: the check must work there too. A pretend finger holds the keys;
// window.pretendFloor says how much the floor gives, window.pretendFinger
// what the finger gets wrong. A soft floor, a stiff one, one that needs a
// firm hold, one key that differs, keys picked on Actuation, a key not held
// (and skipped), a key that comes up, Esc, leaving the page, unplugged half
// way, the saved report, and no scrolling at 1280x860. Then what a stiff
// floor is told on a keyboard with Rapid Trigger +: ?pretend=4.1, whose
// pressure part works on a stiff floor too (a small gain, yellow), and
// ?pretend=4.0 and a 4.1 file built without that (&rtstiff=0), where it has
// the off-the-floor part only (the 4.0 words, red).
// Every page names its firmware, so nothing here depends on FAKE_DEFAULT_FW.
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
  const errors = [];
  // (everything below works on the page that was opened last)
  let page = null;
  const toCheck = async () => { await page.click('.tabs button[data-tab="live"]'); await page.click('.subtabs button[data-tab="check"]'); await page.waitForSelector("#pcgo:not([disabled])"); };
  const open = async (query) => {
    if (page) await page.close();
    page = await context.newPage();
    page.on("pageerror", (e) => errors.push(query + ": " + e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + query);
    await page.click("#pretend");
    await page.waitForSelector("#onnow .onbox", { state: "attached" });
    await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
    await toCheck();
  };
  await open("?pretend=3.3");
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

  // ---- A keyboard with Rapid Trigger +. What the check sends, and what it is told about a stiff floor
  const STIFF_OLD = "This key's floor is too stiff: only the off-the-floor part will help.";
  const STIFF_41 = "This key's floor is stiff. The pressure part can still read the last moment before the key rises, but the gain will be small.";
  const FIRM_41 = "The pressure part should work on this key with a firm hold. With your normal hold it can still read the last moment before the key rises, but the gain will be small.";
  const count = (t, part) => t.split(part).length - 1;
  // Rapid Trigger + as the keyboard holds it: its option, and what each key with the switch has learned
  const rtpState = () => page.evaluate(() => { const st = window.pretendKeyboard.st; return JSON.stringify([st.rtp.opts, st.rtp.rows.map((r) => [...r])]); });
  // The "?" of the check's row, opened. (The row is drawn again when the page has asked the keyboard what it
  // has, a moment after it is connected, and a note that is open then goes with the old row: so it is opened
  // until it stays, for up to 5 s, and the last one counts.)
  const help = async (want) => {
    let t = "";
    for (let n = 0; n < 10 && !want.test(t); n++) {
      await page.click('[popovertarget="h-floor"]'); await page.waitForTimeout(150);
      t = await page.$eval("#h-floor", (e) => (e.matches(":popover-open") ? e.innerText : ""));
      await page.keyboard.press("Escape"); await page.waitForTimeout(350);
    }
    return want.test(t);
  };

  // 4.1: the pressure part works on a stiff floor too
  await open("?pretend=4.1");
  ok(await page.evaluate(() => window.pretendKeyboard.rtp.stiff) && /Soul firmware 2\.19/.test(await page.textContent("#devfw")), "pretend 4.1 (Soul 2.19): its pressure part works on a stiff floor too");
  ok(await help(/It sees that best when the floor under the key gives a little\./), "the ? no longer says it can only see it when the floor gives");
  // A has the switch and has learned something (a stiff floor, the pressure part on): the check must leave that alone
  await page.click('.tabs button[data-tab="keys"]'); await page.click('[data-sel="none"]');
  await (await page.evaluateHandle(() => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab").textContent === "A"))).click();
  await page.check("#rtp"); await page.click("#savekeys"); await said(/Saved 1 key /);
  ok(await page.evaluate((k) => window.pretendKeyboard.rtp.set(k, { seat: 2000, seats: 30, spread: 4, squash: 2, noise: 16, quiet: 14, score: 14, lead: 14, flags: 1, wrongs: 1 }), A), "A has Rapid Trigger + on, and a row of what it learned");
  await page.waitForFunction(() => /on, about 3\.5 ms sooner\. Taken back once\. This key's floor gives little, so /.test(document.querySelector("#rtpline").textContent), null, { timeout: 6000 });
  await page.click('[data-sel="none"]');
  await toCheck();
  const set41 = await settings(), rtp41 = await rtpState();
  // A's floor is stiff, D's needs a firm hold
  await floor({ give: 1, keys: { [D]: { give: 8, noise: 4 } } });
  await page.click("#pcgo"); await result();
  t = await text();
  ok(count(t, "A: " + STIFF_41) === 1 && !/too stiff|only the off-the-floor part will help/.test(t), "4.1, a stiff floor: " + STIFF_41);
  ok(count(t, "D: " + FIRM_41) === 1 && !/only with a firm hold/.test(t), "4.1, a floor that needs a firm hold: " + FIRM_41);
  ok((await marked("some")) === 2 && (await marked("bad")) === 0, "picture: A and D yellow, none red");
  ok(/Pressure check: A: stiff \(a small gain\), D: enough with a firm hold\./.test(await page.textContent("#status")), "status line: " + (await page.textContent("#status")).trim());
  ok((await tall()) <= 0, `the result with the longer sentences fits (${await tall()} px over)`);
  ok(new RegExp("^A: " + STIFF_41.replace(/[.]/g, "\\.") + " Normal hold ").test(await page.evaluate((k) => [...document.querySelectorAll("#kb .k")][k].title, A)), "the key's own note on the picture says the same");
  await page.screenshot({ path: "/tmp/v41-pressure.png" });
  await page.click(".tuck > summary:text('How it decides')");
  ok(/has enough to go by when your normal hold pushes the reading at least 6 times further than it wanders/.test(await text()) && /Less than that is a stiff floor: there the pressure part can only read the last moment before the key rises, and the gain is small\./.test(await text()), "How it decides: says what a stiff floor means on this keyboard");
  await page.click("#pcclose");
  ok(/A: stiff \(a small gain\), D: enough with a firm hold\./.test(await text()), "the list's line: " + (await text()).split("\n").find((l) => /small gain/.test(l)));
  rep = await report();
  ok(count(rep, STIFF_41) === 1 && count(rep, FIRM_41) === 1 && !/too stiff/.test(rep), "report: both, in the 4.1 words");
  ok((await settings()) === set41 && (await rtpState()) === rtp41, "after the check no setting has changed, and nothing of Rapid Trigger + (its option, what A learned)");

  // 4.0: what 4.0 said
  await open("?pretend=4.0");
  ok(await page.evaluate(() => !!window.pretendKeyboard.rtp && !window.pretendKeyboard.rtp.stiff) && /Soul firmware 2\.18/.test(await page.textContent("#devfw")), "pretend 4.0 (Soul 2.18): Rapid Trigger +, and a stiff floor has the off-the-floor part only");
  ok(await help(/It can only see that when the floor under the key gives a little\./), "the ? says so");
  await floor({ give: 1, keys: { [D]: { give: 8, noise: 4 } } });
  await page.click("#pcgo"); await result();
  t = await text();
  ok(count(t, "A: " + STIFF_OLD) === 1 && /D: The pressure part should work on this key only with a firm hold\./.test(t) && !/last moment before the key rises/.test(t) && (await marked("bad")) === 1 && (await marked("some")) === 1, "4.0, A stiff and D firm: the 4.0 words, A red");
  ok(/Pressure check: A: too stiff, D: only with a firm hold\./.test(await page.textContent("#status")), "status line: " + (await page.textContent("#status")).trim());
  await page.click(".tuck > summary:text('How it decides')");
  ok(/needs your normal hold to push the reading at least 6 times further than it wanders/.test(await text()) && !/Less than that is a stiff floor/.test(await text()), "How it decides: as in 4.0");
  await page.click("#pcclose");
  // a 4.1 file built without the stiff floor's way reads as 4.0 here too (its ? says which words a check would use)
  await open("?pretend=4.1&rtstiff=0");
  await page.waitForTimeout(2000);   // (so that it is the row as drawn once the keyboard has said what it has)
  ok(await page.evaluate(() => !!window.pretendKeyboard.rtp && !window.pretendKeyboard.rtp.stiff) && /Soul firmware 2\.19/.test(await page.textContent("#devfw")) && await help(/It can only see that when the floor under the key gives a little\./),
    "pretend 4.1 built without it (Soul 2.19): the 4.0 words");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" / ") : ""));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
