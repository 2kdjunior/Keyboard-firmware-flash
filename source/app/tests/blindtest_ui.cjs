// Blind test (blindtest.mjs) with the pretend keyboard, on Key Print > Practice.
// A made-up player inside the page does whole tests on a fast clock: it sees the
// words on the screen as a person would, and only its fingers know which profile
// is on (they are quicker on profile 2). Checked: the card, the example, a whole
// test finds profile 2 and never says which one is on, the keyboard is back on
// its own profile, no setting was written, Use puts the winner on, a second set
// adds to the first; same settings, unsaved changes, Esc, another window in
// front, keys that don't arrive, a profile that changes by itself, an unplug in
// the middle, older firmware and one profile; no page errors.
// usage: node blindtest_ui.cjs [whole] [corners] [older]   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
const SHOTS = process.env.SHOTS || "";

async function open(browser, query = "", { before = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.clock.install();
  // No pictures drawn between two steps of the fast clock: a fifth of the time
  await page.addInitScript(() => { window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 100); window.cancelAnimationFrame = clearTimeout; });
  if (before) await page.addInitScript(([k, v]) => localStorage.setItem(k, v), before);
  await page.goto(URL + query);
  // Every command the page sends (the page's keyboard is made by "pretend"),
  // and a way to ask the keyboard itself
  await page.evaluate(async () => {
    const { Keyboard } = await import("./protocol.mjs"), cmd = Keyboard.prototype.cmd;
    let own = null;
    window.sent = [];
    Keyboard.prototype.cmd = function (id, ...a) { if (this !== own) window.sent.push([id, ...a]); return cmd.call(this, id, ...a); };
    window.askKb = (f) => f(own ??= new Keyboard(window.pretendKeyboard, 68));
  });
  await page.click("#pretend");
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  await page.clock.runFor(3000);
  return page;
}
const active = (page) => page.evaluate(() => window.askKb((k) => k.profile()));
const practice = async (page) => { await page.click('.tabs button[data-tab="print"]'); await page.click('.subtabs button[data-tab="practice"]'); await page.waitForSelector("#btgo, #blindbox .f8-old, #btone"); };
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const seen = (page) => page.$eval("#blinddlg", (e) => e.innerText);

// The player. fingers: per profile { gap, slip } (ms between presses, chance
// of a stray press while resting). Answers "felt better" by its own feel.
async function player(page, fingers, opts = {}) {
  await page.evaluate(({ fingers, opts }) => {
    let seed = opts.seed || 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true, cancelable: true }));
    const later = (f, ms) => setTimeout(f, ms);
    const now = { stop: false, screens: new Set(), pairs: [] };
    window.bot = now;
    let was = "", prof = 0;
    const press = (code, len) => { key("keydown", code); later(() => key("keyup", code), len); };
    async function look() {
      if (now.stop) return;
      const say = document.querySelector("#blinddlg[open] #btsay")?.textContent || "", ask = [...document.querySelectorAll("#blinddlg[open] [data-ask]")];
      const id = say + "|" + (document.querySelector("#btwhere")?.textContent || "");
      if (say && id !== was) {
        was = id;
        now.screens.add(document.querySelector("#blinddlg").innerText);
        prof = await window.askKb((k) => k.profile());
        const f = fingers[prof];
        if (say === "Press your key for left") later(() => press("KeyA", 60), 200);
        else if (say === "Now your key for right") later(() => press("KeyD", 60), 200);
        else if (say === "Rest") { if (rand() < f.slip) later(() => press("KeyA", 30), 700); }
        else if (say === "Go!" && !opts.mute) {
          let t = 250;
          const jump = 12 * (rand() - 0.5);
          for (let i = 0; i < 16; i++) { const c = i % 2 ? "KeyD" : "KeyA"; later(() => key("keydown", c), t); if (i < 15) later(() => key("keyup", c), t + 60); t += f.gap + jump + 20 * (rand() - 0.5); }
          later(() => key("keyup", "KeyD"), t + 2100);
          (now.pairs[now.pairs.length - 1]?.length === 1 ? now.pairs[now.pairs.length - 1] : (now.pairs.push([]), now.pairs[now.pairs.length - 1])).push(prof);
        } else if (say === "Which one felt better?") {
          const p = now.pairs[now.pairs.length - 1], gaps = p.map((x) => fingers[x].gap);
          ask.find((b) => b.dataset.ask === (gaps[0] === gaps[1] ? "no" : gaps[0] < gaps[1] ? "0" : "1")).click();
        } else if (say === "Could you tell which profile was on?") ask.find((b) => b.dataset.ask === (opts.knew || "no")).click();
        else if (say === "How it goes" || (say === "Paused" && !opts.wait)) { now.pairs.length = say === "Paused" ? now.pairs.length : 0; ask[0].click(); }
      }
      later(look, 100);
    }
    look();
  }, { fingers, opts });
}
const stopPlayer = (page) => page.evaluate(() => { window.bot.stop = true; });
const begin = async (page, sel = "#btgo") => { await page.click(sel); await page.waitForSelector("#blinddlg[open]"); };
// Runs the clock until the condition holds
async function until(page, f, most = 600, step = 2) {
  for (let s = 0; s < most; s += step) { if (await page.evaluate(f)) return true; await page.clock.runFor(step * 1000); }
  return page.evaluate(f);
}
const closed = () => !document.querySelector("#blinddlg")?.open;

async function whole(browser) {
  const page = await open(browser);
  await practice(page);
  ok(/Blind test/.test(await text(page, "#blindbox")) && !(await page.$("#bttable")), "card on Key Print, Practice: no result before a test");
  await page.click("#btshow");
  ok(/made-up player, not your result/.test(await text(page, "#btexample")) && (await text(page, "#bthead")) === "It is a trade", "the example says it is one: " + (await text(page, "#btsaid")));
  ok(!(await page.$("#btmore, [data-use]")), "the example offers nothing to use");
  if (SHOTS) await page.locator("#blindbox").screenshot({ path: SHOTS + "/blind-example.png" });
  await page.click("#btshow");
  ok(!(await page.$("#bttable")), "and can be hidden again");

  const before = await page.evaluate(() => window.askKb(async (k) => JSON.stringify([await k.actuations(0), await k.actuations(1), await k.soulKeys(0), await k.soulKeys(1)])));
  // The pretend keyboard's profiles start the same: refused, nothing opens
  await page.click("#btgo");
  await page.waitForSelector("#btnote");
  ok(/Profile 1 and profile 2 have the same settings/.test(await text(page, "#btnote")) && await page.evaluate(closed), "two profiles with the same settings: refused with the reason");
  await page.evaluate(() => window.askKb((k) => k.setActuations(1, 0, Array.from({ length: 68 }, () => ({ point: 8, rtDown: 6, rtUp: 6, continuous: false })))));
  await page.evaluate(() => { window.sent.length = 0; });

  await player(page, [{ gap: 170, slip: 0.1 }, { gap: 130, slip: 0.1 }]);
  await page.click("#btgo");
  await page.waitForSelector("#blinddlg[open]");
  if (SHOTS) { await until(page, () => document.querySelector("#btsay")?.textContent === "How it goes" || document.querySelector("#btsay")?.textContent === "Get ready"); await page.screenshot({ path: SHOTS + "/blind-ready.png" }); }
  ok(await until(page, () => /Pair 3 /.test(document.querySelector("#btwhere")?.textContent || "")), "the rounds run");
  if (SHOTS) { for (let i = 0; i < 400 && (await text(page, "#btsay")) !== "Go!"; i++) await page.clock.runFor(100); await page.clock.runFor(900); await page.screenshot({ path: SHOTS + "/blind-go.png" }); }
  ok(await until(page, closed), "and end");
  const bot = await page.evaluate(() => ({ screens: [...window.bot.screens], pairs: window.bot.pairs }));
  ok(bot.pairs.length === 17 && bot.pairs.slice(1).every((p) => p.length === 2 && p[0] !== p[1]), `warm-up and 16 pairs, both profiles in each: ${bot.pairs.map((p) => p.map((x) => x + 1).join("")).join(" ")}`);
  ok(!bot.screens.some((s) => /profile [12]|Profile [12]/.test(s)), "no screen says which profile is on");
  ok((await text(page, "#bthead")) === "Profile 2 is better for you", "finds the one the fingers are quicker on: " + (await text(page, "#btsaid")));
  const speed = await text(page, '[data-row="speed"]');
  const got = +/about (\d+) ms quicker/.exec(speed)?.[1];
  ok(got >= 34 && got <= 46, `and by how much (40 ms in truth): ${got} ms`);
  ok((await active(page)) === 0, "the keyboard is back on profile 1");
  const sent = await page.evaluate(() => window.sent);
  ok(sent.length > 40, `${sent.length} commands seen`);
  // Reads, and 0xB0 (select profile); SET commands of protocol.mjs: none
  const writes = await page.evaluate(async () => { const { CMD } = await import("./protocol.mjs"); const name = Object.fromEntries(Object.entries(CMD).map(([k, v]) => [v, k]));
    return [...new Set(window.sent.map(([b, x, y]) => (name[b] || "0x" + b.toString(16)) + (["QSTOP", "MULTI", "NEIGHBOUR"].includes(name[b]) && y || name[b] === "LEARN" && x ? " that writes" : "")))]; });
  ok(!writes.some((w) => /SET_(?!PROFILE$)|RESET|DUPLICATE|LP_SET|writes/.test(w)), "only reads and Select profile were sent: " + writes.join(", "));
  const after = await page.evaluate(() => window.askKb(async (k) => JSON.stringify([await k.actuations(0), await k.soulKeys(0), await k.soulKeys(1)])));
  const b = JSON.parse(before);
  ok(after === JSON.stringify([b[0], b[2], b[3]]), "settings as they were");
  ok(!(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("soul-blind:")))), "nothing left to put back");
  if (SHOTS) await page.locator("#blindbox").screenshot({ path: SHOTS + "/blind-result.png" });

  // One more set, on top of the first
  await stopPlayer(page);
  await player(page, [{ gap: 170, slip: 0.1 }, { gap: 130, slip: 0.1 }], { knew: "yes", seed: 99 });
  await page.click("#btmore");
  await page.waitForSelector("#blinddlg[open]");
  ok(await until(page, closed), "one more set runs, without the keys being asked again");
  ok(/in 32 rounds/.test(await text(page, "#bttable")) && !(await page.$("#btmore")), "both sets count, and two is the most");
  ok(/You could tell which profile was on, so your pick was not blind/.test(await text(page, "#btknew")), "says the pick was not blind when the player could tell");
  await page.click('[data-use="1"]');
  await page.waitForFunction(() => document.querySelector("#profile").value === "1");
  ok((await active(page)) === 1, "Use profile 2 puts it on, here and on the keyboard");
  ok(page.errors.length === 0, "no page errors " + page.errors.join("; "));
  await page.context().close();
}

async function corners(browser) {
  const page = await open(browser);
  await practice(page);
  await page.evaluate(() => window.askKb((k) => k.setActuations(1, 0, Array.from({ length: 68 }, () => ({ point: 8, rtDown: 6, rtUp: 6, continuous: false })))));
  const same = [{ gap: 150, slip: 0 }, { gap: 150, slip: 0 }];

  // Esc in the middle of a round on the other profile
  await player(page, same);
  await begin(page);
  let there = false;
  for (let i = 0; i < 100 && !there; i++) { await page.clock.runFor(1000); there = (await active(page)) === 1; }
  ok(there, "the test is on profile 2 at some point");
  ok(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("soul-blind:"))), "where to go back to is kept while it runs");
  await stopPlayer(page);
  await page.keyboard.press("Escape");
  ok(await until(page, () => !document.querySelector("#blinddlg").open && !!document.querySelector("#btnote"), 20), "Esc closes it");
  ok(/Blind test stopped. Nothing was changed./.test(await text(page, "#btnote")) && (await active(page)) === 0 && !(await page.$("#bttable")), "stopped, back on profile 1, no result from half a test");
  // Nothing of the stopped test goes on
  await page.clock.runFor(15000);
  ok((await active(page)) === 0 && await page.evaluate(closed), "and it stays that way");

  // Another window in front: the round starts again and does not count
  await player(page, same, { wait: true, seed: 3 });
  await begin(page);
  await until(page, () => /Pair 1 /.test(document.querySelector("#btwhere")?.textContent || "") && document.querySelector("#btsay").textContent === "Rest", 90, 0.5);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  ok(await until(page, () => document.querySelector("#btsay")?.textContent === "Paused", 10) && /Another window came in front/.test(await seen(page)), "another window in front: paused, the round does not count");
  // A profile that changes by itself
  await page.click("#blinddlg [data-ask=go]");
  await until(page, () => document.querySelector("#btsay")?.textContent === "Go!", 20, 0.5);
  await page.evaluate(() => window.askKb((k) => k.setProfile(3)));
  ok(await until(page, () => !document.querySelector("#blinddlg").open && !!document.querySelector("#btnote"), 30) && /changed profile by itself/.test(await text(page, "#btnote")), "a profile that changes by itself ends the test and says why");
  ok((await active(page)) === 0, "back on profile 1");
  await stopPlayer(page);

  // Keys that never arrive
  await player(page, same, { mute: true, seed: 5 });
  await begin(page);
  ok(await until(page, () => !document.querySelector("#blinddlg")?.open && !!document.querySelector("#btnote"), 90) && /A and D don't both arrive/.test(await text(page, "#btnote")), "keys that don't arrive: says so after three tries");
  await stopPlayer(page);

  // Leaving the page is not possible under the window; a cut-off test is put right at the next connect
  await player(page, same, { seed: 8 });
  await begin(page);
  for (let i = 0; i < 100 && (await active(page)) !== 1; i++) await page.clock.runFor(1000);
  const kept = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("soul-blind:")); return [k, localStorage.getItem(k)]; });
  ok(/"home":0/.test(kept[1]), "cut off in the middle: " + kept[1]);
  await page.context().close();

  // The next connect: this keyboard starts on profile 1, the note says it was on 3
  const p2 = await open(browser, "", { before: [kept[0], JSON.stringify({ home: 2, test: [0, 2] })] });
  ok((await active(p2)) === 2 && (await p2.$eval("#profile", (e) => e.value)) === "2", "the next connect goes back to the profile from before the cut-off test");
  ok(/Back on profile 3: a blind test was cut off/.test(await text(p2, "#status")) && (await p2.evaluate((k) => localStorage.getItem(k), kept[0])) === null, "says so, once");
  await p2.context().close();
  // Changed by hand since: left alone
  const p3 = await open(browser, "", { before: [kept[0], JSON.stringify({ home: 2, test: [1, 2] })] });
  ok((await active(p3)) === 0 && (await p3.evaluate((k) => localStorage.getItem(k), kept[0])) === null, "on a profile the test never used: left alone");
  ok(!page.errors.length && !p2.errors.length && !p3.errors.length, "no page errors " + [...page.errors, ...p2.errors, ...p3.errors].join("; "));
  await p3.context().close();
}

async function older(browser) {
  const page = await open(browser, "?pretend=2.07");
  await practice(page);
  ok(/needs Soul firmware 2\.08/.test(await text(page, "#blindbox")) && !(await page.$("#btgo")), "firmware 2.07: says what it needs, no button");
  ok(page.errors.length === 0, "no page errors " + page.errors.join("; "));
  await page.context().close();
}

(async () => {
  const browser = await chromium.launch();
  const parts = { whole, corners, older }, pick = process.argv.slice(2);
  for (const [name, f] of Object.entries(parts)) if (!pick.length || pick.includes(name)) await f(browser);
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "ALL OK");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
