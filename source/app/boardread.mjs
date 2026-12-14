// Read a MadLions V1 keyboard's wiring, lights and layout out of its own stock
// firmware file, so the Soul V1 firmware can be set up for it without anyone
// compiling anything (Soul HE 2.6.0, "auto-build").
//
// The V1 stock firmware (vial-qmk on ChibiOS, APM32F405, app at 0x08020000)
// keeps, as plain tables in flash:
//   - the matrix pins: ChibiOS ioline_t words (GPIO port base | pin number),
//     the column outputs then the 5 sensor rows (ADC inputs);
//   - the ADC conversion group (ChibiOS ADCConversionGroup), whose SQR
//     registers give the order the rows are sampled in;
//   - the default keymap: 16-bit QMK keycodes, rows x columns per layer;
//   - g_led_config: the LED of every matrix slot (255 = none), then each
//     LED's x/y point and flags;
//   - the Vial definition (xz-compressed JSON): matrix size and key layout.
// Each table is found by its shape, and every table is checked against the
// others. Anything missing, doubled or disagreeing -> problems[], and the
// program refuses to build. Read-only: nothing here talks to a keyboard.

import { parseFirmware, BASE } from "./flasher.mjs";
import { xzDecode, findXz } from "./xz.mjs";

export const ROWS = 5;
const PORTS = "ABCDEFGHI";
const GPIO_BASE = 0x40020000;
// ADC123 channel of each analog-capable pin on the APM32F405 / STM32F405
const ADC_CH = { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5, A6: 6, A7: 7, B0: 8, B1: 9,
  C0: 10, C1: 11, C2: 12, C3: 13, C4: 14, C5: 15 };
// Never a matrix line on a V1 board: SWD, USB, the LED data line, the crystal
const RESERVED = new Set(["A13", "A14", "B14", "B15", "C9", "H0", "H1"]);

const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const hex = (v, n = 4) => "0x" + v.toString(16).toUpperCase().padStart(n, "0");

function ioline(w) {
  const port = (w & ~0xf) >>> 0;
  if (port < GPIO_BASE || port > GPIO_BASE + 0x400 * 8 || (port - GPIO_BASE) % 0x400) return null;
  const p = (port - GPIO_BASE) / 0x400;
  return { port: p, pin: w & 0xf, name: PORTS[p] + (w & 0xf) };
}

// Runs of 3+ ioline words (4-byte aligned)
function iolineRuns(img) {
  const runs = [];
  for (let i = 0; i + 4 <= img.length;) {
    const names = [];
    let j = i;
    while (j + 4 <= img.length) {
      const l = ioline(le32(img, j));
      if (!l) break;
      names.push(l);
      j += 4;
    }
    if (names.length >= 3) { runs.push({ at: BASE + i, lines: names }); i = j; } else i += 4;
  }
  return runs;
}

// Matrix pins: a run of N column outputs (not analog) then 5 analog rows
function findPins(img, problems) {
  const found = [];
  for (const run of iolineRuns(img)) {
    const L = run.lines;
    for (let start = 0; start < L.length; start++) {
      for (let n = 8; n <= 15 && start + n + ROWS <= L.length; n++) {
        const cols = L.slice(start, start + n), rows = L.slice(start + n, start + n + ROWS);
        if (cols.some((l) => ADC_CH[l.name] !== undefined)) continue;
        if (rows.some((l) => ADC_CH[l.name] === undefined)) continue;
        // the run must end there (or go on with something that is not a pin of ours)
        if (start + n + ROWS !== L.length && ADC_CH[L[start + n + ROWS].name] !== undefined) continue;
        if (start > 0 && ADC_CH[L[start - 1].name] === undefined) continue; // a longer column list
        found.push({ at: run.at + start * 4, cols, rows });
      }
    }
  }
  if (found.length === 0) problems.push("Could not find the key wiring table (column and row pins) in this firmware.");
  if (found.length > 1) problems.push(`Found ${found.length} possible key wiring tables, so it is not clear which one is real.`);
  return found.length === 1 ? found[0] : null;
}

// ChibiOS STM32 ADCConversionGroup: circular, num_channels(u16), end_cb,
// error_cb, cr1, cr2, smpr1, smpr2, htr(u16), ltr(u16), sqr1, sqr2, sqr3
function findAdcGroups(img) {
  const out = [];
  for (let i = 0; i + 44 <= img.length; i += 4) {
    if (img[i] > 1 || img[i + 1] !== 0) continue;
    const n = le16(img, i + 2);
    if (n < ROWS || n > 16) continue;
    const cb = le32(img, i + 4);
    if (!(cb & 1) || cb < BASE || cb >= BASE + img.length) continue;
    const sqr1 = le32(img, i + 32), sqr2 = le32(img, i + 36), sqr3 = le32(img, i + 40);
    if (sqr1 & 0xff000000 || sqr2 & 0xc0000000 || sqr3 & 0xc0000000) continue;
    const seq = [];
    for (let k = 0; k < n; k++) {
      const reg = k < 6 ? sqr3 : k < 12 ? sqr2 : sqr1;
      seq.push((reg >>> (5 * (k % 6))) & 0x1f);
    }
    if (seq.some((c) => c > 18)) continue;
    out.push({ at: BASE + i, seq });
  }
  return out;
}

const isLetter = (c) => c >= 0x04 && c <= 0x1d;
const isDigit = (c) => c >= 0x1e && c <= 0x27;
// A QMK keycode a stock keymap can hold
const plausible = (c) => c <= 0xff || (c >= 0x0100 && c <= 0x7fff);

// The base layer: rows x cols little-endian u16 with every letter and digit once
function findKeymap(img, cols, problems) {
  const size = ROWS * cols;
  const hits = [];
  for (let i = 0; i + size * 2 <= img.length; i += 2) {
    if (le16(img, i) !== 0x29) continue; // Esc in the top-left slot
    const layer = [];
    for (let s = 0; s < size; s++) layer.push(le16(img, i + s * 2));
    if (!layer.every(plausible)) continue;
    const letters = new Set(layer.filter(isLetter)), digits = new Set(layer.filter(isDigit));
    if (letters.size !== 26 || digits.size !== 10) continue;
    if (layer.filter(isLetter).length !== 26 || layer.filter(isDigit).length !== 10) continue;
    hits.push({ at: i, layer });
  }
  if (hits.length === 0) { problems.push("Could not find the keyboard's default key layout in this firmware."); return null; }
  // Layers follow the base layer; stop at the first that does not look like one
  const layers = [hits[0].layer];
  for (let l = 1; l < 4; l++) {
    const at = hits[0].at + l * size * 2;
    if (at + size * 2 > img.length) break;
    const layer = [];
    for (let s = 0; s < size; s++) layer.push(le16(img, at + s * 2));
    if (!layer.every(plausible)) break;
    // an empty slot stays empty on every layer
    if (layer.some((c, s) => c !== 0 && layers[0][s] === 0)) break;
    layers.push(layer);
  }
  // Another full layer elsewhere (not one of these layers, e.g. a Mac base
  // layer) must be the same layout, or it is not clear which one is real
  const inside = (h) => h.at > hits[0].at && (h.at - hits[0].at) % (size * 2) === 0 && (h.at - hits[0].at) / (size * 2) < layers.length;
  const slotsOf = (l) => l.map((c) => (c ? 1 : 0)).join("");
  for (const h of hits.slice(1)) {
    if (inside(h)) continue;
    if (slotsOf(h.layer) !== slotsOf(layers[0])) {
      problems.push("Found more than one different default key layout, so it is not clear which one is real.");
      return null;
    }
  }
  return { at: BASE + hits[0].at, layers, copies: hits.length };
}

// g_led_config: matrix[rows][cols] of LED numbers (255 = none), then points, flags
function findLeds(img, cols, slots, problems, notes) {
  const size = ROWS * cols, n = slots.length;
  const hits = [];
  for (let i = 0; i + size + n * 3 <= img.length; i++) {
    let good = true;
    const seen = new Set();
    for (let s = 0; s < size && good; s++) {
      const v = img[i + s];
      const used = slots.includes(s);
      if (v === 255) { if (used) good = false; continue; }
      if (!used || v >= n || seen.has(v)) good = false;
      seen.add(v);
    }
    if (!good || seen.size !== n) continue;
    const points = [], flags = [];
    for (let k = 0; k < n; k++) points.push([img[i + size + k * 2], img[i + size + k * 2 + 1]]);
    for (let k = 0; k < n; k++) flags.push(img[i + size + n * 2 + k]);
    const pointsOk = points.every(([x, y]) => x <= 224 && y <= 64);
    hits.push({ at: BASE + i, matrix: Array.from({ length: ROWS }, (_, r) => Array.from(img.subarray(i + r * cols, i + (r + 1) * cols))), points: pointsOk ? points : null, flags });
  }
  if (hits.length !== 1) {
    notes.push(hits.length === 0
      ? "Could not find the lighting table: the keys will work, the lights stay off."
      : "Found more than one lighting table: the keys will work, the lights stay off.");
    return null;
  }
  return hits[0];
}

// Vial definition -> key positions by matrix slot
function readVial(img, cols, notes) {
  const at = findXz(img);
  if (at < 0) { notes.push("This firmware has no Vial layout inside, so the key picture is a best guess."); return null; }
  let vial;
  try {
    vial = JSON.parse(new TextDecoder().decode(xzDecode(img, at, 1 << 20)));
  } catch (e) {
    notes.push(`Could not read the Vial layout inside this firmware (${e.message}); the key picture is a best guess.`);
    return null;
  }
  const keys = [];
  let y = 0;
  for (const row of vial?.layouts?.keymap || []) {
    let x = 0, w = 1, h = 1, rowKeys = [];
    for (const item of row) {
      if (item && typeof item === "object") {
        x += item.x || 0; y += item.y || 0;
        if (item.w) w = item.w;
        if (item.h) h = item.h;
        continue;
      }
      const lines = String(item).split("\n");
      const m = /^(\d+),(\d+)$/.exec(lines[0]);
      const opt = /^(\d+),(\d+)$/.exec(lines[3] || "");
      if (m && (!opt || opt[2] === "0")) rowKeys.push({ r: +m[1], c: +m[2], x, y, w, h });
      x += w; w = 1; h = 1;
    }
    keys.push(...rowKeys);
    y += 1;
  }
  return { at: BASE + at, matrix: vial.matrix, name: vial.name || "", keys };
}

// Widths when there is no Vial layout: from what the key is
const GUESS_W = { 0x2a: 2, 0x2b: 1.5, 0x31: 1.5, 0x39: 1.75, 0x28: 2.25, 0xe1: 2.25, 0xe5: 1.75, 0x2c: 6.25, 0xe0: 1.25, 0xe3: 1.25, 0xe2: 1.25 };

export function readStockBoard(bytes) {
  const problems = [], notes = [];
  let fw;
  try { fw = parseFirmware(bytes); } catch (e) { return { ok: false, problems: [e.message], notes }; }
  const img = fw.image;
  const ids = { vid: fw.normal[0], pid: fw.normal[1], bootVid: fw.boot[0], boot: fw.boot[1] };
  if (ids.vid !== 0x373b) problems.push(`This file is for USB maker ${hex(ids.vid)}, not MadLions.`);
  // The Soul firmware goes back to update mode the MadLions V1 way: a flag at
  // 0x2001FFFC that the bootloader reads. The stock program must use it too.
  let flag = false;
  for (let i = 0; i + 4 <= img.length && !flag; i += 4) flag = img[i] === 0xfc && img[i + 1] === 0xff && img[i + 2] === 0x01 && img[i + 3] === 0x20;
  if (!flag) problems.push("Could not find the MadLions way back to update mode (the flag at 0x2001FFFC) in this firmware, so the Soul firmware might not be able to return to the updater on this keyboard.");

  const pins = findPins(img, problems);
  const cols = pins ? pins.cols.length : 0;
  if (pins) {
    const all = [...pins.cols, ...pins.rows].map((l) => l.name);
    if (new Set(all).size !== all.length) problems.push("A pin is used twice in the key wiring table.");
    const bad = all.filter((p) => RESERVED.has(p));
    if (bad.length) problems.push(`The key wiring table uses pins the Soul firmware keeps for other things (${bad.map((p) => "P" + p).join(", ")}).`);
    if (pins.cols.some((l) => l.port > 3)) problems.push("A column pin is on a port the Soul V1 firmware does not drive.");
    // Rows must be sampled in table order
    const rowCh = pins.rows.map((l) => ADC_CH[l.name]);
    const groups = findAdcGroups(img).filter((g) => {
      const order = g.seq.filter((c) => rowCh.includes(c));
      return order.length === ROWS && new Set(order).size === ROWS;
    });
    if (groups.length === 0) problems.push("Could not find how the sensor rows are read (the ADC table), so the row order cannot be checked.");
    else {
      const orders = new Set(groups.map((g) => g.seq.filter((c) => rowCh.includes(c)).join(",")));
      if (orders.size > 1) problems.push("The firmware reads the sensor rows in more than one order.");
      else if ([...orders][0] !== rowCh.join(",")) problems.push(`The row pins (${pins.rows.map((l) => "P" + l.name).join(" ")}) and the order they are read in (ADC channels ${[...orders][0]}) disagree.`);
    }
  }

  const km = cols ? findKeymap(img, cols, problems) : null;
  const slots = km ? km.layers[0].map((c, s) => (c ? s : -1)).filter((s) => s >= 0) : [];
  if (km && (slots.length < 40 || slots.length > 75)) problems.push(`The layout has ${slots.length} keys, which does not look like a MadLions V1 keyboard.`);

  const vial = cols ? readVial(img, cols, notes) : null;
  if (vial) {
    if (vial.matrix?.rows !== ROWS || vial.matrix?.cols !== cols) problems.push(`The Vial layout says the matrix is ${vial.matrix?.rows} x ${vial.matrix?.cols}, the wiring table says ${ROWS} x ${cols}.`);
    const vs = new Set(vial.keys.map((k) => k.r * cols + k.c));
    if (km && (vs.size !== slots.length || slots.some((s) => !vs.has(s)))) problems.push("The Vial layout and the default key layout disagree on which keys exist.");
  }

  const leds = km ? findLeds(img, cols, slots, problems, notes) : null;
  const find = (code) => {
    const s = km ? km.layers[0].indexOf(code) : -1;
    return s < 0 ? -1 : slots.indexOf(s);
  };
  const esc = find(0x29);
  if (km && esc < 0) problems.push("The layout has no Esc key, which the Soul firmware uses as its way back to the updater.");
  const wasd = { a: find(0x04), d: find(0x07), w: find(0x1a), s: find(0x16) };

  const ok = problems.length === 0 && !!pins && !!km;
  return {
    ok, problems, notes, ids, version: fw.version, imageSize: img.length,
    numCols: cols, numKeys: slots.length, slots,
    cols: pins?.cols || [], rows: pins?.rows.map((l) => ({ ...l, channel: ADC_CH[l.name] })) || [],
    keymap: km?.layers || [], leds, vial,
    keys: { esc, caps: find(0x39), ...wasd },
    where: { pins: pins?.at, keymap: km?.at, leds: leds?.at, vial: vial?.at },
    guessWidth: (code) => GUESS_W[code] || 1,
  };
}

// Key picture rows (the app's BOARD.layout shape) for a read board
export function layoutOf(read) {
  const { slots, numCols } = read;
  const keyOf = new Map(slots.map((s, k) => [s, k]));
  if (read.vial) {
    const rows = new Map();
    for (const k of read.vial.keys) {
      const row = Math.round(k.y);
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(k);
    }
    return [...rows.keys()].sort((a, b) => a - b).map((r) => {
      const list = rows.get(r).sort((a, b) => a.x - b.x);
      let x = 0;
      return list.map((k) => {
        const e = { key: keyOf.get(k.r * numCols + k.c) };
        const gap = Math.round((k.x - x) * 100) / 100;
        if (gap > 0) e.x = gap;
        if (k.w !== 1) e.w = k.w;
        x = k.x + k.w;
        return e;
      });
    });
  }
  const rows = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < numCols; c++) {
      const s = r * numCols + c;
      if (!keyOf.has(s)) continue;
      const w = read.guessWidth(read.keymap[0][s]);
      row.push(w !== 1 ? { key: keyOf.get(s), w } : { key: keyOf.get(s) });
    }
    if (row.length) rows.push(row);
  }
  return rows;
}
