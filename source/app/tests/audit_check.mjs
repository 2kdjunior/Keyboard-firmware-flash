// Trying to break every way Soul HE writes to a keyboard, as the owner of one
// expensive keyboard would meet it: the wrong keyboard, the cable, a full PC,
// a file from a stranger. Pretend keyboards only.
//   node source/app/tests/audit_check.mjs
import { readFileSync } from "node:fs";
import { BASE, SIZE, keyboard, record, same, stock } from "./audit_kb.mjs";
import { createEngine } from "../addkb/engine.mjs";
import * as learn from "../learn/learn.mjs";
import * as anyfw from "../anyfw.mjs";
anyfw.setReader(async (p) => new Uint8Array(readFileSync(new URL(`../${p}`, import.meta.url))));
let n = 0, bad = 0;
const ok = (c, t) => { n++; if (!c) bad++; console.log(c ? "ok  " : "FAIL", t); };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const caught = (p) => Promise.resolve().then(p).then(() => null, (e) => e);
const clone = (x) => JSON.parse(JSON.stringify(x));

const K = keyboard(), T = await record(K), got = await learn.learn(learn.readTrace(T));
ok(got.ok, `learned (${got.why || "fine"})`);
const template = got.template, id = { vid: 0x1234, pid: 0x5678 };
const engine = (k) => createEngine({ hid: k.hid, usb: undefined, wait: { look: 5, first: 200, restart: 400, leave: 600 } });
const put = (k, bytes, from, more = {}) => caught(async () => { await engine(k).write({ template, bytes, ...id, from, ...more }); await nap(60); });

// 1. Two keyboards
{
  const A = keyboard(), B = keyboard(); A.list.push(B.list[0]);
  let e = await put(A, stock, "stock");
  ok(/[Tt]wo/.test(e?.message) && !e.written && !A.log.length && !B.log.length, `two of the same keyboard: nothing is sent to either (${e?.message})`);
  const C = keyboard(), D = keyboard({ name: "Other 75" }); D.list[0].collections[0].usage = 2; C.list.push(D.list[0]);
  e = await put(C, stock, "stock");
  ok(/[Tt]wo/.test(e?.message) && !C.log.length && !D.log.length, `two models with one USB ID: nothing is sent to either (${e?.message})`);
  const E = keyboard({ name: "Other 75" });
  e = await put(E, stock, "stock");
  ok(/Other 75/.test(e?.message) && !E.log.length, `another model with the same USB ID: nothing is sent (${e?.message})`);
  // One keyboard as Windows shows it: one device for each of its parts
  const part = (name, ...cols) => ({ vendorId: 0x1234, productId: 0x5678, productName: name, opened: false, async open() { this.opened = true; }, async close() {}, addEventListener() {}, removeEventListener() {},
    collections: cols.map(([usagePage, usage, ...r]) => ({ usagePage, usage, inputReports: r.map((reportId) => ({ reportId })), outputReports: [], featureReports: [] })) });
  for (const [what, names] of [["the same name on every part", ["Mystery 65", "Mystery 65", "Mystery 65"]], ["a name for each part", ["Mystery 65 Keyboard", "Mystery 65 Mouse", "Mystery 65 Keyboard"]], ["no name on some", ["", "Mystery 65", ""]]]) {
    const W = keyboard();
    W.list.unshift(part(names[0], [1, 6, 0]), part(names[1], [1, 2, 1], [0x0c, 1, 2], [1, 0x80, 3])); W.list.push(part(names[2], [1, 6, 0]));
    e = await put(W, stock, "stock");
    ok(!e && same(W.flash, stock), `one keyboard with four parts, ${what}: never called two (${e?.message || "written"})`);
  }
  const F = keyboard(), G = keyboard(); F.plug("soul"); G.plug("soul"); F.list.push(G.list[0]);
  e = await put(F, stock, "soul");
  ok(/[Tt]wo/.test(e?.message) && !F.left && !G.left, `two Soul keyboards: neither is taken to its updater (${e?.message})`);
}
// 2. The cable comes out right after the erase, before the first piece of the file
{
  const A = keyboard(); A.cutErase = true;
  const e = await put(A, stock, "stock");
  ok(A.flash === null && e?.written === true, `cable out at the erase: told as "something was written" (${e?.message})`);
  A.plug("updater"); ok(!(await put(A, stock, "updater")) && same(A.flash, stock), "and it is finished from the update mode");
}
// 3. The maker's updater is never where Soul goes
{
  const s = stock.slice(), v = new DataView(s.buffer); for (let i = 1; i < 60; i++) v.setUint32(4 * i, 0x08000101 + 2 * i, true);
  const r = await anyfw.soulFor({ chip: "at32f405", appOrigin: 0x08000000, stock: { bytes: s, base: 0x08000000 }, selfErase: true });
  ok(!r.ok && /updater/.test(r.why), `a firmware from the chip's very start holds the maker's updater: refused (${r.why})`);
  const r2 = await anyfw.soulFor({ chip: "at32f405", appOrigin: 0x08000000, stock: { bytes: s, base: 0x08000000 }, selfErase: true, romUpdater: true });
  ok(r2.ok, `but fine when the chip's own recovery mode does the update (${r2.why})`);
}
// 4. A file from a stranger
{
  const vet = learn.vet || (() => ({ ok: true })), is = (t, what) => { const r = vet(t); ok(!r.ok && r.why, `crafted file: ${what} (${r.why})`); };
  ok(vet(template).ok, `a real one passes (${vet(template).why || ""})`);
  const pass = (t) => t.sections.find((s) => s.kind === "pass");
  let t = clone(template); pass(t).pat[0].n = 0; is(t, "a piece of no size would never end");
  t = clone(template); pass(t).pat[0].n = -48; is(t, "a piece that goes backwards");
  t = clone(template); pass(t).pat[0].s = 9; is(t, "a step that is not there");
  t = clone(template); t.sections.unshift({ kind: "loop", count: 1e9, items: [t.sections[0].s] }); is(t, "a loop that never ends (and wears the chip out)");
  t = clone(template); t.sections[0].s.gap = 1e9; is(t, "a wait of days in the middle");
  t = clone(template); t.sections[0].s.retry = { max: 1e9, nak: [], silence: true }; is(t, "sent again for ever");
  t = clone(template); for (const f of pass(t).steps[0].tp.fields) for (const a of f.alts) a.a -= BASE - 0x08000000; is(t, "the file put over the maker's updater");
t = clone(template); t.sections.unshift({ kind: "loop", count: 8, items: [{ k: "o", ch: { k: "out", r: 0 }, gap: 0, tp: { L: 64, p: 64, S: 0, R: 0, mode: "A", base: "09" + "00".repeat(63), sums: [], dsums: [], echo: [], fields: [{ at: 1, w: 4, be: false, alts: [{ v: "k", m: 2048, a: 0x08000000 }] }] } }] }); is(t, "pages of the maker's updater, erased one by one");
  t = clone(template); t.image.size = 1e9; is(t, "a size no keyboard has");
}
// 5. The checks every box shares (app/safewrite.mjs)
{
  const { kept, onlyOne, oneKeyboard, sameChip } = await import("../safewrite.mjs");
  const copy = Uint8Array.from({ length: 262144 }, (_, i) => (i * 31 + (i >> 9)) & 255), soul = new Uint8Array(262144).fill(0xff); soul.fill(0x5a, 0, 90000);
  const half = copy.slice(); half.set(soul.subarray(0, 40960)); half.fill(0xff, 40960, 61440);
  const other = copy.slice(); other[200001] ^= 1;
  ok(sameChip(copy.slice(), copy, soul) && sameChip(half, copy, soul) && sameChip(soul.slice(), copy, soul), "the saved chip, also one where the install was cut off");
  ok(!sameChip(other, copy, soul) && !sameChip(copy.subarray(0, 131072), copy, soul) && !sameChip(null, copy, soul), "another chip of the same model (its own calibration) is not");
  const no = async (o) => !!(await caught(() => kept(o)));
  ok(await no({ desktop: true }) && !(await no({ desktop: true, where: "a" })) && !(await no({ desktop: true, inProgram: true })), "a copy that is nowhere does not count as saved");
  ok(await no({ where: "a", ask: () => false }) && !(await no({ where: "a", ask: () => true })), "a browser's download counts once the owner has seen it");
  const part = (u) => ({ collections: [{ usagePage: 0xff00, usage: u }] });
  ok(await caught(() => onlyOne([1, 2], "x")) && onlyOne([], "x") === null && await caught(() => oneKeyboard([part(1), part(1)], "x")) && oneKeyboard([part(1), part(2)], "x"), "two keyboards are not two parts of one");
  const kb = (pid, ...c) => ({ vendorId: 0x373b, productId: pid, collections: c.map(([usagePage, usage]) => ({ usagePage, usage })) });
  ok(!(await caught(() => onlyOne([kb(1, [0xff60, 0x61]), kb(1, [0xff60, 0x62], [0xff60, 0x63])], "x"))), "one keyboard whose maker's channel is split over two devices is one");
  ok(await caught(() => onlyOne([kb(1, [0xff60, 0x61]), kb(1, [0xff60, 0x61], [1, 6])], "x")) && await caught(() => onlyOne([kb(1, [0xff, 1]), kb(2, [0xff, 2])], "x")), "the same channel twice, or two USB numbers, are two");
  // The keyboard coming back after a write, on a PC that hands back the very same device
  const { newcomer } = await import("../safewrite.mjs");
  const L = new Set(); Object.defineProperty(globalThis, "navigator", { value: { hid: { addEventListener: (t, f) => t === "disconnect" && L.add(f) } }, configurable: true });
  const a = {}, b = {}, c = {}, fresh = newcomer([a, b]), find = (l) => l.find(fresh) || null;
  ok(find([a, b]) === null, "what was plugged in all along is not the one coming back");
  ok(find([a, b, c]) === c && find([a]) === null && find([a, b]) === b, "a new device is, and so is the same one after it was gone");
  L.forEach((f) => f({ device: a })); ok(find([a]) === a, "also when it was gone and back between two looks");
}
console.log(bad ? `${bad} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(bad ? 1 : 0);
