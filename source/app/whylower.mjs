// Lowest point mode from Soul 2.18 on: every 32 clean presses a key's values
// go one step lower, unless something the key did that was no press is in
// the way. This says, for one key, why each value is not lower than it is,
// from what the keyboard tells (0xCF and 0xBB, protocol.mjs). The rules and
// numbers are the firmware's (core/soul_core.h, lp_good in soul_core.c);
// tests/lowest_adjust_check.mjs reads them from there.

// The speed ladder: step -> how fast a press must be (units/ms), and for how long (ms)
export const LADDER = [4, 5, 6, 7, 8, 8, 10, 10, 12];
const CONFIRM_MS = [0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1.5, 1.5];
export const LP = {
  LOWER_AFTER: 32,   // clean presses for a step lower, times 4 for each time a step had to be taken back
  QUIET: 256,        // clean presses that bring a value over its start back a step
  FIRM_MIN: 13, FIRM_STEP: 3,   // the slow press point: 0.2 mm at the lowest, a step (4 mm travel)
  SINK_GAP: 8,       // the slow press point stays this far over the deepest movement that was no press
  RT_MIN: 3, RT_GAP: 3,   // the let-go distance: the least, and the most it stays over the finger's bounce
};
// How far the let-go distance stays over a bounce: a third of it, 1 to RT_GAP (lp_rt_gap in soul_core.c)
export const rtGap = (bounce) => Math.min(LP.RT_GAP, Math.max(1, Math.floor(bounce / 3)));

// The ladder step of a key, from what 0xCF tells: its limit and how long it
// confirms. A limit that is on no step (older firmware saved those): the
// first step with it, or the last one under it, as the keyboard takes it.
export function stepOf(limit, confirmMs = 0.5) {
  const exact = LADDER.findIndex((v, i) => v === limit && CONFIRM_MS[i] === confirmMs);
  if (exact >= 0) return exact;
  if (limit <= LADDER[0]) return 0;
  if (limit >= LADDER[LADDER.length - 1]) return LADDER.length - 1;
  const same = LADDER.indexOf(limit);
  return same >= 0 ? same : LADDER.findLastIndex((v) => v < limit);
}

// cf: the key in Keyboard.lowest() ({ speed, firm, confirmMs });
// more: the key in Keyboard.lowestMore(). The keyboard says itself (more.over)
// whether a value is over where the key starts, and (more.lift) whether its
// let-go distance is the lift, which lets go a unit sooner.
// Returns one entry for each value the key learns in the profile the keyboard
// is on (none: it does not learn there): { kind: "speed" | "slow" | "letGo", why, ... }
//   why "trial": a step lower is on trial
//       "lowest": as low as it goes
//       "seen": something that was no press is in the way; seen: how fast
//         (units/ms), how deep or how far (travel units)
//       "wait": nothing is in the way; the next step comes after `after`
//         clean presses. careful: it had to take steps back. over: it is over
//         where it started (misclicks took it there) and comes back
export function lowerReasons(cf, more) {
  if (!cf || !more || !more.slow) return [];
  const wait = (careful) => ({ why: "wait", after: LP.LOWER_AFTER << (2 * careful), careful: careful > 0 });
  const back = { why: "wait", after: LP.QUIET, over: true };
  const out = [];
  if (!more.plain) {
    const step = stepOf(cf.speed, cf.confirmMs);
    out.push({ kind: "speed", ...(more.trial.speed ? { why: "trial" } : step <= 0 ? { why: "lowest" } : more.over?.speed ? back
      : LADDER[step - 1] <= more.seen.speed ? { why: "seen", seen: more.seen.speed } : wait(more.careful.speed)) });
  }
  out.push({ kind: "slow", ...(more.trial.slow ? { why: "trial" } : cf.firm <= LP.FIRM_MIN ? { why: "lowest" } : more.over?.slow ? back
    : more.seen.deep && cf.firm < more.seen.deep + LP.SINK_GAP + LP.FIRM_STEP ? { why: "seen", seen: more.seen.deep } : wait(more.careful.slow)) });
  if (more.letGo) {
    const rt = more.letGo - (more.lift ? 1 : 0);
    out.push({ kind: "letGo", ...(more.trial.letGo ? { why: "trial" } : rt <= LP.RT_MIN ? { why: "lowest" }
      : more.seen.bounce && rt <= more.seen.bounce + rtGap(more.seen.bounce) ? { why: "seen", seen: more.seen.bounce } : wait(more.careful.letGo)) });
  }
  return out;
}

// The same in words, a line for each value that something holds. mm(units)
// and speed(units/ms) give the numbers as the page writes them ("0.45 mm",
// "94 mm/s"). No line: the key does not learn in this profile.
const NAME = { speed: "How strict", slow: "Slow press", letGo: "Let go" };
const SEEN = {
  speed: (r, f) => `held by a brush at ${f.speed(r.seen)}`,
  slow: (r, f) => `held by a resting finger that sank ${f.mm(r.seen)}`,
  letGo: (r, f) => `held by the finger's bounce (${f.mm(r.seen)})`,
};
export function lowerWords(reasons, f) {
  if (!reasons.length) return [];
  if (reasons.every((r) => r.why === "lowest")) return ["At its lowest"];
  const lines = [];
  for (const r of reasons) {
    const said = r.why === "trial" ? "on trial after a step lower" : r.why === "lowest" ? "at its lowest" : r.why === "seen" ? SEEN[r.kind](r, f)
      : r.over ? `a step back down after ${r.after} clean presses` : r.careful ? `being careful, next step after ${r.after} clean presses` : "";
    if (said) lines.push(`${NAME[r.kind]}: ${said}`);
  }
  return lines.length ? lines : [`Nothing in the way: a step lower every ${LP.LOWER_AFTER} clean presses`];
}
