// Blind test (blindtest.mjs) with the pretend keyboard, on Key Print > Practice.
// A made-up player inside the page does whole tests on a fast clock: it sees the
// words on the screen as a person would, and only its fingers know which profile
// is on (they are quicker on profile 2). Checked: the card, the example, a whole
// test finds profile 2 and never says which one is on, the keyboard is back on
// its own profile, no setting was written, Use puts the winner on, a second set
// adds to the first. Refused with the reason: same settings, unsaved changes,
// Switch by game, one profile, older firmware. In the middle: Esc, another
// window in front (your own profile meanwhile), single quiet rounds, keys that
// never arrive, a profile that changes by itself, a pulled cable (pretend USB,
// with a keyboard that takes 1.5 s to change profile). Focus and the line for a
// screen reader. The pretend keyboard has no lights to look at: whether real
// key lights give the profile away can only be seen on a keyboard.
// usage: node blindtest_ui.cjs [whole] [corners] [usb] [older]   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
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
    const now = { stop: false, screens: new Set(), pairs: [], goes: 0, quieted: 0 };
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
        else if (say === "Go!" && opts.quiet?.includes(++now.goes)) now.quieted++;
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
  // Only these, and the ones that can also write only to read
  const odd = await page.evaluate(async () => { const { CMD } = await import("./protocol.mjs"), name = Object.fromEntries(Object.entries(CMD).map(([k, v]) => [v, k]));
    // Reads, and Select profile. A command that can also write counts only in its read form.
    // The kept copy reads every profile while the test runs; those reads change no setting.
    const reads = /^(GET_|SOUL_GET_KEYS$|SOUL_INFO$|LIVE$|FIRMWARE_VERSION$|LP_GET$|LP_MORE$|SET_PROFILE$|SOCD_STATE$|SOCD_LIST$|BOARD$|KP_STATS$|KP_SUGGEST$|UNFIRED$|ANALOG_INFO$|GET_PROFILE$|KEYS$)/;
    // First argument 0 is the read. KEY_STATS 1 resets the measurement, 2 stops the bottom capture.
    const asks = { QSTOP: 1, MULTI: 1, NEIGHBOUR: 1, LEARN: 0, PAIRS: 0, RTP: 0, PROOF: 0, ECHO: 1, KEY_STATS: 0 };
    // SCAN 0xDE op 20 and 22 read when the next argument is 0. 20, 2 forgets the settle time; 22, 1 writes Always reading.
    const also = (b, a) => (b === 0xbd && !a[0]) || (b === 0xb3) || (b === 0xb4 && !a[0]) || (b === 0xb6 && !a[0]) || (b === 0xb7 && !a[0]) || (b === 0xbc && !a[0]) || (b === 0xd8) || (b === 0xde && (a[0] === 20 || a[0] === 22) && a[1] === 0) || (name[b] === "TOURNAMENT" && (a[0] === 0 || a[0] === 2));
    return [...new Set(window.sent.filter(([b, ...a]) => !(reads.test(name[b] || "") || (name[b] in asks && !a[asks[name[b]]]) || also(b, a))).map(([b, ...a]) => (name[b] || b) + " " + a))]; });
  ok(!odd.length, "only reads and Select profile were sent " + odd.join("; "));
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

  // Unsaved changes on Actuation
  await page.evaluate(() => document.querySelector("#savebar").classList.add("dirty"));
  await page.click("#btgo");
  await page.waitForSelector("#btnote");
  ok(/not saved/.test(await text(page, "#btnote")) && await page.evaluate(closed), "unsaved changes: refused");
  await page.evaluate(() => document.querySelector("#savebar").classList.remove("dirty"));
  // Another page while it is still reading the two profiles
  await page.evaluate(() => { document.querySelector("#btgo").click(); document.querySelector('.tabs [data-tab="keys"]').click(); });
  await page.clock.runFor(3000);
  ok(await page.evaluate(closed) && (await page.evaluate(() => document.body.dataset.page)) === "keys", "another page picked right after Start: no window opens over it");
  await practice(page);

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
  ok(/Blind test stopped. No setting was changed./.test(await text(page, "#btnote")) && (await active(page)) === 0 && !(await page.$("#bttable")), "stopped, back on profile 1, no result from half a test");
  // Nothing of the stopped test goes on
  await page.clock.runFor(15000);
  ok((await active(page)) === 0 && await page.evaluate(closed), "and it stays that way");

  // Another window in front: the round starts again and does not count
  await player(page, same, { wait: true, seed: 3 });
  await begin(page);
  await until(page, () => /Pair 1 /.test(document.querySelector("#btwhere")?.textContent || "") && document.querySelector("#btsay").textContent === "Rest", 90, 0.5);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  ok(await until(page, () => document.querySelector("#btsay")?.textContent === "Paused", 10) && /Another window came in front/.test(await seen(page)), "another window in front: paused, the round does not count");
  await page.clock.runFor(4000);
  ok((await active(page)) === 0, "paused: your own profile is on");
  const focus = () => page.evaluate(() => document.activeElement.dataset.ask || document.activeElement.className || document.activeElement.id);
  ok((await focus()) === "btask", "no answer has the focus yet: a drumming Space answers nothing");
  ok(/^Paused\. Another window came in front/.test(await page.$eval("#btlive", (e) => e.textContent)), "a screen reader hears it");
  await page.keyboard.press("Tab");
  ok((await focus()) === "go", "Tab goes to the answer first, not to Stop");
  // A profile that changes by itself
  await page.click("#blinddlg [data-ask=go]");
  await until(page, () => document.querySelector("#btsay")?.textContent === "Go!", 20, 0.5);
  await page.evaluate(() => window.askKb((k) => k.setProfile(3)));
  ok(await until(page, () => !document.querySelector("#blinddlg").open && !!document.querySelector("#btnote"), 30) && /changed profile by itself/.test(await text(page, "#btnote")), "a profile that changes by itself ends the test and says why");
  ok((await active(page)) === 0, "back on profile 1");
  await stopPlayer(page);

  // One quiet round now and then is only played again
  await player(page, same, { seed: 11, quiet: [2, 6, 10, 14] });
  await begin(page);
  ok(await until(page, () => /Pair 7 /.test(document.querySelector("#btwhere")?.textContent || ""), 300) && await page.evaluate(() => window.bot.quieted >= 4), "four quiet rounds spread over the test: it goes on");
  await stopPlayer(page);
  await page.click("#btstop");
  await page.clock.runFor(1500);
  ok((await page.evaluate(() => document.activeElement.id)) === "btgo", "Stop: the focus is back on the button");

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
  // One profile in use
  await practice(p3);
  await p3.evaluate(() => { while (document.querySelector("#profile").options.length > 1) document.querySelector("#profile").options[1].remove(); document.querySelector("#btshow").click(); });
  ok(/has one in use/.test(await text(p3, "#btone")) && !(await p3.$("#btgo")), "one profile: says so, no button");
  ok(!page.errors.length && !p2.errors.length && !p3.errors.length, "no page errors " + [...page.errors, ...p2.errors, ...p3.errors].join("; "));
  await p3.context().close();
}

// A pretend USB keyboard that takes 1.5 s to change profile, as one with a key
// held does, and can be pulled out
const usbMock = () => {
  const L = { connect: [], disconnect: [] }, hid = [];
  let fk = null;
  const dev = { vendorId: 0x1209, productId: 1, productName: "Soul 68 HE", opened: false, ls: [], collections: [{ usagePage: 0xffab, usage: 1 }],
    async open() { this.opened = true; }, async close() { this.opened = false; this.ls = []; },
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }, removeEventListener() {},
    async sendReport(id, data) {
      if (!this.opened || !hid.includes(this)) throw new Error("not open");
      const out = new Uint8Array(data);
      let r;
      if (out[0] === 0xb0) { clearTimeout(window.late); window.late = setTimeout(() => fk(out), 1500); r = new Uint8Array(64); r[0] = 0xb0; r[1] = (await fk(Uint8Array.from({ length: 64 }, (_, i) => (i ? 0 : 8))))[1]; r[2] = 1; } else r = await fk(out);
      const dv = new DataView(Uint8Array.from(r).buffer);
      setTimeout(() => this.ls.forEach((f) => f({ data: dv, reportId: 0 })), 0);
    } };
  window.plug = async () => { fk ??= (await import("/fake.mjs")).fakeKeyboard({ serial: "AAAA00001111222233334444" }); dev.opened = false; dev.ls = []; hid.push(dev); L.connect.forEach((f) => f({ device: dev })); };
  window.unplug = () => { hid.length = 0; dev.opened = false; L.disconnect.forEach((f) => f({ device: dev })); };
  window.askKb = async (f) => f(new (await import("/protocol.mjs")).Keyboard(async (o) => Uint8Array.from(await fk(o))));
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => [...hid], addEventListener: (t, f) => L[t]?.push(f), removeEventListener() {} } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.soulDesktop = { onCatcher() {}, readBundled: async () => new Uint8Array(8), watchGames: async () => ({ ok: true, current: null }), onForeground: (f) => { window.front = f; }, onTrayWatch: (f) => { window.tray = f; }, keepBackup: async () => {}, keptBackups: async () => [] };
};
async function usb(browser) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 700 } })).newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.accept());
  await page.clock.install();
  await page.addInitScript(() => { window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 100); window.cancelAnimationFrame = clearTimeout; });
  await page.addInitScript(usbMock);
  await page.goto(URL);
  await page.evaluate(() => plug());
  ok(await until(page, () => document.body.classList.contains("connected"), 30), "pretend USB keyboard connected");
  await page.clock.runFor(3000);
  await page.evaluate(() => window.askKb((k) => k.setActuations(1, 0, Array.from({ length: 68 }, () => ({ point: 8, rtDown: 6, rtUp: 6, continuous: false })))));
  await practice(page);
  const same = [{ gap: 150, slip: 0 }, { gap: 150, slip: 0 }];
  await player(page, same);
  const go = async () => { await page.click("#btgo"); ok(await until(page, () => !!document.querySelector("#blinddlg")?.open, 20, 0.5), "the window opens"); };
  await go();
  ok(await until(page, () => /Pair 2 /.test(document.querySelector("#btwhere")?.textContent || ""), 120), "a keyboard that is slow to change profile: the rounds run");
  const fits = await page.evaluate(() => { const b = document.querySelector("#blinddlg .bt"); return b.scrollHeight <= b.clientHeight && b.scrollWidth <= b.clientWidth; });
  ok(fits, "a small window (1000 x 700) needs no scrolling");
  // Stop while a change is still on its way
  await stopPlayer(page);
  await until(page, () => /second round/.test(document.querySelector("#btwhere").textContent) && document.querySelector("#btsay").textContent === "Get ready", 60, 0.25);
  await page.click("#btstop");
  await page.clock.runFor(8000);
  ok((await active(page)) === 0 && await page.evaluate(closed), "Stop while a change is on its way: back on profile 1 all the same");

  // Pulled out while the other profile is on, plugged in again
  await player(page, same, { seed: 21 });
  await go();
  for (let i = 0; i < 160 && (await active(page)) !== 1; i++) await page.clock.runFor(500);
  await stopPlayer(page);
  await page.evaluate(() => unplug());
  await page.clock.runFor(6000);
  ok(await page.evaluate(closed) && (await active(page)) === 1, "cable out: the window closes, the keyboard is still on profile 2");
  await page.evaluate(() => plug());
  await page.clock.runFor(9000);
  ok((await active(page)) === 0 && await page.evaluate(() => document.querySelector("#profile").value === "0" && document.body.classList.contains("connected")), "back in: on profile 1 again");
  // And on a question, where nothing is being asked of the keyboard
  await practice(page);
  await player(page, same, { seed: 22 });
  await go();
  await stopPlayer(page);
  await until(page, () => document.querySelector("#btsay")?.textContent === "How it goes", 20);
  if ((await text(page, "#btsay")) !== "How it goes") { for (const k of ["a", "d"]) await page.keyboard.press(k); await page.clock.runFor(500); }
  ok((await text(page, "#btsay")) === "How it goes", "waiting on a question");
  await page.evaluate(() => unplug());
  await page.clock.runFor(2000);
  ok(await page.evaluate(closed), "cable out there: it closes too");
  await page.evaluate(() => plug());
  await page.clock.runFor(9000);
  ok(await page.evaluate(() => document.body.classList.contains("connected")), "and the keyboard connects again");

  // Closed in the middle: your own profile is asked for on the way out
  await practice(page);
  await player(page, same, { seed: 23 });
  await go();
  for (let i = 0; i < 160 && (await active(page)) !== 1; i++) await page.clock.runFor(500);
  ok((await active(page)) === 1, "on profile 2 in the middle");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.clock.runFor(1600);
  ok((await active(page)) === 0, "the program closes: the keyboard goes back to profile 1");
  await stopPlayer(page); if (!(await page.evaluate(closed))) await page.keyboard.press("Escape");
  await page.clock.runFor(8000);

  // Switch by game turned on from the tray in the middle of one, with a game in front
  await page.evaluate(() => { const e = document.querySelector("#profile"); e.value = "2"; e.dispatchEvent(new Event("change")); return window.askKb((k) => k.setProfile(2)); });
  await page.clock.runFor(3000);
  await player(page, same, { seed: 24 });
  await go();
  for (let i = 0; i < 160 && (await active(page)) !== 1; i++) await page.clock.runFor(500);
  await stopPlayer(page);
  await page.evaluate(() => { window.tray(true); });
  await page.clock.runFor(300);
  await page.evaluate(() => window.front("cs2.exe"));
  await page.clock.runFor(9000);
  if (!(await page.evaluate(closed))) await page.evaluate(() => document.querySelector("#btstop").click());
  await page.clock.runFor(12000);
  ok(await page.evaluate(closed) && (await active(page)) === 0 && (await page.$eval("#profile", (e) => e.value)) === "0", "Switch by game turned on in the middle: page and keyboard end on the same profile, the game's");
  await page.evaluate(() => window.tray(false)); await page.clock.runFor(1000);

  // Switch by game
  await page.click('.tabs button[data-tab="socd"]'); await page.click('.subtabs button[data-tab="bygame"]');
  await page.clock.runFor(500);
  await page.$eval("#wgon", (e) => e.click());
  await page.clock.runFor(1000);
  await practice(page);
  await page.click("#btgo");
  await page.clock.runFor(500);
  ok(/Switch by game is on/.test(await text(page, "#btnote").catch(() => "")) && await page.evaluate(closed), "Switch by game on: refused, says where to turn it off");
  ok(errors.length === 0, "no page errors " + errors.join("; "));
  await page.context().close();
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
  const parts = { whole, corners, usb, older }, pick = process.argv.slice(2);
  for (const [name, f] of Object.entries(parts)) if (!pick.length || pick.includes(name)) await f(browser);
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "ALL OK");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
