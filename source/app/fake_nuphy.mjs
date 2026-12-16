// A pretend NuPhy Air75 HE for tests (app/nuphy.mjs, app/nuphyui.mjs): the
// stock firmware in normal mode (19F5:6120, interface 1 takes the update-mode
// report) and NuPhy's bootloader in update mode (19F5:6F10), both as WebHID
// HIDDevice look-alikes over a 256 KB pretend chip. The bootloader follows
// open-air75he's docs/BOOTLOADER.md, and also notes everything it should
// never be asked to do (`bad`): a write below 0x08005000 or into the marker
// sector, a changed identity block, ERASE with settings, an unknown command.
import { soulCrc } from "./casefree.mjs";

const ID75 = [0xf5, 0x19, 0x20, 0x61, 0x10, 0x01, 0xf5, 0x08];
const BASE = 0x08000000, APP = 0x5000, ID = 0x20000, FLAG = 0x20800, MARK = 0x3f800, CONFIG = 0x37000;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; b[o + 2] = (v >> 16) & 255; b[o + 3] = (v >>> 24) & 255; };

export class FakeHid {
  constructor(vendorId, productId, productName, cols, onReport = null) {
    Object.assign(this, { vendorId, productId, productName, opened: false, onReport, ls: [] });
    this.collections = cols.map(([usagePage, usage]) => ({ usagePage, usage }));
  }
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
  removeEventListener(t, f) { this.ls = this.ls.filter((x) => x !== f); }
  reply(bytes) {
    const r = new Uint8Array(64); r.set(bytes.slice(0, 64));
    const data = new DataView(r.buffer);
    setTimeout(() => this.ls.slice().forEach((f) => f({ data, reportId: 0, device: this })), 1);
  }
  async sendReport(id, data) {
    if (!this.opened) throw new Error("not open");
    if (this.gone) throw new Error("device gone");
    await this.onReport?.(this, new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data), id);
  }
  async sendFeatureReport() { throw new Error("no feature reports on this interface"); }
  async receiveFeatureReport() { throw new Error("no feature reports on this interface"); }
}

// A NuPhy-style stock file for `pid`'s identity: program, identity block at
// 0x1B000 followed by default settings, flag byte 0x00, up to 0x26FD8
export function makeStockImage(identity = ID75, size = 0x26fd8, seed = 75) {
  const b = new Uint8Array(size).fill(0xff);
  let x = seed;
  for (let i = 8; i < 0x18000; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  put32(b, 0, 0x20004680); put32(b, 4, 0x080052c9);
  b.set(identity, ID - APP);
  b.fill(0, ID - APP + 8, FLAG - APP + 64);
  for (let i = 0x1c000; i < size; i++) b[i] = (i * 13) & 0xff;
  return b;
}

// A Soul build laid out like open-air75he's pack: code from 0x08005000, the
// identity block at 0x1B000, flag 0x50 at 0x1B800 then 63 x 0xFF; a "SOUL"
// header (length, CRC) after the vector table
export function makeSoulImage({ identity = ID75, code = 0xa000, flag = 0x50, vendor = 3 } = {}) {
  const b = new Uint8Array(FLAG - APP + 64).fill(0xff);
  for (let i = 8; i < code; i++) b[i] = (i * 31 + 7) & 0x7f;
  put32(b, 0, 0x20018000); put32(b, 4, 0x08005201);
  b.set(identity, ID - APP);
  b[FLAG - APP] = flag;
  const h = 0x188;
  put32(b, h, 0x4c554f53); put32(b, h + 4, code); put32(b, h + 8, 0); put32(b, h + 12, vendor);
  const words = new Uint32Array(code / 4);
  for (let i = 0; i < words.length; i++) words[i] = le32(b, i * 4);
  put32(b, h + 8, soulCrc(words, h / 4 + 1, h / 4 + 2));
  return b;
}

// plug(dev) / unplug(dev): the test's navigator.hid. onApp(kind, bytes):
// what starts after SUCCESS ("soul" | "stock" | "other"); return a device
// to plug (or null).
export function fakeNuphy({ plug, unplug, stockImage = makeStockImage(), soulImage = null, onApp = null, later = (ms, f) => setTimeout(f, ms) } = {}) {
  const mem = new Uint8Array(256 * 1024).fill(0xff);
  for (let i = 0; i < APP; i++) mem[i] = (i * 7 + 3) & 255;          // NuPhy's bootloader
  mem.set(stockImage, APP);
  for (let i = CONFIG; i < MARK; i++) mem[i] = (i * 5) & 255;         // settings the keyboard keeps
  mem[MARK + 2] = 0xbc; mem[MARK + 3] = 0xfa;
  const bootCopy = mem.slice(0, APP), markCopy = mem.slice(MARK);
  const log = [], bad = [], sent = [];
  let normal = [], update = null;

  function plugNormal() {
    const kb = new FakeHid(0x19f5, 0x6120, "NuPhy Air75 HE", [[0x0001, 0x06]]);
    const if1 = new FakeHid(0x19f5, 0x6120, "NuPhy Air75 HE", [[0x0001, 0x00]], (d, p) => {
      log.push("stock-report:" + [...p.subarray(0, 9)].map((x) => x.toString(16).padStart(2, "0")).join(""));
      if (p.length >= 9 && [0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01].every((v, i) => p[i] === v)) {
        log.push("enter");
        mem.fill(0xff, FLAG, FLAG + 0x800);    // the firmware erases the flag sector and resets
        later(50, () => { normal.forEach((x) => { x.gone = true; unplug(x); }); normal = []; later(250, plugUpdate); });
      }
    });
    normal = [kb, if1];
    normal.forEach(plug);
  }

  function plugUpdate() {
    let staying = (mem[FLAG] & 1) === 1;
    if (staying) mem[FLAG] = 0xfe;           // one-shot: the bootloader clears the bit
    const d = new FakeHid(0x19f5, 0x6f10, "NuPhy IAP", [[0xff00, 0x01]], (dd, p) => {
      sent.push(p[0]);
      const ok = () => dd.reply([0, 0]), no = (r) => dd.reply([1, r]);
      const n = p[1], off = le32(p, 2), a = APP + off;
      switch (p[0]) {
        case 0x81:
          if (p[6] !== 0) bad.push("erase-settings");
          mem.fill(0xff, APP, CONFIG);
          mem.fill(0xff, MARK, MARK + 4);
          log.push("erase"); return ok();
        case 0x80:
          if (a < APP || a + n > MARK || n > 32) { bad.push(`write-outside:${(BASE + a).toString(16)}`); return no(1); }
          for (let i = 0; i < n; i++) {
            if (a + i >= ID && a + i < ID + 8 && p[6 + i] !== ID75[a + i - ID]) bad.push("identity-changed");
            if (a + i < APP || a + i >= MARK) bad.push("protected");
            mem[a + i] &= p[6 + i];
          }
          return ok();
        case 0x82:
          if (a < APP || a + n > MARK) { bad.push(`verify-outside:${(BASE + a).toString(16)}`); return no(1); }
          for (let i = 0; i < n; i++) if (mem[a + i] !== p[6 + i]) { log.push("verify-bad:" + (BASE + a).toString(16)); return no(2); }
          return ok();
        case 0x83:
          mem[MARK + 2] = 0xbc; mem[MARK + 3] = 0xfa; log.push("end"); return ok();
        case 0x84:
          log.push("success");
          later(30, () => { dd.gone = true; unplug(dd); update = null; later(250, () => boot(true)); });
          return;
        default:
          bad.push("unknown:" + p[0].toString(16));
      }
    });
    update = d;
    plug(d);
  }

  const same = (img) => img && img.every((v, i) => mem[APP + i] === v);
  async function boot(ignoreFlag = false) {
    const idOk = ID75.every((v, i) => mem[ID + i] === v), markOk = mem[MARK + 2] === 0xbc && mem[MARK + 3] === 0xfa;
    const flagOk = ignoreFlag || (mem[FLAG] & 1) === 0;
    if (!idOk || !markOk || !flagOk) { log.push(`stays:${idOk ? "" : "id "}${markOk ? "" : "marker "}${flagOk ? "" : "flag"}`.trim()); return plugUpdate(); }
    if (same(soulImage)) { log.push("app:soul"); const d = await onApp?.("soul"); if (d) plug(d); return; }
    if (same(stockImage)) { log.push("app:stock"); return plugNormal(); }
    log.push("app:other"); const d = await onApp?.("other"); if (d) plug(d);
  }

  const untouched = () => mem.subarray(0, APP).every((v, i) => v === bootCopy[i]) && mem.subarray(MARK + 4).every((v, i) => v === markCopy[i + 4]);
  return { mem, log, bad, sent, plugNormal, plugUpdate, boot, untouched, get update() { return update; }, get normal() { return normal; } };
}
