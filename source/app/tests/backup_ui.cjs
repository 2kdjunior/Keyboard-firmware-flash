// Soul HE 2.25 with the pretend keyboard: "Two jobs on one key" (tap-hold
// and toggle on the Keymap page), the whole-keyboard backup and restore with
// its preview and Undo, a profile file, "Copy profile N onto M", and files
// the keyboard can't hold.
// usage: node backup_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const PORT = process.env.PORT || 8768;

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  const tab = async (t, sub) => { await page.click(`.tabs button[data-tab="${t}"]`); if (sub) await page.click(`.subtabs [data-tab="${sub}"]`); };
  const key = (k) => page.locator("#kb .k").nth(k);
  const text = (sel) => page.$eval(sel, (e) => e.innerText);
  const statusIs = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 20000 });
  const none = () => page.click('[data-sel="none"]');
  const setRange = (sel, v) => page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event("input")); }, v);
  const CAPS = 30, LSHIFT = 44, W = 17, D = 33;

  // ---- Two jobs on one key
  await tab("keymap");
  await page.waitForSelector("#jobbox h4");
  const km = await text('[data-panel="keymap"]');
  ok(/Two jobs on one key/.test(km) && !/hmkconf/.test(await page.content()), "Keymap has Two jobs on one key; the program no longer sends anyone to hmkconf");
  ok(await page.isDisabled("#jobnew") && /Pick one key/.test(await text("#jobnew")), "the button waits for one picked key");
  await key(CAPS).click();
  await page.waitForFunction(() => /Set up Caps/.test(document.querySelector("#jobnew").innerText));
  await page.click("#jobnew");
  await page.waitForSelector("#jobtap");
  ok((await page.$eval("#jobtap", (e) => e.value)) === "55" && (await page.$eval("#jobhold", (e) => e.value)) === "123" && /200 ms/.test(await text("#jobtermv")),
    "the form starts with the key's own code on tap, Ctrl on hold, 200 ms");
  await page.selectOption("#jobtap", { value: "39" });
  await setRange("#jobterm", 250);
  await page.check("#jobother");
  await page.click("#jobsave");
  await statusIs(/Caps: tap for Esc, hold for Ctrl \(profile 1\)/);
  await page.waitForFunction(() => /Caps/.test(document.querySelector("#joblist").innerText));
  ok(/Caps\s*tap Esc, hold Ctrl \(250 ms, or another key\)/.test(await text("#joblist")), "the list shows Caps: tap Esc, hold Ctrl");
  // a toggle on the Fn layer
  await none();
  await page.click('[data-layer="1"]');
  await key(LSHIFT).click();
  await page.waitForFunction(() => /Set up Shift \(Fn\)/.test(document.querySelector("#jobnew").innerText));
  await page.click("#jobnew");
  await page.click('[data-jk="tg"]');
  await page.waitForSelector("#jobkc");
  await page.selectOption("#jobkc", { value: "123" });
  await page.click("#jobsave");
  await statusIs(/Shift \(Fn\): a tap keeps Ctrl down until the next tap/);
  await page.waitForFunction(() => /Shift/.test(document.querySelector("#joblist").innerText));
  ok(/Shift \(Fn\)\s*tap to keep Ctrl down/.test(await text("#joblist")), "a toggle on the Fn layer is listed");
  await page.click('[data-layer="0"]');
  // a movement key warns
  await none();
  await key(W).click();
  await page.click("#jobnew");
  await page.waitForSelector("#jobwarn");
  ok(/W is a movement key/.test(await text("#jobwarn")), "W A S D: the form warns that the tap would come late");
  await page.click('[data-jk="tg"]');
  ok(!(await page.$("#jobwarn")), "...not for a toggle");
  await page.click("#jobcancel");
  // a key with a full press is refused, and the full press card refuses a tap-hold key in plain words
  await none();
  await tab("socd", "extras");
  await key(D).click();
  await page.click("#fpadd");
  await statusIs(/D: full press/);
  await tab("keymap");
  await page.click("#jobnew");
  await statusIs(/D has a full press key\. A key can't have both: remove it on Game keys, Quick Stop and more first/);
  ok(!(await page.$("#jobtap")), "a key with a full press: refused, no form");
  await none();
  await tab("socd", "extras");
  await key(CAPS).click();
  await page.click("#fpadd");
  await statusIs(/Caps already has two jobs \(Keys, Two jobs on one key\)/);
  ok(true, "full press on a tap-hold key: refused, names where it is set");
  await none();
  // Change opens the form with the saved values
  await tab("keymap");
  await page.click('[data-jobedit]');
  await page.waitForSelector("#jobtap");
  ok((await page.$eval("#jobtap", (e) => e.value)) === "39" && (await page.$eval("#jobterm", (e) => e.value)) === "250" && await page.isChecked("#jobother"), "Change: the form shows what is saved");
  await page.click("#jobcancel");

  // ---- Back up the whole keyboard
  await tab("board");
  await page.waitForSelector("#shall");
  ok(/Back up and share/.test(await text("#sharebox h4")) && await page.isVisible("#shcopyp"), "Settings: Back up and share, with Copy profile");
  let dl = page.waitForEvent("download");
  await page.click("#shall");
  const kfile = path.join(os.tmpdir(), `backup-ui-${PORT}-all.json`);
  await (await dl).saveAs(kfile);
  await statusIs(/Whole keyboard \(4 profiles, lighting\) saved/);
  const all = JSON.parse(fs.readFileSync(kfile, "utf8"));
  const caps = all.profiles[0].ak.find((h) => h.startsWith("001e03"));
  ok(all.soulhe === 2 && all.kind === "keyboard" && all.profiles.length === 4 && all.light && all.light.keyColors.length === 68 * 6, "backup file: format 2, 4 profiles, lighting with key colours");
  ok(caps === "001e03277bfa000100000000", "backup file: Caps tap Esc / hold Ctrl / 250 ms / another key, as the keyboard stores it: " + caps);
  ok(all.profiles[0].ak.some((h) => h.startsWith("012c04")) && all.profiles[0].macros.length === 1024 && all.profiles[0].gamepad && all.profiles[0].tick === 30, "backup file: toggle, macros, gamepad, tick rate");
  // a profile file
  dl = page.waitForEvent("download");
  await page.click("#shsave");
  const pfile = path.join(os.tmpdir(), `backup-ui-${PORT}-p1.json`);
  await (await dl).saveAs(pfile);
  const prof = JSON.parse(fs.readFileSync(pfile, "utf8"));
  ok(prof.kind === "profile" && prof.profile === 1 && prof.ak.includes(caps), "profile file: format 2 with the tap-hold");

  // ---- Copy profile 1 onto profile 2
  await page.selectOption("#shfrom", { value: "0" });
  await page.selectOption("#shto", { value: "1" });
  await page.click("#shcopyp");
  await page.waitForSelector("#shgo", { timeout: 8000 }).catch(async () => console.log("preview: " + await text("#shpreview") + " / " + await text("#status")));
  const cp = await text("#shpreview");
  ok(/Copy profile 1 onto profile 2\?/.test(cp) && /set Caps: tap Esc, hold Ctrl/.test(cp) && /set Shift \(Fn\): tap to keep Ctrl down/.test(cp) && /Full press: D adds/.test(cp), "copy preview names the tap-hold, toggle and full press " + JSON.stringify(cp));
  await page.click("#shgo");
  await statusIs(/Profile 1 copied onto profile 2\. Press Undo/);
  await page.selectOption("#profile", { value: "1" });
  await tab("keymap");
  await page.waitForFunction(() => (document.querySelector("#joblist")?.innerText || "").includes("Caps"));
  ok(/Caps\s*tap Esc, hold Ctrl/.test(await text("#joblist")), "profile 2 now has Caps tap-hold");
  await tab("board");
  await page.click("#shundo");
  await statusIs(/Undone\. Profile 2 is back/);
  await tab("keymap");
  await page.waitForFunction(() => !(document.querySelector("#joblist")?.innerText || "").includes("Caps"));
  ok(true, "Undo: profile 2 has no tap-hold again");
  await page.selectOption("#profile", { value: "0" });

  // ---- Restore the whole keyboard
  await tab("keymap");
  await page.waitForFunction(() => (document.querySelector("#joblist")?.innerText || "").includes("Caps"));
  await page.click('#joblist [data-jobdel]');   // Caps first in the list
  await statusIs(/Caps is a normal key again/);
  await tab("light");
  await page.selectOption("#eff", { value: "0" });
  await page.click("#rgbsave");
  await tab("board");
  await page.setInputFiles("#shfile", kfile);
  await page.waitForSelector("#shgo");
  const rp = await text("#shpreview");
  ok(/Restore the file .* onto the whole keyboard\?/.test(rp) && /Profile 1/.test(rp) && /set Caps: tap Esc, hold Ctrl/.test(rp) && /Whole keyboard/.test(rp) && /Lighting effect/.test(rp), "restore preview: grouped, names the tap-hold and the lighting " + JSON.stringify(rp));
  await page.click("#shgo");
  await statusIs(/Backup restored onto the whole keyboard\. Press Undo/);
  ok((await page.$eval("#eff", (e) => e.value)) !== "0", "the lighting controls show the restored effect");
  await tab("keymap");
  await page.waitForFunction(() => (document.querySelector("#joblist")?.innerText || "").includes("Caps"));
  ok(true, "restore: Caps tap-hold is back");
  await tab("board");
  await page.click("#shundo");
  await statusIs(/Restore undone\. The keyboard is back/);
  await tab("keymap");
  await page.waitForFunction(() => !(document.querySelector("#joblist")?.innerText || "").includes("Caps"));
  ok((await page.$eval("#eff", (e) => e.value)) === "0", "Undo of the restore: tap-hold gone again, lighting off again");

  // ---- What can't go on
  await tab("board");
  const bad = path.join(os.tmpdir(), `backup-ui-${PORT}-bad.json`);
  // as a 61-key keyboard would have saved it
  const cut = (p) => ({ ...p, act: p.act.slice(0, 61), soul: p.soul.slice(0, 61), keymap: p.keymap.map((l) => l.slice(0, 61)), ak: p.ak.filter((h) => parseInt(h.slice(2, 4), 16) < 61),
    gamepad: { ...p.gamepad, buttons: p.gamepad.buttons.slice(0, 122) } });
  fs.writeFileSync(bad, JSON.stringify({ ...all, keys: 61, profiles: all.profiles.map(cut), light: { ...all.light, keyColors: all.light.keyColors.slice(0, 366) } }));
  await page.setInputFiles("#shfile", bad);
  await page.waitForSelector("#shgo", { state: "attached" }).catch(() => {});
  ok(/other keys\. Each setting goes to the same key here/.test(await text("#shpreview")), "a backup from a keyboard with other keys: each setting goes to the same key, said in plain words " + JSON.stringify((await text("#shpreview")).slice(0, 200)));
  await page.click("#shcancel");
  fs.writeFileSync(bad.replace(".json", "-1.json"), JSON.stringify({ ...all, keys: 61, caps: Array(61).fill(200), profiles: all.profiles.map(cut), light: null }));
  await page.setInputFiles("#shfile", bad.replace(".json", "-1.json"));
  await page.waitForFunction(() => /keys don't match/.test(document.querySelector("#shpreview").innerText));
  ok(!(await page.$("#shgo")), "one whose keys don't match at all: refused in plain words, nothing to press");
  const bad2 = bad.replace(".json", "-2.json");
  fs.writeFileSync(bad2, JSON.stringify({ ...all, profiles: [...all.profiles, ...all.profiles] }));
  await page.setInputFiles("#shfile", bad2);
  await page.waitForFunction(() => /has 8 profiles; .* holds 4/.test(document.querySelector("#shpreview").innerText));
  ok(!(await page.$("#shgo")), "a backup with more profiles than the keyboard: refused");
  const bad3 = bad.replace(".json", "-3.json");
  fs.writeFileSync(bad3, JSON.stringify({ ...prof, soulhe: 9 }));
  await page.setInputFiles("#shfile", bad3);
  await page.waitForFunction(() => /newer Soul HE/.test(document.querySelector("#shpreview").innerText));
  ok(true, "a file from a newer program: refused");
  // an older file (format 1) still loads, and says what it leaves alone
  const { ak, macros, gamepad, tick, echo, floor, learn, tour, kind, ...v1 } = prof;
  const bad4 = bad.replace(".json", "-4.json");
  fs.writeFileSync(bad4, JSON.stringify({ ...v1, soulhe: 1, act: prof.act.map((a) => ({ ...a, point: 60 })) }));
  await page.setInputFiles("#shfile", bad4);
  await page.waitForSelector("#shgo");
  ok(/An older file: tap-hold, toggle, macros and lighting on the keyboard stay as they are/.test(await text("#shpreview")) && /Actuation on 68 keys/.test(await text("#shpreview")), "a format 1 file: preview, with what it leaves alone");
  await page.click("#shcancel");

  ok(!errors.length, "no page errors " + errors.join(" | "));
  if (process.env.SHOT) {
    await tab("keymap"); await key(CAPS).click(); await page.click("#jobnew");
    await page.screenshot({ path: path.join(process.env.SHOT, "keyjobs.png"), fullPage: true });
    await tab("board"); await page.screenshot({ path: path.join(process.env.SHOT, "backup.png"), fullPage: true });
  }
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exitCode = fails ? 1 : 0;
})();
