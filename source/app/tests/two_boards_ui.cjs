// More than one keyboard plugged in while the MAD68 HE's route writes, and the
// MadLions settings that wait for the keyboard they came from:
//  - a Soul keyboard that was there all along is not "Done", and is not shown
//    as the keyboard the install was for;
//  - two updaters that turn up at the switch: nothing is written to either;
//  - an updater that turns up while the asked keyboard is still there is not it;
//  - settings read from one keyboard are only ever offered to that one: not to
//    a Soul keyboard of the same model, not to a second unit, and reading
//    another model in between loses nothing;
//  - a stock copy that could not be kept anywhere stops the auto-build.
// usage: node two_boards_ui.cjs GOOD.bin   (app served on 127.0.0.1:$PORT)
const { chromium } = require("playwright");
const fs = require("fs");
const good = process.argv[2];

const mock = () => {
  const ls = { connect: [], disconnect: [] }, devices = [];
  const T = window.__t = { log: [], files: [], asked: [], comesBack: true, second: false, slow: false };
  class Dev {
    constructor(vid, pid, name, pages, onReport) { Object.assign(this, { vendorId: vid, productId: pid, productName: name, opened: false, onReport, ls: [] }); this.collections = pages.map((p) => ({ usagePage: p, usage: 1 })); }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); } removeEventListener() {}
    reply(bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  T.add = (d) => { devices.push(d); ls.connect.forEach((f) => f({ device: d })); return d; };
  T.remove = (d) => { if (!devices.includes(d)) return; devices.splice(devices.indexOf(d), 1); ls.disconnect.forEach((f) => f({ device: d })); };
  T.soul = async (serial, name = "Soul 68 HE") => { const { fakeKeyboard } = await import("/fake.mjs"); const fk = fakeKeyboard({ serial }); return T.add(new Dev(0x1209, 1, name, [0xffab], async (d, q) => d.reply(await fk(q)))); };
  const updater = (who, boot, serial) => {
    const u = new Dev(0x373b, boot, "MadLions updater", [0xff], async (d, p) => {
      T.log.push(`${who}:${p[1]}`);
      const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63]; d.reply(r);
      if (p[1] === 0x96) setTimeout(() => { T.remove(u); if (T.comesBack) T.soul(serial); }, 200);
    });
    return u;
  };
  // act: every key's depth on this unit (0.01 mm), to tell two of them apart
  T.stock = (who, { pid = 0x105c, boot = 0x2027, serial, act = null } = {}) => {
    let fst = null;
    const s = new Dev(0x373b, pid, "MAD68 HE", [0x01, 0xff60], async (d, p) => {
      if (p[0] === 0x96 && p[3] === 0x98) {
        T.log.push(`${who}:iap`);
        if (T.slow) return void setTimeout(() => { T.add(updater("other", boot, "0")); setTimeout(() => { T.remove(s); T.add(updater(who, boot, serial)); }, 1200); }, 200);
        return void setTimeout(() => { T.remove(s); if (T.second) T.add(updater("other", boot, "0")); T.add(updater(who, boot, serial)); }, 200);
      }
      fst ??= (await import("/fake_stock.mjs")).fakeStock();
      const r = fst(p);
      if (act && p[0] === 0x02 && p[1] === 0x96 && p[2] === 0x0d) for (let i = 8; i < 32; i += 2) if (r[i] || r[i + 1]) { r[i] = 0; r[i + 1] = act; }
      d.reply(r);
    });
    return T.add(s);
  };
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...devices], requestDevice: async () => [], addEventListener: (t, f) => ls[t] && ls[t].push(f) } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async (kind, name) => { if (T.diskFull) throw new Error("disk full"); T.files.push(name); return "C:\\" + name; },
    saveSettings: async (name, text) => { T.files.push([name, text]); return name; }, saveInfo: async () => "x",
    onCatcher() {}, openCatcher: async () => {}, showFolder: async () => {},
  };
  window.confirm = (t) => { T.asked.push(t); return true; };
};

(async () => {
  let fails = 0;
  const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
  const b = await chromium.launch(), errs = [];
  const open = async () => {
    const p = await (await b.newContext({ viewport: { width: 1180, height: 900 } })).newPage();
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.addInitScript(mock);
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
    await p.waitForSelector("#connect", { state: "attached" });
    return p;
  };
  const says = (p, re, ms = 40000) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: ms }).then(() => true, () => false);
  const status = (p) => p.textContent("#status");
  const chip = (p) => p.getAttribute("#devname", "title");
  const isOn = (p, serial) => p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, serial, { timeout: 15000 }).then(() => true, () => false);
  const plug = (p, who, o = {}) => p.evaluate(([w, x]) => { (window.__d ??= {})[w] = window.__t.stock(w, x); }, [who, o]);
  const unplug = (p, who) => p.evaluate((w) => window.__t.remove(window.__d[w]), who);
  const soul = (p, who, serial) => p.evaluate(async ([w, s]) => { (window.__d ??= {})[w] = await window.__t.soul(s); }, [who, serial]);
  const card = async (p, re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#devs .stockset")?.textContent || ""), re.source, { timeout: 15000 }).then(() => true, () => false);
  const keep = async (p) => {
    await p.evaluate(() => {
      const image = new Uint8Array(1024), dv = new DataView(image.buffer);
      dv.setUint32(0, 0x2001ffe0, true); dv.setUint32(4, 0x08020101, true);
      const b = new Uint8Array(14 + image.length + 4), hv = new DataView(b.buffer);
      hv.setUint16(0, 0x373b); hv.setUint16(2, 0x105c); hv.setUint16(4, 0x373b); hv.setUint16(6, 0x2027);
      b[8] = 1; b[9] = 1; hv.setUint32(10, image.length); b.set(image, 14);
      let s = 0; for (const x of image) s = (s + x) >>> 0;
      hv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
      let t = ""; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
      localStorage.setItem("soulhe-stock-file-4188", btoa(t));
    });
    await p.click("#scan");
    await p.waitForSelector("#devs button:has-text('Install Soul 68 HE')");
  };
  const go = async (p) => { await keep(p); await p.locator("#devs button", { hasText: "Install Soul 68 HE" }).first().evaluate((x) => x.click()); };   // (it may be on a page that is not in front)
  const log = (p) => p.evaluate(() => window.__t.log);
  const offer = async (p) => { await p.waitForTimeout(900); return p.evaluate(() => (document.querySelector("#importbox").classList.contains("hidden") ? "" : document.querySelector("#importlist").textContent)); };
  const offered = (p, re) => p.waitForFunction((r) => !document.querySelector("#importbox").classList.contains("hidden") && new RegExp(r).test(document.querySelector("#importlist").textContent), re.source, { timeout: 20000 }).then(() => true, () => false);
  const A = "3A002100124B5735312E3031", B = "3A0021001A4B5735312E3999";

  { // B (Soul) is plugged in all along; A gets Soul and comes back
    const p = await open(); await soul(p, "B", B); await isOn(p, B);
    await plug(p, "A", { serial: A }); ok(await card(p, /1\.20 mm/), "a stock keyboard next to a Soul one: its settings are read");
    ok(!(await offer(p)), "the Soul keyboard next to it is not offered them");
    await go(p);
    ok(await isOn(p, A), "the install ends on the keyboard that came back, not on the one that was there", await chip(p));
    ok(await offered(p, /1\.20 mm/), "and that one is offered its own settings");
    await p.context().close();
  }
  { // the same, but A never comes back
    const p = await open(); await soul(p, "B", B); await isOn(p, B);
    await plug(p, "A", { serial: A }); await card(p, /1\.20 mm/);
    await p.evaluate(() => { window.__t.comesBack = false; });
    await go(p);
    ok(await says(p, /Done|Written\. If the keyboard/) && /^Written\. If the keyboard does not start by itself/.test(await status(p)), "it never comes back: not called done", await status(p));
    await p.waitForTimeout(500);
    ok(!/Done/.test(await status(p)) && !(await offer(p)), "and the other one does not get its settings offered", await status(p));
    await p.context().close();
  }
  for (const how of ["second", "slow"]) {
    const p = await open(); await plug(p, "A", { serial: A }); await card(p, /1\.20 mm/);
    await p.evaluate((h) => { window.__t[h] = true; }, how);
    await go(p);
    ok(await says(p, /Two keyboards are in update mode\. Unplug the other one/) && (await log(p)).join() === "A:iap", how === "second" ? "two updaters turn up: nothing is written to either" : "another updater turns up first, while the asked keyboard is still there: nothing is written", `${await status(p)} ${await log(p)}`);
    await p.context().close();
  }
  { // two units of one model, one after the other, and another model in between
    const p = await open();
    await plug(p, "A", { serial: A }); await card(p, /1\.20 mm/); await unplug(p, "A");
    await plug(p, "A2", { serial: B, act: 200 }); ok(await card(p, /2\.00 mm on 6\d keys/), "a second unit of the same model: its own settings are shown");
    await soul(p, "S", "3A0021001A4B5735312E3777"); await isOn(p, "3A0021001A4B5735312E3777");
    ok(!(await offer(p)), "a Soul keyboard of that model is offered nobody else's settings");
    await p.evaluate(() => window.__t.remove(window.__d.S));
    const f = await p.evaluate(() => window.__t.files.filter((x) => Array.isArray(x)));
    ok(f.length === 2 && f.every(([n]) => /^madlions-settings-105C-\d{4}-\d\d-\d\d\.json$/.test(n)) && f[0][1] !== f[1][1], "each unit's settings go to a file with its model in the name", JSON.stringify(f.map((x) => x[0])));
    await plug(p, "C", { pid: 0x1057, boot: 0x2023, act: 100 }); await p.waitForSelector("#devs .dev.family", { state: "attached" });
    await p.locator("#devs .dev.family button", { hasText: "Save keyboard info" }).evaluate((x) => x.click());
    await p.waitForFunction(() => window.__t.files.some((x) => /-1057-/.test(x[0])));
    await go(p); await isOn(p, B);
    ok(await offered(p, /2\.00 mm on 6\d keys/), "after the install it gets its own: not the first one's, not those of another model read in between", await offer(p));
    await p.context().close();
  }
  { // the stock copy can't be kept: neither in the program nor on the disk
    const p = await open();
    await p.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith("soulhe-stock-file-")) throw new Error("quota"); return set.call(this, k, v); }; window.__t.diskFull = true; });
    await plug(p, "C", { pid: 0x1057, boot: 0x2023, serial: A });
    await p.click("#devs button:has-text('Build Soul for this keyboard')"); await p.waitForSelector("#autobox:not(.hidden)"); await p.setInputFiles("#autofile", good);
    await p.waitForFunction(() => !document.querySelector("#autoinstall").disabled);
    await p.click("#autoinstall");
    ok(await says(p, /could not be kept on this PC/, 8000) && !(await log(p)).length, "auto-build with no room for the stock copy: nothing is sent", `${await status(p)} ${await log(p)}`);
    ok(await p.evaluate(() => localStorage.getItem("soulhe-keytest") === null), "and no key test waits for an install that never was");
    await p.evaluate(() => { window.__t.diskFull = false; });
    await p.click("#autoinstall");
    ok(await isOn(p, A), "with room on the disk it goes on", await status(p));
    await p.context().close();
  }
  ok(!errs.length, "no page errors", errs.join(" | "));
  await b.close();
  console.log(fails ? `${fails} FAILED` : "all ok"); process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
