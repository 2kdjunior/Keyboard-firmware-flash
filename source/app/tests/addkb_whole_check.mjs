// The whole "watch the maker's updater once" way without a browser, with the
// real parts: app/learn works it out from a recording of a pretend keyboard,
// app/anyfw makes Soul fit, and app/addkb/engine.mjs takes the keyboard into
// its updater and writes: the stock firmware, Soul, the stock firmware again.
// The pretend keyboard refuses anything its updater would refuse.
//   node source/app/tests/addkb_whole_check.mjs
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createEngine } from "../addkb/engine.mjs";
import { exportLearned, readLearned } from "../addkb/share.mjs";
import { sha256 } from "../addkb/store.mjs";

const at = (p) => new URL(`../${p}`, import.meta.url);
for (const p of ["learn/learn.mjs", "learn/link.mjs", "anyfw.mjs"]) if (!existsSync(at(p))) { console.log(`SKIPPED: app/${p} is not in this copy`); process.exit(0); }
const learn = await import(at("learn/learn.mjs")), anyfw = await import(at("anyfw.mjs"));
anyfw.setReader(async (p) => new Uint8Array(readFileSync(at(String(p)))));
let n = 0, bad = 0;
const ok = (c, t) => { n++; if (!c) bad++; console.log(c ? "ok  " : "FAIL", t); };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
// Never "it must be back by now": a busy PC takes longer. K.away: it is restarting
const settled = async (K) => { for (const end = Date.now() + 20000; K.away; await nap(5)) if (Date.now() > end) throw new Error("the pretend keyboard never came back"); };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hx = (b) => Buffer.from(b).toString("hex");

// A program for BASE: vector table, then made-up code
// (140 KB: room for the full Soul for this chip, which is 138,740 bytes since 4.0 and was 131,952 in 3.3)
const BASE = 0x08005000, SIZE = +(process.env.STOCK || 140 * 1024);
// The full Soul for this chip: a stock firmware shorter than it gets the small one
const FULL = JSON.parse(readFileSync(at("firmware/any/at32f405.json"), "utf8")).size;
const stock = new Uint8Array(SIZE); { let s = 7; for (let i = 0; i < SIZE; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; stock[i] = i & 1 ? [0x46, 0x68, 0x60, 0x20, 0xb5, 0xbd, 0x47, 0xf8][(s >> 16) & 7] : (s >> 12) & 255; } }
{ const v = new DataView(stock.buffer); v.setUint32(0, 0x20018000, true); for (let i = 1; i < 60; i++) v.setUint32(4 * i, BASE + 0x101 + 2 * i, true); }

// The pretend keyboard. Out and in reports of 64 bytes.
//   normal:  55 aa 01            -> it restarts into the updater
//   updater: 01 <size4>          -> 81 00      erases
//            02 <place4> <n> <data 48> <sum> -> 82 00 <place4>
//            03 <crc32>          -> 83 00, then it starts what it was given
const crc32 = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
function keyboard({ sameId = false } = {}) {
  const K = { away: false, list: [], flash: stock.slice(), log: [], refused: "", dead: false, left: false, listeners: new Set() };
  const make = (vid, pid, page, on) => {
    const L = new Set();
    const rep = [{ reportId: 0, items: [] }];
    return { vendorId: vid, productId: pid, productName: "", opened: false, collections: [{ usagePage: page, usage: 1, inputReports: rep, outputReports: rep, featureReports: [] }],
      async open() { if (!K.list.includes(this)) throw new Error("gone"); this.opened = true; }, async close() { this.opened = false; },
      addEventListener(t, f) { L.add(f); }, removeEventListener(t, f) { L.delete(f); },
      say(b) { const p = new Uint8Array(64); p.set(b); setImmediate(() => L.forEach((f) => f({ reportId: 0, data: new DataView(p.buffer) }))); },
      async sendReport(r, d) { if (!K.list.includes(this) || !this.opened) throw new Error("gone"); K.log.push(d[0]); on(this, new Uint8Array(d)); } };
  };
  const swap = (to, ms = 25) => { K.list.length = 0; K.away = !!to; if (to) setTimeout(() => { K.list.length = 0; K.list.push(to()); K.away = false; }, ms); };
  const normal = () => make(0x1234, 0x5678, 0xff00, (d, b) => { if (b[0] === 0x55 && b[1] === 0xaa) swap(updater); });
  const soul = () => make(0x1209, 1, 0xffab, (d, b) => { if (b[0] === 0xd7) { K.left = true; swap(updater); } });
  let buf = null, size = 0;
  const no = (d, w) => { K.refused = w; d.say([0xee]); };
  const updater = () => make(0x1234, sameId ? 0x5678 : 0x0bad, 0xff01, (d, b) => {
    const v = new DataView(b.buffer, b.byteOffset);
    if (b[0] === 1) { size = v.getUint32(1, true); if (size > 200 * 1024) return no(d, "size"); buf = new Uint8Array(size).fill(0xff); K.flash = null; return d.say([0x81, 0]); }
    if (b[0] === 2) {
      const a = v.getUint32(1, true) - BASE, k = b[5];
      if (!buf || a < 0 || a + k > size) return no(d, "place");
      if ((b.subarray(0, 54).reduce((x, y) => x + y, 0) & 255) !== b[54]) return no(d, "sum");
      if (K.cutAt != null && a >= K.cutAt) { K.cutAt = null; K.list.length = 0; return; }
      buf.set(b.subarray(6, 6 + k), a); return d.say([0x82, 0, ...b.subarray(1, 5)]);
    }
    if (b[0] === 3) { if (!buf || v.getUint32(1, true) !== crc32(buf)) return no(d, "crc"); d.say([0x83, 0]); K.flash = buf; K.away = true; setTimeout(() => swap(K.dead ? null : same(buf, stock) ? normal : soul), 5); return; }
    no(d, "command");
  });
  K.plug = (w = "normal") => { K.list.length = 0; K.list.push({ normal, updater, soul }[w]()); };
  K.hid = { getDevices: async () => [...K.list] };
  K.plug();
  return K;
}

// The maker's program updates it, and every packet is written down
async function record(K, sameId = false) {
  const ev = [], cols = (p) => [{ usagePage: p, usage: 1, inputReports: [{ reportId: 0 }], outputReports: [{ reportId: 0 }], featureReports: [] }];
  let t = 1000, box = [];
  const add = (d, k, more) => { t += 0.001;   // no waiting between messages: this is a test
     ev.push({ t: Math.round(t * 1000) / 1000, d, k, ...more }); };
  const use = async (id) => { const d = K.list[0]; await d.open(); d.addEventListener("inputreport", (e) => { const b = new Uint8Array(e.data.buffer.slice(0)); add(id, "in", { r: 0, h: hx(b) }); box.push(b); }); return d; };
  const send = async (id, d, b, wait = true) => { const p = new Uint8Array(64); p.set(b); add(id, "out", { r: 0, h: hx(p) }); box = []; await d.sendReport(0, p); while (wait && !box.length) await new Promise((r) => setImmediate(r)); };
  const le = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
  const a = await use("a"); await send("a", a, [0x55, 0xaa, 1], false); add("a", "gone"); t += 900; await settled(K); add("b", "back");
  const b = await use("b"); await send("b", b, [1, ...le(SIZE)]);
  for (let o = 0; o < SIZE; o += 48) { const d = stock.subarray(o, Math.min(SIZE, o + 48)), m = new Uint8Array(55); m.set([2, ...le(BASE + o), d.length]); m.set(d, 6); m[54] = m.subarray(0, 54).reduce((x, y) => x + y, 0); await send("b", b, m); }
  await send("b", b, [3, ...le(crc32(stock))]); add("b", "gone");
  await settled(K);
  return { format: "soulhe-trace", v: 1, source: "webhid", site: "", when: "", files: [], events: ev,
    devices: [{ id: "a", vid: 0x1234, pid: 0x5678, name: "Mystery 65 HE", collections: cols(0xff00) }, { id: "b", vid: 0x1234, pid: sameId ? 0x5678 : 0x0bad, name: "", collections: cols(0xff01) }] };
}

for (const sameId of [false, true]) {
  const who = sameId ? "same USB ID in update mode" : "own USB ID in update mode";
  const K = keyboard({ sameId }), T = await record(K, sameId);
  ok(K.list[0]?.productId === 0x5678 && same(K.flash, stock), `${who}: the maker's program works on the pretend keyboard`);
  const r = await learn.learn(learn.readTrace(T));
  ok(r.ok && r.proof.explained === r.proof.packets && same(r.stock.bytes, stock), `${who}: learned from ${r.proof?.packets} messages ${r.why}`);
  if (!r.ok) continue;
  const eng = createEngine({ hid: K.hid, usb: undefined, wait: { look: 5, first: 200, restart: 5000, leave: 5000 } }), id = { vid: 0x1234, pid: 0x5678 }, template = r.template;
  const put = (bytes, from, more = {}) => eng.write({ template, bytes, ...id, from, ...more }).then(() => settled(K).then(() => ""), (e) => e);
  K.flash = null;   // so what comes back can only be what was written
  let e = await put(stock, "stock");
  ok(!e && same(K.flash, stock) && K.list[0].productId === 0x5678 && K.list[0].collections[0].usagePage === 0xff00, `${who}: the stock firmware goes on first and the keyboard is back ${e}`);
  const s = await eng.soulFor({ chip: "at32f405", stock: { bytes: r.stock.bytes, base: BASE }, template });
  // never longer than what was recorded: what lies behind it could not be put back
  if (SIZE < 60000) { K.log.length = 0; const at = K.flash, big = new Uint8Array(65536).fill(1); big.set(stock); e = await put(big, "stock"); ok(!s.ok && /does not fit/.test(s.why) && e.message && !K.log.length && K.flash === at, `${who}: Soul is longer than the stock firmware, so nothing is sent: ${s.why}`); continue; }
  ok(s.ok && s.bytes.length <= SIZE && s.bytes.length > 60000 && s.small === (SIZE < FULL), `${who}: Soul for this address, ${s.bytes?.length} bytes, stock ${SIZE} ${s.why || ""}`);
  if (!s.ok) continue;
  const held = await sha256(s.bytes);
  e = await put(s.bytes, "stock");
  ok(!e && K.list[0].vendorId === 0x1209 && (await sha256(K.flash.subarray(0, s.bytes.length))) === held && !K.refused, `${who}: Soul is on, byte for byte ${e} ${K.refused}`);
  e = await put(stock, "soul");
  ok(!e && K.left && same(K.flash, stock) && K.list[0].productId === 0x5678, `${who}: Soul hands over, the stock firmware is back ${e}`);
  // the cable comes out half way, then goes in again: it waits in its updater
  K.cutAt = 48 * 1000; e = await put(s.bytes, "stock");
  ok(e.written === true, `${who}: cable out half way is told as "something was written" (${e.message})`);
  K.plug("updater"); e = await put(s.bytes, "updater");
  ok(!e && K.list[0]?.vendorId === 0x1209, `${who}: finished from the update mode ${e}`);
  // another model waits in the same maker's updater: only its name tells
  if (!sameId) {
    const t = structuredClone(template); t.enter.to.name = "Mystery update"; K.plug("updater"); K.list[0].productName = "Other update"; K.log.length = 0;
    e = await put(stock, "updater", { template: t }); ok(/another one with the same USB number/.test(e.message) && !K.log.length, `${who}: another model waiting there gets nothing (${e.message})`);
    K.list[0].productName = "Mystery update"; e = await put(stock, "updater", { template: t }); ok(!e, `${who}: its own does ${e}`);
  }
  // nothing goes to another keyboard, and nothing too long is started
  K.plug(); K.log.length = 0; const before = K.flash;
  e = await eng.write({ template, bytes: stock, vid: 0x1234, pid: 0x9999 }).then(() => "", (x) => x); ok(/another keyboard/.test(e.message) && !K.log.length, `${who}: not for another keyboard`);
  e = await put(new Uint8Array(learn.room(template).recorded + 4096), "stock"); ok(e.message && !K.log.length && K.flash === before, `${who}: too long a file is refused before a byte is sent`);
  K.list.length = 0; e = await put(stock, "stock"); ok(/not plugged in/.test(e.message) && !e.written, `${who}: not plugged in, said plainly`);
  // the same knowledge through a shared file
  const text = exportLearned({ ...id, name: "Mystery 65 HE", chip: "at32f405", template, stock: { bytes: stock, sha256: await sha256(stock), size: SIZE, base: BASE }, wiring: null });
  const back = readLearned(text, id);
  ok(back.ok && learn.canCarry(back.data.template, stock).ok, `${who}: shared file, ${text.length} bytes ${back.why || ""}`);
  if (back.ok) { K.plug(); K.flash = null; e = await eng.write({ template: back.data.template, bytes: stock, ...id, from: "stock", other: true }).then(() => settled(K).then(() => ""), (x) => x); ok(!e && same(K.flash, stock), `${who}: and it works from the shared file ${e}`); }
}
// The same with a stock firmware only the small Soul fits, and with one it doesn't
if (!process.env.STOCK) for (const n of ["70000", "49000"]) { const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, STOCK: n }, encoding: "utf8" }); ok(r.status === 0, `a stock firmware of ${n} bytes: ${r.stdout.trim().split("\n").filter((l) => /FAIL|passed/.test(l)).join("; ")} ${/^\w*Error.*/m.exec(r.stderr)?.[0] || ""}`); }
console.log(bad ? `${bad} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
