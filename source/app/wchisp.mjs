// WCH's own ROM loader ("ISP", in the chip's system flash) over WebUSB, for
// keyboards built on WCH CH32V30x / CH32V20x (RISC-V) and CH32F20x (Arm
// Cortex-M3) chips: ATK68 V2 "ARBITER" boards and WCH's own Hall effect
// reference design (research: any-keyboard-2026-12-16/chip-families.md,
// sections 3 and 4).
//
// How the chip gets here: hold BOOT0 high (BOOT1 low) while it powers up. The
// loader lives in ROM-like system flash, so nothing done here can remove it;
// it comes up as USB 4348:55E0 (or 1A86:55E0 on newer chips).
//
// The wire protocol is WCH's, as documented by the open tool wchisp
// (https://github.com/ch32-rs/wchisp, GPL-2.0, files src/protocol.rs,
// src/flashing.rs, src/constants.rs, src/transport/usb.rs, devices/*.yaml).
// This file is a new implementation written from those facts; no code was
// copied. Facts used:
//  - bulk OUT endpoint 2, bulk IN endpoint 0x82, interface 0, configuration 1,
//    replies of at most 64 bytes
//  - request  [cmd][len lo][len hi][payload]
//  - reply    [cmd][status][len lo][len hi][payload], status 0x00 (or 0x82) = ok
//  - A1 IDENTIFY  payload: [want id][want type] "MCU ISP & WCH.CN"
//                 reply:   [chip id][device type]
//  - A7 READ CONFIG [mask][0]: mask 0x1F replies [mask][0] RDPR nRDPR USER
//                 nUSER DATA0 nDATA0 DATA1 nDATA1 WRP0..3 BTVER0..3 UID0..7
//  - A3 ISP KEY   30 zero bytes; reply[0] = sum of the 8-byte XOR key, where
//                 key = 8 x (sum of the UID bytes), key[7] += chip id
//  - A4 ERASE     [sectors u32] 1 KB sectors from the start of flash (at least 8)
//  - A5 PROGRAM   [addr u32][pad byte][data XOR key], 56-byte chunks, offsets
//                 from the start of flash, then one empty chunk at the end
//  - A6 VERIFY    the same chunks again; reply[0] = 0 when they match
//  - A2 ISP END   [reason] restarts the chip (wchisp uses 1 after writing)
//  - RDPR 0xA5 = not read-protected. WRP 0xFFFFFFFF = no sector write-protected.
//
// What this program never does, whatever it is asked:
//  - A8 WRITE CONFIG (option bytes: read protection, user bytes, write
//    protection), C3 WRITE OTP, A9/AA DATA ERASE/PROGRAM, C5 SET BAUD: there is
//    no code path that builds them, and the command guard refuses them.
//  - act on a chip that is read-protected (RDPR not 0xA5) or has any sector
//    write-protected: lifting that wipes the chip and is not ours to do.
//  - act on a chip id that is not in WCH_CHIPS below.
//  - erase anything before the maker's stock file for this keyboard has been
//    loaded and checked: WCH's ISP cannot read the flash back, so the stock
//    file is the only way back, and it has to be in hand first.
//
// Works on a WebUSB USBDevice (Chrome, Edge, the Soul HE program) or on the
// pretend chip in fake_wchisp.mjs. Built and checked in host tests only;
// untested on hardware.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { usbDescriptorsIn } from "./dfu.mjs";

export const WCH_ISP_USB = [
  { vendorId: 0x4348, productId: 0x55e0, name: "WCH ISP (ROM loader)" },
  { vendorId: 0x1a86, productId: 0x55e0, name: "WCH ISP (ROM loader, newer chips)" },
];
export const isWchIsp = (d) => !!d && WCH_ISP_USB.some((u) => u.vendorId === d.vendorId && u.productId === d.productId);

export const CMD = { IDENTIFY: 0xa1, ISP_END: 0xa2, ISP_KEY: 0xa3, ERASE: 0xa4, PROGRAM: 0xa5, VERIFY: 0xa6, READ_CONFIG: 0xa7 };
// Commands this program has no builder for and refuses to send if one ever shows up
export const NEVER = { 0xa8: "WRITE CONFIG (option bytes)", 0xa9: "DATA ERASE", 0xaa: "DATA PROGRAM", 0xab: "DATA READ", 0xc3: "WRITE OTP", 0xc4: "READ OTP", 0xc5: "SET BAUD" };
export const CFG_ALL = 0x1f;
export const CHUNK = 56;
export const SECTOR = 1024;
export const MIN_SECTORS = 8;
export const EP = 2;
export const TIMEOUT = { normal: 1000, erase: 5000, program: 1000 };
const IDENT = "MCU ISP & WCH.CN";

// The chips this program acts on, by (device type, chip id), from wchisp's
// devices/0x17, 0x18, 0x19 and 0x20 yaml files. Anything else is refused.
// kb = code flash the ISP writes. arch = what the chip runs.
const V30X = { family: "CH32V30x", arch: "riscv", type: 0x17 };
const V20X = { family: "CH32V20x", arch: "riscv", type: 0x19 };
const F20X = { family: "CH32F20x", arch: "arm", type: 0x18 };
const F20XS = { family: "CH32F20x (D6)", arch: "arm", type: 0x20 };
export const WCH_CHIPS = [
  [V30X, 0x50, "CH32V305RBT6", 128], [V30X, 0x70, "CH32V307VCT6", 256], [V30X, 0x71, "CH32V307RCT6", 256], [V30X, 0x73, "CH32V307WCU6", 256],
  [V30X, 0x30, "CH32V303VCT6", 256], [V30X, 0x31, "CH32V303RCT6", 256], [V30X, 0x32, "CH32V303RBT6", 128], [V30X, 0x33, "CH32V303CBT6", 128],
  [V20X, 0x80, "CH32V208WBU6", 128], [V20X, 0x81, "CH32V208RBT6", 128], [V20X, 0x82, "CH32V208CBU6", 128], [V20X, 0x83, "CH32V208GBU6", 128],
  [V20X, 0x30, "CH32V203C8U6", 64], [V20X, 0x31, "CH32V203C8T6", 64], [V20X, 0x32, "CH32V203K8T6", 64], [V20X, 0x33, "CH32V203C6T6", 32],
  [V20X, 0x34, "CH32V203RBT6", 128], [V20X, 0x35, "CH32V203K6T6", 32], [V20X, 0x36, "CH32V203G6U6", 32], [V20X, 0x37, "CH32V203F6P6", 32],
  [V20X, 0x39, "CH32V203F6P6", 32], [V20X, 0x3b, "CH32V203G8R6", 64],
  [F20X, 0x50, "CH32F205RBT6", 128], [F20X, 0x70, "CH32F207VCT6", 256], [F20X, 0x80, "CH32F208WBU6", 128], [F20X, 0x81, "CH32F208RBT6", 128],
  [F20X, 0x30, "CH32F203VCT6", 256], [F20X, 0x31, "CH32F203RCT6", 256], [F20X, 0x33, "CH32F203CBT6", 128],
  [F20XS, 0x30, "CH32F203C8U6", 64], [F20XS, 0x31, "CH32F203C8T6", 64], [F20XS, 0x32, "CH32F203K8T6", 64], [F20XS, 0x33, "CH32F203C6T6", 32],
].map(([f, id, name, kb]) => ({ ...f, id, name, kb }));
export const findChip = (type, id) => WCH_CHIPS.find((c) => c.type === type && c.id === id) || null;

// CH32V30x USER byte bits 7:5 (SRAM_CODE_MODE): RAM in KB, as the firmware
// and the open-the-case picker read it (fw/src/hardware/ch32v30x/startup.c,
// app/opencase.mjs). WCH notes that only name bits 7:6 pair the same RAM
// sizes; where the two readings differ (mode 110) the smaller RAM is taken.
// Read only, for the record. Never written.
const SRAM_RAM_KB = [128, 128, 96, 96, 64, 64, 32, 32];

const hex = (v, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const sum8 = (b) => b.reduce((s, x) => (s + x) & 255, 0);

//--------------------------------------------------------------------+
// Packets
//--------------------------------------------------------------------+

function frame(cmd, payload) {
  const p = new Uint8Array(3 + payload.length);
  p[0] = cmd; p[1] = payload.length & 255; p[2] = payload.length >> 8;
  p.set(payload, 3);
  return p;
}
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];

export const packets = {
  identify: (id = 0, type = 0) => frame(CMD.IDENTIFY, Uint8Array.from([id, type, ...new TextEncoder().encode(IDENT)])),
  readConfig: (mask = CFG_ALL) => frame(CMD.READ_CONFIG, Uint8Array.from([mask, 0])),
  ispKey: () => frame(CMD.ISP_KEY, new Uint8Array(0x1e)),
  erase: (sectors) => frame(CMD.ERASE, Uint8Array.from(u32(sectors))),
  // data already XORed with the key
  program: (addr, data, pad = 0) => frame(CMD.PROGRAM, Uint8Array.from([...u32(addr), pad, ...data])),
  verify: (addr, data, pad = 0) => frame(CMD.VERIFY, Uint8Array.from([...u32(addr), pad, ...data])),
  ispEnd: (reason = 1) => frame(CMD.ISP_END, Uint8Array.from([reason])),
};

// Throws unless p is one of the packets above, with sane fields. flashBytes:
// the chip's code flash size (writes past it are refused).
export function guardPacket(p, flashBytes = 256 * 1024) {
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is sent.`); };
  if (!(p instanceof Uint8Array) || p.length < 3 || p.length > 64) no("not a WCH ISP request");
  const cmd = p[0], len = p[1] | (p[2] << 8), d = p.subarray(3);
  if (len !== d.length) no("a request whose length field is wrong");
  if (NEVER[cmd]) no(`${NEVER[cmd]} (0x${hex(cmd)}), which this program never sends`);
  switch (cmd) {
    case CMD.IDENTIFY:
      if (len !== 18 || new TextDecoder().decode(d.subarray(2)) !== IDENT) no("an IDENTIFY that is not the documented one");
      return;
    case CMD.READ_CONFIG:
      if (len !== 2 || d[1] !== 0 || (d[0] & ~CFG_ALL)) no("a READ CONFIG with an unknown mask");
      return;
    case CMD.ISP_KEY:
      if (len !== 0x1e || d.some((x) => x)) no("an ISP KEY other than the all-zero seed");
      return;
    case CMD.ERASE: {
      const n = le32(d, 0);
      if (len !== 4 || n < MIN_SECTORS || n * SECTOR > flashBytes) no(`an ERASE of ${n} sectors (8 to ${flashBytes / SECTOR} only)`);
      return;
    }
    case CMD.PROGRAM: case CMD.VERIFY: {
      if (len < 5 || len > 5 + CHUNK) no(`a ${cmd === CMD.PROGRAM ? "PROGRAM" : "VERIFY"} of ${len - 5} bytes (56 at most)`);
      const a = le32(d, 0);
      if (a % 8 || a + (len - 5) > flashBytes) no(`a write at offset 0x${hex(a, 8)}, outside the chip's ${flashBytes / 1024} KB of code flash`);
      return;
    }
    case CMD.ISP_END:
      if (len !== 1 || d[0] > 1) no("an ISP END that is not the documented one");
      return;
    default:
      no(`command 0x${hex(cmd)}, which this program does not know`);
  }
}

// [cmd][status][len lo][len hi][payload] -> { ok, status, payload }
export function parseReply(cmd, r) {
  if (!r || r.length < 4) throw new Error("The chip's loader sent a reply that is too short.");
  if (r[0] !== cmd) throw new Error(`The chip's loader answered command 0x${hex(r[0])} to 0x${hex(cmd)}.`);
  const len = r[2] | (r[3] << 8);
  if (r.length - 4 < len) throw new Error("The chip's loader sent a cut-off reply.");
  const status = r[1];
  return { ok: status === 0x00 || status === 0x82, status, payload: r.slice(4, 4 + len) };
}

// The READ CONFIG (mask 0x1F) reply payload, read only
export function parseConfig(p) {
  if (p.length < 26) throw new Error("The chip's loader sent a short configuration.");
  const c = p.subarray(2);
  const uid = p.slice(18, 26);
  const w16 = (o) => uid[o] | (uid[o + 1] << 8);
  const uidOk = ((w16(0) + w16(2) + w16(4)) & 0xffff) === w16(6);
  const wrp = [...c.subarray(8, 12)];
  return {
    rdpr: c[0], nrdpr: c[1], user: c[2], nuser: c[3], data: [c[4], c[6]], wrp,
    btver: `${hex(c[12], 1)}${hex(c[13], 1)}.${hex(c[14], 1)}${hex(c[15], 1)}`,
    uid, uidText: [...uid].map((x) => hex(x)).join("-"), uidOk,
    readProtected: c[0] !== 0xa5,
    writeProtected: wrp.some((x) => x !== 0xff),
    ramKB: SRAM_RAM_KB[(c[2] >> 5) & 7],
    sramCode: `${SRAM_RAM_KB[(c[2] >> 5) & 7]} KB RAM`,
    raw: [...c.subarray(0, 12)].map((x) => hex(x)).join(" "),
  };
}

// The 8-byte XOR key for the all-zero seed
export function xorKey(uid, chipId) {
  const k = new Uint8Array(8).fill(sum8(uid));
  k[7] = (k[7] + chipId) & 255;
  return k;
}
export const xorWith = (data, key) => data.map((x, i) => x ^ key[i % 8]);

//--------------------------------------------------------------------+
// Images
//--------------------------------------------------------------------+

// Where a whole-chip image seems to be linked: the lowest code address the
// first 128 words point at (RISC-V: the vector table after the reset jump;
// Arm: the vector table). A maker's update file for a program that sits behind
// its own bootloader points high (0x4000, 0x5000 ...); a whole-chip image
// points low. Heuristic, said so to the user.
export function guessLinkOffset(b, chip) {
  const n = Math.min(b.length, 0x200);
  let low = Infinity;
  for (let o = chip.arch === "arm" ? 4 : 8; o + 4 <= n; o += 4) {
    let v = le32(b, o);
    if (v === 0 || v === 0xffffffff) continue;
    if (v >= 0x08000000 && v < 0x08000000 + chip.kb * 1024) v -= 0x08000000;
    if (v >= chip.kb * 1024) continue;
    if (chip.arch === "arm" && !(v & 1)) continue;
    if (chip.arch === "riscv" && (v & 1)) continue;
    if (v < low) low = v;
  }
  return low === Infinity ? null : low & ~0x3ff;
}

// How the image starts: { ok, text }
function startsLike(b, chip) {
  if (chip.arch === "riscv") {
    const w = le32(b, 0), h = b[0] | (b[1] << 8);
    if ((w & 0xfff) === 0x06f) return { ok: true, text: "a RISC-V jump at address 0" };          // jal x0, ...
    if ((h & 0xe003) === 0xa001) return { ok: true, text: "a RISC-V jump at address 0" };         // c.j
    if ((w & 0x7f) === 0x37 || (w & 0x7f) === 0x17) return { ok: true, text: "RISC-V start-up code at address 0" };   // lui / auipc
    return { ok: false, text: "It does not start like a RISC-V program (no jump or start-up code at address 0)." };
  }
  const sp = le32(b, 0), reset = le32(b, 4);
  const r = reset >= 0x08000000 ? reset - 0x08000000 : reset;
  if (sp < 0x20000000 || sp > 0x20020000 || !(reset & 1) || r >= Math.min(b.length, chip.kb * 1024))
    return { ok: false, text: `It does not start like an Arm program for this chip (stack 0x${hex(sp, 8)}, start 0x${hex(reset, 8)}).` };
  return { ok: true, text: "an Arm vector table at address 0" };
}

async function sha256(b) {
  const d = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", b));
  return [...d].map((x) => hex(x).toLowerCase()).join("");
}
const isSoul = (b) => usbDescriptorsIn(b, 0, Math.min(b.length, 0x40000)).some((u) => u.vid === 0x1209 && u.pid === 0x0001);

// Check a file for the whole chip. kind "stock" (the maker's file, the way
// back) or "soul" (a Soul build for this chip). Returns
// { ok, errors, warnings, bytes (padded to 1 KB with 0, as wchisp does), size, linkOffset }
export function checkImage(input, chip, { kind = "soul" } = {}) {
  const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
  const errors = [], warnings = [];
  if (!chip) return { ok: false, errors: ["No chip: connect the keyboard in WCH's loader first."], warnings, bytes: raw, size: raw.length };
  const max = chip.kb * 1024;
  if (raw.length < 1024) errors.push("The file is far too small to be a keyboard program.");
  if (raw.length > max) errors.push(`The file is ${raw.length} bytes: the ${chip.name} has only ${chip.kb} KB of flash.`);
  if (raw.length && raw.every((x) => x === raw[0])) errors.push("The file holds nothing but one repeated byte: it is not a program.");
  let linkOffset = null;
  if (!errors.length) {
    const s = startsLike(raw, chip);
    if (!s.ok) errors.push(s.text + ` The ${chip.name} needs ${chip.arch === "arm" ? "an Arm" : "a RISC-V"} program.`);
    // A Soul CH32V build says where it is linked in its own info block (0x1A0,
    // "SOULCH32", app_origin): its vector table holds jump instructions, not
    // addresses, so the heuristic below would misread it (round 5)
    const soulInfo = raw.length >= 0x1c0 && new TextDecoder("latin1").decode(raw.subarray(0x1a0, 0x1a8)) === "SOULCH32" ? le32(raw, 0x1a0 + 12) : null;
    linkOffset = soulInfo != null ? soulInfo : guessLinkOffset(raw, chip);
    if (linkOffset != null && linkOffset >= 0x800)
      errors.push(`It looks like a program that sits behind the maker's own bootloader (its code starts near 0x${hex(linkOffset, 4)}), not a copy of the whole chip. WCH's loader writes from address 0, so it would leave the keyboard without its bootloader.${kind === "stock" ? " The way back needs the whole-chip file for this keyboard." : ""}`);
    if (linkOffset == null) warnings.push("Could not tell where the program is linked; make sure this is a whole-chip file (from address 0).");
  }
  const soul = isSoul(raw);
  if (kind === "stock" && soul) errors.push("This is a Soul build, not the maker's stock file. Load the maker's file for this keyboard.");
  if (kind === "soul" && !soul) errors.push("This is not a Soul build (it does not carry Soul's USB identity 1209:0001).");
  let bytes = raw;
  if (raw.length % SECTOR) { bytes = new Uint8Array(raw.length + SECTOR - (raw.length % SECTOR)); bytes.set(raw); }
  return { ok: errors.length === 0, errors, warnings, bytes, size: raw.length, linkOffset, soul };
}

// Every packet of a write, in order, each passing guardPacket. eraseBytes:
// erase at least this much from address 0 (round 5: Soul CH32V clears its own
// settings pages up to 0x30000 too, so no stale data is left there)
export function plan(bytes, key, chip, { pad = () => 0, eraseBytes = 0 } = {}) {
  const flash = chip.kb * 1024;
  const sectors = Math.min(Math.max(Math.floor(bytes.length / SECTOR) + 1, Math.ceil(eraseBytes / SECTOR), MIN_SECTORS), flash / SECTOR);
  const erase = packets.erase(sectors);
  const prog = [], ver = [];
  for (let a = 0; a < bytes.length; a += CHUNK) {
    const d = xorWith(bytes.subarray(a, Math.min(a + CHUNK, bytes.length)), key);
    prog.push(packets.program(a, d, pad()));
    ver.push(packets.verify(a, d, pad()));
  }
  prog.push(packets.program(bytes.length, new Uint8Array(0), pad()));
  for (const p of [erase, ...prog, ...ver]) guardPacket(p, flash);
  return { erase, sectors, prog, ver };
}

//--------------------------------------------------------------------+
// Talking to the loader
//--------------------------------------------------------------------+

// io: { transfer(packet, timeoutMs) -> reply bytes, close() }
export class WchIsp {
  constructor(io) { this.io = io; this.chip = null; this.config = null; }

  async req(p, ms = TIMEOUT.normal) {
    guardPacket(p, this.chip ? this.chip.kb * 1024 : 256 * 1024);
    return parseReply(p[0], await this.io.transfer(p, ms));
  }

  // Which chip, and its configuration (read only). Refuses unknown chips.
  async identify() {
    const r = await this.req(packets.identify(0, 0));
    if (!r.ok || r.payload.length < 2) throw new Error("WCH's loader did not say which chip it is.");
    const [id, type] = r.payload;
    const chip = findChip(type, id);
    if (!chip) throw Object.assign(new Error(`This WCH chip (id 0x${hex(id)}, type 0x${hex(type)}) is not one this program knows. Nothing was erased or written.`), { unknownChip: true, id, type });
    this.chip = chip;
    const c = await this.req(packets.readConfig(CFG_ALL));
    if (!c.ok) throw new Error("WCH's loader would not show the chip's configuration. Nothing was erased or written.");
    this.config = parseConfig(c.payload);
    return { chip, config: this.config };
  }

  // What stops a write, in plain words ([] = nothing)
  blockers() {
    const b = [];
    if (!this.chip) b.push("The chip has not been identified.");
    const c = this.config;
    if (c && c.readProtected) b.push(`The chip is read-protected (RDPR 0x${hex(c.rdpr)}). Lifting that wipes the whole chip and is the maker's lock, so Soul HE leaves it alone. Nothing was erased or written.`);
    if (c && c.writeProtected) b.push(`Part of the chip's flash is write-protected (WRP ${c.wrp.map((x) => hex(x)).join(" ")}). Soul HE does not change protection. Nothing was erased or written.`);
    if (c && !c.uidOk) b.push("The chip's ID did not read back cleanly (its check sum is wrong). Unplug the keyboard and try again.");
    return b;
  }

  async unlock() {
    const key = xorKey(this.config.uid, this.chip.id);
    const r = await this.req(packets.ispKey());
    if (!r.ok || r.payload[0] !== sum8(key)) throw new Error("WCH's loader did not accept the key exchange. Nothing was erased or written.");
    return key;
  }

  // Erase, write, check, restart. bytes: a checked image (padded).
  async write(bytes, { progress = () => {}, label = "", eraseBytes = 0 } = {}) {
    const key = await this.unlock();
    const pk = plan(bytes, key, this.chip, { pad: () => (Math.random() * 256) | 0, eraseBytes });
    progress(0, `Erasing ${pk.sectors} KB`);
    const e = await this.req(pk.erase, TIMEOUT.erase);
    if (!e.ok) throw new Error("WCH's loader would not erase the flash. Nothing was written; the keyboard is still in the loader.");
    const total = pk.prog.length + pk.ver.length;
    let done = 0;
    for (const p of pk.prog) {
      const r = await this.req(p, TIMEOUT.program);
      if (!r.ok || (r.payload.length && r.payload[0] !== 0)) throw Object.assign(new Error(`Writing failed at 0x${hex(le32(p, 3), 8)}. The keyboard stays in WCH's loader (it can't be lost): write ${label || "it"} again.`), { midWrite: true });
      if (++done % 64 === 0) progress(done / total, `Writing ${Math.round((done / pk.prog.length) * 100)}%`);
    }
    for (const p of pk.ver) {
      const r = await this.req(p, TIMEOUT.program);
      if (!r.ok || r.payload[0] !== 0) throw Object.assign(new Error(`Check failed at 0x${hex(le32(p, 3), 8)}: the chip does not hold what was sent. The keyboard stays in WCH's loader: write ${label || "it"} again.`), { verifyFailed: true, midWrite: true });
      if (++done % 64 === 0) progress(done / total, `Checking ${Math.round(((done - pk.prog.length) / pk.ver.length) * 100)}%`);
    }
    progress(1, "Restarting the keyboard");
    try { await this.req(packets.ispEnd(1)); } catch { /* it restarts before answering */ }
    try { await this.io.close?.(); } catch { /* gone */ }
  }
}

//--------------------------------------------------------------------+
// The install, with the way back first
//--------------------------------------------------------------------+

// Record of what was found and the way back, saved before anything is erased
export async function wayBackRecord(isp, stock, when = new Date()) {
  return {
    what: "WCH chip identity and the way back, saved by Soul HE before installing anything",
    when: when.toISOString(),
    chip: `${isp.chip.name} (${isp.chip.family}, id 0x${hex(isp.chip.id)}, type 0x${hex(isp.chip.type)}, ${isp.chip.kb} KB)`,
    uid: isp.config.uidText,
    loader: `WCH ISP ${isp.config.btver}`,
    config: { bytes: isp.config.raw, readProtected: isp.config.readProtected, writeProtected: isp.config.writeProtected, sramCode: isp.chip.family === "CH32V30x" ? isp.config.sramCode : undefined },
    stockFile: { name: stock.name || "", size: stock.check.size, sha256: await sha256(stock.check.bytes.subarray(0, stock.check.size)) },
    notReadable: "WCH's loader cannot read the flash back, so the chip's own copy could not be saved. The way back is the stock file above: put it on with Soul HE (Put the stock firmware back) or with WCH's own tool, BOOT0 held high.",
  };
}

// Install Soul through WCH's loader. Refuses, before anything is erased,
// unless: the chip is in WCH_CHIPS, it is not protected, the maker's stock
// file for this keyboard was loaded and passed its checks, and the Soul file
// passed its checks. opts: { soul: bytes, stock: { name, bytes }, progress,
// onRecord(record) (awaited before the erase: save it) }
export async function installSoul(io, { soul, stock, progress = () => {}, onRecord = async () => {} } = {}) {
  const isp = new WchIsp(io);
  if (!stock || !stock.bytes) throw Object.assign(new Error("Load the maker's stock firmware file for this keyboard first. WCH's loader cannot read the chip back, so that file is the only way back. Nothing was erased or written."), { needStock: true });
  await isp.identify();
  const b = isp.blockers();
  if (b.length) throw Object.assign(new Error(b[0]), { blocked: true, blockers: b });
  const sc = checkImage(stock.bytes, isp.chip, { kind: "stock" });
  if (!sc.ok) throw Object.assign(new Error(`The stock file can't be the way back: ${sc.errors[0]} Nothing was erased or written.`), { needStock: true, errors: sc.errors });
  const so = checkImage(soul, isp.chip, { kind: "soul" });
  if (!so.ok) throw new Error(`The Soul file did not pass its checks: ${so.errors[0]} Nothing was erased or written.`);
  const record = await wayBackRecord(isp, { name: stock.name, check: sc });
  await onRecord(record);
  await isp.write(so.bytes, { progress, label: "Soul" });
  return { chip: isp.chip, config: isp.config, record };
}

// Put the maker's stock file back (the way back). Same checks, no Soul file.
export async function restoreStock(io, { stock, progress = () => {} } = {}) {
  const isp = new WchIsp(io);
  if (!stock || !stock.bytes) throw new Error("Load the maker's stock firmware file first.");
  await isp.identify();
  const b = isp.blockers();
  if (b.length) throw Object.assign(new Error(b[0]), { blocked: true, blockers: b });
  const sc = checkImage(stock.bytes, isp.chip, { kind: "stock" });
  if (!sc.ok) throw new Error(`The stock file did not pass its checks: ${sc.errors[0]} Nothing was erased or written.`);
  await isp.write(sc.bytes, { progress, label: "the stock file" });
  return { chip: isp.chip, config: isp.config };
}

//--------------------------------------------------------------------+
// WebUSB
//--------------------------------------------------------------------+

// Request / reply over bulk endpoint 2. A device that goes away mid-transfer
// rejects; that comes back as an error with .unplugged set.
export async function webUsbIo(device) {
  if (!isWchIsp(device)) throw new Error("That is not WCH's chip loader (USB 4348:55E0 or 1A86:55E0).");
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  await device.claimInterface(0);
  const gone = (e) => Object.assign(new Error(`The keyboard went away (${e?.message || "unplugged"}). It is safe: WCH's loader is in the chip itself. Plug it back in with BOOT0 held high and write again.`), { unplugged: true });
  return {
    async transfer(p, ms) {
      let t;
      try {
        const o = await device.transferOut(EP, p);
        if (o.status !== "ok") throw new Error("the write was refused");
        const r = await Promise.race([device.transferIn(EP, 64), new Promise((_, rej) => { t = setTimeout(() => rej(new Error("no answer")), ms); })]);
        if (r.status !== "ok" || !r.data) throw new Error("no answer");
        return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).slice();
      } catch (e) { throw gone(e); } finally { clearTimeout(t); }
    },
    async close() { try { await device.releaseInterface(0); } catch { /* gone */ } try { await device.close(); } catch { /* gone */ } },
  };
}
