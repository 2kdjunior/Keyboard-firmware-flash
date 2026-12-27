// A pretend Bytech update mode (314B:03EC) for tests of app/bytech_iap.mjs.
// The real GEEHY_USB_V2 frames are NOT public, so this speaks three MADE-UP
// protocols of the kinds such bootloaders use (checked by its own decoder,
// not by the learner's): it shows the learner works out frames it was never
// told about, and that writing follows the learned rules exactly.
//
//   A  "BY-like": 64 bytes, no report ID, all bytes add up to 0xFF, absolute
//      little-endian address, a length byte (the short last chunk), 56 per
//      frame, every frame answered, UUID check first (22 01 'K' 'B' UUID when
//      wrong), erase with the size, finish with the file's CRC-32.
//   B  "Artery-like": 5A A1 start, UUID as 12 hex letters, 5A A2 <address
//      big-endian> every 1 KB, 5A A3 <len BE16> <32 bytes> with no address,
//      answered every 1 KB only, no checksums, 5A A5 <CRC-32 BE>.
//   C  report ID 9 in front, SET_REPORT, relative big-endian 24-bit offset,
//      CRC-16/MODBUS, blank (all 0xFF) chunks skipped, the length byte in
//      the last frame, 48 per frame, answers echo the offset.
//
// The pretend chip holds the update file's window (0x08008000, 0x38000
// bytes) and notes everything it should never be asked (`bad`).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

import { crc32 } from "./bytech_iap.mjs";

const BASE = 0x08008000, WINDOW = 0x38000;
const le = (b, o, w) => { let v = 0; for (let i = w - 1; i >= 0; i--) v = v * 256 + b[o + i]; return v; };
const be = (b, o, w) => { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + b[o + i]; return v; };
const putLe = (b, o, w, v) => { for (let i = 0; i < w; i++) { b[o + i] = v % 256; v = Math.floor(v / 256); } };
const putBe = (b, o, w, v) => { for (let i = w - 1; i >= 0; i--) { b[o + i] = v % 256; v = Math.floor(v / 256); } };
const sum = (b) => b.reduce((a, x) => a + x, 0);
const fix255 = (p) => { p[63] = 0; p[63] = (0xff - sum(p)) & 0xff; return p; };
const ok255 = (p) => (sum(p) & 0xff) === 0xff;
function modbus(b) { let c = 0xffff; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; } return c; }
const pkt = (len, body) => { const p = new Uint8Array(len); p.set(body); return p; };
const hexU = (u) => [...u].map((x) => x.toString(16).padStart(2, "0")).join("");

// The frames the maker's (pretend) updater sends for `image`:
// [{ wire, via, answered }]
export function toolFrames(variant, image) {
  const uuid = image.subarray(2, 8);
  const out = [];
  if (variant === "A") {
    out.push({ wire: fix255(pkt(64, [0x22, 0x00, ...uuid])), answered: true });
    const sz = pkt(64, [0x23, 0x00]); putLe(sz, 2, 4, image.length); out.push({ wire: fix255(sz), answered: true });
    for (let f = 0; f < image.length; f += 56) {
      const c = image.subarray(f, f + 56), p = pkt(64, [0x24, 0x00]);
      putLe(p, 2, 4, BASE + f); p[6] = c.length; p.fill(0xff, 7, 63); p.set(c, 7);
      out.push({ wire: fix255(p), answered: true });
    }
    const d = pkt(64, [0x25, 0x00]); putLe(d, 2, 4, crc32(image)); putLe(d, 6, 4, image.length); out.push({ wire: fix255(d), answered: true });
  } else if (variant === "B") {
    out.push({ wire: pkt(64, [0x5a, 0xa1]), answered: true });
    out.push({ wire: pkt(64, [0x5a, 0xa8, ...[...hexU(uuid).toUpperCase()].map((c) => c.charCodeAt(0))]), answered: true });
    for (let f = 0; f < image.length; f += 32) {
      if (f % 1024 === 0) { const a = pkt(64, [0x5a, 0xa2]); putBe(a, 2, 4, BASE + f); out.push({ wire: a, answered: true }); }
      const c = image.subarray(f, f + 32), p = pkt(64, [0x5a, 0xa3, 0, 32]);
      p.set(c, 4);
      p[3] = c.length;
      out.push({ wire: p, answered: (f + c.length) % 1024 === 0 });
    }
    out.push({ wire: pkt(64, [0x5a, 0xa4]), answered: true });
    const k = pkt(64, [0x5a, 0xa5]); putBe(k, 2, 4, crc32(image)); out.push({ wire: k, answered: true });
    out.push({ wire: pkt(64, [0x5a, 0xa6, 0x08, 0x01, 0x00, 0x00]), answered: false });
  } else if (variant === "C") {
    const fr = (body) => { const p = pkt(64, [0x09, ...body]); putLe(p, 54, 2, modbus(p.subarray(1, 54))); return p; };
    out.push({ wire: fr([0x30, ...uuid]), answered: true, via: "output" });
    for (let f = 0; f < image.length; f += 48) {
      const c = image.subarray(f, f + 48);
      if (c.every((v) => v === 0xff)) continue;
      const p = pkt(64, [0x09, 0x31]); putBe(p, 2, 3, f); p[5] = c.length; p.set(c, 6);
      putLe(p, 54, 2, modbus(p.subarray(1, 54)));
      out.push({ wire: p, answered: true });
    }
    const d = [0x32, 0, 0, 0, 0, 0, 0, 0, 0]; const dd = Uint8Array.from(d); putLe(dd, 1, 4, image.length); putLe(dd, 5, 4, sum(image) >>> 0);
    out.push({ wire: fr([...dd]), answered: true });
  }
  return out.map((x) => ({ via: "output", ...x }));
}

export class FakeByBootloader {
  constructor({ variant = "A", uuid, flash = null } = {}) {
    Object.assign(this, { variant, uuid: Uint8Array.from(uuid), unlocked: false, erased: false, done: false, appValid: false, bad: [], written: 0, frames: 0 });
    this.flash = new Uint8Array(WINDOW).fill(0xff);
    if (flash) this.flash.set(flash.subarray(0, WINDOW));
    this.acc = 0; this.next = 0; this.size = 0;
  }
  tagOk() {
    // the app is started only when the trailer (the last "KB"+UUID after 0x8000) is this board's
    const tag = [0x4b, 0x42, ...this.uuid];
    let at = -1;
    for (let i = 0x8000; i + 8 <= WINDOW; i++) if (this.flash[i] === 0x4b && tag.every((v, k) => this.flash[i + k] === v)) at = i;
    return at > 0x20000;
  }
  // one frame in, the answer out (or null)
  handle(w) {
    this.frames++;
    const v = this.variant, uuidOk = (u) => this.uuid.every((x, i) => u[i] === x);
    if (v === "A") {
      if (w.length !== 64 || !ok255(w)) { this.bad.push("checksum"); return fix255(pkt(64, [w[0], 0x03])); }
      const r = (st, more = []) => fix255(pkt(64, [w[0], st, ...more]));
      if (w[0] === 0x22) { this.unlocked = uuidOk(w.subarray(2, 8)); return r(this.unlocked ? 0x00 : 0x01, [0x4b, 0x42, ...this.uuid]); }
      if (!this.unlocked) { this.bad.push(`cmd ${w[0]} before the UUID check`); return r(0x02); }
      if (w[0] === 0x23) { this.size = le(w, 2, 4); if (this.size > WINDOW) { this.bad.push("size"); return r(0x02); } this.flash.fill(0xff, 0, this.size); this.erased = true; return r(0x00); }
      if (w[0] === 0x24) {
        const a = le(w, 2, 4) - BASE, n = w[6];
        if (!this.erased || a < 0 || a + n > this.size || n > 56) { this.bad.push(`write ${a}`); return r(0x02); }
        this.flash.set(w.subarray(7, 7 + n), a); this.written += n;
        return r(0x00, [w[2], w[3], w[4], w[5]]);
      }
      if (w[0] === 0x25) { const good = le(w, 2, 4) === crc32(this.flash.subarray(0, this.size)); this.done = good; this.appValid = good && this.tagOk(); return r(good ? 0 : 0x04); }
      this.bad.push(`unknown ${w[0]}`); return r(0x0f);
    }
    if (v === "B") {
      if (w[0] !== 0x5a) { this.bad.push("not 5A"); return null; }
      const ack = (c, more = []) => pkt(64, [0x5a, c, 0xff, 0x00, ...more]);
      const nack = (c) => pkt(64, [0x5a, c, 0x00, 0xff]);
      const c = w[1];
      if (c === 0xa1) { this.acc = 0; return ack(c); }
      if (c === 0xa8) {
        const want = [...hexU(this.uuid).toUpperCase()].map((x) => x.charCodeAt(0));
        this.unlocked = want.every((x, i) => w[2 + i] === x);
        return this.unlocked ? ack(c, [0x4b, 0x42, ...this.uuid]) : pkt(64, [0x5a, c, 0x00, 0xff, 0x4b, 0x42, ...this.uuid]);
      }
      if (!this.unlocked) { this.bad.push(`cmd ${c} before the UUID check`); return nack(c); }
      if (c === 0xa2) {
        const a = be(w, 2, 4) - BASE;
        if (a < 0 || a >= WINDOW || a % 1024) { this.bad.push(`address ${a}`); return nack(c); }
        if (!this.erased) { this.flash.fill(0xff); this.erased = true; }
        this.next = a; this.acc = 0; return ack(c);
      }
      if (c === 0xa3) {
        const n = be(w, 2, 2);
        if (n > 60 || this.next + n > WINDOW) { this.bad.push("data"); return nack(c); }
        this.flash.set(w.subarray(4, 4 + n), this.next); this.next += n; this.acc += n; this.written += n;
        this.size = Math.max(this.size, this.next);
        return this.acc % 1024 === 0 ? ack(c) : null;   // answered every 1 KB only
      }
      if (c === 0xa4) return ack(c);
      if (c === 0xa5) { const good = be(w, 2, 4) === crc32(this.flash.subarray(0, this.size)); this.done = good; this.appValid = good && this.tagOk(); return good ? ack(c) : nack(c); }
      if (c === 0xa6) return null;
      this.bad.push(`unknown ${c}`); return nack(c);
    }
    // C
    if (w[0] !== 0x09 || (w[54] | (w[55] << 8)) !== modbus(w.subarray(1, 54))) { this.bad.push("frame"); return pkt(64, [0x09, w[1], 0xee]); }
    const r = (st, more = []) => pkt(64, [0x09, w[1], st, ...more]);
    if (w[1] === 0x30) { this.unlocked = uuidOk(w.subarray(2, 8)); return r(this.unlocked ? 0 : 1); }
    if (!this.unlocked) { this.bad.push(`cmd ${w[1]} before the UUID check`); return r(2); }
    if (w[1] === 0x31) {
      const a = be(w, 2, 3), n = w[5];
      if (!this.erased) { this.flash.fill(0xff); this.erased = true; }
      if (n > 48 || a + n > WINDOW) { this.bad.push("data"); return r(2); }
      this.flash.set(w.subarray(6, 6 + n), a); this.written += n;
      return pkt(64, [0x09, 0x31, w[2], w[3], w[4], 0x00]);
    }
    if (w[1] === 0x32) {
      this.size = le(w, 2, 4);
      const good = (le(w, 6, 4) >>> 0) === (sum(this.flash.subarray(0, this.size)) >>> 0);
      this.done = good; this.appValid = good && this.tagOk(); return r(good ? 0 : 4);
    }
    this.bad.push(`unknown ${w[1]}`); return r(0x0f);
  }
  // io for app/bytech_iap.mjs writeWithTemplate
  io() {
    const q = [];
    return {
      log: [],
      write: async (wire) => {
        const r = this.handle(Uint8Array.from(wire));
        if (r) q.push(r);
      },
      read: async () => q.shift() || null,
    };
  }
}

// Run the pretend updater against a pretend bootloader and record it as a
// USBPcap file (with CapWriter from app/tests/make_usbcap.mjs): the board in
// normal mode gets the 7F AA 55 frame first, then the update mode the frames.
export function recordUpdate(CapWriter, variant, image, { uuid = image.subarray(2, 8), drop = 0, normal = true, resend = [] } = {}) {
  const dev = new FakeByBootloader({ variant, uuid });
  const frames = toolFrames(variant, image);
  const w = new CapWriter();
  w.enumerate(1, 2, 0x046d, 0xc077);
  w.noise(2);
  if (normal) {
    w.enumerate(1, 12, 0x372e, 0x103e);
    const e = new Uint8Array(64); e.set([0x09, 0x7f, 0xaa, 0x55]); e[63] = (0xff - sum(e)) & 0xff;
    w.intOut(1, 12, 0x03, e);
  }
  w.enumerate(1, 13, 0x314b, 0x03ec);
  const n = frames.length - drop;
  for (let i = 0; i < n; i++) {
    const f = frames[i];
    for (let k = resend.includes(i) ? 2 : 1; k > 0; k--) {   // a resend: the same frame again
      if (variant === "C") w.setReport(1, 13, 2, 9, f.wire.subarray(1));
      else w.intOut(1, 13, 0x01, f.wire);
      const r = dev.handle(f.wire);
      if (r) w.intIn(1, 13, 0x81, r);
    }
    if (i % 400 === 0) w.noise(1);
  }
  if (!drop) w.enumerate(1, 14, 0x372e, 0x103e);   // the keyboard is back
  return { capture: w.bytes(), device: dev };
}
