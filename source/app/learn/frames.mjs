// One kind of message, for app/learn: finding out what every byte of it is
// (explain) and building it again for any image (build). Both use the same
// description, so what was learned is exactly what is sent.
//
// A message is: head (p bytes), data (up to S image bytes), rest (R bytes),
// and maybe padding when the last piece of the image is shorter:
//   mode "A"  the rest stays at the end of the message, padding before it
//   mode "B"  the rest follows the data directly, padding after it
//   mode "C"  the message itself is shorter
// Positions in a description count head and rest only ("canonical").
//
// A description: { L, p, S, R, mode, pad, inv, base, fields, sums, dsums,
//   echo, params } where
//   fields  numbers that follow from where we are: { at, w, be, alts: [{ v, m, a }] }
//           value = a + m * v. Every alternative fits the recording; they must
//           agree for the new image too, or nothing is sent.
//   sums    check numbers over the message itself
//   dsums   check numbers over a part of the image (a page, all so far)
//   echo    bytes copied from an earlier answer of the device
//   params  check numbers over the whole image, filled in from learn.mjs
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { FNS, INITS, XOROUTS, evalSum, fnOf, getN, imageRules, mod, putN } from "./sums.mjs";
import { LearnError, hx, unhx } from "./trace.mjs";

//--------------------------------------------------------------------+
// Where we are, as named numbers
//--------------------------------------------------------------------+
// c: { f, n, seq, g, k, j, from, to, N, S } (f = place in the image, n = bytes
// here, seq = which piece, g = which message, k = which turn of a small loop,
// j = which piece inside its page)
const DIVS = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384];
export function valueOf(name, c) {
  const m = /^([a-z]+1?)(?:\/(\d+)|:(\d+))?$/.exec(name);
  const d = m[2] ? +m[2] : 0, q = m[3] ? +m[3] : 0;
  let v;
  switch (m[1]) {
    case "f": v = c.f; break;
    case "seq": v = c.seq; break;
    case "g": v = c.g; break;
    case "k": v = c.k; break;
    case "n": v = c.n; break;
    case "j": v = c.j; break;
    case "end": v = c.f + c.n; break;
    case "rem": v = c.to - c.f; break;
    case "rem1": v = c.to - c.f - c.n; break;
    case "left": v = c.N - c.seq; break;
    case "page": v = Math.floor((c.f - c.from) / q); break;
    case "off": v = (c.f - c.from) % q; break;
    case "last": v = c.f + c.n >= c.to || (q && (c.f + c.n - c.from) % q === 0) ? 1 : 0; break;
    case "first": v = c.f === c.from || (q && (c.f - c.from) % q === 0) ? 1 : 0; break;
    default: return null;
  }
  if (v == null || Number.isNaN(v)) return null;
  if (d) { if (v % d) return null; v /= d; }
  return v;
}
const isBool = (n) => /^(last|first)/.test(n);
const isLinear = (n) => n === "seq" || n === "g" || n === "k" || n === "j" || n === "left";

export function varNames(ctx, periods = []) {
  const names = ["f", "seq", "g", "k", "j", "n", "end", "rem", "rem1", "left"];
  const ds = [...new Set([ctx.S, ...DIVS])].filter((d) => d > 1);
  for (const d of ds) names.push(`f/${d}`);
  for (const d of ds) names.push(`end/${d}`, `rem/${d}`, `rem1/${d}`, `n/${d}`);
  for (const q of [...new Set([...periods, 256, 512, 1024, 2048, 4096])].filter((x) => x > 1)) {
    names.push(`page:${q}`, `off:${q}`);
    names.push(`last:${q}`, `first:${q}`);
  }
  names.push("last", "first");
  return [...new Set(names)];
}

export function evalField(fd, c) {
  let r = null;
  for (const x of fd.alts) {
    const v = valueOf(x.v, c);
    if (v == null) continue;
    const y = mod(x.a + x.m * v, fd.w);
    if (r == null) r = y;
    else if (r !== y) throw new LearnError(`a number in the message could be "${sayVar(fd.alts[0].v)}" or "${sayVar(x.v)}": the recording fits both, and they differ for this file`, "ambiguous");
  }
  if (r == null) throw new LearnError("a number in the message can't be worked out for this file's size", "ambiguous");
  return r;
}
const SAY = { f: "place in the file", seq: "piece number", g: "message number", k: "turn", j: "piece in its page", n: "length", end: "end of this piece", rem: "bytes left", rem1: "bytes left after it", left: "pieces left", page: "page number", off: "place in the page", last: "last-piece mark", first: "first-piece mark" };
export const sayVar = (v) => SAY[/^[a-z]+1?/.exec(v)[0]] || v;

//--------------------------------------------------------------------+
// Layout
//--------------------------------------------------------------------+
export const posOf = (tp, i, n) => (i < tp.p ? i : i + (tp.mode === "A" ? tp.S : n));
export const lenOf = (tp, n) => (tp.mode === "C" ? tp.p + n + tp.R : tp.L);
function canonical(tp, b, n) {
  const h = new Uint8Array(tp.p + tp.R);
  for (let i = 0; i < h.length; i++) h[i] = b[posOf(tp, i, n)];
  return h;
}
function padRange(tp, n) { return tp.mode === "A" ? [tp.p + n, tp.p + tp.S] : tp.mode === "B" ? [tp.p + n + tp.R, tp.L] : [0, 0]; }

// The bytes a check number covers
export function covered(tp, r, b, n) {
  const at = posOf(tp, r.at, n), w = fnOf(r.fn).w;
  const from = r.from, to = r.to === "at" ? at : r.to === "dend" ? tp.p + n : r.to === "dmax" ? Math.min(b.length, tp.p + tp.S) : b.length;
  if (at >= from && at < to) {
    if (r.own === "zero") { const x = b.slice(from, to); x.fill(0, at - from, Math.min(at - from + w, x.length)); return x; }
    const x = new Uint8Array(to - from - Math.min(w, to - at));
    x.set(b.subarray(from, at)); x.set(b.subarray(Math.min(to, at + w), to), at - from);
    return x;
  }
  return b.subarray(from, Math.max(from, to));
}

// A part of the image a check number between messages can be about
export function dataPart(scope, c, img) {
  const [k, q] = scope.split(":");
  const lim = (a) => Math.max(0, Math.min(img.length, a));
  switch (k) {
    case "prev": return img.subarray(lim(Math.max(c.from, c.f - (+q || 0))), lim(c.f));
    case "prevpage": { const s = c.from + Math.floor((c.f - 1 - c.from) / +q) * +q; return img.subarray(lim(s), lim(c.f)); }
    case "next": return img.subarray(lim(c.f), lim(c.f + +q));
    case "cum": return img.subarray(lim(c.from), lim(c.f + (c.n || 0)));
    case "self": return img.subarray(lim(c.f), lim(c.f + (c.n || 0)));
    default: throw new LearnError(`unknown part "${scope}"`);
  }
}

//--------------------------------------------------------------------+
// Building
//--------------------------------------------------------------------+
// more: { hist: past answers (newest last), prev: this kind's previous message,
//         param: (rule, w) => number }
export function build(tp, c, img, more = {}) {
  const n = tp.S ? c.n : 0;
  const b = new Uint8Array(lenOf(tp, n));
  const base = tp._base || Object.defineProperty(tp, "_base", { value: unhx(tp.base), enumerable: false })._base;
  if (tp.S) {
    const [a, z] = padRange(tp, n);
    if (z > a) {
      if (tp.pad == null) throw new LearnError("the last piece of this file is shorter than any in the recording, and what fills the message up is not known", "size");
      if (tp.pad === "stale") { if (more.prev) b.set(more.prev.subarray(a, z), a); }
      else b.fill(tp.pad, a, z);
    }
  }
  for (let i = 0; i < base.length; i++) b[posOf(tp, i, n)] = base[i];
  if (tp.S) for (let i = 0; i < n; i++) b[tp.p + i] = tp.inv ? img[c.f + i] ^ 0xff : img[c.f + i];
  for (const x of tp.fields || []) putN(b, posOf(tp, x.at, n), x.w, x.be, evalField(x, c));
  for (const x of tp.dsums || []) putN(b, posOf(tp, x.at, n), x.w, x.be, evalSum(x, dataPart(x.scope, c, img)));
  for (const x of tp.params || []) putN(b, posOf(tp, x.at, n), x.w, x.be, more.param(x));
  for (const x of tp.echo || []) {
    const h = more.hist, a = h && h[x.abs != null ? x.abs : h.length - x.back];
    if (!a || a.length < x.j + x.n) throw new LearnError("the keyboard's earlier answer, which this message has to repeat, is not there", "answer");
    for (let i = 0; i < x.n; i++) b[posOf(tp, x.at + i, n)] = a[x.j + i];
  }
  for (const r of tp.sums || []) putN(b, posOf(tp, r.at, n), r.w, r.be, evalSum(r, covered(tp, r, b, n)));
  return b;
}

//--------------------------------------------------------------------+
// Explaining
//--------------------------------------------------------------------+
const STD = (w) => [0, 2 ** (8 * w) - 1];

// frames: [{ b, c, n, hist, sent }]; tp0: { L, p, S, R }.
// want.left: give back unexplained positions instead of failing (answers)
export function explain(frames, tp0, img, { names, dscopes = [], prefer = [] } = {}) {
  const short = tp0.S ? frames.filter((x) => x.n < tp0.S) : [];
  let modes = ["A"];
  if (short.length) {
    if (short.every((x) => x.b.length === tp0.L)) modes = tp0.R ? ["A", "B"] : ["A"];
    else if (short.every((x) => x.b.length === tp0.L - tp0.S + x.n)) modes = ["C"];
    else throw new LearnError("the data messages change length in a way that follows no rule", "layout");
  }
  let best = null;
  for (const mode of modes) {
    const tp = { ...tp0, mode };
    const r = explainMode(frames, tp, img, names, dscopes, prefer);
    if (!best || r.left.length < best.left.length) best = r;
    if (!r.left.length) break;
  }
  // what fills up the short ones
  if (short.length && best.tp.mode !== "C") {
    let fill = null, okFill = true, stale = true;
    frames.forEach((x, i) => {
      if (x.n >= tp0.S) return;
      const [a, z] = padRange(best.tp, x.n);
      for (let k = a; k < z; k++) {
        if (fill == null) fill = x.b[k];
        if (x.b[k] !== fill) okFill = false;
        if (!i || x.b[k] !== frames[i - 1].b[k]) stale = false;
      }
    });
    if (okFill) best.tp.pad = fill ?? 0;
    else if (stale) best.tp.pad = "stale";
    else throw new LearnError("the filler after the last piece of the file follows no rule", "layout");
  }
  return best;
}

function explainMode(frames, tp, img, names, dscopes, prefer) {
  const H = frames.map((x) => canonical(tp, x.b, x.n));
  const m = frames.length, len = tp.p + tp.R;
  const base = H[0].slice();
  let left = [];
  for (let i = 0; i < len; i++) for (let k = 1; k < m; k++) if (H[k][i] !== base[i]) { left.push(i); break; }
  const distinct = new Set(frames.slice(0, 64).map((x) => hx(x.b))).size;
  const fields = [], echo = [];
  // numbers
  if (left.length && names) {
    const mats = new Map();
    for (const nm of names) {
      const a = new Float64Array(m);
      let good = true, varies = false;
      for (let k = 0; k < m; k++) { const v = valueOf(nm, frames[k].c); if (v == null) { good = false; break; } a[k] = v; if (v !== a[0]) varies = true; }
      if (good && varies) mats.set(nm, a);
    }
    const taken = new Set();
    for (let s; (s = left.find((v) => !taken.has(v))) != null;) {
      const tries = [];
      for (const w of [1, 2, 3, 4]) for (let at = s - w + 1; at <= s; at++) for (const be of w === 1 ? [false] : [false, true]) {
        if (at < 0 || at + w > len || (at < tp.p && at + w > tp.p)) continue;
        let bad = false, cover = 0;
        for (let i = at; i < at + w; i++) { if (taken.has(i)) bad = true; if (left.includes(i)) cover++; }
        if (!bad) tries.push({ at, w, be, cover });
      }
      // the data messages have a number right there: read it the same way
      const like = (t) => (prefer.some((f) => f.at === t.at && f.w === t.w && f.be === t.be) ? 1 : 0);
      tries.sort((a, b) => like(b) - like(a) || b.cover - a.cover || a.w - b.w);
      let hit = null;
      for (const t of tries) {
        const v = new Float64Array(m);
        for (let k = 0; k < m; k++) v[k] = getN(H[k], t.at, t.w, t.be);
        const alts = fitNumber(v, mats, t.w);
        // a one-byte number that takes two values fits half the marks there are: only good with samples
        if (alts.length && (distinct > 2 || alts.some((a) => !isBool(a.v) && !isLinear(a.v)))) { hit = { at: t.at, w: t.w, be: t.be, alts }; break; }
      }
      if (hit) { fields.push(hit); for (let i = hit.at; i < hit.at + hit.w; i++) taken.add(i); left = left.filter((i) => i < hit.at || i >= hit.at + hit.w); }
      else taken.add(s);
    }
  }
  // bytes the device said earlier
  if (left.length && frames.every((x) => x.hist?.length)) {
    for (const i of [...left]) {
      if (echo.some((e) => i >= e.at && i < e.at + e.n)) continue;
      let hit = null;
      for (let back = 1; back <= 3 && !hit; back++) {
        const A = frames.map((x) => x.hist[x.hist.length - back]);
        if (A.some((a) => !a)) break;
        const max = Math.min(...A.map((a) => a.length));
        for (let j = 0; j < max; j++) if (H.every((h, k) => h[i] === A[k][j])) {
          let n = 1;
          while (i + n < len && left.includes(i + n) && j + n < max && H.every((h, k) => h[i + n] === A[k][j + n])) n++;
          if (!hit || n > hit.n) hit = { at: i, n, back, j };
        }
      }
      if (hit && m >= 3) echo.push(hit);
    }
    left = left.filter((i) => !echo.some((e) => i >= e.at && i < e.at + e.n));
  }
  const sums = [], dsums = [];
  const edge = (i) => (i >= len - 4 && !left.includes(len - 5) ? 1 : 0);      // the end of a message is where its own check number usually is
  const order = [...left].sort((a, b) => edge(b) - edge(a) || a - b);
  for (const i of left.length > (tp.S >= 256 ? 12 : 48) ? [] : order) {      // more than that is not a check number
    if (!left.includes(i)) continue;
    let run = 1; while (left.includes(i + run) && edge(i + run) === edge(i)) run++;
    // over a part of the file first: when a message adds up to a constant, any of its bytes looks like a sum of the others
    let hit = dscopes.length && img && findDataSum(frames, tp, H, i, run, distinct, img, dscopes);
    if (hit) dsums.push(hit);
    else if ((hit = findSum(frames, tp, H, i, run, distinct))) {
      const cov = (r, at) => { const q = posOf(tp, at, frames[0].n), end = r.to === "at" ? posOf(tp, r.at, frames[0].n) : r.to === "dend" || r.to === "dmax" ? tp.p + tp.S : Infinity; return q >= r.from && q < end; };
      if (sums.some((r) => cov(r, hit.at) && cov(hit, r.at))) hit = null; else sums.push(hit);
    }
    if (hit?.w === 1 && fnOf(hit.fn).kind === "add") widen(hit);
    if (hit) left = left.filter((v) => v < hit.at || v >= hit.at + hit.w);
  }
  // the low byte of a 16-bit sum whose high byte never changed here
  function widen(h) {
    for (const [at, be] of [[h.at, false], [h.at - 1, true]]) {
      if (at < 0 || at + 2 > len || (at < tp.p && at + 2 > tp.p)) continue;
      const r = { ...h, fn: "add2", w: 2, at, be };
      // the high byte was counted as one of the bytes before: the constant that left goes away
      for (const k of [0, 65535]) { r.k = k; if (h.scope ? frames.every((x, i) => evalSum(r, dataPart(r.scope, x.c, img)) === getN(H[i], at, 2, be)) : frames.every((x, i) => evalSum(r, covered(tp, r, x.b, x.n)) === getN(H[i], at, 2, be))) {
        // both ways fit: two bytes it is, unless the other messages say one
        if (!h.scope && (h.k === 0 || h.k === 255 || h.k == null) && base[be ? at : at + 1] === 0 && !h.kl) h.or = { fn: "add2", w: 2, at, be, k }; else Object.assign(h, r);
        return;
      } }
    }
  }
  for (const x of [...fields, ...sums, ...dsums]) for (let i = x.at; i < x.at + x.w; i++) base[i] = 0;
  for (const e of echo) for (let i = e.at; i < e.at + e.n; i++) base[i] = 0;
  for (const i of left) base[i] = 0;
  return { tp: { ...tp, base: hx(base), fields, sums, dsums, echo }, left };
}

function fitNumber(v, mats, w) {
  const alts = [], m = v.length;
  let i1 = -1;
  for (const [name, x] of mats) {
    let mul = 1;
    if (isBool(name) || isLinear(name)) {
      i1 = 1; while (i1 < m && x[i1] === x[0]) i1++;
      const dx = x[i1] - x[0];
      let dv = v[i1] - v[0];
      if (dv % dx) continue;
      mul = dv / dx;
      if (!isBool(name)) {
        const half = 2 ** (8 * w - 1);
        if (mul > half) mul -= 2 * half; else if (mul < -half) mul += 2 * half;
      }
      if (mul === 0) continue;
      if (Math.abs(mul) > 0x100000) continue;
    }
    const a = mod(v[0] - mul * x[0], w);
    let good = true;
    for (let k = 1; k < m; k++) if (v[k] !== mod(a + mul * x[k], w)) { good = false; break; }
    if (good) alts.push({ v: name, m: mul, a });
    if (alts.length >= 24) break;
  }
  return alts;
}

const rightK = (r, w) => (r.k == null || STD(w).includes(r.k) ? 8 * w : 0);
export function findSum(frames, tp, H, s, run, distinct) {
  const len = tp.p + tp.R, m = frames.length;
  let odd = null;                                // a rule with a constant of its own: only when no usual one fits
  const froms = [];
  for (let i = 0; i <= Math.min(tp.p, 24); i++) froms.push(i);
  if (tp.p > 24) froms.push(tp.p);
  const tos = !tp.S ? ["at", "end"] : tp.R || frames.some((x) => x.n < tp.S) ? ["at", "dend", "dmax", "end"] : ["at", "dend"];
  // two messages of one length that differ in the number, for a quick no
  const v = (k, at, w, be) => getN(H[k], at, w, be);
  const order = [...FNS].sort((a, b) => Math.abs(a.w - run) - Math.abs(b.w - run));
  for (const f of order) for (const be of f.w === 1 ? [false] : [false, true]) for (const at of f.w > run ? [s, s - f.w + run] : [s]) {
    if (at < 0 || at + f.w > len || (at < tp.p && at + f.w > tp.p)) continue;
    if (f.kind === "or" && m < 4) continue;
    for (const own of f.kind === "crc" ? ["skip", "zero"] : ["skip"]) for (const to of tos) for (const from of froms) {
      const r = { at, w: f.w, be, fn: f.id, from, to, own };
      const p0 = posOf(tp, at, frames[0].n);
      if (own === "zero" && !(p0 >= from && to !== "at")) continue;
      if (p0 < from && p0 + f.w > from) continue;              // it would be a sum of itself
      const b0 = covered(tp, r, frames[0].b, frames[0].n);
      if (b0.length < 2) continue;
      const v0 = v(0, at, f.w, be);
      const test = (rule) => { for (let k = 0; k < m; k++) if (evalSum(rule, covered(tp, r, frames[k].b, frames[k].n)) !== v(k, at, f.w, be)) return false; return true; };
      if (f.kind === "add") {
        for (const neg of [false, true]) {
          const k = mod(v0 + (neg ? 1 : -1) * f.f(b0), f.w);
          const rule = { ...r, neg, k };
          if ((distinct - 1) * 8 * f.w + rightK(rule, f.w) >= 22 && (rightK(rule, f.w) || !odd) && test(rule)) { if (rightK(rule, f.w)) return rule; odd = rule; }
        }
      } else if (f.kind === "xor") {
        const rule = { ...r, k: (v0 ^ f.f(b0)) >>> 0 };
        if ((distinct - 1) * 8 * f.w + rightK(rule, f.w) >= 22 && (rightK(rule, f.w) || !odd) && test(rule)) { if (rightK(rule, f.w)) return rule; odd = rule; }
      } else if (f.kind === "crc") {
        const c0 = f.f(b0, 0);
        const same = frames.findIndex((x, k) => k && covered(tp, r, x.b, x.n).length === b0.length && v(k, at, f.w, be) !== v0);
        if (same > 0 && ((c0 ^ f.f(covered(tp, r, frames[same].b, frames[same].n), 0)) >>> 0) !== ((v0 ^ v(same, at, f.w, be)) >>> 0)) continue;
        for (const init of INITS[f.w]) for (const x of XOROUTS[f.w]) { const rule = { ...r, init, x }; if (distinct * 8 * f.w >= 22 && test(rule)) return rule; }
        const kl = {};
        let good = !odd && (distinct - 1) * 8 * f.w >= 24;
        for (let k = 0; k < m && good; k++) {
          const d = covered(tp, r, frames[k].b, frames[k].n), key = (f.f(d, 0) ^ v(k, at, f.w, be)) >>> 0;
          if (kl[d.length] == null) kl[d.length] = key; else if (kl[d.length] !== key) good = false;
        }
        if (good && Object.keys(kl).length < distinct - 1) odd = { ...r, kl };
      } else if (distinct * 8 * f.w >= 22 && test(r)) return r;
    }
  }
  return odd;
}

function findDataSum(frames, tp, H, s, run, distinct, img, scopes) {
  const len = tp.p + tp.R, m = frames.length;
  for (const scope of scopes) for (const rule0 of imageRules()) {
    const w = fnOf(rule0.fn).w;
    if (distinct * 8 * w < 22) continue;
    for (const be of w === 1 ? [false] : [false, true]) for (const at of w > run ? [s, s - w + run] : [s]) {
      if (at < 0 || at + w > len || (at < tp.p && at + w > tp.p)) continue;
      const rule = { at, w, be, scope, ...rule0 };
      let good = true;
      for (let k = 0; k < m && good; k++) good = evalSum(rule, dataPart(scope, frames[k].c, img)) === getN(H[k], at, w, be);
      if (good) return rule;
    }
  }
  return null;
}
