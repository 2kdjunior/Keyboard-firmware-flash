// Soul AT32 key finder: learns how an unknown AT32F405 Hall effect keyboard is
// wired by watching it, then by having the user press each key.
//
// It only uses the firmware's finder commands (0xD8..0xDF, fw/src/soul_at32.c),
// and the firmware itself enforces the safety rules: pins are only moved with
// the weak (~40 kOhm) pulls while finding, and only pins that just proved
// nothing else drives them may ever be driven for real.
//
//   1. look:     which pins something drives (sensor outputs, other chips)
//                and which float (pins the keyboard chip drives)
//   2. controls: wiggle each floating pin with the weak pulls and watch the
//                sensors: address pins change them while held, a counter
//                clock moves them on every pulse, a counter reset puts them
//                back to the same place every time
//   3. keys:     press each key; the place whose reading moves is that key
//   4. timing:   the fastest scan that still reads the same as the slow one
//   5. commit:   the firmware checks the block and every pin once more
//
// A board whose wiring is already known skips 1 to 3 (useMap, app/at32maps.mjs).
//
// When this finder cannot work a board out (column lines, shift registers, a
// counter without a reset line, more than 6 select lines, sensors that only
// show once something is switched on), the firmware's universal finder
// (fw/src/soul_finder.c, SCAN ops 5..9) learns the scan on the keyboard
// itself; the same key presses, timing check and commit follow, and the
// wiring goes on the keyboard as a SOULWIRE block (app/at32wire.mjs) next to
// the usual wiring block.
import {
  CMD, FLAG, MODE, SA, REASON, USB_PORT, ADC_PIN, adcChannelOf, addrStates, encodeBlock, encodeScan,
  planSites, site as siteAt, siteAddr, siteCount, siteInput, siteStep, pinName, WIRE_SCAN,
} from "./at32block.mjs";
import { decodeWire, describeWire, hasRows, numSites, valueModeOf, withKeys, PHASE, SF, SW, SW_REASON } from "./at32wire.mjs";
import { keyPos, KEYCODE } from "./at32layouts.mjs";
import { describeMap, mapKeys, mapPlan } from "./at32maps.mjs";
import { LEFT } from "./small.mjs";

// Readings of one input spread this far within 32 samples: no Hall sensor at
// rest does that
const WILD_SPREAD = 300;
// A place that moves this much between scans with no key touched
const JUMPY = 200;

export class FinderError extends Error {}

const u16 = (r, i) => r[i] | (r[i + 1] << 8);

// SCAN op 11's pin modes
export const RAW_MODE = { KEEP: 0, ANALOG: 1, FLOAT: 2, PULL_UP: 3, PULL_DOWN: 4 };

// SCAN op 12's note codes
export const NOTE = { NOISY: 1, HELD_FLOAT: 2, HELD_UP: 3, HELD_DOWN: 4, DRIVE_FAILED: 5, OWN_ADC_FAILED: 6, DRIVE_OK: 7, NEVER_AWAKE: 8 };

// One finder note in plain words
export function noteText({ pin, code, a, b }) {
  const name = pinName(pin);
  const ch = adcChannelOf(pin);
  const input = ch >= 0 ? `ch${ch} (${name})` : name;
  const level = (x) => (x ? "high" : "low");
  switch (code) {
    case NOTE.NOISY: return `${input} dropped as noisy (median ${a}, spread ${b})`;
    case NOTE.HELD_FLOAT: return `${name} not steady floating (median ${a}, spread ${b})`;
    case NOTE.HELD_UP: return `${name} not steady with the pull-up (median ${a}, spread ${b})`;
    case NOTE.HELD_DOWN: return `${name} not steady with the pull-down (median ${a}, spread ${b})`;
    case NOTE.DRIVE_FAILED: return `${name} did not follow when driven ${level(a)}`;
    case NOTE.OWN_ADC_FAILED: return `${name} driven ${level(a)}, but its own input read ${b}`;
    case NOTE.DRIVE_OK: return `${name} accepted for driving (rests at ${a})`;
    case NOTE.NEVER_AWAKE: return `${input} never read between 300 and 3795 (lowest ${a}, highest ${b})`;
    default: return `${name}: note ${code} (${a}, ${b})`;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The most keys a Soul build can really use. The wiring block always has room
// for SA.MAX_KEYS (110) and INFO byte 5 says so, but a build may have fewer
// key slots: libhmk's NUM_KEYS, which SOUL_INFO byte 6 reports (Soul CH32V on
// a 64 KB RAM chip: 88). Keys past it would be saved but do nothing.
//   saMax: INFO byte 5; hmkKeys: SOUL_INFO numKeys (0 or missing = unknown)
export function keyLimitOf(saMax, hmkKeys) {
  let n = saMax >= 1 && saMax <= SA.MAX_KEYS ? saMax : SA.MAX_KEYS;
  if (hmkKeys >= 1 && hmkKeys < n) n = hmkKeys;
  return n;
}

// The words for a build that holds fewer keys than the block (CH32V 64 KB).
export function keyLimitText(limit) {
  if (limit >= SA.MAX_KEYS) return "";
  return `This Soul firmware holds at most ${limit} keys (it is the build for a chip with less memory). Keys past ${limit} would do nothing, so the finder stops taking keys there.`;
}

export class At32Finder {
  // kb: anything with cmd(id, ...bytes) -> 64-byte reply (protocol.mjs Keyboard)
  // forbidden: pins this board must never have touched (a board profile);
  // engine: "auto" (this finder, then the universal one), "old", "wire"
  constructor(kb, { log = () => {}, forbidden = [], engine = "auto", pollMs = 50 } = {}) {
    this.kb = kb;
    this.log = log;
    this.forbidden = forbidden;
    this.engine = engine;
    this.pollMs = pollMs;
    this.wire = null;
  }

  // keyLimitOf() for this keyboard: INFO, then libhmk's SOUL_INFO when the
  // keyboard object has it (protocol.mjs Keyboard). Read once, then kept.
  async keyLimit() {
    if (this.keyLimitCache) return this.keyLimitCache;
    const info = this.infoCache || (await this.info());
    let hmk = 0;
    if (typeof this.kb.soulInfo === "function") {
      try { const s = await this.kb.soulInfo(); if (s && s.magic === "SOUL") hmk = s.numKeys; } catch { /* older keyboard object */ }
    }
    this.keyLimitCache = keyLimitOf(info.maxKeys, hmk);
    if (this.keyLimitCache < SA.MAX_KEYS) this.log(`this build holds ${this.keyLimitCache} keys (INFO says ${info.maxKeys}, libhmk ${hmk})`);
    return this.keyLimitCache;
  }

  async info() {
    const r = await this.kb.cmd(CMD.INFO);
    this.hasRaw = r[27] === 1;
    const usable = [];
    for (let p = 0; p < 80; p++) if (r[9 + (p >> 3)] & (1 << (p & 7))) usable.push(p);
    // PF0..PF7 (Soul AT32 1.7+; older ones leave byte 24 at 0)
    for (let p = 80; p < 88; p++) if (r[24] & (1 << (p - 80))) usable.push(p);
    return {
      version: r[1], state: r[2], usbPort: r[3], crystal: !!r[4], maxKeys: r[5], numKeys: r[6],
      flashKb: u16(r, 7), usable, maxSites: u16(r, 19),
      // which maker's updater this Soul AT32 sits behind (0: the chip's
      // recovery mode, 1 MadLions V2, 2 RongYuan; app/casefree.mjs VENDOR)
      vendor: r[21] || 0,
      // which keyboard, where one build runs on several (Soul N32H: 1 the
      // MCHOSE Ace 68 Turbo 8K; app/at32maps.mjs)
      board: r[21] === 0x20 ? r[30] || 0 : 0,
      // the universal finder (0: this firmware has none) and whether the
      // keyboard scans from a SOULWIRE block
      universal: r[22] || 0, wireScan: !!r[23],
      // SCAN op 10, drive and sample (newer Soul AT32 only; the finder report's
      // drive survey)
      driveSample: r[26] === 1,
      // SCAN ops 11 (raw ADC readings) and 12 (the universal finder's notes)
      rawAdc: r[27] === 1,
      // the light command (app/at32light.mjs): the keyboard's lights can be
      // found and saved. lightOps: 1 the first light command, 2 also the
      // power switch probe and the bit-bang sender (LIGHT_OPS)
      light: r[28] >= 1 && r[28] < 16, lightOps: r[28] < 16 ? r[28] : 0,
      // the polling rate (app/polling.mjs): USB link 1 full speed, 2 high
      // speed (0: older Soul AT32, no rate choice); the rate in effect; key
      // reads a second over the last second
      usbSpeed: r[40] || 0, pollHz: (r[41] || 0) * 1000, keyReads: u16(r, 42),
    };
  }

  async probe(pins) {
    const res = new Map();
    for (let i = 0; i < pins.length; i += 40) {
      const part = pins.slice(i, i + 40);
      const r = await this.kb.cmd(CMD.PROBE, part.length, part);
      part.forEach((p, j) => res.set(p, r[2 + j]));
    }
    return res;
  }

  async setModes(pairs) {
    for (let i = 0; i < pairs.length; i += 30) {
      const part = pairs.slice(i, i + 30);
      await this.kb.cmd(CMD.SET, part.length, part.flat());
    }
  }

  // Average and spread of some ADC channels
  async adc(channels, samples = 16) {
    const out = new Map();
    for (let i = 0; i < channels.length; i += 15) {
      const part = channels.slice(i, i + 15);
      const r = await this.kb.cmd(CMD.ADC, part.length, samples, part);
      part.forEach((c, j) => out.set(c, { avg: u16(r, 1 + j * 4), spread: u16(r, 3 + j * 4) }));
    }
    return out;
  }

  async pulse(pin, count = 1) {
    await this.kb.cmd(CMD.PULSE, pin, MODE.PULL_DOWN, MODE.PULL_UP, 20, count, 20);
  }

  async pulseInverted(pin, count = 1) {
    await this.kb.cmd(CMD.PULSE, pin, MODE.PULL_UP, MODE.PULL_DOWN, 20, count, 20);
  }

  // SCAN op 10, only with the owner's leave: drive up to 4 pins push-pull at
  // once (levels: bit i = pins[i] high) after the keyboard checks each one
  // follows, read the channels while they are driven, let go. repeat > 1:
  // driven and let go that many times (a counter's clock), read on the last.
  // -> {status: 0 ok, 1 refused, 2 a pin did not follow, 3 a pin's own ADC
  // input moves by itself (busy; followed = its index), followed: pins that
  // followed (bitmask), values: Map channel -> average}
  async driveSample(pins, levels, chans = [], { settle = 30, samples = 4, repeat = 1 } = {}) {
    const four = [0, 1, 2, 3].map((i) => pins[i] ?? 0);
    const r = await this.kb.cmd(CMD.SCAN, 10, 1, settle, samples, pins.length, four, levels, repeat, chans.length, chans);
    const values = new Map();
    if (r[1] === 0) chans.forEach((c, j) => values.set(c, u16(r, 3 + j * 2)));
    const res = { status: r[1], followed: r[2], values };
    // Newer Soul AT32 (INFO rawAdc) says why a pin was busy: the lowest and
    // highest of 8 readings of its own input while it was checked
    if (r[1] === 3 && (this.hasRaw ?? (await this.info()).rawAdc)) {
      res.lo = u16(r, 3);
      res.hi = u16(r, 5);
      res.raw = [...Array(8).keys()].map((i) => u16(r, 7 + i * 2));
    }
    return res;
  }

  // SCAN op 11: n raw readings of one ADC channel back to back, the pin first
  // put in a mode (RAW_MODE) and left settle us. -> {status: 0 ok, 1
  // refused, values: [n]}
  async rawAdc(ch, mode = RAW_MODE.KEEP, n = 16, settle = 0) {
    n = Math.max(1, Math.min(28, n));
    const r = await this.kb.cmd(CMD.SCAN, 11, ch, mode, n, Math.max(0, Math.min(200, settle)));
    const got = r[1] ? 0 : Math.min(r[2], 28);
    return { status: r[1], values: [...Array(got).keys()].map((i) => u16(r, 3 + i * 2)) };
  }

  // SCAN op 12: what the last universal finder run noted about each pin it
  // dropped, refused or accepted -> [{pin, code, a, b}] (NOTE)
  async finderNotes() {
    const r = await this.kb.cmd(CMD.SCAN, 12);
    // 6 bytes a note from out[2]: at most 10 fit in a reply
    const n = Math.min(r[1], 12, Math.floor((r.length - 2) / 6));
    const out = [];
    for (let i = 0; i < n; i++) {
      const o = 2 + i * 6;
      out.push({ pin: r[o], code: r[o + 1], a: u16(r, o + 2), b: u16(r, o + 4) });
    }
    return out;
  }

  // The notes in the finder's log, in plain words (newer Soul AT32 only)
  async logNotes() {
    if (!(this.hasRaw ?? (await this.info()).rawAdc)) return [];
    let notes;
    try {
      notes = await this.finderNotes();
    } catch (e) {
      this.log(`finder note: could not read the notes (${e?.message || e})`);
      return [];
    }
    for (const n of notes) this.log(`finder note: ${noteText(n)}`);
    return notes;
  }

  async sendPlan(scan) {
    const b = encodeScan(scan);
    for (let off = 0; off < b.length; off += 40) await this.kb.cmd(CMD.PLAN, off, Math.min(40, b.length - off), b.slice(off, off + 40));
    const r = await this.kb.cmd(CMD.SCAN, 0);
    if (r[1]) throw new FinderError(`The keyboard refused the scan plan: ${REASON[r[1]] || r[1]}`);
    return u16(r, 2);
  }

  async baseline(samples = 8) {
    const r = await this.kb.cmd(CMD.SCAN, 1, samples);
    if (r[1]) throw new FinderError(REASON[r[1]] || "scan failed");
  }

  // The biggest changes against the baseline: [{site, value, base, delta}]
  async top(samples = 2, wanted = 6) {
    const r = await this.kb.cmd(CMD.SCAN, 2, samples, wanted);
    const out = [];
    for (let i = 0; i < r[2]; i++) {
      const value = u16(r, 5 + i * 6), base = u16(r, 7 + i * 6);
      out.push({ site: u16(r, 3 + i * 6), value, base, delta: value - base });
    }
    return out;
  }

  // Every value of the last scan (which 0) or the baseline (which 1)
  async values(which = 0) {
    let total = 1;
    const vals = [];
    for (let first = 0; first < total; first += 30) {
      const r = await this.kb.cmd(CMD.SCAN, 3, first & 255, first >> 8, which);
      total = u16(r, 2);
      for (let i = 0; i < Math.min(30, total - first); i++) vals.push(u16(r, 4 + i * 2));
    }
    return vals;
  }

  async scanValues(samples = 4) {
    const r = await this.kb.cmd(CMD.SCAN, 4, samples);
    if (r[1]) throw new FinderError(REASON[r[1]] || "scan failed");
    return this.values(0);
  }

  //--------------------------------------------------------------------
  // 1 + 2: look at the pins, find the sensors and the pins that step them
  //--------------------------------------------------------------------
  // drive: let the universal finder drive pins push-pull that pass its drive
  // check (select pins held low by resistors). With drive the quick finder,
  // which already refused this board, is skipped.
  async discover(progress = () => {}, { engine = this.engine, drive = false } = {}) {
    this.wire = null;
    const left = typeof this.kb.soulInfo === "function" ? (await this.kb.soulInfo().catch(() => null))?.leftOut || 0 : 0;
    // The everyday Soul AT32 has no finder at all (small.mjs soulPart): the page puts the setup file on first
    if (left & LEFT.FINDER) throw new FinderError("The Soul on this keyboard has no key finder in it. Nothing was changed.");
    // The small Soul images only have the finder that runs on the keyboard
    if (left & LEFT.OLD_FINDER) return this.discoverWire(progress, { drive });
    if (engine === "wire" || (drive && engine !== "old")) return this.discoverWire(progress, { drive });
    try {
      return await this.discoverSimple(progress);
    } catch (e) {
      if (!(e instanceof FinderError) || engine === "old" || e.message === "stopped") throw e;
      const info = this.infoCache || (await this.info());
      if (info.state === 1) throw e;
      if (!info.universal)
        throw new FinderError(`${e.message} Update Soul AT32: newer versions have a second finder that learns more kinds of boards.`);
      this.log(`first finder: ${e.message} -> universal finder`);
      this.firstRefusal = e.message;
      return this.discoverWire(progress);
    }
  }

  async discoverSimple(progress = () => {}) {
    const info = await this.info();
    this.infoCache = info;
    if (info.state === 1) throw new FinderError("This keyboard is already set up. Forget its wiring first.");
    progress("Looking at every pin", 0.05);
    // Pins a board profile keeps off limits are never probed
    const usable = info.usable.filter((p) => !this.forbidden.includes(p));
    // Twice: a pin only counts as floating if it followed both pulls both times
    const p1 = await this.probe(usable), p2 = await this.probe(usable);
    const follows = usable.filter((p) => p1.get(p) & p2.get(p) & 4);
    const driven = usable.filter((p) => !follows.includes(p));
    // Sensors: ADC pins something else drives (a sensor or a multiplexer output)
    const sensorCh = driven.map(adcChannelOf).filter((c) => c >= 0);
    if (!sensorCh.length) throw new FinderError("No sensor inputs found: every ADC pin floats. This board is not wired like a Hall effect keyboard this finder knows.");
    // Candidate control pins: floating pins (never an ADC pin we read)
    const controls = follows.filter((p) => !sensorCh.includes(adcChannelOf(p)));
    this.log(`sensors ${sensorCh.join(",")} controls ${controls.map(pinName).join(" ")}`);

    let best = null;
    for (const idleHigh of [false, true]) {
      const found = await this.classify(controls, sensorCh, idleHigh, progress);
      const score = found.level.length * 2 + (found.clock !== undefined ? 3 : 0) + (found.reset !== undefined ? 3 : 0);
      this.log(`idle ${idleHigh ? "high" : "low"}: level ${found.level.map(pinName)} clock ${pinName(found.clock ?? 255)} reset ${pinName(found.reset ?? 255)}`);
      if (!best || score > best.score) best = { ...found, idleHigh, score };
      if (score >= 2 && !idleHigh) break;
    }
    if (best.clock !== undefined && best.reset === undefined)
      throw new FinderError("This board steps its sensors with a counter the finder cannot reset. It is not supported yet.");
    if (best.level.length > SA.MAX_BINARY_ADDR)
      throw new FinderError(`This board has ${best.level.length} select lines (one per column). That wiring is not supported yet.`);

    // Every pin that is not part of the scan goes back to floating, as it
    // will be when the keyboard runs
    const plan = {
      numSteps: 1, flags: FLAG.WEAK | (best.idleHigh ? FLAG.RESET_LOW : 0), settleUs: 30, stepUs: 30, holdLevel: 0,
      addr: best.level, hold: [], clock: best.clock ?? SA.NONE, reset: best.reset ?? SA.NONE,
      data: SA.NONE, latch: SA.NONE, inputs: sensorCh.slice(0, SA.MAX_INPUTS),
    };
    if (best.clock !== undefined) plan.numSteps = Math.max(1, Math.min(SA.MAX_STEPS, Math.floor(info.maxSites / (addrStates(plan) * plan.inputs.length))));
    while (siteCount(plan) > info.maxSites && plan.inputs.length > 1) plan.inputs.pop();
    const used = new Set([...plan.addr, plan.clock, plan.reset]);
    await this.setModes(controls.filter((p) => !used.has(p)).map((p) => [p, MODE.FLOAT]));

    progress("Checking the scan", 0.9);
    await this.sendPlan(plan);
    const scans = [];
    for (let i = 0; i < 5; i++) scans.push(await this.scanValues(4));
    const vals = scans[0];
    const sites = planSites(plan);
    const range = sites.map((_, j) => Math.max(...scans.map((v) => v[j])) - Math.min(...scans.map((v) => v[j])));
    // Drop inputs that only ever read the rails (not a sensor after all), and
    // inputs that jump about at most of their places with no key touched:
    // those would look like key presses
    const live = plan.inputs.filter((c, i) => {
      const at = sites.map((s, j) => (s % 16 === i ? j : -1)).filter((j) => j >= 0);
      const mid = at.map((j) => range[j]).sort((a, b) => a - b)[at.length >> 1];
      if (mid > JUMPY) { this.log(`input ch${c} dropped: jumps by ${mid} with no key pressed`); return false; }
      return at.some((j) => vals[j] > 120 && vals[j] < 3975);
    });
    if (!live.length) throw new FinderError("The sensors never read a sensible value. The finder could not work out this board.");
    // Fewer places than any keyboard has keys: part of the wiring is out of
    // this finder's reach (select lines on pins it never moves, say)
    const places = live.length * addrStates(plan) * (plan.clock === SA.NONE ? 1 : plan.numSteps);
    if (places < 16) throw new FinderError(`It found only ${places} places for keys, fewer than any keyboard has.`);
    if (live.length !== plan.inputs.length) {
      plan.inputs = live;
      await this.sendPlan(plan);
    }
    await this.baseline(8);
    this.plan = plan;
    this.sites = planSites(plan);
    this.reference = await this.values(1);
    progress("Ready for key presses", 1);
    const parts = [`${plan.inputs.length} sensor input${plan.inputs.length === 1 ? "" : "s"}`];
    if (plan.addr.length) parts.push(`${plan.addr.length} select pins`);
    if (plan.clock !== SA.NONE) parts.push("a column counter");
    return { plan, sensors: plan.inputs, controls: controls.length, info, text: parts.join(", ") };
  }

  //--------------------------------------------------------------------
  // 1 + 2, ready-made: a board whose wiring is already known
  // (app/at32maps.mjs). Looks before it believes it: the select pins must be
  // free, and every key's sensor must rest where a sensor can. Nothing is
  // driven or written here. -> the keys, each with its place
  //--------------------------------------------------------------------
  async useMap(map) {
    this.wire = null;
    const info = await this.info();
    this.infoCache = info;
    if (info.state === 1) throw new FinderError("This keyboard is already set up. Forget its wiring first.");
    const no = (why) => new FinderError(`This doesn't read like a ${map.name} (${why}). Nothing was written. Use the key finder below instead.`);
    const plan = mapPlan(map);
    const p1 = await this.probe(plan.addr), p2 = await this.probe(plan.addr);
    const held = plan.addr.filter((p) => !(p1.get(p) & p2.get(p) & 4));
    if (held.length) throw no(`select pin ${held.map(pinName).join(", ")} is held by something else`);
    // Pins an earlier finder run left pulled go back to floating
    const mine = new Set([...plan.addr, ...plan.inputs.map((c) => ADC_PIN[c])]);
    await this.setModes(info.usable.filter((p) => !mine.has(p)).map((p) => [p, MODE.FLOAT]));
    await this.sendPlan(plan);
    await this.baseline(8);
    this.plan = plan;
    this.sites = planSites(plan);
    this.reference = await this.values(1);
    const again = await this.scanValues(4);
    const keys = mapKeys(map);
    const bad = keys.filter((k) => {
      const i = this.sites.indexOf(k.site), v = this.reference[i];
      return v < map.min || v > map.max || Math.abs(again[i] - v) > JUMPY;
    });
    this.log(`ready map ${map.id}: ${describeMap(map)}; ${keys.length - bad.length} of ${keys.length} keys rest in range`);
    if (bad.length) throw no(`${bad.length} of its ${keys.length} keys read out of range: ${bad.slice(0, 8).map((k) => k.label).join(" ")}`);
    return keys;
  }

  //--------------------------------------------------------------------
  // 1 + 2, universal: the firmware learns the scan on the keyboard
  //--------------------------------------------------------------------
  async discoverWire(progress = () => {}, { drive = false } = {}) {
    const info = await this.info();
    this.infoCache = info;
    if (info.state === 1) throw new FinderError("This keyboard is already set up. Forget its wiring first.");
    if (!info.universal) throw new FinderError("This Soul AT32 has no universal finder yet. Update Soul AT32, then run the key finder again.");
    const mask = new Array(14).fill(0);
    for (const p of this.forbidden) if (p >= 0 && p < 112) mask[p >> 3] |= 1 << (p & 7);
    // in[2] bit0: pins that pass the drive check may be driven push-pull
    this.log(`universal finder: ${drive ? "driving checked pins allowed" : "weak pulls only"}`);
    let go;
    try {
      go = await this.kb.cmd(CMD.SCAN, 5, drive ? 1 : 0, mask);
    } catch (e) {
      // Soul AT32 before the drive check refuses any flag
      if (drive) throw new FinderError("This Soul AT32 cannot drive the select pins yet. Update Soul AT32, then run the key finder again. Nothing was written.");
      throw e;
    }
    if (go[1]) throw new FinderError(`The keyboard did not start the finder: ${REASON[go[1]] || go[1]}.`);
    // Hands off while it runs (a few seconds); it answers how far it is
    const span = [0, [0.05, 0.1], [0.15, 0.35], [0.5, 0.35], [0.85, 0.1], null, [0.95, 0]];
    let st, frac = 0.05;
    for (;;) {
      st = await this.kb.cmd(CMD.SCAN, 6);
      if (st[1] >= 3) break;
      const [phase, pin, done, of] = [st[2], st[3], st[4], st[5]];
      if (span[phase]) frac = span[phase][0] + (span[phase][1] * done) / Math.max(1, of);
      const which = pin !== SW.NONE && phase >= 2 && phase <= 4 ? ` (pin ${pinName(pin)})` : "";
      progress((PHASE[phase] || "Watching the board") + which, frac, true);
      await sleep(this.pollMs);
    }
    const why = new TextDecoder().decode(st.slice(15, 63)).replace(/\0.*$/s, "");
    // Why it dropped inputs or refused pins (newer Soul AT32), success or not
    await this.logNotes();
    if (st[1] !== 3) {
      const first = this.firstRefusal ? ` (${this.firstRefusal})` : "";
      const err = new FinderError(`Neither finder could work out how this board's keys are wired${first}. ${why || "No sensor ever gave a reading."}. Nothing was written.`);
      err.wireFailed = true;
      err.drive = drive;
      throw err;
    }
    // What it learnt (stages, holds, inputs; no keys yet)
    const parts = [];
    let size = SW.SIZE;
    for (let off = 0; off < size; ) {
      const r = await this.kb.cmd(CMD.SCAN, 7, off & 255, off >> 8);
      size = u16(r, 1);
      if (!r[3]) break;
      parts.push(...r.slice(4, 4 + r[3]));
      off += r[3];
    }
    this.wireRaw = new Uint8Array(parts);
    const w = decodeWire(this.wireRaw);
    if (!w) throw new FinderError("The keyboard sent back a damaged result. Nothing was written.");
    this.wire = w;
    this.plan = null;
    const sites = numSites(w), driven = st[63] || 0;
    this.log(`universal finder: ${describeWire(w, pinName)}; ${st[14]} floating pins; ${sites} places; ${driven} drive-checked pins used`);
    progress("Checking the scan", 0.97);
    const n = await this.useWire(true);
    this.sites = [...Array(n).keys()];
    await this.baseline(8);
    this.reference = await this.values(1);
    progress("Ready for key presses", 1);
    return { wire: w, sensors: w.src.ch, controls: st[14], info, text: describeWire(w, pinName), engine: "wire", sites, driven, drive };
  }

  // Scan the working SOULWIRE block with the plan commands: weak pulls, or
  // push-pull (the firmware proves every pin first)
  async useWire(weak) {
    const r = await this.kb.cmd(CMD.SCAN, 9, weak ? 1 : 0);
    if (r[1]) {
      const detail = r[4] ? ` (${SW_REASON[r[4]] || r[4]})` : "";
      throw new FinderError(`The keyboard refused the learnt wiring: ${REASON[r[1]] || r[1]}${detail}. Nothing was written.`);
    }
    return u16(r, 2);
  }

  async stageWire(bytes) {
    for (let off = 0; off < bytes.length; off += 56)
      await this.kb.cmd(CMD.SCAN, 8, off & 255, off >> 8, Math.min(56, bytes.length - off), bytes.slice(off, off + 56));
  }

  // Wiggle each candidate pin with the weak pulls and see what the sensors do
  async classify(controls, sensorCh, idleHigh, progress) {
    const idle = idleHigh ? MODE.PULL_UP : MODE.PULL_DOWN;
    const act = idleHigh ? MODE.PULL_DOWN : MODE.PULL_UP;
    await this.setModes(controls.map((p) => [p, idle]));
    // Sensors at rest differ from each other by a few tens of counts; an
    // average of 32 readings shows that. Each input's own noise is measured
    // with nothing changed, so a jumpy one (an ADC pin that is no sensor)
    // does not hide what the quiet ones show; one that jumps by hundreds is
    // not watched at all (MAD Light 60 HE: PC4 jumps by 1100 while its
    // sensors sit still within 5).
    const snap = async () => this.adc(sensorCh, 32);
    const rest = [];
    for (let i = 0; i < 4; i++) rest.push(await snap());
    const wild = sensorCh.filter((c) => rest.filter((r) => r.get(c).spread > WILD_SPREAD).length >= 2);
    const watch = wild.length < sensorCh.length ? sensorCh.filter((c) => !wild.includes(c)) : sensorCh;
    const thr = new Map(watch.map((c) => {
      const v = rest.map((r) => r.get(c).avg);
      return [c, Math.max(8, 3 * (Math.max(...v) - Math.min(...v)))];
    }));
    this.log(`noise thresholds ${watch.map((c) => `ch${c} ${thr.get(c)}`).join(", ")}${wild.length ? `; not watched (jumpy): ${wild.map((c) => `ch${c}`).join(" ")}` : ""}`);
    const differ = (a, b) => watch.some((c) => Math.abs(a.get(c).avg - b.get(c).avg) > thr.get(c));
    const pulse = (p, n = 1) => (idleHigh ? this.pulseInverted(p, n) : this.pulse(p, n));
    // A select pin moves an input the same way every time it is held, and
    // back when let go. Asking for one such input is enough: others may
    // drift meanwhile (a multiplexer place with no sensor on it). A counter
    // never passes: its readings do not come back.
    const isLevel = (idles, acts) => watch.some((c) => {
      const lo = idles.map((s) => s.get(c).avg);
      const moves = acts.map((s, i) => s.get(c).avg - (lo[i] + lo[i + 1]) / 2);
      const least = Math.min(...moves.map(Math.abs));
      return least > thr.get(c) && moves.every((m) => Math.sign(m) === Math.sign(moves[0])) &&
        Math.max(...lo) - Math.min(...lo) < least / 2;
    });

    const level = [], persistent = [], clocks = [], quiet = [];
    for (let i = 0; i < controls.length; i++) {
      const p = controls[i];
      progress(`Testing pin ${pinName(p)}`, 0.1 + (0.6 * i) / controls.length);
      const idles = [await snap()], acts = [];
      const hold = async () => {
        await this.setModes([[p, act]]);
        acts.push(await snap());
        await this.setModes([[p, idle]]);
        idles.push(await snap());
      };
      await hold();
      const stayed = differ(idles[0], idles[1]);
      if (!stayed && !differ(idles[0], acts[0])) { quiet.push(p); continue; }
      await hold();
      await hold();
      if (isLevel(idles, acts)) { level.push(p); continue; }
      if (!stayed) { quiet.push(p); continue; }
      // A clock moves things on every pulse (twice, so one jump of a noisy
      // input does not make a clock)
      const s2 = idles[idles.length - 1];
      await pulse(p);
      const s4 = await snap();
      await pulse(p);
      const s6 = await snap();
      if (differ(s2, s4) && differ(s4, s6)) clocks.push(p); else persistent.push(p);
    }
    const found = { level, clock: undefined, reset: undefined };
    if (clocks.length) {
      found.clock = clocks[0];
      // A reset puts the readings back to the same place every time, from
      // wherever the clock left them
      for (const r of [...persistent, ...quiet, ...clocks.slice(1)]) {
        progress(`Looking for the counter reset (${pinName(r)})`, 0.75);
        await pulse(found.clock, 3);
        const a = await snap();
        await pulse(r);
        const b = await snap();
        await pulse(found.clock, 2);
        await pulse(r);
        const d = await snap();
        await pulse(found.clock, 1);
        const e = await snap();
        if (differ(a, b) && !differ(b, d) && differ(d, e)) { found.reset = r; break; }
      }
    }
    return found;
  }

  // A multiplexer place with no sensor on it keeps the reading of the place
  // before it, so a pressed key can show twice on one input: at its own
  // address and at the next one (the last address is followed by the first).
  // The real one is the one with nothing before it.
  firstOfEcho(near) {
    const p = this.plan;
    if (!p || this.wire || p.clock !== SA.NONE || near.length < 2) return null;
    const states = addrStates(p), input = siteInput(near[0].site);
    if (near.length >= states || near.some((t) => siteInput(t.site) !== input)) return null;
    const at = new Set(near.map((t) => siteAddr(t.site)));
    return near.find((t) => !at.has((siteAddr(t.site) + states - 1) % states)) || null;
  }

  // Can one key show at both places (the echo above, or a counter that wraps
  // round)? Then they are on one input and read the same with no key pressed.
  oneKey(a, b) {
    const n = this.wire ? this.wire.src.ninputs : 16, rest = (s) => this.reference[this.sites.indexOf(s)];
    return a % n === b % n && Math.abs(rest(a) - rest(b)) <= 12;
  }

  //--------------------------------------------------------------------
  // The keys found so far, kept while a run is not finished (at32ui.mjs)
  //--------------------------------------------------------------------
  // The wiring this run learnt, and one place in it, in words that still hold
  // when the next run lists its inputs differently. "": a counter with no reset
  // starts at another step every time, so the places mean nothing later
  wiring() {
    if (this.wire?.stages.some((s) => s.flags & SF.SYNC)) return "";
    if (this.wire) return `wire ${[...this.wireRaw].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    const p = this.plan;
    return `plan ${[p.addr, p.clock, p.reset, p.flags].join(" ")}`;
  }
  placeOf(site) { return this.wire ? [site] : [siteStep(site), siteAddr(site), this.plan.inputs[siteInput(site)]]; }
  // null: this run doesn't read that place
  siteOf(place) {
    if (this.wire) return this.sites.includes(place[0]) ? place[0] : null;
    const input = this.plan.inputs.indexOf(place[2]), s = input < 0 ? -1 : siteAt(place[0], place[1], input);
    return this.sites.includes(s) ? s : null;
  }

  //--------------------------------------------------------------------
  // 3: one key press
  //--------------------------------------------------------------------
  // Resolves when a key has gone down and come back up:
  // { site, delta } (delta signed: negative = pressed reads lower)
  // two: the other place that went down with it, as far: two keys at once
  // only: a Set of sites that count (a known board's keys)
  async waitForKey({ minDelta = 250, signal, poll = 40, only = null } = {}) {
    let cand = null, down = 0, peak = 0, others = new Map();
    for (;;) {
      if (signal?.aborted) throw new FinderError("stopped");
      const top = await this.top(2, 6);
      if (!cand) {
        const big = top.filter((t) => Math.abs(t.delta) >= minDelta && (!only || only.has(t.site)));
        if (big.length) {
          const max = Math.max(...big.map((t) => Math.abs(t.delta)));
          // The same key can show at several counter steps (the counter
          // wraps round): take the first
          const near = big.filter((t) => Math.abs(t.delta) >= 0.85 * max).sort((x, y) => x.site - y.site);
          cand = this.firstOfEcho(near) || near[0];
          down = 1;
          peak = cand.delta;
          others = new Map();
        }
      } else {
        const now = top.find((t) => t.site === cand.site);
        const d = now ? now.delta : 0;
        // Down together with it (one that comes later is the next key, pressed early)
        for (const t of top) if (t.site !== cand.site && (others.has(t.site) || (down < 2 && Math.abs(t.delta) >= minDelta))) others.set(t.site, Math.max(others.get(t.site) || 0, Math.abs(t.delta)));
        if (Math.abs(d) >= minDelta / 3) {
          down++;
          if (Math.abs(d) > Math.abs(peak)) peak = d;
        } else {
          const two = [...others.keys()].find((s) => others.get(s) >= 0.6 * Math.abs(peak) && !this.oneKey(cand.site, s));
          if (down >= 2 && two === undefined) return { site: cand.site, delta: peak };
          // (both up first, or the one still down is taken for the next answer)
          if (down >= 2 && !top.some((t) => t.site === two && Math.abs(t.delta) >= minDelta / 3)) return { site: cand.site, delta: peak, two };
          if (down < 2) cand = null;
        }
      }
      await sleep(poll);
    }
  }

  //--------------------------------------------------------------------
  // 4: the fastest timing that reads like the slow one
  //--------------------------------------------------------------------
  async tuneTiming(sitesUsed, travel, keys) {
    if (this.wire) return this.tuneTimingWire(keys || sitesUsed.map((site) => ({ site, delta: travel })), travel);
    const plan = { ...this.plan, flags: this.plan.flags & ~FLAG.WEAK };
    // The pins prove themselves again before they may be driven
    const pins = [...plan.addr, plan.clock, plan.reset].filter((p) => p !== SA.NONE);
    const pr = await this.probe(pins);
    const bad = pins.filter((p) => !(pr.get(p) & 4));
    if (bad.length) throw new FinderError(`Pin ${bad.map(pinName).join(", ")} failed the safety check. Nothing was written.`);
    const idx = sitesUsed.map((s) => this.sites.indexOf(s));
    const allow = Math.max(40, Math.round(travel * 0.08));
    // Clean Read (2.18): never under 20 us (the firmware waits at least that
    // long while playing anyway; shorter let one key's reading leak into the next)
    for (const us of [20, 40, 80]) {
      plan.settleUs = us;
      plan.stepUs = us;
      await this.sendPlan(plan);
      const v = await this.scanValues(4);
      const worst = Math.max(0, ...idx.map((i) => Math.abs(v[i] - this.reference[i])));
      this.log(`timing ${us} us: worst ${worst}`);
      if (worst <= allow) return { settleUs: us, stepUs: us };
    }
    throw new FinderError("With normal pin driving the sensors read differently than while finding. Nothing was written.");
  }

  // Universal: the same check with the keys in the block (a counter without
  // reset lines itself up from their rest readings when it drives for real)
  wireKeys(keys) {
    return keys.map((k) => ({ site: k.site, delta: k.delta, rest: this.reference[k.site] }));
  }

  async tuneTimingWire(keys, travel) {
    const list = this.wireKeys(keys);
    const { valueMode, center } = valueModeOf(list);
    const allow = Math.max(40, Math.round(travel * 0.08));
    // Drive-checked select pins: never faster than the finder's own 30 us
    // (rest readings side by side are too alike to show a one-step lag).
    // Row power switches count 10 us steps: 50 us .. 1.6 ms a row
    const rows = hasRows(this.wire);
    const steps = (this.wire?.src?.flags & 1) ? [30, 40, 80] : [5, 10, 20, 40, 80];
    if (rows) steps.push(160);
    for (const us of steps) {
      await this.stageWire(withKeys(this.wireRaw, list, { valueMode, center, travel, name: "", settleUs: us }));
      await this.useWire(false);
      const v = await this.scanValues(4);
      const worst = Math.max(0, ...list.map((k) => Math.abs(v[k.site] - this.reference[k.site])));
      this.log(`timing ${us} us${rows ? ` (rows ${us * 10} us)` : ""}: worst ${worst}`);
      if (worst <= allow) return { settleUs: us, stepUs: us };
    }
    throw new FinderError("With normal pin driving the sensors read differently than while finding. Nothing was written.");
  }

  //--------------------------------------------------------------------
  // 5: block + commit
  //--------------------------------------------------------------------
  // keys: [{ site, delta, code, fn, pos:[x,w,row], label }] in key order
  buildBlock(keys, { name, stockVid = 0, stockPid = 0, timing }) {
    if (!keys.length) throw new FinderError("No keys were found.");
    if (keys.length > SA.MAX_KEYS) throw new FinderError(`More than ${SA.MAX_KEYS} keys.`);
    const limit = this.keyLimitCache || SA.MAX_KEYS;
    if (keys.length > limit) throw new FinderError(`${keys.length} keys were found, but this Soul firmware holds at most ${limit}. Keys past ${limit} would do nothing. Nothing was written.`);
    if (this.wire) return this.buildWire(keys, { name, stockVid, stockPid, timing });
    const lower = keys.filter((k) => k.delta < 0).length;
    if (lower && lower !== keys.length)
      throw new FinderError("Some keys read higher when pressed and some lower. The finder cannot tell this board's sensors apart.");
    const travels = keys.map((k) => Math.abs(k.delta)).sort((a, b) => a - b);
    const travel = travels[Math.floor(travels.length * 0.2)];
    const maxStep = Math.max(...keys.map((k) => siteStep(k.site)));
    const scan = {
      ...this.plan, flags: (this.plan.flags & ~FLAG.WEAK) | (lower ? FLAG.INVERT : 0),
      numSteps: this.plan.clock === SA.NONE ? 1 : maxStep + 1, ...(timing || {}),
    };
    const find = (code) => { const i = keys.findIndex((k) => k.code === code); return i < 0 ? SA.NONE : i; };
    const kc = KEYCODE;
    return encodeBlock({
      name, numKeys: keys.length, usbPort: this.infoCache?.usbPort ?? USB_PORT.UNKNOWN, travel, stockVid, stockPid, scan,
      keys: { esc: find(kc.KC_ESCAPE), caps: find(kc.KC_CAPS_LOCK), a: find(kc.KC_A), d: find(kc.KC_D), w: find(kc.KC_W), s: find(kc.KC_S) },
      keySite: keys.map((k) => k.site),
      keymap: [keys.map((k) => k.code ?? 0), keys.map((k) => k.fn ?? 1)],
      keyPos: keys.map((k) => k.pos || keyPos(k)),
    });
  }

  // Universal: the wiring block (keymap, key pictures, Esc / WASD; its scan
  // says "see the SOULWIRE block") and the SOULWIRE block with the keys
  buildWire(keys, { name, stockVid = 0, stockPid = 0, timing }) {
    const list = this.wireKeys(keys);
    const { valueMode, center } = valueModeOf(list);
    const travels = keys.map((k) => Math.abs(k.delta)).sort((a, b) => a - b);
    const travel = travels[Math.floor(travels.length * 0.2)];
    const wire = withKeys(this.wireRaw, list, { valueMode, center, travel, name: name || "Keyboard", settleUs: timing?.settleUs });
    const find = (code) => { const i = keys.findIndex((k) => k.code === code); return i < 0 ? SA.NONE : i; };
    const kc = KEYCODE;
    const block = encodeBlock({
      name, numKeys: keys.length, usbPort: this.infoCache?.usbPort ?? USB_PORT.UNKNOWN, travel, stockVid, stockPid, scan: WIRE_SCAN,
      keys: { esc: find(kc.KC_ESCAPE), caps: find(kc.KC_CAPS_LOCK), a: find(kc.KC_A), d: find(kc.KC_D), w: find(kc.KC_W), s: find(kc.KC_S) },
      keySite: keys.map((k) => k.site),
      keymap: [keys.map((k) => k.code ?? 0), keys.map((k) => k.fn ?? 1)],
      keyPos: keys.map((k) => k.pos || keyPos(k)),
    });
    block.wire = wire;
    return block;
  }

  async commit(block) {
    if (block.wire) return this.commitWire(block, block.wire);
    for (let off = 0; off < block.length; off += 56)
      await this.kb.cmd(CMD.BOARD, 1, off & 255, off >> 8, Math.min(56, block.length - off), block.slice(off, off + 56));
    const r = await this.kb.cmd(CMD.BOARD, 2);
    if (r[1]) throw new FinderError(`The keyboard refused the wiring: ${REASON[r[1]] || r[1]}`);
  }

  async commitWire(block, wire) {
    await this.stageWire(wire);
    for (let off = 0; off < block.length; off += 56)
      await this.kb.cmd(CMD.BOARD, 1, off & 255, off >> 8, Math.min(56, block.length - off), block.slice(off, off + 56));
    const r = await this.kb.cmd(CMD.BOARD, 4);
    if (r[1]) {
      const detail = r[2] ? ` (${SW_REASON[r[2]] || r[2]})` : "";
      throw new FinderError(`The keyboard refused the wiring: ${REASON[r[1]] || r[1]}${detail}`);
    }
  }

  async readWire() {
    const parts = [];
    let size = 1;
    for (let off = 0; off < size; ) {
      const r = await this.kb.cmd(CMD.BOARD, 5, off & 255, off >> 8);
      size = u16(r, 1);
      if (!r[3]) break;
      parts.push(...r.slice(4, 4 + r[3]));
      off += r[3];
    }
    return new Uint8Array(parts);
  }

  async forget() {
    const r = await this.kb.cmd(CMD.BOARD, 3);
    if (r[1]) throw new FinderError(REASON[r[1]] || "erase failed");
  }

  async readBlock() {
    const parts = [];
    let size = 1;
    for (let off = 0; off < size;) {
      const r = await this.kb.cmd(CMD.BOARD, 0, off & 255, off >> 8);
      size = u16(r, 1);
      if (!r[3]) break;
      parts.push(...r.slice(4, 4 + r[3]));
      off += r[3];
    }
    return new Uint8Array(parts);
  }
}

export { ADC_PIN };
