// The program's "Your keyboard" page end to end, with pretend USB devices:
// a stock MAD68 HE Limited -> the MadLions updater -> the Soul firmware.
// usage: node install_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
const mock = () => {
  const listeners = { connect: [], disconnect: [] };
  const devices = [];
  const flash = new Uint8Array(0x60000).fill(0xff);
  const log = [];
  window.__flash = flash; window.__log = log;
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
  let erased = false;
  const updater = new Dev(0x373b, 0x2027, "MadLions updater", [0xff], async (d, p) => {
    let acc = 0; for (let i = 0; i < 63; i++) acc |= p[i];
    if (p[0] !== 0xaa || acc !== p[63]) return;
    log.push(p[1]);
    if (p[1] === 0x02) erased = true;
    if (p[1] === 0x03) {
      const addr = ((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0;
      if (!erased) return;
      flash.set(p.subarray(9, 9 + p[7]), addr - 0x08020000);
    }
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
    d.reply(r);
    if (p[1] === 0x96) setTimeout(async () => {
      remove(updater);
      const { fakeKeyboard } = await import("/fake.mjs");
      const fk = fakeKeyboard();
      add(new Dev(0x1209, 0x0001, "Soul 68 HE", [0xffab], async (dd, q) => dd.reply(await fk(q))));
    }, 300);
  });
  const stock = new Dev(0x373b, 0x105c, "MAD68 HE", [0x01, 0xff60], async (d, p) => {
    log.push("iap:" + [...p.slice(0, 4)].map((x) => x.toString(16)).join(" "));
    if (p[0] === 0x96 && p[3] === 0x98) setTimeout(() => { remove(stock); add(updater); }, 400);
  });
  devices.push(stock);
  devices.push(new Dev(0x046d, 0xc08b, "Some mouse", [0xff00], async () => {}));
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => [...devices],
    requestDevice: async () => [],
    addEventListener: (t, f) => listeners[t] && listeners[t].push(f),
  } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    downloadStock: async () => ({ folder: "C:\\Users\\you\\Documents\\Soul HE\\stock-backup", files: ["Mad68_list_v1.01.bin"] }),
  };
  window.confirm = () => true;
};
(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 900 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:8768/");
  await p.waitForSelector(".dev");
  const devs = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/MAD68 HE Limited/.test(devs) && /Supported/.test(devs) && !/mouse/i.test(devs), "finds the stock MAD68 HE Limited, says it is supported, ignores the mouse");
  ok(await p.isHidden("#settings"), "settings stay hidden until a Soul keyboard is connected");
  await p.screenshot({ path: "/tmp/ui-found.png" });
  await p.click("text=Save the stock firmware first");
  await p.waitForTimeout(200);
  ok(/Saved 1 stock file/.test(await p.textContent("#status")), "stock backup button reports where it saved");
  await p.click("text=Install Soul 68 HE 2.03");
  await p.waitForSelector("#flashbox:not(.hidden)");
  await p.waitForTimeout(600);
  await p.screenshot({ path: "/tmp/ui-flashing.png" });
  await p.waitForSelector("#settings:not(.hidden)", { timeout: 60000 });
  await p.waitForTimeout(800);
  const st = await p.textContent("#status");
  ok(/Done: firmware 2.03/.test(st) || /Connected/.test(st), "install finished: " + st);
  const same = await p.evaluate(async () => {
    const f = new Uint8Array(await (await fetch("/firmware/Soul68HE-v2.03.bin")).arrayBuffer());
    const n = (f[10] << 24) | (f[11] << 16) | (f[12] << 8) | f[13];
    const img = f.subarray(14, 14 + n);
    return img.every((x, i) => x === window.__flash[i]);
  });
  ok(same, "the pretend updater received exactly the bundled image");
  const log = await p.evaluate(() => window.__log);
  ok(log[0] === "iap:96 96 96 98" && log[1] === 1 && log[2] === 2 && log.at(-1) === 0x96, "stock -> updater packet, then AA 01, AA 02, data, AA 96");
  const devs2 = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/Soul firmware is on it/.test(devs2), "after install the page shows the Soul firmware and its settings");
  await p.screenshot({ path: "/tmp/ui-done.png", fullPage: false });
  ok(!errs.length, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
