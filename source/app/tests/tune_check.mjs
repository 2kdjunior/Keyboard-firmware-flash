// The numbers behind Actuation, Key Print and the undos, without a page:
// Key Print's settings on a keyboard with more than 72 keys (protocol.mjs
// kpApply), distances in mm that say what was typed (tune.mjs), one undo that
// puts everything back (undo.mjs), what Key Print has and still needs
// (printplan.mjs), and the presets against the firmware's limits.
// usage: node tune_check.mjs
import assert from "node:assert";
import { Keyboard, webHidTransport, AK, KP_APPLY_INTENT, KP_APPLY_DEAD_ZONES, KP_APPLY_ULTRA, SOCD, toUnits, toMm } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { mmText, snap, nudge, readNumber, speedText } from "../tune.mjs";
import { readAll, putAll, createUndo, stopped } from "../undo.mjs";
import { progress, progressLine, groupLine, groupsOf, resultLine, plannedKey, planWords } from "../printplan.mjs";
import { pointsOf, createStory, createExample } from "../tryit.mjs";
import { GAMES } from "../games.mjs";
let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const big = () => fakeKeyboard({ board: { numKeys: 104, keymap: [...Array(4)].map(() => new Array(104).fill(4)), pairs: [[31, 33], [17, 32]] }, strokes: (k, s) => (s > 0 ? 40 : 0) });

// ---- Key Print on 104 keys: the command's bitmap ends at key 71
{
  const kb = new Keyboard(big(), 104);
  await kb.keyPrint(true); await sleep(20); await kb.keyPrint(false);
  const sug = await kb.kpSuggestions(), old = await kb.actuations(0);
  const n = await kb.kpApply(0, [70, 71, 72, 80, 103], KP_APPLY_INTENT | KP_APPLY_DEAD_ZONES | KP_APPLY_ULTRA);
  const act = await kb.actuations(0), soul = await kb.soulKeys(0);
  ok(n === 5, `five keys asked, five changed (${n})`);
  for (const k of [71, 72, 80, 103]) ok(act[k].point === sug[k].point && act[k].rtDown === sug[k].rtDown && act[k].rtUp === sug[k].rtUp
    && soul[k].topDz === sug[k].topDz && soul[k].itPoint === sug[k].itPoint && soul[k].ultra === sug[k].ultraOk && soul[k].intent, `key ${k}: Key Print's numbers are on it`);
  ok(act[73].point === old[73].point && act[79].point === old[79].point, "the keys next to them stay as they were");
}

// ---- What is typed is what is shown, on every travel
for (const travel of [3200, 3500, 4000, 4200]) {
  let bad = [];
  for (let c = 1; c <= Math.floor(travel / 50); c++) { const t = (c * 0.05).toFixed(2), u = toUnits(+t, travel); if (u >= 1 && mmText(u, travel) !== t) bad.push(`${t}->${mmText(u, travel)}`); }
  ok(!bad.length, `${travel / 1000} mm travel: every 0.05 typed comes back the same ${bad.slice(0, 4)}`);
  bad = [];
  for (let u = 0; u <= 255; u++) if (Math.abs(+mmText(u, travel) - toMm(u, travel)) > travel / 255 / 2000 + 0.00501) bad.push(u);
  ok(!bad.length, `${travel / 1000} mm travel: never further from the truth than half a step ${bad.slice(0, 4)}`);
  for (const step of [0, 0.05, 0.1]) {
    let u = 4, n = 0;
    while (u < 250 && n < 400) { const v = nudge(u, 1, step, travel); if (v <= u) { ok(false, `up from ${u} by ${step} stuck at ${v}`); break; } u = v; n++; }
    while (u > 4 && n < 900) { const v = nudge(u, -1, step, travel); if (v >= u) { ok(false, `down from ${u} by ${step} stuck at ${v}`); break; } u = v; n++; }
    ok(n < 900, `${travel / 1000} mm, ${step}: the arrow keys always move`);
  }
}
ok(mmText(snap(77, 0.1, 4000), 4000) === "1.20" && snap(77, 0, 4000) === 77, "dragging lands on round numbers, Finest on every step");
ok(mmText(nudge(toUnits(1.2, 4000), 1, 0.1, 4000), 4000) === "1.30" && mmText(nudge(116, -1, 0.1, 4000), 4000) === "1.80", "arrow keys go to the next round number");
ok(readNumber("1,25 mm") === 1.25 && readNumber(".3") === 0.3 && readNumber("abc") === null && readNumber("") === null, "typed numbers: comma, no zero, nonsense");
ok(speedText(6, 4000) === "94 mm/s", "speed in mm a second");
{
  const { editNumbers } = await import("../tune.mjs");
  const label = { textContent: "Fires at" };
  const slider = { min: 4, max: 250, value: 116, dataset: {}, labels: [label], addEventListener() {}, dispatchEvent() {} };
  const val = { textContent: "1.82 mm", classList: { add() {} }, tabIndex: 0, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, querySelector: () => null, title: "" };
  const hadDoc = globalThis.document, hadObs = globalThis.MutationObserver;
  const watchers = [];
  globalThis.document = { createElement: () => ({}) };
  globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; watchers.push(this); } observe() {} };
  editNumbers([{ slider, val }], { travelUm: () => 4000, stepMm: () => 0.1 });
  ok(val.attrs["aria-label"] === "Fires at, 1.82 mm" && val.attrs.role === "button", "the number button is named by the field and the value: " + val.attrs["aria-label"]);
  label.textContent = "Slow press fires at";
  watchers.forEach((o) => o.cb());
  ok(val.attrs["aria-label"] === "Slow press fires at, 1.82 mm", "the name follows the field when the label changes and the number stays: " + val.attrs["aria-label"]);
  globalThis.document = hadDoc; globalThis.MutationObserver = hadObs;
}

// ---- One undo that puts everything back
{
  const dev = fakeKeyboard(), kb = new Keyboard(dev), ctx = { kb, kbId: "a", profile: 1, gameKeys: true, v208: true };
  // a pair set in another program (libhmk behaviour the picker has no name for), Quick Stop, a tap-hold
  await kb.socdSet(1, 31, 33, SOCD.FIRST, true);
  await kb.setAdvancedKey(1, 9, new Uint8Array([0, 17, 1, 32, 9, 0, 0, 0, 0, 0, 0, 0]));
  await kb.setQuickStop(1, 1, 60);
  await kb.setActuations(1, 5, [{ point: 200, rtDown: 20, rtUp: 3, continuous: true }]);
  const before = JSON.stringify(await readAll(kb, 1, ctx)), other = JSON.stringify(await readAll(kb, 0, ctx));
  const u = createUndo(ctx);
  await u.begin("quick", "Movement keys");
  await kb.setActuations(1, 0, [...Array(68)].map(() => ({ point: 9, rtDown: 1, rtUp: 1, continuous: false })));
  await kb.setSoulKeys(1, 0, [...Array(68)].map(() => ({ intent: false, ultra: true, keyPrint: false, topDz: 3, bottomDz: 3, itSpeed: 9, itPoint: 9, itLift: 9 })));
  await kb.socdSet(1, 31, 33, SOCD.LAST, true); await kb.socdSet(1, 17, 32, SOCD.LAST, true);
  await kb.setLowest(1, true); await kb.setQuickStop(1, 0, 40); await kb.setNeighbourGuard(1, false);
  u.done();
  ctx.profile = 0;                                           // looking at another profile now
  ok(await u.undo("game") === null, "another part's Undo doesn't touch it");
  ok((await u.undo("quick"))?.profile === 1, "undone, and it says which profile");
  ok(JSON.stringify(await readAll(kb, 1, ctx)) === before, "every key, pair, switch and the other program's pair are back, byte for byte");
  ok(JSON.stringify(await readAll(kb, 0, ctx)) === other, "the profile on screen is untouched");
  // Only the last change
  await u.begin("quick", "Typing"); u.done(); await u.begin("game", "CS2"); u.done();
  ok(!u.of("quick") && u.of("game"), "after a newer change the older Undo waits");
  await u.undo("game"); ok(u.of("quick")?.name === "Typing", "the newer one undone: the older one can be undone again");
  await u.begin("game", "CS2"); u.done();
  ctx.kbId = "b"; ok(!u.of("game"), "another keyboard: no Undo"); ctx.kbId = "a"; ok(!!u.of("game"), "the same one back: still there");
}
// Undo twice goes back twice, byte for byte
{
  const kb = new Keyboard(fakeKeyboard()), ctx = { kb, kbId: "a", profile: 0, gameKeys: true, v208: true }, u = createUndo(ctx);
  const state = async () => JSON.stringify(await readAll(kb, 0, ctx)), first = await state();
  await u.begin("quick", "Typing"); await kb.setActuations(0, 0, [...Array(68)].map(() => ({ point: 96, rtDown: 0, rtUp: 0, continuous: false }))); u.done();
  const second = await state();
  await u.begin("cost", "this change"); await kb.setActuations(0, 30, [{ point: 20, rtDown: 5, rtUp: 9, continuous: true }]); u.done();
  await u.undo("cost"); ok(await state() === second, "undone once: the setup before it");
  await u.undo("quick"); ok(await state() === first && !u.of("quick"), "undone twice: how it all began");
}
// The page could not read the keyboard again: Undo is still there
{
  const kb = new Keyboard(fakeKeyboard()), ctx = { kb, kbId: "a", profile: 0, gameKeys: true, v208: true }, u = createUndo(ctx);
  await u.begin("quick", "Typing"); await kb.setActuations(0, 0, [...Array(68)].map(() => ({ point: 96, rtDown: 0, rtUp: 0, continuous: false }))); u.done();
  let n = 0;
  try { await u.undo("quick", async () => { n++; throw new Error("The keyboard did not answer"); }); } catch { /* told */ }
  ok(n === 1 && u.of("quick"), "reload failed: Undo is still there");
  await u.undo("quick", async () => {});
  ok(!u.of("quick") && (await kb.actuations(0))[0].point !== 96, "pressed again: the keys go back and Undo is done");
}
// A write that did not take: Undo is not let go of
{
  const kb = new Keyboard(fakeKeyboard()), ctx = { kb, kbId: "a", profile: 0, gameKeys: true, v208: true }, u = createUndo(ctx), set = kb.setActuations, first = JSON.stringify(await readAll(kb, 0, ctx));
  await u.begin("quick", "Typing"); await kb.setActuations(0, 3, [{ point: 20, rtDown: 5, rtUp: 9, continuous: true }]); u.done();
  kb.setActuations = async () => {};
  let e = ""; try { await u.undo("quick"); } catch (x) { e = x.message; }
  ok(/did not go back/.test(e) && u.of("quick"), "not all of it went back: it says so and Undo is still there");
  kb.setActuations = set; await u.undo("quick");
  ok(JSON.stringify(await readAll(kb, 0, ctx)) === first && !u.of("quick"), "pressed again: everything is back");
}
// A macro key's steps were recorded over since: Undo brings the old steps back too
{
  const kb = new Keyboard(fakeKeyboard()), ctx = { kb, kbId: "a", profile: 0, gameKeys: true, v208: true }, u = createUndo(ctx);
  const key = new Uint8Array(12), steps = (kc) => Uint8Array.from([kc, 1, 0, 0, kc, 0, 0, 0]); key.set([0, 40, AK.MACRO, 0]);
  await kb.setMacros(0, steps(4)); await kb.setAdvancedKey(0, 2, key);
  const was = [...(await kb.macros(0))].join(), all = JSON.stringify(await readAll(kb, 0, ctx));
  await u.begin("quick", "Typing"); u.done();
  await kb.setAdvancedKey(0, 2, new Uint8Array(12)); await kb.setMacros(0, steps(9));
  await u.undo("quick");
  ok([...(await kb.macros(0))].join() === was && JSON.stringify(await readAll(kb, 0, ctx)) === all, "a macro recorded over since: the key plays its old steps again");
}
// An answer that comes after the program gave up is not the next command's
{
  const ls = [], fake = fakeKeyboard(); let slow = 0, line = Promise.resolve();   // answers come in the order asked
  const device = { opened: true, addEventListener: (t, f) => ls.push(f), async sendReport(id, out) { const q = new Uint8Array(out), ms = slow; slow = 0;
    line = line.then(async () => { const r = await fake(q); await sleep(ms); ls.forEach((f) => f({ data: new DataView(r.buffer) })); }); } };
  const kb = new Keyboard(await webHidTransport(device));
  await kb.setActuations(0, 0, [...Array(68)].map((_, i) => ({ point: 10 + i, rtDown: 1, rtUp: 1, continuous: false })));
  const right = JSON.stringify(await kb.actuations(0));
  slow = 1600; let e = "";
  try { await kb.actuations(0); } catch (x) { e = x.message; }
  const late = await kb.actuations(0).catch((x) => x.message);
  ok(/did not answer/.test(e) && JSON.stringify(late) === right, "a late answer is thrown away: every key keeps its own numbers");
  await kb.setActuations(0, 0, [{ point: 77, rtDown: 1, rtUp: 1, continuous: false }]);
  ok((await kb.actuations(0))[0].point === 77, "and the next commands get their own answers");
}
// The cable comes out half way: Undo works once it is back
{
  const dev = fakeKeyboard(); let left = Infinity;
  const kb = new Keyboard(async (o) => { if (left-- <= 0) throw new Error("The keyboard did not answer"); return dev(o); });
  const ctx = { kb, kbId: "a", profile: 0, gameKeys: true, v208: true }, u = createUndo(ctx);
  const before = JSON.stringify(await readAll(kb, 0, ctx));
  await u.begin("quick", "Typing");
  left = 2; let e = null;
  try { await kb.setActuations(0, 0, [...Array(68)].map(() => ({ point: 96, rtDown: 0, rtUp: 0, continuous: false }))); } catch (x) { e = x; }
  left = Infinity;
  ok(e && u.of("quick").half && /went away.*Press Undo/.test(stopped("Typing", e)), "stopped half way: says so");
  ok(JSON.stringify(await readAll(kb, 0, ctx)) !== before, "(some keys had changed)");
  await u.undo("quick");
  ok(JSON.stringify(await readAll(kb, 0, ctx)) === before, "and Undo puts those back");
}
// Firmware from before 2.06 / 2.08: those parts are never asked for
{
  const asked = new Set(), dev = fakeKeyboard();
  const kb = new Keyboard(async (o) => { asked.add(o[0]); return dev(o); });
  await putAll(kb, await readAll(kb, 0, { gameKeys: false, v208: false }));
  ok(![0xcf, 0xd0, 0xd2, 0xb2].some((c) => asked.has(c)), "older firmware: only commands it has");
}

// ---- What a recording still needs, and what Auto optimise did
{
  const name = (k) => ({ 17: "W", 31: "A", 32: "S", 33: "D" })[k] || "k" + k, move = [31, 33, 17, 32];
  const st = [...Array(68)].map((_, k) => ({ strokes: { 17: 9, 31: 8, 32: 3, 33: 0, 40: 12 }[k] || 0, depth: 180, downSpeed: 40 }));
  const p = progress(st, move);
  ok(p.ready.join() === "17,31,40" && p.missing.map((m) => m.k + ":" + m.n).join() === "33:8,32:5", "8 presses is ready, 7 is not");
  ok(/needed: D 8, S 5\. 1 other key is ready/.test(progressLine(p, move, name)), progressLine(p, move, name));
  st[32].strokes = st[33].strokes = 20;
  ok(/^Enough for A D W S\./.test(progressLine(progress(st, move), move, name)), "enough: says stop when you like");
  ok(!/undefined|Enough for \./.test(progressLine(progress(st, []), [], name)), "a number pad has no movement keys");
  const act = [...Array(68)].map(() => ({ point: 116, rtDown: 11, rtUp: 11 })), soul = [...Array(68)].map(() => ({ intent: true, ultra: false, itPoint: 8 }));
  const act2 = act.map((a, k) => (move.includes(k) ? { point: 64, rtDown: 11, rtUp: 8 } : a)), soul2 = soul.map((x, k) => (move.includes(k) ? { ...x, ultra: true } : x));
  const line = groupLine("W A S D", move, { act, soul }, { act: act2, soul: soul2 }, st, st.map(() => ({ stricter: false })), 4000);
  ok(/^W A S D: fire at 0\.10 mm .*because.*; a slow press fires at 1\.00 mm \(was 1\.82\), because you press about 2\.82 mm deep; let go sooner, after 0\.13 mm \(was 0\.17\)/.test(line), line);
  ok(/already right/.test(groupLine("Others", [40], { act, soul }, { act, soul }, st, [], 4000)), "nothing changed: says so");
  ok(groupsOf([17, 40], move).map(([g, k]) => g + k).join() === "move17,other40", "groups");
  ok(/^2 keys are ready to tune\. You press 2\.8 mm deep at 627 mm\/s/.test(resultLine([{ g: { ok: true }, s: st[17] }, { g: { ok: true }, s: st[40] }, { g: { ok: false }, s: st[0] }], 4000)), "the result in one sentence");
}

// ---- What Auto optimise would do, told before: the same numbers it then writes
{
  const kb = new Keyboard(fakeKeyboard({ strokes: (k, t) => (t > 0 && k < 40 ? 20 : 0) })), move = [31, 33, 17, 32];
  await kb.keyPrint(true); await sleep(20); await kb.keyPrint(false);
  const st = await kb.kpStats(), sug = await kb.kpSuggestions(), act = await kb.actuations(0), soul = await kb.soulKeys(0);
  const ready = st.map((_, k) => k).filter((k) => sug[k].ok), m = ready.filter((k) => move.includes(k)), o = ready.filter((k) => !move.includes(k));
  const plan = new Map(ready.map((k) => [k, plannedKey(act[k], soul[k], sug[k], move.includes(k))]));
  await kb.kpApply(0, m, 7); await kb.kpApply(0, o, 3);
  const act2 = await kb.actuations(0), soul2 = await kb.soulKeys(0);
  ok(ready.length > 4 && ready.every((k) => { try { assert.deepEqual(plan.get(k), { act: act2[k], soul: soul2[k] }); return true; } catch (e) { console.log(e.message); return false; } }), `the plan is what gets written (${ready.length} keys)`);
  const a = { act: { point: 116, rtDown: 11, rtUp: 11 }, soul: { intent: true, ultra: false, itPoint: 8, itSpeed: 6, itLift: 9, topDz: 0, bottomDz: 0 } };
  const s = { depth: 180, restWobble: 3, shallowFires: 0 }, g = { point: 64, rtDown: 11, rtUp: 8, itSpeed: 6, itPoint: 8, itLift: 8, topDz: 4, bottomDz: 0, ultraOk: true, stricter: false };
  const w = (x, gg, moves, ss = s) => planWords(x, plannedKey(x.act, x.soul, gg, moves), ss, gg, 4000);
  const one = w(a, g, true);
  ok(one.changes.join(", ") === "fast press 0.13 \u2192 0.10 mm, slow press 1.82 \u2192 1.00 mm, lets go after 0.17 \u2192 0.13 mm, ignored at the top 0.00 \u2192 0.06 mm" && /2\.8 mm deep and it sits still/.test(one.why), "one key: from what to what, and why: " + one.changes.join(", ") + ". " + one.why);
  ok(/fired early on 4 light touches/.test(w(a, { ...g, stricter: true, ultraOk: false, itSpeed: 10 }, true, { ...s, shallowFires: 4 }).why), "stricter: says why");
  const off = w({ act: { ...a.act, rtDown: 0 }, soul: { ...a.soul, intent: false } }, g, false);
  ok(/fast press off \u2192 0\.13 mm/.test(off.changes[0]) && /presses again after off \u2192 0\.17 mm/.test(off.changes.join()), "something that was off: " + off.changes.join(", "));
  const more = w(a, { ...g, rtDown: 22 }, true);
  ok(more.again && !one.again && !off.again && /presses again after 0\.17 \u2192 0\.35 mm/.test(more.changes.join()) && /more movement to press again/.test(more.why), "a longer way to press again is told: " + more.why);
  ok(!planWords(plannedKey(a.act, a.soul, g, true), plannedKey(a.act, a.soul, g, true), s, g, 4000).changes.length, "already so: nothing to say");
}

// ---- Every setup's numbers are ones the firmware keeps as they are (docs/PROTOCOL.md, Value checks)
for (const g of GAMES) for (const travel of [3200, 4000]) {
  const p = toUnits(g.setup.firm, travel), rt = toUnits(g.setup.rt, travel);
  ok(p >= 4 && p <= 250 && (!g.setup.rt || rt >= 4) && mmText(p, travel) === g.setup.firm.toFixed(2) && (!g.setup.rt || mmText(rt, travel) === g.setup.rt.toFixed(2)), `${g.short} on ${travel / 1000} mm: ${g.setup.firm} and ${g.setup.rt} mm`);
}

// ---- Where a key fires and lets go (Try it)
{
  const a = { point: 116, rtDown: 11, rtUp: 8 }, n = { intent: false, ultra: false, itPoint: 8, itLift: 9 };
  const p = (act, soul, o, peak) => JSON.stringify(pointsOf({ act: { ...a, ...act }, soul: { ...n, ...soul } }, o, peak));
  ok(p({}, {}, {}, 200) === '{"fast":null,"slow":116,"letgo":192}', "Normal, Rapid Trigger: 8 up from the deepest point " + p({}, {}, {}, 200));
  ok(p({ rtUp: 0 }, {}, {}, 200) === '{"fast":null,"slow":116,"letgo":189}', "one number for both ways");
  ok(p({ rtDown: 0 }, {}, {}, 200) === '{"fast":null,"slow":116,"letgo":110}', "Rapid Trigger off: a little above where it fired");
  ok(p({}, { intent: true }, {}, 0) === '{"fast":8,"slow":116,"letgo":null}', "Intent Trigger: two points; nothing to let go yet");
  ok(p({ point: 5 }, { ultra: true }, { ultraPoint: 6 }, 9) === '{"fast":null,"slow":5,"letgo":1}', "a slow point above the fast one: only the one that counts");
  ok(p({ rtDown: 0 }, { intent: true }, {}, 100) === '{"fast":8,"slow":116,"letgo":91}', "Intent Trigger alone: its own let-go distance");
  ok(p({}, {}, { lowest: { point: 6, firm: 38 } }, 50) === '{"fast":6,"slow":38,"letgo":42}', "Lowest point mode: what it learnt decides");
}
// ---- Try it in words: slow, fast, not deep enough, and pressed again without coming up
{
  const mm = (u) => mmText(u, 4000), act = { point: 116, rtDown: 11, rtUp: 11 }, soul = { intent: true, ultra: false, itPoint: 8, itLift: 9 };
  const run = (story, p, rt, list) => { let t = 0; const out = []; for (const [travel, pressed, byIntent] of list) { const x = story.step({ travel, pressed: !!pressed, byIntent: !!byIntent }, p, rt, t += 40, mm); if (x !== out.at(-1)) out.push(x); } return out; };
  const p = pointsOf({ act, soul }), s = createStory();
  ok(/slowly/.test(s.next(p, true)), "first: press slowly");
  ok(run(s, p, true, [[0], [10], [40], [80], [100], [120, 1], [200, 1], [0]]).join(" | ") === " | going down, not fired yet | slow, so it waits for 1.82 mm | slow press, fired at 1.82 mm", "a slow press");
  ok(/fast/.test(s.next(p, true)), "then: press fast");
  ok(run(s, p, true, [[90, 1, 1], [230, 1, 1], [0]]).join(" | ") === "fast press, fired at 0.13 mm", "a fast press");
  ok(/lift it a little/.test(s.next(p, true)) && s.next(p, false) === "", "then: lift and push, only with Rapid Trigger on");
  ok(run(s, p, true, [[230, 1, 1], [150], [150], [180, 1], [230, 1], [0]]).join(" | ") === "fast press, fired at 0.13 mm | let go, and still half down | pressed again, without coming up | fast press, fired at 0.13 mm, and pressed again" && s.next(p, true) === "", "pressed again half way, and nothing left to try");
  ok(run(s, p, true, [[20], [40], [60], [60], [40], [20], [0]]).at(-1) === "not deep enough, did not fire", "a slow press that stops short");
  ok(run(s, p, true, [[60], [0]]).at(-1) === "let go", "a tap between two readings is not called a press that did not fire");
  const n = pointsOf({ act: { ...act, rtDown: 0 }, soul: { ...soul, intent: false } }), o = createStory();
  ok(o.next(n, false) === "" && run(o, n, false, [[60], [120, 1], [0]]).at(-1) === "fired at 1.82 mm", "Normal: one point, no fast or slow");
  // the pretend keyboard's example does each of them, with every kind of setting
  for (const [a, x, want] of [[act, soul, "again,fast,slow"], [{ ...act, rtDown: 0, rtUp: 0 }, soul, "fast,slow"], [act, { ...soul, intent: false }, "again,slow"]]) {
    const q = pointsOf({ act: a, soul: x }), st = createStory(), ex = createExample(), rt = { down: a.rtDown, up: a.rtUp };
    for (let t = 0; t < 22000; t += 33) st.step(ex(t, q, rt), q, !!a.rtDown, t, mm);
    ok([...st.did].sort().join() === want, "the example: " + [...st.did].sort().join());
  }
}
console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
