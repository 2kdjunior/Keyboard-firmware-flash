// Lowest point and ghost check (app/ghostcheck.mjs) against the pretend
// keyboard with a set ADC carry-over (fake.mjs opts.ghost): the check must
// find the carry ratio again within 0.3 points at 0, 1, 5 and 20%, flag a
// ghost from 1% on and none at 0, find it on the key read next (S after A on
// the pretend 68-key board), and read nothing but ANALOG_INFO and KEY_STATS
// op 0 (it changes nothing). Run: node app/tests/ghostcheck_check.mjs
import { fakeKeyboard } from "../fake.mjs";
import { Keyboard, CMD } from "../protocol.mjs";
import { BOARD } from "../board.js";
import { readingStats, ghostStep, analyseCheck, GHOST_RATIO } from "../ghostcheck.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const N = BOARD.numKeys;
import { HOLD_CODES } from "../ghostcheck.mjs";
const A = BOARD.defaultKeymap[0].indexOf(HOLD_CODES[0]), Q = BOARD.defaultKeymap[0].indexOf(HOLD_CODES[1]);
if (A !== 31 || Q !== 16) throw new Error(`A and Q are keys ${A} and ${Q} on the pretend board, not 31 and 16`);

async function rows(kb, count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push((await kb.analogInfo()).map((x) => x.adc));
  return out;
}

for (const carry of [0, 0.01, 0.05, 0.2]) {
  const t = fakeKeyboard({ ghost: carry });
  const sent = new Set();
  const kb = new Keyboard(async (o) => { sent.add(o[0] === CMD.KEY_STATS ? `d6:${o[1]}` : o[0]); return t(o); }, N);
  const fw = await kb.keyStats();
  const still = readingStats(await rows(kb, 40), N);
  const dir = fw.map((f) => Math.sign(f.bottom - f.rest));
  const steps = [];
  let before = still;
  for (const k of [A, Q]) {
    t.hand.hold(k);
    const a = await kb.analogInfo();
    ok(a[k].distance >= 200, `carry ${carry * 100}%: held key ${k} reads ${a[k].distance} of 255`);
    const during = readingStats(await rows(kb, 30), N);
    t.hand.release(k);
    const after = readingStats(await rows(kb, 20), N);
    steps.push(ghostStep(k, before, during, after, dir));
    before = after;
  }
  for (const s of steps) {
    const next = s.held + 1;
    const got = s.worst;
    const r = got.k === next ? got.ratio : 0;
    ok(Math.abs(r - carry) <= 0.003 || (carry === 0 && got.ratio < GHOST_RATIO),
      `carry ${carry * 100}%: holding ${s.held} -> worst key ${got.k} at ${(got.ratio * 100).toFixed(2)}%`);
    ok(carry === 0 ? s.ghosts.length === 0 : s.ghosts.length === 1 && s.ghosts[0].k === next,
      `carry ${carry * 100}%: ${s.ghosts.length} ghost(s)${s.ghosts.length ? " on key " + s.ghosts.map((g) => g.k).join(",") : ""}`);
  }
  const res = analyseCheck(still, fw, steps, 4000);
  ok(res.keys.length === N && res.keys.every((x) => x.mm > 0 && x.mm < 2), `carry ${carry * 100}%: a lowest point for all ${N} keys`);
  const victim = res.keys[A + 1];
  ok(carry === 0 ? !victim.ghost : victim.ghost && victim.ghost.from === A && victim.ghost.safeMm > victim.mm,
    `carry ${carry * 100}%: the key after A ${carry ? `keeps ${victim.ghost?.safeMm.toFixed(2)} mm (no ghost: ${victim.mm.toFixed(2)})` : "has no ghost"}`);
  ok([...sent].every((c) => c === CMD.ANALOG_INFO || c === "d6:0"), `carry ${carry * 100}%: only reads sent (${[...sent].join(", ")})`);
}

// A shift every key shares (a supply dip) is not a ghost
{
  const mk = (v) => [...Array(5)].map(() => ({ mean: v, sd: 1, pp: 3, n: 30 }));
  const before = mk(2000), after = mk(2000);
  const during = mk(1990);
  during[0] = { mean: 1200, sd: 1, pp: 3, n: 30 };
  const s = ghostStep(0, before, during, after, [-1, -1, -1, -1, -1]);
  ok(s.ghosts.length === 0 && Math.abs(s.common - 10) < 1e-9, "a shared shift on every key is taken off, not called a ghost");
}

console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
