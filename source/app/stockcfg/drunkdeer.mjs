// DrunkDeer keyboards on their STOCK firmware: per-key actuation and Rapid
// Trigger over the maker's own settings channel. Nothing is flashed.
//
// Source: duneshell/RoadSobriety src/core.js (GPL-3.0-or-later), written from
// the maker's own web app and checked byte for byte against it; run on a real
// G65 (firmware 18) by its author. 63-byte reports with report ID 4 on usage
// page FF00; the reply starts with the same byte:
//   A0 02                      who are you: id bytes 4..6, firmware 7..8,
//                              Turbo 15, Rapid Trigger 16, pairs 18..19
//   B6 kind 0 chunk ...        older models: 3 chunks of 59 keys, one byte a key
//   FD kind chunk ...          newer models: 5 chunks of 30 keys, 1/200 mm
//   FD 07 n                    newer models only: read a table back
//   B5 00 1E 01 ...            Turbo / Rapid Trigger on or off for the board
//   kind: 1 actuation, 4 press distance, 5 release distance
// Older models can't say what they are set to. For those (cur.blind) nothing
// is written before the owner agrees, every key's values are sent, and Undo
// sends what this program sent last, or DrunkDeer's own defaults.
// Command F9 (firmware) is never sent: the updates are encrypted.
// Beta: built and checked against app/stockcfg/fake_drunkdeer.mjs only.

import { Refused, guarded, sleep, view, usageName, checkWant, mismatches, undoTo } from "./common.mjs";
import { DD_MODELS, DD_LAYOUTS } from "./dd_models.mjs";

export const VID = 0x352d;
export const BOOT_PID = 0x1101;
export const USAGE_PAGE = 0xff00;
export const REPORT = 63;
const REPORT_ID = 4, KEYS = 126;
const KIND = { AP: 1, DOWN: 4, UP: 5 };
const READ = { [KIND.AP]: [1, 8], [KIND.DOWN]: [3, 10], [KIND.UP]: [4, 11] };   // ask, reply
export const DEFAULT = { ap: 2, down: 0, up: 0 };
export const BLIND = "This DrunkDeer can't tell what it is set to now. The first save replaces the actuation and Rapid Trigger of every key: the keys you did not pick get DrunkDeer's own 2.00 mm with Rapid Trigger off. Undo goes back to that, not to what was on it before. (Its own way back: hold Fn2, the Menu key, and Esc for 5 seconds.)";

export const BLOCKED = new Map([[0xf9, "firmware update"], [0xaa, "key pairs"], [0xa7, "macros"], [0xa8, "macros"], [0xab, "profile delete"], [0xa2, "profile count"], [0xfb, "profile switch"]]);

export function policy(state) {
  return (b) => {
    if (b.length !== REPORT) return "a DrunkDeer settings report is 63 bytes";
    const c = b[0];
    if (BLOCKED.has(c)) return `DrunkDeer command ${c.toString(16).toUpperCase()} (${BLOCKED.get(c)}) is on this program's block list`;
    if (c === 0xa0) return b[1] === 2 && b.subarray(2).every((x) => !x) ? null : "this would rewrite the key map";
    if (!state.mode) return "the keyboard's model has not been checked yet";
    if (c === 0xfd && b[1] === 7) return state.mode === "new" && [1, 3, 4].includes(b[2]) ? null : "this DrunkDeer can't be read that way";
    if (!state.write) return "nothing is written before you agree";
    if (c === 0xb5) return b[1] === 0 && b[2] === 30 && b[7] <= 1 && b[8] <= 1 ? null : "not a form of that command this program sends";
    if (c === 0xb6) return state.mode !== "new" && Object.values(KIND).includes(b[1]) && b[2] === 0 && b[3] < 3 ? null : "not a settings table of this model";
    if (c === 0xfd) return state.mode === "new" && Object.values(KIND).includes(b[1]) && b[2] < 5 ? null : "not a settings table of this model";
    return `DrunkDeer command ${c.toString(16).toUpperCase()} is not one this program sends`;
  };
}

export const id = "drunkdeer";
export const name = "DrunkDeer (stock firmware)";
export function match(d) {
  return !!d && d.vendorId === VID && d.productId !== BOOT_PID && !!d.collections?.some((c) => c.usagePage === USAGE_PAGE);
}

const memory = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } } };

export function makeIo(device, { timeoutMs = 2000, settleMs = 100, log = [], store = memory } = {}) {
  const state = { mode: null, write: false };
  const send = guarded(policy(state), (b) => device.sendReport(REPORT_ID, b), log);
  const queue = [];
  let wake = null;
  device.addEventListener?.("inputreport", (e) => {
    if (e.reportId !== REPORT_ID) return;
    queue.push(view(e.data).slice()); wake?.();
  });
  const recv = async (test) => {
    const end = Date.now() + timeoutMs;
    for (;;) {
      while (queue.length) { const r = queue.shift(); if (test(r)) return r; }
      const left = end - Date.now();
      if (left <= 0) return null;
      await new Promise((r) => { const t = setTimeout(r, left); wake = () => { clearTimeout(t); r(); }; });
      wake = null;
    }
  };
  const pack = (bytes) => { const p = new Uint8Array(REPORT); p.set(bytes); return p; };
  return {
    state, log, settleMs, store,
    async xfer(bytes) {
      queue.length = 0;
      await send(pack(bytes));
      const r = await recv((x) => x[0] === bytes[0]);
      if (!r) throw new Error("The keyboard did not answer. Close DrunkDeer's own page and try again.");
      if (r.length < REPORT) throw new Error("The keyboard's settings read was cut short. Nothing was changed.");
      return r;
    },
    async table(kind) {
      const [ask, reply] = READ[kind], out = new Array(KEYS).fill(null);
      queue.length = 0;
      await send(pack([0xfd, 7, ask]));
      // a chunk that did not come, or came twice, is an error, never a guess
      for (let n = 0; n < 5; n++) {
        const r = await recv((x) => x[0] === 0xfd && x[1] === reply);
        if (!r || r.length < REPORT || r[2] > 4 || out[r[2] * 30] !== null) throw new Error("The keyboard did not send its settings.");
        for (let i = 0; i < 30 && r[2] * 30 + i < KEYS; i++) out[r[2] * 30 + i] = (r[3 + 2 * i] | (r[4 + 2 * i] << 8)) / 200;
      }
      return out;
    },
  };
}

export async function detect(io) {
  const r = await io.xfer([0xa0, 2]);
  if (r.length < 33 || r[1] !== 2) throw new Refused("The keyboard gave an answer this program doesn't know. Nothing more was sent.");
  const m = DD_MODELS.find(([, ids]) => ids.some((i) => i[0] === r[4] && i[1] === r[5] && i[2] === r[6]));
  if (!m) throw new Refused(`This DrunkDeer model (${r[4]}, ${r[5]}, ${r[6]}) is not on this program's list. Nothing more was sent.`);
  const fw = +`${r[8]}${r[7]}`, step = m[2];
  const mode = step === "new" ? "new" : step !== null && fw >= step ? "hp" : "lo";
  io.state.mode = mode;
  io.state.write = mode === "new";
  return { driver: id, pid: `${r[4]}-${r[5]}-${r[6]}`, fw, mode, flags: [...r], firmware: String(fw), level: "write", why: "", model: { brand: "DrunkDeer", name: m[0] },
    keys: DD_LAYOUTS[m[3]].split(" ").map((t) => t.split(":").map((x) => parseInt(x, 16))) };
}
// The owner agreed to a write on a keyboard that can't be read back
export function agree(io) { io.state.write = true; }

const memKey = (info) => `soulhe-drunkdeer-${info.pid}`;

export async function readSettings(io, info) {
  const isNew = info.mode === "new";
  let ap, down, up, rapid, last = null;
  if (isNew) {
    const who = await io.xfer([0xa0, 2]);
    info.flags = [...who]; rapid = !!who[16];
    ap = await io.table(KIND.AP); down = await io.table(KIND.DOWN); up = await io.table(KIND.UP);
  } else {
    last = io.store.get(memKey(info));
    const fill = (v) => new Array(KEYS).fill(v);
    ap = last?.ap || fill(DEFAULT.ap); down = last?.down || fill(DEFAULT.down); up = last?.up || fill(DEFAULT.up); rapid = !!last?.rapid;
  }
  const max = info.mode === "hp" ? 2 : 3.3, unit = info.mode === "lo" ? 0.1 : isNew ? 0.005 : 0.01;
  return {
    driver: id, id: `drunkdeer:${info.pid}`, model: info.model, firmware: info.firmware, unitMm: unit, level: "write",
    why: isNew ? "" : last ? "These are the values this program sent last: this model can't be read." : "This model can't be read. Shown are DrunkDeer's own defaults, not what is on it now.",
    blind: isNew || last ? null : BLIND, readBack: isNew,
    range: { min: 0.2, max, rtMin: unit === 0.1 ? 0.1 : 0.05, rtMax: info.mode === "hp" ? 2 : 3.1, dzMax: 0 },
    profile: null, profiles: null, polling: null, pollingChoices: [], deadzone: null,
    keys: info.keys.map(([slot, usage]) => ({ slot, usage, label: usageName(usage) || `key ${slot}`, actuation: ap[slot], release: null,
      rt: rapid && (down[slot] > 0 || up[slot] > 0), rtPress: down[slot], rtRelease: up[slot], bottomDz: null, kind: "plain", partner: null })),
    can: { actuation: true, release: false, rt: true, bottomDz: false, snap: false, polling: false, profile: false, deadzone: false },
    raw: { ap, down, up, rapid },
  };
}

async function sendTable(io, info, kind, v) {
  if (info.mode === "new") {
    for (let c = 0; c < 5; c++) {
      const p = [0xfd, kind, c];
      for (let k = c * 30; k < Math.min(KEYS, c * 30 + 30); k++) { const n = Math.round(v[k] * 200); p.push(n & 255, n >> 8); }
      await io.xfer(p);
    }
  } else {
    const scale = info.mode === "hp" ? 100 : 10;
    for (let c = 0; c < 3; c++) await io.xfer([0xb6, kind, 0, c, ...v.slice(c * 59, c * 59 + 59).map((x) => Math.round(x * scale))]);
  }
}

export async function writeSettings(io, info, cur, want) {
  checkWant(cur, want);
  if (cur.blind && !io.state.write) throw new Refused("Nothing was sent: this keyboard can't be read, so say yes first.");
  // The board has one Rapid Trigger switch; a key takes part when it has distances
  const rapid = want.keys.some((k) => k.rt);
  const aim = { ...want, keys: want.keys.map((k) => (rapid && !k.rt ? { ...k, rtPress: 0, rtRelease: 0 } : k)) };
  const ap = cur.raw.ap.slice(), down = cur.raw.down.slice(), up = cur.raw.up.slice();
  for (const k of aim.keys) { ap[k.slot] = k.actuation; down[k.slot] = k.rtPress; up[k.slot] = k.rtRelease; }
  const differs = (a, b) => a.some((x, i) => Math.abs(x - b[i]) > 1e-9);
  const all = !!cur.blind;
  if (all || differs(ap, cur.raw.ap)) await sendTable(io, info, KIND.AP, ap);
  if (all || differs(down, cur.raw.down)) await sendTable(io, info, KIND.DOWN, down);
  if (all || differs(up, cur.raw.up)) await sendTable(io, info, KIND.UP, up);
  if (all || rapid !== cur.raw.rapid) {
    // Turbo, pairs and the tuning preset stay as the keyboard said they are
    const f = info.flags, preset = info.mode === "new" && f[30] ? f[31] : 255;
    await io.xfer([0xb5, 0, 30, 1, 0, 0, 1, +!!f[15], +rapid, 0, +!!f[19] | (+!!f[18] << 1), +(preset !== 255)]);
  }
  if (info.mode !== "new") { io.state.write = true; io.store.set(memKey(info), { ap, down, up, rapid }); }
  await sleep(io.settleMs);
  const got = await readSettings(io, info);
  const bad = mismatches(got, aim);
  if (bad.length) throw Object.assign(new Error(`The keyboard did not keep everything (${bad.slice(0, 4).join(", ")}). Press Undo to put back what was there.`), { got });
  return got;
}

export async function undo(io, info, before) { return undoTo({ readSettings, writeSettings }, io, info, before); }

export const driver = { id, name, match, makeIo, detect, readSettings, writeSettings, undo, agree, BLOCKED };
