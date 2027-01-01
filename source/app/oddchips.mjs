// The "odd chips": keyboards Soul HE cannot take yet, and what is known about
// each (research round 3, 2026-12-19: docs/ODD-CHIPS.md and
// research/any-keyboard-r3/oddchips.md). Read-only: nothing here talks to a
// keyboard. The functions only look at files and build plain-English answers.
//
// What it covers:
//  - RongYuan's non-AT32 platforms (YiChip yc3121 / yc3123 / yc500, RongYuan
//    "ry6602" = WCH CH584M, "ry6609", Panchip pan1086) and the RongYuan vendor
//    boot those boards share (enter with 7F 55 AA 55 AA, write with BA C0 /
//    64-byte chunks / BA C2). ryBootPlan() only works out what such a write
//    would contain; no code in Soul HE sends it.
//  - RongYuan firmware files: the YiChip layout (flash at 0x01000000) and the
//    CH58x layout (20 KB vendor boot, app at 0x5000, a 16-byte chip tag at
//    app + 0x300).
//  - SteelSeries GG firmware files: the Gen 1 1 MB container and the raw Gen 3
//    images (model from the USB names inside).
//
// Sources (public): dniminenn/sharkfin docs/PROTOCOL.md (GPL-3; RongYuan boot
// dispatcher read from a YiChip bootloader image), tapir/epomaker-th80-v2-
// patches README + re/FINDINGS.md (RY6602 = CH584M, vendor boot 3151:5057),
// RT-Thread bsp/yichip (Apache-2.0), openwch/ch585 README, Ven0m0/
// steelseriesgg-rs docs/development/firmware-notes.md + gg-keyboard-apis.md
// (MIT), fwupd plugins/steelseries (LGPL-2.1+). [guess] marks inference.
import { fingerprint, chipLines, yichipStubTables } from "./chipid.mjs";

const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const hex = (v, n = 4) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const latin = (b) => new TextDecoder("latin1").decode(b);

// --- RongYuan platforms ------------------------------------------------------
// verdict: "no" (not today, and no clear way), "later" (a case-free route
// exists through the maker's own boot, but Soul needs a new chip port first),
// "at32" (Soul AT32 runs on it today).
export const ODD_PLATFORMS = {
  yc3121: {
    chip: "YiChip YC3121",
    core: "ARM Cortex-M0, 96 MHz",
    memory: "64 KB RAM, 512 KB or 1 MB flash (read through a cache at 0x01000000)",
    usb: "full speed (12 Mbit/s), so 1000 Hz",
    adc: "10-bit, 8 inputs, 0 to 1.2 V on the -L part",
    boot: "RongYuan vendor boot: 7F 55 AA 55 AA, then BA C0 / 64-byte chunks / BA C2 (byte sum). Boot USB ID differs by board (3151:4016 seen on a K86 and in the M1W boot). The boot starts the app when 4 bytes at flash 0x01000120 are blank; the app's 7F command writes them (app/yichip.mjs)",
    readBack: "no: the vendor boot has no read command, and the chip's debug port was never seen open",
    signature: "none: the vendor boot's write path has only a byte sum + read-back compare, and it starts the app with no check at all (read from the public VGN A75 v1.12 file); the update files are plain, not encrypted",
    soul: "not yet: RT-Thread's YC3121 header names the USB registers but not their bits, there is no public USB or ADC driver (the full datasheet is marked confidential), no USB stack has a port, and its 10-bit ADC is coarse for Hall sensors",
    verdict: "no",
  },
  yc500: {
    chip: "YiChip YC3121 (RongYuan's \"yc500\" firmware generation)",
    core: "ARM Cortex-M0, 96 MHz", memory: "as yc3121", usb: "full speed", adc: "as yc3121",
    boot: "as yc3121; the maker's tool skips the first 64 KB of the file", readBack: "no", signature: "as yc3121",
    soul: "as yc3121", verdict: "no",
  },
  yc3123: {
    chip: "YiChip YC3123 (YC3122 / YC3123 family)",
    core: "ARM Cortex-M0 plus a RISC-V core, up to 192 MHz; the keyboard program is Cortex-M0 code at 0x01000000",
    memory: "320 KB RAM, 512 KB to 4 MB flash",
    usb: "USB 2.0 (speed on these boards not confirmed)",
    adc: "12-bit on some parts, 10-bit on others",
    boot: "RongYuan vendor boot, as yc3121; the maker's tool skips the first 20 KB of the file",
    readBack: "no", signature: "as yc3121",
    soul: "not yet: same missing USB documentation as YC3121 (only the GPIO / UART parts of the SDK are public)",
    verdict: "no",
  },
  ry6602: {
    chip: "WCH CH584M (RongYuan prints \"RY6602\" on it)",
    core: "WCH QingKe RISC-V V3C",
    memory: "96 KB RAM, 448 KB program flash + 32 KB data flash",
    usb: "full speed, so 1000 Hz",
    adc: "12-bit, 14 inputs",
    boot: "RongYuan vendor boot in the first 20 KB: 7F 55 AA 55 AA -> 3151:5057 \"USB Keyboard Boot\" (seen on 3151:5056 boards); it erases the app on entry, takes image[0x5000:] as BA C0 / 64-byte chunks / BA C2",
    readBack: "no: chip read-out and debug are locked (CFG_ROM_READ=0, CFG_DEBUG_EN=0), and the vendor boot has no read",
    signature: "none: the boot starts any app whose 16-byte tag at 0x5300 reads \"CH584M 1KKB 1M  \"; a community-patched firmware runs on a TH80 V2",
    soul: "needs a Soul port to CH58x (RISC-V, WCH's public SDK, a USB driver; no ready TinyUSB port). Safety net with the case open: the PB22 boot pad starts WCH's ROM loader (1A86:55E0), which can rewrite everything",
    verdict: "later",
  },
  ry6609: {
    chip: "RongYuan \"ry6609\": most likely WCH CH585 [guess: the 8 kHz boards need high-speed USB, which CH585 has and CH584 lacks]",
    core: "WCH QingKe RISC-V V3C [guess]", memory: "128 KB RAM, 512 KB flash [guess, CH585]",
    usb: "high speed (8000 Hz boards)", adc: "12-bit, 14 inputs [guess, CH585]",
    boot: "RongYuan vendor boot [guess: same family as ry6602; not seen]", readBack: "no [guess]", signature: "not known",
    soul: "as ry6602, plus the CH585 high-speed USB block", verdict: "later",
  },
  pan1086: {
    chip: "Panchip PAN1086", core: "not checked", memory: "not checked", usb: "not checked", adc: "not checked",
    boot: "not checked", readBack: "not known", signature: "not known", soul: "no work done", verdict: "no",
  },
};

// "yc3123_k2505_soc" -> "yc3123"; "ry5088_..." -> "ry5088"; unknown -> null
export function platformOf(internalName) {
  const m = /^(yc3121|yc3123|yc500|ry6602|ry6609|ry5088|pan1086)(?:_|$)/i.exec(String(internalName || "").trim());
  return m ? m[1].toLowerCase() : null;
}

// --- RongYuan vendor boot: what a write would contain (never sent) ------------
// skip: 0x5000 for "gen2" boards (ry6602, yc3123, ry5088 style), 0x10000 for
// yc500 boards. Returns the init and verify reports the vendor tools send, so a
// future flasher (and its tests) can be checked against the public tools.
export function ryBootPlan(image, { skip = 0x5000 } = {}) {
  const b = image instanceof Uint8Array ? image : new Uint8Array(image);
  if (b.length <= skip) return { ok: false, why: `file is ${b.length} bytes, nothing after the first ${skip}` };
  const payload = b.subarray(skip);
  const len = payload.length, cnt = Math.ceil(len / 64);
  let sum = 0;
  for (const x of payload) sum = (sum + x) >>> 0;
  const init = [0xba, 0xc0, cnt & 0xff, (cnt >> 8) & 0xff, len & 0xff, (len >> 8) & 0xff, (len >> 16) & 0xff];
  const verify = [0xba, 0xc2, cnt & 0xff, (cnt >> 8) & 0xff, sum & 0xff, (sum >> 8) & 0xff, (sum >> 16) & 0xff, (sum >>> 24) & 0xff,
    len & 0xff, (len >> 8) & 0xff, (len >> 16) & 0xff, (len >>> 24) & 0xff];
  const problems = [];
  if (cnt > 0xffff) problems.push("too many 64-byte chunks for the 16-bit count");
  if (len > 0xffffff) problems.push("longer than the 24-bit length the boot compares");
  return { ok: !problems.length, problems, skip, len, cnt, sum, init, verify,
    note: "Soul HE never sends this: it only shows what the maker's tool would send for this file." };
}
// The boot's verify reply, byte 4
export const RY_BOOT_VERIFY = { 0x55: "written and read back OK", 0xaa: "byte sum did not match", 0xbb: "the app's chip tag is wrong", 0xcc: "read-back found an error" };

// --- RongYuan CH58x ("ry6602") image -------------------------------------------
const CH58X_TAG = /^CH58[45]M? [0-9A-Z]+ [0-9A-Z]+ */;
export function ryCh58xImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (const [off, layout] of [[0x5300, "full flash image (20 KB vendor boot + app)"], [0x300, "app only (starts at flash 0x5000)"]]) {
    if (b.length < off + 16) continue;
    const tag = latin(b.subarray(off, off + 16));
    if (!CH58X_TAG.test(tag)) continue;
    const appAt = off - 0x300;
    const r = { chip: tag.startsWith("CH585") ? "WCH CH585" : "WCH CH584M", tag, tagAt: off, layout, appAt, appBase: 0x5000, appBytes: b.length - appAt };
    if (appAt === 0x5000) {
      const id = le32(b, 0x4004);
      r.devId = id === 0xffffffff ? null : id;
      r.flag = le32(b, 0x4000) === 0x55aa55aa ? "update-mode flag set" : "no update-mode flag";
      r.bootJump = le32(b, 0) & 0x7f;                                    // 0x6f = RISC-V "j"
    }
    r.limitOk = r.appBytes <= 0x5b000;                                  // the boot erases 0x5000..0x60000
    return r;
  }
  return null;
}

// --- RongYuan YiChip image ----------------------------------------------------------
// Stub tables (see chipid.yichipStubTables): the first is the bootloader's
// when the file is a whole-flash image, a later one the app's. [guess] on
// which is which: no RongYuan YiChip image was public to check against.
export function ryYiChipImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const at = yichipStubTables(b, b.length);
  if (!at.length) return null;
  // One layout per file: RongYuan update files keep stubs near the start
  // (file 0x1C = flash 0x0100021C). RT-Thread whole-flash images keep them
  // after a 0x200-byte header (file 0x21C = flash 0x0100021C).
  const rongyuan = at[0] < 0x200;
  const stubOff = rongyuan ? 0x1c : 0x21c;
  const flashBase = rongyuan ? 0x01000200 : 0x01000000;
  const starts = at.map((o) => o - stubOff).filter((o) => o >= 0);
  return { chip: "YiChip YC3121 / YC3123", stubTables: at, programStarts: starts, flashBase,
    layout: rongyuan ? "RongYuan update file" : "whole-flash / RT-Thread image",
    note: rongyuan
      ? "Flash addresses assume offset 0 of the file is flash 0x01000200 (RongYuan YiChip update file, app/yichip.mjs)"
      : "Flash addresses assume offset 0 of the file is flash 0x01000000, as in files linked with RT-Thread's startup" };
}

// --- SteelSeries GG files ------------------------------------------------------------
// PIDs from steelseriesgg-rs gg-keyboard-apis.md / firmware-notes.md; boot = app + 1
export const SS_MODELS = [
  { name: "Apex Pro TKL 2023", pid: 0x1628, gen: 3, chip: "STM32L4-class [guess]", match: /Apex Pro TKL 2023/ },
  { name: "Apex Pro TKL 2024 (Gen 3)", pid: 0x1642, gen: 3, chip: "STM32L4-class [guess]", match: /Apex Pro TKL 2024(?! (?:Cyber|Steel))|Apex Pro TKL Gen 3/ },
  { name: "Apex Pro TKL 2024 Cyber / Steel", pid: 0x1660, gen: 3, chip: "STM32L4-class [guess]", match: /Apex Pro TKL 2024 (?:Cyber|Steel)/ },
  { name: "Apex Pro Mini 2024", pid: 0x1648, gen: 3, chip: "STM32L412RB (as the Mini) [guess]", match: /Apex Pro Mini 2024/ },
  { name: "Apex Pro Mini", pid: 0x161e, gen: 3, chip: "STM32L412RB (Zephyr board page)", match: /Apex Pro Mini(?! 2024| Wireless)/ },
  { name: "Apex 9 TKL", pid: 0x1634, gen: 3, chip: "not checked", match: /Apex 9 TKL/ },
  { name: "Apex 9 Mini", pid: 0x1620, gen: 3, chip: "not checked", match: /Apex 9 Mini/ },
  { name: "Apex Pro (Gen 1)", pid: 0x1610, gen: 1, chip: "2x STM32F103 (TechPowerUp)", match: /Apex Pro(?! TKL| Mini)/ },
  { name: "Apex Pro TKL (Gen 1)", pid: 0x1614, gen: 1, chip: "2x STM32F103 [guess]", match: /Apex Pro TKL(?! 20)/ },
];
function ssModelFromNames(b) {
  const t = latin(b);
  const u = t.replace(/([\x20-\x7e])\0/g, "$1");                     // UTF-16LE descriptors -> plain text
  const names = [...new Set((u.match(/SteelSeries Apex[ -~]{0,40}/g) || []).map((s) => s.trim()))];
  for (const m of SS_MODELS) if (names.some((n) => m.match.test(n))) return { model: m, names };
  return { model: null, names };
}
// Gen 1: "a5 a5 01 00", u32 total size, then (offset, size) pairs [layout partly guessed]
export function parseSteelSeriesGen1(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 16 || b[0] !== 0xa5 || b[1] !== 0xa5 || b[2] !== 0x01 || b[3] !== 0x00) return null;
  const total = le32(b, 4);
  const records = [];
  for (let o = 8; o + 8 <= Math.min(b.length, 0x400); o += 8) {
    const off = le32(b, o), size = le32(b, o + 4);
    if (!off || !size || off % 0x1000 || off + size > b.length || size > b.length) break;
    const sp = le32(b, off), reset = le32(b, off + 4);
    records.push({ offset: off, size, sp, reset, armApp: sp >= 0x20000000 && sp < 0x20100000 && (reset & 1) === 1 });
  }
  return { gen: 1, total, totalMatches: total === b.length, records };
}
export function steelSeriesImage(bytes, { name = "" } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const g1 = parseSteelSeriesGen1(b);
  const { model, names } = ssModelFromNames(b);
  if (g1) return { ...g1, model: model?.name || null, pid: model?.pid ?? null, names };
  if (!model && !/^firmware-apex/i.test(name)) return null;
  const sp = le32(b, 0), reset = le32(b, 4);
  const r = { gen: model?.gen ?? 3, model: model?.name || null, pid: model?.pid ?? null, bootPid: model ? model.pid + 1 : null, chip: model?.chip || null,
    size: b.length, sp, reset, names, recovery: names.some((n) => /Recovery/.test(n)) };
  // Apex Pro TKL 2023 / 2024: app at 0x08009000 (steelseriesgg-rs, default-handler rule)
  if ((reset >>> 16) === 0x0800 || (reset >>> 16) === 0x0801) {
    r.base = reset >= 0x08009000 && reset < 0x08009000 + b.length ? 0x08009000 : null;
    r.bootloaderKB = r.base ? (r.base - 0x08000000) / 1024 : null;
  }
  return r;
}

// --- One answer for a file --------------------------------------------------------------
// Returns chipid's fingerprint plus what this module adds, and plain lines.
export function oddFingerprint(bytes, { name = "" } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chip = fingerprint(b, { name });
  const lines = chipLines(chip);
  let kind = null, details = null;
  const ss = steelSeriesImage(b, { name });
  const ch = !ss && ryCh58xImage(b);
  const yc = !ss && !ch && chip.family === "yichip" ? ryYiChipImage(b) : null;
  if (ss) {
    kind = "steelseries"; details = ss;
    lines.push(`SteelSeries GG file${ss.model ? `: ${ss.model} (USB 1038:${hex(ss.pid)})` : ""}${ss.gen === 1 ? `, Gen 1 container with ${ss.records.length} program(s)` : ""}`);
    if (ss.base) lines.push(`Program starts at 0x${hex(ss.base, 8)}: SteelSeries' own bootloader keeps the first ${ss.bootloaderKB} KB`);
    lines.push("Soul HE: no route yet. SteelSeries' bootloader was never published, so nobody knows if it checks a signature (docs/ODD-CHIPS.md).");
  } else if (ch) {
    kind = "rongyuan-ch58x"; details = ch;
    lines.push(`RongYuan firmware for ${ch.chip} (their \"ry6602\" platform): ${ch.layout}${ch.devId != null ? `, device id ${ch.devId}` : ""}`);
    lines.push("Soul HE: keep this file safe. It is the only way back on these boards (the chip cannot be read). Soul does not run on this chip yet.");
  } else if (yc) {
    kind = "rongyuan-yichip"; details = yc;
    lines.push(`YiChip program layout (${yc.stubTables.length} start-stub table${yc.stubTables.length > 1 ? "s" : ""}: bootloader and app?)`);
    lines.push("Soul HE: keep this file safe. Soul does not run on YiChip chips (no public USB documentation).");
  }
  return { chip, kind, details, lines };
}

export function platformLines(key) {
  const p = ODD_PLATFORMS[key];
  if (!p) return [];
  const v = { no: "Not possible today.", later: "Possible later without opening the case, after a Soul port to this chip.", at32: "Soul AT32 runs on it." }[p.verdict];
  return [`Chip: ${p.chip} (${p.core})`, `Memory: ${p.memory}`, `USB: ${p.usb}. ADC: ${p.adc}`, `Maker's update: ${p.boot}`,
    `Read the stock firmware back: ${p.readBack}`, `Signature: ${p.signature}`, `Soul: ${p.soul}`, v];
}
