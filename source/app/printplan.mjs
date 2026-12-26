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
