// Looking a learned update over before it is believed, when it comes from
// somebody else: it says which messages go to a keyboard, so a wrong or a
// nasty one could wear the chip out, never end, or aim at the part of the
// chip that takes updates. Only what a real recording can hold passes.
// It can not know what a maker's own commands mean: a file is still only as
// good as the person it came from, and the owner is told so.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
const FLASH = 0x08000000, FLASH_END = 0x08200000;
const MAX = { size: 4 << 20, sections: 4000, passes: 16, messages: 400000, loop: 4096, wait: 180000, again: 50 };
const FRONT = "it writes to the part of the chip that takes updates";
const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const time = (v) => v == null || (typeof v === "number" && v >= 0 && v <= MAX.wait);
const bytesOf = (t) => (typeof t === "string" ? (t.match(/../g) || []).map((x) => parseInt(x, 16)) : []);

// Does this message count through places in the chip that lie in front of the
// program? Looked at for two turns of it: a number of four bytes that starts
// in front and grows by as much as the file does (by: null = by whole pages).
// (A fixed number says nothing: 08 00 00 00 is often just "command 8".)
function before(tp, base, first, by) {
  const b0 = bytesOf(tp.base), b1 = b0.slice(), moves = new Set();
  for (const f of tp.fields || []) {
    const a = (f.alts || []).find((x) => ["f", "seq", "k"].includes(x.v));
    if (!a) continue;
    [[b0, a.a + a.m * (a.v === "f" ? first : 0)], [b1, a.a + a.m * (a.v === "f" ? first + (by || 0) : 1)]].forEach(([b, v]) => {
      for (let i = 0; i < f.w; i++) { const k = f.be ? f.w - 1 - i : i; b[f.at + i] = Math.floor(v / 2 ** (8 * k)) & 255; }
    });
    for (let i = 0; i < f.w; i++) moves.add(f.at + i);
  }
  const at = (b, i, be) => (be ? (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3] : b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  for (let i = 0; i + 4 <= b0.length; i++) if ([0, 1, 2, 3].some((k) => moves.has(i + k))) for (const be of [false, true]) {
    const v = at(b0, i, be), d = at(b1, i, be) - v;
    if (v >= FLASH && v < base && (by ? d === by : d >= 512 && d % 512 === 0)) return true;
  }
  return false;
}

// { ok, why }
export function vet(t) {
  const no = (why) => ({ ok: false, why: `This file is not safe to use: ${why}. Nothing was used from it.` });
  try {
    const I = t.image;
    if (!whole(I?.size, 1024, MAX.size)) return no("the size in it is not one a keyboard has");
    if (!Array.isArray(t.sections) || !t.sections.length || t.sections.length > MAX.sections) return no("it is not a list of messages a keyboard gets");
    const base = I.info?.base ?? I.base, front = base > FLASH && base < FLASH_END ? base : 0;
    let messages = 0, passes = 0;
    const step = (s) => {
      if (!s || !["o", "i", "r"].includes(s.k)) return "it holds something that is not a message";
      if (!time(s.gap) || !time(s.wait) || !time(s.slow?.ms) || (s.m != null && !whole(s.m, 1, 1000))) return "it waits longer than a real update does";
      if (s.retry && !whole(s.retry.max, 0, MAX.again)) return "it repeats a message without end";
      return "";
    };
    const all = (list) => { for (const s of list || []) { const w = step(s); if (w) return w; } return ""; };
    for (const x of t.sections) {
      let w = "";
      if (x.kind === "once") { messages++; w = step(x.s); }
      else if (x.kind === "loop") {
        if (!whole(x.count, 0, MAX.loop) || !x.items?.length) return no("it repeats a message without end");
        messages += x.count * x.items.length; w = all(x.items);
        if (front && x.items.some((s) => s.k === "o" && before(s.tp, front, 0, null))) w ||= FRONT;
      } else if (x.kind === "pass") {
        const to = x.toEnd ? I.size : x.to;
        if (++passes > MAX.passes || !whole(x.from, 0, I.size) || !whole(to, 0, I.size)) return no("it writes the file over and over, or past its end");
        if (!x.pat?.length || !x.steps?.length || !x.pat.every((p) => whole(p.n, 1, 65536) && whole(p.s, 0, x.steps.length - 1))) return no("its pieces of the file make no sense");
        const pieces = Math.ceil((to - x.from) / x.pat.reduce((n, p) => n + p.n, 0)) * x.pat.length;
        messages += pieces;
        for (const r of x.rules || []) { if (r.P != null && !whole(r.P, 1, MAX.size)) return no("its pieces of the file make no sense"); messages += Math.ceil((to - x.from) / (r.P || I.size)) * r.items.length; w ||= all(r.items); }
        w ||= all(x.steps);
        if (front && x.pat.some((p) => x.steps[p.s].k === "o" && before(x.steps[p.s].tp, front, x.from, p.n))) w ||= FRONT;
      } else return no("it holds something that is not a message");
      if (w) return no(w);
      if (messages > MAX.messages) return no("it sends far more than an update needs");
    }
    const e = t.enter?.steps;
    if (e && (e.length > 200 || !e.every((s) => time(s.gap)))) return no("it waits longer than a real update does");
    return { ok: true, why: "" };
  } catch { return no("it is damaged"); }
}
