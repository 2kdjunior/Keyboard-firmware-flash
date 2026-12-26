// For the learn_* tests: made-up update protocols, one per seed. Each is a
// keyboard that checks EVERY byte it is sent (its own small code, nothing from
// app/learn) and an updater that talks to it the way it wants.
import { Rec, program, rng } from "./learn_rec.mjs";
import { hx } from "../learn/trace.mjs";

//--------------------------------------------------------------------+
// Check numbers, written the slow and plain way
//--------------------------------------------------------------------+
const bits = (b, poly, c, top, mask, sh) => { for (const v of b) { c ^= v << sh; for (let i = 0; i < 8; i++) c = c & top ? ((c << 1) ^ poly) & mask : (c << 1) & mask; } return c; };
const sum = (b, m) => b.reduce((a, v) => (a + v) % m, 0);
const T32 = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = T32[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const ccitt = (b) => bits(b, 0x1021, 0xffff, 0x8000, 0xffff, 8);
const modbus = (b) => { let c = 0xffff; for (const v of b) { c ^= v; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; } return c; };
export const SUMS = {
  sum8: [1, (b) => sum(b, 256)], neg8: [1, (b) => (256 - sum(b, 256)) % 256], inv8: [1, (b) => 255 - sum(b, 256)], xor8: [1, (b) => b.reduce((a, v) => a ^ v, 0)],
  sum16: [2, (b) => sum(b, 65536)], crc8: [1, (b) => bits(b, 0x07, 0, 0x80, 0xff, 0)], ccitt: [2, ccitt], xmodem: [2, (b) => bits(b, 0x1021, 0, 0x8000, 0xffff, 8)], modbus: [2, modbus],
  crc32: [4, crc32], sum32: [4, (b) => sum(b, 4294967296)], inv32: [4, (b) => 4294967295 - sum(b, 4294967296)], magicsum: [1, (b) => (sum(b, 256) + 0x5d) % 256],
};

//--------------------------------------------------------------------+
// A protocol
//--------------------------------------------------------------------+
export function makeProto(seed, force = {}) {
  const f = rng(seed * 7919 + 17);
  const p = { seed };
  p.via = f.pick(["hid", "hid", "hid", "feature", "bulk", "ctl"]);
  const big = p.via === "bulk" || p.via === "ctl";
  p.S = f.pick(big ? [64, 128, 256, 512, 1024, 2048, 4096] : [8, 16, 24, 32, 48, 52, 56]);
  p.rid = p.via === "hid" || p.via === "feature" ? f.pick([0, 0, 1, 4]) : 0;
  p.magic = f.pick([[], [0xaa], [0x55, 0xaa], [0xa5]]);
  p.cmd = { hello: f.int(1, 40), start: f.int(41, 60), data: f.int(61, 90), page: f.int(91, 110), end: f.int(111, 130), run: f.int(131, 150), verify: f.int(151, 170) };
  p.count = f.pick([null, { w: 1 }, { w: 2, be: false }, { w: 2, be: true }, { w: 4, be: false }]);
  if (p.count) { p.count.first = f.pick([0, 0, 1]); p.count.all = f() < 0.3; }       // all: every message counts, not only the data
  p.addr = f.pick([null, { w: 4, be: true, base: 1, unit: 1 }, { w: 4, be: false, base: 1, unit: 1 }, { w: 3, be: true, base: 0, unit: 1 }, { w: 3, be: false, base: 0, unit: 1 }, { w: 2, be: false, base: 0, unit: p.S }, { w: 4, be: false, base: 0, unit: 4 }]);
  if (!p.addr && !p.count) p.addr = { w: 4, be: false, base: 1, unit: 1 };
  p.len = f.pick([null, { w: p.S > 255 ? 2 : 1, be: f() < 0.5, c: 0 }, { w: 2, be: f() < 0.5, c: f.pick([0, 2]) }]);
  p.left = f() < 0.15 ? { w: 4, be: false } : null;
  p.sum = f.pick([null, "sum8", "neg8", "inv8", "xor8", "sum16", "crc8", "ccitt", "xmodem", "modbus", "crc32", "magicsum"]);
  p.sumAt = f.pick(["front", "end"]); p.sumOver = f.pick(["data", "all"]); p.sumBe = f() < 0.5;
  p.ack = f.pick(["none", "plain", "count", "sum", "head"]);
  p.page = f.pick([0, 0, 1024, 2048, 4096]); if (p.page % p.S) p.page = p.S * 32;
  p.pageSum = f.pick([null, "crc32", "sum8", "ccitt"]);
  p.startSum = f.pick([null, null, "crc32", "sum32"]); p.endSum = f.pick([null, "crc32", "sum32", "inv32", "ccitt", "modbus", "sum16"]);
  p.tail = f.pick(["pad", "short"]); p.fill = f.pick([0xff, 0]);
  if (!p.len && p.tail === "pad") p.whole = true;                                           // the keyboard can't know how much of the last one counts
  p.verify = f.pick([null, null, "pass", "read"]);
  p.challenge = f() < 0.4 ? f.pick([4, 8, 16]) : 0;
  p.base = f.pick([0x08004000, 0x08008000, 0x08010000, 0x00004000]);
  p.size = f.int(60, 200) * 256 + f.int(0, 255) * (p.whole ? 0 : 1);
  Object.assign(p, force);
  if (p.S > 256) p.size = Math.max(p.size, p.S * 24 + 77);
  if (p.whole) p.size = Math.ceil(p.size / p.S) * p.S;
  if (p.count?.w === 1 && p.via !== "hid") p.count.w = 2;
  p.head = p.magic.length + 1 + (p.count ? p.count.w : 0) + (p.addr ? p.addr.w : 0) + (p.len ? p.len.w : 0) + (p.left ? 4 : 0) + (p.sum && p.sumAt === "front" ? SUMS[p.sum][0] : 0);
  p.foot = p.sum && p.sumAt === "end" ? SUMS[p.sum][0] : 0;
  p.L = big ? p.head + p.S + p.foot : p.tail === "short" ? p.head + p.S + p.foot : Math.max(64, p.head + p.S + p.foot);
  if (!big && p.L > 64) { p.L = p.head + p.S + p.foot; }
  return p;
}
const put = (b, o, w, be, v) => { for (let i = 0; i < w; i++) { b[o + (be ? w - 1 - i : i)] = v % 256; v = Math.floor(v / 256); } };
const get = (b, o, w, be) => { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + b[o + (be ? i : w - 1 - i)]; return v; };

// one message: cmd, number of this message, place, data or a body of its own
function frame(p, cmd, n, at, data, total) {
  const m = p.tail === "short" && data ? p.head + data.length + p.foot : p.L, b = new Uint8Array(m).fill(data && data.length < p.S ? p.fill : 0);
  b.fill(0, 0, p.head); if (p.foot) b.fill(0, m - p.foot);
  if (data && p.L > p.head + p.S + p.foot) b.fill(0, p.head + p.S);
  let o = 0;
  for (const v of p.magic) b[o++] = v;
  b[o++] = cmd;
  if (p.count) { put(b, o, p.count.w, p.count.be, n); o += p.count.w; }
  if (p.addr) { put(b, o, p.addr.w, p.addr.be, (at + (p.addr.base ? p.base : 0)) / p.addr.unit); o += p.addr.w; }
  if (p.len) { put(b, o, p.len.w, p.len.be, (data ? data.length : 0) + p.len.c); o += p.len.w; }
  if (p.left) { put(b, o, 4, false, data ? total - at - data.length : 0); o += 4; }
  const sumAt = p.sumAt === "front" ? o : m - p.foot;
  if (data) b.set(data, p.head);
  if (p.sum) { const [w, fn] = SUMS[p.sum]; const d = p.sumOver === "data" ? b.subarray(p.head, m - p.foot) : Uint8Array.from([...b.subarray(0, sumAt), ...b.subarray(sumAt + w)]); put(b, sumAt, w, p.sumBe, fn(d)); }
  return b;
}
// where a body of a command message (not data) starts
const bodyAt = (p) => p.head;

//--------------------------------------------------------------------+
// The keyboard
//--------------------------------------------------------------------+
export class Board {
  constructor(p, seed = 1) { this.p = p; this.r = rng(seed * 104729 + 5); this.flash = new Uint8Array(1 << 18).fill(0xee); this.bad = []; this.n = p.count ? p.count.first : 0; this.g = this.n; this.at = 0; this.state = "idle"; this.key = null; this.done = false; this.checked = 0; }
  no(why) { if (this.bad.length < 5) this.bad.push(why); return this.p.ack === "none" ? null : Uint8Array.from([0xee, 0xee, ...new Array(30).fill(0)]); }
  ack(b, extra) {
    const p = this.p;
    if (extra) return extra;
    if (p.ack === "none") return null;
    const a = new Uint8Array(32); a[0] = 0x06; a[1] = b[p.magic.length];
    if (p.ack === "count" && p.count) put(a, 4, p.count.w, p.count.be, get(b, p.magic.length + 1, p.count.w, p.count.be));
    if (p.ack === "head") a.set(b.subarray(0, Math.min(p.head, 24)), 6);
    if (p.ack === "sum") put(a, 8, 2, false, sum(b, 65536));
    return a;
  }
  handle(b) {
    const p = this.p, cmd = b[p.magic.length], body = b.subarray(bodyAt(p));
    const counted = p.count?.all;
    // every byte of the head: made again from what this keyboard expects
    const want = (at, data) => { const w = frame(p, cmd, counted ? this.g : data ? this.n : 0, at, data, this.total); return w; };
    const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    const command = (fill) => { const w = plainCommand(p, cmd, counted ? this.g : 0, fill); const good = eq(w, b); if (counted) this.g++; return good; };
    switch (cmd) {
      case p.cmd.hello: {
        if (!command([])) return this.no("hello");
        this.state = "hello"; this.key = this.r.bytes(p.challenge || 4);
        const a = new Uint8Array(32); a[0] = 6; a[1] = cmd; a.set([1, 7, 0], 2); if (p.challenge) a.set(this.key, 8);
        return a;
      }
      case p.cmd.start: {
        const size = get(body, 0, 4, false), parts = [...num(4, size), ...num(2, Math.ceil(size / p.S))];
        if (p.startSum) { this.want = get(body, 6, 4, false); parts.push(...num(4, this.want)); }
        if (p.challenge) parts.push(...(this.key || []));
        if (size < 1024 || size > this.flash.length || !command(parts)) return this.no("start");
        this.total = size; this.flash.fill(0xff); this.state = "open"; this.at = 0;
        return this.ack(b);
      }
      case p.cmd.data: case p.cmd.verify: {
        if (this.state !== "open") return this.no("data before start");
        if (cmd === p.cmd.verify && p.verify !== "pass") return this.no("no such command");
        if (cmd === p.cmd.verify && this.checked === 0 && this.at === this.total) { this.at = 0; this.n = p.count ? p.count.first : 0; }
        const n = Math.min(p.S, this.total - this.at), data = b.slice(p.head, p.head + n);
        if (n <= 0 || !eq(b, want(this.at, data))) { const w = want(this.at, data); let i = 0; while (w[i] === b[i]) i++; return this.no(`${cmd === p.cmd.data ? "data" : "verify"} at ${this.at}: byte ${i} of ${b.length} is ${b[i]}, not ${w[i]} (${w.length})`); }
        if (cmd === p.cmd.data) { if (this.flash.subarray(this.at, this.at + n).some((v) => v !== 0xff)) return this.no("not erased"); this.flash.set(data, this.at); }
        else { if (!eq(data, this.flash.slice(this.at, this.at + n))) return this.no("verify"); this.checked += n; }
        this.at += n; this.n = p.count ? (this.n + 1) % 2 ** (8 * p.count.w) : 0; if (counted) this.g = (this.g + 1) % 2 ** (8 * p.count.w);
        return this.ack(b);
      }
      case p.cmd.page: {
        const i = get(body, 0, 2, false), parts = [...num(2, i)], a = i * p.page, d = this.flash.slice(a, Math.min(a + p.page, this.total));
        if (p.pageSum) { const [w, fn] = SUMS[p.pageSum]; parts.push(...num(w, fn(d))); }
        if (this.at !== Math.min(a + p.page, this.total) || !command(parts)) return this.no(`page ${i}`);
        return this.ack(b);
      }
      case p.cmd.end: {
        const parts = [], img = this.flash.slice(0, this.total);
        if (p.endSum) { const [w, fn] = SUMS[p.endSum]; parts.push(...num(w, fn(img))); }
        if (this.at !== this.total || !command(parts)) return this.no("end");
        if (p.startSum && SUMS[p.startSum][1](img) !== this.want) return this.no("start sum");
        if (p.verify === "pass" && this.checked !== this.total) return this.no("not verified");
        this.state = "ended";
        return this.ack(b);
      }
      case p.cmd.run: if (this.state !== "ended" || !command([])) return this.no("run"); this.done = true; return null;
      default: return this.no(`command ${cmd}`);
    }
  }
  read(at, n) { return this.flash.slice(at, at + n); }
}
const num = (w, v) => { const b = new Array(w); put(b, 0, w, false, v); return b; };
function plainCommand(p, cmd, n, parts) {
  const q = { ...p, addr: p.addr && { ...p.addr, base: 0 }, len: p.len && { ...p.len, c: 0 }, left: p.left };
  const L = Math.max(p.head + 36 + p.foot, p.via === "bulk" || p.via === "ctl" ? 0 : p.L);
  const b = new Uint8Array(L); let o = 0;
  for (const v of p.magic) b[o++] = v; b[o++] = cmd;
  if (p.count) put(b, o, p.count.w, p.count.be, n);
  b.set(parts, p.head);
  if (p.sum) { const [w, fn] = SUMS[p.sum], at = p.sumAt === "front" ? p.head - w : L - w; const d = p.sumOver === "data" ? b.subarray(p.head, L - p.foot) : Uint8Array.from([...b.subarray(0, at), ...b.subarray(at + w)]); put(b, at, w, p.sumBe, fn(d)); }
  void q;
  return b;
}

//--------------------------------------------------------------------+
// The maker's updater, and the wire
//--------------------------------------------------------------------+
// what goes wrong on purpose: { resend: [data message numbers], lost: [..] (left out of the
// recording), stop: n (recording ends after that many data messages), noEnd (it ends before the finishing message), hook(b, i) }
export async function update(p, board, image, wire, odd = {}) {
  let n = p.count ? p.count.first : 0, g = n;
  const all = p.count?.all, wrap = p.count ? 2 ** (8 * p.count.w) : 1;
  const cmd = async (c, parts, more) => { const r = await wire.ask(plainCommand(p, c, all ? g++ : 0, parts), more); return r; };
  const hi = await cmd(p.cmd.hello, []);
  await cmd(p.cmd.start, [...num(4, image.length), ...num(2, Math.ceil(image.length / p.S)), ...(p.startSum ? num(4, SUMS[p.startSum][1](image)) : []), ...(p.challenge ? hi.slice(8, 8 + p.challenge) : [])], { slow: 900 });
  let i = 0;
  const pass = async (c, pages) => {
    for (let at = 0; at < image.length; at += p.S) {
      const data = image.slice(at, at + p.S), b = frame(p, c, all ? g++ % wrap : n, at, data, image.length);
      if (p.count) { n = (n + 1) % wrap; g %= wrap; }
      if (odd.stop != null && i >= odd.stop) throw new Error("stop");
      await wire.ask(odd.hook ? odd.hook(b, i) : b, { data: i, again: odd.resend?.includes(i), lost: odd.lost?.includes(i) });
      i++;
      const end = at + data.length;
      if (pages && p.page && (end % p.page === 0 || end === image.length)) { const k = Math.floor((end - 1) / p.page), d = image.slice(k * p.page, end); await cmd(p.cmd.page, [...num(2, k), ...(p.pageSum ? num(SUMS[p.pageSum][0], SUMS[p.pageSum][1](d)) : [])]); }
    }
  };
  await pass(p.cmd.data, true);
  if (p.verify === "pass") { n = p.count ? p.count.first : 0; await pass(p.cmd.verify, false); }
  if (odd.noEnd) throw new Error("stop");
  await cmd(p.cmd.end, [...(p.endSum ? num(SUMS[p.endSum][0], SUMS[p.endSum][1](image)) : []), ...(odd.blob || [])]);
  await cmd(p.cmd.run, []);
}
const CH = (p) => ({ hid: { k: "out", r: p.rid }, feature: { k: "fout", r: p.rid }, bulk: { k: "bulkout", ep: 2 }, ctl: { k: "ctlout", bm: 0x21, req: 1 } })[p.via];
const BACK = (p) => ({ hid: { k: "in", r: p.rid }, feature: { k: "fin", r: p.rid }, bulk: { k: "bulkin", ep: 1 }, ctl: { k: "ctlin", bm: 0xa1, req: 3, val: 0, idx: 0 } })[p.via];

export async function record(p, image, odd = {}) {
  const R = new Rec({ source: p.via === "hid" || p.via === "feature" ? "webhid" : "webusb" }), board = new Board(p, 1);
  let d = null;
  const normal = R.dev(0x1234, 0x0001);
  R.out(normal, Uint8Array.from([5, 0xb0, 0x07, 0, 0, 0, 0, 0])); R.gone(normal); R.tick(300);
  d = R.dev(0x1234, 0xb007); R.back(d);
  const out = (b) => (p.via === "ctl" ? R.ev(d, "ctlout", { bm: 0x21, req: 1, val: 0, idx: 0, h: hx(b), status: "ok" }) : R.ev(d, CH(p).k, { ...(CH(p).ep ? { ep: 2 } : { r: p.rid }), h: hx(b) }));
  const back = (a) => (p.via === "ctl" ? R.ev(d, "ctlin", { bm: 0xa1, req: 3, val: 0, idx: 0, len: a.length, h: hx(a), status: "ok" }) : R.ev(d, BACK(p).k, { ...(BACK(p).ep ? { ep: 1 } : { r: p.rid }), h: hx(a) }));
  const wire = { ask: async (b, m = {}) => {
    if (m.again) { out(b); R.tick(500); }                                  // no answer the first time: sent again
    const a = board.handle(b);
    if (!m.lost) out(b);
    odd.after?.(R, d, m, normal);
    if (m.slow) R.tick(m.slow);
    if (a && !m.lost) back(a);
    return a;
  } };
  try { await update(p, board, image, wire, odd); R.gone(d); } catch (e) { if (e.message !== "stop") throw e; }
  return { trace: R.trace, board };
}
// a fresh keyboard to replay onto; loseOne: the n-th message is not answered the first time
export function fresh(p, seed = 2, { deaf = null, lie = null } = {}) {
  const board = new Board(p, seed);
  let last = null, n = 0;
  const link = {
    async send(ch, b, say) {
      n++;
      if (deaf?.(n, b)) return;
      let a = board.handle(Uint8Array.from(ch.k === "ctlout" ? b.subarray(4) : b));
      if (a && lie) a = lie(n, a) || a;
      if (!a) return;
      if (p.via === "feature" || p.via === "ctl") last = a; else say(p.via === "bulk" ? { k: "bulkin", ep: 1 } : { k: "in", r: p.rid }, a);
    },
    async read() { return last; },
  };
  return { board, link };
}
export const stockFor = (p, seed = 3) => program(seed * 1000 + p.seed, p.size, p.base, { ram: 0x20004000 });
export const sayProto = (p) => `${p.via}${p.rid ? ` id ${p.rid}` : ""}, ${p.S} bytes${p.count ? `, counter ${8 * p.count.w}${p.count.be ? "BE" : "LE"}${p.count.all ? " over all messages" : ""}` : ""}${p.addr ? `, address ${8 * p.addr.w}${p.addr.be ? "BE" : "LE"}${p.addr.unit > 1 ? `/${p.addr.unit}` : ""}` : ""}${p.len ? ", length" : ""}${p.left ? ", bytes left" : ""}${p.sum ? `, ${p.sum} ${p.sumOver} at the ${p.sumAt}` : ""}, answers: ${p.ack}${p.page ? `, pages of ${p.page}${p.pageSum ? ` with ${p.pageSum}` : ""}` : ""}${p.startSum ? `, ${p.startSum} first` : ""}${p.endSum ? `, ${p.endSum} last` : ""}${p.verify ? ", verify pass" : ""}${p.challenge ? `, ${p.challenge}-byte question` : ""}, last piece ${p.whole ? "full" : p.tail}`;
