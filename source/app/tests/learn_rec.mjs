// For the learn_* tests: records any of the repo's drivers updating its
// pretend keyboard, the way the maker's site would be recorded. The learner
// only ever gets the recording (and maybe the stock file).
import { hx } from "../learn/trace.mjs";

export class Rec {
  constructor({ source = "webhid" } = {}) { if (!clock.on) this.t = 1000; this.devices = []; this.events = []; this.source = source; this.n = 0; }
  dev(vid, pid, collections = [], name = "") { const id = `d${this.devices.length}`; this.devices.push({ id, vid, pid, name, collections }); this.events.push({ t: this.t, d: id, k: "open" }); return id; }
  tick(ms) { this.t += ms; }
  ev(d, k, more) { this.n++; this.t += 0.2 + (this.n * 7 % 5) * 0.05; this.events.push({ t: Math.round(this.t * 1000) / 1000, d, k, ...more }); }
  out(d, b, r = 0) { this.ev(d, "out", { r, h: hx(b) }); }
  in(d, b, r = 0) { this.ev(d, "in", { r, h: hx(b) }); }
  gone(d) { this.ev(d, "gone"); }
  back(d) { this.ev(d, "back"); }
  get trace() { return { format: "soulhe-trace", v: 1, source: this.source, site: "", when: "", devices: this.devices, events: this.events, files: [] }; }
}
export const u8 = (d) => new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);

// A WebHID device (real or pretend) with everything written down
export function recHid(dev, R, id) {
  dev.addEventListener("inputreport", (e) => R.in(id, u8(e.data), e.reportId || 0));
  const over = {
    async sendReport(r, d) { R.out(id, u8(d), r); return dev.sendReport(r, d); },
    async sendFeatureReport(r, d) { R.ev(id, "fout", { r, h: hx(u8(d)) }); return dev.sendFeatureReport(r, d); },
    async receiveFeatureReport(r) { const v = await dev.receiveFeatureReport(r); const b = u8(v); R.ev(id, "fin", { r, h: hx(r && b[0] === r ? b.slice(1) : b) }); return v; },
  };
  return new Proxy(dev, { get(o, k) { if (over[k]) return over[k]; const v = o[k]; return typeof v === "function" ? v.bind(o) : v; }, set(o, k, v) { o[k] = v; return true; } });
}
// A pretend keyboard given as handle(bytes) -> answer(s) or null, both as the
// thing to record and as the thing to replay onto
export function askWire(handle, { r = 0 } = {}) {
  const each = (a, f) => { if (a == null) return; if (Array.isArray(a) && a.length && typeof a[0] !== "number") a.forEach(f); else f(Uint8Array.from(a)); };
  return {
    device: { async send(ch, b, say) { each(await handle(b), (a) => say({ k: "in", r }, a)); }, async read() { return null; } },
    io(R, id) {
      const ask = async (p) => { R.out(id, p, r); const got = []; each(await handle(Uint8Array.from(p)), (a) => { R.in(id, a, r); got.push(a); }); return got; };
      return {
        request: async (p) => { const g = await ask(p); if (!g.length) throw new Error("no answer"); return g[g.length - 1]; },
        send: async (p) => { await ask(p); }, ask,
      };
    },
  };
}
export const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
// a deterministic random source
export function rng(seed) { let s = seed >>> 0 || 1; const f = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; f.int = (a, b) => a + Math.floor(f() * (b - a + 1)); f.pick = (l) => l[Math.floor(f() * l.length)]; f.bytes = (n) => Uint8Array.from({ length: n }, () => Math.floor(f() * 256)); return f; }
// A program that looks like one: vector table for `base`, code-like bytes, blank stretches
export function program(seed, size, base, { ram = 0x20005000, blank = true } = {}) {
  const f = rng(seed), b = new Uint8Array(size);
  const ops = [0x46, 0x68, 0x60, 0x20, 0x21, 0x4b, 0xd0, 0xe7, 0xb5, 0xbd, 0x47, 0x70, 0x00, 0x01, 0x18, 0x1c, 0xf0, 0xf8];
  for (let i = 0; i < size; i += 2) { b[i] = f.int(0, 255) & (f() < 0.4 ? 0x3f : 0xff); b[i + 1] = f() < 0.8 ? f.pick(ops) : f.int(0, 255); }
  const put = (o, v) => { for (let i = 0; i < 4; i++) b[o + i] = (v / 2 ** (8 * i)) & 255; };
  put(0, ram);
  for (let i = 1; i < 60; i++) put(4 * i, i > 6 && i < 11 ? 0 : base + 0x100 + 2 * f.int(0, 0x400) + 1);
  put(4, base + 0x101 + 2 * (seed % 64));
  if (blank) { const a = Math.floor(size * 0.6) & ~255; b.fill(0xff, a, Math.min(size, a + 1024)); b.fill(0, a + 1024, Math.min(size, a + 1200)); }
  return b;
}

// Time that runs only when nobody is busy: the drivers' waits cost nothing,
// and the recordings get real times in them. Call once, before any driver.
export const clock = { now: 1e6 };
export function fakeClock() {
  if (clock.on) return clock;
  clock.on = true;
  const heap = new Map(); let id = 1, running = false;
  const im = globalThis.setImmediate;
  const pump = () => {
    if (!heap.size) { running = false; return; }
    let best = null;
    for (const [k, x] of heap) if (!best || x.at < best[1].at || (x.at === best[1].at && k < best[0])) best = [k, x];
    heap.delete(best[0]);
    clock.now = Math.max(clock.now, best[1].at);
    best[1].f(...best[1].a);
    im(pump);
  };
  globalThis.setTimeout = (f, ms = 0, ...a) => { heap.set(id, { at: clock.now + Math.max(0, +ms || 0), f, a }); if (!running) { running = true; im(pump); } return id++; };
  globalThis.clearTimeout = (k) => { heap.delete(k); };
  Date.now = () => Math.floor(clock.now);
  Object.defineProperty(Rec.prototype, "t", { get() { return clock.now; }, set(v) { clock.now = Math.max(clock.now, v); } });
  return clock;
}
