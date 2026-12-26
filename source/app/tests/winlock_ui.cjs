// Windows key lock and Switch by game in the tray (2.25), in the page with
// the pretend keyboard: the Games page card (only bit 4 of the saved options
// changes), the per-game "Lock" in Switch by game (locks for the game, unlocks
// after it, never undoes your own lock), and the Windows program's parts with a
// stand-in for it: the tray menu's on/off, "Start with Windows (in the tray)",
// all hidden in a browser.
// usage: node winlock_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const opts = (page) => page.evaluate(() => window.pretendOptions());
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });
const games = async (page) => { await page.click('.tabs button[data-tab="socd"]'); await page.click('.subtabs button[data-tab="bygame"]'); };

(async () => {
  const browser = await chromium.launch();

  // In a browser: the card works, the Windows program's parts are not there
  const web = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const p = await open(web, "?options=0x3044");   // 2000 Hz and Mac mode on, lock off
  await games(p);
  await p.waitForSelector("#wlon:not([disabled])");
  ok(/Windows key lock/.test(await text(p, "#winlockbox")) && !(await p.isChecked("#wlon")), "Games page: Windows key lock card, off");
  ok((await p.$$eval("#winlockbox button", (b) => b.length)) === 0 && (await p.$("#wlmore:not([open])")) !== null, "card: one switch, the explanation in a closed fold");
  await p.click("#wlmore > summary");
  ok(/whole keyboard, not for one profile/.test(await text(p, "#winlockbox")) && /Fn \+ Win/.test(await text(p, "#winlockbox")), "the fold says it is for the whole keyboard, and Fn + Win");
  await p.check("#wlon");
  await statusIs(p, /Windows key locked/);
  ok((await opts(p)) === 0x3054, `locked: options 0x${(await opts(p)).toString(16)} (only bit 4 changed)`);
  ok(await p.isVisible("#wlchip"), "the 'on' chip shows");
  await p.uncheck("#wlon");
  await statusIs(p, /Windows key unlocked/);
  ok((await opts(p)) === 0x3044, "unlocked: back to 0x3044");
  ok(!(await p.$("#wgboot")) && /Windows program only/.test(await text(p, "#watchbox")), "browser: no Start with Windows, Switch by game says Windows program only");
  ok(!p.errors.length, "no page errors (browser) " + p.errors.join(" | "));

  // With a stand-in for the Windows program
  const desk = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await desk.addInitScript(() => {
    window.__watch = []; window.__boot = []; window.__shown = 0;
    let boot = false;
    window.soulDesktop = {
      watchGames: async (on) => { window.__watch.push(on); return { ok: true, current: null }; },
      onForeground: (cb) => { window.__fg = cb; },
      onTrayWatch: (cb) => { window.__tray = cb; },
      startWithWindows: async (on) => { window.__boot.push(on); if (on === true || on === false) boot = on; return { ok: true, on: boot }; },
      showWindow: async () => { window.__shown++; },
    };
  });
  const w = await open(desk);
  await games(w);
  await w.waitForSelector("#wlon:not([disabled])");
  ok(!(await w.$("#wgboot")), "Start with Windows shows only once Switch by game is on");
  await w.check("#wgon");
  await w.waitForFunction(() => window.__watch.at(-1) === true);
  await w.waitForSelector("#wgboot");
  ok(/Keeps working in the tray when you close the window/.test(await text(w, "#watchbox")), "on: says it keeps working in the tray");
  ok((await w.evaluate(() => window.__boot[0])) === null && !(await w.isChecked("#wgboot")), "Start with Windows: read from the program, off by default");
  await w.check("#wgboot");
  await statusIs(w, /start in the tray when you sign in/);
  ok((await w.evaluate(() => window.__boot.at(-1))) === true, "ticking it asks the program to start with Windows");
  if (!(await w.$("#wglist[open]"))) await w.click("#wglist > summary");
  const locks = await w.$$eval("[data-wgw]", (cs) => cs.map((c) => c.checked));
  ok(locks.length > 3 && locks.every(Boolean), "every game on the list locks the Windows key by default");

  // A locked game in front, then something else
  await w.evaluate(() => window.__fg("cs2.exe"));
  await statusIs(w, /Counter-Strike 2 is in front: .*Windows key locked/);
  ok(((await opts(w)) & 0x10) && (await w.isChecked("#wlon")), "CS2 in front: the lock is on, the card shows it");
  ok(/Switch by game locked it for Counter-Strike 2/.test(await text(w, "#wlwhy")), "the card says Switch by game locked it");
  ok(/Windows key locked/.test(await text(w, "#wgnow")), "the 'in front now' line says so");
  await w.evaluate(() => window.__fg("explorer.exe"));
  await statusIs(w, /explorer\.exe is in front: the Windows key works again/);
  ok(!((await opts(w)) & 0x10) && !(await w.isChecked("#wlon")), "a program not on the list: unlocked again");

  // Untick Lock for CS2: CS2 no longer locks
  await w.uncheck('[data-wgw="0"]');
  await w.evaluate(() => window.__fg("cs2.exe"));
  await statusIs(w, /Counter-Strike 2 is in front: profile 1/);
  ok(!((await opts(w)) & 0x10), "Lock unticked: CS2 leaves the Windows key alone");
  const saved = await w.evaluate(() => JSON.parse(localStorage.getItem("soulhe-kb-pretend-watch")));
  ok(saved.rules[0].win === false && saved.rules[1].win === true, "the Lock choices are kept on this PC");
  await w.check('[data-wgw="0"]');
  await statusIs(w, /Counter-Strike 2 is in front: .*Windows key locked/);

  // Your own lock: Switch by game never undoes it
  await w.evaluate(() => window.__fg("explorer.exe"));
  await statusIs(w, /explorer\.exe is in front: the Windows key works again/);
  await w.check("#wlon");
  await statusIs(w, /Windows key locked\. It does nothing/);
  await w.evaluate(() => window.__fg("cs2.exe"));
  await statusIs(w, /Counter-Strike 2 is in front/);
  await w.evaluate(() => window.__fg("explorer.exe"));
  await w.waitForFunction(() => /explorer\.exe/.test(document.querySelector("#wgnow").innerText));
  await w.waitForTimeout(300);
  ok(((await opts(w)) & 0x10) && (await w.isChecked("#wlon")) && !(await w.isVisible("#wlwhy")), "your own lock stays after the game");
  await w.uncheck("#wlon");
  await statusIs(w, /Windows key unlocked/);

  // Turning Switch by game off from the tray takes back its own lock
  await w.evaluate(() => window.__fg("valorant-win64-shipping.exe"));
  await statusIs(w, /Valorant is in front: .*Windows key locked/);
  await w.evaluate(() => window.__tray(false));
  await w.waitForFunction(() => window.__watch.at(-1) === false);
  await statusIs(w, /Switch by game is off.*the Windows key works again/);
  ok(!(await w.isChecked("#wgon")) && !((await opts(w)) & 0x10), "tray menu off: Switch by game off, its lock taken back");
  ok(await w.isChecked("#wgboot"), "off: Start with Windows is still on, so its tick stays to turn it off");
  await w.uncheck("#wgboot"); await w.waitForFunction(() => window.__boot.at(-1) === false);
  await w.evaluate(() => window.__tray(true));
  await w.waitForFunction(() => window.__watch.at(-1) === true);
  ok(await w.isChecked("#wgon"), "tray menu on: Switch by game on again");
  ok(!w.errors.length, "no page errors (Windows program stand-in) " + w.errors.join(" | "));

  // The tray's on with no keyboard yet: says why and opens the window
  const nokb = await desk.newPage();
  const nerr = [];
  nokb.on("pageerror", (e) => nerr.push(e.message));
  await nokb.goto(URL);
  await nokb.waitForFunction(() => typeof window.__tray === "function");
  await nokb.evaluate(() => window.__tray(true));
  await nokb.waitForFunction(() => window.__shown === 1);
  ok(/Connect the keyboard first/.test(await text(nokb, "#status")) && !(await nokb.evaluate(() => window.__watch.length)), "no keyboard: the tray's on opens the window and says why, starts nothing");
  ok(!nerr.length, "no page errors (no keyboard) " + nerr.join(" | "));

  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
