// SparkLink V1 ("KB2", 0x5C frames) bootloader over WebHID: NOT OFFERED YET.
//
// STATUS: the wire is now known from SparkLink's own code; the route is still
// not offered. XSYD_OFFERED is false and flashXsyd() refuses unless a test
// passes { research: true }. What is still missing:
//   1. Which chip the boards have. The AULA WIN 60/68 HE PRO/MAX image ("XS105
//      / SI2828C") is RV32IMC with a WCH CH32V30x-like layout [guess]. No V1
//      SparkLink board's chip is confirmed: XSYD_MODELS has none with
//      chipConfirmed: true.
//   2. A Soul build for that chip and the loader's program address (0x4000 is
//      read from the stock image's vectors, not from the loader).
//   3. Where the loader puts relative address 0, and what toBoot's "erase 0"
//      does in the app (the vendor sends it; its effect is not known).
//
// The wire, and where each part comes from (SparkLink's own npm packages,
// MIT licence, read as text, not run: @sparklinkplayjoy/protocol-keyboard
// 1.0.8 src/constants/byte.ts, src/constants/param.ts, src/utils/pack.ts,
// src/utils/index.ts, src/utils/recdata.ts, src/utils/secret-key.ts,
// src/controller/system.ts; @sparklinkplayjoy/sdk-keyboard 1.0.25
// dist/esm/index.js, class with toBoot / updateDrive / updateStart / toApp):
//  - Frame: 5C LEN OP CK payload, CK = (0x35 + 0x5C + LEN + OP + last payload
//    byte if 1 <= LEN <= 252) & 0xFF, split into 64-byte reports (report 0).
//    The answer has OP | 0x80; 0xFF = refused (payload [status, op]); payload
//    [0] = 0 is success. Usage page 0xFFA0 (OpenAula, Apache-2.0).
//  - Ops: SYNC 0x01, BL_SIGN 0x08, BL_ERASE 0x09, BL_REBOOT 0x0A, BL_TOAPP
//    0x0B, BL_WRITE 0x0C, BL_READ 0x0D (never sent here), BL_RCRC 0x0E.
//  - SYNC payload 01 02 03 04 FF FF. Answer: [0] status, [1..4] board ID
//    (LE), [5..6] space / 256 when >= 1000, [7] run mode (0 app, 255 loader),
//    [9..24] the 16-character serial (SN).
//  - BL_SIGN payload: unlock, 0x10, 16 signature bytes, 0x10, 16 data bytes,
//    FF FF FF FF. Unlock codes: SIGN 2, ERASE 3, REBOOT 4, TOBOOT 5 (used
//    before TOAPP), WRITE 6. The answer's payload [3..18] is a new 16-byte
//    value. Each step: sign(2, SN) -> v; sign(code, v).
//  - The signature of 16 bytes: four LE words through a 16-round TEA chain
//    with key 67452301 EFCDAB89 98BADCFE 10325476 (= OpenAula's KEY1), the
//    key mixed with 65237401 73104256 EFAB89CD BA98DCFE (= OpenAula's KEY2)
//    and the unlock code, then the chain again (signature() below).
//  - BL_ERASE: 00 00 00 00, size LE32, FF. BL_WRITE: address LE32 (from 0),
//    size LE16, 244 data bytes (FF padded): 4 reports. The answer gives the
//    address and size back; address + size must be the next address.
//    BL_RCRC: 00 00 00 00, size LE32, FF FF; answer payload [9..10] = CRC-16
//    KERMIT (reflected 0x8408, start 0) of the image padded with FF to 512.
//    BL_TOAPP: 00 00 00 00, size LE32, CRC LE16. BL_REBOOT: FF FF.
//  - App to loader (toBoot): sign(2,SN)->a, sign(3,a), erase(0), sign(2,SN)->b,
//    sign(4,b), REBOOT. Update: sign/sign(3), erase(size), 100 ms,
//    sign/sign(6), writes every 30 ms, RCRC, sign/sign(5), TOAPP(size, crc).
//
// What this file never does: send a frame that is not one of the steps above
// (the guard checks every one), BL_READ, a write out of order or past the
// image, anything before the maker's stock file for the model is in hand.
//
// Built and checked in host tests against app/fake_xsyd.mjs (which follows
// the same reading). Untested on hardware; not offered.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { usbDescriptorsIn } from "./dfu.mjs";

export const XSYD_OFFERED = false;
export const XSYD_BOOT = { vendorId: 0x1c4f, productId: 0xee88 };
export const XSYD_USAGE_PAGE = 0xffa0;
export const SPARKLINK_VIDS = [0x1ca6, 0x1ca5, 0x38a6, 0x1ca2];
export const isXsydBoot = (d) => !!d && d.vendorId === XSYD_BOOT.vendorId && d.productId === XSYD_BOOT.productId;

export const MAGIC = 0x5c;
export const REPORT = 64;
export const CHUNK = 244;
export const PAD = 512;
export const APP_BASE = 0x4000;            // link address read from the stock image [guess for the loader]
export const APP_MAX = 0x20000 - 0x4000;  // up to the settings pages at 0x08020000
export const TIMEOUT = { normal: 1000, erase: 8000, write: 5000 };

// The 128-bit values in the maker's updater (OpenAula docs/xsyd_knownstate.md
// s.9) are the signature's key and mixing words (secret-key.ts above).
export const TEA_KEYS = {
  KEY1: "0123456789ABCDEFFEDCBA9876543210",
  KEY2: "0174236556421073CD89ABEFFEDC98BA",
};
export const SIGN_KEY = Object.freeze([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
export const SIGN_MIX = Object.freeze([0x65237401, 0x73104256, 0xefab89cd, 0xba98dcfe]);

// The loader's wire (sources above). Frozen; nothing outside it is sent.
export const XSYD_WIRE = Object.freeze({
  source: "@sparklinkplayjoy/protocol-keyboard 1.0.8 + sdk-keyboard 1.0.25 (MIT), read as text",
  ops: Object.freeze({ sync: 0x01, sign: 0x08, erase: 0x09, reboot: 0x0a, toapp: 0x0b, write: 0x0c, rcrc: 0x0e }),
  never: Object.freeze({ 0x0d: "BL_READ (not used by the maker's updater)" }),
  unlock: Object.freeze({ sign: 2, erase: 3, reboot: 4, toboot: 5, write: 6 }),
  signRounds: 16,
  crc: "kermit",
  pad: PAD,
  writeDelay: 30,
});

// Boards that would use this route. None has its chip confirmed.
export const XSYD_MODELS = [
  { id: "aula-win-he", name: "AULA WIN 60 / 68 HE PRO or MAX", app: [[0x1ca2, 0x1901], [0x1ca2, 0x1902]], chip: "XS105 / SI2828C, RV32IMC (WCH CH32V30x-like, guess)", chipConfirmed: false, appBase: APP_BASE, appMax: APP_MAX },
];
export const xsydModel = (vid, pid) => XSYD_MODELS.find((m) => m.app.some(([v, p]) => v === vid && p === pid)) || null;

const hex = (v, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const u16 = (v) => [v & 255, (v >>> 8) & 255];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

//--------------------------------------------------------------------+
// 0x5C frames
//--------------------------------------------------------------------+

export function checksum(len, op, payload) {
  const last = len >= 1 && len <= 252 ? payload[len - 1] : 0;
  return (0x35 + MAGIC + len + op + last) & 255;
}

// A frame split into 64-byte reports (zero padded)
export function frame(op, payload = []) {
  const p = Uint8Array.from(payload);
  if (p.length > 255) throw new Error("frame too long");
  const all = new Uint8Array(Math.ceil((4 + p.length) / REPORT) * REPORT);
  all.set([MAGIC, p.length, op, checksum(p.length, op, p)]);
  all.set(p, 4);
  const out = [];
  for (let o = 0; o < all.length; o += REPORT) out.push(all.slice(o, o + REPORT));
  return out;
}

// Collects reports into frames: push(report) -> frame | null
export function assembler() {
  let buf = null, need = 0;
  return {
    push(r) {
      if (!buf) {
        if (r[0] !== MAGIC) return null;
        need = 4 + r[1]; buf = Array.from(r);
      } else buf.push(...r);
      if (buf.length < need) return null;
      const f = Uint8Array.from(buf.slice(0, need)); buf = null;
      const payload = f.subarray(4);
      return { op: f[2], len: f[1], ck: f[3], payload, ckOk: f[3] === checksum(f[1], f[2], payload) };
    },
    reset() { buf = null; },
  };
}

//--------------------------------------------------------------------+
// The signature and the CRC
//--------------------------------------------------------------------+

// 16-round TEA on two words (the vendor's own variant; values may run past
// 32 bits before the >>> 0, which is the same modulo 2^32)
export function tea16(v, k) {
  let r = v[0] >>> 0, n = v[1] >>> 0, s = 0;
  for (let i = 0; i < 16; i++) {
    s = (s + 0x9e3779b9) >>> 0;
    r = (r + ((((n << 4) + k[0]) ^ (n + s) ^ ((n >>> 5) + k[1])))) >>> 0;
    n = (n + ((((r << 4) + k[2]) ^ (r + s) ^ ((r >>> 5) + k[3])))) >>> 0;
  }
  return [r, n];
}

// The 16-byte signature of `data` for unlock code `unlock`
export function signature(data, unlock) {
  const d = Uint8Array.from(data);
  if (d.length !== 16) throw new Error("the signature takes 16 bytes");
  const s = [le32(d, 0), le32(d, 4), le32(d, 8), le32(d, 12), 0];
  const k = SIGN_KEY.slice();
  const chain = () => {
    let o = tea16([s[0], s[1]], k); s[0] = o[0]; s[1] = o[1];
    o = tea16([s[1], s[2]], k); s[1] = o[0]; s[2] = o[1];
    o = tea16([s[2], s[3]], k); s[2] = o[0]; s[3] = o[1];
    s[4] = s[0];
    o = tea16([s[3], s[4]], k); s[3] = o[0]; s[4] = o[1];
    s[0] = s[4];
  };
  chain();
  k[0] = (((k[0] & s[0]) | (~k[0] & SIGN_MIX[0])) >>> 0) + unlock;
  k[1] = (((k[1] & SIGN_MIX[1]) | (~SIGN_MIX[1] & s[1])) >>> 0) + unlock;
  k[2] = ((k[2] ^ s[2] ^ SIGN_MIX[2]) >>> 0) + unlock;
  k[3] = ((s[3] ^ (0x45672301 | k[3])) >>> 0) + unlock;
  chain();
  return Uint8Array.from([...u32(s[0]), ...u32(s[1]), ...u32(s[2]), ...u32(s[3])]);
}

export const CRC_VARIANTS = { kermit: { init: 0x0000, xorout: 0x0000 }, x25: { init: 0xffff, xorout: 0xffff }, mcrf4xx: { init: 0xffff, xorout: 0x0000 } };
export function crc16(data, variant = "kermit") {
  const v = CRC_VARIANTS[variant];
  if (!v) throw new Error(`unknown CRC variant ${variant}`);
  let c = v.init;
  for (const x of data) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1;
  }
  return (c ^ v.xorout) & 0xffff;
}

export function padImage(b, to = PAD) {
  const n = Math.ceil(b.length / to) * to;
  if (n === b.length) return b;
  const out = new Uint8Array(n).fill(0xff);
  out.set(b);
  return out;
}

//--------------------------------------------------------------------+
// Payloads
//--------------------------------------------------------------------+
export const syncPayload = () => [1, 2, 3, 4, 0xff, 0xff];
export const signPayload = (unlock, data) => [unlock, 0x10, ...signature(data, unlock), 0x10, ...data, 0xff, 0xff, 0xff, 0xff];
export const erasePayload = (size) => [0, 0, 0, 0, ...u32(size), 0xff];
export const rebootPayload = () => [0xff, 0xff];
export const toappPayload = (size, crc) => [0, 0, 0, 0, ...u32(size), ...u16(crc)];
export const rcrcPayload = (size) => [0, 0, 0, 0, ...u32(size), 0xff, 0xff];
export function writePayload(addr, data) {
  if (!data.length || data.length > CHUNK) throw new Error("bad write size");
  const d = new Array(CHUNK).fill(0xff);
  data.forEach((x, i) => { d[i] = x; });
  return [...u32(addr), ...u16(data.length), ...d];
}

// SYNC answer
export function parseSync(payload) {
  const p = payload;
  if (p.length < 36 || p[0] !== 0) throw new Error("The keyboard's SYNC answer is not complete.");
  const sn = [...p.subarray(9, 25)];
  if (sn.some((c) => c < 0x20 || c > 0x7e)) throw new Error("The keyboard's serial number is not 16 plain characters.");
  const space = p[5] | (p[6] << 8);
  return { board: le32(p, 1), runMode: p[7], inLoader: p[7] === 255, sn, snText: String.fromCharCode(...sn), space: space >= 1000 ? space * 256 : null };
}

// Fields of a wire spec that are still unknown ([] = complete)
export function wireMissing(w) {
  if (!w) return ["everything"];
  const miss = [];
  for (const k of ["sync", "sign", "erase", "reboot", "toapp", "write", "rcrc"]) if (!Number.isInteger(w.ops?.[k])) miss.push(`${k} opcode`);
  for (const k of ["sign", "erase", "reboot", "toboot", "write"]) if (!Number.isInteger(w.unlock?.[k])) miss.push(`${k} unlock code`);
  if (!CRC_VARIANTS[w.crc]) miss.push("the CRC-16 variant");
  return miss;
}

// Program image for APP_BASE. kind "soul" | "stock". { ok, errors, bytes, size }
export function checkImage(input, model, { kind = "soul" } = {}) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const errors = [];
  if (!model) return { ok: false, errors: ["No SparkLink model this program knows."], bytes: b, size: b.length };
  if (b.length < 1024) errors.push("The file is far too small to be a keyboard program.");
  if (b.length > model.appMax) errors.push(`The file is ${b.length} bytes: past ${hex(0x08000000 + model.appBase + model.appMax, 8)} lie the keyboard's settings, which are never written.`);
  if (b.length >= 4) {
    const w = le32(b, 0), h = b[0] | (b[1] << 8);
    if ((w & 0xfff) !== 0x06f && (h & 0xe003) !== 0xa001) errors.push("It does not start like a SparkLink XS105 program (a RISC-V jump at its first byte).");
  }
  let low = Infinity;
  for (let o = 8; o + 4 <= Math.min(b.length, 0x200); o += 4) {
    let v = le32(b, o);
    if (v >= 0x08000000 && v < 0x08040000) v -= 0x08000000;
    if (v && v < 0x40000 && !(v & 1)) low = Math.min(low, v);
  }
  if (low !== Infinity && low < model.appBase) errors.push(`It is linked at 0x${hex(low & ~0x3ff, 4)}, not behind the SparkLink bootloader at 0x${hex(model.appBase, 4)}.`);
  const soul = usbDescriptorsIn(b, 0, Math.min(b.length, 0x40000)).some((u) => u.vid === 0x1209 && u.pid === 0x0001);
  if (kind === "soul" && !soul) errors.push("This is not a Soul build (it does not carry Soul's USB identity 1209:0001).");
  if (kind === "stock" && soul) errors.push("This is a Soul build, not the maker's stock file.");
  return { ok: !errors.length, errors, bytes: b, size: b.length };
}

//--------------------------------------------------------------------+
// The guard: every frame passes here before it is sent
//--------------------------------------------------------------------+
export function guard(wire = XSYD_WIRE) {
  let next = null, end = 0, erased = false;
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is sent.`); };
  return {
    check(op, payload) {
      const p = Uint8Array.from(payload);
      const same = (a) => p.length === a.length && a.every((x, i) => p[i] === x);
      if (wire.never?.[op]) no(`${wire.never[op]}`);
      switch (op) {
        case wire.ops.sync: if (!same(syncPayload())) no("a SYNC with other bytes"); return "sync";
        case wire.ops.sign:
          if (p.length !== 39 || p[1] !== 0x10 || p[18] !== 0x10 || !Object.values(wire.unlock).includes(p[0]) || !p.subarray(35).every((x) => x === 0xff)) no("a SIGN frame of another shape");
          return "sign";
        case wire.ops.erase: {
          if (p.length !== 9 || le32(p, 0) !== 0 || p[8] !== 0xff) no("an ERASE frame of another shape");
          const n = le32(p, 4);
          if (n !== 0 && (n !== end || next !== 0 || erased)) no(`an erase of ${n} bytes (the image is ${end})`);
          if (n) erased = true;
          return "erase";
        }
        case wire.ops.write: {
          if (p.length !== 6 + CHUNK) no("a WRITE frame of another shape");
          const a = le32(p, 0), n = p[4] | (p[5] << 8);
          if (!erased || a !== next || !n || n > CHUNK || a + n > end) no(`a write at ${a} (+${n}); the next one must be at ${next} and inside ${end} bytes`);
          next = a + n;
          return "write";
        }
        case wire.ops.rcrc: if (p.length !== 10 || le32(p, 0) !== 0 || le32(p, 4) !== end || next !== end) no("a CRC request before the whole image was written"); return "rcrc";
        case wire.ops.toapp: if (p.length !== 10 || le32(p, 0) !== 0 || le32(p, 4) !== end || next !== end) no("TOAPP before the whole image was written"); return "toapp";
        case wire.ops.reboot: if (!same(rebootPayload())) no("a REBOOT with other bytes"); return "reboot";
        default: no(`opcode 0x${hex(op)}, which is not one of the loader's steps`);
      }
    },
    begin(size) { next = 0; end = size; erased = false; },
  };
}

//--------------------------------------------------------------------+
// The update
//--------------------------------------------------------------------+

// io: { request(reports[], timeoutMs) -> frame | null, send(reports[]) }
async function exchange(io, g, op, payload, ms = TIMEOUT.normal) {
  g.check(op, payload);
  let r;
  try { r = await io.request(frame(op, payload), ms); }
  catch (e) { throw Object.assign(new Error(`The keyboard went away or stopped answering (${e.message}).`), { unplugged: true }); }
  if (!r || !r.ckOk) throw new Error("The keyboard's answer did not pass its checksum.");
  if (r.op === 0xff) throw Object.assign(new Error(`The keyboard refused command 0x${hex(op)} (status 0x${hex(r.payload[0])}).`), { refused: true });
  if (r.op !== (op | 0x80)) throw new Error(`The keyboard answered command 0x${hex(op)} with 0x${hex(r.op)}.`);
  return r;
}
async function signStep(io, g, sn, unlock, wire) {
  const a = await exchange(io, g, wire.ops.sign, signPayload(wire.unlock.sign, sn));
  if (a.payload[0] !== 0 || a.payload.length < 19) throw new Error("The keyboard did not give its unlock value.");
  const v = [...a.payload.subarray(3, 19)];
  const b = await exchange(io, g, wire.ops.sign, signPayload(unlock, v));
  if (b.payload[0] !== 0) throw new Error(`The keyboard did not accept unlock ${unlock}.`);
}
export async function sync(io, g, wire = XSYD_WIRE) {
  return parseSync((await exchange(io, g, wire.ops.sync, syncPayload())).payload);
}

// opts: { soul, stock: { name, bytes }, model, research, reconnect, progress }
export async function flashXsyd(io, { soul, stock, model, wire = XSYD_WIRE, research = false, reconnect = null, progress = () => {}, delay = sleep } = {}) {
  if (!XSYD_OFFERED && !research) throw Object.assign(new Error("The SparkLink V1 route is not offered: the boards' chip and a Soul build for it are not confirmed. Nothing was sent."), { notOffered: true });
  const miss = wireMissing(wire);
  if (miss.length) throw Object.assign(new Error(`The SparkLink loader's commands are not complete (${miss.join(", ")}). Nothing was sent.`), { wireUnknown: miss });
  if (!model) throw new Error("This keyboard is not a SparkLink model this program knows. Nothing was sent.");
  if (!model.chipConfirmed && !research) throw Object.assign(new Error(`The chip of the ${model.name} is not confirmed. Nothing was sent.`), { chipUnconfirmed: true });
  if (!stock || !stock.bytes) throw Object.assign(new Error("Load the maker's stock firmware file for this keyboard first. The loader cannot send the program back, so that file is the only way back. Nothing was sent."), { needStock: true });
  const sc = checkImage(stock.bytes, model, { kind: "stock" });
  if (!sc.ok) throw Object.assign(new Error(`The stock file can't be the way back: ${sc.errors[0]} Nothing was sent.`), { needStock: true });
  const so = checkImage(soul, model, { kind: "soul" });
  if (!so.ok) throw new Error(`The Soul file did not pass its checks: ${so.errors[0]} Nothing was sent.`);
  const img = padImage(so.bytes);
  let g = guard(wire);
  progress(0, "Reading the keyboard");
  let info = await sync(io, g, wire);
  if (info.space && img.length > info.space) throw new Error(`The image (${img.length} bytes) is larger than the keyboard's program space (${info.space}). Nothing was sent.`);
  if (!info.inLoader) {
    if (info.runMode !== 0) throw new Error(`The keyboard reports run mode ${info.runMode}. Nothing was sent.`);
    if (typeof reconnect !== "function") throw new Error("Internal: no reconnect handler.");
    progress(0, "Restarting into the SparkLink loader");
    await signStep(io, g, info.sn, wire.unlock.erase, wire);
    await exchange(io, g, wire.ops.erase, erasePayload(0));
    await signStep(io, g, info.sn, wire.unlock.reboot, wire);
    g.check(wire.ops.reboot, rebootPayload());
    await io.send?.(frame(wire.ops.reboot, rebootPayload()));
    io = await reconnect();
    g = guard(wire);
    const again = await sync(io, g, wire);
    if (!again.inLoader) throw new Error("The keyboard did not come back in its loader. Nothing was written.");
    if (again.board !== info.board) throw new Error("A different board came back. Nothing was written.");
    info = again;
  }
  g.begin(img.length);
  try {
    progress(0, "Erasing");
    await signStep(io, g, info.sn, wire.unlock.erase, wire);
    const e = await exchange(io, g, wire.ops.erase, erasePayload(img.length), TIMEOUT.erase);
    if (e.payload[0] !== 0) throw new Error("The loader did not erase.");
    await delay(100);
    await signStep(io, g, info.sn, wire.unlock.write, wire);
    for (let a = 0; a < img.length; a += CHUNK) {
      const part = img.subarray(a, Math.min(a + CHUNK, img.length));
      await delay(wire.writeDelay);
      const r = await exchange(io, g, wire.ops.write, writePayload(a, [...part]), TIMEOUT.write);
      if (r.payload[0] !== 0 || r.payload.length < 7 || le32(r.payload, 1) + (r.payload[5] | (r.payload[6] << 8)) !== a + part.length) throw new Error(`The write at ${a} was not confirmed.`);
      if ((a / CHUNK) % 32 === 0) progress(a / img.length, `Writing ${Math.round((a / img.length) * 100)}%`);
    }
    const c = await exchange(io, g, wire.ops.rcrc, rcrcPayload(img.length));
    const got = c.payload.length >= 11 ? c.payload[9] | (c.payload[10] << 8) : -1;
    const mine = crc16(img, wire.crc);
    if (got !== mine) throw Object.assign(new Error(`The keyboard's check number (${got < 0 ? "none" : "0x" + hex(got, 4)}) does not match the file's (0x${hex(mine, 4)}). It stays in the SparkLink loader: write again, or put the stock file back.`), { crcFailed: true });
    progress(1, "Starting the keyboard");
    await signStep(io, g, info.sn, wire.unlock.toboot, wire);
    g.check(wire.ops.toapp, toappPayload(img.length, mine));
    await io.send?.(frame(wire.ops.toapp, toappPayload(img.length, mine)));
    return { model, size: img.length, crc: mine, board: info.board };
  } catch (e) {
    e.needsStock = true;
    throw e;
  }
}

// WebHID: request = send every report of the frame, then wait for one whole
// answer frame (report ID 0, 64 bytes each)
export function hidIo(device) {
  let chain = Promise.resolve();
  const asm = assembler();
  const request = (reports, ms) => (chain = chain.catch(() => {}).then(() => new Promise((resolve, reject) => {
    asm.reset();
    const on = (ev) => {
      const f = asm.push(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice());
      if (f) { clearTimeout(t); device.removeEventListener("inputreport", on); resolve(f); }
    };
    const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("no answer")); }, ms);
    device.addEventListener("inputreport", on);
    (async () => { for (const r of reports) await device.sendReport(0, r); })().catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
  })));
  const send = (reports) => (chain = chain.catch(() => {}).then(async () => { for (const r of reports) await device.sendReport(0, r).catch(() => {}); }));
  return { request, send };
}
