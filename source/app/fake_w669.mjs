// A pretend Witmod W669 keyboard for tests (app/w669.mjs): its update mode
// 2E3C:2F00 as a WebHID HIDDevice look-alike (report ID 1) over a 256 KB
// pretend chip, following levifrsn63/win68he-re docs/NOTES.md: seq 0 erases
// 0x08004000 up except 0x08021800-0x08021FFF and starts at 0x08000000, data
// XOR 0xFF, words only from 0x08004000, seq must count up, 0xFFFF restarts.
// It also notes what it should never be asked (`bad`): any other command, a
// byte other than 0xFF for the bootloader or the identity record.
// Plus pretend files: a stock program, the maker's updater .exe holding it,
// and a Soul W669 build laid out as fw/linker/at32f405-soul-w669.ld does.
import { soulCrc } from "./casefree.mjs";
import { bootDecision, HEADER_MAGIC, INFO_MAGIC, WIN68_BOOT_KEYS } from "./w669.mjs";

const BASE = 0x08000000, APP = 0x4000, HDR = 0x10000, KEEP0 = 0x21800, KEEP1 = 0x22000, SIZE = 0x40000;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
function rnd(seed) { let x = seed >>> 0; return () => ((x = (x * 1103515245 + 12345) >>> 0) >>> 24); }

// A stock program for 0x08004000: random code, the header at 0x08010000
// pointing to an info block at 0x0801FE00 (as AULA's 3.14.30)
export function makeStockApp({ model = "SI2828HEARGB", version = "V3.14.30", boot = WIN68_BOOT_KEYS, length = 0x22ed4, seed = 68 } = {}) {
  const r = rnd(seed), b = new Uint8Array(length);
  for (let i = 0; i < length; i++) b[i] = r() | 1;           // no long 0x00 / 0xFF runs in the code
  put32(b, 0, 0x20018000); put32(b, 4, 0x08004201);
  put32(b, HDR - APP, HEADER_MAGIC); put32(b, HDR - APP + 4, 0x0801fe00);
  const io = 0x0801fe00 - BASE - APP;
  b.fill(0, io, io + 0x80);
  b.set(ascii(`W669,01,KB,SI,${model},${version}`), io);
  put32(b, io + 0x50, INFO_MAGIC); put32(b, io + 0x54, 0x4a080006); put32(b, io + 0x58, 225);
  b.fill(0xc1, io + 0x60, io + 0x70);
  b.set(boot, io + 0x70);
  b.fill(0xff, KEEP0 - APP, KEEP1 - APP);                      // its hole over Witmod's sector
  return b;
}

// The maker's updater: "MZ", other data, the 16 KB bootloader and the program
// back to back in a 256 KB image (zero padded), then more data
export function makeUpdaterExe(apps, { offset = 0x2cfe08, pad = 0 } = {}) {
  const list = Array.isArray(apps) ? apps : [apps];
  const r = rnd(9);
  const exe = new Uint8Array(offset + list.length * SIZE + 0x3000);
  for (let i = 0; i < exe.length; i++) exe[i] = r();
  exe[0] = 0x4d; exe[1] = 0x5a;
  list.forEach((app, k) => {
    const at = offset + k * SIZE;
    for (let i = 0; i < APP; i++) exe[at + i] = r();
    put32(exe, at, 0x20004000); put32(exe, at + 4, 0x08000201);
    exe.fill(pad, at + APP, at + SIZE);
    exe.set(app, at + APP);
  });
  return exe;
}

// A Soul W669 build: vectors, "SOUL" header (vendor 0x69) at 0x1E0, code,
// the bootloader's header + Soul's info block (the WIN 68 HE's) at 0x08010000,
// the rest of the sector zero, more code; the CRC over all of it
export function makeSoulImage({ length = 0x1b000, vendor = 0x69 } = {}) {
  const b = new Uint8Array(length);
  for (let i = 8; i < length; i++) b[i] = (i * 31 + 7) & 0x7f;
  put32(b, 0, 0x20017fe0); put32(b, 4, 0x080041f1);
  const h = 0x1e0;
  put32(b, h, 0x4c554f53); put32(b, h + 4, length); put32(b, h + 8, 0); put32(b, h + 12, vendor);
  const s = HDR - APP;
  b.fill(0, s, s + 0x800);
  put32(b, s, HEADER_MAGIC); put32(b, s + 4, 0x08010040);
  b.set(ascii("SOUL,W669,01,KB,SI,SI2828HEARGB"), s + 0x40);
  put32(b, s + 0x40 + 0x50, INFO_MAGIC); put32(b, s + 0x40 + 0x54, 0x4a080006); put32(b, s + 0x40 + 0x58, 225);
  b.fill(0xc1, s + 0x40 + 0x60, s + 0x40 + 0x70);
  b.set(WIN68_BOOT_KEYS, s + 0x40 + 0x70);
  const w = new Uint32Array(length / 4);
  for (let i = 0; i < w.length; i++) w[i] = le32(b, i * 4);
  put32(b, h + 8, soulCrc(w, h / 4 + 1, h / 4 + 2));
  return b;
}

export class FakeHid {
  constructor(vendorId, productId, productName, collections, onReport = null) {
    Object.assign(this, { vendorId, productId, productName, collections, opened: false, onReport, ls: [] });
  }
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
  removeEventListener(t, f) { this.ls = this.ls.filter((x) => x !== f); }
  reply(reportId, bytes) {
    const r = new Uint8Array(63); r.set(bytes.slice(0, 63));
    const data = new DataView(r.buffer);
    setTimeout(() => this.ls.slice().forEach((f) => f({ data, reportId, device: this })), 1);
  }
  async sendReport(id, data) {
    if (!this.opened) throw new Error("not open");
    if (this.gone) throw new Error("device gone");
    const d = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
    await this.onReport?.(this, d, id);
  }
}

const UPDATE_COLS = [{ usagePage: 1, usage: 0, inputReports: [{ reportId: 1 }], outputReports: [{ reportId: 1 }] }];

// plug(dev) / unplug(dev): the test's navigator.hid. onApp(kind, flash):
// what starts after the end packet ("soul" | "stock" | "none"); return a
// device to plug (or null). `stockApp`: what the chip holds at the start.
export function fakeW669({ plug, unplug, stockApp = makeStockApp(), onApp = null, refuseAt = -1 } = {}) {
  const mem = new Uint8Array(SIZE).fill(0xff);
  const r = rnd(669);
  for (let i = 0; i < APP; i++) mem[i] = r();                       // Witmod's bootloader
  mem.set(stockApp, APP);
  for (let i = KEEP0; i < KEEP1; i++) mem[i] = ascii("WIT-INF\0")[i & 7]; // its identity record
  const bootCopy = mem.slice(0, APP), keepCopy = mem.slice(KEEP0, KEEP1);
  const log = [], bad = [], sent = [];
  let update = null, normal = null, state = null;

  const kindOf = () => {
    if (bootDecision(mem) !== "app") return "none";
    const info = le32(mem, HDR + 4) - BASE;
    return String.fromCharCode(...mem.subarray(info, info + 4)) === "SOUL" ? "soul" : "stock";
  };

  async function onUpdate(dev, d, id) {
    const p = new Uint8Array(64); p[0] = id; p.set(d.subarray(0, 63), 1);
    sent.push(p.slice(0, 6));
    if (id !== 1 || p[1] !== 0x0c || p[2] !== 0) { bad.push(`command ${[...p.subarray(0, 3)].join(" ")}`); dev.reply(1, [0x0c, p[2]]); return; }
    const seq = (p[3] << 8) | p[4], n = p[5] - 2;
    if (seq !== 0xffff) {
      for (let i = 0; i < n; i++) {
        const a = (seq * 56 + i), v = p[6 + i] ^ 0xff;
        if ((a < APP || (a >= KEEP0 && a < KEEP1)) && v !== 0xff) bad.push(`byte for 0x${(BASE + a).toString(16)}`);
      }
      if (seq === refuseAt) { dev.reply(1, [0x0c, 2]); return; }
    }
    if (seq === 0xffff) {
      log.push("end");
      dev.gone = true; unplug(dev); update = null;
      const k = kindOf();
      log.push(`app:${k}`);
      if (k !== "none") { const nd = await onApp?.(k, mem); if (nd) { normal = nd; plug(nd); } }
      else plugUpdate();
      return;
    }
    // The bootloader's own order: seq 0 erases and starts at 0x08000000, then +1 each
    if (seq === 0) {
      for (let a = APP; a < SIZE; a++) if (a < KEEP0 || a >= KEEP1) mem[a] = 0xff;
      state = { addr: 0, last: 0 };
      log.push("erase");
    } else if (!state || seq !== state.last + 1) { dev.reply(1, [0x0c, 2]); return; }
    else state.last = seq;
    for (let i = 0; i < n; i += 4) {
      if (state.addr >= APP && state.addr < SIZE && (state.addr < KEEP0 || state.addr >= KEEP1))
        for (let j = 0; j < 4; j++) mem[state.addr + j] = p[6 + i + j] ^ 0xff;
      state.addr += 4;
    }
    dev.reply(1, [0x0c, 0]);
  }

  function plugUpdate() {
    update = new FakeHid(0x2e3c, 0x2f00, "", UPDATE_COLS, onUpdate);
    log.push("update-mode");
    plug(update);
    return update;
  }
  function plugNormal() {
    normal = new FakeHid(0x2e3c, 0xc365, "WIN 68 HE", [{ usagePage: 0xff1b, usage: 0x91 }, { usagePage: 1, usage: 6 }], async () => { bad.push("report to the stock firmware"); });
    plug(normal);
    return normal;
  }
  const untouched = () => mem.subarray(0, APP).every((x, i) => x === bootCopy[i]) && mem.subarray(KEEP0, KEEP1).every((x, i) => x === keepCopy[i]);
  return { mem, log, bad, sent, plugUpdate, plugNormal, untouched, kindOf };
}
