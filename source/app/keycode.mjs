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
  IntlRo: "INTERNATIONAL_1", KanaMode: "INTERNATIONAL_2", IntlYen: "INTERNATIONAL_3", Convert: "INTERNATIONAL_4", NonConvert: "INTERNATIONAL_5",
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

// Every key press while `on` goes to the callbacks and nowhere else (a Space
// would press the focused button). AltGr: Windows sends a Ctrl press with it
// that nobody made; it is left out. onLost: the window lost the keyboard.
export function catchKeys({ onDown, onUp, onLost }) {
  let ctrl = null; // a left Ctrl press that may be AltGr's
  const give = (e) => { ctrl = null; onDown?.(e.code, e.timeStamp); };
  const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
  let fakeCtrl = false;
  const down = (e) => {
    eat(e);
    if (e.repeat) return;
    if (ctrl) {
      if (e.code === "AltRight" && e.timeStamp - ctrl.e.timeStamp < 3) { clearTimeout(ctrl.t); ctrl = null; fakeCtrl = true; }
      else { clearTimeout(ctrl.t); give(ctrl.e); }
    }
    if (e.code === "ControlLeft") { const keep = { code: e.code, timeStamp: e.timeStamp }; ctrl = { e: keep, t: setTimeout(() => give(keep), 12) }; return; }
    give(e);
  };
  const up = (e) => {
    eat(e);
    if (e.code === "ControlLeft" && fakeCtrl) { fakeCtrl = false; return; }
    if (ctrl) { clearTimeout(ctrl.t); give(ctrl.e); }
    onUp?.(e.code, e.timeStamp);
  };
  const lost = () => onLost?.();
  window.addEventListener("keydown", down, true); window.addEventListener("keyup", up, true); window.addEventListener("keypress", eat, true);
  window.addEventListener("blur", lost);
  return () => {
    if (ctrl) clearTimeout(ctrl.t);
    window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); window.removeEventListener("keypress", eat, true);
    window.removeEventListener("blur", lost);
  };
}
