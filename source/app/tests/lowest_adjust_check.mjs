// Firmware 2.18, "every key adjusts itself": the two commands in protocol.mjs
// (0xBB, what else each key learned, six keys an answer; 0xB5 with 3, the
// switch per profile), the pretend keyboards that answer them and the older
// ones that refuse, and the words for why a key is not lower (whylower.mjs),
// with its numbers checked against the firmware's (core/soul_core.h).
// usage: node lowest_adjust_check.mjs
import { readFileSync } from "node:fs";
import { Keyboard, CMD, FLAG, learnReply, decodeLearnedKey, encodeLearnedKey, decodeLearned, encodeLearned, LP_MORE_SIZE, LP_MORE_KEYS, LP_MORE_CURRENT } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { oldSoul } from "./oldsoul.mjs";
import { LADDER, LP, stepOf, lowerReasons, lowerWords } from "../whylower.mjs";

let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const refused = async (f) => { try { await f(); return false; } catch (e) { return /refused/.test(e.message); } };
const W = 17, A = 31, S = 32, D = 33, Q = 16, E = 18, SPACE = 61, FN = 63, ESC = 0;

// ---- one key, nine bytes
{
  const key = { letGoLearned: -4, letGo: 7, slow: 26, depth: 180, careful: { speed: 1, slow: 2, letGo: 3 }, seen: { speed: 6, deep: 29, bounce: 9 },
    trial: { speed: false, slow: true, letGo: false }, plain: false, lift: true, over: { speed: false, slow: true } };
  const b = encodeLearnedKey(key);
  ok(same(b, [0xfc, 7, 26, 180, 1 | (2 << 2) | (3 << 4), 6, 29, 9, 2 | 16 | 64]), "a key is nine bytes, as docs/PROTOCOL.md has them", b.join());
  ok(b.length === LP_MORE_SIZE && same(decodeLearnedKey(b), key), "and reads back the same");
  ok(decodeLearnedKey([0x80, 0, 0, 0, 0, 0, 0, 0, 0]).letGoLearned === -128 && decodeLearnedKey([0x7f, 0, 0, 0, 0, 0, 0, 0, 0]).letGoLearned === 127, "the learned let-go change is signed");
  const t = (f) => decodeLearnedKey([0, 0, 0, 0, 0, 0, 0, 0, f]);
  ok(same(t(1).trial, { speed: true, slow: false, letGo: false }) && same(t(4).trial, { speed: false, slow: false, letGo: true }) && !t(7).plain && t(8).plain, "flags: on trial per kind, and a key without early presses");
  ok(!t(15).lift && t(16).lift && !t(16).plain && same(t(16).over, { speed: false, slow: false }), "flag bit 4: its let-go distance is the lift");
  ok(same(t(32).over, { speed: true, slow: false }) && same(t(64).over, { speed: false, slow: true }) && same(t(31).over, { speed: false, slow: false }) && !t(96).lift, "flag bits 5 and 6: how strict it is, its slow press point, is over where the key starts");
  ok(same(encodeLearnedKey({ plain: true, over: { speed: true } }), [0, 0, 0, 0, 0, 0, 0, 0, 8 | 32]) && same(encodeLearnedKey({}), new Array(9).fill(0)), "what is left out is 0");
  const none = decodeLearnedKey(new Uint8Array(9));
  ok(none.slow === 0 && none.letGo === 0 && none.depth === 0 && !none.plain && !none.lift && !none.over.speed && !none.over.slow, "all zero: the key does not learn here, no let-go, depth not known");
}

// ---- one answer
{
  const keys = [...Array(8)].map((_, i) => ({ letGoLearned: i - 3, letGo: 5 + i, slow: 20 + i, depth: 100 + i, careful: { speed: i & 3, slow: 0, letGo: 0 },
    seen: { speed: 0, deep: 0, bounce: 0 }, trial: { speed: false, slow: false, letGo: false }, plain: false, lift: i === 1, over: { speed: i === 2, slow: i === 3 } }));
  const r = encodeLearned({ bits: 5, current: 2, keys });
  ok(r.length === 64 && r[0] === 0xbb && r[0] === CMD.LP_MORE && r[1] === 1 && r[2] === 5 && r[3] === LP_MORE_KEYS && LP_MORE_KEYS === 6, "an answer: 0xBB, layout 1, the bit per profile, six keys at most");
  ok(4 + LP_MORE_KEYS * LP_MORE_SIZE <= LP_MORE_CURRENT && LP_MORE_CURRENT === 58 && r[58] === 2, "six keys of nine bytes end before byte 58, the profile the keyboard is on");
  const back = decodeLearned(r);
  ok(back.layout === 1 && back.bits === 5 && back.current === 2 && same(back.keys, keys.slice(0, 6)), "and it reads back the same");
  ok(decodeLearned(encodeLearned({ keys: [] })).current === 0 && encodeLearned({ bits: 1, current: 3 })[58] === 3, "the profile is there with no keys too");
  ok(decodeLearned(encodeLearned({ keys: [] })).kept === true && encodeLearned({ kept: false })[59] === 0 && decodeLearned(encodeLearned({ kept: false, keys })).kept === false, "byte 59: the keyboard keeps these values, or has no room for them");
  const few = decodeLearned(encodeLearned({ bits: 0, keys: keys.slice(0, 2) }));
  ok(few.keys.length === 2, "the last answer of a keyboard has the keys that are left");
  const lie = r.slice(); lie[3] = 200;
  ok(decodeLearned(lie).keys.length === 6, "a count past six reads six keys, never past the answer");
}

// ---- every key of the keyboard, six at a time
{
  const asked = [];
  const all = [...Array(68)].map((_, i) => ({ letGoLearned: 0, letGo: 0, slow: i + 1, depth: 0 }));
  const tx = async (q) => { asked.push([q[0], q[1]]); return encodeLearned({ bits: 2, current: 3, keys: all.slice(q[1], q[1] + 6) }); };
  const m = await new Keyboard(tx, 68).lowestMore();
  ok(asked.length === 12 && asked.every(([c, off], i) => c === 0xbb && off === i * 6), "68 keys: twelve questions, at 0, 6, .. 66", JSON.stringify(asked));
  ok(m.bits === 2 && m.current === 3 && m.keys.length === 68 && m.keys.every((k, i) => k.slow === i + 1), "and every key is in its place; the profile the keyboard is on comes with them");
  asked.length = 0;
  const m5 = await new Keyboard(tx, 5).lowestMore();
  ok(asked.length === 1 && m5.keys.length === 5, "a keyboard with five keys: one question, five keys");
  const other = async (q) => { const r = encodeLearned({ bits: 0, keys: all.slice(q[1], q[1] + 6) }); r[1] = 2; return r; };
  ok((await new Keyboard(other, 68).lowestMore()) === null, "an answer laid out another way: not read (null)");
  const no = async (q) => { const r = new Uint8Array(64); r[0] = 0xff; return r; };
  ok(await refused(() => new Keyboard(no, 68).lowestMore()), "a keyboard that refuses 0xBB: an error, as for every command");
  const empty = async () => encodeLearned({ bits: 0, keys: [] });
  ok((await new Keyboard(empty, 68).lowestMore()).keys.length === 0, "an answer with no keys in it ends the reading");
}

// ---- 0xB5: the switch, and who can
{
  const r = new Uint8Array(64);
  r.set([0xb5, 1, 0, 0, 0, 1, 4, 1], 0); r[20] = 0xff;
  const older = learnReply(r);
  ok(older.onboard && !older.adjusts && older.adjustOn === 0, "an answer without bit 1 in byte 7: it can't, and byte 20 is not read (older firmware leaves anything there)");
  r[7] = 3; r[20] = 5;
  const now = learnReply(r);
  ok(now.onboard && now.adjusts && now.adjustOn === 5 && now.on === 1 && now.profiles === 4, "with bit 1: it can, byte 20 is the bit per profile");
  r[7] = 2;
  ok(!learnReply(r).onboard && learnReply(r).adjusts, "bit 0 and bit 1 are two things");

  const sent = [];
  const fk = fakeKeyboard(), kb = new Keyboard(async (q) => { sent.push([...q.slice(0, 5)]); return fk(q); }, 68);
  const first = await kb.learn();
  ok(first.adjusts && first.adjustOn === 0, "the pretend keyboard can, and it is off in every profile");
  const on = await kb.setAdjust(1, true);
  ok(same(sent.at(-1), [0xb5, 3, 1, 1, 0]) && on.adjustOn === 2 && on.adjusts, "setAdjust(1, true): 0xB5 3 1 1, answered as a read", JSON.stringify(sent.at(-1)));
  ok((await kb.learn()).adjustOn === 2 && (await kb.lowestMore()).bits === 2, "0xB5 and 0xBB both say where it is on");
  const lock = await kb.setLearn(1, true, 2);
  ok(lock.adjustOn === 2 && lock.locked === 2 && lock.trim[1] === 2, "locking and trimming leave the switch as it is");
  const off = await kb.setAdjust(1, false);
  ok(same(sent.at(-1), [0xb5, 3, 1, 0, 0]) && off.adjustOn === 0 && off.locked === 2 && off.trim[1] === 2, "the switch leaves the lock and the trim as they are");
  ok(await refused(() => kb.cmd(CMD.LEARN, 3, 4, 1)) && await refused(() => kb.cmd(CMD.LEARN, 3, 0, 2)) && await refused(() => kb.cmd(CMD.LEARN, 4)), "no such profile, a value past 1, no such call: refused");
  await kb.setAdjust(0, true); await kb.setAdjust(3, true);
  ok((await kb.learn()).adjustOn === 9, "a bit per profile");
}

// ---- which keys learn, on the pretend keyboard
{
  const fk = fakeKeyboard(), kb = new Keyboard(fk, 68);
  let m = await kb.lowestMore();
  ok(m.keys.length === 68 && m.current === 0 && m.keys.every((k) => k.slow === 0 && k.letGo === 0 && !k.lift && !k.plain), "both switches off: no key learns in this profile");
  ok(m.keys[ESC].over.speed && m.keys[ESC].over.slow && !m.keys[W].over.speed && !m.keys[W].over.slow && !m.keys[Q].over.slow, "over its start: Esc (stricter, and a deeper slow press), not W; told whether the key learns here or not", JSON.stringify(m.keys[ESC]));
  ok(m.keys[W].letGoLearned === -4 && m.keys[W].depth === 180 && m.keys[Q].seen.deep === 29, "what it learned before is still told");

  await kb.setLowest(0, true);
  m = await kb.lowestMore();
  ok(m.bits === 0 && m.keys.every((k, i) => (i === FN ? k.slow === 0 && k.letGo === 0 : k.slow > 0 && k.letGo > 0 && !k.plain)), "Lowest point mode: every key learns, but the Fn key");
  ok(m.keys.every((k) => !k.lift), "every key has Rapid Trigger: no let-go distance is a lift");
  const rtWas = fk.st.act[0][D];
  fk.st.act[0][D] = [116, 0, 0, 0];
  m = await kb.lowestMore();
  ok(m.keys[D].lift && m.keys[D].letGo === 8 && !m.keys[S].lift && !m.keys[FN].lift, "D without Rapid Trigger: its let-go distance is its lift (flag bit 4)", JSON.stringify(m.keys[D]));
  fk.st.act[0][D] = rtWas;
  await kb.setLowest(0, false);

  await kb.setAdjust(0, true);
  m = await kb.lowestMore();
  ok(m.bits === 1 && m.keys.every((k, i) => (i === FN ? k.slow === 0 : k.slow > 0 && !k.plain)), "every key adjusts itself: keys with early presses learn as in Lowest point mode");
  // W and A without early presses, A without Rapid Trigger as well
  const plain = fk.st.soul[0][W].slice(); plain[0] &= ~(FLAG.INTENT | FLAG.ULTRA);
  fk.st.soul[0][W] = plain; fk.st.soul[0][A] = plain.slice();
  fk.st.act[0][W] = [128, 11, 11, 0]; fk.st.act[0][A] = [30, 0, 0, 0];
  m = await kb.lowestMore();
  ok(m.keys[W].plain && m.keys[W].slow > 0 && m.keys[W].slow <= 38, "a key without early presses, set to 2 mm: learns its one point, from 0.6 mm at the deepest", JSON.stringify(m.keys[W]));
  ok(m.keys[W].letGo === 11 + m.keys[W].letGoLearned, "its let-go: its own Rapid Trigger distance and what it learned");
  ok(m.keys[A].plain && m.keys[A].slow <= 30 && m.keys[A].letGo === 0 && !m.keys[A].lift, "one set lower than 0.6 mm stays at its own or lower, and has no let-go distance without Rapid Trigger", JSON.stringify(m.keys[A]));
  fk.st.act[0][A] = [6, 0, 0, 0];
  ok((await kb.lowestMore()).keys[A].slow === 6, "one set to 0.1 mm, under the least the learner goes, plays at its own point");
  fk.st.act[0][A] = [30, 0, 0, 0];
  ok(!m.keys[D].plain && m.keys[FN].slow === 0 && !m.keys[FN].plain, "the others as before, the Fn key never");
  await kb.setProfile(1);
  m = await kb.lowestMore();
  ok(m.current === 1 && m.keys.every((k) => k.slow === 0 && !k.plain && !k.lift), "the keyboard on another profile, where it is off: byte 58 says which, and no key learns there");
  ok(m.keys[ESC].over.speed && m.keys[ESC].over.slow, "over its start is the key's, whatever the profile");
  await kb.setProfile(0);
  ok((await kb.lowestMore()).current === 0, "and back");

  // what the made-up keys tell (the page's table shows each kind once)
  m = await kb.lowestMore();
  ok(m.keys[A].trial.slow && m.keys[D].careful.speed === 2 && m.keys[Q].seen.deep === 29 && m.keys[E].seen.speed === 6 && m.keys[SPACE].seen.bounce === 9, "made up: A on trial, D careful, Q a resting finger, E a brush, Space a bounce");
  ok(m.keys[SPACE].letGo === 9 + LP.RT_GAP && m.keys[S].letGo === LP.RT_MIN && m.keys[S].slow === LP.FIRM_MIN, "Space lets go clear of its bounce, S is at its lowest", JSON.stringify([m.keys[SPACE], m.keys[S]]));
  ok(m.keys[Q].slow >= 29 + LP.SINK_GAP, "Q fires clear of the resting finger", String(m.keys[Q].slow));

  // a misclick takes the step back and makes the key more careful; a reset forgets
  fk.st.more[E].trial = 1; fk.st.more[W].trial = 2;
  await kb.misclick(E); await kb.misclick(W);
  m = await kb.lowestMore();
  ok(!m.keys[E].trial.speed && m.keys[E].careful.speed === 1 && m.keys[E].careful.slow === 1, "a misclick on E, on trial: the trial is over, and it is more careful about how strict it is", JSON.stringify(m.keys[E]));
  ok(!m.keys[W].trial.slow && m.keys[W].careful.slow === 1 && m.keys[W].careful.speed === 0, "on W, without early presses: about its one point", JSON.stringify(m.keys[W]));
  ok(m.keys[A].trial.slow, "and A's trial goes on");
  await kb.setLowest(0, true);
  await kb.resetLowest(D);
  m = await kb.lowestMore();
  ok(m.keys[D].careful.speed === 0 && m.keys[D].depth === 0 && m.keys[Q].seen.deep === 29, "Reset on D forgets D alone");
  await kb.resetLowest();
  m = await kb.lowestMore();
  ok(m.keys.every((k) => k.letGoLearned === 0 && k.depth === 0 && !k.seen.deep && !k.seen.speed && !k.seen.bounce && !k.trial.slow), "Reset all forgets every key");
}

// ---- older firmware
for (const fw of ["2.17", "2.12", "2.10", "2.09", "2.28", "small"]) {
  const kb = new Keyboard(fakeKeyboard({ fw }), 68);
  const l = await kb.learn().catch(() => null);
  ok((!l || (!l.adjusts && l.adjustOn === 0)) && await refused(() => kb.lowestMore()) && await refused(() => kb.setAdjust(0, true)), `pretend ${fw}: can't, and refuses 0xBB and 0xB5 with 3`);
}
for (const [version, can] of [["2.10", false], ["2.13", false], ["2.15", false], ["2.19", true]]) {
  const tx = oldSoul(version, { left: new Array(64).fill(255) }), kb = new Keyboard(tx, 68);
  const l = await kb.learn();
  ok(l.adjusts === can && l.adjustOn === 0, `Soul ${version}, an answer buffer full of 255: ${can ? "it can, off everywhere" : "it can't, and nothing is read as on"}`, JSON.stringify(l));
  if (can) { const m = await kb.lowestMore(); ok((await kb.setAdjust(2, true)).adjustOn === 4 && m.keys.length === 68 && m.current === 0 && m.keys[ESC].over.slow, `Soul ${version}: the switch and 0xBB work, with the profile and the flags`); }
  else ok(await refused(() => kb.lowestMore()) && await refused(() => kb.setAdjust(0, true)) && (await kb.learn()).adjustOn === 0, `Soul ${version}: refuses both`);
}

// ---- why a key is not lower: the firmware's numbers
{
  const h = readFileSync(new URL("../../core/soul_core.h", import.meta.url), "utf8"), c = readFileSync(new URL("../../core/soul_core.c", import.meta.url), "utf8");
  const def = (n) => { const m = new RegExp(`#define ${n} (\\d+)u?\\b`).exec(h); return m ? +m[1] : NaN; };
  const um = (n) => { const m = new RegExp(`#define ${n} \\(\\(255 \\* (\\d+) \\+ SOUL_TRAVEL_UM / 2\\) / SOUL_TRAVEL_UM\\)`).exec(h); return m ? Math.floor((255 * +m[1] + 2000) / 4000) : NaN; };
  const list = (n) => (new RegExp(`${n}\\[LP_SPEED_STEPS\\] = \\{([^}]*)\\}`).exec(c)?.[1] || "").split(",").map((x) => +x);
  ok(same(list("lp_ladder_limit"), LADDER), "the speed ladder is the firmware's", list("lp_ladder_limit").join());
  ok(same(list("lp_ladder_confirm").map((x) => x / 2), LADDER.map((v, i) => [0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1.5, 1.5][i])) && LADDER.every((v, i) => stepOf(v, list("lp_ladder_confirm")[i] / 2) === i), "every step is told from its limit and how long it confirms");
  const mine = { LOWER_AFTER: def("LP_LOWER_AFTER"), QUIET: def("LP_QUIET"), FIRM_MIN: um("LP_FIRM_MIN"),
    FIRM_STEP: def("LP_FIRM_STEP"), SINK_GAP: def("LP_SINK_GAP"), RT_MIN: def("LP_RT_MIN"), RT_GAP: def("LP_RT_GAP") };
  ok(same(mine, LP), "and so are its numbers (core/soul_core.h)", JSON.stringify(mine));
  // (fake.mjs: over its start = a limit over 6 units/ms, a slow press point of 41 or deeper)
  ok(LADDER[def("LP_SPEED_DEFAULT")] === 6 && um("LP_FIRM_DEFAULT") + def("LP_FIRM_STEP") === 41, "the pretend keyboard's over its start is the firmware's: past step 2 (6 units/ms), 0.6 mm and a step");
  ok(def("LP_BACK_MAX") === 3 && LP.LOWER_AFTER << (2 * 3) === 2048, "the most careful key waits 2048 clean presses");
  ok(stepOf(9, 0.5) === 5 && stepOf(3) === 0 && stepOf(40) === 8 && stepOf(8, 0.5) === 4 && stepOf(8, 1) === 5 && stepOf(10, 1.5) === 7, "a limit that is on no step goes with the step under it");
}

// ---- why a key is not lower: the reasons and the words
{
  const mm = (u) => `${(u * 4 / 255).toFixed(2)} mm`, speed = (u) => `${Math.round(u * 4000 / 255)} mm/s`, f = { mm, speed };
  const cf = (o = {}) => ({ speed: 6, firm: 38, confirmMs: 0.5, reach: false, ...o });   // where a home key starts
  const more = (o = {}) => ({ letGoLearned: 0, letGo: 11, slow: 38, depth: 0, plain: false, lift: false, ...o, careful: { speed: 0, slow: 0, letGo: 0, ...o.careful }, seen: { speed: 0, deep: 0, bounce: 0, ...o.seen },
    trial: { speed: false, slow: false, letGo: false, ...o.trial }, over: { speed: false, slow: false, ...o.over } });
  const why = (c, m) => lowerReasons(c, m).map((r) => `${r.kind} ${r.why}${r.seen ? " " + r.seen : ""}${r.after ? " " + r.after : ""}${r.over ? " over" : ""}`).join(", ");
  const words = (c, m) => lowerWords(lowerReasons(c, m), f);

  ok(same(lowerReasons(cf(), more({ slow: 0 })), []) && same(lowerReasons(cf(), null), []) && same(lowerWords([], f), []), "a key that does not learn here: no reasons, no words");
  ok(why(cf(), more()) === "speed wait 32, slow wait 32, letGo wait 32", "nothing in the way: each value a step lower after 32 clean presses", why(cf(), more()));
  ok(same(words(cf(), more()), ["Nothing in the way: a step lower every 32 clean presses"]), "said in one line");
  ok(why(cf(), more({ trial: { slow: true } })) === "speed wait 32, slow trial, letGo wait 32" && same(words(cf(), more({ trial: { slow: true } })), ["Slow press: on trial after a step lower"]), "on trial after a step lower");
  ok(same(words(cf(), more({ careful: { speed: 1, slow: 2, letGo: 3 } })), ["How strict: being careful, next step after 128 clean presses", "Slow press: being careful, next step after 512 clean presses", "Let go: being careful, next step after 2048 clean presses"]), "being careful: 128, 512, 2048 clean presses");

  // a brush: the step under this one must be faster than the fastest movement that did not fire
  ok(/speed seen 5,/.test(why(cf(), more({ seen: { speed: 5 } }))) && /speed wait 32,/.test(why(cf(), more({ seen: { speed: 4 } }))), "a brush at the next step's speed holds it, a slower one does not");
  ok(same(words(cf(), more({ seen: { speed: 6 } })), ["How strict: held by a brush at 94 mm/s"]), "held by a brush, in mm/s");
  // a resting finger: the next point must stay 8 over the deepest sink
  ok(/slow seen 28,/.test(why(cf(), more({ seen: { deep: 28 } }))) && /slow wait 32,/.test(why(cf(), more({ seen: { deep: 27 } }))), "a sink that the next step would come too close to holds it, a shallower one does not");
  ok(same(words(cf(), more({ seen: { deep: 29 } })), ["Slow press: held by a resting finger that sank 0.45 mm"]), "held by a resting finger, in mm");
  // the bounce: let-go stays a third of it over it, 1 to 3 (11 is held by a bounce of 9, not by one of 8)
  ok(/letGo seen 9$/.test(why(cf(), more({ seen: { bounce: 9 } }))) && /letGo wait 32$/.test(why(cf(), more({ seen: { bounce: 8 } }))), "a bounce the next step would not clear holds it, a smaller one does not");
  ok(/letGo seen 2$/.test(why(cf(), more({ letGo: 3 + 1, seen: { bounce: 2 } }))) === false && /letGo wait 32$/.test(why(cf(), more({ letGo: 5, seen: { bounce: 2 } }))) && /letGo seen 4$/.test(why(cf(), more({ letGo: 5, seen: { bounce: 4 } }))), "a small rise holds it by 1, not by 3");
  ok(same(words(cf(), more({ letGo: 12, seen: { bounce: 9 } })), ["Let go: held by the finger's bounce (0.14 mm)"]), "held by the finger's bounce");
  // (the keyboard says when the let-go distance is the lift: flag bit 4)
  ok(/letGo seen 8$/.test(why(cf(), more({ letGo: 11, lift: true, seen: { bounce: 8 } }))) && /letGo wait 32$/.test(why(cf(), more({ letGo: 11, lift: true, seen: { bounce: 7 } }))) && /letGo wait 32$/.test(why(cf(), more({ letGo: 11, seen: { bounce: 8 } }))), "a key that lets go by its lift: one unit sooner than what it learned");
  ok(/letGo lowest$/.test(why(cf(), more({ letGo: 4, lift: true }))) && /letGo wait 32$/.test(why(cf(), more({ letGo: 4 }))), "and at its lowest one unit sooner too");

  // as low as it goes
  ok(why(cf({ speed: 4, firm: 13 }), more({ slow: 13, letGo: 3 })) === "speed lowest, slow lowest, letGo lowest" && same(words(cf({ speed: 4, firm: 13 }), more({ slow: 13, letGo: 3 })), ["At its lowest"]), "all three at the lowest: At its lowest");
  ok(same(words(cf({ speed: 4 }), more()), ["How strict: at its lowest"]), "one of them at its lowest: said for that one");
  // over where it started (misclicks took it there): back after 256 clean presses
  // (the keyboard says so itself: flag bits 5 and 6. A reach key starts two steps stricter, and only the keyboard knows where)
  const up = more({ over: { speed: true, slow: true } });
  ok(why(cf({ speed: 8, confirmMs: 1, firm: 41 }), up) === "speed wait 256 over, slow wait 256 over, letGo wait 32" && same(words(cf({ speed: 8, confirmMs: 1, firm: 41 }), up), ["How strict: a step back down after 256 clean presses", "Slow press: a step back down after 256 clean presses"]), "stricter than its start: a step back down after 256 clean presses");
  ok(why(cf({ speed: 8, firm: 41, reach: true }), more()) === "speed wait 32, slow wait 32, letGo wait 32", "it is the keyboard's word, not the numbers: a reach key at its start is not over it");
  ok(why(cf(), more({ over: { speed: true } })) === "speed wait 256 over, slow wait 32, letGo wait 32" && why(cf(), more({ over: { slow: true } })) === "speed wait 32, slow wait 256 over, letGo wait 32", "each of the two by its own bit");
  ok(why(cf(), more({ over: { speed: true, slow: true }, trial: { speed: true }, seen: { deep: 60 } })) === "speed trial, slow wait 256 over, letGo wait 32" && why(cf(), more({ plain: true, over: { speed: true } })) === "slow wait 32, letGo wait 32", "a trial is said first; a key without early presses has no speed to be over");
  // a key without early presses has no speed; one without a let-go distance no let-go
  ok(why(cf(), more({ plain: true })) === "slow wait 32, letGo wait 32" && why(cf(), more({ plain: true, letGo: 0 })) === "slow wait 32", "a key without early presses: its point and its let-go only; without Rapid Trigger its point only");
  const all = [cf(), more({ trial: { speed: true, slow: true, letGo: true }, careful: { speed: 3 }, seen: { speed: 13, deep: 60, bounce: 30 } })];
  ok(same(words(...all), ["How strict: on trial after a step lower", "Slow press: on trial after a step lower", "Let go: on trial after a step lower"]), "a trial is said before anything else about that value");
  const every = [words(cf(), more()), words(...all), words(cf(), more({ careful: { speed: 3, slow: 1 }, seen: { bounce: 20 } })), words(cf({ speed: 12, confirmMs: 1.5, firm: 51 }), more({ over: { speed: true, slow: true }, seen: { speed: 13, deep: 40 } }))].flat().join("\n");
  ok(!/[\u2014\u2013]|undefined|NaN/.test(every), "no long dashes, nothing undefined in the words");
}

console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
