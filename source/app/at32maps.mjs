// Ready-made key maps: boards whose wiring is already known, so nobody has
// to run the key finder on them (app/at32finder.mjs useMap, app/at32ui.mjs).
//
// ml-60: MadLions' 61-key Artery boards. Read from the MAD Light 60 HE's own
// stock firmware (10F6 v1.03, 2026-12-22: select pins PB3 PB4 PB5 driven at
// 0x0801282E, sensor pins at 0x0802AB50, key table at 0x0802AB74) and the same,
// key for key, as the open firmware that runs on the MAD60 HE V2 (Leiifa60-HE).
// A finder report from a real MAD Light 60 HE shows the same nine steady
// inputs and three select pins.
//
// mchose-turbo8k: read from MCHOSE's own firmware V1.14 for the Ace 68 Turbo 8K
// (docs/NATIONS.md): its ADC sequences and its table of default keys. Not
// tried on a real one.
import { ADC_PIN, FLAG, SA, pinName, site, siteStep, siteAddr, siteInput } from "./at32block.mjs";
import { shapeKeys } from "./at32layouts.mjs";
import { SRC, STAGE, splitSite } from "./at32wire.mjs";

const PB = (n) => 16 + n, PC = (n) => 32 + n;
const _ = null;

export const READY_MAPS = [
  {
    id: "ml-60", vendor: 1, name: "MAD Light 60 HE", models: "MAD Light 60 HE or MAD60 HE V2 (61 keys)",
    pids: [0x10f6, 0x1120, 0x1121, 0x1122, 0x11c2],
    shape: "60fn", addr: [PB(3), PB(4), PB(5)],
    // PB1 PC5 PA0 PA1 PA2 PA3 PA5 PA6 PA7
    inputs: [9, 15, 0, 1, 2, 3, 5, 6, 7],
    // One line per select address (PB3 = 1, PB4 = 2, PB5 = 4), one key per
    // input, as [row, column] of the stock key table; _ = nothing there
    table: [
      [_, [2, 1], [2, 3], [2, 5], _, [2, 8], [2, 10], [3, 12], [4, 11]],
      [[0, 0], [1, 1], [1, 3], [1, 5], [0, 7], [1, 8], [1, 10], _, [4, 12]],
      [[1, 0], [0, 1], [0, 3], [0, 5], [1, 7], [0, 8], [0, 10], _, _],
      [[2, 0], [4, 2], [3, 4], [3, 6], [4, 6], [3, 9], [3, 11], [4, 10], [3, 13]],
      [[3, 1], [1, 2], [1, 4], [1, 6], _, [1, 9], [1, 11], [1, 12], _],
      [_, [2, 2], [2, 4], [2, 6], [3, 8], [2, 9], [4, 9], _, [2, 13]],
      [[4, 0], [0, 2], [0, 4], [0, 6], _, [0, 9], [0, 11], [0, 12], [1, 13]],
      [[4, 1], [3, 3], [3, 5], [3, 7], [2, 7], [3, 10], [2, 11], _, [0, 13]],
    ],
    // What a sensor may read at rest and pressed (the stock firmware throws
    // anything else away)
    min: 500, max: 3800,
    // Pressed before anything is written: together they need every select pin
    // low once and high once
    check: ["A", "O", "Space", "Backspace"],
    // Its lights: an AW20216S LED driver chip on SPI3, from the same stock
    // firmware (pins at 0x08021A2C..30 and 0x08012304, light of each key place
    // at 0x0802C25C, registers of each light at 0x0802B388). The open firmware
    // for the MAD60 HE V2 has the same registers for all 61 keys.
    lights: {
      count: 65,
      chip: { kind: 1, dataPin: PC(12), enablePin: PC(9), csPin: PC(8), sckPin: PC(10), misoPin: PC(11), globalCurrent: 80, scaling: 200 },
      // The light under each place of the stock key table [row][column]
      led: [
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
        [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27],
        [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, _, 40],
        [_, 41, _, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52],
        [53, 54, 55, _, _, _, 58, _, _, 61, 62, 63, 64, _],
      ],
      // Space has five lights in a row, its own in the middle
      wide: [{ at: [4, 6], leds: [56, 57, 58, 59, 60] }],
      // The chip's brightness registers of each light: [red, green, blue]
      reg: [
        [119, 118, 117], [83, 82, 81], [47, 46, 45], [11, 10, 9], [29, 28, 27], [65, 64, 63], [101, 100, 99],
        [137, 136, 135], [173, 172, 171], [209, 208, 207], [191, 190, 189], [155, 154, 153], [113, 111, 112], [23, 21, 22],
        [122, 120, 121], [86, 84, 85], [50, 48, 49], [14, 12, 13], [32, 30, 31], [68, 66, 67], [104, 102, 103],
        [140, 138, 139], [176, 174, 175], [212, 210, 211], [194, 192, 193], [158, 156, 157], [77, 75, 76], [41, 39, 40],
        [116, 114, 115], [80, 78, 79], [44, 42, 43], [8, 6, 7], [26, 24, 25], [62, 60, 61], [98, 96, 97],
        [134, 132, 133], [170, 168, 169], [206, 204, 205], [188, 186, 187], [152, 150, 151], [5, 3, 4], [110, 109, 108],
        [38, 37, 36], [2, 1, 0], [20, 19, 18], [56, 55, 54], [92, 91, 90], [128, 127, 126], [164, 163, 162],
        [200, 199, 198], [182, 181, 180], [146, 145, 144], [59, 57, 58], [125, 124, 123], [89, 88, 87], [53, 52, 51],
        [17, 16, 15], [35, 34, 33], [107, 106, 105], [143, 142, 141], [179, 178, 177], [215, 214, 213], [197, 196, 195],
        [161, 160, 159], [71, 70, 69],
      ],
    },
  },
  {
    id: "mchose-turbo8k", vendor: 0x20, board: 1, name: "MCHOSE Ace 68 Turbo 8K", models: "MCHOSE Ace 68 Turbo, the 8K version (68 keys)",
    pids: [0x3028],
    // The third select is not a pin of the keyboard: Soul N32H keeps the inputs
    // that do not fit in 16 channels behind it (fw/src/hardware/n32h48x/
    // soul_n32h_hw.c N32H_BANK). S, A, D and W have inputs of their own.
    shape: "65ins", addr: [PB(3), PB(4), PB(5)],
    inputs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    table: [
      [[1, 3], [1, 1], [3, 0], [0, 13], [2, 13], [2, 9], [4, 5], [3, 9], [2, 7], [0, 11], [1, 8], [3, 4], [4, 0], [4, 9], [1, 6], [1, 5]],
      [[0, 2], _, [0, 0], [0, 12], [1, 13], [3, 10], [2, 12], [3, 8], [3, 7], [1, 9], [0, 8], [3, 3], [4, 2], [4, 7], [2, 5], [0, 5]],
      [[1, 4], [3, 1], [2, 0], [1, 12], [3, 13], [2, 10], [3, 11], [2, 8], [3, 6], [1, 10], [1, 7], [3, 2], [0, 14], [3, 12], [2, 6], [2, 4]],
      [[0, 4], [0, 1], [1, 0], [1, 11], [1, 14], [2, 11], [4, 6], [4, 4], [4, 3], [0, 10], [0, 9], [3, 5], [4, 1], [4, 8], [0, 7], [0, 6]],
      [[2, 2], [2, 1], [2, 3], [1, 2], [0, 3], _, _, _, _, _, _, _, _, _, _, _],
      [], [], [],
    ],
    // The same sensors on the same chip in a Magger60 HE rest at 3100 to 3450
    // and read 1800 to 2400 pressed (open-magger60); an input with no sensor
    // gives 1360. Not measured on a Turbo
    min: 1500, max: 4000,
    check: ["Q", "Esc", "Caps", "Space", "W"],
  },
];

// board: which keyboard, where one Soul file runs on several (INFO byte 30)
export const readyMapFor = (info) => READY_MAPS.find((m) => info.vendor && m.vendor === info.vendor && (m.board || 0) === (info.board || 0)) || null;

// The scan plan of a map, weak pulls (the finder drives the pins only once
// they pass the safety check)
export const mapPlan = (m) => ({
  numSteps: 1, flags: FLAG.WEAK, settleUs: 30, stepUs: 30, holdLevel: 0,
  addr: [...m.addr], hold: [], clock: SA.NONE, reset: SA.NONE, data: SA.NONE, latch: SA.NONE, inputs: [...m.inputs],
});

// The keys of a map in its shape's order, each with its place. The stock
// table's rows and columns run in the same order as the shape's keys.
export function mapKeys(m) {
  const places = [];
  m.table.forEach((line, addr) => line.forEach((rc, input) => { if (rc) places.push({ rc, site: site(0, addr, input) }); }));
  places.sort((a, b) => a.rc[0] - b.rc[0] || a.rc[1] - b.rc[1]);
  const keys = shapeKeys(m.shape);
  if (keys.length !== places.length || keys.some((k, i) => k.y !== places[i].rc[0]))
    throw new Error(`key map ${m.id} does not fit its shape`);
  return keys.map((k, i) => ({ ...k, site: places[i].site }));
}

export const describeMap = (m) => `${m.inputs.map((c) => pinName(ADC_PIN[c])).join(" ")}, select ${m.addr.map(pinName).join(" ")}`;

//--------------------------------------------------------------------
// The lights of a map
//--------------------------------------------------------------------
// Fewer keys than this in the map's places: another board's wiring
export const MIN_LIGHT_KEYS = 50;

// Where a saved key is read, whatever order the saved wiring lists its pins
// and inputs in: { level: Map(select pin -> 0 / 1), ch: ADC channel }, null
// when it is not a board of plain select pins
function placeOf(k, blk, wire) {
  if (blk.scan?.wire) {
    const st = wire?.stages?.[0];
    if (!wire || wire.stages.length !== 1 || st.kind !== STAGE.BINARY || wire.src.kind !== SRC.ADC || wire.keySite[k] === undefined) return null;
    const { states, input } = splitSite(wire, wire.keySite[k]);
    return { level: new Map(st.pins.map((p, i) => [p, (states[0] >> i) & 1])), ch: wire.src.ch[input] };
  }
  const s = blk.scan, at = blk.keySite[k];
  if (!s || s.flags & FLAG.ONE_HOT || siteStep(at)) return null;
  return { level: new Map(s.addr.map((p, i) => [p, (siteAddr(at) >> i) & 1])), ch: s.inputs[siteInput(at)] };
}

// The stock key place [row, column] of each saved Soul key, null = not one of
// the map's. blk: decodeBlock() of the wiring block; wire: decodeWire() of the
// SOULWIRE block when the scan comes from it
export function mapPlaces(m, blk, wire = null) {
  return Array.from({ length: blk.numKeys }, (_u, k) => {
    const p = placeOf(k, blk, wire);
    if (!p || m.addr.some((pin) => !p.level.has(pin))) return null;
    const addr = m.addr.reduce((a, pin, i) => a | (p.level.get(pin) << i), 0), input = m.inputs.indexOf(p.ch);
    return (input >= 0 && m.table[addr][input]) || null;
  });
}

// The map's lights on this keyboard: { keyLed[SA.MAX_KEYS], matched (keys with
// a light), wide: [{ key, leds }] }, null when the map has no lights or the
// saved wiring is another board's
export function readyLights(m, blk, wire = null) {
  if (!m?.lights) return null;
  const keyLed = new Array(SA.MAX_KEYS).fill(SA.NONE), wide = [];
  let matched = 0;
  mapPlaces(m, blk, wire).forEach((rc, k) => {
    const led = rc && m.lights.led[rc[0]][rc[1]];
    if (led === null || led === undefined) return;
    keyLed[k] = led;
    matched++;
    const w = m.lights.wide.find((x) => x.at[0] === rc[0] && x.at[1] === rc[1]);
    if (w) wide.push({ key: k, leds: w.leds });
  });
  return matched < MIN_LIGHT_KEYS ? null : { keyLed, matched, wide };
}
