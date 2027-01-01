// Nations N32H48x keyboards behind the maker's own bootloader: Luminkey
// Magger60 HE (USB 19F5:FB49, update mode 19F5:AF1F), MCHOSE Ace 68 Turbo 8K
// (3837:3028, update mode 3837:3029) and, research only, MCHOSE's other N32H
// boards (Mix 87 III, Ace 68 III / Air III / Air 2 / V2 III, Ace 75 8K). See
// docs/NATIONS.md.
//
// Where the facts come from (all public):
//  - oliverwang1107/open-magger60 (Apache-2.0): tools/magger60_backup.py (the
//    stock app's 55/AA read commands, E0 flash read, the read-only allow
//    list), tools/magger60_enterboot.py (the one '_' packet that restarts the
//    stock app into update mode), tools/magger60_flash.py and
//    magger60_image.py (the bootloader's 81/80/82/83/84 update protocol, the
//    image layout and its checks). Used by that author on a real Magger60;
//    this file is a fresh JavaScript version of the same rules.
//  - PashOK7/HallJoy notes (round 3 armids.md): MCHOSE's ARM boards use the
//    same layout and command set.
//  - MCHOSE's own update file for the Ace 68 Turbo 8K (V1.14) and its web
//    updater M HUB: the same layout, the same packets, the same update
//    protocol. Its other N32H boards were not looked at one by one, so they
//    stay research here.
//
// Rules (docs/NATIONS.md, "Safety"):
//  1. Keep the stock first. On the boards offered here the running stock app reads the
//     whole chip out (E0). It is read twice; both reads must be identical,
//     look like a real program and fit the known layout, or nothing else
//     happens. Where there is no read back, the maker's own stock
//     file is required before anything is erased.
//  2. To the stock app only E0 / 03 read requests (no payload) and the one
//     enter-update-mode packet are ever sent: guardStock() throws on
//     anything else.
//  3. To the bootloader only erase (carrying its own USB ID), write / verify
//     chunks whose bytes equal the image, end and run: guardBoot() throws on
//     anything else. Any error stops at once and "run" (0x84) is not sent:
//     the keyboard stays in update mode, ready for another try.
//  4. The bootloader itself (0x08000000-0x08007FFF) is never written: the
//     update protocol cannot reach it. No option bytes, no read protection.
// Untested on a keyboard: checked against app/fake_nations.mjs only.
import { soulCrc } from "./casefree.mjs";
import { oneKeyboard } from "./safewrite.mjs";

export const LUMINKEY_VID = 0x19f5;
export const MAGGER60_PID = 0xfb49;
export const MAGGER60_BOOT_PID = 0xaf1f;
export const REPORT = 64;
export const CHUNK = 32;          // bootloader write / verify chunk
export const READ_MAX = 56;       // stock app E0 read
export const TIMEOUT = { read: 600, cmd: 3000, erase: 8000 };

// Flash layout (offsets from 0x08000000), open-magger60 magger60_image.py
export const L = {
  base: 0x08000000, size: 0x80000, sector: 0x2000,
  boot: 0x0000, bootEnd: 0x8000, status: 0x6000,
  app: 0x8000, appEnd: 0x28000,              // app window, 0x20000 bytes
  settings: 0x28000, settingsEnd: 0x40000,   // app-ID block, profiles, calibration ...
  appId: 0x28000, flag: 0x2c000,             // flag byte bit 0 = stay in update mode
  tail: 0x40000, tailMax: 0x200,             // the stock app's RW data tail (0x128 bytes seen)
  readEnd: 0x42000,                          // read twice up to here
  soulOwn: 0x6c000,                          // Soul's own pages (wiring, SOULWIRE, settings)
};
export const SRAM = { lo: 0x20000000, hi: 0x20028000 };
export const SOUL_VENDOR_N32H = 0x20;
export const appIdFor = (vid, pid) => ((pid << 16) | vid) >>> 0;

// The boards. readback: the stock app answers E0 (Magger60: proven on a real
// one; Ace 68 Turbo 8K: MCHOSE's own V1.14 program run in an emulator gives
// back every address asked for, docs/NATIONS.md). bootPid: the update mode's
// USB product ID (Turbo 8K: from M HUB's own list). keys: what gets into the
// update mode by hand. maker, short, file, store: words and names for the box
// (app/nationsui.mjs).
export const MCHOSE_VID = 0x3837, TURBO8K_PID = 0x3028, TURBO8K_BOOT_PID = 0x3029;
export const MCHOSE_N32H = [
  [0x3837, 0x300d, "Mix 87 III"], [0x3837, 0x3003, "Ace 68 III"], [0x41e4, 0x2132, "Ace 68 Air III"], [0x3837, 0x300a, "Ace 68 Air 2"],
  [0x3837, 0x3024, "Ace 68 V2 III"], [0x3837, 0x303c, "Ace 75 8K"],
];
export const BOARDS = [
  { id: "magger60", name: "Luminkey Magger60 HE", vid: LUMINKEY_VID, pid: MAGGER60_PID, bootVid: LUMINKEY_VID, bootPid: MAGGER60_BOOT_PID, readback: true, status: "beta",
    maker: "Luminkey", short: "Magger60", keys: "Esc + left Ctrl", file: "Magger60HE", store: "soulhe-nations-chip" },
  { id: "turbo8k", name: "MCHOSE Ace 68 Turbo 8K", vid: MCHOSE_VID, pid: TURBO8K_PID, bootVid: MCHOSE_VID, bootPid: TURBO8K_BOOT_PID, readback: true, status: "beta",
    maker: "MCHOSE", short: "Ace 68 Turbo", keys: "Esc", file: "Ace68Turbo8K", store: "soulhe-nations-chip-turbo8k", readyMap: true },
  ...MCHOSE_N32H.map(([vid, pid, model]) => ({ id: `mchose-${pid.toString(16)}`, name: `MCHOSE ${model}`, vid, pid, bootVid: null, bootPid: null, readback: false, status: "research" })),
];
export const boardFor = (vid, pid) => BOARDS.find((b) => b.vid === vid && b.pid === pid) || null;
// The boards this program installs on, by a WebHID device: in normal use / in update mode
export const OFFERED = BOARDS.filter((b) => b.status === "beta" && b.bootPid != null);
export const boardOfStock = (d) => OFFERED.find((b) => d?.vendorId === b.vid && d.productId === b.pid) || null;
export const boardOfBoot = (d) => OFFERED.find((b) => d?.vendorId === b.bootVid && d.productId === b.bootPid) || null;
export const isBootloader = (d) => !!boardOfBoot(d);
export const isMagger60 = (d) => d?.vendorId === LUMINKEY_VID && d.productId === MAGGER60_PID;

const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const allFF = (b) => b.every((x) => x === 0xff);
class NationsError extends Error {
  constructor(msg, extra = {}) { super(msg); Object.assign(this, extra); }
}
export { NationsError };

//--------------------------------------------------------------------+
// The stock app (normal mode): read-only requests and one restart
//--------------------------------------------------------------------+

export const STOCK_HDR = 0x55, CMD_INFO = 0x03, CMD_READ = 0xe0;
export const STOCK_ALLOWED = new Set([CMD_INFO, CMD_READ]);
// '_' 06 00 52 01 00 00 00 51 + zeros: the stock app sets its flag and restarts
// in update mode (magger60_enterboot.py). The only '_' packet ever sent.
export const ENTER_UPDATE = (() => { const p = new Uint8Array(REPORT); p.set([0x5f, 0x06, 0x00, 0x52, 0x01, 0x00, 0x00, 0x00, 0x51]); return p; })();

export const stockChecksum = (len, off) => (len + (off & 255) + ((off >>> 8) & 255) + ((off >>> 16) & 255)) & 255;

export function stockRequest(cmd, offset = 0, length = 0) {
  if (!STOCK_ALLOWED.has(cmd)) throw new NationsError(`Command 0x${hex(cmd, 2)} is not a read: never sent.`);
  if (length < 0 || length > READ_MAX) throw new NationsError("Read length out of range.");
  if (cmd === CMD_READ && (offset < 0 || offset + length > L.size)) throw new NationsError("Read beyond the 512 KB flash.");
  if (cmd !== CMD_READ && offset !== 0) throw new NationsError("Only the flash read takes an offset.");
  const p = new Uint8Array(REPORT);
  p.set([STOCK_HDR, cmd, 0, stockChecksum(length, offset), length, offset & 255, (offset >>> 8) & 255, (offset >>> 16) & 255]);
  return guardStock(p);
}

// The last check on every packet to the stock app
export function guardStock(p) {
  if (!(p instanceof Uint8Array) || p.length !== REPORT) throw new NationsError("Packet is not 64 bytes.");
  if (same(p, ENTER_UPDATE)) return p;
  if (p[0] !== STOCK_HDR) throw new NationsError("Only 'U' read packets and the one update-mode packet go to the stock firmware.");
  if (p[2] !== 0) throw new NationsError("Masked packets are never sent.");
  if (!STOCK_ALLOWED.has(p[1])) throw new NationsError(`Command 0x${hex(p[1], 2)} is not a read: never sent.`);
  if (p[4] > READ_MAX) throw new NationsError("Read length out of range.");
  const off = p[5] | (p[6] << 8) | (p[7] << 16);
  if (p[1] === CMD_READ && off + p[4] > L.size) throw new NationsError("Read beyond the 512 KB flash.");
  if (p[1] !== CMD_READ && off !== 0) throw new NationsError("Only the flash read takes an offset.");
  if (p[3] !== stockChecksum(p[4], off)) throw new NationsError("Checksum does not match.");
  for (let i = 8; i < REPORT; i++) if (p[i]) throw new NationsError("A read request carries no data.");
  return p;
}

// io: { request(packet, ms) -> reply | null }
export async function stockRead(io, cmd, offset, length) {
  const r = await io.request(stockRequest(cmd, offset, length), TIMEOUT.read);
  if (!r || r.length < 8 + length) throw new NationsError("The keyboard did not answer a read. Nothing was changed.");
  if (r[0] === 0xab) throw new NationsError(`The keyboard reported a checksum error at 0x${hex(offset, 5)}. Nothing was changed.`);
  if (r[0] !== 0xaa || r[1] !== cmd) throw new NationsError("The keyboard's answer is not laid out as expected. Nothing was changed.");
  return r.slice(8, 8 + length);
}

export async function readRange(io, from, to, progress = () => {}) {
  const out = new Uint8Array(to - from);
  for (let o = from; o < to; o += READ_MAX) {
    const n = Math.min(READ_MAX, to - o);
    out.set(await stockRead(io, CMD_READ, o, n), o - from);
    if (((o - from) / READ_MAX) % 256 === 0) progress((o - from) / (to - from));
  }
  progress(1);
  return out;
}

// Prove the read layout before anything important is read (open-magger60
// sanity_check): firmware info, then the app's vector table at 0x08008000.
export async function sanityCheck(io) {
  const info = await stockRead(io, CMD_INFO, 0, 31);
  const version = (info[0] | (info[1] << 8)).toString(16).toUpperCase();
  let build = "";
  for (let i = 2; i < 31 && info[i]; i++) build += String.fromCharCode(info[i] < 32 || info[i] > 126 ? 63 : info[i]);
  const head = await stockRead(io, CMD_READ, L.app, READ_MAX);
  const sp = le32(head, 0), reset = le32(head, 4);
  if (!(sp >= SRAM.lo && sp <= 0x20030000 && (reset & 1) && reset >= L.base + L.app && reset < L.base + L.settingsEnd))
    throw new NationsError("The first program bytes the keyboard sent back do not look like a program (or its flash is read-protected). Nothing else was read and nothing was changed.");
  return { version, build, sp, reset };
}

// The whole chip, kept before anything else. Reads 0x08000000-0x08041FFF
// twice (they must match), then the rest once (it must be empty: the stock
// firmware does not use it and Soul puts its own pages there).
export async function backupChip(io, { board = BOARDS[0], progress = () => {} } = {}) {
  if (!board.readback) throw new NationsError(`${board.name}: reading the chip back is not proven on this board. Keep the maker's stock file instead.`);
  const info = await sanityCheck(io);
  const a = await readRange(io, 0, L.readEnd, (f) => progress(f * 0.4));
  const b = await readRange(io, 0, L.readEnd, (f) => progress(0.4 + f * 0.4));
  if (!same(a, b)) {
    let at = 0; while (a[at] === b[at]) at++;
    throw new NationsError(`The two reads of the chip differ (first at 0x${hex(L.base + at)}). Nothing was kept and nothing was changed: try again with the keyboard plugged straight into the PC.`);
  }
  const rest = await readRange(io, L.readEnd, L.size, (f) => progress(0.8 + f * 0.2));
  const dump = new Uint8Array(L.size);
  dump.set(a, 0); dump.set(rest, L.readEnd);
  const c = checkDump(dump, board);
  if (!c.ok) throw new NationsError(c.errors[0] + " Nothing was changed on the keyboard.", { dump });
  return { dump, info, ...c };
}

// Is this a whole-chip copy this route can put back?
export function checkDump(dump, board = BOARDS[0]) {
  const errors = [];
  if (!(dump instanceof Uint8Array) || dump.length !== L.size) return { ok: false, errors: ["This is not a whole-chip copy (512 KB)."] };
  const bsp = le32(dump, 0), brst = le32(dump, 4);
  if (!(bsp >= SRAM.lo && bsp <= SRAM.hi && (brst & 1) && brst >= L.base && brst < L.base + L.bootEnd))
    errors.push("The copy does not start with the maker's bootloader.");
  if (le32(dump, L.appId) !== appIdFor(board.vid, board.pid))
    errors.push(`The copy's keyboard ID is 0x${hex(le32(dump, L.appId))}, not this keyboard's (0x${hex(appIdFor(board.vid, board.pid))}).`);
  if (dump[L.flag] & 1) errors.push("The copy has the update-mode flag set.");
  const tail = tailLength(dump);
  if (tail < 0) errors.push("The copy has more data after the settings than the stock firmware is known to keep.");
  if (!allFF(dump.subarray(L.readEnd))) errors.push("The copy has data where Soul keeps its own pages; this keyboard is not laid out as expected.");
  const st = checkImage(stockImageFromDump(dump, Math.max(0, tail)), board);
  errors.push(...st);
  return { ok: errors.length === 0, errors, tail };
}

// Bytes used in the RW tail sector (0x08040000), rounded up to 8; -1 if too many
export function tailLength(dump) {
  let end = L.tail + L.sector;
  while (end > L.tail && dump[end - 1] === 0xff) end--;
  const n = (end - L.tail + 7) & ~7;
  return n > L.tailMax ? -1 : n;
}

//--------------------------------------------------------------------+
// Images for the bootloader (they start at 0x08008000)
//--------------------------------------------------------------------+

// open-magger60 check_image: app vectors, app-ID, flag, size
export function checkImage(image, board = BOARDS[0]) {
  const bad = [];
  if (!(image instanceof Uint8Array) || image.length < L.settingsEnd - L.app) return ["The image ends before the settings pages."];
  if (image.length > L.settingsEnd - L.app + L.tailMax) bad.push("The image is too big for this keyboard.");
  const sp = le32(image, 0), reset = le32(image, 4);
  if (sp < SRAM.lo || sp > SRAM.hi) bad.push("The image's stack pointer is outside the chip's RAM.");
  if (!(reset & 1) || (reset & ~1) < L.base + L.app || (reset & ~1) >= L.base + L.appEnd) bad.push("The image's start address is outside the program area.");
  if (le32(image, L.appId - L.app) !== appIdFor(board.vid, board.pid)) bad.push("The image's keyboard ID block is wrong: the bootloader would never start it.");
  if (image[L.flag - L.app] & 1) bad.push("The image has the update-mode flag set.");
  return bad;
}

// The stock firmware as it was: app, settings, RW tail, from the copy
export function stockImageFromDump(dump, tail = tailLength(dump)) {
  return dump.slice(L.app, L.tail + Math.max(0, tail));
}

// Check a Soul N32H file (build/soul-n32h/soul-n32h.bin)
export function checkSoul(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length % 4 || b.length < 0x400) throw new NationsError("This Soul N32H file is cut short.");
  if (b.length > L.appEnd - L.app) throw new NationsError("This Soul N32H file is too big for the program area.");
  const sp = le32(b, 0), reset = le32(b, 4);
  if (sp < SRAM.lo || sp > SRAM.hi || !(reset & 1) || reset < L.base + L.app || reset >= L.base + L.app + b.length)
    throw new NationsError("This Soul N32H file does not start where the maker's bootloader starts a program.");
  for (let o = 0x100; o < 0x400; o += 4) {
    if (le32(b, o) !== 0x4c554f53 || le32(b, o + 12) !== SOUL_VENDOR_N32H) continue;
    const length = le32(b, o + 4), crc = le32(b, o + 8);
    if (length !== b.length) throw new NationsError("This Soul N32H file's length does not match its header.");
    const words = new Uint32Array(length / 4);
    for (let i = 0; i < words.length; i++) words[i] = le32(b, i * 4);
    if (soulCrc(words, o / 4 + 1, o / 4 + 2) !== crc) throw new NationsError("This Soul N32H file is damaged (its check number is wrong).");
    return { length, crc };
  }
  throw new NationsError("This is not a Soul N32H file.");
}

// Soul's program, padded to the end of the program area, then the keyboard's
// own settings pages (app-ID block, calibration ...) exactly as they are.
// The same shape as open-magger60's images (app padded to 0x20000 + settings).
export function soulImage(soul, settings) {
  checkSoul(soul);
  if (settings.length !== L.settingsEnd - L.settings) throw new NationsError("The settings pages are the wrong size.");
  const img = new Uint8Array(L.settingsEnd - L.app).fill(0xff);
  img.set(soul, 0);
  img.set(settings, L.settings - L.app);
  return img;
}

// A maker's update file for a board without read back: app (0x20000),
// settings defaults (0x18000), RW tail. It IS the image.
export function checkMakerFile(bytes, board) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const e = checkImage(b, board);
  if (b.length < L.settingsEnd - L.app) return { ok: false, errors: ["This is not a maker's stock file for this keyboard (too short)."] };
  return e.length ? { ok: false, errors: [`This stock file does not fit ${board.name}: ${e[0]}`] } : { ok: true, errors: [], image: b };
}

// Everything that must hold before one byte is sent to the bootloader.
// dump: the whole-chip copy (boards with read back); stock: the maker's file
// (boards without). Returns { ok, errors, offered, soul, stock }.
export function planInstall({ board, dump = null, stock = null, soul = null }) {
  const errors = [];
  let stockImg = null, settings = null;
  if (!board) return { ok: false, offered: false, errors: ["This keyboard is not on the Nations list."] };
  if (board.readback) {
    if (!dump) errors.push("Keep the whole chip first (Save the stock firmware).");
    else {
      const c = checkDump(dump, board);
      if (!c.ok) errors.push(...c.errors);
      else { stockImg = stockImageFromDump(dump, c.tail); settings = dump.slice(L.settings, L.settingsEnd); }
    }
  } else if (!stock) {
    errors.push(`${board.name}: this keyboard can't be read back here, so the maker's stock file is needed first. Nothing is erased without it.`);
  } else {
    const m = checkMakerFile(stock, board);
    if (!m.ok) errors.push(...m.errors);
    else { stockImg = m.image; settings = m.image.slice(L.settings - L.app, L.settingsEnd - L.app); }
  }
  let soulImg = null;
  if (soul && settings) {
    try { soulImg = soulImage(soul, settings); errors.push(...checkImage(soulImg, board)); } catch (e) { errors.push(e.message); }
  }
  const offered = board.status === "beta" && board.bootPid != null;
  if (!offered) errors.push(`${board.name}: its update mode is not confirmed yet, so this program does not write to it (research).`);
  return { ok: errors.length === 0, offered, errors, soul: soulImg, stock: stockImg };
}

//--------------------------------------------------------------------+
// The bootloader (update mode: 19F5:AF1F, 3837:3029). The erase packet carries
// the ID of the update mode it is for, as the makers' own updaters send it
//--------------------------------------------------------------------+

export const BOOT = { WRITE: 0x80, ERASE: 0x81, VERIFY: 0x82, END: 0x83, RUN: 0x84 };

export function bootErase(board = BOARDS[0]) {
  if (board.bootPid == null) throw new NationsError(`${board.name}: its update mode is not confirmed.`);
  const vid = board.bootVid, pid = board.bootPid;
  const p = new Uint8Array(REPORT);
  p.set([BOOT.ERASE, 7, vid & 255, vid >> 8, pid & 255, pid >> 8, 0]);
  return guardBoot(p, null, board);
}
export function bootChunk(cmd, offset, image) {
  const data = image.subarray(offset, Math.min(offset + CHUNK, image.length));
  const p = new Uint8Array(REPORT);
  p[0] = cmd; p[1] = data.length;
  p[2] = offset & 255; p[3] = (offset >>> 8) & 255; p[4] = (offset >>> 16) & 255; p[5] = (offset >>> 24) & 255;
  p.set(data, 6);
  return guardBoot(p, image);
}
export function bootFinish(cmd) {
  const p = new Uint8Array(REPORT);
  p[0] = cmd; p[1] = 1;
  return guardBoot(p, null);
}

// The last check on every packet to the bootloader (magger60_flash.py guard_packet)
export function guardBoot(p, image, board = BOARDS[0]) {
  if (!(p instanceof Uint8Array) || p.length !== REPORT) throw new NationsError("Packet is not 64 bytes.");
  const [cmd, n] = p;
  const rest = (from) => { for (let i = from; i < REPORT; i++) if (p[i]) return true; return false; };
  if (cmd === BOOT.ERASE) {
    if (n !== 7 || (p[2] | (p[3] << 8)) !== board.bootVid || (p[4] | (p[5] << 8)) !== board.bootPid || p[6] !== 0 || rest(7))
      throw new NationsError(`The erase packet must carry ${hex(board.bootVid, 4)}:${hex(board.bootPid, 4)} and nothing else.`);
  } else if (cmd === BOOT.WRITE || cmd === BOOT.VERIFY) {
    if (!image) throw new NationsError("Data packets are checked against the image.");
    if (n < 1 || n > CHUNK) throw new NationsError("Chunk length out of range.");
    const off = le32(p, 2);
    if (off + n > image.length) throw new NationsError("Chunk beyond the image.");
    for (let i = 0; i < n; i++) if (p[6 + i] !== image[off + i]) throw new NationsError("Chunk bytes differ from the image.");
    if (rest(6 + n)) throw new NationsError("Chunk is not zero padded.");
  } else if (cmd === BOOT.END || cmd === BOOT.RUN) {
    if (n !== 1 || rest(2)) throw new NationsError("End / run packets carry nothing else.");
  } else throw new NationsError(`Command 0x${hex(cmd, 2)} is not part of the update protocol: never sent.`);
  return p;
}
export const bootOk = (r) => !!r && r.length >= 2 && r[0] === 0 && r[1] === 0;

// Write one image: erase, write all, verify all (the bootloader writes its
// last page on the first verify, so verify is never skipped), end, run.
export async function writeImage(io, image, { board = BOARDS[0], progress = () => {}, run = true } = {}) {
  const bad = checkImage(image, board);
  if (bad.length) throw new NationsError(bad[0] + " Nothing was sent.", { nothingSent: true });
  if (!OFFERED.includes(board)) throw new NationsError(`${board.name}: its update mode is not confirmed. Nothing was sent.`, { nothingSent: true });
  if (io) { io.board = board; io.image = image; }
  const send = async (p, what, ms = TIMEOUT.cmd) => {
    const r = await io.request(p, ms).catch(() => null);
    if (!bootOk(r)) throw new NationsError(`The update mode reported a problem during ${what}. The keyboard stays in update mode: write again, or put the stock firmware back.`, { inUpdateMode: true });
  };
  const offs = [];
  for (let o = 0; o < image.length; o += CHUNK) offs.push(o);
  await send(bootErase(board), "the erase", TIMEOUT.erase);
  for (const [cmd, label, base] of [[BOOT.WRITE, "writing", 0], [BOOT.VERIFY, "checking", 0.5]]) {
    for (let k = 0; k < offs.length; k++) {
      await send(bootChunk(cmd, offs[k], image), `${label} at 0x${hex(L.base + L.app + offs[k])}`);
      if (k % 256 === 0) progress(base + (k / offs.length) * 0.5);
    }
  }
  await send(bootFinish(BOOT.END), "the end");
  progress(1);
  if (run) await io.request(bootFinish(BOOT.RUN), 300).catch(() => null);   // restarts without answering
  return { packets: 2 * offs.length + 2 + (run ? 1 : 0), bytes: image.length };
}

//--------------------------------------------------------------------+
// WebHID
//--------------------------------------------------------------------+

// Request / reply over a WebHID HIDDevice (report ID 0, 64 bytes).
// kind "stock": guardStock, the reply starts AA/AB + the command, ENTER gets
// no reply. kind "boot": guardBoot on every packet. WRITE / VERIFY need the
// image: writeImage puts it on this io before the first packet.
export function hidIo(device, kind) {
  const io = { board: kind === "boot" ? boardOfBoot(device) : null, image: null };
  let chain = Promise.resolve();
  const request = (p, ms) => {
    const run = () => new Promise((resolve, reject) => {
      if (kind === "stock") guardStock(p);
      if (kind === "boot") {
        if (!io.board) throw new NationsError("This is not a Nations keyboard in a confirmed update mode. Nothing was sent.");
        guardBoot(p, io.image, io.board);
      }
      const noReply = (kind === "stock" && same(p, ENTER_UPDATE)) || (kind === "boot" && p[0] === BOOT.RUN);
      const on = (ev) => {
        const r = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice();
        if (kind === "stock" && !((r[0] === 0xaa || r[0] === 0xab) && r[1] === p[1])) return;   // other traffic
        clearTimeout(t); device.removeEventListener("inputreport", on); resolve(r);
      };
      const t = setTimeout(() => { device.removeEventListener("inputreport", on); noReply ? resolve(null) : reject(new NationsError("The keyboard stopped answering.")); }, noReply ? 50 : ms);
      if (!noReply) device.addEventListener("inputreport", on);
      device.sendReport(0, p).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
    });
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  io.request = request;
  return io;
}
// The stock app's read interface: usage page 0x01, usage 0x00 (open-magger60)
export const pickStockHid = (list) => list.find((d) => boardOfStock(d) && d.collections?.some((c) => c.usagePage === 0x01 && c.usage === 0x00)) || null;
// The keyboard in update mode, or null (board: only that kind). The update mode
// does not say which keyboard it is in, so two of them throw.
export function pickBootHid(list, board = null) {
  const boot = list.filter((d) => (board ? boardOfBoot(d) === board : isBootloader(d))), vendor = boot.filter((d) => d.collections?.some((c) => c.usagePage === 0xff00));
  if (new Set(boot.map(boardOfBoot)).size > 1) throw new NationsError("Two keyboards are in update mode. Unplug the other one. Nothing was written.");
  return oneKeyboard(vendor.length ? vendor : boot, "in update mode");
}
// Is the copy from this keyboard? Its settings pages (calibration too) are the
// same in the stock firmware and under Soul, which leaves them alone.
// read(offset, length) -> bytes
export async function sameSettings(read, dump, progress = () => {}) {
  for (let o = L.settings; o < L.settingsEnd; o += READ_MAX) {
    const got = await read(o, Math.min(READ_MAX, L.settingsEnd - o));
    for (let i = 0; i < got.length; i++) if (got[i] !== dump[o + i] && o + i !== L.flag) return false;
    progress((o - L.settings) / (L.settingsEnd - L.settings));
  }
  return true;
}

//--------------------------------------------------------------------+
// Finder pin names: AT32 numbering (port * 16 + pin) -> N32H48x pin. Must
// match fw/src/hardware/n32h48x/soul_n32h_hw.c (N32H_PIN_MAP); the test
// app/tests/nations_check.mjs compares the two.
//--------------------------------------------------------------------+
const MAP = [
  ["A0", "PA0"], ["A1", "PA1"], ["A2", "PA2"], ["A3", "PA3"], ["A4", "PA4"], ["A5", "PA5"], ["A6", "PA6"], ["A7", "PA7"],
  ["B0", "PB0"], ["B1", "PB1"], ["C0", "PC0"], ["C1", "PC1"], ["C2", "PD9"], ["C3", "PD10"], ["C4", "PC4"], ["C5", "PC5"],
  ["A8", "PA8"], ["A9", "PA9"], ["A10", "PA10"], ["A11", "PA11"], ["A12", "PA12"], ["A15", "PA15"],
  ["B2", "PB2"], ["B3", "PB3"], ["B4", "PB4"], ["B5", "PB5"], ["B6", "PB6"], ["B7", "PB7"], ["B8", "PB8"], ["B9", "PB9"],
  ["B10", "PB10"], ["B11", "PB11"], ["B12", "PB12"], ["B13", "PD8"],
  ["C6", "PC6"], ["C7", "PC7"], ["C8", "PC8"], ["C9", "PC9"], ["C10", "PC10"], ["C11", "PC11"], ["C12", "PC12"], ["C13", "PC13"], ["C14", "PC14"], ["C15", "PC15"],
  ["D2", "PD2"], ["F4", "PF4"], ["F5", "PF5"], ["F6", "PF6"], ["F7", "PF9"],
];
export const N32H_PINS = Object.fromEntries(MAP.map(([f, m]) => [(f.charCodeAt(0) - 65) * 16 + Number(f.slice(1)), m]));
export const n32hPinName = (id) => N32H_PINS[id] || null;
