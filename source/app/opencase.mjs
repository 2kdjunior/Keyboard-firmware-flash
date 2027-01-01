// "Open the case once" installs (round 5, beta): the steps and checks around
// the chips' own loaders, kept apart from the screens (app/opencaseui.mjs).
//
//  WCH CH32V303/305/307: WCH's ROM loader (USB 4348:55E0, BOOT0 high at
//    plug-in) through app/wchisp.mjs. It cannot read the chip back, so the
//    maker's whole-chip stock file must be loaded and checked before
//    anything is erased. The Soul build is picked by the chip's RAM / code
//    split (USER option byte, read only, never written): 96 or 128 KB of RAM
//    takes soul-ch32v-96k (110 keys, 4 profiles), 64 KB soul-ch32v (88 keys,
//    2 profiles), less is refused. Every Soul file is checked against its
//    info block (magic, CRC-32, RAM, offered flag) before it is written.
//  HPMicro HPM5300: the ROM recovery mode (USB 34B7:0005) through
//    app/hpmisp.mjs: two identical whole-flash reads first, a locked,
//    signed or encrypted chip refused, then one test sector proves the ROM
//    erases before it writes (otherwise nothing could ever be put back).
//  Nuvoton M480: a debug probe on the ICE pads (app/probe/m480.mjs), or
//    Nuvoton's own LDROM loader (0416:3F00, app/nuvoton.mjs, stock file
//    first) on boards that have it.
//
// Built and checked against pretend chips only; untested on hardware.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { WchIsp, checkImage, wayBackRecord } from "./wchisp.mjs";
import { usbDescriptorsIn } from "./dfu.mjs";
import { HpmIsp, Refused, MEM, FLASH_SIZE, backupStock, installSoul as hpmInstallSoul, restoreStock as hpmRestoreStock, checkStock as hpmCheckStock, checkSoulImage, parseImage } from "./hpmisp.mjs";

export const SOUL_VERSION = "1.22.0";
const hex = (v, n = 8) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const hex4 = (v) => (v >>> 0).toString(16).toUpperCase().padStart(4, "0");
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hasText = (b, t) => { const s = new TextEncoder().encode(t); outer: for (let i = 0; i + s.length <= b.length; i++) { for (let j = 0; j < s.length; j++) if (b[i + j] !== s[j]) continue outer; return true; } return false; };

let CRC_T = null;
export function crc32(b) {
  if (!CRC_T) CRC_T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

//--------------------------------------------------------------------+
// WCH CH32V30x
//--------------------------------------------------------------------+

// The two offered builds, biggest first (build.py: soul-ch32v-96k, soul-ch32v)
export const CH32V_BUILDS = [
  { id: "soul-ch32v-96k", ramKB: 96, keys: 110, profiles: 4, file: `firmware/ch32v/Soul-CH32V-96K-v${SOUL_VERSION}.bin` },
  { id: "soul-ch32v", ramKB: 64, keys: 88, profiles: 2, file: `firmware/ch32v/Soul-CH32V-v${SOUL_VERSION}.bin` },
];
export const CH32V_SOUL_END = 0x30000;   // Soul CH32V's own pages end here (docs/CH32V.md)
// USER bits 7:5 (SRAM_CODE_MODE) -> RAM in KB, as the firmware reads it
// (fw/src/hardware/ch32v30x/startup.c ch32_ram_kb_by_mode: where two
// readings differ the smaller one is taken)
export const CH32V_RAM_BY_MODE = [128, 128, 96, 96, 64, 64, 32, 32];

// How much RAM this chip gives programs, and which build fits.
// -> { ramKB, build | null, why }
export function ch32vPick(chip, config) {
  if (!chip || chip.family !== "CH32V30x") return { ramKB: null, build: null, why: `Soul CH32V is built for the CH32V303 / 305 / 307 only${chip ? `; this is a ${chip.name}` : ""}. Nothing was erased or written.` };
  if (chip.kb < 256) return { ramKB: 32, build: null, why: `The ${chip.name} has 128 KB of flash and 32 KB of RAM: too little for Soul CH32V. Nothing was erased or written.` };
  const mode = (config.user >> 5) & 7;
  const ramKB = CH32V_RAM_BY_MODE[mode];
  const build = CH32V_BUILDS.find((b) => b.ramKB <= ramKB) || null;
  return {
    ramKB, mode, build,
    why: build ? `The chip is set to ${ramKB} KB of RAM (USER ${hex(config.user, 2)}): ${build.id} (${build.keys} keys, ${build.profiles} profiles).`
      : `The chip is set to only ${ramKB} KB of RAM (USER ${hex(config.user, 2)}). Soul CH32V needs 64 KB, and Soul HE never changes the chip's option bytes. Nothing was erased or written.`,
  };
}

// The Soul CH32V info block at 0x1A0 (fw/hardware/ch32v30x/ch32v_image.h)
export function parseCh32vInfo(b) {
  if (b.length < 0x1c0 || new TextDecoder("latin1").decode(b.subarray(0x1a0, 0x1a8)) !== "SOULCH32") return null;
  const o = 0x1a0;
  return { version: b[o + 8], flags: b[o + 9], ramKB: le16(b, o + 10), appOrigin: le32(b, o + 12), size: le32(b, o + 16), crc: le32(b, o + 20), settingsFrom: le32(b, o + 24), settingsEnd: le32(b, o + 28) };
}
// A Soul CH32V file for this build and chip: { ok, errors, info, check }
export function checkCh32vSoul(bytes, build, chip) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const errors = [];
  const info = parseCh32vInfo(b);
  if (!info) return { ok: false, errors: ["It is not a Soul CH32V build (no SOULCH32 info block)."], info: null };
  if (info.version !== 1) errors.push(`Unknown info block version ${info.version}.`);
  if (!(info.flags & 0x01) || (info.flags & 0x02) || info.appOrigin !== 0) errors.push("It is a build for behind a maker's bootloader, not for the whole chip.");
  if (!(info.flags & 0x04)) errors.push("It is a research build: never written to an owner's keyboard.");
  if (info.size !== b.length) errors.push(`Its info block says ${info.size} bytes, the file has ${b.length}.`);
  const z = Uint8Array.from(b); z.fill(0, 0x1a0 + 20, 0x1a0 + 24);
  if (crc32(z) !== info.crc) errors.push("Its CRC-32 does not match: the file is damaged.");
  if (build && info.ramKB !== build.ramKB) errors.push(`It needs ${info.ramKB} KB of RAM, not the ${build.ramKB} KB of ${build.id}.`);
  if (info.size > info.settingsFrom || info.settingsEnd > CH32V_SOUL_END) errors.push("Its program would reach Soul's own settings pages.");
  const check = chip ? checkImage(b, chip, { kind: "soul" }) : null;
  if (check && !check.ok) errors.push(...check.errors);
  return { ok: errors.length === 0, errors, info, check };
}

// Read only: which chip, its protection and its RAM split, and the build.
// -> { chip, config, blockers[], pick }
export async function ch32vLook(io) {
  const isp = new WchIsp(io);
  await isp.identify();
  const blockers = isp.blockers();
  return { isp, chip: isp.chip, config: isp.config, blockers, pick: ch32vPick(isp.chip, isp.config) };
}

// Check a stock file for this chip (the way back). -> wchisp checkImage result
export const ch32vCheckStock = (bytes, chip) => checkImage(bytes, chip, { kind: "stock" });

// USB identity inside a whole-chip file, Soul's own ID left out. [] when the
// file carries none: then only the chip ID can bind it.
export function ch32vUsbIds(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ids = [];
  for (const u of usbDescriptorsIn(b, 0, Math.min(b.length, 0x40000))) {
    if (u.vid === 0x1209 && u.pid === 0x0001) continue;
    const id = `${hex4(u.vid)}:${hex4(u.pid)}`;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// wch-<chip>-<UID>-stock-<sha8>.bin: the UID is how a saved file is matched
export function parseWchStockName(name) {
  const m = /^wch-.+-([0-9A-F]{2}(?:-[0-9A-F]{2}){7})-stock-[0-9A-F]{8}\.bin$/i.exec(String(name || ""));
  return m ? { uid: m[1].toUpperCase() } : null;
}

// Bind a stock file to this chip. The loader cannot read flash back, so the
// file has to be the one kept for this chip ID, and when the file carries a
// USB identity that disagrees with the one already kept for this chip, it is
// another keyboard's file. stock.uid, or the UID in a saved file name, must
// match when either is present. needUid: an install keeps the file first.
export function ch32vBindStock(stock, config, { previousIds = null, needUid = false } = {}) {
  const uid = (stock?.uid || parseWchStockName(stock?.name)?.uid || "").toUpperCase() || null;
  const here = String(config?.uidText || "").toUpperCase();
  if (needUid && !uid) throw Object.assign(new Error("This stock file is not tied to this chip. Load it while this chip is connected, so the file is kept under its ID. Nothing was erased or written."), { needStock: true });
  if (uid && uid !== here) throw Object.assign(new Error(`That stock file is for another chip (ID ${uid}, this one is ${here}). Nothing was erased or written.`), { needStock: true });
  const usbIds = ch32vUsbIds(stock.bytes);
  if (previousIds?.length && usbIds.length && !usbIds.some((id) => previousIds.includes(id)))
    throw Object.assign(new Error(`That stock file is for another keyboard (USB ${usbIds.join(", ")}). This chip's kept file is USB ${previousIds.join(", ")}. Nothing was erased or written.`), { needStock: true });
  return { uid: uid || here, usbIds };
}

// Install: stock file first, then the chip, its locks, its RAM, the Soul
// file; the way-back record is handed to onRecord (and awaited) before the
// first erase. loadBuild(build) -> bytes of that build's file.
export async function ch32vInstall(io, { stock, loadBuild, progress = () => {}, onRecord = async () => {} } = {}) {
  if (!stock?.bytes) throw Object.assign(new Error("Load the maker's whole-chip stock file for this keyboard first. WCH's loader cannot read the chip back, so that file is the only way back. Nothing was erased or written."), { needStock: true });
  const { isp, chip, config, blockers, pick } = await ch32vLook(io);
  if (blockers.length) throw Object.assign(new Error(blockers[0]), { blocked: true });
  if (!pick.build) throw Object.assign(new Error(pick.why), { blocked: true });
  const sc = ch32vCheckStock(stock.bytes, chip);
  if (!sc.ok) throw Object.assign(new Error(`The stock file can't be the way back: ${sc.errors[0]} Nothing was erased or written.`), { needStock: true });
  const bind = ch32vBindStock(stock, config, { previousIds: stock.usbIds || null, needUid: true });
  const soul = await loadBuild(pick.build);
  if (!soul) throw new Error(`The ${pick.build.id} file is missing from this program. Nothing was erased or written.`);
  const so = checkCh32vSoul(soul, pick.build, chip);
  if (!so.ok) throw new Error(`The Soul file did not pass its checks: ${so.errors[0]} Nothing was erased or written.`);
  const record = { ...(await wayBackRecord(isp, { name: stock.name, check: sc })), build: pick.build.id, ramKB: pick.ramKB, usbIds: bind.usbIds };
  await onRecord(record);
  await isp.write(so.check.bytes, { progress, label: "Soul", eraseBytes: Math.min(CH32V_SOUL_END, chip.kb * 1024) });
  return { chip, build: pick.build, record };
}

// The way back: the kept stock file, written the same way. Soul's own pages
// are cleared too (up to 0x30000), so the stock firmware finds them blank.
export async function ch32vRestore(io, { stock, progress = () => {} } = {}) {
  if (!stock?.bytes) throw new Error("Load the maker's stock file first.");
  const isp = new WchIsp(io);
  await isp.identify();
  const b = isp.blockers();
  if (b.length) throw new Error(b[0]);
  const sc = ch32vCheckStock(stock.bytes, isp.chip);
  if (!sc.ok) throw new Error(`The stock file did not pass its checks: ${sc.errors[0]} Nothing was erased or written.`);
  ch32vBindStock(stock, isp.config, { previousIds: stock.usbIds || null, needUid: !!(stock.uid || parseWchStockName(stock.name)) });
  await isp.write(sc.bytes, { progress, label: "the stock file", eraseBytes: isp.chip.family === "CH32V30x" ? Math.min(CH32V_SOUL_END, isp.chip.kb * 1024) : 0 });
  return { chip: isp.chip };
}

//--------------------------------------------------------------------+
// HPMicro HPM5300
//--------------------------------------------------------------------+

export const HPM_SOUL = { id: "soul-hpm", file: `firmware/hpm/Soul-HPM-v${SOUL_VERSION}.bin`, sha256: "6d6c60ec8e36b2a705ced208f9fe114564d27ce85db09e02e151db42a84f51ff" };
const SECTOR = 4096;

// Open the recovery-mode device (once per device: HpmIsp listens to its
// reports) and save the whole flash (two identical reads; checkStock's
// refusals are in .refuse)
export const hpmOpen = (dev) => new HpmIsp(dev).open();
export async function hpmBackup(isp, { onProgress } = {}) {
  return backupStock(isp, { onProgress });
}

// Does the ROM erase a sector before it writes it? Writes a pattern into the
// highest sector that is blank (all 0xFF) in the saved copy, then 0xFF over
// it: only an erase brings the 1 bits back. Needs a good backup. If the
// answer is no, that one blank sector keeps the pattern and nothing else of
// the stock firmware was touched; Soul then does not go on, because neither
// it nor the way back could be written.
export async function hpmEraseCheck(isp, backup) {
  if (!backup?.ok || backup.flash?.length !== FLASH_SIZE) throw new Refused("Save the whole chip first.");
  let at = -1;
  for (let a = FLASH_SIZE - SECTOR; a >= 0x40000; a -= SECTOR) if (backup.flash.subarray(a, a + SECTOR).every((x) => x === 0xff)) { at = a; break; }
  if (at < 0) throw new Refused("The chip has no blank sector above 256 KB to test with, so Soul HE cannot check that the chip erases before it writes. Nothing was written.");
  const pat = new Uint8Array(SECTOR);
  for (let i = 0; i < SECTOR; i++) pat[i] = (i * 7 + 0x5a) & 0xff & ~(i & 1 ? 0x81 : 0x18);
  await isp.writeMemory(MEM.XPI0, at, pat);
  const one = await isp.readMemory(MEM.XPI0, at, SECTOR);
  const blank = new Uint8Array(SECTOR).fill(0xff);
  await isp.writeMemory(MEM.XPI0, at, blank);
  const two = await isp.readMemory(MEM.XPI0, at, SECTOR);
  if (!two.every((x) => x === 0xff)) throw new Refused(`The chip's recovery mode does not erase before it writes (test sector ${hex(0x80000000 + at)} did not come back blank). Soul could not be written cleanly and the stock copy could not be put back this way, so nothing more is written. The rest of the chip is untouched.`);
  return { at, patternSeen: sameBytes(one, pat) };
}

export const hpmCheckSoul = (bytes) => checkSoulImage(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));

// The whole install, after hpmBackup in this session: erase check, then
// hpmisp's installSoul (rereads the first 64 KB against the copy, writes the
// whole 1 MB, reads it all back)
export async function hpmInstall(isp, soul, backup, { onProgress, log } = {}) {
  if (!backup?.ok) throw new Refused(backup?.refuse?.[0] || "Save the whole chip first.");
  const s = hpmCheckSoul(soul);
  if (!s.ok) throw new Refused(`Not a Soul HPM file: ${s.bad[0]}`);
  await hpmEraseCheck(isp, backup);
  return hpmInstallSoul(isp, soul, backup, { beta: true, onProgress, log });
}

// A saved copy loaded from disk, before it goes back: whole 1 MB, a plain
// stock layout (not Soul), and the same flash set-up block as the chip has
// now (Soul HE keeps the stock first 4 KB when it installs Soul)
export async function hpmCheckCopy(isp, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length !== FLASH_SIZE) throw new Refused(`A saved copy of this chip is exactly 1 MB; this file is ${b.length} bytes.`);
  if (hasText(b, "Soul HPM")) throw new Refused("That file is Soul, not a saved stock copy.");
  const st = hpmCheckStock(b);
  if (!st.ok) throw new Refused(`That file is not a stock copy Soul HE can put back: ${st.refuse[0]}`);
  if (!isp.configured) await isp.setupFlash();
  const head = await isp.readMemory(MEM.XPI0, 0, 0x1000);
  if (!sameBytes(head, b.subarray(0, 0x1000))) throw new Refused("That copy's flash set-up block is not the one on this chip: it is from another keyboard. Nothing was written.");
  // Models can share that block, so the program behind it is looked at too: a
  // whole one that is neither the copy's nor Soul's is another keyboard's. Of
  // a write that was cut off, the end is blank or still what was there before.
  const table = await isp.readMemory(MEM.XPI0, 0x1000, 0x1000), at = new Uint8Array(0x2000).fill(0xff);
  at.set(table, 0x1000);
  const { header: h, fw } = parseImage(at), end = 0x1000 + fw.offset + fw.size;
  if (h.tag === 0xbf && !table.every((x, i) => x === 0xff || x === b[0x1000 + i]) && fw.size > 0 && end <= FLASH_SIZE) {
    const now = await isp.readMemory(MEM.XPI0, 0x2000, end - 0x2000), tail = now.subarray(-256);
    if (!hasText(now, "Soul HPM") && !tail.every((x) => x === 0xff) && !sameBytes(tail, b.subarray(end - tail.length, end)))
      throw new Refused("This chip holds another firmware than the copy, so it is another keyboard, or the maker's update was put on after the copy was made. Nothing was written. Save the whole chip first: that copy fits it.");
  }
  return { flash: b, ok: true };
}

export async function hpmRestore(isp, copy, { onProgress } = {}) {
  return hpmRestoreStock(isp, copy, { onProgress });
}
