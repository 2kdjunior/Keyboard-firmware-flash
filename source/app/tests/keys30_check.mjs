// 3.0, Keys and Game keys, without a browser: the macro steps, the palette,
// what differs from default, live presses, the SOCD try-out against the
// firmware's rule, and the option values the page offers.
//   node app/tests/keys30_check.mjs
import { readFileSync } from "node:fs";
import { createRecorder, evenly, without, readSteps, freeNodes, placeSteps, lengthMs } from "../macrorec.mjs";
import { AK, NO_NODE, MACRO, MACRO_DELAY_MAX, encodeNode, decodeNode, encodeMacro, encodeTapDance, encodeTapHold, decodeAk } from "../protocol.mjs";
import { paletteFor, PALETTE, changesOf, newPresses } from "../remap.mjs";
import { socdNext, sayOut, DEEPER_KEEP } from "../socdui.mjs";
import { keycodeOf, keycodeName, catchKeys, ESC_HOLD_MS } from "../keycode.mjs";
import * as board from "../board.js";
const BOARD = board.BOARD || board.default, kc = (n) => BOARD.keycodes.find(([x]) => x === "KC_" + n)[1];
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// Browser keys -> Soul codes: every code named is one the keyboard has
ok(keycodeOf("KeyA", BOARD.keycodes) === kc("A") && keycodeOf("Digit0", BOARD.keycodes) === kc("0") && keycodeOf("F13", BOARD.keycodes) === kc("F13")
  && keycodeOf("Numpad5", BOARD.keycodes) === kc("KP_5") && keycodeOf("AltRight", BOARD.keycodes) === kc("RIGHT_ALT") && keycodeOf("Fn", BOARD.keycodes) === null, "browser key codes: letters, digits, F13, number pad, AltGr; Fn has none");
const codes = [...readFileSync(new URL("../keycode.mjs", import.meta.url), "utf8").matchAll(/(\w+): "[A-Z_0-9]+"/g)].map((m) => m[1]);
ok(codes.length > 50 && codes.every((c) => keycodeOf(c, BOARD.keycodes) !== null), `every one of ${codes.length} other browser keys has a code (${codes.filter((c) => keycodeOf(c, BOARD.keycodes) === null)})`);

// Recording: Shift+H, i, with real times; a key left down goes up at the end
const r = createRecorder(BOARD.keycodes);
r.down("ShiftLeft", 1000); r.down("KeyH", 1080.4); r.down("KeyH", 1090); r.up("KeyH", 1150); r.up("ShiftLeft", 1171); r.down("KeyI", 5000);
ok(r.down("Fn", 5001) === "code", "a key with no code is left out");
const st = r.stop(5100);
ok(st.map((s) => (s.down ? "+" : "-") + s.kc + ":" + s.ms).join(" ") === `+${kc("LEFT_SHIFT")}:80 +${kc("H")}:70 -${kc("H")}:21 -${kc("LEFT_SHIFT")}:2000 +${kc("I")}:100 -${kc("I")}:0`,
  "recorded: presses, releases and times; a long pause cut to 2 s; the held key let go: " + st.map((s) => s.ms).join());
ok(without(st, 1).length === 4 && without(st, 2).length === 4 && without(st, 1).every((s) => s.kc !== kc("H")), "take a key out: press and release go together");
ok(lengthMs(without(st, 1)) === lengthMs(st) && without(st, 1)[0].ms === 80 + 70 + 21, "take a key out: the keys that stay keep their times (" + without(st, 1).map((s) => s.ms).join() + ")");
{
  const long = [
    { kc: kc("A"), down: true, ms: 8000 },
    { kc: kc("B"), down: true, ms: 200 },
    { kc: kc("B"), down: false, ms: 200 },
    { kc: kc("A"), down: false, ms: 0 },
  ];
  const cut = without(long, 1);
  ok(cut.length === 2 && cut[0].ms === MACRO_DELAY_MAX && cut.every((s) => s.ms <= MACRO_DELAY_MAX),
    "take a key out: a combined wait stays within what one step can hold (" + cut.map((s) => s.ms).join() + ")");
  const round = readSteps((() => { const raw = new Uint8Array(16); const w = placeSteps(cut, [0, 1]); for (const [first, b] of w.writes) raw.set(b, first * 4); return raw; })(), 0);
  ok(round[0].ms === cut[0].ms, "and the saved macro keeps that same wait (" + round[0].ms + ")");
}
ok(lengthMs(evenly(st)) === 60 && evenly(st).at(-1).ms === 0, "Fast: 12 ms a step");
const full = createRecorder(BOARD.keycodes);
let no = null, n = 0;
while (!no && n < 500) { no = full.down("KeyA", n * 2) || (full.up("KeyA", n * 2 + 1), null); n++; }
ok(no === "full" && full.stop(9999).length === 128, `a macro stops at 128 steps (${full.steps.length})`);

// On the keyboard: nodes used by other keys stay, neighbours go in one write
const raw = new Uint8Array(512).map((_, i) => (i % 4 === 3 ? 255 : 0));
const put = (w) => { for (const [first, b] of w.writes) raw.set(b, first * 4); return w.head; };
const other = put(placeSteps(st, [3, 4, 9, 10, 11, 12]));
const aks = [encodeMacro({ key: 5, head: other }), encodeTapDance({ key: 6, tap: 20, double: 21, termMs: 180 }), encodeTapHold({ key: 7, tap: 2, hold: 123 })];
const free = freeNodes(aks, raw);
ok(free.length === 128 - 8 && ![3, 4, 9, 10, 11, 12, 20, 21].some((x) => free.includes(x)), "free steps: not those of another macro or double tap");
ok(freeNodes(aks, raw, 0).length === 128 - 2, "... but the key's own are free when it is recorded again");
ok(placeSteps(st, free.slice(0, 6)).writes.length === 2 && JSON.stringify(readSteps(raw, other)) === JSON.stringify(st), "written round used steps, read back the same");
ok(JSON.stringify(decodeNode(encodeNode({ keycode: 9, action: MACRO.RELEASE, delayMs: 8191, next: 7 }), 0)) === '{"keycode":9,"action":3,"delayMs":8191,"next":7}' && encodeNode({ keycode: 1, action: 1, delayMs: 99999 })[2] === 255, "a step's bytes: action 3 bits, 13 bits of ms");
raw.set(encodeNode({ keycode: 2, action: MACRO.PRESS, next: 40 }), 160);
ok(readSteps(raw, 40).length === 1, "a loop in damaged steps ends");
ok(decodeAk(aks[1]).double === 21 && decodeAk(aks[1]).hold === NO_NODE && decodeAk(aks[1]).termMs === 180, "double tap bytes");

// Palette: every keycode the keyboard knows is on a tab, once
const names = new Map(); for (const [nm, v] of BOARD.keycodes) if (!names.has(v)) names.set(v, nm.replace(/^KC_|^SP_/, ""));
const all = [...names.entries()], tabs = paletteFor(all), shown = tabs.flatMap((t) => t.groups.flatMap(([, l]) => l.map(([v]) => v)));
ok(new Set(shown).size === shown.length && all.filter(([v]) => v > 1).every(([v]) => shown.includes(v)), `palette: all ${all.length - 2} keys on a tab, none twice (${all.filter(([v]) => v > 1 && !shown.includes(v)).map((x) => x[1])})`);
ok(PALETTE.every((t) => t.groups.every(([, ns]) => !ns || ns.every((x) => [...names.values()].includes(x)))), "palette: no name the keyboard lacks");

ok(JSON.stringify(changesOf([2, 5, 1], [2, 3, undefined])) === '[{"key":1,"now":5,"was":3}]', "changes: only keys that differ from how they came");
const down = new Set();
ok(newPresses([{ pressed: true, travel: 90 }, { pressed: false, travel: 4 }], down).join() === "0" && newPresses([{ pressed: true, travel: 90 }], down).length === 0
  && newPresses([{ pressed: false, travel: 3 }], down).length === 0 && newPresses([{ pressed: false, travel: 70 }], down).join() === "0", "live presses: once per press");

// The try-out: the same answers as the firmware's rule
const P = (t) => ({ pressed: t > 40, travel: t }), run = (mode, seq) => { let s = { down: [false, false], last: 0, out: [false, false] }; return seq.map(([a, b]) => { s = socdNext(s, [P(a), P(b)], mode); return s.out.map(Number).join(""); }).join(" "); };
const seq = [[200, 0], [200, 90], [200, 200], [0, 200], [150, 200], [0, 0]];
ok(run(1, seq) === "10 01 01 01 10 00", "last key pressed: " + run(1, seq));
ok(run(2, seq) === "10 10 01 01 01 00", "deeper key: " + run(2, seq));
ok(run(3, seq) === "10 10 10 01 10 00" && run(4, seq) === "10 01 01 01 01 00" && run(5, seq) === "10 00 00 01 00 00", "first, second, neither");
ok(run(2, [[180, 0], [180, 180], [181, 179], [182, 178], [179, 181], [186, 180], [181, 180], [180, 180]]) === "10 01 01 01 01 10 10 01", "deeper: noise changes nothing, 4 units more does");
const c = readFileSync(new URL("../../fw/src/advanced_keys.c", import.meta.url), "utf8");
ok(+c.match(/#define NB_DISTANCE_KEEP (\d+)/)[1] === DEEPER_KEEP, "the try-out and the firmware use the same margin");
ok(sayOut({ down: [true, true], out: [false, false] }, ["A", "D"]) === "neither, you stop" && sayOut({ down: [true, false], out: [true, false] }, ["A", "D"]) === "A", "words for what the game gets");

// Full press: the values in its list are the keys it names (Alt was the
// Windows key and Space was =)
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8"), fp = html.match(/<select id="fpkc">(.*?)<\/select>/)[1];
const opt = Object.fromEntries([...fp.matchAll(/value="(\d+)">(\w+)/g)].map((m) => [m[2], +m[1]]));
ok(opt.Shift === kc("LEFT_SHIFT") && opt.Ctrl === kc("LEFT_CTRL") && opt.Alt === kc("LEFT_ALT") && opt.Space === kc("SPACE"), "Full press adds what it says: " + JSON.stringify(opt));

// catchKeys: a short Esc is a key, a hold gives the keys back
{
  const L = {};
  globalThis.window = {
    addEventListener(t, f) { (L[t] ||= []).push(f); },
    removeEventListener(t, f) { L[t] = (L[t] || []).filter((x) => x !== f); },
  };
  const fire = (t, ev) => (L[t] || []).slice().forEach((f) => f(ev));
  const ev = (code, extra = {}) => ({ code, timeStamp: extra.t ?? 1, repeat: !!extra.repeat, preventDefault() {}, stopPropagation() {} });
  const down = [], up = [];
  let lost = 0;
  const hadWin = globalThis.window;
  const stop = catchKeys({ onDown: (c) => down.push(c), onUp: (c) => up.push(c), onLost: () => { lost++; } });
  fire("keydown", ev("KeyA")); fire("keyup", ev("KeyA"));
  ok(down.join() === "KeyA" && up.join() === "KeyA", "a letter is delivered");
  fire("keydown", ev("Escape", { t: 10 })); fire("keyup", ev("Escape", { t: 40 }));
  ok(down.join() === "KeyA,Escape" && up.join() === "KeyA,Escape" && lost === 0, "a short Esc is still a key");
  fire("keydown", ev("Escape", { t: 45 })); fire("keydown", ev("KeyB", { t: 50 })); fire("keyup", ev("KeyB", { t: 55 })); fire("keyup", ev("Escape", { t: 60 }));
  ok(down.join() === "KeyA,Escape,Escape,KeyB" && up.join() === "KeyA,Escape,KeyB,Escape" && lost === 0, "another key while Esc is down: Esc comes first");
  fire("keydown", ev("Escape", { t: 70 }));
  fire("keydown", ev("Escape", { t: 80, repeat: true }));
  await new Promise((r) => setTimeout(r, ESC_HOLD_MS + 40));
  fire("keyup", ev("Escape", { t: 70 + ESC_HOLD_MS + 40 }));
  ok(lost === 1 && down.join() === "KeyA,Escape,Escape,KeyB" && up.join() === "KeyA,Escape,KeyB,Escape", "Esc held for a second stops, and is not a key");
  stop();
  ok(!(L.keydown || []).length, "stop: the keys go back to the window");
  globalThis.window = hadWin;
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
