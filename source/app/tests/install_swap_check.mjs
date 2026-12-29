// Install and way back with two keyboards, played at random (seeded): the real
// boxes with pretend chips, plugged in, pulled out and swapped at any moment
// (also while a question is on the screen), writes cut off at any block, saves
// that fail, the program closed and opened again.
//  - nothing is written on a chip that still says it is another model;
//  - an owner who reads the questions never gets another model's image at all;
//  - after every run each keyboard, alone, works again by pressing what is offered.
// usage: node install_swap_check.mjs [runs] [first seed] [part of a name]
import fs from "node:fs";
import { fakeDfuDevice, fakeStm32DfuDevice } from "../fake_dfu.mjs";
import { FakeMagger60, makeChip } from "../fake_nations.mjs";
import { FakeSonix, makeStandin } from "../fake_sonix.mjs";
import { FIRMWARE_AT32, FIRMWARE_CASEFREE } from "../devices.mjs";
import { KEYCHRON_VARIANTS } from "../keychron_models.mjs";

const RUNS = +process.argv[2] || 8, SEED = +process.argv[3] || 1, ONLY = process.argv[4] || "";
globalThis.setTimeout = (f, ms, ...a) => setImmediate(f, ...a); globalThis.clearTimeout = (t) => clearImmediate(t);   // the pretend chips need no rest
let clock = Date.UTC(2026, 0, 1);   // file names say the second: no two alike
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super((clock += 1000)); } };
const read = (f) => new Uint8Array(fs.readFileSync(new URL("../" + f, import.meta.url)));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const starts = (chip, img, at = 0) => { for (let i = 0; i < img.length; i++) if (chip[at + i] !== img[i]) return false; return true; };
const tick = (n = 1) => new Promise((r) => { const go = () => (n-- > 0 ? setImmediate(go) : r()); go(); });

//--------------------------------------------------------------------+
// The page, as much of it as the boxes need
//--------------------------------------------------------------------+
class El {
  constructor(tag = "div") { Object.assign(this, { tag, kids: [], q: new Map(), on: {}, style: {}, dataset: {}, id: "", classList: { add() {}, remove() {}, toggle() {}, contains: () => false } }); }
  set innerHTML(v) { this.html = String(v); this.kids = []; this.q.clear(); } get innerHTML() { return this.html || ""; }
  mark(s) { return s[0] === "#" ? new RegExp(`<(\\w+)[^>]*\\bid="${s.slice(1)}"[^>]*>([^<]*)`) : s[0] === "." ? new RegExp(`<(\\w+)[^>]*\\bclass="(?:[^"]* )?${s.slice(1)}(?: [^"]*)?"[^>]*>([^<]*)`) : new RegExp(`<(${s})\\b[^>]*>([^<]*)`); }
  querySelector(s) {
    if (this.q.has(s)) { const e = this.q.get(s); return e.gone ? null : e; }
    const m = this.mark(s).exec(this.innerHTML);
    if (m) { const e = new El(m[1]); e.textContent = m[2]; e.off = /\bdisabled\b/.test(m[0]); this.q.set(s, e); return e; }
    for (const k of [...this.kids, ...this.q.values()]) { const e = k.tag === s ? k : k.querySelector(s); if (e) return e; }
    return /^(i|span)$/.test(s) ? new El(s) : null;   // the progress bar
  }
  querySelectorAll() { return []; } closest() { return null; }
  appendChild(e) { this.kids.push(e); return e; } prepend(e) { this.kids.unshift(e); } before(e) { this.kids.push(e); } remove() { this.gone = true; }
  addEventListener(t, f) { this.on[t] = f; } scrollIntoView() {}
  buttons() {
    if (this.gone) return [];
    const f = this.onclick || this.on.click;
    return [...(f && this.tag === "button" && !this.disabled && !this.off ? [{ text: (this.textContent || "").trim(), press: f }] : []),
      ...[...new Set([...this.kids, ...this.q.values()])].flatMap((k) => k.buttons())];
  }
}

//--------------------------------------------------------------------+
// The PC: what is plugged in, what is stored, who answers
//--------------------------------------------------------------------+
let W = null;   // this run's
const wires = [];
const store = { getItem: (k) => W.store.get(k) ?? null, removeItem: (k) => { W.store.delete(k); }, setItem: (k, v) => { if (W.full && String(v).length > 5000) throw new Error("quota"); W.store.set(k, String(v)); } };
globalThis.localStorage = store; globalThis.sessionStorage = { getItem: () => null, setItem() {} };
const answer = (t) => { W.asked++; W.asks.push(t); W.meanwhile(); const yes = W.reads ? W.honest(t) : true; if (yes && /looks like another keyboard/.test(t)) W.sure = true; return yes; };
globalThis.confirm = answer; globalThis.alert = () => {}; globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
const boxes = new Map();
globalThis.document = {
  getElementById: (id) => { if (!/box$/.test(id)) return null; if (!boxes.has(id)) boxes.set(id, new El()); return boxes.get(id); },
  createElement: (t) => { const e = new El(t); if (t === "input") e.click = () => { const f = W.file(); e.files = f ? [{ name: f.name, size: f.bytes.length, arrayBuffer: async () => f.bytes.slice().buffer }] : []; e.onchange(); }; return e; },
  querySelectorAll: () => [], querySelector: () => null, head: new El(), body: new El(),
};
const usb = { getDevices: async () => W.plugged.map((b) => b.usb?.()).filter(Boolean), requestDevice: async () => { throw new Error("closed"); }, addEventListener() {} };
const hid = { getDevices: async () => W.plugged.flatMap((b) => b.hid?.() || []), requestDevice: async () => [], addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: { usb, hid }, configurable: true });
globalThis.window = globalThis;
Object.assign(globalThis, { setInterval: () => 0, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, confirm: answer });
globalThis.soulDesktop = {
  readBundled: async (f) => read(f), saveInfo: async () => "x", saveSettings: async () => "x",
  saveFirmware: async (kind, name, bytes) => { if (W.noDisk) throw new Error("no access"); W.disk.push({ name, bytes: Uint8Array.from(bytes), of: W.target?.name }); return "C:\\x\\" + name; },
  ryCloud: async () => { throw new Error("offline"); },
};

const rng = (seed) => { let x = (seed * 2654435761) >>> 0 || 1; return (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }; };
const noise = (n, seed) => { const b = new Uint8Array(n); let x = 1000 + seed * 77; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; } return b; };

// One keyboard. model: its name as the box would show it. whole(): it works
// with something that is for it. says(): the chip still says which model it is
class Board {
  constructor(name, model) { Object.assign(this, { name, model, cut: -1, wrote: 0 }); }
  // before each erase or write
  touch() {
    if (!this.wrote++) this.was = this.whole();
    if (this.cut-- === 0) { W.pull(this); throw new Error("The device was disconnected."); }
  }
}

//--------------------------------------------------------------------+
// The makers
//--------------------------------------------------------------------+
class DfuBoard extends Board {
  constructor(name, model, stock, souls, make) {
    super(name, model); this.stock = stock; this.mem = stock.slice(); this.souls = souls; this.make = make;
  }
  usb() { return this.dev; }
  plug() {   // held in its update mode
    const dev = this.dev = this.make(this.mem); this.mem = dev.mem;
    const out = dev.controlTransferOut.bind(dev);
    dev.controlTransferOut = async (s, d) => {
      if (!W.plugged.includes(this) || this.dev !== dev) throw new Error("The device was disconnected.");
      if (s.request === 1 && (s.value >= 2 || d?.[0] === 0x41)) this.touch();
      return out(s, d);
    };
  }
  whole() { return starts(this.mem.subarray(0, this.end || this.mem.length), this.stock.subarray(0, this.end || this.mem.length)) ? "stock" : this.souls.some((s) => starts(this.mem, s)) ? "soul" : ""; }
}

const F = {};
{
  const pick = ["Q1-HE-ISO", "Q1-HE-ANSI"].map((n) => KEYCHRON_VARIANTS.find((v) => v.name.replace(/ /g, "-").endsWith(n)));
  const stock = (v, unit) => {
    const c = new Uint8Array(256 * 1024).fill(0xff);
    c.set(noise(0x1a000, v.pid)); c.set(noise(0x4000, 1)); c.fill(0, 0x8000, 0x8100);   // the first sector is the same on every model
    c.set([0, 0, 1, 0x20, 0x99, 1, 0, 8]);
    c.set([0x12, 1, 0, 2, 0, 0, 0, 0x40, v.vid & 255, v.vid >> 8, v.pid & 255, v.pid >> 8, 1, 1, 1, 2, 3, 1], 0x8010);
    c.set(noise(0x400, unit).map((x) => x & 127), 0x20000);
    return c;
  };
  F.keychron = {
    boards: () => pick.map((v, i) => Object.assign(new DfuBoard("AB"[i], v.name, stock(v, i), [read(v.file)], (flash) => fakeStm32DfuDevice({ flash })), { v })),
    async program() { const { createKeychronUI } = await import("../keychronui.mjs"); const root = new El(); this.root = root; this.ui = createKeychronUI({ root, desktop: globalThis.soulDesktop, usb, storage: store, ask: answer }); },
    async buttons() { await this.ui.render(); return this.root.querySelector("#kcdevs").buttons(); },
    before(board) { this.ui.setPick(board.v.id); },   // the owner picks the model of the keyboard in hand
    skip: /driver/, steps: 12,
  };
}
{
  const stock = (model, unit) => {
    const c = new Uint8Array(256 * 1024).fill(0xff); c.set(noise(0x30000, model)); c.set(noise(0x5000, 3));   // RongYuan's update mode: the same on every model
    c.set(noise(0x800, 50 + unit), 0x32000);
    c.set([0, 0x80, 1, 0x20, 1, 1, 0, 8]); c.set(new TextEncoder().encode("AT32F405 8KMKB"), 0x5000); c.fill(0, 0x9000, 0x9100);
    c.set([0x12, 1, 0, 2, 0, 0, 0, 0x40, 0x51, 0x31, 0x20 + model, 0x50, 1, 1, 1, 2, 3, 1], 0x9010);
    return c;
  };
  F.at32 = {
    boards: () => [1, 2].map((m, i) => new DfuBoard("AB"[i], `Board ${"AB"[i]}`, stock(m, i), [read(FIRMWARE_AT32.file)], (flash) => fakeDfuDevice({ flash }))),
    async program() {
      const { createAt32UI } = await import("../at32ui.mjs"), { createInstantUI } = await import("../instantui.mjs");
      const box = this.box = new El(); let ui = null;
      const ctx = { $: (id) => (id === "at32rec" ? box : new El()), status: (t) => W.said.push(t), flashShow() {}, setBusy() {}, sleepMs: async () => {}, connectSoul: async () => {}, keyboard: () => null, link: () => null, waitSoul: async () => null, savedCopy: () => ui.savedCopy(), rescan: () => ui.render(), desktop: globalThis.soulDesktop };
      ctx.instant = createInstantUI(ctx); ui = this.ui = createAt32UI(ctx);
    },
    async buttons() { await this.ui.render(); return this.box.buttons(); },
    skip: /driver|Soul Instant 68/, steps: 10,
  };
}
{
  const HIDS = { page: 0xff00 };
  class Luminkey extends Board {
    constructor(name, seed) { super(name, "Magger60"); this.stock = makeChip({ seed }); this.m = new FakeMagger60(this.stock.slice()); this.soul = read("firmware/nations/Soul-N32H-v1.21.1.bin"); }
    plug() { this.m.powerCycle(); this.dev = null; }
    hid() {
      if (this.dev?.mode === this.m.mode) return [this.dev];
      const me = this, m = this.m, [vendorId, productId] = m.usb, ls = [];
      return [this.dev = { mode: m.mode, vendorId, productId, opened: false, collections: [m.mode === "stock" ? { usagePage: 1, usage: 0 } : { usagePage: HIDS.page, usage: 1 }], async open() { this.opened = true; }, async close() {},
        addEventListener: (t, f) => ls.push(f), removeEventListener: (t, f) => ls.splice(ls.indexOf(f), 1),
        async sendReport(id, d) {
          if (me.dev !== this || !W.plugged.includes(me)) throw new Error("The device was disconnected.");
          const p = Uint8Array.from(d.buffer ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d);
          if (this.mode === "boot" && (p[0] === 0x80 || p[0] === 0x81)) me.touch();
          const r = await m.request(p);
          if (r) queueMicrotask(() => [...ls].forEach((f) => f({ reportId: 0, data: new DataView(r.buffer) })));
        } }];
    }
    whole() { const f = this.m.flash, S = this.stock; return starts(f, this.soul, 0x8000) ? "soul" : starts(f, S.subarray(0x8000, 0x2a000), 0x8000) ? "stock" : ""; }
  }
  F.luminkey = {
    boards: () => [new Luminkey("A", 5), new Luminkey("B", 9)],
    async program() { boxes.delete("nationsbox"); this.ui = await import(`../nationsui.mjs?${W.id++}`); await tick(3); },
    async buttons() { await this.ui.renderNations(); await tick(); return boxes.get("nationsbox").buttons(); },
  };
}
{
  class Sonix extends Board {
    constructor(name, pid, model) { super(name, model); this.pid = pid; this.stock = makeStandin({ pid, seed: pid }); this.f = new FakeSonix({ stock: this.stock, pid }); }
    plug() { const f = this.f; f.reset(); if (f.mode === "app") { f.pid = this.pid; f.vid = 0x0c45; } this.dev = null; }
    hid() {
      const me = this, f = this.f, key = f.mode === "loader" ? "loader" : "app";
      if (this.dev?.key === key) return [this.dev];
      const d = f.asHid(), set = d.sendFeatureReport;
      return [this.dev = Object.defineProperties({ key, opened: false, async open() {}, async close() {}, collections: d.collections,
        async sendFeatureReport(id, data) { if (!W.plugged.includes(me)) throw new Error("The device was disconnected."); if (f.chunksLeft || data[0] === 4) me.touch(); await set(id, data); },
        receiveFeatureReport: d.receiveFeatureReport }, { vendorId: { get: () => f.vid }, productId: { get: () => (key === "loader" ? 0x7210 : me.pid) } })];
    }
    whole() { return same(this.f.running, this.stock) ? "stock" : ""; }
  }
  F.sonix = {
    boards: () => [new Sonix("A", 0x80a2, "AULA MINI 60 HE PRO"), new Sonix("B", 0x80a1, "AULA MINI 60 HE MAX")],
    async program() { boxes.delete("sonixbox"); this.ui = await import(`../sonixui.mjs?${W.id++}`); await tick(3); },
    async buttons() { await this.ui.renderSonix(); await tick(); return boxes.get("sonixbox").buttons(); },
    file: (b) => ({ name: b.name + ".bin", bytes: b.stock }),
  };
}
{
  const soul = read(FIRMWARE_CASEFREE[2].file), hex = (b) => b;
  const image = (seed) => { const b = noise(0x9000, seed); b.fill(0, 0, 0x200); b.set(new TextEncoder().encode("AT32F405 8KMKB  ")); b.set([0, 0x80, 1, 0x20, 1, 0x53, 0, 8, 1, 0x53, 0, 8, 1, 0x53, 0, 8], 0x200); return b; };
  // Every RongYuan keyboard is the same in its update mode, and entering it wipes the program
  class RongYuan extends Board {
    constructor(name, devId, model) { super(name, model); Object.assign(this, { devId, stock: image(devId), mode: "stock" }); this.app = this.stock.slice(); }
    is(img) { return starts(this.app, img); }
    plug() { this.dev = null; if (this.mode !== "boot") this.mode = this.is(this.stock) ? "stock" : this.is(soul) ? "soul" : "boot"; }
    toBoot() { this.app = new Uint8Array(0x23000).fill(0xff); this.mode = "boot"; this.dev = null; }
    hid() {
      if (this.dev) return [this.dev];
      const me = this, mode = this.mode; let last = null, got = 0, sum = 0, count = 0, ack = null;
      const at = { stock: [0x3151, 0x5030, 0xffff, 2], boot: [0x3151, 0x502a, 0xff01, 1], soul: [0x1209, 1, 0xffab, 1] }[mode];
      return [this.dev = { vendorId: at[0], productId: at[1], productName: mode, opened: false, collections: [{ usagePage: at[2], usage: at[3] }], async open() { this.opened = true; }, async close() {}, addEventListener() {}, removeEventListener() {},
        async sendFeatureReport(id, f) {
          if (me.dev !== this || !W.plugged.includes(me)) throw new Error("The device was disconnected.");
          f = Uint8Array.from(f); last = f;
          if (mode === "stock") { if (f[0] === 0x7f && f[1] === 0x55) me.toBoot(); return; }
          if (f[0] === 0xba && f[1] === 0xc0) { count = f[2] | (f[3] << 8); got = sum = 0; me.touch(); me.app = new Uint8Array(0x23000).fill(0xff); return; }
          if (f[0] === 0xba && f[1] === 0xc2) { if (got === count && (f[4] | (f[5] << 8) | (f[6] << 16)) === (sum & 0xffffff)) { me.mode = "app"; me.plug(); } else ack = [0xab, 0xc2, 0, 0, 0xaa]; return; }
          me.touch(); for (const x of f) sum += x; me.app.set(f, got++ * 64);
        },
        async receiveFeatureReport() { return new DataView(Uint8Array.from(mode === "stock" && last?.[0] === 0x8f ? [0x8f, me.devId & 255, me.devId >> 8, 0, 0, 0, 0, 6, 3] : ack || new Uint8Array(64)).buffer); } }];
    }
    whole() { return this.mode === "boot" ? "" : this.is(this.stock) ? "stock" : this.is(soul) ? "soul" : ""; }
  }
  F.rongyuan = {
    boards: () => [new RongYuan("A", 2307, "MonsGeek FUN60 Ultra"), new RongYuan("B", 2268, "AttackShark X65HE")],
    async program() {
      const { createCaseFreeUI, keepStock } = await import("../casefreeui.mjs"), { identify } = await import("../devices.mjs");
      let now = null;   // the Soul keyboard that is connected
      const list = () => hid.getDevices(), waitFor = async (match, ms) => { for (let t = 0; t < Math.min(ms, 3000); t += 250) { const d = (await list()).find(match); if (d) return d; await tick(); } return null; };
      const of = (d) => W.boards.find((b) => b.dev === d);
      const kbOf = (b) => ({ cmd: async (c, mode) => { if (c === 0xd7) b.toBoot(); const r = new Uint8Array(64); r[0] = c; r[2] = 1; if (c === 0xe4) throw new Error("refused"); return r; } });
      this.of = of;
      const ctx = { status: (t) => W.said.push(t), desktop: globalThis.soulDesktop, flashShow() {}, sleepMs: () => tick(0), hidDevices: list, waitFor, hasPage: (d, p) => d.collections.some((c) => c.usagePage === p),
        keyboard: () => (now ? { id: now.name, name: now.name } : null), link: () => (now ? kbOf(now) : null), setBusy() {}, scan() {}, dropKeyboard: () => { now = null; },
        connectSoul: async (d) => { d ||= (await list()).find((x) => x.vendorId === 0x1209); now = d ? of(d) : null; if (now) this.ui.claimInstall(now.name, 2); } };
      this.ui = createCaseFreeUI(ctx); this.ctx = ctx; this.identify = identify; this.now = () => now; this.set = (b) => { now = b; };
      if (!W.store.size) for (const b of W.boards) await keepStock(2, b.devId, b.stock, { version: "v" + b.name, from: "RongYuan's server", devId: b.devId, matchedBy: "test" }, null);
    },
    async buttons() {
      const out = [], now = this.now();
      if (now && (!W.plugged.includes(now) || now.mode !== "soul")) this.set(null);
      if (!this.now()) { const s = W.plugged.find((b) => b.mode === "soul"); if (s) { s.hid(); await this.ctx.connectSoul(s.dev); } }
      const seen = new Set();
      for (const d of await hid.getDevices()) {
        const key = `${d.vendorId}:${d.productId}`; if (seen.has(key)) continue; seen.add(key);
        if (d.vendorId === 0x1209) { for (const [text, press] of this.ui.soulActions(this.ctx.link(), 2)) if (press) out.push({ text, press, of: this.now() }); continue; }
        const k = { ...(this.identify(d.vendorId, d.productId) || {}), kind: "other", vendorId: d.vendorId, productId: d.productId, devices: [d], casefree: true };
        for (const [text, press] of this.ui.card(k)?.actions || []) if (press) out.push({ text, press, of: this.of(d) });
      }
      return out;
    },
    skip: /Save a copy of the whole chip/, steps: 30,
    file: (b) => ({ name: b.name + ".bin", bytes: b.stock }),
  };
}

//--------------------------------------------------------------------+
// A run
//--------------------------------------------------------------------+
let bad = 0;
const fail = (what, w) => { bad++; if (bad < 12) console.log(`FAIL ${what}\n     ${w.trace.join("\n     ")}`); };
const settle = async () => tick(2);

async function press(w, f, b, label) {
  w.asks = []; w.said.length = 0; w.sure = false;
  const s0 = w.trace.length;
  w.trace.push(label);
  try { await b.press(); } catch (e) { w.said.push(e.message); }
  await settle();
  const said = w.said.at(-1) || f.root?.querySelector("#kcstatus")?.textContent || [...boxes.values()].map((x) => x.querySelector("#nxmsg")?.textContent || x.querySelector("#sonixmsg")?.textContent).filter(Boolean).at(-1) || "";
  w.trace[s0] += w.asks.length ? ` [${w.asks.map((a) => a.replace(/\s+/g, " ").slice(0, 90)).join(" / ")}]` : ""; w.trace[s0] += ` -> ${said.slice(0, 150)}`;
}

const done = {};   // how often each kind of thing really happened
const count = (k) => { done[k] = (done[k] || 0) + 1; };
async function run(name, seed, reads) {
  const f = F[name], r = rng(seed * 7 + name.length), boards = f.boards();
  const w = W = { id: seed * 1000 + (reads ? 1e6 : 0), store: new Map(), disk: [], plugged: [], boards, asks: [], asked: 0, said: [], reads, full: false, noDisk: false, trace: [`${name}, seed ${seed}${reads ? ", an owner who reads" : ", yes to everything"}`], target: boards[0], meanwhile() {} };
  const plug = (b) => { if (!w.plugged.includes(b)) { b.plug(); w.plugged.splice(r(w.plugged.length + 1), 0, b); w.trace.push(`plug ${b.name} (${b.model})`); } };
  w.pull = (b) => { if (w.plugged.includes(b)) { w.plugged.splice(w.plugged.indexOf(b), 1); w.trace.push(`pull ${b.name}`); } };
  const names = (t, of = w.target) => boards.some((b) => b.model !== of.model && t.includes(b.model));   // another model's
  // The owner knows which keyboard is in front: no, when it names another one
  w.honest = (t) => {
    const here = w.plugged.includes(w.target) ? w.target : null;
    if (!here) return false;
    const other = boards.find((b) => b.model !== here.model && b !== here && (t.includes(b.model) || w.disk.some((d) => d.of === b.name && t.includes(d.name))));
    if (other || /Did this keyboard hold/.test(t)) return false;
    return !(/looks like another keyboard|another keyboard of the same model/.test(t) && !here.mine);
  };
  w.file = () => (f.file ? f.file(w.target) : w.disk.filter((d) => d.of === w.target.name && same(d.bytes, w.target.stock)).at(-1)) || null;
  const check = (b) => {
    if (!b.wrote) return;
    const now = b.whole();
    count(now || "cut off");
    for (const o of boards) if (o !== b && o.model !== b.model) {
      const got = wrongImage(name, b, o);
      if (got && w.sure) continue;   // told "this looks like another keyboard" and said it is the one
      if (got && b.was) fail(`${o.model}'s image went on ${b.model}, which still said what it was`, w);
      else if (got && reads) fail(`${o.model}'s image went on ${b.model} though every question was read`, w);
    }
    b.wrote = 0;
  };
  await f.program();
  for (let step = 0, n = (f.steps || 6) + r(8); step < n; step++) {
    const k = r(12);
    if (k < 3 || !w.plugged.length) { const b = boards[r(2)]; plug(b); w.target = b; }
    else if (k === 3) w.pull(w.plugged[r(w.plugged.length)]);
    else if (k === 4) { w.trace.push("program restarted"); await f.program(); }
    else if (k === 5) { w.full = r(3) === 0; w.noDisk = !w.full && r(3) === 0; w.trace.push(`storage ${w.full ? "full" : "fine"}, Documents ${w.noDisk ? "not there" : "fine"}`); }
    else {
      if (!w.plugged.includes(w.target)) w.target = w.plugged[r(w.plugged.length)];
      f.before?.(w.target);
      const list = (await f.buttons()).filter((b) => !f.skip?.test(b.text) && !(reads && names(b.text, b.of)));
      if (!list.length) continue;
      const go = list.filter((b) => /Install (Soul|the|a )|back|Finish/i.test(b.text) && !/…$/.test(b.text)), real = go.length ? go : list.filter((b) => /save|keep|choose|check/i.test(b.text)), b = real.length && r(4) ? real[r(real.length)] : list[r(list.length)];
      if (b.of) w.target = b.of;   // its card
      if (r(3) === 0) { for (const x of boards) x.cut = 1 + r([40, 400, 3000][r(3)]); w.trace.push("(the cable will come out)"); }
      if (r(4) === 0) { const nth = w.asked + 1 + r(2), swap = r(2); w.meanwhile = () => { if (w.asked === nth) { const o = boards.find((x) => x !== w.target); if (swap) w.pull(w.target); plug(o); } }; }
      await press(w, f, b, `press ${w.target.name}: ${b.text}`);
      w.meanwhile = () => {}; for (const x of boards) x.cut = -1;
    }
    for (const b of boards) check(b);
  }
  // Each keyboard alone, the storage fine, an owner who reads
  w.full = w.noDisk = false; w.reads = true;
  for (const b of boards) {
    while (w.plugged.length) w.pull(w.plugged[0]);
    if (r(2)) { w.trace.push("program restarted"); await f.program(); }
    if (b.whole()) continue;
    w.trace.push(`--- ${b.name} alone, it does not work`);
    b.mine = true; w.target = b;
    const tried = new Set();
    for (let i = 0; i < 9 && !b.whole(); i++) {
      if (!w.plugged.includes(b)) plug(b);
      f.before?.(b);
      const list = (await f.buttons()).filter((x) => !f.skip?.test(x.text) && !names(x.text));
      const order = [/^Finish/, /back|Back/, /^Continue/, /stock file/, /Install (a|Soul|the)/, /Save/, /./];
      const next = order.flatMap((re) => list.filter((x) => re.test(x.text))).find((x) => !tried.has(x.text)) || (tried.clear(), list[0]);
      if (!next) break;
      tried.add(next.text);
      await press(w, f, next, `press ${b.name}: ${next.text}`);
      check(b);
    }
    if (!b.whole()) fail(`${b.name} (${b.model}) can't be brought back`, w);
  }
  if (process.env.TRACE) console.log(w.trace.join("\n     "));
}
// The chip holds the other model's stock from its own start on
function wrongImage(name, b, o) {
  const at = name === "keychron" ? [0x9000, 0x9400] : name === "at32" ? [0x9200, 0x9600] : [0x300, 0x700];
  const mem = b.mem || b.f?.flash || b.app;
  if (!mem) return false;
  const eq = (x) => starts(mem.subarray(at[0], at[1]), x.subarray(at[0], at[1]));
  return eq(o.stock) || (name === "keychron" && eq(read(o.v.file)));
}

//--------------------------------------------------------------------+
// Ways back the runs above seldom reach
//--------------------------------------------------------------------+
async function story(name, title, tell) {
  const f = F[name], boards = f.boards();
  const w = W = { id: 5e6 + story.n++, store: new Map(), disk: [], plugged: [], boards, asks: [], asked: 0, said: [], reads: false, full: false, noDisk: false, trace: [title], target: boards[0], meanwhile() {}, file: () => w.pick || null };
  w.pull = (b) => { w.plugged = w.plugged.filter((x) => x !== b); };
  const plug = (b) => { w.pull(b); b.plug(); w.plugged.push(b); };
  const click = async (b, re, cut = -1) => {
    if (!w.plugged.includes(b)) plug(b);
    f.before?.(b); b.cut = cut;
    const x = (await f.buttons()).find((y) => re.test(y.text));
    if (x) await press(w, f, x, `press ${b.name}: ${x.text}`); else w.trace.push(`no button ${re}`);
    b.cut = -1;
  };
  await f.program();
  const right = await tell({ w, a: boards[0], b: boards[1], plug, click, restart: () => f.program() });
  console.log(`${right ? "ok  " : "FAIL"} ${name}: ${title}`);
  if (!right) { bad++; console.log("     " + w.trace.join("\n     ")); }
}
story.n = 0;
const SAVE = /^1\. Save/, SOUL = /^2\. Install Soul/, BACK = /^(Back to stock|Put the saved copy back)$/;
if ("keychron".includes(ONLY)) {
  await story("keychron", "Back to stock cut off, then Save pressed: the half chip does not replace the good copy", async ({ a, click, restart }) => {
    await click(a, SAVE); await click(a, SOUL); await click(a, BACK, 66); await restart();
    await click(a, SAVE); await click(a, BACK); return a.whole() === "stock";
  });
  for (const cut of [3, 8, 40]) await story("keychron", `an install cut off at step ${cut} and nothing of it known any more (storage was full): Back to stock goes on`, async ({ w, a, click, restart }) => {
    await click(a, SAVE); await click(a, SOUL, cut); for (const k of [...w.store.keys()]) if (/writing/.test(k)) w.store.delete(k); await restart();
    await click(a, BACK); return a.whole() === "stock";
  });
  for (const cut of [3, 8, 40]) await story("keychron", `Soul again with no stock copy, cut off at step ${cut}: Save and Install go on`, async ({ w, a, click, restart }) => {
    await click(a, SAVE); await click(a, SOUL); w.store.clear(); w.disk.length = 0; await restart();
    await click(a, SAVE); await click(a, SOUL, cut); await restart();
    await click(a, SAVE); await click(a, SOUL); return a.whole() === "soul";
  });
}

for (const name of Object.keys(F).filter((n) => n.includes(ONLY))) {
  const before = bad, t = RealDate.now();
  for (let i = 0; i < RUNS; i++) for (const reads of [false, true]) await run(name, SEED + i, reads);
  console.log(`${bad > before ? "FAIL" : "ok  "} ${name}: ${RUNS * 2} runs, writes that ended ${Object.entries(done).map(([k, v]) => `${k} ${v}`).join(", ")} (${((RealDate.now() - t) / 1000).toFixed(1)} s)`);
  for (const k in done) delete done[k];
}
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
