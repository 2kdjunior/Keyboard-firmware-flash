// "Watch the maker's updater once", played at random (seeded), with pretend
// keyboards that check every byte they get (learn_synth.mjs).
//  1. Recordings that are cut short, start late, hold another keyboard, repeat
//     or lose messages, or have a check number or an address nobody knows. What
//     is learned from one must work to the last byte, or be refused with a reason.
//     (Now and then a keyboard says no at the end: then its own firmware goes back.)
//  2. The real wizard, engine and learner with an owner who presses what is
//     offered: answers late, twice, wrong or missing, the cable out and the
//     program closed at any message, another board of the same maker plugged in.
//      - the maker's own firmware goes on first and works before Soul does;
//      - only those two images are written, only where the recording wrote;
//      - another board is never written;
//      - every stop says what to do, and from every state the board works again.
// usage: node learn_random_check.mjs [runs] [first seed]     TRACE=1 tells every run
import { createHash } from "node:crypto";
import { fakeClock, rng } from "./learn_rec.mjs";
fakeClock(); console.debug = () => {};
// (the real one answers from another thread, while the pretend clock runs on)
crypto.subtle.digest = async (_, b) => Uint8Array.from(createHash("sha256").update(new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength)).digest()).buffer;
const S = await import("./learn_synth.mjs"), L = await import("../learn/learn.mjs"), K = await import("../learn/link.mjs"), { hx } = await import("../learn/trace.mjs");

const RUNS = +process.argv[2] || 40, SEED = +process.argv[3] || 1, ONLY = process.argv[4] || "";
const t0 = performance.now();
let bad = 0;
const fail = (what, trace = []) => { bad++; if (bad < 10) console.log(`FAIL ${what}${trace.length ? "\n     " + trace.join("\n     ") : ""}`); };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const dice = (seed) => { const r = rng(seed * 7919 + 13); for (let i = 0; i < 9; i++) r(); return r; };
const plain = (t) => !!t && !/undefined|NaN|\[object|\u2014|\u2013/.test(t);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

//--------------------------------------------------------------------+
// 1. Recordings
//--------------------------------------------------------------------+
// check numbers and an address no rule in app/learn describes
S.SUMS.odd8 = [1, (b) => { let s = 0x3b; for (const v of b) s = ((s << 1 | s >> 7) & 255) ^ v; return s; }];
S.SUMS.odd16 = [2, (b) => { let s = 0x3b1; for (const v of b) s = (((s << 3 | s >> 13) & 65535) + v) & 65535; return s; }];
S.SUMS.odd32 = [4, (b) => { let s = 7; for (const v of b) s = (Math.imul(s, 33) + v) >>> 0; return s; }];
const NEARLY = [{ sum: "odd8" }, { sum: "odd16" }, { endSum: "odd8" }, { endSum: "odd8" }, { endSum: "odd16" }, { startSum: "odd32" }, { page: 1, pageSum: "odd8" }, { S: 24, count: null, addr: { w: 4, be: false, base: 0, unit: 3 } }, { addr: { w: 2, be: true, base: 0, unit: 1 } }];
const boot = (T) => T.events.findIndex((e) => e.d === "d1" && e.h);
const pieces = (p, st) => Math.ceil(st.length / p.S);
const RECORDINGS = {
  "cut short": async (p, st, r) => { const T = (await S.record(p, st)).trace, n = T.events.length; T.events.length = n - (r() < 0.6 ? r.int(1, 10) : r.int(1, n - 3)); return T; },
  "started late": async (p, st, r) => { const T = (await S.record(p, st)).trace, at = boot(T), k = r() < 0.6 ? r.int(1, 8) : r.int(1, T.events.length >> 1); T.events = T.events.slice(at + k); return T; },
  "blocks sent again": async (p, st, r) => (await S.record(p, st, { resend: Array.from({ length: r.int(1, 5) }, () => r.int(0, pieces(p, st) - 1)) })).trace,
  "messages missing": async (p, st, r) => (await S.record(p, st, { lost: Array.from({ length: r.int(1, 3) }, () => r.int(0, pieces(p, st) - 1)) })).trace,
  "an answer twice, late or lost": async (p, st, r) => {
    const T = (await S.record(p, st)).trace, ins = T.events.map((e, i) => i).filter((i) => /^(in|bulkin)$/.test(T.events[i].k) && i < T.events.length - 6);
    if (!ins.length) return T;
    const i = r.pick(ins), e = T.events, how = r.int(0, 2);
    if (how === 0) e.splice(i, 0, e[i]); else if (how === 1) e.splice(i, 1); else { const a = e[i], b = e[i + 1]; if (b.h) { e[i] = { ...b, t: a.t }; e[i + 1] = { ...a, t: b.t }; } }
    return T;
  },
  "another device in it": async (p, st, r) => {
    const T = (await S.record(p, st, { after: (R, d, m, normal) => { if (r() < 0.05) R.ev("x", "out", { r: 0, h: hx(r.bytes(8)) }); void d; void normal; } })).trace;
    T.devices.push({ id: "x", vid: 0x9999, pid: 1, name: "Another one", collections: [] });
    T.events.unshift({ t: T.events[0].t - 1, d: "x", k: "open" }, { t: T.events[0].t - 0.5, d: "x", k: "out", r: 0, h: "0102" });
    if (r() < 0.5) { const at = boot(T); T.events.splice(at, 0, { t: T.events[at].t - 0.01, d: "x", k: "out", r: 0, h: "a5a5" }); }
    return T;
  },
  "nearly understood": async (p, st) => (await S.record(p, st)).trace,
};
async function recordings(runs) {
  const names = Object.keys(RECORDINGS), said = {};
  for (let q = 0; q < runs; q++) {
    const name = names[q % names.length], seed = SEED + q, r = dice(seed), odd = name === "nearly understood" ? r.pick(NEARLY) : null;
    const p = S.makeProto(r.int(1, 400), { ...(odd || {}), size: r.int(70, 90) * 256 + r.int(0, 255) });
    if (odd?.page) p.page = p.S * 32;
    const stock = S.stockFor(p, 3), T = await RECORDINGS[name](p, stock, r), file = r() < 0.5, who = `${name}, seed ${seed}${odd ? `, ${JSON.stringify(odd)}` : ""}${file ? ", with the file" : ""} (${S.sayProto(p)})`;
    const c = said[name] ??= { learned: 0, refused: 0 }, x = await L.learn(T, { stock: file ? stock : null });
    if (!x.ok) { c.refused++; if (!plain(x.why) || x.template) fail(`${who}: refused without a plain reason: ${x.why}`); continue; }
    c.learned++;
    if (!(x.proof.packets > 0) || x.proof.packets !== x.proof.explained) fail(`${who}: believed without the whole proof`);
    if (!stock.every((v, i) => v === x.stock.bytes[i])) { fail(`${who}: what it calls the stock firmware is not it`); continue; }
    if (x.enter && x.enter.from.vid !== 0x1234) fail(`${who}: it would ask another device for the update mode`);
    const t = L.loadTemplate(L.saveTemplate(x.template));
    for (const [what, img] of [["the stock firmware", x.stock.bytes], ["another program", S.stockFor({ ...p, size: x.stock.bytes.length }, 4)]]) {
      const can = L.canCarry(t, img);
      if (!can.ok) { if (img === x.stock.bytes) fail(`${who}: learned, but its own stock firmware can't go: ${can.why}`); continue; }
      const { board, link } = S.fresh(p, 2);
      let e = null; try { await L.replay(t, img, K.pretendLink(link)); } catch (y) { e = y; }
      if (e && board.total == null && !board.bad.length && name.startsWith("an answer")) { c.early = (c.early || 0) + 1; continue; }   // stopped before anything was cleared
      if (!(e || board.bad.length || !board.done || !img.every((v, i) => board.flash[i] === v))) continue;
      // one recording can't tell every plain looking byte from a check byte: then the keyboard says no to Soul, and the stock firmware must go back on
      if (img !== x.stock.bytes) {
        const again = S.fresh(p, 2); again.board.flash = board.flash; let z = null;
        try { await L.replay(t, x.stock.bytes, K.pretendLink(again.link)); } catch (y) { z = y; }
        if (!z && again.board.done && !again.board.bad.length && x.stock.bytes.every((v, i) => again.board.flash[i] === v)) { c.no = (c.no || 0) + 1; if (process.env.TRACE) console.log(`     ${who}: said no to another program: ${e?.message}`); continue; }
      }
           fail(`${who}: ${what} did not go on right: ${e?.message || ""} ${board.bad[0] || ""}`);
    }
  }
  for (const [k, c] of Object.entries(said)) console.log(`     recordings ${k}: ${c.learned} learned and right, ${c.refused} refused${c.early ? `, ${c.early} stopped before anything was cleared` : ""}${c.no ? `, ${c.no} that said no to another program and took the stock firmware back` : ""}`);
  const no = Object.values(said).reduce((a, c) => a + (c.no || 0), 0), all = Object.values(said).reduce((a, c) => a + c.learned, 0);
  if (no > 2 + all * 0.05) fail(`${no} of ${all} learned keyboards said no to another program`);
}

//--------------------------------------------------------------------+
// 2. As much of a page as the wizard needs
//--------------------------------------------------------------------+
const VOID = /^(input|br|img|hr|meta|link)$/;
class El {
  constructor(tag = "div") { Object.assign(this, { tag, kids: [], up: null, a: {}, style: {}, on: {} }); }
  get id() { return this.a.id || ""; } set id(v) { this.a.id = v; }
  get className() { return this.a.class || ""; } set className(v) { this.a.class = v; }
  get classList() { const l = () => this.className.split(/\s+/).filter(Boolean), me = this; return { contains: (c) => l().includes(c), add(...c) { me.className = [...new Set([...l(), ...c])].join(" "); }, remove(...c) { me.className = l().filter((x) => !c.includes(x)).join(" "); }, toggle(c, on = !l().includes(c)) { this[on ? "add" : "remove"](c); } }; }
  get dataset() { const a = this.a, k = (p) => "data-" + String(p).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()); return new Proxy({}, { get: (_, p) => a[k(p)], set: (_, p, v) => { a[k(p)] = String(v); return true; }, deleteProperty: (_, p) => delete a[k(p)] }); }
  get disabled() { return "disabled" in this.a; } set disabled(v) { if (v) this.a.disabled = ""; else delete this.a.disabled; }
  setAttribute(k, v) { this.a[k] = v; } getAttribute(k) { return this.a[k] ?? null; } hasAttribute(k) { return k in this.a; }
  get textContent() { return this.tag === "#" ? this.text : this.kids.map((k) => k.textContent).join(this.tag === "div" || this.tag === "ol" || this.tag === "ul" ? " " : ""); }
  set textContent(t) { this.kids = []; const e = new El("#"); e.text = String(t); this.put(e); }
  put(e, at = this.kids.length) { e.up?.drop(e); e.up = this; this.kids.splice(at, 0, e); return e; }
  drop(e) { const i = this.kids.indexOf(e); if (i >= 0) this.kids.splice(i, 1); e.up = null; }
  set innerHTML(h) { for (const k of this.kids) k.up = null; this.kids = []; this.insertAdjacentHTML("beforeend", h); }
  insertAdjacentHTML(_, h) {
    let at = this;
    for (const m of String(h).matchAll(/<!--.*?-->|<\/(\w+)>|<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
      if (m[1]) { let q = at; while (q !== this && q.tag !== m[1]) q = q.up; if (q !== this) at = q.up; }
      else if (m[2]) { const e = new El(m[2]); for (const x of m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) e.a[x[1]] = x[2] ?? ""; at.put(e); if (!m[4] && !VOID.test(m[2])) at = e; }
      else if (m[5]) { const e = new El("#"); e.text = m[5].replace(/&(amp|lt|gt|quot);/g, (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[c]); at.put(e); }
    }
  }
  append(...l) { for (const e of l) this.put(e); } appendChild(e) { return this.put(e); } prepend(e) { this.put(e, 0); }
  before(e) { this.up?.put(e, this.up.kids.indexOf(this)); } remove() { this.up?.drop(this); } replaceWith(e) { this.before(e); this.remove(); }
  get isConnected() { let e = this; while (e.up) e = e.up; return !!e.top; } get childElementCount() { return this.kids.length; } get offsetParent() { return this.up; }
  addEventListener(t, f) { this.on[t] = f; } focus() {} scrollIntoView() {} getBoundingClientRect() { return { top: 0 }; }
  is(s) { return [...s.matchAll(/([.#]?)([\w-]+)|\[([\w-]+)(?:=['"]?([^'"\]]*)['"]?)?\]/g)].every(([, k, v, a, w]) => a ? a in this.a && (w == null || this.a[a] === w) : k === "." ? this.className.split(/\s+/).includes(v) : k === "#" ? this.id === v : this.tag === v); }
  *all() { for (const k of [...this.kids]) if (k.tag !== "#") { yield k; yield* k.all(); } }
  querySelectorAll(s) { let l = [this]; for (const p of s.split(/\s+/)) l = [...new Set(l.flatMap((e) => [...e.all()].filter((x) => x.is(p))))]; return l; }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
}
const page = Object.assign(new El("body"), { top: true });
globalThis.document = { body: page, head: page, documentElement: null, getElementById: (id) => [...page.all()].find((e) => e.id === id) || null, createElement: (t) => new El(t), createComment: () => new El("#"), querySelector: (s) => page.querySelector(s), querySelectorAll: (s) => page.querySelectorAll(s) };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.assign(globalThis, { window: globalThis, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, MutationObserver: class { observe() {} disconnect() {} }, fetch: async () => { throw new Error("offline"); } });
globalThis.setInterval = (f, ms) => { const h = { on: true }; const go = () => { if (h.on) { f(); h.t = setTimeout(go, ms); } }; h.t = setTimeout(go, ms); return h; };
globalThis.clearInterval = (h) => { if (h) { h.on = false; clearTimeout(h.t); } };
const { mountAddKb } = await import("../addkb/addkb.mjs");

//--------------------------------------------------------------------+
// The keyboards
//--------------------------------------------------------------------+
const NORMAL = [0x1234, 0x0001], BOOT = [0x1234, 0xb007], SOUL = [0x1209, 1];
const NAME = "Mystery 65 HE";
const reports = (id) => [{ reportId: id }];
let W = null;
class Keyboard {
  constructor(who, p, { name = NAME, sameId = false, alike = false, stock, soul, old, wipes }) { Object.assign(this, { who, p, name, sameId, alike, stock, soul, old, wipes, mode: "normal", app: old || stock, writes: [], n: 0, fault: null, dev: null }); this.flash = new Uint8Array(1 << 18).fill(0xee); this.flash.set(old || stock); }
  get works() { return this.app && same(this.app, this.stock) ? "stock" : this.app && same(this.app, this.soul) ? "soul" : this.app && this.old && same(this.app, this.old) ? "old" : ""; }
  get in() { return W.plugged.includes(this); }
  show() { this.dev = this.device(); W.tell("connect", this.dev); }
  hide() { const d = this.dev; this.dev = null; if (d) { d.leave?.(); d.stuck?.(new Error("The device was disconnected.")); W.tell("disconnect", d); } }
  plug() { if (this.in) return; W.plugged.push(this); if (this.waits) { this.waits = false; this.mode = "boot"; } else this.mode = { stock: "normal", old: "normal", soul: "soul", "": "boot" }[this.works]; this.power(); this.show(); W.log(`plug ${this.who} (${this.mode})`); }
  pull() { if (!this.in) return; W.plugged.splice(W.plugged.indexOf(this), 1); this.hide(); W.log(`pull ${this.who}`); }
  power() { this.board = new S.Board(this.p, W.seed + this.n++); this.board.flash = this.flash; this.last = null; }
  restart(mode, ms = 60) { this.hide(); setTimeout(() => { if (this.in && !this.dev) { this.mode = mode; this.power(); this.show(); } }, ms); }
  // one message in update mode; say: how it answers
  message(b, say) {
    const p = this.p, cmd = b[p.magic.length], f = this.fault && --this.fault.at < 0 ? this.fault : null;
    if (f) { this.fault = null; W.log(`   (${this.who}: ${f.kind} at ${cmd === p.cmd.data ? `piece at ${this.board.at}` : `command ${cmd}`})`); }
    if (f?.kind === "cable out") { this.pull(); throw new Error("The device was disconnected."); }
    if (f?.kind === "program closed") { W.close(); return; }
    if (f?.kind === "takes nothing") return new Promise((_, no) => { const d = this.dev; d.stuck = no; });
    const open = this.board.state === "open", was = this.board.at, a = this.board.handle(b);
    if (this.board.state === "open" && !open) { this.app = null; this.writes.push({ size: this.board.total, on: W.plugged.length, stock: true, soul: true }); W.erased(this); }
    if (cmd === p.cmd.data && this.board.at > was) { const w = this.writes.at(-1), d = this.flash.subarray(was, this.board.at); for (const k of ["stock", "soul"]) if (!d.every((v, i) => v === this[k][was + i])) w[k] = false; W.wrote(this, w); }
    if (this.board.done) { this.app = this.flash.slice(0, this.board.total); this.writes.at(-1).done = true; W.log(`   ${this.who} holds ${this.works || "something else"}`); return this.restart({ stock: "normal", old: "normal", soul: "soul", "": "boot" }[this.works]); }
    if (f?.kind === "no answer" || !a) return;
    if (f?.kind === "wrong answer") a[0] ^= 0xff;
    if (f?.kind === "answer late") return void setTimeout(() => { if (this.in && this.dev) say(a); }, W.late);
    say(a);
    if (f?.kind === "answer twice") say(a.slice());
  }
  device() {
    const me = this, p = this.p, mode = this.mode, gen = W.gen, on = new Set();
    const [vendorId, productId] = mode === "soul" ? SOUL : mode === "normal" || this.sameId ? NORMAL : BOOT;
    const alive = () => { if (gen !== W.gen) return new Promise(() => {}); if (me.dev !== d) throw new Error("The device was disconnected."); };
    const base = { vendorId, productId, productName: mode === "soul" ? "Soul" : mode === "normal" ? this.name : this.sameId ? this.name : "", opened: false, async open() { await alive(); this.opened = true; }, async close() { this.opened = false; } };
    let d;
    if (mode === "boot" && (p.via === "bulk" || p.via === "ctl")) {
      let wait = null; const q = [], hear = (a) => { const r = { status: "ok", data: new DataView(Uint8Array.from(a).buffer) }; if (wait) { wait[0](r); wait = null; } else q.push(r); };
      d = { ...base, usb: true, configuration: { interfaces: [{ interfaceNumber: 0, claimed: false, alternates: [{ endpoints: [{ endpointNumber: 1 }, { endpointNumber: 2 }] }] }] }, async selectConfiguration() {}, async claimInterface() {},
        async transferOut(ep, b) { await alive(); await me.message(Uint8Array.from(b), hear); await alive(); return { status: "ok" }; },
        async transferIn() { await alive(); return q.shift() || new Promise((ok, no) => { wait = [ok, no]; }); },
        async controlTransferOut(s, b) { await alive(); await me.message(Uint8Array.from(b), (a) => { me.last = a; }); await alive(); return { status: "ok" }; },
        async controlTransferIn(s, n) { await alive(); return me.last ? { status: "ok", data: new DataView(Uint8Array.from(me.last).slice(0, n).buffer) } : { status: "stall" }; },
        leave() { wait?.[1](new Error("The device was disconnected.")); } };
      return d;
    }
    const id = mode === "boot" ? p.rid : 0, cols = mode === "soul" ? [0xffab, 1] : mode === "normal" || this.alike ? [0xff00, 1] : [0xff01, 1];
    d = { ...base, collections: [{ usagePage: cols[0], usage: cols[1], inputReports: reports(id), outputReports: reports(id), featureReports: reports(id) }],
      addEventListener(_, f) { on.add(f); }, removeEventListener(_, f) { on.delete(f); },
      async sendReport(r, b) {
        await alive(); b = Uint8Array.from(b);
        if (mode === "normal") { if (b[0] === 5 && b[1] === 0xb0) { if (me.wipes) me.app = null; me.restart("boot"); } return; }
        if (mode === "soul") { if (b[0] === 0xd7) me.restart("boot"); return; }
        await me.message(b, (a) => setTimeout(() => { if (me.dev === d) for (const f of [...on]) f({ reportId: p.rid, data: new DataView(Uint8Array.from(a).buffer) }); }, 1));
        await alive();
      },
      async sendFeatureReport(r, b) { await alive(); if (mode === "boot") await me.message(Uint8Array.from(b), (a) => { me.last = a; }); await alive(); },
      async receiveFeatureReport() { await alive(); return new DataView(Uint8Array.from(me.last || new Uint8Array(32)).buffer); } };
    return d;
  }
}

//--------------------------------------------------------------------+
// An owner
//--------------------------------------------------------------------+
const learnt = new Map();
const NEXT = /unplug|plug |press|try again|record|close |open |choose|pick |type |wait|leave the cable|start |go on|put |add /i;
const ends = {};
async function owner(seed) {
  const r = dice(seed + 5000), p = S.makeProto(r.pick([3, 7, 11, 14, 17, 19, 22, 24, 33, 38, 54, 55]), { size: 66 * 256 + 40 });
  const stock = S.stockFor(p, 3), soul = S.stockFor({ ...p, size: stock.length }, 4), sameId = r() < 0.35, alike = sameId && r() < 0.5;
  const trace = [`seed ${seed}: ${S.sayProto(p)}${sameId ? `, the same USB number in update mode${alike ? " and nothing else to tell" : ""}` : ""}`];
  const old = r() < 0.4 ? S.stockFor({ ...p, size: stock.length - 512 }, 9) : null;   // the recording is of an update to a newer version
  const A = new Keyboard("A", p, { sameId, alike, stock, soul, old, wipes: r() < 0.2 });
  const twin = r() < 0.5, B = new Keyboard("B", twin ? p : { ...p, magic: [0x77, ...p.magic.slice(1)] }, { sameId, alike, name: twin ? NAME : "Mystery 75 Pro", stock: twin ? stock : S.stockFor(p, 8), soul });
  const store = new Map();
  const w = W = { seed, late: r.pick([30, 400, 2500, 9000]), gen: 0, plugged: [], calm: false, proven: false,
    log: (t) => trace.push(t),
    tell(t, d) { for (const f of [...(w.ears?.[t] || [])]) f({ device: d }); },
    close() { w.gen++; w.ears = null; w.shut = true; w.log("   program closed"); },
    erased(k) {
      if (k.writes.at(-1).size > stock.length) fail(`${k.who} was told to clear more than the recording did`, trace);
      if (k === B && (!twin || w.plugged.includes(A))) fail(`B was erased${twin ? " while A was plugged in too" : ", which is another model"}`, trace);
    },
    wrote(k, x) {
      if (!x.stock && !x.soul) fail(`something that is neither the stock firmware nor Soul went on ${k.who}`, trace);
      if (k === A && !x.stock && !A.writes.slice(0, -1).some((y) => y.done && y.stock)) fail("Soul went on before the stock firmware had", trace);
    } };
  // the recording: its keyboard as WebHID or WebUSB shows it
  const key = `${p.seed} ${sameId} ${alike}`;
  if (!learnt.has(key)) {
    const T = (await S.record(p, stock)).trace, [n, b] = T.devices;
    Object.assign(n, { name: NAME, collections: [{ usagePage: 0xff00, usage: 1 }] }); Object.assign(b, { name: "", collections: /bulk|ctl/.test(p.via) ? [] : [{ usagePage: alike ? 0xff00 : 0xff01, usage: 1 }], ...(sameId ? { pid: 1 } : {}) });
    learnt.set(key, { T, got: L.learn(T) });
  }
  const { T, got } = learnt.get(key);
  let root = null, ui = null, rec = null;
  function start() {
    const gen = w.gen, on = () => gen === w.gen; w.shut = false; rec = null;
    root?.remove(); root = page.put(new El("section"));
    w.ears = { connect: [], disconnect: [] };
    const listen = (t, f) => w.ears?.[t]?.push(f), list = async (usb) => (on() ? w.plugged.map((k) => { if (k.dev && k.gen !== w.gen) { k.gen = w.gen; k.dev = k.device(); } return k.dev; }).filter((d) => d && !!d.usb === usb) : new Promise(() => {}));
    ui = mountAddKb(root, { hid: { getDevices: () => list(false), addEventListener: listen }, usb: { getDevices: () => list(true), addEventListener: listen },
      desktop: { saveFirmware: async () => "Documents", saveInfo: async (n) => n, saveSettings: async (n) => n },
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (on()) store.set(k, String(v)); }, removeItem: (k) => { if (on()) store.delete(k); } },
      mods: { record: async () => ({ mountRecorder: (_, o) => { rec = o; } }), link: async () => K, learn: async () => ({ ...L, learn: async (X) => { const x = X.devices.length && JSON.stringify(X.devices) === JSON.stringify(T.devices) && X.events.length === T.events.length ? await got : await L.learn(X); if (!x.ok) return x; return { ...x, chip: { ...x.chip, id: "at32f405" } }; } }),
        anyfw: async () => ({ soulFor: async () => ({ ok: true, bytes: soul, back: "maker", notes: [] }) }) },
      page: { soul: () => (w.plugged.some((k) => k.dev && k.mode === "soul") ? { setUp: true } : null) } });
  }
  const text = () => root.textContent.replace(/\s+/g, " ").trim(), screen = () => ui.screen;
  const button = (re) => root.querySelectorAll("button").find((b) => !b.disabled && b.onclick && re.test(b.textContent));
  async function settle() { for (let i = 0; i < 2000 && !w.shut; i++) { await nap(100); if (i > 6 && !/^(proof|writing|backing|reading|start|)$/.test(screen())) return; } if (!w.shut) fail(`the screen "${screen()}" never ends`, trace); }
  const press = async (b) => { w.log(`press "${b.textContent}" on ${screen()}`); b.onclick(); await settle(); if (!w.shut) w.log(`-> ${screen()}${/fail|cut|nosoul|cantfit|refused/.test(screen()) || root.querySelector(".akb-bad") ? `: ${ui.state.why || ""} ${root.querySelector(".akb-say")?.textContent || ""}` : ""}`); };
  const replug = async (k) => { k.pull(); await nap(5000); k.plug(); await nap(1500); };
  const tried = {};
  // One step of somebody who does what the screen says
  async function step() {
    if (w.shut) { start(); await nap(1500); return; }
    const s = screen(), say = root.querySelector(".akb-bad")?.textContent || "", stuck = /fail|cut|nosoul|cantfit|refused/.test(s) || say;
    if (stuck) {
      ends[s] = (ends[s] || 0) + 1;
      const t = text(); if (!plain(t) || !NEXT.test(t.replace(/^.*?Check your keys/, "")) || !button(/./)) fail(`a stop that does not say what to do: ${s}: ${t}`, trace);
      if (/[Uu]nplug (the|every) other/.test(t) && w.plugged.length > 1) { B.pull(); await nap(1000); }
      if (/[Uu]nplug it|[Pp]lug it (back )?in|not plugged in|different keyboard|went away/.test(t)) { if (/different keyboard/.test(t)) B.pull(); await replug(A); }
    }
    const main = root.querySelector(".akb-go"), n = tried[s] = (tried[s] || 0) + 1;
    if (s === "wait") { if (!A.in) A.plug(); else await replug(A); return nap(1500); }
    if (s === "pick") { const b = root.querySelectorAll("[data-pick]"), i = ui.state.list.findIndex((f) => A.dev && f.vid === A.dev.vendorId && f.pid === A.dev.productId); return b[i] ? press(b[i]) : replug(A); }
    if (s === "record") { if (!rec) return nap(500); 
      const odd = r() < 0.3 ? r.int(0, 2) : -1, X = structuredClone(T);
      if (odd === 0) X.devices[0].name = "Mystery 75 Pro";                                        // another model with the same USB number
      if (odd === 1) for (const d of X.devices) d.vid = 0x4321;                                   // the update went to another keyboard
      if (odd === 2) X.events = X.events.slice(X.events.findIndex((e) => e.d === X.devices[1].id));   // started too late
      w.log(`the recording${odd < 0 ? "" : [" of another model", " of another maker's keyboard", ", without its start"][odd]}`); rec.onTrace(X, {}); await settle();
      if (odd >= 0 && screen() !== "refused" && !w.shut) fail(`a wrong recording was taken (${screen()})`, trace);
      return; }
    if (s === "proofgood" && A.mode !== "normal") return press(button(/doesn't type/));
    if (s === "ready") { const t = root.querySelector("#akb-oneway"); if (t) { t.checked = true; t.onchange?.(); } }
    if (s === "keys" && A.mode !== "soul") return press(button(/wrong/));
    const more = stuck && n % 3 === 0 && root.querySelectorAll("[data-more]").find((b) => !/Tell us/.test(b.textContent));
    const go = more || (main && !main.disabled ? main : root.querySelectorAll("[data-more]").find((b) => !/Tell us/.test(b.textContent)));
    if (go) return press(go);
    await replug(A);
  }
  const KINDS = ["cable out", "cable out", "program closed", "no answer", "wrong answer", "answer twice", "answer late", "takes nothing"];
  start(); A.plug(); await nap(1500);
  let faults = 0;
  for (let i = 0, n = r.int(6, 16); i < n; i++) {
    const s = screen();
    if (/^(learned|ready|prooffail|cut|back|backfail|nosoul)$/.test(s) && r() < 0.6) { A.fault = { kind: r.pick(KINDS), at: r() < 0.4 ? r.int(0, 6) : r.int(0, Math.ceil(stock.length / p.S) + 8) }; faults++; }
    if (r() < 0.2) { if (B.in) B.pull(); else { B.waits = r() < 0.4; B.plug(); } await nap(1000); }
    if (r() < 0.06) { w.close(); }
    if (s === "done" || s === "backdone") { const b = button(/^Put my stock/) || button(/^Done/); if (b) { await press(b); continue; } }
    await step();
    A.fault = null;
  }
  // From here: this keyboard alone, nothing goes wrong any more
  w.log("--- A alone"); B.pull(); if (r() < 0.4) w.close();
  if (!A.in) A.plug();
  for (const k in tried) delete tried[k];
  for (let i = 0; i < 26 && !(A.works && /^(done|backdone)$/.test(screen())); i++) await step();
  if (!A.works || !/^(done|backdone)$/.test(screen())) fail(`A can't be brought back to a finished state (it holds ${A.works || "nothing"}, screen ${screen()})`, trace);
  else ends[`ended with ${A.works}`] = (ends[`ended with ${A.works}`] || 0) + 1;
  if (process.env.TRACE) console.log(trace.join("\n     "));
  w.close(); root.remove();
  return faults;
}

if (!ONLY || ONLY === "rec") await recordings(Math.round(RUNS * 1.2));
if (!ONLY || ONLY === "own") {
  let faults = 0;
  for (let i = 0; i < RUNS; i++) faults += await owner(SEED + i);
  console.log(`     ${RUNS} owners, ${faults} times something went wrong on purpose; ${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join(", ")}`);
}
console.log(`${bad ? `${bad} FAILED` : "ALL OK"} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
