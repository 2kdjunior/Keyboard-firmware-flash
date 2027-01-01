// Macros for "Two jobs on one key" (keyjobs.mjs): what you typed, with your
// own times, as the keyboard's macro steps (128 a profile, shared by every
// macro and double tap on it; fw/src/advanced_keys.c advanced_key_macro).
import { AK, MACRO, MACRO_DELAY_MAX, MACRO_NODE_SIZE, NO_NODE, NUM_MACRO_NODES, encodeNode, decodeNode, decodeAk } from "./protocol.mjs";
import { keycodeOf } from "./keycode.mjs";

export const GAP_MAX = 2000;  // a longer pause while recording is cut to this
export const FAST_MS = 12;    // "Fast": a step every 12 ms, more than a frame at 100 Hz polling
export const STEPS_MAX = NUM_MACRO_NODES;

// Collects key events. step = { kc, down, ms (until the next step) }
export function createRecorder(names) {
  const steps = [], held = new Set();
  let lastT = null;
  const add = (kc, down, t) => {
    if (lastT !== null && steps.length) steps[steps.length - 1].ms = Math.min(GAP_MAX, Math.max(0, Math.round(t - lastT)));
    steps.push({ kc, down, ms: 0 }); lastT = t;
  };
  return {
    steps,
    // null, or why it was left out: "code" (Soul has none for it), "full"
    down(code, t) {
      const kc = keycodeOf(code, names);
      if (kc === null) return "code";
      if (held.has(kc)) return null;
      if (steps.length + held.size + 2 > STEPS_MAX) return "full";
      held.add(kc); add(kc, true, t);
      return null;
    },
    up(code, t) { const kc = keycodeOf(code, names); if (held.delete(kc)) add(kc, false, t); },
    // keys still down when you stop go up here, so nothing stays held
    stop(t) { for (const kc of [...held].reverse()) add(kc, false, t); held.clear(); if (steps.length) steps[steps.length - 1].ms = 0; return steps; },
  };
}
// The same steps, a fixed time apart
export const evenly = (steps, ms = FAST_MS) => steps.map((s, i) => ({ ...s, ms: i < steps.length - 1 ? ms : 0 }));
export const lengthMs = (steps) => steps.reduce((t, s) => t + s.ms, 0);
// Take out a press and the release that belongs to it. The wait those steps
// held goes onto the step before, so the keys that stay keep their times.
// One step can wait at most MACRO_DELAY_MAX: a longer combined wait is cut
// here, so the form shows the same time the keyboard will keep.
export function without(steps, i) {
  const s = steps[i];
  if (!s) return steps.map((x) => ({ ...x }));
  let j = -1;
  if (s.down) j = steps.findIndex((x, n) => n > i && x.kc === s.kc && !x.down);
  else for (let n = i - 1; n >= 0; n--) if (steps[n].kc === s.kc && steps[n].down) { j = n; break; }
  const drop = new Set([i, j].filter((n) => n >= 0));
  const out = [];
  let carry = 0;
  for (let n = 0; n < steps.length; n++) {
    if (drop.has(n)) { carry += steps[n].ms; continue; }
    if (out.length && carry) {
      const prev = out[out.length - 1];
      out[out.length - 1] = { ...prev, ms: Math.min(MACRO_DELAY_MAX, prev.ms + carry) };
      carry = 0;
    }
    out.push({ ...steps[n] });
  }
  if (out.length) out[out.length - 1] = { ...out[out.length - 1], ms: 0 };
  return out;
}

// The steps of a macro on the keyboard (a TAP node is a press and a release)
export function readSteps(raw, head) {
  const out = [], seen = new Set();
  for (let i = head; i < raw.length / MACRO_NODE_SIZE && i !== NO_NODE && !seen.has(i);) {
    seen.add(i);
    const n = decodeNode(raw, i);
    if (n.action === MACRO.TAP) out.push({ kc: n.keycode, down: true, ms: 1 }, { kc: n.keycode, down: false, ms: n.delayMs });
    else if (n.action === MACRO.PRESS || n.action === MACRO.RELEASE) out.push({ kc: n.keycode, down: n.action === MACRO.PRESS, ms: n.delayMs });
    i = n.next;
  }
  return out;
}
// Nodes no macro or tap dance of the profile uses (except: the slot being
// written again, whose own nodes are free)
export function freeNodes(aks, raw, except = -1) {
  const used = new Set();
  aks.forEach((b, slot) => {
    if (slot === except) return;
    const a = decodeAk(b);
    for (const head of a.type === AK.MACRO ? [a.head] : a.type === AK.TAP_DANCE ? [a.tap, a.hold, a.double, a.tapHold] : [])
      for (let i = head; i !== NO_NODE && i < raw.length / MACRO_NODE_SIZE && !used.has(i); i = raw[i * MACRO_NODE_SIZE + 3]) used.add(i);
  });
  return [...Array(raw.length / MACRO_NODE_SIZE).keys()].filter((i) => !used.has(i));
}
// Steps on the nodes `at`: { head, writes: [[first node, bytes]] } with runs
// of neighbouring nodes written together
export function placeSteps(steps, at) {
  const writes = [];
  steps.forEach((s, n) => {
    const b = encodeNode({ keycode: s.kc, action: s.down ? MACRO.PRESS : MACRO.RELEASE, delayMs: s.ms, next: n < steps.length - 1 ? at[n + 1] : NO_NODE });
    const w = writes.at(-1);
    if (w && at[n] === w[0] + w[1].length / MACRO_NODE_SIZE) w[1].push(...b); else writes.push([at[n], b]);
  });
  return { head: steps.length ? at[0] : NO_NODE, writes };
}
