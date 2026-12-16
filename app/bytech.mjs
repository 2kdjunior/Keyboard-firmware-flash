// Bytech "BY" boards (AULA HERO HE 372E:103E, FURYCUBE M68HE v2, RK68 HE,
// IPI / GravaStar K98 Pro; BY bootloader 314B:03EC "APM32 HID"): reading an
// owner's own stock update file and putting a Soul BY build in its frame.
// The same checks as tools/bytech_image.py; docs/BYTECH.md has the layout.
//
// This file sends nothing to a keyboard. The update itself stays with the
// maker's own updater (BY_UpgradeTool), which the owner runs with the wrapped
// file. And every Soul BY build so far is research-only (its SOULBY01 block
// has the "may be offered" flag clear), so wrapImage() refuses all of them:
// there is no override here. The app's device rows stay "research".
//
// Layout of a BY update file (file offset 0 = 0x08008000):
//   0x0000  "KB" + UUID (6 bytes, starts 0x11 or 0x12) + VID LE + PID LE
//   0x3FF8  the 8-byte "KB" + UUID tag again; 0x4000 again (identity block)
//   0x8000  the app's vector table (0x08010000)
//   ~0x27FF1 the trailer: the tag once more. The BY bootloader does not start
//           an app whose trailer is wrong.
//   Nothing reaches 0x08040000 (sector 6, Soul's settings).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

export const FILE_BASE = 0x08008000;
export const APP_OFF = 0x8000;
export const TAG_OFFS = [0x0000, 0x3ff8, 0x4000];
export const TAG_LEN = 8;
export const WINDOW_END = 0x08040000 - FILE_BASE;
export const TRAILER_MIN = 0x20000;
export const TRAILER_MARGIN = 0x10;
export const MIN_SIZE = 0x20000;
export const MAX_SIZE = WINDOW_END;
export const SOUL_MAGIC = 0x4c554f53; // "SOUL"
export const SOUL_VENDOR_BYTECH = 4;
export const BY_MAGIC = "SOULBY01";
export const FLAG = { OFFER: 1, BOARD: 2, HS_PHY: 4 };
export const BY_BOOTLOADER = { vendorId: 0x314b, productId: 0x03ec };

const hex = (v, n = 8) => "0x" + (v >>> 0).toString(16).padStart(n, "0");
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const same = (b, o, tag) => tag.every((v, i) => b[o + i] === v);

class BadImage extends Error {}

export function tagHits(b, tag, lo, hi) {
  const out = [];
  for (let i = lo; i <= Math.min(hi, b.length) - tag.length; i++) {
    if (b[i] === tag[0] && same(b, i, tag)) out.push(i);
  }
  return out;
}

function vectors(b, o, where, hi) {
  if (b.length < o + 8) throw new BadImage(`${where}: no vector table`);
  const sp = u32(b, o), reset = u32(b, o + 4);
  if (!(sp > 0x20000000 && sp <= 0x20020000 && sp % 4 === 0)) throw new BadImage(`${where}: stack pointer ${hex(sp)} is not in RAM`);
  if (!(reset & 1 && reset > 0x08010000 && reset < hi)) throw new BadImage(`${where}: reset vector ${hex(reset)} is not Thumb code in the app`);
  return { sp, reset };
}

// CRC-32 as the firmware computes it (soul_image_crc_sw): 32-bit words, poly
// 0x04C11DB7, init 0xFFFFFFFF, no reflection; words `skip` counted as 0
export function soulCrc(b, skip) {
  let crc = 0xffffffff;
  for (let i = 0; i < b.length / 4; i++) {
    crc = (crc ^ (skip.includes(i) ? 0 : u32(b, i * 4))) >>> 0;
    for (let k = 0; k < 32; k++) crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
  }
  return crc;
}

// A BY update file: { uuid, vid, pid, tag, size, trailer, trailerAddr }, or throws
export function parseStock(b) {
  b = Uint8Array.from(b);
  if (b.length < MIN_SIZE || b.length > MAX_SIZE) throw new BadImage(`stock file is ${b.length} bytes; a BY file is ${hex(MIN_SIZE, 1)}-${hex(MAX_SIZE, 1)}`);
  if (b[0] !== 0x4b || b[1] !== 0x42) throw new BadImage('stock file does not start with "KB" (the BY header)');
  if (b[2] !== 0x11 && b[2] !== 0x12) throw new BadImage(`UUID starts ${hex(b[2], 2)}; BY UUIDs start 0x11 or 0x12`);
  const tag = Array.from(b.subarray(0, TAG_LEN));
  for (const o of TAG_OFFS.slice(1)) if (!same(b, o, tag)) throw new BadImage(`the KB + UUID tag is not repeated at file ${hex(o, 4)}`);
  vectors(b, APP_OFF, "stock app", FILE_BASE + b.length);
  const hits = tagHits(b, tag, APP_OFF, b.length);
  if (hits.length !== 1) throw new BadImage(`the trailer tag appears ${hits.length} times after the app start (need exactly 1)`);
  const trailer = hits[0];
  if (trailer < TRAILER_MIN || trailer > WINDOW_END - TAG_LEN) throw new BadImage(`trailer at ${hex(FILE_BASE + trailer)} is outside ${hex(FILE_BASE + TRAILER_MIN)}-${hex(0x08040000 - TAG_LEN)}`);
  const uuid = tag.slice(2).map((v) => v.toString(16).padStart(2, "0")).join("");
  return { uuid, vid: u16(b, 8), pid: u16(b, 10), tag, size: b.length, trailer, trailerAddr: FILE_BASE + trailer };
}

// A Soul BY raw.bin (linked at 0x08010000): { size, crc, flags, offer, board, hsPhy }, or throws
export function parseSoul(b) {
  b = Uint8Array.from(b);
  if (b.length < 0x400 || b.length % 4) throw new BadImage(`Soul image is ${b.length} bytes (not a whole Soul build)`);
  vectors(b, 0, "Soul image", 0x08010000 + b.length);
  let at = -1;
  for (let o = 0x40; o < 0x400; o += 4) if (u32(b, o) === SOUL_MAGIC && u32(b, o + 12) === SOUL_VENDOR_BYTECH) { at = o; break; }
  if (at < 0) throw new BadImage("no Soul image block for Bytech (vendor 4): not a soul-bytech build");
  if (u32(b, at + 4) !== b.length) throw new BadImage(`image block says ${u32(b, at + 4)} bytes, the file has ${b.length}`);
  const crc = u32(b, at + 8);
  if (soulCrc(b, [at / 4 + 1, at / 4 + 2]) !== crc) throw new BadImage("Soul image CRC does not match (damaged file)");
  const info = at + 16;
  if (String.fromCharCode(...b.subarray(info, info + 8)) !== BY_MAGIC) throw new BadImage("no SOULBY01 block after the image block");
  const flags = u32(b, info + 8);
  if (u32(b, info + 12) !== 0x08040000) throw new BadImage(`SOULBY01 window end ${hex(u32(b, info + 12))} is not 0x08040000`);
  return { size: b.length, crc, flags, offer: !!(flags & FLAG.OFFER), board: !!(flags & FLAG.BOARD), hsPhy: !!(flags & FLAG.HS_PHY) };
}

// Soul in the stock file's frame: { bytes, manifest }, or throws. Refuses every
// research-only build (no override in the app).
export function wrapImage(stockBytes, soulBytes) {
  const stock = Uint8Array.from(stockBytes), soul = Uint8Array.from(soulBytes);
  const st = parseStock(stock), so = parseSoul(soul);
  if (!so.offer) throw new BadImage("this Soul build is research-only: it is not offered to owners (see docs/BYTECH.md)");
  if (!so.board) throw new BadImage("this Soul build has no pin map for any board");
  const end = APP_OFF + soul.length;
  if (end > st.trailer - TRAILER_MARGIN) throw new BadImage(`Soul ends at ${hex(FILE_BASE + end)}, too close to the trailer at ${hex(st.trailerAddr)}`);
  const out = new Uint8Array(stock.length);
  out.set(stock.subarray(0, APP_OFF));
  out.set(soul, APP_OFF);
  out.fill(0xff, end, st.trailer);
  out.set(stock.subarray(st.trailer), st.trailer);
  const again = parseStock(out), hits = tagHits(out, st.tag, (end + 3) & ~3, WINDOW_END);
  if (again.trailer !== st.trailer || hits.length !== 1 || hits[0] !== st.trailer) throw new BadImage("wrapped file did not come out as planned");
  return {
    bytes: out,
    manifest: { uuid: st.uuid, vid: st.vid, pid: st.pid, trailer: hex(st.trailerAddr), soulSize: so.size, soulCrc: hex(so.crc), board: so.board, hsPhy: so.hsPhy, outSize: out.length },
  };
}

// { ok, errors, ... } form for the UI, like the other vendor modules
export function checkStock(b) {
  try { return { ok: true, errors: [], ...parseStock(b) }; } catch (e) { if (e instanceof BadImage) return { ok: false, errors: [e.message] }; throw e; }
}
export function checkSoul(b) {
  try { return { ok: true, errors: [], ...parseSoul(b) }; } catch (e) { if (e instanceof BadImage) return { ok: false, errors: [e.message] }; throw e; }
}
