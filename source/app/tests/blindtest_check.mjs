// Blind test (blindtest.mjs): the round, the arithmetic and what it promises.
//   - each pair has both profiles once, in a tossed order
//   - a round counts resting presses, doubled presses, other keys and dropped
//     holds, and not key repeat, the first moments of a hold or a late finger
//   - two profiles that are the same: a "clear" anywhere in fewer than 1 test
//     in 20, over one set and one more, while the player gets better as they go
//   - two that differ: found, and never the wrong way round
//   - the plain way (play one, then the other) for comparison: it is fooled
// usage: node blindtest_check.mjs [tests per case, 1000]
import { makeOrder, createRound, compare, coinP, judge, madeUp, resultWords, EXAMPLE, ALPHA, PAIRS, PRESSES, REST_MS, HOLD_MS, HOLD_GRACE_MS, QUIET_MS } from "../blindtest.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const RUNS = +process.argv[2] || 1000, K = ["KeyA", "KeyD"];

// ---------- the order ----------
{
  const o = makeOrder(400), first = o.filter((r, i) => i % 2 === 0 && r.which === 1).length;
  ok(o.length === 800 && o.every((r, i) => r.pair === i >> 1) && o.every((r, i) => i % 2 || r.which !== o[i + 1].which), "every pair has both profiles once");
  ok(first > 140 && first < 260, `which one comes first is tossed: ${first} of 400`);
}

// ---------- a round ----------
// A player: presses every `gap` ms, each key down `len` ms
function play({ gap = 120, len = 70, extra = [], holdUp = null, t0 = 1000 } = {}) {
  const r = createRound(K, t0), ev = [...extra];
  let t = t0 + REST_MS + 300;
  for (let i = 0; i < PRESSES; i++, t += gap) { ev.push([t, K[i % 2], true]); if (i < PRESSES - 1) ev.push([t + len, K[i % 2], false]); }
  const lastDown = t - gap;
  if (holdUp) ev.push([lastDown + holdUp[0], K[1], false], [lastDown + holdUp[1], K[1], true]);
  const done = lastDown + HOLD_GRACE_MS + HOLD_MS + 200;
  ev.push([done, K[1], false]);
  ev.sort((a, b) => a[0] - b[0]);
  for (const e of ev) r.key(...e);
  r.advance(done + 1);
  return r;
}
{
  const r = play(), x = r.result();
  ok(r.phase === "done" && Math.abs(x.ms - 120) < 1e-9 && x.slips === 0, `a clean round: ${x.ms} ms per switch, ${x.slips} slips`);
  const s0 = 1000 + REST_MS + 300;
  let y = play({ extra: [[1500, "KeyA", true], [1520, "KeyA", false]] }).result();
  ok(y.slips === 1 && y.kinds.rest === 1 && Math.abs(y.ms - 120) < 1e-9, "a press while resting is a slip, and does not touch the time");
  y = play({ extra: [[s0 + 85, "KeyA", true], [s0 + 100, "KeyA", false]] }).result();
  ok(y.kinds.twice === 1 && Math.abs(y.ms - 120) < 1e-9, "the same key twice in a row is a slip");
  y = play({ extra: [[s0 + 85, "KeyS", true], [s0 + 100, "KeyS", false]] }).result();
  ok(y.kinds.other === 1, "a neighbour key is a slip");
  y = play({ extra: [[s0 + 20, "KeyA", true], [s0 + 40, "KeyA", true]] }).result();
  ok(y.slips === 0, "key repeat is not a slip");
  y = play({ holdUp: [HOLD_GRACE_MS + 300, HOLD_GRACE_MS + 320] }).result();
  ok(y.kinds.drop === 1, "a hold that drops is a slip");
  y = play({ holdUp: [200, 400] }).result();
  ok(y.slips === 0, "letting go before the hold starts is not");
  y = play({ len: 180 }).result();
  ok(y.slips === 0 && Math.abs(y.ms - 120) < 1e-9, "both keys down for a moment at each switch is fine");
  const q = createRound(K, 0);
  q.advance(REST_MS + QUIET_MS + 1);
  ok(q.phase === "void" && q.why === "quiet", "no presses: the round is void, not slow");
  const stuck = createRound(K, 0);
  stuck.key(100, "KeyA", false);
  ok(stuck.result().slips === 0, "a key let go from before the round is not a slip");
}

// ---------- the arithmetic ----------
{
  const c = compare([1, 2, 3]);   // 8 sign patterns, 2 as far out
  ok(Math.abs(c.p - 0.25) < 1e-12 && c.lo === -Infinity && c.hi === Infinity, "3 pairs all one way: p = 1/4, nothing ruled out");
  const all = compare(Array.from({ length: 12 }, (_, i) => 5 + i / 10));
  ok(Math.abs(all.p - 2 / 4096) < 1e-12 && all.lo > 0 && all.lo < all.mean && all.hi > all.mean, `12 of 12 one way: p = 2/4096, range ${all.lo.toFixed(2)} to ${all.hi.toFixed(2)}`);
  ok(compare(Array(12).fill(0)).p === 1, "no difference at all: p = 1");
  ok(Math.abs(coinP(8, 0) - 2 / 256) < 1e-12 && coinP(5, 5) === 1 && Math.abs(coinP(9, 1) - 22 / 1024) < 1e-12, "picks: 8 of 8 = 1/128, 5 of 5 = 1, 9 of 10 = 22/1024");
}

// ---------- the promise ----------
const more = (who, seed, first) => { const b = madeUp(who, PAIRS, seed); return [[...first.rounds, ...b.rounds.map((r) => ({ ...r, pair: r.pair + PAIRS }))], [...first.feels, ...b.feels]]; };
function many(who, RUNS) {
  const n = { one: 0, oneSlips: 0, clear: 0, wrong: 0, speed: 0, slips: 0, feel: 0, hold: 0 };
  const truth = who.ms[0] - who.ms[1];
  for (let i = 0; i < RUNS; i++) {
    const a = madeUp(who, PAIRS, i * 2 + 1);
    const j1 = judge(a.rounds, a.feels), looks = [j1, judge(...more(who, i * 2 + 2, a))];
    if (j1.speed.clear !== null) n.one++;
    if (j1.slips.clear !== null) n.oneSlips++;
    const hit = (k) => looks.some((j) => j[k].clear !== null);
    if (hit("speed") || hit("slips") || hit("feel")) n.clear++;
    for (const k of ["speed", "slips", "feel"]) if (hit(k)) n[k]++;
    const better = [who.ms[0] < who.ms[1] ? 0 : 1, who.slips[0] < who.slips[1] ? 0 : 1];
    if (looks.some((j) => (truth && j.speed.clear === 1 - better[0]) || (who.slips[0] !== who.slips[1] && j.slips.clear === 1 - better[1]))) n.wrong++;
    if (looks.every((j) => j.speed.lo <= truth && truth <= j.speed.hi)) n.hold++;
  }
  return n;
}
const FEW = Math.ceil(RUNS / 4);
const pct = (x, of = RUNS) => (100 * x / of).toFixed(1) + "%";
const limit = (p) => p + 3 * Math.sqrt(p * (1 - p) / RUNS);   // 3 standard errors of the count itself
{
  const same = { ms: [140, 140], slips: [0.4, 0.4], like: [0.45, 0.45], sd: 12, learn: 25 };
  const n = many(same, RUNS);
  ok(n.clear / RUNS <= limit(0.05), `same profile twice, two sets, player getting 25 ms better: "clear" in ${pct(n.clear)} of ${RUNS} tests (promise: under 5%)`);
  ok(n.hold / RUNS >= 1 - limit(0.05), `the range given for speed holds the truth in ${pct(n.hold)}`);
  // Slips that come in bursts, and a slow round now and then: no bell curve needed
  let bad = 0;
  for (let i = 0; i < RUNS; i++) {
    const a = madeUp({ ...same, slips: [0.2, 0.2] }, PAIRS, 90000 + i);
    a.rounds.forEach((r, k) => { if ((i * 31 + k * 17) % 11 === 0) { r.ms += 120; r.slips = 6; } });
    const j = judge(a.rounds, a.feels);
    if ([j.speed, j.slips, j.feel].some((x) => x.clear !== null)) bad++;
  }
  ok(bad / RUNS <= limit(0.025), `... and with wild rounds, one set: ${pct(bad)} (promise: under 2.5%)`);

  // What people do now: a while on one profile, then a while on the other
  let fooled = 0;
  for (let i = 0; i < RUNS; i++) {
    const order = Array.from({ length: PAIRS * 2 }, (_, k) => ({ pair: k % PAIRS, which: k < PAIRS ? 0 : 1 }));
    const a = madeUp(same, PAIRS, 50000 + i, order), m = [0, 1].map((w) => a.rounds.filter((r) => r.which === w).reduce((s, r) => s + r.ms, 0) / PAIRS);
    if (m[0] - m[1] > 5) fooled++;
  }
  ok(fooled / RUNS > 0.5, `the plain way (first one, then the other): the second looks over 5 ms quicker in ${pct(fooled)}, though they are the same`);

  let line = [];
  for (const d of [5, 10, 15, 20, 30]) { const x = many({ ...same, ms: [140, 140 - d] }, FEW); line.push([d, x.one / FEW, x.speed / FEW, x.wrong / FEW]); }
  console.log("     found, by real difference per switch (one set / two sets), round to round 12 ms:");
  for (const [d, one, two] of line) console.log(`       ${String(d).padStart(2)} ms: ${pct(one, 1)} / ${pct(two, 1)}`);
  ok(line.find((x) => x[0] === 20)[1] > 0.8, "20 ms per switch is found in one set at least 4 times in 5");
  ok(line.find((x) => x[0] === 15)[2] > 0.8, "15 ms in two sets at least 4 times in 5");
  ok(line.every((x) => x[3] < 0.005), "never the wrong way round (under 1 in 200)");
  const sl = many({ ...same, slips: [1.2, 0.1] }, FEW);
  ok(sl.slips / FEW > 0.8 && !sl.wrong, `1.2 slips a round against 0.1: found in one set in ${pct(sl.oneSlips, FEW)}, in two sets in ${pct(sl.slips, FEW)}`);
}

// ---------- the words ----------
{
  const N = ["Profile 1", "Profile 2"], J = (who, seed = 5) => { const a = madeUp(who, PAIRS, seed); return judge(a.rounds, a.feels); };
  const base = { ms: [140, 140], slips: [0.3, 0.3], sd: 8 };
  let j = J({ ...base, ms: [150, 110] }), w = resultWords(j, N);
  ok(j.kind === "winner" && j.winner === 1 && w.head === "Profile 2 is better for you" && /Profile 2 was about \d+ ms quicker per switch/.test(w.rows[0].text), w.head + ": " + w.rows[0].text);
  j = J(base); w = resultWords(j, N);
  ok(j.kind === "same" && w.head === "No clear difference" && /most likely under \d+ ms per switch/.test(w.rows[0].text), w.head + ": " + w.rows[0].text);
  j = J({ ...base, ms: [110, 150], slips: [2.5, 0] }); w = resultWords(j, N);
  ok(j.kind === "trade" && w.head === "It is a trade" && /Profile 1 was quicker and Profile 2 slipped less. Pick/.test(w.said), w.head + ": " + w.said);
  j = J({ ...base, slips: [0, 0], like: [0, 1] }); w = resultWords(j, N);
  ok(j.kind === "winner" && w.head === "You prefer profile 2" && w.rows[1].text === "None with either.", w.head + ": " + w.said);
  // Quicker, and leaning towards more slips without being clear: no winner
  const rounds = Array.from({ length: PAIRS * 2 }, (_, i) => ({ pair: i >> 1, which: i & 1, ms: i & 1 ? 120 : 150 + (i % 5), slips: i & 1 && i < 12 ? 1 : 0 }));
  j = judge(rounds, Array(PAIRS).fill(null)); w = resultWords(j, N);
  ok(j.speed.clear === 1 && j.slips.clear === null && j.kind === "trade" && /^Profile 2 was quicker, but Profile 1 may be the one with fewer slips\.$/.test(w.said), w.head + ": " + w.said);
  // Liked one better while the slips lean to the other: names the slips, not the speed
  j = judge(rounds.map((r) => ({ ...r, ms: 140 })), Array(PAIRS).fill(1)); w = resultWords(j, N);
  ok(j.kind === "trade" && w.said === "You liked Profile 2 better, but Profile 1 may be the one with fewer slips.", w.said);
  const e = judge(...Object.values(madeUp(EXAMPLE, PAIRS, 4)));
  ok(e.kind === "trade" && e.speed.clear === 0 && e.slips.clear === 1, "the example shows a trade: " + resultWords(e, N).said);
  ok(resultWords(judge([], []), N).rows.every((r) => !/NaN|Infinity/.test(r.text + r.vals)), "no rounds: no NaN");
  ok(ALPHA * 6 <= 0.05 + 1e-12, "the six chances of a false clear add up to 5%");
}
console.log(fails ? `${fails} FAILED` : "ALL OK");
process.exit(fails ? 1 : 0);
