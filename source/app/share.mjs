// Back up, share and copy: a .json file, or a short share code ("SOUL1-" +
// base64url of the packed profile, deflated).
//
// File format 2 (2.25, "soulhe": 2) holds everything the keyboard keeps for a
// profile that the program can read back: actuation and Rapid Trigger, the
// Soul key settings (Intent Trigger, Ultra Click, dead zones, Key Print), the
// keymap, every advanced key as the keyboard stores it (SOCD pairs, full
// press, tap-hold, toggle, macro keys, tap dance), the macro steps, Quick
// Stop, Multi-tap, Lowest point mode, neighbour guard, Echo Guard, the depth
// floor, live-learning lock and trim, the gamepad buttons and options and the tick rate. A whole-keyboard backup
// ("kind": "keyboard") has every profile plus what is shared by all of them:
// lighting and the keyboard options (the polling
// rate is kept as it is on the keyboard). Calibration is never in a backup:
// it belongs to the switches of one keyboard.
//
// Backups made before 2.26 may also have Tournament mode (tm, tour) and its
// key: they load without them.
//
// Format 1 files (2.08 to 2.22: no advanced keys beyond full press, no
// macros) still load. The share code stays format 1 content: it is meant to
// be short.
//
// Loading shows what would change and asks first; Undo puts it back.
//
// 3.0: a backup also says which key is which ("caps": the default keymap) and
// the key travel, so it goes onto a keyboard with other keys too: every
// setting follows its key, not its place in the list (moveKeys). A share code
// carries the keys that were remapped at its end, where older programs don't
// look, so codes go both ways between 2.x and 3.0. Older files have only the
// layout's number, which names the keyboards this program has a picture for;
// for the rest the keymap itself says which key is which.
//
// After 3.1.1, still format 2 (older programs skip what they don't know): the pairs
// Quick Stop's slots stand for ("pairs", in a share code after the key names)
// and how deep the depth floor is ("floorUnits"). Both are shared by every
// profile, so a whole-keyboard backup has them once.
//
// 4.0 (Soul firmware 2.18), still format 2: whether every key adjusts itself
// in the profile ("adjust": true or false; in a share code at its very end).
// Not in it (every older file and code), or a keyboard whose firmware can't:
// the switch stays as it is.
import { AK, SOCD, DKS, dksBits, encodeSoulKey, decodeSoulKey, decodeAk, AK_SIZE, NUM_AK, NUM_MACRO_NODES, MACRO_NODE_SIZE, GAMEPAD_OPTIONS_SIZE, OPT, withOption } from "./protocol.mjs";
import { withoutRetiredKey } from "./tournoff.mjs";
import { POLL_BITS } from "./polling.mjs";
import { esc, addStyle } from "./ui208.mjs";
import { layoutOf } from "./kbid.mjs";
import { CMD_TRAVEL, onCurve, movePoint } from "./switchpick.mjs";
import { goneWords } from "./undo.mjs";

export const CODE_PREFIX = "SOUL1-";
export const FORMAT = 2;
const FP_PRESS = dksBits(DKS.PRESS, 0, 0, DKS.RELEASE), FP_ADD = dksBits(0, DKS.PRESS, DKS.RELEASE, DKS.RELEASE);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const isFullPress = (b) => b[0] === 0 && b[2] === AK.DKS && b[7] === FP_PRESS && b[8] === FP_ADD;
const EMPTY_AK = () => new Array(AK_SIZE).fill(0);
const EMPTY_NODE = [0, 0, 0, 255];
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
// Reads that some firmware refuses (older Soul, a build without lights): null,
// once it said so twice. No answer is something else: that backup would miss a
// part, so it stops
const refused = (e) => { if (!/refused command/.test(e?.message)) throw e; return null; };
const opt = async (f) => { try { return await f(); } catch (e) { refused(e); return f().catch(refused); } };
const samePair = (x, y) => (x[0] === y[0] && x[1] === y[1]) || (x[0] === y[1] && x[1] === y[0]);
// The four pairs Quick Stop goes by, [key, key] or null for an empty slot
const pairsOf = (list, N) => (Array.isArray(list) ? [0, 1, 2, 3].map((i) => list[i]).map((p) => (Array.isArray(p) && p.length === 2 && p[0] !== p[1] && p.every((k) => Number.isInteger(k) && k >= 0 && k < N) ? [p[0], p[1]] : null)) : null);
const readPairs = (kb, N) => opt(async () => pairsOf((await kb.pairs()).map((p) => [p.a, p.b]), N));

export const toHex = (a) => [...a].map((v) => (v & 255).toString(16).padStart(2, "0")).join("");
export function fromHex(s, what) {
  if (typeof s !== "string" || s.length % 2 || /[^0-9a-f]/i.test(s)) throw new Error(`This backup is damaged (${what}).`);
  const out = [];
  for (let i = 0; i < s.length; i += 2) out.push(parseInt(s.slice(i, i + 2), 16));
  return out;
}

// Read profile p off the keyboard. caps: { N, layers, gameKeys, v208,
// echoGuard, proof } (what this firmware has)
export async function collect(kb, p, { N, layers, gameKeys, v208, echoGuard, proof }) {
  const out = {
    keys: N, layers,
    act: await kb.actuations(p), soul: await kb.soulKeys(p), socd: await kb.socdList(p),
    keymap: [], qs: null, multi: [], full: [], lowest: null, guard: null,
  };
  for (let l = 0; l < layers; l++) out.keymap.push(await kb.keymap(p, l));
  const aks = await opt(() => kb.advancedKeys(p));
  out.ak = aks ? aks.map((b) => [...b]) : null;
  if (gameKeys) {
    out.qs = await kb.quickStop(p);
    delete out.qs.count;
    out.qs.pairs = await readPairs(kb, N);
    out.multi = await kb.multiTap(p);
    out.full = (aks || []).filter(isFullPress).map((b) => ({ key: b[1], adds: b[4], depth: b[11] }));
    out.lowest = !!((await kb.lowest()).bits & (1 << p));
  }
  out.guard = v208 ? !!((await kb.neighbourGuard()) & (1 << p)) : null;
  out.macros = await opt(async () => [...(await kb.macros(p))]);
  out.tick = await opt(() => kb.tickRate(p));
  const gb = await opt(() => kb.gamepadButtons(p)), go = gb ? await opt(() => kb.gamepadOptions(p)) : null;
  out.gamepad = gb && go ? { buttons: gb, options: go } : null;
  out.echo = echoGuard ? await opt(async () => !!((await kb.echoGuard()).bits & (1 << p))) : null;
  const pr = proof ? await opt(() => kb.proof()) : null;
  out.floor = pr ? !!(pr.floorBits & (1 << p)) : null;
  out.floorUnits = pr ? pr.floorUnits : null;
  // 3.0: the travel curve the depths are on (switchpick.mjs; 0 = standard)
  out.sw = (await opt(async () => (await kb.cmd(CMD_TRAVEL, 0))[1])) || 0;
  // 2.10: live-learning lock and trim (older firmware refuses it)
  const ln = await opt(() => kb.learn());
  out.learn = ln && p < ln.profiles ? { locked: !!((ln.locked >> p) & 1), trim: ln.trim[p] || 0 } : null;
  // 2.18: every key adjusts itself in this profile (null: this firmware can't)
  out.adjust = ln && ln.adjusts && p < ln.profiles ? !!((ln.adjustOn >> p) & 1) : null;
  return out;
}

// Everything: every profile, then what all profiles share
export async function collectKeyboard(kb, caps) {
  const profiles = [];
  for (let p = 0; p < caps.numProfiles; p++) profiles.push(await collect(kb, p, caps));
  return { kind: "keyboard", keys: caps.N, layers: caps.layers, profiles, ...(await collectShared(kb, caps)) };
}
async function collectShared(kb, { N, layers, rtPlus }) {
  const rgb = await opt(() => kb.rgb());
  let light = null;
  if (rgb && rgb.count) {
    light = { rgb: { effect: rgb.effect, hue: rgb.hue, sat: rgb.sat, val: rgb.val, speed: rgb.speed, range: rgb.range } };
    light.keyColors = await opt(() => kb.keyColors());
    light.caps = await opt(() => kb.rgbCaps());
    const lay = [];
    for (let l = 1; l < layers; l++) { const c = await opt(() => kb.rgbLayer(l)); if (!c) break; lay.push(c); }
    light.layerColors = lay.length ? lay : null;
    light.idle = await opt(() => kb.rgbIdle());
  }
  // 4.0: Rapid Trigger +'s one option for the whole keyboard (null: this firmware has none, or it was not asked for)
  const rtPlusOptions = rtPlus ? await opt(async () => (await kb.rtPlus(0)).options) : null;
  return { light, options: await opt(() => kb.options()), pairs: await readPairs(kb, N), rtPlusOptions };
}

const bool = (v) => (typeof v === "boolean" ? v : null);
const hexOr = (v, n, what) => {
  if (v == null) return null;
  const a = Array.isArray(v) ? v.map((x) => clamp(x, 0, 255)) : fromHex(v, what);
  if (n && a.length !== n) throw new Error(`This backup is damaged (${what}).`);
  return a;
};

// Make anything read from a file or a code safe to send: right sizes, values in range
export function normalise(o) {
  if (!o || typeof o !== "object") throw new Error("This is not a Soul HE profile.");
  const N = clamp(o.keys, 1, 128), L = clamp(o.layers ?? o.keymap?.length ?? 1, 1, 8);
  if (!Array.isArray(o.act) || o.act.length !== N || !Array.isArray(o.soul) || o.soul.length !== N) throw new Error("This profile is incomplete.");
  // Every version has always written all of these: a missing part is damage,
  // not "nothing on it", and must not go on as an empty keymap
  const nums = (x, ...f) => x && typeof x === "object" && f.every((k) => Number.isFinite(x[k]));
  if (!o.act.every((a) => nums(a, "point", "rtDown", "rtUp")) || !o.soul.every((k) => nums(k, "topDz", "bottomDz", "itSpeed", "itPoint", "itLift"))) throw new Error("This backup is damaged (key settings).");
  if (!Array.isArray(o.keymap) || o.keymap.length !== L || !o.keymap.every((l) => Array.isArray(l) && l.length === N && l.every((c) => Number.isInteger(c) && c >= 0 && c <= 255))) throw new Error("This backup is damaged (keymap).");
  if (![o.socd, o.multi, o.full].every(Array.isArray)) throw new Error("This backup is damaged (SOCD and game keys).");
  const n = {
    keys: N, layers: L,
    act: o.act.map((a) => ({ point: clamp(a.point, 4, 250), rtDown: clamp(a.rtDown, 0, 255), rtUp: clamp(a.rtUp, 0, 255), continuous: !!a.continuous })),
    soul: o.soul.map((s) => {
      // (rtPlus: Rapid Trigger +, 4.0. Last, as decodeSoulKey has it; a file from before it has none: off)
      const k = { intent: !!s.intent, keyPrint: !!s.keyPrint, ultra: !!s.ultra, topDz: clamp(s.topDz, 0, 200), bottomDz: clamp(s.bottomDz, 0, 200),
        itSpeed: clamp(s.itSpeed, 3, 255), itPoint: clamp(s.itPoint, 4, 255), itLift: clamp(s.itLift, 0, 255), rtPlus: !!s.rtPlus };
      if (k.topDz + k.bottomDz > 200) k.bottomDz = 200 - k.topDz;
      return k;
    }),
    socd: o.socd.filter((x) => x.a < N && x.b < N && x.a !== x.b && x.mode >= 1 && x.mode <= 5).slice(0, 32)
      .map((x) => ({ a: clamp(x.a, 0, N - 1), b: clamp(x.b, 0, N - 1), mode: clamp(x.mode, 1, 5) })),
    keymap: o.keymap.map((l, i) => withoutRetiredKey(l, i)),
    qs: o.qs ? { mask: clamp(o.qs.mask, 0, 15), ms: clamp(o.qs.ms || 40, 1, 150), pairs: pairsOf(o.qs.pairs, N) } : null,
    multi: o.multi.filter((m) => m.key < N).slice(0, 4).map((m) => ({ key: clamp(m.key, 0, N - 1), count: clamp(m.count, 2, 8), gapMs: clamp(m.gapMs, 5, 50) })),
    full: o.full.filter((f) => f.key < N).slice(0, 32).map((f) => ({ key: clamp(f.key, 0, N - 1), adds: clamp(f.adds, 0, 255), depth: clamp(f.depth, 1, 255) })),
    lowest: bool(o.lowest),
    guard: bool(o.guard),
    // format 2 (null: not in the file, left as it is on the keyboard)
    ak: null, macros: null, tick: null, gamepad: null, echo: bool(o.echo), floor: bool(o.floor), floorUnits: o.floorUnits >= 1 ? clamp(o.floorUnits, 1, 128) : null,
    sw: o.sw >= 8 ? clamp(o.sw, 8, 255) : 0, learn: null,
    // firmware 2.18: every key adjusts itself (null: not in it, the switch stays as it is)
    adjust: bool(o.adjust),
  };
  if (o.ak != null) {
    if (!Array.isArray(o.ak) || o.ak.length > 64) throw new Error("This backup is damaged (advanced keys).");
    n.ak = o.ak.map((b) => hexOr(b, AK_SIZE, "advanced keys"));
    if (n.ak.some((b) => b[2] > AK.TAP_DANCE)) throw new Error("This backup has a kind of advanced key this program doesn't know. Update the program.");
    // the advanced keys are the truth: SOCD pairs and full press come from them
    n.socd = n.ak.filter((b) => b[2] === AK.NULL_BIND && b[0] === 0 && b[1] < N && b[3] < N)
      .map((b) => ({ a: b[1], b: b[3], mode: [1, 3, 4, 5, 2][b[4]] ?? 6 }));
    n.full = n.ak.filter(isFullPress).map((b) => ({ key: b[1], adds: b[4], depth: b[11] }));
  }
  if (o.macros != null) {
    n.macros = hexOr(o.macros, 0, "macros");
    if (n.macros.length % MACRO_NODE_SIZE || n.macros.length > 255 * MACRO_NODE_SIZE) throw new Error("This backup is damaged (macros).");
  }
  if (o.tick != null) n.tick = clamp(o.tick, 0, 255);
  if (o.gamepad != null) {
    const buttons = hexOr(o.gamepad.buttons, N, "gamepad"), options = hexOr(o.gamepad.options, GAMEPAD_OPTIONS_SIZE, "gamepad");
    const c = options;
    if (buttons.some((b) => b > 25) || !(c[0] <= c[2] && c[2] <= c[4] && c[4] <= c[6])) throw new Error("This backup is damaged (gamepad).");
    n.gamepad = { buttons, options };
  }
  if (o.learn && typeof o.learn === "object") n.learn = { locked: !!o.learn.locked, trim: clamp(o.learn.trim, -4, 4) };
  return n;
}

function normaliseShared(o) {
  const hsv = (v) => (Array.isArray(v) && v.length === 3 ? v.map((x) => clamp(x, 0, 255)) : null);
  let light = null;
  if (o.light && typeof o.light === "object" && o.light.rgb) {
    const r = o.light.rgb;
    light = {
      rgb: { effect: clamp(r.effect, 0, 255), hue: clamp(r.hue, 0, 255), sat: clamp(r.sat, 0, 255), val: clamp(r.val, 0, 255), speed: clamp(r.speed, 0, 255), range: clamp(r.range, 0, 255) },
      keyColors: o.light.keyColors == null ? null : (() => { const a = hexOr(o.light.keyColors, 0, "key colours"); if (a.length % 3) throw new Error("This backup is damaged (key colours)."); return [...Array(a.length / 3).keys()].map((i) => a.slice(i * 3, i * 3 + 3)); })(),
      caps: hsv(o.light.caps),
      layerColors: Array.isArray(o.light.layerColors) ? o.light.layerColors.slice(0, 7).map(hsv).filter(Boolean) : null,
      idle: o.light.idle == null ? null : clamp(o.light.idle, 0, 255),
    };
  }
  return { light, options: o.options == null ? null : clamp(o.options, 0, 0xffff), rtPlusOptions: o.rtPlusOptions == null ? null : clamp(o.rtPlusOptions, 0, 255) & 1 };
}

// File form. meta: board, layout, profile, saved
export function toJson(o, meta = {}) {
  const prof = ({ keys, layers, kind, from, ...p }) => ({
    ...p,
    ak: p.ak && p.ak.map(toHex), macros: p.macros && toHex(p.macros),
    gamepad: p.gamepad && { buttons: toHex(p.gamepad.buttons), options: toHex(p.gamepad.options) },
  });
  if (o.kind === "keyboard") {
    const light = o.light && { ...o.light, keyColors: o.light.keyColors && toHex(o.light.keyColors.flat()) };
    const own = ({ floorUnits, qs, ...p }) => prof({ ...p, qs: qs && { mask: qs.mask, ms: qs.ms } });   // the rest of it is shared, below
    return JSON.stringify({ soulhe: FORMAT, kind: "keyboard", ...meta, keys: o.keys, layers: o.layers, profiles: o.profiles.map(own), light, options: o.options, pairs: o.pairs, floorUnits: o.profiles[0].floorUnits, rtPlusOptions: o.rtPlusOptions ?? undefined }, null, 1);
  }
  return JSON.stringify({ soulhe: FORMAT, kind: "profile", ...meta, keys: o.keys, layers: o.layers, ...prof(o) }, null, 1);
}
export function fromJson(text) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error("This file is not a Soul HE profile (not JSON)."); }
  if (!o || typeof o !== "object" || !Number.isInteger(o.soulhe) || o.soulhe < 1) throw new Error("This file is not a Soul HE profile.");
  if (o.soulhe > FORMAT) throw new Error("This file is from a newer Soul HE. Update the program.");
  // where it was saved (files only): the keyboard's name and which key is where
  const from = { board: typeof o.board === "string" ? o.board.slice(0, 60) : "", layout: typeof o.layout === "string" ? o.layout : "", format: o.soulhe,
    caps: capsOf(o.caps, o.keys), travelUm: Number.isInteger(o.travel) && o.travel >= 1000 && o.travel <= 6000 ? o.travel : null };
  if (o.kind === "keyboard") {
    if (!Array.isArray(o.profiles) || !o.profiles.length || o.profiles.length > 16) throw new Error("This backup is incomplete.");
    const profiles = o.profiles.map((p) => normalise({ ...p, keys: o.keys, layers: o.layers, floorUnits: o.floorUnits, qs: p?.qs && { ...p.qs, pairs: o.pairs } }));
    return { kind: "keyboard", keys: profiles[0].keys, layers: profiles[0].layers, profiles, ...normaliseShared(o), pairs: pairsOf(o.pairs, profiles[0].keys), from };
  }
  return { kind: "profile", ...normalise(o), from };
}

const capsOf = (c, n) => (Array.isArray(c) && c.length === n && c.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? c : null);

// Which key of the keyboard it came from is which key of this one, by what is
// printed on them: a list of this keyboard's key (or -1) for each of theirs.
// The same code twice (a split space bar) pairs up in order.
export function matchKeys(theirs, ours) {
  const at = new Map();
  ours.forEach((c, k) => { if (c > 1) at.set(c, [...(at.get(c) || []), k]); });
  return theirs.map((c) => (c > 1 && at.get(c)?.length ? at.get(c).shift() : -1));
}

// onCurve() with the depth floor along
const toCurve = (o, sw) => { const n = onCurve(o, sw); return n !== o && o.floorUnits ? { ...n, floorUnits: movePoint(o.floorUnits, o.sw || 0, sw || 0) } : n; };
// Quick Stop's pairs on the keys they are here (null: a key it doesn't have)
const movePairs = (pairs, map) => pairs.map((p) => (p && map[p[0]] >= 0 && map[p[1]] >= 0 ? [map[p[0]], map[p[1]]] : null));

// The same settings for a keyboard with other keys, a different order or
// another travel. to: { N, layers, caps, travelUm }; cur: what is on the
// profile now (keys the backup doesn't know keep it). Answers { next, lost }:
// lost = how many of its keys this keyboard doesn't have.
// def / to.def: what every layer of the two came with, when known. A key above
// Main that nobody changed there does here what this keyboard came with.
export function moveKeys(p, theirs, to, cur, travelUm = 4000, def = null) {
  // Another switch type: its curve says where the points go, not the travel too
  if ((p.sw || 0) !== (cur.sw || 0)) { p = toCurve(p, cur.sw); travelUm = to.travelUm; }
  const map = matchKeys(theirs, to.caps), r = travelUm / to.travelUm;
  const u = (v, lo = 0, hi = 255) => (v ? clamp(v * r, Math.max(lo, 1), hi) : v);
  const per = (get, own) => { const out = own.slice(); map.forEach((k, i) => { if (k >= 0) out[k] = get(i); }); return out; };
  const n = { ...p, keys: to.N, layers: to.layers };
  n.act = per((i) => ({ ...p.act[i], point: u(p.act[i].point, 4, 250), rtDown: u(p.act[i].rtDown), rtUp: u(p.act[i].rtUp) }), cur.act);
  n.soul = per((i) => { const s = p.soul[i], topDz = u(s.topDz, 0, 200); return { ...s, topDz, bottomDz: Math.min(u(s.bottomDz, 0, 200), 200 - topDz), itSpeed: u(s.itSpeed, 3), itPoint: u(s.itPoint, 4), itLift: u(s.itLift) }; }, cur.soul);
  n.keymap = [...Array(to.layers).keys()].map((l) => (p.keymap[l] ? per((i) => (l && def?.[l]?.[i] === p.keymap[l][i] && to.def?.[l] ? to.def[l][map[i]] : p.keymap[l][i]), cur.keymap[l]) : cur.keymap[l]));
  const on = (k) => k < map.length && map[k] >= 0;
  n.socd = p.socd.filter((x) => on(x.a) && on(x.b)).map((x) => ({ ...x, a: map[x.a], b: map[x.b] }));
  n.multi = p.multi.filter((m) => on(m.key)).map((m) => ({ ...m, key: map[m.key] }));
  n.full = p.full.filter((f) => on(f.key)).map((f) => ({ ...f, key: map[f.key], depth: u(f.depth) }));
  if (p.ak) n.ak = p.ak.map((b) => {
    const c = [...b];
    if (b[2] === AK.NONE) return c;
    if (b[0] >= to.layers || !on(b[1]) || (b[2] === AK.NULL_BIND && !on(b[3]))) return EMPTY_AK();
    c[1] = map[b[1]];
    if (b[2] === AK.NULL_BIND) c[3] = map[b[3]];
    if (b[2] === AK.DKS) c[11] = u(b[11]);
    return c;
  });
  if (p.gamepad) n.gamepad = cur.gamepad ? { ...p.gamepad, buttons: per((i) => p.gamepad.buttons[i], cur.gamepad.buttons) } : null;
  if (p.floorUnits) n.floorUnits = u(p.floorUnits, 1, 128);
  // Quick Stop goes with its pair. An older file doesn't name them: then it is
  // the keyboard's own A/D and W/S, in the same slots on both
  if (p.qs?.pairs) n.qs = { ...p.qs, pairs: movePairs(p.qs.pairs, map) };
  return { next: n, lost: leftKeys(p, theirs, map).length };
}
// Its keys that have no place here. One that came without a job counts once
// it was given one.
const leftKeys = (p, theirs, map) => map.map((k, i) => (k < 0 && (theirs[i] > 1 || p.keymap[0][i] > 1) ? i : -1)).filter((i) => i >= 0);
// What to say about a move: codes of the keys left out (0: a key that came
// without a job), of the keys here it says nothing about, and of the ones that
// can't be told apart in it (two keys that did the same when it was saved)
export function moveNotes(next, theirs, caps, guess = false) {
  const p = next.profiles?.[0] || next, map = matchKeys(theirs, caps), used = new Set(map);
  const many = (c, l) => l.filter((x) => x === c).length;
  return { out: leftKeys(p, theirs, map).map((i) => (theirs[i] > 1 ? theirs[i] : 0)), stay: caps.filter((c, k) => c > 1 && !used.has(k)),
    twice: [...new Set(theirs.filter((c) => c > 1 && many(c, theirs) > 1 && (guess || many(c, theirs) !== many(c, caps))))] };
}
// A whole-keyboard backup for a keyboard with other keys
export function moveKeyboard(b, theirs, to, cur, travelUm, def = null) {
  const profiles = b.profiles.slice(0, cur.profiles.length).map((p, i) => moveKeys(p, theirs, to, cur.profiles[i], travelUm, def));
  const light = b.light && { ...b.light, keyColors: b.light.keyColors && cur.light?.keyColors
    ? (() => { const out = cur.light.keyColors.slice(); matchKeys(theirs, to.caps).forEach((k, i) => { if (k >= 0 && k < out.length && b.light.keyColors[i]) out[k] = b.light.keyColors[i]; }); return out; })() : null };
  // The pairs go on as they are only when this keyboard has all their keys
  const pairs = b.pairs && movePairs(b.pairs, matchKeys(theirs, to.caps)), all = pairs && b.pairs.every((p, i) => !p || pairs[i]);
  return { next: { ...b, keys: to.N, layers: to.layers, light, pairs: all ? pairs : null, profiles: profiles.map((x) => x.next) }, lost: profiles[0]?.lost || 0 };
}
// What is printed on the keys of the keyboard a backup came from: said in it
// (3.0), known by its layout's number, or read off its own keymap (guess).
// def: every layer as it came, when it is a keyboard this program knows.
// boards: () => Promise of { name: { numKeys, defaultKeymap } }
export async function capsFor(next, boards) {
  const { caps, layout } = next.from || {}, maps = (next.profiles?.[0] || next).keymap;
  if (caps || layout) {
    // Two of them can have the same keys and another Fn layer: the one most like it
    const far = (b) => maps.reduce((t, l, i) => t + l.filter((c, k) => c !== b.defaultKeymap[i]?.[k]).length, 0);
    const [b] = Object.values(await boards()).filter((x) => x.numKeys === next.keys && (caps ? same(x.defaultKeymap[0], caps) : layoutOf(x) === layout)).sort((x, y) => far(x) - far(y));
    if (caps || b) return { caps: caps || b.defaultKeymap[0], guess: false, ...(b && { def: b.defaultKeymap }) };
  }
  return { caps: maps[0], guess: true };
}
// The same keys in the same places? (then nothing has to move)
const sameOrder = (next, kb) => {
  if (next.from?.caps && kb.caps) return same(next.from.caps, kb.caps);
  if (next.from?.layout && kb.layout) return next.from.layout === kb.layout;
  if (!kb.caps) return true;
  // An old code, or a file from before they said it: its keymap tells. A few
  // keys elsewhere were remapped; most of them elsewhere is another keyboard,
  // and so is a whole row that sits one or more places further (one key more
  // or less before it)
  const theirs = (next.profiles?.[0] || next).keymap[0], map = matchKeys(theirs, kb.caps), known = map.filter((k) => k >= 0).length;
  let row = 0, long = 0, was = 0;
  map.forEach((k, i) => { const by = k < 0 ? 0 : k - i; row = !by ? 0 : by === was ? row + 1 : 1; was = by; long = Math.max(long, row); });
  return long < 8 && theirs.filter((c, k) => c > 1 && c === kb.caps[k]).length * 2 >= known;
};
const saysKeys = (next) => !!(next.from?.caps || next.from?.layout);
export const sameKeys = (next, kb) => next.keys === kb.N && sameOrder(next, kb)
  && (!next.from?.travelUm || !kb.travelUm || next.from.travelUm === kb.travelUm);

// Can the connected keyboard hold it? kb: { N, layers, numProfiles, layout,
// name }. Returns a plain sentence, or "" when it fits.
export function fitProblem(next, kb) {
  if (next.keys !== kb.N) return `This ${next.kind === "keyboard" ? "backup" : "profile"} is for a keyboard with ${next.keys} keys; this one has ${kb.N}.`;
  // Every setting in it is by key number: from a keyboard whose keys are
  // numbered differently it would land on the wrong keys
  if (next.from?.layout && kb.layout && next.from.layout !== kb.layout)
    return `This ${next.kind === "keyboard" ? "backup" : "profile"} was saved on ${next.from.board || "another keyboard"}, whose keys are in a different order. It can't go on ${kb.name || "this keyboard"}: the settings would land on the wrong keys.`;
  if (next.kind === "keyboard" && next.profiles.length > kb.numProfiles)
    return `This backup has ${next.profiles.length} profiles; ${kb.name || "this keyboard"} holds ${kb.numProfiles}. Load one profile from it instead: save that profile on the keyboard it came from.`;
  for (const p of next.kind === "keyboard" ? next.profiles : [next]) {
    // layers this keyboard doesn't have: fine only while they are empty
    const extra = p.keymap.slice(kb.layers).some((l) => l.some((c) => c > 1)) || (p.ak || []).some((b) => b[2] !== AK.NONE && b[0] >= kb.layers);
    if (extra) return `This uses ${p.layers} layers; ${kb.name || "this keyboard"} has ${kb.layers}. Nothing was changed.`;
    if (p.ak && p.ak.some((b, i) => i >= NUM_AK && b[2] !== AK.NONE)) return `This uses more than ${NUM_AK} advanced keys (tap-hold, SOCD, full press...), more than ${kb.name || "this keyboard"} holds.`;
    if (p.ak && p.ak.some((b) => b[2] !== AK.NONE && b[1] >= kb.N)) return "This has an advanced key on a key this keyboard doesn't have.";
    if (p.macros && p.macros.length > NUM_MACRO_NODES * MACRO_NODE_SIZE && p.macros.slice(NUM_MACRO_NODES * MACRO_NODE_SIZE).some((v, i) => v !== EMPTY_NODE[i % 4]))
      return `This has more macro steps than ${kb.name || "this keyboard"} holds (${NUM_MACRO_NODES}).`;
  }
  return "";
}

// Packed form (version 1): N, layers, flags, then 4 + 6 bytes per key,
// SOCD pairs, Quick Stop, Multi-tap, full press, the keymap
export function pack(o, { caps = null, travelUm = 4000 } = {}) {
  if (o.sw) travelUm = 4000;
  o = onCurve(o, 0); // a code has no room for the switch: it is always on the standard curve (4.0 mm)
  const b = [1, o.keys, o.layers,
    (o.lowest !== null ? 1 : 0) | (o.lowest ? 2 : 0) | (o.guard !== null ? 4 : 0) | (o.guard ? 8 : 0) | (o.qs ? 16 : 0)];
  for (const a of o.act) b.push(a.point, a.rtDown, a.rtUp, a.continuous ? 1 : 0);
  for (const s of o.soul) b.push(...encodeSoulKey(s));
  b.push(o.socd.length); for (const x of o.socd) b.push(x.a, x.b, x.mode);
  if (o.qs) b.push(o.qs.mask, o.qs.ms);
  b.push(o.multi.length); for (const m of o.multi) b.push(m.key, m.count, m.gapMs);
  b.push(o.full.length); for (const f of o.full) b.push(f.key, f.adds, f.depth);
  for (const l of o.keymap) b.push(...l);
  // 3.0, after everything older programs read: the key travel, and what is
  // printed on the keys that were remapped
  if (caps) {
    const re = caps.map((c, k) => [k, c]).filter(([k, c]) => c !== o.keymap[0][k]);
    b.push(0x4b, (travelUm / 100) & 255, re.length); for (const x of re) b.push(...x);
  }
  // After 3.1.1: the pairs Quick Stop is on for
  if (o.qs?.mask && o.qs.pairs) { b.push(0x51); for (const p of o.qs.pairs) b.push(...(p || [255, 255])); }
  // 4.0: every key adjusts itself, or not (left out when the keyboard it was made on can't)
  if (typeof o.adjust === "boolean") b.push(0x41, o.adjust ? 1 : 0);
  return Uint8Array.from(b, (v) => v & 255);
}
export function unpack(u) {
  let i = 0;
  const need = (n) => { if (i + n > u.length) throw new Error("This share code is cut short."); };
  const take = () => { need(1); return u[i++]; };
  if (take() !== 1) throw new Error("This share code is from a newer Soul HE. Update the program.");
  const N = take(), L = take(), f = take();
  const o = { keys: N, layers: L, act: [], soul: [], socd: [], multi: [], full: [], keymap: [], qs: null,
    lowest: f & 1 ? !!(f & 2) : null, guard: f & 4 ? !!(f & 8) : null };
  for (let k = 0; k < N; k++) { need(4); o.act.push({ point: u[i], rtDown: u[i + 1], rtUp: u[i + 2], continuous: !!u[i + 3] }); i += 4; }
  for (let k = 0; k < N; k++) { need(6); o.soul.push(decodeSoulKey(u.subarray(i, i + 6))); i += 6; }
  for (let n = take(); n > 0; n--) o.socd.push({ a: take(), b: take(), mode: take() });
  if (f & 16) o.qs = { mask: take(), ms: take() };
  for (let n = take(); n > 0; n--) o.multi.push({ key: take(), count: take(), gapMs: take() });
  for (let n = take(); n > 0; n--) o.full.push({ key: take(), adds: take(), depth: take() });
  for (let l = 0; l < L; l++) { need(N); o.keymap.push([...u.subarray(i, i + N)]); i += N; }
  let from;
  if (u[i] === 0x4b) {
    i++;
    const travelUm = take() * 100, caps = o.keymap[0].slice();
    for (let n = take(); n > 0; n--) { const k = take(), c = take(); if (k < N) caps[k] = c; }
    from = { board: "", layout: "", caps, travelUm };
  }
  if (o.qs && u[i] === 0x51) { i++; o.qs.pairs = [0, 1, 2, 3].map(() => [take(), take()]); }
  if (u[i] === 0x41) { i++; o.adjust = take() === 1; }
  return { kind: "profile", ...normalise(o), ...(from && { from }) };
}

const b64url = (u) => { let t = ""; for (const x of u) t += String.fromCharCode(x); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function squeeze(u, back) {
  const S = back ? DecompressionStream : CompressionStream;
  const st = new Blob([u]).stream().pipeThrough(new S("deflate-raw"));
  return new Uint8Array(await new Response(st).arrayBuffer());
}
export async function toCode(o, keys) { return CODE_PREFIX + b64url(await squeeze(pack(o, keys), false)); }
export async function fromCode(text) {
  const s = String(text || "").trim().replace(/\s+/g, "");
  if (!s.startsWith(CODE_PREFIX)) throw new Error(`A share code starts with ${CODE_PREFIX}`);
  let u;
  try { u = await squeeze(unb64url(s.slice(CODE_PREFIX.length)), true); } catch { throw new Error("This share code is damaged. Copy all of it again."); }
  return unpack(u);
}

// Advanced keys other than SOCD and full press (they have their own lines),
// in words: "Caps: tap Esc, hold Ctrl"
function akWords(b, { keyName, label }) {
  const a = decodeAk(b), where = `${keyName(a.key)}${a.layer ? ` (${a.layer === 1 ? "Fn" : "layer " + a.layer})` : ""}`;
  const kc = (c) => label(c) || `code ${c}`;
  if (a.type === AK.TAP_HOLD) return `${where}: tap ${kc(a.tap)}, hold ${kc(a.hold)}`;
  if (a.type === AK.TOGGLE) return `${where}: tap to keep ${kc(a.keycode)} down`;
  if (a.type === AK.MACRO) return `${where}: a macro`;
  if (a.type === AK.TAP_DANCE) return `${where}: tap dance`;
  if (a.type === AK.DKS) return `${where}: Dynamic Keystroke`;
  if (a.type === AK.NULL_BIND) return `${where} + ${keyName(a.other)}: Null Bind (layer ${a.layer})`;
  return "";
}
const otherAks = (list, w) => (list || []).filter((b) => b[2] !== AK.NONE && !(b[2] === AK.NULL_BIND && b[0] === 0) && !isFullPress(b)).map((b) => akWords(b, w)).sort();

// `o` as it can go over `cur`: on its switch curve, a macro key only with its
// steps, Quick Stop on the slots that hold its pairs here (pairs: this
// keyboard's). left: what can't go on, [{ macro: key } or { quickStop: pair }]
function ready(o, cur, pairs = cur.qs?.pairs) {
  o = toCurve(o, cur.sw);
  const left = [], known = o.macros && cur.macros;
  if (o.ak && cur.ak) o = { ...o, ak: o.ak.map((b, i) => {
    if (!(b[2] === AK.MACRO || b[2] === AK.TAP_DANCE) || (!known && same(b, cur.ak[i] && [...cur.ak[i]]))) return b;   // the same key, already here
    if (known && stepsThere(b, o.macros)) return b;
    left.push({ macro: b[1] });
    return EMPTY_AK();
  }) };
  if (o.qs?.pairs && pairs) {
    let mask = 0;
    o.qs.pairs.forEach((p, i) => {
      if (!((o.qs.mask >> i) & 1)) return;
      const at = p ? (pairs[i] && samePair(pairs[i], p) ? i : pairs.findIndex((q) => q && samePair(q, p))) : pairs[i] ? -1 : i;
      if (at >= 0) mask |= 1 << at; else if (p) left.push({ quickStop: p });
    });
    o = { ...o, qs: { ...o.qs, mask, pairs } };
  }
  return { o, left };
}
// Rapid Trigger + (4.0) as a keyboard can have it: on `slots` keys of a profile
// at once (8, 2 on a small chip, 0: its firmware has none). The lowest keys
// keep it, the ones the keyboard itself would pick. -> [the profile, the keys
// it comes off]
export function fitRtPlus(p, slots) {
  let n = 0;
  const off = [], soul = p.soul.map((s, k) => (s.rtPlus && n++ >= slots ? (off.push(k), { ...s, rtPlus: false }) : s));
  return off.length ? [{ ...p, soul }, off] : [p, off];
}
// Are all steps a macro key or tap dance runs in the file? (a step past the
// keyboard's last one ends a macro)
function stepsThere(b, macros) {
  const seen = new Set(), todo = b[2] === AK.MACRO ? [b[3]] : [...b.slice(3, 7)];
  while (todo.length) {
    const n = todo.pop();
    if (n >= NUM_MACRO_NODES || seen.has(n)) continue;
    if ((n + 1) * MACRO_NODE_SIZE > macros.length) return false;
    seen.add(n); todo.push(macros[n * MACRO_NODE_SIZE + 3]);
  }
  return true;
}
// The pairs a whole-keyboard restore leaves on it: the backup's, unless some
// profile here is not in it and still goes by the pairs of now
const pairsAfter = (o, cur) => (o.pairs && cur.pairs && o.profiles.length >= cur.profiles.length ? o.pairs : cur.pairs);
const leftOut = (cur, next) => (next.kind === "keyboard" ? next.profiles.slice(0, cur.profiles.length).flatMap((p, i) => ready(p, cur.profiles[i], pairsAfter(next, cur)).left) : ready(next, cur).left);
// ...in words, one sentence each
function leftWords(left, { keyName }) {
  const macros = [...new Set(left.filter((x) => x.macro !== undefined).map((x) => keyName(x.macro)))];
  const stops = [...new Set(left.filter((x) => x.quickStop).map((x) => x.quickStop.map(keyName).join(" + ")))];
  const other = left.filter((x) => x.macro === undefined && !x.quickStop).length;
  return [
    other && `${other} SOCD pair or full-press key could not go on (a key already has another advanced key).`,
    macros.length && `The macro on ${macros.join(", ")} is left out: its steps are missing.`,
    stops.length && `Quick Stop stays off for ${stops.join(", ")}: ${stops.length === 1 ? "that is not one of" : "those are not among"} the pairs on this keyboard.`,
  ].filter(Boolean);
}

// What loading `next` over `cur` would change, in plain words. pairs: the
// pairs this keyboard has when it is on (Quick Stop goes by them)
export function describeChanges(cur, next, words, pairs = cur.qs?.pairs) {
  next = ready(next, cur, pairs).o;
  const { keyName, label, mm } = words;
  const out = [];
  const list = (ks) => ks.slice(0, 6).map(keyName).join(", ") + (ks.length > 6 ? ` and ${ks.length - 6} more` : "");
  const keys = [...Array(next.keys).keys()];
  const ap = keys.filter((k) => cur.act[k].point !== next.act[k].point);
  if (ap.length) out.push(`Actuation on ${ap.length} key${ap.length === 1 ? "" : "s"} (${list(ap)}), for example ${keyName(ap[0])} ${mm(cur.act[ap[0]].point)} → ${mm(next.act[ap[0]].point)}`);
  const rt = keys.filter((k) => ["rtDown", "rtUp", "continuous"].some((f) => cur.act[k][f] !== next.act[k][f]));
  if (rt.length) out.push(`Rapid Trigger on ${rt.length} key${rt.length === 1 ? "" : "s"} (${list(rt)})`);
  const modeOf = (s) => (s.ultra ? "Ultra Click" : s.intent ? "Intent Trigger" : "actuation point");
  const md = keys.filter((k) => modeOf(cur.soul[k]) !== modeOf(next.soul[k]));
  if (md.length) out.push(`How a press fires on ${md.length} key${md.length === 1 ? "" : "s"} (${list(md)}), for example ${keyName(md[0])}: ${modeOf(cur.soul[md[0]])} → ${modeOf(next.soul[md[0]])}`);
  const rest = ({ rtPlus, ...s }) => JSON.stringify(s);
  const sk = keys.filter((k) => !md.includes(k) && rest(cur.soul[k]) !== rest(next.soul[k]));
  if (sk.length) out.push(`Intent Trigger numbers, dead zones or Key Print on ${sk.length} key${sk.length === 1 ? "" : "s"} (${list(sk)})`);
  // Rapid Trigger + (4.0): the keys it goes on, and the keys it comes off
  const plusOn = keys.filter((k) => next.soul[k].rtPlus && !cur.soul[k].rtPlus), plusOff = keys.filter((k) => !next.soul[k].rtPlus && cur.soul[k].rtPlus);
  if (plusOn.length) out.push(`Rapid Trigger + on for ${list(plusOn)}`);
  if (plusOff.length) out.push(`Rapid Trigger + off for ${list(plusOff)}`);
  const pairText = (x) => `${keyName(x.a)} + ${keyName(x.b)}`;
  const two = (x) => [x.a, x.b], wins = (x) => (x.mode === SOCD.FIRST ? x.a : x.mode === SOCD.SECOND ? x.b : null);   // the key that always wins
  const gone = cur.socd.filter((x) => !next.socd.some((y) => samePair(two(x), two(y))));
  const added = next.socd.filter((y) => !cur.socd.some((x) => samePair(two(x), two(y)) && (wins(x) === null ? x.mode === y.mode : wins(x) === wins(y))));
  if (gone.length) out.push(`SOCD removed from ${gone.map(pairText).join(", ")}`);
  if (added.length) out.push(`SOCD set on ${added.map((x) => pairText(x) + (wins(x) === null ? "" : ` (${keyName(wins(x))} wins)`)).join(", ")}`);
  let km = 0, ex = "";
  next.keymap.forEach((l, li) => l.forEach((c, k) => { if (cur.keymap[li] && cur.keymap[li][k] !== c) { km++; if (!ex) ex = `${keyName(k)}${li ? ` (${li === 1 ? "Fn" : "layer " + li})` : ""} → ${label(c) || "nothing"}`; } }));
  if (km) out.push(`Keymap: ${km} key${km === 1 ? "" : "s"}, for example ${ex}`);
  const onOff = (v) => (v ? "on" : "off");
  const flip = (name, a, b) => { if (a !== null && a !== undefined && b !== null && b !== undefined && a !== b) out.push(`${name} ${onOff(a)} → ${onOff(b)}`); };
  flip("Lowest point mode", cur.lowest, next.lowest);
  flip("Every key adjusts itself", cur.adjust, next.adjust);
  flip("Neighbour guard", cur.guard, next.guard);
  if (next.qs && cur.qs) {
    const on = (mask, list) => [0, 1, 2, 3].filter((i) => (mask >> i) & 1 && (!list || list[i])).map((i) => (list ? [...list[i]].sort((x, y) => x - y) : [i]));
    const now = on(cur.qs.mask, cur.qs.pairs), then = on(next.qs.mask, pairs);
    if (!same(now.map(String).sort(), then.map(String).sort()) || (then.length && next.qs.ms !== cur.qs.ms)) out.push(`Quick Stop ${then.length ? `on (${next.qs.ms} ms)${pairs ? ` for ${then.map((p) => p.map(keyName).join(" + ")).join(", ")}` : ""}` : "off"}`);
  }
  if (cur.qs && JSON.stringify(cur.multi) !== JSON.stringify(next.multi)) out.push(`Multi-tap: ${next.multi.length ? next.multi.map((m) => `${keyName(m.key)} ×${m.count}`).join(", ") : "none"}`);
  if (cur.qs && JSON.stringify(cur.full) !== JSON.stringify(next.full)) out.push(`Full press: ${next.full.length ? next.full.map((f) => `${keyName(f.key)} adds ${label(f.adds)}`).join(", ") : "none"}`);
  // format 2
  if (next.ak && cur.ak) {
    const a = otherAks(cur.ak, words), b = otherAks(next.ak, words);
    const add = b.filter((x) => !a.includes(x)), rem = a.filter((x) => !b.includes(x));
    if (add.length || rem.length) out.push(`Two jobs on one key and other advanced keys: ${[...add.map((x) => "set " + x), ...rem.map((x) => "removed " + x)].join("; ")}`);
  }
  if (next.macros && cur.macros && !same(next.macros.slice(0, cur.macros.length), cur.macros.slice(0, next.macros.length))) out.push("Macro steps");
  if (next.tick !== null && cur.tick !== null && cur.tick !== undefined && next.tick !== cur.tick) out.push(`Tick rate ${cur.tick} → ${next.tick}`);
  if (next.gamepad && cur.gamepad && !same(next.gamepad, cur.gamepad)) out.push("Gamepad buttons and options");
  flip("Echo Guard", cur.echo, next.echo);
  const deep = next.floor && cur.floor !== null && cur.floor !== undefined && next.floorUnits;
  if (deep && !cur.floor) out.push(`Depth floor off → on (${mm(deep)})`);
  else if (deep && cur.floorUnits && deep !== cur.floorUnits) out.push(`Depth floor ${mm(cur.floorUnits)} → ${mm(deep)}`);
  else flip("Depth floor", cur.floor, next.floor);
  if (next.learn && cur.learn && !same(next.learn, cur.learn)) out.push(`Live learning: ${next.learn.locked ? "locked" : "learning"}, trim ${next.learn.trim > 0 ? "+" : ""}${next.learn.trim}`);
  return out;
}

// What a whole-keyboard restore would change: [{ title, lines }]
export function describeKeyboard(cur, next, words) {
  const groups = next.profiles.map((p, i) => ({ title: `Profile ${i + 1}`, lines: describeChanges(cur.profiles[i], p, words, pairsAfter(next, cur)) }));
  const lines = [], to = pairsAfter(next, cur);
  if (!same(to, cur.pairs)) lines.push(`The pairs for Key Print's advice and Quick Stop: ${to.filter(Boolean).map((p) => p.map(words.keyName).join(" + ")).join(", ") || "none"}`);
  const L = next.light, C = cur.light;
  if (L && C) {
    if (!same(L.rgb, C.rgb)) lines.push("Lighting effect, colour, brightness or speed");
    if (L.keyColors && C.keyColors) { const n = L.keyColors.filter((c, k) => k < C.keyColors.length && !same(c, C.keyColors[k])).length; if (n) lines.push(`Colours of ${n} key${n === 1 ? "" : "s"}`); }
    if (L.caps && C.caps && !same(L.caps, C.caps)) lines.push("Caps Lock light colour");
    if (L.layerColors && C.layerColors && !same(L.layerColors.slice(0, C.layerColors.length), C.layerColors.slice(0, L.layerColors.length))) lines.push("Layer light colours");
    if (L.idle !== null && C.idle !== null && L.idle !== C.idle) lines.push(`Lights off after ${L.idle ? L.idle + " min" : "never"}`);
  }
  if (next.rtPlusOptions != null && cur.rtPlusOptions != null && next.rtPlusOptions !== cur.rtPlusOptions) lines.push(`Rapid Trigger +: off the floor only ${next.rtPlusOptions & 1 ? "on" : "off"}`);
  if (next.options !== null && cur.options !== null && ((next.options ^ cur.options) & OPT.XINPUT)) lines.push(`Controller ${next.options & OPT.XINPUT ? "on" : "off"} (the keyboard restarts once)`);
  if (next.options !== null && cur.options !== null && ((next.options ^ cur.options) & ~(POLL_BITS | OPT.XINPUT) & 0xffff)) lines.push("Keyboard options (Windows key lock, Mac keyboard, Caps Word, status lights). The polling rate stays as it is");
  groups.push({ title: "Whole keyboard", lines });
  return groups.filter((g) => g.lines.length);
}

// Write `o` onto profile p (cur = what is on it now, from collect()).
// Returns what could not go on (ready() above, and format 1 SOCD pairs and
// full-press keys). whole: every profile gets one from the same backup
export async function applyProfile(kb, p, o, cur, { gameKeys, v208, whole = false }) {
  const skipped = [], can = ready(o, cur);
  o = can.o; skipped.push(...can.left);
  await kb.setActuations(p, 0, o.act);
  await kb.setSoulKeys(p, 0, o.soul);
  for (let l = 0; l < Math.min(o.layers, cur.keymap.length); l++)
    for (let k = 0; k < o.keys; k++) if (cur.keymap[l][k] !== o.keymap[l][k]) await kb.setKey(p, l, k, o.keymap[l][k]);
  if (o.ak && cur.ak) {
    // Format 2: every advanced key slot as it was saved. Slots that change
    // are cleared first, then the macro steps go on, then the new keys (a
    // macro key never points at steps that are not there yet)
    const want = cur.ak.map((_, i) => o.ak[i] || EMPTY_AK());
    const diff = want.map((b, i) => i).filter((i) => !same(want[i], cur.ak[i]));
    for (const i of diff) if (cur.ak[i][2] !== AK.NONE) await kb.setAdvancedKey(p, i, new Uint8Array(AK_SIZE));
    if (o.macros && cur.macros) {
      const want = cur.macros.map((_, i) => (i < o.macros.length ? o.macros[i] : EMPTY_NODE[i % 4]));
      let a = -1, z = -1;
      for (let n = 0; n < want.length / 4; n++) if (!same(want.slice(n * 4, n * 4 + 4), cur.macros.slice(n * 4, n * 4 + 4))) { if (a < 0) a = n; z = n; }
      if (a >= 0) await kb.setMacros(p, Uint8Array.from(want.slice(a * 4, (z + 1) * 4)), a);
    }
    for (const i of diff) if (want[i][2] !== AK.NONE) await kb.setAdvancedKey(p, i, Uint8Array.from(want[i]));
  } else {
    // Format 1 (and share codes): SOCD pairs and full press only; other
    // advanced keys on the keyboard stay
    let aks = gameKeys ? await kb.advancedKeys(p) : [];
    // full-press keys made here come off first (a key with one can't be in a SOCD pair)
    for (let i = 0; i < aks.length; i++) if (isFullPress(aks[i])) { await kb.setAdvancedKey(p, i, new Uint8Array(12)); aks[i] = new Uint8Array(12); }
    for (const x of cur.socd) if (!o.socd.some((y) => samePair([x.a, x.b], [y.a, y.b]))) await kb.socdSet(p, x.a, x.b, 0);
    for (const y of o.socd) { const r = await kb.socdSet(p, y.a, y.b, y.mode, true); if (r.result !== 0) skipped.push(y); }
    if (gameKeys) {
      aks = await kb.advancedKeys(p);
      for (const f of o.full) {
        const i = aks.findIndex((b) => b[2] === AK.NONE);
        if (i < 0 || aks.some((b) => b[0] === 0 && b[1] === f.key && b[2] !== AK.NONE)) { skipped.push(f); continue; }
        const own = o.keymap[0][f.key], b = new Uint8Array(12);
        b.set([0, f.key, AK.DKS, own, f.adds, 0, 0, FP_PRESS, FP_ADD, 0, 0, f.depth]);
        await kb.setAdvancedKey(p, i, b); aks[i] = b;
      }
    }
  }
  if (gameKeys) {
    if (o.qs) await kb.setQuickStop(p, o.qs.mask, o.qs.ms);
    await kb.setMultiTap(p, o.multi);
    if (o.lowest !== null) await kb.setLowest(p, o.lowest);
  }
  if (v208 && o.guard !== null) await kb.setNeighbourGuard(p, o.guard);
  const has = (f) => o[f] !== null && o[f] !== undefined && cur[f] !== null && cur[f] !== undefined && !same(o[f], cur[f]);
  if (has("tick")) await kb.setTickRate(p, o.tick);
  if (has("gamepad")) {
    if (!same(o.gamepad.buttons, cur.gamepad.buttons)) await kb.setGamepadButtons(p, o.gamepad.buttons);
    if (!same(o.gamepad.options, cur.gamepad.options)) await kb.setGamepadOptions(p, o.gamepad.options);
  }
  if (has("echo")) await kb.setEchoGuard(p, o.echo);
  if (has("floor") || (o.floor && has("floorUnits"))) {
    // Its depth is one number for every profile: one profile alone does not
    // change it under another that has the floor on
    const now = o.floor ? await kb.proof() : null, others = now && now.floorBits & ~(1 << p);
    await kb.setDepthFloor(p, o.floor, o.floor ? (o.floorUnits && (whole || !others) ? o.floorUnits : now.floorUnits) : 0);
  }
  if (has("learn")) await kb.setLearn(p, o.learn.locked, o.learn.trim);
  // 2.18: only where it is in the backup and this firmware can (cur.adjust is null where it can't)
  if (has("adjust")) await kb.setAdjust(p, o.adjust);
  return skipped;
}

// Write a whole-keyboard backup (cur = collectKeyboard() of now)
export async function applyKeyboard(kb, o, cur, caps) {
  const skipped = [], pairs = pairsAfter(o, cur), whole = o.profiles.length >= cur.profiles.length;
  if (!same(pairs, cur.pairs)) await kb.pairs(pairs);
  for (let p = 0; p < o.profiles.length && p < cur.profiles.length; p++) {
    const now = cur.profiles[p];
    skipped.push(...(await applyProfile(kb, p, o.profiles[p], { ...now, qs: now.qs && { ...now.qs, pairs } }, { ...caps, whole })));
  }
  const L = o.light, C = cur.light;
  if (L && C) {
    if (!same(L.rgb, C.rgb)) await kb.setRgb(L.rgb);
    if (L.keyColors && C.keyColors && !same(L.keyColors.slice(0, C.keyColors.length), C.keyColors)) await kb.setKeyColors(L.keyColors.slice(0, C.keyColors.length));
    if (L.caps && C.caps && !same(L.caps, C.caps)) await kb.setRgbCaps(L.caps);
    if (L.layerColors && C.layerColors) for (let l = 0; l < Math.min(L.layerColors.length, C.layerColors.length); l++) if (!same(L.layerColors[l], C.layerColors[l])) await kb.setRgbLayer(l + 1, L.layerColors[l]);
    if (L.idle !== null && C.idle !== null && L.idle !== C.idle) await kb.setRgbIdle(L.idle);
  }
  // the polling rate stays as it is: a change would take the keyboard off USB for a moment
  if (o.options !== null && cur.options !== null) {
    const want = (o.options & ~POLL_BITS & 0xffff) | (cur.options & POLL_BITS);
    if (want !== cur.options) await kb.setOptions(want);
  }
  if (o.rtPlusOptions != null && cur.rtPlusOptions != null && o.rtPlusOptions !== cur.rtPlusOptions) await kb.setRtPlusOptions(o.rtPlusOptions & 1);
  return skipped;
}

addStyle("f8-share", `
  #sharebox textarea { width:100%; min-height:64px; background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:8px; font:12px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace; word-break:break-all; resize:vertical; }
  #sharebox input[type=text] { flex:1; min-width:200px; width:auto; background:#0f1218; color:var(--text, #e8eaf0); border:1px solid var(--line, #2a2f3a); border-radius:6px; padding:7px 9px; font:inherit; }
  #shpreview .f8-list li { margin:2px 0; }
  #shpreview h5 { margin:10px 0 0; font-size:13px; }
  #sharebox .shcopy select { width:auto; }
  #sharebox ul.kept { list-style:none; margin:0; padding:0; }
  #sharebox ul.kept li { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:6px 0; border-top:1px solid var(--line, #2a2f3a); }
  #sharebox ul.kept li:first-child { border-top:0; }
  #sharebox ul.kept small { color:var(--dim, #9aa3b2); margin-left:8px; font-size:13px; }
`);

export function createShare(ctx, { kept = null, boards = async () => ({}) } = {}) {
  const { $ } = ctx;
  const box = $("sharebox");
  // pending: what the preview would put on, make(cur): the same for what is on
  // the keyboard by then; undo: how to go back
  let pending = null, undo = null;
  // One at a time with the page's saves and profile changes (index.html)
  const inTurn = ctx.inTurn || ((f) => f());
  const caps = () => ({ N: ctx.N, layers: ctx.BOARD.numLayers, gameKeys: ctx.gameKeys, v207: ctx.v207, v208: ctx.v208, echoGuard: ctx.echoGuard, proof: ctx.proof, rtPlus: !!ctx.rtPlus, numProfiles: ctx.numProfiles || 1 });
  const here = () => ({ N: ctx.N, layers: ctx.BOARD.numLayers, numProfiles: ctx.numProfiles || 1, layout: layoutOf(ctx.BOARD), name: ctx.kbName, caps: ctx.BOARD.defaultKeymap[0].slice(0, ctx.N), def: ctx.BOARD.defaultKeymap, travelUm: ctx.travelUm });
  const words = () => ({ keyName: ctx.keyName, label: (c) => ctx.label(c) || (c === 42 ? "Space" : ""), mm: (u) => ctx.toMm(u, ctx.travelUm).toFixed(2) + " mm" });
  const meta = (extra = {}) => ({ board: ctx.kbName || ctx.BOARD.name, layout: layoutOf(ctx.BOARD), caps: here().caps, travel: ctx.travelUm, ...extra, saved: new Date().toISOString() });
  const profOpts = () => [...Array(ctx.numProfiles || 1).keys()].map((p) => `<option value="${p}">${p + 1}</option>`).join("");

  function render() {
    if (!box) return;
    if (!ctx.kb) { box.innerHTML = ""; return; }
    const P = ctx.numProfiles || 1;
    const open = new Set([...box.querySelectorAll("details[data-fold][open]")].map((d) => d.dataset.fold));
    box.innerHTML = `<h4>Back up and share</h4>
      <p class="note" style="margin:0 0 8px">${kept ? "Soul HE keeps copies by itself: when you change something, and before an update or a reset." : "Keep every setting in a file. Load it back any time, with a preview first."}</p>
      ${kept ? `<div id="shkept"></div>` : ""}
      <div class="row"${kept ? ` style="margin-top:12px"` : ""}><button id="shall"${kept ? "" : ` class="primary"`}>Back up the whole keyboard</button><button id="shsave">Save profile <span class="profnum">${ctx.profile + 1}</span></button>
        <input type="file" id="shfile" accept=".json,application/json" class="hidden"><button id="shload">Load a file…</button>${kept?.folder && ctx.desktop?.openFolder ? `<button id="shfolder" class="ghost">Open the folder</button>` : ""}</div>
      ${P > 1 ? `<div class="row shcopy" style="margin-top:8px"><label for="shfrom" style="width:auto">Copy profile</label><select id="shfrom" aria-label="Copy from profile">${profOpts()}</select>
        <label for="shto" style="width:auto">onto profile</label><select id="shto" aria-label="Copy onto profile">${profOpts()}</select><button id="shcopyp">Copy…</button></div>` : ""}
      <div id="shpreview"></div>
      <details class="tuck" id="shcodefold" data-fold="shcode"><summary>Send a friend a short code</summary>
        <p class="note">The code carries profile <span class="profnum">${ctx.profile + 1}</span>'s key settings, SOCD, game keys and keymap. Tap-hold, toggle, macros, gamepad and lighting need a file.</p>
        <div class="row"><button id="shmake">Make a share code</button></div>
        <div id="shcodebox" class="hidden"><textarea id="shcode" readonly aria-label="Share code"></textarea><div class="row" style="margin-top:6px"><button class="small" id="shcopy">Copy</button><span class="note" style="margin:0" id="shcodenote"></span></div></div>
        <div class="row" style="margin-top:8px"><input type="text" id="shpaste" placeholder="Paste a share code (${CODE_PREFIX}…)" aria-label="Share code to load"><button id="shcheck">Check it</button></div>
      </details>
      <details class="tuck" id="shwhat" data-fold="shwhat"><summary>What is in a backup</summary><p class="note">Every profile: actuation and Rapid Trigger${ctx.rtPlus ? " (and the keys that have Rapid Trigger +)" : ""}, how each key fires, dead zones, the keymap, SOCD pairs, game keys, tap-hold and toggle keys,
        macros and other advanced keys, Lowest point mode${ctx.adjusts ? ", whether every key adjusts itself" : ""}${ctx.v208 ? ", neighbour guard" : ""}${ctx.echoGuard ? ", Echo Guard" : ""}, gamepad buttons and the tick rate. The whole-keyboard backup also keeps the lighting and the keyboard options.
        Not kept: calibration (it belongs to this keyboard's switches) and the polling rate. On a keyboard with other keys every setting goes to the same key; keys it doesn't have are left out. Files and codes from older versions still load.</p></details>
      <div class="f8-undo ${undo ? "" : "hidden"}" id="shundorow"><button id="shundo">Undo</button><span class="note">${esc(undo?.what || "")}</span></div>`;
    box.querySelectorAll("details[data-fold]").forEach((d) => { d.open = open.has(d.dataset.fold); });
    $("shall").addEventListener("click", saveAll);
    $("shfolder")?.addEventListener("click", () => ctx.desktop.openFolder("backups"));
    paintKept();
    $("shsave").addEventListener("click", saveFile);
    $("shmake").addEventListener("click", makeCode);
    $("shcopy").addEventListener("click", copyCode);
    $("shload").addEventListener("click", () => { $("shfile").value = ""; $("shfile").click(); });
    $("shfile").addEventListener("change", async () => {
      const f = $("shfile").files[0];
      if (f) preview(() => f.text().then(fromJson), `the file ${f.name}`);
    });
    $("shcheck").addEventListener("click", () => preview(() => fromCode($("shpaste").value), "the share code"));
    $("shundo")?.addEventListener("click", doUndo);
    if ($("shfrom")) { $("shfrom").value = ctx.profile; $("shto").value = (ctx.profile + 1) % P; }
    $("shcopyp")?.addEventListener("click", copyPreview);
  }

  // The copies kept by itself (autobackup.mjs): one press puts one back
  function paintKept() {
    if (!kept || !$("shkept")) return;
    const open = new Set([...$("shkept").querySelectorAll("details[open]")].map((d) => d.dataset.fold));
    $("shkept").innerHTML = kept.html();
    $("shkept").querySelectorAll("details").forEach((d) => { d.open = open.has(d.dataset.fold); });
    $("shkept").querySelectorAll("[data-kept]").forEach((b) => b.addEventListener("click", () => putBack(b.dataset.kept)));
  }
  const swapped = () => new Error("The keyboard was unplugged meanwhile. Do it again when it is back");
  const say = (e) => { const t = goneWords(e); return t[0].toUpperCase() + t.slice(1) + (/^the keyboard went away$/.test(t) ? ". Plug it back in and try again." : /is damaged/.test(t) ? ". Use another copy." : "."); };
  async function putBack(name) {
    $("shkept")?.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    $("shpreview") && ($("shpreview").innerHTML = "");
    try {
      const next = await kept.read(name), kb = ctx.kb;
      ctx.status("Putting your settings back…");
      const make = (cur) => fitted(next, cur), cur = await collectKeyboard(kb, caps()), fit = await make(cur);
      if (!describeKeyboard(cur, fit.next, words()).length) return ctx.status("The keyboard already has these settings.", "ok");
      if (kb !== ctx.kb) throw swapped();
      // Other keys than here: where they went is shown first
      if (fit.moved) {
        ctx.goPage?.("board");
        await preview(async () => next, "this copy");
        if (pending) pending.back = true;
        return $("shpreview")?.scrollIntoView({ block: "nearest" });
      }
      pending = { kind: "keyboard", kb, make, back: true };
      await doImport();
    } catch (e) { ctx.status(say(e), "bad"); } finally { paintKept(); }
  }
  // Ready to go on this keyboard: as it is, or every setting moved to its key
  async function fitted(next, cur) {
    const kb = here();
    let guess = false, moved = false, notes = null;
    if (!sameKeys(next, kb)) {
      const from = await capsFor(next, boards), theirs = from.caps, travel = next.from?.travelUm || kb.travelUm;
      if (matchKeys(theirs, kb.caps).filter((k) => k >= 0).length < 8) throw new Error(`${next.from?.board ? `This was saved on ${next.from.board}. Its` : "Its"} keys don't match ${kb.name || "this keyboard"}'s, so it can't go on.`);
      const got = next.kind === "keyboard" ? moveKeyboard(next, theirs, kb, cur, travel, from.def) : moveKeys(next, theirs, kb, cur, travel, from.def);
      notes = moveNotes(next, theirs, kb.caps, from.guess);
      next = { ...got.next, from: { ...next.from, layout: "" } }; guess = from.guess; moved = true;
    }
    // a keyboard without a controller keeps its own switch (on a Keychron it must never go on: padui.mjs)
    if (!ctx.padOk && next.kind === "keyboard" && next.options !== null && cur.options !== null)
      next = { ...next, options: withOption(next.options, OPT.XINPUT, !!(cur.options & OPT.XINPUT)) };
    const problem = fitProblem(next, kb);
    if (problem) throw new Error(problem);
    // Rapid Trigger + only where this keyboard has it, on as many keys as it can watch
    const slots = ctx.rtPlus ? ctx.rtPlusSlots : 0, plusOff = [];
    const fit = (p) => { const [q, off] = fitRtPlus(p, slots); plusOff.push(...off); return q; };
    next = next.kind === "keyboard" ? { ...next, profiles: next.profiles.map(fit) } : fit(next);
    return { next, guess, moved, notes, plusOff: [...new Set(plusOff)], slots };
  }

  function download(text, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function saveFile() {
    try {
      const o = await collect(ctx.kb, ctx.profile, caps());
      const name = `soul-profile-${ctx.profile + 1}-${new Date().toISOString().slice(0, 10)}.json`;
      download(toJson(o, meta({ profile: ctx.profile + 1 })), name);
      ctx.status(`Profile ${ctx.profile + 1} saved as ${name}.`, "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }
  async function saveAll() {
    try {
      ctx.status("Reading every profile…");
      const o = await collectKeyboard(ctx.kb, caps());
      const name = `soul-backup-${new Date().toISOString().slice(0, 10)}.json`;
      download(toJson(o, meta()), name);
      ctx.status(`Whole keyboard (${o.profiles.length} profiles${o.light ? ", lighting" : ""}) saved as ${name}.`, "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }
  async function makeCode() {
    try {
      const code = await toCode(await collect(ctx.kb, ctx.profile, caps()), here());
      $("shcodebox").classList.remove("hidden");
      $("shcode").value = code;
      $("shcodenote").textContent = `${code.length} characters, profile ${ctx.profile + 1}.`;
      ctx.status("Share code made. Copy it and paste it anywhere.", "ok");
    } catch (e) { ctx.status(e.message, "bad"); }
  }
  async function copyCode() {
    const t = $("shcode");
    try { await navigator.clipboard.writeText(t.value); }
    catch { t.select(); document.execCommand?.("copy"); }
    $("shcodenote").textContent = "Copied.";
  }

  // The preview box: a list of changes (or groups of them) and one button
  function showPreview(title, groups, go, extra = "") {
    const n = groups.reduce((t, g) => t + g.lines.length, 0);
    const ul = (lines) => `<ul class="f8-list">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`;
    $("shpreview").innerHTML = `<div class="auto f8-box"><h4>${esc(title)}</h4>${extra}
      ${n ? `<p class="note" style="margin:0">This will change:</p>${groups.map((g) => (g.title ? `<h5>${esc(g.title)}</h5>` : "") + ul(g.lines)).join("")}`
        : `<p class="note" style="margin:0">Nothing would change: it already matches.</p>`}
      <div class="row" style="margin-top:10px">${n ? `<button class="primary" id="shgo">${esc(go)}</button>` : ""}<button id="shcancel">Cancel</button></div></div>`;
    $("shgo")?.addEventListener("click", doImport);
    $("shcancel").addEventListener("click", () => { pending = null; $("shpreview").innerHTML = ""; });
  }

  // Where the settings of a keyboard with other keys go, and what stays behind
  function movedLines(name, { out, stay, twice }, guess) {
    const said = (codes) => { const n = [...new Set(codes)].map((c) => keyCap(c)); return n.slice(0, 8).join(" ") + (n.length > 8 ? ` and ${n.length - 8} more` : ""); };
    const keys = (n) => `${n} key${n === 1 ? "" : "s"}`;
    return [`${name ? `Saved on ${esc(name)}, which` : "It comes from a keyboard that"} has other keys. Each setting goes to the same key here.`,
      out.length && `Left out, this keyboard doesn't have ${out.length === 1 ? "it" : "them"}: ${esc(said(out))}.`,
      stay.length && `${keys(stay.length)} here ${stay.length === 1 ? "isn't" : "aren't"} in it and ${stay.length === 1 ? "stays" : "stay"} as ${stay.length === 1 ? "it is" : "they are"}: ${esc(said(stay))}.`,
      twice.length && `<b>Check ${esc(said(twice))}</b>: more than one key does that, so the settings may be on the wrong one.`,
      guess && "It is an older one that doesn't name its keys, so check the list."].filter(Boolean);
  }
  const keyCap = (c) => ({ 123: "Left Ctrl", 124: "Left Shift", 125: "Left Alt", 126: "Left Win", 127: "Right Ctrl", 128: "Right Shift", 129: "Right Alt", 130: "Right Win", 0: "a key without a job", 98: "the key next to Left Shift" })[c] || words().label(c);

  async function preview(read, from) {
    try {
      const raw = await read(), whole = raw.kind === "keyboard", kb = ctx.kb, to = ctx.profile;   // where it goes: said in the title, and kept
      if (whole) ctx.status("Reading every profile…");
      const cur = whole ? await collectKeyboard(kb, caps()) : await collect(kb, to, caps());
      const { next, moved, guess, notes, plusOff, slots } = await fitted(raw, cur);
      const line = (t) => `<p class="note" style="margin:0 0 6px">${t}</p>`, name = raw.from?.board;
      const other = moved ? movedLines(name, notes, guess).map(line).join("")
        : !saysKeys(raw) ? line("It is an older one that doesn't say which key is which. The keys look the same as here, but check the list.")
        : name && name !== (ctx.kbName || ctx.BOARD.name) ? line(`Saved on ${esc(name)}. Same key order as this keyboard.`) : "";
      let less = leftWords(leftOut(cur, next), words()).map((t) => line(esc(t))).join("");
      if (plusOff.length) less += line(esc(slots ? `Rapid Trigger + stays off for ${plusOff.slice(0, 6).map(ctx.keyName).join(", ")}${plusOff.length > 6 ? ` and ${plusOff.length - 6} more` : ""}: this keyboard can have it on ${slots} keys at once.`
        : "Rapid Trigger + is left out: this keyboard's firmware does not have it."));
      const old = next.from?.format === 1 ? line("An older file: tap-hold, toggle, macros and lighting on the keyboard stay as they are.") : "";
      if (next.kind === "keyboard") {
        if (kb !== ctx.kb) throw swapped();
        pending = { kind: "keyboard", kb, make: (now) => fitted(raw, now) };
        const lessP = next.profiles.length < cur.profiles.length ? `<p class="note" style="margin:0 0 6px">It has ${next.profiles.length} profiles; the others stay as they are.</p>` : "";
        showPreview(`Restore ${from} onto the whole keyboard?`, describeKeyboard(cur, next, words()), "Restore everything", other + lessP + less);
        ctx.status("");
      } else {
        // The depth floor is as deep in every profile: another that uses it keeps its depth
        const deep = toCurve(next, cur.sw).floorUnits, stays = next.floor && deep && cur.floorUnits && deep !== cur.floorUnits && (await kb.proof()).floorBits & ~(1 << to);
        if (stays) less += line(`The depth floor stays at ${words().mm(cur.floorUnits)}: another profile uses it too.`);
        if (kb !== ctx.kb) throw swapped();
        if (to !== ctx.profile) throw new Error("The profile changed while this was read. Load it again.");
        pending = { kind: "profile", kb, make: (now) => fitted(raw, now), profile: to };
        showPreview(`Load ${from} onto profile ${to + 1}?`, [{ lines: describeChanges(cur, stays ? { ...next, floorUnits: null } : next, words()) }], `Put it on profile ${to + 1}`, other + old + less);
      }
    } catch (e) { pending = null; ctx.status(""); $("shpreview").innerHTML = `<p class="note f8-old">${esc(say(e))}</p>`; }
  }

  async function copyPreview() {
    const from = +$("shfrom").value, to = +$("shto").value;
    if (from === to) { $("shpreview").innerHTML = `<p class="note f8-old">Pick two different profiles.</p>`; return; }
    try {
      const kb = ctx.kb, next = await collect(kb, from, caps()), cur = await collect(kb, to, caps());
      if (kb !== ctx.kb) throw swapped();
      pending = { kind: "profile", kb, make: async () => ({ next: await collect(kb, from, caps()) }), profile: to, copy: from };
      showPreview(`Copy profile ${from + 1} onto profile ${to + 1}?`, [{ lines: describeChanges(cur, next, words()) }], `Copy onto profile ${to + 1}`,
        `<p class="note" style="margin:0 0 6px">Profile ${to + 1} becomes the same as profile ${from + 1}. Profile ${from + 1} doesn't change.</p>`);
    } catch (e) { pending = null; ctx.status(""); $("shpreview").innerHTML = `<p class="note f8-old">${esc(say(e))}</p>`; }
  }

  async function doImport() {
    const p = pending;
    if (!p) return;
    let safe = false, skipped = [], flip = null, began = false;
    try {
      const went = await inTurn(async () => {
        if (pending !== p) return false;
        // A copy of what is on it now first (Undo is gone once the program is closed)
        safe = !!kept && (await kept.before(p.kind === "keyboard" ? "restore" : "auto")) === true;
        if (kept && !safe && p.kind === "keyboard" && !confirm("A copy of what is on the keyboard now could not be saved. Undo works until you close the program, but not after that.\n\nGo on anyway?")) {
          pending = null; $("shpreview") && ($("shpreview").innerHTML = "");
          ctx.status("Nothing was changed.");
          return false;
        }
        // what is on it now: something may have been changed since the preview
        const kb = p.kb;
        if (kb !== ctx.kb) throw swapped();
        // one that stopped half way, and now again: Undo still goes back to before the first
        const back = (kind, cur, profile) => ({ id: ctx.kbId, kind, profile, half: true, data: undo?.half && undo.id === ctx.kbId && undo.kind === kind && undo.profile === profile ? undo.data : cur });
        if (p.kind === "keyboard") {
          ctx.status("Restoring every profile…");
          const cur = await collectKeyboard(kb, caps()), { next } = await p.make(cur);
          began = true; undo = { ...back("keyboard", cur), what: "Puts the whole keyboard back to how it was before the restore." };
          skipped = await applyKeyboard(kb, next, cur, caps());
          flip = [next.options, cur.options];
        } else {
          const cur = await collect(kb, p.profile, caps()), { next } = await p.make(cur);
          began = true; undo = { ...back("profile", cur, p.profile), what: `Puts profile ${p.profile + 1} back to how it was.` };
          skipped = await applyProfile(kb, p.profile, next, cur, caps());
        }
        return true;
      });
      if (!went) return;
      // (not in the turn: a keyboard that connects again waits for that)
      if (flip) await restartIfSwitched(...flip);
      await inTurn(async () => { if (flip) await ctx.afterRestore?.(); await ctx.loadProfile(); });
      pending = null; undo.half = false;
      render();
      const what = p.back ? "Your settings are back on the keyboard." : p.kind === "keyboard" ? "Backup restored onto the whole keyboard." : p.copy !== undefined ? `Profile ${p.copy + 1} copied onto profile ${p.profile + 1}.` : `Loaded onto profile ${p.profile + 1}.`;
      ctx.status(`${what}${leftWords(skipped, words()).map((t) => " " + t).join("")} Press Undo to go back.`, "ok");
    } catch (e) {
      // half of it may be on: Undo is there for that
      if (!began) ctx.status(`Not loaded: ${say(e)} Nothing was changed.`, "bad");
      else ctx.status(`Loading stopped: ${goneWords(e)}. ${ctx.kb ? "Press Undo" : "Plug the keyboard back in, then press Undo"} to go back to how it was.${safe ? " If you close the program first, the copy from before is in this list." : ""}`, "bad");
      if (ctx.kb) { pending = null; await inTurn(ctx.loadProfile).catch(() => {}); render(); }
    }
  }
  // The controller switched on or off: it takes effect after a restart
  async function restartIfSwitched(a, b) {
    if (a === null || b === null || !((a ^ b) & OPT.XINPUT) || !ctx.restartPad) return;
    ctx.status("Restarting the keyboard…");
    if (!(await ctx.restartPad())) throw new Error("The keyboard hasn't come back. Unplug it and plug it back in.");
  }
  async function doUndo() {
    const u = undo, whole = u?.kind === "keyboard";
    if (!u) return;
    try {
      let now = null;
      await inTurn(async () => {
        if (whole) await applyKeyboard(ctx.kb, u.data, now = await collectKeyboard(ctx.kb, caps()), caps());
        else await applyProfile(ctx.kb, u.profile, u.data, await collect(ctx.kb, u.profile, caps()), caps());
      });
      if (whole) await restartIfSwitched(u.data.options, now.options);
      await inTurn(async () => {
        if (whole) await ctx.afterRestore?.();
        // Read it back: Undo stays until all of it is
        const off = whole ? describeKeyboard(await collectKeyboard(ctx.kb, caps()), u.data, words()).flatMap((g) => g.lines) : describeChanges(await collect(ctx.kb, u.profile, caps()), u.data, words());
        if (off.length) { await ctx.loadProfile(); throw new Error(`not everything went back (${off[0]}${off.length > 1 ? ` and ${off.length - 1} more` : ""}). Press Undo again.`); }
        undo = null;
        await ctx.loadProfile();
      });
      render();
      ctx.status(whole ? "Restore undone. The keyboard is back to how it was." : `Undone. Profile ${u.profile + 1} is back to how it was.`, "ok");
    } catch (e) { ctx.status(`Undo failed: ${goneWords(e)}.${/Press Undo/.test(e.message) ? "" : ctx.kb ? " Press Undo again." : " Plug the keyboard back in, then press Undo again."}`, "bad"); }
  }

  return {
    paintKept, putBack,
    connect() { pending = null; if (undo && undo.id !== ctx.kbId) undo = null; render(); },
    refresh() {
      if (!box) return;
      if (!box.firstChild) return render();
      box.querySelectorAll(".profnum").forEach((e) => { e.textContent = ctx.profile + 1; });
      if (pending && pending.kind === "profile" && pending.copy === undefined && pending.profile !== ctx.profile) { pending = null; $("shpreview").innerHTML = ""; }
    },
  };
}
