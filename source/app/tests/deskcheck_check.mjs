// "A key presses by itself?" (app/deskcheck.mjs) against the pretend keyboard:
// healthy, a stuck key, a noisy key, a desk that moves a group of keys, a
// touched key (lying still and while sliding), unplugged half way; only reads
// are sent. Run: node app/tests/deskcheck_check.mjs
import { fakeKeyboard } from "../fake.mjs";
import { Keyboard, CMD } from "../protocol.mjs";
import { BOARD } from "../board.js";
import { analyseDesk, deskWords, LIMITS } from "../deskcheck.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const N = BOARD.numKeys;
const name = (k) => "key" + k;

// still(i), slide(i): what the pretend desk does at reading i
async function run(still = () => ({}), slide = () => ({})) {
  const desk = {};
  const t = fakeKeyboard({ desk });
  const sent = new Set();
  const kb = new Keyboard(async (o) => { sent.add(o[0] === CMD.KEY_STATS ? `d6:${o[1]}` : o[0]); return t(o); }, N);
  const fw = await kb.keyStats();
  const collect = async (what, count) => {
    const rows = [];
    for (let i = 0; i < count; i++) {
      for (const p of ["shift", "noise", "gone"]) delete desk[p];
      Object.assign(desk, what(i));
      rows.push((await kb.analogInfo()).map((x) => ({ ...x, pressed: false })));
    }
    return rows;
  };
  const a = await collect(still, 40), b = await collect(slide, 80);
  ok([...sent].every((c) => c === CMD.ANALOG_INFO || c === "d6:0"), `only reads sent (${[...sent].join(", ")})`);
  return analyseDesk(a, b, fw, N);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const is = (r, kind, wrong, desk, touched, what) => {
  ok(r.kind === kind && same(r.wrong, wrong) && same(r.desk, desk) && same(r.touched, touched),
    `${what}: ${r.kind} wrong ${r.wrong} desk ${r.desk} touched ${r.touched}`);
  console.log("     " + deskWords(r, name).join(" "));
};

is(await run(), "fine", [], [], [], "healthy");
is(await run(() => ({ shift: { 20: 120 } }), () => ({ shift: { 20: 120 } })), "wrong", [20], [], [], "one stuck key");
is(await run(() => ({ noise: { 33: 90 } }), () => ({ noise: { 33: 90 } })), "wrong", [33], [], [], "one noisy key");
const group = { 1: 60, 2: -45, 3: 70, 15: 35 };
is(await run(undefined, (i) => (i > 20 && i < 50 ? { shift: group } : {})), "desk", [], [1, 2, 3, 15], [], "desk moves a group");
is(await run(undefined, (i) => (i > 20 && i < 50 ? { shift: { 40: 40 } } : {})), "desk", [], [40], [], "desk moves one key a little");
is(await run(undefined, () => ({ shift: { 5: LIMITS.moveMin - 8 } })), "fine", [], [], [], "a change under the limit");
is(await run((i) => (i > 10 && i < 22 ? { shift: { 7: 500 } } : {})), "touched", [], [], [7], "touched while lying still");
is(await run(undefined, (i) => (i > 10 && i < 30 ? { shift: { 7: 600 } } : {})), "touched", [], [], [7], "touched while sliding");
{
  const r = await run(() => ({ shift: { 20: 120 } }), (i) => ({ shift: i > 20 ? { 20: 120, ...group } : { 20: 120 } }));
  is(r, "wrong", [20], [1, 2, 3, 15], [], "a stuck key and a desk");
}
let threw = "";
try { await run(undefined, (i) => (i === 30 ? { gone: true } : {})); } catch (e) { threw = e.message; }
ok(/did not answer/.test(threw), "unplugged half way: the reading stops with an error");

console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
