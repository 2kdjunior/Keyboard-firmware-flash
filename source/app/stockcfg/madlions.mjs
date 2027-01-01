// MadLions keyboards (MAD60 / MAD68, FIRE68, NANO68, Z60 / Z68, MAG68 ...) on
// their STOCK firmware: per-key actuation and Rapid Trigger over the maker's
// own settings channel. Nothing is flashed.
//
// Source: acciaw/OpenMAD src/mad68/protocol.py, device.py, devices.py
// (GPL-3.0), checked on six real models with settings protocol 9. VIA raw HID,
// 32 bytes on usage page FF60 / 61, plus the channel 96:
//   01                              settings protocol (must be 9)
//   12 off off n                    key map, 2 bytes a key
//   02 96 0D/0E 0 0 off off n       read actuation (2 bytes) / Rapid Trigger
//                                   (on, release, press: 5 bytes), 0.01 mm
//   03 96 0D/0E 0 0 off off n op    write; op 1 on the first packet of a table,
//                                   0 between, 2 on the last (as the maker's app)
// Never sent: calibration (08, 18, 19), reset (15), firmware (98), the VIA
// resets and the jump to update mode.
// Beta: built and checked against app/stockcfg/fake_madlions.mjs only.

import { Refused, guarded, sleep, view, usageName, checkWant, mismatches, undoTo } from "./common.mjs";

export const VID = 0x373b;
export const PROTOCOL = 9;
export const REPORT = 32;
const CH = 0x96, SUB = { AP: 0x0d, RT: 0x0e }, SIZE = { [SUB.AP]: 2, [SUB.RT]: 5 }, ROWS = 5;
// Keys a row, by USB product ID: the 60% boards 14, the 65% ones 15 (10BC too, as the maker has it), MAD Smart 6
const COLS = new Map([
  ...[0x1053, 0x1054, 0x11c2, 0x1202, 0x1055, 0x1056, 0x105d, 0x10ad, 0x1103, 0x1104, 0x1105, 0x110a, 0x10ba, 0x10bb, 0x110b, 0x1120, 0x1121, 0x1122, 0x10f6, 0x112a, 0x112b, 0x112c].map((p) => [p, 14]),
  ...[0x10bc, 0x1057, 0x1058, 0x1059, 0x105a, 0x105c, 0x10d6, 0x10d7, 0x10ae, 0x10bd, 0x1108, 0x10b8, 0x10b9, 0x10a7, 0x1123, 0x1124, 0x1125, 0x1144, 0x1139, 0x1136, 0x1137, 0x1138, 0x10a9, 0x10aa, 0x10ab, 0x1077, 0x10a3, 0x10c5, 0x10a4, 0x10a5].map((p) => [p, 15]),
  ...[0x107d, 0x107e].map((p) => [p, 6]),
]);
export const PIDS = [...COLS.keys()];

export const BLOCKED = new Map([[0x06, "key map reset"], [0x0a, "settings wipe"], [0x0b, "jump to update mode"], [0x10, "macro reset"], [0x05, "key write"], [0x13, "key map write"], [0x0f, "macro write"]]);
export const BLOCKED_SUB = new Map([[0x08, "calibration"], [0x18, "calibration"], [0x19, "calibration"], [0x1f, "calibration"], [0x15, "reset"], [0x98, "firmware"]]);

export function policy(state) {
  return (b) => {
    if (b.length !== REPORT) return "a MadLions settings report is 32 bytes";
    const c = b[0];
    if (BLOCKED.has(c)) return `command ${c} (${BLOCKED.get(c)}) is on this program's block list`;
    if (c === 0x01) return null;
    if (c === 0x12) return b[3] <= 28 && ((b[1] << 8) | b[2]) + b[3] <= state.keys * 2 ? null : "past the end of the key map";
    if (c !== 0x02 && c !== 0x03) return `command ${c} is not one this program sends`;
    if (b[1] !== CH) return "not the Hall effect settings channel";
    if (BLOCKED_SUB.has(b[2])) return `${BLOCKED_SUB.get(b[2])} is on this program's block list`;
    if (!SIZE[b[2]]) return "not a settings table this program knows";
    const off = (b[5] << 8) | b[6], n = b[7], at = c === 2 ? 8 : 9;
    if (!n || off + n > state.keys || at + n * SIZE[b[2]] > REPORT) return "past the end of that settings table";
    if (c === 0x03 && !state.write) return "this keyboard's settings are read-only here";
    if (c === 0x03 && b[8] > 2) return "a way of saving the maker's app never uses";
    return null;
  };
}

export const id = "madlions";
export const name = "MadLions (stock firmware)";
export function match(d) {
  return !!d && d.vendorId === VID && COLS.has(d.productId) && !!d.collections?.some((c) => c.usagePage === 0xff60 && c.usage === 0x61);
}

export function makeIo(device, { timeoutMs = 1000, settleMs = 200, log = [] } = {}) {
  const state = { write: false, keys: ROWS * COLS.get(device.productId) };
  const send = guarded(policy(state), (b) => device.sendReport(0, b), log);
  let waiting = null;
  device.addEventListener?.("inputreport", (e) => { const r = view(e.data); if (waiting?.fits(r)) { const w = waiting; waiting = null; w.resolve(r.length > REPORT ? r.subarray(0, REPORT) : r); } });
  const ask = async (bytes) => {
    const p = new Uint8Array(REPORT); p.set(bytes);
    const head = p[1] === CH ? 3 : p[0] === 0x12 ? 4 : 1;
    // the reply repeats the question: the table, and for bulk reads the place in it
    const fits = (r) => (r[0] === 0xff) || (p.subarray(0, head).every((v, i) => r[i] === v) && (p[1] !== CH || (r[5] === p[5] && r[6] === p[6])));
    for (let tries = 0; tries < 3; tries++) {
      const got = new Promise((resolve) => { waiting = { fits, resolve }; setTimeout(() => { if (waiting?.resolve === resolve) { waiting = null; resolve(null); } }, timeoutMs); });
      await send(p);
      const r = await got;
      if (r?.[0] === 0xff) throw new Refused("This firmware does not know that settings command. Nothing was changed.");
      if (r && r.length < REPORT) throw new Error("The keyboard's settings read was cut short. Nothing was changed.");
      if (r) return r;
    }
    throw new Error("The keyboard did not answer. Close MadLions' own page and try again.");
  };
  return { state, log, settleMs, device, ask };
}

const u16 = (b, i) => (b[i] << 8) | b[i + 1];

export async function detect(io) {
  const v = u16(await io.ask([0x01]), 1), pid = io.device.productId;
  if (v !== PROTOCOL) throw new Refused(`This keyboard speaks settings version ${v}; this program knows version ${PROTOCOL}. Nothing was changed.`);
  io.state.write = true;
  return { driver: id, pid, firmware: `settings version ${v}`, level: "write", why: "", cols: COLS.get(pid), model: { brand: "MadLions", name: io.device.productName || "keyboard" } };
}

async function table(io, sub) {
  const size = SIZE[sub], per = Math.floor((REPORT - 8) / size), out = new Uint8Array(io.state.keys * size);
  for (let off = 0; off < io.state.keys; off += per) {
    const n = Math.min(per, io.state.keys - off);
    const r = await io.ask([0x02, CH, sub, 0, 0, off >> 8, off & 255, n]);
    if (r.length < 8 + n * size) throw new Error("The keyboard's settings read was cut short. Nothing was changed.");
    out.set(r.subarray(8, 8 + n * size), off * size);
  }
  return out;
}
async function writeTable(io, sub, data) {
  const size = SIZE[sub], per = Math.floor((REPORT - 9) / size), total = io.state.keys;
  for (let off = 0; off < total; off += per) {
    const n = Math.min(per, total - off), first = off === 0, last = off + n === total;
    await io.ask([0x03, CH, sub, 0, 0, off >> 8, off & 255, n, first ? 1 : last ? 2 : 0, ...data.subarray(off * size, (off + n) * size)]);
    if (first || last) await sleep(io.settleMs);
  }
}

export async function readSettings(io, info) {
  const map = new Uint8Array(io.state.keys * 2);
  for (let o = 0; o < map.length; o += 28) { const n = Math.min(28, map.length - o), r = await io.ask([0x12, o >> 8, o & 255, n]); if (r.length < 4 + n) throw new Error("The keyboard's settings read was cut short. Nothing was changed."); map.set(r.subarray(4, 4 + n), o); }
  const ap = await table(io, SUB.AP), rt = await table(io, SUB.RT), keys = [];
  for (let s = 0; s < io.state.keys; s++) {
    const code = u16(map, s * 2);
    if (!code) continue;   // no key here
    const usage = code < 0x100 ? code : 0;
    keys.push({ slot: s, usage, label: usageName(usage) || `key ${s}`, actuation: u16(ap, s * 2) / 100, release: null,
      rt: !!rt[s * 5], rtRelease: u16(rt, s * 5 + 1) / 100, rtPress: u16(rt, s * 5 + 3) / 100, bottomDz: null, kind: "plain", partner: null });
  }
  return {
    driver: id, id: `madlions:${info.pid.toString(16)}`, model: info.model, firmware: info.firmware, unitMm: 0.01, level: info.level, why: info.why,
    range: { min: 0.1, max: 3.3, rtMin: 0.05, rtMax: 2.5, dzMax: 0 },
    profile: null, profiles: null, polling: null, pollingChoices: [], deadzone: null, keys,
    can: { actuation: true, release: false, rt: true, bottomDz: false, snap: false, polling: false, profile: false, deadzone: false },
    raw: { ap, rt },
  };
}

export async function writeSettings(io, info, cur, want) {
  const ap = cur.raw.ap.slice(), rt = cur.raw.rt.slice();
  const put = (b, i, mm) => { const v = Math.round(mm * 100); b[i] = v >> 8; b[i + 1] = v & 255; };
  let a = false, r = false;
  for (const c of checkWant(cur, want)) {
    if ("actuation" in c) { put(ap, c.slot * 2, c.actuation); a = true; }
    if ("rt" in c) { rt[c.slot * 5] = +c.rt; r = true; }
    if ("rtRelease" in c) { put(rt, c.slot * 5 + 1, c.rtRelease); r = true; }
    if ("rtPress" in c) { put(rt, c.slot * 5 + 3, c.rtPress); r = true; }
  }
  if (a) await writeTable(io, SUB.AP, ap);
  if (r) await writeTable(io, SUB.RT, rt);
  const got = await readSettings(io, info);
  const bad = mismatches(got, want);
  if (bad.length) throw Object.assign(new Error(`The keyboard did not keep everything (${bad.slice(0, 4).join(", ")}). Press Undo to put back what was there.`), { got });
  return got;
}

export async function undo(io, info, before) { return undoTo({ readSettings, writeSettings }, io, info, before); }

export const driver = { id, name, match, makeIo, detect, readSettings, writeSettings, undo, BLOCKED };
