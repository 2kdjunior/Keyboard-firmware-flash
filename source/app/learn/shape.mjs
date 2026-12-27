// The shape of an update, for app/learn: from one session's steps and the
// places of the image in them (locate.mjs) to a list of sections (single
// messages, rows of data messages with what happens between them), each
// message explained byte by byte (frames.mjs).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { build, covered, evalField, explain, posOf, varNames } from "./frames.mjs";
import { evalSum, fnOf, getN, imageRules } from "./sums.mjs";
import { bodyOf } from "./locate.mjs";
import { misfit, ranges } from "./play.mjs";
import { LearnError, hx, same } from "./trace.mjs";

const isOut = (s) => s.k === "o";
const median = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const MAX_GAP = 3000;

//--------------------------------------------------------------------+
// Tidying: resends, polls, noise, broken off attempts
//--------------------------------------------------------------------+
// S: steps; loc: from locateFile. Returns { X: items, dropped }
// item: step + { car, side, busy, m, retry, seen (steps of the recording it stands for) }
export function tidy(S, loc) {
  const X = S.map((s, i) => ({ ...s, i, car: null, seen: [s] }));
  for (const c of loc.list) if (c.again == null) X[c.i].car = c;
  const gone = new Set();
  // a data message sent again
  for (const c of loc.list) if (c.again != null) {
    let p = X[c.again];
    const between = [];
    for (let i = c.i - 1; i > c.again && !(isOut(X[i]) && !gone.has(i)); i--) if (!gone.has(i)) between.unshift(i);
    const R = p.retry || (p.retry = { max: 0, silence: false, nak: [] });
    R.now = (R.now || 0) + 1; R.max = Math.max(R.max, R.now);
    const said = between.filter((i) => X[i].k === "i");
    if (!said.length) R.silence = true; else for (const i of said) { const h = hx(X[i].a); if (!R.nak.includes(h)) R.nak.push(h); }
    for (const i of [...between, c.i]) { gone.add(i); p.seen.push(X[i]); }
    p.t = X[c.i].t0 ?? p.t; p.tEnd = X[c.i].t;
  }
  let L = X.filter((x) => !gone.has(x.i));
  // a question (or order) sent again because the answer was missing or "busy"
  const out = [];
  for (let i = 0; i < L.length; i++) {
    let x = L[i];
    if (isOut(x) && !x.car && x.b.length) {
      for (;;) {
        let j = i + 1; while (j < L.length && L[j].k === "i") j++;
        if (j >= L.length || !isOut(L[j]) || L[j].car || L[j].key !== x.key || !same(L[j].b, x.b)) break;
        let z = j + 1; while (z < L.length && L[z].k === "i") z++;
        const a = L.slice(i + 1, j), b = L.slice(j + 1, z);
        if (!b.length || a.some((q) => q.car) || (a.length && (a.length !== b.length || a.every((q, n) => same(q.a, b[n].a))))) break;
        const R = x.retry || (x.retry = { max: 0, silence: false, nak: [], poll: true });
        R.max++;
        if (!a.length) R.silence = true;
        for (const q of a) { const h = hx(q.a); if (!R.nak.includes(h)) R.nak.push(h); }
        if (a.length) R.max = Math.max(R.max, 50);
        x = { ...x, seen: [...x.seen, ...a, L[j]], tEnd: L[j].t, retry: R };
        L = [...L.slice(0, i), x, ...L.slice(j + 1)];
      }
    }
    // the PC asks the same thing until the answer is what it waits for
    if (x.k === "r" && !x.car) {
      let j = i + 1;
      while (j < L.length && L[j].k === "r" && !L[j].car && L[j].key === x.key && same(L[j].b, x.b)) j++;
      const row = L.slice(i, j), end = row[row.length - 1];
      let m = 1;
      while (m < row.length && end.a && row[row.length - 1 - m].a && same(row[row.length - 1 - m].a, end.a)) m++;
      const busy = [...new Set(row.slice(0, row.length - m).map((q) => (q.a ? hx(q.a) : null)))];
      x = { ...x, a: end.a, busy, m, seen: row, tEnd: end.t, ask: median(row.slice(1).map((q, n) => q.t - row[n].t)) };
      i = j - 1;
    }
    out.push(x);
  }
  return out;
}

// An attempt that broke off before the one that went through: only the last counts
export function lastAttempt(X, size) {
  const outs = X.filter((x) => x.car && isOut(x));
  const runs = [];
  for (const x of outs) {
    const r = runs[runs.length - 1];
    if (r && x.car.f >= r.end && x.key === r.key) { r.end = x.car.f + x.car.n; r.list.push(x); } else runs.push({ key: x.key, from: x.car.f, end: x.car.f + x.car.n, list: [x] });
  }
  const start = Math.min(...runs.map((r) => r.from));
  const kind = (r) => { const x = r.list[Math.min(1, r.list.length - 1)]; return `${x.key}|${x.b.length}|${x.car.p}|${x.car.p ? x.b[x.hdr || 0] : ""}`; };
  let cut = null;
  for (let q = 1; q < runs.length; q++) {
    const a = runs[q - 1], b = runs[q];
    if (a.from === start && b.from === start && a.end < size && b.end >= a.end && kind(a) === kind(b)) cut = [a, b];
  }
  if (!cut) return { X, dropped: 0 };
  const i0 = X.indexOf(cut[0].list[0]), i1 = X.indexOf(cut[0].list[cut[0].list.length - 1]), i2 = X.indexOf(cut[1].list[0]);
  let n = 0;
  const alike = (a, b) => a.k === b.k && a.key === b.key && (a.k === "i" ? a.a.length === b.a.length : same(a.b, b.b));
  while (i0 - 1 - n >= 0 && i2 - 1 - n > i1 && alike(X[i0 - 1 - n], X[i2 - 1 - n])) n++;
  if (i0 > 0 && !n) throw new LearnError("The recording has a broken off try in it, and the second try starts differently. Record a clean update.", "damaged");
  return { X: X.slice(i2 - n), dropped: 1 };
}

//--------------------------------------------------------------------+
// Rows
//--------------------------------------------------------------------+
const sigOf = (x) => `${x.k}|${x.key}|${x.k === "i" ? "" : x.b.length}|${x.k === "o" ? "" : x.a ? x.a.length : "-"}|${x.car ? "d" : ""}`;
const layOf = (c) => `${c.g.key}|${c.g.L}|${c.p}|${c.S}|${c.inv ? 1 : 0}`;

// Cut a row of carriers where its kind changes for good, so each part follows one pattern
function pattern(list) {
  const N = list.length;
  for (let P = 1; P <= Math.min(1024, Math.max(1, N >> 1)); P++) {
    let good = true;
    for (let i = P; i < N && good; i++) {
      const a = list[i].car, b = list[i % P].car;
      good = layOf(a) === layOf(b) && (a.n === b.n || (i === N - 1 && a.n < b.n));
    }
    if (good) return P;
  }
  return 0;
}
export function rows(run) {
  const list = run;
  const P = pattern(list);
  if (P) return [{ list, P }];
  for (const [a, z] of [[1, 0], [0, 1], [1, 1], [2, 0], [0, 2], [2, 1], [1, 2], [2, 2]]) {
    if (list.length - a - z < 3) continue;
    const P2 = pattern(list.slice(a, list.length - z));
    if (P2) return [...list.slice(0, a).map((x) => ({ list: [x], P: 1 })), { list: list.slice(a, list.length - z), P: P2 }, ...list.slice(list.length - z).map((x) => ({ list: [x], P: 1 }))];
  }
  throw new LearnError("The pieces of the file have sizes that follow no pattern.", "layout");
}

// The steps between the pieces: which come after how many bytes
function betweenRules(X, row, from, noise) {
  const L = row.list, slots = [];
  let b = X.indexOf(L[0]);
  for (let q = 1; q < L.length; q++) {
    const a = b;
    b = X.indexOf(L[q], a);
    let items = X.slice(a + 1, b);
    if (noise) items = items.filter((x) => !noise.has(noiseKey(x)));
    slots.push({ q, rb: L[q].car.f - from, items, sig: items.map(sigOf).join(";") });
  }
  const by = new Map();
  for (const s of slots) (by.get(s.sig) || by.set(s.sig, []).get(s.sig)).push(s);
  let rules = [...by.values()].map((g) => ({ P: g.reduce((a, s) => gcd(a, s.rb), 0), g }));
  const choose = (s, R) => { let r = null; for (const x of R) if (x.at === s.rb) return x; else if (x.P && s.rb % x.P === 0 && (!r || x.P > r.P)) r = x; return r; };
  const wrong = (R) => slots.filter((s) => { const r = choose(s, R); return !r || r.g[0].sig !== s.sig; }).length;
  // one or two places with nothing new in them, only something once more or once less than
  // everywhere else: lost, late or twice in the recording. Chance, not a rule
  const asked = (s) => s.items.filter((x) => x.k !== "i").map(sigOf), often = rules.filter((r) => r.g.length > 2);
  if (rules.some((r) => r.g.length <= 2 && r.g.some((s) => { const q = choose(s, often), usual = q && asked(q.g[0]); return q && asked(s).every((m) => usual.includes(m)); }))) return null;
  if (wrong(rules)) {
    // a few places that are different: remembered by their place
    const odd = rules.filter((r) => r.g.length <= 2), rest = rules.filter((r) => r.g.length > 2);
    rules = [...rest, ...odd.flatMap((r) => r.g.map((s) => ({ at: s.rb, g: [s] })))];
    if (odd.reduce((a, r) => a + r.g.length, 0) > 8 || wrong(rules)) return null;
  }
  const n = slots[0]?.items ? rules : [];
  return n.filter((r) => r.g[0].items.length || rules.length > 1).map((r) => ({ ...(r.at != null ? { at: r.at } : { P: r.P }), slots: r.g }));
}
const noiseKey = (x) => (x.k === "i" ? `${x.key}|${x.a.length}|${x.a[0]}` : "-");

// Answers that come later than the next message: put each one back with its question
function unpipe(X, row) {
  const L = row.list, a = X.indexOf(L[0]), last = X.indexOf(L[L.length - 1]);
  let z = last + 1; while (z < X.length && X[z].k === "i") z++;
  const part = X.slice(a, z);
  if (part.some((x) => !x.car && x.k !== "i")) return null;
  const ins = part.filter((x) => x.k === "i" && !x.car);
  const per = Math.floor(ins.length / L.length);
  if (!per || per > 2) return null;
  // (never before its question: then something came twice)
  let asked = 0, said = 0;
  for (const x of part) if (x.car) asked++; else if (++said > per * asked) return null;
  const extra = ins.slice(per * L.length), out = [];
  L.forEach((x, i) => { out.push(x, ...ins.slice(i * per, (i + 1) * per)); });
  return [...X.slice(0, a), ...out, ...extra, ...X.slice(z)];
}

//--------------------------------------------------------------------+
// Explaining the messages
//--------------------------------------------------------------------+
const notes = { list: [] };
export const takeNotes = () => { const l = notes.list; notes.list = []; return l; };
export const note = (s) => { if (!notes.list.includes(s)) notes.list.push(s); };

const kindWord = (what) => (what === "data" ? "data messages" : "messages between the data");
function explainSent(frames, tp0, img, what, periods, prefer) {
  const names = varNames(frames[0].c, periods), P = periods.filter((x) => x > 1);
  const dscopes = ["cum", ...P.flatMap((p) => [`prevpage:${p}`, `next:${p}`, `prev:${p}`])];
  const { tp, left } = explain(frames, tp0, img, { names, dscopes, prefer });
  if (left.length) {
    const run = ranges(left).sort((a, b) => b[1] - a[1])[0];
    if (run[1] > Math.max(256, tp.S / 2)) throw new LearnError("Soul HE could not tell the file's bytes from the rest of the messages.", "layout");
    if (left.length >= 4 && run[1] >= 4) throw new LearnError(`${run[1]} bytes in the ${kindWord(what)} change every time and follow no rule Soul HE knows. That is what a signature or encryption looks like, so this keyboard is left alone.`, "signed");
    throw new LearnError(`Byte ${posOf(tp, left[0], tp.S)} of the ${kindWord(what)} changes in a way that follows no rule Soul HE knows.`, "unexplained");
  }
  return tp;
}

function explainAnswer(frames, tp0, img, periods) {
  if (frames.some((f) => f.b.length !== frames[0].b.length) && !tp0.S) throw new LearnError("The keyboard's answers change length in a way that follows no rule.", "layout");
  const m = frames.length, names = varNames(frames[0].c, periods), P = periods.filter((x) => x > 1);
  const { tp, left } = explain(frames, tp0, img, { names, dscopes: ["cum", ...P.flatMap((p) => [`prevpage:${p}`, `next:${p}`, `prev:${p}`])] });
  // bytes that repeat what was just sent: said that way, whatever else fits
  const len = tp.p + tp.R, echo = [];
  const varies = [];
  for (let i = 0; i < len; i++) { const at = (f) => f.b[posOf(tp, i, f.n)]; if (frames.some((f) => at(f) !== at(frames[0]))) varies.push(i); }
  const inSum = (i) => tp.sums.some((s) => i >= s.at && i < s.at + s.w);
  if (frames.every((f) => f.sent)) for (const i of varies) {
    if (inSum(i) || echo.some((e) => i >= e.at && i < e.at + e.n)) continue;
    let best = null;
    const max = Math.min(...frames.map((f) => f.sent.length));
    for (let j = 0; j < max; j++) if (frames.every((f) => f.b[posOf(tp, i, f.n)] === f.sent[j])) {
      let n = 1;
      while (i + n < len && varies.includes(i + n) && !inSum(i + n) && j + n < max && frames.every((f) => f.b[posOf(tp, i + n, f.n)] === f.sent[j + n])) n++;
      if (!best || n > best.n || (n === best.n && Math.abs(j - i) < Math.abs(best.j - i))) best = { at: i, n, j };
    }
    if (best && m >= 3) echo.push(best);
  }
  // next to it, bytes that were the same every time but also stand in what was sent: the last, shorter piece may change them
  const said1 = (i, j) => i >= 0 && j >= 0 && i < len && !varies.includes(i) && !inSum(i) && frames.every((f) => j < f.sent.length && f.b[posOf(tp, i, f.n)] === f.sent[j]);
  for (const e of echo) { while (said1(e.at - 1, e.j - 1)) { e.at--; e.j--; e.n++; } while (said1(e.at + e.n, e.j + e.n)) e.n++; }
  const echoed = (i) => echo.some((e) => i >= e.at && i < e.at + e.n);
  tp.fields = tp.fields.filter((f) => { for (let i = f.at; i < f.at + f.w; i++) if (varies.includes(i) && !echoed(i)) return true; return false; });
  tp.dsums = tp.dsums.filter((f) => { for (let i = f.at; i < f.at + f.w; i++) if (!echoed(i)) return true; return false; });
  tp.echo = [];
  const covers = (i) => [...tp.fields, ...tp.dsums].some((f) => i >= f.at && i < f.at + f.w);
  // a constant byte inside a number that is now said by its echo: back in place
  const base = Uint8Array.from(tp.base.match(/../g) || [], (x) => parseInt(x, 16));
  for (let i = 0; i < len; i++) if (!varies.includes(i) && !covers(i) && !inSum(i)) base[i] = frames[0].b[posOf(tp, i, frames[0].n)];
  tp.base = hx(base);
  let free = left.filter((i) => !echoed(i));
  // a check number over what was just sent
  const said = [];
  if (!tp.S && frames.every((f) => f.sent)) for (const i of [...free]) {
    if (!free.includes(i)) continue;
    let r = null;
    for (const w of [4, 2, 1]) for (let at = Math.max(0, i - w + 1); at <= i && at + w <= tp.p && !r; at++) if (![...Array(w).keys()].some((q) => echoed(at + q))) r = saidSum(frames, at, w);
    if (r) { said.push(r); free = free.filter((q) => q < r.at || q >= r.at + r.w); }
  }
  if (free.length) note(`${free.length} byte${free.length > 1 ? "s" : ""} in the keyboard's answers follow no rule and are not checked`);
  return { tp, echo, free: ranges(free), ...(said.length ? { said } : {}) };
}
export function saidSum(frames, at, w) {
  if (frames.length > 1 && new Set(frames.slice(0, 32).map((f) => hx(f.sent))).size * w < 3) return null;
  for (const from of [0, 1, 2]) for (const r0 of imageRules()) {
    if (fnOf(r0.fn).w !== w) continue;
    for (const be of w > 1 ? [false, true] : [false]) { const r = { ...r0, at, w, be, from }; if (frames.every((f) => evalSum(r, f.sent.subarray(from)) === getN(f.b, at, w, be))) return r; }
  }
  return null;
}

const waitFor = (seen) => Math.min(120000, Math.round(Math.max(2000, seen * 5) + (seen > 300 ? 5000 : 0)));

// frames of one item (the same place in every slot of a rule, or the data messages of one kind)
function makeStep(list, img, what, periods, prefer = []) {
  const x0 = list[0].x, c0 = x0.car;
  const tpFor = (hdr) => (c0 ? { L: c0.g.L, p: c0.p, S: c0.S, R: c0.g.L - c0.p - c0.S, ...(c0.inv ? { inv: true } : {}) } : null);
  const plain = (b) => ({ L: b.length, p: b.length, S: 0, R: 0 });
  const s = { k: x0.k, ch: x0.ch };
  Object.defineProperty(s, "few", { value: list.length < 3 ? list.map(({ x }) => x) : null, enumerable: false });
  const gaps = list.map(({ x }) => x.gap).filter((g) => g != null);
  if (x0.k === "o") {
    s.tp = explainSent(list.map(({ x, c, hist }) => ({ b: x.b, c, n: x.car ? x.car.n : 0, hist })), tpFor() || plain(x0.b), img, what, periods, prefer);
    s.gap = Math.min(MAX_GAP, Math.round(median(gaps) * 100) / 100);
    if (c0 && periods.length) for (const P of [...periods].sort((a, b) => b - a)) {
      const at = list.filter(({ c }) => c.f > c.from && (c.f - c.from) % P === 0).map(({ x }) => x.gap), rest = list.filter(({ c }) => c.f > c.from && (c.f - c.from) % P).map(({ x }) => x.gap);
      if (at.length && rest.length && median(at) > 2 * median(rest) + 1) { s.gap = Math.min(MAX_GAP, median(rest)); s.slow = { P, ms: Math.min(MAX_GAP, median(at)) }; break; }
    }
    const R = list.map(({ x }) => x.retry).filter(Boolean);
    if (R.length) s.retry = { max: Math.max(...R.map((r) => r.max)), silence: R.some((r) => r.silence), nak: [...new Set(R.flatMap((r) => r.nak))] };
    return s;
  }
  const took = Math.max(...list.map(({ x }) => x.took || 0));
  s.wait = waitFor(took);
  if (x0.k === "r") {
    s.req = explainSent(list.map(({ x, c, hist }) => ({ b: x.b, c: { ...c, n: NaN }, n: 0, hist })), plain(x0.b), img, what, periods);
    const ms = [...new Set(list.map(({ x }) => x.m || 1))];
    if (ms.length > 1) throw new LearnError("The maker's program asks the keyboard a changing number of times.", "layout");
    s.m = ms[0];
    s.busy = busyMasks([...new Set(list.flatMap(({ x }) => x.busy || []))]);
    s.gap = Math.round(median(list.map(({ x }) => x.ask || x.gap || 0)) * 100) / 100;
    if (list.every(({ x }) => !x.a)) { s.none = true; s.ans = { tp: { ...plain(new Uint8Array(0)), mode: "A", base: "", fields: [], sums: [], dsums: [], echo: [] }, echo: [], free: [] }; return s; }
    if (list.some(({ x }) => !x.a)) throw new LearnError("The keyboard answers one question only sometimes.", "layout");
  }
  s.ans = explainAnswer(list.map(({ x, c, hist, sent }) => ({ b: x.a, c, n: x.car ? x.car.n : 0, hist, sent })), tpFor() || plain(x0.a), img, periods);
  return s;
}
// many different "busy" answers: keep what they have in common
function busyMasks(list) {
  const known = list.filter((h) => h != null);
  if (known.length <= 8) return list;
  const by = new Map();
  for (const h of known) (by.get(h.length) || by.set(h.length, []).get(h.length)).push(h);
  const out = [...by.values()].map((g) => { let r = ""; for (let i = 0; i < g[0].length; i += 2) r += g.every((h) => h.substr(i, 2) === g[0].substr(i, 2)) ? g[0].substr(i, 2) : ".."; return r; });
  return list.includes(null) ? [...out, null] : out;
}

//--------------------------------------------------------------------+
// All of it
//--------------------------------------------------------------------+
// X from tidy(), runs: rows of carriers as [items]. Returns { sections, X, ignore }
// where a "once" section still holds its item (sec.x) for learn.mjs to look at.
export function shape(X, runs, img) {
  const rowsAll = runs.flatMap((r) => rows(r).map((q) => ({ ...q, whole: r })));
  const ignore = new Map();
  // what comes between the pieces, trying the usual reasons why it looks uneven
  for (const row of rowsAll) {
    const from = row.list[0].car.f;
    row.from = from;
    if (row.list.length === 1) { row.rules = []; continue; }
    let r = betweenRules(X, row, from, null);
    if (!r) {
      const a = X.indexOf(row.list[0]), z = X.indexOf(row.list[row.list.length - 1]);
      const cnt = new Map();
      for (const x of X.slice(a, z)) if (x.k === "i" && !x.car) cnt.set(noiseKey(x), (cnt.get(noiseKey(x)) || 0) + 1);
      const rare = new Set([...cnt].filter(([, n]) => n < Math.max(3, row.list.length * 0.1)).map(([k]) => k));
      if (rare.size && (r = betweenRules(X, row, from, rare))) {
        for (const x of X.slice(a, z)) if (rare.has(noiseKey(x)) && !x.car) ignore.set(noiseKey(x), { key: x.key, len: x.a.length, first: x.a[0] });
        const drop = new Set(X.slice(a, z).filter((x) => rare.has(noiseKey(x)) && !x.car));
        X = X.filter((x) => !drop.has(x));
      }
    }
    if (!r) { const Y = unpipe(X, row); if (Y && (r = betweenRules(Y, row, from, null))) X = Y; }
    if (!r) throw new LearnError("What happens between the pieces of the file follows no pattern.", "layout");
    row.rules = r;
  }
  // numbering, gaps, what was said before each step
  let g = 0, sent = null, last = null, hist = [];
  X.forEach((x, i) => {
    x.gap = last == null ? 0 : Math.max(0, x.seen[0].t - last);
    x.took = last == null ? 0 : Math.max(0, (x.tEnd ?? x.t) - last);
    last = x.tEnd ?? x.t;
    x.hist = hist; x.sent = sent; x.histN = (X[i - 1]?.histN || 0) + (i && X[i - 1].a ? (X[i - 1].k === "r" ? X[i - 1].m || 1 : 1) : 0);
    if (isOut(x)) { x.g = g++; sent = x.b; } else { x.g = g; if (x.a) hist = [...hist, ...Array(x.k === "r" ? x.m || 1 : 1).fill(x.a)].slice(-3); }
  });
  const sections = [];
  let at = 0, prevRow = null;
  const once = (list) => { for (const x of list) sections.push({ kind: "once", x }); };
  for (const row of rowsAll) {
    const a = X.indexOf(row.list[0], at), z = X.indexOf(row.list[row.list.length - 1], a);
    if (a < at) throw new LearnError("The rows of data in the recording overlap.", "order");
    const glue = X.slice(at, a);
    const L = row.list, from = row.from, to = L[L.length - 1].car.f + L[L.length - 1].car.n, N = L.length, S = Math.max(...L.map((x) => x.car.S));
    const skip = L.some((x, i) => i && x.car.f !== L[i - 1].car.f + L[i - 1].car.n);
    const periods = [...new Set([...row.rules.map((r) => r.P).filter((p) => p && p <= 65536), ...(row.P > 1 ? [L.slice(0, row.P).reduce((s, x) => s + x.car.n, 0)] : [])])].filter((p) => p !== S || row.P > 1);
    const base = { from, to, N, S };
    // the data messages, one description per kind and size
    const kinds = new Map();
    L.forEach((x, q) => { const k = `${layOf(x.car)}|${row.P > 1 ? L[q % row.P].car.n : ""}`; (kinds.get(k) || kinds.set(k, []).get(k)).push({ x, c: { ...base, f: x.car.f, n: x.car.n, seq: q, k: q, g: x.g, j: q % row.P }, hist: x.hist, sent: x.sent }); });
    const steps = [...kinds.values()].map((list) => makeStep(list, img, "data", periods));
    const keys = [...kinds.keys()];
    const pat = L.slice(0, row.P).map((x, q) => ({ n: x.car.n, s: keys.indexOf(`${layOf(x.car)}|${row.P > 1 ? x.car.n : ""}`) }));
    const rules = row.rules.map((r) => ({
      ...(r.at != null ? { at: r.at } : { P: r.P }),
      first: null,
      items: r.slots[0].items.map((_, j) => {
        const rel = r.slots[0].items[j].car ? r.slots[0].items[j].car.f - (from + r.slots[0].rb) : 0;
        const list = r.slots.map((s, k) => {
          const x = s.items[j];
          if (x.car && x.car.f - (from + s.rb) !== rel) throw new LearnError("The data that is read back comes in an order that follows no pattern.", "order");
          return { x, c: { ...base, f: from + s.rb + rel, n: x.car ? x.car.n : NaN, seq: s.q, k, g: x.g, j }, hist: x.hist, sent: x.sent };
        });
        const st = makeStep(list, img, "between", [...new Set([...periods, ...(r.P ? [r.P] : []), S])].filter((p) => p <= 65536), steps.filter((s) => s.k === "o" && s.ch.k === list[0].x.ch.k).flatMap((s) => s.tp.fields.filter((f) => f.at + f.w <= s.tp.p)));
        if (r.slots[0].items[j].car) { st.rel = rel; st.n = Math.max(...list.map(({ x }) => x.car.n)); }
        return st;
      }),
    }));
    rules.forEach((r, i) => { delete r.first; const s0 = row.rules[i].slots[0]; Object.defineProperty(r, "first", { value: s0.items.map((x) => ({ x, f: from + s0.rb })), enumerable: false }); });
    const sec = { kind: "pass", from, to, S, pat, steps, rules, ...(skip ? { skipBlank: true } : {}) };
    // after the previous row / before this one
    let lo = 0, hi = glue.length;
    if (prevRow) lo = borrow(prevRow, glue, 1);
    hi = glue.length - borrow({ sec, base, rules }, glue.slice(lo), -1);
    glue.forEach((x, i) => { if (x.like && i >= lo && i < hi) x.like = null; });
    once(glue);
    sections.push(sec);
    prevRow = { sec, base, rules, turns: row.rules.map((r) => r.slots.length) };
    at = z + 1;
  }
  const rest = X.slice(at);
  borrow(prevRow, rest, 1);
  once(rest);
  return { sections, X, ignore: [...ignore.values()] };

  // the same steps as between two pieces, once more at the end (or the start)
  function borrow(P, list, dir) {
    let best = 0, how = null;
    P.rules.forEach((r, ri) => {
      let n = 0;
      const got = [];
      while (n < r.items.length && n < list.length) {
        const j = dir > 0 ? n : r.items.length - 1 - n, x = dir > 0 ? list[n] : list[list.length - 1 - n], s = r.items[j];
        if (s.k !== x.k || x.key !== keyOf(s) || x.car || s.n != null) break;
        if (x.k !== "i" && x.b.length !== (s.tp || s.req).L) break;
        if (x.k !== "o" && (!x.a || x.a.length !== s.ans.tp.L)) break;
        const c = { ...P.base, f: (dir > 0 ? P.base.to : P.base.from) + (s.rel || 0), n: NaN, seq: dir > 0 ? P.base.N : 0, k: dir > 0 ? P.turns[ri] : -1, j, g: x.g };
        if (!narrow(s, c, x, img)) { if (s.k === "o" || dir < 0) break; got.push([x, null]); n++; continue; }
        got.push([x, { ...s, j, [dir > 0 ? "after" : "before"]: ri }]);
        n++;
      }
      while (got.length && !got[got.length - 1][1]) { got.pop(); n--; }
      if (n > best) { best = n; how = got; }
    });
    if (how) for (const [x, s] of how) if (s) x.like = s;
    return best;
  }
}
// does this description give exactly what was recorded here
export function says(s, c, x, img) {
  try {
    if (s.k === "r" && (x.m || 1) !== s.m) return false;
    const t = s.k === "o" ? s.tp : s.req;
    if (t && !same(build(t, c, img, { hist: x.hist }), x.b)) return false;
    return s.k === "o" || !misfit({ ans: s.ans, c, img, fill() {} }, x.a, x.sent, x.hist);
  } catch { return false; }
}
// The same, and one more look at a number that fitted several rules: only the
// rules that also give this message stay
function narrow(s, c, x, img) {
  const cuts = [];
  const cut = (tp, b, cc) => {
    for (const f of tp?.fields || []) {
      const v = getN(b, posOf(tp, f.at, 0), f.w, f.be), keep = f.alts.filter((a) => { try { return evalField({ ...f, alts: [a] }, cc) === v; } catch { return false; } });
      if (keep.length && keep.length < f.alts.length) cuts.push([f, f.alts, keep]);
    }
  };
  if (s.k === "o" && !s.tp.S) cut(s.tp, x.b, c);
  if (s.k === "r") cut(s.req, x.b, c);
  if (s.k !== "o" && !s.ans.tp.S && x.a) cut(s.ans.tp, x.a, c);
  for (const [f, , keep] of cuts) f.alts = keep;
  const good = says(s, c, x, img);
  if (!good) for (const [f, was] of cuts) f.alts = was;
  return good;
}
const keyOf = (s) => `${s.ch.k}:${s.ch.r ?? s.ch.ep ?? `${s.ch.bm}.${s.ch.req}`}`;
export { covered, fnOf, evalSum, getN, bodyOf };
