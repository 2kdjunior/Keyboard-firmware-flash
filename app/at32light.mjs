// Soul AT32 lights: "Find the lights" for a keyboard the key finder has set
// up. Soul AT32 drives a WS2812 chain (data on PA10, sometimes behind a power
// switch pin) once it knows how the chain is wired; the program finds that
// out with the owner (which pin turns the lights on, which colour order, which
// light sits under which key) and saves it on the keyboard as a light block.
//
// Everything about the keyboard's light command and the light block's layout
// sits in this file (LIGHT_WIRE, LIGHT_OP, the block offsets), so a change on
// the firmware side is one edit here.
import { fnv1a } from "./boardpatch.mjs";
import { SA, ADC_PIN, decodeBlock } from "./at32block.mjs";
import { decodeWire } from "./at32wire.mjs";
import { KEYCODE } from "./at32layouts.mjs";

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
export const ORDER = { GRB: 0, RGB: 1 };
// op 1 status
export const TEST = { OK: 0, REFUSED: 1, DATA_HELD: 2, PUSH_PULL_REFUSED: 3 };
// QMK LED flags
export const LED_FLAG = { MODIFIER: 1, UNDERGLOW: 2, KEYLIGHT: 4 };

export const DATA_PIN = 10; // PA10
// Power switch pins to try (pin id = port * 16 + pin), in order: pins a
// RongYuan / Attack Shark board leaves free of its key wiring
export const POWER_PINS = [
  2 * 16 + 10, 2 * 16 + 11, 2 * 16 + 12, 2 * 16 + 13, // PC10..PC13
  16 + 13, 16 + 12, // PB13, PB12
  9, // PA9
  5 * 16 + 4, 5 * 16 + 5, 5 * 16 + 6, 5 * 16 + 7, // PF4..PF7
];
// How many tries (questions) the light pin search makes: the data pin alone,
// then this many power pins with the weak pull-up, then the weak pull-down
// (at most 12 questions); push-pull only after a separate yes
export const TRIES = { PULL_UP: 7, PULL_DOWN: 4, PUSH_PULL: 6 };
export const DIM_WHITE = [40, 40, 40];
export const MAP_COLOUR = [0, 160, 255];
export const RED = [200, 0, 0];

const u16 = (r, i) => r[i] | (r[i + 1] << 8);

//--------------------------------------------------------------------
// The light block (little endian, packed)
//--------------------------------------------------------------------
//   magic "SLIT" (4), version u8, data_pin u8, power_pin u8, power_mode u8,
//   order u8, count u8, max_brightness u8, key_led[SA_MAX_KEYS] u8 (LED per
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

// b: { dataPin, powerPin, powerMode, order, count, maxBrightness, keyLed[],
//      points[[x, y]] (one per LED), flags[] } ; max: the firmware's max LEDs
export function encodeLight(b, max) {
  const o = lightOffsets(max);
  const out = new Uint8Array(o.size);
  out.set(new TextEncoder().encode(LIGHT_MAGIC), L.magic);
  out[L.version] = LIGHT_VERSION;
  out[L.dataPin] = b.dataPin;
  out[L.powerPin] = b.powerPin ?? POWER.NONE;
  out[L.powerMode] = b.powerPin === POWER.NONE || b.powerPin === undefined ? 0 : b.powerMode;
  out[L.order] = b.order ?? ORDER.GRB;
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
  return out;
}

// max: the firmware's max LEDs (default: worked out from the size)
export function decodeLight(bytes, max) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (max === undefined) max = Math.floor((b.length - (L.keyLed + SA.MAX_KEYS) - 4) / 3);
  const o = lightOffsets(max);
  if (max < 0 || b.length < o.size || new TextDecoder().decode(b.slice(0, 4)) !== LIGHT_MAGIC) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    version: b[L.version], dataPin: b[L.dataPin], powerPin: b[L.powerPin], powerMode: b[L.powerMode], order: b[L.order],
    count: b[L.count], maxBrightness: b[L.maxBrightness], max,
    keyLed: [...b.slice(L.keyLed, L.keyLed + SA.MAX_KEYS)],
    points: [...Array(max).keys()].map((i) => [b[o.point + i * 2], b[o.point + i * 2 + 1]]),
    flags: [...b.slice(o.flags, o.flags + max)],
    checkOk: dv.getUint32(o.check, true) === fnv1a(b, o.check),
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
// key types (layer 0) -> { points: [[x, y]], flags: [] } for LEDs 0..count-1
export function ledLayout(keyPos, keyLed, count, codes = []) {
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

// The tries, in order: [{ powerPin, powerMode }]; usable: the pins INFO says
// Soul may use (empty: all of POWER_PINS)
export function lightTries(used = new Set(), usable = [], pushPull = false) {
  const pins = POWER_PINS.filter((p) => !used.has(p) && p !== DATA_PIN && (!usable.length || usable.includes(p)));
  if (pushPull)
    return [...pins.slice(0, 4).map((p) => ({ powerPin: p, powerMode: POWER.HIGH })), ...pins.slice(0, 2).map((p) => ({ powerPin: p, powerMode: POWER.LOW }))]
      .slice(0, TRIES.PUSH_PULL);
  return [
    { powerPin: POWER.NONE, powerMode: 0 },
    ...pins.slice(0, TRIES.PULL_UP).map((p) => ({ powerPin: p, powerMode: POWER.PULL_UP })),
    ...pins.slice(0, TRIES.PULL_DOWN).map((p) => ({ powerPin: p, powerMode: POWER.PULL_DOWN })),
  ];
}

// The Lighting page is there for a Soul AT32 keyboard once its lights are
// saved (saInfo: At32Finder.info(); light: At32Lights.info())
export const lightingAvailable = (saInfo, light) => !!(saInfo?.light && light?.present && light?.saved);

export class LightError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class At32Lights {
  // kb: anything with cmd(id, ...bytes) -> 64-byte reply (protocol.mjs Keyboard)
  // showMs: how long the lights are on before the question
  constructor(kb, { log = () => {}, pollMs = 40, showMs = 300, wire = LIGHT_WIRE } = {}) {
    this.kb = kb;
    this.showMs = showMs;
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

  async info() {
    const f = await this.op(LIGHT_OP.INFO);
    const i = { present: f[1] === 1, max: f[2], saved: f[3] === 1, dataPin: f[4], powerPin: f[5], powerMode: f[6], count: f[7], order: f[8], maxBrightness: f[9] };
    this.max = i.max;
    this.maxBrightness = i.maxBrightness;
    return i;
  }

  // Lights LEDs first..first+n-1 of count in one colour, the rest off
  async test({ dataPin = DATA_PIN, powerPin = POWER.NONE, powerMode = 0, count, first = 0, n, rgb = DIM_WHITE, order = ORDER.GRB }) {
    const f = await this.op(LIGHT_OP.TEST, dataPin, powerPin, powerPin === POWER.NONE ? 0 : powerMode, count, first, n, rgb[0], rgb[1], rgb[2], order);
    this.log(`light test data ${dataPin} power ${powerPin}/${powerMode} count ${count} first ${first} n ${n} rgb ${rgb.join(",")} order ${order}: ${f[1]}`);
    return f[1];
  }

  async off() { await this.op(LIGHT_OP.OFF); }

  async save(block) {
    for (let off = 0; off < block.length; off += 56) {
      const part = block.slice(off, off + 56);
      await this.op(LIGHT_OP.STAGE, off & 255, off >> 8, part.length, part);
    }
    const f = await this.op(LIGHT_OP.COMMIT);
    if (f[1]) throw new LightError(`The keyboard did not keep the lights (${f[1]}).`);
  }

  async readSaved() {
    const parts = [];
    let size = 1;
    for (let off = 0; off < size; ) {
      const f = await this.op(LIGHT_OP.READ, off & 255, off >> 8);
      size = u16(f, 1);
      if (!f[3]) break;
      parts.push(...f.slice(4, 4 + f[3]));
      off += f[3];
    }
    return new Uint8Array(parts);
  }

  async forget() { await this.op(LIGHT_OP.FORGET); }

  // Step 1: which pin turns the lights on. ask(text) -> true / false (the
  // owner's answer); askPushPull(text) -> true / false. Lights the first 128
  // (or max) in dim white for each try and asks.
  // -> { dataPin, powerPin, powerMode, tries } or { failed: why, tries }
  async findPin({ ask, askPushPull = () => false, used = new Set(), usable = [], progress = () => {} }) {
    if (!this.max) await this.info();
    const count = this.max, n = Math.min(128, count);
    const tries = [];
    const run = async (list, phase) => {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        progress(phase, i, list.length);
        const st = await this.test({ dataPin: DATA_PIN, ...t, count, first: 0, n, rgb: DIM_WHITE });
        const rec = { ...t, status: st };
        tries.push(rec);
        if (st === TEST.DATA_HELD) return { stop: "held" };
        if (st !== TEST.OK) continue;
        await sleep(this.showMs);
        let yes;
        try { yes = await ask("Did the keyboard's lights come on?"); } finally { await this.off(); }
        rec.yes = !!yes;
        if (yes) return { found: { dataPin: DATA_PIN, powerPin: t.powerPin, powerMode: t.powerPin === POWER.NONE ? 0 : t.powerMode } };
      }
      return null;
    };
    let r = await run(lightTries(used, usable), "weak");
    if (!r && await askPushPull("The lights did not come on yet.\n\nSome keyboards need Soul to switch the lights' power on firmly. Before it does, Soul checks each pin and leaves alone any pin another chip holds.\n\nTry that?"))
      r = await run(lightTries(used, usable, true), "firm");
    if (r?.found) return { ...r.found, tries };
    return { failed: r?.stop === "held" ? "held" : "none", tries };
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

// The block from what was found. blk: the wiring block (decodeBlock)
export function buildLights(lights, { pin, order, mapped, blk, maxBrightness }) {
  const { points, flags } = ledLayout(blk.keyPos, mapped.keyLed, mapped.count, blk.keymap[0]);
  return encodeLight({
    dataPin: pin.dataPin, powerPin: pin.powerPin, powerMode: pin.powerMode, order, count: mapped.count,
    maxBrightness: maxBrightness ?? (lights.maxBrightness || 255), keyLed: mapped.keyLed, points, flags,
  }, lights.max);
}

// The wiring the key finder saved: { blk, wire } (finder: At32Finder)
export async function readWiring(finder, info) {
  const blk = decodeBlock(await finder.readBlock());
  const wire = info?.wireScan ? decodeWire(await finder.readWire()) : null;
  return { blk, wire };
}

// What the light search tried, in words (the lights report)
export function lightsReport({ saInfo, light, tries = [], used = new Set(), lines = [] }) {
  const name = (p) => (p === POWER.NONE ? "none" : `P${"ABCDEF"[p >> 4]}${p & 15}`);
  const mode = { 0: "", 1: " pull-up", 2: " pull-down", 4: " push-pull low", 5: " push-pull high" };
  const st = ["ok", "refused", "data pin held by another chip", "push-pull refused"];
  return [
    "Soul AT32 lights report",
    `date ${new Date().toISOString()}`,
    `soul at32 version ${saInfo?.version} light command ${saInfo?.light ? "yes" : "no"}`,
    light ? `light info: driver ${light.present ? "yes" : "no"} max ${light.max} saved ${light.saved ? "yes" : "no"} data ${name(light.dataPin)} power ${name(light.powerPin)}${mode[light.powerMode] || ""} count ${light.count} order ${light.order} max brightness ${light.maxBrightness}` : "light info: none",
    `pins the key wiring uses: ${[...used].sort((a, b) => a - b).map(name).join(" ") || "none"}`,
    "tries:",
    ...tries.map((t) => `  data PA10 power ${name(t.powerPin)}${mode[t.powerMode] || ""}: ${st[t.status] ?? t.status}${t.yes === undefined ? "" : t.yes ? ", lights came on" : ", no lights"}`),
    "log:",
    ...lines.map((l) => "  " + l),
    "",
  ].join("\n");
}
