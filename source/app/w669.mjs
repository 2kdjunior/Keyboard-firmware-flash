// Witmod W669 boards (AULA WIN 60 / 68 HE standard, KP-TE153, Redragon K673 /
// K686 / K552-M, all 2E3C:C365): Soul AT32 through Witmod's own update mode
// (2E3C:2F00), with no case opening, and the stock firmware back the same way.
//
// What is known, and from where (public, read as facts; no code copied):
// levifrsn63/win68he-re ("Mirage 68", docs/NOTES.md, tools/iap.py,
// webui/src/flash.ts, 2026-11) disassembled the WIN 68 HE's bootloader
// V3.14.30, then used it on a real WIN 68 HE (SI2828HEARGB) to install its own
// firmware and to put AULA's stock 3.14.30 back:
//  - Update mode: unplug, hold the boot keys (S + G + C on the WIN 68 HE),
//    plug in. The bootloader reads the Hall sensors itself, so this works
//    whatever program is on the chip. It also stays there when the header
//    below is missing. USB 2E3C:2F00, one HID interface (usage page 1, usage
//    0), report ID 1, 63-byte reports.
//  - Writing: `01 0C 00 SH SL LL data` (seq = SH<<8 | SL, LL - 2 data bytes,
//    a multiple of 4, at most 56, every data byte XOR 0xFF). Seq 0 erases
//    0x08004000 to the end of flash except 0x08021800-0x08021FFF, and starts
//    the write address at 0x08000000: the stream covers the chip from its
//    first byte, and the bootloader skips every word below 0x08004000 and in
//    0x08021800-0x08021FFF. Each seq is the one before + 1. Reply `0C 00` ok,
//    `0C 02` wrong seq. Seq 0xFFFF ends it: the bootloader restarts.
//  - It starts the program only if 0x08010000 holds 0x5AA57733 and a pointer
//    to an info block with 0x5AA5FFFF at +0x50 (that block also holds its
//    boot keys). There is no signature and no read command.
//
// The rules this program keeps, whatever a file says:
//  - Stock file first: Soul is only written once a stock program for this
//    keyboard has been taken out of the maker's own updater (read as data,
//    never run), checked, and kept. The bootloader can't read the chip back,
//    so that file is the only way back to stock.
//  - Only packets of the one documented kind are sent (guardPacket); never a
//    byte for the bootloader (0x08000000-0x08003FFF) or for Witmod's identity
//    record (0x08021800-0x08021FFF): those bytes are always 0xFF in the stream.
//  - Soul is written with the stock file's own info block (boot keys, flags),
//    so the keyboard's own update-mode keys keep working.
//  - Nothing is sent to a normal-mode (2E3C:C365) keyboard running the stock
//    firmware: how AULA's updater switches it is not public, so the owner
//    uses the boot keys. Soul itself leaves with its LEAVE command (0xD7).
import { soulCrc } from "./casefree.mjs";

export const W669_VID = 0x2e3c;
export const PID_APP = 0xc365;
export const PID_UPDATE = 0x2f00;
export const REPORT_ID = 1;
export const CHUNK = 56;
export const SEQ_END = 0xffff;
export const TIMEOUT = { erase: 30000, packet: 2000 };

export const FLASH_BASE = 0x08000000;
export const APP_BASE = 0x08004000;
export const HEADER_ADDR = 0x08010000;
export const HEADER_OFF = HEADER_ADDR - APP_BASE;     // 0xC000
export const HEADER_MAGIC = 0x5aa57733;
export const INFO_MAGIC = 0x5aa5ffff;
export const KEEP_START = 0x08021800;
export const KEEP_END = 0x08022000;
export const FLASH_END = 0x08040000;
export const APP_MAX = FLASH_END - APP_BASE;          // 0x3C000
export const SOUL_INFO = 0x08010040;                  // fw/include/soul_vendor.h
export const SOUL_VENDOR_W669 = 0x69;
export const SOUL_PAGES = 0x08022000;                 // Soul's own pages start at or above this
const SECTOR = 0x800;
const SOUL_MAGIC = 0x4c554f53;                        // "SOUL"

// The Soul build (made by fw/, keyboard w669-at32; bundled by the lead).
// setup: the one that finds the keys (devices.mjs FIRMWARE_AT32)
export const FIRMWARE_W669 = { version: "1.22.0", file: "firmware/soul-at32/Soul-AT32-W669-v1.22.0.bin", setup: "firmware/soul-at32/Soul-AT32-W669-setup-v1.22.0.bin", sha256: "438760361dad4eb6513a289e14b0355192091a8d4c5a887f05dc3dde28c5a5db", setupSha256: "b04414ce1f71383e572784b9786fe1900314735207e35fce147e65e0707946d0", name: "Soul AT32 (W669)" };

// Stock files a public project checked on a real keyboard: "MODEL VERSION" -> length, sha256
// (levifrsn63/win68he-re webui/src/flash.ts: its stock restore of the WIN 68 HE)
export const KNOWN_STOCK = {
  "SI2828HEARGB V3.14.30": { length: 0x22ed4, sha256: "bd8b3ee099fb3c2b1601b4f6f93792a029998e3e7c942a9c09dd3b0321bf1d5a" },
};
// The WIN 68 HE's boot keys as its bootloader's mask ([ADC input] bit = select phase): S + G + C
export const WIN68_BOOT_KEYS = [0x00, 0x00, 0x08, 0x00, 0x10, 0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

// Models on 2E3C:C365 (product codes as the info block names them). install:
// "beta" = the boot keys and the board are confirmed by a public project
// (WIN 68 HE); "beta-keys" = same platform, the owner's own update-mode keys
// come from the maker's manual. Redragon files are not public: their
// updater's layout is not known, so the card takes them only if the same
// checks pass.
export const W669_MODELS = {
  SI2828HEARGB: { name: "AULA WIN 68 HE (standard)", install: "beta" },
  SI2828KZHEARGB: { name: "AULA WIN 68 HE (standard, KZ)", install: "beta-keys" },
  SI2825HEARGB: { name: "AULA WIN 60 HE (standard)", install: "beta-keys" },
  SI2825KZHEARGB: { name: "AULA WIN 60 HE (standard, KZ)", install: "beta-keys" },
  SI2851UKKZHEARGB: { name: "AULA KP-TE153", install: "beta-keys" },
  "7272BRHEXYXK673JCARGB": { name: "Redragon K673 HE", install: "beta-keys" },
};

const hex = (v, n = 4) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const u8 = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

export async function sha256hex(bytes) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

//--------------------------------------------------------------------+
// Programs for 0x08004000
//--------------------------------------------------------------------+

function parseId(raw) {
  let end = raw.indexOf(0);
  if (end < 0) end = raw.length;
  const id = String.fromCharCode(...raw.subarray(0, end)).replace(/[^\x20-\x7e]/g, "?");
  const parts = id.split(",");
  const off = parts[0] === "SOUL" ? 1 : 0;
  return { id, model: parts[4 + off] || "", version: parts[5 + off] || "" };
}

// Why `app` is not a W669 program ([] when it is): vectors, the bootloader's
// header and the info block (tools/w669_extract.py check_app, the same rules)
export function checkApp(app) {
  app = u8(app);
  const errs = [];
  if (app.length < HEADER_OFF + 8) return ["It is too short to reach the bootloader's header at 0x08010000."];
  if (app.length > APP_MAX) errs.push("It is longer than the chip.");
  const sp = le32(app, 0), reset = le32(app, 4);
  if (!(sp > 0x20000000 && sp <= 0x20018000 && sp % 4 === 0)) errs.push(`Its stack (0x${hex(sp, 8)}) is not in the chip's RAM.`);
  if (!((reset & 1) && reset >= APP_BASE && reset < APP_BASE + app.length)) errs.push(`Its first instruction (0x${hex(reset, 8)}) is not in the program.`);
  if (le32(app, HEADER_OFF) !== HEADER_MAGIC) { errs.push("The bootloader's header (0x5AA57733 at 0x08010000) is missing."); return errs; }
  const io = le32(app, HEADER_OFF + 4) - APP_BASE;
  if (io < 0 || io + 0x80 > app.length) { errs.push("The header points outside the program."); return errs; }
  if (le32(app, io + 0x50) !== INFO_MAGIC) errs.push("The info block's magic (0x5AA5FFFF) is missing.");
  const id = String.fromCharCode(...app.subarray(io, io + 0x50));
  if (!id.includes("W669") && !id.startsWith("SOUL")) errs.push("The info block is not a W669 one.");
  return errs;
}

export function infoOf(app) {
  app = u8(app);
  const io = le32(app, HEADER_OFF + 4) - APP_BASE;
  const d = parseId(app.subarray(io, io + 0x50));
  const flags = le32(app, io + 0x54);
  const boot = [...app.subarray(io + 0x70, io + 0x80)];
  return {
    ...d, infoAddr: io + APP_BASE, flags, threshold: le32(app, io + 0x58),
    muxBoard: !!(flags & 1), pb8Strap: !!(flags & (1 << 19)), bootMask: boot,
    bootKeys: boot.every((x, i) => x === WIN68_BOOT_KEYS[i]) ? "S + G + C" : null,
  };
}

// Length of the program at blob[start..] when no known length applies: the
// last byte before the first 2 KB run of 0x00 / 0xFF (Witmod's identity
// sector not counted), up to the end of that sector, erased bytes dropped
export function appEnd(blob, start) {
  const limit = Math.min(blob.length, start + APP_MAX);
  const k0 = start + KEEP_START - APP_BASE, k1 = start + KEEP_END - APP_BASE;
  let i = start + HEADER_OFF, last = i, run = 0;
  while (i < limit) {
    if (i >= k0 && i < k1) { i = k1; continue; }
    if (blob[i] === 0 || blob[i] === 0xff) { if (++run >= SECTOR) break; }
    else { run = 0; last = i; }
    i++;
  }
  let end = last + 1 - start;
  end = Math.min(Math.ceil(end / SECTOR) * SECTOR, limit - start);
  while (end > 0 && blob[start + end - 1] === 0xff) end--;
  return (end + 3) & ~3;
}

// Every W669 program inside a maker's updater .exe, checked; the updater is
// only read here. Returns [{ offset, length, sha256, known, ...infoOf }].
export async function findStock(exe) {
  exe = u8(exe);
  const out = [];
  for (let at = 0; at + 4 <= exe.length; at += 4) {
    if (exe[at] !== 0x33 || exe[at + 1] !== 0x77 || exe[at + 2] !== 0xa5 || exe[at + 3] !== 0x5a) continue;
    const start = at - HEADER_OFF;
    if (start < 0) continue;
    const head = exe.subarray(start, Math.min(exe.length, start + APP_MAX));
    if (checkApp(head).length) continue;
    const info = infoOf(head);
    let length = appEnd(exe, start), known = false;
    const k = KNOWN_STOCK[`${info.model} ${info.version}`];
    if (k && exe.length - start >= k.length && await sha256hex(exe.subarray(start, start + k.length)) === k.sha256) {
      length = k.length; known = true;
    }
    const app = exe.slice(start, start + length);
    out.push({ offset: start, length, sha256: await sha256hex(app), known, bytes: app, ...info });
  }
  // The search steps 4 bytes: an updater whose image is not 4-aligned in the
  // file is searched again byte by byte
  if (!out.length) for (let at = 0; at + 4 <= exe.length; at++) {
    if (at % 4 === 0) continue;
    if (exe[at] !== 0x33 || exe[at + 1] !== 0x77 || exe[at + 2] !== 0xa5 || exe[at + 3] !== 0x5a) continue;
    const start = at - HEADER_OFF;
    if (start < 0 || checkApp(exe.subarray(start, start + APP_MAX)).length) continue;
    const head = exe.subarray(start, start + APP_MAX), info = infoOf(head), length = appEnd(exe, start);
    const app = exe.slice(start, start + length);
    out.push({ offset: start, length, sha256: await sha256hex(app), known: false, bytes: app, ...info });
  }
  return out;
}

// The owner's file (the maker's updater .exe, or a bare program .bin) to a
// checked stock record, or { ok: false, errors }.
export async function stockFromFile(file) {
  file = u8(file);
  const errors = [];
  let found;
  if (file[0] === 0x4d && file[1] === 0x5a) found = await findStock(file);
  else {
    const e = checkApp(file);
    found = e.length ? [] : [{ offset: 0, length: file.length, sha256: await sha256hex(file), known: false, bytes: file.slice(), ...infoOf(file) }];
    if (e.length) errors.push(...e);
  }
  found = found.filter((f) => !f.id.startsWith("SOUL"));
  if (found.length === 0) return { ok: false, errors: errors.length ? errors : ["No W669 keyboard program was found in this file. Pick the maker's updater (.exe) for this keyboard."] };
  if (found.length > 1 && new Set(found.map((f) => f.sha256)).size > 1)
    return { ok: false, errors: [`This updater holds ${found.length} different programs (${found.map((f) => f.model).join(", ")}): Soul HE can't tell which one is this keyboard's.`] };
  const f = found[0];
  const model = W669_MODELS[f.model] || null;
  // Witmod's update mode cannot read the chip back, so the kept file is the
  // only way back. An unknown model code is refused rather than kept as a
  // generic "beta-keys" board (K686 / K552 / K617 codes are not known yet).
  if (!model) return { ok: false, errors: [`This program names model ${f.model || "(none)"}, which is not a W669 board this program knows. Nothing was kept.`] };
  return { ok: true, errors: [], ...f, modelName: model.name, install: model.install };
}

//--------------------------------------------------------------------+
// Soul W669 images
//--------------------------------------------------------------------+

function soulHeader(b) {
  for (let o = 0x100; o + 16 <= Math.min(0x400, b.length); o += 4) if (le32(b, o) === SOUL_MAGIC) return o;
  return -1;
}

// A Soul W669 build: vectors, header + Soul's info block, end before
// 0x08021800, its "SOUL" header and CRC. Returns { ok, errors, length }.
export function checkSoulImage(input) {
  const b = u8(input);
  const errors = checkApp(b);
  if (b.length >= HEADER_OFF + 8 && le32(b, HEADER_OFF + 4) !== SOUL_INFO) errors.push("It is not a Soul W669 build (its info block is not at 0x08010040).");
  if (APP_BASE + b.length > KEEP_START) errors.push("It runs into Witmod's identity record at 0x08021800.");
  for (let i = HEADER_OFF + 0xc0; i < Math.min(b.length, HEADER_OFF + SECTOR); i++) if (b[i]) { errors.push("Something else sits in the header sector (0x08010000)."); break; }
  const h = soulHeader(b);
  let length = 0;
  if (h < 0) errors.push("It has no Soul image header.");
  else {
    length = le32(b, h + 4);
    if (le32(b, h + 12) !== SOUL_VENDOR_W669) errors.push("It is a Soul build for another maker's updater.");
    if (length % 4 || length > b.length || length < HEADER_OFF + SECTOR) errors.push("Its Soul header gives a wrong length: it is damaged.");
    else {
      const w = new Uint32Array(length / 4);
      for (let i = 0; i < w.length; i++) w[i] = le32(b, i * 4);
      if (soulCrc(w, h / 4 + 1, h / 4 + 2) !== le32(b, h + 8)) errors.push("It is damaged (its check number is wrong).");
    }
  }
  return { ok: errors.length === 0, errors, length };
}

// The Soul build with this keyboard's own info block (the stock file's
// magic, flags, threshold, sensor mask and boot keys; id "SOUL,<stock id>"),
// its CRC worked out again. Same as tools/w669_extract.py personalize.
export function personalize(soul, stockApp) {
  const s = u8(stockApp);
  const se = checkApp(s);
  if (se.length) throw new Error("The stock file is not a W669 program: " + se.join(" "));
  const b = u8(soul).slice();
  if (le32(b, HEADER_OFF) !== HEADER_MAGIC || le32(b, HEADER_OFF + 4) !== SOUL_INFO) throw new Error("That is not a Soul W669 build.");
  const so = SOUL_INFO - APP_BASE, io = le32(s, HEADER_OFF + 4) - APP_BASE;
  let n = s.subarray(io, io + 0x50).indexOf(0);
  if (n < 0) n = 0x50;
  const id = new Uint8Array(0x50);
  const text = [..."SOUL,"].map((c) => c.charCodeAt(0)).concat([...s.subarray(io, io + n)]).slice(0, 0x4f);
  id.set(text);
  b.set(id, so);
  b.set(s.subarray(io + 0x50, io + 0x80), so + 0x50);
  const h = soulHeader(b);
  if (h < 0) throw new Error("That Soul build has no image header.");
  const length = le32(b, h + 4);
  const w = new Uint32Array(length / 4);
  for (let i = 0; i < w.length; i++) w[i] = le32(b, i * 4);
  put32(b, h + 8, soulCrc(w, h / 4 + 1, h / 4 + 2));
  return b;
}

//--------------------------------------------------------------------+
// The stream and its packets
//--------------------------------------------------------------------+

// What the bootloader is sent, from 0x08000000: 0xFF up to 0x08004000, the
// program, and (optional) Soul's own pages above 0x08022000 (a saved wiring
// block, so the key finder need not run again). 0xFF in Witmod's sector.
export function buildStream(image, { pages = [] } = {}) {
  image = u8(image);
  if (image.length > APP_MAX) throw new Error("The image is longer than the chip.");
  let end = APP_BASE + image.length;
  for (const p of pages) {
    if (p.addr < SOUL_PAGES || p.addr % 4 || p.addr + p.bytes.length > FLASH_END) throw new Error(`A page at 0x${hex(p.addr, 8)} is outside Soul's own area (0x08022000 up).`);
    end = Math.max(end, p.addr + p.bytes.length);
  }
  const s = new Uint8Array(Math.ceil((end - FLASH_BASE) / 4) * 4).fill(0xff);
  s.set(image, APP_BASE - FLASH_BASE);
  for (const p of pages) s.set(u8(p.bytes), p.addr - FLASH_BASE);
  s.fill(0xff, 0, APP_BASE - FLASH_BASE);
  if (s.length > KEEP_START - FLASH_BASE) s.fill(0xff, KEEP_START - FLASH_BASE, Math.min(s.length, KEEP_END - FLASH_BASE));
  return s;
}

// A 64-byte packet: report ID 1 first (WebHID sends it apart: see hidIo)
export function dataPacket(stream, seq) {
  const p = new Uint8Array(64);
  const d = stream.subarray(seq * CHUNK, Math.min(stream.length, (seq + 1) * CHUNK));
  p.set([REPORT_ID, 0x0c, 0, seq >> 8, seq & 255, d.length + 2]);
  for (let i = 0; i < d.length; i++) p[6 + i] = d[i] ^ 0xff;
  return p;
}
export function endPacket() {
  const p = new Uint8Array(64);
  p.set([REPORT_ID, 0x0c, 0, 0xff, 0xff, 2]);
  return p;
}

// Throws unless `p` is the documented write packet `want` (seq) and leaves
// the bootloader and Witmod's identity record alone
export function guardPacket(p, want) {
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is written.`); };
  if (!(p instanceof Uint8Array) || p.length !== 64) no("not a 64-byte report");
  if (p[0] !== REPORT_ID || p[1] !== 0x0c || p[2] !== 0) no(`a command other than the one write packet (${[...p.subarray(0, 3)].map((x) => hex(x, 2)).join(" ")})`);
  const seq = (p[3] << 8) | p[4], n = p[5] - 2;
  const tailZero = (from) => { for (let i = from; i < 64; i++) if (p[i]) return false; return true; };
  if (seq === SEQ_END) { if (p[5] !== 2 || !tailZero(6)) no("an end packet with data"); return; }
  if (seq !== want) no(`packet ${seq} where ${want} was due`);
  if (n < 4 || n > CHUNK || n % 4) no(`a ${n}-byte write (4 to 56, whole words)`);
  if (!tailZero(6 + n)) no("a write with bytes past its length");
  for (let i = 0; i < n; i++) {
    const a = FLASH_BASE + seq * CHUNK + i;
    if (a >= FLASH_END) no("a write past the end of the chip");
    const v = p[6 + i] ^ 0xff;
    if (a < APP_BASE && v !== 0xff) no(`a byte for the bootloader (0x${hex(a, 8)})`);
    if (a >= KEEP_START && a < KEEP_END && v !== 0xff) no(`a byte for Witmod's identity record (0x${hex(a, 8)})`);
  }
}

// Every packet of a write, in order, each guarded
export function plan(stream) {
  const n = Math.ceil(stream.length / CHUNK);
  if (n >= SEQ_END) throw new Error("Too many packets.");
  const out = [];
  for (let s = 0; s < n; s++) { const p = dataPacket(stream, s); guardPacket(p, s); out.push(p); }
  const e = endPacket(); guardPacket(e, -1); out.push(e);
  return out;
}

// What the bootloader would leave on a chip (`flash`, 256 KB from
// 0x08000000) after these packets: the writer side of tests/w669_check.mjs
// and of the pretend keyboard (fake_w669.mjs)
export function applyPackets(flash, packets) {
  let addr = null, last = null;
  for (const p of packets) {
    const seq = (p[3] << 8) | p[4], n = p[5] - 2;
    if (seq === SEQ_END) return "end";
    if (seq === 0) {
      for (let a = APP_BASE; a < FLASH_BASE + flash.length; a++) if (a < KEEP_START || a >= KEEP_END) flash[a - FLASH_BASE] = 0xff;
      addr = FLASH_BASE;
    } else if (last === null || seq !== last + 1) return "bad-seq";
    for (let i = 0; i < n; i += 4) {
      if (addr >= APP_BASE && addr < FLASH_BASE + flash.length && (addr < KEEP_START || addr >= KEEP_END))
        for (let j = 0; j < 4; j++) flash[addr - FLASH_BASE + j] = p[6 + i + j] ^ 0xff;
      addr += 4;
    }
    last = seq;
  }
  return "open";
}

// The bootloader's start decision on a chip image
export function bootDecision(flash, keysHeld = false) {
  const at = (a) => le32(flash, a - FLASH_BASE);
  if (at(HEADER_ADDR) !== HEADER_MAGIC) return "update";
  const info = at(HEADER_ADDR + 4);
  if (info < APP_BASE || info + 0x80 > FLASH_BASE + flash.length || at(info + 0x50) !== INFO_MAGIC) return "update";
  return keysHeld ? "update" : "app";
}

//--------------------------------------------------------------------+
// An install, with the stock-file-first rule
//--------------------------------------------------------------------+

// What goes to the keyboard. kind "soul": `soul` (the bundled build) and
// `stock` (a record from stockFromFile, kept by the owner) are both needed;
// the Soul image gets the stock info block. kind "stock": `stock` only.
// Returns { ok, errors, image, stream, packets, model }.
export function planInstall({ kind, soul = null, stock = null, pages = [] }) {
  const errors = [];
  if (!stock || !stock.ok || !stock.bytes) {
    errors.push(kind === "soul"
      ? "Stock file first: give Soul HE the maker's updater (.exe) for this keyboard before anything is written. Witmod's update mode can't read the keyboard back, so that file is the only way back to the stock firmware."
      : "No checked stock file.");
    return { ok: false, errors };
  }
  const se = checkApp(stock.bytes);
  if (se.length) return { ok: false, errors: se };
  let image;
  if (kind === "soul") {
    const c = checkSoulImage(soul);
    if (!c.ok) return { ok: false, errors: c.errors };
    image = personalize(soul, stock.bytes);
    const c2 = checkSoulImage(image);
    if (!c2.ok) return { ok: false, errors: c2.errors };
  } else if (kind === "stock") {
    image = stock.bytes;
    pages = [];
  } else return { ok: false, errors: [`Unknown install kind ${kind}.`] };
  const stream = buildStream(image, { pages });
  return { ok: true, errors: [], image, stream, packets: plan(stream), model: infoOf(image).model };
}

// Write a plan. io: { request(packet, ms) -> reply bytes (no report ID),
// send(packet) }. progress(frac, text). Throws with a plain message.
export async function flashW669(io, p, { progress = () => {} } = {}) {
  if (!p?.ok) throw new Error("The file did not pass its checks. Nothing was written.");
  const data = p.packets.slice(0, -1);
  progress(0, "Erasing the program area (from 0x08004000)");
  for (let i = 0; i < data.length; i++) {
    guardPacket(data[i], i);
    const r = await io.request(data[i], i === 0 ? TIMEOUT.erase : TIMEOUT.packet);
    if (!r || r[0] !== 0x0c || r[1] !== 0) {
      const why = r && r[0] === 0x0c && r[1] === 2 ? "it lost count of the packets" : `it answered ${r ? [...r.subarray(0, 3)].map((x) => hex(x, 2)).join(" ") : "nothing"}`;
      throw new Error(`Witmod's update mode refused packet ${i} (${why}). ${i === 0 ? "Nothing was written." : "The keyboard stays in update mode: write it again from the start."}`);
    }
    if (i % 64 === 0 || i === data.length - 1) progress((i + 1) / data.length, `Writing ${Math.round((i + 1) / data.length * 100)}%`);
  }
  progress(1, "Finishing");
  await io.send(p.packets[p.packets.length - 1]);   // the keyboard restarts
}

//--------------------------------------------------------------------+
// WebHID
//--------------------------------------------------------------------+

// "update" (2E3C:2F00 with its write interface), "normal" (2E3C:C365), or null
export function w669Kind(d) {
  if (!d || d.vendorId !== W669_VID) return null;
  if (d.productId === PID_UPDATE)
    return (d.collections || []).some((c) => c.usagePage === 1 && c.usage === 0 && (c.outputReports || [{ reportId: 1 }]).some((r) => r.reportId === REPORT_ID)) ? "update" : "update-other";
  if (d.productId === PID_APP) return "normal";
  return null;
}

export function hidIo(device) {
  let chain = Promise.resolve();
  const guard = (p) => {
    const seq = (p[3] << 8) | p[4];
    guardPacket(p, seq === SEQ_END ? -1 : seq);
  };
  const raw = (p) => { guard(p); return device.sendReport(REPORT_ID, p.subarray(1)); };
  const request = (p, ms) => {
    const run = () => new Promise((resolve, reject) => {
      try { guard(p); } catch (e) { reject(e); return; }
      const on = (ev) => {
        if (ev.reportId !== REPORT_ID) return;
        clearTimeout(t); device.removeEventListener("inputreport", on);
        resolve(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice());
      };
      const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("Witmod's update mode stopped answering. It stays in update mode: unplug it, hold the boot keys, plug it back in and write again.")); }, ms);
      device.addEventListener("inputreport", on);
      device.sendReport(REPORT_ID, p.subarray(1)).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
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
  return { request, send };
}

// What Soul HE keeps about this keyboard before anything is written
export function stockRecord(stock, when = new Date()) {
  return {
    what: "Witmod W669 keyboard: stock firmware taken from the maker's updater by Soul HE, before anything was written",
    when: when.toISOString(), model: stock.model, modelName: stock.modelName, version: stock.version, id: stock.id,
    length: stock.length, sha256: stock.sha256, knownFile: stock.known, bootKeys: stock.bootKeys || "see the maker's manual",
    flashMap: { bootloader: "0x08000000-0x08003FFF (never written)", program: "0x08004000", header: "0x08010000", identity: "0x08021800-0x08021FFF (never written)" },
    notReadable: "Witmod's update mode has no read command: this file is the only way back to the stock firmware.",
  };
}
