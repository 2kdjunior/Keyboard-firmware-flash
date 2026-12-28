// A newer Soul on a keyboard that already runs Soul, in one press and never
// through the stock firmware, with pretend devices whose chip is modelled
// (what was written where):
//  A. MAD Light 60 HE on Soul AT32 1.12.0 (MadLions' updater): the bar at the
//     top -> Update now -> the new program is on, nothing else was written.
//  B. the same, but the write stops half way: the update-mode card puts Soul
//     on again with no stock firmware saved, also after the program restarts.
//  C. the same, but Soul does not start the first time.
//  D. a RongYuan keyboard on Soul AT32 1.11.0 (its updater wipes the program).
//  E. Soul AT32 behind the chip's recovery mode: program part only.
//  F. MAD68 HE Limited on 2.10, and an auto-build board on 2.09 (its board
//     block goes into the new file, no stock file needed).
//  I. an update of a recovery-mode keyboard that 3.1.1 began and did not finish.
//  J. an auto-build board whose update 2.28 began and did not finish.
//  K. every Soul AT32 since 1.10, as it was released.
//  H. the settings can't be kept first: asked, No writes nothing, Yes goes on.
//  L. the two Soul AT32 files (devices.mjs `setup`): the setup file with its keys
//     set up: the bar offers the full Soul of the same version; also cut off.
//  M. an older Soul with no keys set up gets the setup file.
//  N. the key finder again, cut off while the setup file goes on.
//  O. Witmod W669 (its updater wipes Soul's pages too): the keys and settings
//     are read first and go back on with the new Soul; also cut off.
//  G. nothing to update, a build the program doesn't know, two keyboards.
// usage: node soul_update_ui.cjs STOCK_66_KEYS.bin   (a pretend stock file from
//   make_fake_stock.py; app served on 127.0.0.1:$PORT by app/run.py)
//   ONLY=A,D runs those parts; SHOTS=DIR saves pictures
// AT32V and SOULV in a pattern: the versions in the program now
const fsV = require("fs"), dirV = require("path").join(__dirname, "../firmware"), found = (d, re) => fsV.readdirSync(d).map((n) => re.exec(n)).find(Boolean)[1].replace(/\./g, "\\.");
const AT32V = found(dirV + "/soul-at32", /^Soul-AT32-v([\d.]+)\.bin$/), SOULV = found(dirV, /^Soul68HE-v([\d.]+)\.bin$/);
const V = (re) => new RegExp(re.source.replaceAll("AT32V", AT32V).replaceAll("SOULV", SOULV), re.flags);
const { chromium } = require("playwright");
const S = require("./at32_setup.cjs");
const fs = require("node:fs"), path = require("node:path");
const { execFileSync } = require("node:child_process");
const only = process.env.ONLY?.split(",");
const FW = path.join(__dirname, "../firmware");
// An older released file, out of this repository's history
const old = (commit, name) => execFileSync("git", ["-C", __dirname, "show", `${commit}:source/app/firmware/soul-at32/${name}`], { maxBuffer: 1 << 24 });

const mock = ({ kind, oldB64, fail = "", fw = "", blockB64 = "", two = false, unknown = false, noSetup = false, noKeys = false, soulWas = "", usbName = kind === "v1" ? (blockB64 ? "Soul V1 HE" : "Soul 68 HE") : "Soul AT32 HE" }) => {
  const L = { connect: [], disconnect: [] }, U = { connect: [], disconnect: [] }, hid = [], usb = [];
  const unb = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const log = window.__log = [], later = (ms, f) => setTimeout(f, ms);
  window.__asks = [];
  class Dev {
    constructor(vid, pid, name, cols, h) { Object.assign(this, { vendorId: vid, productId: pid, productName: name, opened: false, ls: [], h }); this.collections = cols.map(([usagePage, usage]) => ({ usagePage, usage })); }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); } removeEventListener() {}
    reply(b) { const data = new DataView(Uint8Array.from(b).buffer); later(1, () => this.ls.forEach((f) => f({ data, reportId: 0 }))); }
    async sendReport(id, d) { if (!this.opened || !hid.includes(this)) throw new Error("not open"); await this.h.report?.(this, new Uint8Array(d)); }
    async sendFeatureReport(id, d) { await this.h.feature?.(this, new Uint8Array(d)); }
    async receiveFeatureReport() { return new DataView(Uint8Array.from((await this.h.getFeature?.(this)) || new Uint8Array(64)).buffer); }
  }
  const add = (d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); };
  const drop = (d) => { if (hid.includes(d)) { hid.splice(hid.indexOf(d), 1); L.disconnect.forEach((f) => f({ device: d })); } };

  // The chip. Soul's own pages (after the program) and everything before the
  // program hold a pattern: an update must leave all of it as it was.
  const at = { ml2: 0x10000, ry: 0x5000, rec: 0, v1: 0x20000, w669: 0x4000 }[kind], end = { ml2: 0x2f800, ry: 0x28000, rec: 86 * 1024, v1: 0x40000, w669: 0x36000 }[kind];
  const chip = window.__chip = new Uint8Array(kind === "v1" ? 0x80000 : 256 * 1024);
  for (let i = 0; i < chip.length; i++) chip[i] = (i * 7 + 3) & 255;
  chip.fill(0xff, at, end);
  if (oldB64) chip.set(unb(oldB64), at);
  if (kind === "w669") chip.set(new TextEncoder().encode("WIT-INF"), 0x21800);
  if ((kind === "rec" || kind === "w669") && !noSetup) chip.set(new TextEncoder().encode("SOULAT32"), end);
  if (unknown) chip[at + 0x1e8] ^= 1;
  const before = window.__before = chip.slice();
  window.__outside = () => chip.every((v, i) => (i >= at && i < end) || v === before[i]);
  window.__holds = async (file) => { const b = new Uint8Array(await (await fetch("/firmware/" + file)).arrayBuffer()); return b.every((v, i) => chip[at + i] === v); };

  const vendor = { ml2: 1, ry: 2, w669: 0x69 }[kind] || 0;
  async function soul() {
    const { fakeKeyboard } = await import("/fake.mjs");
    log.push("soul");
    let answer;
    if (kind === "v1") {
      const now = window.__v1fw ?? fw;
      const fk = fakeKeyboard({ fw: now, ...(blockB64 ? { block: unb(blockB64) } : {}) });
      answer = fk;
    } else {
      const { decodeBlock } = await import("/at32block.mjs");
      const m = await import("/tests/at32_lights_mock.mjs");
      const pk = m.pretendKeyboard({ board: "ml60" }), blk = decodeBlock(m.ml60Wiring()), trns = new Array(blk.numKeys).fill(1);
      // soulWas: the Soul its older build is made from, with the bytes that one leaves in its answers (oldsoul.mjs)
      const make = soulWas && !tries ? (o) => window.oldSoul(soulWas, { ...o, left: new Array(64).fill(5) }) : fakeKeyboard;
      if (soulWas) window.oldSoul = (await import("/tests/oldsoul.mjs")).oldSoul;
      const fk = make({ at32: { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]],
        extra: async (q) => { const r = await pk.tx(q); if (q[0] === 0xd8) { r[21] = vendor; if (noKeys) r[2] = 0; } return r; } },
        part: () => (kind === "ry" ? "" : window.__part(chip, at, kind === "rec" ? "at32" : kind)) });
      answer = async (q) => {
        if (q[0] === 0xe4) { const a = ((q[1] | (q[2] << 8) | (q[3] << 16) | (q[4] << 24)) >>> 0) - 0x08000000, r = new Uint8Array(64); r[0] = 0xe4; r.set(chip.subarray(a, a + q[5]), 1); return r; }
        return q[0] === 0xde || q[0] === 0xca ? pk.tx(q) : fk(q);
      };
    }
    const d = new Dev(0x1209, 1, usbName, [[0xffab, 1]], { report: async (dd, q) => {
      if (q[0] === 0xd7 && kind === "w669") { log.push("leave:" + q[1]); chip.fill(0xff, 0x10000, 0x10800); later(50, () => { drop(d); later(300, witmod); }); return; }
      if (q[0] === 0xd7) { log.push("leave:" + q[1]); later(50, () => { drop(d); later(300, () => add(updater())); }); return; }
      if (q[0] === 2) { log.push("bootloader"); later(50, () => { drop(d); later(300, () => (kind === "rec" ? recovery() : add(updater()))); }); return; }
      dd.reply(await answer(q));
    } });
    add(d);
    return d;
  }
  async function recovery() {
    const { fakeDfuDevice } = await import("/fake_dfu.mjs");
    const dev = fakeDfuDevice({ flash: chip, xfer: 2048, onLeave: (me) => { chip.set(me.mem); later(200, () => { usb.splice(usb.indexOf(dev), 1); U.disconnect.forEach((f) => f({ device: dev })); soul(); }); } });
    if (fail === "write" && !sessionStorage.getItem("dfu")) {   // the first time it goes away half way
      sessionStorage.setItem("dfu", "1");
      const out = dev.controlTransferOut.bind(dev); let n = 0;
      dev.controlTransferOut = async (...a) => { if (++n > 60) throw new Error("The device was disconnected."); return out(...a); };
    }
    usb.push(dev); U.connect.forEach((f) => f({ device: dev }));
  }
  // Witmod's update mode: its first packet erases everything but its own parts
  async function witmod() {
    const { fakeW669 } = await import("/fake_w669.mjs");
    const W = window.__witmod = fakeW669({ plug: add, unplug: drop, onApp: async (what, mem) => { chip.set(mem.subarray(at), at); await soul(); return null; } });
    W.mem.set(chip.subarray(at), at);
    log.push("updater");
    const dev = W.plugUpdate();
    if (fail === "write" && !sessionStorage.getItem("witmod")) {
      sessionStorage.setItem("witmod", "1");
      const go = dev.sendReport.bind(dev); let n = 0;
      dev.sendReport = async (...a) => (++n > 300 ? undefined : go(...a));   // stops answering
    }
  }
  let tries = +(sessionStorage.getItem("tries") || 0);
  const updater = () => {
    sessionStorage.setItem("tries", ++tries);
    let bad = tries === 1 ? fail : "";
    log.push("updater");
    if (kind === "ry") {
      chip.fill(0xff, at, end);
      let got = 0, count = 0;
      return new Dev(0x3151, 0x502a, "RongYuan updater", [[0xff01, 1]], { feature: async (d, f) => {
        if (f[0] === 0xba && f[1] === 0xc0) { count = f[2] | (f[3] << 8); got = 0; return; }
        if (f[0] === 0xba && f[1] === 0xc2) { if (got === count) later(300, () => { drop(d); soul(); }); return; }
        chip.set(f, at + got++ * 64);
      }, getFeature: async () => [0xab, 0xc2, 0, 0, 0x55] });
    }
    const v1 = kind === "v1", base = 0x08000000;
    let pages = 0, n = 0;
    return new Dev(0x373b, v1 ? (blockB64 ? 0x2023 : 0x2027) : 0x2085, "MadLions updater", [[0xff, 1]], { report: async (d, p) => {
      if (bad === "write" && p[1] === 3 && ++n > 400) return;   // stops answering
      if (p[1] === 1 && n > 400) bad = "";   // a new try
      if (p[1] === 2) { pages = p[5] | (p[4] << 8); chip.fill(0xff, at, at + pages * (v1 ? 0x20000 : 2048)); }
      if (p[1] === 3) chip.set(p.subarray(9, 9 + p[7]), ((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) - base);
      const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
      d.reply(r);
      if (p[1] === 0x96) later(200, () => { drop(d); if (bad === "start") later(500, () => add(updater())); else { window.__v1fw = "newest"; soul(); } });
    } });
  };
  const ready = (async () => {
    if (sessionStorage.getItem("inUpdater")) { if (kind === "rec") await recovery(); else if (kind === "w669") await witmod(); else add(updater()); } else { await soul(); if (two) await soul(); }
    log.length = 0;
  })();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [], addEventListener: (t, f) => L[t]?.push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [...usb], requestDevice: async () => usb[0], addEventListener: (t, f) => U[t]?.push(f) } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "C:\\x", saveInfo: async (n, t) => { (window.__info ||= []).push(t); return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = (t) => { window.__asks.push(String(t)); return !window.__no; };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch(), SHOTS = process.env.SHOTS;
  const open = async (o) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") p.errs.push(m.text()); });
    await S.serve(p);
    await p.addInitScript(S.mock);
    await p.addInitScript(mock, o);
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
    return p;
  };
  // The card is under Settings, Firmware once a keyboard is connected
  const fw = async (p) => { if (await p.isVisible('.tabs [data-tab="board"]')) { await p.click('.tabs [data-tab="board"]'); await p.click('.subtabs [data-tab="home"]'); } };
  const text = async (p, s) => (await p.textContent(s)).replace(/\s+/g, " ").trim();
  const said = (p, re, timeout = 60000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source, { timeout })
    .catch(async (e) => { throw new Error(`waited for ${re}, status: ${await text(p, "#status")}; log ${await p.evaluate(() => window.__log.join())}; ${e.message.split("\n")[0]}`); });
  const shown = (p) => p.waitForSelector("#updbar:not(.hidden)", { timeout: 20000 });
  const log = (p) => p.evaluate(() => window.__log.join());
  const asks = (p) => p.evaluate(() => window.__asks.length);
  const clean = async (p, what) => { ok(p.errs.length === 0, `${what}: no page errors ${JSON.stringify(p.errs)}`); await p.close(); };
  const parts = {};
  const b64 = (x) => x.toString("base64");
  const ml112 = b64(old("698a382", "Soul-AT32-ML2-v1.12.0.bin"));
  const ML2 = "soul-at32/Soul-AT32-ML2-v1.20.0.bin";

  parts.A = async () => {
    const p = await open({ kind: "ml2", oldB64: ml112 });
    await shown(p);
    const bar = await text(p, "#updtext");
    ok(V(/AT32V \(it has 1\.12\.0\)/).test(bar), "bar: " + bar);
    const first = await p.$eval("#devs .dev button", (x) => [x.textContent, x.className]);
    ok(first[0] === "Update to Soul AT32 1.20.0" && first[1] === "primary", "the card's first button: " + first);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/update-bar.png` });
    await p.click('.tabs [data-tab="keys"]');
    ok(await p.isVisible("#updbar"), "the bar is there on the other pages too");
    await p.click("#updgo");
    await p.waitForSelector("#flashbox:not(.hidden)");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/updating.png` });
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys and settings stayed on it\./));
    ok((await log(p)) === "leave:0,updater,soul", "Soul -> updater -> Soul, settings kept (LEAVE 0): " + await log(p));
    ok(await p.evaluate((f) => window.__holds(f), ML2) && await p.evaluate(() => window.__outside()), "the new program is on, byte for byte; nothing outside it was touched");
    ok((await asks(p)) === 0, "one press, no questions");
    ok(await p.isHidden("#updbar"), "the bar is gone");
    await p.waitForFunction((re) => new RegExp(re).test(document.querySelector("#devs").textContent), V(/Reinstall Soul AT32 AT32V/).source);
    ok(/newest one this program has/.test(await text(p, "#devs .dev .st")), "card: it has the newest one");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/updated.png` });
    await fw(p); await p.click("#devs >> text=Reinstall Soul AT32 1.20.0");
    await p.waitForFunction(() => window.__log.filter((x) => x === "soul").length === 2, null, { timeout: 60000 });
    await said(p, V(/Done: Soul AT32 AT32V/));
    ok((await asks(p)) === 1, "Reinstall works too, and asks once");
    await clean(p, "MadLions");
  };
  parts.B = async () => {
    const p = await open({ kind: "ml2", oldB64: ml112, fail: "write" });
    await shown(p);
    await p.click("#updgo");
    await said(p, /Stopped|stopped|answer|update mode/);
    await fw(p); await p.waitForSelector("#devs .dev >> text=Install Soul AT32 1.20.0", { timeout: 20000 });
    ok(true, "stopped half way: " + await text(p, "#status"));
    ok(!(await p.evaluate(() => Object.keys(localStorage).some((k) => /cf-stock/.test(k)))), "no stock firmware saved on this PC");
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/stopped.png` });
    // the program closed and opened again, the keyboard still in update mode
    await p.evaluate(() => sessionStorage.setItem("inUpdater", "1"));
    await p.reload();
    await fw(p); await p.waitForSelector("#devs .dev >> text=Install Soul AT32 1.20.0", { timeout: 20000 });
    ok(/no stock firmware needed/.test(await text(p, "#devs .dev .st")), "after a restart: " + await text(p, "#devs .dev .st"));
    await fw(p); await p.click("#devs .dev >> text=Install Soul AT32 1.20.0");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard/));
    ok(await p.evaluate((f) => window.__holds(f), ML2), "Soul 1.20.0 is on");
    ok(await p.evaluate(() => ["kpstart", "recal", "lpshow", "qssave"].every((i) => !document.getElementById(i).disabled)), "the settings buttons work straight away");
    await clean(p, "stopped half way");
  };
  parts.C = async () => {
    const p = await open({ kind: "ml2", oldB64: ml112, fail: "start" });
    await shown(p);
    await p.click("#updgo");
    await said(p, V(/came back in MadLions' update mode.*Install Soul AT32 AT32V/));
    await fw(p); await p.click("#devs .dev >> text=Install Soul AT32 1.20.0");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard/));
    ok(true, "Soul did not start at first: said so, and the card put it on again");
    await clean(p, "did not start");
  };
  parts.D = async () => {
    const p = await open({ kind: "ry", oldB64: b64(old("f679f7c", "Soul-AT32-RY-v1.11.0.bin")) });
    await shown(p);
    ok(V(/AT32V \(it has 1\.11\.0\)/).test(await text(p, "#updtext")), "RongYuan bar: " + await text(p, "#updtext"));
    await p.click("#updgo");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys/));
    ok(await p.evaluate((f) => window.__holds(f), "soul-at32/Soul-AT32-RY-v1.20.0.bin") && await p.evaluate(() => window.__outside()), "RongYuan: new program on, nothing outside it touched");
    ok((await asks(p)) === 0, "RongYuan: no questions");
    ok((await p.evaluate(() => localStorage.getItem("soulhe-cf-soul-modes"))) === "[]", "RongYuan: the shared update mode is not remembered after it worked");
    await clean(p, "RongYuan");
  };
  parts.E = async () => {
    let p = await open({ kind: "rec", oldB64: b64(old("f679f7c", "Soul-AT32-v1.11.0.bin")) });
    await shown(p);
    ok(V(/AT32V \(it has 1\.11\.0\)/).test(await text(p, "#updtext")), "recovery-mode build bar: " + await text(p, "#updtext"));
    await p.click("#updgo");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys/));
    ok((await log(p)) === "bootloader,soul", "Soul -> recovery mode by itself -> Soul");
    ok(await p.evaluate((f) => window.__holds(f), "soul-at32/Soul-AT32-v1.20.0.bin") && await p.evaluate(() => window.__outside()), "recovery-mode build: program part only, the key setup and settings after it untouched");
    ok((await asks(p)) === 0, "no whole-chip copy asked for, no questions");
    await clean(p, "recovery mode");
    // unplugged half way, the program opened again, another choice of keyboard
    p = await open({ kind: "rec", oldB64: b64(old("f679f7c", "Soul-AT32-v1.11.0.bin")), fail: "write" });
    await shown(p);
    await p.click("#updgo");
    await p.waitForSelector("#at32rec >> text=Finish the update to Soul AT32 1.20.0", { timeout: 60000 });
    ok(!(await p.$("#at32rec >> text=1. Save the whole chip")), "stopped half way: Finish the update, and no copy of the half-written chip");
    await p.evaluate(() => sessionStorage.setItem("inUpdater", "1"));
    await p.reload();
    await p.waitForSelector("#at32rec >> text=Finish the update to Soul AT32 1.20.0", { timeout: 20000 });
    await p.click("#at32rec >> text=Finish the update to Soul AT32 1.20.0");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys/));
    ok(await p.evaluate((f) => window.__holds(f), "soul-at32/Soul-AT32-v1.20.0.bin") && await p.evaluate(() => window.__outside()), "finished after a restart: keys and settings untouched");
    ok((await p.evaluate(() => localStorage.getItem("soulhe-at32-updating"))) === null, "nothing left over");
    await clean(p, "recovery mode, stopped half way");
  };
  // Stopped half way by 3.1.1 (its note says less), and then this program was
  // put on the PC: what is on the chip is half of a Soul this one doesn't carry
  parts.I = async () => {
    for (const setUp of [true, false]) {
      const half = old("v2.28.0", "Soul-AT32-v1.17.0.bin").subarray(0, 20 * 1024);
      const p = await b.newPage();
      p.errs = [];
      p.on("pageerror", (e) => p.errs.push(String(e)));
      await p.addInitScript(() => { sessionStorage.setItem("inUpdater", "1"); if (!sessionStorage.getItem("put")) { sessionStorage.setItem("put", "1"); localStorage.setItem("soulhe-at32-updating", JSON.stringify({ id: "at32-50524554454E440000000001", name: "MAD 60", setUp: true })); } });
      await S.serve(p); await p.addInitScript(S.mock);
      await p.addInitScript(mock, { kind: "rec", oldB64: b64(half), noSetup: !setUp });
      await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
      await p.click("#at32rec >> text=Finish the update to Soul AT32", { timeout: 20000 });
      if (setUp) {
        await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys/));
        ok((await asks(p)) === 1 && /Is this MAD 60\?/.test(await p.evaluate(() => window.__asks[0])), "half of an older Soul, 3.1.1's note: asks if it is that keyboard, then finishes it");
        ok(await p.evaluate(() => window.__outside()), "its key setup and settings are untouched");
        ok(await p.evaluate((f) => window.__holds(f), "soul-at32/" + S.file("at32", "everyday")), "a note that names no file, keys set up: the everyday file");
      } else {
        await said(p, /its chip holds another firmware\. Nothing was written/);
        ok((await asks(p)) === 0, "no Soul key setup on the chip: still taken for another keyboard");
      }
      await clean(p, "3.1.1's note");
    }
  };
  // The same for an auto-build board: the file 2.28 kept for it is its Soul
  parts.J = async () => {
    const { readStockBoard } = await import("../boardread.mjs"), { blockFromRead, patchFirmware } = await import("../boardpatch.mjs"), { BOARD } = await import("../board.js");
    const { parseFirmware } = await import("../flasher.mjs");
    const { block } = blockFromRead(readStockBoard(new Uint8Array(fs.readFileSync(process.argv[2]))), BOARD, "MAD68 HE"), n = block.numKeys || 66;
    const then = patchFirmware(new Uint8Array(execFileSync("git", ["-C", __dirname, "show", `v2.28.0:source/app/firmware/soul-v1/soul-v1-k${n}.bin`], { maxBuffer: 1 << 24 })), block);
    const want = parseFirmware(patchFirmware(new Uint8Array(fs.readFileSync(path.join(FW, `soul-v1/soul-v1-k${n}.bin`))), block)).image;
    const p = await b.newPage();
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript((f) => { sessionStorage.setItem("inUpdater", "1"); if (!sessionStorage.getItem("put")) { sessionStorage.setItem("put", "1"); localStorage.setItem("soulhe-built-" + 0x2023, f); } }, b64(Buffer.from(then)));
    await p.addInitScript(mock, { kind: "v1", fw: "2.09", blockB64: b64(Buffer.from(block)) });
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
    await p.click(`#devs .dev >> text=Install Soul ${SOULV.replace(/\\/g, "")}`, { timeout: 20000 });
    await said(p, V(/Done: (Soul )?firmware SOULV is on the MADLIONS MAD68 HE/));
    const on = await p.evaluate((w) => { const t = atob(w); for (let i = 0; i < t.length; i++) if (window.__chip[0x20000 + i] !== t.charCodeAt(i)) return i + ":" + [...window.__chip.slice(0x20000 + i, 0x20008 + i)] + "|" + [...t.slice(i, i + 8)].map((c) => c.charCodeAt(0)); return true; }, b64(Buffer.from(want)));
    ok(parseFirmware(then).version !== SOULV.replace(/\\/g, "") && on === true, "a file 2.28 kept for a half done update: the button puts on the version it says, for the same board: " + on);
    await clean(p, "2.28's file");
  };
  parts.F = async () => {
    let p = await open({ kind: "v1", fw: "2.10" });
    await shown(p);
    ok(V(/SOULV \(it has 2\.10\)/).test(await text(p, "#updtext")), "MAD68 HE Limited bar: " + await text(p, "#updtext"));
    await p.click("#updgo");
    await said(p, V(/Done: Soul firmware SOULV is on the MADLIONS MAD68 HE Limited/));
    ok((await log(p)) === "bootloader,updater,soul" && (await asks(p)) === 0, "one press: " + await log(p));
    ok(await p.isHidden("#updbar"), "MAD68: the bar is gone");
    await clean(p, "MAD68 HE Limited");

    const { readStockBoard } = await import("../boardread.mjs"), { blockFromRead } = await import("../boardpatch.mjs"), { BOARD } = await import("../board.js");
    const { block } = blockFromRead(readStockBoard(new Uint8Array(fs.readFileSync(process.argv[2]))), BOARD, "MAD68 HE");
    for (const fail of ["", "write"]) {
      p = await open({ kind: "v1", fw: "2.09", blockB64: b64(Buffer.from(block)), fail });
      await shown(p);
      ok(V(/SOULV \(it has 2\.09\)/).test(await text(p, "#updtext")), "auto-build board bar: " + await text(p, "#updtext"));
      await p.click("#updgo");
      if (fail) {
        await fw(p); await p.waitForSelector(`#devs .dev >> text=Install Soul ${SOULV.replace(/\\/g, "")}`, { timeout: 60000 });
        ok(true, "auto-build board, stopped half way: Soul can go on again without the stock file");
        await p.evaluate(() => { window.__no = true; });
        await fw(p); await p.click(`#devs .dev >> text=Install Soul ${SOULV.replace(/\\/g, "")}`);
        await p.waitForFunction(() => window.__asks.length === 1);
        ok(await p.evaluate(() => Object.keys(localStorage).some((k) => /soulhe-built/.test(k))), "Cancel keeps the file for it");
        await p.evaluate(() => { window.__no = false; });
        await fw(p); await p.click(`#devs .dev >> text=Install Soul ${SOULV.replace(/\\/g, "")}`);
      }
      await said(p, V(/Done: (Soul )?firmware SOULV is on the MADLIONS MAD68 HE/));
      ok(await p.evaluate((want) => { const w = atob(want), c = window.__chip; let hit = 0;
        for (let i = 0x20000; i < 0x40000 - w.length; i++) if (c[i] === w.charCodeAt(0) && c[i + 1] === w.charCodeAt(1)) { let j = 0; while (j < w.length && c[i + j] === w.charCodeAt(j)) j++; if (j === w.length) hit++; } return hit; }, b64(Buffer.from(block))) === 1,
      "the board block from the keyboard is in the new firmware, no stock file used");
      ok(!(await p.evaluate(() => Object.keys(localStorage).some((k) => /soulhe-built/.test(k)))), "nothing left over");
      await clean(p, "auto-build board");
    }
  };
  parts.G = async () => {
    let p = await open({ kind: "ml2", oldB64: b64(fs.readFileSync(path.join(FW, ML2))) });
    await p.waitForSelector("body.connected", { timeout: 20000 }); await fw(p); await p.waitForSelector("#devs .dev >> text=Reinstall Soul AT32 1.20.0", { timeout: 20000 });
    ok(await p.isHidden("#updbar"), "newest already on: no bar");
    await clean(p, "newest");
    p = await open({ kind: "ml2", oldB64: b64(fs.readFileSync(path.join(FW, ML2))), unknown: true });
    await p.waitForSelector("body.connected", { timeout: 20000 }); await fw(p); await p.waitForSelector("#devs .dev >> text=Install Soul AT32 1.20.0", { timeout: 20000 });
    ok(await p.isHidden("#updbar") && /can't tell which/.test(await text(p, "#devs .dev .st")), "a build the program doesn't know (maybe newer): no bar, the card says so");
    await clean(p, "unknown build");
    for (const usbName of ["Soul 80HE", "Keychron Q1 HE ANSI (Soul)", "Soul Tester 68", ""]) {
      p = await open({ kind: "v1", fw: "2.09", usbName });
      await p.waitForSelector("body.connected");
      await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector("#scan").click()); await p.waitForSelector("#devs .dev", { state: "attached" });
      const card = await p.evaluate(() => document.querySelector("#devs").textContent);
      ok(await p.isHidden("#updbar") && !/Update to|Reinstall|Install (Soul|2)|stock MadLions/.test(card), `${usbName || "no USB name"}: the MAD68's firmware and stock file are not offered`, card);
      ok(await p.evaluate(() => document.querySelector("#mlgroup").classList.contains("hidden")) || !usbName, `${usbName || "no USB name"}: no MadLions updater button`);
      // the one way left, Install a firmware file, with the MAD68's own file
      await p.setInputFiles("#fwfile", []);
      await p.evaluate(() => document.querySelector("#fwpick").click()); await p.waitForTimeout(200);
      await p.setInputFiles("#fwfile", path.join(__dirname, "../firmware/Soul68HE-v2.17.bin"));
      await said(p, /can't go on this keyboard from here/);
      ok((await log(p)) === "" && (await asks(p)) === 0, `${usbName || "no USB name"}: nothing was sent to it`);
      await clean(p, usbName);
    }
    p = await open({ kind: "ml2", oldB64: b64(old("21cb97d", "Soul-AT32-ML2-v1.4.bin")) });
    await shown(p);
    await p.click("#updgo");
    await said(p, V(/Done: Soul AT32 AT32V is on the keyboard\. Your keys stayed set up; the settings start fresh/));
    ok((await asks(p)) === 1, "a 1.4 build: says the settings start fresh, and asks first");
    await clean(p, "1.4");
    p = await open({ kind: "ml2", oldB64: ml112, two: true });
    await shown(p);
    await p.click("#updgo");
    await said(p, /Two Soul keyboards are plugged in/);
    ok((await log(p)) === "", "two Soul keyboards: nothing sent");
    await p.click("#updlater");
    ok(await p.isHidden("#updbar"), "Later puts the bar away");
    await clean(p, "two keyboards");
  };
  parts.H = async () => {
    const p = await open({ kind: "v1", fw: "2.10" });
    await shown(p);
    await p.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("soulhe-kept-")) throw new Error("full"); return real.call(this, k, v); }; window.__no = true; });
    await p.click("#updgo");
    await p.waitForFunction(() => window.__asks.length === 1, null, { timeout: 20000 });
    await shown(p);
    await p.waitForTimeout(500);
    ok(/could not be saved first[\s\S]*Update anyway\?/.test(await p.evaluate(() => window.__asks[0])), "the settings could not be kept: asked before the update");
    ok((await log(p)) === "" && await p.evaluate(() => window.__outside() && window.__chip.every((v, i) => v === window.__before[i])), "No: nothing was sent, nothing written, and the bar is back");
    await p.evaluate(() => { window.__no = false; });
    await p.click("#updgo");
    await said(p, V(/Done: Soul firmware SOULV is on the MADLIONS MAD68 HE Limited/));
    ok((await asks(p)) === 2 && (await log(p)) === "bootloader,updater,soul", "Yes: asked once, then it updates");
    await clean(p, "no copy");
  };
  // Every Soul AT32 since 1.10, as released: taken for what it is, every page
  // opens, a change is saved, and the update goes on (parts A to F do its troubles)
  parts.K = async () => {
    for (const [v, at, soulWas] of [["1.10", "80f37be", "2.09"], ["1.10.1", "bb76d9f", "2.09"], ["1.10.2", "41c5be4", "2.09"], ["1.11.0", "v2.17.0", "2.10"], ["1.11.1", "v2.17.7", "2.11"], ["1.12.0", "v2.18.1", "2.11"], ["1.13.0", "v2.20.0", "2.11"], ["1.14.0", "v2.22.0", "2.12"],
      ["1.15.0", "v2.25.1", "2.13"], ["1.16.0", "v2.27.0", "2.14"], ["1.17.0", "v2.28.0", "2.14"], ["1.18.0", "v3.0.0", "2.15"]]) {
      const p = await open({ kind: "ml2", oldB64: b64(old(at, `Soul-AT32-ML2-v${v}.bin`)), soulWas });
      await shown(p);
      const bar = await text(p, "#updtext");
      ok(V(/AT32V \(it has/).test(bar) && bar.includes(`(it has ${v})`), `${v}: ${bar}`);
      let n = 0; const odd = [];
      for (const t of await p.$$eval(".tabs [data-tab], .subtabs [data-tab]", (l) => l.map((x) => [x.closest(".subtabs")?.dataset.group || "", x.dataset.tab]))) {
        await p.evaluate(([g, t]) => { if (g) document.querySelector(`.tabs [data-tab="${g}"]`)?.click(); document.querySelector(`${g ? `.subtabs[data-group="${g}"]` : ".tabs"} [data-tab="${t}"]`).click(); }, t);
        await p.waitForTimeout(120); n++;
        const bad = /undefined|NaN|\[object|null mm/.exec(await p.evaluate(() => [...document.querySelectorAll("[data-panel]")].filter((e) => e.offsetParent).map((e) => e.innerText).join(" "))); if (bad) odd.push(`${t[1]}: ${bad[0]}`);
      }
      ok(!odd.length, `${v}: ${n} pages open ${odd}`);
      await p.evaluate(() => { document.querySelector('[data-sel="none"]').click(); document.querySelectorAll("#kb .k")[20].click(); const e = document.getElementById("ap"); e.dataset.exact = "1"; e.value = 60; e.dispatchEvent(new Event("input", { bubbles: true })); document.getElementById("savekeys").click(); });
      await said(p, /^Saved/, 15000);
      ok(true, `${v}: a change is saved`);
      if (!["1.10", "1.13.0", "1.18.0"].includes(v)) { await clean(p, v); continue; }   // the same way for all: three of them go the whole way
      await p.click("#updgo");
      await said(p, V(/Done: Soul AT32 AT32V is on the keyboard/));
      ok((await log(p)).endsWith("updater,soul") && await p.evaluate((f) => window.__holds(f), ML2) && await p.evaluate(() => window.__outside()), `${v}: the update goes on, and only the program changed`);
      await clean(p, v);
    }
  };
  // The setup file, and its keys are set up: the everyday one of the same version is due
  const TWO = { ml2: "ml2", rec: "at32" };
  parts.L = async () => {
    for (const kind of ["ml2", "rec"]) {
      const setup = "soul-at32/" + S.file(TWO[kind], "setup"), full = "soul-at32/" + S.file(TWO[kind]);
      let p = await open({ kind, oldB64: b64(S.bytes(TWO[kind], "setup")) });
      await shown(p);
      ok(/^Your keys are set up, and the full Soul is ready/.test(await text(p, "#updtext")) && await text(p, "#updgo") === "Put it on", `${kind}: the bar offers the full Soul: ${await text(p, "#updtext")}`);
      ok(/setup version of Soul/.test(await text(p, "#techsmall")) && await p.evaluate(() => document.documentElement.dataset.left === "tricks lowest extras"), `${kind}: the pages say what comes with the full one`);
      const first = await p.$eval("#devs .dev button", (x) => [x.textContent, x.className]);
      ok(V(/^Put the full Soul AT32 AT32V on$/).test(first[0]) && first[1] === "primary", `${kind}: the card's first button: ${first}`);
      await p.click("#updlater");
      ok(await p.isHidden("#updbar"), `${kind}: Later puts the bar away`);
      await fw(p); await p.click(`#devs .dev >> text=Put the full Soul AT32`);
      await said(p, V(/^Done: the full Soul AT32 AT32V is on the keyboard\. Your keys and settings stayed on it\./));
      ok(await p.evaluate((f) => window.__holds(f), full) && await p.evaluate(() => window.__outside()) && (await asks(p)) === 0, `${kind}: the everyday file is on, nothing outside it touched, no questions`);
      ok(await p.isHidden("#updbar") && !(await p.$("#techsmall")) && await p.evaluate(() => document.documentElement.dataset.left === ""), `${kind}: every feature is on the pages again`);
      await clean(p, `${kind}, the full Soul`);
      // stopped half way, and the program closed: the same file goes on
      p = await open({ kind, oldB64: b64(S.bytes(TWO[kind], "setup")), fail: "write" });
      await shown(p);
      await p.click("#updgo");
      const again = kind === "rec" ? "#at32rec >> text=Finish the update to Soul AT32" : "#devs .dev >> text=/^Install Soul AT32/";
      await p.waitForSelector(again, { timeout: 60000, state: "attached" });
      await p.waitForFunction(() => !document.body.classList.contains("flashing"));
      await p.evaluate(() => sessionStorage.setItem("inUpdater", "1"));
      await p.reload();
      await p.click(again, { timeout: 20000 });
      await said(p, V(/^Done: (the full )?Soul AT32 AT32V is on the keyboard/));
      ok(await p.evaluate((f) => window.__holds(f), full) && await p.evaluate(() => window.__outside()), `${kind}: cut off, then finished with the everyday file`);
      ok(!(await p.evaluate((f) => window.__holds(f), setup)), `${kind}: (not the setup file)`);
      await clean(p, `${kind}, cut off`);
    }
  };
  parts.M = async () => {
    for (const [kind, was, v] of [["ml2", ml112, "1\\.12\\.0"], ["rec", b64(old("f679f7c", "Soul-AT32-v1.11.0.bin")), "1\\.11\\.0"]]) {
      const p = await open({ kind, oldB64: was, noKeys: true });
      await shown(p);
      ok(V(new RegExp(`AT32V \\(it has ${v}\\)`)).test(await text(p, "#updtext")), `${kind}, no keys yet: the usual bar: ${await text(p, "#updtext")}`);
      await p.click("#updgo");
      await said(p, V(/^Done: Soul AT32 AT32V is on the keyboard/));
      ok(await p.evaluate((f) => window.__holds(f), "soul-at32/" + S.file(TWO[kind], "setup")), `${kind}, no keys yet: the update puts the setup file on`);
      ok(await p.isHidden("#updbar") && await p.isVisible("#finderbox"), `${kind}, no keys yet: the key finder is next, no bar`);
      await clean(p, `${kind}, no keys yet`);
    }
  };
  parts.N = async () => {
    for (const kind of ["ml2", "rec"]) {
      const p = await open({ kind, oldB64: b64(S.bytes(TWO[kind])), fail: "write" });
      await p.waitForSelector("body.connected", { timeout: 20000 }); await fw(p);
      await p.click("#devs .dev >> text=Forget the wiring and find the keys again");
      const again = kind === "rec" ? "#at32rec >> text=Finish the update to Soul AT32" : "#devs .dev >> text=/^Install Soul AT32/";
      await p.waitForSelector(again, { timeout: 60000, state: "attached" });
      await p.waitForFunction(() => !document.body.classList.contains("flashing"));
      ok((await asks(p)) === 1 && /setup version of Soul/.test(await p.evaluate(() => window.__asks[0])), `${kind}: asked once before the keyboard restarts`);
      await p.evaluate(() => sessionStorage.setItem("inUpdater", "1"));
      await p.reload();
      await p.click(again, { timeout: 20000 });
      await said(p, kind === "rec" ? /^Soul is ready to find your keys\. The keys you have still work/ : V(/^Done: Soul AT32 AT32V is on the keyboard/));
      ok(await p.evaluate((f) => window.__holds(f), "soul-at32/" + S.file(TWO[kind], "setup")) && await p.evaluate(() => window.__outside()), `${kind}: finished with the setup file it began with; the keys were not forgotten`);
      await shown(p);
      ok(/full Soul is ready/.test(await text(p, "#updtext")), `${kind}: and the bar offers the full Soul again`);
      await clean(p, `${kind}, keys again, cut off`);
    }
  };
  // Witmod's update mode wipes Soul's own pages with the program (docs/PROTOCOL.md)
  parts.O = async () => {
    const W = await import("../w669.mjs"), { makeStockApp } = await import("../fake_w669.mjs");
    const stock = await W.stockFromFile(makeStockApp()), other = await W.stockFromFile(makeStockApp({ model: "SI2825HEARGB", boot: Array(16).fill(1) }));
    const kept = (s) => JSON.stringify({ name: "stock.bin", from: "updater.exe", length: s.length, sha256: s.sha256, known: s.known, modelName: s.modelName, install: s.install, b64: b64(Buffer.from(s.bytes)) });
    const image = (x) => b64(Buffer.from(W.personalize(new Uint8Array(x), stock.bytes)));
    const full = image(S.bytes("w669")), setup = image(S.bytes("w669", "setup")), then = image(old("v2.27.0", "Soul-AT32-W669-v1.14.0.bin"));
    const holds = (p, img) => p.evaluate((t) => { const w = atob(t); for (let i = 0; i < w.length; i++) { const a = 0x4000 + i; if ((a < 0x21800 || a >= 0x22000) && window.__chip[a] !== w.charCodeAt(i)) return false; } return true; }, img);
    const go = async (o, s = stock) => {
      const ctx = await b.newContext({ viewport: { width: 1180, height: 900 } });
      if (s) await ctx.addInitScript((v) => { if (!localStorage.getItem("soulhe-w669-stock")) localStorage.setItem("soulhe-w669-stock", v); }, kept(s));
      const p = await ctx.newPage();
      p.errs = [];
      p.on("pageerror", (e) => p.errs.push(String(e)));
      p.on("console", (m) => { if (m.type() === "error") p.errs.push(m.text()); });
      await S.serve(p); await p.addInitScript(S.mock); await p.addInitScript(mock, { kind: "w669", ...o });
      await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
      return p;
    };
    const whole = (p) => p.evaluate(() => window.__outside() && window.__witmod.bad.length === 0 && window.__chip.subarray(0x21800, 0x22000).every((v, i) => v === window.__before[0x21800 + i]));
    // an update of a keyboard that knows its keys
    let p = await go({ oldB64: then });
    await shown(p);
    ok(V(/AT32V \(it has 1\.14\.0\)/).test(await text(p, "#updtext")), "Witmod bar: " + await text(p, "#updtext"));
    ok(/Witmod updater/.test(await text(p, "#devs .dev h4")) && !/RongYuan/.test(await text(p, "#devs .dev")), "Witmod card: it says Witmod, and nothing about RongYuan");
    await p.click("#updgo");
    await said(p, V(/^Done: Soul AT32 \(W669\) AT32V is on the keyboard\. Your keys and settings stayed on it\./));
    ok((await log(p)) === "leave:0,updater,soul" && (await asks(p)) === 0, "Witmod: Soul -> update mode -> Soul, no questions: " + await log(p));
    ok(await holds(p, full) && await whole(p), "Witmod: the everyday file is on, with the keyboard's own info block; keys and settings are back, bootloader and identity record untouched");
    ok(await p.evaluate(() => localStorage.getItem("soulhe-w669-doing")) === null && await p.isHidden("#updbar"), "Witmod: nothing is left over");
    await clean(p, "Witmod");
    // the setup file with its keys set up; the write stops half way
    p = await go({ oldB64: setup, fail: "write" });
    await shown(p);
    ok(/full Soul is ready/.test(await text(p, "#updtext")), "Witmod, setup file: the bar offers the full Soul");
    await p.click("#updgo");
    await said(p, /Your keys and settings are kept in this program: press Finish the update/);
    await p.evaluate(() => sessionStorage.setItem("inUpdater", "1"));
    await p.reload();
    await p.waitForSelector("#w669card button >> text=Finish the update to Soul AT32", { timeout: 20000 });
    ok(/is not finished\. Finish it here: its keys and settings are kept/.test(await text(p, "#w669card .st")), "Witmod, cut off and the program closed: " + await text(p, "#w669card .st"));
    await p.click("#w669card button >> text=Finish the update to Soul AT32");
    await p.waitForFunction(() => /^Done: .* with the keys and settings it had/.test(document.querySelector("#w669msg")?.textContent), null, { timeout: 60000 });
    ok((await asks(p)) === 1 && /In update mode a keyboard can't say which one it is/.test(await p.evaluate(() => window.__asks[0])), "Witmod: asked if it is that keyboard");
    ok(await holds(p, full) && await p.evaluate(() => new TextDecoder().decode(window.__chip.subarray(0x36000, 0x36008)) === "SOULAT32" && window.__outside()), "Witmod: the everyday file it began with, and the keys and settings");
    ok(await p.evaluate(() => localStorage.getItem("soulhe-w669-doing")) === null, "Witmod: finished, nothing left over");
    await clean(p, "Witmod, cut off");
    // no keys yet: the setup file
    p = await go({ oldB64: then, noKeys: true });
    await shown(p); await p.click("#updgo");
    await said(p, V(/^Done: Soul AT32 \(W669\) AT32V is on the keyboard/));
    ok(await holds(p, setup), "Witmod, no keys yet: the setup file");
    await clean(p, "Witmod, no keys yet");
    // the stock file is the way back, and has to be this keyboard's
    for (const [s, re, what] of [[null, /Press Keep the stock file in the Witmod box/, "no stock file kept"], [other, /is for another keyboard \(AULA WIN 60 HE/, "another model's stock file"]]) {
      p = await go({ oldB64: then }, s);
      await shown(p); await p.click("#updgo");
      await said(p, re);
      ok((await log(p)) === "" && await p.evaluate(() => window.__chip.every((v, i) => v === window.__before[i])), `Witmod, ${what}: nothing is sent: ${await text(p, "#status")}`);
      await p.waitForSelector("#w669card button >> text=/^Keep (the|a different) stock file/", { state: "attached" });
      await clean(p, `Witmod, ${what}`);
    }
  };
  for (const [n, f] of Object.entries(parts)) if (!only || only.includes(n)) { try { await f(); } catch (e) { ok(false, `${n}: ${e.message}`); } }
  await b.close();
})();
