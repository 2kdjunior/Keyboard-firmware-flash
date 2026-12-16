// Soul AT32 without opening the case: through the keyboard maker's own
// updater, which stays on the chip and is never written.
//
//  - MadLions V2 (MAD60 / MAD68 HE V2): the MadLions updater, V2 flavour
//    (app/flasher.mjs with V2). Soul AT32 file: Soul-AT32-ML2.
//  - RongYuan RY5088 (Attack Shark, MonsGeek, Akko, ...): RongYuan's updater
//    3151:502A (below). Soul AT32 file: Soul-AT32-RY. Offered only for models
//    whose stock firmware RongYuan's server has, so there is a way back.
//
// The firmware side and its safety net are in fw/include/soul_vendor.h.
// RongYuan protocol: dot-agi/ry5088-flasher (MIT) docs/protocol.md and
// flasher/src/proto.rs, and our own read of the updater (research notes).
import { parseFirmware, V2 } from "./flasher.mjs";
import { ryModel } from "./ry_models.mjs";
import { ryPlatform } from "./ry_platforms.mjs";

export const VENDOR = { madlions: 1, rongyuan: 2 };

// MadLions V2 boards: normal PID -> update-mode PID (OpenMAD devices.py;
// MAD60 V2 file headers say 210D for all three MAD60 V2 models, the vendor's
// page says 210B: both are accepted for those)
export const ML2_BOOT = { 0x1120: [0x210b, 0x210d], 0x1121: [0x210c, 0x210b, 0x210d], 0x1122: [0x210d, 0x210b],
  0x11c2: [0x2179], 0x1123: [0x210e], 0x1124: [0x210f], 0x1125: [0x2110] };
export const ML2_BOOT_PIDS = [...new Set(Object.values(ML2_BOOT).flat())];

//--------------------------------------------------------------------+
// The Soul AT32 files for these updaters
//--------------------------------------------------------------------+

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// STM32-style CRC-32 over words (fw/src/soul_rescue.c soul_image_crc_sw)
export function soulCrc(words, skipA, skipB) {
  let crc = 0xffffffff;
  for (let i = 0; i < words.length; i++) {
    crc = (crc ^ (i === skipA || i === skipB ? 0 : words[i])) >>> 0;
    for (let b = 0; b < 32; b++) crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
  }
  return crc;
}

export const RY_CHIP_ID = "AT32F405 8KMKB";
export const RY_BASE = 0x08005000, RY_APP = 0x08005200, RY_END = 0x08028000;
const hasRyHeader = (b) => b.length >= 14 && new TextDecoder().decode(b.subarray(0, 14)) === RY_CHIP_ID;

// Check a Soul AT32 file made for a maker's updater: right maker, image
// header ("SOUL", length, CRC) intact, vectors where that updater starts
// the program. Returns { vendor, length, crc } or throws.
export function checkSoulVendorImage(bytes, vendor) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const hdr = vendor === VENDOR.rongyuan ? 0x200 : 0;
  const app = vendor === VENDOR.rongyuan ? RY_APP : V2.base;
  if (vendor === VENDOR.rongyuan && !hasRyHeader(b)) throw new Error("This Soul AT32 file is not the RongYuan build.");
  if (b.length % 4 || b.length < hdr + 0x400) throw new Error("This Soul AT32 file is cut short.");
  const sp = le32(b, hdr), reset = le32(b, hdr + 4);
  if (sp < 0x20000000 || sp > 0x20018000 || (reset & 1) !== 1 || reset < app || reset >= app + b.length)
    throw new Error("This Soul AT32 file does not start where the maker's updater starts a program.");
  // soul_image follows the vector table (fw/linker/at32f405-soul-vendor.ld)
  for (let o = hdr + 0x100; o < hdr + 0x400; o += 4) {
    if (le32(b, o) !== 0x4c554f53 || le32(b, o + 12) !== vendor) continue;
    const length = le32(b, o + 4), crc = le32(b, o + 8);
    if (length !== b.length - hdr) throw new Error("This Soul AT32 file's length does not match its header.");
    const words = new Uint32Array(length / 4);
    for (let i = 0; i < words.length; i++) words[i] = le32(b, hdr + i * 4);
    const k = (o - hdr) / 4;
    if (soulCrc(words, k + 1, k + 2) !== crc) throw new Error("This Soul AT32 file is damaged (its check number is wrong).");
    if (vendor === VENDOR.rongyuan && RY_BASE + b.length > RY_END) throw new Error("This Soul AT32 file is too big for RongYuan's updater.");
    if (vendor === VENDOR.madlions && b.length > V2.max) throw new Error("This Soul AT32 file is too big for the MadLions updater.");
    return { vendor, length, crc };
  }
  throw new Error("This is not a Soul AT32 file for this maker's updater.");
}

//--------------------------------------------------------------------+
// MadLions V2 stock files
//--------------------------------------------------------------------+

// A MadLions V2 stock firmware file for this keyboard (normal PID). The
// IDs in its header must be this keyboard's: a file for another board (or
// a V1 file) would never start, and only the case opening would undo it.
export function parseStockV2(bytes, pid) {
  const f = parseFirmware(bytes, V2);
  const boots = ML2_BOOT[pid];
  if (!boots) throw new Error("This is not a MadLions V2 keyboard.");
  if (f.normal[0] !== 0x373b || f.boot[0] !== 0x373b || !boots.includes(f.boot[1]))
    throw new Error(`That file is for update mode 373B:${f.boot[1].toString(16).toUpperCase().padStart(4, "0")}, not this keyboard (${boots.map((p) => "373B:" + p.toString(16).toUpperCase()).join(" or ")}). Nothing was written.`);
  return f;
}

//--------------------------------------------------------------------+
// RongYuan RY5088
//--------------------------------------------------------------------+

export const RY_VID = 0x3151;
export const RY_BOOT_PID = 0x502a;
export const RY_NORMAL_USAGE = { usagePage: 0xffff, usage: 2 };   // feature reports, report ID 0
export const RY_BOOT_USAGE = { usagePage: 0xff01 };

// Normal-mode command: 64 bytes, the first 8 sum to 0xFF (byte 7 is the check)
export function ryFrame(payload) {
  const r = new Uint8Array(64);
  r.set(payload.slice(0, 7));
  let s = 0;
  for (let i = 0; i < 7; i++) s = (s + r[i]) & 255;
  r[7] = (0xff - s) & 255;
  return r;
}
export const ryGetInfor = () => ryFrame([0x8f]);
export const ryIspPrepare = () => ryFrame([0xc5, 0x3a]);
export const ryEnterUpdater = () => ryFrame([0x7f, 0x55, 0xaa, 0x55, 0xaa]);

// GET_INFOR reply -> { devId, version } (tolerates a leading report ID 0)
export function ryParseInfor(r) {
  const p = r && r[0] === 0 && r[1] === 0x8f ? r.subarray(1) : r;
  if (!p || p.length < 9 || p[0] !== 0x8f) return null;
  return { devId: p[1] | (p[2] << 8), version: `v${p[8]}${String(p[7]).padStart(2, "0")}` };
}

export function ryChunks(slice) {
  const out = [];
  for (let i = 0; i < slice.length; i += 64) {
    const c = new Uint8Array(64).fill(0xff);
    c.set(slice.subarray(i, Math.min(i + 64, slice.length)));
    out.push(c);
  }
  return out;
}
// Byte sum of everything sent, padding included, 24 bits
export function ryChecksum(slice) {
  let s = 0;
  for (const c of ryChunks(slice)) for (const x of c) s += x;
  return s & 0xffffff;
}
const le16 = (v) => [v & 255, (v >> 8) & 255];
const le24 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255];
export function ryStart(count, size) { const f = new Uint8Array(64); f.set([0xba, 0xc0, ...le16(count), ...le24(size)]); return f; }
export function ryComplete(count, sum) { const f = new Uint8Array(64); f.set([0xba, 0xc2, ...le16(count), ...le24(sum)]); return f; }
export function ryAck(a) {
  const p = a && a[0] === 0 && a[1] === 0xab ? a.subarray(1) : a;
  if (!p || p.length < 5 || p[0] !== 0xab) return null;
  return p[4] === 0x55 ? true : p[4] === 0xaa ? false : null;
}

// What RongYuan's updater writes from 0x08005000: a stock image (whole chip
// or already from 0x5000) or a Soul RY file. Checked like ry5088-flasher:
// the chip ID, a program start inside the area the updater erases, and the
// size (the updater itself has no limit and would write into the settings).
export function rySlice(image) {
  const b = image instanceof Uint8Array ? image : new Uint8Array(image);
  let s;
  if (b.length >= 0x5200 && hasRyHeader(b.subarray(0x5000))) s = b.subarray(0x5000);
  else if (hasRyHeader(b)) s = b;
  else throw new Error("This is not a RongYuan keyboard firmware image (no \"AT32F405 8KMKB\" header).");
  // A whole-chip image carries settings after 0x08028000: only the program
  // part goes. An image that starts at 0x5000 must end before them.
  if (s.length > RY_END - RY_BASE) {
    const tail = s.subarray(RY_END - RY_BASE);
    if (b === s && tail.some((x) => x !== 0xff)) throw new Error("This image is bigger than the area RongYuan's updater erases. Nothing was written.");
    s = s.subarray(0, RY_END - RY_BASE);
  }
  // Drop the erased tail (the updater pads with 0xFF itself)
  let n = s.length;
  while (n > 0x200 && s[n - 1] === 0xff) n--;
  s = s.subarray(0, (n + 3) & ~3);
  const sp = le32(s, 0x200), reset = le32(s, 0x204);
  if (sp < 0x20000000 || sp > 0x20020000 || (reset & 1) !== 1 || reset < RY_APP || reset >= RY_END)
    throw new Error("This RongYuan image does not start like a keyboard program. Nothing was written.");
  return s;
}

// RongYuan's firmware server answer: a ZIP (member firmwareFile.bin) or a
// raw DEFLATE stream
async function inflateRaw(data) {
  const ds = new DecompressionStream("deflate-raw");
  const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
export async function ryUnpack(blob) {
  const b = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let o = 0;
    while (o + 30 <= b.length && dv.getUint32(o, true) === 0x04034b50) {
      const flags = dv.getUint16(o + 6, true), method = dv.getUint16(o + 8, true);
      let csize = dv.getUint32(o + 18, true);
      const nlen = dv.getUint16(o + 26, true), xlen = dv.getUint16(o + 28, true);
      const name = new TextDecoder().decode(b.subarray(o + 30, o + 30 + nlen));
      const start = o + 30 + nlen + xlen;
      if (flags & 8) {
        // sizes after the data: take them from the central directory
        const cd = findCentral(b, dv, name);
        if (cd == null) throw new Error("The firmware package from RongYuan could not be read.");
        csize = cd;
      }
      if (name === "firmwareFile.bin") {
        const data = b.subarray(start, start + csize);
        if (method === 0) return data.slice();
        if (method === 8) return inflateRaw(data);
        throw new Error("The firmware package from RongYuan is packed in a way this program does not read.");
      }
      o = start + csize + (flags & 8 ? 16 : 0);
    }
    throw new Error("The firmware package from RongYuan has no keyboard firmware in it.");
  }
  return inflateRaw(b);
}
function findCentral(b, dv, want) {
  for (let o = b.length - 46; o >= 0; o--) {
    if (dv.getUint32(o, true) !== 0x02014b50) continue;
    const nlen = dv.getUint16(o + 28, true);
    if (new TextDecoder().decode(b.subarray(o + 46, o + 46 + nlen)) === want) return dv.getUint32(o + 20, true);
  }
  return null;
}

export async function sha256hex(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// What can be done with a RongYuan board, by its dev_id (GET_INFOR), never
// by its USB product ID: RongYuan uses the same product IDs for boards on
// other chips (app/ry_platforms.mjs).
//   vid    the keyboard's USB vendor ID: only 3151 has a confirmed update
//          mode (3151:502A); newer IDs (39AB, ...) get no case-free install
//   stock  a saved stock copy for this dev_id (RongYuan's server, or the
//          maker's update file matched to this model): the way back
// Returns { model, platform, casefree, importable, refuse, why }:
//   casefree    Soul AT32 can go on through RongYuan's updater (once a stock
//               copy is saved, which is the way back)
//   importable  the maker's update file can give the stock copy
//   refuse      not an Artery AT32 chip: nothing is offered
export function ryVerdict(devId, { vid = RY_VID, stock = null } = {}) {
  const p = ryPlatform(devId), m = ryModel(devId);
  if (!p) return { model: null, platform: null, casefree: false, importable: false, refuse: false, why: "This RongYuan model is not on the list this program has." };
  const model = m || { devId, brand: p.brand, name: p.name, cloud: false, sha256: null, bytes: 0 };
  const label = `${model.brand} ${model.name}`;
  if (!p.at32) return { model, platform: p, casefree: false, importable: false, refuse: true, why: `The ${label} is built on ${p.chip}, not an Artery AT32 chip, so Soul can't go on it. Nothing will be sent to it.` };
  if (vid !== RY_VID) return { model, platform: p, casefree: false, importable: false, refuse: false, why: "Its USB ID is a newer RongYuan one, and the update mode behind it is not confirmed, so there is no install without opening the case, even with the maker's update file." };
  if (m?.cloud || stock) return { model, platform: p, casefree: true, importable: true, refuse: false, why: "" };
  return { model, platform: p, casefree: false, importable: true, refuse: false, why: `RongYuan's server has no stock firmware for the ${label}, so once Soul is on, there would be no way back without opening the case.` };
}

// Write through RongYuan's updater. `send(frame)` sends a 64-byte feature
// report (report ID 0), `recv()` reads one (or null). Throws on a refusal.
export async function ryWrite(send, recv, slice, progress = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  if (RY_BASE + slice.length > RY_END) throw new Error("Too big for RongYuan's updater. Nothing was written.");
  const chunks = ryChunks(slice);
  const sum = ryChecksum(slice);
  progress(0, "Starting the transfer");
  await send(ryStart(chunks.length, slice.length));
  await wait(30);
  for (let i = 0; i < chunks.length; i++) {
    await send(chunks[i]);
    if (i % 32 === 0 || i === chunks.length - 1) progress((i + 1) / chunks.length, "Writing");
    await wait(2);
  }
  await wait(30);
  await send(ryComplete(chunks.length, sum));
  await wait(60);
  let ack = null;
  try { ack = ryAck(await recv()); } catch { ack = null; }
  // A good transfer restarts the keyboard at once, so no answer is normal
  if (ack === false) throw new Error("RongYuan's updater says the transfer did not add up. The keyboard stays in update mode: try again.");
  progress(1, "Starting the new firmware");
  return ack;
}
