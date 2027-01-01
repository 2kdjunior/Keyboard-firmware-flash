// The key a browser key event is (KeyboardEvent.code: the place on the
// keyboard, whatever the Windows layout) as a Soul keycode. Used where you
// press the key you mean: the Keys page and the macro recorder.
const NAMES = {
  Enter: "ENTER", Escape: "ESCAPE", Backspace: "BACKSPACE", Tab: "TAB", Space: "SPACE", Minus: "MINUS", Equal: "EQUAL",
  BracketLeft: "LEFT_BRACKET", BracketRight: "RIGHT_BRACKET", Backslash: "BACKSLASH", IntlBackslash: "NONUS_BACKSLASH", Semicolon: "SEMICOLON",
  Quote: "QUOTE", Backquote: "GRAVE", Comma: "COMMA", Period: "DOT", Slash: "SLASH", CapsLock: "CAPS_LOCK",
  PrintScreen: "PRINT_SCREEN", ScrollLock: "SCROLL_LOCK", Pause: "PAUSE", Insert: "INSERT", Home: "HOME", PageUp: "PAGE_UP", Delete: "DELETE",
  End: "END", PageDown: "PAGE_DOWN", ArrowRight: "RIGHT", ArrowLeft: "LEFT", ArrowDown: "DOWN", ArrowUp: "UP", NumLock: "NUM_LOCK",
  NumpadDivide: "KP_SLASH", NumpadMultiply: "KP_ASTERISK", NumpadSubtract: "KP_MINUS", NumpadAdd: "KP_PLUS", NumpadEnter: "KP_ENTER", NumpadDecimal: "KP_DOT",
  ContextMenu: "APPLICATION", ControlLeft: "LEFT_CTRL", ShiftLeft: "LEFT_SHIFT", AltLeft: "LEFT_ALT", MetaLeft: "LEFT_GUI",
  ControlRight: "RIGHT_CTRL", ShiftRight: "RIGHT_SHIFT", AltRight: "RIGHT_ALT", MetaRight: "RIGHT_GUI",
  IntlRo: "INTERNATIONAL_1", KanaMode: "INTERNATIONAL_2", IntlYen: "INTERNATIONAL_3", Convert: "INTERNATIONAL_4", NonConvert: "INTERNATIONAL_5", Lang1: "LANGUAGE_1", Lang2: "LANGUAGE_2",
  AudioVolumeMute: "AUDIO_MUTE", AudioVolumeUp: "AUDIO_VOL_UP", AudioVolumeDown: "AUDIO_VOL_DOWN", MediaTrackNext: "MEDIA_NEXT_TRACK",
  MediaTrackPrevious: "MEDIA_PREV_TRACK", MediaStop: "MEDIA_STOP", MediaPlayPause: "MEDIA_PLAY_PAUSE",
};
export function keycodeName(code) {
  const m = /^(?:Key([A-Z])|Digit(\d)|(F\d{1,2})|Numpad(\d))$/.exec(code || "");
  if (m) return "KC_" + (m[1] || m[2] || m[3] || "KP_" + m[4]);
  return NAMES[code] ? "KC_" + NAMES[code] : null;
}
// names: BOARD.keycodes ([[name, code]]). null: a key Soul has no code for
export function keycodeOf(code, names) {
  const n = keycodeName(code);
  return n === null ? null : names.find(([x]) => x === n)?.[1] ?? null;
}

// What the PC's own layout types with a key, where that is not what a US
// keyboard has printed there: on AZERTY the key Soul calls Q types A, and the
// owner's cap says A. Soul keycode -> what to show; empty on a US layout. The
// keyboard itself never knows any of this: a key stays the same key.
export const pcKeys = new Map();
const pcLetters = new Map();
const safe = { "<": "\u2039", ">": "\u203a", '"': "\u201d", "&": "\uff06" };   // names go into the page's HTML in many places
const US = { Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", IntlBackslash: "\\", Semicolon: ";", Quote: "'", Backquote: "`", Comma: ",", Period: ".", Slash: "/", IntlRo: "", IntlYen: "" };
for (const c of "abcdefghijklmnopqrstuvwxyz") US["Key" + c.toUpperCase()] = c;
// The number row is left out: a French cap has the 1 printed on it too, and
// "1" says more than "&". names: BOARD.keycodes. Answers whether it changed.
export async function readPcKeys(names, keyboard = globalThis.navigator?.keyboard) {
  let map = null;
  try { map = await keyboard?.getLayoutMap?.(); } catch { /* not told: the US names */ }
  const was = JSON.stringify([...pcKeys]);
  pcKeys.clear(); pcLetters.clear();
  // Russian, Greek, Arabic...: those caps have the US letters printed on them as well
  const latin = map && [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].every((c) => !/\p{L}/u.test(map.get("Key" + c) || "") || /\p{Script=Latin}/u.test(map.get("Key" + c)));
  if (latin) for (const [code, us] of Object.entries(US)) {
    const t = map.get(code);
    if (!t || t === us || [...t].length !== 1 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(t)) continue;
    const up = t === "i" && code !== "KeyI" ? "\u0130" : t.toUpperCase(), show = safe[t] || ([...up].length === 1 ? up : t);   // Turkish has two kinds of i; a German sharp s has no capital
    const v = keycodeOf(code, names);
    if (v !== null) pcKeys.set(v, show);
    if (code.startsWith("Key")) pcLetters.set(code[3], show);
    // the key next to an ISO Enter is the same key to the PC as the US \\
    if (code === "Backslash") { const hash = names.find(([n]) => n === "KC_NONUS_HASH")?.[1]; if (hash !== undefined) pcKeys.set(hash, show); }
  }
  return JSON.stringify([...pcKeys]) !== was;
}
// Keys named in a sentence, for this PC: pcText("W A S D") is "Z Q S D" on AZERTY
export const pcText = (t) => t.replace(/\b[A-Z]\b/g, (c) => pcLetters.get(c) || c);

// Hold Esc this long to give the keys back (the same wait as Pick by pressing).
export const ESC_HOLD_MS = 900;

// Every key press while `on` goes to the callbacks and nowhere else (a Space
// would press the focused button). AltGr: Windows sends a Ctrl press with it
// that nobody made; it is left out. onLost: the window lost the keyboard.
// Esc is held back until it is let go: a short press is a key like any other,
// a hold of ESC_HOLD_MS stops (onLost) and is not delivered, so a keyboard
// user can leave Change by pressing and the macro recorder.
export function catchKeys({ onDown, onUp, onLost }) {
  let ctrl = null; // a left Ctrl press that may be AltGr's
  const give = (e) => { ctrl = null; onDown?.(e.code, e.timeStamp); };
  const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
  let fakeCtrl = false, esc = null; // esc: { e, t, held, given } while Esc is down
  // Another key while Esc is still down: Esc was a press, not a hold to stop
  const flushEsc = () => {
    if (!esc || esc.held || esc.given) return;
    clearTimeout(esc.t); esc.given = true; give(esc.e);
  };
  const down = (e) => {
    eat(e);
    if (e.repeat) return;
    if (e.code !== "Escape") flushEsc();
    if (ctrl) {
      if (e.code === "AltRight" && e.timeStamp - ctrl.e.timeStamp < 3) { clearTimeout(ctrl.t); ctrl = null; fakeCtrl = true; }
      else { clearTimeout(ctrl.t); give(ctrl.e); }
    }
    if (e.code === "ControlLeft") { const keep = { code: e.code, timeStamp: e.timeStamp }; ctrl = { e: keep, t: setTimeout(() => give(keep), 12) }; return; }
    if (e.code === "Escape") {
      const keep = { code: e.code, timeStamp: e.timeStamp };
      esc = { e: keep, held: false, given: false, t: setTimeout(() => { if (!esc) return; esc.held = true; onLost?.(); }, ESC_HOLD_MS) };
      return;
    }
    give(e);
  };
  const up = (e) => {
    eat(e);
    if (e.code === "Escape" && esc) {
      clearTimeout(esc.t);
      const held = esc.held, given = esc.given, keep = esc.e;
      esc = null;
      if (held) return;
      if (!given) give(keep);
      onUp?.(e.code, e.timeStamp);
      return;
    }
    if (e.code === "ControlLeft" && fakeCtrl) { fakeCtrl = false; return; }
    if (ctrl) { clearTimeout(ctrl.t); give(ctrl.e); }
    onUp?.(e.code, e.timeStamp);
  };
  const lost = () => onLost?.();
  window.addEventListener("keydown", down, true); window.addEventListener("keyup", up, true); window.addEventListener("keypress", eat, true);
  window.addEventListener("blur", lost);
  return () => {
    if (ctrl) clearTimeout(ctrl.t);
    if (esc) clearTimeout(esc.t);
    window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); window.removeEventListener("keypress", eat, true);
    window.removeEventListener("blur", lost);
  };
}
