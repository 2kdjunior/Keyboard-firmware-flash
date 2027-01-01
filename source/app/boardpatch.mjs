// Fill in the board block of a prebuilt Soul V1 firmware for one keyboard
// (what app/boardread.mjs read out of that keyboard's stock firmware), and
// read a board block back (from a file, or from the keyboard over 0xCE).
//
// The block layout is fw/include/soul_board.h (packed). The firmware checks
// it again at power-up (soul_board_ok) and goes back to the MadLions updater
// if anything is off, so a damaged or wrong block never scans a key.

import { parseFirmware } from "./flasher.mjs";
import { qmkToHmk } from "./stock.mjs";
import { layoutOf, ROWS } from "./boardread.mjs";

export const MAX_KEYS = 75, MAX_COLS = 15, LAYERS = 4, NONE = 255;
const MAGIC = "SOULBRD1";

// [name, bytes, count] in struct order
const FIELDS = [
  ["magic", 1, 8], ["size", 2, 1], ["stock_pid", 2, 1], ["stock_boot", 2, 1],
  ["num_keys", 1, 1], ["num_cols", 1, 1], ["num_leds", 1, 1], ["bootmagic_key", 1, 1], ["caps_key", 1, 1],
  ["key_a", 1, 1], ["key_d", 1, 1], ["key_w", 1, 1], ["key_s", 1, 1],
  ["col_port", 1, MAX_COLS], ["col_pin", 1, MAX_COLS], ["row_channel", 1, ROWS],
  ["matrix", 1, MAX_COLS * ROWS], ["key_slot", 1, MAX_KEYS], ["key_led", 1, MAX_KEYS],
  ["led_matrix", 1, ROWS * MAX_COLS], ["led_point", 1, MAX_KEYS * 2], ["led_flag", 1, MAX_KEYS],
  ["keymap", 1, LAYERS * MAX_KEYS], ["key_pos", 1, MAX_KEYS * 3], ["name", 1, 32], ["check", 4, 1],
];
const OFF = {};
let size = 0;
for (const [n, b, c] of FIELDS) { OFF[n] = size; size += b * c; }
export const BLOCK_SIZE = size;
export const CHECK_AT = OFF.check;

export function fnv1a(bytes, end) {
  let h = 2166136261;
  for (let i = 0; i < end; i++) h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
  return h >>> 0;
}

function findBlock(image) {
  const m = new TextEncoder().encode(MAGIC);
  const hits = [];
  outer: for (let i = 0; i + BLOCK_SIZE <= image.length; i++) {
    for (let j = 0; j < 8; j++) if (image[i + j] !== m[j]) continue outer;
    hits.push(i);
  }
  return hits;
}

// Soul settings for each key, from what was read; throws on anything unusable
export function blockFromRead(read, board, name) {
  if (!read.ok) throw new Error("The stock firmware was not read cleanly: " + read.problems.join(" "));
  const n = read.numKeys, cols = read.numCols;
  if (n > MAX_KEYS || cols > MAX_COLS) throw new Error("Too many keys or columns for the Soul V1 firmware.");
  const b = new Uint8Array(BLOCK_SIZE);
  const put = (f, i, v) => { b[OFF[f] + i] = v; };
  b.set(new TextEncoder().encode(MAGIC), 0);
  const u16 = (f, v) => { b[OFF[f]] = v & 255; b[OFF[f] + 1] = v >> 8; };
  u16("size", BLOCK_SIZE);
  u16("stock_pid", read.ids.pid);
  u16("stock_boot", read.ids.boot);
  put("num_keys", 0, n);
  put("num_cols", 0, cols);
  put("num_leds", 0, n);
  const key = (k) => (k >= 0 && k < n ? k : NONE);
  put("bootmagic_key", 0, key(read.keys.esc));
  put("caps_key", 0, read.leds ? key(read.keys.caps) : NONE);
  put("key_a", 0, key(read.keys.a)); put("key_d", 0, key(read.keys.d));
  put("key_w", 0, key(read.keys.w)); put("key_s", 0, key(read.keys.s));
  read.cols.forEach((l, c) => { put("col_port", c, l.port); put("col_pin", c, l.pin); });
  read.rows.forEach((l, r) => put("row_channel", r, l.channel));
  b.fill(NONE, OFF.matrix, OFF.matrix + MAX_COLS * ROWS);
  b.fill(NONE, OFF.key_slot, OFF.key_slot + MAX_KEYS);
  b.fill(NONE, OFF.key_led, OFF.key_led + MAX_KEYS);
  b.fill(NONE, OFF.led_matrix, OFF.led_matrix + ROWS * MAX_COLS);
  read.slots.forEach((s, k) => {
    const r = Math.floor(s / cols), c = s % cols;
    put("matrix", c * ROWS + r, k);
    put("key_slot", k, s);
  });
  // Lights: our key -> the stock LED of that slot. Points from the key picture
  // when there is a Vial layout (even spacing), else the stock points.
  const layout = layoutOf(read);
  const pos = [];
  layout.forEach((row, y) => {
    let x = 0;
    for (const e of row) { x += e.x || 0; const w = e.w || 1; pos[e.key] = { x, y, w }; x += w; }
  });
  // Same spread as tools/gen_board.py: the right-most key centre is x = 224
  const width = Math.max(...pos.filter(Boolean).map((p) => p.x + p.w / 2));
  if (read.leds) {
    read.slots.forEach((s, k) => {
      const led = read.leds.matrix[Math.floor(s / cols)][s % cols];
      put("key_led", k, led);
      const p = pos[k];
      const pt = read.vial && p ? [Math.round(((p.x + p.w / 2) / width) * 224), p.y * 16] : read.leds.points ? read.leds.points[led] : [0, 0];
      put("led_point", led * 2, Math.min(224, pt[0])); put("led_point", led * 2 + 1, Math.min(64, pt[1]));
      put("led_flag", led, read.leds.flags[led]);
      put("led_matrix", Math.floor(s / cols) * MAX_COLS + (s % cols), led);
    });
  }
  // Keymap: base layer and Fn layer from the stock firmware; layers 2 and 3
  // (MadLions' Mac layers, which need a MadLions-only switch) left see-through.
  // Where the stock Fn layer has a MadLions-only code (lighting and so on) or
  // nothing, the key gets the Fn action the Soul 68 HE has on the same key
  // (Print Screen, Home/End, media keys, NKRO and so on).
  const fnExtra = new Map();
  if (board.defaultKeymap?.[1]) board.defaultKeymap[0].forEach((c, k) => { if (board.defaultKeymap[1][k] !== 1) fnExtra.set(c, board.defaultKeymap[1][k]); });
  const notes = [];
  for (let l = 0; l < LAYERS; l++) {
    const src = l < 2 ? read.keymap[l] : null;
    read.slots.forEach((s, k) => {
      let v = 1; // KC_TRANSPARENT
      if (src) {
        const t = qmkToHmk(src[s], board.moMin, LAYERS);
        if (t === null) {
          if (l === 0) notes.push(`Key ${k + 1}: its stock key code 0x${src[s].toString(16)} has no Soul match, so it does nothing until you set it.`);
          v = l === 0 ? 0 : 1;
        } else v = t;
      } else if (l === 0) v = 0;
      if (l === 1 && v === 1) {
        const baseCode = b[OFF.keymap + k];
        if (fnExtra.has(baseCode)) v = fnExtra.get(baseCode);
      }
      put("keymap", l * MAX_KEYS + k, v);
    });
  }
  for (let k = 0; k < n; k++) {
    const p = pos[k] || { x: 0, y: 0, w: 1 };
    put("key_pos", k * 3, Math.round(p.x * 4)); put("key_pos", k * 3 + 1, p.y); put("key_pos", k * 3 + 2, Math.round(p.w * 4));
  }
  b.set(new TextEncoder().encode(String(name).slice(0, 31)), OFF.name);
  const h = fnv1a(b, CHECK_AT);
  b[CHECK_AT] = h & 255; b[CHECK_AT + 1] = (h >>> 8) & 255; b[CHECK_AT + 2] = (h >>> 16) & 255; b[CHECK_AT + 3] = h >>> 24;
  return { block: b, notes };
}

const sum = (img) => { let s = 0; for (const x of img) s = (s + x) >>> 0; return s; };

// Updater file for one keyboard: the prebuilt Soul V1 file for its key count,
// with the block filled in and the keyboard's own USB IDs in the header
export function patchFirmware(genericFile, block) {
  const fw = parseFirmware(genericFile);
  const image = new Uint8Array(fw.image);
  const at = findBlock(image);
  if (at.length !== 1) throw new Error("This Soul file has no single board block in it.");
  const cur = image.subarray(at[0], at[0] + BLOCK_SIZE);
  const sizeHere = cur[OFF.size] | (cur[OFF.size + 1] << 8);
  if (sizeHere !== BLOCK_SIZE) throw new Error("This Soul file's board block is a different version from the program's.");
  if (cur[OFF.num_keys] !== block[OFF.num_keys] || cur[OFF.num_leds] !== block[OFF.num_leds])
    throw new Error(`This Soul file is built for ${cur[OFF.num_keys]} keys, the keyboard has ${block[OFF.num_keys]}.`);
  image.set(block, at[0]);
  const pid = block[OFF.stock_pid] | (block[OFF.stock_pid + 1] << 8);
  const boot = block[OFF.stock_boot] | (block[OFF.stock_boot + 1] << 8);
  const out = new Uint8Array(14 + image.length + 4);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0x373b); dv.setUint16(2, pid); dv.setUint16(4, 0x373b); dv.setUint16(6, boot);
  out[8] = genericFile[8]; out[9] = genericFile[9];
  dv.setUint32(10, image.length);
  out.set(image, 14);
  dv.setUint32(14 + image.length, (0x55555555 - sum(image)) >>> 0);
  parseFirmware(out); // same checks the installer makes
  return out;
}

// The block a Soul file was filled in with, or null
export function blockOf(file) {
  const { image } = parseFirmware(file), at = findBlock(image);
  return at.length === 1 ? image.slice(at[0], at[0] + BLOCK_SIZE) : null;
}

// Read a block back (from a patched image or from the keyboard) and check it
// the way the firmware does (soul_board_ok)
export function parseBlock(bytes) {
  const b = bytes;
  if (b.length < BLOCK_SIZE || new TextDecoder().decode(b.subarray(0, 8)) !== MAGIC) return null;
  const get = (f, i = 0) => b[OFF[f] + i];
  const arr = (f, len) => Array.from(b.subarray(OFF[f], OFF[f] + len));
  const n = get("num_keys"), cols = get("num_cols");
  const check = (b[CHECK_AT] | (b[CHECK_AT + 1] << 8) | (b[CHECK_AT + 2] << 16) | (b[CHECK_AT + 3] << 24)) >>> 0;
  const problems = [];
  if ((get("size") | (get("size", 1) << 8)) !== BLOCK_SIZE) problems.push("size");
  if (fnv1a(b, CHECK_AT) !== check) problems.push("check");
  if (!n || n > MAX_KEYS) problems.push("keys");
  if (!cols || cols > MAX_COLS) problems.push("columns");
  const keys = n > 0 && n <= MAX_KEYS ? n : 0;
  const seen = new Array(keys).fill(0);
  for (let c = 0; c < MAX_COLS; c++) for (let r = 0; r < ROWS; r++) {
    const k = get("matrix", c * ROWS + r);
    if (k === NONE) continue;
    if (k >= keys || c >= cols || seen[k]++) problems.push("matrix");
  }
  if (seen.some((s) => s !== 1)) problems.push("keys");
  const name = new TextDecoder().decode(b.subarray(OFF.name, OFF.name + 32)).replace(/\0.*$/s, "");
  const keymap = [];
  for (let l = 0; l < LAYERS; l++) keymap.push(arr("keymap", LAYERS * MAX_KEYS).slice(l * MAX_KEYS, l * MAX_KEYS + keys));
  const pos = [];
  for (let k = 0; k < keys; k++) pos.push({ x: get("key_pos", k * 3) / 4, y: get("key_pos", k * 3 + 1), w: get("key_pos", k * 3 + 2) / 4 || 1 });
  return {
    ok: problems.length === 0, problems, name, numKeys: n, numCols: cols,
    stockPid: get("stock_pid") | (get("stock_pid", 1) << 8), stockBoot: get("stock_boot") | (get("stock_boot", 1) << 8),
    keys: { esc: get("bootmagic_key"), caps: get("caps_key"), a: get("key_a"), d: get("key_d"), w: get("key_w"), s: get("key_s") },
    colPort: arr("col_port", cols), colPin: arr("col_pin", cols), rowChannel: arr("row_channel", ROWS),
    keySlot: arr("key_slot", keys), keyLed: arr("key_led", keys), keymap, pos,
  };
}

// The app's BOARD for a keyboard running the Soul V1 firmware
export function boardFromBlock(blk, base) {
  const rows = [];
  blk.pos.forEach((p, k) => { (rows[p.y] ||= []).push({ k, ...p }); });
  const layout = rows.filter(Boolean).map((row) => {
    row.sort((a, b) => a.x - b.x);
    let x = 0;
    return row.map((p) => {
      const e = { key: p.k };
      const gap = Math.round((p.x - x) * 100) / 100;
      if (gap > 0) e.x = gap;
      if (p.w !== 1) e.w = p.w;
      x = p.x + p.w;
      return e;
    });
  });
  const pairs = [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]].filter(([a, b]) => a < blk.numKeys && b < blk.numKeys);
  return {
    ...base, name: blk.name || "Soul V1 HE", numKeys: blk.numKeys, layout,
    defaultKeymap: blk.keymap, pairs, stockSlot: blk.keySlot, generic: true, stockPid: blk.stockPid,
  };
}
