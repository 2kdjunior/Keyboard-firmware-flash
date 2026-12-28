// A storm over the settings code: random settings on every profile of the
// pretend keyboard, then restore, put back, share code, copy a profile, game
// setup, On every profile, their Undo and Switch by game, with one thing going
// wrong at every single packet: refused, no answer (done or not), unplugged,
// or another profile picked on the page. Whatever happens:
//   - what the page says is saved is what the keyboard has
//   - after a stop, Undo and the copy kept by itself each bring back the old state
//   - no other profile changes, not for a moment
//   - a macro key never plays anything but its old or its new steps
// Also: backup, restore, backup is the same file, and files and codes of
// 2.28, 3.0 and 3.1.1 still go on whole (fixtures/shares_old.json.gz, made
// with those versions' own share.mjs).
//   node app/tests/settings_storm_check.mjs [seed] [rounds] [full]   (full: every way at every packet)
// (fixture: MAKE_OLD=dir, with each version's source/app in dir/v2.28.0 and so on)
import fs from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { Keyboard, CMD, AK, DKS, dksBits, SOCD, toMm, toUnits, encodeTapHold, encodeToggle } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { BOARD } from "../board.js";

// The pretend keyboard's 2 ms per packet and the watcher's 100 and 3000 ms: no waiting here
const wait = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => (ms === 2 || ms === 100 || ms === 3000 ? (queueMicrotask(f), 0) : wait(f, ms, ...a));
// Just enough of a page: an element per id, whose last listener is the one there
const store = new Map();
globalThis.localStorage = { get length() { return store.size; }, key: (i) => [...store.keys()][i], getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
const makeEl = () => ({ innerHTML: "", textContent: "", value: "", checked: false, style: {}, dataset: {}, on: {}, firstChild: {},
  classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, addEventListener(t, f) { this.on[t] = f; }, append() {}, appendChild() {}, before() {}, remove() {}, contains: () => false,
  querySelector: () => makeEl(), querySelectorAll: () => [], focus() {} });
globalThis.window = globalThis;
globalThis.document = { getElementById: () => null, createElement: makeEl, head: makeEl(), body: makeEl(), activeElement: null, querySelectorAll: () => [] };
let asked = false, answer = true;   // "a copy could not be saved, go on?"
globalThis.confirm = () => { asked = true; return answer; };
const quiet = console.debug; console.debug = () => {};

const S = await import("../share.mjs");
const { createAutoBackup, isWrite } = await import("../autobackup.mjs");
const { createUndo } = await import("../undo.mjs");
const { createPresets } = await import("../presets.mjs");
const { createEveryProfile, STORE: EVERY } = await import("../everyprofile.mjs");
const { createWatcher, watchKey } = await import("../watcher.mjs");
const { createWinLock } = await import("../winlock.mjs");
const { gameById } = await import("../games.mjs");

const seed = Number(process.argv[2] || 20261227), rounds = Number(process.argv[3] || 1), full = process.argv[4] === "full";
let checks = 0, fails = 0;
const seen = new Map();
const ok = (c, m, more = "") => { checks++; if (!c) { fails++; const n = (seen.get(m) || 0) + 1; seen.set(m, n); if (n <= 3) console.log("FAIL", m, more); } };
const say = (m) => console.log("ok  ", m);
let x = seed >>> 0;
const rnd = (n) => { x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return ((x ^ (x >>> 13)) >>> 0) % n; };
const some = (p) => rnd(100) < p, pick = (a) => a[rnd(a.length)];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const N = BOARD.numKeys, P = BOARD.numProfiles, L = BOARD.numLayers, ID = "chip-1";
const CODES = BOARD.keycodes.map(([, v]) => v).filter((v) => v > 3 && v < 0xd0);
const FP = [dksBits(DKS.PRESS, 0, 0, DKS.RELEASE), dksBits(0, DKS.PRESS, DKS.RELEASE, DKS.RELEASE)];

// Random settings, everything a backup holds, straight into the pretend keyboard
function scramble(st) {
  st.profile = rnd(P);
  st.pairs = some(50) ? [[31, 33], [17, 32], [255, 255], [255, 255]] : [[17, 32], [31, 33], some(50) ? [16, 18] : [255, 255], [255, 255]];
  for (let p = 0; p < P; p++) {
    st.act[p] = st.act[p].map(() => [4 + rnd(247), rnd(40), rnd(40), rnd(2)]);
    st.soul[p] = st.soul[p].map(() => [rnd(8), rnd(90), rnd(90), 3 + rnd(60), 4 + rnd(60), rnd(60)]);
    st.keymap[p] = st.keymap[p].map((l, i) => l.map((c) => (some(12) ? pick(CODES) : i && some(5) ? 1 : c)));
    st.tick[p] = rnd(60); st.qstop[p] = { mask: rnd(4), ms: 1 + rnd(150) };
    st.gpButtons[p] = st.gpButtons[p].map(() => (some(15) ? rnd(26) : 0));
    const c = [0, 0, 0, 0].map(() => rnd(256)).sort((a, b) => a - b);
    st.gpOptions[p] = [c[0], rnd(256), c[1], rnd(256), c[2], rnd(256), c[3], rnd(256), rnd(16)];
    st.learn[p] = (((rnd(9) - 4) & 15) << 4) | rnd(2);
    // each key in one advanced key at most
    const keys = [...Array(N).keys()].sort(() => rnd(3) - 1), slots = [...Array(32).keys()].sort(() => rnd(3) - 1), nodes = [...Array(128).keys()].sort(() => rnd(3) - 1);
    st.multi[p] = keys.splice(0, rnd(4)).map((key) => ({ key, count: 2 + rnd(7), gap: 5 + rnd(46) }));
    st.ak[p] = st.ak[p].map(() => new Uint8Array(12));
    st.macros[p] = Uint8Array.from({ length: 512 }, (_, i) => (i % 4 === 3 ? 255 : 0));
    const steps = () => { const own = nodes.splice(0, 1 + rnd(4)); own.forEach((n, i) => st.macros[p].set([pick(CODES), 1 + rnd(3) | (rnd(32) << 3), rnd(256), own[i + 1] ?? 255], n * 4)); return own[0]; };
    for (let n = 4 + rnd(9); n > 0; n--) {
      const a = new Uint8Array(12), k = keys.pop(), kind = rnd(6), layer = some(75) ? 0 : 1 + rnd(L - 1);
      if (kind === 0) a.set([0, k, AK.NULL_BIND, keys.pop(), rnd(5), 0]);
      else if (kind === 1) a.set([0, k, AK.DKS, pick(CODES), pick(CODES), 0, 0, ...FP, 0, 0, 1 + rnd(255)]);
      else if (kind === 2) a.set(encodeTapHold({ layer, key: k, tap: pick(CODES), hold: pick(CODES), termMs: rnd(900), holdOnOther: some(50) }));
      else if (kind === 3) a.set(encodeToggle({ layer, key: k, keycode: pick(CODES), termMs: rnd(900) }));
      else if (kind === 4) a.set([layer, k, AK.MACRO, steps()]);
      else a.set([layer, k, AK.TAP_DANCE, steps(), some(50) ? steps() : 255, steps(), 255, rnd(256), rnd(3)]);
      st.ak[p][slots.pop()] = a;
    }
  }
  st.lowest = rnd(16); st.nguard = rnd(16); st.echoOff = rnd(16); st.floorOn = rnd(16); st.floorUnits = 1 + rnd(128);
  st.rgb = [1 + rnd(12), rnd(256), rnd(256), rnd(256), rnd(256), rnd(256)];
  st.keyColors = st.keyColors.map(() => [rnd(256), rnd(256), rnd(256)]);
  st.capsHsv = st.capsHsv.map(() => rnd(256)); st.layerHsv = st.layerHsv.map((c) => c.map(() => rnd(256))); st.rgbIdle = rnd(120);
  st.options = (rnd(65536) & ~0x3005) | 4;   // no controller (that restarts the keyboard); 8000 Hz
}
// Everything on it, by profile and shared. The active profile is not a setting
const profileOf = (st, p) => JSON.stringify([st.act[p], st.soul[p], st.keymap[p], st.ak[p].map((a) => [...a]), [...st.macros[p]], st.tick[p], st.gpButtons[p], st.gpOptions[p], st.qstop[p], st.multi[p], st.learn[p],
  [st.lowest, st.nguard, st.echoOff, st.floorOn].map((b) => (b >> p) & 1)]);
// (steps no key uses and an empty slot's leftovers do nothing, but a backup keeps them too)
const sharedOf = (st) => JSON.stringify([st.pairs, st.rgb, st.keyColors, st.capsHsv, st.layerHsv, st.rgbIdle, st.options, st.floorUnits]);
const all = (st) => [...Array(P).keys()].map((p) => profileOf(st, p)).concat(sharedOf(st));
const PARTS = ["profile 1", "profile 2", "profile 3", "profile 4", "the shared part"];
const diff = (a, b) => PARTS.filter((_, i) => a[i] !== b[i]).map((w) => { const i = PARTS.indexOf(w), p = JSON.parse(a[i]), q = JSON.parse(b[i]); return `${w} [${p.map((v, j) => (same(v, q[j]) ? "" : j)).filter((v) => v !== "").join()}]`; }).join(", ");
// What each macro key plays, step by step: { "layer:key": steps }
function plays(st, p) {
  const out = {};
  for (const a of st.ak[p]) if (a[2] === AK.MACRO || a[2] === AK.TAP_DANCE) {
    const run = (h) => { const t = []; for (let n = h, i = 0; n < 128 && i < 129; i++) { const b = st.macros[p].slice(n * 4, n * 4 + 4); t.push([b[0], b[1], b[2]].join()); n = b[3]; } return t.join(" "); };
    out[`${a[0]}:${a[1]}`] = (a[2] === AK.MACRO ? [a[3]] : [...a.slice(3, 7)]).map(run).join("|");
  }
  return out;
}

// One keyboard and one page. wrong: { at, how } what goes wrong at which packet
function world(state) {
  const dev = fakeKeyboard({ serial: "50524554454E440000000001" });
  Object.assign(dev.st, structuredClone(state));
  const w = { writes: [], dev, st: dev.st, n: 0, wrong: null, gone: false, hit: false, watch: null, said: [], els: new Map(), files: new Map() };
  const tx = async (out) => {
    const i = w.n++, bad = w.wrong && i === w.wrong.at ? w.wrong.how : "";
    if (bad) w.hit = true;
    if (bad === "gone") { w.gone = true; w.ctx.kb = null; }
    if (w.gone) throw new Error("The keyboard did not answer");
    if (bad === "lost") throw new Error("The keyboard did not answer");
    if (bad === "refused") { const r = new Uint8Array(64); r[0] = 0xff; return r; }
    if (bad === "profile") { w.ctx.profile = (w.ctx.profile + 1) % P; w.share.refresh(); }
    const r = await dev(out);
    if (isWrite(out[0], out.subarray(1))) { w.writes.push(i); w.watch?.(out); }
    if (bad === "unheard") throw new Error("The keyboard did not answer");
    return r;
  };
  w.plug = () => { w.gone = false; w.wrong = null; w.ctx.kb = new Keyboard(tx, N); };
  const $ = (id) => { if (!w.els.has(id)) w.els.set(id, makeEl()); return w.els.get(id); };
  w.click = async (id, t = "click", e = {}) => { const f = $(id).on[t]; if (!f) throw new Error("no " + id); await f({ target: $(id), ...e }); };
  const ctx = w.ctx = { $, BOARD, N, numProfiles: P, profile: state.profile, travelUm: 4000, kbId: ID, kbName: "Soul 68 HE", gameKeys: true, v207: true, v208: true, echoGuard: true, proof: true, pretend: false, padOk: true,
    keyName: (k) => "K" + k, label: (c) => "c" + c, plain: (k) => "K" + k, toMm, toUnits, status: (m, t) => { w.said.push([t || "", m]); }, save: (f) => f(), goPage() {}, page: () => "", mark() {}, act: [], soul: [], keymap: [], socdAll: [], multi: [], aks: [],
    desktop: { keepBackup: async (n, t) => { if (w.full) throw new Error("no room"); w.files.set(n, t); return n; }, keptBackups: async () => [...w.files.keys()], readBackup: async (n) => w.files.get(n),
      startWithWindows: async () => ({ on: false }), watchGames: async (on) => ({ ok: true, current: w.front }), onForeground: (f) => { w.fore = f; } },
    async loadProfile() { const p = ctx.profile, kb = ctx.kb, act = await kb.actuations(p), soul = await kb.soulKeys(p); Object.assign(ctx, { act, soul }); w.share?.refresh(); },
    async showProfile(p) { ctx.profile = p; w.shown = dev.st.profile; await ctx.loadProfile(); }, reread: async () => {} };
  w.plug();
  ctx.undoAll = createUndo(ctx);
  w.kept = createAutoBackup(ctx, { wait: { quiet: 1e7, first: 1e7, again: 1e7 } });
  w.share = S.createShare(ctx, { kept: w.kept });
  w.share.connect();
  w.last = () => w.said.at(-1) || ["", ""];
  return w;
}
const capsNow = { N, layers: L, numProfiles: P, gameKeys: true, v208: true, echoGuard: true, proof: true };
const reader = (st) => { const d = fakeKeyboard(); Object.assign(d.st, structuredClone(st)); return new Keyboard(d, N); };
const backup = async (st) => S.toJson(await S.collectKeyboard(reader(st), capsNow), { board: "Soul 68 HE" });

// The ways in. run: do it; undo: press its Undo; touches: profiles it may
// change (null: all, and the shared part); wants: the state it promises
const file = async (w, text) => { w.ctx.$("shfile").files = [{ name: "a.json", text: async () => text }]; await w.click("shfile", "change"); await new Promise((r) => setImmediate(r)); };
const go = async (w) => { if (/id="shgo"/.test(w.ctx.$("shpreview").innerHTML)) await w.click("shgo"); };
const OPS = {
  "restore a file": { whole: true, async make(a, b) { const t = await backup(b); return { run: async (w) => { await file(w, t); await go(w); }, wants: b }; }, undo: (w) => w.click("shundo") },
  "put a kept copy back": { whole: true, like: true,   // (the same way on as a file: its reads thinner)
     async make(a, b) { const t = await backup(b), n = "Soul-68-HE_00000000_2026-12-01_101112_auto.json"; return { before: (w) => { w.files.set(n, t); }, run: (w) => w.share.putBack(n), wants: b }; }, undo: (w) => w.click("shundo") },
  "a profile file": { async make(a, b) { const o = await S.collect(reader(b), 2, capsNow), t = S.toJson(o, {}); return { to: a.profile, run: async (w) => { await file(w, t); await go(w); } }; }, undo: (w) => w.click("shundo") },
  "a share code": { async make(a, b) { const c = await S.toCode(await S.collect(reader(b), 1, capsNow)); return { to: a.profile, run: async (w) => { w.ctx.$("shpaste").value = c; await w.click("shcheck"); await go(w); } }; }, undo: (w) => w.click("shundo") },
  "copy a profile": { async make(a) { const from = (a.profile + 1) % P, to = (a.profile + 2) % P; return { to, run: async (w) => { w.ctx.$("shfrom").value = String(from); w.ctx.$("shto").value = String(to); await w.click("shcopyp"); await go(w); } }; }, undo: (w) => w.click("shundo") },
  "a game setup": { async make(a) { return { to: a.profile, before: async (w) => { w.presets = createPresets(w.ctx); await w.ctx.loadProfile(); }, run: (w) => w.presets.apply(gameById("cs2")) }; }, undo: (w) => w.ctx.undoAll.undo("game", w.ctx.loadProfile) },
  "on every profile": { keymapOnly: true, async make() {
    return { before: (w) => { store.set(EVERY, "1"); w.every = createEveryProfile(w.ctx); w.keys = [3, 9, 20]; },
      run: async (w) => { try { const t = await w.every.write(0, w.keys.map((k) => [k, 77])); w.ctx.status("Saved." + t, "ok"); } catch (e) { w.ctx.status(e.message, "bad"); } } };
  }, undo: (w) => w.ctx.undoAll.undo("keys", w.ctx.reread) },
};

// The two states a run starts from and goes to: the same keyboard, changed in some places
const states = () => {
  const a = structuredClone(fakeKeyboard().st), b = structuredClone(a); scramble(a); scramble(b);
  for (let p = 0; p < P; p++) {
    for (const f of ["act", "soul", "tick", "gpButtons", "gpOptions", "qstop", "learn", "multi"]) if (some(35)) b[f][p] = structuredClone(a[f][p]);
    b.keymap[p] = a.keymap[p].map((l) => l.map((c) => (some(2) ? pick(CODES) : c)));
    if (p === 3) { b.ak[p] = structuredClone(a.ak[p]); b.macros[p] = a.macros[p].slice(); }
  }
  b.options = (b.options & ~0x3004) | (a.options & 0x3004);
  return [a, b];
};

async function storm(name, op, a, b, turn) {
  const plan = await op.make(a, b), was = all(a), olds = [...Array(P).keys()].map((p) => plays(a, p));
  const fresh = async () => { const w = world(a); await plan.before?.(w); w.n = 0; w.writes = []; w.said.length = 0; return w; };
  // First with nothing wrong: what it makes of the keyboard
  let w = await fresh();
  await plan.run(w);
  const packets = w.n, writes = new Set(w.writes), done = all(w.st), news = [...Array(P).keys()].map((p) => plays(w.st, p));
  ok(w.last()[0] === "ok", `${name}: goes on`, w.last()[1]);
  if (plan.wants) ok(same(done, all(plan.wants)), `${name}: the keyboard has what the file says`, diff(all(plan.wants), done));
  if (!op.whole && !op.keymapOnly) for (let p = 0; p < P; p++) if (p !== plan.to) ok(done[p] === was[p], `${name}: no other profile changes`);
  w.n = 0; w.writes = []; await op.undo(w); const undoPackets = w.n, undoWrites = new Set(w.writes);
  ok(same(all(w.st), was), `${name}: Undo brings the old state back`, diff(was, all(w.st)));
  // Is each moment on the way all right?
  const guard = (w2) => ([id, p]) => {
    if (id !== CMD.SET_ADVANCED_KEYS && id !== CMD.SET_MACROS) return;
    const t = plays(w2.st, p);
    for (const k in t) if (t[k] !== olds[p][k] && t[k] !== news[p][k]) ok(false, `${name}: a macro key played other steps for a moment`, `profile ${p + 1} key ${k}`);
  };
  const settle = async (w2) => { if (!w2.ctx.kb || w2.gone) w2.plug(); w2.wrong = null; };
  if (process.env.TIME === "2") { const t0 = Date.now(); for (let i = 0; i < 10; i++) { const w3 = await fresh(); await plan.run(w3); } console.log(name, packets, undoPackets, writes.size, undoWrites.size, (Date.now() - t0) / 10, 'ms a run'); return; }
  let hits = 0;
  const healed = new Set();
  const hows = ["refused", "lost", "unheard", "gone", "profile"];
  // every packet: at a write two of the ways, at a read one, in turn
  const ways = (at, set, n) => (op.like && !full && !set.has(at) && at % 5 ? [] : full ? hows.slice(0, n) : [hows[(at + turn) % n], ...(set.has(at) ? [hows[(at + turn + 2) % n]] : [])]);
  for (let at = 0; at < packets; at++) for (const how of ways(at, writes, 5)) {
    w = await fresh();
    w.watch = guard(w); w.wrong = { at, how };
    asked = false; answer = turn % 2 === 0;
    await plan.run(w);
    const said = asked; answer = true;
    if (!w.hit) continue;
    hits++;
    const now = all(w.st), where = `${how} at packet ${at + 1} of ${packets}: ${w.last()[1]}`;
    await settle(w);
    if (w.last()[0] === "ok") {
      // said to be saved: it is, whole (a part this firmware refuses to tell is left as it was)
      if (how !== "refused") ok(same(now, done), `${name}: said saved, and it is`, `${where} / ${diff(done, now)}`);
      if (how !== "refused" && how !== "profile") ok(true, "");
    }
    if (!op.whole && !op.keymapOnly) for (let p = 0; p < P; p++) if (p !== plan.to) ok(now[p] === was[p], `${name}: no other profile changes, however it ends`, where);
    if (same(now, was)) continue;
    // a stop like one before: seen
    const like = JSON.stringify([now, w.last()[0], [...w.files.keys()].length]);
    if (healed.has(like)) continue;
    healed.add(like);
    // Undo, and on its own the copy made before
    const stopped = structuredClone(w.st), files = new Map(w.files);
    let e = "";
    try { await op.undo(w); } catch (err) { e = err.message; }
    ok(same(all(w.st), was), `${name}: after a stop, Undo brings the old state back`, `${where} / ${diff(was, all(w.st))} ${e} ${w.last()[1]}`);
    // stopped, and then done after all: Undo still goes back to before both
    if (/shundo/.test(op.undo) && at % 3 === 0 && (how === "lost" || how === "unheard")) {
      const w3 = await fresh();
      w3.wrong = { at, how }; await plan.run(w3); w3.wrong = null; await plan.run(w3); await op.undo(w3);
      ok(same(all(w3.st), was), `${name}: stopped, done again, Undo brings the old state back`, `${where} / ${diff(was, all(w3.st))} ${w3.last()[1]}`);
    }
    const copy = [...files.keys()].filter((n) => !n.includes("_00000000_")).at(-1);
    if (copy) {
      const w2 = world(stopped); w2.files = files;
      await w2.share.putBack(copy);
      ok(same(all(w2.st), was), `${name}: after a stop, the kept copy brings the old state back`, `${where} / ${diff(was, all(w2.st))} ${w2.last()[1]}`);
    } else if (op.whole) ok(said, `${name}: nothing is written before a copy is kept`, where);
  }
  // The same while it is undone: pressed again, everything is back
  for (let at = 0; at < undoPackets; at++) for (const how of ways(at, undoWrites, 4)) {
    w = await fresh(); await plan.run(w);
    w.watch = guard(w); w.n = 0; w.hit = false; w.wrong = { at, how }; w.said.length = 0;
    let e = null;
    try { await op.undo(w); } catch (err) { e = err; }
    const fine = !e && w.last()[0] !== "bad";
    if (fine) { ok(same(all(w.st), was), `${name}: Undo says done, and it is`, `${how} at ${at + 1} of ${undoPackets} / ${diff(was, all(w.st))}`); continue; }
    await settle(w);
    await op.undo(w).catch(() => {});
    ok(same(all(w.st), was), `${name}: Undo stopped, pressed again brings it back`, `${how} at ${at + 1} of ${undoPackets} / ${diff(was, all(w.st))} ${w.last()[1]}`);
  }
  if (!fails) say(`${name}: ${packets} + ${undoPackets} packets, ${hits} ways to go wrong, the old state every time`);
}

// Switch by game: only the profile in use and the Windows key lock change, the
// page follows only what happened, and one thing going wrong is made up for
async function games(a, turn) {
  const name = "Switch by game", A = (a.profile + 1) % P, B = (a.profile + 2) % P, rest = (st) => all({ ...st, options: st.options & ~16 });
  a = structuredClone(a); a.options &= ~16;
  const was = rest(a);
  const run = async (wrong) => {
    const w = world(a); store.clear(); w.front = null;
    store.set(watchKey(ID), JSON.stringify({ on: true, other: -1, rules: [{ exe: "cs2.exe", profile: A, win: true }, { exe: "valorant-win64-shipping.exe", profile: B, win: false }] }));
    const shown = w.ctx.showProfile;
    w.ctx.showProfile = async (p) => { ok(w.st.profile === p, `${name}: the page follows only a switch that happened`); await shown(p); };
    const lock = createWinLock(w.ctx), watch = createWatcher(Object.create(w.ctx, { winLock: { value: lock } }));
    await lock.connect(); await watch.connect(); await watch.follow();
    w.n = 0; w.wrong = wrong;
    for (const [exe, p, win] of [["cs2.exe", A, 16], ["valorant-win64-shipping.exe", B, 0], ["cs2.exe", A, 16], ["explorer.exe", A, 0]]) {
      w.fore(exe);
      for (let i = 0; i < 6; i++) await watch.follow();
      if (w.gone) { w.plug(); await lock.connect(); await watch.connect(); await watch.follow(); }
      ok(w.st.profile === p && (w.st.options & 16) === win, `${name}: ends on the game's profile, with its lock`, `${wrong?.how} at ${wrong?.at} ${exe}: profile ${w.st.profile} (${p}), lock ${w.st.options & 16} (${win})`);
      ok(same(rest(w.st), was), `${name}: no setting changes`);
    }
    return w.n;
  };
  const packets = await run(null);
  for (let at = 0; at < packets; at++) for (const how of ["refused", "lost", "unheard", "gone"]) await run({ at, how });
  if (!fails) say(`${name}: ${packets} packets, 4 ways each`);
}

// A backup put on another keyboard and made again there is the same file
async function again(a, b) {
  const t = await backup(b), kb = reader(a), saved = (s) => s.replace(/"options": \d+/, (m) => `"options": ${+m.slice(11) & ~0x3004}`);
  await S.applyKeyboard(kb, S.fromJson(t), await S.collectKeyboard(kb, capsNow), capsNow);
  const t2 = S.toJson(await S.collectKeyboard(kb, capsNow), { board: "Soul 68 HE" });
  ok(saved(t2) === saved(t), "backup, restore, backup: the same file (but for the polling rate)");
  ok(S.toJson(S.fromJson(t), { board: "Soul 68 HE" }) === t, "a file read and written again is the same file");
}

// Files and codes made by 2.28, 3.0 and 3.1.1 (old: the keyboard they were made from)
const OLD = new URL("fixtures/shares_old.json.gz", import.meta.url), plainOf = (st) => JSON.parse(JSON.stringify(st, (k, v) => (v instanceof Uint8Array ? [...v] : v)));
async function makeOld(dir) {
  x ^= 0x5a5a; const st = states()[0], out = { st: plainOf(st), made: {} };
  for (const v of ["v2.28.0", "v3.0.0", "v3.1.1"]) {
    const at = (f) => import(`${dir}/${v}/${f}`), M = await at("share.mjs"), K = (await at("protocol.mjs")).Keyboard, d = fakeKeyboard();
    Object.assign(d.st, structuredClone(st));
    const kb = new K(d, N), one = await M.collect(kb, 2, capsNow), meta = { board: "Soul 68 HE", caps: v > "v3" ? BOARD.defaultKeymap[0] : undefined, travel: v > "v3" ? 4000 : undefined };
    out.made[v] = { all: JSON.parse(M.toJson(await M.collectKeyboard(kb, capsNow), meta)), one: JSON.parse(M.toJson(one, { ...meta, profile: 3 })), code: await M.toCode(one, v > "v3" ? { caps: BOARD.defaultKeymap[0], travelUm: 4000 } : undefined) };
  }
  fs.writeFileSync(OLD, gzipSync(JSON.stringify(out), { level: 9 }));
}
if (process.env.MAKE_OLD) { await makeOld(process.env.MAKE_OLD); process.exit(0); }
async function older(a) {
  const { st, made } = JSON.parse(gunzipSync(fs.readFileSync(OLD)));
  st.ak = st.ak.map((l) => l.map((b) => Uint8Array.from(b))); st.macros = st.macros.map((m) => Uint8Array.from(m));
  // (how deep the depth floor is, and Quick Stop's pairs, are not in them)
  st.pairs = a.pairs; st.floorUnits = a.floorUnits; st.options = (st.options & ~0x3004) | (a.options & 0x3004);
  for (const [v, m] of Object.entries(made)) {
    let w = world(a);
    await file(w, JSON.stringify(m.all)); await go(w);
    ok(w.last()[0] === "ok" && same(all(w.st), all(st)), `${v}: its whole-keyboard backup goes on whole`, `${diff(all(st), all(w.st))} ${w.last()[1]}`);
    w = world(a);
    await file(w, JSON.stringify(m.one)); await go(w);
    ok(w.last()[0] === "ok" && profileOf(w.st, a.profile) === profileOf(st, 2), `${v}: its profile file goes on whole`, w.last()[1]);
    w = world(a);
    w.ctx.$("shpaste").value = m.code; await w.click("shcheck"); await go(w);
    const p = a.profile, socd = (s, q) => s.ak[q].filter((b) => b[2] === AK.NULL_BIND && b[0] === 0).length;
    ok(w.last()[0] === "ok" && same([w.st.act[p], w.st.soul[p], w.st.keymap[p], w.st.multi[p], w.st.qstop[p]], [st.act[2], st.soul[2], st.keymap[2], st.multi[2], st.qstop[2]]) && socd(w.st, p) <= socd(st, 2), `${v}: its share code goes on`, w.last()[1]);
  }
  if (!fails) say(`files and codes of ${Object.keys(made).join(", ")} go on whole`);
}

for (let r = 0; r < rounds; r++) {
  const [a, b] = states();
  if (!process.env.OP) { await again(a, b); await older(a); await games(a, r); }
  for (const [name, op] of Object.entries(OPS)) { if (process.env.OP && !name.includes(process.env.OP)) continue; const t0 = Date.now(); await storm(name, op, a, b, r); if (process.env.TIME) console.log(name, Date.now() - t0, "ms"); }
}
console.log(fails ? `${fails} of ${checks} FAILED (seed ${seed})` : `all ${checks} passed`);
for (const [m, n] of seen) console.log(`  ${n} x ${m}`);
process.exit(fails ? 1 : 0);
