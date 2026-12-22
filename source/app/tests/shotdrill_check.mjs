// Stop-and-Shoot practice (app/shotdrill.mjs): the CS2 movement model and
// its verdicts on scripted timelines at top speed 215 (AK-47), no keyboard.
// From full speed: release A and press D together -> accurate at 75 ms
// (+/- 2); release only -> 207 ms (+/- 3), the trainers' published figures.
// Both keys held behaves like a release; D held long enough is over-tapped;
// key repeat and blur make no phantom movement.
// Run: node app/tests/shotdrill_check.mjs
import { shotModel, msToAccurate, step, sessionOf, CS2, WAIT_OK } from "../shotdrill.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const MAX = 215;

// Full speed holding A, then at t0 the given changes; returns the model and t0
function fromFullSpeed(changes) {
  const m = shotModel(MAX);
  m.key(0, "A", true);
  m.advance(1000);
  const t0 = m.t;
  for (const [k, down] of changes) m.key(t0, k, down);
  return { m, t0 };
}
const accurateAfter = (m, t0) => { for (let i = 0; i < 2000 && m.rep.accurateAt == null; i++) m.advance(m.t + 1); return m.rep.accurateAt - t0; };

// Basics of one step
ok(step(0, 0, MAX) === 0, "standing still stays still");
ok(Math.abs(step(-MAX, -1, MAX) + MAX) < 1e-9, "full speed holding the key stays at full speed");
{
  const m = shotModel(MAX); m.key(0, "A", true); m.advance(1000);
  ok(Math.abs(m.v + MAX) < 1e-9, "holding A for a second: full speed left (-215)");
}

// Counter-strafe: release A and press D together
{
  const { m, t0 } = fromFullSpeed([["A", false], ["D", true]]);
  const ms = accurateAfter(m, t0);
  ok(Math.abs(ms - 75) <= 2, `release A + press D: accurate at ${ms} ms (75 +/- 2)`);
  ok(m.rep.dir === -1, "the rep remembers it was moving left (A)");
}
// Release only
{
  const { m, t0 } = fromFullSpeed([["A", false]]);
  const ms = accurateAfter(m, t0);
  ok(Math.abs(ms - 207) <= 3, `release only: accurate at ${ms} ms (207 +/- 3)`);
}
ok(msToAccurate(MAX, true) === 75 && msToAccurate(MAX, false) === 207, `msToAccurate: ${msToAccurate(MAX, true)} / ${msToAccurate(MAX, false)} ms`);
// Both held = release
{
  const a = fromFullSpeed([["D", true]]); // A still held, D added: wish 0
  const b = fromFullSpeed([["A", false]]);
  const ma = accurateAfter(a.m, a.t0), mb = accurateAfter(b.m, b.t0);
  ok(ma === mb, `both keys held behaves like release (${ma} ms vs ${mb} ms)`);
  a.m.advance(a.m.t + 2000);
  ok(a.m.v === 0, "both held for long: standing still");
}

// Verdicts
{
  const { m, t0 } = fromFullSpeed([["A", false], ["D", true]]);
  const r = m.shot(t0 + 1);
  ok(r && r.verdict === "early" && !r.accurate && r.speed > 0.9, `click at once after the switch: too early (${r?.verdict}, ${Math.round(r?.speed * 100)}%)`);
  ok(m.shot(t0 + 110) === null, "a second click on the same stop is not counted");
}
{
  const { m, t0 } = fromFullSpeed([["A", false], ["D", true]]);
  const r = m.shot(t0 + 110);
  ok(r && r.verdict === "good" && r.accurate && r.speed <= CS2.accurate, `click 110 ms after the switch: good (${r?.verdict}, about ${Math.round(r?.speed * 100)}%)`);
  ok(r.wait === 110 - r.accurateAfter && Math.abs(r.wait - 35) <= 3, `it waited ${r.wait} ms after becoming accurate at ${r.accurateAfter} ms`);
  ok(r.stopToShot === 110, `stop to shot ${r.stopToShot} ms`);
  ok(r.curve.length > 200 && r.curve[0][0] <= -199 && Math.abs(r.curve[0][1] + 1) < 1e-9, "curve: from 200 ms before the stop, at full speed left");
}
{
  const { m, t0 } = fromFullSpeed([["A", false], ["D", true]]);
  const r = m.shot(t0 + 400);
  ok(r && r.verdict === "over" && !r.accurate && r.v > 0, `D held 400 ms then click: over-tapped (${r?.verdict}, moving right at ${Math.round(r?.speed * 100)}%)`);
}
{
  const { m, t0 } = fromFullSpeed([["A", false]]);
  const r = m.shot(t0 + 207 + WAIT_OK + 50);
  ok(r && r.verdict === "waited" && r.accurate && r.wait > WAIT_OK, `let go and click late: accurate, but you waited (${r?.verdict}, ${r?.wait} ms)`);
}

// No strafe, no rep
{
  const m = shotModel(MAX);
  ok(m.shot(500) === null, "a click without moving: not counted");
  m.key(600, "A", true); m.key(640, "A", false); // a 40 ms tap never gets past 34%
  ok(m.shot(700) === null, "a short tap that never passed the accurate line: not counted");
  m.key(1000, "D", true);
  ok(m.shot(2000) === null, "running and clicking without stopping: not counted");
}

// A key pressed long after the stop starts a new strafe: running and
// clicking then is not judged against the old stop
{
  const { m, t0 } = fromFullSpeed([["A", false]]);
  m.key(t0 + 300, "D", true);
  ok(m.rep === null && m.shot(t0 + 900) === null, "a key pressed 300 ms after the stop starts a new strafe; clicking while running is not counted");
  m.key(t0 + 1000, "D", false);
  const r = m.shot(t0 + 1110);
  ok(r && r.dir === 1 && r.verdict === "early", "letting go of that one is a new stop of its own");
}
{
  const { m, t0 } = fromFullSpeed([["A", false]]);
  m.key(t0 + 120, "D", true); // a late counter-strafe tap still belongs to the stop
  ok(m.rep && m.rep.dir === -1, "the other key pressed 120 ms after letting go still counts as the counter-strafe");
}

// Key repeat: a second keydown changes nothing
{
  const a = shotModel(MAX), b = shotModel(MAX);
  a.key(0, "A", true); b.key(0, "A", true);
  for (let t = 500; t < 1000; t += 33) b.key(t, "A", true); // auto-repeat
  a.key(1000, "A", false); b.key(1000, "A", false);
  a.advance(1100); b.advance(1100);
  ok(a.v === b.v && a.rep && b.rep && a.rep.at === b.rep.at, "key repeat makes no extra movement or stop");
  b.key(1200, "A", false); // a keyup without a keydown
  b.advance(1600);
  ok(b.v === 0 && !b.held.A, "a stray keyup does nothing");
}
// Blur: held keys are let go, no phantom movement, no rep
{
  const m = shotModel(MAX);
  m.key(0, "D", true); m.advance(1000);
  m.blur(1000);
  ok(!m.held.D && m.rep === null, "blur lets go of held keys without a rep");
  m.advance(3000);
  ok(m.v === 0, "after blur the model comes to rest (no stuck key)");
  ok(m.shot(3001) === null, "a click after blur is not counted");
  m.key(3100, "D", false); m.advance(3200);
  ok(m.v === 0 && m.rep === null, "the keyup that comes after the blur changes nothing");
}
// M4 is a little faster: same timings in ms, its own line
{
  const m = shotModel(225);
  ok(Math.abs(m.line - 76.5) < 1e-9, `M4 accurate line ${m.line} (34% of 225)`);
}

// Session line
{
  const s = sessionOf([
    { verdict: "good", accurate: true, wait: 30, stopToShot: 110 },
    { verdict: "early", accurate: false, wait: null, stopToShot: 10 },
    { verdict: "waited", accurate: true, wait: 200, stopToShot: 400 },
    { verdict: "good", accurate: true, wait: 50, stopToShot: 120 },
  ]);
  ok(s.shots === 4 && s.accurate === 3 && s.share === 0.75 && s.wait === 50 && s.early === 1 && s.waited === 1,
    `session: ${s.shots} shots, ${s.accurate} accurate, median wait ${s.wait} ms`);
}

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
