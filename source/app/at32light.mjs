// Soul AT32 lights: "Find the lights" for a keyboard the key finder has set
// up. Soul AT32 drives a WS2812 chain (data on PA10, sometimes behind a power
// switch pin) once it knows how the chain is wired; the program finds that
// out with the owner (which pin turns the lights on, which colour order, which
// light sits under which key) and saves it on the keyboard as a light block.
//
// Some boards have an LED driver chip instead of a chain (the MAD Light 60 HE:
// an AW20216S). Nothing on such a board says which light is where, so Soul
// lights only those it has a ready light map for (at32maps.mjs lights):
// buildChipLights, no finding and no questions.
//
// Everything about the keyboard's light command and the light block's layout
// sits in this file (LIGHT_WIRE, LIGHT_OP, the block offsets), so a change on
// the firmware side is one edit here.
import { fnv1a } from "./boardpatch.mjs";
import { SA, ADC_PIN, decodeBlock } from "./at32block.mjs";
import { decodeWire } from "./at32wire.mjs";
import { KEYCODE } from "./at32layouts.mjs";
import { readyLights } from "./at32maps.mjs";

//--------------------------------------------------------------------
// The light command (raw HID, u16 little endian)
//--------------------------------------------------------------------
// id: the command byte. op(n): the bytes before the op's own data; the op's
// data starts right after them. outShift: where the reply's fields start
// past out[1]. The firmware has it as SCAN (0xDE) ops 13..19 (0xD6 is Soul's
// noise command), out[1] the first field.
// If it moves to SCAN ops 13..19: { id: 0xDE, op: (n) => [13 + n], outShift: 0 };
// as one SCAN op with a sub-op byte: { id: 0xDE, op: (n) => [13, n], outShift: 1 }.
export const LIGHT_WIRE = { id: 0xde, op: (n) => [13 + n], outShift: 0 };
export const LIGHT_OP = { INFO: 0, TEST: 1, OFF: 2, STAGE: 3, COMMIT: 4, READ: 5, FORGET: 6 };
// INFO (SA_CMD_INFO) byte that says the light command is in this build
export const INFO_LIGHT_BYTE = 28;

// op 1 power pin modes (the firmware's own pin modes)
export const POWER = { NONE: 255, PULL_UP: 1, PULL_DOWN: 2, LOW: 4, HIGH: 5 };
// The colour order (the light block's order byte bit 0, op 1's order byte)
export const ORDER = { GRB: 0, RGB: 1 };
// The light block's order byte bit 1: send with the bit-bang sender, not SPI
export const ORDER_BITBANG = 2;
// Bit 2, alone: an LED driver chip, described by the chip part after the block
export const ORDER_CHIP = 4;
// op 1 status
export const TEST = { OK: 0, REFUSED: 1, DATA_HELD: 2, PUSH_PULL_REFUSED: 3 };
// op 1 flags (the byte after order; INFO[28] 2 and up): bit 0 the bit-bang
// sender instead of SPI, bit 1 probe only (no frame: the data pin is read
// with its weak pull-up before and after the power pin is applied)
export const TEST_FLAG = { BITBANG: 1, PROBE: 2 };
// INFO[28]: 0 no light command, 1 the light command, 2 also the probe and the
// bit-bang sender (op 1 flags and settle, reply [2] level after, [3] before),
// 3 also an LED driver chip
export const LIGHT_OPS = { NONE: 0, FIRST: 1, PROBE: 2, CHIP: 3 };
// The first Soul AT32 version with LIGHT_OPS.CHIP
export const CHIP_VERSION = "1.12.0";
// op 0 [10] state and [14] chip answered (read back over its data line)
export const STATE = { NONE: 0, LIT: 1, TEST: 2, UNUSED: 3, DAMAGED: 4 };
export const ANSWERED = { NO: 0, YES: 1, UNKNOWN: 255 };
const STATE_NAME = ["no lights saved", "on", "a test is showing", "saved, but not used", "what is saved is damaged"];
// Why (op 4 reply, op 0 [11]), in words
export const LIGHT_REASON = [
  "ok", "not a light block", "bad light count, colour order or power mode", "a key's light is past the last light", "a light's place is out of range",
  "the light block is damaged", "the data pin may not be used", "the power pin may not be used", "a pin belongs to the key wiring",
  "another chip holds the data pin", "another chip holds the power pin", "writing the flash failed", "the key finder is still running",
  "this Soul AT32 has no place for lights", "the light chip's part is bad", "another chip holds the light chip's select or clock pin",
];
export const lightReason = (r) => LIGHT_REASON[r] || `reason ${r}`;
// op 1 reply [2] / [3]: the data pin's level, 255 not read
export const LEVEL_UNREAD = 255;
// QMK LED flags
export const LED_FLAG = { MODIFIER: 1, UNDERGLOW: 2, KEYLIGHT: 4 };

export const DATA_PIN = 10; // PA10
const P = (port, n) => "ABCDEF".indexOf(port) * 16 + n;
export const pinName = (p) => (p === POWER.NONE || p === undefined || p === null ? "none" : `P${"ABCDEF"[p >> 4] ?? "?"}${p & 15}`);
// The lights' power switch, most likely first: PB13 (the X68's, from the
// board research), then PB8, PB9, PF7, PC13
export const LIKELY_POWER = [P("B", 13), P("B", 8), P("B", 9), P("F", 7), P("C", 13)];
// Pins never tried as the lights' power switch: the data pin, USB (PA11,
// PA12, PB14, PB15), SWD (PA13, PA14), the crystals (PC14, PC15, PF0, PF1),
// BOOT0 (PF11) and PB11 (not bonded out on the LQFP64 AT32F405)
export const NEVER_POWER = new Set([DATA_PIN, P("A", 11), P("A", 12), P("A", 13), P("A", 14), P("B", 11), P("B", 14), P("B", 15),
  P("C", 14), P("C", 15), P("F", 0), P("F", 1), P("F", 11)]);
// Pins Soul AT32 may use when INFO lists none: PA0..PC15, PD2, PF4..PF7
const ALL_PINS = [...Array(48).keys(), P("D", 2), P("F", 4), P("F", 5), P("F", 6), P("F", 7)];
// Power switch pins the visual tries use (old firmware, and the last
// resort when the probe finds nothing), in order: the likely ones, then pins
// a RongYuan / Attack Shark board leaves free of its key wiring
export const POWER_PINS = [
  ...LIKELY_POWER,
  P("C", 10), P("C", 11), P("C", 12), P("B", 12), P("A", 9), P("F", 4), P("F", 5), P("F", 6),
];
// How many visual tries (questions) the old light pin search makes: the data
// pin alone, then this many power pins with the weak pull-up, then the weak
// pull-down; push-pull (high, then low) only after a separate yes
export const TRIES = { PULL_UP: 7, PULL_DOWN: 4, HIGH: 5, LOW: 2 };
export const DIM_WHITE = [40, 40, 40];
export const MAP_COLOUR = [0, 160, 255];
export const RED = [200, 0, 0];
// The questions (plain words: the owner is not technical)
export const Q_LIGHTS = "Did the keyboard's lights come on?";
export const Q_ONE_LIGHT = "Look closely at the keyboard: did any of its lights come on, even just one?";
export const Q_FIRM = "Soul hasn't found what turns the lights on yet.\n\nSome keyboards need Soul to switch the lights' power on firmly. Before it does, Soul checks each pin and leaves alone any pin another chip holds.\n\nTry that?";

const u16 = (r, i) => r[i] | (r[i + 1] << 8);

//--------------------------------------------------------------------
// The light block (little endian, packed)
//--------------------------------------------------------------------
//   magic "SLIT" (4), version u8, data_pin u8, power_pin u8, power_mode u8,
//   order u8 (bit 0 ORDER, bit 1 ORDER_BITBANG), count u8, max_brightness u8, key_led[SA_MAX_KEYS] u8 (LED per
//   Soul key, 255 none), point[max][2] u8 (x 0..224, y 0..64), flags[max]
//   u8 (LED_FLAG), check u32 = FNV-1a over everything before it.
//   max = the light INFO's max LEDs.
export const LIGHT_MAGIC = "SLIT";
export const LIGHT_VERSION = 1;
const L = { magic: 0, version: 4, dataPin: 5, powerPin: 6, powerMode: 7, order: 8, count: 9, maxBrightness: 10, keyLed: 11 };
const lightOffsets = (max) => {
  const point = L.keyLed + SA.MAX_KEYS;
  const flags = point + max * 2;
  const check = flags + max;
  return { point, flags, check, size: check + 4 };
};
export const lightBlockSize = (max) => lightOffsets(max).size;

// The chip part, right after the block when its order byte is ORDER_CHIP
// (then data_pin is the chip's data in and power_pin its enable pin):
//   magic "SLCH" (4), kind u8 (CHIP_KIND), cs_pin u8, sck_pin u8, miso_pin u8
//   (255 none), global_current u8, scaling u8, 2 zero bytes, reg[max][3] u8
//   (the red, green and blue brightness register of each light), check u32 =
//   FNV-1a over the part before it.
export const CHIP_MAGIC = "SLCH";
export const CHIP_KIND = { AW20216S: 1 };
const CHIP_REGS = 216; // the AW20216S's lights: registers 0..215
const C = { kind: 4, cs: 5, sck: 6, miso: 7, globalCurrent: 8, scaling: 9, reg: 12 };
export const chipPartSize = (max) => C.reg + max * 3 + 4;

// c: { kind, csPin, sckPin, misoPin, globalCurrent, scaling, reg[[r, g, b]] }
export function encodeChip(c, max) {
  const out = new Uint8Array(chipPartSize(max));
  out.set(new TextEncoder().encode(CHIP_MAGIC));
  out[C.kind] = c.kind;
  out[C.cs] = c.csPin;
  out[C.sck] = c.sckPin;
  out[C.miso] = c.misoPin ?? POWER.NONE;
  out[C.globalCurrent] = c.globalCurrent;
  out[C.scaling] = c.scaling;
  if (c.reg.length > max || c.reg.flat().some((v) => !(v >= 0 && v < CHIP_REGS))) throw new Error("The light chip's registers are out of range.");
  c.reg.forEach((rgb, i) => out.set(rgb, C.reg + i * 3));
  new DataView(out.buffer).setUint32(out.length - 4, fnv1a(out, out.length - 4), true);
  return out;
}

export function decodeChip(b, max) {
  const size = chipPartSize(max);
  if (b.length < size || new TextDecoder().decode(b.slice(0, 4)) !== CHIP_MAGIC) return null;
  return {
    kind: b[C.kind], csPin: b[C.cs], sckPin: b[C.sck], misoPin: b[C.miso], globalCurrent: b[C.globalCurrent], scaling: b[C.scaling],
    reg: Array.from({ length: max }, (_, i) => [...b.slice(C.reg + i * 3, C.reg + i * 3 + 3)]),
    checkOk: new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(size - 4, true) === fnv1a(b, size - 4),
  };
}

// b: { dataPin, powerPin, powerMode, order, bitbang, count, maxBrightness, keyLed[],
//      points[[x, y]] (one per LED), flags[], chip (encodeChip's; the chip part
//      follows the block) } ; max: the firmware's max LEDs
export function encodeLight(b, max) {
  const o = lightOffsets(max);
  const out = new Uint8Array(o.size);
  out.set(new TextEncoder().encode(LIGHT_MAGIC), L.magic);
  out[L.version] = LIGHT_VERSION;
  out[L.dataPin] = b.dataPin;
  out[L.powerPin] = b.powerPin ?? POWER.NONE;
  out[L.powerMode] = b.powerPin === POWER.NONE || b.powerPin === undefined ? 0 : b.powerMode;
  out[L.order] = b.chip ? ORDER_CHIP : ((b.order ?? ORDER.GRB) & 1) | (b.bitbang ? ORDER_BITBANG : 0);
  if (b.count > max) throw new Error(`More lights (${b.count}) than the keyboard takes (${max}).`);
  out[L.count] = b.count;
  out[L.maxBrightness] = b.maxBrightness ?? 255;
  out.fill(SA.NONE, L.keyLed, L.keyLed + SA.MAX_KEYS);
  (b.keyLed || []).forEach((led, k) => { if (k < SA.MAX_KEYS) out[L.keyLed + k] = led ?? SA.NONE; });
  for (let i = 0; i < max; i++) {
    const p = b.points?.[i] || [0, 0];
    out[o.point + i * 2] = Math.max(0, Math.min(224, Math.round(p[0])));
    out[o.point + i * 2 + 1] = Math.max(0, Math.min(64, Math.round(p[1])));
    out[o.flags + i] = b.flags?.[i] ?? 0;
  }
  new DataView(out.buffer).setUint32(o.check, fnv1a(out, o.check), true);
  return b.chip ? Uint8Array.from([...out, ...encodeChip(b.chip, max)]) : out;
}

// max: the firmware's max LEDs (default: worked out from the size; a chip
// block is the chain block plus the chip part). checkOk covers the chip part
// too when there is one.
export function decodeLight(bytes, max) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (max === undefined) {
    const chain = Math.floor((b.length - (L.keyLed + SA.MAX_KEYS) - 4) / 3);
    const chipMax = (b.length - lightBlockSize(0) - chipPartSize(0)) / 6;
    max = b.length > L.order && b[L.order] === ORDER_CHIP && Number.isInteger(chipMax) && chipMax >= 0
      && lightBlockSize(chipMax) + chipPartSize(chipMax) === b.length ? chipMax : chain;
  }
  const o = lightOffsets(max);
  if (max < 0 || b.length < o.size || new TextDecoder().decode(b.slice(0, 4)) !== LIGHT_MAGIC) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const isChip = b[L.order] === ORDER_CHIP, chip = isChip ? decodeChip(b.slice(o.size), max) : null;
  return {
    isChip, chip,
    version: b[L.version], dataPin: b[L.dataPin], powerPin: b[L.powerPin], powerMode: b[L.powerMode],
    order: b[L.order] & 1, bitbang: !!(b[L.order] & ORDER_BITBANG),
    count: b[L.count], maxBrightness: b[L.maxBrightness], max,
    keyLed: [...b.slice(L.keyLed, L.keyLed + SA.MAX_KEYS)],
    points: [...Array(max).keys()].map((i) => [b[o.point + i * 2], b[o.point + i * 2 + 1]]),
    flags: [...b.slice(o.flags, o.flags + max)],
    checkOk: dv.getUint32(o.check, true) === fnv1a(b, o.check) && (!isChip || !!chip?.checkOk),
  };
}

//--------------------------------------------------------------------
// Where each light sits and what it is (QMK style)
//--------------------------------------------------------------------
const K = KEYCODE;
// The keys QMK boards mark as modifiers
const MODIFIERS = new Set([K.KC_LEFT_CTRL, K.KC_LEFT_SHIFT, K.KC_LEFT_ALT, K.KC_LEFT_GUI, K.KC_RIGHT_CTRL, K.KC_RIGHT_SHIFT,
  K.KC_RIGHT_ALT, K.KC_RIGHT_GUI, K.KC_ESCAPE, K.KC_TAB, K.KC_CAPS_LOCK, K.KC_ENTER, K.KC_BACKSPACE, K.KC_APPLICATION]);
export const isModifier = (code) => MODIFIERS.has(code) || (code >= 192 && code < 208); // the Fn (layer) keys

// keyPos: [[x, w, row]] in quarter keys per Soul key (the wiring block's);
// keyLed: LED per key (255 none); count: lights in the chain; codes: what each
// key types (layer 0); wide: [{ key, leds }] keys with several lights in a row
// (left to right, the key's own among them)
// -> { points: [[x, y]], flags: [] } for LEDs 0..count-1
export function ledLayout(keyPos, keyLed, count, codes = [], wide = []) {
  const centre = keyPos.map((p) => [(p[0] + p[1] / 2) / 4, p[2] + 0.5]);
  const xs = centre.map((c) => c[0]), ys = centre.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (x) => (x1 > x0 ? ((x - x0) * 224) / (x1 - x0) : 112), sy = (y) => (y1 > y0 ? ((y - y0) * 64) / (y1 - y0) : 32);
  const keyOf = new Array(count).fill(-1);
  keyLed.forEach((led, k) => { if (led !== SA.NONE && led < count && k < keyPos.length) keyOf[led] = k; });
  const points = new Array(count), flags = new Array(count);
  for (let i = 0; i < count; i++) {
    const k = keyOf[i];
    if (k < 0) continue;
    points[i] = [Math.round(sx(centre[k][0])), Math.round(sy(centre[k][1]))];
    flags[i] = isModifier(codes[k]) ? LED_FLAG.MODIFIER : LED_FLAG.KEYLIGHT;
  }
  // A wide key's lights sit evenly along it
  for (const { key, leds } of wide) {
    const [x, w] = keyPos[key], own = flags[keyLed[key]];
    leds.forEach((led, i) => {
      points[led] = [Math.round(sx((x + (w * (i + 0.5)) / leds.length) / 4)), Math.round(sy(centre[key][1]))];
      flags[led] = own;
      keyOf[led] = key;
    });
  }
  // Lights with no key (underglow, side lights): between two key lights in
  // the chain they sit between them; a run at the start or end of the chain
  // goes along the bottom edge, left to right
  for (let i = 0; i < count; ) {
    if (keyOf[i] >= 0) { i++; continue; }
    let j = i;
    while (j < count && keyOf[j] < 0) j++;
    const before = i > 0 ? points[i - 1] : null, after = j < count ? points[j] : null;
    for (let m = i; m < j; m++) {
      const f = (m - i + 1) / (j - i + 1);
      points[m] = before && after ? [Math.round(before[0] + (after[0] - before[0]) * f), Math.round(before[1] + (after[1] - before[1]) * f)]
        : [Math.round(j - i > 1 ? (224 * (m - i)) / (j - i - 1) : 112), 64];
      flags[m] = LED_FLAG.UNDERGLOW;
    }
    i = j;
  }
  return { points, flags };
}

//--------------------------------------------------------------------
// Pins the saved key wiring uses (never tried as a light power switch)
//--------------------------------------------------------------------
// blk: decodeBlock() of the wiring block; wire: decodeWire() of the SOULWIRE
// block when the scan comes from it
export function wiringPins(blk, wire) {
  const used = new Set();
  const add = (p) => { if (p !== undefined && p !== SA.NONE) used.add(p); };
  const s = blk?.scan;
  if (s && !s.wire) {
    [...s.addr, ...s.hold, s.clock, s.reset, s.data, s.latch].forEach(add);
    s.inputs.forEach((c) => add(ADC_PIN[c]));
  }
  if (wire) {
    for (const st of wire.stages) [...st.pins, st.clock, st.data, st.reset, st.latch].forEach(add);
    wire.hold.forEach(add);
    if (wire.src.kind === 1) wire.src.ch.forEach((c) => add(ADC_PIN[c]));
    else [...wire.src.spi.flat(), wire.src.spiCs].forEach(add);
  }
  return used;
}

// Pins the probe tries as the lights' power switch, in order: every pin
// Soul may use (usable: INFO's list; empty: all Soul AT32 pins) that the key
// wiring doesn't use (used), never NEVER_POWER; LIKELY_POWER first
export function powerCandidates(used = new Set(), usable = []) {
  const pins = (usable.length ? usable : ALL_PINS).filter((p) => !used.has(p) && !NEVER_POWER.has(p));
  return [...LIKELY_POWER.filter((p) => pins.includes(p)), ...pins.filter((p) => !LIKELY_POWER.includes(p))];
}

// The visual tries, in order: [{ powerPin, powerMode }]; usable: the pins
// INFO says Soul may use (empty: all of POWER_PINS); pushPull: the firm list
// (push-pull high, then low; PB13 high first)
export function lightTries(used = new Set(), usable = [], pushPull = false) {
  const pins = POWER_PINS.filter((p) => !used.has(p) && !NEVER_POWER.has(p) && (!usable.length || usable.includes(p)));
  if (pushPull)
    return [...pins.slice(0, TRIES.HIGH).map((p) => ({ powerPin: p, powerMode: POWER.HIGH })), ...pins.slice(0, TRIES.LOW).map((p) => ({ powerPin: p, powerMode: POWER.LOW }))];
  return [
    { powerPin: POWER.NONE, powerMode: 0 },
    ...pins.slice(0, TRIES.PULL_UP).map((p) => ({ powerPin: p, powerMode: POWER.PULL_UP })),
    ...pins.slice(0, TRIES.PULL_DOWN).map((p) => ({ powerPin: p, powerMode: POWER.PULL_DOWN })),
  ];
}

// A probe whose power pin turned the data pin from low to high: an unpowered
// LED chain clamps PA10 low, so that pin switches the lights' power
export const isRailSwitch = (pr) => pr.status === TEST.OK && pr.powerPin !== POWER.NONE && pr.before === 0 && pr.after === 1;

// The Lighting page is there for a Soul AT32 keyboard once its lights are
// saved (saInfo: At32Finder.info(); light: At32Lights.info())
export const lightingAvailable = (saInfo, light) => !!(saInfo?.light && light?.present && light?.saved);

export class LightError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class At32Lights {
  // kb: anything with cmd(id, ...bytes) -> 64-byte reply (protocol.mjs Keyboard)
  // showMs: how long the lights are on before the question; restMs: the wait
  // after a probe's power goes off, so the lights' supply drains before the
  // next probe reads the data pin
  constructor(kb, { log = () => {}, pollMs = 40, showMs = 300, restMs = 20, wire = LIGHT_WIRE } = {}) {
    this.kb = kb;
    this.showMs = showMs;
    this.restMs = restMs;
    this.log = log;
    this.pollMs = pollMs;
    this.wire = wire;
    this.max = 0;
  }

  // One light op -> the reply's fields: f[1] is out[1] as the protocol lists it
  async op(n, ...data) {
    const r = await this.kb.cmd(this.wire.id, ...this.wire.op(n), ...data);
    const s = this.wire.outShift;
    return s ? Uint8Array.from([r[0], ...r.slice(1 + s)]) : r;
  }

  // With no saved block the fields after saved say nothing (older firmware
  // may leave anything there): null
  async info() {
    const f = await this.op(LIGHT_OP.INFO);
    const saved = f[3] === 1, chip = saved && f[8] === ORDER_CHIP;
    // chip: an LED driver chip is saved; answered: what it said (ANSWERED)
    const i = { present: f[1] === 1, max: f[2], saved, chip, answered: chip ? f[14] : ANSWERED.UNKNOWN, state: f[10], reason: f[11] };
    Object.assign(i, saved
      ? { dataPin: f[4], powerPin: f[5], powerMode: f[6], count: f[7], order: f[8] & 1, bitbang: !!(f[8] & ORDER_BITBANG), maxBrightness: f[9] }
      : { dataPin: null, powerPin: null, powerMode: null, count: 0, order: null, bitbang: false, maxBrightness: null });
    this.max = i.max;
    this.maxBrightness = i.maxBrightness;
    return i;
  }

  // The op 1 bytes after the op: data, power, mode, count, first, n, r, g, b,
  // order, flags, settle ms (0: the firmware's 50)
  testBytes({ dataPin = DATA_PIN, powerPin = POWER.NONE, powerMode = 0, count, first = 0, n, rgb = DIM_WHITE, order = ORDER.GRB, bitbang = false, probe = false, settle = 0 }) {
    const flags = (bitbang ? TEST_FLAG.BITBANG : 0) | (probe ? TEST_FLAG.PROBE : 0);
    return [dataPin, powerPin, powerPin === POWER.NONE ? 0 : powerMode, count, first, n, rgb[0], rgb[1], rgb[2], order & 1, flags, settle];
  }

  // Lights LEDs first..first+n-1 of count in one colour, the rest off
  // (bitbang: the bit-bang sender; older firmware ignores the flags)
  async test(t) {
    const f = await this.op(LIGHT_OP.TEST, ...this.testBytes(t));
    const { dataPin = DATA_PIN, powerPin = POWER.NONE, powerMode = 0, count, first = 0, n, rgb = DIM_WHITE, order = ORDER.GRB } = t;
    this.log(`light test data ${dataPin} power ${powerPin}/${powerMode} count ${count} first ${first} n ${n} rgb ${rgb.join(",")} order ${order} ${t.bitbang ? "bit-bang" : "spi"}: ${f[1]}`);
    return f[1];
  }

  // Probe only (INFO[28] 2): no frame; the data pin read with its weak
  // pull-up before the power pin is applied and after it settled; then the
  // power off again. -> { powerPin, powerMode, status, before, after }
  async probe(powerPin, powerMode = 0, { settle = 0 } = {}) {
    const count = this.max || 1;
    const f = await this.op(LIGHT_OP.TEST, ...this.testBytes({ powerPin, powerMode, count, first: 0, n: Math.min(128, count), rgb: [0, 0, 0], probe: true, settle }));
    const pr = { powerPin, powerMode: powerPin === POWER.NONE ? 0 : powerMode, status: f[1], before: f[3], after: f[2] };
    this.log(`light probe power ${pinName(powerPin)}/${pr.powerMode}: status ${pr.status} before ${pr.before} after ${pr.after}`);
    await this.off();
    if (this.restMs) await sleep(this.restMs);
    return pr;
  }

  async off() { await this.op(LIGHT_OP.OFF); }

  async save(block) {
    for (let off = 0; off < block.length; off += 56) {
      const part = block.slice(off, off + 56);
      await this.op(LIGHT_OP.STAGE, off & 255, off >> 8, part.length, part);
    }
    const f = await this.op(LIGHT_OP.COMMIT);
    if (f[1]) throw new LightError(`The keyboard did not keep the lights: ${lightReason(f[1])} (${f[1]}).`);
  }

  async readSaved() {
    if (!this.max) await this.info();
    const cap = lightBlockSize(this.max) + chipPartSize(this.max);
    const parts = [];
    let size = 1;
    for (let off = 0; off < size; ) {
      const f = await this.op(LIGHT_OP.READ, off & 255, off >> 8);
      size = Math.min(u16(f, 1), cap);
      const n = Math.min(f[3], Math.max(0, cap - off), Math.max(0, size - off));
      if (!n) break;
      parts.push(...f.slice(4, 4 + n));
      off += n;
    }
    return new Uint8Array(parts);
  }

  async forget() { await this.op(LIGHT_OP.FORGET); }

  // Step 1: which pin turns the lights on, and which sender lights them.
  // ask(text) -> true / false (the owner's answer); askPushPull(text) -> true
  // / false, asked at most once. lightOps: INFO[28].
  //   lightOps 2: the probe first, no questions: the data pin alone (is the
  //   lights' supply always on?), then every candidate pin with the weak
  //   pull-up and pull-down; a pin that lifts the data pin is the power
  //   switch. Each one found is shown (SPI, then bit-bang, then one light)
  //   and asked about. Then, after one yes, the same with push-pull high and
  //   low. Nothing found: the data pin alone shown, then the visual tries.
  //   lightOps 1 (older firmware): the visual tries only (SPI).
  // progress(phase, i, of): phase "check" / "check-firm" (probing), "look"
  // (a found switch shown), "weak" / "firm" (the visual tries).
  // -> { dataPin, powerPin, powerMode, bitbang, n, tries, probes, alwaysOn }
  //    or { failed: "held" | "none", tries, probes, alwaysOn }
  async findPin({ ask, askPushPull = () => false, used = new Set(), usable = [], progress = () => {}, lightOps = LIGHT_OPS.FIRST }) {
    if (!this.max) await this.info();
    const count = this.max, all = Math.min(128, count);
    const tries = [], probes = [];
    // what this search did so far (this.search: for the lights report when
    // the search stops half way)
    const search = this.search = { tries, probes, alwaysOn: null };
    let firmYes = null;
    const firm = async () => (firmYes ??= !!(await askPushPull(Q_FIRM)));
    const shown = new Set();
    const key = (t) => `${t.powerPin}/${t.powerPin === POWER.NONE ? 0 : t.powerMode}/${t.bitbang ? 1 : 0}/${t.n ?? all}`;
    // One visual try -> "yes" | "no" | "held"
    const show = async (t) => {
      shown.add(key(t));
      const n = t.n ?? all;
      const st = await this.test({ dataPin: DATA_PIN, ...t, count, first: 0, n, rgb: DIM_WHITE });
      const rec = { powerPin: t.powerPin, powerMode: t.powerPin === POWER.NONE ? 0 : t.powerMode, bitbang: !!t.bitbang, n, status: st };
      tries.push(rec);
      if (st === TEST.DATA_HELD) return "held";
      if (st !== TEST.OK) return "no";
      await sleep(this.showMs);
      let yes;
      try { yes = await ask(n === 1 ? Q_ONE_LIGHT : Q_LIGHTS); } finally { await this.off(); }
      rec.yes = !!yes;
      return yes ? "yes" : "no";
    };
    const done = (t, extra = {}) => ({
      dataPin: DATA_PIN, powerPin: t.powerPin, powerMode: t.powerPin === POWER.NONE ? 0 : t.powerMode, bitbang: !!t.bitbang, n: t.n ?? all,
      tries, probes, alwaysOn: search.alwaysOn, ...extra,
    });
    const failed = (why) => ({ failed: why, tries, probes, alwaysOn: search.alwaysOn });
    // A list of visual tries -> the first yes, "held" or null
    const showAll = async (list, phase) => {
      for (let i = 0; i < list.length; i++) {
        if (shown.has(key(list[i]))) continue;
        progress(phase, i, list.length);
        const r = await show(list[i]);
        if (r === "held") return "held";
        if (r === "yes") return list[i];
      }
      return null;
    };
    // A supply that is on (a switch found, or always on): SPI, bit-bang, then
    // one light each way (a supply too weak for many lights at once)
    const ways = (t, oneLight) => [{ ...t }, { ...t, bitbang: true }, ...(oneLight ? [{ ...t, n: 1 }, { ...t, n: 1, bitbang: true }] : [])];

    if (lightOps >= LIGHT_OPS.PROBE) {
      const none = { powerPin: POWER.NONE, powerMode: 0 };
      const base = await this.probe(POWER.NONE, 0);
      probes.push(base);
      if (base.status === TEST.DATA_HELD) return failed("held");
      const alwaysOn = search.alwaysOn = base.status === TEST.OK && base.before === 1;
      // Probe every candidate in these modes; then show each switch found
      const cands = powerCandidates(used, usable);
      const sweep = async (modes, phase) => {
        const list = modes.flatMap((m) => cands.map((p) => [p, m]));
        const found = [];
        for (let i = 0; i < list.length; i++) {
          progress(phase, i, list.length);
          const pr = await this.probe(...list[i]);
          probes.push(pr);
          if (pr.status === TEST.DATA_HELD) return "held";
          if (isRailSwitch(pr)) found.push(pr);
        }
        for (const sw of found) {
          progress("look", 0, 1);
          const r = await showAll(ways({ powerPin: sw.powerPin, powerMode: sw.powerMode }, true), "look");
          if (r === "held") return "held";
          if (r) return { found: r };
        }
        return null;
      };
      if (alwaysOn) {
        progress("look", 0, 1);
        const r = await showAll(ways(none, true), "look");
        if (r === "held") return failed("held");
        if (r) return done(r);
      } else {
        let r = await sweep([POWER.PULL_UP, POWER.PULL_DOWN], "check");
        if (r === "held") return failed("held");
        if (r?.found) return done(r.found);
        if (await firm()) {
          r = await sweep([POWER.HIGH, POWER.LOW], "check-firm");
          if (r === "held") return failed("held");
          if (r?.found) return done(r.found);
        }
        // Nothing found: the data pin alone, both senders
        progress("look", 0, 1);
        r = await showAll(ways(none, false), "look");
        if (r === "held") return failed("held");
        if (r) return done(r);
      }
    }
    // The visual tries (older firmware; the last resort after the probe)
    let r = await showAll(lightTries(used, usable), "weak");
    if (r === "held") return failed("held");
    if (r) return done(r);
    if (await firm()) {
      r = await showAll(lightTries(used, usable, true), "firm");
      if (r === "held") return failed("held");
      if (r) return done(r);
    }
    return failed("none");
  }

  // The colour order: LED 0 red, asked. -> ORDER
  async findOrder(pin, ask) {
    const st = await this.test({ ...pin, count: this.max, first: 0, n: 1, rgb: RED, order: ORDER.GRB });
    if (st !== TEST.OK) throw new LightError("The keyboard stopped the light test.");
    await sleep(this.showMs);
    try {
      if (await ask("Look at the keyboard: one light is on.\n\nIs it red?")) return ORDER.GRB;
      if (await ask("Is it green?")) return ORDER.RGB;
      return ORDER.GRB;
    } finally { await this.off(); }
  }

  // One key pressed and let go (kb.live()): the Soul key index (the deepest
  // key while it was down)
  async waitKey({ signal, numKeys } = {}) {
    if (numKeys) this.kb.n = numKeys;
    const down = (s) => s.pressed || s.travel > 100;
    let cand = -1;
    for (;;) {
      if (signal?.aborted) throw new LightError("stopped");
      const live = await this.kb.live();
      if (cand < 0) {
        live.forEach((s, k) => { if (down(s) && (cand < 0 || s.travel > live[cand].travel)) cand = k; });
      } else if (!down(live[cand]) && live[cand].travel < 30) return cand;
      await sleep(this.pollMs);
    }
  }
}

// Step 2: light each LED alone and record the key under it.
// next(i) -> { key } | { none: true } (no key under it) | { end: true } (no
// light on: the chain ends) | { back: true } | { stop: true }; it is called
// with LED i lit. -> { keyLed[SA.MAX_KEYS], count, noKey: Set } or null (stopped)
export async function mapLights(lights, pin, order, { next, numKeys, onStep = () => {} }) {
  const max = lights.max;
  const keyLed = new Array(SA.MAX_KEYS).fill(SA.NONE);
  const ledKey = []; // per LED: key or -1
  let i = 0, count = max;
  for (;;) {
    if (i >= max) { count = max; break; }
    const st = await lights.test({ ...pin, count: max, first: i, n: 1, rgb: MAP_COLOUR, order });
    if (st !== TEST.OK) throw new LightError("The keyboard stopped the light test.");
    onStep(i, ledKey);
    let a = await next(i);
    // the same key for two lights: ask again (onStep shows why)
    while (a?.key !== undefined && (a.key >= numKeys || (keyLed[a.key] !== SA.NONE && keyLed[a.key] !== i))) {
      onStep(i, ledKey, { taken: a.key });
      a = await next(i);
    }
    if (a.stop) { await lights.off(); return null; }
    if (a.end) { count = i; break; }
    if (a.back) {
      if (i > 0) {
        i--;
        if (ledKey[i] >= 0) keyLed[ledKey[i]] = SA.NONE;
        ledKey.length = i;
      }
      continue;
    }
    if (a.none) ledKey[i] = -1;
    else { ledKey[i] = a.key; keyLed[a.key] = i; }
    i++;
  }
  await lights.off();
  return { keyLed, count, ledKey: ledKey.slice(0, count) };
}

// The block from what was found (pin.bitbang: the bit-bang sender lit them,
// order bit 1). blk: the wiring block (decodeBlock)
export function buildLights(lights, { pin, order, mapped, blk, maxBrightness }) {
  const { points, flags } = ledLayout(blk.keyPos, mapped.keyLed, mapped.count, blk.keymap[0]);
  return encodeLight({
    dataPin: pin.dataPin, powerPin: pin.powerPin, powerMode: pin.powerMode, order, bitbang: !!pin.bitbang, count: mapped.count,
    maxBrightness: maxBrightness ?? (lights.maxBrightness || 255), keyLed: mapped.keyLed, points, flags,
  }, lights.max);
}

// The block for a board with a ready light map (map: at32maps.mjs), from its
// saved wiring -> { bytes, matched (keys with a light), count }
export function buildChipLights(map, { blk, wire = null, max }) {
  const found = readyLights(map, blk, wire);
  if (!found) throw new LightError(`This keyboard's keys are not where the ${map.name} has them, so Soul doesn't know its lights. Nothing was saved.`);
  const { count, chip, reg } = map.lights;
  const { points, flags } = ledLayout(blk.keyPos, found.keyLed, count, blk.keymap[0], found.wide);
  const bytes = encodeLight({
    dataPin: chip.dataPin, powerPin: chip.enablePin, powerMode: POWER.HIGH, count, maxBrightness: 255, keyLed: found.keyLed, points, flags,
    chip: { ...chip, reg },
  }, max);
  return { bytes, matched: found.matched, count };
}

// The wiring the key finder saved: { blk, wire } (finder: At32Finder)
export async function readWiring(finder, info) {
  const blk = decodeBlock(await finder.readBlock());
  const wire = info?.wireScan ? decodeWire(await finder.readWire()) : null;
  return { blk, wire };
}

// What the light search tried, in words (the lights report). pin: what
// findPin returned (its tries and probes, which sender lit the lights)
const MODE_NAME = { 0: "", 1: " pull-up", 2: " pull-down", 4: " push-pull low", 5: " push-pull high" };
const STATUS_NAME = ["ok", "refused", "data pin held by another chip (failed the drive check)", "push-pull refused (the power pin failed the drive check)"];
const level = (v) => (v === LEVEL_UNREAD || v === undefined ? "not read" : String(v));
// chip: the ready light map's chip (at32maps.mjs lights.chip) on such a board;
// seen: the owner's answer to Q_LIGHTS there (null: not asked)
export function lightsReport({ saInfo, light, chip = null, seen = null, pin = null, tries = pin?.tries || [], probes = pin?.probes || [], used = new Set(), lines = [] }) {
  const name = pinName, mode = MODE_NAME, st = STATUS_NAME;
  const sender = (b) => (b ? "bit-bang" : "spi");
  const ops = saInfo?.lightOps ?? (saInfo?.light ? 1 : 0);
  const infoLine = !light ? "light info: none"
    : !light.saved ? `light info: driver ${light.present ? "yes" : "no"} max ${light.max}: no block saved`
    : `light info: driver ${light.present ? "yes" : "no"} max ${light.max} saved yes data ${name(light.dataPin)} power ${name(light.powerPin)}${mode[light.powerMode] || ""} count ${light.count} order ${light.order ? "RGB" : "GRB"} sender ${sender(light.bitbang)} max brightness ${light.maxBrightness}`;
  if (chip) return [
    "Soul AT32 lights report",
    `date ${new Date().toISOString()}`,
    `soul at32 version ${saInfo?.version} INFO[28] ${ops} (${ops >= LIGHT_OPS.CHIP ? "can drive a light chip" : `can't drive a light chip: needs ${CHIP_VERSION}`})`,
    `light chip (ready light map): AW20216S, data in ${name(chip.dataPin)} clock ${name(chip.sckPin)} select ${name(chip.csPin)} enable ${name(chip.enablePin)} data out ${name(chip.misoPin)}, current ${chip.globalCurrent} scaling ${chip.scaling}`,
    `lights saved: ${light?.saved ? `yes, ${light.count} lights${light.chip ? "" : ", but not as a light chip"}` : "no"}`,
    `state: ${light ? `${STATE_NAME[light.state] ?? light.state} (${light.state})` : "not read"}`,
    `reason: ${light ? `${lightReason(light.reason)} (${light.reason})` : "not read"}`,
    `the chip answered: ${light?.answered === ANSWERED.YES ? "yes" : light?.answered === ANSWERED.NO ? "no" : "not known"}`,
    `the owner saw the lights come on: ${seen === null ? "not asked" : seen ? "yes" : "no"}`,
    `pins the key wiring uses: ${[...used].sort((a, b) => a - b).map(name).join(" ") || "none"}`,
    "log:",
    ...lines.map((l) => "  " + l),
    "",
  ].join("\n");
  let outcome = "result: not run";
  if (pin?.failed) outcome = `result: lights not found (${pin.failed === "held" ? "the data pin is held by another chip" : "no way tried lit them"})`;
  else if (pin) outcome = `result: lights came on with power ${name(pin.powerPin)}${mode[pin.powerMode] || ""}, ${sender(pin.bitbang)} sender, ${pin.n === 1 ? "one light" : `${pin.n} lights`}`;
  const switches = probes.filter(isRailSwitch);
  return [
    "Soul AT32 lights report",
    `date ${new Date().toISOString()}`,
    `soul at32 version ${saInfo?.version} light command ${saInfo?.light ? "yes" : "no"} (INFO[28] ${ops}: ${ops >= LIGHT_OPS.PROBE ? "probe and bit-bang sender" : ops ? "older light command, no probe" : "none"})`,
    infoLine,
    `pins the key wiring uses: ${[...used].sort((a, b) => a - b).map(name).join(" ") || "none"}`,
    outcome,
    pin && pin.alwaysOn !== null && pin.alwaysOn !== undefined ? `lights' supply always on (data pin high with no power pin): ${pin.alwaysOn ? "yes" : "no"}` : "lights' supply always on: not probed",
    `power switches found by the probe: ${switches.map((p) => name(p.powerPin) + (mode[p.powerMode] || "")).join(", ") || "none"}`,
    `probes (data PA10 read with its weak pull-up before / after the power pin; ${probes.length}):`,
    ...probes.map((p) => `  power ${name(p.powerPin)}${mode[p.powerMode] || ""}: before ${level(p.before)} after ${level(p.after)}: ${st[p.status] ?? p.status}${isRailSwitch(p) ? ", power switch" : ""}`),
    `tries (lights shown and asked; ${tries.length}):`,
    ...tries.map((t) => `  data PA10 power ${name(t.powerPin)}${mode[t.powerMode] || ""} ${sender(t.bitbang)}${t.n === undefined ? "" : t.n === 1 ? " one light" : ` ${t.n} lights`}: ${st[t.status] ?? t.status}${t.yes === undefined ? "" : t.yes ? ", lights came on" : ", no lights"}`),
    "log:",
    ...lines.map((l) => "  " + l),
    "",
  ].join("\n");
}
