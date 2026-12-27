// 3.0: copies of the settings kept by itself, put back with one press and
// Undo, the question when a keyboard comes back at its defaults, "Which
// keyboards work?", the new-version line and its switch, Save a report, and
// the boxes that load only when needed. The program is a stand-in here.
// usage: node kept_ui.cjs   (app served on 127.0.0.1:$PORT)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const PORT = process.env.PORT || 8817, URL0 = `http://127.0.0.1:${PORT}/index.html`;
(async () => {
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1180, height: 860 } });
  const errors = [], asked = [];
  let no = null;   // a question to say no to
  const open = async (q, desk = null) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => { asked.push(d.message()); if (no?.test(d.message())) d.dismiss(); else d.accept(); });
    page.loaded = []; page.on("request", (r) => page.loaded.push(r.url().split("/").pop()));
    if (desk) await page.addInitScript(desk);
    await page.goto(URL0 + q);
    return page;
  };
  const text = (p, s) => p.$eval(s, (e) => e.innerText.replace(/\s+/g, " "));
  const pretend = async (p) => { await p.click("#pretend"); await p.waitForSelector("#onnow .onbox", { state: "attached" }); };
  const says = (p, re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").innerText), re.source, { timeout: 10000 });
  const count = (p) => p.evaluate(() => document.querySelectorAll("#shkept [data-kept]").length);

  let p = await open("?keptquiet=300");
  await pretend(p);
  await p.click('.tabs [data-tab="board"]');
  await p.waitForFunction(() => document.querySelectorAll("#shkept [data-kept]").length === 1, null, { timeout: 8000 });
  ok(true, "connected: a first copy is kept by itself");
  await p.click('.tabs [data-tab="keys"]'); await p.click("#presettype"); await says(p, /Typing setup/);
  await p.waitForFunction(() => document.querySelectorAll("#shkept [data-kept]").length === 2, null, { timeout: 8000 });
  await p.waitForTimeout(800);
  ok((await count(p)) === 2, "a change: one new copy, not one for every write");
  await p.click('.tabs [data-tab="board"]'); await p.click("#freset"); await says(p, /Factory reset done\. Your old settings are kept/);
  await p.waitForFunction(() => /before the factory reset/.test(document.querySelector("#shkept").innerText));
  const setup = () => p.evaluate(() => document.querySelector("#devprof").textContent);
  ok(/before the factory reset/.test(await text(p, "#shkept li")) && !/Typing/.test(await setup()), "factory reset: a copy from right before it is on top");
  await p.click("#shkept li:first-child [data-kept]"); await says(p, /Your settings are back on the keyboard/);
  ok(/Typing/.test(await setup()), "Put back: one press, and the setup is there again");
  await p.click("#shundo"); await says(p, /Restore undone/);
  ok(!/Typing/.test(await setup()), "and Undo works");
  ok(!asked.some((t) => /could not be saved/.test(t)), "all of that without a question about copies");
  // back from a trip to stock: the newest copy has a setup, the keyboard is at its defaults
  await p.click("#shkept li:first-child [data-kept]").catch(() => {});
  await p.waitForTimeout(1200);
  const gone = await p.evaluate(() => { const k = Object.keys(localStorage).filter((x) => x.startsWith("soulhe-kept-")); const typ = k.filter((x) => { const o = JSON.parse(localStorage.getItem(x)); return o.profiles[0].act[5].point === 96; }); for (const x of k) if (!typ.includes(x)) localStorage.removeItem(x); return typ.length; });
  await p.close();
  ok(gone > 0, "a copy with the Typing setup is there");
  p = await open("?keptquiet=300"); await pretend(p);
  await p.waitForSelector("#backbar:not(.hidden)", { timeout: 8000 });
  ok(/back at its defaults\. Your settings from today .* are kept\. Put them back\?/.test(await text(p, "#backtext")), "a keyboard back at its defaults: asked once, in plain words", await text(p, "#backtext"));
  await p.click("#backgo"); await says(p, /Your settings are back/);
  ok(/Typing/.test(await p.evaluate(() => document.querySelector("#devprof").textContent)), "and one press puts them back");
  await p.close();

  // ---- When a copy can't be made
  p = await open("?keptquiet=300"); await pretend(p);
  // the keyboard doesn't answer for its macros: no copy, so it asks first
  const mute = (on) => p.evaluate(async (on) => { const K = (await import("./protocol.mjs")).Keyboard.prototype; K.real = K.real || K.macros; K.macros = on ? async () => { throw new Error("The keyboard did not answer"); } : K.real; }, on);
  await p.click('.tabs [data-tab="keys"]'); await p.click("#presettype"); await says(p, /Typing setup/);
  await mute(true); no = /could not be saved/; asked.length = 0;
  await p.click('.tabs [data-tab="board"]'); await p.click("#freset");
  for (let i = 0; i < 100 && asked.length < 2; i++) await p.waitForTimeout(50);
  await p.waitForFunction(() => /newest copy could not be made\. Soul HE tries again/.test(document.querySelector("#shkept").innerText));
  ok(asked.length === 2 && /no way back/.test(asked[1]) && /Typing/.test(await setup()), "no copy before a factory reset: asked, and No changes nothing");
  await mute(false); no = null;
  // Undo reads back: a write that did not take keeps it
  const mine = () => p.evaluate(() => [...document.querySelectorAll("#shkept li")].find((l) => /before the factory reset/.test(l.textContent)).querySelector("[data-kept]").click());   // may be under Older copies
  await p.click("#freset"); await says(p, /Factory reset done\. Your old settings are kept/);
  await mine(); await says(p, /Your settings are back/);
  const lame = (on) => p.evaluate(async (on) => { const K = (await import("./protocol.mjs")).Keyboard.prototype; K.realA = K.realA || K.setActuations; K.setActuations = on ? async () => {} : K.realA; }, on);
  await lame(true); await p.click("#shundo"); await says(p, /Undo failed: not everything went back/);
  ok(await p.isVisible("#shundo"), "Undo that did not put all of it back says so and stays");
  await lame(false); await p.click("#shundo"); await says(p, /Restore undone/);
  // storage full: a restore asks first too
  await p.evaluate(() => { const S = Storage.prototype; S.real = S.setItem; S.setItem = function (k, v) { if (k.startsWith("soulhe-kept-")) throw new Error("full"); return this.real(k, v); }; });
  no = /could not be saved/; asked.length = 0; await mine(); await says(p, /Nothing was changed/);
  ok(asked.length === 1 && /Undo works until you close the program/.test(asked[0]), "no room for a copy: a restore asks first");
  no = null; await p.evaluate(() => { Storage.prototype.setItem = Storage.prototype.real; });
  await p.close();

  // ---- Which keyboards work, from the first screen
  p = await open("");
  await p.click(".heroalt [data-kbcheck]"); await p.waitForSelector("#kbcheck[open]");
  ok(/694 Hall effect keyboards|\d{3} Hall effect keyboards/.test(await text(p, "#kbcheck .res")) && !(await p.$("#kbcheck .one")), "Which keyboards work: opens without a keyboard");
  await p.fill("#kbq", "mad 68 he limited");
  ok(/^Case shut MadLions MAD68 HE Limited Soul goes on with the case shut\. It runs on a real one\./.test(await text(p, "#kbcheck .one")), "one plain answer", await text(p, "#kbcheck .one"));
  await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
  ok(!(await p.$("#kbcheck[open]")), "Escape closes it");
  await p.close();

  // ---- In the program: a new version, the report, what loads
  const desk = `(() => { let on = true; const latest = { version: "3.0.1", url: "x" }; window.calls = []; const files = {};
    window.soulDesktop = { newVersion: async (v = null) => { calls.push(["nv", v]); if (v !== null) on = v; return { on, version: "3.0.0", latest: on ? latest : null }; }, openNewVersion: async () => calls.push(["open"]),
      saveReport: async (r) => { calls.push(["report", r]); return "C:/r.txt"; }, keepBackup: async (n, t) => { calls.push(["keep", n]); files[n] = t; }, keptBackups: async () => Object.keys(files), readBackup: async (n) => files[n],
      onWoke: (f) => { window.wake = f; }, onSeen: (f) => { window.see = f; } }; })()`;
  p = await open("", desk);
  await p.waitForSelector("#newbar:not(.hidden)", { timeout: 9000 });
  ok(/Soul HE 3\.0\.1 is out\. You have 3\.0\.0\./.test(await text(p, "#newtext")), "a newer version: one quiet line");
  await p.click("#newgo"); ok((await p.evaluate(() => calls.filter((c) => c[0] === "open").length)) === 1, "its button opens the release page, nothing else");
  await p.click("#newlater"); ok(await p.isHidden("#newbar"), "Not now: gone");
  await pretend(p); await p.click('.tabs [data-tab="board"]');
  ok(/You have 3\.0\.0\. Soul HE 3\.0\.1 is out/.test(await text(p, "#newvernote")) && await p.isVisible("#newvergo"), "Settings still says so");
  await p.click("#newveron"); await p.waitForFunction(() => /never asks/.test(document.querySelector("#newvernote").textContent));
  ok(await p.evaluate(() => calls.some((c) => c[0] === "nv" && c[1] === false)), "the switch turns it off");
  await p.click("#report"); await says(p, /Report saved in C:/);
  const rep = await p.evaluate(() => calls.find((c) => c[0] === "report")[1]);
  ok(/Connected: Pretend keyboard/.test(rep.notes) && /Settings now:/.test(rep.notes) && !/[0-9A-F]{24}/.test(rep.notes.replace(/"[0-9a-f]+"/g, "")), "Save a report: the keyboard and its settings, no serial number");
  await p.waitForTimeout(3000);
  ok(!(await p.evaluate(() => calls.some((c) => c[0] === "keep"))), "a pretend keyboard leaves nothing in Documents");
  // out of sight: the live view stops, and goes on when seen again
  await p.click('.tabs [data-tab="live"]'); await p.waitForFunction(() => /Pause/.test(document.querySelector("#livebtn").textContent));
  await p.evaluate(() => see(false)); ok(/Start/.test(await text(p, "#livebtn")), "in the tray: the live view stops asking the keyboard");
  await p.evaluate(() => see(true)); ok(/Pause/.test(await text(p, "#livebtn")), "seen again: it goes on");
  await p.close();
  ok(!errors.length, "no page errors", errors.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok"); process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
