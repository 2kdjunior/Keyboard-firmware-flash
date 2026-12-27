// Soul firmware 2.10 commands used by the tools of 2.10 (eventlog.mjs,
// usblink.mjs): the event log (0xB4), the traces of early
// fires (0xB6), the profile
// switch that waits for the keys (0xB0 out[2]) and the USB link numbers
// (0xB3, firmware side by W2). No browser APIs here, so the tests can run it in
// Node. Each takes a protocol.mjs Keyboard (kb.cmd throws when refused).

export const CMD210 = { STATS: 0xb3, EVENTS: 0xb4, SNAPSHOT: 0xb6, SET_PROFILE: 0xb0, MISCLICK: 0xb1 };

// Why a stroke ended (event byte 1, bits 0-3)
export const WHY = {
  CLEAN: 1, MEANT: 2, MISCLICK: 3, DROPPED: 4, BRUSH: 5, REST: 6, HELD_BACK: 7, SHADOWED: 8, MARK: 9,
};
// What it changed (event byte 2, LP_CHG_*)
export const CHG = { STRICTER: 1, LOOSER: 2, FIRM_DEEPER: 4, FIRM_SHALLOWER: 8, REST_UP: 16, REST_DOWN: 32 };
export const EV_SIZE = 12;

export function decodeEvent(e, o = 0) {
  return {
    key: e[o], why: e[o + 1] & 15, lp: !!(e[o + 1] & 0x10), fast: !!(e[o + 1] & 0x20),
    rebound: !!(e[o + 1] & 0x40), marked: !!(e[o + 1] & 0x80), changed: e[o + 2] & 0x3f,
    hasTrace: !!(e[o + 2] & 0x40), peak: e[o + 3], fire: e[o + 4], speed: e[o + 5],
    ttfMs: e[o + 6] / 10, holdMs: e[o + 7] * 4, step: e[o + 8] === 255 ? null : e[o + 8],
    trace: e[o + 9], ms: e[o + 10] | (e[o + 11] << 8),
  };
}

// One packet of events from `cursor` (16 bits; anything older than the log
// gives the oldest kept, with lost = true)
export async function readEvents(kb, cursor) {
  const r = await kb.cmd(CMD210.EVENTS, 0, cursor & 255, (cursor >> 8) & 255);
  const n = r[3], events = [];
  for (let i = 0; i < n; i++) events.push(decodeEvent(r, 5 + i * EV_SIZE));
  return { next: r[1] | (r[2] << 8), events, lost: r[4] === 1, head: r[53] | (r[54] << 8), boardMs: r[55] | (r[56] << 8), size: r[57] | (r[58] << 8) };
}

// Everything new since `cursor` (null = start from now: nothing old), at most
// `max` events. Returns { next, events, lost }.
export async function readNewEvents(kb, cursor, max = 512) {
  if (cursor === null) {
    const r = await readEvents(kb, 0xffff);
    return { next: r.head, events: [], lost: false, boardMs: r.boardMs };
  }
  let cur = cursor, lost = false, boardMs = 0;
  const events = [];
  for (;;) {
    const r = await readEvents(kb, cur);
    lost ||= r.lost;
    events.push(...r.events);
    cur = r.next;
    boardMs = r.boardMs;
    if (r.events.length < 4 || events.length >= max) break;
  }
  return { next: cur, events, lost, boardMs };
}
export async function clearEvents(kb) { await kb.cmd(CMD210.EVENTS, 1); }

// Trace slot `slot` (0-7): null when empty
export async function readTrace(kb, slot) {
  const r = await kb.cmd(CMD210.SNAPSHOT, 0, slot);
  const t = r.subarray(2);
  if (!t[4]) return null;
  return {
    key: t[0], done: !!(t[1] & 1), lp: !!(t[1] & 2), marked: !!(t[1] & 4), id: t[2], pre: t[3],
    samples: [...t.subarray(12, 12 + t[4])], step: t[5] === 255 ? null : t[5],
    nbKey: t[6] === 255 ? null : t[6], nbTravel: t[7], periodUs: t[8] | (t[9] << 8), ms: t[10] | (t[11] << 8),
  };
}
export async function readTraces(kb) {
  const r = await kb.cmd(CMD210.SNAPSHOT, 0, 0);
  const out = [];
  for (let s = 0; s < r[1]; s++) { const t = await readTrace(kb, s); if (t) out.push(t); }
  return out;
}
export async function clearTraces(kb) { await kb.cmd(CMD210.SNAPSHOT, 1); }

// Does this keyboard keep an event log (2.10)?
export async function hasEvents(kb) {
  try { await kb.cmd(CMD210.EVENTS, 0, 255, 255); return true; } catch { return false; }
}

// 0xB0 with the 2.10 answer: { profile (now), pending (it switches once
// every key is up, at most 2 s) }
export async function setProfileWait(kb, p) {
  const r = await kb.cmd(CMD210.SET_PROFILE, p);
  return { profile: r[1], pending: r[2] === 1 };
}

// 0xB3 STATS (firmware side by W2): main loop and USB numbers. r6: [22] the
// polling rate in effect in thousands (0 on older firmware), [23] bit 0 the
// host wait is timed in the USB interrupt (older Soul AT32 timed it a whole
// key scan late: every report looked late). r7: bit 1 of [23] says [24..25]
// (scan to report, most us) and [26..27] (key changes timed) are there
const u16 = (r, o) => r[o] | (r[o + 1] << 8);
const u32 = (r, o) => (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0;
export function decodeStats(r) {
  return {
    loopsPerS: u32(r, 1), scansPerS: u32(r, 5), colsPerPass: u16(r, 9) / 10, hostWaitUs: u16(r, 11),
    hostWaitMaxUs: u16(r, 13), missedPerS: u16(r, 15), scanToReportUs: u16(r, 17), highSpeed: r[19] === 1,
    pollKhz: r[22] || 0, waitInIrq: (r[23] & 1) === 1,
    scanToReportMaxUs: r[23] & 2 ? u16(r, 24) : null,
    // Key changes timed in this second (older firmware doesn't count them: 1
    // = some, 0 = none, every time is 0 then)
    changes: r[23] & 2 ? u16(r, 26) : u16(r, 13) || u16(r, 17) ? 1 : 0,
    // "Always reading" (reading.mjs): us between two readings of
    // a key that moves or is held (0: none was), and such readings a second.
    // null: this keyboard can't
    liveUs: r[23] & 4 ? u16(r, 28) : null, livePerS: r[23] & 4 ? u16(r, 30) : 0,
    // Times the key scan stopped and was started again since power-up
    scanRestarts: u16(r, 20),
    // 3.0: how the keys are read (speedinfo.mjs says it in words). null: older
    // firmware, or a build with one way only. liveStopped: its "always reading"
    // did not match the normal readings and is off until it is plugged in again
    scan: r[23] & 8 ? { now: r[32], best: r[33], why: r[34], checks: r[35], worst4: r[36], settleUs: r[37], adcs: r[38], liveStopped: r[39] === 3 } : null,
  };
}
// Several seconds of STATS as one: scans averaged over all of them, the times
// over the seconds in which a key changed, the worst of each "most"
export function mergeStats(list) {
  const avg = (l, f, w) => { const n = l.reduce((a, s) => a + w(s), 0); return n ? Math.round(l.reduce((a, s) => a + f(s) * w(s), 0) / n) : 0; };
  const most = (l, f) => Math.max(0, ...l.map(f));
  const live = list.filter((s) => s.liveUs), used = list.filter((s) => s.changes > 0), by = (s) => s.changes, last = list.at(-1);
  return {
    ...last,
    scansPerS: avg(list.filter((s) => s.scansPerS), (s) => s.scansPerS, () => 1),
    hostWaitUs: avg(used, (s) => s.hostWaitUs, by), scanToReportUs: avg(used, (s) => s.scanToReportUs, by),
    hostWaitMaxUs: most(used, (s) => s.hostWaitMaxUs), missedPerS: most(used, (s) => s.missedPerS),
    scanToReportMaxUs: last.scanToReportMaxUs === null ? null : most(used, (s) => s.scanToReportMaxUs),
    changes: used.reduce((a, s) => a + s.changes, 0),
    liveUs: last.liveUs === null ? null : avg(live, (s) => s.liveUs, (s) => s.livePerS), livePerS: most(live, (s) => s.livePerS),
  };
}
// The speed the owner asks about, from the keyboard's own counts: key readings
// a second (full scans x keys), one round over every key, what the PC asks
// for, and from a key's reading to the PC taking its report (null: no key
// changed while it was timed, or old Soul AT32 timed the wait wrongly)
export function speedFacts(s, keys) {
  return {
    readings: s.scansPerS * keys, roundMs: s.scansPerS ? 1000 / s.scansPerS : null, hz: pollHz(s),
    toPcMs: s.changes && !s.oldAt32 ? (s.scanToReportUs + s.hostWaitUs) / 1000 : null,
    // Times a second a key under the finger is read (null: none was pressed)
    pressedHz: s.liveUs ? 1e6 / s.liveUs : null,
  };
}
// STATS, and on older Soul AT32 firmware (no r6 flag; it answers INFO 0xD8)
// the link and rate from INFO [40] / [41]: { ...stats, oldAt32 }. oldAt32:
// its wait and missed polls are a key scan late, so they are not judged.
export async function usbStats(kb) {
  const s = decodeStats(await kb.cmd(CMD210.STATS));
  s.oldAt32 = false;
  if (!s.waitInIrq) {
    const r = await kb.cmd(0xd8).catch(() => null);
    if (r && r[40]) {
      s.oldAt32 = true;
      s.highSpeed = r[40] === 2;
      s.pollKhz = r[41] || s.pollKhz;
    }
  }
  return s;
}
// Reports a second the PC asks for: the rate in effect, or what the link
// gives on older firmware (8000 Hz on high speed, 1000 Hz on full speed)
export const pollHz = (s) => (s.pollKhz || (s.highSpeed ? 8 : 1)) * 1000;

// The plain-words verdict on the USB link (null: the firmware cannot tell, or
// no key changed while it was timed)
export function usbVerdict(s) {
  if (s.oldAt32 || !s.changes) return null;
  const frame = 1e6 / pollHz(s);
  if (s.missedPerS >= 2 || s.hostWaitUs > frame * 1.5 || s.hostWaitMaxUs > frame * 4)
    return { ok: false, text: "Something on this USB port is slowing it down: try a port on the back of the PC, not a hub." };
  return { ok: true, text: "Your keyboard is answering every poll." };
}
