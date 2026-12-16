// Find the firmware in a keyboard maker's updater: the .exe, a .zip, an
// installer folder, or any file the maker ships. The file is read as bytes
// only. Nothing in it is ever run, and nothing is written to a keyboard.
//
// What it opens (each part found is opened again, up to LIMITS.maxDepth):
//   zip (stored + deflate; also glued onto a program, or inside one), gzip
//   and zlib streams (checked by their own check numbers), raw DEFLATE
//   streams that unpack to a firmware start (RongYuan's x1 form too),
//   Windows programs (.exe/.dll: the resources in .rsrc, the data glued on
//   the end, and the program's own data), Electron app.asar, Intel HEX and
//   Motorola S-record text (also as text inside a program), UF2, DfuSe, DFU
//   suffix files, ELF.
// What counts as a firmware image:
//   a Cortex-M vector table (stack in RAM, reset / NMI / HardFault as Thumb
//   code inside the image at a likely flash address), WCH / HPMicro RISC-V
//   starts, and the maker frames this program already knows: the MadLions
//   14-byte header, Bytech "KB" + UUID, RongYuan "AT32F405 8KMKB", NuPhy's
//   identity block.
// What it never does: decrypt, guess keys, undo scrambling, strip a
//   signature. Scrambled parts are reported as unreadable, plainly.
//
// tools/fw_extract.py is the same reader in Python (python3 -I);
// app/tests/fwextract_check.mjs checks that both give the same answer.
import { crc32, nameHints, blobHints } from "./rypackage.mjs";

export const LIMITS = {
  maxFile: 64 << 20,        // one file looked at
  maxFiles: 2000,           // files in a folder
  maxFolder: 512 << 20,     // all files of a folder together
  maxDepth: 5,              // files inside files
  maxEntry: 64 << 20,       // one unpacked part
  maxTotalOut: 256 << 20,   // everything unpacked from one file
  maxPieces: 4000,          // parts looked at in one file
  maxImages: 64,            // firmware images kept
  maxImage: 4 << 20,        // one firmware image
  maxStream: 4 << 20,       // a raw DEFLATE stream that unpacks to a firmware start
  scanAll: 16 << 20,        // the slow scans (every offset) only on parts up to this size
  maxTries: 20000,          // stream attempts in one part
};

const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b, o, n) => { let s = ""; for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const hexo = (v) => "0x" + v.toString(16).toUpperCase();
const startsWith = (b, o, s) => { if (o + s.length > b.length) return false; for (let i = 0; i < s.length; i++) if (b[o + i] !== s.charCodeAt(i)) return false; return true; };
function find(b, s, from = 0) {
  const c0 = s.charCodeAt(0);
  for (let i = b.indexOf(c0, from); i >= 0 && i + s.length <= b.length; i = b.indexOf(c0, i + 1)) if (startsWith(b, i, s)) return i;
  return -1;
}

//--------------------------------------------------------------------+
// DEFLATE (RFC 1951), after Mark Adler's puff.c, with a growing output
// and a hard size limit. The same rules as zlib, so the Python twin
// (zlib) gives the same bytes.
//--------------------------------------------------------------------+
class Bad extends Error {}
class CutShort extends Bad {}
class TooBig extends Bad {}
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
// Byte 0 of the stream is d[at]; the rest starts at d[rest] (rest = at + 1,
// or at + 0xCB for RongYuan's x1 form)
class Bits {
  constructor(d, at, rest, end) { Object.assign(this, { d, at, rest, end, pos: 0, buf: 0, cnt: 0 }); }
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
}
// Inflate from d[at]. Returns { out, done, cut, used }: done = the last block
// ended; cut = the data ran out first (what came out so far is kept, as
// zlib's decompressobj does); used = bytes of d the stream took. stop: give
// up once that many bytes are out (done: false). Throws TooBig past cap.
export function inflateAt(d, at, { rest = at + 1, end = d.length, cap = LIMITS.maxEntry, stop = Infinity } = {}) {
  const s = new Bits(d, at, rest, end);
  let out = new Uint8Array(Math.min(cap, stop + 258, 1 << 16)), n = 0;
  const grow = (need) => {
    if (need > cap) throw new TooBig("too big");
    if (need <= out.length) return;
    const o = new Uint8Array(Math.min(Math.max(out.length * 2, need), cap));
    o.set(out.subarray(0, n)); out = o;
  };
  try {
    let last;
    do {
      last = s.bits(1);
      const type = s.bits(2);
      if (type === 0) {
        s.buf = 0; s.cnt = 0;
        const len = s.byte() | (s.byte() << 8), nlen = s.byte() | (s.byte() << 8);
        if (len !== (~nlen & 0xffff)) throw new Bad("bad stored block");
        grow(n + len);
        for (let i = 0; i < len; i++) out[n++] = s.byte();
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
            const sym = s.decode(lc);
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
          if (lencode.left < 0 || (lencode.left > 0 && nlen !== lencode.count[0] + lencode.count[1])) throw new Bad("bad literal code");
          distcode = construct(lengths, nlen, ndist);
          if (distcode.left < 0 || (distcode.left > 0 && ndist !== distcode.count[0] + distcode.count[1])) throw new Bad("bad distance code");
        }
        for (;;) {
          let sym = s.decode(lencode);
          if (sym < 256) { if (n >= out.length) grow(n + 1); out[n++] = sym; }
          else if (sym === 256) break;
          else {
            sym -= 257;
            if (sym >= 29) throw new Bad("bad length");
            const len = LBASE[sym] + s.bits(LEXT[sym]);
            const ds = s.decode(distcode);
            if (ds >= 30) throw new Bad("bad distance");
            const dist = DBASE[ds] + s.bits(DEXT[ds]);
            if (dist > n) throw new Bad("distance too far");
            if (n + len > out.length) grow(n + len);
            for (let i = 0; i < len; i++) { out[n] = out[n - dist]; n++; }
          }
          if (n >= stop) return { out: out.subarray(0, n), done: false, cut: false, used: s.pos };
        }
      } else throw new Bad("bad block type");
      if (n >= stop) return { out: out.subarray(0, n), done: false, cut: false, used: s.pos };
    } while (!last);
  } catch (e) {
    if (e instanceof CutShort) return { out: out.subarray(0, n), done: false, cut: true, used: s.pos };
    throw e;
  }
  return { out: out.subarray(0, n), done: true, cut: false, used: s.pos };
}
// A cheap first look at a dynamic block header: the code-length code must be complete
function quickDynamic(d, at, rest) {
  let pos = 0, buf = 0, cnt = 0;
  const bits = (need) => {
    while (cnt < need) { const i = pos === 0 ? at : rest + pos - 1; buf |= (i < d.length ? d[i] : 0) << cnt; pos++; cnt += 8; }
    const v = buf & ((1 << need) - 1); buf >>>= need; cnt -= need; return v;
  };
  if (bits(3) >> 1 !== 2) return false;
  const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
  if (nlen > 286 || ndist > 30) return false;
  let kraft = 0, any = 0;
  for (let i = 0; i < ncode; i++) { const l = bits(3); if (l) { kraft += 1 << (7 - l); any++; } }
  return any > 0 && kraft === 128;
}
function adler32(b) {
  let a = 1, s = 0;
  for (let i = 0; i < b.length;) {
    const end = Math.min(b.length, i + 3800);
    for (; i < end; i++) { a += b[i]; s += a; }
    a %= 65521; s %= 65521;
  }
  return ((s << 16) | a) >>> 0;
}

//--------------------------------------------------------------------+
// Cortex-M vector tables and RISC-V starts
//--------------------------------------------------------------------+
const inRam = (sp) => (sp >= 0x20000000 && sp <= 0x20100000) || (sp >= 0x10000000 && sp <= 0x10010000) || (sp >= 0x24000000 && sp <= 0x24080000) || (sp >= 0x30000000 && sp <= 0x30040000);
// Where a program may be linked: 0x08000000-0x08040000 in 2 KB steps,
// RongYuan's 0x08005200, and the other families' flash starts
export const BASES = [...Array.from({ length: 129 }, (_, k) => 0x08000000 + k * 0x800), 0x08005200, 0x00000000, 0x10000000, 0x80000000];
// The usual places: they win a tie
const USUAL = new Set([0x08000000, 0x08004000, 0x08005000, 0x08005200, 0x08008000, 0x08010000, 0x08020000, 0x00000000, 0x10000000, 0x80000000]);
// How much offset o looks like a vector table (0 = not at all; 14 at best).
// The rules of app/chipid.mjs vectorScore.
function vectorScore(b, o) {
  if (o + 64 > b.length) return 0;
  const sp = le32(b, o), reset = le32(b, o + 4);
  if (!inRam(sp) || (sp & 3) || !(reset & 1) || reset < 0x100) return 0;
  const near = (h) => Math.abs(h - reset) < 0x100000;
  const nmi = le32(b, o + 8), hf = le32(b, o + 12);
  if (!(nmi & 1) || !(hf & 1) || !near(nmi) || !near(hf)) return 0;
  let good = 0;
  for (let i = 2; i < 16; i++) {
    const h = le32(b, o + i * 4);
    if (i >= 7 && i <= 10) { if (h === 0) good++; continue; }
    if (h === 0 || ((h & 1) && near(h))) good++;
  }
  if ([11, 12, 14, 15].filter((i) => le32(b, o + i * 4) !== 0).length < 3) return 0;
  return good;
}
// A cheap look: stack in RAM, reset / NMI / HardFault as Thumb code close
// together (RongYuan's programs behind their header, a stream's first bytes)
function weakVector(b, o) {
  if (o + 16 > b.length) return false;
  const sp = le32(b, o), r = le32(b, o + 4), n = le32(b, o + 8), h = le32(b, o + 12);
  return inRam(sp) && !(sp & 3) && [r, n, h].every((x) => x & 1 && x >= 0x100 && Math.abs(x - r) < 0x100000);
}
// The start of a function at img[off] (a push, a load, the "b ." of a default handler...)
function looksLikeCode(img, off) {
  if (off < 0 || off + 4 > img.length || (off & 1)) return false;
  const hw = le16(img, off);
  return hw === 0xe7fe || (hw & 0xfe00) === 0xb400 || hw === 0xe92d || (hw & 0xf800) === 0x4800 || hw === 0xf8df || hw === 0xb672 || hw === 0xb662
    || (hw & 0xff00) === 0xbf00 || (hw & 0xff80) === 0xb080 || (hw & 0xf800) === 0x2000 || (hw & 0xffc0) === 0x4600 || hw === 0x4770 || (hw & 0xf800) === 0xf000;
}
// A vector table at b[o], with `avail` bytes of image from there: { base, sp,
// reset, handlers, top } or null. Reset, NMI and HardFault must all land
// inside the image at the chosen base.
export function vectorAt(b, o, avail = b.length - o) {
  if (vectorScore(b, o) < 12) return null;
  const sp = le32(b, o), reset = le32(b, o + 4);
  const must = [reset, le32(b, o + 8), le32(b, o + 12)].map((h) => (h & ~1) >>> 0);
  const handlers = [];
  for (let i = 1; i < 16; i++) { const h = le32(b, o + i * 4); if (h & 1 && Math.abs(h - reset) < 0x100000) handlers.push((h & ~1) >>> 0); }
  const uniq = [...new Set(handlers)];
  let best = null, bestScore = -1;
  for (const base of BASES) {
    if (!must.every((h) => h >= base + 0x40 && h < base + avail)) continue;
    const sc = uniq.filter((h) => looksLikeCode(b, o + (h - base))).length * 2 + (USUAL.has(base) ? 1 : 0);
    if (sc > bestScore || (sc === bestScore && base > best)) { best = base; bestScore = sc; }
  }
  if (best === null) return null;
  return { base: best, sp, reset, top: Math.max(...uniq) - best };
}
// WCH (a jump, then a table of no-op words) or HPMicro (flash config tag at 0x400)
function riscvStart(b) {
  if (b.length < 0x1000) return null;
  const w0 = le32(b, 0);
  let nops = 0;
  for (let i = 4; i < 0x200; i += 4) if (le32(b, i) === 0x00000013) nops++;
  if ((w0 & 0x7f) === 0x6f && ((w0 >> 7) & 31) === 0 && nops >= 8) return { base: 0x00000000, family: "WCH" };
  if (le32(b, 0x400) === 0xfcf90001) return { base: 0x80000000, family: "HPMicro" };
  return null;
}

//--------------------------------------------------------------------+
// Facts about an image
//--------------------------------------------------------------------+
// USB device descriptors built into the program (12 01 bcdUSB ... VID PID)
export function usbIds(img) {
  const out = [];
  for (let i = img.indexOf(0x12); i >= 0 && i + 18 <= img.length; i = img.indexOf(0x12, i + 1)) {
    if (img[i + 1] !== 0x01) continue;
    const bcd = le16(img, i + 2), mps = img[i + 7], nconf = img[i + 17], cls = img[i + 4];
    if (![0x0100, 0x0110, 0x0200, 0x0201, 0x0210].includes(bcd) || ![8, 16, 32, 64].includes(mps) || nconf < 1 || nconf > 3) continue;
    if (![0x00, 0x02, 0x03, 0x09, 0xef, 0xff].includes(cls)) continue;
    const vid = le16(img, i + 8), pid = le16(img, i + 10);
    if (vid === 0 || vid === 0xffff) continue;
    const id = `${hex4(vid)}:${hex4(pid)}`;
    if (!out.includes(id)) out.push(id);
    if (out.length >= 8) break;
  }
  return out;
}
const VERSION_RE = /(?<![A-Za-z0-9_])[Vv](?:er(?:sion)?)?[ ._:-]?([0-9]{1,2}\.[0-9]{1,2}(?:\.[0-9]{1,3})?)(?!\.?[0-9])/g;
export function versions(img) {
  const t = new TextDecoder("latin1").decode(img.subarray(0, Math.min(img.length, LIMITS.maxImage)));
  const out = [];
  for (const m of t.matchAll(VERSION_RE)) { if (!out.includes(m[1])) out.push(m[1]); if (out.length >= 4) break; }
  return out;
}
// Shannon entropy in bits per byte, and the share of 4 KB blocks that look random
function entropy(b) {
  if (!b.length) return 0;
  const n = new Array(256).fill(0);
  for (let i = 0; i < b.length; i++) n[b[i]]++;
  let h = 0;
  for (const c of n) if (c) { const p = c / b.length; h -= p * Math.log2(p); }
  return h;
}
function randomShare(b) {
  let n = 0, hot = 0;
  for (let o = 0; o + 4096 <= b.length && n < 512; o += 4096) {
    const blk = b.subarray(o, o + 4096);
    if (blk.every((x) => x === blk[0])) continue;
    n++;
    if (entropy(blk) > 7.9) hot++;
  }
  return n ? hot / n : entropy(b) > 7.6 ? 1 : 0;
}
const looksText = (b) => { const n = Math.min(b.length, 4096); let p = 0; for (let i = 0; i < n; i++) { const c = b[i]; if ((c >= 32 && c < 127) || c === 9 || c === 10 || c === 13) p++; } return n > 0 && p >= n * 0.95; };
// An X.509 certificate (a signed image often carries one)
const hasCert = (b) => { for (let i = b.indexOf(0x30); i >= 0 && i + 16 <= b.length; i = b.indexOf(0x30, i + 1)) if (b[i + 1] === 0x82 && b[i + 4] === 0x30 && b[i + 5] === 0x82 && b[i + 8] === 0xa0 && b[i + 9] === 0x03 && b[i + 10] === 0x02 && b[i + 11] === 0x01) return true; return false; };

// Lay [address, bytes] pieces out as one image from the lowest address; a
// piece more than 1 MB past the end of the run is left out (option bytes,
// a second bank)
function assemble(parts) {
  if (!parts.length) return null;
  parts = parts.map((p, i) => [p[0], p[1], i]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const start = parts[0][0];
  let end = start;
  const keep = [];
  for (const [a, d] of parts) { if (a - end > 0x100000) break; keep.push([a, d]); end = Math.max(end, a + d.length); }
  if (end - start > LIMITS.maxImage) return null;
  const img = new Uint8Array(end - start).fill(0xff);
  for (const [a, d] of keep) img.set(d, a - start);
  return { start, img, dropped: parts.length - keep.length };
}

//--------------------------------------------------------------------+
// Text formats: Intel HEX and Motorola S-record, alone or inside a program
//--------------------------------------------------------------------+
const isHex = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
const hv = (c) => (c <= 57 ? c - 48 : (c | 32) - 87);
const isEol = (c) => c === 10 || c === 13 || c === 0;
// One record line at b[i] (its first char ':' or 'S'): { bytes, next } or null
function recordAt(b, i, lead, cont = false) {
  if (b[i] !== lead || !(cont || i === 0 || isEol(b[i - 1]) || b[i - 1] === 0x22)) return null;
  let j = i + 1 + (lead === 0x53 ? 1 : 0);
  const k0 = j;
  while (j < b.length && j - k0 < 600 && isHex(b[j])) j++;
  const n = j - k0;
  if (n < 8 || n & 1 || !(j === b.length || isEol(b[j]) || b[j] === 0x22 || b[j] === 0x5c)) return null;
  const bytes = new Uint8Array(n / 2);
  for (let k = 0; k < bytes.length; k++) bytes[k] = (hv(b[k0 + 2 * k]) << 4) | hv(b[k0 + 2 * k + 1]);
  let next = j;
  while (next < b.length && next - j < 8 && (isEol(b[next]) || b[next] === 0x22 || b[next] === 0x5c || b[next] === 0x6e || b[next] === 0x72 || b[next] === 0x2c || b[next] === 0x20)) next++;
  return { bytes, next, type: lead === 0x53 ? b[i + 1] - 48 : null };
}
// Runs of valid records: [{ start, end, parts, kind, header }]
function textRuns(b, lead) {
  const runs = [];
  let i = b.indexOf(lead);
  while (i >= 0 && i < b.length) {
    let r = recordAt(b, i, lead);
    if (!r) { i = b.indexOf(lead, i + 1); continue; }
    const start = i, parts = [];
    let upper = 0, end = i, records = 0, header = "";
    while (r) {
      const x = r.bytes;
      let ok = false;
      if (lead === 0x3a) {
        const len = x[0], type = x[3];
        if (x.length === len + 5 && (x.reduce((s, v) => s + v, 0) & 255) === 0) {
          ok = true;
          if (type === 0) parts.push([(upper + ((x[1] << 8) | x[2])) >>> 0, x.slice(4, 4 + len)]);
          else if (type === 4 && len === 2) upper = ((x[4] << 24) | (x[5] << 16)) >>> 0;
          else if (type === 2 && len === 2) upper = ((x[4] << 12) | (x[5] << 4)) >>> 0;
          else if (type === 1) { records++; end = r.next; break; }
          else if (type !== 3 && type !== 5) ok = false;
        }
      } else {
        const t = r.type, cnt = x[0];
        const alen = { 0: 2, 1: 2, 2: 3, 3: 4, 5: 2, 6: 3, 7: 4, 8: 3, 9: 2 }[t];
        if (alen && x.length === cnt + 1 && ((~x.reduce((s, v) => s + v, 0)) & 255) === 0 && cnt >= alen + 1) {
          ok = true;
          let a = 0;
          for (let k = 1; k <= alen; k++) a = a * 256 + x[k];
          const data = x.slice(1 + alen, x.length - 1);
          if (t >= 1 && t <= 3) parts.push([a >>> 0, data]);
          else if (t === 0) header = String.fromCharCode(...data.filter((c) => c >= 32 && c < 127));
          else if (t >= 7) { records++; end = r.next; break; }
        }
      }
      if (!ok) break;
      records++;
      end = r.next;
      r = r.next < b.length ? recordAt(b, r.next, lead, true) : null;
    }
    if (parts.length >= 4) runs.push({ start, end, parts, header });
    i = b.indexOf(lead, Math.max(end, i + 1));
  }
  return runs;
}

//--------------------------------------------------------------------+
// Containers
//--------------------------------------------------------------------+
// A zip whose end record is at `e`: [{ name, flags, method, crc, csize, usize, start }] and its range, or null
function zipAt(b, e) {
  if (e + 22 > b.length || le32(b, e) !== 0x06054b50) return null;
  const count = le16(b, e + 10), cdSize = le32(b, e + 12), cdOff = le32(b, e + 16);
  if (count === 0 || count === 0xffff || cdOff === 0xffffffff) return null;
  const shift = e - cdSize - cdOff;
  if (shift < 0) return null;
  let o = e - cdSize, lo = e;
  const list = [];
  for (let i = 0; i < count; i++) {
    if (o + 46 > b.length || le32(b, o) !== 0x02014b50) break;
    const flags = le16(b, o + 8), method = le16(b, o + 10), crc = le32(b, o + 16), csize = le32(b, o + 20), usize = le32(b, o + 24);
    const nlen = le16(b, o + 28), xlen = le16(b, o + 30), clen = le16(b, o + 32), lho = le32(b, o + 42) + shift;
    const name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nlen));
    o += 46 + nlen + xlen + clen;
    if (lho + 30 > b.length || le32(b, lho) !== 0x04034b50) continue;
    const start = lho + 30 + le16(b, lho + 26) + le16(b, lho + 28);
    if (start + csize > b.length) continue;
    lo = Math.min(lo, lho);
    list.push({ name, flags, method, crc, csize, usize, start });
  }
  return list.length ? { list, start: lo, end: Math.min(b.length, e + 22 + le16(b, e + 20)) } : null;
}
// A Windows program: { sections, rsrc, overlay, signed } or null
function peInfo(b) {
  if (b.length < 0x40 || b[0] !== 0x4d || b[1] !== 0x5a) return null;
  const pe = le32(b, 0x3c);
  if (pe + 24 > b.length || le32(b, pe) !== 0x00004550) return null;
  const nsec = le16(b, pe + 6), optSize = le16(b, pe + 20), opt = pe + 24;
  if (opt + optSize > b.length || nsec > 96) return null;
  const magic = le16(b, opt);
  const dd = magic === 0x20b ? opt + 112 : magic === 0x10b ? opt + 96 : -1;
  const ndd = magic === 0x20b ? le32(b, opt + 108) : magic === 0x10b ? le32(b, opt + 92) : 0;
  const dir = (i) => (dd > 0 && i < ndd && dd + i * 8 + 8 <= opt + optSize ? [le32(b, dd + i * 8), le32(b, dd + i * 8 + 4)] : [0, 0]);
  const sections = [];
  for (let i = 0; i < nsec; i++) {
    const s = opt + optSize + i * 40;
    if (s + 40 > b.length) break;
    sections.push({ name: ascii(b, s, 8).replace(/\0.*$/s, ""), vsize: le32(b, s + 8), va: le32(b, s + 12), rsize: le32(b, s + 16), raw: le32(b, s + 20) });
  }
  const toOff = (rva) => { for (const s of sections) if (rva >= s.va && rva < s.va + Math.max(s.vsize, s.rsize) && rva - s.va < s.rsize) return s.raw + (rva - s.va); return -1; };
  let end = 0;
  for (const s of sections) if (s.rsize) end = Math.max(end, s.raw + s.rsize);
  const [rsrcRva, rsrcSize] = dir(2), [certOff, certSize] = dir(4);
  let ovEnd = b.length;
  if (certSize && certOff >= end && certOff + certSize <= b.length && certOff + certSize >= b.length - 8) ovEnd = certOff;
  const rs = sections.find((s) => rsrcRva && rsrcRva >= s.va && rsrcRva < s.va + Math.max(s.vsize, s.rsize));
  return { sections, toOff, rsrc: rsrcRva ? { off: toOff(rsrcRva), rva: rsrcRva, size: rsrcSize, sec: rs || null } : null, overlay: end && end < ovEnd ? [end, ovEnd] : null, signed: certSize > 0, end };
}
const RT = { 1: "CURSOR", 2: "BITMAP", 3: "ICON", 4: "MENU", 5: "DIALOG", 6: "STRING", 9: "ACCELERATOR", 10: "RCDATA", 12: "GROUP_CURSOR", 14: "GROUP_ICON", 16: "VERSION", 24: "MANIFEST" };
const RT_SKIP = new Set([1, 2, 3, 4, 5, 6, 9, 12, 14, 16, 24]);
// The resources of a program: [{ type, name, off, size }]
function peResources(b, pe) {
  const r = pe.rsrc;
  if (!r || r.off < 0) return [];
  const base = r.off, out = [], seen = new Set();
  const nameOf = (v) => {
    if (!(v & 0x80000000)) return "#" + v;
    const o = base + (v & 0x7fffffff);
    if (o + 2 > b.length) return "?";
    const n = Math.min(le16(b, o), 64);
    let s = "";
    for (let i = 0; i < n && o + 2 + i * 2 + 1 < b.length; i++) s += String.fromCharCode(le16(b, o + 2 + i * 2));
    return s;
  };
  const walk = (o, level, path) => {
    if (seen.has(o) || o + 16 > b.length || out.length >= 4096 || level > 2) return;
    seen.add(o);
    const n = le16(b, o + 12) + le16(b, o + 14);
    for (let i = 0; i < n && i < 4096; i++) {
      const e = o + 16 + i * 8;
      if (e + 8 > b.length) return;
      const id = le32(b, e), off = le32(b, e + 4);
      const nm = level === 0 && !(id & 0x80000000) ? (RT[id] || "#" + id) : nameOf(id);
      if (level === 0 && !(id & 0x80000000) && RT_SKIP.has(id)) continue;
      const p = level < 2 ? [...path, nm] : path;
      if (off & 0x80000000) walk(base + (off & 0x7fffffff), level + 1, p);
      else {
        const d = base + off;
        if (d + 16 > b.length) continue;
        const at = pe.toOff(le32(b, d)), size = le32(b, d + 4);
        if (at < 0 || at + size > b.length || size === 0) continue;
        out.push({ type: p[0], name: p[1] ?? "?", off: at, size });
      }
    }
  };
  walk(base, 0, []);
  return out;
}
// Electron app.asar: [{ path, off, size }] and where its files start, or null
function asarFiles(b) {
  if (b.length < 16 || le32(b, 0) !== 4) return null;
  const hsize = le32(b, 4), psize = le32(b, 8), jlen = le32(b, 12);
  if (hsize !== psize + 4 || jlen + 4 > psize || 16 + jlen > b.length || !startsWith(b, 16, '{"files":')) return null;
  let j;
  try { j = JSON.parse(new TextDecoder().decode(b.subarray(16, 16 + jlen))); } catch { return null; }
  const base = 8 + hsize, out = [];
  const walk = (node, prefix, depth) => {
    if (!node || typeof node !== "object" || depth > 32) return;
    for (const [name, v] of Object.entries(node)) {
      if (out.length >= 20000 || !v || typeof v !== "object") continue;
      const p = prefix ? `${prefix}/${name}` : name;
      if (v.files) walk(v.files, p, depth + 1);
      else if (!v.unpacked && Number.isInteger(v.size) && v.size > 0 && /^\d+$/.test(String(v.offset))) {
        const off = base + Number(v.offset);
        if (off + v.size <= b.length) out.push({ path: p, off, size: v.size });
      }
    }
  };
  walk(j.files, "", 0);
  out.sort((x, y) => x.off - y.off || (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return out;
}
function parseUf2Run(b, o) {
  const parts = [];
  let family = null, i = o;
  while (i + 512 <= b.length && le32(b, i) === 0x0a324655 && le32(b, i + 4) === 0x9e5d5157 && le32(b, i + 508) === 0x0ab16f30) {
    const flags = le32(b, i + 8), addr = le32(b, i + 12), size = Math.min(le32(b, i + 16), 476);
    if (flags & 0x2000 && family === null) family = le32(b, i + 28);
    if (!(flags & 1)) parts.push([addr, b.slice(i + 32, i + 32 + size)]);
    i += 512;
  }
  return { parts, family, end: i };
}
function parseDfuse(b, o) {
  if (o + 11 + 274 > b.length || !startsWith(b, o, "DfuSe") || b[o + 5] !== 1) return null;
  const total = le32(b, o + 6);
  if (total < 11 + 274 || o + total > b.length + 16) return null;
  const parts = [];
  let p = o + 11;
  for (let t = 0; t < b[o + 10] && p + 274 <= b.length; t++) {
    if (!startsWith(b, p, "Target")) return null;
    const n = le32(b, p + 270);
    p += 274;
    for (let e = 0; e < n && p + 8 <= b.length; e++) {
      const addr = le32(b, p), size = le32(b, p + 4);
      if (p + 8 + size > b.length) return null;
      parts.push([addr, b.slice(p + 8, p + 8 + size)]);
      p += 8 + size;
    }
  }
  return { parts, end: Math.min(b.length, o + total + 16) };
}
// DFU suffix (the last 16 bytes: ... "UFD" 16, CRC): { vid, pid } or null
function dfuSuffix(b) {
  const n = b.length;
  if (n < 32 || b[n - 8] !== 0x55 || b[n - 7] !== 0x46 || b[n - 6] !== 0x44 || b[n - 5] !== 16) return null;
  if (((~crc32(b.subarray(0, n - 4))) >>> 0) !== le32(b, n - 4)) return null;
  return { pid: le16(b, n - 14), vid: le16(b, n - 12) };
}
function parseElf(b) {
  if (b.length < 52 || !startsWith(b, 0, "\x7fELF") || b[4] !== 1 || b[5] !== 1) return null;
  const phoff = le32(b, 28), phentsize = le16(b, 42), phnum = le16(b, 44), parts = [];
  for (let i = 0; i < phnum && i < 64; i++) {
    const p = phoff + i * phentsize;
    if (p + 32 > b.length || le32(b, p) !== 1) continue;
    const off = le32(b, p + 4), paddr = le32(b, p + 12), filesz = le32(b, p + 16);
    if (filesz && off + filesz <= b.length) parts.push([paddr, b.slice(off, off + filesz)]);
  }
  return parts.length ? { parts, machine: le16(b, 18) } : null;
}
// MadLions / ATK updater frame at b[o]: VID PID VID PID ver len(BE) image check
function madlionsAt(b, o, exact = false) {
  if (o + 18 + 0x400 > b.length) return null;
  const vid = be16(b, o), bvid = be16(b, o + 4), len = be32(b, o + 10);
  if (vid !== bvid || vid === 0 || vid === 0xffff || len < 0x400 || len > LIMITS.maxImage || len & 3 || o + 14 + len + 4 > b.length) return null;
  if (exact && 14 + len + 4 !== b.length - o) return null;
  if (!inRam(le32(b, o + 14))) return null;
  let s = 0;
  for (let i = o + 14; i < o + 14 + len; i++) s = (s + b[i]) >>> 0;
  if (be32(b, o + 14 + len) !== ((0x55555555 - s) >>> 0)) return null;
  return { normal: [vid, be16(b, o + 2)], boot: [bvid, be16(b, o + 6)], version: `${b[o + 8]}.${b[o + 9].toString(16).padStart(2, "0")}`, len, end: o + 18 + len };
}
// Bytech "KB" + UUID frame at b[o] (file offset 0 = 0x08008000): its end, or null
function bytechAt(b, o) {
  if (o + 0x8040 > b.length || b[o] !== 0x4b || b[o + 1] !== 0x42 || (b[o + 2] !== 0x11 && b[o + 2] !== 0x12)) return null;
  for (const t of [0x3ff8, 0x4000]) for (let i = 0; i < 8; i++) if (b[o + t + i] !== b[o + i]) return null;
  const sp = le32(b, o + 0x8000), reset = le32(b, o + 0x8004);
  if (!(sp > 0x20000000 && sp <= 0x20020000 && sp % 4 === 0) || !(reset & 1) || reset <= 0x08010000) return null;
  // the trailer: the tag once more, after the program
  const lim = Math.min(b.length, o + 0x38000);
  for (let i = o + 0x8000; i + 8 <= lim; i++) {
    if (b[i] !== 0x4b || b[i + 1] !== 0x42) continue;
    let same = true;
    for (let k = 2; k < 8; k++) if (b[i + k] !== b[o + k]) { same = false; break; }
    if (same && i - o >= 0x20000) return { end: i + 8, vid: le16(b, o + 8), pid: le16(b, o + 10) };
  }
  return null;
}
const RY_MARK = "AT32F405 8KMKB", RY_DONGLE = "AT32F405 8K-DGKB";
const NUPHY_ID = 0x08020000 - 0x08005000;

// Packed in a way this program does not open
const OTHER_ARCHIVES = [["7z\xbc\xaf\x27\x1c", "7-Zip"], ["Rar!\x1a\x07", "RAR"], ["MSCF\0\0\0\0", "CAB"], ["\xfd7zXZ\0", "xz"], ["BZh", "bzip2"], ["\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", "MSI"]];
const NOT_FIRMWARE = ["\x89PNG", "\xff\xd8\xff", "GIF8", "\x00\x00\x01\x00", "wOFF", "wOF2", "OTTO", "\x00\x01\x00\x00\x00", "%PDF", "RIFF"];

//--------------------------------------------------------------------+
// Reading one file
//--------------------------------------------------------------------+
// Plain words for the codes in refused / notes (the UI and the Python twin use the codes)
export const WHY = {
  "too-big": "It would unpack to more than 64 MB, which no keyboard updater needs (a zip bomb, or not an updater). It was not unpacked.",
  bomb: "It unpacks to more than it says it does (a zip bomb, or a damaged file). It was not used.",
  budget: "Stopped unpacking: this file has already unpacked to more than 256 MB.",
  "too-deep": "It is packed inside too many other files. It was not opened.",
  "too-many": "Stopped: this file has too many parts to look through.",
  locked: "It is locked with a password, so it can't be read.",
  damaged: "It is damaged (its check number is wrong). Get the file again.",
  method: "It is packed in a way Soul HE does not read.",
  "file-too-big": "It is bigger than 64 MB, too big to be a keyboard updater. It was not read.",
};
export const NOTE = {
  nsis: "This is an NSIS installer. Its files are packed in a way Soul HE does not open: install the updater (or unpack it with 7-Zip), then choose its folder.",
  inno: "This is an Inno Setup installer. Its files are packed in a way Soul HE does not open: install the updater (or unpack it with 7-Zip), then choose its folder.",
  "signed-exe": "The updater program is signed by its maker. That is normal, and nothing was changed.",
};
export const otherArchiveWhy = (kind) => `A ${kind} archive: Soul HE does not open those. Unpack it first (7-Zip does it), then choose the folder.`;

// Read one file. Returns { images, unreadable, refused, notes, hints }.
// images: [{ kind, where, base, size, bytes, file, arch, usb, versions,
//   sizeGuess, signed, also, extra }]; `file` is what to save (for a
//   MadLions frame the whole frame, as its updater takes it).
export function extractFile(bytes, name = "file", { limits = LIMITS } = {}) {
  const top = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const res = { images: [], unreadable: [], refused: [], notes: [], hints: { ids: [], tags: [], version: null, toolIds: [] } };
  const st = { pieces: 0, out: 0, stopped: false };
  const addHints = (h) => { res.hints.ids.push(...h.ids); res.hints.tags.push(...h.tags); res.hints.version ||= h.version; };
  const refuse = (where, why) => { if (!res.refused.some((r) => r.where === where && r.why === why)) res.refused.push({ where, why }); };
  const note = (code) => { if (!res.notes.includes(code)) res.notes.push(code); };
  addHints(nameHints(name));

  if (top.length > limits.maxFile) { refuse(name, "file-too-big"); return res; }

  const spend = (n, where) => {
    if (st.out + n > limits.maxTotalOut) { if (!st.stopped) refuse(where, "budget"); st.stopped = true; return false; }
    st.out += n; return true;
  };
  // Keep an image (the same bytes found twice are kept once)
  const keep = (im) => {
    const file = im.file || im.bytes;
    const c = crc32(file);
    const dup = res.images.find((x) => x._crc === c && (x.file || x.bytes).length === file.length && (x.file || x.bytes).every((v, i) => v === file[i]));
    if (dup) { dup.also++; return; }
    if (res.images.length >= limits.maxImages) return;
    const img = im.bytes;
    res.images.push({
      kind: im.kind, where: im.where, base: im.base, size: img.length, bytes: img, file, arch: im.arch || "arm",
      usb: [...new Set([...(im.usb || []), ...usbIds(img)])].slice(0, 8), versions: [...new Set([...(im.versions || []), ...versions(img)])].slice(0, 4),
      sizeGuess: !!im.sizeGuess, signed: !!im.signed, also: 0, extra: im.extra || {}, _crc: c,
    });
  };

  // A whole part that is a firmware image: true if it was one
  function asImage(d, where, origin) {
    // RongYuan: "AT32F405 8KMKB" at 0 (the part from 0x08005000) or at 0x5000 (whole chip)
    for (const at of [0, 0x5000]) {
      if (d.length < at + 0x400 || !startsWith(d, at, "AT32F405 8K")) continue;
      if (startsWith(d, at, RY_DONGLE)) { keep({ kind: "rongyuan-dongle", where, base: at ? 0x08000000 : 0x08005000, bytes: d, extra: { dongle: true } }); return true; }
      if (!startsWith(d, at, RY_MARK)) continue;
      if (!weakVector(d, at + 0x200)) continue;
      keep({ kind: "rongyuan", where, base: at ? 0x08000000 : 0x08005000, bytes: d, extra: { whole: at === 0x5000 } });
      return true;
    }
    const ml = madlionsAt(d, 0, true);
    if (ml) {
      const image = d.subarray(14, 14 + ml.len), v = vectorAt(image, 0);
      keep({ kind: "madlions", where, base: v ? v.base : null, bytes: image, file: d, usb: [ml.normal, ml.boot].map(([a, b]) => `${hex4(a)}:${hex4(b)}`), versions: [ml.version],
        extra: { normal: ml.normal, boot: ml.boot, version: ml.version } });
      return true;
    }
    const by = d.length <= 0x38000 ? bytechAt(d, 0) : null;
    if (by && by.end >= d.length - 0x1000) {
      keep({ kind: "bytech", where, base: 0x08008000, bytes: d, usb: [`${hex4(by.vid)}:${hex4(by.pid)}`] });
      return true;
    }
    if (d.length > limits.maxImage || d.length < 0x400) return false;
    const suf = dfuSuffix(d);
    const img = suf ? d.subarray(0, d.length - 16) : d;
    const v = vectorAt(img, 0);
    if (v) {
      const usb = suf && suf.vid !== 0xffff ? [`${hex4(suf.vid)}:${hex4(suf.pid)}`] : [];
      // NuPhy: a program at 0x08005000 with its identity block at 0x08020000 (19F5 PID)
      const nu = v.base === 0x08005000 && img.length > NUPHY_ID + 8 && img[NUPHY_ID] === 0xf5 && img[NUPHY_ID + 1] === 0x19;
      if (nu) usb.push(`19F5:${hex4(le16(img, NUPHY_ID + 2))}`);
      keep({ kind: nu ? "nuphy" : suf ? "dfu" : "plain", where, base: v.base, bytes: img, usb, signed: hasCert(d) });
      return true;
    }
    const rv = riscvStart(img);
    if (rv) { keep({ kind: "riscv", where, base: rv.base, bytes: img, arch: "riscv", extra: { family: rv.family } }); return true; }
    return false;
  }

  function fromParts(parts, where, kind, extra = {}) {
    const a = assemble(parts);
    if (!a || a.img.length < 0x100) return false;
    const v = vectorAt(a.img, 0, a.img.length);
    const rv = v ? null : riscvStart(a.img);
    keep({ kind, where, base: a.start, bytes: a.img, arch: rv ? "riscv" : v ? "arm" : "unknown", versions: extra.header ? versions(new TextEncoder().encode(extra.header)) : [], extra });
    return true;
  }

  function walk(d, where, depth, origin) {
    if (st.stopped) return;
    if (++st.pieces > limits.maxPieces) { refuse(where, "too-many"); st.stopped = true; return; }
    if (depth > limits.maxDepth) { refuse(where, "too-deep"); return; }
    if (d.length < 16) return;
    const before = res.images.length;

    // zip (its members are read as members; a zip glued onto a program is
    // read as the data after the program, or found by its end record)
    if (le32(d, 0) === 0x04034b50) {
      for (let e = d.length - 22; e >= Math.max(0, d.length - 22 - 0xffff); e--) {
        if (le32(d, e) !== 0x06054b50) continue;
        const z = zipAt(d, e);
        if (z) { zipMembers(d, z, where, depth); return; }
        break;
      }
      refuse(where, "damaged");
      return;
    }
    if (d[0] === 0x1f && d[1] === 0x8b && d[2] === 0x08) {
      const g = gunzip(d, 0, where);
      if (g) { walk(g.out, `${where} > ${g.name || "unpacked"}`, depth + 1, "stream"); return; }
    }
    const asar = asarFiles(d);
    if (asar) {
      for (const f of asar) {
        if (st.stopped) return;
        walk(d.subarray(f.off, f.off + f.size), `${where} > ${f.path}`, depth + 1, "member");
      }
      return;
    }
    for (const [mag, kind] of OTHER_ARCHIVES) if (startsWith(d, 0, mag)) { refuse(where, "other:" + kind); return; }
    if (NOT_FIRMWARE.some((m) => startsWith(d, 0, m))) return;
    if (le32(d, 0) === 0x0a324655 && le32(d, 4) === 0x9e5d5157) {
      const u = parseUf2Run(d, 0);
      if (u.parts.length && fromParts(u.parts, where, "uf2", { family: u.family })) return;
    }
    if (startsWith(d, 0, "DfuSe")) {
      const p = parseDfuse(d, 0);
      if (p && p.parts.length && fromParts(p.parts, where, "dfuse")) return;
    }
    if (startsWith(d, 0, "\x7fELF")) {
      const e = parseElf(d);
      if (e && fromParts(e.parts, where, "elf")) return;
    }
    if (asImage(d, where, origin)) return;

    const pe = peInfo(d);
    const text = !pe && looksText(d);
    const claimed = new Uint8Array(d.length);
    const claim = (a, b) => claimed.fill(1, Math.max(0, a), Math.min(d.length, b));
    // a RongYuan updater names its keyboard inside ("ID_2949_RY5088_...")
    if (d[0] === 0x4d && d[1] === 0x5a && d.length <= limits.scanAll) addHints(blobHints(d));
    if (pe) {
      if (pe.signed) note("signed-exe");
      if (find(d, "NullsoftInst") >= 0) note("nsis");
      if (find(d, "Inno Setup Setup Data") >= 0) note("inno");
      for (const r of peResources(d, pe)) {
        if (st.stopped) return;
        claim(r.off, r.off + r.size);
        walk(d.subarray(r.off, r.off + r.size), `${where} > resource ${r.type}/${r.name}`, depth + 1, "member");
      }
      if (pe.rsrc?.sec) claim(pe.rsrc.sec.raw, pe.rsrc.sec.raw + pe.rsrc.sec.rsize);
      if (pe.overlay) {
        const [a, b] = pe.overlay;
        claim(a, b);
        if (b - a >= 64) walk(d.subarray(a, b), `${where} > data after the program`, depth + 1, "member");
      }
    }
    scan(d, where, depth, claimed, claim, { pe, text });
    if (res.images.length > before || pe || text) return;
    // A part with nothing readable in it: say so if it looks scrambled
    if (d.length >= 4096 && (origin === "member" || origin === "file" || origin === "stream") && randomShare(d) >= 0.75)
      res.unreadable.push({ where, size: d.length, entropy: Math.round(entropy(d.subarray(0, Math.min(d.length, 65536))) * 100) / 100 });
  }

  function zipMembers(d, z, where, depth) {
    for (const ent of z.list) {
      if (st.stopped) return;
      const w = `${where} > ${ent.name}`;
      if (ent.name.endsWith("/")) continue;
      addHints(nameHints(ent.name));
      if (ent.flags & 1) { refuse(w, "locked"); continue; }
      if (ent.method !== 0 && ent.method !== 8) { refuse(w, "method"); continue; }
      if (ent.usize > limits.maxEntry) { refuse(w, "too-big"); continue; }
      if (!spend(ent.usize, w)) return;
      let out;
      if (ent.method === 0) out = d.subarray(ent.start, ent.start + ent.csize);
      else {
        try {
          const r = inflateAt(d, ent.start, { end: ent.start + ent.csize, cap: ent.usize });
          if (!r.done) { refuse(w, "damaged"); continue; }
          out = r.out;
        } catch (e) { refuse(w, e instanceof TooBig ? "bomb" : "damaged"); continue; }
      }
      if (out.length !== ent.usize || crc32(out) !== ent.crc) { refuse(w, "damaged"); continue; }
      if (/(^|\/)tool_config\.json$/i.test(ent.name) && out.length < 65536) {
        try { const j = JSON.parse(new TextDecoder().decode(out)); const id = j?.dev_info?.id ?? j?.id; if (Number.isInteger(id) && id > 0) res.hints.toolIds.push(id); } catch { /* not JSON */ }
      }
      walk(out, w, depth + 1, "member");
    }
  }

  function gunzip(d, o, where) {
    const flg = d[o + 3];
    if (flg & 0xe0) return null;
    let p = o + 10, name = "";
    if (flg & 4) { if (p + 2 > d.length) return null; p += 2 + le16(d, p); }
    if (flg & 8) { const z = d.indexOf(0, p); if (z < 0 || z - p > 255) return null; name = new TextDecoder("latin1").decode(d.subarray(p, z)).replace(/[^\x20-\x7e]/g, "?"); p = z + 1; }
    if (flg & 16) { const z = d.indexOf(0, p); if (z < 0) return null; p = z + 1; }
    if (flg & 2) p += 2;
    if (p >= d.length) return null;
    let r;
    try { r = inflateAt(d, p, { cap: limits.maxEntry }); } catch (e) { if (e instanceof TooBig) refuse(`${where} > gzip stream at ${hexo(o)}`, "too-big"); return null; }
    const t = p + r.used;
    if (!r.done || t + 8 > d.length || le32(d, t) !== crc32(r.out) || le32(d, t + 4) !== (r.out.length >>> 0)) return null;
    if (!spend(r.out.length, where)) return null;
    return { out: r.out, name, end: t + 8 };
  }

  // Look through a part for firmware and packed data inside it
  function scan(d, where, depth, claimed, claim, { pe, text }) {
    const free = (a, b) => { for (let i = Math.max(0, a); i < Math.min(d.length, b); i++) if (claimed[i]) return false; return true; };
    const sectionEnd = (o) => { if (pe) for (const s of pe.sections) if (o >= s.raw && o < s.raw + s.rsize) return s.raw + s.rsize; return d.length; };
    let tries = 0;

    // Intel HEX and S-record text
    for (const [lead, kind] of [[0x3a, "hex"], [0x53, "srec"]]) {
      for (const r of textRuns(d, lead)) {
        if (!free(r.start, r.end)) continue;
        if (fromParts(r.parts, r.start === 0 && r.end >= d.length - 2 ? where : `${where} > ${kind === "hex" ? "Intel HEX" : "S-record"} text at ${hexo(r.start)}`, kind, r.header ? { header: r.header } : {})) claim(r.start, r.end);
      }
    }
    if (text) return;

    // zips inside (their end record)
    for (let e = find(d, "PK\x05\x06"), n = 0; e >= 0 && n < 16; e = find(d, "PK\x05\x06", e + 4), n++) {
      if (claimed[e] || st.stopped) continue;
      const z = zipAt(d, e);
      if (!z) continue;
      claim(z.start, z.end);
      zipMembers(d, z, `${where} > zip at ${hexo(z.start)}`, depth + 1);
    }
    // maker frames
    for (let o = d.indexOf(0x37, 0); o >= 0; o = d.indexOf(0x37, o + 1)) {
      if (claimed[o]) continue;
      const ml = madlionsAt(d, o);
      if (!ml) continue;
      const image = d.subarray(o + 14, o + 14 + ml.len), v = vectorAt(image, 0);
      keep({ kind: "madlions", where: `${where} > MadLions file at ${hexo(o)}`, base: v ? v.base : null, bytes: image, file: d.subarray(o, ml.end),
        usb: [ml.normal, ml.boot].map(([a, b]) => `${hex4(a)}:${hex4(b)}`), versions: [ml.version], extra: { normal: ml.normal, boot: ml.boot, version: ml.version } });
      claim(o, ml.end); o = ml.end - 1;
    }
    for (let o = find(d, "KB"); o >= 0; o = find(d, "KB", o + 1)) {
      if (claimed[o]) continue;
      const by = bytechAt(d, o);
      if (!by) continue;
      keep({ kind: "bytech", where: `${where} > Bytech file at ${hexo(o)}`, base: 0x08008000, bytes: d.subarray(o, by.end), usb: [`${hex4(by.vid)}:${hex4(by.pid)}`] });
      claim(o, by.end); o = by.end - 1;
    }
    for (let o = find(d, RY_MARK); o >= 0; o = find(d, RY_MARK, o + 1)) {
      if (claimed[o] || !weakVector(d, o + 0x200)) continue;
      const whole = o >= 0x5000 && !claimed[o - 0x5000] && weakVector(d, o - 0x5000);
      const s = whole ? o - 0x5000 : o;
      const end = extent(d, o + 0x200, vectorAt(d, o + 0x200, Math.min(sectionEnd(o), o + 0x40000) - o - 0x200), sectionEnd(o));
      if (end <= o + 0x400) continue;
      keep({ kind: "rongyuan", where: `${where} > RongYuan image at ${hexo(s)}`, base: whole ? 0x08000000 : 0x08005000, bytes: d.subarray(s, end), sizeGuess: true, extra: { whole } });
      claim(s, end); o = end - 1;
    }
    // UF2 blocks and DfuSe files inside
    for (let o = find(d, "UF2\n"); o >= 0; o = find(d, "UF2\n", o + 1)) {
      if (claimed[o]) continue;
      const u = parseUf2Run(d, o);
      if (!u.parts.length) continue;
      if (fromParts(u.parts, `${where} > UF2 at ${hexo(o)}`, "uf2", { family: u.family })) claim(o, u.end);
      o = u.end - 1;
    }
    for (let o = find(d, "DfuSe\x01"); o >= 0; o = find(d, "DfuSe\x01", o + 1)) {
      if (claimed[o]) continue;
      const p = parseDfuse(d, o);
      if (p && p.parts.length && fromParts(p.parts, `${where} > DfuSe at ${hexo(o)}`, "dfuse")) claim(o, p.end);
    }
    // gzip and zlib streams (each checked by its own check number)
    for (let o = find(d, "\x1f\x8b\x08"); o >= 0 && tries < limits.maxTries; o = find(d, "\x1f\x8b\x08", o + 1)) {
      if (claimed[o] || st.stopped) continue;
      tries++;
      const g = gunzip(d, o, where);
      if (!g) continue;
      claim(o, g.end);
      walk(g.out, `${where} > gzip stream at ${hexo(o)}${g.name ? ` (${g.name})` : ""}`, depth + 1, "stream");
      o = g.end - 1;
    }
    for (let o = d.indexOf(0x78); o >= 0 && o + 6 < d.length && tries < limits.maxTries; o = d.indexOf(0x78, o + 1)) {
      const f = d[o + 1];
      if (claimed[o] || st.stopped || (f !== 0x01 && f !== 0x5e && f !== 0x9c && f !== 0xda)) continue;
      const bt = (d[o + 2] >> 1) & 3;
      if (bt === 3 || (bt === 2 && !quickDynamic(d, o + 2, o + 3))) continue;
      tries++;
      let r;
      try { r = inflateAt(d, o + 2, { cap: limits.maxEntry }); } catch (e) { if (e instanceof TooBig) refuse(`${where} > zlib stream at ${hexo(o)}`, "too-big"); continue; }
      const t = o + 2 + r.used;
      if (!r.done || r.out.length < 64 || t + 4 > d.length || be32(d, t) !== adler32(r.out)) continue;
      if (!spend(r.out.length, where)) return;
      claim(o, t + 4);
      walk(r.out, `${where} > zlib stream at ${hexo(o)}`, depth + 1, "stream");
      o = t + 3;
    }
    // raw DEFLATE that unpacks to a firmware start (RongYuan's x1 too: one
    // byte, 202 junk bytes, then the rest of the stream)
    if (d.length <= limits.scanAll) {
      const startOk = (b) => b.length >= 64 && (weakVector(b, 0) || startsWith(b, 0, RY_MARK) || startsWith(b, 0, RY_DONGLE)
        || (b[0] === 0x4b && b[1] === 0x42 && (b[2] === 0x11 || b[2] === 0x12)) || (be16(b, 0) === be16(b, 4) && be16(b, 0) !== 0 && be16(b, 0) !== 0xffff && inRam(le32(b, 14))));
      for (let o = 0; o + 16 < d.length && tries < limits.maxTries; o++) {
        if (claimed[o] || st.stopped || (d[o] & 6) !== 4) continue;
        for (const x1 of (d[o] & 0xfe) === 0xec ? [true, false] : [false]) {
          const rest = x1 ? o + 0xcb : o + 1;
          if (rest + 16 >= d.length || !quickDynamic(d, o, rest)) continue;
          tries++;
          let r;
          try { if (!startOk(inflateAt(d, o, { rest, cap: limits.maxStream, stop: 64 }).out)) continue; r = inflateAt(d, o, { rest, cap: limits.maxStream }); } catch { continue; }
          if (!r.done && !r.cut) continue;
          if (!spend(r.out.length, where)) return;
          const end = rest + r.used - 1;
          claim(o, end);
          walk(r.out, `${where} > ${x1 ? "x1 payload" : "packed data"} at ${hexo(o)}`, depth + 1, "stream");
          o = end - 1;
          break;
        }
      }
    }
    // bare vector tables
    const lim = Math.min(d.length - 64, limits.scanAll);
    for (let o = 0; o < lim; o += 4) {
      if (claimed[o] || !inRam(le32(d, o))) continue;
      const se = sectionEnd(o);
      const v = vectorAt(d, o, Math.min(se, o + limits.maxImage) - o);
      if (!v) continue;
      const end = extent(d, o, v, se);
      const piece = d.subarray(o, end);
      if (piece.length < 0x400) continue;
      const whole = o === 0 && end === d.length;
      const nu = v.base === 0x08005000 && piece.length > NUPHY_ID + 8 && piece[NUPHY_ID] === 0xf5 && piece[NUPHY_ID + 1] === 0x19;
      keep({ kind: nu ? "nuphy" : "plain", where: whole ? where : `${where} > program at ${hexo(o)}`, base: v.base, bytes: piece, sizeGuess: !whole,
        usb: nu ? [`19F5:${hex4(le16(piece, NUPHY_ID + 2))}`] : [], signed: hasCert(d.subarray(end, Math.min(d.length, end + 4096))) });
      claim(o, end);
      o = ((end + 3) & ~3) - 4;
    }
    // scrambled stretches inside a program's own data
    if (pe) {
      let run = 0, at = 0;
      const flush = (o) => { if (run >= 8) res.unreadable.push({ where: `${where} > data at ${hexo(at)}`, size: run * 4096, entropy: null }); run = 0; };
      for (let o = 0; o + 4096 <= d.length && o < limits.scanAll; o += 4096) {
        const blk = d.subarray(o, o + 4096);
        if (!claimed[o] && !claimed[o + 4095] && entropy(blk) > 7.9) { if (!run) at = o; run++; } else flush(o);
      }
      flush(d.length);
    }
  }

  walk(top, name, 0, "file");
  return res;
}

// Where a program carved out of a bigger part ends: after its last handler,
// at the first 4 KB of one repeated byte (erased flash or padding), the end
// of its section, or 4 MB
function extent(d, o, v, limit) {
  const max = Math.min(limit, o + LIMITS.maxImage);
  const from = Math.min(max, o + (v ? v.top + 2 : 0x400));
  let run = 0, prev = -1;
  for (let i = from; i < max; i++) {
    const c = d[i];
    if (c === prev && (c === 0 || c === 0xff)) { if (++run >= 4096) return (i - run + 1 + 3) & ~3; }
    else { run = 1; prev = c; }
  }
  return max;
}

// What two readers must agree on (app/tests/fwextract_check.mjs against
// tools/fw_extract.py --json)
export function summary(res) {
  return {
    images: res.images.map((x) => ({ kind: x.kind, where: x.where, base: x.base, size: x.size, fileSize: x.file.length, crc: crc32(x.file).toString(16).padStart(8, "0"),
      arch: x.arch, usb: x.usb, versions: x.versions, sizeGuess: x.sizeGuess, signed: x.signed, also: x.also })),
    unreadable: res.unreadable.map((u) => ({ where: u.where, size: u.size })),
    refused: res.refused,
    notes: res.notes,
  };
}

export async function sha256hex(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Several files (a folder): { files: [{ name, ...extractFile }], images } with
// every image's sha256. A file that is too big is refused by name.
export async function extractFiles(files, { limits = LIMITS, yieldEvery = () => new Promise((r) => setTimeout(r, 0)) } = {}) {
  const out = { files: [], images: [], refused: [] };
  let total = 0, count = 0;
  for (const f of files) {
    if (++count > limits.maxFiles) { out.refused.push({ where: f.name, why: "too-many" }); break; }
    if (f.size != null && f.size > limits.maxFile) { out.refused.push({ where: f.name, why: "file-too-big" }); continue; }
    const bytes = f.bytes || (f.read ? await f.read() : null);
    if (!bytes) continue;
    total += bytes.length;
    if (total > limits.maxFolder) { out.refused.push({ where: f.name, why: "budget" }); break; }
    const r = extractFile(bytes, f.name, { limits });
    for (const im of r.images) { im.sha256 = await sha256hex(im.file); im.fileName = f.name; im.hints = r.hints; }
    out.files.push({ name: f.name, ...r });
    for (const im of r.images) if (!out.images.some((x) => x.sha256 === im.sha256)) out.images.push(im);
    if (yieldEvery) await yieldEvery();
  }
  return out;
}
