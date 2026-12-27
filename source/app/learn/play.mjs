// Sending what was learned, for app/learn. A template and an image become a
// list of steps (makePlan); play() goes through them on a link, checks every
// answer against what the recording showed, and stops at the first one that
// does not fit. The proof is the same code playing the stock image against
// the recording itself (recordingLink): every byte it would send must be the
// byte that was recorded.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { build, dataPart, lenOf, posOf } from "./frames.mjs";
import { checkTurns, forLonger, noteTurns } from "./grow.mjs";
import { evalSum, getN, putN } from "./sums.mjs";
import { LearnError, chKey, hx, same, unhx } from "./trace.mjs";

export class PlayError extends Error { constructor(m, more = {}) { super(m); Object.assign(this, more); } }

//--------------------------------------------------------------------+
// Numbers over the whole image
//--------------------------------------------------------------------+
// scope: "image", "from:<n>" (from the program's start), "pad:<q>:<fill>"
// (filled up to whole blocks), "less:<n>" (without its last n bytes),
// "upto:<n>" (its first n bytes),
// "lastpage:<q>" (its last page), "lastpagepad:<q>:<fill>"
export function wholePart(scope, img) {
  const [k, a, b] = scope.split(":");
  const q = +a, fill = +b;
  const pad = (x) => { const n = Math.ceil(x.length / q) * q; if (n === x.length) return x; const y = new Uint8Array(n).fill(fill); y.set(x); return y; };
  switch (k) {
    case "image": return img;
    case "from": return img.subarray(q);
    case "upto": return img.subarray(0, q);
    case "less": return img.subarray(0, img.length - q);
    case "pad": return pad(img);
    case "lastpage": return img.subarray(Math.floor((img.length - 1) / q) * q);
    case "lastpagepad": return pad(img.subarray(Math.floor((img.length - 1) / q) * q));
    default: throw new LearnError(`unknown part "${scope}"`);
  }
}
export function countOf(name, size, t) {
  const [k, q] = name.split(":");
  switch (k) {
    case "size": return size;
    case "end": return (t.image.base || 0) + size;
    case "endlast": return (t.image.base || 0) + size - 1;
    case "size-1": return size - 1;
    case "blocks": return Math.ceil(size / q);
    case "blocks-1": return Math.ceil(size / q) - 1;
    default: return null;
  }
}

//--------------------------------------------------------------------+
// Template + image -> steps
//--------------------------------------------------------------------+
// grow: the file may be longer than the recorded one (grow.mjs says when)
export function makePlan(t, img, { grow = false, turns = null } = {}) {
  if (grow && !turns && img.length > t.image.size) {
    t = forLonger(t);
    // what the counters did in the recording, then what they would do now
    const had = new Map(), now = new Map();
    makePlan(t, img.subarray(0, t.image.size), { turns: had });
    const ops = makePlan(t, img, { grow, turns: now });
    checkTurns(had, now);
    return ops;
  }
  const ops = [], memo = new Map(), prevOf = new Map();
  const size = img.length;
  const value = (x) => { const k = `${x.fn}|${x.neg || 0}|${x.k || 0}|${x.init || 0}|${x.x || 0}|${x.scope}`; if (!memo.has(k)) memo.set(k, evalSum(x, wholePart(x.scope, img))); return memo.get(k); };
  let g = 0, last = null;                      // last: where the latest row of pieces ended
  // check numbers over the whole image, inside a finished message
  const fillWhole = (tp, b, n) => {
    for (const p of tp.whole || []) {
      if (p.stock && !p.stock.every((x) => value(x) === x.v)) throw new LearnError(p.say, "ambiguous");   // only known for the recorded file
      let got = null;
      for (const a of p.alts) {
        const c = b.slice(p.at, p.at + p.w);
        if (a.lit) c.set(unhx(a.lit));
        else if (a.copy != null) c.set(img.subarray(a.copy, a.copy + p.w));
        else putN(c, (a.at ?? p.at) - p.at, a.w, a.be, value(a));
        if (got && !same(got, c)) throw new LearnError(p.say || "The recording does not settle what a number in one of the messages is.", "ambiguous");
        got = c;
      }
      b.set(got, posOf(tp, p.at, n));
    }
    if (grow) for (const p of tp.nums || []) {
      if (p.may) continue;                                                    // (an answer: misfit() takes either)
      if (!p.sure) { if (p.alts.some((a) => countOf(a.num, size, t) !== p.v)) throw new LearnError("A number in one of the messages may be the size of the file; the recording does not settle it, so only files up to the recorded size can go.", "ambiguous"); continue; }
      let got = null;
      for (const a of p.alts) { const v = countOf(a.num, size, t); if (got != null && got !== v) throw new LearnError("The recording does not settle how the size is told to the keyboard.", "ambiguous"); got = v; }
      putN(b, posOf(tp, p.at, n), p.w, p.be, got);
    }
  };
  const message = (tp, c, hist, key) => {
    if (turns) noteTurns(turns, tp, c);
    const dyn = tp.echo?.length;
    const make = (h) => {
      let b = build({ ...tp, sums: [], _base: undefined }, c, img, { hist: h, prev: prevOf.get(key), param: value });
      fillWhole(tp, b, tp.S ? c.n : 0);
      if (tp.sums?.length) b = resum(tp, c, b);
      return b;
    };
    if (dyn) { if (tp.whole?.length) make(FAKE); return make; }
    const b = make(null);
    if (tp.pad === "stale") prevOf.set(key, b);
    return b;
  };
  const add = (s, c, what, key) => {
    if (s.k === "o") { c.g = g++; ops.push({ k: "o", ch: s.ch, bytes: message(s.tp, c, null, key), gap: gapFor(s, c), retry: s.retry || null, what, f: s.tp.S ? c.f + c.n : null, mayFail: !!s.mayFail }); }
    else {
      const op = { k: s.k, ch: s.ch, ans: s.ans, c: { ...c, g }, whole: null, wait: s.wait, what, tail: !!s.tail, img, t, fill: fillWhole };
      if (s.k === "r") Object.assign(op, { bytes: message(s.req, c, null, key), busy: s.busy || [], m: s.m || 1, gap: s.gap || 0, none: !!s.none });
      ops.push(op);
    }
  };
  for (const [si, sec] of t.sections.entries()) {
    if (sec.kind === "once") {
      // what happens between the pieces also happens after the last one / before the first
      const near = sec.s.after != null ? last : sec.s.before != null ? ahead(si) : null;
      if (near) {
        const s = sec.s, r = s.after ?? s.before, f = near.f + (s.rel || 0);
        add(s, { f, n: s.n != null ? s.n : NaN, seq: near.seq, k: s.after != null ? near.turns[r] || 0 : -1, j: s.j || 0, from: near.from, to: near.to, N: near.N, S: near.S }, "between", `o${si}`);
        continue;
      }
      if (grow && size > t.image.size && sec.s.pay && !(sec.s.pay.f === 0 || sec.s.pay.f + sec.s.pay.n < t.image.size)) throw new LearnError("The last piece of the file goes in a message of its own kind, so only files up to the recorded size can go.", "size");
      const p = sec.s.pay || { f: 0, n: 0 };
      add(sec.s, { f: p.f, n: p.n, seq: 0, k: 0, j: 0, from: 0, to: size, N: 1, S: p.n || 1 }, sec.s.what || "message", `o${si}`);
    } else if (sec.kind === "loop") {
      let count = sec.count;
      if (grow && size > t.image.size) {
        if (sec.by && Math.ceil(t.image.size / sec.by) === count) count = Math.ceil(size / sec.by);
        else if (sec.by && count * sec.by < size) throw new LearnError("The keyboard was only told to clear the space the recorded file needs.", "size");
        else if (!sec.by) { /* the same turns whatever the size */ }
      }
      for (let k = 0; k < count; k++) sec.items.forEach((s, j) => add(s, { f: 0, n: 0, seq: k, k, j, from: 0, to: size, N: count, S: 1 }, "preparing", `l${si}.${j}`));
    } else pass(sec, si);
  }
  function ahead(si) {
    const sec = t.sections.slice(si).find((x) => x.kind === "pass");
    const to = sec.to === t.image.size ? size : sec.to;
    return { f: sec.from, seq: 0, from: sec.from, to, N: pieces(sec, to).length, S: sec.S };
  }
  function pieces(sec, to) {
    const list = [];
    for (let f = sec.from, i = 0; f < to; i++) {
      const p = sec.pat[i % sec.pat.length], n = Math.min(p.n, to - f);
      if (!(sec.skipBlank && isBlank(img, f, n))) list.push({ f, n, s: p.s, j: i % sec.pat.length });
      f += n;
    }
    return list;
  }
  function pass(sec, si) {
    const to = sec.to === t.image.size ? size : sec.to;
    const list = pieces(sec, to);
    const N = list.length;
    const turns = new Map();
    list.forEach((x, q) => {
      if (q > 0) {
        const rb = x.f - sec.from;
        let rule = null;
        for (const r of sec.rules) if (r.at === rb) { rule = r; break; } else if (r.P && rb % r.P === 0 && (!rule || r.P > rule.P)) rule = r;
        if (rule) {
          const k = turns.get(rule) || 0; turns.set(rule, k + 1);
          rule.items.forEach((s, j) => {
            const f = x.f + (s.rel || 0);
            add(s, { f, n: s.n != null ? Math.min(s.n, to - f) : NaN, seq: q, k, j, from: sec.from, to, N, S: sec.S }, "between", `r${si}.${sec.rules.indexOf(rule)}.${j}`);
          });
        }
      }
      add(sec.steps[x.s], { f: x.f, n: x.n, seq: q, k: q, j: x.j, from: sec.from, to, N, S: sec.S }, "data", `p${si}.${x.s}`);
    });
    last = { f: to, seq: N, from: sec.from, to, N, S: sec.S, turns: sec.rules.map((r) => turns.get(r) || 0) };
  }
  return ops;
}
const FAKE = Array.from({ length: 64 }, () => new Uint8Array(4096));
const isBlank = (img, f, n) => { for (let i = f; i < f + n; i++) if (img[i] !== 0xff) return false; return true; };
function gapFor(s, c) {
  let g = s.gap || 0;
  if (s.slow && c.f > c.from && (c.f - c.from) % s.slow.P === 0) g = Math.max(g, s.slow.ms);
  return g;
}
// the message's own check numbers, after everything else is in place
function resum(tp, c, b) {
  const n = tp.S ? c.n : 0;
  for (const r of tp.sums) {
    const at = posOf(tp, r.at, n), from = r.from, to = r.to === "at" ? at : r.to === "dend" ? tp.p + n : r.to === "dmax" ? Math.min(b.length, tp.p + tp.S) : b.length;
    let d;
    if (at >= from && at < to) {
      if (r.own === "zero") { d = b.slice(from, to); d.fill(0, at - from, Math.min(at - from + r.w, d.length)); }
      else { d = new Uint8Array(to - from - Math.min(r.w, to - at)); d.set(b.subarray(from, at)); d.set(b.subarray(Math.min(to, at + r.w), to), at - from); }
    } else d = b.subarray(from, Math.max(from, to));
    putN(b, at, r.w, r.be, evalSum(r, d));
    if (r.or && getN(b, r.or.at, 2, r.or.be) !== evalSum({ ...r, ...r.or }, d)) throw new LearnError("A check number in the messages has one byte or two, and one recording does not settle it.", "ambiguous");
  }
  return b;
}

//--------------------------------------------------------------------+
// Answers
//--------------------------------------------------------------------+
// null when the answer fits, else what is wrong with it
export function misfit(op, a, sent, hist, { otherUnit = false } = {}) {
  const A = op.ans, tp = A.tp;
  const n = tp.S ? op.c.n : 0;
  if (a.length !== lenOf(tp, n)) return `${a.length} bytes instead of ${lenOf(tp, n)}`;
  let want;
  want = build({ ...tp, sums: [], _base: undefined }, op.c, op.img, { hist });
  op.fill(tp, want, n);
  for (const e of A.echo || []) for (let i = 0; i < e.n; i++) want[posOf(tp, e.at + i, n)] = sent?.[posOfSent(e, i)] ?? 0;
  for (const r of A.said || []) putN(want, r.at, r.w, r.be, evalSum(r, (sent || EMPTY).subarray(r.from)));
  // a number in an answer that may be the size: the recorded one, or the new one
  for (const p of tp.nums || []) if (p.may && op.img.length !== op.t.image.size) { const at = posOf(tp, p.at, n), v = getN(a, at, p.w, p.be); if (p.alts.some((q) => countOf(q.num, op.img.length, op.t) === v)) putN(want, at, p.w, p.be, v); }
  for (const p of tp.whole || []) if (p.or) { const c = unhx(p.or), at = posOf(tp, p.at, n); if (same(c, a.subarray(at, at + p.w))) want.set(c, at); }
  if (tp.sums?.length) want = resum(tp, op.c, want);
  const free = A._free || Object.defineProperty(A, "_free", { value: new Set(expand(A.free)), enumerable: false })._free;
  const soft = A._soft || Object.defineProperty(A, "_soft", { value: new Set(expand(A.soft)), enumerable: false })._soft;
  for (let i = 0; i < tp.p + tp.R; i++) {
    if (free.has(i) || (otherUnit && soft.has(i))) continue;
    const o = posOf(tp, i, n);
    if (a[o] !== want[o]) return `byte ${o} is ${hx([a[o]])}, not ${hx([want[o]])}`;
  }
  if (tp.S) for (let i = 0; i < n; i++) if (a[tp.p + i] !== want[tp.p + i]) return `it read back different data at byte ${op.c.f + i} of the file`;
  return null;
}
const EMPTY = new Uint8Array(0);
const posOfSent = (e, i) => e.j + i;
export const expand = (r) => (r || []).flatMap(([a, n]) => Array.from({ length: n }, (_, i) => a + i));
export const ranges = (list) => { const out = []; for (const i of [...list].sort((a, b) => a - b)) { const l = out[out.length - 1]; if (l && l[0] + l[1] === i) l[1]++; else out.push([i, 1]); } return out; };

//--------------------------------------------------------------------+
// Playing
//--------------------------------------------------------------------+
const real = (ms) => new Promise((r) => setTimeout(r, ms));
// Resolves { sent, answers } or throws PlayError { at, of, what, wrote, started }
export async function play(ops, link, t, { onProgress = () => {}, log = () => {}, otherUnit = false, pace = 1 } = {}) {
  const sleep = link.sleep ? (ms) => link.sleep(ms) : real, now = link.now ? () => link.now() : () => Date.now();
  const used = new Set(ops.map((o) => chKey(o.ch)));
  const hist = [];
  let sent = null, sentOp = null, last = now(), wrote = false, n = 0, answers = 0;
  const total = ops.filter((o) => o.f != null).length || 1;
  let done = 0;
  const stop = (i, why, more = {}) => {
    const op = ops[i];
    const where = `step ${i + 1} of ${ops.length}`;
    throw new PlayError(`${why} (${where}).`, { at: i, of: ops.length, what: op.what, wrote, sent: n, ...more });
  };
  const rest = async (gap) => { const left = gap * pace - (now() - last); if (left > 0) await sleep(left); };
  const send = async (op, i) => {
    const b = typeof op.bytes === "function" ? op.bytes(hist) : op.bytes;
    const before = wrote; wrote = true;     // any of them may be the one that erases: from here the owner has to finish it
    try { await link.send(op.ch, b); } catch (e) {
      if (op.mayFail) { log(`-> ${hx(b)} (the keyboard left while this was sent)`); return b; }
      if (e instanceof ProofError) throw e;
      stop(i, before ? "The keyboard went away while it was being written" : "The keyboard went away", { cause: e, gone: true });
    }
    log(`-> ${hx(b)}`);
    return b;
  };
  // What came in before a message is sent is not the answer to it: something
  // came twice, or too late. After messages in a row, whose answers come
  // together, it is kept for as long as it may be one of those.
  let early = [];
  const before = (i) => {
    if (!i || ops[i - 1].k !== "o") early = [];
    const got = link.drop?.() || [];
    if (i && ops[i - 1].k === "o") early.push(...got); else for (const x of got) log(`<- ${hx(x.bytes)} (late or twice, skipped)`);
  };
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (op.k === "o") {
      await rest(op.gap || 0);
      before(i);
      sent = await send(op, i); sentOp = op; last = now(); n++;
      if (op.f != null) { done++; if (done % 32 === 0 || done === total) onProgress(done / total, op.f); }
      continue;
    }
    if (op.k === "i") {
      // One wait for the answer, whatever else the keyboard says meanwhile.
      // After it, only what had already come in is looked at (the PC was busy)
      let tries = 0, until = now() + (op.wait || 0), end = null;
      for (;;) {
        const left = until - now();
        if (left <= 0) end ??= now() + 50;
        const e = early.findIndex((q) => chKey(q.ch) === chKey(op.ch) && !misfit(op, q.bytes, sent, hist, { otherUnit }));
        let x = e >= 0 ? early.splice(e, 1)[0] : await link.next(Math.max(0, left), op.ch);
        if (x && (!used.has(chKey(x.ch))                                     // another part of the keyboard talking
          || (t.ignore?.some((q) => q.key === chKey(x.ch) && q.len === x.bytes.length && x.bytes[0] === q.first) && misfit(op, x.bytes, sent, hist, { otherUnit })))) {
          if (end === null || now() < end) continue;
          x = null;
        }
        const bad = x ? (chKey(x.ch) !== chKey(op.ch) ? "it came another way" : misfit(op, x.bytes, sent, hist, { otherUnit })) : "nothing came";
        if (!bad) { log(`<- ${hx(x.bytes)}`); hist.push(x.bytes); answers++; last = now(); break; }
        // the recording showed the maker's program sending again here: do the same
        const R = sentOp?.retry;
        if (R && tries < R.max && (x ? R.nak.some((q) => q === hx(x.bytes)) : R.silence)) { tries++; log("   (sent again, as the maker's program did)"); await rest(sentOp.gap || 0); await send(sentOp, i); last = now(); until = last + (op.wait || 0); end = null; continue; }
        if (op.tail && !x) break;                                            // it restarted before it answered
        if (x) log(`<- ${hx(x.bytes)} (not expected)`);
        stop(i, x ? `The keyboard gave an answer the recording does not have: ${bad}` : "The keyboard did not answer", { got: x ? hx(x.bytes) : null });
      }
      continue;
    }
    // the PC asks, until the answer is the one the recording ended on
    const until = now() + op.wait;
    let good = 0;
    const b = typeof op.bytes === "function" ? op.bytes(hist) : op.bytes;
    while (good < op.m) {
      await rest(op.gap || 0);
      let a = null;
      try { a = await link.read(op.ch, b, op.none ? 0 : lenOf(op.ans.tp, op.c.n || 0)); } catch (e) { if (e instanceof ProofError) throw e; if (op.tail || op.none) { a = null; } else if (!op.busy.includes(null)) stop(i, "The keyboard went away", { cause: e, gone: true }); }
      last = now();
      if (op.none) break;
      if (!a) { if (op.tail) break; if (op.busy.includes(null) && now() < until) continue; stop(i, "The keyboard did not answer"); }
      const bad = misfit(op, a, sent, hist, { otherUnit });
      if (!bad) { good++; log(`<- ${hx(a)}`); hist.push(a); answers++; continue; }
      const h = hx(a), stale = hist.length && good === 0 && op.ch.k === "fin" && same(a, hist[hist.length - 1]);
      if (good === 0 && (stale || op.busy.some((q) => q != null && fitsBusy(q, h))) && now() < until) continue;
      log(`<- ${h} (not expected)`);
      stop(i, `The keyboard gave an answer the recording does not have: ${bad}`, { got: h });
    }
  }
  onProgress(1, null);
  return { sent: n, answers };
}
// a "still busy" answer: hex with ".." where it may be anything
const fitsBusy = (q, h) => { if (q.length !== h.length) return false; for (let i = 0; i < q.length; i += 2) if (q[i] !== "." && q.substr(i, 2) !== h.substr(i, 2)) return false; return true; };

//--------------------------------------------------------------------+
// The recording as a keyboard: the proof
//--------------------------------------------------------------------+
export class ProofError extends Error { constructor(m, at) { super(m); this.at = at; } }
export function recordingLink(raw) {
  const host = raw.filter((s) => s.k !== "i"), ins = raw.filter((s) => s.k === "i");
  const pos = new Map(); let h = 0; for (const s of raw) { if (s.k !== "i") h++; else pos.set(s, h); }
  let p = 0, q = 0, lastB = null;
  const want = (k, ch, b) => {
    const s = host[p];
    if (!s) throw new ProofError("one message more than the recording has", p);
    if (s.k !== k || s.key !== chKey(ch)) throw new ProofError("another kind of message than the recording has", p);
    if (!same(s.b, b)) { let i = 0; while (s.b[i] === b[i]) i++; throw new ProofError(`byte ${i} of message ${p + 1} is ${hx([b[i] ?? 0])}, the recording has ${hx([s.b[i] ?? 0])}`, p); }
    p++;
    return s;
  };
  return {
    now: () => 0, sleep: async () => {},
    async send(ch, b) { want("o", ch, b); lastB = b; },
    async read(ch, b) { return want("r", ch, b).a; },
    async next() {
      const s = ins[q];
      // the next thing recorded is the same message again: the maker's program got no answer here
      const r = host[p];
      if ((!s || pos.get(s) > p) && r && r.k === "o" && lastB && same(r.b, lastB)) return null;
      if (!s) return null;
      q++;
      return { ch: s.ch, bytes: s.a };
    },
    get progress() { return { host: host.length, sent: p, ins: ins.length, read: q }; },
    get left() { return ins.slice(q); },
  };
}
