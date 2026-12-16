// SOULWIRE: the universal finder's wiring block, the same packed layout as
// fw/include/soul_wiring.h (sw_wiring_t, 703 bytes). The firmware learns the
// scan (stages, holds, inputs) on the keyboard; the program adds the keys and
// sends it back for the commit. A key's site is a mixed-radix number: stage
// states outer to inner, then the input.
import { fnv1a } from "./boardpatch.mjs";
import { SA, FLAG } from "./at32block.mjs";

export const SW = {
  NONE: 255, MAX_STAGES: 3, MAX_STAGE_PINS: 16, MAX_BINARY: 6, MAX_HOLD: 8, MAX_INPUTS: 32,
  MAX_KEYS: 128, SIZE: 703, VERSION: 1,
};
export const STAGE = { NONE: 0, BINARY: 1, ONE_HOT: 2, SHIFT: 3, COUNTER: 4 };
// POWER: a one-hot stage of row power switches (one switched supply per row
// of sensors): only ever pulled, its settle counts 10 us steps
export const SF = { ACTIVE_LOW: 0x01, CLOCK_FALLING: 0x02, RESET_LOW: 0x04, SYNC: 0x08, POWER: 0x10 };
export const SRC = { ADC: 1, SPI_ADS795X: 2 };
export const SRCF = { DRIVEN: 0x01 };
export const VALUE = { RAW: 0, INVERT: 1, FOLD: 2 };

// Finder phases (SW_PH_*) and why a SOULWIRE block was refused (SW_E_*)
export const PHASE = ["", "Looking at every pin", "Trying each free pin", "Trying each free pin again, the other way round",
  "Looking for an add-on sensor chip (SPI)", "Checking the scan", "Done"];
export const SW_REASON = ["ok", "not a SOULWIRE block", "bad counts", "a select stage does not check out",
  "a pin it may not use", "bad sensor inputs", "too many places to scan", "bad keys", "a pin failed the safety check",
  "the counter could not lock on", "the block is damaged", "bad timing"];

const O = {
  magic: 0, size: 8, version: 10, chip: 11, nstages: 12, nhold: 13, valueMode: 14, nkeys: 15, center: 16, travel: 18,
  stage: 20, holdPin: 101, holdLevel: 109, holdWeak: 110, src: 111, keySite: 155, keyRest: 411, name: 667, check: 699,
};
const STAGE_SIZE = 27;

export function decodeWire(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < SW.SIZE) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const stages = [];
  for (let i = 0; i < Math.min(b[O.nstages], SW.MAX_STAGES); i++) {
    const o = O.stage + i * STAGE_SIZE;
    stages.push({
      kind: b[o], flags: b[o + 1], states: b[o + 2], npins: b[o + 3], settleUs: b[o + 4], skip: b[o + 5], flush: b[o + 6],
      clock: b[o + 7], data: b[o + 8], reset: b[o + 9], latch: b[o + 10], pins: [...b.slice(o + 11, o + 11 + b[o + 3])],
    });
  }
  const s = O.src;
  const nkeys = b[O.nkeys];
  return {
    magicOk: new TextDecoder().decode(b.slice(0, 8)) === "SOULWIRE",
    version: b[O.version], chip: b[O.chip], valueMode: b[O.valueMode], nkeys,
    center: dv.getUint16(O.center, true), travel: dv.getUint16(O.travel, true), stages,
    hold: [...b.slice(O.holdPin, O.holdPin + b[O.nhold])], holdLevel: b[O.holdLevel], holdWeak: b[O.holdWeak],
    src: {
      kind: b[s], ninputs: b[s + 1], sample: b[s + 2], refCh: b[s + 3], ch: [...b.slice(s + 4, s + 4 + b[s + 1])],
      spi: [[...b.slice(s + 36, s + 39)], [...b.slice(s + 39, s + 42)]], spiCs: b[s + 42],
      // SW_SRCF_DRIVEN: the scan drives pins that passed the drive check
      flags: b[s + 43],
    },
    keySite: [...Array(nkeys)].map((_, i) => dv.getUint16(O.keySite + i * 2, true)),
    keyRest: [...Array(nkeys)].map((_, i) => dv.getUint16(O.keyRest + i * 2, true)),
    name: (() => { const n = b.slice(O.name, O.name + 32), z = n.indexOf(0); return new TextDecoder().decode(n.slice(0, z < 0 ? 32 : z)); })(),
    checkOk: dv.getUint32(O.check, true) === fnv1a(b, O.check),
    bytes: b.slice(0, SW.SIZE),
  };
}

export const numSites = (w) => w.stages.reduce((n, s) => n * s.states, w.src.ninputs);

// The wiring switches row power (a one-hot stage of SF.POWER lines)
export const hasRows = (w) => !!w?.stages?.some((s) => s.kind === STAGE.ONE_HOT && s.flags & SF.POWER);

// Site -> stage states (outer first) and input
export function splitSite(w, site) {
  const input = site % w.src.ninputs;
  let s = Math.floor(site / w.src.ninputs);
  const st = [];
  for (let i = w.stages.length - 1; i >= 0; i--) { st[i] = s % w.stages[i].states; s = Math.floor(s / w.stages[i].states); }
  return { states: st, input };
}

// The finder's block with the keys (and timing) put in, sealed. keys: [{site, rest}]
// opts: { valueMode, center, travel, name, settleUs } (settleUs goes in every
// stage: a row power stage reads it in 10 us steps)
export function withKeys(raw, keys, { valueMode = VALUE.RAW, center = 0, travel = 0, name = "Keyboard", settleUs } = {}) {
  if (keys.length > SW.MAX_KEYS) throw new Error(`More than ${SW.MAX_KEYS} keys.`);
  const b = new Uint8Array(raw.slice(0, SW.SIZE));
  const dv = new DataView(b.buffer);
  b.set(new TextEncoder().encode("SOULWIRE"), O.magic);
  dv.setUint16(O.size, SW.SIZE, true);
  b[O.version] = SW.VERSION;
  b[O.valueMode] = valueMode;
  b[O.nkeys] = keys.length;
  dv.setUint16(O.center, center, true);
  dv.setUint16(O.travel, travel, true);
  if (settleUs !== undefined) for (let i = 0; i < b[O.nstages]; i++) b[O.stage + i * STAGE_SIZE + 4] = settleUs;
  for (let i = 0; i < SW.MAX_KEYS; i++) {
    dv.setUint16(O.keySite + i * 2, i < keys.length ? keys[i].site : 0xffff, true);
    dv.setUint16(O.keyRest + i * 2, i < keys.length ? keys[i].rest ?? 0 : 0, true);
  }
  b.fill(0, O.name, O.name + 32);
  b.set(new TextEncoder().encode(String(name).slice(0, 31)).slice(0, 31), O.name);
  dv.setUint32(O.check, fnv1a(b, O.check), true);
  return b;
}

// Value mode from the key presses: all lower -> invert, all higher -> raw,
// both ways (bipolar sensors, magnets either way round) -> fold round the
// average rest reading
export function valueModeOf(keys) {
  const lower = keys.filter((k) => k.delta < 0).length;
  if (!lower) return { valueMode: VALUE.RAW, center: 0 };
  if (lower === keys.length) return { valueMode: VALUE.INVERT, center: 0 };
  const center = Math.round(keys.reduce((a, k) => a + (k.rest ?? 2048), 0) / keys.length);
  return { valueMode: VALUE.FOLD, center };
}

// SOULAT32 scan -> SOULWIRE stages, one to one (what an old block means in
// the new format: a counter or shift stage, then the binary / one-hot select)
export function wireFromScan(scan) {
  const stages = [];
  if (scan.numSteps > 1) {
    const shift = scan.data !== SA.NONE;
    stages.push({
      kind: shift ? STAGE.SHIFT : STAGE.COUNTER, states: scan.numSteps, npins: 0, pins: [], settleUs: scan.stepUs,
      flags: (scan.flags & FLAG.CLOCK_FALLING ? SF.CLOCK_FALLING : 0) | (scan.flags & FLAG.RESET_LOW ? SF.RESET_LOW : 0) |
        (scan.flags & FLAG.DATA_LOW ? SF.ACTIVE_LOW : 0),
      skip: 0, flush: shift ? (scan.reset === SA.NONE ? scan.numSteps : 0) : scan.numSteps,
      clock: scan.clock, data: scan.data, reset: scan.reset, latch: scan.latch,
    });
  }
  if (scan.addr.length) {
    const oneHot = !!(scan.flags & FLAG.ONE_HOT);
    stages.push({
      kind: oneHot ? STAGE.ONE_HOT : STAGE.BINARY, states: oneHot ? scan.addr.length : 1 << scan.addr.length,
      npins: scan.addr.length, pins: [...scan.addr], settleUs: scan.settleUs, flags: oneHot && scan.flags & FLAG.ONE_HOT_LOW ? SF.ACTIVE_LOW : 0,
      skip: 0, flush: 0, clock: SA.NONE, data: SA.NONE, reset: SA.NONE, latch: SA.NONE,
    });
  }
  return {
    stages, hold: [...scan.hold], holdLevel: scan.holdLevel, valueMode: scan.flags & FLAG.INVERT ? VALUE.INVERT : VALUE.RAW,
    src: { kind: SRC.ADC, ninputs: scan.inputs.length, ch: [...scan.inputs] },
  };
}

// The wiring in plain words, for the finder's notes
export function describeWire(w, pinName) {
  const parts = [];
  for (const s of w.stages) {
    if (s.kind === STAGE.COUNTER)
      parts.push(`a column counter with ${s.states} steps${s.reset === SW.NONE ? " and no reset line (it lines itself up at every start)" : ""}`);
    else if (s.kind === STAGE.SHIFT) parts.push(`a shift register chain with ${s.states} steps`);
    else if (s.kind === STAGE.ONE_HOT && s.flags & SF.POWER)
      parts.push(`${s.npins} row power switches (${s.pins.map(pinName).join(" ")}, one row on at a time)`);
    else if (s.kind === STAGE.ONE_HOT) parts.push(`${s.npins} column lines`);
    else if (s.kind === STAGE.BINARY) parts.push(`${s.npins} select pin${s.npins === 1 ? "" : "s"} (${s.pins.map(pinName).join(" ")})`);
  }
  const weak = (i) => ((w.holdWeak || 0) >> i) & 1;
  const power = w.hold.filter((_, i) => weak(i));
  const steady = w.hold.filter((_, i) => !weak(i));
  if (power.length) parts.push(`the sensor power switch (${power.map(pinName).join(" ")}, kept on)`);
  if (steady.length) parts.push(`${steady.length} pin${steady.length === 1 ? "" : "s"} held steady (${steady.map(pinName).join(" ")})`);
  if ((w.src.flags || 0) & SRCF.DRIVEN) parts.push("select pins Soul drives after a safety check");
  const ins = w.src.ninputs;
  const what = w.src.kind === SRC.SPI_ADS795X ? `${ins} sensor input${ins === 1 ? "" : "s"} on an add-on sensor chip` : `${ins} sensor input${ins === 1 ? "" : "s"}`;
  return [what, ...parts].join(", ");
}
