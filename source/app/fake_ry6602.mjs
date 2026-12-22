// A pretend RongYuan RY6602 keyboard (WCH CH584M) for app/ry6602.mjs tests.
// It plays what tapir/epomaker-th80-v2-patches re/FINDINGS.md describes
// (facts only): the stock app's 8F identify and 7F 55 AA 55 AA (flag at
// 0x4000, board id at 0x4004, its settings page at 0x60000 erased, restart);
// the boot's start rule (flag -> update mode; else the 16-byte label at
// 0x5300 must match, else update mode); update mode erasing 0x5000-0x5FFFF
// on entry; BA C0 / 64-byte chunks / BA C2 with the 32-bit byte sum and the
// 55 / AA / BB / CC answers; the flag page cleared only after a good write.
// A running Soul CH58x answers read-memory (0xE4, 0x4000-0x6FFFF only) and
// leave (0xD7). Every report is recorded, so a test can show the boot was
// never sent anything but BA C0, chunks and BA C2. No vendor bytes: the
// programs are made up (makeStockProgram, makeSoulProgram).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { crc32, LABEL_CH584, INFO_AT, LABEL_AT, APP_BASE, APP_END, FLAG_PAGE } from "./ry6602.mjs";

const FLASH = 0x70000;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => b.set([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24], o);
const putLabel = (b, label) => { for (let i = 0; i < 16; i++) b[LABEL_AT + i] = label.charCodeAt(i); };

// A stand-in stock program (from 0x5000): jump, WCH's word at 0x14, label
export function makeStockProgram({ size = 0x39b70, seed = 7, label = LABEL_CH584 } = {}) {
  const b = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  put32(b, 0, 0x6f90b06f); put32(b, 4, 0); put32(b, 0x14, 0xf3f9bda9);
  putLabel(b, label);
  b.fill(0xff, INFO_AT, INFO_AT + 32);
  return b;
}

// A stand-in Soul CH58x image with a correct SOULCH58 block
export function makeSoulProgram({ size = 0x19168, own = 0x54000, label = LABEL_CH584, offer = false } = {}) {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * 29 + 3) & 0x7f;
  put32(b, 0, 0x0400006f); put32(b, 0x14, 0xf3f9bda9);
  b.set([..."SOULCH58"].map((c) => c.charCodeAt(0)), INFO_AT);
  b.set([1, 0x02 | (offer ? 0x04 : 0), 96, 0], INFO_AT + 8);
  put32(b, INFO_AT + 12, APP_BASE); put32(b, INFO_AT + 16, size); put32(b, INFO_AT + 20, 0);
  put32(b, INFO_AT + 24, own); put32(b, INFO_AT + 28, APP_END);
  putLabel(b, label);
  put32(b, INFO_AT + 20, crc32(b));
  return b;
}

export class FakeRy6602 {
  // stock: program bytes; devId: board id; bootLabel: what the boot wants
  constructor({ stock = makeStockProgram(), devId = 4094, bootLabel = LABEL_CH584, unplugAfterChunks = -1, flipAt = -1, readBackError = false } = {}) {
    this.flash = new Uint8Array(FLASH).fill(0xff);
    for (let i = 0; i < FLAG_PAGE; i++) this.flash[i] = (i * 7 + 1) & 255;     // RongYuan's boot
    this.flash.set(stock, APP_BASE);
    for (let i = APP_END; i < FLASH; i++) this.flash[i] = (i * 3) & 255;        // the stock firmware's own area
    this.bootCopy = this.flash.slice(0, FLAG_PAGE);
    Object.assign(this, { devId, bootLabel, unplugAfterChunks, flipAt, readBackError });
    this.log = [];        // { mode, report }
    this.bad = [];        // anything the boot or the app should never have been sent
    this.boots = [];      // what each restart started
    this.writes = [];     // [from, to) written by the boot
    this.bootCmds = [];   // every boot report that was not a data chunk
    this.reply = null;
    this.xfer = null;
    this.chunks = 0;
    this.reset();
  }

  get vendorId() { return 0x3151; }
  get productId() { return this.mode === "boot" ? 0x5057 : this.mode === "soul" ? 0x0001 : 0x5056; }
  get bootIntact() { return this.flash.subarray(0, FLAG_PAGE).every((v, i) => v === this.bootCopy[i]); }
  get flag() { return le32(this.flash, FLAG_PAGE) === 0x55aa55aa; }
  program(n) { return this.flash.subarray(APP_BASE, APP_BASE + n); }

  erase(from, to) { this.flash.fill(0xff, from, to); }

  reset() {
    this.reply = null;
    this.xfer = null;
    if (this.mode === "gone") return;
    const label = String.fromCharCode(...this.flash.subarray(APP_BASE + LABEL_AT, APP_BASE + LABEL_AT + 16));
    if (this.flag || label !== this.bootLabel) {
      this.mode = "boot";
      this.erase(APP_BASE, APP_END);   // update mode erases the program first
    } else {
      const soul = String.fromCharCode(...this.flash.subarray(APP_BASE + INFO_AT, APP_BASE + INFO_AT + 8)) === "SOULCH58";
      this.mode = soul ? "soul" : "stock";
    }
    this.boots.push(this.mode);
  }

  // Unplug and plug back (power cycle)
  replug() { if (this.mode === "gone") this.mode = "off"; this.reset(); }

  //--- WebHID-like feature reports (report ID 0) ------------------------
  async sendFeatureReport(id, data) {
    const r = Uint8Array.from(data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data));
    if (this.mode === "gone") throw new Error("device gone");
    if (id !== 0 || r.length !== 64) { this.bad.push(`report id ${id} length ${r.length}`); throw new Error("stall"); }
    this.log.push({ mode: this.mode, report: r.slice(0, 16) });
    if (this.mode === "stock") return this.stockReport(r);
    if (this.mode === "boot") return this.bootReport(r);
    this.bad.push(`feature report to ${this.mode}`);
    throw new Error("stall");
  }
  async receiveFeatureReport() {
    if (this.mode === "gone") throw new Error("device gone");
    const r = new Uint8Array(64);
    if (this.reply) r.set(this.reply);
    return new DataView(r.buffer);
  }

  stockReport(r) {
    let s = 0;
    for (let i = 0; i < 7; i++) s = (s + r[i]) & 255;
    if (r[7] !== ((~s) & 255)) { this.reply = null; return; }     // ignored without its check byte
    if (r[0] === 0x8f) {
      this.reply = [0x8f, this.devId & 255, (this.devId >> 8) & 255, (this.devId >> 16) & 255, this.devId >>> 24, 0, 0, 7, 1];
      return;
    }
    if (r[0] === 0x7f && r[1] === 0x55 && r[2] === 0xaa && r[3] === 0x55 && r[4] === 0xaa) {
      this.erase(FLAG_PAGE, FLAG_PAGE + 0x1000);
      put32(this.flash, FLAG_PAGE, 0x55aa55aa);
      put32(this.flash, FLAG_PAGE + 4, this.devId);
      this.erase(APP_END, APP_END + 0x1000);                       // the stock firmware drops its settings page
      this.reset();
      return;
    }
    this.bad.push(`stock command ${r[0].toString(16)}`);
  }

  bootReport(r) {
    if (this.xfer && this.xfer.left > 0) {
      if (this.unplugAfterChunks >= 0 && this.chunks === this.unplugAfterChunks) { this.mode = "gone"; throw new Error("device gone"); }
      const at = this.xfer.at, n = Math.min(64, APP_BASE + this.xfer.len - at);
      if (at < APP_BASE || at + n > APP_END) { this.bad.push(`write at ${at.toString(16)}`); throw new Error("stall"); }
      for (let i = 0; i < n; i++) this.flash[at + i] &= r[i] ^ (at + i === this.flipAt ? 0x01 : 0);
      this.xfer.at += 64; this.xfer.left--; this.chunks++;
      this.writes.push([at, at + n]);
      return;
    }
    this.bootCmds.push(`${r[0].toString(16)} ${r[1].toString(16)}`);
    if (r[0] === 0xba && r[1] === 0xc0) {
      const cnt = r[2] | (r[3] << 8), len = r[4] | (r[5] << 8) | (r[6] << 16);
      if (len > APP_END - APP_BASE || cnt !== Math.ceil(len / 64)) { this.bad.push("init out of range"); this.reply = [0xab, 0xc0, 0, 0, 0xaa]; return; }
      this.xfer = { at: APP_BASE, left: cnt, cnt, len };
      this.reply = [0xab, 0xc0, r[2], r[3], 0x55];
      return;
    }
    if (r[0] === 0xba && r[1] === 0xc2) {
      const x = this.xfer;
      const sum = le32(r, 4), len = le32(r, 8);
      let mine = 0;
      if (x) for (let i = 0; i < len; i++) mine = (mine + this.flash[APP_BASE + i]) >>> 0;
      const label = String.fromCharCode(...this.flash.subarray(APP_BASE + LABEL_AT, APP_BASE + LABEL_AT + 16));
      let code = 0x55;
      if (!x || x.left !== 0 || len !== x.len || mine !== sum) code = 0xaa;
      else if (label !== this.bootLabel) code = 0xbb;
      else if (this.readBackError) code = 0xcc;
      this.reply = [0xab, 0xc2, r[2], r[3], code];
      this.xfer = null;
      if (code === 0x55) {
        this.erase(FLAG_PAGE, FLAG_PAGE + 0x1000);   // done: the flag goes, then a restart
        const reply = this.reply;
        this.reset();
        this.reply = reply;
      }
      return;
    }
    this.bad.push(`boot command ${r[0].toString(16)} ${r[1].toString(16)}`);
    this.reply = null;
  }

  //--- a running Soul CH58x (its raw HID commands) -----------------------
  soulKb() {
    return {
      cmd: async (op, ...args) => {
        if (this.mode !== "soul") throw new Error("not Soul");
        const a = args.flat();
        if (op === 0xe4) {
          const at = (a[0] | (a[1] << 8) | (a[2] << 16) | (a[3] << 24)) >>> 0, n = a[4];
          if (n > 63 || at < FLAG_PAGE || at + n > FLASH) return new Uint8Array([0xff]);
          const r = new Uint8Array(64); r[0] = 0xe4; r.set(this.flash.subarray(at, at + n), 1);
          return r;
        }
        if (op === 0xd7) {
          const own = le32(this.flash, APP_BASE + INFO_AT + 24);
          if (a[0] === 1) this.erase(own, own + 0x1000);   // to stock: the wiring page goes first
          const id = le32(this.flash, FLAG_PAGE + 4);       // the page is kept, the flag added
          this.erase(FLAG_PAGE, FLAG_PAGE + 0x1000);
          put32(this.flash, FLAG_PAGE, 0x55aa55aa);
          put32(this.flash, FLAG_PAGE + 4, id);
          this.reset();
          throw new Error("restarting");
        }
        this.bad.push(`soul command ${op.toString(16)}`);
        return new Uint8Array([0xff]);
      },
    };
  }
}

// The flasher's io on the fake (WebHID featureIo without a browser)
export const fakeIo = (dev) => ({
  send: (r) => dev.sendFeatureReport(0, r),
  recv: async () => new Uint8Array((await dev.receiveFeatureReport(0)).buffer),
});
