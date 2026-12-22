// Ready-made key maps: boards whose wiring is already known, so nobody has
// to run the key finder on them (app/at32finder.mjs useMap, app/at32ui.mjs).
//
// ml-60: MadLions' 61-key Artery boards. Read from the MAD Light 60 HE's own
// stock firmware (10F6 v1.03, 2026-12-22: select pins PB3 PB4 PB5 driven at
// 0x0801282E, sensor pins at 0x0802AB50, key table at 0x0802AB74) and the same,
// key for key, as the open firmware that runs on the MAD60 HE V2 (Leiifa60-HE).
// A finder report from a real MAD Light 60 HE shows the same nine steady
// inputs and three select pins.
import { ADC_PIN, FLAG, SA, pinName, site } from "./at32block.mjs";
import { shapeKeys } from "./at32layouts.mjs";

const PB = (n) => 16 + n;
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
  },
];

export const readyMapFor = (info) => READY_MAPS.find((m) => m.vendor === info.vendor && info.vendor) || null;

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
