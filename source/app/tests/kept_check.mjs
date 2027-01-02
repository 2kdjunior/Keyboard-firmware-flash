// 3.0 backups: files and share codes that Soul HE 2.22 and 2.28 made
// themselves (fixtures/backup_2x.json) load; codes made now carry which key is
// which where 2.x doesn't look; a backup goes onto a keyboard of another size
// or order with every setting on the same key; which copies are kept and
// which commands count as a change. usage: node kept_check.mjs [2.28's share.mjs]
import { readFileSync } from "node:fs";
import { Keyboard, AK, SOCD, CMD } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { BOARD } from "../board.js";
import { UI_BOARDS } from "../ui/boards.mjs";
import { layoutOf, fnv } from "../kbid.mjs";
import * as S from "../share.mjs";
import { createAutoBackup, fileName, readName, tooMany, isWrite, sameSettings, untouched } from "../autobackup.mjs";
import { readStock, looksRight, stockToSoul, stockExchange, STOCK_PROTOCOL } from "../stock.mjs";
import { createRequire } from "node:module";

let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const old = JSON.parse(readFileSync(new URL("./fixtures/backup_2x.json", import.meta.url), "utf8"));
const caps68 = BOARD.defaultKeymap[0], A = 31, D = 33, CAPS = 30, SPACE = 61, SHIFT = 44;
const kc = (n) => BOARD.keycodes.find(([x]) => x === n)[1];
const boards = async () => ({ ...UI_BOARDS, own: BOARD });

// ---- made by 2.x
const f2 = S.fromJson(JSON.stringify(old.file2)), p2 = S.fromJson(JSON.stringify(old.prof2)), f1 = S.fromJson(JSON.stringify(old.file1));
const c2 = await S.fromCode(old.code), c1 = await S.fromCode(old.code222);
const here68 = { N: 68, layers: 4, numProfiles: 4, layout: layoutOf(BOARD), name: "Soul 68 HE", caps: caps68, travelUm: 4000 };
for (const [n, o] of [["2.28 whole keyboard", f2], ["2.28 profile", p2], ["2.22 profile (format 1)", f1], ["2.28 code", c2], ["2.22 code", c1]]) {
  const p = o.profiles?.[0] || o;
  ok(S.sameKeys(o, here68) && S.fitProblem(o, here68) === "" && p.act[A].point === 25 && p.keymap[0][CAPS] === 39 && p.socd[0].a === A && p.multi[0].key === SPACE, `${n}: loads as it was`, JSON.stringify([S.fitProblem(o, here68), p.act[A], p.socd]));
}
// (firmware 2.18's "every key adjusts itself" is in none of them)
ok([f2, p2, f1, c2, c1].every((o) => (o.profiles || [o]).every((p) => p.adjust === null)), "none of them says whether every key adjusts itself");
{ // onto the pretend keyboard and back: nothing left to change
  const kb = new Keyboard(fakeKeyboard(), 68), caps = { N: 68, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 };
  await kb.setAdjust(1, true);
  const before = await S.collectKeyboard(kb, caps);
  ok(!S.describeKeyboard(before, f2, { keyName: String, label: String, mm: String }).some((g) => g.lines.some((l) => /adjusts itself/.test(l))), "2.28 whole keyboard: the preview says nothing about every key adjusting itself");
  await S.applyKeyboard(kb, f2, before, caps);
  // (it has no pairs and no floor depth in it, and not whether every key adjusts itself: those stay as they are)
  const now = await S.collectKeyboard(kb, caps);
  ok(same(now.profiles.map((p) => p.adjust), [false, true, false, false]), "2.28 whole keyboard: every key adjusts itself stays as it was in each profile", JSON.stringify(now.profiles.map((p) => p.adjust)));
  now.pairs = null; now.profiles.forEach((p) => { p.floorUnits = null; p.adjust = null; });
  ok(sameSettings(now, f2), "2.28 whole keyboard: goes on exactly");
}

// ---- codes made now
const code = await S.toCode(p2, here68), back = await S.fromCode(code);
ok(same(back.from?.caps, caps68) && back.from.travelUm === 4000 && same(back.act, c2.act) && same(back.keymap, c2.keymap), `a new code says which key is which, remapped ones too (${code.length} characters, was ${old.code.length})`);
if (process.argv[2]) { const O = await import(process.argv[2]), o = await O.fromCode(code), q = await O.fromCode(old.code); ok(same(o, q), "2.28 itself reads the new code the same as its own"); }
{ // 4.0: every key adjusts itself, at the very end of a code, where older programs don't look
  const bare = S.pack(p2, here68), on = S.pack({ ...p2, adjust: true }, here68), off = S.pack({ ...p2, adjust: false }, here68);
  ok(back.adjust === null && same([...on], [...bare, 0x41, 1]) && same([...off], [...bare, 0x41, 0]), "a code says whether every key adjusts itself in two bytes after everything else; one made where the firmware can't is as it was");
  ok(S.unpack(on).adjust === true && S.unpack(off).adjust === false && S.unpack(bare).adjust === null && same({ ...S.unpack(on), adjust: null }, S.unpack(bare)), "and reads back: on, off, or not in it; the rest the same");
  ok((await S.fromCode(await S.toCode({ ...p2, adjust: true }, here68))).adjust === true && (await S.fromCode(await S.toCode({ ...p2, adjust: true }))).adjust === true, "through a code, with and without the key names");
  if (process.argv[2]) { const O = await import(process.argv[2]); ok(same(await O.fromCode(await S.toCode({ ...p2, adjust: true }, here68)), await O.fromCode(old.code)), "2.28 itself reads a code with it the same as its own"); }
}

// ---- the same number of keys, but A and D changed places
{
  const other = caps68.slice(); [other[A], other[D]] = [other[D], other[A]];
  const there = { ...here68, caps: other, layout: "other" }, kb = new Keyboard(fakeKeyboard(), 68), c = { N: 68, layers: 4, gameKeys: true, v208: true };
  ok(!S.sameKeys(back, there) && S.sameKeys(back, here68), "a new code: another key order is seen, on its own keyboard nothing moves");
  const m = S.moveKeys(back, back.from.caps, there, await S.collect(kb, 0, c), 4000).next;
  ok(m.act[D].point === 25 && m.keymap[0][D] === caps68[A] && m.socd[0].a === D && m.socd[0].b === A, "each setting goes to its own key");
  const mixed = caps68.map((_, k) => caps68[(k + 7) % 68]);
  ok(!S.sameKeys(c2, { ...here68, caps: mixed, layout: "mixed" }), "an old code without key names: its keymap tells another keyboard");
}

// ---- another size: a Keychron K10 HE (104 keys, 4.0 mm) and back
const big = UI_BOARDS["Keychron K10 HE ANSI (Soul)"], capsB = big.defaultKeymap[0], at = (c, l = capsB) => l.indexOf(c);
const toB = { N: big.numKeys, layers: big.numLayers, numProfiles: 4, layout: layoutOf(big), name: big.name, caps: capsB, travelUm: 3400 };
const mkB = () => new Keyboard(fakeKeyboard({ board: { numKeys: big.numKeys, keymap: big.defaultKeymap, pairs: big.pairs } }), big.numKeys);
const cB = { N: big.numKeys, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 };
{
  const kb = mkB(), cur = await S.collectKeyboard(kb, cB);
  ok(!S.sameKeys(f2, toB), "another keyboard is seen as one");
  const got = await S.capsFor(f2, boards);
  ok(same(got.caps, caps68) && !got.guess, "an older file's keys are known by its layout");
  const m = S.moveKeyboard(f2, got.caps, toB, cur, 4000), p = m.next.profiles[0];
  ok(S.fitProblem({ ...m.next, from: { layout: "" } }, toB) === "", "it fits", S.fitProblem({ ...m.next, from: { layout: "" } }, toB));
  ok(p.act[at(kc("KC_A"))].point === Math.round(25 * 4000 / 3400) && p.act[at(kc("KC_KP_7"))].point === cur.profiles[0].act[at(kc("KC_KP_7"))].point, "A keeps its depth in mm, a number pad key it doesn't know stays");
  ok(p.keymap[0][at(kc("KC_CAPS_LOCK"))] === 39 && p.keymap[0][at(kc("KC_KP_7"))] === kc("KC_KP_7"), "Caps still does Esc, the number pad is not blanked");
  ok(p.socd.length === 1 && p.socd[0].a === at(kc("KC_A")) && p.socd[0].b === at(kc("KC_D")) && p.multi[0].key === at(kc("KC_SPACE")), "SOCD on A and D, Multi-tap on Space");
  ok(p.ak.some((b) => b[2] === AK.TAP_HOLD && b[1] === at(kc("KC_LEFT_SHIFT"))) && m.next.light.keyColors.length === cur.light.keyColors.length, "tap-hold on Shift, a colour for every key it has");
  await S.applyKeyboard(kb, m.next, cur, cB);
  const now = await S.collectKeyboard(kb, cB);
  ok(now.profiles[0].act[at(kc("KC_A"))].point === 29 && now.profiles[0].socd.length === 1 && now.profiles[0].socd[0].mode === SOCD.LAST, "and it goes on");
  // the other way: keys this one doesn't have are left out
  const f = S.fromJson(S.toJson(now, { board: big.name, layout: layoutOf(big), caps: capsB, travel: 3400 })), kb68 = new Keyboard(fakeKeyboard(), 68), c68 = { ...cB, N: 68 };
  const g = await S.capsFor(f, async () => ({})), r = S.moveKeyboard(f, g.caps, here68, await S.collectKeyboard(kb68, c68), f.from.travelUm);
  ok(same(g, { caps: capsB, guess: false }) && r.lost > 30 && r.next.profiles[0].act[A].point === 25 && S.fitProblem({ ...r.next, from: { layout: "" } }, here68) === "", `back to 68 keys: ${r.lost} keys left out, A at 25 again`, JSON.stringify([r.lost, r.next.profiles[0].act[A]]));
  // a pair with a missing key does not go on half
  const h = S.moveKeys({ ...f.profiles[0], ak: [[0, at(kc("KC_KP_7")), AK.NULL_BIND, at(kc("KC_A")), 0, 0, 0, 0, 0, 0, 0, 0]], socd: [{ a: at(kc("KC_KP_7")), b: at(kc("KC_A")), mode: 1 }] }, capsB, here68, await S.collect(kb68, 0, c68), 4000);
  ok(h.next.ak[0].every((v) => v === 0) && !h.next.socd.length, "a pair with a key it doesn't have is left out whole");
}
{ // an old code (no key names) onto the big one: its own keymap tells
  const g = await S.capsFor(c2, boards);
  ok(g.guess && same(S.matchKeys(g.caps, capsB).filter((k) => k >= 0).length > 55, true), "an old code: matched by its keymap, and says it is a guess");
  ok(same(S.matchKeys([44, 44, 4], [4, 44, 44, 44]), [1, 2, 0]), "two keys with the same print pair up in order");
}

// ---- what is not sure is said (3.1.1): old codes from a keyboard whose rows sit one key further, the Fn layer, keys left out
{
  const U = (n) => UI_BOARDS[`${n} (Soul)`], to = (b) => ({ N: b.numKeys, layers: 4, numProfiles: 4, layout: layoutOf(b), name: b.name, caps: b.defaultKeymap[0], def: b.defaultKeymap, travelUm: 4000 });
  const bare = (b, change = (k) => k) => ({ kind: "profile", keys: b.numKeys, keymap: b.defaultKeymap.map((l, i) => (i ? l : change(l.slice()))), from: { board: "" } });
  const wrong = [];
  for (const a of Object.values(UI_BOARDS)) for (const b of Object.values(UI_BOARDS)) {
    if (a === b || a.numKeys !== b.numKeys) continue;
    const off = a.defaultKeymap[0].filter((c, k) => c > 1 && c !== b.defaultKeymap[0][k] && b.defaultKeymap[0].includes(c)).length;
    if (off > 8 && S.sameKeys(bare(a), to(b))) wrong.push(`${a.name} on ${b.name} (${off} keys)`);
  }
  ok(!wrong.length, "an old code of another keyboard with as many keys never lands one key further without a word", wrong.join("; "));
  const q1 = U("Keychron Q1 HE ISO"), at = (c) => q1.defaultKeymap[0].indexOf(kc(c)), swap = (l) => { for (const [x, y] of [["KC_CAPS_LOCK", "KC_LEFT_CTRL"], ["KC_Y", "KC_Z"], ["KC_Q", "KC_A"], ["KC_W", "KC_Z"]]) [l[at(x)], l[at(y)]] = [l[at(y)], l[at(x)]]; return l; };
  ok(S.sameKeys(bare(q1, swap), to(q1)), "its own old code with AZERTY and Caps remaps still goes on as it is");

  const kbOf = (b) => new Keyboard(fakeKeyboard({ board: { numKeys: b.numKeys, keymap: b.defaultKeymap, pairs: b.pairs } }), b.numKeys), c = (b) => ({ N: b.numKeys, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 });
  const k68 = new Keyboard(fakeKeyboard(), 68), o = await S.collect(k68, 0, c(BOARD)), w = q1.defaultKeymap[0].indexOf(kc("KC_W"));
  o.keymap[1][17] = kc("KC_UP");
  const f = S.fromJson(S.toJson(o, { board: "Soul 68 HE", layout: layoutOf(BOARD), caps: caps68, travel: 4000 })), g = await S.capsFor(f, boards), now = await S.collect(kbOf(q1), 0, c(q1));
  const m = S.moveKeys(f, g.caps, to(q1), now, 4000, g.def).next, moved = m.keymap[1].map((v, k) => (v !== q1.defaultKeymap[1][k] ? k : -1)).filter((k) => k >= 0);
  ok(same(moved, [w]) && m.keymap[1][w] === kc("KC_UP"), "Fn layer: only the key you changed goes along, the rest stays what this keyboard came with", JSON.stringify(moved));
  const n = S.moveNotes(f, g.caps, q1.defaultKeymap[0]);
  ok(same(n.out, caps68.filter((x) => x > 1 && !q1.defaultKeymap[0].includes(x))) && n.stay.includes(kc("KC_F5")) && !n.stay.includes(kc("KC_A")) && !n.twice.length, "it names the keys left out and the keys here that stay as they are", JSON.stringify(n));
  // Caps set to Ctrl in a code that doesn't name its keys: which Ctrl is which?
  const two = bare(BOARD, (l) => { l[CAPS] = kc("KC_LEFT_CTRL"); return l; }), gt = await S.capsFor(two, boards);
  ok(gt.guess && same(S.moveNotes(two, gt.caps, q1.defaultKeymap[0], true).twice, [kc("KC_LEFT_CTRL")]), "two keys that did the same can't be told apart: named, not guessed in silence");
  ok(same(S.moveNotes(bare(BOARD), [...caps68.slice(0, 67), 42], caps68).twice, [42]), "two space bars onto one: named too");
  // a key that came without a job but was given one is not lost in silence
  const q6 = U("Keychron Q6 HE ANSI"), blank = q6.defaultKeymap[0].findIndex((x) => x <= 1), used = bare(q6, (l) => { l[blank] = kc("KC_F13"); return l; });
  ok(S.moveNotes(used, q6.defaultKeymap[0], caps68).out.includes(0) && !S.moveNotes(bare(q6), q6.defaultKeymap[0], caps68).out.includes(0), "a blank key you gave a job is counted when it is left out");
}

// ---- which copies, which changes
const n = fileName("MAD60 HE (RGB)", "at32-3A00", "update", new Date(2026, 11, 26, 14, 2, 10)), rd = readName(n);
ok(/^MAD60-HE-RGB_[0-9a-f]{8}_2026-12-26_140210_update\.json$/.test(n) && rd.why === "update" && rd.board === "MAD60 HE RGB" && !n.includes("3A00"), "file name: board, day, time, why, no chip number: " + n);
const many = [...Array(9).keys()].map((i) => fileName("K", "x", "auto", new Date(2026, 0, 1 + i))), upd = [fileName("K", "x", "update", new Date(2025, 0, 1)), fileName("L", "y", "auto", new Date(2025, 0, 1))];
ok(same(tooMany([...many, ...upd]).sort(), many.slice(0, 3)), "the newest six stay for each keyboard, a copy from before an update is not pushed out by plain ones");
ok(createRequire(import.meta.url)("../../desktop/backups.js").tooMany([...many, ...upd]).sort().join() === many.slice(0, 3).join(), "desktop/backups.js keeps the same ones");
ok(isWrite(CMD.SET_ACTUATION_MAP, [0]) && isWrite(CMD.QSTOP, [0, 1, 3, 40]) && !isWrite(CMD.QSTOP, [0, 0]) && !isWrite(CMD.GET_KEYMAP, [0]) && !isWrite(CMD.LIVE, []) && !isWrite(CMD.PROOF, [0]) && isWrite(CMD.PROOF, [3, 0, 1, 0])
  && isWrite(CMD.LEARN, [1, 0, 1, 2]) && !isWrite(CMD.LEARN, [0]) && !isWrite(CMD.LEARN, [2]) && isWrite(CMD.LEARN, [3, 0, 1]) && isWrite(CMD.LEARN, [3, 2, 0]) && !isWrite(CMD.LP_MORE, [0]) && isWrite(CMD.PAIRS, [1, []]) && !isWrite(CMD.PAIRS, [0]) && isWrite(0xbd, [1, 75, 175, 1]) && !isWrite(0xbd, [0]), "reads are no change, writes are");
{
  const kb = new Keyboard(fakeKeyboard(), 68), c = { N: 68, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 }, a = await S.collectKeyboard(kb, c);
  ok(untouched(a, caps68) && !untouched(f2, caps68), "a keyboard as it comes is told from one that is set up");
  await kb.setLearn(0, true, 2); const b = await S.collectKeyboard(kb, c);
  ok(!sameSettings(a, b), "locking what it learned, or its trim, is a change of yours");
  ok(sameSettings(b, await S.collectKeyboard(kb, c)), "nothing changed: the same");
  await kb.setAdjust(2, true); const d = await S.collectKeyboard(kb, c);
  ok(!sameSettings(b, d) && d.profiles[2].adjust === true && d.profiles[0].adjust === false, "letting every key adjust itself in a profile is a change of yours");
  await kb.setAdjust(2, false); ok(sameSettings(b, await S.collectKeyboard(kb, c)), "and off again: as before");
  await kb.setKey(1, 0, 3, 5); ok(!sameSettings(b, await S.collectKeyboard(kb, c)), "one key does");
}
{ // a copy that could not be saved is tried again, and Settings says so
  const kb = new Keyboard(fakeKeyboard(), 68), box = { classList: { add() {}, remove() {} }, dataset: {} };
  let full = true, tries = 0, painted = 0;
  const files = {}, desktop = { keptBackups: async () => Object.keys(files), readBackup: async (n) => files[n], keepBackup: async (n, t) => { tries++; if (full) throw new Error("disk full"); files[n] = t; } };
  const ctx = { $: () => box, desktop, kb, kbId: "x", kbName: "K", BOARD, N: 68, travelUm: 4000, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 };
  const kept = createAutoBackup(ctx, { wait: { quiet: 20, first: 5, again: 40 }, onChange: () => painted++ });
  const wait = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); return f(); };
  ok((await kept.before("update")) === false && /could not be made/.test(kept.html()) && painted > 0, "a full disk: not kept, and Settings says so");
  full = false;
  ok(await wait(() => Object.keys(files).length === 1) && tries === 2 && !/could not be made/.test(kept.html()), "it tries again by itself, with the same settings");
  await kept.keepDefaults(); ok(tries === 2, "saved: no second copy of the same");
  await kept.connect(); await kb.setLearn(0, true, 3);
  ok(await wait(() => Object.keys(files).length >= 1 && tries === 3), "the learning lock alone makes a new copy");
  await kb.setAdjust(1, true);
  ok(await wait(() => tries === 4) && Object.values(files).some((t) => same(JSON.parse(t).profiles.map((p) => p.adjust), [false, true, false, false])), "so does letting every key adjust itself, and the copy says in which profile");
  const macros = kb.macros; kb.macros = async () => { throw new Error("The keyboard did not answer"); };
  const had = tries; ok((await kept.before("reset")) === false && tries === had, "no answer for the macros: not kept, and no half copy is saved");
  kb.macros = macros; ok((await kept.before("reset")) === true, "it answers again: kept");
  ctx.kb = null; ok((await kept.before("update")) === null, "no keyboard open: nothing to keep, which is not a failure");
}
ok(same(tooMany([...Array(5).keys()].map((i) => fileName("K", "x", "auto", new Date(2026, 0, 1, 0, 0, i))), 3).length, 2), "in a browser the newest three of a kind stay");
{
  const tie = ["Aa", "Bb", "Cc", "Dd"].map((b) => fileName(b, "x", "auto", new Date(2026, 0, 1, 0, 0, 1)));
  ok(same(tooMany(tie, 3), [tie[0]]), "same-second copies: the name look() treats as older is the one that goes", tooMany(tie, 3).join(" "));
}

{ // browser storage: last three, write the new copy before dropping an old one, same-second names, one copy at a time
  const store = new Map();
  const storage = {
    get length() { return store.size; },
    key(i) { return [...store.keys()][i]; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (storage.full && !store.has(k) && store.size >= storage.cap) throw new Error("full"); store.set(k, String(v)); },
    cap: 99,
    removeItem(k) { store.delete(k); },
    full: false,
  };
  globalThis.window = { localStorage: storage };
  globalThis.localStorage = storage;
  const kb = new Keyboard(fakeKeyboard(), 68), els = { backbar: { classList: { add() { els.asked = false; }, remove() { els.asked = true; } } }, backtext: { textContent: "" }, backgo: { dataset: {} } };
  const ctx = { $: (id) => els[id] || { classList: { add() {}, remove() {} }, dataset: {} }, desktop: null, pretend: true, kb, kbId: "page", kbName: "K", BOARD, N: 68, travelUm: 4000, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 };
  const kept = createAutoBackup(ctx, { wait: { quiet: 20, first: 5, again: 40 } });
  const names = () => [...store.keys()].filter((k) => k.startsWith("soulhe-kept-")).map((k) => k.slice("soulhe-kept-".length));
  const wait = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); return f(); };
  await kept.connect();
  ok(await wait(() => names().length === 1), "browser: a first copy is kept");
  for (let i = 0; i < 4; i++) { await kb.setKey(0, 0, 3, 5 + i); ok(await kept.before("update"), "browser: copy " + (i + 2)); }
  ok(names().filter((n) => n.endsWith("_auto.json")).length <= 3 && names().filter((n) => n.endsWith("_update.json")).length === 3, "browser: the newest three of each kind stay", names().join(" "));
  const before = names().slice();
  storage.cap = store.size; storage.full = true;
  await kb.setKey(0, 0, 3, 12);
  const failed = await kept.before("reset");
  ok(failed === true && names().length >= before.length - 1 && names().some((n) => n.endsWith("_reset.json")), "browser: a full store drops only a copy that would go anyway, then keeps the new one", names().join(" "));
  storage.full = false; storage.cap = 99;
  const a = kept.before("update"), b = kept.before("reset");
  ok(await a && await b, "two copies at once both finish");
  const sameSec = names().filter((n) => /_update\.json$/.test(n) || /_reset\.json$/.test(n));
  ok(new Set(sameSec).size === sameSec.length && sameSec.length >= 2, "two copies close together keep different names", sameSec.join(" "));

  // lights only: a reset asks; changing lights yourself does not
  store.clear(); storage.full = false;
  const kb2 = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kb2; ctx.kbId = "lights";
  const kept2 = createAutoBackup(ctx, { wait: { quiet: 20, first: 5, again: 40 } });
  els.asked = false;
  await kept2.connect();
  ok(await wait(() => names().length === 1), "lights: factory copy kept");
  await kb2.setRgb({ effect: 2, hue: 10, sat: 20, val: 30, speed: 40, range: 255 });
  ok(await kept2.before("update"), "lights: the copy with your lights is kept");
  els.asked = false;
  await kept2.connect();
  await new Promise((r) => setTimeout(r, 800));
  ok(!els.asked, "lights changed, not reset: no question about defaults");
  // a trip away and back: a new keyboard object, already at the defaults, as a re-plug is
  ctx.kb = new Keyboard(fakeKeyboard(), 68);
  els.asked = false;
  await kept2.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "lights back at the defaults: asked to put yours back", els.backtext.textContent);

  // first seen with your lights: no factory snapshot, a later reset still asks
  store.clear(); storage.full = false;
  const kb3 = new Keyboard(fakeKeyboard(), 68);
  await kb3.setRgb({ effect: 2, hue: 10, sat: 20, val: 30, speed: 40, range: 255 });
  ctx.kb = kb3; ctx.kbId = "lights-first";
  const kept3 = createAutoBackup(ctx, { wait: { quiet: 20, first: 5, again: 40 } });
  els.asked = false;
  await kept3.connect();
  ok(await wait(() => names().length === 1), "lights first: a copy of your lights is kept");
  ctx.kb = new Keyboard(fakeKeyboard(), 68);
  els.asked = false;
  await kept3.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "first seen with your lights, then back at the defaults: still asked", els.backtext.textContent);

  // a failed retry after dropping copies puts the older copies back
  store.clear(); storage.full = false; storage.cap = 99; storage.blockUnknown = false;
  const kbHold = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbHold; ctx.kbId = "hold";
  const keptHold = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  await keptHold.connect();
  ok(await wait(() => names().filter((n) => n.endsWith("_auto.json")).length === 1), "hold: a first copy is kept");
  for (let i = 0; i < 3; i++) { await kbHold.setKey(0, 0, 3, 20 + i); ok(await keptHold.before("auto"), "hold: copy " + (i + 2)); }
  const held = names().slice();
  ok(held.filter((n) => n.endsWith("_auto.json")).length === 3, "hold: three plain copies before the store fills", held.join(" "));
  const frozen = new Set(store.keys());
  storage.blockUnknown = true;
  storage.setItem = (k, v) => { if (storage.blockUnknown && !frozen.has(k)) throw new Error("full"); store.set(k, String(v)); };
  await kbHold.setKey(0, 0, 3, 30);
  ok((await keptHold.before("auto")) === false && held.every((n) => names().includes(n)) && names().length === held.length, "a full store that still cannot keep the new copy puts the older copies back", names().join(" "));
  storage.blockUnknown = false;
  storage.setItem = (k, v) => { if (storage.full && !store.has(k) && store.size >= storage.cap) throw new Error("full"); store.set(k, String(v)); };

  // same-second names already in the store: prune keeps the ones look() treats as newer
  store.clear(); storage.full = false; storage.cap = 99;
  const when = new Date(2026, 0, 1, 12, 0, 0);
  const seeded = ["Aa", "Bb", "Cc", "Dd"].map((b) => fileName(b, "ties", "auto", when));
  for (const n of seeded) store.set("soulhe-kept-" + n, "{}");
  const kbTie = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbTie; ctx.kbId = "ties"; ctx.kbName = "K";
  const keptTie = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  await kbTie.setKey(0, 0, 3, 7);
  ok(await keptTie.before("auto"), "ties: a newer copy is kept");
  ok(!names().includes(seeded[0]) && !names().includes(seeded[1]) && names().includes(seeded[2]) && names().includes(seeded[3]), "same-second prune keeps the names look() treats as newer", names().join(" "));

  // connect must not save a capture that a later copy has already replaced
  store.clear(); storage.full = false;
  const kbStale = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbStale; ctx.kbId = "stale";
  const keptStale = createAutoBackup(ctx, { wait: { quiet: 5000, first: 0, again: 40 } });
  await keptStale.connect();
  ok(await wait(() => names().length === 1), "stale: a first copy is kept");
  await kbStale.setKey(0, 0, 3, 5);
  ok(await keptStale.before("update"), "stale: the copy before the race is kept");
  let release, heldAt;
  const waiting = new Promise((r) => { heldAt = r; });
  const gate = new Promise((r) => { release = r; });
  const act = kbStale.actuations.bind(kbStale);
  let arm = false;
  kbStale.actuations = async (...a) => { if (arm) { arm = false; heldAt(); await gate; } return act(...a); };
  arm = true;
  const racing = keptStale.before("update");
  await waiting;
  await keptStale.connect();
  await new Promise((r) => setTimeout(r, 600));
  await kbStale.setKey(0, 0, 3, 9);
  release();
  ok(await racing, "stale: the copy that waited finishes");
  await new Promise((r) => setTimeout(r, 400));
  const newest = names().map(readName).filter((f) => f && f.tag === fnv("stale")).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  const saved = JSON.parse(store.get("soulhe-kept-" + newest.name));
  ok(saved.profiles[0].keymap[0][3] === 9, "connect does not save an older capture over a newer copy", String(saved.profiles[0].keymap[0][3]));

  // a copy that finishes after the connect read, and is no longer queued, is newer than that read
  const gapFiles = {};
  let gapArm = false, releaseGap, gapHeld = () => {};
  const gapWaiting = new Promise((r) => { gapHeld = r; });
  const gapGate = new Promise((r) => { releaseGap = r; });
  const gapDesktop = {
    keptBackups: async () => Object.keys(gapFiles),
    readBackup: async (n) => { if (gapArm) { gapArm = false; gapHeld(); await gapGate; } return gapFiles[n]; },
    keepBackup: async (n, t) => { gapFiles[n] = t; },
  };
  const kbGap = new Keyboard(fakeKeyboard(), 68);
  const gapCtx = { $: ctx.$, desktop: gapDesktop, kb: kbGap, kbId: "gap", kbName: "K", BOARD, N: 68, travelUm: 4000, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 };
  const keptGap = createAutoBackup(gapCtx, { wait: { quiet: 5000, first: 0, again: 40 } });
  const gapNames = () => Object.keys(gapFiles);
  await keptGap.connect();
  ok(await wait(() => gapNames().length === 1), "gap: a first copy is kept");
  await kbGap.setKey(0, 0, 3, 5);
  ok(await keptGap.before("update"), "gap: the copy before the gap is kept");
  gapArm = true;
  await keptGap.connect();
  await gapWaiting;
  await kbGap.setKey(0, 0, 3, 9);
  ok(await keptGap.before("update"), "gap: a newer copy is kept after the connect read");
  releaseGap();
  await new Promise((r) => setTimeout(r, 1500));
  const newestGap = gapNames().map(readName).filter(Boolean).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  const gapSaved = newestGap && JSON.parse(gapFiles[newestGap.name]);
  ok(gapSaved && gapSaved.profiles[0].keymap[0][3] === 9, "a copy kept after the connect read is not followed by that older read", String(gapSaved && gapSaved.profiles[0].keymap[0][3]));

  // an incomplete factory read must not block a later complete one
  store.clear(); storage.full = false;
  const kbPart = new Keyboard(fakeKeyboard(), 68);
  const rgb = kbPart.rgb.bind(kbPart);
  kbPart.rgb = async () => { throw new Error("The keyboard refused command 0xe0"); };
  ctx.kb = kbPart; ctx.kbId = "partial";
  const keptPart = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  els.asked = false;
  await keptPart.connect();
  ok(await wait(() => names().length === 1), "partial: a first copy is kept even when the lights read is refused");
  kbPart.rgb = rgb;
  const incomplete = await S.collectKeyboard(kbPart, { N: 68, layers: 4, gameKeys: true, v208: true, echoGuard: true, proof: true, numProfiles: 4 });
  incomplete.light = null;
  store.set("soulhe-factory-" + fnv("partial"), JSON.stringify(incomplete));
  await kbPart.setKey(0, 0, 3, 8);
  ok(await keptPart.before("update"), "partial: the copy with your key is kept");
  ctx.kb = new Keyboard(fakeKeyboard(), 68);
  els.asked = false;
  await keptPart.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "a later complete factory read still asks after an incomplete one", els.backtext.textContent);

  // lights refused: a wipe still asks, even though no factory snapshot can be kept
  store.clear(); storage.full = false;
  const kbNoLight = new Keyboard(fakeKeyboard(), 68);
  kbNoLight.rgb = async () => { throw new Error("The keyboard refused command 0xe0"); };
  ctx.kb = kbNoLight; ctx.kbId = "nolight";
  const keptNoLight = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  els.asked = false;
  await keptNoLight.connect();
  ok(await wait(() => names().length === 1), "no lights: a first copy is kept");
  await kbNoLight.setKey(0, 0, 3, 11);
  ok(await keptNoLight.before("update"), "no lights: the copy with your key is kept");
  const wiped = new Keyboard(fakeKeyboard(), 68);
  wiped.rgb = async () => { throw new Error("The keyboard refused command 0xe0"); };
  wiped.options = async () => { throw new Error("The keyboard refused command 0x9"); };
  ctx.kb = wiped;
  els.asked = false;
  await keptNoLight.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "lights refused: a keyboard back at its defaults is still asked", els.backtext.textContent);

  // connect decided to save, then the keyboard was reset while that copy waited
  store.clear(); storage.full = false;
  const kbReset = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbReset; ctx.kbId = "resetwait";
  const keptReset = createAutoBackup(ctx, { wait: { quiet: 5000, first: 0, again: 40 } });
  await keptReset.connect();
  ok(await wait(() => names().length === 1), "reset wait: a first copy is kept");
  await kbReset.setKey(0, 0, 3, 5);
  ok(await keptReset.before("update"), "reset wait: the copy with your key is kept");
  let releaseReset, resetHeld, releaseKeep, keepHeld;
  const resetWaiting = new Promise((r) => { resetHeld = r; });
  const resetGate = new Promise((r) => { releaseReset = r; });
  const keepWaiting = new Promise((r) => { keepHeld = r; });
  const keepGate = new Promise((r) => { releaseKeep = r; });
  const actReset = kbReset.actuations.bind(kbReset);
  let reads = 0;
  kbReset.actuations = async (...a) => {
    reads++;
    if (reads === 1) { resetHeld(); await resetGate; }
    if (reads === 9) { keepHeld(); await keepGate; }
    return actReset(...a);
  };
  const resetting = keptReset.before("update");
  await resetWaiting;
  await keptReset.connect();
  await new Promise((r) => setTimeout(r, 600));
  releaseReset();
  ok(await resetting, "reset wait: the copy ahead of connect finishes");
  await keepWaiting;
  await kbReset.setKey(0, 0, 3, 30);
  els.asked = false;
  releaseKeep();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "a reset while the connect copy waits still asks", String(reads) + " " + els.backtext.textContent);
  const resetNewest = names().map(readName).filter((f) => f && f.tag === fnv("resetwait")).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  ok(JSON.parse(store.get("soulhe-kept-" + resetNewest.name)).profiles[0].keymap[0][3] === 5, "that waiting copy does not save the defaults over your settings");

  // a waiting copy stays with the keyboard that asked for it
  store.clear(); storage.full = false;
  const kbB = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbB; ctx.kbId = "swap-b";
  const keptSwap = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 5000 } });
  await keptSwap.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("swap-b"))), "swap: the first keyboard's copy is kept");
  await kbB.setKey(0, 0, 3, 6);
  ok(await keptSwap.before("update"), "swap: the copy with that keyboard's key is kept");
  const kbA = new Keyboard(fakeKeyboard(), 68);
  await kbA.setKey(0, 0, 3, 7);
  ctx.kb = kbA; ctx.kbId = "swap-a";
  let releaseSwap, swapHeld;
  const swapWaiting = new Promise((r) => { swapHeld = r; });
  const swapGate = new Promise((r) => { releaseSwap = r; });
  const actA = kbA.actuations.bind(kbA);
  let holdA = true;
  kbA.actuations = async (...a) => { if (holdA) { holdA = false; swapHeld(); await swapGate; } return actA(...a); };
  const swapping = keptSwap.before("update");
  await swapWaiting;
  const queuedA = keptSwap.keepDefaults();
  ctx.kb = new Keyboard(fakeKeyboard(), 68); ctx.kbId = "swap-b";
  releaseSwap();
  await swapping; await queuedA;
  const bNames = names().filter((n) => readName(n)?.tag === fnv("swap-b"));
  const bNewest = bNames.map(readName).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  ok(JSON.parse(store.get("soulhe-kept-" + bNewest.name)).profiles[0].keymap[0][3] === 6, "a waiting copy does not save the keyboard that plugged in later", String(bNewest && JSON.parse(store.get("soulhe-kept-" + bNewest.name)).profiles[0].keymap[0][3]));
  els.asked = false;
  await keptSwap.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "the later keyboard still asks before its defaults are saved", els.backtext.textContent);

  // Switch by game can lock the Windows key before the connect read. The key
  // settings are still gone, so the copy it kept is still offered, and the
  // defaults are not saved over it.
  store.clear(); storage.full = false;
  const kbLock = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbLock; ctx.kbId = "winlock";
  const keptLock = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  await keptLock.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("winlock"))), "win lock: a first copy is kept");
  await kbLock.setKey(0, 0, 3, 14);
  ok(await keptLock.before("update"), "win lock: the copy with your key is kept");
  const locked = new Keyboard(fakeKeyboard(), 68);
  await locked.setWinLock(true);
  ctx.kb = locked;
  els.asked = false;
  await keptLock.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "a Windows key lock does not hide the offer of the settings it kept", els.backtext.textContent);
  const lockNewest = names().map(readName).filter((f) => f && f.tag === fnv("winlock")).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  ok(lockNewest && JSON.parse(store.get("soulhe-kept-" + lockNewest.name)).profiles[0].keymap[0][3] === 14, "that offer does not save the defaults over the copy", lockNewest && lockNewest.name);

  // The lock alone, with the last copy otherwise the same, is not a reset.
  store.clear(); storage.full = false;
  const kbOnly = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbOnly; ctx.kbId = "lockonly";
  const keptOnly = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  await keptOnly.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("lockonly"))), "lock only: a first copy is kept");
  await kbOnly.setWinLock(true);
  els.asked = false;
  await keptOnly.connect();
  await new Promise((r) => setTimeout(r, 80));
  ok(!els.asked, "the Windows key lock alone does not ask to put the last copy back");

  // A first factory read during a game still remembers the factory look.
  // A later compare uses that snapshot, so a change factoryLook cannot see
  // is saved instead of offered back.
  store.clear(); storage.full = false;
  const kbGame = new Keyboard(fakeKeyboard(), 68);
  await kbGame.setWinLock(true);
  ctx.kb = kbGame; ctx.kbId = "gamefirst";
  const keptGame = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 40 } });
  await keptGame.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("gamefirst"))), "game first: a first copy is kept");
  const snap = JSON.parse(store.get("soulhe-factory-" + fnv("gamefirst")) || "null");
  ok(snap && snap.light?.rgb && snap.options != null, "a factory read with only the Windows key locked still remembers the factory look", JSON.stringify(snap && { options: snap.options, rgb: !!snap.light?.rgb }));
  await kbGame.setLearn(0, true, 2);
  ok(await keptGame.before("update"), "game first: the copy with the learning lock is kept");
  els.asked = false;
  await keptGame.connect();
  await new Promise((r) => setTimeout(r, 80));
  ok(!els.asked, "a later compare uses that snapshot, so the learning lock is not offered back as a reset");

  // The lock write can land while the question is open and schedule a plain copy.
  store.clear(); storage.full = false;
  const kbAsk = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbAsk; ctx.kbId = "asklock";
  const keptAsk = createAutoBackup(ctx, { wait: { quiet: 40, first: 5, again: 40 } });
  await keptAsk.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("asklock"))), "ask lock: a first copy is kept");
  await kbAsk.setKey(0, 0, 3, 16);
  ok(await keptAsk.before("update"), "ask lock: the copy with your key is kept");
  ctx.kb = new Keyboard(fakeKeyboard(), 68);
  els.asked = false;
  await keptAsk.connect();
  ok(await wait(() => els.asked), "ask lock: the defaults question is open");
  await ctx.kb.setWinLock(true);
  await new Promise((r) => setTimeout(r, 200));
  const askNewest = names().map(readName).filter((f) => f && f.tag === fnv("asklock")).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  ok(askNewest && JSON.parse(store.get("soulhe-kept-" + askNewest.name)).profiles[0].keymap[0][3] === 16, "a lock while the question is open does not save the defaults over the kept copy", askNewest && askNewest.name);
  els.asked = false;
  await keptAsk.connect();
  ok(await wait(() => els.asked) && /back at its defaults/.test(els.backtext.textContent), "a later reconnect still offers the older copy", els.backtext.textContent);

  // The open question belongs to the keyboard that was read. Another keyboard
  // whose connect read fails must not have a plain copy save its defaults
  // over the copy it kept.
  store.clear(); storage.full = false;
  const kbOne = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbOne; ctx.kbId = "ask-one";
  const keptTwo = createAutoBackup(ctx, { wait: { quiet: 5000, first: 5, again: 5000 } });
  await keptTwo.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("ask-one"))), "two keyboards: the first copy is kept");
  await kbOne.setKey(0, 0, 3, 17);
  ok(await keptTwo.before("update"), "two keyboards: the first keyboard's key is kept");
  ctx.kb = new Keyboard(fakeKeyboard(), 68);
  els.asked = false;
  await keptTwo.connect();
  ok(await wait(() => els.asked), "two keyboards: the first keyboard's question is open");
  const kbTwo = new Keyboard(fakeKeyboard(), 68);
  ctx.kb = kbTwo; ctx.kbId = "ask-two";
  await keptTwo.connect();
  ok(await wait(() => names().some((n) => readName(n)?.tag === fnv("ask-two"))), "two keyboards: the second keyboard's first copy is kept");
  await kbTwo.setKey(0, 0, 3, 18);
  ok(await keptTwo.before("update"), "two keyboards: the second keyboard's key is kept");
  const wipedTwo = new Keyboard(fakeKeyboard(), 68);
  const macrosTwo = wipedTwo.macros.bind(wipedTwo);
  wipedTwo.macros = async () => { throw new Error("The keyboard did not answer"); };
  ctx.kb = wipedTwo;
  els.asked = false;
  await keptTwo.connect();
  ok(await wait(() => /could not be made/.test(keptTwo.html())), "two keyboards: the second connect read fails");
  wipedTwo.macros = macrosTwo;
  ok(await keptTwo.before("auto"), "two keyboards: a plain copy after that failed read finishes");
  const twoNewest = names().map(readName).filter((f) => f && f.tag === fnv("ask-two")).sort((a, b) => b.at - a.at || b.name.localeCompare(a.name))[0];
  ok(twoNewest && JSON.parse(store.get("soulhe-kept-" + twoNewest.name)).profiles[0].keymap[0][3] === 18, "a failed connect on the next keyboard does not save its defaults over the copy it kept", twoNewest && twoNewest.name);
}

{ // MadLions stock reads: a cut-short answer is not treated as settings
  const slots = BOARD.stockSlot;
  const full = async (pkt) => {
    const r = new Uint8Array(32); r.set(pkt.slice(0, 8));
    if (pkt[0] === 0x01) { r[2] = 9; return r; }
    if (pkt[0] === 0x02 && pkt[1] === 0x04) { r[2] = 1; return r; }
    if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x0d) { for (let i = 0; i < pkt[7]; i++) r[9 + i * 2] = 200; return r; }
    if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x0e) return r;
    if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x0b) { r[4] = 20; r[6] = 20; return r; }
    if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x20) { r[7] = 0; return r; }
    if (pkt[0] === 0x12) { for (let i = 0; i < pkt[3]; i++) r[4 + i] = i % 2 ? 4 : 0; return r; }
    return r;
  };
  const raw = await readStock(full);
  ok(looksRight(raw, slots), "a full MadLions settings read looks right");
  const cut = (kind) => async (pkt) => {
    const r = await full(pkt);
    if (kind === "map" && pkt[0] === 0x12 && ((pkt[1] << 8) | pkt[2]) > 0) return r.subarray(0, 8);
    if (kind === "ak" && pkt[0] === 0x02 && pkt[2] === 0x20 && pkt[7] === 0) { const s = r.slice(); s[7] = 2; return s.subarray(0, 14); }
    return r;
  };
  let threw = false; try { await readStock(cut("map")); } catch { threw = true; }
  ok(threw, "a cut-short key map read is refused");
  threw = false; try { await readStock(cut("ak")); } catch { threw = true; }
  ok(threw, "a cut-short advanced-key read is refused");
  const bad = { ...raw, keymap: raw.keymap.map((l) => l.slice()), advanced: [{ index: 0, mode: 2, key1: NaN, key2: NaN, layer: undefined }] };
  bad.keymap[0][2] = NaN;
  ok(!looksRight(bad, slots), "nonsense keys or advanced keys do not look right");
  ok(stockToSoul({ ...raw, advanced: [{ index: 0, mode: 2, key1: NaN, key2: 1, layer: 0 }] }, BOARD, 4000).socd.length === 0, "a damaged SOCD pair is left out, not written as NaN");

  const listeners = [];
  const device = {
    addEventListener(type, fn) { if (type === "inputreport") listeners.push(fn); },
    async sendReport(_, pkt) {
      const r = new Uint8Array(32); r.set(pkt.slice(0, 8));
      if (pkt[0] === 0x01) r[2] = STOCK_PROTOCOL;
      if (pkt[0] === 0x02 && pkt[1] === 0x04) r[2] = 1;
      if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x0d) for (let i = 0; i < pkt[7]; i++) r[9 + i * 2] = 200;
      if (pkt[0] === 0x02 && pkt[1] === 0x96 && pkt[2] === 0x0b) { r[3] = 0; r[4] = 20; r[5] = 0; r[6] = 30; }
      if (pkt[0] === 0x12) for (let i = 0; i < pkt[3]; i++) r[4 + i] = i % 2 ? 4 : 0;
      const copy = r.slice();
      queueMicrotask(() => { for (const fn of listeners) fn({ data: new DataView(copy.buffer) }); });
    },
  };
  const viaHid = await readStock(stockExchange(device, 200));
  ok(viaHid.deadBand.top === 0.2 && viaHid.deadBand.bottom === 0.3, "a dead-band reply is kept when bytes 5 and 6 hold the bottom dead band", JSON.stringify(viaHid.deadBand));
  ok(looksRight(viaHid, slots), "that MadLions settings read through the reply matcher looks right");
}
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
