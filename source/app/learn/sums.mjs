// Check numbers for app/learn: every common way an updater adds up bytes, as
// one list the learner can try and the player can work out again. Nothing in
// here knows any brand.
//
// A function id is a short string that also goes into the saved template:
//   add1 add2 add3 add4   byte sum, 8/16/24/32 bits
//   w2le w2be w4le        sum of 16/32-bit words
//   xor1 xor2 xor4        XOR of bytes / 16-bit / 32-bit words
//   or1                   OR of bytes
//   crc:<bits>:<poly>:<r|n>[w]   CRC, reflected or not; w = fed as 32-bit
//                         little-endian words, top byte first (STM32 block)
//   xm24                  the XMEGA-style CRC-24 over 16-bit words
//   fl2 / ad4             Fletcher-16 / Adler-32
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

export const mod = (v, w) => { const m = 2 ** (8 * w); const r = v % m; return r < 0 ? r + m : r; };
export function getN(b, o, w, be) { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + b[o + (be ? i : w - 1 - i)]; return v; }
export function putN(b, o, w, be, v) { for (let i = 0; i < w; i++) { b[o + (be ? w - 1 - i : i)] = v % 256; v = Math.floor(v / 256); } }

const TABLES = new Map();
function crcTable(bits, poly, refl) {
  const key = `${bits}:${poly}:${refl}`;
  let t = TABLES.get(key);
  if (t) return t;
  t = new Uint32Array(256);
  if (refl) {
    let rp = 0;
    for (let i = 0; i < bits; i++) if ((poly >>> i) & 1) rp |= 1 << (bits - 1 - i);
    rp >>>= 0;
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (rp ^ (c >>> 1)) >>> 0 : c >>> 1; t[n] = c; }
  } else {
    const up = (poly << (32 - bits)) >>> 0;
    for (let n = 0; n < 256; n++) { let c = (n << 24) >>> 0; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? ((c << 1) ^ up) >>> 0 : (c << 1) >>> 0; t[n] = c; }
  }
  TABLES.set(key, t);
  return t;
}
function reflect(v, bits) { let r = 0; for (let i = 0; i < bits; i++) if ((v >>> i) & 1) r |= 1 << (bits - 1 - i); return r >>> 0; }

// CRC with a start value (given the plain, not reflected, way) and no final XOR
function crcRun(b, bits, poly, refl, init, words) {
  const t = crcTable(bits, poly, refl);
  const n = b.length;
  if (refl) {
    let c = reflect(init, bits);
    if (words) for (let i = 0; i < n; i++) c = t[(c ^ b[(i & ~3) + 3 - (i & 3)]) & 255] ^ (c >>> 8);
    else for (let i = 0; i < n; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8);
    return c >>> 0;
  }
  let c = (init << (32 - bits)) >>> 0;
  if (words) for (let i = 0; i < n; i++) c = (t[(c >>> 24) ^ (b[(i & ~3) + 3 - (i & 3)] ?? 0xff)] ^ (c << 8)) >>> 0;
  else for (let i = 0; i < n; i++) c = (t[(c >>> 24) ^ b[i]] ^ (c << 8)) >>> 0;
  return c >>> (32 - bits);
}

// Plain functions: the number over the bytes, before any constant
const PLAIN = {
  add1: { w: 1, kind: "add", f: (b) => sum(b) & 255 },
  add2: { w: 2, kind: "add", f: (b) => sum(b) & 0xffff },
  add3: { w: 3, kind: "add", f: (b) => sum(b) & 0xffffff },
  add4: { w: 4, kind: "add", f: (b) => sum(b) >>> 0 },
  w2le: { w: 2, kind: "add", f: (b) => { let s = 0; for (let i = 0; i < b.length; i += 2) s = (s + b[i] + ((b[i + 1] || 0) << 8)) & 0xffff; return s; } },
  w2be: { w: 2, kind: "add", f: (b) => { let s = 0; for (let i = 0; i < b.length; i += 2) s = (s + (b[i] << 8) + (b[i + 1] || 0)) & 0xffff; return s; } },
  w4le: { w: 4, kind: "add", f: (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (b[i] | ((b[i + 1] || 0) << 8) | ((b[i + 2] || 0) << 16)) + (b[i + 3] || 0) * 16777216) % 4294967296; return s; } },
  xor1: { w: 1, kind: "xor", f: (b) => { let s = 0; for (let i = 0; i < b.length; i++) s ^= b[i]; return s; } },
  xor2: { w: 2, kind: "xor", f: (b) => { let s = 0; for (let i = 0; i < b.length; i++) s ^= b[i] << (8 * (i & 1)); return s; } },
  xor4: { w: 4, kind: "xor", f: (b) => { let s = 0; for (let i = 0; i < b.length; i++) s ^= b[i] << (8 * (i & 3)); return s >>> 0; } },
  or1: { w: 1, kind: "or", f: (b) => { let s = 0; for (let i = 0; i < b.length; i++) s |= b[i]; return s; } },
  xm24: { w: 3, kind: "fix", f: (b) => { let c = 0; for (let i = 0; i < b.length; i += 2) { const w = b[i] | ((b[i + 1] || 0) << 8); c = (((c << 1) & 0xfffffe) ^ w ^ (c & 0x800000 ? 0x80001b : 0)) & 0xffffff; } return c; } },
  fl2: { w: 2, kind: "fix", f: (b) => { let a = 0, c = 0; for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 255; c = (c + a) % 255; } return (c << 8) | a; } },
  ad4: { w: 4, kind: "fix", f: (b) => { let a = 1, c = 0; for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 65521; c = (c + a) % 65521; } return (c * 65536 + a) >>> 0; } },
};
function sum(b) { let s = 0; for (let i = 0; i < b.length; i++) s += b[i]; return s; }

const CRCS = [
  [8, 0x07, 0], [8, 0x07, 1], [8, 0x31, 0], [8, 0x31, 1], [8, 0x1d, 0], [8, 0x9b, 1], [8, 0xd5, 0], [8, 0x2f, 0],
  [16, 0x1021, 0], [16, 0x1021, 1], [16, 0x8005, 0], [16, 0x8005, 1], [16, 0x3d65, 0], [16, 0x3d65, 1], [16, 0x8bb7, 0], [16, 0xc867, 0], [16, 0xa097, 0],
  [32, 0x04c11db7, 0], [32, 0x04c11db7, 1], [32, 0x1edc6f41, 1], [32, 0x1edc6f41, 0], [32, 0x741b8cd7, 1], [32, 0x814141ab, 0],
];
const FN = new Map();
for (const [id, s] of Object.entries(PLAIN)) FN.set(id, { id, ...s });
for (const [bits, poly, refl] of CRCS) for (const words of bits === 32 ? [false, true] : [false]) {
  const id = `crc:${bits}:${poly.toString(16)}:${refl ? "r" : "n"}${words ? "w" : ""}`;
  FN.set(id, { id, w: bits / 8, kind: "crc", f: (b, init = 0) => crcRun(b, bits, poly, !!refl, init, words), words });
}
export const fnOf = (id) => { const f = FN.get(id); if (!f) throw new Error(`unknown check number "${id}"`); return f; };
export const FNS = [...FN.values()];

// The start values and final XORs in use for each CRC width
export const INITS = { 1: [0, 0xff, 0xfd], 2: [0, 0xffff, 0x1d0f, 0x800d, 0xb2aa, 0x84cf], 4: [0, 0xffffffff] };
const WIDE = { ...INITS, 1: [0, 0xff], 2: [0, 0xffff, 0x1d0f] };      // over a whole image
export const XOROUTS = { 1: [0, 0xff, 0x55], 2: [0, 0xffff], 4: [0, 0xffffffff] };

// One whole rule over some bytes: { fn, neg, k, init, x } -> number
// add: k + sum, or k - sum (neg); xor / or: k ^ value; crc: crc(init) ^ x
export function evalSum(r, bytes) {
  const f = fnOf(r.fn), all = 2 ** (8 * f.w);
  if (f.kind === "add") return mod((r.k || 0) + (r.neg ? -1 : 1) * f.f(bytes), f.w);
  if (f.kind === "xor") return ((r.k || 0) ^ f.f(bytes)) >>> 0;
  if (f.kind === "crc") {
    if (r.kl) {                                  // constant known per message length only
      const k = r.kl[bytes.length];
      if (k == null) throw new Error("a check number over a message length the recording never showed");
      return (f.f(bytes, 0) ^ k) >>> 0;
    }
    return ((f.f(bytes, r.init || 0) ^ (r.x || 0)) >>> 0) % all;
  }
  return f.f(bytes);
}

// Every usual rule for a check number over a whole image (no free constant)
export function* imageRules() {
  for (const f of FNS) {
    if (f.id === "or1") continue;
    if (f.kind === "add") {
      yield { fn: f.id }; yield { fn: f.id, neg: true };
      yield { fn: f.id, neg: true, k: 2 ** (8 * f.w) - 1 };
    } else if (f.kind === "xor") { yield { fn: f.id }; yield { fn: f.id, k: 2 ** (8 * f.w) - 1 }; }
    else if (f.kind === "crc") for (const init of WIDE[f.w]) for (const x of XOROUTS[f.w]) yield { fn: f.id, init, x };
    else yield { fn: f.id };
  }
}

// All of them of one width over the same bytes: [[rule, value]]. A CRC's start
// value only adds something that depends on the length, so each CRC runs once.
const ZEROS = new Map();
export function allSums(bytes, w, only = null) {
  const out = [], base = new Map();
  for (const r of imageRules()) {
    const f = fnOf(r.fn);
    if (f.w !== w || (f.words && bytes.length & 3) || (only && !only(r))) continue;
    if (!base.has(r.fn)) base.set(r.fn, f.kind === "crc" ? f.f(bytes, 0) : f.f(bytes));
    const v = base.get(r.fn), all = 2 ** (8 * w);
    if (f.kind === "add") out.push([r, mod((r.k || 0) + (r.neg ? -v : v), w)]);
    else if (f.kind === "xor") out.push([r, ((r.k || 0) ^ v) >>> 0]);
    else if (f.kind === "crc") {
      let z = 0;
      if (r.init) {
        const k = `${r.fn}|${r.init}|${bytes.length}`;
        if (!ZEROS.has(k)) { if (ZEROS.size > 2000) ZEROS.clear(); ZEROS.set(k, f.f(new Uint8Array(bytes.length), r.init)); }
        z = ZEROS.get(k);
      }
      out.push([r, ((v ^ z ^ (r.x || 0)) >>> 0) % all]);
    } else out.push([r, v]);
  }
  return out;
}

const NAMES = { add: "sum", xor: "XOR", or: "OR" };
export function sumName(r) {
  const f = fnOf(r.fn);
  if (f.kind === "crc") { const [, bits, poly] = r.fn.split(":"); return `CRC-${bits} (0x${poly})`; }
  if (NAMES[f.kind]) return `${r.neg ? "negated " : ""}${8 * f.w}-bit ${NAMES[f.kind]}`;
  return { xm24: "CRC-24", fl2: "Fletcher-16", ad4: "Adler-32" }[r.fn] || r.fn;
}
