// Settings Cost (settingscost.mjs): the app's advisor against the bench's.
// fixtures/settingscost_bench.jsonl is written by the "Fingers or settings?"
// bench (core/bench/strafe_cost_bench.c, advise2) with
//   EPIS=100 REST=8 FIXTURE=app/tests/fixtures/settingscost_bench.jsonl /tmp/soul_strafe_bench
// (after `make -C core bench-strafe` built it): one line per advice the bench
// gave (3 modelled players x 7 starting profiles), with the inputs at the
// event log's resolution and what advise2 decided. The JS port must decide
// the same, to the last bit: the same settings, the same predicted press
// p50 / p90 and let-go, the same costs per setting. Then the app's own
// additions: the one change it shows is a single setting, safe on its own,
// never SOCD; speeds the event log does not keep (keys without Intent
// Trigger) are filled in on the safe side; the words say "about".
// usage: node settingscost_check.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { advise, describe, fillSpeeds, pressModel, brushFires, brushClear, score, intentOn, profileOf, tSure, tSpeed, fixedPoints } from "../settingscost.mjs";
import { FLAG } from "../protocol.mjs";

let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL " + m); } else if (process.env.VERBOSE) console.log("ok   " + m); };
const near = (a, b) => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

const prof = (c) => ({ ap: c.ap, rtDown: c.rt_down, rtUp: c.rt_up, continuous: !!c.continuous, flags: c.flags, itSpeed: c.it_speed,
  itPoint: c.it_point, itLift: c.it_lift, topDz: c.top_dz, bottomDz: c.bottom_dz, lowest: !!c.lowest });
const sameP = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
const sameScore = (js, c) => near(js.p50, c.p50) && near(js.p90, c.p90) && near(js.rel, c.rel) && js.dropped === c.dropped && js.brushes === c.brushes;
const fmt = (s) => `p50 ${s.p50.toFixed(2)} p90 ${s.p90.toFixed(2)} rel ${s.rel.toFixed(2)} dropped ${s.dropped} brushes ${s.brushes}`;
const mm = (u) => ((u * 4) / 255).toFixed(2);

const here = fileURLToPath(new URL(".", import.meta.url));
const cases = readFileSync(here + "fixtures/settingscost_bench.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
ok(cases.length === 21, `fixture: 21 advices (3 players x 7 profiles), got ${cases.length}`);
let advised = 0, kept = 0;
const inputOf = (c) => ({
  kp: { strokes: c.kp.strokes, depth: c.kp.depth, depthSd: c.kp.depth_sd, downSpeed: c.kp.down_speed, upSpeed: c.kp.up_speed, restWobble: c.kp.rest_wobble },
  fov: c.pair.changes ? c.pair.overlaps / c.pair.changes : 0.5,
  presses: c.evp.map(([depth, speed, stf]) => ({ depth, speed, stf })),
  unfired: c.evu.map(([depth, speed]) => ({ depth, speed })),
});

for (const c of cases) {
  const tag = `${c.player} / ${c.start}`;
  const cur = prof(c.cur), input = inputOf(c);
  const r = advise(cur, input);
  ok(r.status === c.status, `${tag}: status ${r.status} (bench ${c.status})`);
  if (c.status !== "ok") continue;
  ok(near(r.fov, c.fov), `${tag}: overlap share ${r.fov} (bench ${c.fov})`);
  ok(sameScore(r.now, c.now), `${tag}: now ${fmt(r.now)} (bench ${fmt(c.now)})`);
  ok(near(r.relFloor, c.rel_floor), `${tag}: let-go floor`);
  ok(sameP(r.best, prof(c.best)), `${tag}: advice ${JSON.stringify(r.best)} (bench ${JSON.stringify(prof(c.best))})`);
  ok(sameScore(r.after, c.after), `${tag}: predicted after ${fmt(r.after)} (bench ${fmt(c.after)})`);
  ok(r.nothing === !!c.nothing, `${tag}: "nothing safe" ${r.nothing} (bench ${!!c.nothing})`);
  ok(r.one.length === c.one.length && r.one.every((o, i) => o.what === c.one[i].what && sameScore(o.score, c.one[i].score)),
    `${tag}: cost per setting ${r.one.map((o) => `${o.what} ${fmt(o.score)}`).join("; ")} (bench ${c.one.map((o) => `${o.what} ${fmt(o.score)}`).join("; ")})`);
  if (c.nothing) kept++; else advised++;

  // The app's additions
  const w = describe("D", { ...r, cur }, mm);
  if (!w.good) {
    const p = r.pick;
    const changed = Object.keys(cur).filter((k) => cur[k] !== p.p[k]);
    const group = { actuation: ["ap"], rt: ["rtDown", "rtUp"], intent: ["flags", "itSpeed", "itPoint", "itLift", "topDz", "bottomDz"] }[p.setting];
    ok(changed.length && changed.every((k) => group.includes(k)), `${tag}: "Use this" changes one setting only (${p.setting}: ${changed.join(", ")})`);
    const sc = score(p.p, cur, input);
    ok(sc.brushes <= r.now.brushes && sc.dropped <= r.now.dropped && brushClear(p.p, cur, input.unfired), `${tag}: the one change is safe on its own`);
    ok(p.saves >= 0.5 && r.one.every((o) => !o.safe || o.saves <= p.saves), `${tag}: it is the safe single change that saves the most (${p.saves.toFixed(2)} ms)`);
    ok(!w.good && /^(actuation|Rapid Trigger|Intent Trigger)/.test(w.change) && /^about \d|^under 1 ms/.test(w.gain), `${tag}: the suggestion in words: "${w.change}", ${w.gain}`);
  } else ok(/cost under 1 ms; the rest is your fingers/.test(w.lines[0]) && (r.nothing || r.saves < 1 || !r.pick), `${tag}: good settings said plainly: ${w.lines[0]}`);
  if (r.pick) ok(r.pick.safe, `${tag}: a change is only offered when it is safe on its own`);
  for (const l of w.lines) {
    ok(!/\d+(\.\d)? ms/.test(l.replace(/(about|under) \d+(\.\d)? ms/g, "")), `${tag}: every number is marked "about": ${l}`);
    ok(!/SOCD|null bind|snap tap/i.test(l), `${tag}: never mentions turning on SOCD: ${l}`);
  }
  if (process.env.VERBOSE) console.log(`     ${tag}: ${[...w.lines, w.change ? `Try ${w.change} (${w.gain})` : ""].join(" | ")}`);
}
ok(advised >= 10 && kept >= 5, `the fixture has both kinds: ${advised} with advice, ${kept} "keep your settings"`);

// The words, from the bench's 2.0 mm profile (AVG player)
{
  const c = cases.find((x) => x.player === "AVG" && x.start === "High 2.0 mm no RT");
  const cur = prof(c.cur), r = advise(cur, inputOf(c)), w = describe("D", { ...r, cur }, mm);
  console.log("     AVG on 2.0 mm, no RT: " + [...w.lines, `Try: ${w.change}. ${w.gain}`].join(" | "));
  ok(w.lines.some((l) => /^Your D actuation point costs you about \d+(\.\d)? ms each time you switch to D\.$/.test(l)), "the actuation line, in plain words");
  ok(w.lines.some((l) => /^Your D Rapid Trigger let-go costs you about \d+(\.\d)? ms each time you switch away from D\.$/.test(l)), "the let-go line");
  ok(w.lines.some((l) => /^Having Intent Trigger off on D costs you about \d+/.test(l)), "the Intent Trigger line");
}

// The event log keeps no speed for a key without Intent Trigger: with the
// bench's speeds zeroed there, the advice must stay safe (no stroke that never
// fired would fire) and close to the advice with the speeds known
for (const c of cases.filter((x) => x.status === "ok" && !intentOn(prof(x.cur)))) {
  const tag = `${c.player} / ${c.start}, no speeds`;
  const cur = prof(c.cur), full = inputOf(c);
  const blind = { ...full, presses: full.presses.map((e) => ({ ...e, speed: 0 })), unfired: full.unfired.map((u) => ({ ...u, speed: 0 })) };
  const filled = fillSpeeds(blind, cur);
  const errs = filled.presses.map((e, i) => Math.abs(e.speed - full.presses[i].speed) / Math.max(1, full.presses[i].speed)).sort((a, b) => a - b);
  ok(errs[errs.length >> 1] < 0.4, `${tag}: speeds from the logged time, median error ${(100 * errs[errs.length >> 1]).toFixed(0)}%`);
  const r = advise(cur, filled);
  const truth = score(r.best, cur, full);
  ok(truth.brushes <= score(cur, cur, full).brushes, `${tag}: with the true speeds no more strokes that never fired would fire (${truth.brushes})`);
  ok(truth.dropped <= score(cur, cur, full).dropped, `${tag}: no press lost`);
  const real = advise(cur, full);
  ok(Math.abs(truth.p50 - real.after.p50) <= 1.5, `${tag}: its advice is within 1.5 ms of the one with speeds known (p50 ${truth.p50.toFixed(1)} vs ${real.after.p50.toFixed(1)})`);
}

// Lowest point mode and too little data
ok(advise({ ...prof(cases[0].cur), lowest: true }, inputOf(cases[0])).status === "lowest", "Lowest point mode: no advice");
ok(advise(prof(cases[0].cur), { ...inputOf(cases[0]), presses: inputOf(cases[0]).presses.slice(0, 19) }).status === "little", "under 20 presses: too little data");
// The app's settings -> the bench's profile
const p = profileOf({ point: 116, rtDown: 11, rtUp: 11, continuous: false }, { intent: true, keyPrint: true, ultra: false, topDz: 0, bottomDz: 0, itSpeed: 6, itPoint: 8, itLift: 8 });
ok(p.ap === 116 && p.flags === (FLAG.INTENT | FLAG.PRINT) && p.itSpeed === 6 && !p.lowest, "profileOf: the app's key settings as the bench's profile");
ok(pressModel(p, 3, 20) === Infinity && brushFires(p, 120, 1) && !brushFires(p, 20, 1), "model: a 3-unit stroke never fires; a 1.9 mm stroke reaches the firm point");

// Soul 2.16 on a keyboard that always reads a pressed key: an early press is sure
// sooner, the more so the faster the finger; every other press is the same
{
  const live = fixedPoints(4000, true), old = fixedPoints(4000), early = { ...p, itSpeed: 6, itPoint: 8 }, plain = { ...early, flags: 0 };
  ok(Math.abs(tSure(6, 200, 20) - tSpeed(6, 200, 20) - 1.23) < 1e-9, "without: 0.75 + 0.48 ms after the speed is reached, as the bench");
  const wait = (v) => tSure(6, 200, v, true) - tSpeed(6, 200, v);
  ok([7, 12, 24, 40].every((v) => wait(v) >= 0.5 && wait(v) <= 0.75) && wait(40) < wait(7), `with: ${wait(7).toFixed(2)} ms on a slow press, ${wait(40).toFixed(2)} on a fast one`);
  ok([10, 20, 35].every((v) => pressModel(early, 200, v, live) <= pressModel(early, 200, v, old)) && pressModel(early, 200, 20, live) < pressModel(early, 200, 20, old), "an early press is reckoned sooner, never later");
  ok(pressModel(plain, 200, 20, live) === pressModel(plain, 200, 20, old), "a press at the firm point is the same");
  ok(pressModel(early, 200, 6, live) === pressModel(plain, 200, 6, live), "too slow for the speed limit: still the firm point");
  const c = cases.find((x) => x.player === "AVG" && x.start === "High 2.0 mm no RT"), a = advise(prof(c.cur), inputOf(c), { live: true });
  ok(a.status === "ok" && a.after.brushes <= a.now.brushes && a.after.dropped <= a.now.dropped, "the advice stays safe with it");
}

console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
