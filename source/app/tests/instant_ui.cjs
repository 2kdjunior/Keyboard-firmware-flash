// Soul Instant 68 (the self-built keyboard) end to end in the program, with a
// pretend board: its USB processor is a pretend Artery chip whose 256 KB are
// modelled, and it only starts when the program on it is whole.
//  A. first load on an empty chip, then the processors, page by page
//  B. a load that stops half way, also after the program restarts -> Finish
//  C. an update: one press, settings and start-up check untouched
//  D. things that must not be written: another keyboard's firmware, a chip that
//     hides its memory, two keyboards, another chip, a damaged file
//  E. one key processor dead / all silent / losing readings; the keyboard
//     doesn't come back
//  F. Soul AT32 and this program never change places
// usage: node instant_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
//   ONLY=A,C runs those parts; SHOTS=DIR saves pictures
const { chromium } = require("playwright");
const S = require("./at32_setup.cjs");
const only = process.env.ONLY?.split(",");
const SHOTS = process.env.SHOTS;

// o: { at: "loader" | "running" | "at32", chip: "blank" | "old" | "other" |
//   "zeros" | "wch", cut: writes until the cable goes, readers: { n: {...} },
//   dead: never comes back, two: a second loader, badFile }
const mock = (o) => {
  const L = { connect: [], disconnect: [] }, U = { connect: [], disconnect: [] }, hid = [], usb = [];
  const log = window.__log = [], later = (ms, f) => setTimeout(f, ms);
  window.__asks = []; window.confirm = (t) => { window.__asks.push(t); return !o.sayNo; };
  const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  class Hid {
    constructor(name, h) { Object.assign(this, { vendorId: 0x1209, productId: 1, productName: name, opened: false, ls: [], h }); this.collections = [{ usagePage: 0xffab, usage: 1 }]; }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); } removeEventListener() {}
    async sendReport(id, d) {
      if (!this.opened || !hid.includes(this)) throw new Error("not open");
      const r = await this.h(this, new Uint8Array(d));
      if (r) { const data = new DataView(Uint8Array.from(r).buffer); later(1, () => this.ls.forEach((f) => f({ data, reportId: 0 }))); }
    }
  }
  const add = (list, l, d) => { list.push(d); l.connect.forEach((f) => f({ device: d })); };
  const drop = (list, l, d) => { const i = list.indexOf(d); if (i >= 0) { list.splice(i, 1); l.disconnect.forEach((f) => f({ device: d })); } };
  const t0 = performance.now();

  async function boots() {                       // power on: what the chip does
    const { readHeader, FIRMWARE_INSTANT } = await import("/instant.mjs");
    const h = readHeader(window.__chip);
    // The start-up check only looks at an unbroken program; the old build in
    // these tests has a changed check number, so it is taken as good here
    if (!h || !(h.whole || window.__oldCrc === h.crc)) { log.push("start-check:loader"); later(200, recovery); return; }
    if (o.dead) { log.push("dead"); return; }
    log.push("runs:" + h.crc);
    const { fakeKeyboard } = await import("/fake.mjs");
    const extra = async (q) => {
      const r = new Uint8Array(64), dv = new DataView(r.buffer);
      if (q[0] === 0xe4) { const a = le32(q, 1) - 0x08000000; r[0] = 0xe4; r.set(window.__chip.subarray(a, a + q[5]), 1); return r; }
      if (q[0] !== 0xba) return null;
      const n = q[1], rd = { alive: true, ...(window.__readers || o.readers || {})[n] }, ms = performance.now() - t0;
      r[0] = 0xba;
      if (!n) { r[1] = 1; r[2] = 3; r[3] = 7; dv.setUint16(4, FIRMWARE_INSTANT.readerBuild, true); r[6] = 3; dv.setUint16(8, 21, true); return r; }
      r[1] = n; r[2] = rd.alive ? 1 : 0;
      dv.setUint16(3, rd.alive ? FIRMWARE_INSTANT.readerBuild : 0, true);
      dv.setUint32(5, rd.alive ? Math.round(ms * 48) : 0, true); dv.setUint32(9, Math.round((rd.lossy || 0) * ms * 48), true);
      r[23] = rd.error ? 4 : 3; r[24] = rd.error || 0; r[25] = 1; dv.setUint32(26, rd.detail || 0, true);
      return r;
    };
    const fk = fakeKeyboard({ instant: { extra } });
    const d = new Hid("Soul Instant 68", async (dd, q) => {
      if (q[0] === 2) { log.push("to-loader"); later(30, () => { drop(hid, L, d); later(150, recovery); }); return null; }
      return fk(q);
    });
    add(hid, L, d);
  }
  async function recovery() {
    const { fakeDfuDevice } = await import("/fake_dfu.mjs");
    const dev = fakeDfuDevice({ flash: window.__chip, zeros: o.chip === "zeros", onLeave: (me) => {
      window.__chip = me.mem; log.push("leave"); later(100, () => { drop(usb, U, me); later(window.__slow || 100, boots); });
    } });
    const out = dev.controlTransferOut.bind(dev);
    dev.controlTransferOut = async (s, data) => {
      if (s.request === 1 && s.value >= 2 && !sessionStorage.getItem("chip") && o.cut !== undefined && o.cut-- === 0) {
        o.cut = undefined; window.__chip = dev.mem; log.push("cable-out");
        sessionStorage.setItem("chip", btoa(Array.from(dev.mem, (v) => String.fromCharCode(v)).join("")));
        drop(usb, U, dev); throw new Error("The device was disconnected.");
      }
      return out(s, data);
    };
    window.__dfu = dev; window.__writes = window.__writes || []; window.__writes.push(dev.log);
    add(usb, U, dev);
  }
  window.__plug = boots;                          // plug in, BOOT not touched
  window.__boot = recovery;                       // plug in with BOOT held
  window.__unplugUsb = () => { window.__chip = window.__dfu.mem; drop(usb, U, window.__dfu); };

  const ready = (async () => {
    const { FIRMWARE_INSTANT } = await import("/instant.mjs");
    const file = new Uint8Array(await (await fetch("/" + FIRMWARE_INSTANT.file)).arrayBuffer());
    window.__file = file;
    const chip = new Uint8Array(256 * 1024).fill(0xff);
    const kept = sessionStorage.getItem("chip");
    if (kept) { const s = atob(kept); for (let i = 0; i < s.length; i++) chip[i] = s.charCodeAt(i); }
    else if (o.chip === "old") {
      chip.set(file); chip[0x5000] ^= 0x5a; chip[0x9e8] ^= 0x55;
      for (let i = 0x33800; i < chip.length; i++) chip[i] = (i * 7) & 0xff;
      window.__oldCrc = le32(chip, 0x9e8).toString(16).padStart(8, "0");
    } else if (o.chip === "same") chip.set(file);
    else if (o.chip === "other") { let x = 9; for (let i = 0; i < chip.length; i++) { x = (x * 1103515245 + 12345) >>> 0; chip[i] = x >>> 24; } chip.set([..."AT32F405 8KMKB"].map((c) => c.charCodeAt(0)), 0x5000); }
    window.__chip = chip; window.__first = chip.slice();
    if (o.at === "running") await boots(); else await recovery();
    if (o.two) { const { fakeDfuDevice } = await import("/fake_dfu.mjs"); usb.push(window.__second = fakeDfuDevice({})); }
  })();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [], addEventListener: (t, f) => L[t] && L[t].push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => (await ready, [...usb]), requestDevice: async () => usb[0], addEventListener: (t, f) => U[t] && U[t].push(f) } });
  window.soulDesktop = {
    readBundled: async (rel) => { const b = new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()); if (o.badFile) b[0x4000] ^= 1; return b; },
    saveFirmware: async (kind, name, bytes) => { window.__saved = { kind, name, bytes }; return "C:\\x"; },
    installRecoveryDriver: async () => { log.push("driver"); return { ok: true, code: 0 }; },
    saveInfo: async (name, text) => { window.__report = { name, text }; return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const url = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/";
  async function page(o) {
    const c = await b.newContext({ viewport: { width: 1180, height: 1000 } });
    const p = await c.newPage();
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") p.errs.push(m.text()); });
    // The "old" chip's build counts as an earlier release this program knows
    await p.route("**/instantbuild.mjs", async (r) => {
      const res = await r.fetch(), t = await res.text(), crc = /crc: "([0-9a-f]{8})"/.exec(t)[1];
      const was = ((parseInt(crc, 16) ^ 0x55) >>> 0).toString(16).padStart(8, "0");
      await r.fulfill({ response: res, body: t.replace("INSTANT_BUILDS = {", `INSTANT_BUILDS = { "${was}": "0.0.9",`) });
    });
    await S.serve(p);
    await p.addInitScript(mock, o);
    await p.goto(url);
    p.txt = async (s) => ((await p.textContent(s)) || "").replace(/\s+/g, " ").trim();
    p.shot = async (name, sel) => { if (SHOTS) { await p.waitForTimeout(250); await (sel ? (await p.$(sel)).screenshot({ path: `${SHOTS}/${name}.png` }) : p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })); } };
    p.done = async (what) => { ok(!p.errs.length, `${what}: no page errors ${p.errs.join(" | ")}`); await c.close(); };
    p.writes = () => p.evaluate(() => (window.__writes || []).flat().filter((l) => /write|erase/.test(l[0])).map((l) => [l[0], l[1] - 0x08000000]));
    p.said = (re, ms = 60000) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: ms }).then(() => true, async () => { console.log("     status:", await p.txt("#status")); return false; });
    return p;
  }
  const want = (x) => !only || only.includes(x);
  const LOAD = ".instantload button:has-text('Load Soul Instant 68')", FINISH = ".instantload button:has-text('Finish loading')";
  const programOn = (p) => p.evaluate(() => window.__file.every((v, i) => window.__chip[i] === v));

  if (want("A")) {
    const p = await page({ at: "loader", chip: "blank" });
    await p.waitForSelector(LOAD);
    const card = await p.txt(".dev.recovery");
    ok(/Did you build this keyboard yourself/.test(card) && /Never use it on a keyboard you bought/.test(card), "empty chip: one button, and who it is for");
    ok(card.indexOf("Load Soul Instant 68") < card.indexOf("Did you buy this keyboard?") && card.indexOf("Did you buy this keyboard?") < card.indexOf("1. Save the whole chip"),
      "it comes before the steps for keyboards that were bought, and those say so");
    await p.shot("a1-loader");
    await p.click(LOAD);
    await p.waitForSelector("#flashbox:not(.hidden)");
    await p.waitForFunction(() => /Writing [3-9]\d%/.test(document.querySelector("#flashtext").textContent));
    await p.shot("a2-writing");
    ok(await p.said(/is loaded\. All four processors work/), "loaded, restarted, connected, all four processors work");
    ok(/An empty chip can't say which board it is on/.test(await p.evaluate(() => window.__asks[0])), "the question before says an empty chip can't tell which board it is");
    ok(await programOn(p), "the program is on the chip byte for byte");
    const w = await p.writes();
    ok(w[0][1] === 0 && w.every(([k, a]) => k !== "write-unerased" && a < 0x33000), "the start-up check went first; nothing past the program area was erased or written");
    ok(await p.isVisible("#prochome") && (await p.$$("#prochome .procrow")).length === 4, "Home shows the four processors after the load");
    ok(await p.txt("#devname") === "Soul Instant 68", "it goes by its name: " + await p.txt("#devname"));
    await p.shot("a3-loaded");
    ok(!/MadLions|stock/i.test(await p.evaluate(() => document.querySelector("#home").innerText)), "Home offers no maker's firmware");
    ok(await p.isHidden("#updbar"), "no update offered: it runs the newest");
    await p.click('nav [data-tab="keys"], [data-tab="keys"]');
    ok(await p.locator(".k:visible").count() === 68, "Performance page draws its 68 keys");
    await p.shot("a4-keys");
    await p.click('[data-tab="keymap"]');
    ok(await p.isDisabled('[data-tab="light"]'), "Lights page is off: it has no lights");
    await p.shot("a5-keymap");
    await p.click('[data-tab="board"]');
    await p.waitForSelector("#procgroup:not(.hidden) .procrow");
    ok(await p.isHidden("#mlgroup"), "Settings: no MadLions firmware part");
    ok(/All four processors work/.test(await p.txt("#procbox")), "Settings: Processors says all four work");
    await p.click("#procbox details summary");
    await p.shot("a6-settings");
    await p.done("A");
  }

  if (want("B")) {
    for (const [cut, what] of [[0, "before the first byte"], [1, "right after the first 2 KB"], [20, "half way"]]) {
      const p = await page({ at: "loader", chip: "blank", cut });
      await p.waitForSelector(LOAD); await p.click(LOAD);
      await p.waitForFunction(() => window.__log.includes("cable-out"));
      await p.waitForTimeout(800);
      ok(/bad/.test(await p.getAttribute("#status", "class") || "") && !(await p.isVisible("#flashbox")), `cable out ${what}: said, not hidden: ${await p.txt("#status")}`);
      if (cut === 20) {
        await p.shot("b1-cable-out");
        await p.reload();
      } else await p.evaluate((c) => (c ? window.__plug() : window.__boot()), cut);   // no BOOT needed once the first 2 KB are on
      await p.waitForSelector(FINISH, { timeout: 15000 });
      if (cut === 20) await p.shot("b2-finish");
      ok(!/Install Soul AT32|Save the whole chip/.test(await p.txt(".dev.recovery")), "the card only offers to finish");
      await p.evaluate(() => { window.__asks.length = 0; });
      await p.click(FINISH);
      ok(await p.said(/is loaded\. All four/), `finished after a cable out ${what}`);
      ok(await programOn(p) && !(await p.evaluate(() => localStorage.getItem("soulhe-instant-loading"))), "whole program on, nothing left unfinished");
      await p.done("B " + what);
    }
  }

  if (want("C")) {
    const p = await page({ at: "running", chip: "old" });
    await p.waitForFunction(() => /Connected|Soul Instant/.test(document.querySelector("#devname").textContent + document.querySelector("#status").textContent));
    await p.waitForTimeout(2500);
    await p.shot("c1-update");
    await p.evaluate(() => document.querySelector('[data-go="home"]').click());   // Settings, Firmware (3.0)
    const card = await p.evaluate(() => document.querySelector("#home").innerText);
    ok(/Soul Instant 68/.test(card) && !/MadLions|Soul AT32/.test(card), "running board: shown by name, no other firmware offered");
    const btn = p.locator("button:visible", { hasText: /Update now|Put Soul Instant 68 .* on|Update to/ }).first();
    ok(await btn.count() === 1, "an update button is there: " + (await btn.count() ? await btn.textContent() : card.slice(0, 400)));
    await btn.click();
    ok(await p.said(/is loaded\. All four/), "updated in one press");
    const r = await p.evaluate(() => ({ prog: window.__file.every((v, i) => window.__chip[i] === v), rest: window.__first.subarray(0x33800).every((v, i) => v === window.__chip[0x33800 + i]), log: window.__log }));
    ok(r.prog, "the new program is on");
    ok(r.rest, "settings and learnt key direction are the same, byte for byte");
    ok(r.log.filter((x) => x === "to-loader").length === 1, "it went to its loader by itself, no BOOT button");
    ok((await p.writes()).every(([, a]) => a >= 0x800 && a < 0x33000), "the start-up check was not rewritten, nothing past the program was touched");
    await p.shot("c2-updated");
    await p.done("C");
    const q = await page({ at: "running", chip: "old", cut: 10 });
    await q.waitForTimeout(2500);
    await q.locator("button:visible", { hasText: /Update now|Put Soul Instant 68 .* on|Update to/ }).first().click();
    await q.waitForFunction(() => window.__log.includes("cable-out")); await q.waitForTimeout(800);
    await q.evaluate(() => window.__plug());
    await q.waitForSelector(FINISH);
    ok(/settings are still on it/.test(await q.txt(".dev.recovery")), "update cut short: back in the loader by itself, says the settings are still there");
    await q.shot("c3-update-cut");
    await q.click(FINISH);
    ok(await q.said(/is loaded\. All four/), "and finished with one press");
    ok(await q.evaluate(() => window.__first.subarray(0x33800).every((v, i) => v === window.__chip[0x33800 + i])), "settings survived that too");
    await q.done("C cut");
  }

  if (want("D")) {
    for (const [o, re, what] of [
      [{ chip: "other" }, /already holds another firmware .* Nothing was written/, "another keyboard's firmware"],
      [{ chip: "zeros" }, /hides its memory.* Nothing was written/, "a chip that hides its memory"],
      [{ chip: "blank", two: true }, /Two keyboards are in recovery mode/, "two keyboards"],
      [{ chip: "blank", badFile: true }, /damaged/, "a damaged file"],
    ]) {
      const p = await page({ at: "loader", ...o });
      await p.waitForSelector(LOAD); await p.click(LOAD);
      ok(await p.said(re), `${what}: refused: ${await p.txt("#status")}`);
      ok((await p.writes()).length === 0, "nothing written or erased");
      if (o.chip === "other") await p.shot("d1-other");
      await p.done("D " + what);
    }
    const p = await page({ at: "loader", chip: "blank", sayNo: true });
    await p.waitForSelector(LOAD); await p.click(LOAD); await p.waitForTimeout(500);
    ok((await p.writes()).length === 0 && await p.isVisible(LOAD), "said no: nothing happens");
    await p.done("D no");
    // It really is yours, with something else on it: only after a saved copy
    const q = await page({ at: "loader", chip: "other" });
    await q.waitForSelector(LOAD);
    await q.click(".dev.recovery >> text=1. Save the whole chip");
    await q.waitForFunction(() => window.__saved, null, { timeout: 60000 }); await q.waitForTimeout(500);
    await q.click(LOAD);
    ok(await q.said(/is loaded\. All four/), "with its firmware saved first and a second yes, it is replaced");
    ok(await q.evaluate(() => window.__asks.some((t) => /holds another firmware/.test(t)) && window.__chip.subarray(window.__file.length).every((v) => v === 0xff)), "asked twice, and nothing of the old firmware is left");
    await q.done("D replaced");
  }

  if (want("E")) {
    const p = await page({ at: "loader", chip: "blank", readers: { 2: { alive: false, error: 1, detail: 0x1f } } });
    await p.waitForSelector(LOAD); await p.click(LOAD);
    ok(await p.said(/is loaded\. 1 of the 3 key processors does not work/), "one dead key processor: said right after the load: " + await p.txt("#status"));
    ok(/Middle keys.*R2-CLK/.test(await p.txt("#prochome")), "says which keys and where to look");
    await p.shot("e1-one-dead");
    await p.evaluate(() => { window.__readers = { 1: { lossy: 0.05 } }; });
    await p.click('#prochome [data-proc="again"]'); await p.waitForTimeout(900);
    ok(/Left keysWorking, but .*% of its readings get lost/.test(await p.txt("#prochome")), "check again: losses now are said: " + (await p.txt("#prochome")).slice(0, 200));
    await p.shot("e2-lossy");
    await p.done("E one");
    const q = await page({ at: "loader", chip: "blank", readers: { 1: { alive: false }, 2: { alive: false }, 3: { alive: false } } });
    await q.waitForSelector(LOAD); await q.click(LOAD);
    ok(await q.said(/no key works/), "none works: said");
    await q.shot("e3-none");
    await q.done("E none");
    const d = await page({ at: "loader", chip: "blank", dead: true });
    await d.waitForSelector(LOAD); await d.click(LOAD);
    ok(await d.said(/written and checked, but the keyboard has not come back yet/), "it doesn't come back: what to do is said");
    await d.shot("e4-not-back");
    ok(!(await d.isVisible("#flashbox")), "and the progress box is gone");
    await d.done("E dead");
  }

  if (want("F")) {
    const p = await page({ at: "loader", chip: "same" });
    await p.waitForSelector(LOAD);
    await p.click(".dev.recovery >> text=1. Save the whole chip");
    await p.waitForFunction(() => window.__saved, null, { timeout: 60000 }); await p.waitForTimeout(800);
    const at32 = p.locator(".dev.recovery button", { hasText: "Install Soul AT32" });
    if (await at32.count() && await at32.isEnabled()) { await at32.click(); await p.waitForTimeout(3000); }
    ok((await p.writes()).length === 0, "Soul AT32 is not written over a Soul Instant 68: " + await p.txt("#status"));
    await p.shot("f1-not-at32");
    await p.done("F");
  }
  await b.close();
  console.log(process.exitCode ? "FAILED" : "all good");
})().catch((e) => { console.error(e); process.exit(1); });
