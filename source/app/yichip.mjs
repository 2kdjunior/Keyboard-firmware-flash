// YiChip keyboards (research round 5, 2026-12-22: docs/YICHIP.md and
// research/any-keyboard-r5/yichip.md). Read-only: nothing here talks to a
// keyboard. Soul has no YiChip version, so this only reads files and gives
// plain-English answers.
//
// What it covers:
//  - the layout of a RongYuan YiChip update file (firmwareFile.bin): file
//    offset 0 is flash 0x01000200, the first 64 KB are RongYuan's boot, the app
//    starts at file 0x10000 = flash 0x01010200, which is also where the boot
//    writes what the maker's tool sends (it skips the first 64 KB);
//  - the boot's start rule: it copies 32 bytes from flash 0x01000120 and starts
//    the app when the first 4 are blank (FF FF FF FF), with no check of the app.
//    The app's "go to update mode" command (7F 55 AA 55 AA) writes that flag.
//    So any program on these boards must answer 7F the same way, or the board
//    can never get back to the maker's updater without opening the case.
//
// Read from public files only: the VGN A75 v1.12 update (dev_id 1478,
// "yc3121_vgna75_dm_hall"), published in HabibAlShaikh/A75Keyboard
// (firmware/firmwareFile.bin, sha256 f60dbb71...); the same layout in
// sherlockholmese/monsgeek-linux docs/QMK-VIA-RESEARCH.md (MonsGeek M1W
// 983_v108, MIT); dniminenn/sharkfin docs/PROTOCOL.md (GPL-3). [guess] marks
// inference.
import { ryBootPlan } from "./oddchips.mjs";
import { yichipStubTables } from "./chipid.mjs";

const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const hex = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");

export const YC_FILE_BASE = 0x01000200;   // flash address of file offset 0
export const YC_BOOT_FLAG = 0x01000120;   // 4 bytes; FF FF FF FF = start the app
export const YC_APP_FILE = 0x10000;       // the maker's tool skips this much
export const YC_APP_FLASH = 0x01010200;   // where the boot writes the first chunk
export const YC_BOOT_PIDS = [0x4016];     // 3151:4016 seen (K86 1168, M1W 983 boot descriptor)

// What the public sources say, for the docs and the "why not" box
export const YICHIP_FACTS = {
  core: "ARM Cortex-M0 (YC3121: 96 MHz, 64 KB RAM, 512 KB / 1 MB flash; YC3122 / YC3123: Cortex-M0 + RISC-V, 320 KB RAM)",
  usb: "full speed (1000 Hz). RT-Thread's YC3121 header names the USB registers (base 0xF6000) but not what their bits do; the YC3122 register file (SVD, Apache-2.0) names the bits of a different USB block (base 0xFB400). No USB driver for either chip is public.",
  adc: "YC3121: 10-bit, inputs 0 to 1.2 V, control registers inside the radio block (0xC8970) with no public description. YC3122: a documented ADC block (0xFBB00).",
  flash: "through the chip's ROM (functions at fixed ROM addresses listed in RT-Thread's rom_api.h; RongYuan's boot and app call the same ones); the ROM writes flash scrambled ('secure flash')",
  boot: "RongYuan's own boot in the first 64 KB: 7F 55 AA 55 AA -> USB 3151:4016 -> BA C0 / 64-byte chunks / BA C2 (byte sum). No read command",
  start: "the boot starts the app when 4 bytes at flash 0x01000120 are blank (FF), with no signature, checksum or chip-label check",
  signed: "no: RongYuan's update files are plain Thumb code (no encryption, no signature); the chip itself scrambles flash on write",
  readBack: "no: the boot has no read command (and on an 8BitDo pad with the same chip, reads from outside came back as FF)",
  safetyNet: "none known: no ROM USB loader is known (the product brief lists a ROM UART boot on GPIO0/1, protocol not public)",
};

// Plain answer for an owner (the same in docs/YICHIP.md)
export const YICHIP_VERDICT = [
  "Your keyboard runs on a YiChip chip. Soul can't go on it yet.",
  "Why: YiChip has not published how the chip's USB part and key-reading part work, and no open firmware runs on it, so there is nothing to build Soul from.",
  "The maker's updater itself would not stop Soul: it checks nothing. So if a YiChip version of Soul is ever made, it could go on without opening the case.",
  "What you can do now: keep the maker's update file for your keyboard (the program's file check reads it and says \"keep this file safe\").",
];

// What is owed before a YiChip Soul could exist
export const YICHIP_OWED = [
  "public USB register documentation for YC3121 (or YC3123), or a careful study of the stock USB driver in a public update file",
  "how the Hall sensors are read on these boards (internal 10-bit ADC through analog switches, or an extra chip) [not known]",
  "a safety net: Soul must answer 7F 55 AA 55 AA by writing the flag at 0x01000120 the way the stock app does, because nothing else brings the board back to the updater",
  "per board: the maker's update file before anything is erased (the boot can't read the old firmware back)",
];

// Read a RongYuan YiChip update file. Returns null when it isn't one.
export function yichipImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length <= YC_APP_FILE + 0x400) return null;
  const tables = yichipStubTables(b, b.length);
  // the boot's stub table at file 0, the app's at file 0x10000
  if (!tables.includes(0x1c) && !tables.includes(0)) {
    if (!tables.some((t) => t >= YC_APP_FILE && t < YC_APP_FILE + 0x400)) return null;
  }
  const bootLits = new Set();
  for (let o = 0; o + 4 <= Math.min(b.length, YC_APP_FILE); o += 4) bootLits.add(le32(b, o));
  const writeBase = bootLits.has(YC_APP_FLASH);
  const flagRef = bootLits.has(YC_BOOT_FLAG);
  const appLits = new Set();
  for (let o = YC_APP_FILE; o + 4 <= b.length; o += 4) appLits.add(le32(b, o));
  const appFlagRef = appLits.has(YC_BOOT_FLAG);
  // the app's reset stub: ldr r0,[pc]; mov sp,r0; bl init; ldr r0,[pc]; bx r0, SP literal 0x30000 nearby
  const sp = [0x10210, 0x10214].map((o) => (o + 4 <= b.length ? le32(b, o) : 0)).find((v) => v === 0x30000) || null;
  const plan = ryBootPlan(b, { skip: YC_APP_FILE });
  const whole = writeBase && flagRef;
  return {
    chip: "YiChip YC3121 / YC3123",
    layout: whole ? "whole update file: RongYuan's YiChip boot (first 64 KB) + app" : "YiChip program, layout not confirmed",
    fileBase: YC_FILE_BASE, appFile: YC_APP_FILE, appFlash: YC_APP_FLASH,
    bootWritesAt: writeBase ? YC_APP_FLASH : null,
    bootChecksFlag: flagRef, appWritesFlag: appFlagRef, appStackTop: sp,
    stubTables: tables,
    plan: plan.ok ? { chunks: plan.cnt, bytes: plan.len, sum: plan.sum } : null,
  };
}

export function yichipLines(info) {
  if (!info) return [];
  const out = [`RongYuan YiChip file: ${info.layout}.`];
  if (info.bootWritesAt) out.push(`The boot writes the app at flash ${hex(info.bootWritesAt)} (file offset 0x10000 on), so file offset 0 is flash ${hex(info.fileBase)}.`);
  if (info.bootChecksFlag) out.push(`The boot reads its update flag at flash ${hex(YC_BOOT_FLAG)}${info.appWritesFlag ? "; the app writes it when told 7F 55 AA 55 AA" : ""}.`);
  if (info.plan) out.push(`The maker's tool would send ${info.plan.chunks} pieces of 64 bytes (byte sum 0x${info.plan.sum.toString(16).toUpperCase()}). Soul HE never sends this.`);
  out.push("Keep this file safe: it is the way back to the stock firmware. Soul does not run on YiChip chips yet.");
  return out;
}
