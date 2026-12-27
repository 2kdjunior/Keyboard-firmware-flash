// Settings Cost: "fingers or settings?" (Key Print > Practice, next to the
// counter-strafe and Stop-and-Shoot cards). Round 5, P1.
//
// While you play, the card reads the keyboard's event log (0xB4: per stroke
// how deep, how fast and how long from 0.1 mm to the fire; strokes that never
// fired), Key Print's summary per key and the A/D, W/S pair overlaps. For
// each movement key it works out, in plain words, what each setting costs in
// ms on your own presses ("Your D actuation point costs you about 3 ms each
// time you switch to D"), and the one change that saves the most without
// firing on any stroke of yours that never fired. "Use this" writes only
// that setting of that key, through the same writes as the Keys page, with an
// Undo. It never suggests SOCD (null bind): CS2 and FACEIT ban it.
//
// The advisor is a port of advise2 in core/bench/strafe_cost_bench.c (the
// "Fingers or settings?" bench): for the settings a stroke was logged with,
// the logged time is the truth; for another setting it adds the difference a
// minimum-jerk model of that stroke (its own depth and speed) gives, so model
// errors mostly cancel. tests/settingscost_check.mjs checks this port against
// the bench's own advice (tests/fixtures/settingscost_bench.jsonl). Numbers
// are "about": they come from a model, and are only as good as how close your
// presses are to it. Mostly useful when settings are off; on good settings it
// says so.
//
// What this port adds to the bench's advisor (the bench never needed them):
//   - Soul from 3.2 on a keyboard that reads a pressed key all the time decides
//     on an early press sooner (tSure). The bench reckons with the older way,
//     which is still right for every other keyboard
//   - each logged stroke keeps the settings it was logged with (a stroke read
//     before "Use this" is still judged right afterwards)
//   - the event log keeps no speed for a key without Intent Trigger (0): a
//     press then gets Key Print's average speed scaled by its own logged
//     time, a stroke that never fired counts as fast (the safe side)
//   - the one change to show is the single setting (actuation, Intent
//     Trigger, Rapid Trigger let-go) that saves the most on its own and passes
//     the same safety rules on its own
//   - SOCD on a pair: the game sees the new key at once, so only the press
//     counts (as the bench's SOCD runs)
import { addStyle, esc } from "./ui208.mjs";
import { FLAG, SOCD } from "./protocol.mjs";
import { readNewEvents, hasEvents, usbStats, WHY } from "./proto210.mjs";
import { holdKeyPrint, releaseKeyPrint } from "./strafe.mjs";

// ---------- constants (soul_core.h, matrix.c, soul_events.h) ----------
export const NFLOOR = 6;          // noise floor, ADC counts (matrix.c)
export const REF_UNITS = 6.4;     // 0.1 mm: the "perfect keyboard" reacts here
export const EV_GATE = 6;         // the event log's 0.1 mm stroke gate
export const EV_MIN_UNFIRED = 10; // strokes that never fired, logged from here
export const INTENT_CONFIRM_US = 480;
// How long after a press is fast enough an early press (Intent Trigger, Ultra
// Click) is sure of it, ms. By the filter: the speed is that of the last 1.5 ms,
// so 0.75 behind, and it has to last INTENT_CONFIRM_US. From Soul 2.16 a key read live at
// most MT_GAP_US apart (matrix_track.h, matrix_live_sure in matrix.c) is
// followed on its readings: its speed is about 0.5 behind, and right at the limit it has to
// last half of that, at twice the limit no time at all.
export const SPEED_LAG = 0.75, LIVE_LAG = 0.5, LIVE_GAP_US = 180;
export const KP_MIN_STROKES = 8;
export const MIN_PRESSES = 20;    // logged presses a key needs (advise2: 20)
export const SPEEDS = [0, 2, 3, 4, 5, 6, 8, 10, 12];
const unitsOf = (um, travelUm) => Math.floor((255 * um + Math.floor(travelUm / 2)) / travelUm);
// The firmware's fixed points, for its travel (SOUL_TRAVEL_UM, 4.0 mm here)
// and whether a pressed key is read live, often enough for the quick early press
export function fixedPoints(travelUm = 4000, live = false) {
  return { live, ultra: unitsOf(100, travelUm), holdBottom: unitsOf(150, travelUm), holdLift: unitsOf(250, travelUm) };
}

// ---------- a key's settings, as the bench's profile_t ----------
// { ap, rtDown, rtUp, continuous, flags (FLAG.*), itSpeed, itPoint, itLift, topDz, bottomDz, lowest }
export function profileOf(act, soul, lowest = false) {
  return {
    ap: act.point, rtDown: act.rtDown, rtUp: act.rtUp, continuous: !!act.continuous,
    flags: (soul.intent ? FLAG.INTENT : 0) | (soul.keyPrint ? FLAG.PRINT : 0) | (soul.ultra ? FLAG.ULTRA : 0),
    itSpeed: soul.itSpeed, itPoint: soul.itPoint, itLift: soul.itLift, topDz: soul.topDz, bottomDz: soul.bottomDz, lowest: !!lowest,
  };
}
const sameProfile = (a, b) => ["ap", "rtDown", "rtUp", "continuous", "flags", "itSpeed", "itPoint", "itLift", "topDz", "bottomDz", "lowest"].every((f) => a[f] === b[f]);
export const intentOn = (p) => (p.flags & (FLAG.INTENT | FLAG.ULTRA)) !== 0;
export const intentPoint = (p, fx = fixedPoints()) => (p.flags & FLAG.ULTRA ? fx.ultra : p.itPoint || 1);

// ---------- the stroke model (minimum jerk, Flash and Hogan 1985) ----------
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (10 - 15 * x + 6 * x * x));
const ismoothMemo = new Map();
function ismooth(y) {
  if (y <= 0) return 0;
  if (y >= 1) return 1;
  let r = ismoothMemo.get(y);
  if (r !== undefined) return r;
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (smooth(m) < y) lo = m; else hi = m; }
  r = (lo + hi) / 2;
  if (ismoothMemo.size > 200000) ismoothMemo.clear();
  ismoothMemo.set(y, r);
  return r;
}
// Time to cover the first x units of a stroke D units deep whose peak speed is v
export function tCover(x, D, v) {
  if (D < 1) D = 1;
  if (v < 0.5) v = 0.5;
  if (x >= D) x = D - 0.01;
  const T = (1.875 * D) / v;
  return T * ismooth(x / D);
}
// First time the stroke's speed reaches s
const speedMemo = new Map();
export function tSpeed(s, D, v) {
  if (v < 0.5) v = 0.5;
  const key = s + "|" + D + "|" + v;
  let r = speedMemo.get(key);
  if (r !== undefined) return r;
  const T = (1.875 * D) / v;
  r = 0.5 * T;
  for (let tau = 0; tau < 0.5; tau += 0.001) {
    const sp = (D / T) * 30 * tau * tau * (1 - tau) * (1 - tau);
    if (sp >= s) { r = tau * T; break; }
  }
  if (speedMemo.size > 200000) speedMemo.clear();
  speedMemo.set(key, r);
  return r;
}
// When a stroke that reaches the speed limit s is surely faster than it
const speedAt = (t, D, v) => { const T = (1.875 * D) / v, x = t / T; return x <= 0 || x >= 1 ? 0 : (D / T) * 30 * x * x * (1 - x) * (1 - x); };
const sureMemo = new Map();
export function tSure(s, D, v, live = false) {
  if (!live) return tSpeed(s, D, v) + SPEED_LAG + INTENT_CONFIRM_US / 1000;
  const key = s + "|" + D + "|" + v;
  let r = sureMemo.get(key);
  if (r !== undefined) return r;
  const at = tSpeed(s, D, v), half = INTENT_CONFIRM_US / 2000;
  let over = 0;
  while (over < half && over * s < half * (2 * s - speedAt(at + over, D, v))) over += 0.02;
  r = at + LIVE_LAG + over;
  if (sureMemo.size > 200000) sureMemo.clear();
  sureMemo.set(key, r);
  return r;
}

// Start (0.1 mm gate) to fire for a stroke of depth D and peak speed v with
// settings p; Infinity when it would not fire
export function pressModel(p, D, v, fx = fixedPoints()) {
  const nf = NFLOOR * 1.4, g = tCover(EV_GATE, D, v);
  let xf = p.ap;
  if (xf <= p.topDz) xf = p.topDz + 1;
  if (xf < nf) xf = nf;
  let best = D >= xf + 1 ? tCover(xf, D, v) - g : Infinity;
  if (intentOn(p)) {
    let pt = intentPoint(p, fx);
    if (pt <= p.topDz) pt = p.topDz + 1;
    if (pt < nf) pt = nf;
    const sp = p.itSpeed ? p.itSpeed : 1;
    if (v >= sp * 1.05 && D >= pt + 1) {
      const te = tSure(sp, D, v, fx.live) - g, tp = tCover(pt, D, v) - g;
      const ti = te > tp ? te : tp;
      if (ti < best) best = ti;
    }
  }
  return best < 0 ? 0 : best;
}

// The let-go after a hold (predict() in the bench, release side; vd = 1 as
// advise2 calls it)
export function releaseModel(p, D, vd, vu, fx = fixedPoints()) {
  const firm = p.ap;
  const cap = D > 255 - fx.holdBottom ? D - (255 - fx.holdBottom) : 0;
  if (p.rtDown) {
    const up = (p.rtUp ? p.rtUp : p.rtDown) + 1;
    const tNeed = tCover(cap + up, D, vu);
    const tHold = tSpeed(6, D, vu) + 0.75;
    const tLift = tCover(cap + fx.holdLift, D, vu);
    const th = tHold < tLift ? tHold : tLift;
    let rel = tNeed > th ? tNeed : th;
    if (!p.continuous && !p.lowest) {
      const firedAt = intentOn(p) && vd * 0.9 > p.itSpeed ? intentPoint(p, fx) : firm;
      const tr = tCover(D - firedAt + 6, D, vu);
      if (tr < rel) rel = tr;
    }
    return rel;
  }
  if (intentOn(p)) {
    const sp = p.itSpeed > 6 ? p.itSpeed : 6;
    const tNeed = tCover(cap + p.itLift, D, vu), tSp = tSpeed(sp, D, vu) + 0.75;
    return tNeed > tSp ? tNeed : tSp;
  }
  const hyst = 6 < Math.floor(firm / 2) ? 6 : Math.floor(firm / 2);
  const rise = D - (firm - hyst) + 1;
  return rise <= 0 ? 0 : tCover(rise, D, vu);
}

// Would this never-fired stroke fire with these settings? (with margins)
export function brushFires(p, D, v, fx = fixedPoints()) {
  if (D + 4 >= p.ap && D > p.topDz) return true;
  if (intentOn(p)) {
    const sp = p.itSpeed ? p.itSpeed : 1;
    if (v >= sp * 0.8 && D + 3 >= intentPoint(p, fx) && D > p.topDz) return true;
  }
  return false;
}
// Safety rules (b) and (c): the firm point 0.1 mm past the deepest stroke
// that never fired, the early point 1.25x faster than the fastest of them
// that got near it
export function brushClear(c, cur, unfired, fx = fixedPoints()) {
  let dmax = 0, vmax = 0;
  const on = intentOn(c), pt = on ? intentPoint(c, fx) : 255;
  for (const u of unfired) {
    if (u.depth > dmax) dmax = u.depth;
    if (u.depth + 3 >= pt && u.speed > vmax) vmax = u.speed;
  }
  if (c.ap < cur.ap && c.ap < dmax + 6) return false;
  if (on && vmax > 0 && c.itSpeed < 1.25 * vmax && (c.itSpeed < cur.itSpeed || pt < intentPoint(cur, fx) || !intentOn(cur))) return false;
  return true;
}

// Predicted press times of `cand` for the logged presses (each judged against
// the settings it was logged with, `prof`, or `cur`)
export function score(cand, cur, data, fx = fixedPoints()) {
  const tmp = [];
  let dropped = 0, brushes = 0;
  for (const e of data.presses) {
    const mc = pressModel(e.prof || cur, e.depth, e.speed, fx), mn = pressModel(cand, e.depth, e.speed, fx);
    if (mn === Infinity) { dropped++; continue; }
    const est = mc === Infinity ? mn : e.stf + (mn - mc);
    tmp.push(est < 0 ? 0 : est);
  }
  tmp.sort((a, b) => a - b);
  const n = tmp.length;
  for (const u of data.unfired) brushes += brushFires(cand, u.depth, u.speed, fx) ? 1 : 0;
  return {
    p50: n ? tmp[n >> 1] : NaN, p90: n ? tmp[Math.floor(n * 0.9)] : NaN,
    rel: releaseModel(cand, data.kp.depth, 1, data.kp.upSpeed, fx), dropped, brushes,
  };
}

// A logged speed of 0 on a key without Intent Trigger is "not kept", not
// "still". A press then gets Key Print's average press speed for the key,
// scaled by how quick its own logged time was against the key's usual one
// (on the bench's strokes: median error 8-39 %, where turning the model
// round on the logged time alone was 10-59 % off and biased slow). A stroke
// that never fired counts as fast: the safe side.
export function fillSpeeds(data, cur) {
  const blind = (e) => !(e.speed > 0) && !intentOn(e.prof || cur);
  const times = data.presses.filter((e) => blind(e) && e.stf > 0).map((e) => e.stf).sort((a, b) => a - b);
  const mid = times.length ? times[times.length >> 1] : 0, avg = data.kp.downSpeed || 0.5;
  const presses = data.presses.map((e) => {
    if (!blind(e)) return e;
    const k = e.stf > 0 && mid > 0 ? Math.max(1 / 3, Math.min(3, mid / e.stf)) : 1;
    return { ...e, speed: avg * k, guessed: true };
  });
  const unfired = data.unfired.map((u) => (blind(u) ? { ...u, speed: Infinity, guessed: true } : u));
  return { ...data, presses, unfired };
}

// advise2: what each setting of one key costs, and the cheapest safe settings.
// data: { kp: { strokes, depth, depthSd, downSpeed, upSpeed, restWobble },
//   fov (share of switches with both keys down), presses: [{ depth, speed,
//   stf, prof? }], unfired: [{ depth, speed, prof? }] }
// Returns { status: "lowest" | "little", ... } or { status: "ok", now, best,
// after, one: [{ what, setting, p, score }], nothing, relFloor, pick }.
export function advise(cur, data, opts = {}) {
  const fx = opts.fx || fixedPoints(opts.travelUm, opts.live);
  if (cur.lowest) return { status: "lowest" };
  const s = data.kp;
  if (s.strokes < KP_MIN_STROKES || data.presses.length < MIN_PRESSES)
    return { status: "little", strokes: s.strokes, presses: data.presses.length };
  const fov = data.fov;
  const D = s.depth, vu = s.upSpeed;
  const now = score(cur, cur, data, fx);
  const relFloor = tCover(REF_UNITS + (D > 245.5 ? D - 245.5 : 0), D, vu);
  const obj = (sc) => (1 - fov) * sc.p50 + fov * sc.rel + 0.25 * (sc.p90 - sc.p50);
  const safeFirm = s.restWobble + 11, safePt = s.restWobble + 6 > 8 ? s.restWobble + 6 : 8;
  let minRt = s.restWobble + 2;
  if (minRt < 11) minRt = 11;
  if (minRt < Math.floor(s.depthSd / 2)) minRt = Math.floor(s.depthSd / 2);
  let best = cur, bestObj = obj(now);
  for (let fi = 0; fi < 40; fi++) {
    const firm = safeFirm + fi * 6;
    if (firm > cur.ap) break;
    for (const speed of SPEEDS) {
      for (let pi = 0; pi < 3; pi++) {
        if (!speed && pi) continue;
        const c = { ...cur, ap: Math.round(firm) };
        if (speed) {
          c.flags = (c.flags & ~FLAG.ULTRA) | FLAG.INTENT;
          c.itSpeed = speed; c.itPoint = Math.round(safePt + 4 * pi);
          if (c.topDz >= c.itPoint) c.topDz = (c.itPoint - 1) & 255;
        } else c.flags &= ~(FLAG.INTENT | FLAG.ULTRA);
        const up = cur.rtDown ? (cur.rtUp ? cur.rtUp : cur.rtDown) : 0;
        if (!cur.rtDown || up > minRt) {
          c.rtDown = cur.rtDown && cur.rtDown < minRt ? cur.rtDown : Math.round(minRt);
          c.rtUp = Math.round(minRt);
        }
        const sc = score(c, cur, data, fx);
        if (sc.dropped > now.dropped || sc.brushes > now.brushes) continue;
        if (!brushClear(c, cur, data.unfired, fx)) continue;
        const o = obj(sc);
        if (o < bestObj - 0.05) { bestObj = o; best = c; }
      }
    }
  }
  const after = score(best, cur, data, fx);
  // What each changed setting is worth on its own
  const one = [];
  let q = { ...cur, ap: best.ap };
  if (q.ap !== cur.ap) one.push({ what: "actuation (firm) point", setting: "actuation", p: q });
  q = { ...cur, flags: best.flags, itSpeed: best.itSpeed, itPoint: best.itPoint, itLift: best.itLift, topDz: best.topDz, bottomDz: best.bottomDz };
  if (["flags", "itSpeed", "itPoint", "itLift", "topDz", "bottomDz"].some((f) => q[f] !== cur[f])) one.push({ what: "Intent Trigger speed / point", setting: "intent", p: q });
  q = { ...cur, rtDown: best.rtDown, rtUp: best.rtUp };
  if (q.rtDown !== cur.rtDown || q.rtUp !== cur.rtUp) one.push({ what: "Rapid Trigger let-go", setting: "rt", p: q });
  for (const o of one) {
    o.score = score(o.p, cur, data, fx);
    o.press = now.p50 - o.score.p50; o.pressP90 = now.p90 - o.score.p90; o.letgo = now.rel - o.score.rel;
    // the same rules as the search, for this setting on its own
    o.safe = o.score.dropped <= now.dropped && o.score.brushes <= now.brushes && brushClear(o.p, cur, data.unfired, fx);
    o.saves = obj(now) - obj(o.score);
  }
  const nothing = sameProfile(best, cur);
  // The one change to show: the safe single setting that saves the most
  const pick = nothing ? null : one.filter((o) => o.safe && o.saves >= 0.5).sort((a, b) => b.saves - a.saves)[0] || null;
  return { status: "ok", fov, now, relFloor, best, after, one, nothing, pick, saves: obj(now) - obj(after) };
}

// ---------- the card ----------
const fmtMs = (x) => (x < 2 ? (Math.round(x * 2) / 2).toFixed(1).replace(/\.0$/, "") : String(Math.round(x)));
export const about = (x) => (x < 0.75 ? "under 1 ms" : `about ${fmtMs(x)} ms`);
// Intent Trigger's speed limit (units/ms) in words: mm per second
export const speedWords = (u, travelUm = 4000) => `${Math.round((u * travelUm) / 255)} mm/s`;

// Plain words for one key's result. mm(units) -> "0.44"; speed(units/ms) -> "94 mm/s"
export function describe(name, r, mm, speed = speedWords) {
  if (r.status === "lowest") return { lines: [`Lowest point mode sets ${name}'s points by itself while you play: nothing to change here.`], good: true };
  if (r.status === "little") return { lines: [`${name}: ${Math.min(r.presses, MIN_PRESSES)} of ${MIN_PRESSES} presses so far${r.strokes < KP_MIN_STROKES ? ` (Key Print has ${r.strokes} of ${KP_MIN_STROKES})` : ""}. Keep playing.`], wait: true };
  if (r.nothing || r.saves < 1 || !r.pick) return { lines: [`Your ${name} settings cost under 1 ms; the rest is your fingers.`], good: true };
  const lines = [];
  for (const o of r.one) {
    if (o.setting === "rt" && o.letgo >= 0.75) lines.push(`Your ${name} Rapid Trigger let-go costs you ${about(o.letgo)} each time you switch away from ${name}.`);
    else if (o.setting === "actuation" && o.press >= 0.75) lines.push(`Your ${name} actuation point costs you ${about(o.press)} each time you switch to ${name}.`);
    else if (o.setting === "intent" && o.press >= 0.75)
      lines.push(`${intentOn(r.cur) ? `Your ${name} Intent Trigger speed and point cost` : `Having Intent Trigger off on ${name} costs`} you ${about(o.press)} each time you switch to ${name}${o.pressP90 >= o.press + 1 ? ` (${about(o.pressP90)} on your slower presses)` : ""}.`);
  }
  const p = r.pick, c = r.cur;
  let change;
  if (p.setting === "actuation") change = `actuation ${mm(p.p.ap)} mm (now ${mm(c.ap)} mm)`;
  else if (p.setting === "rt") change = `Rapid Trigger ${mm(p.p.rtDown)} / ${mm(p.p.rtUp || p.p.rtDown)} mm (now ${c.rtDown ? `${mm(c.rtDown)} / ${mm(c.rtUp || c.rtDown)} mm` : "off"})`;
  else change = intentOn(p.p)
    ? `Intent Trigger on, firing at ${mm(p.p.itPoint)} mm on presses faster than ${speed(p.p.itSpeed)} (now ${intentOn(c) ? `${mm(intentPoint(c))} mm, ${speed(c.itSpeed)}` : "off"})`
    : "Intent Trigger off";
  const gain = p.setting === "rt" ? `${about(p.letgo)} sooner on the let-go` : `${about(p.press)} sooner on a typical press`;
  return { lines, change, gain, good: false };
}

addStyle("cost-card", `
  #costbox h4 { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  #costbox p { margin:4px 0 8px; }
  #costbox .cskey { border-top:1px solid var(--line, #2a2f3a); padding:10px 0 6px; }
  #costbox .cskey > b { font-size:15px; }
  #costbox .csnow { color:var(--faint, #7f889b); font-size:12.5px; margin-left:8px; font-variant-numeric:tabular-nums; }
  #costbox ul { margin:6px 0; padding-left:18px; font-size:13.5px; }
  #costbox .csgood { color:var(--ok, #5fd08a); }
  #costbox .cstry { display:flex; gap:10px; align-items:center; flex-wrap:wrap; font-size:13.5px; margin:4px 0; }
`);

const safeWords = (n) => (n === 0 ? "you made no stroke that stopped short yet, so it only keeps clear of how the key wobbles at rest"
  : n === 1 ? "your one stroke that never fired would still not fire" : `none of your ${n} strokes that never fired would have fired`);

export function createSettingsCost(ctx) {
  const { $ } = ctx;
  const box = $("costbox");
  let supported = false, running = false, startedKp = false, timer = 0, cursor = null, lost = false;
  let data = new Map(); // key -> { presses, unfired }
  let results = new Map(), lastCalc = 0, dirty = false, done = "", prof = 0;
  let live = false;   // a pressed key is read often enough for the quick early press
  const POLL = 400, CALC_EVERY = 2500, KEEP = 400;

  const name = (k) => esc(ctx.keyName(k));
  const mm = (u) => ctx.toMm(u, ctx.travelUm).toFixed(2);
  const spd = (u) => speedWords(u, ctx.travelUm);
  const lowest = () => !!ctx.lowestOn?.();
  const moveKeys = async () => {
    const pairs = await ctx.kb.pairs();
    return { pairs, keys: [...new Set(pairs.filter((p) => p.a < ctx.N && p.b < ctx.N).flatMap((p) => [p.a, p.b]))] };
  };
  const curOf = (k) => profileOf(ctx.act[k], ctx.soul[k], lowest());
  const socdOn = (pair) => (ctx.socdAll || []).some((x) => x.mode !== SOCD.NONE && ((x.a === pair.a && x.b === pair.b) || (x.a === pair.b && x.b === pair.a)));
  const nowText = (k) => {
    const a = ctx.act[k], s = ctx.soul[k];
    if (!a || !s) return "";
    return `now: actuation ${mm(a.point)} mm, Rapid Trigger ${a.rtDown ? `${mm(a.rtDown)} / ${mm(a.rtUp || a.rtDown)} mm${a.continuous ? " continuous" : ""}` : "off"}, ${s.ultra ? "Ultra Click" : s.intent ? `Intent Trigger at ${mm(s.itPoint)} mm, ${spd(s.itSpeed)}` : "Intent Trigger off"}`;
  };

  async function calc() {
    if (!ctx.kb) return;
    const { pairs, keys } = await moveKeys();
    const stats = await ctx.kb.kpStats();
    results = new Map();
    for (const k of keys) {
      const pair = pairs.find((p) => p.a === k || p.b === k);
      const s = stats[k] || {};
      const d = data.get(k) || { presses: [], unfired: [] };
      const cur = curOf(k);
      const fov = socdOn(pair) ? 0 : pair.changes ? pair.overlaps / pair.changes : 0.5;
      const input = fillSpeeds({ kp: { strokes: s.strokes || 0, depth: s.depth, depthSd: s.depthSd, downSpeed: s.downSpeed, upSpeed: s.upSpeed, restWobble: s.restWobble },
        fov, presses: d.presses, unfired: d.unfired }, cur);
      const r = advise(cur, input, { travelUm: ctx.travelUm, live });
      r.cur = cur; r.socd = socdOn(pair);
      results.set(k, r);
    }
    lastCalc = Date.now(); dirty = false;
    draw();
  }

  async function useThis(k) {
    const r = results.get(k);
    if (!r || !r.pick || !ctx.kb) return;
    const p = r.pick.p, profile = ctx.profile;
    const oldAct = { ...ctx.act[k] }, oldSoul = { ...ctx.soul[k] };
    try {
      await ctx.undoAll.begin("cost", `the change on ${ctx.keyName(k)}`);
      if (r.pick.setting === "intent") {
        // Intent Trigger only: on or off, its speed and point (and the top dead
        // zone kept under the point). Never SOCD, never another key.
        const soul = { ...oldSoul, intent: !!(p.flags & FLAG.INTENT), ultra: !!(p.flags & FLAG.ULTRA), itSpeed: p.itSpeed, itPoint: p.itPoint, topDz: p.topDz };
        await ctx.kb.setSoulKeys(profile, k, [soul]);
      } else {
        const act = r.pick.setting === "actuation" ? { ...oldAct, point: p.ap } : { ...oldAct, rtDown: p.rtDown, rtUp: p.rtUp };
        await ctx.kb.setActuations(profile, k, [act]);
      }
      done = `${name(k)}: ${esc(describe(ctx.keyName(k), r, mm, spd).change.replace(/ \(now [^)]*\)$/, ""))}. Only that setting changed.`;
      await ctx.loadProfile();
      ctx.undoAll.done();
      ctx.status(`${ctx.keyName(k)}: ${r.pick.setting === "rt" ? "Rapid Trigger" : r.pick.setting === "intent" ? "Intent Trigger" : "actuation"} changed in profile ${profile + 1}. Undo puts it back.`, "ok");
      await calc();
    } catch (e) { ctx.undoAll.done(); ctx.status(e.message, "bad"); }
  }
  // The shared Undo: a newer change elsewhere is never overwritten by an old one from here
  async function doUndo() {
    try {
      const u = await ctx.undoAll.undo("cost", ctx.loadProfile);
      if (!u) return;
      done = "";
      ctx.status(`Undone: ${u.name}.`, "ok");
      await calc();
    } catch (e) { ctx.status(`Undo stopped: ${e.message}`, "bad"); }
  }
  ctx.undoAll.onChange(() => { if (!ctx.undoAll.of("cost")) done = ""; if (ctx.kb) draw(); });

  function draw() {
    if (!box) return;
    box.classList.toggle("hidden", !supported);
    if (!supported) { box.innerHTML = ""; return; }
    const keys = [...results.keys()];
    const anySocd = [...results.values()].some((r) => r.socd);
    const counts = [...data.values()].reduce((n, d) => n + d.presses.length, 0);
    // Before the first start: the title, one line and the button
    const started = running || keys.length > 0;
    const open = box.querySelector("details")?.open;
    box.innerHTML = `<h4>Fingers or settings?${started ? ` <span class="chip ${running ? "ok" : ""}" id="cschip">${running ? "measuring" : "stopped"}</span>` : ""}</h4>
      <p class="note">Play for a few minutes and see how many ms your settings cost on each movement key.</p>
      <div class="row"><button class="small ${running ? "" : "primary"}" id="csgo">${running ? "Stop measuring" : "Start measuring"}</button>
        ${started ? `<button class="small" id="csclear" ${counts ? "" : "disabled"}>Start again</button>` : ""}
        ${ctx.undoAll.of("cost") ? `<button class="small" id="csundo">Undo the last change</button>` : ""}</div>
      ${done ? `<p class="note csgood" id="csdone">${done}</p>` : ""}
      ${lost ? `<p class="note" id="cslost">Some strokes came faster than the card could read them; the rest still count.</p>` : ""}
      <div id="cskeys">${keys.length ? keys.map((k) => keyBlock(k)).join("") : running ? `<p class="note">Waiting for your first presses…</p>` : ""}</div>
      ${anySocd ? `<p class="note" id="cssocd">SOCD (null bind) is on for a movement pair. It is banned in CS2 and on FACEIT and only fine in Valorant; this card never suggests it.</p>` : ""}
      <details class="tuck"><summary>How it works</summary>
        <p class="note">For each movement key the card works out how many ms each of its settings adds to a switch, on your own presses, and the one change that would save the most without firing on a brush you made. The numbers are about right, not exact. It reads the keyboard's own log of your strokes and Key Print, so Key Print records while it measures.</p>
        <p class="note">For the settings a press was made with, the time the keyboard logged (from 0.1 mm to the fire) is the truth. For another setting the card adds the difference a model of that press gives (its own depth and speed), so model errors mostly cancel. A change is only offered if none of your strokes that never fired would have fired with it, it stays clear of how much the key wobbles under a resting finger, and no press that fires now would be lost. "Costs you" is what a safe change of that one setting would win back on your presses; a perfect keyboard would win a little more, but only by firing on your brushes. The numbers come from a model: treat them as about, to within a millisecond or so. Most players on good settings have under 1 ms to win; it matters most when a setting is far off. It never suggests or turns on SOCD (null bind): CS2 and FACEIT ban it.</p></details>`;
    if (open) box.querySelector("details").open = true;
    $("csgo").addEventListener("click", () => (running ? stop(true) : start()));
    $("csclear")?.addEventListener("click", () => { data = new Map(); results = new Map(); done = ""; lost = false; draw(); });
    $("csundo")?.addEventListener("click", doUndo);
    box.querySelectorAll("[data-csuse]").forEach((b) => b.addEventListener("click", () => ctx.save(() => useThis(+b.dataset.csuse))));
  }
  function keyBlock(k) {
    const r = results.get(k), d = data.get(k) || { presses: [], unfired: [] };
    const w = describe(ctx.keyName(k), r, mm, spd);
    const nm = name(k);
    let body;
    if (r.status !== "ok") body = `<p class="note">${esc(w.lines[0])}</p>`;
    else if (w.good) body = `<p class="csgood" data-csgood="${k}">${esc(w.lines[0])}</p>`;
    else body = `<ul>${w.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      <div class="cstry"><span>Try: <b>${esc(w.change)}</b>. ${esc(w.gain.charAt(0).toUpperCase() + w.gain.slice(1))}; ${safeWords(d.unfired.length)}.</span>
      <button class="small primary" data-csuse="${k}">Use this</button></div>`;
    return `<div class="cskey" data-cskey="${k}"><b>${nm}</b><span class="csnow" data-csnow="${k}">${esc(nowText(k))}</span>
      <span class="csnow">${d.presses.length} press${d.presses.length === 1 ? "" : "es"}, ${d.unfired.length} that never fired</span>${body}</div>`;
  }

  async function start() {
    if (!ctx.kb) return;
    try {
      const kp = await holdKeyPrint(ctx, "Settings cost needs Key Print to record.");
      if (!kp) return;
      startedKp = kp.started;
      cursor = (await readNewEvents(ctx.kb, null)).next;
      prof = ctx.profile;
      running = true; lost = false;
      ctx.status("Measuring: play or strafe normally.", "ok");
      await calc();
      poll();
    } catch (err) { ctx.status(err.message, "bad"); }
  }
  async function stop(byHand) {
    clearTimeout(timer);
    const was = running;
    running = false;
    if (was) await releaseKeyPrint(ctx, startedKp);
    startedKp = false;
    if (was && ctx.kb) { try { await calc(); } catch { /* unplugged */ } }
    if (byHand && was) ctx.status("Measuring stopped. The numbers stay until you start again.", "ok");
    draw();
  }
  async function poll() {
    if (!running) return;
    if (!ctx.kb) { stop(false); return; }
    if (!box.offsetParent) { timer = setTimeout(poll, 500); return; }
    try {
      if (ctx.profile !== prof) { data = new Map(); prof = ctx.profile; }
      const info = await ctx.kb.soulInfo();
      if (!info.recording) { startedKp = false; await stop(false); ctx.status("Key Print stopped recording, so measuring stopped too."); return; }
      const r = await readNewEvents(ctx.kb, cursor, 512);
      cursor = r.next; lost ||= r.lost;
      const { keys } = await moveKeys();
      for (const e of r.events) {
        if (!keys.includes(e.key) || e.why === WHY.MARK || e.lp) continue;
        if (!data.has(e.key)) data.set(e.key, { presses: [], unfired: [] });
        const d = data.get(e.key), p = curOf(e.key);
        if (e.fire) d.presses.push({ depth: e.peak, speed: e.speed, stf: e.ttfMs, prof: p });
        else if (e.peak >= EV_MIN_UNFIRED) d.unfired.push({ depth: e.peak, speed: e.speed, prof: p });
        if (d.presses.length > KEEP) d.presses.splice(0, d.presses.length - KEEP);
        if (d.unfired.length > KEEP) d.unfired.splice(0, d.unfired.length - KEEP);
        dirty = true;
      }
      // The keyboard's own count: how far apart a pressed key is read. A finger
      // that only holds a key is read less often, so the closest second counts
      if (!live && info.v216) { const s = await usbStats(ctx.kb).catch(() => null); live = !!s?.liveUs && s.liveUs <= LIVE_GAP_US; }
      if (dirty && Date.now() - lastCalc >= CALC_EVERY) await calc();
    } catch (err) { await stop(false); ctx.status(err.message, "bad"); return; }
    timer = setTimeout(poll, POLL);
  }
  async function connect() {
    clearTimeout(timer);
    running = false; startedKp = false; data = new Map(); results = new Map(); done = ""; lost = false; live = false;
    supported = false;
    if (ctx.kb) {
      try { supported = !!(await ctx.kb.soulInfo()).gameKeys && (await hasEvents(ctx.kb)); } catch { supported = false; }
    }
    draw();
  }
  return { connect, refresh() { if (supported && !running && results.size) draw(); }, stop, get running() { return running; } };
}
