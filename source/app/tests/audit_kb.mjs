// The pretend keyboard of addkb_whole_check.mjs, for audit_check.mjs: with a
// name, more than one plugged in, and a cable that comes out at the erase.
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
export const same = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
const hx = (b) => Buffer.from(b).toString("hex");

// A program for BASE: vector table, then made-up code
export const BASE = 0x08005000, SIZE = 132 * 1024;
export const stock = new Uint8Array(SIZE); { let s = 7; for (let i = 0; i < SIZE; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; stock[i] = i & 1 ? [0x46, 0x68, 0x60, 0x20, 0xb5, 0xbd, 0x47, 0xf8][(s >> 16) & 7] : (s >> 12) & 255; } }
{ const v = new DataView(stock.buffer); v.setUint32(0, 0x20018000, true); for (let i = 1; i < 60; i++) v.setUint32(4 * i, BASE + 0x101 + 2 * i, true); }

// The pretend keyboard. Out and in reports of 64 bytes.
//   normal:  55 aa 01            -> it restarts into the updater
//   updater: 01 <size4>          -> 81 00      erases
//            02 <place4> <n> <data 48> <sum> -> 82 00 <place4>
//            03 <crc32>          -> 83 00, then it starts what it was given
export const crc32 = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
export function keyboard({ sameId = false, name = "Mystery 65" } = {}) {
  const K = { list: [], flash: stock.slice(), log: [], refused: "", dead: false, left: false, listeners: new Set() };
  const make = (vid, pid, page, on) => {
    const L = new Set();
    const rep = [{ reportId: 0, items: [] }];
    return { vendorId: vid, productId: pid, productName: page === 0xffab ? "Soul" : name, opened: false, collections: [{ usagePage: page, usage: 1, inputReports: rep, outputReports: rep, featureReports: [] }],
      async open() { if (!K.list.includes(this)) throw new Error("gone"); this.opened = true; }, async close() { this.opened = false; },
      addEventListener(t, f) { L.add(f); }, removeEventListener(t, f) { L.delete(f); },
      say(b) { const p = new Uint8Array(64); p.set(b); setImmediate(() => L.forEach((f) => f({ reportId: 0, data: new DataView(p.buffer) }))); },
      async sendReport(r, d) { if (!K.list.includes(this) || !this.opened) throw new Error("gone"); K.log.push(d[0]); on(this, new Uint8Array(d)); } };
  };
  const swap = (to, ms = 25) => { K.list.length = 0; if (to) setTimeout(() => { K.list.length = 0; K.list.push(to()); }, ms); };
  const normal = () => make(0x1234, 0x5678, 0xff00, (d, b) => { if (b[0] === 0x55 && b[1] === 0xaa) swap(updater); });
  const soul = () => make(0x1209, 1, 0xffab, (d, b) => { if (b[0] === 0xd7) { K.left = true; swap(updater); } });
  let buf = null, size = 0;
  const no = (d, w) => { K.refused = w; d.say([0xee]); };
  const updater = () => make(0x1234, sameId ? 0x5678 : 0x0bad, 0xff01, (d, b) => {
    const v = new DataView(b.buffer, b.byteOffset);
    if (b[0] === 1 && K.cutErase) { K.cutErase = false; K.flash = null; K.list.length = 0; return; }   // the cable comes out right after the erase was asked for
    if (b[0] === 1) { size = v.getUint32(1, true); if (size > 200 * 1024) return no(d, "size"); buf = new Uint8Array(size).fill(0xff); K.flash = null; return d.say([0x81, 0]); }
    if (b[0] === 2) {
      const a = v.getUint32(1, true) - BASE, k = b[5];
      if (!buf || a < 0 || a + k > size) return no(d, "place");
      if ((b.subarray(0, 54).reduce((x, y) => x + y, 0) & 255) !== b[54]) return no(d, "sum");
      if (K.cutAt != null && a >= K.cutAt) { K.cutAt = null; K.list.length = 0; return; }
      buf.set(b.subarray(6, 6 + k), a); return d.say([0x82, 0, ...b.subarray(1, 5)]);
    }
    if (b[0] === 3) { if (!buf || v.getUint32(1, true) !== crc32(buf)) return no(d, "crc"); d.say([0x83, 0]); K.flash = buf; setTimeout(() => swap(K.dead ? null : same(buf, stock) ? normal : soul), 5); return; }
    no(d, "command");
  });
  K.make = { normal, updater, soul };
  K.plug = (w = "normal") => { K.list.length = 0; K.list.push({ normal, updater, soul }[w]()); };
  K.hid = { getDevices: async () => [...K.list] };
  K.plug();
  return K;
}

// The maker's program updates it, and every packet is written down
export async function record(K, sameId = false) {
  const ev = [], cols = (p) => [{ usagePage: p, usage: 1, inputReports: [{ reportId: 0 }], outputReports: [{ reportId: 0 }], featureReports: [] }];
  let t = 1000, box = [];
  const add = (d, k, more) => { t += 0.001;   // no waiting between messages: this is a test
     ev.push({ t: Math.round(t * 1000) / 1000, d, k, ...more }); };
  const use = async (id) => { const d = K.list[0]; await d.open(); d.addEventListener("inputreport", (e) => { const b = new Uint8Array(e.data.buffer.slice(0)); add(id, "in", { r: 0, h: hx(b) }); box.push(b); }); return d; };
  const send = async (id, d, b, wait = true) => { const p = new Uint8Array(64); p.set(b); add(id, "out", { r: 0, h: hx(p) }); box = []; await d.sendReport(0, p); while (wait && !box.length) await new Promise((r) => setImmediate(r)); };
  const le = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
  const a = await use("a"); await send("a", a, [0x55, 0xaa, 1], false); add("a", "gone"); t += 900; await nap(50); add("b", "back");
  const b = await use("b"); await send("b", b, [1, ...le(SIZE)]);
  for (let o = 0; o < SIZE; o += 48) { const d = stock.subarray(o, Math.min(SIZE, o + 48)), m = new Uint8Array(55); m.set([2, ...le(BASE + o), d.length]); m.set(d, 6); m[54] = m.subarray(0, 54).reduce((x, y) => x + y, 0); await send("b", b, m); }
  await send("b", b, [3, ...le(crc32(stock))]); add("b", "gone");
  await nap(60);
  return { format: "soulhe-trace", v: 1, source: "webhid", site: "", when: "", files: [], events: ev,
    devices: [{ id: "a", vid: 0x1234, pid: 0x5678, name: K.list[0]?.productName || "", collections: cols(0xff00) }, { id: "b", vid: 0x1234, pid: sameId ? 0x5678 : 0x0bad, name: "", collections: cols(0xff01) }] };
}

