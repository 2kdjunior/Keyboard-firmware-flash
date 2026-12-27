// Key Print in words: how much more recording a key needs, and what Auto
// optimise changed on which keys and why. No browser APIs, so the tests can
// run it in Node.
import { toMm } from "./protocol.mjs";
import { mmText } from "./tune.mjs";

export const NEED = 8;   // presses a key needs for its own numbers (soul_core.h KP_MIN_STROKES)

// stats: Key Print's numbers per key; move: the movement keys
// -> { ready: [keys], missing: [{ k, n }] (movement keys), cls(k) }
export function progress(stats, move) {
  const n = (k) => stats[k]?.strokes || 0;
  return {
    ready: stats.map((_, k) => k).filter((k) => n(k) >= NEED), missing: move.filter((k) => n(k) < NEED).map((k) => ({ k, n: NEED - n(k) })),
    cls: (k) => (n(k) >= NEED ? "done" : n(k) ? "part" : ""), left: (k) => Math.max(0, NEED - n(k)),
  };
}
// What to do now, while it records
export function progressLine(p, move, name) {
  const others = p.ready.filter((k) => !move.includes(k)).length, more = others ? ` ${others} other key${others === 1 ? " is" : "s are"} ready too.` : "";
  if (!p.missing.length) return move.length ? `Enough for ${move.map(name).join(" ")}.${more} Stop when you like: more play only makes it surer.` : `${p.ready.length} key${p.ready.length === 1 ? " is" : "s are"} ready. Stop when you like.`;
  const list = p.missing.map(({ k, n }) => `${name(k)} ${n}`).join(", ");
  return `Keep playing. Presses still needed: ${list}.${more}`;
}

const avg = (ks, f) => ks.reduce((t, k) => t + f(k), 0) / ks.length;
// One line for a group of keys: what changed and why, the biggest things
// first. before / after: { act, soul }; sug: Key Print's suggestions
export function groupLine(title, keys, before, after, stats, sug, travelUm) {
  const mm = (f, list = keys) => mmText(Math.round(avg(list, f)), travelUm);
  const parts = [], b = before, a = after;
  const ultraOn = keys.filter((k) => a.soul[k].ultra), itOn = keys.filter((k) => a.soul[k].intent && !a.soul[k].ultra);
  if (ultraOn.length && ultraOn.some((k) => !b.soul[k].ultra)) parts.push(`${ultraOn.length === keys.length ? "fire" : `${ultraOn.length} of them fire${ultraOn.length === 1 ? "s" : ""}`} at 0.10 mm on a fast press, because the key sits still under your finger`);
  const off = keys.filter((k) => b.soul[k].ultra && !a.soul[k].ultra);
  if (off.length) parts.push(`${off.length === keys.length ? "no longer fire" : `${off.length} of them no longer fire${off.length === 1 ? "s" : ""}`} at 0.10 mm, because your finger moves the key while it rests`);
  if (itOn.length && itOn.some((k) => !b.soul[k].intent && !b.soul[k].ultra)) parts.push(`a fast press fires early, at ${mm((k) => a.soul[k].itPoint, itOn)} mm`);
  const pb = Math.round(avg(keys, (k) => b.act[k].point)), pa = Math.round(avg(keys, (k) => a.act[k].point));
  if (Math.abs(pa - pb) >= 3) parts.push(`a slow press fires at ${mmText(pa, travelUm)} mm (was ${mmText(pb, travelUm)}), because you press about ${mm((k) => stats[k].depth)} mm deep`);
  const ru = (x) => (k) => (x.act[k].rtDown ? x.act[k].rtUp || x.act[k].rtDown : 0), rb = Math.round(avg(keys, ru(b))), ra = Math.round(avg(keys, ru(a)));
  if (!rb) parts.push(`Rapid Trigger is on at ${mmText(ra, travelUm)} mm`);
  else if (ra !== rb) parts.push(`${ra < rb ? "let go sooner" : "let go later"}, after ${mmText(ra, travelUm)} mm (was ${mmText(rb, travelUm)}), ${ra < rb ? "because you lift cleanly" : "because the key wobbles more than that"}`);
  const strict = keys.filter((k) => sug[k]?.stricter);
  if (strict.length) parts.push(`${strict.length === keys.length ? "need" : `${strict.length} of them need${strict.length === 1 ? "s" : ""}`} a faster press to fire early, because shallow presses fired by mistake`);
  return `${title}: ${parts.length ? parts.slice(0, 3).join("; ") : "already right for how you press"}.`;
}
// The keys in groups that get a line each
export function groupsOf(keys, move) {
  const all = [...keys].sort((x, y) => x - y), m = all.filter((k) => move.includes(k)), o = all.filter((k) => !move.includes(k));
  return [["move", m], ["other", o]].filter(([, ks]) => ks.length);
}
// The recording in one sentence
export function resultLine(rows, travelUm) {
  const ready = rows.filter((r) => r.g.ok);
  if (!ready.length) return rows.length ? `No key has ${NEED} presses yet. Record a bit longer.` : "Nothing recorded yet.";
  const w = ready.reduce((t, r) => t + r.s.strokes, 0), f = (g) => ready.reduce((t, r) => t + g(r) * r.s.strokes, 0) / w;
  return `${ready.length} key${ready.length === 1 ? " is" : "s are"} ready to tune. You press ${toMm(f((r) => r.s.depth), travelUm).toFixed(1)} mm deep at ${Math.round(toMm(f((r) => r.s.downSpeed), travelUm) * 1000)} mm/s.`;
}

// ---- Before anything is written: what Auto optimise would make of one key
// What the keyboard writes for it (KP_APPLY in fw/src/soul.c, all three flags
// for a movement key, no Ultra Click for the others)
export function plannedKey(act, soul, g, moves) {
  const fits = g.topDz + g.bottomDz <= 200;
  return {
    act: { ...act, point: Math.max(4, Math.min(250, g.point)), rtDown: g.rtDown, rtUp: g.rtUp },
    soul: { ...soul, intent: true, ultra: moves ? g.ultraOk : soul.ultra, itSpeed: g.itSpeed, itPoint: g.itPoint, itLift: g.itLift, topDz: fits ? g.topDz : soul.topDz, bottomDz: fits ? g.bottomDz : soul.bottomDz },
  };
}
// -> { changes: ["slow press 1.80 \u2192 1.00 mm", ...], why, again } in words; no changes: it is that already.
// again: it takes more movement to press again than now
// a, b: { act, soul } now and planned; s: the recording's numbers for the key
export function planWords(a, b, s, g, travelUm, ultraPoint = 6) {
  const mm = (u) => mmText(u, travelUm), out = [], step = (name, x, y, unit = " mm") => { if (x !== y) out.push(`${name} ${x} \u2192 ${y}${/^\D+$/.test(y) ? "" : unit}`); };
  const fast = (x) => (x.soul.ultra ? mm(ultraPoint) : x.soul.intent ? mm(x.soul.itPoint) : "off"), rt = (u) => (u ? mm(u) : "off");
  step("fast press", fast(a), fast(b));
  step("slow press", mm(a.act.point), mm(b.act.point));
  step("presses again after", rt(a.act.rtDown), rt(b.act.rtDown));
  step("lets go after", rt(a.act.rtDown && (a.act.rtUp || a.act.rtDown)), rt(b.act.rtUp || b.act.rtDown));
  const speed = (x) => String(Math.round(toMm(x.soul.itSpeed, travelUm) * 1000));
  if (a.soul.intent || a.soul.ultra) step("counts as fast from", speed(a), speed(b), " mm/s");
  step("ignored at the top", mm(a.soul.topDz), mm(b.soul.topDz));
  step("ignored at the bottom", mm(a.soul.bottomDz), mm(b.soul.bottomDz));
  const rest = `it moves ${mm(s.restWobble)} mm while your finger rests on it`, top = b.soul.ultra && !a.soul.ultra, slow = b.act.point - a.act.point, again = b.act.rtDown - (a.act.rtDown || b.act.rtDown);
  // (the slow point is about a third of the depth, the way to press again an eighth: kp_suggest)
  const so = [top && "a fast press can fire at the very top", slow && `a slow press ${slow < 0 ? "can fire sooner" : "fires deeper"}`, again && `it takes ${again > 0 ? "more" : "less"} movement to press again`].filter(Boolean);
  const why = g.stricter ? `It fired early on ${s.shallowFires} light touches, so it now asks for a faster press.`
    : a.soul.ultra && !b.soul.ultra ? `${rest[0].toUpperCase()}${rest.slice(1)}, too much to fire at ${mm(ultraPoint)} mm.`
    : `You press it about ${toMm(s.depth, travelUm).toFixed(1)} mm deep and ${top ? "it sits still under your finger" : rest}${so.length ? `, so ${so.length > 1 ? `${so.slice(0, -1).join(", ")} and ${so.at(-1)}` : so[0]}` : ""}.`;
  return { changes: out, why, again: again > 0 };
}
