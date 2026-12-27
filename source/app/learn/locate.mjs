// Where is the firmware in the traffic? For app/learn.
//
//  locateFile(steps, file)  the stock file is known: find its bytes in the
//      messages (plain, or with every bit flipped, as some updaters send them)
//  blindCandidates(steps)   it is not: find the messages that count upwards
//      around a block of changing bytes, and put the blocks together
//
// Both give "carriers" (which message carries which bytes of the image) and
// the passes they form. The image itself is always taken from the traffic.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { getN } from "./sums.mjs";
import { LearnError, same } from "./trace.mjs";

const GRAM = 8;
export const bodyOf = (s) => (s.k === "o" ? s.b : s.a || new Uint8Array(0));
const mode = (arr) => { const m = new Map(); let best, n = 0; for (const v of arr) { const c = (m.get(v) || 0) + 1; m.set(v, c); if (c > n) { n = c; best = v; } } return [best, n]; };
const blank = (b) => { for (let i = 0; i < b.length; i++) if (b[i] !== 0xff) return false; return true; };

// does this stretch say anything about its place (not a row of one value)
const rich = (b, p, n) => { let c = 0; const want = Math.min(8, n >> 1); for (let i = p + 1; i < p + n; i++) if (b[i] !== b[i - 1] && ++c >= want) return true; return false; };

class Index {
  constructor(file) {
    this.file = file; this.need = 16;
    this.bits = Math.max(12, Math.min(20, Math.ceil(Math.log2(file.length + 1))));
    this.head = new Int32Array(1 << this.bits).fill(-1);
    this.next = new Int32Array(file.length);
    for (let i = file.length - GRAM; i >= 0; i--) {
      let flat = true;
      for (let k = 1; k < GRAM && flat; k++) flat = file[i + k] === file[i];
      if (flat) continue;                          // runs of one value say nothing about the place
      const h = this.hash(file, i);
      this.next[i] = this.head[h]; this.head[h] = i;
    }
  }
  hash(b, o, x = 0) {
    let h = 0;
    for (let k = 0; k < GRAM; k++) h = Math.imul(h ^ (b[o + k] ^ x), 0x01000193) ^ (h >>> 15);
    return (h ^ (h >>> 11)) & ((1 << this.bits) - 1);
  }
  // places of b[o..o+8) in the file, at most `max` (null: more)
  find(b, o, x, max = 64) {
    const out = [], f = this.file;
    let steps = 0;
    for (let i = this.head[this.hash(b, o, x)]; i >= 0; i = this.next[i]) {
      if (++steps > 500) return null;
      let k = 0;
      while (k < GRAM && f[i + k] === (b[o + k] ^ x)) k++;
      if (k < GRAM) continue;
      out.push(i);
      if (out.length > max) return null;
    }
    return out;
  }
  // longest run of the file in b, from positions p (list first, then all)
  best(b, x, first, from = 0) {
    let best = null;
    const need = b.length < 24 ? GRAM : Math.min(this.need, b.length);
    const at = (p) => {
      if (p + GRAM > b.length) return;
      let flat = true;
      for (let k = 1; k < GRAM && flat; k++) flat = b[p + k] === b[p];
      if (flat) return;
      const a = this.find(b, p, x);
      if (!a || !a.length) return;
      // the same bytes may be in the file more than once: every place is kept.
      // Copies can only match further back by chance, so the latest start counts
      const all = a.map((f) => {
        let L = GRAM, p0 = p, f0 = f;
        while (p + L < b.length && f + L < this.file.length && (b[p + L] ^ x) === this.file[f + L]) L++;
        while (p0 > from && f0 > 0 && (b[p0 - 1] ^ x) === this.file[f0 - 1]) { p0--; f0--; }
        return { p: p0, f: f0, z: p + L };
      });
      const z = Math.max(...all.map((q) => q.z)), top = all.filter((q) => q.z === z), p0 = Math.max(...top.map((q) => q.p));
      if (!best || z - p0 > best.run) best = { p: p0, f: 0, run: z - p0, fs: top.map((q) => q.f + p0 - q.p) };
      best.f = best.fs[0];
    };
    for (const p of first) { at(p); if (best && best.run >= need) return best; }
    for (let p = from; p + GRAM <= b.length; p++) { at(p); if (best && best.run >= Math.max(need, (b.length - p) / 2)) break; }
    return best && best.run >= need && rich(b, best.p, best.run) ? best : null;
  }
}

export function locateFile(S, file) {
  if (!file || file.length < 256) return null;
  const idx = new Index(file);
  let pick = null;
  for (const need of [16, GRAM]) {
    idx.need = need;
    for (const x of [0, 0xff]) {
    const favour = [], seeds = new Map();
    S.forEach((s, i) => {
      const b = bodyOf(s);
      if (b.length < GRAM) return;
      const r = idx.best(b, x, favour, s.k === "o" ? s.hdr : 0);
      if (!r) return;
      seeds.set(i, { ...r, inv: x === 0xff });
      if (!favour.includes(r.p) && favour.length < 8) favour.push(r.p);
    });
    const bytes = [...seeds.values()].reduce((a, r) => a + r.run, 0);
    if (!pick || bytes > pick.bytes) pick = { seeds, bytes };
  }
    if (pick.seeds.size >= 3 && pick.bytes > file.length * 0.1) break;      // small pieces: look again for shorter matches
  }
  if (pick.seeds.size < 3) return null;
  return carriers(S, pick.seeds, file);
}

const comboOf = (s, r) => `${s.k}|${s.key}|${bodyOf(s).length}|${r.p}`;

// A number in front of the data that says where in the file it goes:
// place = number * m + a for (nearly) all of them
function placeRule(S, g, seeds) {
  const F = g.list.map((i) => [bodyOf(S[i]), seeds.get(i).fs]);
  if (F.length < 2) return null;
  const few = F.length < 8;
  let pick = null;
  all: for (const w of [4, 3, 2]) for (let at = 0; at + w <= g.p; at++) for (const be of [false, true]) for (const m of new Set([1, g.S, 2, 4, 256, 512, 1024])) {
    const v = F.map(([b]) => getN(b, at, w, be));
    if (v.every((x) => x === v[0])) break;
    // a lowest byte that is always the same and not 0 is something else (what the message is)
    if (m > 1 && m < g.S && v[0] % 256 && v.every((x) => x % 256 === v[0] % 256)) continue;
    const cnt = new Map();
    F.forEach(([, fs], q) => { for (const f of fs) { const a = f - v[q] * m; cnt.set(a, (cnt.get(a) || 0) + 1); } });
    let a = null, n = 0; for (const [x, c] of cnt) if (c > n) { n = c; a = x; }
    const hit = new Set(); let hits = 0;
    F.forEach(([, fs], q) => { if (fs.includes(a + v[q] * m)) { hit.add(v[q]); hits++; } });
    if (hit.size < 2 || hit.size < hits * 0.3) continue;
    if (!(n >= F.length * 0.9 && (!few || (w === 4 && m === 1 && n === F.length)))) continue;
    if (!pick || n > pick.n) pick = { at, w, be, m, a, n };
    if (n === F.length) break all;
  }
  if (!pick) return null;
  let { at, w, be, m, a } = pick;
  // the first bytes say what the message is: not part of a place
  const h = S[g.list[0]].hdr || 0;
  while (be && w > 2 && at < h + 3 && F.every(([b]) => b[at] === F[0][0][at])) { a += F[0][0][at] * 256 ** (w - 1) * m; at++; w--; }
  // its top bytes may be the length of the piece that stands next to it
  for (const t of [1, 2]) {
    if (w - t < 2) break;
    const o = be ? at : at + w - t, top = getN(F[0][0], o, t, be);
    if (F.some(([b]) => getN(b, o, t, be) !== top) || ![top, getN(F[0][0], o, t, !be)].some((v) => v >= g.S && v <= g.S + 16)) continue;
    return { at: be ? at + t : at, w: w - t, be, m, a: a + top * 256 ** (w - t) * m };
  }
  return { at, w, be, m, a };
}

function carriers(S, seeds, file) {
  // where the data starts in each kind of message: the usual place wins over
  // runs that start early or late by chance
  const byLen = new Map(), odd = new Map();
  for (const [i, r] of seeds) { const k = `${S[i].k}|${S[i].key}|${bodyOf(S[i]).length}`; (byLen.get(k) || byLen.set(k, []).get(k)).push([i, r]); }
  for (const rs of byLen.values()) {
    const cnt = new Map(); for (const [, r] of rs) cnt.set(r.p, (cnt.get(r.p) || 0) + 1);
    const [top, n] = mode(rs.map(([, r]) => r.p));
    for (const [i, r] of rs) {
      if (r.p === top || !r.fs || cnt.get(r.p) * 4 >= n) continue;
      if (r.p < top && r.p + r.run > top + GRAM) { r.fs = r.fs.map((f) => f + top - r.p); r.f += top - r.p; r.run -= top - r.p; r.p = top; if (!rich(bodyOf(S[i]), r.p, r.run)) seeds.delete(i); } else { odd.set(i, r); seeds.delete(i); }
    }
  }
  // the first message of every block may have a longer head: a layout of its own, seen a few times
  const rare = new Map();
  for (const [i, r] of odd) if (r.run >= 48 && r.fs) { const k = comboOf(S[i], r); (rare.get(k) || rare.set(k, []).get(k)).push([i, r]); }
  for (const l of rare.values()) if (l.length > 1 && new Set(l.map(([, r]) => r.f)).size > 1 && l.every(([, r]) => r.p + r.run >= bodyOf(S[l[0][0]]).length - 8)) for (const [i, r] of l) { seeds.set(i, r); odd.delete(i); }
  // which layouts (channel, length, place of the data) are really used
  const groups = new Map();
  for (const [i, r] of seeds) { const k = comboOf(S[i], r); (groups.get(k) || groups.set(k, []).get(k)).push(i); }
  for (const l of groups.values()) l.sort((x, y) => x - y);
  const main = new Map();
  for (const [k, list] of groups) if (new Set(list.map((i) => seeds.get(i).f)).size >= (list.length >= Math.max(3, seeds.size * 0.01) ? 3 : 2) && (list.length >= Math.max(3, seeds.size * 0.01) || list.every((i) => seeds.get(i).run >= 48))) main.set(k, { list });
  if (!main.size) return null;
  // two kinds of message with the same layout (write, then check): each on its own
  for (const [k, g] of [...main]) {
    const p = seeds.get(g.list[0]).p, h = S[g.list[0]].hdr || 0;
    for (let i = h; i < Math.min(p, h + 4); i++) {
      const by = new Map();
      for (const q of g.list) { const v = bodyOf(S[q])[i]; (by.get(v) || by.set(v, []).get(v)).push(q); }
      for (const [v, l] of [...by]) if (l.length < g.list.length * 0.1) by.delete(v);       // other messages that look like it by chance
      if (by.size < 2 || by.size > 3 || [...by.values()].some((l) => l.length < 3) || [...by.values()].reduce((n, l) => n + l.length, 0) < g.list.length * 0.9) continue;
      const cover = [...by.values()].map((l) => new Set(l.map((q) => seeds.get(q).f)));
      const [a, b] = cover.sort((x, y) => x.size - y.size);
      if ([...a].filter((f) => b.has(f)).length < a.size * 0.5) continue;
      main.delete(k);
      const kept = new Set([...by.values()].flat());
      for (const q of g.list) if (!kept.has(q)) seeds.delete(q);
      for (const [v, l] of by) main.set(`${k}|${v}`, { list: l });
      break;
    }
  }
  for (const g of main.values()) {
    // how many image bytes each carries: the steps between one and the next
    const smp = S[g.list[0]], b0 = bodyOf(smp), r0 = seeds.get(g.list[0]);
    const most = Math.max(...g.list.map((i) => seeds.get(i).run)), d = [];
    for (let q = 1; q < Math.min(600, g.list.length); q++) {
      const A = seeds.get(g.list[q - 1]).fs, B = seeds.get(g.list[q]).fs, v = new Set();
      for (const x of A.slice(0, 16)) for (const y of B) if (y - x > 0 && y - x <= most) v.add(y - x);
      d.push(...v);
    }
    let [s, c] = d.length ? mode(d) : [most, 1];
    for (const v of new Set(d)) if (v > s && d.filter((x) => x === v).length >= Math.max(3, c * 0.2)) s = v;
    s = Math.min(s, b0.length - r0.p);
    // the byte before the data may happen to be the same as in the file: pieces start on whole multiples
    const [ph, pn] = mode(g.list.flatMap((i) => [...new Set(seeds.get(i).fs.map((f) => f % s))]));
    let p = r0.p;
    for (const m of [1, 2, 3, 4]) {
      if (!ph || pn < g.list.length * 0.8) break;
      if (ph + m === s && p + m + s <= b0.length) { p += m; for (const i of g.list) { const r = seeds.get(i); r.p += m; r.f += m; r.run -= m; r.fs = r.fs.map((f) => f + m); } break; }
    }
    Object.assign(g, { k: smp.k, key: smp.key, L: b0.length, p, S: s, inv: r0.inv });
    // messages of another kind that hold a stretch of the file by chance: they differ in
    // a byte that all the others agree on, and the rest of their data is not the file's
    for (let i = 0; i < g.L && g.list.length >= 64; i++) {
      if (i >= g.p && i < g.p + s) continue;
      const [v, n] = mode(g.list.map((q) => bodyOf(S[q])[i]));
      if (n < g.list.length && n >= g.list.length * 0.98) g.list = g.list.filter((q) => bodyOf(S[q])[i] === v || seeds.get(q).run >= s || (seeds.delete(q), false));
    }
    const K = [];
    for (let i = 0; i < g.L; i++) if (i < g.p || i >= g.p + s) { const v = bodyOf(S[g.list[0]])[i]; if (g.list.every((q) => bodyOf(S[q])[i] === v)) K.push([i, v]); }
    g.K = K; g.strong = K.some(([i, v]) => v && i >= (smp.hdr || 0)) || (smp.k !== "o" && K.length > 0);
    g.at = placeRule(S, g, seeds);
    if (g.at) { const top = g.at.w === 4 ? (g.at.be ? g.at.at : g.at.at + 3) : -1; g.K = K.filter(([i]) => i === top || i < g.at.at || i >= g.at.at + g.at.w); }
    // a number that never changes and is the length of the data, or a little more: smaller in short pieces
    g.len = [];
    for (const w of [2, 1]) for (let i = 0; i + w <= g.p; i++) for (const be of w > 1 ? [false, true] : [false]) {
      if ([...Array(w).keys()].some((q) => !g.K.some(([z]) => z === i + q))) continue;
      const v = getN(b0, i, w, be);
      if (v >= g.S && v <= g.S + 16) g.len.push({ at: i, w, be, c: v - g.S });
    }
    g.len.sort((x, y) => x.c - y.c);
    // a head byte that is different nearly every time: the same message twice is a resend, even when blank
    g.moves = [...Array(p).keys()].some((q) => { let n = 0; for (let i = 1; i < g.list.length; i++) if (bodyOf(S[g.list[i]])[q] !== bodyOf(S[g.list[i - 1]])[q]) n++; return n > g.list.length * 0.7; });
  }
  const mains = [...main.values()];
  const cut = { i: 0 };                          // the last fits() went by a smaller length byte: only right at the end of the file
  const fits = (s, g) => {
    cut.i = 0;
    const b = bodyOf(s), R = g.L - g.p - g.S;
    if (s.k !== g.k || s.key !== g.key) return 0;
    if (b.length === g.L) {
      const bad = g.K.filter(([i, v]) => b[i] !== v);
      if (!bad.length) return g.S;
      // a shorter piece, with a smaller length number
      const ns = g.len.filter((z) => bad.every(([i]) => i >= z.at && i < z.at + z.w)).map((z) => getN(b, z.at, z.w, z.be) - z.c).filter((n) => n > 0 && n < g.S);
      if (!ns.length) return 0;
      cut.i = 1;
      return ns.find((n) => n === file.length - e) ?? ns[0];
    }
    if (b.length < g.L && b.length > g.p + R) {
      const n = b.length - g.p - R, bad = g.K.filter(([i, v]) => (i < g.p ? b[i] : b[i - (g.L - b.length)]) !== v);
      return !bad.length || g.len.some((z) => getN(b, z.at, z.w, z.be) - z.c === n && bad.every(([i]) => i >= z.at && i < z.at + z.w)) ? n : 0;
    }
    return 0;
  };
  const x8 = (g) => (g.inv ? 0xff : 0);
  const eq = (b, g, f, n) => { for (let i = 0; i < n; i++) if ((b[g.p + i] ^ x8(g)) !== file[f + i]) return false; return true; };
  const out = [], ends = new Map();
  let e = null, prev = null;
  const push = (i, g, f, n, extra = {}) => { const c = { i, g, p: g.p, S: g.S, f, n, inv: g.inv, ...extra }; out.push(c); e = f + n; ends.set(g, e); prev = c; return c; };
  // a shorter piece in the middle of the file: only when its head is like the last one's
  const like = (s, g) => { if (!prev || prev.g.key !== g.key) return false; const a = bodyOf(S[prev.i]), b = bodyOf(s); for (let i = 0; i < g.p; i++) if (a[i] !== b[i] && !(g.at && i >= g.at.at && i < g.at.at + g.at.w) && !g.len.some((z) => i >= z.at && i < z.at + z.w)) return false; return true; };
  // where the next piece goes: after the last message, at the same place as it
  // (a check), or after the last one of its own kind; what was true before goes first
  const votes = new Map();
  const spots = (q) => [e, prev?.f, ends.get(q)];
  const order = (q) => { const v = votes.get(q) || [0, 0, 0]; const l = spots(q); return [0, 1, 2].sort((x, y) => v[y] - v[x] || x - y).map((x) => l[x]); };
  const vote = (q, r) => { const v = votes.get(q) || votes.set(q, [0, 0, 0]).get(q); spots(q).forEach((f, x) => { if (f != null && r.fs.includes(f)) v[x]++; }); };
  const left = (f) => Math.max(0, file.length - f);
  for (let i = 0; i < S.length; i++) {
    const s = S[i], b = bodyOf(s), r = seeds.get(i), o = odd.get(i);
    if (b.length < 2) continue;
    // a message that says itself where its data goes
    const saysAt = (q) => getN(b, q.at.at, q.at.w, q.at.be) * q.at.m + q.at.a;
    const own = mains.filter((q) => q.at && fits(s, q));
    let g = own.find((q) => { const f = saysAt(q), n = fits(s, q); return f >= 0 && f < file.length && Number.isInteger(f) && eq(b, q, f, Math.min(n, left(f))); }) || own[0];
    if (g) {
      const full = fits(s, g), f = saysAt(g), n = cut.i && full !== left(f) && !(f === e && like(s, g)) ? 0 : Math.min(full, left(f));
      if (f >= 0 && n > 0 && Number.isInteger(f)) {
        const good = eq(b, g, f, n);
        const nx = !good && [1, 2, 3, 4].map((q) => seeds.get(i + q)).find((y) => y);
        if (good || (g.strong && (f === e || (e != null && nx?.fs.includes(f + n))))) {
          const p = out[out.length - 1];
          if (p && s.k === "o" && p.f === f && p.g === g && same(b, bodyOf(S[p.i]))) out.push({ i, g, p: g.p, S: g.S, f, n: p.n, inv: g.inv, again: p.again ?? p.i });
          else push(i, g, f, n, good ? {} : { other: true });
          continue;
        }
      } else if (f < 0 && !cut.i && s.k === "o" && g.strong && f > -0x20000 && b.subarray(g.p, g.p + g.S).every((v, q) => (f + q < 0 ? v === b[g.p] : (v ^ x8(g)) === file[f + q]))) { push(i, g, f, fits(s, g), { before: true }); continue; }
    }
    // the same message again: a resend, if the next piece is not the same bytes
    if (prev && s.k === "o" && same(b, bodyOf(S[prev.i])) && (prev.g.K.length || prev.p > 0 || !eq(b, prev.g, e, Math.min(prev.S, left(e))))) {
      const g = prev.g, head = g.moves;
      if (head || e >= file.length || !eq(b, g, e, Math.min(g.S, left(e)))) { out.push({ i, g, p: g.p, S: g.S, f: prev.f, n: prev.n, inv: g.inv, again: prev.i }); continue; }
    }
    // the piece that comes next, in its own row, or where the last message was
    const next = (q) => order(q).find((f) => f != null && f < file.length && f >= 0 && eq(b, q, f, Math.min(fits(s, q), left(f))) && (!cut.i || fits(s, q) === left(f) || (f === e && like(s, q))));
    g = r && [...main.values()].find((q) => q.k === s.k && q.key === s.key && q.L === b.length && q.p === r.p);
    if (g && !g.at && fits(s, g)) {
      const f = order(g).find((x) => r.fs.includes(x)) ?? next(g) ?? r.f, n = Math.min(fits(s, g), left(f), b.length - g.p);
      if (r.run >= n || !g.strong || (r.run * 2 >= n && r.fs.includes(e))) { vote(g, r); push(i, g, f, n); continue; }
    }
    if ((!r || (!g && b.length < 64)) && e != null) {
      g = mains.find((q) => !q.at && fits(s, q) && next(q) != null && (q.K.length || q.k === "o" || (q.L >= 32 && ends.has(q) && next(q) === ends.get(q))));
      if (g) { const f = next(g); push(i, g, f, Math.min(fits(s, g), left(f))); continue; }
    }
    // a piece that is one value only, shorter than its message: it ends where the next known one starts
    if (!r && e != null && s.k === "o") {
      const nx = [1, 2, 3].map((q) => seeds.get(i + q)).find((y) => y), d = nx ? Math.min(...nx.fs.map((f) => f - e).filter((x) => x > 0)) : Infinity;
      g = d >= 8 && d < 4096 && mains.find((q) => !q.at && fits(s, q) > d && eq(b, q, e, d));
      if (g) { push(i, g, e, d); continue; }
    }
    // the last piece of the file: right data, right place, right size, and the message starts like the others
    if (!g && e != null && e < file.length && s.k === "o") {
      const n = left(e), h = s.hdr;
      g = mains.find((q) => {
        if (q.k !== s.k || q.key !== s.key || n >= q.S || n < 1 || !(b.length === q.L || b.length === q.L - q.S + n) || !eq(b, q, e, n)) return false;
        const a = bodyOf(S[q.list[0]]);
        return q.p - h >= 2 && b[h] === a[h] && (b[h + 1] === a[h + 1] || !q.K.some(([i]) => i === h + 1)) && (n >= 8 || q.K.filter(([i, v]) => i < q.p && b[i] !== v).length <= 2);
      });
      if (g) { push(i, g, e, n); continue; }
    }
    // one layout used once (a first or last message with a longer head)
    const z = r && !g ? r : o;
    if (z && z.run >= 24 && (z.f === e || z.f === 0) && s.k === "o") {
      const nx = [...seeds.entries()].find(([q, y]) => q > i && y.f > z.f);
      const n = nx && nx[1].f - z.f <= z.run ? nx[1].f - z.f : z.run;
      push(i, { k: s.k, key: s.key, L: b.length, p: z.p, S: n, inv: z.inv, K: [], once: true }, z.f, n);
      continue;
    }
    if (e == null) continue;
    // most of a piece is right where it should be, a few bytes were changed by the updater
    if (r && s.k === "o") {
      g = mains.find((q) => !q.at && fits(s, q) && r.p > q.p && r.run * 2 >= fits(s, q) && r.fs.includes(e + r.p - q.p));
      const nx = [1, 2, 3].map((q) => seeds.get(i + q)).find((y) => y);
      if (g && nx?.fs.includes(e + Math.min(fits(s, g), r.p - g.p + r.run))) { push(i, g, e, Math.min(fits(s, g), r.p - g.p + r.run), { other: true }); continue; }
    }
    g = mains.find((q) => !q.at && q.strong && fits(s, q));
    // not what the file has there, but the next piece goes on after it: a piece the updater changed
    if (g && s.k === "o") {
      const n = fits(s, g), nx = [...Array(6).keys()].map((q) => seeds.get(i + 1 + q)).find((y) => y);
      if (nx && nx.fs.includes(e + n)) push(i, g, e, n, { other: true });
    }
  }
  if (!out.length) return null;
  // shorter pieces inside a row: they end where the next one starts
  for (let q = 0; q + 1 < out.length; q++) {
    const c = out[q];
    if (c.again != null) continue;
    let d = 0;
    for (let z = q + 1; z < Math.min(out.length, q + 5) && d <= 0; z++) if (out[z].again == null) d = out[z].f - c.f;
    if (d > 0 && d < c.n) c.n = d;
  }
  for (const c of out) if (c.again != null) c.n = out.find((x) => x.i === c.again)?.n ?? c.n;
  // a first message with a longer head, before everything else
  const f0 = out[0];
  if (f0 && f0.f > 0) {
    for (let i = f0.i - 1; i >= 0; i--) {
      const r = seeds.get(i);
      if (r && r.f < f0.f && r.f + r.run >= f0.f) { out.unshift({ i, g: { k: S[i].k, key: S[i].key, L: bodyOf(S[i]).length, p: r.p, S: f0.f - r.f, inv: r.inv, K: [], once: true }, p: r.p, S: f0.f - r.f, f: r.f, n: f0.f - r.f, inv: r.inv }); break; }
    }
  }
  // messages of the same kind before the first known one: blank pieces at the
  // start of the file, or before it (an updater that starts with the
  // bootloader's own area, left blank)
  let first = out[0];
  for (let i = first.i - 1; i >= 0 && first; i--) {
    if (S[i].k !== first.g.k || S[i].key !== first.g.key) { if (S[i].k === "o" && first.g.k === "o" && !first.g.strong) break; continue; }
    const g = first.g, n = fits(S[i], g), f = first.f - g.S;
    if (n !== g.S || cut.i || (f < 0 ? !g.strong : !eq(bodyOf(S[i]), g, f, n))) break;
    const c = { i, g, p: g.p, S: g.S, f, n: g.S, inv: g.inv };
    out.unshift(c); first = c;
  }
  // an answer that only repeats the data it was sent is not a carrier of its own
  const list = out.filter((c, q) => !(S[c.i].k !== "o" && out.slice(Math.max(0, q - 2), q).some((d) => S[d.i].k === "o" && d.f === c.f && d.n === c.n)));
  return { list, S };
}

//--------------------------------------------------------------------+
// Passes and the image
//--------------------------------------------------------------------+
export function passes(loc, S) {
  const all = loc.list.filter((c) => c.again == null);
  const runs = (list) => {
    const out = [];
    let cur = null;
    for (const c of list) {
      if (cur && c.g.k === cur.k && c.g.key === cur.key && (c.f === cur.end || (c.f > cur.end && cur.list.length > 0))) { if (c.f > cur.end) cur.gaps.push([cur.end, c.f]); cur.list.push(c); cur.end = c.f + c.n; }
      else { cur = { list: [c], start: c.f, end: c.f + c.n, gaps: [], k: c.g.k, key: c.g.key }; out.push(cur); }
    }
    return out;
  };
  const tidy = (rs) => rs.length <= 6;
  let best = runs(all), side = [];
  if (!tidy(best)) {
    // interleaved: write a piece, check it, and so on. One kind leads, the
    // others are part of what happens between its messages.
    const tryKey = (keyOf) => {
      const by = new Map();
      for (const c of all) { const k = keyOf(c); (by.get(k) || by.set(k, []).get(k)).push(c); }
      const gs = [...by.values()].filter((g) => g.length >= 3 && S[g[0].i].k === "o").map((g) => runs(g)).filter(tidy);
      return gs.length ? gs.sort((a, b) => a[0].list[0].i - b[0].list[0].i)[0] : null;
    };
    let hit = tryKey((c) => `${c.g.k}|${c.g.key}|${c.g.L}|${c.p}`);
    for (let q = 0; q < 8 && !hit; q++) {
      const vals = new Set(all.map((c) => (q < c.p ? bodyOf(S[c.i])[q] : -1)));
      if (vals.size >= 2 && vals.size <= 4) hit = tryKey((c) => `${c.g.k}|${c.g.key}|${q < c.p ? bodyOf(S[c.i])[q] : -1}`);
    }
    if (!hit) throw new LearnError("The file's bytes go to the keyboard in an order Soul HE can't follow.", "order");
    best = hit;
    const used = new Set(hit.flatMap((r) => r.list));
    side = all.filter((c) => !used.has(c));
  }
  return { runs: best, side };
}

// The image as it was sent: { bytes, lo } (lo = place in the file)
export function imageOf(all, S) {
  const outs = all.filter((c) => S[c.i].k === "o");
  const lo = Math.min(...outs.map((c) => c.f)), hi = Math.max(...outs.map((c) => c.f + c.n));
  if (hi - lo > 16 * 1024 * 1024) throw new LearnError("The data in the recording is spread too far apart.", "order");
  const bytes = new Uint8Array(hi - lo).fill(0xff), seen = new Uint8Array(hi - lo);
  for (const c of outs) {
    const b = bodyOf(S[c.i]);
    for (let i = 0; i < c.n; i++) {
      const v = c.inv ? b[c.p + i] ^ 0xff : b[c.p + i], o = c.f - lo + i;
      if (seen[o] && bytes[o] !== v) throw new LearnError("The recording has two different versions of the same bytes in it.", "two-images");
      bytes[o] = v; seen[o] = 1;
    }
  }
  return { bytes, lo, seen };
}

//--------------------------------------------------------------------+
// Without the stock file
//--------------------------------------------------------------------+
// Yields { image, note } candidates, the best founded first
export function* blindCandidates(S) {
  let o = 0;
  const outs = S.map((s, i) => ({ s, i, o: s.k === "o" ? o++ : o })).filter((x) => x.s.k === "o" && x.s.b.length >= 8);
  const by = new Map();
  for (const x of outs) { const k = `${x.s.key}|${x.s.b.length}`; (by.get(k) || by.set(k, []).get(k)).push(x); }
  const groups = [...by.values()].sort((a, b) => b.length * b[0].s.b.length - a.length * a[0].s.b.length).slice(0, 2);
  for (const g of groups) {
    if (g.length < 8) continue;
    const L = g[0].s.b.length, hdr = g[0].s.hdr;
    // messages that start the same
    const clusters = [];
    for (const q of [4, 3, 2, 1]) {
      const m = new Map();
      for (const x of g) { const k = x.s.b.subarray(hdr, hdr + q).join(","); (m.get(k) || m.set(k, []).get(k)).push(x); }
      const big = [...m.values()].filter((c) => c.length >= Math.max(8, g.length * 0.2)).sort((a, b) => a[0].i - b[0].i);
      if (big.length) clusters.push(big[0]);
    }
    const seenC = new Set();
    for (const c of clusters) { const k = `${c.length}:${c[0].i}`; if (!seenC.has(k)) { seenC.add(k); const D = c.slice(); D.near = (x) => { const out = []; for (let i = x.i + 1; i < Math.min(S.length, x.i + 10); i++) if (S[i].k === "o" && S[i].key === x.s.key && S[i].b.length <= L && S[i].b[hdr] === x.s.b[hdr]) out.push(S[i].b); return out; }; yield* framed(D, L, hdr); } }
    yield* raw(S, g, L, hdr);
  }
}
// Are there columns in the data that hardly change, or count: then the
// messages' own head is still in it
function headInside(rows, p, n) {
  const m = rows.length, few = [], all = [];
  if (m < 64) return false;
  for (let i = p; i < p + n; i++) {
    const v = new Set(), d = new Map();
    let st = 0;
    for (let k = 0; k < m; k++) { v.add(rows[k][i]); if (k) { const x = (rows[k][i] - rows[k - 1][i]) & 255; if (x) { const c = (d.get(x) || 0) + 1; d.set(x, c); if (c > st) st = c; } } }
    all.push(v.size); if (v.size <= 3 || st > m * 0.5) few.push(i);
  }
  all.sort((a, b) => a - b);
  return few.length > 0 && all[all.length >> 1] > 16;
}

function* framed(D, L, hdr) {
  D.near ||= () => [];
  const B = D.map((x) => x.s.b), m = B.length;
  const varies = [];
  for (let i = 0; i < L; i++) { let v = false; for (let k = 1; k < m && !v; k++) v = B[k][i] !== B[0][i]; varies.push(v); }
  // numbers that count up
  const counters = [];
  for (const w of [4, 3, 2, 1]) for (let at = 0; at + w <= Math.min(L, 40); at++) for (const be of w === 1 ? [false] : [false, true]) {
    const low = be ? at + w - 1 : at;
    if (!varies[low]) { if (w === 1) continue; }
    const v = B.map((b) => getN(b, at, w, be)), mod = 2 ** (8 * w);
    const d = v.slice(1).map((x, i) => (x - v[i] + mod) % mod);
    const [st, c] = mode(d);
    if (!st || c < d.length * 0.6 || st > 65536) continue;
    const restart = d.filter((x) => x > mod / 2).length;           // back to the start: a second pass
    if (d.filter((x) => x === 0).length > 3 + m * 0.02 || (w > 1 && restart > 3)) continue;
    counters.push({ at, w, be, st, v, share: c / d.length });
  }
  // without high bytes that never change: they may be something else
  for (const c of counters) while (c.w > 1 && !varies[c.be ? c.at : c.at + c.w - 1]) { if (c.be) c.at++; c.w--; c.v = B.map((b) => getN(b, c.at, c.w, c.be)); }
  // the likeliest first: one that starts on a byte that changes, counts by one
  // or by the size of a piece, and is wide
  const good = counters.filter((c) => (c.be ? varies[c.at + c.w - 1] : varies[c.at])).sort((a, b) => (b.st >= 8) - (a.st >= 8) || a.st - b.st || b.w - a.w);
  const tries = [];
  for (const c of [...good.filter((q) => q.st >= 8 && q.w >= 2), ...good.filter((q) => q.st < 8 && q.w >= 2), ...good.filter((q) => q.w === 1 && q.st < 64)].slice(0, 12)) if (!tries.some((q) => q.at === c.at && q.w === c.w && q.st === c.st)) tries.push(c);
  if (!tries.length) tries.push(null);
  const seen = new Set();
  let hole = false;
  for (const addr of tries) for (const x of framedBy(D, L, hdr, B, varies, good, addr)) {
    if (x.hole) { hole = true; continue; }
    const k = `${x.p}|${x.n}|${x.image.length}|${x.first}|${x.tail || 0}`;
    if (seen.has(k)) continue;
    seen.add(k);
    yield x;
  }
  if (hole) yield { hole: true };
}
function* framedBy(D, L, hdr, B, varies, good, addr) {
  const m = B.length, used = new Set();
  for (const c of addr ? [addr, ...good.filter((c) => c.st === 1)] : []) for (let i = c.at; i < c.at + c.w; i++) if (varies[i]) used.add(i);
  const free = varies.map((v, i) => v && !used.has(i) && i >= hdr);
  // windows of changing bytes that could be the data
  const zones = [];
  for (let i = hdr; i < L;) { if (!free[i]) { i++; continue; } let z = i; while (z < L && free[z]) z++; if (z - i >= 8) zones.push([i, z]); i = z; }
  zones.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  if (!zones.length) return;
  const [z0, z1] = zones[0], Z = z1 - z0;
  const wins = [];
  const step = addr && addr.st >= 8 ? addr.st : 0;
  if (step) { for (let p = z0; p + step <= z1; p++) wins.push([p, step]); wins.sort((a, b) => (b[0] + b[1] === z1) - (a[0] + a[1] === z1)); if (!wins.length && (step === 2 * Z || (Z % 4 === 0 && step % 4 === 0))) wins.push([z0, Z]); }
  else for (const cut of [4, 2, 1, 0, 3, 5]) { const n = Z - cut; if (n < 8 || n % 4) continue; for (const p of cut ? [z0, z0 + cut] : [z0]) wins.push([p, n]); }
  for (const [p, n] of wins.slice(0, 12)) {
    if (headInside(B, p, n)) continue;
    // places
    const at = [];
    let ok = true;
    const all = addr && D.every((x, k) => !k || k >= m - 1 || (x.o - D[k - 1].o) * addr.st % 2 ** (8 * addr.w) === (addr.v[k] - addr.v[k - 1] + 2 ** (8 * addr.w)) % 2 ** (8 * addr.w));      // it counts every message
    const far = addr && addr.st === n && addr.w >= 2;            // a real place in memory: blank pieces may be left out
    for (let k = 0; k < m; k++) {
      let f;
      if (!addr) f = k * n;
      else { const wide = 2 ** (8 * addr.w); if (addr.w === 1 || addr.st < 8) { const d = k ? ((addr.v[k] - addr.v[k - 1] + wide) % wide) / addr.st : 0; f = k ? at[k - 1] + (all && d > 1 && d === D[k].o - D[k - 1].o ? 1 : d) * n : 0; } else f = addr.v[k] - addr.v[0]; }
      if (f < (k ? at[k - 1] : 0)) { at.length = k; break; }       // a second pass starts here
      if (k && f - at[k - 1] > n) {                                    // a hole
        const gap = f - at[k - 1] - n, tail = B[k - 1].subarray(p + n - 4, p + n);
        if (!(far && gap % n === 0 && gap < 1 << 20 && (gap >= 8 * n || tail.every((v) => v === 0xff)))) { if (k >= m - 2 && k > 8) { at.length = k; break; } ok = false; }
      }
      at.push(f);
    }
    if (at.length < 8) continue;
    if (!ok) { yield { hole: true }; continue; }
    // a length byte tells how much of the last one is data (and of the last one
    // in every page, where the next place then follows sooner)
    const whole = at.length === m;
    let lastN = n;
    const cutTo = [];
    if (whole) for (const w of [2, 1]) for (let i = hdr; i + w <= L && !cutTo.length; i++) for (const be of w > 1 ? [false, true] : [false]) {
      if (i + w > p && i < p + n) continue;
      const v0 = getN(B[0], i, w, be), v = getN(B[m - 1], i, w, be) + n - v0;
      if (v0 >= n && v0 <= n + 16 && v > 0 && v < n && B.slice(0, -1).every((b, k) => { const q = getN(b, i, w, be); return q === v0 || (far && q + n - v0 === at[k + 1] - at[k]); })) cutTo.push(v);
    }
    if (cutTo.length) lastN = cutTo[0];
    const size = at[at.length - 1] + lastN;
    // the last piece in a message of its own: a shorter one, or one with a smaller length in it
    const tails = [];
    const lastRow = D[at.length - 1];
    if (lastN === n) for (const b of D.near(lastRow)) {
      const v0 = b.length - (L - n), diff = [];
      if (v0 <= 0) continue;
      for (let i = hdr; i < p; i++) if (!varies[i] && b[i] !== B[0][i]) diff.push(i);
      for (let i = p + n; i < L; i++) if (!varies[i] && b[i - (L - b.length)] !== B[0][i]) diff.push(i);
      if (diff.length > 3 || (v0 === n && !diff.length)) continue;
      let v = v0;
      if (diff.length) {                                               // a length in it, one byte or two
        const ds = diff.flatMap((i) => [B[0][i] - b[i], ...[i - 1, i].flatMap((k) => (k < hdr || k + 2 > p ? [] : [false, true].map((be) => getN(B[0], k, 2, be) - getN(b, k, 2, be))))]).filter((d) => d > 0 && d < n);
        const d = v0 < n ? ds.find((x) => x === n - v0) : Math.max(0, ...(diff.length > 1 ? ds.filter((x) => x > 255 || ds.length < 2) : ds));
        if (!d) continue;
        v = n - d;
      }
      if (addr) { const wide = 2 ** (8 * addr.w); if ((getN(b, addr.at, addr.w, addr.be) - addr.v[at.length - 1] + wide) % wide !== addr.st) continue; }
      tails.push(b.subarray(p, p + v));
    }
    for (const tail of tails.length ? tails : [null]) {
      const image = new Uint8Array(size + (tail ? tail.length : 0)).fill(0xff);
      for (let k = 0; k < at.length; k++) image.set(B[k].subarray(p, p + Math.min(n, size - at[k])), at[k]);
      if (tail) image.set(tail, size);
      yield { image, p, n, first: D[0].i, tail: tail?.length };
    }
  }
}

// Messages that are nothing but data: the longest row of them
function* raw(S, g, L, hdr) {
  const gap = [];
  for (let i = 1; i < g.length; i++) gap.push(S.slice(g[i - 1].i + 1, g[i].i).map((s) => `${s.k}|${s.key}`).join(","));
  const cnt = new Map(); for (const s of gap) cnt.set(s, (cnt.get(s) || 0) + 1);
  const rare = (s) => cnt.get(s) < Math.max(3, g.length * 0.01);
  let best = [0, 0], st = 0;
  for (let i = 1; i <= g.length; i++) if (i === g.length || rare(gap[i - 1])) { if (i - st > best[1] - best[0]) best = [st, i]; st = i; }
  const row = g.slice(best[0], best[1]);
  if (row.length < 8) return;
  if (headInside(row.map((x) => x.s.b), hdr, L - hdr)) return;
  // what other messages say about the count
  const others = S.filter((s) => s.k === "o" && !row.some((x) => x.s === s)).concat(row.slice(0, 3).map((x) => x.s), row.slice(-3).map((x) => x.s));
  const says = (n) => others.some((s) => { for (let o = 0; o + 2 <= s.b.length; o++) if (getN(s.b, o, 2, false) === (n & 0xffff) || getN(s.b, o, 2, true) === (n & 0xffff)) return true; return false; });
  const n = L - hdr, cands = [];
  for (let a = 0; a <= 3; a++) for (let z = 0; z <= 2; z++) {
    if (row.length - a - z < 8) continue;
    const count = row.length - a - z;
    cands.push({ a, z, score: (!a && !z && hdr && row.length === g.length ? 5 : 0) + (says(count) ? 2 : 0) + (says(count * n) ? 2 : 0) - (a + z) * 0.1 });
  }
  cands.sort((x, y) => y.score - x.score);
  for (const { a, z } of cands.slice(0, 6)) {
    const rows = row.slice(a, row.length - z);
    const image = new Uint8Array(rows.length * n);
    rows.forEach((x, k) => image.set(x.s.b.subarray(hdr), k * n));
    yield { image, p: hdr, n, raw: true };
  }
}
export { blank };
