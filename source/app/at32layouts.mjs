// Keyboard shapes for the key finder: the order it asks for keys in, what
// each key types (layer 0), its Fn layer (layer 1) and where it is drawn.
// ANSI. A key the board does not have is skipped; a key the list does not
// have can be added at the end and set in the keymap page later.
import { BOARD } from "./board.js";

const KC = Object.fromEntries(BOARD.keycodes);
const MO1 = (BOARD.moMin || 192) + 1;

// "label:KEYCODE:width" (width in keys, default 1); "_w" = a gap of w keys
const ROW = {
  fnRow: "Esc:KC_ESCAPE _1 F1:KC_F1 F2:KC_F2 F3:KC_F3 F4:KC_F4 _0.5 F5:KC_F5 F6:KC_F6 F7:KC_F7 F8:KC_F8 _0.5 F9:KC_F9 F10:KC_F10 F11:KC_F11 F12:KC_F12",
  num: "`:KC_GRAVE 1:KC_1 2:KC_2 3:KC_3 4:KC_4 5:KC_5 6:KC_6 7:KC_7 8:KC_8 9:KC_9 0:KC_0 -:KC_MINUS =:KC_EQUAL Backspace:KC_BACKSPACE:2",
  num60: "Esc:KC_ESCAPE 1:KC_1 2:KC_2 3:KC_3 4:KC_4 5:KC_5 6:KC_6 7:KC_7 8:KC_8 9:KC_9 0:KC_0 -:KC_MINUS =:KC_EQUAL Backspace:KC_BACKSPACE:2",
  tab: "Tab:KC_TAB:1.5 Q:KC_Q W:KC_W E:KC_E R:KC_R T:KC_T Y:KC_Y U:KC_U I:KC_I O:KC_O P:KC_P [:KC_LEFT_BRACKET ]:KC_RIGHT_BRACKET \\:KC_BACKSLASH:1.5",
  caps: "Caps:KC_CAPS_LOCK:1.75 A:KC_A S:KC_S D:KC_D F:KC_F G:KC_G H:KC_H J:KC_J K:KC_K L:KC_L ;:KC_SEMICOLON ':KC_QUOTE Enter:KC_ENTER:2.25",
  shift: "Shift:KC_LEFT_SHIFT:2.25 Z:KC_Z X:KC_X C:KC_C V:KC_V B:KC_B N:KC_N M:KC_M ,:KC_COMMA .:KC_DOT /:KC_SLASH",
  bottom: "Ctrl:KC_LEFT_CTRL:1.25 Win:KC_LEFT_GUI:1.25 Alt:KC_LEFT_ALT:1.25 Space:KC_SPACE:6.25",
};

function parse(row, y, x0 = 0) {
  const keys = [];
  let x = x0;
  for (const t of row.split(" ")) {
    if (t.startsWith("_")) { x += Number(t.slice(1)); continue; }
    const m = t.match(/^(.*?):(KC_[A-Z0-9_]+|FN)(?::([\d.]+))?$/);
    const [label, code, w] = [m[1], m[2], Number(m[3] || 1)];
    keys.push({ label, code: code === "FN" ? MO1 : KC[code], x, w, y });
    x += w;
  }
  return keys;
}

const nav = (labels, y, x0) => parse(labels, y, x0);

const SHAPES = {
  "60": {
    name: "60% (61 keys)",
    rows: () => [
      parse(ROW.num60, 0), parse(ROW.tab, 1), parse(ROW.caps, 2),
      parse(ROW.shift + " Shift:KC_RIGHT_SHIFT:2.75", 3),
      parse(ROW.bottom + " Alt:KC_RIGHT_ALT:1.25 Fn:FN:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25", 4),
    ],
  },
  // MadLions' 61-key boards: Fn in the corner, as their stock firmware has it
  "60fn": {
    name: "60% (61 keys, Fn in the corner)",
    rows: () => [
      parse(ROW.num60, 0), parse(ROW.tab, 1), parse(ROW.caps, 2),
      parse(ROW.shift + " Shift:KC_RIGHT_SHIFT:2.75", 3),
      parse(ROW.bottom + " Alt:KC_RIGHT_ALT:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25 Fn:FN:1.25", 4),
    ],
  },
  "65": {
    name: "65% (68 keys)",
    rows: () => [
      parse(ROW.num60 + " Del:KC_DELETE", 0), parse(ROW.tab + " PgUp:KC_PAGE_UP", 1),
      parse(ROW.caps + " PgDn:KC_PAGE_DOWN", 2),
      parse(ROW.shift + " Shift:KC_RIGHT_SHIFT:1.75 Up:KC_UP End:KC_END", 3),
      parse(ROW.bottom + " Alt:KC_RIGHT_ALT Fn:FN Ctrl:KC_RIGHT_CTRL Left:KC_LEFT Down:KC_DOWN Right:KC_RIGHT", 4),
    ],
  },
  "75": {
    name: "75% (82 keys)",
    rows: () => [
      parse("Esc:KC_ESCAPE F1:KC_F1 F2:KC_F2 F3:KC_F3 F4:KC_F4 F5:KC_F5 F6:KC_F6 F7:KC_F7 F8:KC_F8 F9:KC_F9 F10:KC_F10 F11:KC_F11 F12:KC_F12 Del:KC_DELETE", 0),
      parse(ROW.num + " Home:KC_HOME", 1), parse(ROW.tab + " PgUp:KC_PAGE_UP", 2),
      parse(ROW.caps + " PgDn:KC_PAGE_DOWN", 3),
      parse(ROW.shift + " Shift:KC_RIGHT_SHIFT:1.75 Up:KC_UP End:KC_END", 4),
      parse(ROW.bottom + " Alt:KC_RIGHT_ALT Fn:FN Ctrl:KC_RIGHT_CTRL Left:KC_LEFT Down:KC_DOWN Right:KC_RIGHT", 5),
    ],
  },
  tkl: {
    name: "TKL / 80% (87 keys)",
    rows: () => tklRows(),
  },
  full: {
    name: "Full size (104 keys)",
    rows: () => {
      const r = tklRows();
      r[1].push(...nav("Num:KC_NUM_LOCK /:KC_KP_SLASH *:KC_KP_ASTERISK -:KC_KP_MINUS", 1, 18.5));
      r[2].push(...nav("7:KC_KP_7 8:KC_KP_8 9:KC_KP_9 +:KC_KP_PLUS", 2, 18.5));
      r[3].push(...nav("4:KC_KP_4 5:KC_KP_5 6:KC_KP_6", 3, 18.5));
      r[4].push(...nav("1:KC_KP_1 2:KC_KP_2 3:KC_KP_3 Enter:KC_KP_ENTER", 4, 18.5));
      r[5].push(...nav("0:KC_KP_0:2 .:KC_KP_DOT", 5, 18.5));
      return r;
    },
  },
};

function tklRows() {
  return [
    parse(ROW.fnRow + " _0.25 PrtSc:KC_PRINT_SCREEN ScrLk:KC_SCROLL_LOCK Pause:KC_PAUSE", 0),
    parse(ROW.num + " _0.25 Ins:KC_INSERT Home:KC_HOME PgUp:KC_PAGE_UP", 1),
    parse(ROW.tab + " _0.25 Del:KC_DELETE End:KC_END PgDn:KC_PAGE_DOWN", 2),
    parse(ROW.caps, 3),
    parse(ROW.shift + " Shift:KC_RIGHT_SHIFT:2.75 _1.25 Up:KC_UP", 4),
    parse(ROW.bottom + " Alt:KC_RIGHT_ALT:1.25 Fn:FN:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25 _0.25 Left:KC_LEFT Down:KC_DOWN Right:KC_RIGHT", 5),
  ];
}

// Fn layer: number row -> F1..F12, the rest passes through
const FN = { KC_1: "KC_F1", KC_2: "KC_F2", KC_3: "KC_F3", KC_4: "KC_F4", KC_5: "KC_F5", KC_6: "KC_F6",
  KC_7: "KC_F7", KC_8: "KC_F8", KC_9: "KC_F9", KC_0: "KC_F10", KC_MINUS: "KC_F11", KC_EQUAL: "KC_F12" };
const FN_CODE = Object.fromEntries(Object.entries(FN).map(([a, b]) => [KC[a], KC[b]]));
// The keyboard-only live learning keys (2.10, app/live.mjs), on the same
// Fn keys as the MAD68 HE: Fn + L learn, Fn + [ / ] looser / stricter,
// Fn + K reset a key, Fn + J noise check, Fn + Enter missed it,
// Fn + Backspace misclick, Fn + T Tournament mode; 2.23: Fn + , / Fn + .
// actuation higher / deeper, Fn + ; / Fn + ' Rapid Trigger more / less
// sensitive (fw/src/soul_live.c; the generic build has none of them)
const FN_LIVE = { KC_L: "SP_LEARN", KC_LEFT_BRACKET: "SP_LOOSER", KC_RIGHT_BRACKET: "SP_STRICTER",
  KC_K: "SP_LEARN_RESET", KC_J: "SP_NOISE_CHECK", KC_ENTER: "SP_MISSED", KC_BACKSPACE: "SP_MISCLICK",
  KC_T: "SP_TOURNAMENT", KC_COMMA: "SP_ACTUATION_HIGHER", KC_DOT: "SP_ACTUATION_DEEPER",
  KC_SEMICOLON: "SP_RAPID_TRIGGER_MORE", KC_QUOTE: "SP_RAPID_TRIGGER_LESS" };
const FN_LIVE_CODE = Object.fromEntries(Object.entries(FN_LIVE).filter(([a, b]) => KC[a] != null && KC[b] != null).map(([a, b]) => [KC[a], KC[b]]));
// A Fn layer with the live learning keys on its empty (transparent) Fn keys,
// found by what each key types on layer 0. Nothing else changes.
export function withLiveFn(base, fn) {
  return fn.map((c, i) => (c === KC.KC_TRANSPARENT && FN_LIVE_CODE[base[i]] != null ? FN_LIVE_CODE[base[i]] : c));
}

// (by hand: a JS object lists its number-like keys first)
export const SHAPE_IDS = ["60", "60fn", "65", "75", "tkl", "full"];
export const shapeName = (id) => SHAPES[id]?.name || id;

// The keys of a shape, in the order the finder asks for them
export function shapeKeys(id) {
  const s = SHAPES[id];
  if (!s) throw new Error(`unknown keyboard shape ${id}`);
  return s.rows().flat().map((k, i) => ({ ...k, index: i, fn: FN_CODE[k.code] ?? FN_LIVE_CODE[k.code] ?? KC.KC_TRANSPARENT }));
}

// Key picture position [x, width, row] in quarter keys, as the block stores it
export const keyPos = (k) => [Math.round(k.x * 4), Math.round(k.w * 4), k.y];

export const KEYCODE = KC;
