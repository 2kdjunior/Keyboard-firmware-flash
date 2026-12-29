// Which keyboard is in recovery mode, and is its stock copy still there?
// The recovery-mode card (at32ui.mjs, instantui.mjs) with pretend Artery chips
// and its buttons pressed: copies that are the last ones, putting a copy back
// on another keyboard, finishing an update or a load on another keyboard, and
// the same things on the right keyboard. usage: node recovery_target_check.mjs
import fs from "node:fs";
import { fakeDfuDevice } from "../fake_dfu.mjs";
import { FIRMWARE_AT32 } from "../devices.mjs";
import { FIRMWARE_INSTANT } from "../instant.mjs";

let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? "ok  " : "FAIL", m); };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const read = async (f) => new Uint8Array(fs.readFileSync(new URL("../" + f, import.meta.url)));

// The page, as much of it as the card needs
class El {
  constructor() { Object.assign(this, { kids: [], q: {}, on: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} } }); }
  set innerHTML(v) { this.html = v; this.kids = []; this.q = {}; } get innerHTML() { return this.html; }
  querySelector(s) { if (s === "button") return this.buttons()[0]; const e = (this.q[s] ||= new El()); return e.gone ? null : e; }
  appendChild(e) { this.kids.push(e); } before(e) { this.kids.push(e); } remove() { this.gone = true; }
  addEventListener(t, f) { this.on[t] = f; }
  buttons() { return [...(this.textContent && this.on.click ? [this] : []), ...[...this.kids, ...Object.values(this.q)].flatMap((k) => k.buttons())]; }
}
const store = new Map(), room = { left: Infinity };
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k),
  setItem: (k, v) => { if (v.length > room.left) throw new Error("quota"); store.set(k, v); },
};
globalThis.document = { createElement: () => new El(), querySelectorAll: () => [] };
let plugged = [], asks = [], say = true;
globalThis.confirm = (t) => { asks.push(t); return typeof say === "function" ? say(t) : say; };
Object.defineProperty(globalThis, "navigator", { value: { usb: { getDevices: async () => plugged, addEventListener() {} } }, configurable: true });
const slow = globalThis.setTimeout; globalThis.setTimeout = (f) => slow(f, 0);   // the pretend chip needs no rest

const { createAt32UI } = await import("../at32ui.mjs");
const { createInstantUI } = await import("../instantui.mjs");

// The program, started: disk: what saving to Documents does
function program({ disk = true, connect = async () => {} } = {}) {
  const box = new El(), said = [];
  let at32 = null;
  const ctx = {
    $: (id) => (id === "at32rec" ? box : new El()), status: (t) => said.push(t), flashShow() {}, setBusy() {}, sleepMs: async () => {}, connectSoul: () => connect(),
    keyboard: () => ctx.kb || null, link: () => null, waitSoul: async () => null, savedCopy: () => at32.savedCopy(), rescan: () => at32.render(),
    desktop: { readBundled: read, saveFirmware: async () => { if (!disk) throw new Error("no access"); return "C:\\x"; } },
  };
  ctx.instant = createInstantUI(ctx);
  at32 = createAt32UI(ctx);
  return {
    ctx, at32, said, get last() { return said[said.length - 1] || ""; },
    async press(text, dev) {
      if (dev) plugged = [dev, ...plugged.filter((d) => d !== dev)];
      await at32.render();
      const b = box.buttons().find((x) => x.textContent.startsWith(text));
      if (!b) throw new Error(`no button "${text}" (${box.buttons().map((x) => x.textContent).join(" | ")})`);
      asks = [];
      await b.on.click();
    },
  };
}
// A RongYuan keyboard's chip. unit: its own calibration, at 0x32000
const stock = (unit, model = 1) => {
  const c = new Uint8Array(256 * 1024); let x = 1000 + model;
  for (let i = 0; i < 0x30000; i++) { x = (x * 1103515245 + 12345) >>> 0; c[i] = x >>> 24; }
  c.fill(0xff, 0x30000); for (let i = 0x32000; i < 0x32800; i++) c[i] = (i * 5 + unit * 37) & 255;
  c.set([0x00, 0x80, 0x01, 0x20, 0x01, 0x01, 0x00, 0x08]); c.set(new TextEncoder().encode("AT32F405 8KMKB"), 0x5000);
  return c;
};
const chip = (flash) => fakeDfuDevice({ flash });
const wrote = (d) => d.log.some((l) => /^(erase|write)/.test(l[0]));
const soul = await read(FIRMWARE_AT32.file), PROGRAM = 86 * 1024;
// Soul on it, its keys set up. was: what the keyboard held before
const souled = (was, setup = 7) => { const c = was.slice(); c.fill(0xff, 0, 128 * 1024); c.set(soul); c.set(new TextEncoder().encode("SOULAT32"), PROGRAM); for (let i = 8; i < 900; i++) c[PROGRAM + i] = (i * setup) & 255; return c; };
const fresh = () => { store.clear(); room.left = Infinity; plugged = []; asks = []; say = true; };

// 1. The last stock copy
{
  fresh();
  const A = stock(1), p = program({ disk: false });
  await p.press("1. Save the whole chip", chip(A));
  plugged = [];
  await p.press("1. Save the whole chip", chip(souled(A))).catch(() => {});
  let q = program({ disk: false });
  ok(same(q.at32.savedCopy().bytes, A), "stock saved, then the same chip with Soul on it: the stock copy is still the one kept");
  plugged = [];
  const half = stock(1); half.fill(0xff, 0, 0x20000); half.set(soul.subarray(0, 0x3400));
  q = program({ disk: false });
  await q.press("1. Save the whole chip", chip(half));
  ok(same(program().at32.savedCopy().bytes, A), "saving a half-written chip does not replace it either");
  plugged = [];
  const B = stock(2);
  q = program({ disk: false });
  await q.press("1. Save the whole chip", chip(B));
  plugged = [];
  const dev = chip(souled(A));
  q = program({ disk: false });
  await q.press("Put the saved copy back", dev);
  ok(same(dev.mem, A), "a second keyboard's stock saved after it, no Documents folder: the first gets its own copy back");
  plugged = [];
  room.left = 10;
  q = program({ disk: false });
  await q.press("1. Save the whole chip", chip(stock(3)));
  ok(/could not be kept/.test(q.last) && !q.at32.session, "no room and no file: said, nothing to install from");
  room.left = Infinity;
  const back = chip(souled(A)); plugged = [];
  await program().press("Put the saved copy back", back);
  ok(same(back.mem, A), "and the copies kept before are still there");
}

// 2. Put back
{
  // a second Soul keyboard was connected during the install, and is the one the program sees first
  fresh();
  const C = stock(4), c = chip(C), t = program({ disk: false });
  await t.press("1. Save the whole chip", c);
  t.ctx.keyboard = () => ({ id: "other", name: "Other Board" });
  await t.press("2. Install Soul AT32", c);
  t.at32.claimCopy("other", "Other Board"); ok(!t.at32.session.kb, "the copy is not given to a Soul keyboard that was there before the install");
  t.at32.claimCopy("C", "Board C"); ok(t.at32.session.kb === "C", "but to the one that came up after it");
  fresh();
  const A = stock(1), a = chip(A), p = program({ disk: false });
  await p.press("1. Save the whole chip", a);
  await p.press("2. Install Soul AT32", a);
  p.at32.claimCopy("A", "Board A");
  a.mem.set(souled(A).subarray(PROGRAM, PROGRAM + 900), PROGRAM);
  await p.press("Put the saved copy back", a);
  ok(same(a.mem, A) && asks.length === 1, "same keyboard, one session: back to stock, one question as before");

  const other = chip(stock(5, 9)); plugged = []; say = true;
  const was = other.mem.slice();
  let q = program();
  await q.press("Put the saved copy back", other);
  ok(!wrote(other) && same(other.mem, was) && /another firmware/.test(q.last) && /Save the whole chip first/.test(q.last), "another keyboard with its own firmware: nothing written, says what to do: " + q.last);
  q = program(); plugged = [];
  p.at32.claimCopy("A", "Board A");
  const twin = chip(stock(2)); say = (t) => !/Is it\?$/.test(t);
  await p.press("Put the saved copy back", twin);
  ok(!wrote(twin) && /another keyboard of the same model/.test(asks[0] || ""), "another one of the same model, in the session that saved the copy: asks, and No writes nothing");
  plugged = []; asks = []; say = true;
  const cut = chip((() => { const c = souled(A); c.fill(0xff, 0, 0x33000); c.set(A.subarray(0, 0x7400)); return c; })());
  q = program();
  await q.press("Put the saved copy back", cut);
  ok(same(cut.mem, A), "a put back that stopped half way is finished, also after a restart of the program");
  plugged = [];
  const wiped = chip(new Uint8Array(256 * 1024).fill(0xff));
  await program().press("Put the saved copy back", wiped);
  ok(same(wiped.mem, A) && /Is it\?$/.test(asks[0]), "an erased chip can't say who it is: asks, then puts it back");
  plugged = [];
  const w1 = chip(new Uint8Array(256 * 1024).fill(0xff)), w2 = chip(new Uint8Array(256 * 1024).fill(0xff)); plugged = [w1, w2];
  q = program();
  await q.press("Put the saved copy back", w1);
  ok(!wrote(w1) && !wrote(w2) && /Unplug the other one/.test(q.last), "two chips that can't say who they are: unplug one first");
  // a chip with something else on it, that really is the one
  plugged = [];
  const odd = chip(stock(5, 9));
  q = program({ disk: false });
  await q.press("1. Save the whole chip", odd);
  await q.press("Put the saved copy back", odd);
  ok(same(odd.mem, A) && /looks like another keyboard/.test(asks[0]), "after saving what is on it, the owner can still say it is the one");
  // the same with a file picked by hand
  const make = document.createElement;
  document.createElement = (t) => { const e = make(t); if (t === "input") e.click = () => e.onchange(); if (t === "input") e.files = [{ name: "A.bin", arrayBuffer: async () => A.slice().buffer }]; return e; };
  plugged = [];
  const hand = chip(stock(6, 8));
  q = program();
  await q.press("Put another copy back", hand);
  ok(!wrote(hand) && /Save the whole chip first/.test(q.last), "a picked file, a chip with another firmware nobody saved: nothing written");
  await q.press("1. Save the whole chip", hand);
  await q.press("Put another copy back", hand);
  ok(same(hand.mem, A) && /looks like another keyboard/.test(asks[0]), "once it is saved: asks, then the picked file goes on");
  document.createElement = make;
}

// 3. A Soul update that stopped half way
{
  const A = souled(stock(1)), oldA = A.slice(); oldA[0x4321] ^= 0x55; oldA[0x8010] ^= 0x55;
  // running Soul: answers reads of its flash, restarts in recovery mode
  const running = (dev, comes = dev) => ({ cmd: async (c, ...a) => {
    if (c === 2) { plugged = [].concat(comes); return null; }
    const at = (a[0] | (a[1] << 8) | (a[2] << 16)) >>> 0, r = new Uint8Array(64); r[0] = c; r.set(dev.mem.subarray(at, at + a[4]), 1); return r;
  } });
  const cutAt = (dev, n) => { const out = dev.controlTransferOut.bind(dev); let left = n; dev.controlTransferOut = async (s, d) => { if (s.request === 1 && s.value >= 2 && left-- === 0) { plugged = []; throw new Error("The device was disconnected."); } return out(s, d); }; dev.heal = () => { dev.controlTransferOut = out; }; };
  const start = async (cut, comes) => {
    fresh();
    const dev = chip(oldA), p = program(); p.ctx.kb = { id: "A", name: "Board A" };
    if (cut !== undefined) cutAt(dev, cut);
    // (Board A's keys are set up, so it gets the everyday file. Asked for by
    // name: this pretend keyboard answers no INFO, and without one the
    // program takes the keys for not set up and puts the setup file on, now
    // that Soul AT32 comes as two files. Which file when: install_swap_check.)
    const err = await p.at32.update(running(dev, comes || dev), { part: "everyday" }).then(() => "", (e) => e.message);
    dev.heal?.();
    return { dev, p, err };
  };
  let r = await start();
  ok(!r.err && same(r.dev.mem, A) && !asks.length && !store.has("soulhe-at32-updating"), "an update on one keyboard: straight on, no question" + r.err);
  for (const cut of [0, 1, 40]) {
    r = await start(cut);
    ok(r.err && store.has("soulhe-at32-updating"), `cable out after ${cut} KB`);
    await program().press("Finish the update", r.dev);
    ok(same(r.dev.mem, A) && !asks.length && !store.has("soulhe-at32-updating"), "finished after a restart of the program: its keys and settings stay, no question");
  }
  r = await start(40);
  const B = chip(stock(2)); plugged = [];
  let q = program();
  await q.press("Finish the update", B);
  ok(!wrote(B) && /not Board A/.test(q.last), "another keyboard with stock firmware: nothing written: " + q.last);
  ok(store.has("soulhe-at32-updating"), "Board A can still be finished");
  plugged = [];
  const C = stock(3); C.fill(0xff, 0, 0x9000); const c = chip(C); say = false;
  await program().press("Finish the update", c);
  ok(!wrote(c) && /Is this Board A\?/.test(asks[0] || ""), "a half-written chip that is not known: asks, No writes nothing");
  plugged = [];
  const D = r.dev; D.mem[PROGRAM + 100] ^= 1; say = true;
  await program().press("Finish the update", D);
  ok(/Is this Board A\?/.test(asks[0] || "") && same(D.mem.subarray(0, soul.length), soul), "and Yes finishes it: never a dead end");
  const wrong = chip(stock(4));
  r = await start(undefined, wrong);
  ok(!wrote(wrong) && /not Board A/.test(r.err), "another keyboard shows up instead during an update: nothing written");
  // a note from 3.1.1 says less
  fresh(); store.set("soulhe-at32-updating", JSON.stringify({ id: "A", name: "Board A", setUp: true }));
  const E = A.slice(); E.fill(0xff, 0x5400, PROGRAM); const e = chip(E);
  await program().press("Finish the update", e);
  ok(same(e.mem, A) && asks.length === 1, "an update an older Soul HE left half done: asks once, as that version did");
}

// 4. Soul Instant 68: a wipe that is owed belongs to one board
{
  const file = await read(FIRMWARE_INSTANT.file), END = Math.ceil(file.length / 2048) * 2048;
  const settle = async (p) => { for (let i = 0; i < 20000 && !/written and checked|Nothing was written|stopped half way|does not hold/.test(p.last); i++) await new Promise((r) => slow(r, 1)); };
  const instant = () => { const c = new Uint8Array(256 * 1024).fill(0xff); c.set(file); for (let i = 0x33800; i < c.length; i++) c[i] = (i * 11) & 255; return c; };
  const run = async (dev, { note, copy, answer = true, button = "Finish loading" }) => {
    fresh(); say = answer;
    if (copy) { plugged = [chip(copy)]; await program().press("1. Save the whole chip"); }
    if (note) store.set("soulhe-instant-loading", JSON.stringify(note));
    plugged = [dev]; const p = program();
    await p.press(button); await settle(p);
    return p;
  };
  const kept = (d, was) => same(d.mem.subarray(END), was.subarray(END)) && same(d.mem.subarray(0, file.length), file);
  const A = stock(1), owed = { update: false, wipe: true };
  const halfA = A.slice(); halfA.fill(0xff, 0, 0x12000); halfA.set(file.subarray(0, 2048));   // cut while it was erased
  let d = chip(instant());
  await run(d, { note: owed, copy: A });
  ok(kept(d, instant()), "a wipe owed on board A, then a whole Soul Instant 68: its settings stay");
  const cutB = instant(); cutB.fill(0xff, 2048, 0x20000); d = chip(cutB);
  await run(d, { note: owed, copy: A, answer: (t) => !/Did this keyboard hold/.test(t) });
  ok(kept(d, instant()) && asks.length === 1, "the same with its own update cut short: asks, and Cancel leaves its settings");
  d = chip(cutB);
  await run(d, { note: { update: true, wipe: false }, copy: A });
  ok(kept(d, instant()) && !asks.length, "its own update cut short: finished, settings stay, no question");
  d = chip(cutB);
  await run(d, { note: { update: true, wipe: false }, copy: instant() });
  ok(kept(d, instant()) && !asks.length, "also when its own chip was saved before");
  d = chip(halfA);
  await run(d, { note: owed, copy: A });
  ok(d.mem.subarray(file.length).every((v) => v === 0xff) && !asks.length, "board A itself: the wipe is finished, no question");
  const halfStub = A.slice(); halfStub.fill(0xff, 0, 2048); halfStub.set(file.subarray(0, 1024)); d = chip(halfStub);
  await run(d, { note: owed, copy: A });
  ok(d.mem.subarray(file.length).every((v) => v === 0xff), "board A cut in its first 2 KB: finished too");
  d = chip(halfA);
  await run(d, { note: owed, copy: null });
  ok(d.mem.subarray(file.length).every((v) => v === 0xff) && asks.length === 1, "board A and its copy is gone: one question, then finished");
  // the one-press update of a running keyboard
  const upd = async (comes) => {
    fresh(); store.set("soulhe-instant-loading", JSON.stringify(owed));
    const p = program();
    return p.ctx.instant.update({ cmd: async () => { plugged = comes; return null; } }).then(() => p.last, (e) => e.message);
  };
  d = chip(instant());
  await upd([d]);
  ok(kept(d, instant()), "an update of a running board while board A's wipe is owed: settings stay");
  d = chip(instant()); const two = chip(new Uint8Array(256 * 1024).fill(0xff));
  const m = await upd([two, d]);
  ok(!wrote(d) && !wrote(two) && /Two keyboards/.test(m), "two loaders show up during an update: nothing written");
}
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
