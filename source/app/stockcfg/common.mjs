// Shared parts of the "settings without flashing" drivers (app/stockcfg/*):
// the settings shape every driver reads into, the checks every write goes
// through, the guard that refuses any report not on a driver's short list,
// and the Soul HE presets as they map onto a stock firmware.
//
// A driver is { id, name, match(hidDevice), detect(io), readSettings(io, info),
// writeSettings(io, info, cur, want), undo(io, info, before) }, where io is
// the guarded transport the driver made with its own makeIo(device).
//
// Settings, as every driver returns them (mm, keys by the firmware's slot):
//   { driver, model: { brand, name }, firmware, unitMm,
//     range: { min, max, rtMin, rtMax, dzMax },
//     profile, profiles,            // null when the firmware has no profiles we may switch
//     polling, pollingChoices,      // Hz; [] when it can't be changed
//     deadzone: { top, bottom } | null,   // whole-board dead zones (AULA)
//     keys: [{ slot, usage, label, actuation, release, rt, rtPress, rtRelease, bottomDz, kind, partner }],
//     can: { actuation, release, rt, bottomDz, snap, polling, profile, deadzone },
//     raw }                         // the driver's own copy of what it read, for exact read-modify-write
// kind: "plain", "snap" (last key pressed wins, paired with partner), or
// "other" (a mode this program doesn't change: DKS, mod-tap, toggle, ...).
// Beta: built and checked against the pretend keyboards only.

import { GAMES } from "../games.mjs";

export class Refused extends Error {
  constructor(message) { super(message); this.refused = true; }
}

// Every report a driver sends goes through here. policy(bytes) returns null
// (allowed) or the reason it is not. The log keeps what was sent, for the
// tests and for "Save keyboard info".
export function guarded(policy, send, log = []) {
  return async (bytes, ...rest) => {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const why = policy(b);
    if (why) throw new Refused(`Not sent: ${why}`);
    log.push(b.slice());
    return send(b, ...rest);
  };
}

export const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
export const round = (mm, unit) => Math.round(mm / unit) * unit;
export const same = (a, b, unit) => Math.abs(a - b) < unit / 2 + 1e-9;
export const view = (dv) => (dv instanceof Uint8Array ? dv : new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));

// HID keyboard usage -> short label (only for naming keys on screen)
const NAMES = {
  0x28: "Enter", 0x29: "Esc", 0x2a: "Backspace", 0x2b: "Tab", 0x2c: "Space", 0x2d: "-", 0x2e: "=", 0x2f: "[", 0x30: "]", 0x31: "\\",
  0x32: "#", 0x33: ";", 0x34: "'", 0x35: "`", 0x36: ",", 0x37: ".", 0x38: "/", 0x39: "Caps", 0x46: "PrtSc", 0x47: "ScrLk", 0x48: "Pause",
  0x49: "Ins", 0x4a: "Home", 0x4b: "PgUp", 0x4c: "Del", 0x4d: "End", 0x4e: "PgDn", 0x4f: "Right", 0x50: "Left", 0x51: "Down", 0x52: "Up",
  0x53: "NumLk", 0x64: "ISO \\", 0x65: "Menu", 0xe0: "LCtrl", 0xe1: "LShift", 0xe2: "LAlt", 0xe3: "LWin", 0xe4: "RCtrl", 0xe5: "RShift", 0xe6: "RAlt", 0xe7: "RWin",
};
export function usageName(u) {
  if (u >= 0x04 && u <= 0x1d) return String.fromCharCode(65 + u - 0x04);
  if (u >= 0x1e && u <= 0x26) return String(u - 0x1d);
  if (u === 0x27) return "0";
  if (u >= 0x3a && u <= 0x45) return "F" + (u - 0x39);
  if (u >= 0x54 && u <= 0x63) return "Num " + ["/", "*", "-", "+", "Enter", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "."][u - 0x54];
  return NAMES[u] || (u ? "0x" + u.toString(16).padStart(2, "0") : "");
}
export const USAGE = { W: 0x1a, A: 0x04, S: 0x16, D: 0x07 };

// What changed between two reads, field by field (only fields a driver may write)
export function diffKeys(cur, want, unit) {
  const by = new Map(cur.keys.map((k) => [k.slot, k]));
  const out = [];
  for (const w of want.keys) {
    const c = by.get(w.slot);
    if (!c) throw new Refused(`Key slot ${w.slot} is not on this keyboard.`);
    const d = {};
    for (const f of ["actuation", "release", "rtPress", "rtRelease", "bottomDz"]) if (w[f] != null && c[f] != null && !same(w[f], c[f], unit)) d[f] = w[f];
    if (!!w.rt !== !!c.rt) d.rt = !!w.rt;
    if (w.kind !== c.kind || (w.kind === "snap" && w.partner !== c.partner)) d.snap = w.kind === "snap" ? w.partner : null;
    if (Object.keys(d).length) out.push({ slot: w.slot, from: c, keep: w.keep, ...d });
  }
  return out;
}

// Range and capability checks before anything is sent
export function checkWant(cur, want) {
  const r = cur.range, can = cur.can, changes = diffKeys(cur, want, cur.unitMm);
  // Undo writes back values the keyboard itself reported, even outside the ranges offered on screen
  const inRange = (v, lo, hi, what) => { if (want.restoring) return; if (!(v >= lo - 1e-9 && v <= hi + 1e-9)) throw new Refused(`${what} must be between ${lo.toFixed(2)} and ${hi.toFixed(2)} mm. Nothing was sent.`); };
  for (const c of changes) {
    const label = c.from.label || `slot ${c.slot}`;
    if ("actuation" in c) { if (!can.actuation) throw new Refused("This keyboard's firmware doesn't let this program change the actuation point."); inRange(c.actuation, r.min, r.max, `${label}: actuation`); }
    if ("release" in c) { if (!can.release) throw new Refused("This keyboard's firmware doesn't let this program change the release point."); inRange(c.release, r.min, r.max, `${label}: release point`); }
    for (const f of ["rtPress", "rtRelease"]) if (f in c) { if (!can.rt) throw new Refused("Rapid Trigger can't be changed on this keyboard from here."); inRange(c[f], r.rtMin, r.rtMax, `${label}: Rapid Trigger ${f === "rtPress" ? "press" : "release"} distance`); }
    if ("rt" in c && !can.rt) throw new Refused("Rapid Trigger can't be changed on this keyboard from here.");
    if ("bottomDz" in c) { if (!can.bottomDz) throw new Refused("The bottom dead zone can't be changed on this keyboard from here."); inRange(c.bottomDz, 0, r.dzMax, `${label}: bottom dead zone`); }
    if ("snap" in c) {
      if (!can.snap) throw new Refused("Snap Tap (last key pressed wins) can't be set on this keyboard from here.");
      if (c.from.kind === "other") throw new Refused(`${label} has a special mode from the maker's app (DKS, mod-tap or toggle). This program leaves it alone.`);
    }
  }
  // Snap pairs must point at each other
  const want2 = new Map(want.keys.map((k) => [k.slot, k]));
  for (const k of want.keys) if (k.kind === "snap") {
    const p = want2.get(k.partner);
    if (!p || p.kind !== "snap" || p.partner !== k.slot || p.slot === k.slot) throw new Refused("Snap Tap keys come in pairs that point at each other. Nothing was sent.");
  }
  if (want.polling !== cur.polling) {
    if (!can.polling) throw new Refused("The polling rate can't be changed on this keyboard from here.");
    if (!cur.pollingChoices.includes(want.polling)) throw new Refused(`${want.polling} Hz is not offered for this keyboard. Nothing was sent.`);
  }
  if (want.deadzone && cur.deadzone && (!same(want.deadzone.top, cur.deadzone.top, cur.unitMm) || !same(want.deadzone.bottom, cur.deadzone.bottom, cur.unitMm))) {
    if (!can.deadzone) throw new Refused("The dead zones can't be changed on this keyboard from here.");
    inRange(want.deadzone.top, 0, r.dzMax, "Top dead zone"); inRange(want.deadzone.bottom, 0, r.dzMax, "Bottom dead zone");
  }
  if (want.profile !== cur.profile) {
    if (!can.profile) throw new Refused("Profiles can't be switched on this keyboard from here.");
    if (!(Number.isInteger(want.profile) && want.profile >= 0 && want.profile < cur.profiles)) throw new Refused("There is no such profile.");
    if (changes.length || want.polling !== cur.polling) throw new Refused("Switch the profile on its own first, then change its keys.");
  }
  return changes;
}

// After a write: does what the keyboard reports match what was asked?
export function mismatches(got, want) {
  const u = got.unitMm, bad = [];
  const by = new Map(got.keys.map((k) => [k.slot, k]));
  for (const w of want.keys) {
    const g = by.get(w.slot);
    if (!g) { bad.push(`slot ${w.slot} missing`); continue; }
    for (const f of ["actuation", "release", "rtPress", "rtRelease", "bottomDz"]) if (w[f] != null && g[f] != null && !same(w[f], g[f], u)) bad.push(`${g.label || w.slot} ${f}`);
    if (!!w.rt !== !!g.rt) bad.push(`${g.label || w.slot} rapid trigger`);
    if (w.kind !== g.kind || (w.kind === "snap" && w.partner !== g.partner)) bad.push(`${g.label || w.slot} snap`);
  }
  if (want.polling != null && got.polling !== want.polling) bad.push("polling rate");
  if (want.profile != null && got.profile !== want.profile) bad.push("profile");
  if (want.deadzone && got.deadzone && (!same(want.deadzone.top, got.deadzone.top, u) || !same(want.deadzone.bottom, got.deadzone.bottom, u))) bad.push("dead zones");
  return bad;
}

export const clone = (s) => ({ ...s, keys: s.keys.map((k) => ({ ...k })), deadzone: s.deadzone ? { ...s.deadzone } : null });

// The part of a read that Undo puts back (no driver internals)
export function snapshot(s) {
  return { driver: s.driver, id: s.id, profile: s.profile, polling: s.polling, deadzone: s.deadzone ? { ...s.deadzone } : null,
    keys: s.keys.map(({ slot, actuation, release, rt, rtPress, rtRelease, bottomDz, kind, partner, keep }) => ({ slot, actuation, release, rt, rtPress, rtRelease, bottomDz, kind, partner, keep })) };
}

// Undo: write the snapshot back over what is on the keyboard now, then check.
// Keys whose mode the maker's app changed since (to DKS and so on) are left alone.
export async function undoTo(driver, io, info, before) {
  const cur = await driver.readSettings(io, info);
  if (before.id && cur.id && before.id !== cur.id) throw new Refused("That Undo belongs to another keyboard. Nothing was sent.");
  if (before.profile != null && cur.profile !== before.profile && cur.can.profile) {
    await driver.writeSettings(io, info, cur, { ...clone(cur), profile: before.profile });
    return undoTo(driver, io, info, before);
  }
  const want = clone(cur);
  want.restoring = true;
  const by = new Map(before.keys.map((k) => [k.slot, k]));
  for (const k of want.keys) {
    const b = by.get(k.slot);
    if (!b || k.kind === "other" || b.kind === "other") continue;
    Object.assign(k, { actuation: b.actuation, release: b.release, rt: b.rt, rtPress: b.rtPress, rtRelease: b.rtRelease, bottomDz: b.bottomDz, kind: b.kind, partner: b.partner, keep: b.keep });
  }
  // A snap pair whose partner is now "other" can't come back: leave both plain
  const wby = new Map(want.keys.map((k) => [k.slot, k]));
  for (const k of want.keys) if (k.kind === "snap" && wby.get(k.partner)?.kind !== "snap") { k.kind = "plain"; k.partner = null; }
  if (cur.can.polling && before.polling != null) {
    // the board ran this rate when it was read, so it may go back to it
    if (!cur.pollingChoices.includes(before.polling)) cur.pollingChoices = [...cur.pollingChoices, before.polling].sort((a, b) => a - b);
    want.polling = before.polling;
  }
  if (cur.can.deadzone && before.deadzone) want.deadzone = { ...before.deadzone };
  return driver.writeSettings(io, info, cur, want);
}

// Soul HE's game setups, as far as a stock firmware can follow them:
// actuation = where a slow press fires, Rapid Trigger press and release =
// the setup's distance. Snap Tap is never turned on by a preset.
export const STOCK_PRESETS = GAMES.map((g) => ({ id: g.id, name: g.name, actuation: g.setup.firm, rt: g.setup.rt, what: g.what, rules: g.rules }));

// want = cur with a preset applied to the chosen keys (all keys when slots is null)
export function applyPreset(cur, preset, slots = null) {
  const want = clone(cur), r = cur.range;
  const pick = (k) => (!slots || slots.includes(k.slot)) && k.kind !== "other";
  const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  for (const k of want.keys) {
    if (!pick(k)) continue;
    if (cur.can.actuation) k.actuation = round(clampTo(preset.actuation, r.min, r.max), cur.unitMm);
    if (cur.can.release && k.release != null) k.release = k.actuation;
    if (cur.can.rt) {
      k.rt = preset.rt > 0;
      if (preset.rt > 0) { k.rtPress = round(clampTo(preset.rt, r.rtMin, r.rtMax), cur.unitMm); k.rtRelease = k.rtPress; }
    }
  }
  return want;
}

// Snap Tap on one pair of keys (by usage), or off
export function setSnapPair(cur, want, ua, ub, on) {
  const a = want.keys.find((k) => k.usage === ua), b = want.keys.find((k) => k.usage === ub);
  if (!a || !b) throw new Refused("Those two keys were not found on this keyboard.");
  if (a.kind === "other" || b.kind === "other") throw new Refused(`${a.kind === "other" ? a.label : b.label} has a special mode from the maker's app; this program leaves it alone.`);
  if (on) { a.kind = "snap"; a.partner = b.slot; b.kind = "snap"; b.partner = a.slot; }
  else for (const k of [a, b]) if (k.kind === "snap") {
    const p = want.keys.find((x) => x.slot === k.partner);
    k.kind = "plain"; k.partner = null;
    if (p && p.kind === "snap") { p.kind = "plain"; p.partner = null; }
  }
  return want;
}
