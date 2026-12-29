// The pressure check (app/pressurecheck.mjs): how much does the floor under a
// key give, for Rapid Trigger +. The sums on made-up readings (each verdict,
// either way the readings run, the wander), then a pretend finger on the
// pretend keyboard: a soft floor, the usual one, one that needs a firm hold, a
// stiff one, a noisy key; on older firmware too; only reads are sent. The
// words of each verdict, for a keyboard whose pressure part stops at a stiff
// floor (4.0, older, a 4.1 file built without it) and for one where it works
// there too (4.1).
// Run: node app/tests/pressurecheck_check.mjs
import { fakeKeyboard, FAKE_FLOOR_GIVE } from "../fake.mjs";
import { Keyboard, CMD } from "../protocol.mjs";
import { BOARD } from "../board.js";
import { analysePressure, wander, pressureWords, pressureShort, pressureNumbers, VERDICTS, VERDICTS_STIFF_TOO, NEED_TIMES, NOISE_MIN, NOISE_MAX, BOTTOM_UNITS, UP_UNITS, MIN_SPAN, KEY_CODES } from "../pressurecheck.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const near = (a, b, by = 0.05) => Math.abs(a - b) <= by;
const N = BOARD.numKeys;
const A = BOARD.defaultKeymap[0].indexOf(KEY_CODES[0]), D = BOARD.defaultKeymap[0].indexOf(KEY_CODES[1]);
ok(A >= 0 && D >= 0 && A !== D, `A and D are keys ${A} and ${D} of the first layer`);

// ---- The sums
// n readings around `at` that step by `step` counts each time (so they wander by `step`)
const run = (at, step = 0, n = 200) => [...Array(n)].map((_, i) => at + (i % 2 ? step / 2 : -step / 2));
ok(wander([5, 5, 5, 5]) === 0 && wander([0, 2, 0, 2, 0]) === 2 && wander([7]) === 0 && wander([]) === 0 && near(wander(run(100, 1.5)), 1.5), "wander: the mean step from one reading to the next");
ok(NEED_TIMES === 6 && NOISE_MIN === 0.5 && NOISE_MAX === 2, "needs 6 times the wander, the wander taken as 0.5 to 2 counts");

// readings fall when a key is pressed (the pretend keyboard), wander 1 count: needs 6
const held = (light, normal, hard, step = 1, dir = -1, rest = 3000) => analysePressure({ up: run(rest, step), light: run(rest + dir * 1000, step), normal: run(rest + dir * (1000 + normal), step), hard: run(rest + dir * (1000 + hard), step) });
let r = held(0, 14, 30);
ok(r.verdict === "well" && near(r.squash, 14) && near(r.firm, 30) && near(r.noise, 1) && near(r.need, 6) && r.seat === 2000 && r.rest === 3000 && r.span === 1000 && r.dir === -1, `14 past the seat, needs 6: ${r.verdict} (${pressureNumbers(r)})`);
ok(pressureWords(r, "A") === "A: The pressure part should work well on this key." && pressureNumbers(r) === "Normal hold 14.0, hard hold 30.0 counts past the light hold. The reading wanders 1.0, so it needs 6.0.", "its words and its numbers");
ok(held(0, 12, 12).verdict === "well" && held(0, 11.9, 30).verdict === "works", "twice the need (12) is well, a hair under is works");
ok(held(0, 6, 6).verdict === "works" && held(0, 5.9, 6).verdict === "firm", "the need (6) is works, a hair under needs the hard hold");
ok(held(0, 3, 6).verdict === "firm" && held(0, 3, 5.9).verdict === "stiff" && held(0, 0, 0).verdict === "stiff", "only the hard hold reaches it: firm; neither: stiff");
ok(VERDICTS.well === "The pressure part should work well on this key" && VERDICTS.works === "The pressure part should work on this key" && VERDICTS.firm === "The pressure part should work on this key only with a firm hold"
  && VERDICTS.stiff === "This key's floor is too stiff: only the off-the-floor part will help", "the four verdicts, word for word");
// 4.1, a keyboard whose pressure part works on a stiff floor too: "firm" and "stiff" say so, the others are the same
ok(VERDICTS_STIFF_TOO.stiff === "This key's floor is stiff. The pressure part can still read the last moment before the key rises, but the gain will be small"
  && VERDICTS_STIFF_TOO.firm === "The pressure part should work on this key with a firm hold. With your normal hold it can still read the last moment before the key rises, but the gain will be small",
"the two verdicts that differ there, word for word");
ok(["well", "works", "again"].every((v) => VERDICTS_STIFF_TOO[v] === VERDICTS[v]) && Object.keys(VERDICTS_STIFF_TOO).join() === Object.keys(VERDICTS).join(), "well, works and again are the same sentences on both");
{
  const stiff = held(0, 1, 2), firm = held(0, 3, 6), well = held(0, 14, 30);
  ok(pressureWords(stiff, "D") === "D: This key's floor is too stiff: only the off-the-floor part will help." && pressureWords(stiff, "D", false) === pressureWords(stiff, "D")
    && pressureWords(stiff, "D", true) === "D: This key's floor is stiff. The pressure part can still read the last moment before the key rises, but the gain will be small.", "a stiff key's sentence, without and with: " + pressureWords(stiff, "D", true));
  ok(pressureWords(firm, "A") === "A: The pressure part should work on this key only with a firm hold."
    && pressureWords(firm, "A", true) === "A: The pressure part should work on this key with a firm hold. With your normal hold it can still read the last moment before the key rises, but the gain will be small.", "a key that needs a firm hold, with: " + pressureWords(firm, "A", true));
  ok(pressureWords(well, "A", true) === pressureWords(well, "A") && pressureNumbers(stiff) === "Normal hold 1.0, hard hold 2.0 counts past the light hold. The reading wanders 1.0, so it needs 6.0.", "a key whose floor gives plenty reads the same; the numbers are the same either way");
  ok(pressureShort(stiff, "D") === "D: too stiff" && pressureShort(stiff, "D", true) === "D: stiff (a small gain)" && pressureShort(firm, "A") === "A: only with a firm hold" && pressureShort(firm, "A", true) === "A: enough with a firm hold"
    && pressureShort(well, "A", true) === "A: gives plenty" && pressureShort(held(0, 6, 6), "A", true) === "A: gives enough" && pressureShort(held(0, -8, -2), "A", true) === "A: check again", "the few words for the list's line, without and with");
  // no number is promised, and the words a person reads stay plain
  ok(Object.values(VERDICTS_STIFF_TOO).every((t) => !/\d|[—–]|Pressure Trigger/.test(t)), "no verdict names a number");
}
// the wander is clamped both ways
r = held(0, 3, 3, 0.1); ok(near(r.need, 3) && r.verdict === "works", `a very quiet key still needs 3 (wander ${r.noise.toFixed(1)} counted as 0.5)`);
r = held(0, 20, 30, 5); ok(near(r.need, 12) && r.verdict === "works", `a noisy key needs 12 at most (wander ${r.noise.toFixed(1)} counted as 2)`);
r = held(0, 9, 13, 1.5); ok(near(r.need, 9) && r.verdict === "works" && held(0, 8, 13, 1.5).verdict === "firm" && held(0, 8, 8.9, 1.5).verdict === "stiff", "wander 1.5: needs 9");
// the wander is the middle one of the three holds: one restless hold does not count
r = analysePressure({ up: run(3000), light: run(2000, 1), normal: run(1986, 1), hard: run(1970, 9) });
ok(near(r.noise, 1) && r.verdict === "well", "one restless hold of the three does not raise the need");
// readings that rise when a key is pressed (the real firmware): the same answers
r = held(0, 14, 30, 1, +1, 1200);
ok(r.dir === 1 && r.verdict === "well" && near(r.squash, 14) && near(r.firm, 30) && r.seat === 2200, "readings that rise with a press: the same");
ok(held(0, 3, 6, 1, +1).verdict === "firm" && held(0, 1, 2, 1, +1).verdict === "stiff", "and firm and stiff there too");
// the light hold was the hardest: it says so instead of "stiff"
r = held(0, -8, -2);
ok(r.verdict === "again" && /Check this key again/.test(pressureWords(r, "D")), "light hold pushed harder than the normal one: " + pressureWords(r, "D"));
ok(held(0, -1, 0).verdict === "stiff", "a count the other way is only a stiff floor");

// ---- A pretend finger on the pretend keyboard
// how: { give, noise } of the floor; hold: the extra push of each hold, as the page's pretend finger does it
async function measure(k, floor, fw = "", force = { light: 0, normal: 1, hard: 2.2 }) {
  const t = fakeKeyboard({ fw, floor });
  const sent = new Set();
  const kb = new Keyboard(async (o) => { sent.add(o[0]); return t(o); }, N);
  const read = async (n) => { const a = []; for (let i = 0; i < n; i++) a.push((await kb.analogInfo(k, 1))[0]); return a; };
  const got = { up: (await read(30)).map((x) => x.adc) };
  const upAt = (await read(1))[0].distance;
  let down = 255;
  for (const phase of ["light", "normal", "hard"]) {
    t.hand.hold(k, { force: force[phase] });
    const rows = await read(120);
    down = Math.min(down, ...rows.map((x) => x.distance));
    got[phase] = rows.map((x) => x.adc);
  }
  t.hand.release(k);
  const back = (await read(1))[0].distance;
  return { ...analysePressure(got), upAt, down, back, sent: [...sent] };
}
const show = (x) => `${x.verdict}: normal ${x.squash.toFixed(1)}, hard ${x.firm.toFixed(1)}, wanders ${x.noise.toFixed(1)}, needs ${x.need.toFixed(1)}`;

let x = await measure(A, { give: 30 });
ok(x.verdict === "well" && near(x.squash, 30, 2) && near(x.firm, 66, 3), "a soft floor (30 counts for a normal hold): " + show(x));
ok(x.upAt < UP_UNITS && x.down >= BOTTOM_UNITS && x.back < UP_UNITS && x.span >= MIN_SPAN, `the key reads let go (${x.upAt}), at the bottom all through the holds (${x.down} of 255), and let go again (${x.back})`);
ok(x.sent.length === 1 && x.sent[0] === CMD.ANALOG_INFO, `only command 5 is sent (${x.sent})`);
x = await measure(D, { give: 1 });
ok(x.verdict === "stiff" && near(x.squash, 1, 1.5) && near(x.firm, 2.2, 1.5), "a stiff floor (1 count): " + show(x));
x = await measure(A, { give: 8, noise: 4 });
ok(x.verdict === "firm" && x.need === 12, "8 counts on a restless key: " + show(x));
x = await measure(A, { give: 30, noise: 4 });
ok(x.verdict === "well" && x.need === 12, "30 counts on a restless key: " + show(x));
x = await measure(D, { give: 14, noise: 4 });
ok(x.verdict === "works" && x.need === 12, "14 counts on a restless key: " + show(x));
x = await measure(A);
ok(["well", "works"].includes(x.verdict) && near(x.squash, FAKE_FLOOR_GIVE, 2), `the pretend keyboard as it comes (${FAKE_FLOOR_GIVE} counts): ` + show(x));
// one key's floor differs from the others
x = await measure(D, { give: 30, keys: { [D]: { give: 1 } } });
const y = await measure(A, { give: 30, keys: { [D]: { give: 1 } } });
ok(x.verdict === "stiff" && y.verdict === "well", "a floor for one key alone: D stiff, A soft");
// a finger that holds the light hold hardest
x = await measure(A, { give: 14 }, "", { light: 2, normal: 1, hard: 1.2 });
ok(x.verdict === "again", "the light hold pushed hardest: " + show(x));
// a hand that pushes by a number of counts, with noise of its own
{
  const t = fakeKeyboard();
  const kb = new Keyboard(t, N);
  const read = async (n) => { const a = []; for (let i = 0; i < n; i++) a.push((await kb.analogInfo(A, 1))[0].adc); return a; };
  const up = await read(30);
  t.hand.hold(A); const light = await read(120);
  t.hand.hold(A, { push: 9 }); const normal = await read(120);
  t.hand.hold(A, { push: 21, noise: 12 }); const hard = await read(120);
  t.hand.release(A);
  const q = analysePressure({ up, light, normal, hard });
  ok(near(q.squash, 9, 1.5) && near(q.firm, 21, 3) && wander(hard) > 2 * wander(light), `hand.hold(key, { push, noise }): ${q.squash.toFixed(1)} and ${q.firm.toFixed(1)} counts, the noisy hold wanders ${wander(hard).toFixed(1)} against ${wander(light).toFixed(1)}`);
  // one key at a time is read: the answer is that key's alone
  const one = await kb.analogInfo(D, 1), all = await kb.analogInfo();
  ok(one.length === 1 && all.length === N && Math.abs(one[0].adc - all[D].adc) < 20 && one[0].distance === all[D].distance, "analogInfo(key, 1) reads one key, analogInfo() still all of them");
}

// ---- Older firmware, and the newest: the check asks nothing new
for (const fw of ["2.07", "2.11", "2.28", "3.3", "4.0", "4.1"]) {
  x = await measure(A, { give: 30 }, fw);
  ok(x.verdict === "well" && x.sent.length === 1 && x.sent[0] === CMD.ANALOG_INFO, `pretend ${fw}: ${x.verdict}, only command 5`);
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
