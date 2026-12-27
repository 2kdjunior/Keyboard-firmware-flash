// Two keyboards on one PC (app/kbid.mjs): every Soul keyboard is 1209:0001 on
// USB, so the program tells them apart by the chip ID (GET_SERIAL). With the
// Windows program's stand-in and pretend USB keyboards:
//  - keyboard A (Soul 68 HE) plugged in: the MadLions settings and Switch by
//    game rules saved before keyboards had ids are offered to it (the rules
//    after asking); settings changed, a Key Print recording, Auto optimise;
//  - A unplugged, keyboard B (another Soul 68 HE, its own chip) plugged in:
//    said plainly, B's own settings shown, not one setting written to B, no
//    undo / Key Print result / MadLions settings / game rule of A's reaches B;
//  - back to A: A's settings and rules are back, the rules switch A again;
//  - both plugged in: the page shows one, and switches on request;
//  - keyboard C on firmware without GET_SERIAL: told apart by model only;
//  - a profile file saved on a keyboard whose keys are in another order goes
//    key for key; an old one that doesn't name its keys says to check.
// usage: PORT=8768 node kb_identity_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");

const mock = () => {
  const hidL = { connect: [], disconnect: [] };
  const hid = [];
  window.__writes = {}; window.__cmds = {};
  // commands that change something on the keyboard
  const isWrite = (q) => [3, 4, 11, 129, 131, 133, 0xe1, 0xc2, 0xc3, 0xc6, 0xc8, 0xc9, 0xcc, 0xd0, 0xd1, 0xb0, 0xb1].includes(q[0])
    || (q[0] === 0xd5 && q[1] === 1) || (q[0] === 0xd2 && q[2] === 1) || (q[0] === 0xd4 && q[2] === 1) || (q[0] === 0xc7 && q[1] === 1)
    || (q[0] === 0xb2 && q[2] === 1) || (q[0] === 0xd6 && q[1] === 1);
  class Hid {
    constructor(name, fk) {
      Object.assign(this, { vendorId: 0x1209, productId: 0x0001, productName: "Soul 68 HE", opened: false, ls: [], fk, name });
      this.collections = [{ usagePage: 0xffab, usage: 1 }];
      window.__writes[name] = []; window.__cmds[name] = 0;
    }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    async sendReport(id, data) {
      if (!this.opened || !hid.includes(this)) throw new Error("not open");
      const q = new Uint8Array(data);
      window.__cmds[this.name]++;
      if (isWrite(q)) window.__writes[this.name].push(q[0]);
      const r = await this.fk(q);
      const dv = new DataView(Uint8Array.from(r).buffer);
      setTimeout(() => this.ls.forEach((f) => f({ data: dv, reportId: 0 })), 1);
    }
  }
  const boards = {};
  window.__plug = async (name, opts) => {
    if (!boards[name]) { const { fakeKeyboard } = await import("/fake.mjs"); boards[name] = new Hid(name, fakeKeyboard(opts)); }
    const d = boards[name];
    d.opened = false; d.ls = [];   // a fresh USB device after a replug
    hid.push(d); hidL.connect.forEach((f) => f({ device: d }));
  };
  window.__unplug = (name) => { const d = boards[name]; hid.splice(hid.indexOf(d), 1); d.opened = false; hidL.disconnect.forEach((f) => f({ device: d })); };
  // keyboards already plugged in when the page opens (test-preplug: [[name, serial], ...])
  const ready = (async () => { for (const [n, sr] of JSON.parse(localStorage.getItem("test-preplug") || "[]")) await window.__plug(n, { serial: sr }); })();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [...hid], addEventListener: (t, f) => hidL[t] && hidL[t].push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.__watch = [];
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "C:\\x", installRecoveryDriver: async () => ({ ok: true, code: 0 }),
    saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
    watchGames: async (on) => { window.__watch.push(on); return { ok: true, current: null }; },
    onForeground: (cb) => { window.__fg = cb; },
  };
};

(async () => {
  let fails = 0;
  const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1300, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("dialog", (d) => d.accept());
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html?boxes");
  const text = (sel) => p.$eval(sel, (e) => e.innerText.replace(/\s+/g, " "));
  // "Everything that is on" is a closed fold on Home: read it open or closed
  const onNow = () => p.$eval("#onnow", (e) => e.textContent.replace(/\s+/g, " "));
  const tab = (t) => p.click(`.tabs button[data-tab="${t}"]`);
  const statusIs = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source, { timeout: 20000 });
  const writes = (n) => p.evaluate((x) => window.__writes[x].slice(), n);
  const A = "A", B = "B", SA = "3A002100124B5735312E3031", SB = "3A0021001A4B5735312E3999";

  // Saved before keyboards had ids: MadLions settings read from a MAD68 HE
  // Limited, and game rules (CS2 -> profile 2, on)
  await p.evaluate(async () => {
    const { fakeStock } = await import("/fake_stock.mjs");
    const { readStock } = await import("/stock.mjs");
    const fs = fakeStock();
    const raw = await readStock(async (q) => fs(q));
    localStorage.setItem("soulhe-madlions-settings", JSON.stringify({ pid: 0x105c, name: "MADLIONS MAD68 HE Limited", at: "2026-11-01T10:00:00.000Z", raw, applied: false }));
    localStorage.setItem("soulhe-watch-v1", JSON.stringify({ on: true, rules: [{ exe: "cs2.exe", profile: 1, tm: "on" }], other: -1 }));
  });

  // ---- Keyboard A
  await p.evaluate((s) => window.__plug("A", { serial: s }), SA);
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 15000 });
  ok((await p.textContent("#devname")) === "Soul 68 HE", "A plugged in: it connects by itself and shows its name");
  ok(await p.isHidden("#kbswap"), "first keyboard ever: no 'different keyboard' note");
  ok((await p.getAttribute("#devname", "title")) === `Chip ID ${SA}`, "its chip ID is known (GET_SERIAL)");
  const reg = await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-keyboards-v1")));
  ok(reg.last === `soul68-${SA}` && reg.boards[`soul68-${SA}`]?.name === "Soul 68 HE", "the PC remembers A by its chip ID");
  await p.waitForSelector("#importbox:not(.hidden)");
  ok(/Bring them across/.test(await p.textContent("#importgo")), "the MadLions settings from before are offered to A (a MAD68 HE)");
  ok((await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-madlions-settings")).kb)) === `soul68-${SA}`, "...and are A's from now on");
  await p.click("#importlater");

  await tab("socd"); await p.click('.subtabs button[data-tab="bygame"]');
  await p.waitForSelector("#wglegacy");
  ok(/before the program told keyboards apart \(they were on\)/.test(await text("#wglegacy")) && /Counter-Strike 2 → profile 2/.test(await text("#wglegacy")),
    "the old game rules are shown and asked about, not used");
  ok(!(await p.evaluate(() => window.__watch.includes(true))), "the old rules switch nothing before A takes them");
  await p.click("#wguse");
  await p.waitForFunction(() => window.__watch.at(-1) === true);
  ok(await p.isChecked("#wgon"), "A takes them: Switch by game is on for A");
  ok(!(await p.evaluate(() => localStorage.getItem("soulhe-watch-v1"))) && (await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).on, `soulhe-kb-soul68-${SA}-watch`)),
    "the rules now live under A's chip ID");
  await p.evaluate(() => window.__fg("cs2.exe"));
  await statusIs(/Counter-Strike 2 is in front: profile 2/);
  ok((await p.$eval("#profile", (e) => e.value)) === "1", "CS2 in front: A goes to profile 2");
  await p.selectOption("#wgother", "0");
  await p.evaluate(() => window.__fg("explorer.exe"));
  await statusIs(/explorer\.exe is in front: profile 1/);
  ok((await p.$eval("#profile", (e) => e.value)) === "0", "anything else in front: A back to profile 1");

  // A: a Key Print recording and Auto optimise, a quick setup
  await tab("print");
  await p.click("#kpstart");
  await p.waitForTimeout(12000);
  await p.click("#kpstop");
  await p.waitForSelector("#kptable table", { state: "attached" });
  await p.click("#autoopt");
  await p.waitForFunction(() => /Done:/.test(document.querySelector("#autoresult").innerText));
  ok(await p.isVisible("#autoundo"), "A: Auto optimise done, Undo offered");
  await tab("keys");
  await p.click("#presetmove");
  await statusIs(/Movement keys set/);
  const aNow = await onNow();
  ok(/Ultra Click\s*\d+ of 68/.test(aNow) && !/Ultra Click\s*0 of 68/.test(aNow), "A now has Ultra Click on its movement keys");

  // ---- A unplugged
  await p.evaluate(() => window.__unplug("A"));
  await statusIs(/Soul 68 HE was unplugged/);
  ok(await p.isHidden("#settings") && /was unplugged/.test(await p.textContent("#devfw")), "A unplugged: the page says so and shows no settings");

  // ---- Keyboard B
  await p.evaluate((s) => window.__plug("B", { serial: s }), SB);
  await p.waitForFunction(() => document.body.classList.contains("connected") && !document.querySelector("#kbswap").classList.contains("hidden"), null, { timeout: 15000 });
  const swap = await text("#kbswap");
  ok(/A different keyboard from last time: Soul 68 HE \(chip …3999\)/.test(swap) && /Nothing from the other Soul 68 HE was put on it/.test(swap), "B plugged in: said plainly: " + swap);
  await p.waitForTimeout(800);
  const bNow = await onNow();
  ok(/Ultra Click\s*0 of 68/.test(bNow) && /Dead zones\s*none set/.test(bNow), "B shows its own settings (no Ultra Click, no dead zones)");
  ok(await p.isHidden("#importbox"), "A's MadLions settings are not offered to B");
  ok(await p.isHidden("#autoundo") && await p.isHidden("#presetundorow"), "A's Undo buttons are gone");
  await tab("print");
  ok(/Record first/.test(await p.textContent("#kptable")) && (await p.textContent("#kpkeys")) === "0" && await p.isHidden("#kpapplyrow"), "A's Key Print results are not shown for B");
  // even a press on A's hidden Undo buttons does nothing to B
  await p.evaluate(() => { document.querySelector("#autoundo").click(); document.querySelector("#presetundo").click(); document.querySelector("#importundo").click(); });
  await tab("socd"); await p.click('.subtabs button[data-tab="bygame"]');
  ok(!(await p.isChecked("#wgon")) && !(await p.$("#wglegacy")), "B: Switch by game is off (A's rules are A's), no old rules to ask about");
  ok((await p.evaluate(() => window.__watch.at(-1))) === false, "the game watcher stopped: B has no rules on");
  await p.evaluate(() => window.__fg && window.__fg("cs2.exe"));
  await p.waitForTimeout(500);
  ok((await p.$eval("#profile", (e) => e.value)) === "0", "CS2 in front: B stays on its profile");
  await p.waitForTimeout(500);
  const wB = await writes(B);
  ok(wB.length === 0, "not one setting was written to B: " + JSON.stringify(wB));

  // ---- back to A
  await p.evaluate(() => window.__unplug("B"));
  await statusIs(/was unplugged/);
  const aWrites = (await writes(A)).length;
  await p.evaluate((s) => window.__plug("A", { serial: s }), SA);
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 15000 });
  await p.waitForTimeout(800);
  ok(/A different keyboard from last time/.test(await text("#kbswap")), "A again: the note says it changed again");
  // CS2 was left in front while B was plugged in: A's own rule takes A there now
  await statusIs(/Counter-Strike 2 is in front: profile 2/);
  ok((await p.$eval("#profile", (e) => e.value)) === "1" && (await p.isChecked("#wgon")) && (await p.evaluate(() => window.__watch.at(-1))) === true,
    "A's game rules are back on, and switch A (CS2 in front: profile 2)");
  await p.evaluate(() => window.__fg("explorer.exe"));
  await statusIs(/explorer\.exe is in front: profile 1/);
  await p.waitForTimeout(500);
  ok(/Ultra Click\s*\d+ of 68/.test(await onNow()) && !/Ultra Click\s*0 of 68/.test(await onNow()), "A's own settings are back (profile 1)");
  ok((await writes(A)).slice(aWrites).every((c) => c === 0xb0 || c === 0xd5), "back on A: only A's own game rule wrote to it");

  // ---- both plugged in
  await p.evaluate((s) => window.__plug("B", { serial: s }), SB);
  await tab("board"); await p.click('.subtabs button[data-tab="home"]');
  await p.waitForFunction(() => [...document.querySelectorAll("#devs button")].some((x) => x.textContent === "Show the other Soul keyboard"), null, { timeout: 10000 });
  ok(/Two Soul keyboards are plugged in: the pages show Soul 68 HE/.test(await text("#devs")) && (await p.getAttribute("#devname", "title")) === `Chip ID ${SA}`,
    "B plugged in as well: the page stays on A and says there are two");
  const bBefore = (await writes(B)).length;
  await p.click("#devs >> text=Show the other Soul keyboard");
  await p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, SB, { timeout: 10000 });
  ok(true, "Show the other Soul keyboard: B is shown");
  await p.waitForTimeout(800);
  ok((await writes(B)).length === bBefore, "switching to B wrote nothing to it");
  await p.evaluate(() => { window.__unplug("A"); window.__unplug("B"); });

  // ---- C: firmware without GET_SERIAL
  // the page lets go of the last one first (2.5 s, more on a busy computer)
  await p.waitForFunction(() => !document.body.classList.contains("connected"), null, { timeout: 15000 });
  await p.evaluate(() => window.__plug("C", { serial: null }));
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 15000 });
  const reg2 = await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-keyboards-v1")));
  ok(/^soul68-fp[0-9a-f]{8}$/.test(reg2.last) && reg2.boards[reg2.last].via === "model", "C (no chip ID): told apart by model only: " + reg2.last);
  ok(/does not tell its chip ID/.test(await p.getAttribute("#devname", "title")), "...and the page says so");

  // ---- profile files carry the key order
  await tab("board");
  const file = `/tmp/kb-identity-profile-${process.env.PORT || 8768}.json`;
  const dl = p.waitForEvent("download");
  await p.click("#shsave");
  await (await dl).saveAs(file);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  ok(/^[0-9a-f]{8}$/.test(json.layout) && json.board === "Soul 68 HE", "a saved profile says which keyboard and key order it is from");
  // 3.0: a file that names its keys goes onto the same keys here; an old one that doesn't is read off its own keymap, and says so
  await p.evaluate(() => { document.querySelector("#shpreview").innerHTML = ""; });
  fs.writeFileSync(file, JSON.stringify({ ...json, board: "Attack Shark X68 HE", layout: "00000000", caps: undefined }));
  await p.setInputFiles("#shfile", file);
  await p.waitForFunction(() => /check the list/.test(document.querySelector("#shpreview").innerText));
  ok(/doesn't name its keys, so check the list/.test(await text("#shpreview")), "an old profile file from an unknown key order: read off its keymap, and it says to check");
  await p.evaluate(() => { document.querySelector("#shpreview").innerHTML = ""; });
  const file3 = file.replace(".json", "-3.json");
  fs.writeFileSync(file3, JSON.stringify({ ...json, board: "Attack Shark X68 HE", layout: "00000000", caps: [...json.caps.slice(1), json.caps[0]] }));
  await p.setInputFiles("#shfile", file3);
  await p.waitForSelector("#shgo");
  ok(/Saved on Attack Shark X68 HE, which has other keys\. Each setting goes to the same key here/.test(await text("#shpreview")), "one that names its keys: each setting goes to the same key");
  await p.evaluate(() => { document.querySelector("#shpreview").innerHTML = ""; });
  const file2 = file.replace(".json", "-2.json");
  fs.writeFileSync(file2, JSON.stringify({ ...json, board: "My other Soul 68 HE" }));
  await p.setInputFiles("#shfile", file2);
  await p.waitForSelector("#shpreview .f8-box");
  ok(/Saved on My other Soul 68 HE\. Same key order/.test(await text("#shpreview")), "same key order from another keyboard: allowed, and it says where it is from");

  // ---- the program opens with A and B plugged in: B was used last
  await p.evaluate(() => window.__unplug("C"));
  await p.evaluate((s) => window.__plug("B", { serial: s }), SB);
  await p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, SB, { timeout: 15000 });
  await p.evaluate(([a, b]) => localStorage.setItem("test-preplug", JSON.stringify([["A", a], ["B", b]])), [SA, SB]);
  await p.reload();
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 15000 });
  ok((await p.getAttribute("#devname", "title")) === `Chip ID ${SB}` && await p.isHidden("#kbswap"), "opened with two plugged in: the one used last (B) is shown");

  ok(!errs.length, "no page errors " + errs.join(" | "));
  await b.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
