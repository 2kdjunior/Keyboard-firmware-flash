// RongYuan Hall effect boards on their STOCK firmware: read and change the
// settings the firmware already has (per-key actuation and release points,
// Rapid Trigger, bottom dead zone, Snap Tap pairs, polling rate, profile),
// over the same feature reports RongYuan's own web driver uses. Nothing is
// flashed; the update and erase commands are on a block list and every
// other command not named below is refused too.
//
// Covers boards by the model number they answer to 0x8F (dev_id), never by
// USB ID: the same IDs are used for boards on other chips. Writes only where
// the firmware's handlers have been read out of that chip line's own images
// (sharkfin): RY5088 (Artery AT32F405) boards on the "gen2" command set, and
// YiChip YC3121 boards on the "yc500" set from firmware 2.00. Other lines
// (YC3123 and the WCH CH58x "ry6602" / "ry6609" boards on gen2) are shown
// read-only: same command set, but no firmware image has been checked.
//
// Protocol sources (public, read 2026-12-19):
//  - dniminenn/sharkfin docs/PROTOCOL.md and src-tauri/src/protocol/hall.rs
//    (GPL-3.0-or-later): transport, Bit7 checksum, families, magnetic columns
//    (0xE5 read / 0x65 write, layout, scale, clamps, the "last" flag), profile,
//    report rate, destructive opcodes; the dev_id registry (ry_registry.mjs).
//  - echtzeit-solutions/monsgeek-akko-linux docs/PROTOCOL.md and
//    iot_driver_linux (GPL-3.0): the same commands named, KEY_MODE bits,
//    polling codes, scale by firmware version.
// Beta: built and checked against app/stockcfg/fake_rongyuan.mjs only; not
// yet run on a real keyboard.

import { RY_REGISTRY_ROWS } from "./ry_registry.mjs";
import { Refused, guarded, sleep, view, usageName, checkWant, mismatches, clone, undoTo } from "./common.mjs";

export const REPORT = 64;
export const USAGE_PAGE = 0xffff;

// Opcodes. GET replies echo the opcode, except the raw page reads.
export const OP = {
  IDENTIFY: 0x8f, REV: 0x80,
  G2_GET_REPORT: 0x83, G2_SET_REPORT: 0x03, G2_GET_PROFILE: 0x84, G2_SET_PROFILE: 0x04, G2_GET_KEYMAP: 0x8a,
  Y5_GET_PROFILE: 0x85, Y5_GET_KEYMAP: 0x89,
  GET_COLUMN: 0xe5, SET_COLUMN: 0x65,
};
// Magnetic columns (sub-ops of 0xE5 / 0x65)
export const COL = { TRAVEL: 0, LIFT: 1, RT_PRESS: 2, RT_LIFT: 3, BOTTOM_DZ: 6, MODE: 7, SNAP_PARTNER: 9 };
const READ_COLS = [COL.MODE, COL.TRAVEL, COL.LIFT, COL.RT_PRESS, COL.RT_LIFT, COL.BOTTOM_DZ, COL.SNAP_PARTNER];
// Write order; the "last" flag (save to flash + apply) goes on the final page of the final column only
const WRITE_ORDER = [COL.SNAP_PARTNER, COL.MODE, COL.TRAVEL, COL.LIFT, COL.RT_PRESS, COL.RT_LIFT, COL.BOTTOM_DZ];
const MODE_RT = 0x80, KIND_PLAIN = 0, KIND_SNAP = 7, NO_PARTNER = 255;
export const POLLING_CODES = [8000, 4000, 2000, 1000, 500, 250, 125];   // wire code = index

// Never sent, whatever happens (named so the reason is clear); any opcode not
// on the allow lists below is refused as well.
export const BLOCKED = new Map([
  [0x01, "factory reset (gen2)"], [0x02, "factory reset (yc500)"],
  [0x7f, "update mode entry (erases the keymap and switch settings, starts the bootloader)"],
  [0xc5, "update preparation"], [0xac, "flash chip erase"], [0x2c, "display erase"],
  [0x30, "display chip update mode"], [0x31, "display update start"],
  [0x1c, "sensor calibration (can save zeroed travel tables)"], [0x1e, "sensor calibration, bottom"],
  [0x1b, "key travel stream"], [0x1a, "yc500 whole-board switch record (can't be read back)"], [0x1d, "yc500 switch preset"],
  [0x50, "SKU write"], [0xeb, "memory peek (patched firmware only)"], [0xec, "memory poke (patched firmware only)"],
  [0x0a, "keymap write"], [0x0b, "macro write"], [0x09, "options / keymap write"], [0x10, "Fn layer write"],
  [0x06, "debounce / options write"], [0x11, "sleep timer write"], [0x05, "yc500 profile write"], [0x13, "yc500 key write"],
]);
const ALLOW = {
  gen2: new Set([OP.IDENTIFY, OP.G2_GET_REPORT, OP.G2_GET_PROFILE, OP.G2_GET_KEYMAP, OP.GET_COLUMN, OP.SET_COLUMN, OP.G2_SET_REPORT, OP.G2_SET_PROFILE]),
  yc500: new Set([OP.IDENTIFY, OP.REV, OP.Y5_GET_PROFILE, OP.Y5_GET_KEYMAP, OP.GET_COLUMN, OP.SET_COLUMN]),
};

// Column formats: gen2 = 128 slots, travel columns u16 LE in counts whose
// size follows the firmware version; yc500 = 126 slots, one byte a column,
// tenths of a mm offset by one.
export function columns(family, version) {
  if (family === "gen2") {
    const unit = version >= 0x0500 ? 0.005 : version < 0x0300 ? 0.1 : 0.01;
    return { family, slots: 128, unit, wide: (c) => [COL.TRAVEL, COL.LIFT, COL.RT_PRESS, COL.RT_LIFT, COL.BOTTOM_DZ].includes(c) };
  }
  return { family, slots: 126, unit: 0.1, wide: () => false };
}
export const getPages = (f, c) => (f.wide(c) ? 4 : 2);
export const setPages = (f, c) => Math.ceil((f.wide(c) ? f.slots * 2 : f.slots) / 56);

export function toWire(f, c, mm) {
  if (f.family === "gen2") {
    const lo = c === COL.RT_PRESS || c === COL.RT_LIFT ? 0.01 : c === COL.BOTTOM_DZ ? 0 : 0.1;
    const v = Math.max(lo, c === COL.BOTTOM_DZ ? Math.min(mm, 3.4) : mm);
    return Math.max(0, Math.min(65535, Math.round(v / f.unit)));
  }
  const t = Math.round(mm * 10);
  return Math.max(0, Math.min(255, c === COL.BOTTOM_DZ ? 40 - t - 1 : t - 1));
}
export function toMm(f, c, w) {
  if (f.family === "gen2") return w * f.unit;
  if (c === COL.RT_PRESS || c === COL.RT_LIFT) w = Math.max(2, w);   // the firmware reads steps below 2 as 2
  return Math.max(0, c === COL.BOTTOM_DZ ? 40 - (w + 1) : w + 1) / 10;
}

// Bit7 frame: 64 bytes, byte 7 makes the first eight sum to 0xFF
export function frame(bytes) {
  const r = new Uint8Array(REPORT);
  r.set(bytes.slice(0, Math.min(bytes.length, REPORT)));
  let s = 0;
  for (let i = 0; i < 7; i++) s += r[i];
  r[7] = (0xff - (s & 0xff)) & 0xff;
  return r;
}
const checksumOk = (b) => { let s = 0; for (let i = 0; i < 7; i++) s += b[i]; return b[7] === ((0xff - (s & 0xff)) & 0xff); };
const hex2 = (n) => "0x" + n.toString(16).toUpperCase().padStart(2, "0");

// Registry: dev_id -> { family, lineage, profiles, brand, name, travelMax, roundTrip }
const REG = new Map(RY_REGISTRY_ROWS.map(([id, f, lineage, profiles, brand, name, travelMax, rt]) =>
  [id, { devId: id, family: f === "g" ? "gen2" : f === "y" ? "yc500" : null, lineage, profiles, brand, name, travelMax, roundTrip: !!rt }]));
export const ryRegistry = (devId) => REG.get(devId) || null;
export const REGISTRY_SIZE = REG.size;

// What this program may do with a board: "write", "read" or "no", and why
export function verdict(reg, version, revision) {
  if (!reg) return { level: "no", why: "This RongYuan model is not on the list of Hall effect boards this program knows. Nothing more was sent." };
  if (!reg.family) return { level: "no", why: `The ${reg.brand} ${reg.name}: which command set its firmware speaks is not known, and the two RongYuan sets mean different things by the same command. Nothing more was sent.` };
  if (reg.family === "yc500" && !(revision >= 0x0200)) return { level: "no", why: `The ${reg.brand} ${reg.name} with firmware below 2.00 keeps one record for the whole board that can't be read back, so this program won't change it.` };
  const evidenced = reg.roundTrip || (reg.family === "gen2" ? reg.lineage === "ry5088" : reg.lineage === "yc3121");
  if (!evidenced) return { level: "read", why: `The ${reg.brand} ${reg.name} is built on another chip line (${reg.lineage}) whose firmware has not been checked, so its settings are shown but not changed.` };
  return { level: "write", why: "" };
}

// The policy every report goes through (state is filled in by detect)
export function policy(state) {
  return (b) => {
    if (b.length !== REPORT) return "a RongYuan settings report is 64 bytes";
    const op = b[0];
    if (BLOCKED.has(op)) return `RongYuan command ${hex2(op)} (${BLOCKED.get(op)}) is on this program's block list`;
    if (!checksumOk(b)) return "bad checksum";
    if (op === OP.IDENTIFY) return null;
    if (!state.family) return "the keyboard's model has not been checked yet";
    if (op === OP.REV && state.family === "yc500") return null;
    if (!ALLOW[state.family].has(op)) return `command ${hex2(op)} is not one this program sends to a ${state.family} board`;
    const f = state.cols;
    if (op === OP.GET_COLUMN) {
      if (!READ_COLS.includes(b[1]) || b[2] !== 1 || b[3] >= getPages(f, b[1])) return "not a column read this program makes";
    } else if (op === OP.SET_COLUMN) {
      if (state.level !== "write") return "this model's settings are read-only here";
      if (!READ_COLS.includes(b[1]) || b[2] !== 1 || b[3] >= setPages(f, b[1]) || b[4] > 1) return "a column write past its end would land in the next column";
    } else if (op === OP.G2_SET_REPORT) {
      if (state.level !== "write" || b[1] !== 0 || b[2] >= POLLING_CODES.length) return "not a polling-rate write this program makes";
    } else if (op === OP.G2_SET_PROFILE) {
      if (state.level !== "write" || b[1] >= (state.profiles || 1)) return "no such profile";
    } else if (op === OP.G2_GET_KEYMAP) {
      if (b[2] !== 0xff || b[3] > 7 || b[4] !== 0 || b[1] >= Math.max(1, state.profiles || 1)) return "not a keymap read this program makes";
    } else if (op === OP.Y5_GET_KEYMAP) {
      if (b[2] > 7) return "not a keymap read this program makes";
    }
    return null;
  };
}

export const id = "rongyuan";
export const name = "RongYuan (Attack Shark, MonsGeek, Akko, Epomaker, VGN, ...)";

// The settings collection: usage page 0xFFFF, usage 2 (1 on some Akko boards), feature reports
export function match(d) {
  return !!d?.collections?.some((c) => c.usagePage === USAGE_PAGE && (c.usage === 2 || c.usage === 1));
}

// The guarded transport. opts: waitMs before reading a reply, gapMs between
// written pages, settleMs after the save (the firmware erases and writes flash).
export function makeIo(device, { waitMs = 15, gapMs = 100, settleMs = 2000, log = [] } = {}) {
  const state = { family: null, cols: null, level: "no", profiles: 0 };
  const send = guarded(policy(state), (b) => device.sendFeatureReport(0, b), log);
  const get = async () => { const r = view(await device.receiveFeatureReport(0)); const p = r.length > REPORT && r[0] === 0 ? r.subarray(1, REPORT + 1) : r.subarray(0, REPORT); if (p.length < REPORT) throw new Error("The keyboard's settings read was cut short. Nothing was changed."); return p; };
  const io = {
    state, log, waitMs, gapMs, settleMs,
    async ask(bytes, { echo = true } = {}) {
      const pkt = frame(bytes);
      for (let tries = 0; tries < 3; tries++) {
        await send(pkt);
        await sleep(waitMs);
        const r = await get();
        if (!echo || r[0] === pkt[0]) return r;
      }
      throw new Error(`The keyboard did not answer ${hex2(pkt[0])}.`);
    },
    // Raw page reads carry no echo: read until two reads agree (a stale reply can't pass)
    async page(bytes) {
      let prev = null;
      for (let tries = 0; tries < 5; tries++) {
        const r = (await io.ask(bytes, { echo: false })).slice();
        if (prev && prev.every((x, i) => x === r[i])) return r;
        prev = r;
      }
      throw new Error("The keyboard's answers kept changing; nothing was written.");
    },
    async put(bytes) { await send(frame(bytes)); },
  };
  return io;
}

// Identify the board and decide what may be done
export async function detect(io) {
  const r = await io.ask([OP.IDENTIFY]);
  const devId = (r[1] | (r[2] << 8) | (r[3] << 16) | (r[4] << 24)) >>> 0;
  const version = (r[8] << 8) | r[7];
  if (devId === 0 || devId === 0xffffffff || r[3] === 0xff) throw new Refused("This keyboard did not give a model number this program understands. Plug it in by cable (not the 2.4 GHz receiver). Nothing more was sent.");
  const reg = ryRegistry(devId);
  io.state.family = reg?.family || null;
  let revision = null;
  if (reg?.family === "yc500") { const v = await io.ask([OP.REV]); revision = (v[2] << 8) | v[1]; }
  const v = verdict(reg, version, revision);
  io.state.level = v.level;
  io.state.profiles = reg?.profiles || 0;
  if (v.level === "no") { io.state.family = null; throw new Refused(v.why); }
  io.state.cols = columns(reg.family, version);
  const fw = reg.family === "gen2" ? `v${version.toString(16)}` : `${(revision >> 8).toString(16)}.${(revision & 0xff).toString(16).padStart(2, "0")}`;
  return { driver: id, devId, version, revision, firmware: fw, reg, level: v.level, why: v.why, model: { brand: reg.brand, name: reg.name } };
}

async function readColumn(io, f, c) {
  const bytes = [];
  for (let p = 0; p < getPages(f, c); p++) bytes.push(...await io.page([OP.GET_COLUMN, c, 1, p]));
  const out = [];
  for (let s = 0; s < f.slots; s++) out.push(f.wide(c) ? bytes[2 * s] | (bytes[2 * s + 1] << 8) : bytes[s]);
  return out;
}

export async function readSettings(io, info) {
  const f = io.state.cols, gen2 = f.family === "gen2", write = info.level === "write";
  let profile = 0, polling = null, kprofile = 0;
  if (gen2) {
    profile = (await io.ask([OP.G2_GET_PROFILE]))[1];
    const code = (await io.ask([OP.G2_GET_REPORT]))[2];
    polling = POLLING_CODES[code] ?? null;
    kprofile = profile;
  } else {
    kprofile = (await io.ask([OP.Y5_GET_PROFILE]))[1];   // profile * 4 + sub-layer on magnetic yc500 boards
    profile = null;
  }
  const keymap = [];
  for (let p = 0; p < 8; p++) keymap.push(...await io.page(gen2 ? [OP.G2_GET_KEYMAP, kprofile, 0xff, p, 0] : [OP.Y5_GET_KEYMAP, kprofile, p]));
  const cols = {};
  for (const c of READ_COLS) cols[c] = await readColumn(io, f, c);
  const keys = [];
  for (let s = 0; s < f.slots; s++) {
    const e = keymap.slice(s * 4, s * 4 + 4);
    if (e.every((x) => x === 0)) continue;   // no key in this slot
    const usage = e[0] === 0 ? e[2] : 0, mode = cols[COL.MODE][s], kind = mode & 0x7f;
    keys.push({
      slot: s, usage, label: usageName(usage) || `key ${s}`,
      actuation: toMm(f, COL.TRAVEL, cols[COL.TRAVEL][s]), release: toMm(f, COL.LIFT, cols[COL.LIFT][s]),
      rt: !!(mode & MODE_RT), rtPress: toMm(f, COL.RT_PRESS, cols[COL.RT_PRESS][s]), rtRelease: toMm(f, COL.RT_LIFT, cols[COL.RT_LIFT][s]),
      bottomDz: toMm(f, COL.BOTTOM_DZ, cols[COL.BOTTOM_DZ][s]),
      kind: kind === KIND_PLAIN ? "plain" : kind === KIND_SNAP ? "snap" : "other",
      partner: kind === KIND_SNAP && cols[COL.SNAP_PARTNER][s] !== NO_PARTNER ? cols[COL.SNAP_PARTNER][s] : null,
    });
  }
  const tmax = info.reg.travelMax || 3.3;
  // Rates up to the highest this board has been seen running (8K only if it ran 8K)
  if (polling != null) info.maxPolling = Math.max(info.maxPolling || 0, polling);
  const choices = polling == null ? [] : POLLING_CODES.filter((hz) => hz <= Math.max(1000, info.maxPolling)).sort((a, b) => a - b);
  return {
    driver: id, id: `ry:${info.devId}`, model: info.model, firmware: info.firmware, unitMm: f.unit, level: info.level, why: info.why,
    range: gen2 ? { min: 0.1, max: tmax, rtMin: Math.max(0.01, f.unit), rtMax: 2, dzMax: 1 } : { min: 0.1, max: Math.min(tmax, 3.3), rtMin: 0.3, rtMax: 2, dzMax: 1 },
    profile, profiles: gen2 ? info.reg.profiles || 1 : null,
    polling, pollingChoices: write && gen2 ? choices : [],
    deadzone: null, keys,
    can: { actuation: write, release: write, rt: write, bottomDz: write, snap: write, polling: write && gen2 && polling != null, profile: write && gen2 && (info.reg.profiles || 1) > 1, deadzone: false },
    raw: { cols, kprofile },
  };
}

// Read-modify-write: only the slots and columns that change are touched;
// every other byte goes back exactly as it was read.
export async function writeSettings(io, info, cur, want) {
  if (info.level !== "write") throw new Refused(info.why || "This keyboard's settings are read-only here.");
  const changes = checkWant(cur, want);
  const f = io.state.cols;
  if (want.profile !== cur.profile) {
    await io.put([OP.G2_SET_PROFILE, want.profile]);
    await sleep(io.gapMs);
    // A switch comes on its own (checkWant): the other profile's keys are its own
    const got = await readSettings(io, info);
    if (got.profile !== want.profile) throw Object.assign(new Error("The keyboard did not switch profile. Nothing else was changed."), { got });
    return got;
  }
  if (want.polling !== cur.polling) {
    await io.put([OP.G2_SET_REPORT, 0, POLLING_CODES.indexOf(want.polling)]);
    await sleep(io.gapMs);
  }
  if (changes.length) {
    const cols = Object.fromEntries(Object.entries(cur.raw.cols).map(([c, v]) => [c, v.slice()]));
    for (const c of changes) {
      const s = c.slot;
      if ("actuation" in c) cols[COL.TRAVEL][s] = toWire(f, COL.TRAVEL, c.actuation);
      if ("release" in c) cols[COL.LIFT][s] = toWire(f, COL.LIFT, c.release);
      if ("rtPress" in c) cols[COL.RT_PRESS][s] = toWire(f, COL.RT_PRESS, c.rtPress);
      if ("rtRelease" in c) cols[COL.RT_LIFT][s] = toWire(f, COL.RT_LIFT, c.rtRelease);
      if ("bottomDz" in c) cols[COL.BOTTOM_DZ][s] = toWire(f, COL.BOTTOM_DZ, c.bottomDz);
      if ("rt" in c) cols[COL.MODE][s] = (cols[COL.MODE][s] & 0x7f) | (c.rt ? MODE_RT : 0);
      if ("snap" in c) {
        const kind = cols[COL.MODE][s] & 0x7f;
        if (kind !== KIND_PLAIN && kind !== KIND_SNAP) throw new Refused("A key with a special mode can't be made a Snap Tap key here.");
        cols[COL.MODE][s] = (cols[COL.MODE][s] & MODE_RT) | (c.snap == null ? KIND_PLAIN : KIND_SNAP);
        cols[COL.SNAP_PARTNER][s] = c.snap == null ? NO_PARTNER : c.snap;
      }
    }
    const todo = WRITE_ORDER.filter((c) => cols[c].some((v, i) => v !== cur.raw.cols[c][i]));
    for (let i = 0; i < todo.length; i++) {
      const c = todo[i], wire = [];
      for (const v of cols[c]) f.wide(c) ? wire.push(v & 255, v >> 8) : wire.push(v);
      const n = setPages(f, c);
      for (let p = 0; p < n; p++) {
        const chunk = wire.slice(p * 56, p * 56 + 56);
        const last = i === todo.length - 1 && p === n - 1 ? 1 : 0;
        // [0x65, column, 1 = bulk, page, last, 0, 0, checksum] + up to 56 bytes
        await io.put([OP.SET_COLUMN, c, 1, p, last, 0, 0, 0, ...chunk]);
        await sleep(io.gapMs);
      }
    }
    await sleep(io.settleMs);   // the save erases and writes flash
  }
  const got = await readSettings(io, info);
  const bad = mismatches(got, want);
  if (bad.length) throw Object.assign(new Error(`The keyboard did not keep everything (${bad.slice(0, 4).join(", ")}${bad.length > 4 ? ", ..." : ""}). Press Undo to put back what was there.`), { got });
  return got;
}

export async function undo(io, info, before) { return undoTo({ readSettings, writeSettings }, io, info, before); }

export const driver = { id, name, match, makeIo, detect, readSettings, writeSettings, undo, BLOCKED };
export { clone };
