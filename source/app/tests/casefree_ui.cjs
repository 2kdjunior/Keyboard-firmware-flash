// Soul AT32 with no case opening, end to end in the program with pretend
// devices (app/casefreeui.mjs):
//  A. MadLions MAD68 HE V2: save its stock firmware (MadLions' server) ->
//     install Soul AT32 through the MadLions V2 updater -> the key finder
//     opens -> save the whole chip over USB -> put the stock firmware back.
//  B. MonsGeek FUN60 Ultra (RongYuan, model 2307): ask its model -> get the
//     stock firmware from RongYuan's server (a ZIP) -> install Soul AT32
//     through RongYuan's updater -> put the stock firmware back.
//  C. MonsGeek M1 V5 TMR (model 2247, no stock image on the server): no
//     case-free install, the card says why.
//  D. MonsGeek M1 V5 TMR (model 2949, no stock image on the server) with the
//     maker's update file (a pretend ry_upgrade zip from make_ry_packages.py):
//     another model's package is refused, the right one becomes the stock
//     copy -> install Soul AT32 -> put that stock firmware back.
//  E. A board on a WCH CH584M marked RY6602 (model 4039, 3151:502D): only
//     its model number is asked, then nothing is offered.
//  F. Attack Shark X68 HE V2 (39AB:9016, model 4298), a USB ID of its own:
//     nothing goes on without a whole stock copy; another owner's copy (which
//     names the update mode) opens the way; if the keyboard comes back as
//     anything else, nothing is written.
//  G. A keyboard already in RongYuan's update mode (3151:502A, program
//     erased): Install a firmware file takes the maker's update file too.
//  H. Other keyboards plugged in next to the one that is written.
//  I. MAD Light 60 HE: the two Soul AT32 files (devices.mjs `setup`), from the
//     fresh install to the full Soul, and the key finder again.
// The Soul AT32 that starts is the real finder code (sa_bridge).
// usage: node casefree_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
//   ONLY=A-H or ONLY=I runs that half
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");
// The two Soul AT32 files for MadLions keyboards (devices.mjs `setup`)
const S = require("./at32_setup.cjs");

const root = path.resolve(__dirname, "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const bin = process.env.BRIDGE_BIN || "/tmp/sa_bridge_cf";
execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  `${root}/fw/src/soul_at32.c`, `${root}/fw/src/soul_wiring.c`, `${root}/fw/src/soul_finder.c`, `${root}/fw/src/soul_rescue.c`, `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);

function bridge() {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); }
  });
  let chain = Promise.resolve();
  const line = (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); })));
  return { line, close: () => p.stdin.end() };
}

// A RongYuan stock image (from 0x08005000) zipped like RongYuan's server does
const ryStock = (() => {
  const b = Buffer.alloc(0x9000);
  let x = 777;
  for (let i = 0x208; i < b.length; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  b.fill(0, 0, 0x200);
  b.write("AT32F405 8KMKB  ", 0, "latin1");
  b.writeUInt32LE(0x20018000, 0x200); for (const o of [0x204, 0x208, 0x20c]) b.writeUInt32LE(0x08005301, o);
  return b;
})();
// The maker's update packages, made up by make_ry_packages.py, and the stock
// part the Python twin (tools/ry_package.py) gets out of the right one
const fs = require("node:fs");
const pkgDir = fs.mkdtempSync("/tmp/rypkg-ui-");
execFileSync("python3", ["-I", path.join(root, "app/tests/make_ry_packages.py"), pkgDir]);
const PKG_OK = "ID_2949_RY5088_TEST_M1V5 TMR_RY1033_KB_V408_20260101.zip", PKG_OTHER = "ID_2270_RY5088_X68HE_V101.zip";
execFileSync("python3", ["-I", path.join(root, "tools/ry_package.py"), "--dev-id", "2949", "--out", `${pkgDir}/slice.bin`, `${pkgDir}/${PKG_OK}`]);
const pkgSlice = fs.readFileSync(`${pkgDir}/slice.bin`);
const ryZip = execFileSync("python3", ["-c", `import zipfile,io,sys
s=sys.stdin.buffer.read();b=io.BytesIO();z=zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED)
z.writestr('firmwareRFFile.bin',b'r'*64);z.writestr('firmwareFile.bin',s);z.close();sys.stdout.buffer.write(b.getvalue())`], { input: ryStock });

const mock = ({ scenario, ryZipB64, ryStockB64, pkgSliceB64, ml = {} }) => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  window.__log = [];
  const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const bridgeTx = async (out) => {
    const r = await window.__bridge("C " + [...out].map((b) => b.toString(16).padStart(2, "0")).join(""));
    return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16)));
  };
  class Dev {
    constructor(vid, pid, name, cols, h = {}) {
      Object.assign(this, { vendorId: vid, productId: pid, productName: name, opened: false, ls: [], h });
      this.collections = cols.map(([usagePage, usage]) => ({ usagePage, usage }));
    }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    reply(bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.h.report?.(this, new Uint8Array(data)); }
    async sendFeatureReport(id, data) { if (!this.opened) throw new Error("not open"); await this.h.feature?.(this, new Uint8Array(data)); }
    async receiveFeatureReport() { const r = (await this.h.getFeature?.(this)) || new Uint8Array(64); return new DataView(Uint8Array.from(r).buffer); }
  }
  const add = (d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); };
  const drop = (d) => { if (hid.includes(d)) { hid.splice(hid.indexOf(d), 1); L.disconnect.forEach((f) => f({ device: d })); } };
  const later = (ms, f) => setTimeout(f, ms);
  const same = (a, b, n = b.length) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };

  // The chip: what the maker's updater wrote, and a pretend bootloader/calibration
  const chip = new Uint8Array(256 * 1024).fill(0xff);
  for (let i = 0; i < 0x4000; i++) chip[i] = (i * 7) & 255;
  window.__chip = chip;

  // Soul AT32 on the chip, behind vendor `vendor`; LEAVE -> that updater
  async function soulBoots(vendor, toUpdater) {
    const { fakeKeyboard } = await import("/fake.mjs");
    await window.__bridge("B");
    window.__log.push("soul:" + vendor);
    const extra = async (q) => {
      const r = await bridgeTx(q);
      if (q[0] === 0xd8) r[21] = vendor;
      return r;
    };
    const part = () => (vendor === 1 ? window.__part(chip, 0x10000, "ml2") : "");
    (window.__soulParts ||= []).push(part());
    // Its keys are set up: the keyboard as its wiring block says
    let at32 = { numKeys: 110, extra };
    if (ml.keys) {
      const { Keyboard } = await import("/protocol.mjs"), { At32Finder } = await import("/at32finder.mjs"), { decodeBlock } = await import("/at32block.mjs");
      const f = new At32Finder(new Keyboard(bridgeTx, 110)), info = await f.info();
      window.__log.push("keys:" + info.state);
      if (info.state === 1) {
        const blk = decodeBlock(await f.readBlock()), trns = new Array(blk.numKeys).fill(1);
        at32 = { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]], extra };
      }
    }
    const fk = fakeKeyboard({ at32, part });
    const d = new Dev(0x1209, 0x0001, "Soul AT32 HE", [[0xffab, 1]], { report: async (dd, q) => {
      if (q[0] === 1 && ml.keys) { later(50, () => { drop(d); later(300, () => soulBoots(vendor, toUpdater)); }); return; }
      if (q[0] === 0xd7) {
        window.__log.push("leave:" + q[1]);
        if (q[1] === 1) await window.__bridge("M ry");   // Soul's own pages wiped
        later(50, () => { drop(d); later(300, toUpdater); });
        return;
      }
      if (q[0] === 0xe4) {
        const a = (q[1] | (q[2] << 8) | (q[3] << 16) | (q[4] << 24)) >>> 0, n = q[5];
        const r = new Uint8Array(64); r[0] = 0xe4; r.set(chip.subarray(a - 0x08000000, a - 0x08000000 + n), 1);
        window.__reads = (window.__reads || 0) + 1;
        return dd.reply(r);
      }
      dd.reply(await fk(q));
    } });
    add(d);
  }

  if (scenario === "ml2") {
    // A stock file for MadLions' Artery updater (default MAD68 HE V2:
    // 373B:1123 / boot 373B:210E), app at 0x08010000. The program: vector
    // table, handlers, the AT32F405's peripheral addresses in a literal pool
    // (ml.apm: a V1 Geehy APM32 program instead, stack at 0x20020000)
    const { pid = 0x1123, boot = 0x210e, name = "MAD68 HE V2", serve = "good" } = ml;
    const img = new Uint8Array(0x9000), iv = new DataView(img.buffer);
    for (let i = 0x200; i < img.length; i += 2) { img[i] = 0x00; img[i + 1] = 0xbf; }
    for (let i = 0x800; i < img.length; i++) img[i] = (i * 31 + 7) & 255;
    iv.setUint32(0, serve === "apm" ? 0x20020000 : 0x20018000, true); iv.setUint32(4, 0x08010211, true);
    for (let i = 2; i < 64; i++) if (i < 7 || i > 10) iv.setUint32(i * 4, i === 13 ? 0 : 0x08010201, true);
    img.set([0x10, 0xb5], 0x200); img.set([0x10, 0xb5], 0x210);
    [0x40023800, 0x40023c00, 0x40020000, 0x40020800, 0x40012000, 0x40012300, 0x40040000, 0x40026400, 0x40013c00, serve === "apm" ? 0x1fff7a10 : 0x1ffff7e0]
      .forEach((c, i) => iv.setUint32(0x400 + i * 4, c, true));
    const file = new Uint8Array(14 + img.length + 4), dv = new DataView(file.buffer);
    dv.setUint16(0, 0x373b); dv.setUint16(2, pid); dv.setUint16(4, 0x373b); dv.setUint16(6, boot); file[8] = 1; file[9] = 3;
    dv.setUint32(10, img.length); file.set(img, 14);
    let s = 0; for (const b of img) s = (s + b) >>> 0; dv.setUint32(14 + img.length, (0x55555555 - s) >>> 0);
    window.__ml2Stock = img;
    let testBytes = null;
    const stock = () => new Dev(0x373b, pid, name, [[1, 6], [0xff60, 0x61]], { report: async (d, p) => {
      if (p[0] === 0x96 && p[1] === 0x96 && p[2] === 0x96 && p[3] === 0x98) { window.__log.push("to-updater"); later(300, () => { drop(d); if (ml.second) add(new Dev(0x373b, boot, "MadLions updater", [[0xff, 1]], { report: () => { window.__log.push("second"); } })); add(updater()); }); }
    } });
    const updater = () => {
      let pages = 0;
      return new Dev(0x373b, boot, "MadLions updater", [[0xff, 1]], { report: async (d, p) => {
        let acc = 0; for (let i = 0; i < 63; i++) acc |= p[i];
        if (p[0] !== 0xaa || acc !== p[63]) return;
        if (p[1] === 0x02) { pages = (p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]; chip.fill(0xff, 0x10000, 0x10000 + pages * 2048); window.__log.push("erase:" + pages); }
        if (p[1] === 0x03) {
          const a = (((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0) - 0x08000000;
          if (a < 0x10000 || a + p[7] > 0x10000 + pages * 2048) { window.__log.push("bad-addr"); return; }
          chip.set(p.subarray(9, 9 + p[7]), a);
        }
        if (p[1] === 0x03 && window.__cut && ++window.__cut > 400) return;   // stops answering half way
        if (p[1] === 0x01) window.__cut = window.__cut > 400 ? 0 : window.__cut;
        const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
        // the erase is answered once it is done: 33.5 ms a page on the real MAD Light 60 HE
        if (p[1] === 0x02) setTimeout(() => d.reply(r), 33.5 * pages); else d.reply(r);
        if (p[1] === 0x96) later(200, async () => {
          drop(d);
          if (ml.gone) return void window.__log.push("gone");
          const files = window.__soulFiles ??= await Promise.all(ml.files.map(async (f) => new Uint8Array(await (await fetch("/firmware/soul-at32/" + f)).arrayBuffer())));
          if (files.some((f) => same(chip.subarray(0x10000), f))) soulBoots(1, () => add(updater()));
          else if (same(chip.subarray(0x10000), img)) { window.__log.push("stock-back"); add(stock()); }
          else if (same(chip.subarray(0x10000), testBytes ??= new Uint8Array(await (await fetch("/firmware/soul-at32/Soul-AT32-ML2-test-v1.22.0.bin")).arrayBuffer()))) {
            // The start-up test build: Soul comes up, or the updater again after ml.away ms
            window.__log.push("test-build");
            if (ml.away) later(ml.away, () => add(updater())); else soulBoots(1, () => add(updater()));
          }
          else window.__log.push("garbage");
        });
      } });
    };
    if (ml.soulOn) window.__ready = fetch("/firmware/soul-at32/" + ml.soulOn).then((r) => r.arrayBuffer()).then((x) => { chip.set(new Uint8Array(x), 0x10000); return soulBoots(1, () => add(updater())); });
    else add(stock());
    // keyboards that were there all along: a Soul one, and a MadLions one on its stock firmware
    if (ml.gone) { add(new Dev(0x1209, 0x0001, "Soul 68 HE", [[0xffab, 1]])); add(new Dev(0x373b, 0x1057, "MAD68 HE", [[1, 6]])); }
    window.soulDesktop = {
      downloadStock: async (vid, b, n, marks) => {
        window.__log.push(`download:${vid.toString(16)}:${b.toString(16)}`, "marks:" + JSON.stringify(marks));
        return { folder: "C:\\x", files: serve === "none" ? [] : ["C:\\x\\stock_list_v1.03.bin"] };
      },
      readSaved: async () => file,
    };
  } else {
    const RY = { "ry-boot-pkg": [2949, 0x3151, 0x5030], "ry": [2307, 0x3151, 0x5030], "ry-nocloud": [2247, 0x3151, 0x5030], "ry-nocloud-has": [2247, 0x3151, 0x5030], "ry-pkg": [2949, 0x3151, 0x5030], "ry-other": [4039, 0x3151, 0x502d], "ry-39ab": [4298, 0x39ab, 0x9016], "ry-39ab-odd": [4298, 0x39ab, 0x9016] };
    const [model, vid, pid] = RY[scenario];
    const stockSlice = unb64(scenario === "ry-pkg" || scenario === "ry-boot-pkg" ? pkgSliceB64 : ryStockB64);
    let soulSlice = null;
    window.__sent = [];
    const normal = () => {
      let last = null;
      return new Dev(vid, pid, "RongYuan keyboard", [[1, 6], [0xffff, 2]], {
        feature: async (d, f) => {
          last = f;
          window.__sent.push(f[0]);
          if (f[0] === 0x7f && f[1] === 0x55) { window.__log.push("to-updater"); chip.fill(0xff, 0x5000, 0x28000); later(300, () => { drop(d); add(updater()); }); }
          if (f[0] === 0xc5) window.__log.push("isp");
        },
        getFeature: async () => {
          if (last && last[0] === 0x8f) { window.__log.push("infor"); return [0x8f, model & 255, model >> 8, 0, 0, 0, 0, 6, 3]; }
          return new Uint8Array(64);
        },
      });
    };
    const updater = () => {
      let count = 0, got = 0, sum = 0, ack = null;
      return new Dev(0x3151, scenario === "ry-39ab-odd" ? 0x502b : 0x502a, "RongYuan updater", [[0xff01, 1]], {
        feature: async (d, f) => {
          window.__wrote = true;
          if (f[0] === 0xba && f[1] === 0xc0) { count = f[2] | (f[3] << 8); got = 0; sum = 0; return; }
          if (f[0] === 0xba && f[1] === 0xc2) {
            const good = (f[4] | (f[5] << 8) | (f[6] << 16)) === (sum & 0xffffff) && got === count;
            ack = [0xab, 0xc2, 0, 0, good ? 0x55 : 0xaa];
            if (good) later(300, async () => {
              drop(d);
              soulSlice ??= new Uint8Array(await (await fetch("/firmware/soul-at32/Soul-AT32-RY-v1.22.0.bin")).arrayBuffer());
              const at = chip.subarray(0x5000);
              if (same(at, soulSlice)) soulBoots(2, () => { chip.fill(0xff, 0x5000, 0x28000); add(updater()); });
              else if (same(at, stockSlice)) { window.__log.push("stock-back"); add(normal()); }
              else window.__log.push("garbage");
            });
            return;
          }
          for (const x of f) sum += x;
          chip.set(f.subarray(0, Math.min(64, 0x28000 - 0x5000 - got * 64)), 0x5000 + got * 64); got++;
        },
        getFeature: async () => ack,
      });
    };
    if (scenario === "ry-boot-pkg") add(updater()); else add(normal());
    window.soulDesktop = {
      ryCloud: async (id) => {
        window.__log.push("cloud:" + id);
        if (scenario === "ry-nocloud") throw new Error(`RongYuan's server has no firmware for model ${id} (HTTP 404).`);
        return { bytes: unb64(ryZipB64), version: "v306", file: "x/fw.zip" };
      },
    };
    window.__ryStock = stockSlice;
  }
  Object.assign(window.soulDesktop, {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async (kind, name, bytes) => { (window.__saved ||= []).push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup"; },
    saveInfo: async (name, text) => { (window.__info ||= []).push(text); return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  });
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await window.__ready, [...hid]), requestDevice: async () => [], addEventListener: (t, f) => L[t] && L[t].push(f) } });
  window.__asks = []; window.confirm = (t) => { window.__asks.push(t); return true; };
  // What the page said, and the wizard's screens, one after the other
  window.__said = []; window.__screens = [];
  addEventListener("DOMContentLoaded", () => new MutationObserver(() => {
    const t = document.querySelector("#status")?.textContent, s = document.querySelector("#addkb [data-screen]")?.dataset.screen;
    if (t && window.__said.at(-1) !== t) window.__said.push(t);
    if (s && window.__screens.at(-1) !== s) window.__screens.push(s);
  }).observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["data-screen"] }));
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const br = bridge();
  const b = await chromium.launch();
  // SHOTS=DIR node casefree_ui.cjs   also saves the guide's pictures in DIR:
  // the keyboard card, with a red ring round the button to press
  const SHOTS = process.env.SHOTS;
  const shot = async (p, name, button) => {
    if (!SHOTS) return;
    await p.evaluate((t) => { const e = [...document.querySelectorAll("#home .dev button")].find((x) => x.textContent.startsWith(t)); if (e) { e.dataset.ring = "1"; e.style.outline = "3px solid #ff3b3b"; e.style.outlineOffset = "2px"; } }, button || "\u0000");
    await (await p.$("#home .dev")).screenshot({ path: `${SHOTS}/${name}` });
    await p.evaluate(() => document.querySelectorAll("[data-ring]").forEach((e) => { e.style.outline = ""; delete e.dataset.ring; }));
  };
  const page = async (scenario, ml = {}, query = "?boxes") => {
    await br.line(ml.keys ? "M ml60" : "M ry");
    const p = await b.newPage({ viewport: { width: 1180, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") p.errs.push(m.text()); });
    await p.exposeFunction("__bridge", (l) => br.line(l));
    await S.serve(p);
    await p.addInitScript(S.mock);
    await p.addInitScript(mock, { scenario, ml: { files: [S.file("ml2"), S.file("ml2", "setup")], ...ml }, ryZipB64: ryZip.toString("base64"), ryStockB64: ryStock.toString("base64"), pkgSliceB64: pkgSlice.toString("base64") });
    await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/" + query);
    return p;
  };
  const text = async (p, sel) => (await p.textContent(sel)).replace(/\s+/g, " ");
  const waitStatus = (p, re, timeout = 60000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source, { timeout });

  const only = process.env.ONLY;   // "A-H" or "I": that half
  if (only !== "I") {
  // A. MadLions MAD68 HE V2
  {
    const p = await page("ml2");
    await p.waitForSelector(".dev.casefree");
    let card = await text(p, ".dev.casefree");
    ok(/MAD68 HE V2/.test(card) && /no case opening/i.test(card) && /First save its stock firmware/.test(card), "MAD68 HE V2: case-free card, stock first");
    ok(await p.isDisabled(".dev.casefree >> text=2. Install Soul AT32 (no case opening)"), "Install locked until the stock firmware is saved");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-cf-ml2-start.png" });
    await shot(p, "29-no-case-madlions.png", "1. Save the stock firmware");
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /Saved the stock firmware 1\.03/);
    ok((await p.evaluate(() => window.__log)).includes("download:373b:210e"), "asked MadLions' server with its update-mode ID 210E");
    ok((await p.evaluate(() => window.__log)).includes('marks:["mad68","Mad68"]'), "under MadLions' own name for it (mad68), then the other case (Mad68)");
    ok(await p.evaluate(() => !!localStorage.getItem("soulhe-cf-stock-1-4387")), "stock file kept in the program (and Documents)");
    await p.waitForSelector(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])");
    card = await text(p, ".dev.casefree");
    ok(/stock firmware 1\.03 is saved/.test(card), "card says the stock firmware is saved");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-cf-ml2-saved.png" });
    await shot(p, "30-no-case-saved.png", "Install Soul AT32 (no case opening)");
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    const log = await p.evaluate(() => window.__log);
    ok(log.includes("to-updater") && log.includes("soul:1") && !log.includes("bad-addr"), "stock -> MadLions updater -> Soul AT32 started: " + log.join(","));
    ok(log.some((l) => l === `erase:${Math.ceil(S.bytes("ml2", "setup").length / 2048)}`), "updater told to erase the image's pages (2 KB each)");
    ok((await p.textContent("#devname")) === "Soul AT32 (not set up)", "Soul AT32 is up, the key finder is next");
    ok((await p.evaluate(() => window.__soulParts.join())) === "setup", "it is the setup file: the one with the key finder");
    ok(await p.evaluate(() => { for (let i = 0; i < 0x10000; i++) if (window.__chip[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; return true; }), "nothing below 0x08010000 (bootloader, EasyFlash) was written");
    card = await text(p, "#devs .dev");
    ok(/MadLions updater/.test(card) && /Put the stock MadLions firmware back/.test(card) && /Save a copy of the whole chip/.test(card), "Soul card: back to stock, update mode, whole-chip copy");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-cf-ml2-soul.png" });
    await shot(p, "31-no-case-soul-on.png", "Put the stock MadLions firmware back");
    await p.click("#devs .dev >> text=Save a copy of the whole chip");
    await waitStatus(p, /Saved the whole chip \(256 KB, read twice and matched\)/, 120000);
    ok(await p.evaluate(() => window.__saved.some((s) => s.size === 256 * 1024)), "whole chip saved (read twice over USB)");
    await p.click("#devs .dev >> text=Put the stock MadLions firmware back");
    await waitStatus(p, /stock MadLions firmware is back/);
    const log2 = await p.evaluate(() => window.__log);
    ok(log2.includes("leave:1") && log2.includes("stock-back"), "Soul wiped its own pages, the updater took the stock file, the stock keyboard is back");
    ok(await p.evaluate(() => { const s = window.__ml2Stock, c = window.__chip; for (let i = 0; i < s.length; i++) if (c[0x10000 + i] !== s[i]) return false; return true; }), "the stock image is back at 0x08010000, byte for byte");
    ok(p.errs.length === 0, "MadLions: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // B. MonsGeek FUN60 Ultra (RongYuan model 2307)
  {
    const p = await page("ry");
    await p.waitForSelector(".dev.casefree");
    let card = await text(p, ".dev.casefree");
    ok(/Check which model it is/.test(card) && !(await p.evaluate(() => window.__log.length)), "RongYuan: nothing sent until Check which model it is");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    try { await p.waitForSelector(".dev.casefree >> text=1. Get the stock firmware (RongYuan's server)", { timeout: 8000 }); }
    catch (e) { console.log("CARD:", await text(p, ".dev.casefree"), "\nLOG:", await p.evaluate(() => JSON.stringify(window.__log)), "\nSTATUS:", await p.evaluate(() => document.querySelector("#status")?.textContent)); throw e; }
    card = await text(p, ".dev.casefree");
    ok(/MonsGeek FUN60 Ultra \(model 2307, firmware v306\)/.test(card), "model 2307 = MonsGeek FUN60 Ultra, firmware v306");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-cf-ry-model.png" });
    await shot(p, "32-no-case-rongyuan.png", "1. Get the stock firmware");
    await p.click(".dev.casefree >> text=1. Get the stock firmware (RongYuan's server)");
    await waitStatus(p, /Saved the stock firmware v306/);
    ok((await p.evaluate(() => window.__log)).includes("cloud:2307"), "asked RongYuan's server for model 2307 (ZIP unpacked, checked)");
    await p.waitForSelector(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])");
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    const log = await p.evaluate(() => window.__log);
    ok(log.includes("isp") && log.includes("to-updater") && log.includes("soul:2"), "ISP, enter update mode, RongYuan updater, Soul AT32 started: " + log.join(","));
    ok(await p.evaluate(() => { const c = window.__chip; for (let i = 0; i < 0x5000; i++) if (c[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; for (let i = 0x28000; i < c.length; i++) if (c[i] !== 0xff) return false; return true; }), "nothing written outside 0x08005000-0x08027FFF (bootloader, settings, calibration)");
    card = await text(p, "#devs .dev");
    ok(/RongYuan updater/.test(card) && /Put the stock RongYuan firmware back/.test(card), "Soul card: back to stock through RongYuan's updater");
    await p.click("#devs .dev >> text=Put the stock RongYuan firmware back");
    await waitStatus(p, /stock firmware is back/);
    const log2 = await p.evaluate(() => window.__log);
    ok(log2.includes("leave:1") && log2.includes("stock-back"), "Soul -> RongYuan updater -> stock firmware back");
    ok(await p.evaluate(() => { const s = window.__ryStock, c = window.__chip; for (let i = 0; i < s.length; i++) if (c[0x5000 + i] !== s[i]) return false; return true; }), "the stock image is back at 0x08005000, byte for byte");
    ok(p.errs.length === 0, "RongYuan: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // C. A RongYuan model with no stock image on the server: no case-free install
  {
    const p = await page("ry-nocloud");
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    await p.waitForFunction(() => /no stock firmware/.test(document.querySelector(".dev.casefree").textContent));
    const card = await text(p, ".dev.casefree");
    ok(/M1 V5 TMR/.test(card) && /no way back/.test(card) && /BOOT pad/.test(card), "M1 V5 TMR: no stock image, so the recovery-mode route instead");
    ok(!/Install Soul AT32 \(no case opening\)/.test(card), "no case-free install button on it");
    ok(/Ask RongYuan's server anyway/.test(card) && /out of date/.test(card), "offers to ask the server anyway (the list may be out of date)");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-cf-ry-nocloud.png" });
    await shot(p, "33-no-case-not-listed.png", null);
    const sent = (await p.evaluate(() => window.__sent)).length;
    await p.click(".dev.casefree button:has-text(\"Ask RongYuan's server anyway\")");
    await waitStatus(p, /still has no stock firmware for the MonsGeek M1 V5 TMR \(model 2247\)/);
    ok((await p.evaluate(() => window.__log)).includes("cloud:2247"), "the server was asked by model number");
    ok((await p.evaluate(() => window.__sent)).length === sent && !(await p.evaluate(() => window.__log)).includes("to-updater"), "nothing sent to the keyboard while asking");
    ok(await p.evaluate(() => !localStorage.getItem("soulhe-cf-stock-2-2247")), "nothing saved when the server has nothing");
    ok(!/Install Soul AT32 \(no case opening\)/.test(await text(p, ".dev.casefree")), "still no install button");
    ok(p.errs.length === 0, "no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // C2. Not on the list, but the server has it now: that copy is the way back
  {
    const p = await page("ry-nocloud-has");
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    await p.waitForSelector(".dev.casefree button:has-text(\"Ask RongYuan's server anyway\")");
    await p.click(".dev.casefree button:has-text(\"Ask RongYuan's server anyway\")");
    await waitStatus(p, /Saved the stock firmware v306/);
    ok(await p.evaluate(() => { const v = JSON.parse(localStorage.getItem("soulhe-cf-stock-2-2247")); return v && v.from === "RongYuan's server" && /asked by model number 2247/.test(v.matchedBy); }), "kept as this model's stock copy, matched by model number");
    ok(!(await p.evaluate(() => window.__log)).includes("to-updater"), "nothing sent to the keyboard yet");
    await p.waitForSelector(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])");
    ok(/stock firmware v306 is saved/.test(await text(p, ".dev.casefree")), "card: the server copy is the way back, install offered");
    ok(p.errs.length === 0, "server copy found: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // C3. Not on the list and no copy anywhere: the owner's own one-way install
  {
    const p = await page("ry-nocloud");
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    const btn = ".dev.casefree button:has-text(\"Install Soul AT32 with no way back\")";
    await p.waitForSelector(btn);
    ok(/accept losing the stock firmware for good/.test(await text(p, ".dev.casefree")), "card: the no-way-back choice is explained");
    // said no at the last check: nothing happens
    await p.evaluate(() => { window.__asks = []; window.confirm = (m) => { window.__asks.push(m); return window.__asks.length < 2; }; });
    await p.click(btn);
    await p.waitForTimeout(500);
    let asks = await p.evaluate(() => window.__asks);
    ok(asks.length === 2 && /NO WAY BACK/.test(asks[0]) && /wireless, the lights and the maker's app/.test(asks[0]) && /never written/.test(asks[0]) && /no undo/.test(asks[1]), "two plain warnings before anything is sent");
    ok(!(await p.evaluate(() => window.__log)).includes("to-updater"), "said no at the last check: nothing sent");
    await p.evaluate(() => { window.__asks = []; window.confirm = (m) => { window.__asks.push(m); return true; }; });
    await p.click(btn);
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    const log = await p.evaluate(() => window.__log);
    ok(log.includes("to-updater") && log.includes("soul:2"), "Soul AT32 installed through RongYuan's updater: " + log.join(","));
    ok(await p.evaluate(() => { const c = window.__chip; for (let i = 0; i < 0x5000; i++) if (c[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; for (let i = 0x28000; i < c.length; i++) if (c[i] !== 0xff) return false; return true; }), "RongYuan's bootloader, settings and calibration not written");
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-cf-installed") || "null")?.oneWay === true || Object.keys(localStorage).some((k) => /installed/.test(k) && /oneWay/.test(localStorage.getItem(k)))), "remembered as installed with no way back");
    const card = await text(p, "#devs .dev");
    ok(!/Put the stock RongYuan firmware back/.test(card) && /Restart in RongYuan's update mode/.test(card), "Soul card: no false put-back button, update mode still reachable");
    ok(p.errs.length === 0, "one-way install: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // D. MAD68 R 10A7 (Artery revision): a board beyond the V2, its own
  //    stock file name, the whole route, nothing below 0x08010000 written
  {
    const p = await page("ml2", { pid: 0x10a7, boot: 0x204e, name: "MAD68 R" });
    await p.waitForSelector(".dev.casefree");
    let card = await text(p, ".dev.casefree");
    ok(/MAD68 R/.test(card) && /First save its stock firmware/.test(card) && !/Tekkusai/.test(card), "MAD68 R: case-free card, stock first");
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /Saved the stock firmware 1\.03/);
    const log0 = await p.evaluate(() => window.__log);
    ok(log0.includes("download:373b:204e") && log0.includes('marks:["mad68r","Mad68r"]'), "asked with update mode 204E under the name mad68r, then Mad68r");
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    const log = await p.evaluate(() => window.__log);
    ok(log.includes("to-updater") && log.includes("soul:1") && !log.includes("bad-addr"), "MAD68 R: stock -> MadLions updater 204E -> Soul AT32 started");
    ok(await p.evaluate(() => { for (let i = 0; i < 0x10000; i++) if (window.__chip[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; return true; }), "MAD68 R: nothing below 0x08010000 written");
    ok(p.errs.length === 0, "MAD68 R: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // D2. The start-up test on the MAD Light 60 HE: goes back to update mode
  //     after 4.6 s (image check), then stock back, then a run where Soul starts
  for (const away of [4600, 0]) {
    const p = await page("ml2", { pid: 0x10f6, boot: 0x2085, name: "MAD Light 60 HE", away });
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /Saved the stock firmware 1\.03/);
    await p.click(".dev.casefree >> text=Start-up test");
    if (away) {
      await waitStatus(p, /Start-up test: Soul started, but its image check failed/);
      const info = await p.evaluate(() => (window.__info || []).join("\n"));
      ok(/start-up test: image/.test(info) && /away from update mode for 4\.[5-9] s/.test(info), "start-up test: 4.6 s away read as a failed image check, log saved");
      const keptStock = await p.evaluate(() => localStorage.getItem("soulhe-cf-stock-1-4342"));
      await p.evaluate(() => localStorage.removeItem("soulhe-cf-stock-1-4342"));
      await p.click(".dev.casefree >> text=Put the stock firmware 1.03 back");
      await waitStatus(p, /missing from this program|stock MadLions firmware is back/);
      ok(/missing from this program/.test(await p.textContent("#status")) && !(await p.evaluate(() => window.__log)).includes("stock-back"), "start-up test: a saved copy that disappeared after the card was drawn is not written");
      await p.evaluate((t) => { localStorage.setItem("soulhe-cf-stock-1-4342", t); window.dispatchEvent(new Event("soulhe-stock-saved")); }, keptStock);
      await p.waitForSelector(".dev.casefree >> text=Put the stock firmware 1.03 back");
      await p.click(".dev.casefree >> text=Put the stock firmware 1.03 back");
      await waitStatus(p, /stock MadLions firmware is back/);
      ok((await p.evaluate(() => window.__log)).includes("stock-back"), "start-up test: stock goes back from update mode");
    } else {
      await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
      ok((await p.evaluate(() => window.__log)).includes("soul:1"), "start-up test: Soul started, the key finder is next");
    }
    ok(p.errs.length === 0, "start-up test: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // E. No stock file on MadLions' server (MAD60 Pro 10AD): said plainly, no install offered
  {
    const p = await page("ml2", { pid: 0x10ad, boot: 0x2053, name: "MAD60 Pro", serve: "none" });
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /No stock firmware could be found/);
    await p.waitForFunction(() => /No stock firmware could be found/.test(document.querySelector(".dev.casefree").textContent));
    const card = await text(p, ".dev.casefree");
    ok(/no way back/.test(card) && /not offered/.test(card) && !/Install Soul AT32/.test(card), "MAD60 Pro, no stock file: the card says so, no install button");
    ok(/Choose the stock firmware file/.test(card), "it can still take a stock file the owner has");
    ok((await p.evaluate(() => window.__log)).includes('marks:["mad60","Mad60"]'), "MAD60 Pro: tried mad60, then Mad60");
    ok(!(await p.evaluate(() => window.__log)).includes("to-updater"), "nothing was sent to the keyboard");
    ok(p.errs.length === 0, "no stock file: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // F. A stock file that is not for the AT32F405 (a V1 APM32 program in a
  //    MAD60 HE RGB (ISO) 1202 file): refused plainly, no install offered
  {
    const p = await page("ml2", { pid: 0x1202, boot: 0x2195, name: "MAD60 HE RGB (ISO)", serve: "apm" });
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /not for the chip Soul AT32 is built for/);
    await p.waitForFunction(() => /not for the chip Soul AT32 is built for/.test(document.querySelector(".dev.casefree").textContent));
    const card = await text(p, ".dev.casefree");
    ok(!/Install Soul AT32/.test(card) && /Nothing was written/.test(card), "1202 with an APM32 program: refused, no install button");
    ok(await p.evaluate(() => !localStorage.getItem("soulhe-cf-stock-1-4610") && !(window.__saved || []).length), "that file was not kept as the way back");
    ok(!(await p.evaluate(() => window.__log)).includes("to-updater"), "nothing was sent to the keyboard");
    ok(p.errs.length === 0, "not AT32F405: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // D. M1 V5 TMR 2949 with the maker's update file
  const choose = async (p, button, file) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser", { timeout: 10000 }), p.click(button)]);
    await fc.setFiles({ name: file, mimeType: "application/zip", buffer: fs.readFileSync(`${pkgDir}/${file}`) });
  };
  {
    const p = await page("ry-pkg");
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    await p.waitForSelector(".dev.casefree >> text=I have a stock file for it…");
    let card = await text(p, ".dev.casefree");
    ok(/M1 V5 TMR \(model 2949/.test(card) && /no stock firmware/.test(card) && /update file/.test(card) && /BOOT pad/.test(card), "2949: no server copy; the card offers the maker's update file, or recovery mode");
    ok(!/Install Soul AT32 \(no case opening\)/.test(card), "no install button before a stock copy is saved");
    await shot(p, "34-no-case-update-file.png", "I have a stock file for it");
    await choose(p, ".dev.casefree >> text=I have a stock file for it…", PKG_OTHER);
    await waitStatus(p, /for model 2270, not this keyboard \(model 2949\)/);
    ok(await p.evaluate(() => !localStorage.getItem("soulhe-cf-stock-2-2949")), "another model's package refused, nothing saved");
    await p.waitForSelector(".dev.casefree >> text=I have a stock file for it…");
    await choose(p, ".dev.casefree >> text=I have a stock file for it…", PKG_OK);
    await waitStatus(p, /Found the stock firmware v408 for the MonsGeek M1 V5 TMR/);
    const st = await p.textContent("#status");
    ok(/going by the package's name/.test(st) && /Nothing in the file was run/.test(st), "the right package: matched by its name, nothing run");
    ok(await p.evaluate(() => { const v = JSON.parse(localStorage.getItem("soulhe-cf-stock-2-2949")); return v.matchedBy === "the package's name" && v.from === "the maker's update file"; }), "kept as this model's stock copy, like a server copy");
    ok(await p.evaluate(() => window.__saved.some((x) => x.kind === "stock" && /RongYuan-2949-stock-v408/.test(x.name))), "also saved in Documents\\Soul HE\\stock-backup");
    await p.waitForSelector(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])");
    card = await text(p, ".dev.casefree");
    ok(/stock firmware v408 is saved \(from the maker's update file\)/.test(card), "card: stock copy from the maker's update file is saved");
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    ok((await p.evaluate(() => window.__log)).includes("soul:2"), "Soul AT32 installed through RongYuan's updater");
    ok(await p.evaluate(() => { const c = window.__chip; for (let i = 0; i < 0x5000; i++) if (c[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; return true; }), "the bootloader area was not written (the package's bootloader is never used)");
    await p.click("#devs .dev >> text=Put the stock RongYuan firmware back");
    await waitStatus(p, /stock firmware is back/);
    ok((await p.evaluate(() => window.__log)).includes("stock-back"), "the stock firmware from the update file went back");
    ok(await p.evaluate(() => { const s = window.__ryStock, c = window.__chip; for (let i = 0; i < s.length; i++) if (c[0x5000 + i] !== s[i]) return false; return true; }), "it is at 0x08005000 byte for byte as the Python twin read it");
    ok(p.errs.length === 0, "update file: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // E. A WCH CH584M (marked RY6602) on 3151:502D
  {
    const p = await page("ry-other");
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    await p.waitForFunction(() => /not an Artery AT32 chip/.test(document.querySelector(".dev.casefree").textContent));
    const card = await text(p, ".dev.casefree");
    ok(/model 4039/.test(card) && /WCH CH584M \(marked RY6602\)/.test(card) && /Soul can't go on it/.test(card), "model 4039: a WCH CH584M (marked RY6602), refused in a plain sentence");
    const st = await text(p, ".dev.casefree .st"), buttons = await text(p, ".dev.casefree .row");
    ok(!/Install Soul AT32|update file|Check which/.test(buttons) && !/BOOT pad/.test(st), "no install, no update file, no recovery steps: " + buttons);
    ok(JSON.stringify(await p.evaluate(() => window.__sent)) === JSON.stringify([0x8f]), "only the model number was asked (0x8F), nothing else sent");
    ok(p.errs.length === 0, "ry6602: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // F. 39AB:9016 (X68 HE V2): a whole copy from another owner
  const whole = Buffer.alloc(0x40000, 0xff);
  for (let i = 0; i < 0x4800; i++) whole[i] = (i * 7) & 0x0f;
  whole.writeUInt32LE(0x20018000, 0); for (const o of [4, 8, 12]) whole.writeUInt32LE(0x08000201, o);
  Buffer.from("1201320216405131" + "2a50" + "2c010102", "hex").copy(whole, 0x36a5);
  ryStock.copy(whole, 0x5000);
  const give = async (p, name, buffer) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser", { timeout: 10000 }), p.click(".dev.casefree >> text=I have a stock file for it…")]);
    await fc.setFiles({ name, mimeType: "application/octet-stream", buffer });
  };
  for (const scenario of ["ry-39ab", "ry-39ab-odd"]) {
    const p = await page(scenario);
    await p.waitForSelector(".dev.casefree");
    await p.click(".dev.casefree button:has-text('Check which model it is')");
    await p.waitForFunction(() => /model 4298/.test(document.querySelector(".dev.casefree .st").textContent));
    const st = await text(p, ".dev.casefree .st"), buttons = await text(p, ".dev.casefree .row");
    ok(/X68 HE V2 \(model 4298/.test(st) && /whole stock copy is needed/.test(st) && /BOOT pad/.test(st) && !/Install/.test(buttons), "39AB, model 4298: a whole stock copy first, no install and no no-way-back choice: " + buttons);
    ok(JSON.stringify(await p.evaluate(() => window.__sent)) === JSON.stringify([0x8f]), "only the model number was asked");
    await give(p, "RongYuan-4298-stock-v306.bin", whole.subarray(0x5000, 0xe000));
    await waitStatus(p, /only the keyboard's program/);
    ok(await p.evaluate(() => !localStorage.getItem("soulhe-cf-stock-2-4298")), "a program-only copy: refused, nothing saved");
    await p.waitForSelector(".dev.casefree >> text=I have a stock file for it…");
    await p.evaluate(() => { window.__asked = []; window.confirm = (t) => { window.__asked.push(t); return true; }; });
    await give(p, "AT32-stock-256KB.bin", whole);
    await waitStatus(p, /what you said about it/);
    ok(await p.evaluate(() => /does not say which model/.test(window.__asked[0])), "a copy with no model name: the owner is asked where it came from");
    ok(await p.evaluate(() => { const v = JSON.parse(localStorage.getItem("soulhe-cf-stock-2-4298")); return v.boot.vid === 0x3151 && v.boot.pid === 0x502a && v.size === 0x40000; }), "kept whole, with the update mode it names");
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    if (scenario === "ry-39ab") {
      await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
      ok((await p.evaluate(() => window.__log)).includes("soul:2"), "39AB: Soul AT32 installed through the update mode the copy named");
      await p.click("#devs .dev >> text=Put the stock RongYuan firmware back");
      await waitStatus(p, /stock firmware is back/);
      ok((await p.evaluate(() => window.__log)).includes("stock-back"), "39AB: the other owner's copy went back on (program part only)");
    } else {
      await waitStatus(p, /did not come back in RongYuan's update mode/, 30000);
      ok(!(await p.evaluate(() => window.__wrote)), "it came back under another ID: nothing was written to it");
    }
    ok(p.errs.length === 0, `${scenario}: no page errors ` + JSON.stringify(p.errs));
    await p.close();
  }
  // G. In RongYuan's update mode: the maker's update file installs from there
  {
    const p = await page("ry-boot-pkg");
    await p.waitForSelector(".dev.casefree >> text=Install a firmware file…");
    ok(/update mode/.test(await text(p, ".dev.casefree .st")), "502A: in RongYuan's update mode");
    await choose(p, ".dev.casefree >> text=Install a firmware file…", PKG_OK);
    await waitStatus(p, /stock firmware is back/);
    ok((await p.evaluate(() => window.__log)).includes("stock-back"), "the maker's update file went on from update mode");
    ok(await p.evaluate(() => { const s = window.__ryStock, c = window.__chip; for (let i = 0; i < s.length; i++) if (c[0x5000 + i] !== s[i]) return false; for (let i = 0; i < 0x5000; i++) if (c[i] !== (i < 0x4000 ? (i * 7) & 255 : 0xff)) return false; return true; }), "its program part at 0x08005000 byte for byte, the bootloader area untouched");
    ok(p.errs.length === 0, "update mode: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // H. Other keyboards next to it
  for (const [ml, re, what] of [[{ gone: true }, /Written\. If Soul does not show up/, "a Soul and a MadLions keyboard were there all along, this one never starts: not called done"],
    [{ second: true }, /Two keyboards are in update mode\. Unplug the other one/, "two updaters turn up: nothing is written to either"]]) {
    const p = await page("ml2", ml);
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /Saved the stock firmware 1\.03/);
    await p.locator(".dev.casefree button:not([disabled])", { hasText: "Install Soul AT32 (no case opening)" }).click();
    await waitStatus(p, new RegExp(`${re.source}|Soul AT32 is on|came back`), 90000).catch(() => {});
    const log = await p.evaluate(() => window.__log);
    ok(re.test(await text(p, "#status")) && !log.includes("second") && log.some((l) => /^erase/.test(l)) === !!ml.gone, `H: ${what} ${await text(p, "#status")}`);
    await p.close();
  }
  }

  // I. The two files on a MAD Light 60 HE, whose key map is ready made: the setup
  //    file, the keys, and the everyday file by itself; the keys again; that
  //    last step cut off. Then the same in the wizard
  if (only !== "A-H") {
    const { READY_MAPS, mapKeys } = await import("../at32maps.mjs");
    const map = READY_MAPS[0], keys = mapKeys(map), light = { pid: 0x10f6, boot: 0x2085, name: "MAD Light 60 HE", keys: true };
    const checkKeys = async (p) => {
      await p.click("#fmap");
      for (const l of map.check) {
        await p.waitForFunction((x) => document.querySelector("#fask")?.textContent === `Press ${x} all the way down, then let go.`, l, { timeout: 15000 });
        const s = keys.find((k) => k.label === l).site, before = await p.textContent("#fask");
        for (let hold = 170; ; hold *= 2) {
          await br.line(`P ${s} 100`); await p.waitForTimeout(hold); await br.line(`P ${s} 0`);
          if (await p.waitForFunction((t) => document.querySelector("#fask")?.textContent !== t, before, { timeout: 4 * hold + 1500 }).then(() => true, () => false)) break;
          if (hold > 3000) throw new Error(`${l} pressed five times and not seen`);
        }
      }
    };
    const parts = (p) => p.evaluate(() => window.__soulParts.join());
    const wait = async (p, re, ms) => { try { await waitStatus(p, re, ms); } catch { throw new Error(`I: waited for ${re}, status: ${await text(p, "#status")}; log ${await p.evaluate(() => window.__log.join())}`); } };
    const press = (p, re) => p.evaluate((r) => [...document.querySelectorAll("#devs .dev button")].find((b) => new RegExp(r).test(b.textContent)).click(), re);
    let p = await page("ml2", light);
    await p.click(".dev.casefree >> text=1. Save the stock firmware");
    await waitStatus(p, /Saved the stock firmware 1\.03/);
    await p.click(".dev.casefree >> text=Install Soul AT32 (no case opening)");
    await p.waitForSelector("#finderbox:not(.hidden) #fmap", { timeout: 30000 });
    await checkKeys(p);
    await p.waitForFunction(() => window.__said.some((t) => /^Done: the full Soul AT32 .* Your keys and settings stayed on it\.$/.test(t)), null, { timeout: 60000 });
    ok(await p.evaluate(() => window.__said.includes("Your keys are set up. Now the full Soul goes on: about 20 seconds, leave the keyboard plugged in.")), "I: the keys are checked, and it says that the full Soul goes on now");
    ok(await parts(p) === "setup,setup,everyday" && (await p.evaluate(() => window.__log)).filter((l) => /^(leave|keys)/.test(l)).join() === "keys:0,keys:1,leave:0,keys:1", "I: setup file, keys, everyday file with the same keys: " + await parts(p) + " " + await p.evaluate(() => window.__log.join()));
    ok(await p.isHidden("#updbar") && await p.textContent("#devname") === "MAD Light 60 HE", "I: nothing is left to put on");
    await p.waitForFunction(() => /The lights are on/.test(document.querySelector("#status").textContent), null, { timeout: 20000 });
    ok(true, "I: the lights come on after that");
    // The keys again: asked once, and the setup file goes on first
    await p.evaluate(() => { window.__asks = []; });
    await press(p, "^Forget the wiring");
    await p.waitForSelector("#finderbox:not(.hidden) #fmap", { timeout: 60000 });
    const asked = await p.evaluate(() => window.__asks);
    ok(asked.length === 1 && /setup version of Soul/.test(asked[0]) && (await parts(p)).endsWith(",everyday,setup"), "I: find the keys again: asked once, the setup file first");
    await p.evaluate(() => { window.__cut = 1; });
    await checkKeys(p);
    await wait(p, /^Your keys are saved on the keyboard, but the full Soul is not on yet, and the keyboard does not type until it is\./);
    await p.waitForSelector("#devs .dev button >> text=/^Install Soul AT32 [\\d.]+$/", { timeout: 15000 });
    ok(await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem("soulhe-cf-soul-parts"))).join()) === "everyday", "I: cut off half way: which file it was getting is kept");
    await press(p, "^Install Soul AT32");
    await wait(p, /^Done: Soul AT32 .* is on the keyboard/);
    ok((await parts(p)).endsWith(",setup,setup,everyday") && await p.textContent("#devname") === "MAD Light 60 HE", "I: Install puts the everyday file on, and the keys work: " + await parts(p));
    ok(p.errs.length === 0, "I: no page errors " + JSON.stringify(p.errs));
    await p.close();

    // The key finder on an everyday file that knows no keys
    p = await page("ml2", { ...light, soulOn: S.file("ml2") });
    await p.waitForSelector("#finderbox:not(.hidden) #fstart", { timeout: 30000 });
    ok(await p.isHidden("#freport"), "I: the everyday file has no key finder: no finder report either");
    await p.selectOption("#fshape", "60fn"); await p.fill("#fname", "Desk");
    await p.evaluate(() => { window.confirm = (t) => { window.__asks.push(t); return false; }; });
    await p.click("#fstart"); await p.waitForFunction(() => window.__asks.length === 1);
    ok((await p.evaluate(() => window.__log.join())) === "soul:1,keys:0" && await p.isEnabled("#fstart"), "I: No: nothing is sent, and Start is still there");
    await p.evaluate(() => { window.confirm = (t) => { window.__asks.push(t); return true; }; });
    await p.click("#fstart");
    await p.waitForFunction(() => /^Press Esc/.test(document.querySelector("#fask")?.textContent), null, { timeout: 90000 });
    ok(await parts(p) === "everyday,setup" && (await p.evaluate(() => window.__asks.length)) === 2 && await p.inputValue("#fshape") === "60fn" && await p.inputValue("#fname") === "Desk", "I: Yes: the setup file goes on, and the finder starts by itself with the same shape and name");
    ok(p.errs.length === 0, "I: no page errors " + JSON.stringify(p.errs));
    await p.close();
    // but a ready-made key map goes straight on
    p = await page("ml2", { ...light, soulOn: S.file("ml2") });
    await p.waitForSelector("#finderbox:not(.hidden) #fmap", { timeout: 30000 });
    await checkKeys(p);
    await wait(p, /The lights are on/);
    ok(await parts(p) === "everyday,everyday" && (await p.evaluate(() => window.__asks.length)) <= 1, "I: a ready-made key map goes on the everyday file as it is");
    await p.close();

    // In the wizard: its screen stays while the keyboard comes and goes
    for (const cut of [0, 1]) {
      p = await page("ml2", { ...light, soulOn: S.file("ml2", "setup") }, "");
      await p.waitForSelector("#addkb #finderbox:not(.hidden) #fmap:not([disabled])", { timeout: 40000 });
      await p.evaluate((c) => { window.__cut = c; window.__screens = ["finder"]; }, cut);
      await checkKeys(p);
      if (!cut) {
        await p.waitForSelector('#addkb [data-screen="keys"]', { timeout: 90000 });
        ok(await parts(p) === "setup,setup,everyday" && (await p.evaluate(() => window.__screens.join())) === "finder,keys", "I: wizard: the full Soul goes on while the key finder's screen stays, then every key is checked: " + await p.evaluate(() => window.__screens.join()));
      } else {
        await wait(p, /the keyboard does not type until it is/);
        const go = p.locator("#devs .dev button", { hasText: /^Install Soul AT32 [\d.]+$/ });
        await go.waitFor({ timeout: 15000 });
        ok(true, "I: wizard, cut off: the keyboard's card shows, with the button that puts it on");
        await go.click();
        await p.waitForFunction(() => window.__soulParts.at(-1) === "everyday" && /^Done: Soul AT32/.test(document.querySelector("#status").textContent), null, { timeout: 60000 });
        ok(true, "I: wizard, cut off: that puts the everyday file on");
      }
      ok(p.errs.length === 0, "I: wizard: no page errors " + JSON.stringify(p.errs));
      await p.close();
    }
  }
  fs.rmSync(pkgDir, { recursive: true, force: true });
  await b.close();
  br.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
