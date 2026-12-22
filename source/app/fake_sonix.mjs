// A pretend Sonix SN34F280 keyboard for app/sonix.mjs tests (Node and the
// page's demo). It plays the update channel as OpenAula's captures describe
// it: magic, 01 version, 02 send-only, 04 erase (reply with the blank check),
// 05 program then 8064 raw chunks (reply with the 16-bit word checksum and the
// last 4 bytes), 07 back to the keyboard. It keeps a whole 512 KB flash with
// the chip's 8 KB loader at the top, and records every frame, so a test can
// prove the loader was never addressed and no unknown command was sent.
// No vendor bytes: images are made up (makeStandin).
import { IMAGE_SIZE, REPORT, CHUNKS, FOOTER_AT, FOOTER, MAGIC, checksum16, encodeBL } from "./sonix.mjs";

const FLASH = 0x80000;
const LOADER_AT = 0x7e000;

export class FakeSonix {
  constructor({ stock, pid = 0x80a2, vid = 0x0c45, chip = 0x08, cs = 0xffff, dropAfterChunks = -1, flipByte = -1, eraseBlank = 0 } = {}) {
    this.flash = new Uint8Array(FLASH);
    if (stock) this.flash.set(stock);
    for (let i = LOADER_AT; i < FLASH; i++) this.flash[i] = 0xb0 ^ (i & 0xff);   // the chip's loader
    this.loaderCopy = this.flash.slice(LOADER_AT);
    Object.assign(this, { vid, pid, chip, cs, dropAfterChunks, flipByte, eraseBlank });
    this.mode = "app";        // app | isp | loader | gone
    this.reply = null;
    this.log = [];            // every frame: {cmd, bytes}
    this.unknown = [];        // frames that were not part of the protocol
    this.erases = [];
    this.chunksLeft = 0;
    this.writeAt = 0;
    this.last4 = [0, 0, 0, 0];
    this.boots = [];
  }
  get running() { return this.flash.subarray(0, IMAGE_SIZE); }
  get loaderIntact() { return this.flash.subarray(LOADER_AT).every((v, i) => v === this.loaderCopy[i]); }

  // Reset: the chip's loader starts the user program only if it looks whole.
  reset() {
    const b = this.flash;
    const sp = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
    const ok = sp > 0x20000000 && sp <= 0x20008000 && FOOTER.every((v, i) => b[FOOTER_AT + i] === v);
    this.mode = ok ? "app" : "loader";
    if (this.mode === "loader") { this.pid = 0x7210; this.vid = 0x0c45; }
    this.boots.push(this.mode);
    this.chunksLeft = 0;
    this.reply = null;
  }

  // One SET_REPORT feature 0 (64 bytes) on the update interface.
  set(f) {
    f = Uint8Array.from(f);
    if (this.mode === "gone") throw new Error("device unplugged");
    if (f.length !== REPORT) throw new Error("stall: report length");
    if (this.chunksLeft > 0) {
      if (this.dropAfterChunks >= 0 && CHUNKS - this.chunksLeft === this.dropAfterChunks) {
        this.mode = "gone";       // cable pulled: comes back as the loader
        throw new Error("device unplugged");
      }
      const d = f.slice();
      if (this.flipByte >= 0 && this.writeAt <= this.flipByte && this.flipByte < this.writeAt + REPORT) d[this.flipByte - this.writeAt] ^= 0x01;
      if (this.writeAt + REPORT > LOADER_AT) throw new Error("write into the loader");
      this.flash.set(d, this.writeAt);
      this.last4 = [...f.subarray(60, 64)];
      this.writeAt += REPORT;
      this.chunksLeft--;
      if (!this.chunksLeft) {
        const s = checksum16(this.flash.subarray(0, IMAGE_SIZE));   // the chip sums what is now in flash
        this.reply = this.ack(0x05, [[8, s, 2]], this.last4);
      }
      return;
    }
    const isMagic = MAGIC.every((v, i) => f[i] === v) && f.subarray(8).every((x) => !x);
    if (isMagic) { if (this.mode === "app" || this.mode === "loader") this.mode = this.mode === "app" ? "isp" : "loader"; this.log.push({ cmd: "magic" }); return; }
    const cmdOk = f[1] === 0xaa && f[2] === 0x55 && f[3] === 0;
    if (this.mode === "app") { this.unknown.push([...f.subarray(0, 12)]); throw new Error("stall"); }
    if (!cmdOk) { this.unknown.push([...f.subarray(0, 12)]); return; }
    const cmd = f[0];
    const u16 = (o) => f[o] | (f[o + 1] << 8), u32 = (o) => (f[o] | (f[o + 1] << 8) | (f[o + 2] << 16) | (f[o + 3] << 24)) >>> 0;
    this.log.push({ cmd, bytes: [...f.subarray(0, 12)] });
    switch (cmd) {
      case 0x01: this.reply = this.ack(1, [[8, 0x20, 1], [9, this.chip, 1], [12, this.cs, 2], [14, 0xffff, 2]]); break;
      case 0x02: this.reply = null; break;   // send-only
      case 0x04: {
        const start = u16(4), count = u16(8);
        this.erases.push([start, count]);
        const end = (start + count) * 1024;
        for (let i = start * 1024; i < Math.min(end, FLASH); i++) this.flash[i] = 0;
        this.reply = this.ack(4, [[8, this.eraseBlank, 2]]);
        break;
      }
      case 0x05: {
        const off = u32(4), n = u32(8);
        if (off !== 0 || n * REPORT > IMAGE_SIZE) { this.unknown.push([...f.subarray(0, 12)]); this.reply = null; break; }
        this.writeAt = off; this.chunksLeft = n;
        this.reply = this.ack(5);
        break;
      }
      case 0x07: this.reset(); break;
      default: this.unknown.push([...f.subarray(0, 12)]); this.reply = null;
    }
  }

  get() {
    if (this.mode === "gone") throw new Error("device unplugged");
    if (!this.reply) throw new Error("stall: nothing to read");   // as libusb on a never-queued reply
    const r = this.reply; this.reply = null; return r;
  }

  ack(cmd, fields = [], tail = null) {
    const r = new Uint8Array(REPORT);
    r.set([cmd, 0xaa, 0x55, 0, 0xfa, 0xfa, 0xfa, 0xfa]);
    for (const [o, v, n] of fields) for (let i = 0; i < n; i++) r[o + i] = (v >> (8 * i)) & 0xff;
    if (tail) r.set(tail, 60);
    return r;
  }

  // Plug back in after the cable was pulled.
  replug() { this.reset(); }

  // As a WebHID device (Windows: interface 3 is an HID collection)
  asHid() {
    const me = this;
    return {
      get vendorId() { return me.vid; }, get productId() { return me.pid; },
      collections: [{ usagePage: 0xff00, usage: 1, featureReports: [{ reportId: 0 }] }],
      async sendFeatureReport(id, data) { if (id !== 0) throw new Error("report id"); me.set(new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)); },
      async receiveFeatureReport(id) { if (id !== 0) throw new Error("report id"); const r = me.get(); const b = new Uint8Array(REPORT + 1); b.set(r, 1); return new DataView(b.buffer); },
    };
  }

  // As a WebUSB device (control transfers to the interface)
  asUsb() {
    const me = this;
    return {
      opened: false, configuration: null, claimed: [],
      async open() { this.opened = true; }, async selectConfiguration() { this.configuration = { configurationValue: 1 }; },
      async claimInterface(i) { this.claimed.push(i); },
      async controlTransferOut(s, data) {
        if (s.requestType !== "class" || s.recipient !== "interface" || s.request !== 0x09 || s.value !== 0x0300) throw new Error("bad setup");
        const want = me.mode === "loader" ? 0 : 3;
        if (s.index !== want) return { status: "stall" };
        me.set(data); return { status: "ok", bytesWritten: data.length };
      },
      async controlTransferIn(s, len) {
        if (s.request !== 0x01 || s.value !== 0x0300 || len !== REPORT) throw new Error("bad setup");
        try { const r = me.get(); return { status: "ok", data: new DataView(r.buffer) }; } catch { return { status: "stall" }; }
      },
    };
  }
}

// A made-up image laid out like the real MINI 60 HE PRO v1.53 at the places
// the recipe uses (vector table, end mark, key table, main-loop call, empty
// cave), with an optional USB device descriptor naming vid:pid.
// `recipe` (a recipe from soul-sonix-overlay.json) lays it out at that
// recipe's places instead (e.g. MINI 60 HE MAX V1.52).
export function makeStandin({ vid = 0x0c45, pid = 0x80a2, descriptor = true, seed = 7, recipe = null } = {}) {
  const b = new Uint8Array(IMAGE_SIZE);
  const w32 = (o, v) => { b[o] = v & 0xff; b[o + 1] = (v >> 8) & 0xff; b[o + 2] = (v >> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff; };
  const sp = recipe ? recipe.sp : 0x20007570, mapAt = recipe ? recipe.defaultMap.at : 0x14aac;
  const hookAt = recipe ? recipe.hook.at : 0x13fec, hookTo = recipe ? recipe.hook.stockTarget : 0x6090;
  w32(0, sp); w32(4, 0x00000205);
  let x = seed;
  for (let o = 0x300; o < 0x13000; o += 7) { x = (x * 1103515245 + 12345) >>> 0; b[o] = x >>> 24; }
  b.set(FOOTER, FOOTER_AT);
  // key table (made-up places)
  const IDX = { a: 11, d: 27, w: 20, s: 19, esc: 2, f: 35, lshift: 4, space: 53, rshift: 108 };
  const KC = { a: 0x04, d: 0x07, w: 0x1a, s: 0x16, esc: 0x29, f: 0x09, lshift: 0xe1, space: 0x2c, rshift: 0xe5 };
  for (const k in IDX) b[mapAt + IDX[k]] = KC[k];
  // main loop `bl 0x6090` at 0x13FEC (or the recipe's own)
  b.set(encodeBL(hookAt, hookTo), hookAt);
  if (descriptor) b.set([0x12, 0x01, 0x00, 0x02, 0, 0, 0, 0x40, vid & 0xff, vid >> 8, pid & 0xff, pid >> 8, 0x00, 0x01, 1, 2, 0, 1], 0x15000);
  return b;
}
