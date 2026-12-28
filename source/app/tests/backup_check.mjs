// app/share.mjs backup format 2 on the pretend keyboard: round trip of a
// profile with tap-hold, toggle, a macro key and its steps, SOCD, full press,
// gamepad, tick rate and the per-profile switches; a whole-keyboard backup
// with lighting; copy a profile; format 1 files and share codes still load;
// what a keyboard can't hold is refused; firmware 2.18's "every key adjusts
// itself" goes along, and stays as it is where a backup or the firmware
// doesn't have it. usage: node backup_check.mjs
import { Keyboard, AK, SOCD, encodeTapHold, encodeToggle, decodeAk, DKS, dksBits } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { BOARD } from "../board.js";
import { layoutOf } from "../kbid.mjs";
import { collect, collectKeyboard, toJson, fromJson, applyProfile, applyKeyboard, describeChanges, describeKeyboard, fitProblem, toCode, fromCode, FORMAT } from "../share.mjs";

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const N = BOARD.numKeys;
const caps = { N, layers: BOARD.numLayers, gameKeys: true, v207: true, v208: true, echoGuard: true, proof: true, numProfiles: BOARD.numProfiles };
const here = { N, layers: BOARD.numLayers, numProfiles: BOARD.numProfiles, layout: layoutOf(BOARD), name: "Soul 68 HE" };
const label = (c) => (BOARD.keycodes.find(([, v]) => v === c)?.[0] || "").replace(/^KC_|^SP_/, "");
const words = { keyName: (k) => "#" + k, label, mm: (u) => `${u}u` };
const kb = new Keyboard(fakeKeyboard(), N);

// Profile 0: a bit of everything
const CAPS = 30, ESC = 39, LCTRL = 123, Q = 16, LSHIFT = 124, A = 31, D = 33, W = 17, E = 18;
await kb.setAdvancedKey(0, 3, encodeTapHold({ key: CAPS, tap: ESC, hold: LCTRL, termMs: 180, holdOnOther: true }));
await kb.setAdvancedKey(0, 4, encodeToggle({ layer: 1, key: Q, keycode: LSHIFT, termMs: 250 }));
// a macro key on E: the steps "tap A, tap D" in nodes 5 and 6
const nodes = await kb.macros(0);
nodes.set([A, 2, 0, 6], 5 * 4); nodes.set([D, 2, 0, 255], 6 * 4);
await kb.setMacros(0, nodes);
const mk = new Uint8Array(12); mk.set([0, E, AK.MACRO, 5]);
await kb.setAdvancedKey(0, 7, mk);
await kb.socdSet(0, A, D, SOCD.LAST);
const fp = new Uint8Array(12); fp.set([0, W, AK.DKS, 24, LSHIFT, 0, 0, dksBits(DKS.PRESS, 0, 0, DKS.RELEASE), dksBits(0, DKS.PRESS, DKS.RELEASE, DKS.RELEASE), 0, 0, 200]);
await kb.setAdvancedKey(0, 9, fp);
await kb.setTickRate(0, 12);
const gb = await kb.gamepadButtons(0); gb[A] = 18; gb[D] = 19;
await kb.setGamepadButtons(0, gb);
await kb.setGamepadOptions(0, [0, 0, 80, 90, 160, 170, 255, 255, 0x05]);
await kb.setActuations(0, 17, [{ point: 30, rtDown: 5, rtUp: 6, continuous: true }]);
await kb.setKey(0, 2, 5, 0x10);
await kb.setEchoGuard(0, false);
await kb.setDepthFloor(0, true, 20);
await kb.setLearn(0, true, 2);
await kb.setAdjust(0, true);   // firmware 2.18: every key adjusts itself in this profile
await kb.setQuickStop(0, 1, 30);
await kb.setMultiTap(0, [{ key: 44, count: 3, gapMs: 10 }]);

const p0 = await collect(kb, 0, caps);
ok(p0.ak.length === 32 && p0.ak[3][2] === AK.TAP_HOLD && p0.macros.length === 512 && p0.tick === 12 && p0.gamepad.buttons[A] === 18, "collect reads advanced keys, macros, tick rate and gamepad");
ok(p0.echo === false && p0.floor === true && same(p0.learn, { locked: true, trim: 2 }) && !("tour" in p0), "collect reads Echo Guard, depth floor and learning");
ok(p0.adjust === true && (await collect(kb, 1, caps)).adjust === false, "collect reads whether every key adjusts itself, per profile");
const text = toJson(p0, { board: "Soul 68 HE", layout: layoutOf(BOARD), profile: 1 });
const file = JSON.parse(text);
ok(file.soulhe === FORMAT && FORMAT === 2 && file.kind === "profile" && file.keys === N && typeof file.ak[0] === "string" && file.ak[3].length === 24, "file: format 2, advanced keys as hex");
ok(file.adjust === true && same(file.learn, { locked: true, trim: 2 }), "file: every key adjusts itself is in it, next to the lock and the trim");
ok(text.length < 60000, `file size ${text.length} bytes`);
const back = fromJson(text);
ok(back.kind === "profile" && same(back.ak, p0.ak) && same(back.macros, p0.macros) && same(back.gamepad, p0.gamepad) && back.tick === 12, "file reads back the same");
ok(back.socd.length === 1 && back.socd[0].a === A && back.full.length === 1 && back.full[0].key === W, "SOCD and full press come from the advanced keys");
ok(fitProblem(back, here) === "", "it fits this keyboard");

// Put it on profile 1 (fresh) and read it back
const cur1 = await collect(kb, 1, caps);
const lines = describeChanges(cur1, back, words);
ok(lines.some((l) => /Two jobs on one key.*set #30: tap ESCAPE, hold LEFT_CTRL/.test(l)) && lines.some((l) => /#16 \(Fn\): tap to keep LEFT_SHIFT down/.test(l)), "preview names the tap-hold and the toggle " + JSON.stringify(lines));
ok(lines.includes("Macro steps") && lines.some((l) => /Tick rate 30 → 12/.test(l)) && lines.includes("Gamepad buttons and options"), "preview names macros, tick rate, gamepad");
ok(lines.some((l) => /Echo Guard on → off/.test(l)) && lines.some((l) => /Depth floor off → on/.test(l)), "preview names the per-profile switches");
ok(lines.includes("Every key adjusts itself off → on"), "preview: Every key adjusts itself off → on");
ok((await applyProfile(kb, 1, back, cur1, caps)).length === 0, "applied onto profile 1, nothing skipped");
const p1 = await collect(kb, 1, caps);
const strip = (o) => ({ ...o, qs: o.qs && { mask: o.qs.mask, ms: o.qs.ms } });
for (const f of ["act", "soul", "keymap", "ak", "macros", "gamepad", "tick", "socd", "full", "multi", "lowest", "guard", "echo", "floor", "learn", "adjust"])
  ok(same(strip(p1)[f], strip(p0)[f]), `round trip: ${f}`);
ok(same(p1.qs, p0.qs), "round trip: Quick Stop");
ok(describeChanges(p1, back, words).length === 0, "after loading, nothing would change");

// Undo: the old profile 1 goes back
await applyProfile(kb, 1, cur1, await collect(kb, 1, caps), caps);
ok(same(await collect(kb, 1, caps), cur1), "Undo puts profile 1 back exactly");
ok((await kb.learn()).adjustOn === 1 && cur1.adjust === false, "Undo: every key adjusts itself is off again in profile 2, still on in profile 1");

// Copy profile 0 onto profile 2 (what the Copy button does)
await applyProfile(kb, 2, await collect(kb, 0, caps), await collect(kb, 2, caps), caps);
const p2 = await collect(kb, 2, caps);
ok(same(p2, p0), "copy profile 1 onto 3: the same settings");
ok(same(await collect(kb, 0, caps), p0), "copy: the source profile is unchanged");

// Whole keyboard, with lighting and the keyboard-wide switches
await kb.setRgb({ effect: 2, hue: 100, sat: 200, val: 150, speed: 40, range: 30 });
const colors = await kb.keyColors(); colors[A] = [1, 2, 3]; await kb.setKeyColors(colors);
await kb.setRgbCaps([10, 20, 30]); await kb.setRgbLayer(2, [50, 60, 70]); await kb.setRgbIdle(15);
const opts0 = await kb.options();
await kb.setOptions((opts0 & ~0x3004) | 0x10 | 0x0004);   // Windows key lock on, 8000 Hz
const all = await collectKeyboard(kb, caps);
ok(all.profiles.length === 4 && all.light && all.light.keyColors.length === N && same(all.light.caps, [10, 20, 30]) && all.light.layerColors.length === 3 && all.light.idle === 15 && !("tm" in all), "whole keyboard: 4 profiles, lighting");
const ktext = toJson(all, { board: "Soul 68 HE", layout: layoutOf(BOARD) });
const kback = fromJson(ktext);
ok(kback.kind === "keyboard" && kback.profiles.length === 4 && same(kback.light, all.light) && kback.options === all.options, "whole-keyboard file reads back the same");
// change things, then restore
await kb.setAdvancedKey(0, 3, new Uint8Array(12));
await kb.setAdvancedKey(3, 0, encodeToggle({ key: 5, keycode: 6 }));
await kb.setRgb({ effect: 0, hue: 0, sat: 0, val: 0, speed: 0, range: 0 });
colors[A] = [9, 9, 9]; await kb.setKeyColors(colors);
await kb.setOptions((opts0 & ~0x3004) | 0x2004);   // lock off, 2000 Hz
const before = await collectKeyboard(kb, caps);
const groups = describeKeyboard(before, kback, words);
ok(groups.some((g) => g.title === "Profile 1" && g.lines.some((l) => /set #30: tap/.test(l))) && groups.some((g) => g.title === "Profile 4"), "restore preview: grouped by profile " + JSON.stringify(groups.map((g) => g.title)));
const whole = groups.find((g) => g.title === "Whole keyboard")?.lines || [];
ok(whole.some((l) => /Lighting effect/.test(l)) && whole.some((l) => /Colours of 1 key/.test(l)) && whole.some((l) => /Keyboard options/.test(l)), "restore preview: lighting, options " + JSON.stringify(whole));
await applyKeyboard(kb, kback, before, caps);
const after = await collectKeyboard(kb, caps);
ok(same(after.profiles, all.profiles), "restore: every profile back as backed up");
ok(same(JSON.parse(ktext).profiles.map((p) => p.adjust), [true, false, true, false]) && same(after.profiles.map((p) => p.adjust), [true, false, true, false]), "whole keyboard: every key adjusts itself per profile, in the file and back on");
ok(same(after.light, all.light), "restore: lighting back");
ok((after.options & ~0x3004) === (all.options & ~0x3004) && (after.options & 0x3004) === 0x2004, "restore: options back, the polling rate left as it is");
// Undo of the restore
await applyKeyboard(kb, before, await collectKeyboard(kb, caps), caps);
ok(same(await collectKeyboard(kb, caps), before), "Undo of a restore puts the whole keyboard back");

// Format 1 (2.08 to 2.22) still loads, and leaves tap-hold alone
const v1 = { soulhe: 1, board: "Soul 68 HE", layout: layoutOf(BOARD), profile: 1, keys: N, layers: 4, act: p0.act.map((a) => ({ ...a, point: 77 })), soul: p0.soul,
  socd: [{ a: W, b: 32, mode: 2 }], keymap: p0.keymap, qs: { mask: 0, ms: 40 }, multi: [], full: [], lowest: false, guard: true };
const o1 = fromJson(JSON.stringify(v1));
ok(o1.kind === "profile" && o1.from.format === 1 && o1.ak === null && o1.macros === null && fitProblem(o1, here) === "", "a format 1 file loads");
await kb.setAdjust(3, true);
const c3 = await collect(kb, 3, caps);
ok(o1.adjust === null && !describeChanges(c3, o1, words).some((l) => /adjusts itself/.test(l)), "format 1: nothing in it about every key adjusting itself, and the preview says nothing");
await applyProfile(kb, 3, o1, c3, caps);
const p3 = await collect(kb, 3, caps);
ok(p3.adjust === true, "format 1: the switch stays as it was (on)");
await kb.setAdjust(3, false);
ok(p3.act.every((a) => a.point === 77) && p3.socd.length === 1 && p3.socd[0].mode === 2, "format 1: actuation and SOCD on");
ok(p3.ak.some((b) => b[2] === AK.TOGGLE && b[1] === 5) && p3.full.length === 0, "format 1: a toggle it doesn't know about stays, its full press list (none) applies");

// Share codes stay format 1 content
const code = await toCode(p0);
const fc = await fromCode(code);
ok(code.startsWith("SOUL1-") && fc.ak === null && fc.socd.length === 1 && fc.full.length === 1, `share code from a format 2 profile (${code.length} characters)`);
ok(fc.adjust === true && (await fromCode(await toCode({ ...p0, adjust: false }))).adjust === false && (await fromCode(await toCode({ ...p0, adjust: null }))).adjust === null, "share code: every key adjusts itself on, off, or not in it");
{ // the code onto a profile where it is off, and Undo
  const c = await collect(kb, 1, caps), was = describeChanges(c, fc, words);
  ok(was.includes("Every key adjusts itself off → on"), "share code: the preview says it");
  await applyProfile(kb, 1, fc, c, caps);
  ok((await collect(kb, 1, caps)).adjust === true, "share code: loading it switches it on");
  await applyProfile(kb, 1, c, await collect(kb, 1, caps), caps);
  ok(same(await collect(kb, 1, caps), c), "share code: Undo puts the profile back, the switch too");
}
{ // a keyboard whose firmware can't (2.17), and one that has no live learning at all (2.09)
  for (const fw of ["2.17", "2.09"]) {
    const sent = [], fk = fakeKeyboard({ fw }), old = new Keyboard(async (q) => { sent.push([q[0], q[1]]); return fk(q); }, N);
    const oc = { ...caps, echoGuard: false, proof: false };
    const cur = await collect(old, 0, oc);
    ok(cur.adjust === null && (fw === "2.09" ? cur.learn === null : cur.learn !== null), `${fw}: a backup made there says nothing about it`);
    ok(JSON.parse(toJson(cur, {})).adjust === null && fromJson(toJson(cur, {})).adjust === null && (await fromCode(await toCode(cur))).adjust === null, `${fw}: not in its file, not in its code`);
    const next = { ...structuredClone(cur), adjust: true };
    ok(!describeChanges(cur, next, words).length, `${fw}: a backup with it on: the preview says nothing about it`);
    sent.length = 0;
    let err = "";
    try { await applyProfile(old, 0, next, cur, oc); } catch (e) { err = e.message; }
    ok(!err && !sent.some(([id, a]) => id === 0xb5 && a === 3), `${fw}: it goes on without a word, and 0xB5 with 3 is never sent ${err}`);
  }
}

// What can't go on
const no = (o, re, m) => { const p = fitProblem(o, here); ok(re.test(p), m + ": " + p); };
no({ ...back, keys: 61 }, /keyboard with 61 keys; this one has 68/, "another key count");
no({ ...back, from: { board: "Attack Shark X68 HE", layout: "00000000" } }, /saved on Attack Shark X68 HE, whose keys are in a different order/, "another key order");
no({ ...kback, profiles: [...kback.profiles, ...kback.profiles] }, /has 8 profiles; Soul 68 HE holds 4/, "more profiles than the keyboard has");
const wide = fromJson(JSON.stringify({ ...file, layers: 6, keymap: [...file.keymap, file.keymap[0], file.keymap[2]] }));
no(wide, /uses 6 layers; Soul 68 HE has 4/, "layers the keyboard doesn't have, in use");
const T = new Array(N).fill(1);
const wideEmpty = fromJson(JSON.stringify({ ...file, layers: 6, keymap: [...file.keymap, T, T] }));
ok(fitProblem(wideEmpty, here) === "", "extra layers that are empty: fine");
const many = fromJson(JSON.stringify({ ...file, ak: [...file.ak, ...file.ak.slice(0, 4)] }));
no(many, /more than 32 advanced keys/, "more advanced keys than the keyboard holds");
const bad = (f, re, m) => { let e = ""; try { fromJson(typeof f === "string" ? f : JSON.stringify(f)); } catch (x) { e = x.message; } ok(re.test(e), m + ": " + e); };
bad({ ...file, soulhe: 3 }, /newer Soul HE/, "a newer format is refused");
bad({ ...file, ak: ["zz"] }, /damaged \(advanced keys\)/, "damaged advanced keys refused");
bad({ ...file, ak: [file.ak[0].slice(0, 4) + "09" + file.ak[0].slice(6)] }, /kind of advanced key/, "an unknown advanced key type refused");
bad({ ...file, gamepad: { ...file.gamepad, buttons: "ff".repeat(N) } }, /damaged \(gamepad\)/, "a gamepad button past the right trigger refused");
bad("{nope", /not JSON/, "not JSON");
bad({ hello: 1 }, /not a Soul HE profile/, "not a backup");

// the pretend keyboard keeps SOCD in the advanced keys, as the firmware does
const k2 = new Keyboard(fakeKeyboard(), N);
await k2.setAdvancedKey(0, 0, encodeTapHold({ key: A, tap: 2, hold: 3 }));
ok((await k2.socdSet(0, A, D, SOCD.LAST)).result === 2, "pretend keyboard: SOCD on a tap-hold key is refused (IN_OTHER_AK)");
ok(decodeAk((await k2.advancedKeys(0))[0]).termMs === 200, "tap-hold default hold time 200 ms");

// A backup from before 2.26 with Tournament mode and its key: loads without them
{
  const o = JSON.parse(ktext);
  o.tm = 1; o.profiles.forEach((p) => { p.tour = true; p.keymap[1][20] = 0xf8; p.keymap[0][60] = 0xf8; });
  const b = fromJson(JSON.stringify(o));
  ok(!("tm" in b) && b.profiles.every((p) => !("tour" in p) && p.keymap[1][20] === 1 && p.keymap[0][60] === 0), "an older backup with Tournament mode loads without it or its key");
  const k = new Keyboard(fakeKeyboard(), N), cur = await collectKeyboard(k, caps);
  await applyKeyboard(k, b, cur, caps);
  ok((await k.soulInfo()).tournamentFlags === 0 && (await k.cmd(0xd5, 2))[1] === 0, "...and restoring it does not turn Tournament mode on");
}

// A part missing from a file is damage, never "nothing on it"
{
  const cut = (f) => { const o = structuredClone(file); f(o); return o; };
  bad(cut((o) => delete o.keymap), /damaged \(keymap\)/, "no keymap in it");
  bad(cut((o) => o.keymap.pop()), /damaged \(keymap\)/, "a layer missing");
  bad(cut((o) => o.keymap[1].pop()), /damaged \(keymap\)/, "a layer cut short");
  bad(cut((o) => { o.keymap[0][5] = null; }), /damaged \(keymap\)/, "a key without a code");
  bad(cut((o) => { o.act[5] = {}; }), /damaged \(key settings\)/, "a key without its numbers");
  bad(cut((o) => delete o.multi), /damaged \(SOCD and game keys\)/, "no game keys in it");
}

// Macros: a keyboard that doesn't answer is not one that has none
{
  const src = new Keyboard(fakeKeyboard(), N), dst = new Keyboard(fakeKeyboard(), N);
  await src.setMacros(0, [A, 2, 0, 255], 5); await dst.setMacros(0, [D, 2, 0, 255], 5);
  await src.setAdvancedKey(0, 7, [0, E, AK.MACRO, 5, 0, 0, 0, 0, 0, 0, 0, 0]);
  const whole = await collect(src, 0, caps), tx = src.tx;
  for (let at = 0; at < 9; at++) {
    let n = 0; src.tx = async (o) => { if (o[0] === 140 && n++ === at) throw new Error("The keyboard did not answer"); return tx(o); };
    let e = ""; try { await collect(src, 0, caps); } catch (x) { e = x.message; }
    ok(/did not answer/.test(e), `no answer at macro packet ${at + 1}: no backup`);
  }
  src.tx = async (o) => (o[0] === 140 ? new Uint8Array(64).fill(255) : tx(o));
  const none = await collect(src, 0, caps);
  ok(none.macros === null && none.ak && none.act.length === N, "firmware that refuses the command: a good backup without that part");
  src.tx = tx;
  // a file an older program made after such a read: the key has no steps in it
  for (const [m, o] of [["no steps at all", { ...JSON.parse(toJson(whole)), macros: null }], ["steps cut off", { ...JSON.parse(toJson(whole)), macros: "000000ff" }]]) {
    const f = fromJson(JSON.stringify(o)), now = await collect(dst, 0, caps), k = new Keyboard(fakeKeyboard(), N);
    await k.setMacros(0, [D, 2, 0, 255], 5);
    const left = await applyProfile(k, 0, f, now, caps);
    ok(same(left, [{ macro: E }]) && (await k.advancedKeys(0)).every((b) => b[2] !== AK.MACRO) && !describeChanges(now, f, words).some((l) => /a macro/.test(l)), `a file with ${m}: the macro key is left out and told, not tied to other steps`);
  }
  const f = fromJson(JSON.stringify({ ...JSON.parse(toJson(whole)), macros: null }));
  ok((await applyProfile(src, 0, f, await collect(src, 0, caps), caps)).length === 0 && (await src.advancedKeys(0))[7][2] === AK.MACRO, "...but on its own keyboard, where that key is the same, it stays");
}

// Quick Stop goes with its pairs, the depth floor with its depth
{
  const a = new Keyboard(fakeKeyboard(), N), b = new Keyboard(fakeKeyboard(), N), S = 32, Z = [[W, S], [A, D], null, null];
  await a.setQuickStop(0, 1, 40); await a.setDepthFloor(0, true, 20); await b.pairs(Z); await b.setQuickStop(2, 1, 40); await b.setDepthFloor(3, true, 40);
  const one = fromJson(toJson(await collect(a, 0, caps))), was = await collectKeyboard(b, caps), cur = await collect(b, 0, caps);
  ok(describeChanges(cur, one, words).some((l) => l === "Quick Stop on (40 ms) for #31 + #33") && describeChanges(await collect(a, 1, caps), one, words).some((l) => l === "Depth floor off → on (20u)"), "the preview names the keys and the depth");
  await applyProfile(b, 0, one, cur, caps);
  ok((await b.quickStop(0)).mask === 2 && (await b.quickStop(2)).mask === 1 && (await b.proof()).floorUnits === 40, "one profile onto a keyboard with the pairs in another order: A + D again, the other profiles as they were");
  const code = await fromCode(await toCode(one, { caps: BOARD.defaultKeymap[0], travelUm: 4000 }));
  ok(same(code.qs, one.qs), "a share code carries the pairs");
  await b.pairs([[W, S], null, null, null]);
  const c2 = await collect(b, 1, caps); ok(same(await applyProfile(b, 1, one, c2, caps), [{ quickStop: [A, D] }]) && (await b.quickStop(1)).mask === 0, "a keyboard without that pair: off, and told");
  await b.pairs(Z);
  const all = fromJson(toJson(await collectKeyboard(a, caps))), now = await collectKeyboard(b, caps);
  ok(describeKeyboard(now, all, words).at(-1).lines.some((l) => /pairs/.test(l)), "whole keyboard: the preview says the pairs change");
  await applyKeyboard(b, all, now, caps);
  const x = await collectKeyboard(b, caps), y = await collectKeyboard(a, caps);
  ok(same(x.pairs, y.pairs) && same(x.profiles.map((p) => [p.qs, p.floor]), y.profiles.map((p) => [p.qs, p.floor])) && (await b.proof()).floorUnits === 20, "whole keyboard: pairs, Quick Stop and the floor's depth go on");
  await applyKeyboard(b, now, x, caps);
  ok(same(await collectKeyboard(b, caps), now) && was.profiles[3].floorUnits === 40, "and Undo puts them back");
}

// The key that always wins is a setting too
{
  const x = await collect(new Keyboard(fakeKeyboard(), N), 0, caps), y = structuredClone(x);
  x.socd = [{ a: A, b: D, mode: SOCD.FIRST }]; y.ak = null;
  y.socd = [{ a: D, b: A, mode: SOCD.FIRST }]; ok(same(describeChanges(x, y, words), ["SOCD set on #33 + #31 (#33 wins)"]), "SOCD the other way round: the preview shows it");
  y.socd = [{ a: D, b: A, mode: SOCD.SECOND }]; ok(!describeChanges(x, y, words).length, "the same winner written the other way: no change");
}

console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} ok`);
process.exitCode = fails ? 1 : 0;
