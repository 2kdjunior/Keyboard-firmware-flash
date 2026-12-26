// The maker's offline updater package for a RongYuan RY5088 keyboard
// ("ry_upgrade": a .zip, the ry_upgrade.exe, or its resources/x1 file), read
// as bytes only. Nothing in it is ever run.
//
// Its firmware payload is compressed, not encrypted (echtzeit-solutions/
// monsgeek-akko-linux docs UPGRADE_DUMMY.md, reproduced in research/
// any-keyboard-r2/attackshark-rongyuan.md section 1):
//   x1 = a raw DEFLATE stream with 202 junk bytes put in after its first
//        byte: stream = data[0] + data[0xCB..]
//   RongYuan's server = the same stream without the junk (EC BD ...), or a
//        ZIP with firmwareFile.bin
// All of them decode to bootloader (0x5000) + "AT32F405 8KMKB" header at
// 0x5000 + program from 0x5200 + a trailer. Only the part from 0x5000 is
// ever used (rySlice): the bootloader is never written.
//
// tools/ry_package.py is the same reader in Python (python3 -I), used by
// app/tests/casefree_check.mjs to check this one.
import { rySlice, RY_CHIP_ID } from "./casefree.mjs";

export const X1_SKIP = 0xcb;            // 1 real byte + 202 junk bytes
export const MAX_FILE = 64 << 20;       // the biggest file looked at
export const MAX_IMAGE = 0x40000;       // a decoded image is at most the whole chip (256 KB)
const MAX_ENTRY = 64 << 20;             // one member of a ZIP, unpacked
const MAX_SCAN_ALL = MAX_FILE;          // the slower scan (every possible start; about 0.1 s a MB)

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const ascii = (b, o, n) => { let s = ""; for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };

//--------------------------------------------------------------------+
// DEFLATE (RFC 1951), after Mark Adler's puff.c: small, with limits.
// Used to look for the payload and as the fallback where the page has
// no DecompressionStream.
//--------------------------------------------------------------------+
class Bad extends Error {}
class CutShort extends Bad {}
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function construct(lengths, off, n) {
  const count = new Uint16Array(16), symbol = new Uint16Array(n), offs = new Uint16Array(16);
  for (let s = 0; s < n; s++) count[lengths[off + s]]++;
  if (count[0] === n) return { count, symbol, left: 0 };
  let left = 1;
  for (let len = 1; len <= 15; len++) { left <<= 1; left -= count[len]; if (left < 0) return { count, symbol, left }; }
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len] + count[len];
  for (let s = 0; s < n; s++) if (lengths[off + s]) symbol[offs[lengths[off + s]]++] = s;
  return { count, symbol, left };
}
let FIXED = null;
function fixed() {
  if (FIXED) return FIXED;
  const l = new Uint8Array(320);
  for (let s = 0; s < 288; s++) l[s] = s < 144 ? 8 : s < 256 ? 9 : s < 280 ? 7 : 8;
  for (let s = 288; s < 318; s++) l[s] = 5;
  return (FIXED = [construct(l, 0, 288), construct(l, 288, 30)]);
}

// A stream read from `data`: its byte 0 is data[at], the rest starts at
// data[rest] (rest = at + 1 for a plain stream, at + 0xCB for x1)
class Stream {
  constructor(data, at, rest, end = data.length) { Object.assign(this, { d: data, at, rest, end, pos: 0, buf: 0, cnt: 0 }); }
  byte() {
    const i = this.pos === 0 ? this.at : this.rest + this.pos - 1;
    if (i >= this.end) throw new CutShort("cut short");
    this.pos++;
    return this.d[i];
  }
  bits(need) {
    let v = this.buf;
    while (this.cnt < need) { v |= this.byte() << this.cnt; this.cnt += 8; }
    this.buf = v >>> need; this.cnt -= need;
    return v & ((1 << need) - 1);
  }
  decode(h) {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= this.bits(1);
      const count = h.count[len];
      if (code - count < first) return h.symbol[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    throw new Bad("bad code");
  }
  // The bytes the stream used, as one piece (for a second decoder)
  piece() {
    const out = new Uint8Array(this.pos);
    if (this.pos) out[0] = this.d[this.at];
    out.set(this.d.subarray(this.rest, this.rest + this.pos - 1), 1);
    return out;
  }
}

// Inflate `s`. Stops early (done: false) once `stopAt` bytes are out;
// throws when the output would pass `cap`. A stream that runs into the end
// of its data before its last block ends gives what it decoded so far
// (cut: true), as zlib's decompressobj does: RongYuan's own x1 files end
// that way (checked on the public MonsGeek 2949 v408 x1).
export function inflateStream(s, cap = MAX_IMAGE, stopAt = Infinity) {
  const out = new Uint8Array(Math.min(cap, stopAt + 258) + 1);
  let n = 0;
  try { return inflateInto(s, out, cap, stopAt, (k) => { n = k; }); }
  catch (e) {
    if (e instanceof CutShort) return { out: out.subarray(0, n), done: false, cut: true, used: s.pos };
    throw e;
  }
}
function inflateInto(s, out, cap, stopAt, mark) {
  let n = 0;
  const put = (x) => { if (n >= cap) throw new Bad("too big"); out[n++] = x; mark(n); };
  let last;
  do {
    last = s.bits(1);
    const type = s.bits(2);
    if (type === 0) {
      s.buf = 0; s.cnt = 0;
      const len = s.byte() | (s.byte() << 8), nlen = s.byte() | (s.byte() << 8);
      if (len !== (~nlen & 0xffff)) throw new Bad("bad stored block");
      for (let i = 0; i < len; i++) put(s.byte());
    } else if (type === 1 || type === 2) {
      let lencode, distcode;
      if (type === 1) [lencode, distcode] = fixed();
      else {
        const nlen = s.bits(5) + 257, ndist = s.bits(5) + 1, ncode = s.bits(4) + 4;
        if (nlen > 286 || ndist > 30) throw new Bad("bad counts");
        const lengths = new Uint8Array(320);
        for (let i = 0; i < ncode; i++) lengths[ORDER[i]] = s.bits(3);
        const lc = construct(lengths, 0, 19);
        if (lc.left !== 0) throw new Bad("bad code lengths");
        lengths.fill(0, 0, 19);
        for (let i = 0; i < nlen + ndist;) {
          let sym = s.decode(lc);
          if (sym < 16) { lengths[i++] = sym; continue; }
          let len = 0, rep;
          if (sym === 16) { if (i === 0) throw new Bad("repeat with no length"); len = lengths[i - 1]; rep = 3 + s.bits(2); }
          else if (sym === 17) rep = 3 + s.bits(3);
          else rep = 11 + s.bits(7);
          if (i + rep > nlen + ndist) throw new Bad("too many lengths");
          while (rep--) lengths[i++] = len;
        }
        if (lengths[256] === 0) throw new Bad("no end code");
        lencode = construct(lengths, 0, nlen);
        // an incomplete code is only allowed as a single code of length 1 (as zlib)
        if (lencode.left < 0 || (lencode.left > 0 && nlen !== lencode.count[0] + lencode.count[1])) throw new Bad("bad literal code");
        distcode = construct(lengths, nlen, ndist);
        if (distcode.left < 0 || (distcode.left > 0 && ndist !== distcode.count[0] + distcode.count[1])) throw new Bad("bad distance code");
      }
      for (;;) {
        let sym = s.decode(lencode);
        if (sym < 256) put(sym);
        else if (sym === 256) break;
        else {
          sym -= 257;
          if (sym >= 29) throw new Bad("bad length");
          const len = LBASE[sym] + s.bits(LEXT[sym]);
          const ds = s.decode(distcode);
          if (ds >= 30) throw new Bad("bad distance");
          const dist = DBASE[ds] + s.bits(DEXT[ds]);
          if (dist > n) throw new Bad("distance too far");
          if (n + len > cap) throw new Bad("too big");
          for (let i = 0; i < len; i++) out[n] = out[n++ - dist];
          mark(n);
        }
        if (n >= stopAt) return { out: out.subarray(0, n), done: false };
      }
    } else throw new Bad("bad block type");
  } while (!last);
  return { out: out.subarray(0, n), done: true, used: s.pos };
}

export function inflateRawJs(bytes, cap = MAX_IMAGE) {
  const s = new Stream(bytes, 0, 1);
  const r = inflateStream(s, cap);
  return r.out.slice();
}

// The page's own decoder, with the same limit. cutOk: a stream with no
// proper end gives what came out before the decoder gave up.
async function inflateNative(bytes, cap, cutOk = false) {
  if (typeof DecompressionStream !== "function") return null;
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    let r;
    try { r = await reader.read(); } catch (e) { if (cutOk) break; throw e; }
    const { done, value } = r;
    if (done) break;
    n += value.length;
    if (n > cap) { await reader.cancel().catch(() => {}); throw new Bad("too big"); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// Inflate a whole raw DEFLATE piece: DecompressionStream where the page has
// it, the small decoder otherwise
async function inflateBounded(bytes, cap) {
  try {
    const n = await inflateNative(bytes, cap);
    if (n) return n;
  } catch (e) { if (e instanceof Bad) throw e; throw new Bad("bad stream"); }
  return inflateRawJs(bytes, cap);
}

//--------------------------------------------------------------------+
// Finding the payload
//--------------------------------------------------------------------+

// The first bytes of a decoded image: a whole chip (vector table of the
// bootloader at 0x08000000) or the part from 0x08005000 ("AT32" header)
function looksLikeStart(b) {
  if (b.length < 8) return false;
  if (b[0] === 0x41 && b[1] === 0x54 && b[2] === 0x33 && b[3] === 0x32) return true;
  const sp = le32(b, 0), reset = le32(b, 4);
  return sp >= 0x20000000 && sp <= 0x20018000 && (reset & 1) === 1 && reset >= 0x08000000 && reset < 0x08005000;
}

// A cheap first look at a dynamic block header (no allocation): the
// code-length code must be complete, as zlib requires
const ORDER_N = 19;
function quickDynamic(d, at, rest) {
  let pos = 0, buf = 0, cnt = 0;
  const bits = (need) => {
    while (cnt < need) { buf |= d[pos === 0 ? at : rest + pos - 1] << cnt; pos++; cnt += 8; }
    const v = buf & ((1 << need) - 1); buf >>>= need; cnt -= need; return v;
  };
  if (bits(3) >> 1 !== 2) return false;
  const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
  if (nlen > 286 || ndist > 30 || ncode > ORDER_N) return false;
  let kraft = 0, any = 0;
  for (let i = 0; i < ncode; i++) { const l = bits(3); if (l) { kraft += 1 << (7 - l); any++; } }
  return any > 0 && kraft === 128;
}

// Every place in `data` where a compressed image starts, as x1 (with the
// junk) or plain. Returns [{ at, form, out, piece }].
export function scanBlob(data, { all = data.length <= MAX_SCAN_ALL } = {}) {
  const found = [];
  const tryAt = (at, form) => {
    const rest = form === "x1" ? at + X1_SKIP : at + 1;
    if (rest + 16 >= data.length || !quickDynamic(data, at, rest)) return;
    try {
      if (!looksLikeStart(inflateStream(new Stream(data, at, rest), MAX_IMAGE, 8).out)) return;
      const s = new Stream(data, at, rest);
      const r = inflateStream(s, MAX_IMAGE);
      found.push({ at, form, out: r.out.slice(), piece: s.piece(), cut: !!r.cut });
    } catch { /* not here */ }
  };
  // RongYuan's streams start with a dynamic block of 286 codes: EC / ED
  for (let at = 0; at < data.length; at++) if ((data[at] & 0xfe) === 0xec) { tryAt(at, "x1"); tryAt(at, "raw"); }
  if (!found.length && all) {
    for (let at = 0; at < data.length; at++) {
      const b = data[at];
      if ((b & 6) === 4 && (b & 0xfe) !== 0xec) { tryAt(at, "x1"); tryAt(at, "raw"); }
    }
  }
  return found;
}

// ZIP members (central directory; an exe with a ZIP on its end works too)
export function zipEntries(b) {
  let e = -1;
  for (let o = b.length - 22; o >= Math.max(0, b.length - 22 - 0xffff); o--) if (le32(b, o) === 0x06054b50) { e = o; break; }
  if (e < 0) return null;
  // a ZIP glued onto the end of a program keeps offsets from its own start
  const count = le16(b, e + 10), cdSize = le32(b, e + 12), shift = e - cdSize - le32(b, e + 16), list = [];
  if (shift < 0) return null;
  let o = e - cdSize;
  for (let i = 0; i < count; i++) {
    if (o + 46 > b.length || le32(b, o) !== 0x02014b50) return list.length ? list : null;
    const flags = le16(b, o + 8), method = le16(b, o + 10), crc = le32(b, o + 16), csize = le32(b, o + 20), usize = le32(b, o + 24);
    const nlen = le16(b, o + 28), xlen = le16(b, o + 30), clen = le16(b, o + 32), lho = le32(b, o + 42) + shift;
    const name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nlen));
    o += 46 + nlen + xlen + clen;
    if (lho + 30 > b.length || le32(b, lho) !== 0x04034b50) continue;
    const start = lho + 30 + le16(b, lho + 26) + le16(b, lho + 28);
    if (start + csize > b.length) continue;
    list.push({ name, flags, method, crc, csize, usize, start, locked: !!(flags & 1) });
  }
  return list;
}
let CRC_T = null;
export function crc32(b) {
  if (!CRC_T) { CRC_T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// A member's bytes, checked against its size and CRC-32 (a damaged download stops here)
async function zipData(b, ent, cap) {
  if (ent.locked) throw new Bad("locked");
  if (ent.usize > cap) throw new Bad("too big");
  const data = b.subarray(ent.start, ent.start + ent.csize);
  let out;
  if (ent.method === 0) out = data;
  else if (ent.method === 8) out = await inflateBounded(data, cap);
  else throw new Bad("packed in a way this program does not read");
  if (out.length !== ent.usize || crc32(out) !== ent.crc) throw new Bad("damaged");
  return out;
}

//--------------------------------------------------------------------+
// What the package says about itself
//--------------------------------------------------------------------+
const TAGS = { ry5088: "ry5088", ry5008: "ry5088", yc3121: "yc3121", yc3123: "yc3123", yc500: "yc500", ry6602: "ry6602", ry6609: "ry6609", pan1086: "pan1086" };

// From a name: "ID_2949_RY5088_AKKO_M1V5 TMR_..._V407_20260122",
// "TH80SE_tri_V502_ID_886_upgrade_tool.zip", Soul's own "RongYuan-2949-stock-v408.bin"
export function nameHints(name) {
  const h = { ids: [], tags: [], version: null };
  const base = String(name || "");
  for (const m of base.matchAll(/(?:^|[^A-Za-z0-9])ID[_ -]?(\d{2,5})(?:[_ -]([A-Za-z]{2,3}\d{3,4}))?(?=$|[^0-9])/gi)) {
    h.ids.push(+m[1]);
    if (m[2] && TAGS[m[2].toLowerCase()]) h.tags.push(TAGS[m[2].toLowerCase()]);
  }
  for (const m of base.matchAll(/RongYuan-(\d{2,5})-stock/g)) h.ids.push(+m[1]);
  const v = /(?:^|[_ -])[Vv](\d{3})(?=$|[_ .-])/.exec(base);
  if (v) h.version = "v" + v[1];
  return h;
}
// Inside a program file: only the full bundle name counts ("ID_2949_RY5088")
export function blobHints(b) {
  const h = { ids: [], tags: [], version: null };
  const text = new TextDecoder("latin1").decode(b);
  for (const m of text.matchAll(/ID_(\d{2,5})_(RY5088|RY5008|YC3121|YC3123|YC500|RY6602|RY6609|PAN1086)_[ -~]{0,80}/gi)) {
    h.ids.push(+m[1]); h.tags.push(TAGS[m[2].toLowerCase()]);
    const v = /_V(\d{3})(?=_|$)/i.exec(m[0]);
    if (v && !h.version) h.version = "v" + v[1];
  }
  return h;
}

//--------------------------------------------------------------------+
// Checking a decoded image
//--------------------------------------------------------------------+
const DONGLE = "AT32F405 8K-DGKB";
const vecOk = (b, o, lo, hi) => {
  const sp = le32(b, o);
  if (sp < 0x20000000 || sp > 0x20018000 || sp & 3) return false;
  for (const k of [1, 2, 3]) { const v = le32(b, o + 4 * k); if ((v & 1) !== 1 || v < lo || v >= hi) return false; }
  return true;
};
// A decoded RongYuan keyboard image: whole (bootloader + header + program
// + trailer) or from 0x08005000. Returns { slice, whole } or throws a
// plain sentence.
export function checkRyImage(img) {
  if (img.length > MAX_IMAGE) throw new Error("This firmware is bigger than the whole chip, so it is not a RongYuan keyboard firmware. Nothing was saved.");
  const at = img.length >= 0x5400 && ascii(img, 0x5000, 4) === "AT32" ? 0x5000 : ascii(img, 0, 4) === "AT32" ? 0 : -1;
  if (at >= 0 && ascii(img, at, DONGLE.length) === DONGLE) throw new Error("This is the firmware of the wireless receiver, not of the keyboard. Nothing was saved.");
  if (at < 0 || ascii(img, at, RY_CHIP_ID.length) !== RY_CHIP_ID) throw new Error("This is not a firmware for a RongYuan keyboard on an Artery AT32F405 chip. Nothing was saved.");
  if (at === 0x5000 && !vecOk(img, 0, 0x08000000, 0x08005000)) throw new Error("The start of this firmware does not look like the maker's bootloader on an AT32F405. Nothing was saved.");
  if (img.length < at + 0x400 || !vecOk(img, at + 0x200, 0x08005200, 0x08028000)) throw new Error("The keyboard program in this file does not start like an AT32F405 program. Nothing was saved.");
  let slice;
  try { slice = rySlice(img); } catch (e) { throw new Error(e.message.replace(/ Nothing was written\.?$/, "") + " Nothing was saved."); }
  return { slice, whole: at === 0x5000 };
}

//--------------------------------------------------------------------+
// Reading a package
//--------------------------------------------------------------------+
const isZip = (b) => b.length >= 4 && le32(b, 0) === 0x04034b50;
const isExe = (b) => b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a;

// Read a file the user chose. Returns { image, slice, whole, format,
// decoders, ids, tags, toolIds, version } or throws a plain sentence.
// Nothing in the file is run.
export async function readRyPackage(bytes, fileName = "") {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > MAX_FILE) throw new Error("This file is too big to be a keyboard maker's update package. Nothing was saved.");
  if (b.length < 16) throw new Error("This file is empty or cut short. Nothing was saved.");
  const hints = { ids: [], tags: [], version: null, toolIds: [] };
  const add = (h) => { hints.ids.push(...h.ids); hints.tags.push(...h.tags); hints.version ||= h.version; };
  add(nameHints(fileName.split(/[\\/]/).pop()));
  const images = [];      // { out, format, stream }
  let locked = false, dongle = false, damaged = false;

  const takeImage = (out, format, stream = null) => {
    if (out.length >= 0x5010 && ascii(out, 0x5000, DONGLE.length) === DONGLE) { dongle = true; return; }
    if (out.length >= 16 && ascii(out, 0, DONGLE.length) === DONGLE) { dongle = true; return; }
    images.push({ out, format, stream });
  };
  const fromBlob = (data, format) => { for (const f of scanBlob(data)) takeImage(f.out, f.form === "x1" ? `${format}, x1 payload` : `${format}, compressed payload`, f); };

  async function walk(data, depth, where) {
    const before = images.length;
    if (isZip(data) || (isExe(data) && zipEntries(data))) {
      const list = zipEntries(data);
      if (list) {
        for (const ent of list) {
          add(nameHints(ent.name));
          const base = ent.name.split("/").pop();
          if (!base) continue;
          const kind = /^x\d+(\.dat)?$/i.test(base) ? "x1" : /^firmwareFile\.bin$/i.test(base) ? "image" : /\.bin$/i.test(base) ? "bin"
            : /\.exe$/i.test(base) ? "exe" : /\.zip$/i.test(base) ? "zip" : /^tool_config\.json$/i.test(base) ? "tool" : null;
          if (!kind) continue;
          if (ent.locked) { locked = true; continue; }
          let d;
          try { d = await zipData(data, ent, kind === "tool" ? 1 << 16 : kind === "exe" || kind === "zip" ? MAX_ENTRY : 4 << 20); }
          catch (e) { if (e.message === "damaged") damaged = true; continue; }
          if (kind === "tool") {
            try { const j = JSON.parse(new TextDecoder().decode(d)); const id = j?.dev_info?.id ?? j?.id; if (Number.isInteger(id) && id > 0) hints.toolIds.push(id); } catch { /* not JSON */ }
          } else if (kind === "zip") { if (depth < 2) await walk(d, depth + 1, `${where} > ${base}`); }
          else if (kind === "exe") { add(blobHints(d)); fromBlob(d, `${where} > ${base}`); }
          else if (kind === "image" || kind === "bin") {
            if (d.length <= MAX_IMAGE && (ascii(d, 0, 4) === "AT32" || ascii(d, 0x5000, 4) === "AT32")) takeImage(d, `${where} > ${base}`);
            else fromBlob(d, `${where} > ${base}`);
          } else fromBlob(d, `${where} > ${base}`);
        }
        // a ZIP's members are read as members only (their CRC-32 is checked);
        // a program with a ZIP glued on is scanned only if the ZIP had nothing
        if (isZip(data) || images.length > before) return;
      }
    }
    if (isExe(data)) add(blobHints(data));
    if (data.length <= MAX_IMAGE && (ascii(data, 0, 4) === "AT32" || (data.length >= 0x5010 && ascii(data, 0x5000, 4) === "AT32"))) return takeImage(data, where);
    fromBlob(data, where);
  }
  await walk(b, 0, isZip(b) ? "zip" : isExe(b) ? "exe" : "file");

  // One keyboard image, however many places it was found in
  const uniq = [];
  for (const im of images) if (!uniq.some((u) => u.out.length === im.out.length && u.out.every((x, i) => x === im.out[i]))) uniq.push(im);
  if (!uniq.length) {
    if (damaged) throw new Error("Part of this package is damaged (its check number is wrong). Get the file again. Nothing was saved.");
    if (locked) throw new Error("This package is locked with a password. Nothing was saved.");
    if (dongle) throw new Error("This is the firmware of the wireless receiver, not of the keyboard. Nothing was saved.");
    throw new Error("No keyboard firmware was found in this file. Choose the update package exactly as the maker sent it (.zip or .exe), or its x1 file. Nothing was saved.");
  }
  if (uniq.length > 1) throw new Error("This package holds more than one keyboard firmware, so this program can't tell which is this keyboard's. Nothing was saved.");

  const image = uniq[0].out;
  const { slice, whole } = checkRyImage(image);
  // A second decoder must agree, byte for byte (the page's own, where it has one)
  const st = uniq[0].stream;
  const decoders = st ? await crossCheck(st.piece, image, st.cut) : "unpacked";
  return {
    image, slice, whole, format: uniq[0].format, decoders,
    ids: [...new Set(hints.ids)], tags: [...new Set(hints.tags)], toolIds: [...new Set(hints.toolIds)], version: hints.version,
  };
}

// Decode again with the page's own decoder (DecompressionStream) and check
// both agree. `piece` is the compressed stream as one piece.
export async function crossCheck(piece, out, cut = false) {
  const n = await inflateNative(piece, MAX_IMAGE, cut).catch(() => { throw new Error("The page's own decoder could not read this firmware. Nothing was saved."); });
  if (!n) return "small decoder only";
  if (n.length !== out.length || n.some((x, i) => x !== out[i])) throw new Error("Two decoders gave different firmware from this file. Nothing was saved.");
  return "two decoders agree";
}

// Is this package for this keyboard (dev_id from GET_INFOR)? Returns how it
// was matched, or throws a plain sentence.
export function matchRyPackage(pkg, devId, { sha256 = null, published = null } = {}) {
  const bad = pkg.tags.filter((t) => t !== "ry5088");
  if (bad.length) throw new Error("This update file is for a keyboard on a different chip (not an Artery AT32F405), so Soul AT32 can't use it. Nothing was saved.");
  const named = [...new Set([...pkg.ids, ...pkg.toolIds])];
  if (named.length > 1) throw new Error(`This package names more than one keyboard model (${named.join(", ")}), so it can't be matched to this keyboard. Nothing was saved.`);
  if (named.length === 1 && named[0] !== devId) throw new Error(`This update file is for model ${named[0]}, not this keyboard (model ${devId}). Nothing was saved.`);
  if (named.length === 1) return pkg.toolIds.includes(devId) ? "the package's settings file" : "the package's name";
  if (published && sha256 === published) return "the published checksum";
  // A copy another owner made with "Save the whole chip" has no name in it:
  // the page may ask the person where it came from (err.noName)
  const err = new Error(`This file does not say which keyboard model it is for, so it can't be matched to this keyboard (model ${devId}). Choose the package exactly as the maker sent it: its name has ID_ and the model number. Nothing was saved.`);
  err.noName = true;
  throw err;
}
