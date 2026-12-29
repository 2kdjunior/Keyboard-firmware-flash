// Auto-build end to end with pretend USB devices: a stock MAD68 HE (373B:1057,
// a "family" board) -> Build Soul for this keyboard -> its stock file is read
// and checked (bad files refused) -> the Soul V1 file filled in for it goes
// through the pretend updater -> Soul starts with the board read back from the
// keyboard -> key test -> Put the stock firmware back.
// usage: node autobuild_ui.cjs GOOD.bin ROWS_BROKEN.bin STOCK_105C.bin
//   (pretend stock files from make_fake_stock.py; app served on :8768)
const { chromium } = require("playwright");
const fs = require("fs");
const [good, broken, s105c] = process.argv.slice(2);

const mock = () => {
  const listeners = { connect: [], disconnect: [] };
  const devices = [];
  const flash = new Uint8Array(0x60000).fill(0xff);
  const log = [];
  window.__flash = flash; window.__log = log; window.__saved = [];
  class Dev {
    constructor(vid, pid, name, pages, onReport) {
      Object.assign(this, { vendorId: vid, productId: pid, productName: name, opened: false, onReport, ls: [] });
      this.collections = pages.map((p) => ({ usagePage: p, usage: 1 }));
    }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    reply(bytes) { const data = new DataView(new Uint8Array(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  const add = (d) => { devices.push(d); listeners.connect.forEach((f) => f({ device: d })); };
  const remove = (d) => { devices.splice(devices.indexOf(d), 1); listeners.disconnect.forEach((f) => f({ device: d })); };
  let erased = false, stockDev = null, soulDev = null;
  const updater = new Dev(0x373b, 0x2023, "MadLions updater", [0xff], async (d, p) => {
    let acc = 0; for (let i = 0; i < 63; i++) acc |= p[i];
    if (p[0] !== 0xaa || acc !== p[63]) return;
    log.push(p[1]);
    if (p[1] === 0x02) { erased = true; flash.fill(0xff); }
    if (p[1] === 0x03) {
      const addr = ((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0;
      if (!erased) return;
      flash.set(p.subarray(9, 9 + p[7]), addr - 0x08020000);
    }
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
    d.reply(r);
    if (p[1] === 0x96) setTimeout(async () => {
      remove(updater); erased = false;
      // what starts depends on what was written: Soul V1 (block inside) or stock
      const m = new TextEncoder().encode("SOULBRD1");
      let at = -1;
      for (let i = 0; i < flash.length - 8 && at < 0; i++) if (m.every((x, j) => flash[i + j] === x)) at = i;
      if (at >= 0) {
        const { fakeKeyboard } = await import("/fake.mjs");
        const { BLOCK_SIZE } = await import("/boardpatch.mjs");
        const fk = fakeKeyboard({ block: flash.slice(at, at + BLOCK_SIZE) });
        soulDev = new Dev(0x1209, 0x0001, "Soul V1 HE", [0xffab], async (dd, q) => {
          if (q[0] === 2) { log.push("soul->updater"); setTimeout(() => { remove(soulDev); add(updater); }, 300); return; }
          dd.reply(await fk(q));
        });
        add(soulDev);
      } else { window.__backToStock = true; add(stockDev); }
    }, 300);
  });
  let fst = null;
  stockDev = new Dev(0x373b, 0x1057, "MAD68 HE", [0x01, 0xff60], async (d, p) => {
    if (p[0] === 0x96 && p[3] === 0x98) { log.push("iap"); setTimeout(() => { remove(stockDev); add(updater); }, 400); return; }
    fst ??= (await import("/fake_stock.mjs")).fakeStock();
    d.reply(fst(p));
  });
  devices.push(stockDev);
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => [...devices], requestDevice: async () => [],
    addEventListener: (t, f) => listeners[t] && listeners[t].push(f),
  } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    downloadStock: async (...a) => (window.__dl = a, { folder: "C:\\x\\stock-backup", files: ["C:\\x\\stock-backup\\Mad68_list.bin"] }),
    readSaved: async () => new Uint8Array(await (await fetch(window.__serve || "/__fake/broken.bin")).arrayBuffer()),
    saveFirmware: async (kind, name, bytes) => { window.__saved.push([kind, name, bytes.length]); return name; },
    saveSettings: async () => "x", saveInfo: async () => "x", onCatcher: () => {}, openCatcher: async () => {}, showFolder: async () => {},
  };
  window.confirm = () => true;
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.route("**/__fake/*.bin", (r) => {
    const f = { "good.bin": good, "broken.bin": broken, "s105c.bin": s105c }[r.request().url().split("/").pop()];
    r.fulfill({ body: fs.readFileSync(f), contentType: "application/octet-stream" });
  });
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForSelector("#devs .dev");
  const card = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/MAD68 HE/.test(card) && /Build Soul for this keyboard/.test(card), "a MAD68 HE (family board) offers Build Soul for this keyboard");

  // 1. the downloaded stock file disagrees with itself -> refused
  await p.click("text=Build Soul for this keyboard");
  await p.waitForSelector("#autobox:not(.hidden) #autolist li");
  let box = (await p.textContent("#autobox")).replace(/\s+/g, " ");
  ok(/can't be set up/.test(box) && /disagree/.test(box) && await p.isDisabled("#autoinstall"), "a stock file whose row pins and ADC order disagree is refused: " + box.slice(0, 160));
  // 2. another keyboard's file -> refused
  await p.setInputFiles("#autofile", s105c);
  await p.waitForFunction(() => /not this keyboard/.test(document.querySelector("#autolist").textContent));
  ok(await p.isDisabled("#autoinstall"), "the MAD68 HE Limited's stock file is refused for the MAD68 HE (different USB IDs)");
  // 3. the right file -> every table agrees
  await p.setInputFiles("#autofile", good);
  await p.waitForFunction(() => /Every table agrees/.test(document.querySelector("#autowhat").textContent));
  box = (await p.textContent("#autobox")).replace(/\s+/g, " ");
  ok(/66 keys/.test(box) && /PB7 PB6/.test(box) && /PA3 PA2 PA0 PA1 PA7/.test(box) && !(await p.isDisabled("#autoinstall")), "its own stock file: 66 keys, reversed columns, swapped rows, Install enabled");
  await (await p.$("#autobox")).screenshot({ path: "/tmp/ui-autobuild.png" });

  // 4. install
  await p.click("#autoinstall");
  await p.waitForSelector("#flashbox:not(.hidden)");
  await p.waitForSelector("#settings:not(.hidden)", { state: "attached", timeout: 60000 });
  await p.waitForSelector("#keytest:not(.hidden)", { timeout: 20000 });
  const saved = await p.evaluate(() => window.__saved);
  ok(saved.some(([k]) => k === "stock") && saved.some(([k, n]) => k === "built" && /^Soul-MAD68-HE-1057-v2.18.bin$/.test(n)), "the stock file and the built file are saved: " + JSON.stringify(saved));
  const flashOk = await p.evaluate(async () => {
    const m = new TextEncoder().encode("SOULBRD1");
    const f = window.__flash;
    for (let i = 0; i < f.length - 8; i++) if (m.every((x, j) => f[i + j] === x)) return { at: i, pid: f[i + 10] | (f[i + 11] << 8), keys: f[i + 14] };
    return null;
  });
  ok(flashOk && flashOk.pid === 0x1057 && flashOk.keys === 66, "the keyboard got Soul V1 with its board block filled in: " + JSON.stringify(flashOk));
  const title = await p.textContent("#devname");
  ok(/MAD68 HE/.test(title), "the program shows the board it was built for: " + title);
  ok(await p.evaluate(() => document.querySelectorAll("#kb .k").length) === 66, "the keyboard picture has the board's 66 keys");
  const devs = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/set up for the MAD68 HE from its own stock firmware/.test(devs) && /Put the stock MadLions firmware back/.test(devs), "home card: Soul set up for this board, one button back to stock");
  await p.waitForFunction(() => /All 66 keys seen/.test(document.querySelector("#keytestcount").textContent), null, { timeout: 30000 });
  ok(true, "key test: every key turned green as the (pretend) keys were pressed");
  await (await p.$("#keytest")).screenshot({ path: "/tmp/ui-keytest.png" });
  await p.screenshot({ path: "/tmp/ui-keytest-page.png" });

  // 5. back to stock in one press
  await p.click("#keytestback");
  await p.waitForFunction(() => window.__backToStock, null, { timeout: 60000 });
  const backOk = await p.evaluate(async () => {
    const f = new Uint8Array(await (await fetch("/__fake/good.bin")).arrayBuffer());
    const n = (f[10] << 24) | (f[11] << 16) | (f[12] << 8) | f[13];
    return f.subarray(14, 14 + n).every((x, i) => x === window.__flash[i]);
  });
  ok(backOk, "Put the stock firmware back wrote exactly the keyboard's own stock image");
  ok((await p.evaluate(() => window.__log)).includes("soul->updater"), "it switched Soul to the updater by itself");
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
