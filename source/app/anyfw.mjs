// One Soul image per chip, for any start address (docs/ANY-CHIP.md).
//
// build.py makes app/firmware/any/<chip>.bin + .json: the image linked at one
// address, and the list of words that hold an address. Moving it means adding
// the distance to those words; build.py proved for several addresses that the
// result is the file a real link gives, byte for byte. Here the same is done
// in the program, then the image is told how THIS maker's firmware goes back
// to its updater (bootentry.mjs), and its check (length + CRC) is worked out.
//
//   listChips()                         what there is
//   await soulFor({chip, appOrigin, flashKB, ramKB, stock, ...})
//     -> {ok, why, bytes, base, app, entry, back, pages, small, notes}
//   findBootEntry(stock, base, chip)    from bootentry.mjs
//
// Nothing here writes to a keyboard.

import { findBootEntry, kindCode, KINDS } from "./bootentry.mjs";
export { findBootEntry };

const hex = (v) => "0x" + (v >>> 0).toString(16).padStart(8, "0");
const DIR = "firmware/any/";

// What the program knows about each image besides its .json. `starts`: "any",
// or the addresses there is a file for (RISC-V: addresses are built into the
// instructions, so there is one file per start address).
export const CHIPS = {
  at32f405: { name: "Artery AT32F402 / AT32F405", file: "at32f405", small: true, starts: "any", rom: 0x1fffa400 },
  stm32f405: { name: "STM32F405 / F407, Geehy APM32F405 / F407", file: "stm32f405", small: true, starts: "any", rom: 0x1fff0000 },
  stm32f401: { name: "STM32F401 / F411", file: "stm32f401", small: true, starts: "any", rom: 0x1fff0000 },
  gd32f303: { name: "GigaDevice GD32F303", file: "gd32f303", small: true, starts: "any", rom: 0 },
  n32g43x: { name: "Nations N32G432 / N32G435", file: "n32g43x", small: true, starts: "any", rom: 0 },
  // One file per start address (build.py ANY_FIXED -> firmware/any/fixed.json).
  // via: what installs it; the program's own box for that chip knows the rest
  n32h48x: { name: "Nations N32H487 / N32H488", starts: [0x08008000], via: "Nations box", note: "Tied to the bootloader of these boards: only at 0x08008000." },
  m480: { name: "Nuvoton M480 / M484", starts: [0x00000000], via: "Open the case once box", note: "Starts at 0; the maker's updater sits in a memory of its own." },
  ch32v30x: { name: "WCH CH32V303 / V305 / V307", starts: [0x08000000, 0x08004000, 0x08005000], via: "Open the case once box" },
  hpm5300: { name: "HPMicro HPM5300", starts: [0x80003000, 0x80021000], via: "Open the case once box, SparkLink box" },
  ch584: { name: "WCH CH584 (RongYuan RY6602)", starts: [0x5000], via: "RongYuan box" },
  ch585: { name: "WCH CH585 (RongYuan RY6609)", starts: [0x5000], via: "RongYuan box" },
};

// Chip names other parts of the program use -> the image
const ALIAS = [
  [/^at32f40[25]/, "at32f405"],
  [/^(stm32f4[01][57]|apm32f4[01][57])/, "stm32f405"],
  [/^gd32f303/, "gd32f303"],
  [/^n32g43/, "n32g43x"],
  [/^n32h4[78]/, "n32h48x"],
  [/^(m48[0-7]|numicrom48)/, "m480"],
  [/^ch32v30[357]/, "ch32v30x"],
  [/^hpm53/, "hpm5300"],
  [/^(ch584|ry6602)/, "ch584"],
  [/^(ch585|ry6609)/, "ch585"],
  [/^(stm32f4(01|11)|apm32f4(01|11))/, "stm32f401"],
];

export function chipId(chip) {
  const c = String(chip || "").toLowerCase().replace(/[\s_-]/g, "");
  if (CHIPS[c]) return c;
  return ALIAS.find(([re]) => re.test(c))?.[1] || null;
}

const cache = new Map();
let reader = null;
// Tests and other hosts: how a file under app/ is read (path) -> Uint8Array
export const setReader = (fn) => { reader = fn; cache.clear(); };

async function sha256hex(bytes) {
  if (globalThis.crypto?.subtle) {
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

async function read(path) {
  if (reader) return reader(path);
  if (typeof process !== "undefined" && process.versions?.node && !globalThis.document) {
    const fs = await import("node:fs/promises");
    return new Uint8Array(await fs.readFile(new URL(path, import.meta.url)));
  }
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

// small: the short one (fw/include/soul_small.h says what it leaves out)
export async function loadImage(id, { small = false } = {}) {
  const key = small ? `${id}-small` : id;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const file = CHIPS[id].file + (small ? "-small" : "");
      const info = JSON.parse(new TextDecoder().decode(await read(`${DIR}${file}.json`)));
      const bytes = await read(`${DIR}${file}.bin`);
      if (bytes.length !== info.size) throw new Error(`${key}: the bundled image is damaged (size)`);
      if (!info.sha256 || (await sha256hex(bytes)) !== info.sha256) throw new Error(`${key}: the bundled image is damaged (SHA-256)`);
      return { info, bytes };
    })().catch((e) => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}
export const LEFT_OUT = "lights, the gamepad, macros, Dynamic Keystroke, Tap Dance, Quick Stop, Multi-tap and Lowest point mode";

async function fixedList(id) {
  if (!cache.has("fixed")) cache.set("fixed", read(`${DIR}fixed.json`).then((b) => JSON.parse(new TextDecoder().decode(b))).catch((e) => { cache.delete("fixed"); throw e; }));
  return Object.entries(await cache.get("fixed")).filter(([, f]) => f.chip === id)
    .map(([kb, f]) => ({ ...f, kb, app: Number(f.app), base: Number(f.base) }));
}

// starts: "any", or the start addresses there are files for
export const listChips = () => Object.entries(CHIPS).map(([chip, c]) => ({ chip, name: c.name, starts: c.starts, rom: c.rom || 0, note: c.note || "", via: c.via || "" }));

// --- Moving -------------------------------------------------------------

export function unpackRelocs(b64) {
  const bin = atob(b64), out = [];
  let at = -4, gap = 0, sh = 0;
  for (let i = 0; i < bin.length; i++) {
    const x = bin.charCodeAt(i);
    gap |= (x & 0x7f) << sh;
    if (x & 0x80) { sh += 7; continue; }
    at += (gap + 1) * 4;
    out.push(at);
    gap = sh = 0;
  }
  return out;
}

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function moveImage(bytes, info, app, pages) {
  const out = bytes.slice(), v = view(out);
  const by = { app: (app - Number(info.app)) | 0, pages: info.layout === "pages" ? (pages - Number(info.pages)) | 0 : 0 };
  for (const k of ["app", "pages"]) {
    if (!by[k]) continue;
    for (const o of [...unpackRelocs(info.relocs[k]), ...(info.odd?.[k] || [])]) v.setUint32(o, (v.getUint32(o, true) + by[k]) >>> 0, true);
  }
  return out;
}

const T = new Uint32Array(256).map((_, i) => {
  let c = i << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
// The CRC the firmware checks at every start: 32-bit words, top bit first
export function crcWords(bytes) {
  const v = view(bytes);
  let c = 0xffffffff;
  for (let o = 0; o + 4 <= bytes.length; o += 4) {
    c = (c ^ v.getUint32(o, true)) >>> 0;
    for (let k = 0; k < 4; k++) c = ((c << 8) ^ T[c >>> 24]) >>> 0;
  }
  return c >>> 0;
}

// The settings block (fw/include/soul_any.h soul_any_cfg_t), then the check
export function finishImage(bytes, info, { pages, pagesEnd, ways = [], hseHz = 0, usbPort = 0 }) {
  const v = view(bytes), c = info.cfg_at, h = info.image_at;
  if (v.getUint32(c, true) !== 0x4c554f53 || v.getUint32(c + 4, true) !== 0x31594e41) throw new Error("the settings block is missing from the image");
  v.setUint32(c + 20, pages, true);
  v.setUint32(c + 24, pagesEnd ?? pages + info.pages_size, true);
  v.setUint32(c + 28, hseHz, true);
  v.setUint32(c + 32, usbPort, true);
  for (let i = 0; i < 3; i++) {
    const w = ways[i];
    v.setUint32(c + 40 + i * 12, w ? kindCode(w) : 0, true);
    v.setUint32(c + 44 + i * 12, w ? w.addr >>> 0 : 0, true);
    v.setUint32(c + 48 + i * 12, w ? (w.value ?? 0) >>> 0 : 0, true);
  }
  v.setUint32(h + 4, 0, true);
  v.setUint32(h + 8, 0, true);
  const crc = crcWords(bytes);
  v.setUint32(h + 4, bytes.length, true);
  v.setUint32(h + 8, crc, true);
  return bytes;
}

// --- Where Soul's own pages go -------------------------------------------

// Flash addresses past the stock program that the stock program names: its
// settings and key calibration. Soul stays off them when there is room, so
// they are still there when stock goes back on.
export function stockData(stock, base, flashEnd) {
  const from = base + stock.length, out = new Set(), v = view(stock);
  for (let o = 0; o + 4 <= stock.length; o += 4) {
    const w = v.getUint32(o, true);
    if (w >= from && w < flashEnd) out.add(w);
  }
  return [...out].sort((a, b) => a - b);
}

/** KB of flash to count on when nobody read the chip's own size. The AT32F402
 * / F405 is sold with 128 or 256 KB: 256 only when the stock firmware proves
 * it (it is that long, or its code uses pages up there). Too little only means
 * the small Soul; too much would put Soul's settings where nothing is. */
export function flashSize(id, info, stock, base) {
  const flash = Number(info.flash_base);
  if (id !== "at32f405") return info.min_flash_kb;
  const half = flash + 0x20000, end = flash + 0x40000;
  if (!stock) return 128;
  if (base + stock.length > half) return 256;
  // whole pages above 128 KB that an instruction loads: its settings, its calibration
  const v = view(stock), pages = new Set();
  for (let o = 0; o + 2 <= stock.length - (stock.length & 1); o += 2) {
    const op = v.getUint16(o, true);
    if (op >> 11 !== 9) continue;                                   // LDR Rt, [PC, #n]
    const at = (((base + o + 4) & ~3) >>> 0) + (op & 255) * 4 - base;
    if (at + 4 > stock.length) continue;
    const w = v.getUint32(at, true);
    if (w >= half && w < end && !(w & 1023)) pages.add(w);
  }
  return pages.size >= 1 ? 256 : 128;
}

// Start of the page or sector that holds `a`
export function firstPage(info, a) {
  if (info.layout === "pages") return a - (a % info.page);
  let s = Number(info.flash_base);
  for (const kb of info.sectors) { if (a < s + kb * 1024) break; s += kb * 1024; }
  return s;
}

const hits = (a, b, ranges) => ranges.some(([x, y]) => a < y && b > x);

export function placePages(info, appEnd, flashEnd, keep = [], soft = []) {
  const flash = Number(info.flash_base);
  if (info.layout === "pages") {
    const pg = info.page, need = info.pages_size;
    const softR = soft.map((a) => [a - (a % pg), a - (a % pg) + pg]);
    for (const ranges of [[...keep, ...softR], keep]) {
      for (let s = Math.ceil(appEnd / pg) * pg; s + need <= flashEnd; s += pg)
        if (!hits(s, s + need, ranges)) return { start: s, end: s + need, soft: ranges === keep && softR.length > 0 };
    }
    return null;
  }
  // Big sectors (STM32F4 class): whole ones after the program, one for each of
  // info.needs_kb (the settings, then the wiring blocks), next to each other
  const secs = [];
  for (let a = flash, i = 0; a < flashEnd && i < info.sectors.length; i++) { secs.push([a, a + info.sectors[i] * 1024]); a += info.sectors[i] * 1024; }
  const softR = soft.map((a) => [a, a + 4]), n = info.needs_kb.length;
  for (const ranges of [[...keep, ...softR], keep]) {
    for (let i = 0; i + n <= secs.length; i++) {
      const run = secs.slice(i, i + n);
      if (run[0][0] < appEnd || run[n - 1][1] > flashEnd) continue;
      if (run.some(([a, e], k) => e - a < info.needs_kb[k] * 1024)) continue;
      if (!hits(run[0][0], run[n - 1][1], ranges)) return { start: run[0][0], end: run[n - 1][1], soft: ranges === keep && softR.length > 0 };
    }
  }
  return null;
}

// --- What the maker puts around its program --------------------------------

const crc32z = (() => {
  const t = new Uint32Array(256).map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
  return (b, a, e) => { let c = 0xffffffff; for (let i = a; i < e; i++) c = (c >>> 8) ^ t[(c ^ b[i]) & 255]; return ~c >>> 0; };
})();
const crc16 = (init) => (b, a, e) => { let c = init; for (let i = a; i < e; i++) { c ^= b[i] << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; };
const crc16m = (b, a, e) => { let c = 0xffff; for (let i = a; i < e; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; } return c; };
const sum = (b, a, e) => { let c = 0; for (let i = a; i < e; i++) c = (c + b[i]) >>> 0; return c; };
const ALGS = {
  "CRC-32": [4, crc32z],
  "CRC-32 (words)": [4, (b, a, e) => ((e - a) & 3 ? null : crcWords(b.subarray(a, e)))],
  sum: [4, sum], "sum (negative)": [4, (b, a, e) => -sum(b, a, e) >>> 0], "sum (from 0x55555555)": [4, (b, a, e) => (0x55555555 - sum(b, a, e)) >>> 0],
  "CRC-16 (CCITT)": [2, crc16(0xffff)], "CRC-16 (XMODEM)": [2, crc16(0)], "CRC-16 (MODBUS)": [2, crc16m],
};
const get = (v, o, w, le) => (w === 4 ? v.getUint32(o, le) : v.getUint16(o, le));
const put = (v, o, w, le, x) => (w === 4 ? v.setUint32(o, x >>> 0, le) : v.setUint16(o, x, le));

/** Stock's header in front of the vector table and a check at its very end:
 * which numbers there are the length or a checksum of the rest. */
export function readWrapper(stock, head) {
  const v = view(stock), L = stock.length, found = [];
  const top = Math.min(head, 0x200);
  for (const [name, [width, fn]] of Object.entries(ALGS)) {
    for (const cut of [0, width]) for (const from of cut && head ? [head, 0] : [head]) {
      const c = fn(stock, from, L - cut);
      if (c === null || !c) continue;
      for (const le of [true, false]) {
        if (cut) { if (get(v, L - width, width, le) === c) found.push({ at: -width, what: "check", alg: name, from, tail: true, width, le }); }
        else for (let o = 0; o + width <= top; o += 2) if (get(v, o, width, le) === c && (width === 4 || (le && !(o & 3) && o + 4 <= top && v.getUint16(o + 2, true) === 0))) found.push({ at: o, what: "check", alg: name, from, tail: false, width, le });
      }
    }
  }
  for (let o = 0; o + 4 <= top; o += 2) for (const le of [true, false]) {
    const w = v.getUint32(o, le);
    const less = w === L ? 0 : w === L - head ? head : w === L - head - 4 ? head + 4 : -1;
    if (w > 0x100 && less >= 0) { found.push({ at: o, what: "length", less, width: 4, le }); break; }
  }
  return found;
}

const wrapLen = (head, image, found) => head + image.length + (found.some((f) => f.tail) ? 4 : 0);
function wrap(stock, head, image, found, size) {
  const out = new Uint8Array(size).fill(0xff);
  out.set(stock.subarray(0, head));
  out.set(image, head);
  const v = view(out), L = out.length;
  for (const f of found) if (f.what === "length") put(v, f.at, 4, f.le, L - f.less);
  for (const f of found) if (f.what === "check") put(v, f.tail ? L - f.width : f.at, f.width, f.le, ALGS[f.alg][1](out, f.from, f.tail ? L - f.width : L));
  return out;
}

// --- The one call -------------------------------------------------------

const no = (why, more = {}) => ({ ok: false, why, bytes: null, notes: [], ...more });

/**
 * Soul for this chip at this address.
 *
 * chip       "at32f405", "stm32f405", "apm32f405", ... (chipId)
 * appOrigin  where the maker's bootloader starts the program (its vector table)
 * flashKB, ramKB   of this very chip
 * stock      {bytes, base} the stock program (base: address of its first byte;
 *            it may have a header before the vector table) or just the bytes
 *            (then they start at appOrigin). Wanted for every install through
 *            a maker's updater.
 * route      "updater" (default) | "rom" (the chip's ROM loader) | "probe"
 * entry      the way back if known already ([{kind, addr, value}]); else it is
 *            looked for in stock
 * selfErase  the owner agreed to the one-way fallback (see notes)
 * keep       [[start, end]] flash nobody may write
 * hseHz, usbPort ("fs" | "hs")   when known
 * room       {most, sizeFor} how long a file the maker's updater takes
 *            (learn.mjs room()); most: bytes, sizeFor(n): the length to make it
 *
 * The biggest Soul that fits is taken: the full one, else the small one
 * (small: true, and a note says what it leaves out). o.small true or false: only that one.
 */
export async function soulFor(o) {
  const id = chipId(o.chip);
  if (!id) return no(`There is no Soul for this chip yet (${o.chip || "chip not known"}).`);
  const chip = CHIPS[id];
  // A firmware from the very start of the chip is the maker's updater and
  // program in one: with Soul in its place nothing would take updates any more
  const at = o.appOrigin >>> 0;
  if ((o.route || "updater") === "updater" && !o.romUpdater && (at === 0x08000000 || at === 0))
    return no("This keyboard's firmware starts at the very start of the chip, where its updater is. Soul HE never writes there.");
  if (chip.starts !== "any") return fixedFor(id, at, o);
  if (o.small === true && chip.small) return soulOne(o, id, true);
  const full = await soulOne(o, id, false);
  if (!chip.small || o.small === false) return full;
  // Not told how long a file may be: longer than the stock one only when the small one is, too
  const same = !o.room && (o.route || "updater") === "updater" && full.ok && o.stock && full.bytes.length > (o.stock.bytes || o.stock).length;
  if (full.ok ? !same : !full.fit) return full;
  const small = await soulOne(o, id, true);
  if (same) return small.ok && small.bytes.length <= (o.stock.bytes || o.stock).length ? small : full;
  return small.ok || small.need || !small.fit ? small : { ...small, why: small.why.replace(/^Soul /, "Even the small Soul ") };
}

async function soulOne(o, id, small) {
  const chip = CHIPS[id];
  const app = o.appOrigin >>> 0, route = o.route || "updater";
  const notes = [];
  const { info, bytes } = await loadImage(id, { small });
  const flash = Number(info.flash_base);
  const flashKB = o.flashKB || flashSize(id, info, o.stock ? o.stock.bytes || o.stock : null, o.stock?.bytes && o.stock.base !== undefined ? o.stock.base >>> 0 : app), flashEnd = flash + flashKB * 1024;
  if (o.ramKB && o.ramKB < info.ram_kb) return no(`This chip has ${o.ramKB} KB of memory; Soul for it needs ${info.ram_kb} KB.`);
  if (app < flash || app >= flashEnd) return no(`The start address ${hex(app)} is not in this chip's flash.`);
  if (app % info.vtor_align) return no(`The start address ${hex(app)} does not fit this chip (it must be a multiple of ${info.vtor_align}).`);

  let stock = null, base = app;
  if (o.stock) {
    stock = o.stock.bytes || o.stock;
    base = o.stock.base !== undefined && o.stock.bytes ? o.stock.base >>> 0 : app;
  }
  const head = app - base;
  if (head < 0 || (stock && head >= stock.length)) return no("The stock firmware does not reach the start address: something was read wrong.");
  if (stock) {
    const v = view(stock), sp = v.getUint32(head, true), pc = v.getUint32(head + 4, true);
    const ram = (sp & 0x2ffc0000) >>> 0 === 0x20000000 || (sp >>> 20) === 0x100;
    if (!ram || !(pc & 1) || pc < base || pc >= base + stock.length) return no(`The stock firmware has no program at ${hex(app)}: the start address is wrong, or the file is encrypted.`);
    // Makers whose bootloader looks at something in the middle of the program
    if (0x08010000 - base > 0 && 0x08010004 - base <= stock.length && v.getUint32(0x08010000 - base, true) === 0x5aa57733)
      return no("This is a Witmod W669 keyboard: its own box in Soul HE does this one.");
  }
  if (route === "updater" && !stock) return no("Soul HE needs the stock firmware first: it is the way back.");

  const tight = (why) => no(why, { fit: true });
  // the file around it, as long as this keyboard's updater wants it
  const fields = stock ? readWrapper(stock, head) : [];
  let size = stock ? wrapLen(head, bytes, fields) : bytes.length;
  if (o.room && size > stock?.length) {
    // Past the end of the maker's firmware only when its bootloader is in front
    // of the program: then nothing of the maker's but settings can be there
    if (app === flash) return tight("Soul does not fit: it is longer than the maker's firmware, and Soul HE does not know what comes after that on this keyboard.");
    size = o.room.sizeFor ? o.room.sizeFor(size) : size;
  }
  if (o.room && size > o.room.most) return tight(`Soul does not fit: it is ${Math.ceil(size / 1024)} KB, and this keyboard's updater takes at most ${Math.floor(o.room.most / 1024)} KB.`);
  const appEnd = Math.max(app + bytes.length, size > stock?.length ? base + size : 0);
  const keep = (o.keep || []).map(([a, b]) => [a >>> 0, b >>> 0]);
  const place = placePages(info, appEnd, flashEnd, keep, stock ? stockData(stock, base, flashEnd) : []);
  if (!place) return tight(`Soul does not fit: it needs ${Math.ceil((bytes.length + info.pages_size) / 1024)} KB of flash after ${hex(app)}, and this chip has ${Math.max(0, Math.floor((flashEnd - app) / 1024))} KB there.`);
  if (place.soft) notes.push("Soul's settings take the place of the stock firmware's settings. If you go back, set up and calibrate the stock firmware again.");

  // The way back
  let ways = [], back = "none", entry = null;
  if (o.entry) {
    ways = Array.isArray(o.entry) ? o.entry : [o.entry];
    back = "maker";
    entry = ways[0];
  } else if (stock) {
    entry = findBootEntry(stock.subarray(head), app, id);
    if (entry) { ways = entry.ways; back = entry.kind === "jump" && entry.rom ? "rom" : "maker"; }
  }
  for (const w of ways) {
    if (!KINDS[w.kind]) return no(`Unknown way back (${w.kind}).`);
    // (the firmware checks the same again)
    if (w.kind === "erase" && w.addr >= base && w.addr < appEnd) return tight("Soul does not fit: the way back would erase part of it.");
    if (w.kind === "flash" && w.addr >= base && w.addr < appEnd) return tight("Soul does not fit: the maker's update flag would be in the middle of it.");
    if (w.kind === "erase" && w.addr < base) return no("The way back would erase the maker's bootloader. Soul HE does not do that.");
    if ((w.kind === "flash" || w.kind === "erase") && w.addr >= place.start && w.addr < place.end) {
      const again = placePages(info, appEnd, flashEnd, [...keep, [w.addr - (w.addr % (info.page || 0x20000)), w.addr + 4]], []);
      if (!again) return tight("Soul does not fit: the maker's update flag sits where Soul's settings must go.");
      Object.assign(place, again);
    }
  }
  if (!ways.length && route !== "updater" && chip.rom) { ways = [{ kind: "jump", addr: chip.rom, value: 0 }]; back = "rom"; }
  if (!ways.length && (route === "updater" || o.selfErase)) {
    if (!o.selfErase) return no("Soul HE could not find how this keyboard goes back to its own updater.", { need: "selfErase",
      notes: ["Soul can still be put on, with a last resort for the way back: when you ask for the updater, Soul deletes its own first page, and the maker's bootloader finds no program and waits for one. Most bootloaders do that, but not all. If this one does not, the keyboard stays off until its case is opened."] });
    // What would go is the whole page: in front of Soul only stock's own header may be in it
    if (firstPage(info, app) < base) return no("Soul cannot delete its own first page here: something of the maker's is in the same page.");
    ways = [{ kind: "self", addr: 0, value: 0 }];
    back = "self";
    notes.push("Going back works by Soul deleting its own first page, so the maker's bootloader finds no program and waits for one. That is not proven on this keyboard: if its bootloader does not wait, the case has to be opened.");
  }

  const out = finishImage(moveImage(bytes, info, app, place.start), info, {
    pages: place.start, pagesEnd: place.end, ways, hseHz: o.hseHz || 0, usbPort: { fs: 1, hs: 2 }[o.usbPort] || 0,
  });

  let file = out;
  if (stock) {
    if (fields.some((f) => f.what === "length" && f.less === head + 4) && !fields.some((f) => f.tail))
      return no("The maker's firmware file ends with a check that Soul HE does not know, so its updater would refuse Soul.");
    if (head || fields.length || size > out.length) file = wrap(stock, head, out, fields, size);
    if (head && stock.subarray(0, head).some((x) => x && x !== 0xff) && !fields.length)
      notes.push("The maker puts a header in front of its program. Soul keeps it as it was.");
    if (file.length > stock.length) notes.push(`Soul is ${Math.ceil((file.length - stock.length) / 1024)} KB longer than the stock firmware: the maker's updater has to accept that.`);
  }
  if (small) notes.unshift(`This is the small Soul, because the full one does not fit. It leaves out ${LEFT_OUT}.`);
  notes.push("Not tried on a real keyboard with this chip and address yet.");
  return { ok: true, why: "", chip: id, small, bytes: file, base, app, flashKB, image: out, pages: { start: place.start, end: place.end }, ways, entry, back, fields, version: info.version, notes };
}

// One file per start address (RISC-V, and builds tied to their bootloader)
async function fixedFor(id, app, o) {
  const chip = CHIPS[id], list = await fixedList(id);
  const at = id === "ch32v30x" && app < 0x08000000 ? app + 0x08000000 : app;   // the same flash, seen at 0
  const here = list.filter((x) => x.app === at).sort((a, b) => b.ramKB - a.ramKB);
  if (!here.length) return no(`Soul for this chip only starts at ${[...new Set(list.map((x) => hex(x.app)))].join(", ")}, not at ${hex(app)}.`);
  const f = here.find((x) => !o.ramKB || o.ramKB >= x.ramKB);
  if (!f) return no(`This chip has ${o.ramKB} KB of memory; Soul for it needs ${here.at(-1).ramKB} KB.`);
  if (!o.ramKB && here.length > 1) here.splice(0, here.length - 1);
  const pick = o.ramKB ? f : here[0];
  if (o.flashKB && o.flashKB < pick.flashKB) return no(`This chip has ${o.flashKB} KB of flash; Soul for it needs ${pick.flashKB} KB.`);
  const bytes = await read(`${DIR}${pick.kb}.bin`);
  if (bytes.length !== pick.size) return no("The bundled image is damaged.");
  if (!pick.sha256 || (await sha256hex(bytes)) !== pick.sha256) return no("The bundled image is damaged.");
  return { ok: true, why: "", chip: id, bytes, base: pick.base, app: pick.app, image: bytes, pages: null, ways: [], entry: null, back: "box", via: chip.via, keyboard: pick.kb, fields: [], version: "",
    notes: [`Install it through the ${chip.via} in Soul HE: that one knows this chip's way in and its way back.`, "Not tried on a real keyboard with this chip and address yet."] };
}
