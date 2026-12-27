// May a file longer than the recorded one go the same way? For app/learn.
// Only when the recording itself says so:
//   - the keyboard is told, before the data, how long the file is (or where it
//     ends, or how many pieces come), in a number that can only be that: so it
//     knows how much to clear; or it is told to clear one page after the other
//   - every other number in the messages has one meaning for the new size too,
//     and no counter runs over where the recording never showed that
//   - the data goes over in one row up to the end of the file
// Anything less: only files up to the recorded size.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { valueOf } from "./frames.mjs";
import { evalSum, getN } from "./sums.mjs";
import { LearnError, chKey, hx, unhx } from "./trace.mjs";

const PIECES = [8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192];
const isBool = (v) => /^(last|first)/.test(v);

/** Marks in every message (and answer) the numbers that are, or may be, the
 * size of the file: tp.nums = [{ at, w, be, v, alts: [{ num }], sure }]
 * (play.mjs puts the new one there; a number that only may be it stops a
 * longer file). base: address of the first byte. */
export function markSizes(sections, size, base, sumOf = () => null) {
  const passes = sections.filter((s) => s.kind === "pass");
  const between = passes.flatMap((p) => p.rules.flatMap((r) => r.items));
  const steps = [...passes.flatMap((p) => p.steps), ...between].filter((s) => s.k === "o" && s.tp);
  // piece sizes the data itself shows: its messages, its pages
  const shown = new Set(passes.flatMap((p) => [p.S, ...p.rules.map((r) => r.P)]));
  for (const s of steps) for (const f of s.tp.fields || []) for (const a of f.alts) { const m = /^(?:last|first|page|off):(\d+)$/.exec(a.v); if (m) shown.add(+m[1]); }
  shown.delete(undefined);
  const c = [["size", size], ["size-1", size - 1]];
  if (base) c.push(["end", base + size], ["endlast", base + size - 1]);
  for (const q of new Set([...shown, ...PIECES])) if (q > 1) c.push([`blocks:${q}`, Math.ceil(size / q)], [`blocks-1:${q}`, Math.ceil(size / q) - 1]);
  const round = (v) => (v & (v - 1)) === 0;                       // 2048, 65536: as good a constant as a size
  const scan = (tp, ch, side, s) => {
    if (!tp || !tp.base) return;
    const b = unhx(tp.base), h0 = side !== "a" && /^ctl/.test(ch.k) ? 4 : 0;
    const done = new Uint8Array(b.length), mark = (o, n) => { for (let i = o; i < o + n; i++) done[i] = 1; };
    for (const w of [...(tp.whole || []), ...(tp.fields || []), ...(tp.sums || []), ...(tp.dsums || [])]) mark(w.at, w.w || 1);
    for (const w of tp.echo || []) mark(w.at, w.n);
    if (side === "a") { for (const [a, n] of s.ans.free || []) mark(a, n); for (const e of s.ans.echo || []) mark(e.at, e.n); for (const r of s.ans.said || []) mark(r.at, r.w); }
    // how the messages start and what kind this one is: no number
    if (side === "o") for (let i = h0; i < Math.min(b.length, h0 + 4) && (i === h0 || done[i - 1]); i++)
      if (steps.some((d) => chKey(d.ch) === chKey(ch) && i < d.tp.p && !d.tp.fields.some((f) => i >= f.at && i < f.at + f.w) && !(d.tp.sums || []).some((f) => i >= f.at && i < f.at + f.w) && unhx(d.tp.base)[i])) mark(i, 1);
    const own = side === "o" && !tp.S && !tp.sums?.length ? sumOf(s) : null;
    if (own) mark(own.at, own.w);
    // where the file goes is not how long it is
    if (base) for (let o = h0; o + 4 <= b.length; o++) for (const be of [false, true]) if (getN(b, o, 4, be) === base) mark(o, 4);
    const nums = [];
    // a small number counts as the size only when the message says nothing else
    const alone = (o, w) => b.every((x, i) => i < h0 + 2 || (i >= o && i < o + w) || done[i] || !x || x === 0xff);
    // the ones that can only be it first
    for (const sureOnly of [true, false]) for (const w of [4, 3, 2, 1]) for (let o = h0; o + w <= b.length; o++) for (const be of [false, true]) {
      if ((w === 1 && be) || (o < tp.p && o + w > tp.p) || done.subarray(o, o + w).some((x) => x)) continue;
      const v = getN(b, o, w, be);
      if (v < 3 || v === 2 ** (8 * w) - 1 || (v & 255) === 255 && b.subarray(o, o + w).every((x) => x === 0xff || !x)) continue;
      if ((w === 3 && v < 0x100) || (w === 2 && v < 0x100 && b[be ? o + 1 : o] === 0)) continue;
      const alts = c.filter(([, x]) => x === v).map(([num]) => num);
      if (!alts.length) continue;
      const good = alts.filter((n) => !/^blocks/.test(n) || shown.has(+n.split(":")[1]));
      const sure = good.length > 0 && !round(v) && !round(v + 1) && (v > 0x1ff || (w > 1 && v > 8 && good.length === alts.length && alts.length === 1 && alone(o, w)));
      if (sureOnly && !sure) continue;
      // 00 79 00 is 0x7900 read either way round: which one shows only next to a clear one
      const turned = [2, 3, 4].some((w2) => [...Array(w + w2 - 1).keys()].some((q) => { const o2 = o - w2 + 1 + q; return o2 >= h0 && o2 + w2 <= b.length && !done.subarray(o2, o2 + w2).some((x) => x) && (w > 1 ? [!be] : [false, true]).some((e2) => getN(b, o2, w2, e2) === v); }));
      nums.push({ at: o, w, be, v, alts: (sure ? good : alts).map((num) => ({ num })), sure, ...(turned ? { turned } : {}), ...(side === "a" && !sure ? { may: true } : {}) });
      mark(o, w);
    }
    if (!nums.length) return;
    tp.nums = nums;
    const clear = new Set(nums.filter((x) => x.sure && !x.turned && x.w > 1).map((x) => x.be));
    for (const x of nums) if (x.turned && !(clear.size === 1 && clear.has(x.be))) { x.sure = false; if (side === "a") x.may = true; }
    // its own check number goes along
    if (own) { tp.sums = [own]; b.fill(0, own.at, own.at + own.w); tp.base = hx(b); }
    // a byte nobody can explain next to a size: it may belong to it
    if (side === "o" && !tp.S && b.some((x, i) => i >= h0 + 2 && x && x !== 0xff && !done[i])) tp.odd = true;
  };
  const all = [...sections.filter((s) => s.kind === "once").map((s) => s.s), ...sections.filter((s) => s.kind === "loop").flatMap((s) => s.items), ...passes.flatMap((p) => p.steps), ...between];
  for (const s of all) { scan(s.tp, s.ch, "o", s); scan(s.req, s.ch, "r", s); if (!s.ans?.tp?.S) scan(s.ans?.tp, s.ch, "a", s); }
}

// What else changes when the size does. raw(s): { a, sent, g } of a recorded step.
//   - an answer that repeats the message with the size in it, or carries a check
//     number of its own or over that message
//   - a counter over ALL messages, in the ones that come after the file
// A byte that would have to change and nobody can say how: tp.odd (no longer file).
export function followSizes(sections, raw) {
  const passes = sections.filter((s) => s.kind === "pass"), first = sections.findIndex((s) => s.kind === "pass");
  const steps = [...passes.flatMap((p) => p.steps), ...passes.flatMap((p) => p.rules.flatMap((r) => r.items))];
  const once = sections.filter((s) => s.kind === "once").map((s) => s.s);
  const rules = steps.flatMap((s) => [s.tp, s.ans?.tp]).filter(Boolean).flatMap((tp) => (tp.sums || []).map((r) => ({ r, S: tp.S || 0, p: tp.p })));
  const said = steps.flatMap((s) => s.ans?.said || []);
  let from = null;
  for (const s of once) {
    const x = raw(s);
    if (s.k === "o") from = s.tp;
    const req = s.k === "r" ? s.req : from;
    if (s.k === "o" || !req?.nums?.length || !x?.a || !x.sent) continue;
    const a = x.a, sent = x.sent, tp = s.ans.tp, done = new Uint8Array(a.length);
    const mark = (o, n) => { for (let i = o; i < o + n; i++) done[i] = 1; };
    for (const [o, n] of s.ans.free || []) mark(o, n);
    for (const w of [...(tp.nums || []), ...(tp.whole || []), ...(tp.sums || []), ...(s.ans.said || []), ...(tp.fields || [])]) mark(w.at, w.w);
    for (const e of s.ans.echo || []) mark(e.at, e.n);
    const moves = new Uint8Array(sent.length);
    for (const w of [...req.nums, ...(req.sums || []), ...(req.whole || [])]) for (let i = w.at; i < w.at + w.w; i++) moves[i] = 1;
    // its own check number, made like the others
    if (!tp.sums?.length) for (const { r, S, p } of rules) {
      const at = r.at < p ? r.at : r.at + S, q = { at, w: r.w, be: r.be, fn: r.fn, from: r.from, to: r.to, own: r.own, neg: r.neg, k: r.k || 0, ...(r.init != null ? { init: r.init, x: r.x } : {}) };
      for (const pos of new Set([at, a.length - r.w])) {
        if (pos < 1 || pos + r.w > a.length || done.subarray(pos, pos + r.w).some((v) => v)) continue;
        const z = r.to === "end" ? a.length : pos, d = a.slice(Math.min(r.from, a.length), z), v = getN(a, pos, r.w, r.be);
        if (!v || r.from > pos && r.to !== "end") continue;
        if (r.to === "end" && pos >= r.from) { if (r.own !== "skip") continue; d.fill(0, pos - r.from, pos - r.from + r.w); }
        if (evalSum(q, d) !== v) continue;
        tp.sums = [{ ...q, at: pos }]; mark(pos, r.w);
        const b = unhx(tp.base); b.fill(0, pos, pos + r.w); tp.base = hx(b);
        break;
      }
      if (tp.sums?.length) break;
    }
    for (const r of said) if (!done.subarray(r.at, r.at + r.w).some((v) => v) && r.at + r.w <= a.length && evalSum(r, sent.subarray(r.from)) === getN(a, r.at, r.w, r.be)) { (s.ans.said ||= []).push(r); mark(r.at, r.w); }
    // the message again
    let far = null;
    for (let i = 0; i < a.length; i++) for (let j = 0; j < sent.length && !done[i]; j++) {
      if (!a[i] || a[i] !== sent[j] || (far != null && far !== j - i)) continue;
      let n = 1; while (i + n < a.length && j + n < sent.length && a[i + n] === sent[j + n] && !done[i + n]) n++;
      if (far == null && (n < 3 || new Set(a.subarray(i, i + n)).size < 3)) continue;
      let m = n; while (m > 1 && !a[i + m - 1]) m--;                   // zeros behind it: the message, or nothing
      (s.ans.echo ||= []).push({ at: i, n: m, j }); mark(i, n); far = j - i;
      for (let q = m; q < n; q++) if (moves[j + q]) (s.ans.free ||= []).push([i + q, 1]);
    }
    // what is left must be the same in another answer too, else it may belong to the size
    const others = once.filter((o) => o !== s && o.ans && chKey(o.ch) === chKey(s.ch)).map((o) => raw(o)?.a).concat(steps.filter((o) => o.ans?.tp && !o.ans.tp.S).map((o) => unhx(o.ans.tp.base))).filter(Boolean);
    if (a.some((v, i) => i > 1 && v && v !== 0xff && !done[i] && !others.some((o) => o[i] === v))) from.odd = true;
  }
  // a counter over all messages goes on after the file
  for (const sec of sections.slice(first + 1)) if (sec.kind === "once" && sec.s.k === "o" && sec.s.tp && !sec.s.tp.S) {
    const s = sec.s, x = raw(s), b = unhx(s.tp.base), at = (f, o, n) => o < f.at + (f.w ?? f.n) && f.at < o + n;
    if (x?.g == null) continue;
    for (const d of passes.flatMap((p) => p.steps)) for (const f of d.tp?.fields || []) {
      const g = f.alts.find((q) => q.v === "g" && q.m === 1);
      if (d.k !== "o" || chKey(d.ch) !== chKey(s.ch) || f.at >= d.tp.p || !g || f.at + f.w > b.length) continue;
      if ([...(s.tp.nums || []).filter((q) => q.sure), ...(s.tp.whole || []), ...(s.tp.sums || []), ...(s.tp.fields || []), ...(s.tp.echo || [])].some((q) => at(q, f.at, f.w))) continue;
      const v = getN(b, f.at, f.w, f.be);
      if (v < 2 || v !== (g.a + x.g) % 2 ** (8 * f.w)) continue;
      (s.tp.fields ||= []).push({ at: f.at, w: f.w, be: f.be, alts: [{ ...g }] });
      if (s.tp.nums) s.tp.nums = s.tp.nums.filter((q) => !at(q, f.at, f.w));
    }
  }
}

// The pages cleared one by one before the data: the same messages again and
// again with one number going up. Written as one loop, so it can go on longer.
// own(s): the step by itself, when it was told as one of those between the data
export function eraseLoops(sections, size, base, own = (s) => s) {
  const first = sections.findIndex((s) => s.kind === "pass");
  const same = (a, b) => a.k === b.k && chKey(a.ch) === chKey(b.ch) && (a.tp || a.req || a.ans.tp).L === (b.tp || b.req || b.ans.tp).L && (a.ans?.tp.L || 0) === (b.ans?.tp.L || 0);
  const plain = (s) => s.after == null && s.before == null && !s.tp?.whole && !s.tp?.echo?.length;
  for (let m = 1; m <= 6; m++) for (let i = 0; i + 2 * m <= first; i++) {
    const S = (k, j) => { const s = sections[i + k * m + j]?.s; return s && (s.after != null || s.before != null) ? own(s) : s; };
    let n = 1;
    const fits = (k) => { for (let j = 0; j < m; j++) { const a = S(0, j), b = i + k * m + j < first ? S(k, j) : null; if (!b || !same(a, b) || !plain(a) || !plain(b)) return false; } return true; };
    while (fits(n)) n++;
    // (what comes after the last page may look the same: then one turn less)
    for (; n >= 3; n--) {
    // what goes up, in the messages the PC sends
    const items = [];
    let P = 0, good = true;
    for (let j = 0; j < m && good; j++) {
      const list = Array.from({ length: n }, (_, k) => S(k, j)), all = list.map((s) => ({ o: s.tp && unhx(s.tp.base), r: s.req && unhx(s.req.base), a: s.ans && unhx(s.ans.tp.base) }));
      const f = {};
      for (const side of ["o", "r", "a"]) {
        if (!all[0][side]) continue;
        const L = all[0][side].length, moves = [...Array(L).keys()].filter((q) => all.some((x) => x[side][q] !== all[0][side][q]));
        f[side] = [];
        if (!moves.length) continue;
        const lo = moves[0], hi = moves[moves.length - 1];
        // an address (it starts where the file starts, or goes up by a page), else a page number
        const hits = [];
        for (const w of [4, 3, 2, 1]) for (const be of [false, true]) for (let o = Math.max(0, hi - w + 1); o <= lo; o++) {
          if (o + w > L) continue;
          const v = all.map((x) => getN(x[side], o, w, be)), d = v[1] - v[0];
          if (d > 0 && v.every((x, k) => x === v[0] + d * k)) hits.push({ at: o, w, be, alts: [{ v: "k", m: d, a: v[0] }] });
        }
        const page = (h) => h.alts[0].m >= 512 && h.alts[0].m <= 0x20000 && !(h.alts[0].m & (h.alts[0].m - 1));
        const hit = hits.find((h) => page(h) && base && h.alts[0].a === base) || hits.find((h) => page(h) && h.alts[0].a === 0) || hits.find((h) => h.alts[0].m === 1 && h.w === 2) || hits.find((h) => h.alts[0].m === 1);
        if (!hit) { good = false; break; }
        f[side].push(hit);
        if (side !== "a") P = Math.max(P, hit.alts[0].m);
      }
      items.push({ s: list[0], f, list });
    }
    if (!good || !P) continue;
    // how much one turn clears: addresses say it, page numbers only when one page size fits
    const sizes = [512, 1024, 2048, 4096, 8192, 16384].filter((q) => Math.ceil(size / q) === n);
    const by = P >= 512 ? (Math.ceil(size / P) === n ? P : 0) : sizes.length === 1 ? sizes[0] : 0;
    if (!by) continue;
    const loop = { kind: "loop", count: n, by, items: items.map(({ s, f, list }) => {
      const q = structuredClone(s);
      if (q.tp) q.tp.fields = [...(q.tp.fields || []), ...(f.o || [])];
      if (q.req) q.req.fields = [...(q.req.fields || []), ...(f.r || [])];
      if (q.ans) { q.ans.tp.fields = [...(q.ans.tp.fields || []), ...(f.a || [])]; q.wait = Math.max(...list.map((x) => x.wait || 0)); q.busy = [...new Set(list.flatMap((x) => x.busy || []))]; }
      if (q.gap != null) q.gap = Math.max(...list.map((x) => x.gap || 0));
      return q;
    }) };
    return [...sections.slice(0, i), loop, ...sections.slice(i + n * m)];
    }
  }
  return null;
}

// A number going up can also be written as "so much less than the end of this
// file": both fit the recording, only the first is a rule. For a longer file
// the second kind is dropped when the first is there. And a counter starts at
// 0 or 1: "message number" and "piece number" are told apart by that.
function natural(alts, w) {
  if (alts.some((a) => w > 1 && Math.abs(a.m) > 256 && a.m % 256)) throw new LearnError("Two numbers in the messages stand so close together that a longer file could mix them up", "ambiguous");
  if (alts.length < 2) return alts;
  const kind = (a) => /^(left|rem|rem1)(\/|$)/.test(a.v) ? -1 : /^(f|seq|k|end|page|g)(\/|:|$)/.test(a.v) ? 1 : 0;
  const plain = alts.filter((a) => kind(a) === 1 && a.m > 0 && a.v !== "g");
  if (!plain.length) return alts;
  let good = alts.filter((a) => kind(a) !== -1 && (!kind(a) || a.m > 0));
  const g = good.find((a) => a.v === "g"), starts = plain.some((a) => a.a <= 1 || a.a === 2 ** (8 * w) - 1 || /^(f|end)/.test(a.v));
  if (g && starts && g.a > 1) good = good.filter((a) => a !== g);
  else if (g && !starts && g.a <= 1) good = [g];
  return good.length ? good : alts;
}
/** The same description for a file of another length (the recording still fits it) */
export function forLonger(t) {
  const c = structuredClone(t);
  const fix = (tp) => { for (const f of tp?.fields || []) f.alts = natural(f.alts, f.w); };
  for (const sec of c.sections) for (const s of sec.kind === "once" ? [sec.s] : sec.kind === "loop" ? sec.items : [...sec.steps, ...sec.rules.flatMap((r) => r.items)]) { fix(s.tp); fix(s.req); fix(s.ans?.tp); }
  return c;
}
/** The length to send for at least `need` bytes: the last piece as long, and at
 * the same place in its page, as the last one in the recording */
export function longerSize(t, need) {
  const size = t.image.size;
  if (need <= size) return size;
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
  let q = 4;
  const passes = t.sections.filter((s) => s.kind === "pass");
  const lens = passes.map((p) => p.pat.reduce((n, x) => n + x.n, 0));
  const loops = t.sections.filter((s) => s.kind === "loop").map((s) => s.by);
  for (const n of [...lens, ...passes.flatMap((p) => p.rules.map((r) => r.P)), ...loops]) if (n > 1) { const l = (q / gcd(q, n)) * n; if (l <= 16384) q = l; }
  return size + Math.ceil((need - size) / q) * q;
}

// Is the keyboard told, before anything is written, how much is coming?
function told(t) {
  const first = t.sections.findIndex((s) => s.kind === "pass" && s.steps.some((x) => x.k === "o"));
  if (t.sections.slice(0, first).some((s) => s.kind === "loop" && s.by)) return "pages";
  const sure = (tp) => (tp?.nums || []).some((n) => n.sure);
  if (t.sections.slice(0, first).some((s) => s.kind === "once" && s.s.k === "o" && sure(s.s.tp))) return "size";
  // or in the first piece itself, or in every piece
  const p = t.sections[first];
  return p && p.steps.filter((s) => s.k === "o").every((s) => sure(s.tp)) ? "size" : null;
}

/** null when the recording shows how a longer file goes, else why not. */
export function whyNotLonger(t) {
  if (t.image.used) return "The maker's updater fills its file up to a fixed size";
  const data = t.sections.filter((s) => s.kind === "pass" && s.steps.some((x) => x.k === "o"));
  // rows from the start to the end of the file, once or (to compare) again
  let at = 0, run = [];
  for (const s of data) {
    if (s.from !== at) return "The file does not go over in one row";
    run.push(s); at = s.to;
    if (at !== t.image.size) continue;
    // the first piece or two may be of another kind, the last may not
    if (run.length > 1 && s.to - s.from < s.to / 2) return "The last pieces of the file go in another way than the others";
    at = 0; run = [];
  }
  if (at || !data.length) return "The file does not go over in one row";
  if (data.some((s) => s.rules.some((r) => r.at != null))) return "The updater stops at one place in the middle of the file";
  if (data.some((s) => s.skipBlank)) return "Blank parts of the file are left out";
  if (t.sections.some((s) => s.kind === "once" && (s.s.tp?.odd || s.s.req?.odd))) return "A message with the size in it has bytes that follow no rule";
  if (!told(t)) return "The recording does not show that the keyboard makes room for a longer file";
  return null;
}

// Counters that run over: fine when the recording showed it, else not known
export function noteTurns(seen, tp, c) {
  for (const f of tp?.fields || []) {
    const x = f.alts[0];
    if (f.w >= 4 || isBool(x.v)) continue;
    const v = valueOf(x.v, c);
    if (v == null) continue;
    if (!seen.has(f)) seen.set(f, new Set());
    seen.get(f).add(Math.floor((x.a + x.m * v) / 2 ** (8 * f.w)));
  }
}
export function checkTurns(before, now) {
  for (const [f, turns] of now) {
    const had = before.get(f) || new Set();
    if (had.size < 2 && [...turns].some((q) => !had.has(q))) throw new LearnError("A counter in the messages would run over with a file this long, and the recording does not show what happens then.", "size");
  }
}
