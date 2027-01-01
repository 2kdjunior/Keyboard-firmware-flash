// AULA MINI 60 HE PRO (Sonix SN34F280, USB 0C45:80A2 / 80B2) on its STOCK
// firmware: read and change per-key actuation and Rapid Trigger, the polling
// rate and the two dead zones, over the maker's own settings channel (the
// "HFD" protocol of AULA's web hub). Nothing is flashed.
//
// Source: cvanelteren/OpenAula (GPL-3.0) docs/PROTOCOL.md, docs/HE_ALGORITHM.md,
// tools/aula.py and webapp/app.js: 32-byte output reports with report ID 0,
// header AA cmd len addr_lo addr_hi 0 last 0 + 24 data bytes, replies 55 cmd ...;
// GET_MAGNETIC_AXIS_RT (23) / SET_MAGNETIC_AXIS_RT (39) = 126 keys x 8 bytes
// {switch type, flags (bit 1 Rapid Trigger), actuation, press RT, release RT}
// in 0.01 mm, round-tripped on a real MINI 60 HE PRO (V1.53) by OpenAula;
// GET_GAME_MODE (17) / SET_GAME_MODE (33) = 64 bytes, polling code at 5
// (1..7 = 125..8000 Hz), top / bottom dead zone at 8 / 9 (0.01 mm).
// The game-mode write is in OpenAula's web app but not yet confirmed by a
// read-back on hardware. Other Sonix boards (MINI 60 HE / MAX, AJAZZ, Epomaker
// HE80, ...) probably use the same channel but are refused until one is checked.
// Beta: built and checked against app/stockcfg/fake_aula.mjs only.

import { Refused, guarded, sleep, view, usageName, checkWant, mismatches, undoTo } from "./common.mjs";

export const VID = 0x0c45;
export const PIDS = [0x80a2, 0x80b2];
export const USAGE_PAGE = 0xff68;
export const REPORT = 32;
const HEADER = 8, PAYLOAD = REPORT - HEADER, OUT = 0xaa, IN = 0x55;
export const CMD = { GET_DEVICE_INFO: 16, GET_GAME_MODE: 17, GET_KEY: 18, GET_RT: 23, GET_DEFAULT_KEYS: 31, SET_GAME_MODE: 33, SET_RT: 39 };
const SIZE = { [CMD.GET_DEVICE_INFO]: 56, [CMD.GET_GAME_MODE]: 64, [CMD.GET_KEY]: 512, [CMD.GET_RT]: 1008, [CMD.GET_DEFAULT_KEYS]: 512, [CMD.SET_GAME_MODE]: 64, [CMD.SET_RT]: 1008 };
const KEYS = 126;
export const POLLING = [null, 125, 250, 500, 1000, 2000, 4000, 8000];   // wire code = index

export const BLOCKED = new Map([
  [15, "factory reset"], [79, "flash download (may write firmware)"], [100, "calibration on"], [101, "calibration off"],
  [102, "simulation test on"], [103, "simulation test off"], [34, "key write"], [38, "Fn key write"], [40, "DKS / SOCD write"],
  [37, "macro write"], [0x55, "update mode entry (Sonix ISP magic)"],
]);
const READS = new Set([CMD.GET_DEVICE_INFO, CMD.GET_GAME_MODE, CMD.GET_KEY, CMD.GET_RT, CMD.GET_DEFAULT_KEYS]);
const WRITES = new Set([CMD.SET_GAME_MODE, CMD.SET_RT]);

export function policy(state) {
  return (b) => {
    if (b.length !== REPORT) return "an AULA settings report is 32 bytes";
    if (b[0] !== OUT) return "not an AULA settings report";
    const cmd = b[1];
    if (BLOCKED.has(cmd)) return `AULA command ${cmd} (${BLOCKED.get(cmd)}) is on this program's block list`;
    if (!READS.has(cmd) && !WRITES.has(cmd)) return `AULA command ${cmd} is not one this program sends`;
    const addr = b[3] | (b[4] << 8), len = b[2];
    if (len > PAYLOAD || addr + len > SIZE[cmd]) return "past the end of that settings block";
    if (cmd !== CMD.GET_DEVICE_INFO && !state.checked) return "the keyboard's model has not been checked yet";
    if (WRITES.has(cmd) && !state.write) return "this keyboard's settings are read-only here";
    return null;
  };
}

export const id = "aula";
export const name = "AULA MINI 60 HE PRO (stock firmware)";
export function match(d) {
  return !!d && d.vendorId === VID && PIDS.includes(d.productId) && !!d.collections?.some((c) => c.usagePage === USAGE_PAGE);
}

export function makeIo(device, { timeoutMs = 600, gapMs = 20, settleMs = 300, log = [] } = {}) {
  const state = { checked: false, write: false };
  const send = guarded(policy(state), (b) => device.sendReport(0, b), log);
  let waiting = null;
  device.addEventListener?.("inputreport", (e) => {
    const r = view(e.data);
    const p = r[0] === 0 && r.length > REPORT ? r.subarray(1) : r;
    if (waiting && p[0] === IN && p[1] === waiting.cmd && p[3] === waiting.lo && p[4] === waiting.hi) { const w = waiting; waiting = null; w.resolve(p.slice()); }
  });
  const one = async (pkt) => {
    for (let tries = 0; tries < 3; tries++) {
      const got = new Promise((resolve) => {
        waiting = { cmd: pkt[1], lo: pkt[3], hi: pkt[4], resolve };
        setTimeout(() => { if (waiting?.resolve === resolve) { waiting = null; resolve(null); } }, timeoutMs);
      });
      await send(pkt);
      const r = await got;
      if (r && r.length < REPORT) throw new Error("The keyboard's settings read was cut short. Nothing was changed.");
      if (r) return r;
    }
    throw new Error(`The keyboard did not answer command ${pkt[1]}.`);
  };
  return {
    state, log, gapMs, settleMs,
    // Chunked request, as the maker's SDK does it: 24 bytes a report, the last flagged
    async request(cmd, size, data = null) {
      const out = [];
      const n = Math.ceil(size / PAYLOAD);
      for (let w = 0; w < n; w++) {
        const addr = w * PAYLOAD, len = Math.min(PAYLOAD, size - addr);
        const p = new Uint8Array(REPORT);
        p.set([OUT, cmd, len, addr & 255, addr >> 8, 0, w === n - 1 ? 1 : 0, 0]);
        if (data) p.set(data.subarray(addr, addr + len), HEADER);
        const r = await one(p);
        if (r.length < HEADER + len) throw new Error("The keyboard's settings read was cut short. Nothing was changed.");
        out.push(...r.subarray(HEADER, HEADER + len));
        if (data) await sleep(gapMs);
      }
      return new Uint8Array(out);
    },
  };
}

export async function detect(io) {
  const e = await io.request(CMD.GET_DEVICE_INFO, 56);
  const vid = e[4] | (e[5] << 8), pid = e[6] | (e[7] << 8);
  if (vid !== VID || !PIDS.includes(pid)) throw new Refused("This keyboard says it is not an AULA MINI 60 HE PRO, so this program won't change its settings. Nothing more was sent.");
  const version = ((e[8] & 0x0f) + ((e[8] & 0xf0) >> 4) * 10 + e[9] * 100) / 100;
  io.state.checked = true; io.state.write = true;
  return { driver: id, pid, version, firmware: "V" + version.toFixed(2), level: "write", why: "", model: { brand: "AULA", name: "MINI 60 HE PRO" },
    note: version.toFixed(2) === "1.53" ? "" : `Firmware V${version.toFixed(2)}: the settings layout was checked on V1.53.` };
}

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const put16 = (b, i, v) => { b[i] = v & 255; b[i + 1] = (v >> 8) & 255; };

export async function readSettings(io, info) {
  const defaults = await io.request(CMD.GET_DEFAULT_KEYS, 512);
  const keymap = await io.request(CMD.GET_KEY, 512);
  const rt = await io.request(CMD.GET_RT, 1008);
  const game = await io.request(CMD.GET_GAME_MODE, 64);
  const keys = [];
  for (let s = 0; s < KEYS; s++) {
    const d = defaults.subarray(s * 4, s * 4 + 4), k = keymap.subarray(s * 4, s * 4 + 4), o = s * 8;
    const entry = k[0] ? k : d;   // page type 0 = the firmware's default for this key
    if (!entry[0] && !rt[o]) continue;   // no key here
    const usage = entry[0] === 2 ? entry[2] : 0;
    const act = u16(rt, o + 2);
    keys.push({
      slot: s, usage, label: usageName(usage) || `key ${s}`,
      actuation: (act || 150) / 100, release: null,   // 0 = the firmware's default, 1.50 mm
      rt: !!(rt[o + 1] & 2), rtPress: u16(rt, o + 4) / 100, rtRelease: u16(rt, o + 6) / 100,
      bottomDz: null, kind: "plain", partner: null,
      keep: act ? undefined : { act0: true },   // so Undo can write the 0 back, not 1.50
    });
  }
  const polling = POLLING[game[5]] ?? null;
  return {
    driver: id, id: `aula:${info.pid.toString(16)}`, model: info.model, firmware: info.firmware, unitMm: 0.01, level: info.level, why: info.note || "",
    range: { min: 0.1, max: 3.0, rtMin: 0.1, rtMax: 2, dzMax: 1 },
    profile: null, profiles: null,
    polling, pollingChoices: polling == null ? [] : POLLING.filter((hz) => hz && hz <= Math.max(1000, (info.maxPolling = Math.max(info.maxPolling || 0, polling)))),
    deadzone: { top: game[8] / 100, bottom: game[9] / 100 },
    keys,
    can: { actuation: true, release: false, rt: true, bottomDz: false, snap: false, polling: polling != null, profile: false, deadzone: true },
    raw: { rt, game },
  };
}

export async function writeSettings(io, info, cur, want) {
  const changes = checkWant(cur, want);
  if (changes.length) {
    const rt = cur.raw.rt.slice();
    for (const c of changes) {
      const o = c.slot * 8;
      if ("actuation" in c) put16(rt, o + 2, c.keep?.act0 && Math.abs(c.actuation - 1.5) < 1e-9 ? 0 : Math.round(c.actuation * 100));
      if ("rtPress" in c) put16(rt, o + 4, Math.round(c.rtPress * 100));
      if ("rtRelease" in c) put16(rt, o + 6, Math.round(c.rtRelease * 100));
      if ("rt" in c) rt[o + 1] = (rt[o + 1] & ~2) | (c.rt ? 2 : 0);
    }
    await io.request(CMD.SET_RT, 1008, rt);
  }
  const game = cur.raw.game.slice();
  if (want.polling !== cur.polling) game[5] = POLLING.indexOf(want.polling);
  if (want.deadzone) { game[8] = Math.round(want.deadzone.top * 100); game[9] = Math.round(want.deadzone.bottom * 100); }
  if (game.some((v, i) => v !== cur.raw.game[i])) await io.request(CMD.SET_GAME_MODE, 64, game);
  await sleep(io.settleMs);
  const got = await readSettings(io, info);
  const bad = mismatches(got, want);
  if (bad.length) throw Object.assign(new Error(`The keyboard did not keep everything (${bad.slice(0, 4).join(", ")}). Press Undo to put back what was there.`), { got });
  return got;
}

export async function undo(io, info, before) { return undoTo({ readSettings, writeSettings }, io, info, before); }

export const driver = { id, name, match, makeIo, detect, readSettings, writeSettings, undo, BLOCKED };
