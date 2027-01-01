// NuPhy Air75 HE: Soul through NuPhy's own bootloader, with no case opening.
//
// Everything here is what androettop/open-air75he (GPL-3) documents and
// ships (docs/BOOTLOADER.md, tools/flasher/src/main.rs,
// packages/protocol/src/iap.ts, packages/protocol/src/device.ts at commit
// 53a5af8, 2026-12-15). Its author found the bootloader's behaviour by trial
// and with an SWD probe; the project never writes the bootloader. Nothing
// else is sent: a command or a target this file does not list is refused.
//
//  - Normal mode 19F5:6120. The stock firmware (and open-air75he) accept one
//    9-byte report on interface 1, `55 06 00 02 01 00 00 00 01`, which
//    restarts the keyboard in NuPhy's update mode.
//  - Update mode 19F5:6F10, interface 0 (usage page 0xFF00), 64-byte reports
//    with no report ID, offsets from 0x08005000, little-endian:
//      81 07 00 00 00 00 00        ERASE (last byte 0: program only; 2 would
//                                   also wipe the settings: never sent)
//      80 <n> <off u32> <n bytes>  PROGRAM, n <= 32
//      82 <n> <off u32> <n bytes>  VERIFY (same data as PROGRAM)
//      83 02 00 00                 END
//      84 01 01                    SUCCESS: restart into the program (it
//                                   usually drops off USB before answering)
//    A reply is good when its first two bytes are 0. Order: ERASE, every
//    PROGRAM, every VERIFY, END, SUCCESS.
//  - The bootloader (0x08000000-0x08004FFF) starts the program only if
//      0x08020000 holds the identity block f5 19 20 61 10 01 f5 08,
//      bit 0 of 0x08020800 (the flag byte) is 0, and
//      0x0803F802 holds the "program is good" marker BC FA (its own sector
//      0x0803F800, written by the bootloader itself during an update).
//    An image therefore runs from 0x08005000, has its code below 0x08020000,
//    carries the same identity block at file offset 0x1B000 and a flag byte
//    with bit 0 clear at 0x1B800. NuPhy's own stock files are laid out the
//    same way (LOVECHEN/nuphy-firmware), with NuPhy's default settings after.
//
// What this program never does, whatever the file says:
//  - write below 0x08005000 (the bootloader) or into the marker sector
//    0x0803F800-0x0803FFFF;
//  - write any identity block other than this keyboard's own (the identity
//    bytes are only ever written back exactly as the bootloader requires);
//  - write a flag byte with bit 0 set;
//  - send ERASE with anything but 0, or any command not listed above;
//  - act on any 19F5 device but 6120 / 6F10 (NuPhy's USB vendor ID is also
//    used by other NuPhy boards, by DrunkDeer and by FuryCube).
//
// The bootloader has no read command, and the stock firmware's own settings
// protocol is not documented, so nothing can be read back off the chip: what
// can be saved is the keyboard's identity (USB IDs, its HID interfaces, the
// identity block its bootloader expects) and the stock file itself.
import { soulCrc } from "./casefree.mjs";

export const NUPHY_VID = 0x19f5;
export const PID_AIR75HE = 0x6120;
export const PID_UPDATE = 0x6f10;

// Boards on NuPhy's VID this program knows. Only `install: true` is acted on.
export const NUPHY_MODELS = {
  0x6120: { name: "NuPhy Air75 HE", chip: "Artery AT32F405", identity: [0xf5, 0x19, 0x20, 0x61, 0x10, 0x01, 0xf5, 0x08], install: true },
  // Same platform by its stock file (identity block f5 19 e0 fe 20 01 f5 08),
  // but its key wiring is not known: not installed on. Round 5: HallJoy
  // (docs/current/NUPHY_A0_CADENCE_2026-12-08.md) disassembled its v1.20
  // file independently: Thumb code at 0x08005000, timer prescaler 215 /
  // reload 999 as on the Air75 HE (216 MHz). Its wiring is still unread.
  0xfee0: { name: "NuPhy Air60 HE", chip: "Artery AT32F405 (from its stock file)", identity: [0xf5, 0x19, 0xe0, 0xfe, 0x20, 0x01, 0xf5, 0x08], install: false },
};

// The Soul build for the Air75 HE (made by fw/, bundled in app/firmware/nuphy)
export const FIRMWARE_NUPHY = { version: "2.19", file: "firmware/nuphy/Soul-NuPhy-Air75HE-v2.19.bin", name: "Soul NuPhy Air75 HE" };
export const STOCK_ARCHIVE = "https://github.com/LOVECHEN/nuphy-firmware";
export const STOCK_ARCHIVE_AIR75HE = "https://github.com/LOVECHEN/nuphy-firmware/releases/tag/official-air75-he";
export const NUPHY_UPDATER = "https://www.nuphy.io/en-US/firmwareUpdate";

// Flash map (absolute addresses)
export const BOOT_START = 0x08000000;
export const APP_BASE = 0x08005000;
export const ID_ADDR = 0x08020000;
export const FLAG_ADDR = 0x08020800;
export const MARKER_SECTOR = 0x0803f800;
export const MARKER_ADDR = 0x0803f802;
export const FLASH_END = 0x08040000;
export const ID_OFFSET = ID_ADDR - APP_BASE;       // 0x1B000
export const FLAG_OFFSET = FLAG_ADDR - APP_BASE;   // 0x1B800
export const APP_MAX = MARKER_SECTOR - APP_BASE;   // 0x3A800
// A Soul image ends with the flag byte and 63 x 0xFF (open-air75he's pack layout)
export const SOUL_MAX = FLAG_OFFSET + 64;          // 0x1B840

export const ENTER_UPDATE = [0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01];
export const CMD = { PROGRAM: 0x80, ERASE: 0x81, VERIFY: 0x82, END: 0x83, SUCCESS: 0x84 };
export const CHUNK = 32;
export const REPORT = 64;
export const TIMEOUT = { erase: 10000, packet: 2000 };

// HID interfaces (WebHID shows one HIDDevice per interface)
export const USAGE_STOCK = { usagePage: 0x0001, usage: 0x00 };     // stock firmware, interface 1
export const USAGE_OPEN = { usagePage: 0xff60, usage: 0x61 };      // open-air75he, interface 1
export const USAGE_UPDATE = { usagePage: 0xff00 };                 // bootloader, interface 0

const hex = (v, n = 4) => v.toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const has = (d, u) => (d.collections || []).some((c) => c.usagePage === u.usagePage && (u.usage === undefined || c.usage === u.usage));

// What a HID device is, for this module: "stock" / "open" (normal mode,
// interface that takes the update-mode report), "normal" (another interface
// of a normal-mode keyboard), "update" (bootloader interface), or null for
// anything else (including every other 19F5 product).
export function nuphyKind(d) {
  if (!d || d.vendorId !== NUPHY_VID) return null;
  if (d.productId === PID_UPDATE) return has(d, USAGE_UPDATE) ? "update" : "update-other";
  if (d.productId !== PID_AIR75HE) return null;
  if (has(d, USAGE_OPEN)) return "open";
  if (has(d, USAGE_STOCK)) return "stock";
  return "normal";
}
export const isNuphyAir75 = (vid, pid) => vid === NUPHY_VID && (pid === PID_AIR75HE || pid === PID_UPDATE);

// The keyboard's identity, as far as it can be read: USB IDs, product name,
// HID interfaces, and the identity block its bootloader requires.
export function identityRecord(devices, when = new Date()) {
  const d0 = devices[0];
  const model = NUPHY_MODELS[d0.productId] || null;
  return {
    what: "NuPhy keyboard identity, saved by Soul HE before installing anything",
    when: when.toISOString(),
    usb: `${hex(d0.vendorId)}:${hex(d0.productId)}`,
    mode: d0.productId === PID_UPDATE ? "NuPhy update mode (bootloader)" : "normal (stock firmware)",
    model: model?.name || "not known",
    productName: d0.productName || "",
    interfaces: devices.map((d) => ({ kind: nuphyKind(d), collections: (d.collections || []).map((c) => `${hex(c.usagePage)}/${hex(c.usage, 2)}`) })),
    identityBlock: model ? model.identity.map((x) => hex(x, 2)).join(" ") : null,
    flashMap: { bootloader: "0x08000000-0x08004FFF (never written)", program: "0x08005000", identity: "0x08020000", flag: "0x08020800", marker: "0x0803F802 (sector 0x0803F800, never written)" },
    notReadable: "NuPhy's update mode has no read command and the stock firmware's settings protocol is not documented, so the firmware and settings themselves can't be read back. The stock firmware is NuPhy's public file: " + STOCK_ARCHIVE_AIR75HE,
  };
}

//--------------------------------------------------------------------+
// Image checks
//--------------------------------------------------------------------+

function findSoulHeader(b) {
  for (let o = 0x100; o + 16 <= Math.min(0x400, b.length); o += 4) if (le32(b, o) === 0x4c554f53) return o;
  return -1;
}

// Check a flat image for 0x08005000. kind: "soul" (a Soul build) or "stock"
// (NuPhy's own file). Returns { ok, errors: [plain text], bytes (padded to
// 4), size, sp, reset, flag, soul: { length, crc } | null }.
export function checkImage(input, { pid = PID_AIR75HE, kind = "soul" } = {}) {
  const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
  const errors = [];
  const model = NUPHY_MODELS[pid];
  if (!model || !model.install) errors.push(`This program installs only on the NuPhy Air75 HE (19F5:6120), not on ${model ? model.name : "19F5:" + hex(pid)}.`);
  let b = raw;
  if (b.length % 4) { b = new Uint8Array((b.length + 3) & ~3).fill(0xff); b.set(raw); }
  const sp = b.length >= 8 ? le32(b, 0) : 0, reset = b.length >= 8 ? le32(b, 4) : 0;
  if (b.length < 0x400) errors.push("The file is far too small to be a keyboard program.");
  if (b.length > APP_MAX) errors.push(`The file is ${b.length} bytes: it would reach NuPhy's marker sector at 0x0803F800, which is never written.`);
  if (b.length >= 8) {
    if (sp <= 0x20000000 || sp > 0x20020000) errors.push(`It does not start like an Air75 HE program (stack 0x${hex(sp, 8)} is not in the chip's RAM).`);
    if ((reset & 1) !== 1 || reset < APP_BASE || reset >= ID_ADDR || reset >= APP_BASE + b.length)
      errors.push(`It does not start where NuPhy's bootloader starts a program (first instruction 0x${hex(reset, 8)}, must be Thumb code between 0x08005000 and 0x08020000).`);
  }
  let flag = null;
  if (b.length <= FLAG_OFFSET) errors.push("The file stops before the flag byte at 0x08020800: NuPhy's bootloader would never start it.");
  else {
    flag = b[FLAG_OFFSET];
    if (flag & 1) errors.push("The file's flag byte (0x08020800) has bit 0 set: NuPhy's bootloader would stay in update mode.");
    const id = b.subarray(ID_OFFSET, ID_OFFSET + 8);
    if (model && !model.identity.every((x, i) => id[i] === x))
      errors.push(`The file's identity block (0x08020000: ${[...id].map((x) => hex(x, 2)).join(" ")}) is not this keyboard's (${model.identity.map((x) => hex(x, 2)).join(" ")}). It is for another keyboard; nothing is written.`);
  }
  let soul = null;
  if (kind === "soul") {
    if (b.length > FLAG_OFFSET) {
      for (let i = ID_OFFSET + 8; i < FLAG_OFFSET; i++) if (b[i] !== 0xff) { errors.push("The Soul file has data next to the identity block (0x08020008-0x080207FF), where only NuPhy's own files put anything."); break; }
      for (let i = FLAG_OFFSET + 1; i < b.length; i++) if (b[i] !== 0xff) { errors.push("The Soul file has data after the flag byte, in the keyboard's settings area. Nothing is written."); break; }
      // Trailing 0xFF past the flag sector's first 64 bytes is not sent
      if (b.length > SOUL_MAX) b = b.subarray(0, SOUL_MAX);
    }
    const o = findSoulHeader(b);
    if (o >= 0) {
      const length = le32(b, o + 4), crc = le32(b, o + 8);
      if (length % 4 || length < 0x400 || length > b.length) errors.push("The Soul file's header gives a wrong length: it is damaged.");
      else {
        const words = new Uint32Array(length / 4);
        for (let i = 0; i < words.length; i++) words[i] = le32(b, i * 4);
        if (soulCrc(words, o / 4 + 1, o / 4 + 2) !== crc) errors.push("The Soul file is damaged (its check number is wrong).");
        else soul = { length, crc };
      }
    }
  }
  // (A NuPhy stock file carries NuPhy's default settings after the identity
  // block, up to about 0x0802C000; they go back with it, as NuPhy's updater does.)
  return { ok: errors.length === 0, errors, bytes: b, size: b.length, sp, reset, flag, soul };
}

//--------------------------------------------------------------------+
// Packets, each checked before it is sent
//--------------------------------------------------------------------+

export function packet(cmd, off = 0, data = null) {
  const p = new Uint8Array(REPORT);
  if (cmd === CMD.ERASE) p.set([CMD.ERASE, 0x07, 0, 0, 0, 0, 0]);
  else if (cmd === CMD.END) p.set([CMD.END, 0x02, 0, 0]);
  else if (cmd === CMD.SUCCESS) p.set([CMD.SUCCESS, 0x01, 0x01]);
  else {
    p.set([cmd, data.length, off & 255, (off >> 8) & 255, (off >> 16) & 255, (off >>> 24) & 255]);
    p.set(data, 6);
  }
  return p;
}
export function enterPacket() { const p = new Uint8Array(REPORT); p.set(ENTER_UPDATE); return p; }

// Throws unless `p` is one of the documented packets and touches only what
// it may. `identity`: this keyboard's identity block.
export function guardPacket(p, identity = NUPHY_MODELS[PID_AIR75HE].identity) {
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is written.`); };
  if (!(p instanceof Uint8Array) || p.length !== REPORT) no("not a 64-byte report");
  const cmd = p[0];
  const tailZero = (from) => { for (let i = from; i < REPORT; i++) if (p[i]) return false; return true; };
  if (cmd === CMD.ERASE) {
    if (p[1] !== 0x07 || p[2] || p[3] || p[4] || p[5]) no("an ERASE that is not the documented one");
    if (p[6] !== 0) no("an ERASE that would also wipe the keyboard's settings (only 0 is sent)");
    if (!tailZero(7)) no("an ERASE with extra bytes");
    return;
  }
  if (cmd === CMD.END) { if (p[1] !== 2 || !tailZero(2)) no("an END that is not the documented one"); return; }
  if (cmd === CMD.SUCCESS) { if (p[1] !== 1 || p[2] !== 1 || !tailZero(3)) no("a SUCCESS that is not the documented one"); return; }
  if (cmd !== CMD.PROGRAM && cmd !== CMD.VERIFY) no(`command 0x${hex(cmd, 2)}, which NuPhy's bootloader is not known to take`);
  const n = p[1], off = le32(p, 2), addr = APP_BASE + off;
  if (n < 1 || n > CHUNK) no(`a ${n}-byte write (1 to 32 only)`);
  if (off % 4) no("a write that is not on a 4-byte boundary");
  if (!tailZero(6 + n)) no("a write with bytes past its length");
  if (addr + n > MARKER_SECTOR && addr < FLASH_END) no("a write into NuPhy's marker sector (0x0803F800)");
  if (addr < APP_BASE || off >= APP_MAX) no(`a write at 0x${hex(addr % 0x100000000, 8)}, outside 0x08005000-0x0803F7FF`);
  for (let i = 0; i < n; i++) {
    const a = addr + i, v = p[6 + i];
    if (a >= ID_ADDR && a < ID_ADDR + 8 && v !== identity[a - ID_ADDR]) no(`a change to the identity block at 0x${hex(a, 8)}`);
    if (a === FLAG_ADDR && v & 1) no("a flag byte that would keep the keyboard in update mode");
  }
}

// Every packet of an install, in order (each passes guardPacket)
export function plan(image, identity) {
  const out = [packet(CMD.ERASE)];
  for (const cmd of [CMD.PROGRAM, CMD.VERIFY])
    for (let off = 0; off < image.length; off += CHUNK) out.push(packet(cmd, off, image.subarray(off, Math.min(off + CHUNK, image.length))));
  out.push(packet(CMD.END), packet(CMD.SUCCESS));
  for (const p of out) guardPacket(p, identity);
  return out;
}

const good = (r) => r && r[0] === 0 && r[1] === 0;

// Write a checked image. io: { request(packet, timeoutMs) -> reply bytes,
// send(packet) }. progress(frac, text). Throws on a refusal or a bad reply.
export async function flashNuphy(io, check, { pid = PID_AIR75HE, progress = () => {} } = {}) {
  if (!check?.ok) throw new Error("The file did not pass its checks. Nothing was written.");
  const identity = NUPHY_MODELS[pid].identity;
  if (io) io.identity = identity;
  const pk = plan(check.bytes, identity);
  const chunks = (pk.length - 3) / 2;
  progress(0, "Erasing the program area (from 0x08005000)");
  const e = await io.request(pk[0], TIMEOUT.erase);
  if (!good(e)) throw new Error("NuPhy's update mode would not erase the program area. Nothing was written: unplug the keyboard, plug it back in and try again, or use NuPhy's own updater.");
  for (let i = 0; i < chunks * 2; i++) {
    const p = pk[1 + i], verify = i >= chunks;
    const r = await io.request(p, TIMEOUT.packet);
    const off = le32(p, 2);
    if (!good(r)) throw new Error(`${verify ? "Verify" : "Write"} failed at 0x${hex(APP_BASE + off, 8)}. The keyboard stays in NuPhy's update mode: write it again, or put the stock firmware back with NuPhy's updater.`);
    if (i % 64 === 0 || i === chunks - 1 || i === chunks * 2 - 1)
      progress((i + 1) / (chunks * 2), `${verify ? "Checking" : "Writing"} ${Math.round(((verify ? i - chunks : i) + 1) / chunks * 100)}%`);
  }
  progress(1, "Finishing");
  await io.request(pk[pk.length - 2], TIMEOUT.packet);
  await io.send(pk[pk.length - 1]);   // the keyboard restarts, usually before it answers
}

//--------------------------------------------------------------------+
// WebHID
//--------------------------------------------------------------------+

// Request/reply over one HIDDevice (64-byte reports, report ID 0); any reply
// counts as the answer, as in open-air75he's IAP client.
export function hidIo(device) {
  const io = { identity: NUPHY_MODELS[PID_AIR75HE].identity };
  let chain = Promise.resolve();
  const guard = (p) => guardPacket(p, io.identity);
  const raw = (p) => { guard(p); return device.sendReport(0, p); };
  const request = (p, ms) => {
    const run = () => new Promise((resolve, reject) => {
      try { guard(p); } catch (e) { reject(e); return; }
      const on = (ev) => {
        clearTimeout(t); device.removeEventListener("inputreport", on);
        resolve(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice());
      };
      const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("The keyboard's update mode stopped answering. It stays in update mode: unplug it, plug it back in, and write again (or use NuPhy's updater).")); }, ms);
      device.addEventListener("inputreport", on);
      device.sendReport(0, p).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
    });
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  const send = (p) => {
    const run = () => raw(p).catch(() => {});
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  io.request = request;
  io.send = send;
  return io;
}

// Restart a normal-mode Air75 HE in NuPhy's update mode: the one report the
// stock firmware takes for it, on interface 1 only.
export async function enterUpdateMode(device) {
  const k = nuphyKind(device);
  if (k !== "stock" && k !== "open") throw new Error("That is not the NuPhy Air75 HE's settings interface; nothing was sent.");
  if (!device.opened) await device.open();
  await device.sendReport(0, enterPacket());
  try { await device.close(); } catch { /* it restarts */ }
}
