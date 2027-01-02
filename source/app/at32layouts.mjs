// Keyboard shapes for the key finder: the order it asks for keys in, what
// each key types (layer 0), its Fn layer (layer 1) and where it is drawn.
// Each shape comes with three kinds of Enter: "65" (US, ANSI), "65-iso" (tall
// Enter, a key right of the left Shift) and "65-jis" (Japanese). A key the
// board does not have is skipped; a key the list does not have can be added at
// the end and set in the keymap page later.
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
  // the narrow right half of a 65% or 75%
  narrow: " Alt:KC_RIGHT_ALT Fn:FN Ctrl:KC_RIGHT_CTRL Left:KC_LEFT Down:KC_DOWN Right:KC_RIGHT",
};
// Tall Enter: it stands in the Tab row and reaches down over the next one
const LETTERS = "Q:KC_Q W:KC_W E:KC_E R:KC_R T:KC_T Y:KC_Y U:KC_U I:KC_I O:KC_O P:KC_P", HOME = "A:KC_A S:KC_S D:KC_D F:KC_F G:KC_G H:KC_H J:KC_J K:KC_K L:KC_L";
const ROWS = {
  "": { ...ROW, right: " Shift:KC_RIGHT_SHIFT:2.75", rightUp: " Shift:KC_RIGHT_SHIFT:1.75 Up:KC_UP", bottomNarrow: ROW.bottom },
  iso: {
    ...ROW,
    tab: `Tab:KC_TAB:1.5 ${LETTERS} [:KC_LEFT_BRACKET ]:KC_RIGHT_BRACKET _0.25 Enter:KC_ENTER:1.25`,
    caps: `Caps:KC_CAPS_LOCK:1.75 ${HOME} ;:KC_SEMICOLON ':KC_QUOTE #:KC_NONUS_HASH _1.25`,
    shift: ROW.shift.replace("KC_LEFT_SHIFT:2.25", "KC_LEFT_SHIFT:1.25 \\:KC_NONUS_BACKSLASH"),
    right: " Shift:KC_RIGHT_SHIFT:2.75", rightUp: " Shift:KC_RIGHT_SHIFT:1.75 Up:KC_UP", bottomNarrow: ROW.bottom,
  },
  jis: {
    ...ROW,
    num: ROW.num.replace("`:", "\u534a/\u5168:").replace("=:KC_EQUAL Backspace:KC_BACKSPACE:2", "^:KC_EQUAL \u00a5:KC_INTERNATIONAL_3 Bksp:KC_BACKSPACE"),
    num60: ROW.num60.replace("=:KC_EQUAL Backspace:KC_BACKSPACE:2", "^:KC_EQUAL \u00a5:KC_INTERNATIONAL_3 Bksp:KC_BACKSPACE"),
    tab: `Tab:KC_TAB:1.5 ${LETTERS} @:KC_LEFT_BRACKET [:KC_RIGHT_BRACKET _0.25 Enter:KC_ENTER:1.25`,
    caps: `Caps:KC_CAPS_LOCK:1.75 ${HOME} ;:KC_SEMICOLON ::KC_QUOTE ]:KC_BACKSLASH _1.25`,
    shift: `${ROW.shift} \u308d:KC_INTERNATIONAL_1`,
    right: " Shift:KC_RIGHT_SHIFT:1.75", rightUp: " Shift:KC_RIGHT_SHIFT Up:KC_UP",
    bottom: "Ctrl:KC_LEFT_CTRL:1.25 Win:KC_LEFT_GUI:1.25 Alt:KC_LEFT_ALT:1.25 \u7121\u5909\u63db:KC_INTERNATIONAL_5:1.25 Space:KC_SPACE:2.5 \u5909\u63db:KC_INTERNATIONAL_4:1.25 \u304b\u306a:KC_INTERNATIONAL_2:1.25",
    bottomNarrow: "Ctrl:KC_LEFT_CTRL:1.25 Win:KC_LEFT_GUI Alt:KC_LEFT_ALT \u7121\u5909\u63db:KC_INTERNATIONAL_5 Space:KC_SPACE:3.75 \u5909\u63db:KC_INTERNATIONAL_4 \u304b\u306a:KC_INTERNATIONAL_2",
  },
};
// (the 65% and 75% have Up under the right Shift, so theirs is one key narrower)
ROWS.jis.shiftUp = ROWS.jis.shift.replace("KC_LEFT_SHIFT:2.25", "KC_LEFT_SHIFT:2");

// Keys there are two of, and keys whose cap says something else in every
// country: the question says where they sit
const WHERE = {
  "": { ...Object.fromEntries(["SHIFT", "CTRL", "ALT"].flatMap((n) => [[`KC_LEFT_${n}`, "on the left"], [`KC_RIGHT_${n}`, "on the right"]])),
    ...Object.fromEntries(Object.keys(KC).filter((n) => /^KC_KP_/.test(n)).map((n) => [n, "on the number pad"])) },
  iso: { KC_NONUS_BACKSLASH: "right of the left Shift", KC_NONUS_HASH: "left of Enter" },
  jis: { KC_INTERNATIONAL_3: "left of Backspace", KC_BACKSLASH: "left of Enter", KC_INTERNATIONAL_1: "left of the right Shift",
    KC_INTERNATIONAL_5: "left of Space", KC_INTERNATIONAL_4: "right of Space" },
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
const sixty = (r, end) => [parse(r.num60, 0), parse(r.tab, 1), parse(r.caps, 2), parse(r.shift + r.right, 3), parse(r.bottom + end, 4)];

const SHAPES = {
  "60": {
    name: "60%",
    rows: (r) => sixty(r, " Alt:KC_RIGHT_ALT:1.25 Fn:FN:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25"),
  },
  // MadLions' 61-key boards: Fn in the corner, as their stock firmware has it
  "60fn": {
    name: "60%, Fn in the corner",
    rows: (r) => sixty(r, " Alt:KC_RIGHT_ALT:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25 Fn:FN:1.25"),
  },
  "65": {
    name: "65%",
    rows: (r) => [
      parse(r.num60 + " Del:KC_DELETE", 0), parse(r.tab + " PgUp:KC_PAGE_UP", 1),
      parse(r.caps + " PgDn:KC_PAGE_DOWN", 2),
      parse((r.shiftUp || r.shift) + r.rightUp + " End:KC_END", 3),
      parse(r.bottomNarrow + r.narrow, 4),
    ],
  },
  // MCHOSE's 68 keys: Ins, Del, PgUp and PgDn down the right side
  "65ins": {
    name: "65%, Ins at the top",
    rows: (r) => [
      parse(r.num60 + " Ins:KC_INSERT", 0), parse(r.tab + " Del:KC_DELETE", 1),
      parse(r.caps + " PgUp:KC_PAGE_UP", 2),
      parse((r.shiftUp || r.shift) + r.rightUp + " PgDn:KC_PAGE_DOWN", 3),
      parse(r.bottomNarrow + r.narrow, 4),
    ],
  },
  "75": {
    name: "75%",
    rows: (r) => [
      parse("Esc:KC_ESCAPE F1:KC_F1 F2:KC_F2 F3:KC_F3 F4:KC_F4 F5:KC_F5 F6:KC_F6 F7:KC_F7 F8:KC_F8 F9:KC_F9 F10:KC_F10 F11:KC_F11 F12:KC_F12 Del:KC_DELETE", 0),
      parse(r.num + " Home:KC_HOME", 1), parse(r.tab + " PgUp:KC_PAGE_UP", 2),
      parse(r.caps + " PgDn:KC_PAGE_DOWN", 3),
      parse((r.shiftUp || r.shift) + r.rightUp + " End:KC_END", 4),
      parse(r.bottomNarrow + r.narrow, 5),
    ],
  },
  tkl: {
    name: "TKL / 80%",
    rows: (r) => tklRows(r),
  },
  full: {
    name: "Full size",
    rows: (of) => {
      const r = tklRows(of);
      r[1].push(...nav("Num:KC_NUM_LOCK /:KC_KP_SLASH *:KC_KP_ASTERISK -:KC_KP_MINUS", 1, 18.5));
      r[2].push(...nav("7:KC_KP_7 8:KC_KP_8 9:KC_KP_9 +:KC_KP_PLUS", 2, 18.5));
      r[3].push(...nav("4:KC_KP_4 5:KC_KP_5 6:KC_KP_6", 3, 18.5));
      r[4].push(...nav("1:KC_KP_1 2:KC_KP_2 3:KC_KP_3 Enter:KC_KP_ENTER", 4, 18.5));
      r[5].push(...nav("0:KC_KP_0:2 .:KC_KP_DOT", 5, 18.5));
      return r;
    },
  },
};

function tklRows(r) {
  return [
    parse(r.fnRow + " _0.25 PrtSc:KC_PRINT_SCREEN ScrLk:KC_SCROLL_LOCK Pause:KC_PAUSE", 0),
    parse(r.num + " _0.25 Ins:KC_INSERT Home:KC_HOME PgUp:KC_PAGE_UP", 1),
    parse(r.tab + " _0.25 Del:KC_DELETE End:KC_END PgDn:KC_PAGE_DOWN", 2),
    parse(r.caps, 3),
    parse(r.shift + r.right + " _1.25 Up:KC_UP", 4),
    parse(r.bottom + " Alt:KC_RIGHT_ALT:1.25 Fn:FN:1.25 Menu:KC_APPLICATION:1.25 Ctrl:KC_RIGHT_CTRL:1.25 _0.25 Left:KC_LEFT Down:KC_DOWN Right:KC_RIGHT", 5),
  ];
}

// The keys that are two rows high: the tall Enter, and + and Enter on the
// number pad. The wiring block has no room for a height, so it is told from
// what a key types and the free place under it. keys: [{ code, x, w, y }]
export function withHeights(keys) {
  const free = (k) => !keys.some((o) => o !== k && o.y === k.y + 1 && o.x < k.x + k.w - 0.01 && o.x + o.w > k.x + 0.01);
  const last = Math.max(...keys.map((k) => k.y));
  const may = (k) => (k.code === KC.KC_ENTER && k.w === 1.25) || ((k.code === KC.KC_KP_PLUS || k.code === KC.KC_KP_ENTER) && k.w === 1);
  return keys.map((k) => ({ ...k, h: k.y < last && may(k) && free(k) ? 2 : 1 }));
}

// Fn layer: number row -> F1..F12, the rest passes through
const FN = { KC_1: "KC_F1", KC_2: "KC_F2", KC_3: "KC_F3", KC_4: "KC_F4", KC_5: "KC_F5", KC_6: "KC_F6",
  KC_7: "KC_F7", KC_8: "KC_F8", KC_9: "KC_F9", KC_0: "KC_F10", KC_MINUS: "KC_F11", KC_EQUAL: "KC_F12" };
const FN_CODE = Object.fromEntries(Object.entries(FN).map(([a, b]) => [KC[a], KC[b]]));
// The keyboard-only live learning keys (2.10, app/live.mjs), on the same
// Fn keys as the MAD68 HE: Fn + L learn, Fn + [ / ] looser / stricter,
// Fn + K reset a key, Fn + J noise check, Fn + Enter missed it,
// Fn + Backspace misclick; 2.25: Fn + , / Fn + . actuation higher / deeper, Fn + ; / Fn + ' Rapid Trigger more / less
// sensitive (fw/src/soul_live.c; the generic build has none of them)
const FN_LIVE = { KC_L: "SP_LEARN", KC_LEFT_BRACKET: "SP_LOOSER", KC_RIGHT_BRACKET: "SP_STRICTER",
  KC_K: "SP_LEARN_RESET", KC_J: "SP_NOISE_CHECK", KC_ENTER: "SP_MISSED", KC_BACKSPACE: "SP_MISCLICK",
  KC_COMMA: "SP_ACTUATION_HIGHER", KC_DOT: "SP_ACTUATION_DEEPER",
  KC_SEMICOLON: "SP_RAPID_TRIGGER_MORE", KC_QUOTE: "SP_RAPID_TRIGGER_LESS",
  KC_T: "SP_RTP_PLUS" };
const FN_LIVE_CODE = Object.fromEntries(Object.entries(FN_LIVE).filter(([a, b]) => KC[a] != null && KC[b] != null).map(([a, b]) => [KC[a], KC[b]]));
// A Fn layer with the live learning keys on its empty (transparent) Fn keys,
// found by what each key types on layer 0. Nothing else changes.
export function withLiveFn(base, fn) {
  return fn.map((c, i) => (c === KC.KC_TRANSPARENT && FN_LIVE_CODE[base[i]] != null ? FN_LIVE_CODE[base[i]] : c));
}

// (by hand: a JS object lists its number-like keys first)
export const SHAPE_IDS = ["60", "60fn", "65", "65ins", "75", "tkl", "full"];
export const ENTER_KINDS = [["", "Wide, one row (US)"], ["iso", "Tall, two rows (Europe)"], ["jis", "Tall, Japanese keys (JIS)"]];
export const shapeId = (shape, enter) => (enter ? `${shape}-${enter}` : shape);
export const ALL_SHAPES = ENTER_KINDS.flatMap(([kind]) => SHAPE_IDS.map((id) => shapeId(id, kind)));
const partsOf = (id) => { const [shape, kind = ""] = String(id).split("-"); return { s: SHAPES[shape], kind, r: ROWS[kind] }; };
export const shapeName = (id) => (partsOf(id).s && partsOf(id).r ? `${partsOf(id).s.name} (${shapeKeys(id).length} keys)` : id);

// The Enter this PC's own layout goes with (pcKeys, app/keycode.mjs): only
// what the finder starts on, the owner says what is on the desk
export function likelyEnter(pcKeys) {
  if (pcKeys.has(KC.KC_INTERNATIONAL_3)) return "jis";
  return pcKeys.has(KC.KC_NONUS_BACKSLASH) || pcKeys.has(KC.KC_INTERNATIONAL_1) || pcKeys.get(KC.KC_NONUS_HASH) === "#" ? "iso" : "";
}

// The keys of a shape, in the order the finder asks for them
export function shapeKeys(id) {
  const { s, r, kind } = partsOf(id);
  if (!s || !r) throw new Error(`unknown keyboard shape ${id}`);
  const where = Object.fromEntries(Object.entries({ ...WHERE[""], ...WHERE[kind] }).map(([n, t]) => [KC[n], t]));
  return withHeights(s.rows(r).flat()).map((k, i) => ({ ...k, ...(where[k.code] && { where: where[k.code] }), index: i, fn: FN_CODE[k.code] ?? FN_LIVE_CODE[k.code] ?? KC.KC_TRANSPARENT }));
}

// Key picture position [x, width, row] in quarter keys, as the block stores it
export const keyPos = (k) => [Math.round(k.x * 4), Math.round(k.w * 4), k.y];

export const KEYCODE = KC;
