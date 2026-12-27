// A small drawing of a keyboard: the picture in step 1 and the "press every
// key" check in step 4. Shapes are the key finder's (app/at32layouts.mjs).
import { shapeKeys, KEYCODE } from "../at32layouts.mjs";
import { placeKeys } from "../ui/layout.mjs";
import { pcKeys } from "../keycode.mjs";

// Which shape a keyboard most likely has, from the number in its name
export function shapeOf(name = "") {
  const t = String(name);
  if (/\bTKL\b|\b87\b|80\s?HE|HE80|SF80/i.test(t)) return "tkl";
  const n = +(t.match(/(?:^|\D)(60|61|63|64|65|66|67|68|75|80|81|82|83|84|85|86|87|96|98|99|100|104|108)(?!\d)/)?.[1] || 0);
  if (!n) return "65";
  return n <= 64 ? "60" : n <= 68 ? "65" : n <= 86 ? "75" : n === 87 ? "tkl" : "full";
}

// What a browser calls a key -> what the shapes call it (their own key codes)
const NAME = { Escape: "ESCAPE", Backspace: "BACKSPACE", Tab: "TAB", Space: "SPACE", Minus: "MINUS", Equal: "EQUAL", BracketLeft: "LEFT_BRACKET", BracketRight: "RIGHT_BRACKET",
  Backslash: "BACKSLASH", Semicolon: "SEMICOLON", Quote: "QUOTE", Backquote: "GRAVE", Comma: "COMMA", Period: "DOT", Slash: "SLASH", CapsLock: "CAPS_LOCK", Enter: "ENTER",
  PrintScreen: "PRINT_SCREEN", ScrollLock: "SCROLL_LOCK", Pause: "PAUSE", Insert: "INSERT", Home: "HOME", PageUp: "PAGE_UP", Delete: "DELETE", End: "END", PageDown: "PAGE_DOWN",
  ArrowRight: "RIGHT", ArrowLeft: "LEFT", ArrowDown: "DOWN", ArrowUp: "UP", NumLock: "NUM_LOCK", NumpadDivide: "KP_SLASH", NumpadMultiply: "KP_ASTERISK", NumpadSubtract: "KP_MINUS",
  NumpadAdd: "KP_PLUS", NumpadEnter: "KP_ENTER", NumpadDecimal: "KP_DOT", ContextMenu: "APPLICATION", ControlLeft: "LEFT_CTRL", ShiftLeft: "LEFT_SHIFT", AltLeft: "LEFT_ALT", MetaLeft: "LEFT_GUI",
  ControlRight: "RIGHT_CTRL", ShiftRight: "RIGHT_SHIFT", AltRight: "RIGHT_ALT", MetaRight: "RIGHT_GUI",
  IntlBackslash: "NONUS_BACKSLASH", IntlRo: "INTERNATIONAL_1", KanaMode: "INTERNATIONAL_2", IntlYen: "INTERNATIONAL_3", Convert: "INTERNATIONAL_4", NonConvert: "INTERNATIONAL_5" };
for (let i = 0; i < 26; i++) NAME["Key" + String.fromCharCode(65 + i)] = String.fromCharCode(65 + i);
for (let i = 0; i < 10; i++) { NAME["Digit" + i] = String(i); NAME["Numpad" + i] = "KP_" + i; }
for (let i = 1; i <= 12; i++) NAME["F" + i] = "F" + i;
const CODE = Object.fromEntries(Object.entries(NAME).map(([dom, n]) => [dom, KEYCODE["KC_" + n]]).filter(([, v]) => v != null));
export const keyCodeOf = (domCode) => CODE[domCode] ?? null;

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// The keyboard on the page now, once Soul knows it: { layout, codes (what each key types), name(k) }
export const keysOf = (pic) => placeKeys(pic.layout).keys.filter((k) => !k.knob).map((k) => ({ ...k, code: pic.codes[k.key] ?? 0, label: pic.name?.(k.key) ?? "" }));
// what: a shape's name, or such a list of keys
export function board(what, { labels = false } = {}) {
  const keys = typeof what === "string" ? shapeKeys(what) : what;
  const W = Math.max(...keys.map((k) => k.x + k.w)), H = Math.max(...keys.map((k) => k.y + k.h));
  return `<div class="akb-kb${labels ? " akb-kb-labels" : ""}" style="aspect-ratio:${W}/${H};--r:${(W / H).toFixed(3)}" ${labels ? "" : 'aria-hidden="true"'}>${keys.map((k) =>
    `<i data-code="${k.code}" style="left:${(k.x / W) * 100}%;top:${(k.y / H) * 100}%;width:${(k.w / W) * 100}%;height:${(k.h / H) * 100}%"><b>${labels ? esc(pcKeys.get(k.code) || k.label) : ""}</b></i>`).join("")}</div>`;
}
// The key next to a tall Enter: the PC can't tell it from the US \
export const sameKey = (code) => (code === KEYCODE.KC_BACKSLASH || code === KEYCODE.KC_NONUS_HASH ? [KEYCODE.KC_BACKSLASH, KEYCODE.KC_NONUS_HASH] : [code]);
// Keys the PC can see at all (Fn never reaches it)
const seen = new Set(Object.values(CODE).flatMap(sameKey));
export const countable = (what) => (typeof what === "string" ? shapeKeys(what) : what).filter((k) => seen.has(k.code)).length;
