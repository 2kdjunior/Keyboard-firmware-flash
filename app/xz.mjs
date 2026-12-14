// Small .xz (LZMA2) decoder, enough to read the Vial keyboard definition that
// QMK/Vial firmwares keep xz-compressed in flash (layout, matrix size).
// Read-only use on a few kilobytes: no integrity check of the xz index, the
// caller checks the result (JSON.parse + its own cross-checks).
//
// Written from the public LZMA / LZMA2 / .xz format descriptions (Igor Pavlov's
// LZMA SDK, public domain; the .xz file format spec, public domain).

const MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00];

class Reader {
  constructor(buf, pos = 0) { this.buf = buf; this.pos = pos; }
  byte() {
    if (this.pos >= this.buf.length) throw new Error("xz: data ends early");
    return this.buf[this.pos++];
  }
  varint() {
    let v = 0, shift = 0, b;
    do {
      b = this.byte();
      v += (b & 0x7f) * 2 ** shift;
      shift += 7;
      if (shift > 63) throw new Error("xz: bad number");
    } while (b & 0x80);
    return v;
  }
}

class RangeDecoder {
  constructor(r, size) {
    this.r = r;
    this.end = r.pos + size;
    if (r.byte() !== 0) throw new Error("xz: bad range coder start");
    this.code = 0;
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | r.byte()) >>> 0;
    this.range = 0xffffffff;
  }
  norm() {
    if (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0;
      this.code = ((this.code << 8) | this.r.byte()) >>> 0;
    }
  }
  bit(p, i) {
    this.norm();
    const bound = (this.range >>> 11) * p[i];
    if (this.code < bound) {
      this.range = bound;
      p[i] += (2048 - p[i]) >>> 5;
      return 0;
    }
    this.range = (this.range - bound) >>> 0;
    this.code = (this.code - bound) >>> 0;
    p[i] -= p[i] >>> 5;
    return 1;
  }
  tree(p, base, bits) {
    let m = 1;
    for (let i = 0; i < bits; i++) m = (m << 1) | this.bit(p, base + m);
    return m - (1 << bits);
  }
  reverse(p, base, bits) {
    let m = 1, sym = 0;
    for (let i = 0; i < bits; i++) {
      const b = this.bit(p, base + m);
      m = (m << 1) | b;
      sym |= b << i;
    }
    return sym;
  }
  direct(bits) {
    let v = 0;
    for (let i = 0; i < bits; i++) {
      this.norm();
      this.range >>>= 1;
      let b = 0;
      if (this.code >= this.range) { this.code = (this.code - this.range) >>> 0; b = 1; }
      v = v * 2 + b;
    }
    return v;
  }
}

function newLen() {
  return { choice: new Uint16Array(2).fill(1024), low: new Uint16Array(16 * 8).fill(1024),
    mid: new Uint16Array(16 * 8).fill(1024), high: new Uint16Array(256).fill(1024) };
}

class Lzma {
  constructor() { this.lc = 0; this.lp = 0; this.pb = 0; this.out = []; }
  setProps(p) {
    if (p > 224) throw new Error("xz: bad LZMA properties");
    this.pb = Math.floor(p / 45);
    this.lp = Math.floor((p % 45) / 9);
    this.lc = p % 9;
    if (this.lc + this.lp > 4) throw new Error("xz: bad LZMA2 properties");
  }
  reset() {
    this.state = 0;
    this.reps = [0, 0, 0, 0];
    this.isMatch = new Uint16Array(192).fill(1024);
    this.isRep = new Uint16Array(12).fill(1024);
    this.isRepG0 = new Uint16Array(12).fill(1024);
    this.isRepG1 = new Uint16Array(12).fill(1024);
    this.isRepG2 = new Uint16Array(12).fill(1024);
    this.isRep0Long = new Uint16Array(192).fill(1024);
    this.distSlot = new Uint16Array(4 * 64).fill(1024);
    this.distSpecial = new Uint16Array(115).fill(1024);
    this.distAlign = new Uint16Array(16).fill(1024);
    this.matchLen = newLen();
    this.repLen = newLen();
    this.literal = new Uint16Array(0x300 << (this.lc + this.lp)).fill(1024);
  }
  len(rc, L, posState) {
    if (!rc.bit(L.choice, 0)) return rc.tree(L.low, posState * 8, 3);
    if (!rc.bit(L.choice, 1)) return 8 + rc.tree(L.mid, posState * 8, 3);
    return 16 + rc.tree(L.high, 0, 8);
  }
  dist(rc, len) {
    const lenState = Math.min(len, 3);
    const slot = rc.tree(this.distSlot, lenState * 64, 6);
    if (slot < 4) return slot;
    const n = (slot >>> 1) - 1;
    let d = (2 | (slot & 1)) * 2 ** n;
    if (slot < 14) return d + rc.reverse(this.distSpecial, d - slot, n);
    d += rc.direct(n - 4) * 16;
    return d + rc.reverse(this.distAlign, 0, 4);
  }
  // Decode one LZMA2 chunk of `size` output bytes
  chunk(rc, size) {
    const out = this.out;
    const end = out.length + size;
    const pbMask = (1 << this.pb) - 1, lpMask = (1 << this.lp) - 1;
    while (out.length < end) {
      const pos = out.length;
      const posState = pos & pbMask;
      const s = this.state;
      if (!rc.bit(this.isMatch, (s << 4) + posState)) {
        const prev = pos ? out[pos - 1] : 0;
        const base = 0x300 * (((pos & lpMask) << this.lc) + (prev >>> (8 - this.lc)));
        let sym = 1;
        if (s < 7) {
          while (sym < 0x100) sym = (sym << 1) | rc.bit(this.literal, base + sym);
        } else {
          let matchByte = out[pos - this.reps[0] - 1];
          let offset = 0x100;
          while (sym < 0x100) {
            matchByte <<= 1;
            const matchBit = matchByte & offset;
            if (rc.bit(this.literal, base + offset + matchBit + sym)) {
              sym = (sym << 1) | 1;
              offset &= matchBit;
            } else {
              sym <<= 1;
              offset &= ~matchBit;
            }
          }
        }
        out.push(sym & 0xff);
        this.state = s < 4 ? 0 : s < 10 ? s - 3 : s - 6;
        continue;
      }
      let len;
      if (!rc.bit(this.isRep, s)) {
        this.reps = [0, this.reps[0], this.reps[1], this.reps[2]];
        len = this.len(rc, this.matchLen, posState);
        this.state = s < 7 ? 7 : 10;
        const d = this.dist(rc, len);
        if (d === 0xffffffff) throw new Error("xz: unexpected end marker");
        this.reps[0] = d;
      } else {
        if (!rc.bit(this.isRepG0, s)) {
          if (!rc.bit(this.isRep0Long, (s << 4) + posState)) {
            this.state = s < 7 ? 9 : 11;
            if (this.reps[0] >= pos) throw new Error("xz: bad distance");
            out.push(out[pos - this.reps[0] - 1]);
            continue;
          }
        } else {
          let d;
          if (!rc.bit(this.isRepG1, s)) {
            d = this.reps[1];
          } else {
            if (!rc.bit(this.isRepG2, s)) {
              d = this.reps[2];
            } else {
              d = this.reps[3];
              this.reps[3] = this.reps[2];
            }
            this.reps[2] = this.reps[1];
          }
          this.reps[1] = this.reps[0];
          this.reps[0] = d;
        }
        len = this.len(rc, this.repLen, posState);
        this.state = s < 7 ? 8 : 11;
      }
      const d = this.reps[0];
      if (d >= out.length) throw new Error("xz: bad distance");
      const n = Math.min(len + 2, end - out.length);
      for (let i = 0; i < n; i++) out.push(out[out.length - d - 1]);
    }
  }
}

// Decode the LZMA2 chunks of one xz block starting at r.pos
function lzma2(r, maxOut) {
  const lz = new Lzma();
  let havePropsAndState = false;
  for (;;) {
    const ctrl = r.byte();
    if (ctrl === 0) return Uint8Array.from(lz.out);
    if (ctrl === 1 || ctrl === 2) {
      const size = ((r.byte() << 8) | r.byte()) + 1;
      for (let i = 0; i < size; i++) lz.out.push(r.byte());
    } else if (ctrl >= 0x80) {
      const size = (ctrl & 0x1f) * 65536 + ((r.byte() << 8) | r.byte()) + 1;
      const packed = ((r.byte() << 8) | r.byte()) + 1;
      const reset = (ctrl >>> 5) & 3;
      if (reset >= 2) lz.setProps(r.byte());
      if (reset >= 1) { lz.reset(); havePropsAndState = true; }
      if (!havePropsAndState) throw new Error("xz: LZMA chunk before any reset");
      const start = r.pos;
      const rc = new RangeDecoder(r, packed);
      lz.chunk(rc, size);
      r.pos = start + packed;
    } else {
      throw new Error("xz: bad LZMA2 chunk");
    }
    if (lz.out.length > maxOut) throw new Error("xz: too big");
  }
}

// Decode the first block of an .xz stream that starts at `start` in `buf`.
export function xzDecode(buf, start = 0, maxOut = 1 << 20) {
  const r = new Reader(buf, start);
  for (const m of MAGIC) if (r.byte() !== m) throw new Error("xz: not an xz stream");
  r.pos += 6; // stream flags + CRC32
  const hdrStart = r.pos;
  const hdrSize = (r.byte() + 1) * 4;
  if (hdrSize === 4) return new Uint8Array(0); // index straight away: empty stream
  const flags = r.byte();
  const nFilters = (flags & 3) + 1;
  if (flags & 0x40) r.varint();
  if (flags & 0x80) r.varint();
  for (let i = 0; i < nFilters; i++) {
    const id = r.varint();
    const propSize = r.varint();
    if (i !== nFilters - 1 || id !== 0x21) throw new Error("xz: only plain LZMA2 is supported");
    r.pos += propSize;
  }
  r.pos = hdrStart + hdrSize;
  return lzma2(r, maxOut);
}

export function findXz(buf, from = 0) {
  outer: for (let i = from; i + 6 <= buf.length; i++) {
    for (let j = 0; j < 6; j++) if (buf[i + j] !== MAGIC[j]) continue outer;
    return i;
  }
  return -1;
}
