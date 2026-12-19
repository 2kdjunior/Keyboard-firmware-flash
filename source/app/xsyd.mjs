// XSYD / SparkLink ("KB2") vendor bootloader over WebHID: RESEARCH ONLY.
//
// STATUS: NOT OFFERED. The user interface must not show this route.
// XSYD_OFFERED below is false and flashXsyd() refuses unless a test passes
// { research: true }. Three things are missing before it can be offered:
//   1. The bootloader's command bytes. Public sources name the steps (BL_SIGN,
//      BL_ERASE, BL_WRITE in 244-byte pieces, BL_RCRC, BL_TOAPP) but no public
//      source gives their opcodes or field layout. XSYD_WIRE holds null for
//      every one of them, and nothing is sent while any is null. One USB
//      capture (USBPcap) of the maker's updater, or a read of the vendor's web
//      driver, fills them in. app/usbcap.mjs lists the 0x5C frames of such a
//      capture (xsydFrames) for exactly that.
//   2. Which chip the board has. The AULA WIN 60/68 HE PRO/MAX image ("XS105 /
//      SI2828C") is RV32IMC with a WCH CH32V30x-like layout [guess]. No
//      SparkLink board's chip is confirmed, so XSYD_MODELS has none with
//      chipConfirmed: true.
//   3. A Soul build for that chip linked at 0x4000, behind XSYD's 16 KB
//      bootloader (the ch32v port; not in this file).
//
// What is known, and from where:
//  - Bootloader USB 1C4F:EE88 (1C4F = SiGma Micro's vendor ID); SparkLink
//    keyboards on VIDs 1CA6, 1CA5, 38A6 (and AULA WIN HE on 1CA2).
//    any-keyboard-2026-12-16/chip-families.md s.3; any-keyboard-r2/other-brands.md s.F.
//  - Steps: BL_SIGN is a TEA handshake whose keys are in the vendor's public
//    code; BL_ERASE; BL_WRITE in 244-byte pieces; BL_RCRC, a CRC-16 with the
//    reflected polynomial 0x8408; BL_TOAPP. Entering the bootloader erases the
//    application, and the maker's updater in offline mode takes any local .bin.
//    (Same research files, from shizunavn/OpenAula as read on 2026-12-16.)
//  - The XSYD "0x5C" frame of the application protocol: 5C LEN OP CK payload,
//    CK = (0x5C + LEN + OP + 0x35 + payload[LEN-1]) & 0xFF, 65-byte HID reports
//    with report ID 0. shizunavn/OpenAula docs/xsyd_knownstate.md s.2 (Apache-2.0).
//    That the bootloader uses the same frame is a GUESS.
//  - Two 128-bit TEA keys found in the maker's updater XSYD_UPDATE_LZ.exe,
//    OpenAula docs/xsyd_knownstate.md s.9. Which key BL_SIGN uses, and the
//    word order, are NOT known.
//  - Image: RV32IMC, linked 0x4000 past the start of flash, settings pages
//    0x08020000-0x08038000 in a 256 KB part, so a program may use at most
//    0x1C000 bytes (0x08004000-0x0801FFFF).
//
// What this file never does: send anything while a wire field is unknown;
// send a command that is not one of the five steps; write below 0x4000 (the
// XSYD bootloader) or at/after 0x1C000 past it (the settings); start without
// the maker's stock file for the model in hand (entering the bootloader
// erases the program, so that file is the only way back).
//
// Built and checked in host tests with an invented test wire only
// (fake_xsyd.mjs). Untested on hardware; not usable on hardware as shipped.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { usbDescriptorsIn } from "./dfu.mjs";

export const XSYD_OFFERED = false;
export const XSYD_BOOT = { vendorId: 0x1c4f, productId: 0xee88 };
export const SPARKLINK_VIDS = [0x1ca6, 0x1ca5, 0x38a6, 0x1ca2];
export const isXsydBoot = (d) => !!d && d.vendorId === XSYD_BOOT.vendorId && d.productId === XSYD_BOOT.productId;

export const MAGIC = 0x5c;
export const REPORT = 64;
export const CHUNK = 244;
export const APP_BASE = 0x4000;            // offset in flash (0x08004000)
export const APP_MAX = 0x20000 - 0x4000;  // up to the settings pages at 0x08020000
export const TIMEOUT = { normal: 1500, erase: 8000 };

// TEA keys as printed in OpenAula docs/xsyd_knownstate.md s.9
export const TEA_KEYS = {
  KEY1: "0123456789ABCDEFFEDCBA9876543210",
  KEY2: "0174236556421073CD89ABEFFEDC98BA",
};

// The bootloader's wire format. null = not known: nothing is sent.
export const XSYD_WIRE = Object.freeze({
  source: "not known: needs one USB capture of the maker's updater",
  enterBoot: null,      // app-mode frame that restarts into the bootloader (erases the program)
  ops: Object.freeze({ sign: null, erase: null, write: null, rcrc: null, toapp: null }),
  signKey: null,        // "KEY1" | "KEY2"
  keyOrder: null,       // "be" | "le": how the 16 key bytes become four 32-bit words
  crc: null,            // "kermit" | "x25" | "mcrf4xx" (all CRC-16, reflected poly 0x8408)
  bigFrameAddend: null, // checksum addend for frames longer than one report
});

// Boards that would use this route. None has its chip confirmed.
export const XSYD_MODELS = [
  { id: "aula-win-he", name: "AULA WIN 60 / 68 HE PRO or MAX", app: [[0x1ca2, 0x1901], [0x1ca2, 0x1902]], chip: "XS105 / SI2828C, RV32IMC (WCH CH32V30x-like, guess)", chipConfirmed: false, appBase: APP_BASE, appMax: APP_MAX },
];
export const xsydModel = (vid, pid) => XSYD_MODELS.find((m) => m.app.some(([v, p]) => v === vid && p === pid)) || null;

const hex = (v, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];

//--------------------------------------------------------------------+
// 0x5C frames
//--------------------------------------------------------------------+

export function checksum(len, op, payload, bigAddend = 0) {
  const last = len === 0 ? 0 : len > 60 ? bigAddend : payload[len - 1];
  return (MAGIC + len + op + 0x35 + last) & 255;
}

// A frame split into 64-byte reports (zero padded)
export function frame(op, payload = [], bigAddend = 0) {
  const p = Uint8Array.from(payload);
  if (p.length > 255) throw new Error("frame too long");
  const all = new Uint8Array(Math.ceil((4 + p.length) / REPORT) * REPORT);
  all.set([MAGIC, p.length, op, checksum(p.length, op, p, bigAddend)]);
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
      return { op: f[2], ck: f[3], payload: f.subarray(4) };
    },
    reset() { buf = null; },
  };
}

//--------------------------------------------------------------------+
// TEA and CRC
//--------------------------------------------------------------------+

export function teaKey(hexText, order = "be") {
  const b = hexText.match(/../g).map((x) => parseInt(x, 16));
  const k = new Uint32Array(4);
  for (let i = 0; i < 4; i++) {
    const w = b.slice(i * 4, i * 4 + 4);
    k[i] = order === "le" ? (w[0] | (w[1] << 8) | (w[2] << 16) | (w[3] << 24)) >>> 0 : ((w[0] << 24) | (w[1] << 16) | (w[2] << 8) | w[3]) >>> 0;
  }
  return k;
}
// Standard TEA, 32 cycles, on two 32-bit words
export function teaEncrypt(v, k) {
  let v0 = v[0] >>> 0, v1 = v[1] >>> 0, s = 0;
  for (let i = 0; i < 32; i++) {
    s = (s + 0x9e3779b9) >>> 0;
    v0 = (v0 + ((((v1 << 4) >>> 0) + k[0]) ^ (v1 + s) ^ ((v1 >>> 5) + k[1]))) >>> 0;
    v1 = (v1 + ((((v0 << 4) >>> 0) + k[2]) ^ (v0 + s) ^ ((v0 >>> 5) + k[3]))) >>> 0;
  }
  return [v0, v1];
}
export function teaDecrypt(v, k) {
  let v0 = v[0] >>> 0, v1 = v[1] >>> 0, s = 0xc6ef3720;
  for (let i = 0; i < 32; i++) {
    v1 = (v1 - ((((v0 << 4) >>> 0) + k[2]) ^ (v0 + s) ^ ((v0 >>> 5) + k[3]))) >>> 0;
    v0 = (v0 - ((((v1 << 4) >>> 0) + k[0]) ^ (v1 + s) ^ ((v1 >>> 5) + k[1]))) >>> 0;
    s = (s - 0x9e3779b9) >>> 0;
  }
  return [v0, v1];
}
// 8 bytes <-> two little-endian words
const words = (b) => [le32(b, 0), le32(b, 4)];
const bytes8 = (w) => Uint8Array.from([...u32(w[0]), ...u32(w[1])]);
export const teaBlock = (b8, k) => bytes8(teaEncrypt(words(b8), k));

export const CRC_VARIANTS = { kermit: { init: 0x0000, xorout: 0x0000 }, x25: { init: 0xffff, xorout: 0xffff }, mcrf4xx: { init: 0xffff, xorout: 0x0000 } };
export function crc16(data, variant = "x25") {
  const v = CRC_VARIANTS[variant];
  if (!v) throw new Error(`unknown CRC variant ${variant}`);
  let c = v.init;
  for (const x of data) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1;
  }
  return (c ^ v.xorout) & 0xffff;
}

//--------------------------------------------------------------------+
// Wire and images
//--------------------------------------------------------------------+

// Fields of a wire spec that are still unknown ([] = complete)
export function wireMissing(w) {
  const miss = [];
  if (!w) return ["everything"];
  for (const k of ["sign", "erase", "write", "rcrc", "toapp"]) if (!Number.isInteger(w.ops?.[k])) miss.push(`BL_${k.toUpperCase()} opcode`);
  if (!TEA_KEYS[w.signKey]) miss.push("which TEA key BL_SIGN uses");
  if (w.keyOrder !== "be" && w.keyOrder !== "le") miss.push("the TEA key word order");
  if (!CRC_VARIANTS[w.crc]) miss.push("the CRC-16 start value");
  if (!Number.isInteger(w.bigFrameAddend)) miss.push("the checksum of long frames");
  return miss;
}

// Program image for 0x4000. kind "soul" | "stock". { ok, errors, bytes, size }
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
  // Linked at 0x4000: the vector table points at or past it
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

// Every frame of a write, in order (after the handshake). Layouts of the
// payloads (offset u32 LE, then data) are the same GUESS as the opcodes:
// the capture decides.
export function plan(bytes, wire, { model = XSYD_MODELS[0] } = {}) {
  const miss = wireMissing(wire);
  if (miss.length) throw Object.assign(new Error(`The SparkLink bootloader's commands are not known yet (${miss.join(", ")}). Nothing is sent.`), { wireUnknown: miss });
  const out = [{ step: "erase", op: wire.ops.erase, payload: [...u32(model.appBase), ...u32(bytes.length)] }];
  for (let o = 0; o < bytes.length; o += CHUNK) out.push({ step: "write", op: wire.ops.write, at: o, payload: [...u32(model.appBase + o), ...bytes.subarray(o, Math.min(o + CHUNK, bytes.length))] });
  out.push({ step: "rcrc", op: wire.ops.rcrc, payload: [...u32(model.appBase), ...u32(bytes.length)] });
  out.push({ step: "toapp", op: wire.ops.toapp, payload: [0] });
  for (const f of out) guardFrame(f, wire, model);
  return out;
}

// Throws unless f is one of the five steps and stays inside the program area
export function guardFrame(f, wire, model = XSYD_MODELS[0]) {
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is sent.`); };
  if (wireMissing(wire).length) no("the bootloader's commands are not known");
  const step = Object.entries(wire.ops).find(([, v]) => v === f.op)?.[0];
  if (!step) no(`opcode 0x${hex(f.op)}, which is not one of the bootloader's five steps`);
  if (step === "write" || step === "erase" || step === "rcrc") {
    const a = le32(Uint8Array.from(f.payload), 0), n = step === "write" ? f.payload.length - 4 : le32(Uint8Array.from(f.payload), 4);
    if (step === "write" && (n < 1 || n > CHUNK)) no(`a ${n}-byte write (1 to ${CHUNK})`);
    if (a < model.appBase || a + n > model.appBase + model.appMax) no(`an address range 0x${hex(a, 5)}+${n} outside the program area 0x${hex(model.appBase, 5)}-0x${hex(model.appBase + model.appMax - 1, 5)}`);
  }
}

//--------------------------------------------------------------------+
// The write
//--------------------------------------------------------------------+

// io: { request(reports[], timeoutMs) -> reply frame { op, payload } }
// opts: { soul, stock: { name, bytes }, model, wire, research, progress, random8 }
export async function flashXsyd(io, { soul, stock, model, wire = XSYD_WIRE, research = false, progress = () => {}, random8 = () => crypto.getRandomValues(new Uint8Array(8)) } = {}) {
  if (!XSYD_OFFERED && !research) throw Object.assign(new Error("The SparkLink route is research only and not offered: its bootloader commands and the boards' chip are not confirmed. Nothing was sent."), { notOffered: true });
  const miss = wireMissing(wire);
  if (miss.length) throw Object.assign(new Error(`The SparkLink bootloader's commands are not known yet (${miss.join(", ")}). One USB capture of the maker's updater is needed. Nothing was sent.`), { wireUnknown: miss });
  if (!model) throw new Error("This keyboard is not a SparkLink model this program knows. Nothing was sent.");
  if (!model.chipConfirmed && !research) throw Object.assign(new Error(`The chip of the ${model.name} is not confirmed. Nothing was sent.`), { chipUnconfirmed: true });
  if (!stock || !stock.bytes) throw Object.assign(new Error("Load the maker's stock firmware file for this keyboard first. Entering the SparkLink bootloader erases the keyboard's program, and that file is the only way back. Nothing was sent."), { needStock: true });
  const sc = checkImage(stock.bytes, model, { kind: "stock" });
  if (!sc.ok) throw Object.assign(new Error(`The stock file can't be the way back: ${sc.errors[0]} Nothing was sent.`), { needStock: true });
  const so = checkImage(soul, model, { kind: "soul" });
  if (!so.ok) throw new Error(`The Soul file did not pass its checks: ${so.errors[0]} Nothing was sent.`);
  const steps = plan(so.bytes, wire, { model });
  const send = async (op, payload, ms = TIMEOUT.normal) => {
    try { return await io.request(frame(op, payload, wire.bigFrameAddend), ms); }
    catch (e) { throw Object.assign(new Error(`The keyboard went away or stopped answering (${e.message}). Its program is erased, so it stays in the SparkLink bootloader: write again, or put the stock file back with the maker's updater (offline mode).`), { unplugged: true }); }
  };
  const good = (r, op) => r && r.op === (op | 0x80) && r.payload[0] === 0;
  // BL_SIGN [assumed]: send a random 8-byte challenge, the loader answers it TEA-encrypted
  progress(0, "Handshake");
  const key = teaKey(TEA_KEYS[wire.signKey], wire.keyOrder);
  const ch = random8();
  const s = await send(wire.ops.sign, [...ch]);
  const want = teaBlock(ch, key);
  if (!s || s.op !== (wire.ops.sign | 0x80) || !want.every((x, i) => s.payload[1 + i] === x)) throw new Error("The SparkLink bootloader's handshake did not match. Nothing was erased.");
  for (let i = 0; i < steps.length; i++) {
    const f = steps[i];
    if (f.step === "rcrc") {
      const r = await send(f.op, f.payload);
      const got = r && r.op === (f.op | 0x80) ? r.payload[1] | (r.payload[2] << 8) : -1;
      const mine = crc16(so.bytes, wire.crc);
      if (got !== mine) throw Object.assign(new Error(`The keyboard's check number (${got < 0 ? "none" : "0x" + hex(got, 4)}) does not match the file's (0x${hex(mine, 4)}). It stays in the SparkLink bootloader: write again, or put the stock file back.`), { crcFailed: true });
      continue;
    }
    if (f.step === "toapp") { progress(1, "Restarting the keyboard"); try { await io.send?.(frame(f.op, f.payload, wire.bigFrameAddend)); } catch { /* it restarts */ } continue; }
    const r = await send(f.op, f.payload, f.step === "erase" ? TIMEOUT.erase : TIMEOUT.normal);
    if (!good(r, f.op)) throw new Error(`${f.step === "erase" ? "Erase" : `Write at 0x${hex(APP_BASE + f.at, 5)}`} failed. The keyboard stays in the SparkLink bootloader: write again, or put the stock file back.`);
    if (f.step === "write" && i % 32 === 0) progress(i / steps.length, `Writing ${Math.round((i / steps.length) * 100)}%`);
  }
  return { model, size: so.size, crc: crc16(so.bytes, wire.crc) };
}

// WebHID: request = send every report of the frame, then wait for one whole
// reply frame (report ID 0, 64 bytes each)
export function hidIo(device) {
  let chain = Promise.resolve();
  const asm = assembler();
  const request = (reports, ms) => (chain = chain.then(() => new Promise((resolve, reject) => {
    asm.reset();
    const on = (ev) => {
      const f = asm.push(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice());
      if (f) { clearTimeout(t); device.removeEventListener("inputreport", on); resolve(f); }
    };
    const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("no answer")); }, ms);
    device.addEventListener("inputreport", on);
    (async () => { for (const r of reports) await device.sendReport(0, r); })().catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
  })));
  const send = (reports) => (chain = chain.then(async () => { for (const r of reports) await device.sendReport(0, r).catch(() => {}); }));
  return { request, send };
}
