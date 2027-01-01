// Soul AT32 without opening the case: through the keyboard maker's own
// updater, which stays on the chip and is never written.
//
//  - MadLions boards on its Artery updater (MAD60 / MAD68 HE V2, MAD68 R,
//    MAD60 / MAD68 Pro, Light, Z60 / Z68, ...): the MadLions updater, V2 flavour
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
import { fingerprint } from "./chipid.mjs";
import { ryPlatform } from "./ry_platforms.mjs";

export const VENDOR = { madlions: 1, rongyuan: 2 };

// MadLions boards on the Artery (AT32) updater: app at 0x08010000, 2 KB
// pages, the same file header and `96 96 96 98` entry as the MAD68 HE V2.
// Source: MadLions' own web driver (hub.f.gg, May 2026 copy in
// github.com/Ahaha0214/mad68-backup, site/assets/index-bMg6fBH7.js, read as
// text only): its list of Artery ("Yateli") update-mode IDs (export Wl, 40
// IDs, all here) and its device registry (normal ID -> update-mode ID ->
// firmwareMark, the name MadLions' server files the stock firmware under).
// [normal PID, name, update-mode PIDs, mark, guess]
//  - guess: the registry gives no firmwareMark (MadLions' own page offers no
//    download for it), so its picture name is tried; the file that comes back
//    must still carry this keyboard's IDs, or it is not used.
//  - MAD60 V2: file headers say 210D for all three models, the registry says
//    210B: both are accepted for those (OpenMAD devices.py, Leiifa60-HE).
export const ML2_MODELS = [
  [0x1120, "MAD60 HE V2", [0x210b, 0x210d], "mad60", true], [0x1121, "MAD60 HE V2 RGB", [0x210c, 0x210b, 0x210d], "mad60", true],
  [0x1122, "MAD60 HE V2 Ultra", [0x210d, 0x210b], "mad60"], [0x11c2, "MAD60 HE RGB V2", [0x2179], "Mad60"],
  [0x1123, "MAD68 HE V2", [0x210e], "mad68", true], [0x1124, "MAD68 HE V2 RGB", [0x210f], "mad68", true], [0x1125, "MAD68 HE V2 Ultra", [0x2110], "mad68"],
  [0x1202, "MAD60 HE RGB (ISO)", [0x2195], "Mad60"],
  [0x10a7, "MAD68 R", [0x204e], "mad68r"],
  [0x10ae, "MAD68 Pro", [0x2054], "mad68pro"], [0x10bd, "MAD68 Pro", [0x2064], "mad68pro"], [0x10d6, "MAD68 Pro", [0x2075], "mad68pro"],
  [0x10d7, "MAD68 Pro", [0x2076], "mad68pro"], [0x1108, "MAD68 Pro", [0x2091], "mad68pro"],
  [0x10ad, "MAD60 Pro", [0x2053], "mad60", true], [0x1103, "MAD60 Pro", [0x208e], "mad60", true], [0x1104, "MAD60 Pro", [0x208f], "mad60", true],
  [0x1105, "MAD60 Pro", [0x2090], "mad60", true], [0x110a, "MAD60 Pro", [0x2101], "mad60", true], [0x10bc, "MAD60 Pro", [0x2063], "mad60", true],
  [0x10bb, "MAD60 Light", [0x2060], "mad60", true], [0x10b8, "MAD68 Light", [0x2061], "mad68", true],
  [0x10f6, "MAD Light 60 HE", [0x2085], "mad60-light"], [0x1144, "MAD Light 68 HE", [0x212d], "mad60-light", true],
  [0x1139, "MAG68", [0x2124], "mag68", true],
  [0x112a, "Z60 Ultra", [0x2115], "z60", true], [0x112b, "Z60 Ultra", [0x2116], "z60", true], [0x112c, "Z60 Ultra", [0x2117], "z60", true],
  [0x1136, "Z68 Ultra", [0x2121], "z68", true], [0x1137, "Z68 Ultra", [0x2122], "z68", true], [0x1138, "Z68 Ultra", [0x2123], "z68", true],
  [0x110b, "MAD63 HE", [0x2102], "mad63", true],
  [0x10a9, "FIRE68", [0x2050], "fire68-ultra", true], [0x10aa, "FIRE68 Pro", [0x2051], "fire68-ultra", true],
  [0x10ab, "FIRE68 Ultra", [0x2052], "fire68-ultra", true], [0x1077, "FIRE68 Ultra Limited", [0x2031], "fire68-ultra", true],
  [0x10a3, "NANO68", [0x204a], "nano68"], [0x10c5, "NANO68", [0x206a], "nano68"],
  [0x10a4, "NANO68 Pro", [0x204b], "nano68", true], [0x10a5, "NANO68 Pro", [0x204c], "nano68", true],
];
// The MAD60 / MAD68 HE V2: the boards the route was built on (open firmware
// has run this way on a real MAD60 HE V2)
export const ML2_V2 = new Set([0x1120, 0x1121, 0x1122, 0x11c2, 0x1123, 0x1124, 0x1125]);
export const ML2_BOOT = Object.fromEntries(ML2_MODELS.map(([pid, , boots]) => [pid, boots]));
export const ML2_BOOT_PIDS = [...new Set(Object.values(ML2_BOOT).flat())];

// The name MadLions' server files a keyboard's stock firmware under
// (firmware/<vid>/<update-mode pid>/<mark>), by normal PID: the ML2 boards
// above, the V1 boards and the RISC-V ("Fire") boards, from the same registry
export const STOCK_MARKS = {
  ...Object.fromEntries(ML2_MODELS.map(([pid, , , mark]) => [pid, mark])),
  0x1053: "Mad60", 0x1054: "Mad60", 0x1055: "Mad60", 0x1056: "Mad60", 0x105d: "Mad60",
  0x1057: "Mad68", 0x1058: "Mad68", 0x1059: "Mad68", 0x105a: "Mad68", 0x105c: "Mad68",
  0x1038: "Fire68", 0x1047: "Fire68", 0x104e: "Fire68", 0x1050: "Fire68", 0x1052: "fire68", 0x10d5: "fire68",
  0x103b: "Fire68Pro", 0x1051: "Fire68Pro", 0x1061: "Fire68Ultra", 0x10c1: "Fire68Ultra", 0x10eb: "Fire68Ultra",
  0x10f2: "fire68-v2", 0x10f3: "fire68-v2", 0x10f4: "fire68-v2", 0x10f5: "fire68-v2",
  0x1064: "Nano68", 0x106b: "Nano68", 0x106d: "Nano68", 0x10ff: "Nano68", 0x1100: "Nano68", 0x1101: "Nano68", 0x110c: "Nano68",
  0x113a: "Nano68", 0x1143: "Nano68", 0x11a1: "Nano68", 0x106e: "Mad68R", 0x10a8: "Mad68R",
  0x10d3: "mad68pro", 0x10d4: "mad68pro", 0x1102: "mad68pro", 0x1109: "mad68pro", 0x1131: "mad68pro",
};
// Names to try, in order: the exact one, then the other case (MadLions'
// server has both "Mad60" and "mad60" in use). [] for a keyboard not listed.
export function stockMarks(pid) {
  const m = STOCK_MARKS[pid];
  if (!m) return [];
  const flip = (m[0] === m[0].toUpperCase() ? m[0].toLowerCase() : m[0].toUpperCase()) + m.slice(1);
  return [...new Set([m, flip, m.toLowerCase()])];
}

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
  const imageEnd = vendor === VENDOR.rongyuan ? RY_BASE + b.length : app + b.length;
  if (sp < 0x20000000 || sp > 0x20018000 || (reset & 1) !== 1 || reset < app || reset >= imageEnd)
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

// The start-up test (Soul-AT32-ML2-test): what the time the keyboard spent
// away from update mode says. Soul's test build, before it goes back to the
// updater by itself, stays off USB for a set time (fw soul_vendor_hw.c
// SOUL_DIAG_*): 4 s image check failed, 8 s fault, 12 s stopped itself, 16 s
// 3 failed starts, 22 s no crystal (after looking for 1 s), 20 s + 5 s per
// stage reached after a watchdog reset (and the hang before it), 45 / 53 s
// running but no PC in 20 s. On a MAD Light 60 HE (2026-12-22) the hang and
// the restarts add 9.0 s. awayMs: from the updater going to it coming back;
// soulSeen: Soul reached the PC in between.
const HUNG = ["at the very start", "starting its clocks", "starting the USB clocks", "loading its settings", "starting the key sensors", "starting USB", "in its main loop"];
export const ML2_TEST_REASONS = [
  [0, 3000, "refused", "MadLions' updater did not start Soul at all: it came straight back to update mode."],
  [3000, 7000, "image", "Soul started, but its image check failed (the firmware on the chip is not what was sent), so it went back to update mode."],
  [7000, 11000, "fault", "Soul started and crashed (a fault), so it went back to update mode."],
  [11000, 15000, "stop", "Soul started and stopped itself (start-up error), so it went back to update mode."],
  [15000, 19500, "failed", "Soul started several times without reaching the PC, so it went back to update mode."],
  [22500, 26500, "crystal", "Soul started, but the keyboard's crystal (its USB clock) never did, so it went back to update mode."],
  ...HUNG.map((where, i) => [26500 + 5000 * i, 31500 + 5000 * i, `hang-${i}`, `Soul started but froze ${where}, so its watchdog sent it back to update mode.`]),
  [64000, 70500, "no-bus", "Soul is running, but the PC never saw it on USB, so it went back to update mode."],
  [70500, 80000, "no-setup", "Soul is running and the PC saw it, but USB was never set up, so it went back to update mode."],
];
export function ml2StartVerdict({ awayMs, soulSeen = false, back = "updater" }) {
  if (back === "soul") return { code: "ok", text: "Soul started and reached the PC." };
  if (back === "app") return { code: "app", text: "A MadLions firmware started instead of Soul." };
  if (awayMs == null) return { code: back === "none" ? "none" : "stayed", text: back === "none" ? "Nothing came back on USB within the test's time." : "The updater never restarted after the write." };
  const r = ML2_TEST_REASONS.find(([lo, hi]) => awayMs >= lo && awayMs < hi) || [0, 0, "unclear", "It came back to update mode after a time that matches none of the test's reasons."];
  return { code: r[2], text: r[3] + (soulSeen ? " (Soul did reach the PC for a moment first.)" : "") };
}

//--------------------------------------------------------------------+
// MadLions stock files (Artery updater)
//--------------------------------------------------------------------+

// AT32F405: 96 KB of RAM from 0x20000000 (Leiifa60-HE hardware notes)
export const AT32F405_RAM_TOP = 0x20018000;
export const NOT_AT32 = "That stock firmware is not for the chip Soul AT32 is built for, so Soul AT32 can't go on this keyboard without opening the case. Nothing was written.";

// Is this stock program built for an Artery AT32F405 with its program at
// 0x08010000, the chip and layout Soul-AT32-ML2 is made for? Throws NOT_AT32.
//  - the initial stack pointer is inside the AT32F405's RAM (a V1 Geehy
//    APM32F405 program sets it higher), the reset vector inside the image;
//  - the chip check of app/chipid.mjs, used here only to refuse: a program
//    that reads the chip ID where ST/Geehy keep it, or that uses another
//    chip family's addresses, is not for an AT32F405;
//  - hs: also require the high-speed USB block (0x40040000) the ML2 build
//    uses. Asked for the boards beyond the MAD60 / MAD68 HE V2, whose exact
//    Artery part MadLions does not name (an AT32F403A / F415 has no
//    high-speed USB, so Soul's USB would never start on it).
export function checkMl2StockChip(image, file, { hs = false } = {}) {
  const sp = le32(image, 0), reset = le32(image, 4);
  if (sp <= 0x20000000 || sp > AT32F405_RAM_TOP || (sp & 3) || (reset & 1) !== 1 || reset < V2.base + 0x40 || reset >= V2.base + image.length)
    throw new Error(NOT_AT32);
  const fp = fingerprint(file);
  const stId = (fp.secondSignals || []).some((s) => /where ST keeps it/.test(s));
  if (fp.arch !== "arm" || (fp.family && fp.family !== "stf4" && fp.confidence !== "low") || (fp.vendor && fp.vendor !== "Artery") || stId)
    throw new Error(NOT_AT32);
  if (hs && !(fp.scores?.stf4?.hits || []).includes("USB high speed")) throw new Error(NOT_AT32);
  return fp;
}

// A MadLions stock firmware file for this keyboard (normal PID), on the
// Artery updater. The IDs in its header must be this keyboard's, and its
// program must be for the AT32F405 at 0x08010000: a file for another board
// (or a V1 file) would never start, and only the case opening would undo it.
export function parseStockV2(bytes, pid) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const f = parseFirmware(b, V2);
  const boots = ML2_BOOT[pid];
  if (!boots) throw new Error("This keyboard is not on MadLions' Artery updater list.");
  if (f.normal[0] !== 0x373b || f.boot[0] !== 0x373b || !boots.includes(f.boot[1]))
    throw new Error(`That file is for update mode 373B:${f.boot[1].toString(16).toUpperCase().padStart(4, "0")}, not this keyboard (${boots.map((p) => "373B:" + p.toString(16).toUpperCase()).join(" or ")}). Nothing was written.`);
  checkMl2StockChip(f.image, b, { hs: !ML2_V2.has(pid) });
  return f;
}

//--------------------------------------------------------------------+
// RongYuan RY5088
//--------------------------------------------------------------------+

export const RY_VID = 0x3151;
export const RY_BOOT_PID = 0x502a;
// Brands that put RongYuan's board on a USB vendor ID of their own (or a newer
// RongYuan one): what the update mode is called there is read from a whole
// stock copy (ryBootIdIn), never guessed
export const RY_OWN_VIDS = [0x39ab, 0x38ee, 0x379a, 0x374a, 0x046a, 0x0db0, 0x391d, 0x38a9, 0x39a8, 0x3984, 0x0984, 0x14a5, 0x2ea8, 0x3299, 0x331a, 0x54ab];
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
  if (sp < 0x20000000 || sp > AT32F405_RAM_TOP || (reset & 1) !== 1 || reset < RY_APP || reset >= RY_END)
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

// Which USB ID RongYuan's updater will come back with, read from a whole
// stock image (updater + program): the updater's own USB descriptor is in it
// in plain bytes (12 01 .. 40 VID PID; checked on the public 2679 and 2949
// whole-chip copies: 3151:502A, and on the 8K receiver's: 3151:5039).
// Returns { vid, pid }, or null when the image has only the program part, or
// when the answer is not one clear one.
export function ryBootIdIn(image) {
  const b = image instanceof Uint8Array ? image : new Uint8Array(image);
  if (b.length < 0x5010 || !hasRyHeader(b.subarray(0x5000))) return null;
  const hits = [];
  for (let i = 0; i + 14 < 0x5000; i++) {
    if (b[i] !== 0x12 || b[i + 1] !== 0x01) continue;
    for (let j = i + 4; j <= i + 7; j++) {
      if (b[j] !== 0x40) continue;
      const vid = b[j + 1] | (b[j + 2] << 8), pid = b[j + 3] | (b[j + 4] << 8);
      if (vid === RY_VID || RY_OWN_VIDS.includes(vid)) { hits.push({ vid, pid }); break; }
    }
  }
  return hits.length && hits.every((h) => h.vid === hits[0].vid && h.pid === hits[0].pid) ? hits[0] : null;
}

// What can be done with a RongYuan board, by its dev_id (GET_INFOR), never
// by its USB product ID: RongYuan uses the same product IDs for boards on
// other chips (app/ry_platforms.mjs).
//   vid    the keyboard's USB vendor ID. 3151: the update mode is known
//          (3151:502A). Any other: only a whole stock copy says what the
//          keyboard comes back as in update mode, so nothing is sent before one
//          is saved
//   stock  a saved stock copy for this dev_id (RongYuan's server, the maker's
//          update file, or a copy another owner made of the same model): the
//          way back. stock.boot = ryBootIdIn(the whole copy)
// Returns { model, platform, casefree, importable, oneWay, boot, refuse, why }:
//   casefree    Soul AT32 can go on through RongYuan's updater (once a stock
//               copy is saved, which is the way back)
//   importable  a file can give the stock copy
//   oneWay      the owner may choose to install with no stock copy at all
//   boot        { vid, pid } the update mode must show, or null (not known yet)
//   refuse      not an Artery AT32 chip: nothing is offered
export function ryVerdict(devId, { vid = RY_VID, stock = null } = {}) {
  const p = ryPlatform(devId), m = ryModel(devId);
  const no = { casefree: false, importable: false, oneWay: false, boot: null, refuse: false };
  if (!p) return { model: null, platform: null, ...no, why: "This RongYuan model is not on the list this program has." };
  const model = m || { devId, brand: p.brand, name: p.name, cloud: false, sha256: null, bytes: 0 };
  const label = `${model.brand} ${model.name}`;
  if (!p.at32) return { model, platform: p, ...no, refuse: true, why: p.why ? `The ${label} ${p.why}` : `The ${label} is built on ${p.chip}, not an Artery AT32 chip, so Soul can't go on it. Nothing will be sent to it.${p.note ? ` ${p.note}` : ""}` };
  const base = { model, platform: p, ...no, importable: true };
  const boot = stock?.boot && Number.isInteger(stock.boot.vid) && Number.isInteger(stock.boot.pid) ? stock.boot : null;
  if (vid !== RY_VID) {
    if (stock && boot && (boot.vid === RY_VID || boot.vid === vid)) return { ...base, casefree: true, boot, why: "" };
    if (stock) return { ...base, why: "The saved stock copy has only the keyboard's program in it. This keyboard has a USB ID of its own, so a whole copy is needed: it also says how the keyboard shows up in update mode." };
    if (m?.cloud) return { ...base, casefree: true, why: "" };
    return { ...base, why: `RongYuan's server has no stock firmware for the ${label}. A whole stock copy is needed first: it is the way back, and it says how this keyboard shows up in update mode.` };
  }
  const at = boot || { vid: RY_VID, pid: RY_BOOT_PID };
  if (m?.cloud || stock) return { ...base, casefree: true, boot: at, why: "" };
  return { ...base, oneWay: true, boot: at, why: `RongYuan's server has no stock firmware for the ${label}, so once Soul is on, there would be no way back without opening the case.` };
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
