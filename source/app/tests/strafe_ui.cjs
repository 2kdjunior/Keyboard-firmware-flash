// Counter-strafe practice (strafe.mjs) with the pretend keyboard: the card on
// Key Print > Practice starts Key Print when it is not recording (and warns
// that this clears the last recording), shows each A/D switch as a gap or
// both-held time with a target, a running summary, stops Key Print again,
// and is hidden on a build whose PAIRS reply lacks the last switch. Also the
// counting rules (count wrap, missed switches, a restarted recording).
// usage: node strafe_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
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
const fold = (page, sel) => page.$eval(sel + " details", (e) => e.textContent);
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });

  // The counting rules, in the page (no keyboard needed)
  const page = await open(context);
  const rules = await page.evaluate(async () => {
    const s = await import("./strafe.mjs");
    const t = s.strafeTracker();
    const read = (c, ms, to) => { const a = [{ a: 31, b: 33, changes: c, lastMs: ms, lastTo: to }]; a.lastChange = true; return a; };
    const r = {};
    r.first = t.feed(read(65534, 5, 33)).length; // first read: where counting starts
    r.wrap = t.feed(read(65535, -7, 31)).concat(t.feed(read(1, 12, 33)));
    r.missed = t.missed; // 65535 -> 1 is two switches: one shown, one missed
    r.same = t.feed(read(1, 12, 33)).length;
    r.restart = t.feed(read(0, 0, 255)).length; // recording started again
    r.after = t.feed(read(1, 3, 31));
    const old = [{ a: 31, b: 33, changes: 5 }];
    r.old = t.feed(old).length;
    r.words = [s.describeMs(30), s.describeMs(-12), s.describeMs(0)];
    const sum = s.summarize([31, -30, 15, 5, -5, 50].map((ms, i) => ({ slot: 0, from: i % 2 ? 33 : 31, to: i % 2 ? 31 : 33, ms })), 20);
    r.sum = { count: sum.count, hits: sum.hits, median: sum.median, rows: sum.rows.map((x) => [x.from, x.to, x.count, x.median, x.spread.join("/"), Math.round(x.share * 100)]) };
    const trend = s.summarize([...Array(24)].map((_, i) => ({ slot: 0, from: 31, to: 33, ms: i < 12 ? 60 : 5 })), 20).trend;
    r.trend = trend && [Math.round(trend.first * 100), Math.round(trend.second * 100)];
    return r;
  });
  ok(rules.first === 0, "first read only sets where counting starts");
  ok(rules.wrap.length === 2 && rules.wrap[0].ms === -7 && rules.wrap[0].from === 33 && rules.wrap[0].to === 31 && rules.wrap[1].ms === 12 && rules.wrap[1].to === 33, "count wraps at 65536: D to A both held 7 ms, A to D gap 12 ms");
  ok(rules.missed === 1, `a rise of 2 shows one switch and counts one missed (${rules.missed})`);
  ok(rules.same === 0, "no rise: nothing new");
  ok(rules.restart === 0 && rules.after.length === 1 && rules.after[0].ms === 3, "a restarted recording is not hundreds of missed switches");
  ok(rules.old === 0, "a reply without the last switch gives nothing");
  ok(rules.words.join("|") === "gap 30 ms|both held 12 ms|clean switch", "plain words: " + rules.words.join(", "));
  ok(rules.sum.count === 6 && rules.sum.hits === 3 && JSON.stringify(rules.sum.rows) === JSON.stringify([[31, 33, 3, 15, "-5/31", 67], [33, 31, 3, 5, "-30/50", 33]]),
    "summary per direction: count, typical, usual range, share on target " + JSON.stringify(rules.sum));
  ok(rules.trend && rules.trend[0] === 0 && rules.trend[1] === 100, "trend: first half against second half");

  // The card on Key Print > Practice
  await tab(page, "practice");
  await page.waitForSelector("#strafebox:not(.hidden) #sfgo");
  ok(/Counter-strafe practice/.test(await text(page, "#strafebox")) && /only watches: it presses nothing/.test(await fold(page, "#strafebox")), "card shown, says it only watches");
  ok(/within 20 ms either way/.test(await fold(page, "#strafebox")), "target: within 20 ms either way");
  ok(!(await page.$("#sfclear, #sfband, #sfchip, #strafebox .sfscale")), "before the first start: only the title, a line and the button");
  ok((await page.$eval("#kpstate", (e) => e.textContent)) === "Stopped", "Key Print not recording before practice");
  // A recording was made before: starting practice warns it is cleared
  await tab(page, "print");
  await page.click("#kpstart"); // records a little first
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  await page.waitForTimeout(1200);
  await page.click("#kpstop");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Stopped");
  page.dialogs.length = 0;
  await tab(page, "practice");
  await page.click("#sfgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  ok(page.dialogs.length === 1 && /clears the numbers of your last recording/.test(page.dialogs[0]), "starting practice warns that the last recording is cleared");
  ok(/watching/.test(await text(page, "#sfchip")), "practice on: watching");
  ok(/within 20 ms either way/.test(await text(page, "#strafebox .sfends")), "the strip shows the target");
  await page.waitForFunction(() => /^\d+ switch/.test(document.querySelector("#sfsum")?.innerText || "") && +document.querySelector("#sfsum b").textContent >= 3, null, { timeout: 15000 });
  const card = await text(page, "#strafebox");
  ok(/^(gap \d+ ms|both held \d+ ms|clean switch)$/.test(await text(page, "#sflast")), "last switch in plain words: " + (await text(page, "#sflast")));
  ok(/A to D|D to A/.test(card) && /(on target|press the new key sooner|let go of the old key sooner)/.test(card), "says which way and what to do");
  const rows = await page.$$eval("#sftable tbody tr", (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent)));
  ok(rows.length >= 1 && rows.some((r) => /^(A to D|D to A)$/.test(r[0])) && rows.every((r) => /^(A to D|D to A|W to S|S to W)$/.test(r[0]) && /^\d+%$/.test(r[5])), "table per direction: " + JSON.stringify(rows));
  ok((await page.$$("#strafebox .sfdot")).length >= 3 && (await page.$$("#strafebox .sfdot.last")).length === 1, "dots on the strip, the last one marked");
  // The values follow the pretend keyboard's list of switch times
  const shown = await page.evaluate(() => [...document.querySelectorAll("#strafebox .sfdot")].map((d) => parseFloat(d.style.left)));
  const allowed = [12, -8, 31, 4, -26, 16, -3, 47, 9, -14, 22, 0].map((ms) => ((ms + 100) / 200) * 100);
  ok(shown.every((x) => allowed.some((a) => Math.abs(a - x) < 0.01)), "every switch is one the keyboard reported");
  // Target band change redraws
  await page.selectOption("#sfband", "40");
  ok(/within 40 ms either way/.test(await text(page, "#strafebox .sfends")), "target band changes to 40 ms");
  // Polling only while the card is on screen
  await tab(page, "socd");
  const before = await page.evaluate(() => document.querySelectorAll("#strafebox .sfdot").length);
  await page.waitForTimeout(1500);
  await tab(page, "practice");
  ok(/watching/.test(await text(page, "#sfchip")), "still on after coming back");
  ok((await page.evaluate(() => document.querySelectorAll("#strafebox .sfdot").length)) === before, "nothing read while the page was away");
  // Stop: Key Print goes back to not recording (practice started it)
  await page.click("#sfgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Stopped");
  ok(/stopped/.test(await text(page, "#sfchip")) && /Practice stopped/.test(await text(page, "#status")), "Stop practice stops Key Print again");
  await page.click("#sfclear");
  ok(!(await page.$("#sfsum")), "Start counting again clears the tally");
  // Key Print already recording: practice leaves it alone, no warning
  await tab(page, "print");
  await page.click("#kpstart");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  await tab(page, "practice");
  page.dialogs.length = 0;
  await page.click("#sfgo");
  await page.waitForFunction(() => /watching/.test(document.querySelector("#sfchip")?.textContent || ""));
  ok(page.dialogs.length === 0, "no warning when Key Print is already recording");
  await page.click("#sfgo");
  await page.waitForTimeout(300);
  ok((await page.$eval("#kpstate", (e) => e.textContent)) === "Recording", "stopping practice leaves a recording it didn't start running");
  // Stop on the Key Print bar while practising
  await page.click("#sfgo");
  await page.waitForFunction(() => /watching/.test(document.querySelector("#sfchip")?.textContent || ""));
  // (practice counts only while its page is open, so come back to it)
  await tab(page, "print");
  await page.click("#kpstop");
  await tab(page, "practice");
  await page.waitForFunction(() => document.querySelector("#sfgo").textContent === "Start practice", null, { timeout: 5000 });
  ok(/Key Print stopped recording, so practice stopped too/.test(await text(page, "#status")), "and says why");
  ok(true, "Key Print stopped on its bar: practice stops too");
  ok(!page.errors.length, "no page errors " + page.errors.join("; "));
  await page.close();

  // A 2.11 build from before: the card is hidden (leftover bytes in the reply don't fool it)
  const old = await open(context, "?pretend=2.11");
  await tab(old, "practice");
  await old.waitForTimeout(500);
  ok(await old.$eval("#strafebox", (e) => e.classList.contains("hidden") && !e.innerHTML), "older firmware: no practice card");
  ok(!old.errors.length, "no page errors on older firmware " + old.errors.join("; "));
  await old.close();

  await browser.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
