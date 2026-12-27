// Every key picture draws well (3.0): no two keys on top of each other, every
// key there once, sizes from numpad to full, ISO/JIS Enter and knobs; the
// finder's shapes and the MAD68 HE too.
//   node app/tests/ui_layout_check.mjs
import { placeKeys } from "../ui/layout.mjs";
import { UI_BOARDS } from "../ui/boards.mjs";
import { BOARD } from "../board.js";
import { KEYCHRON_VARIANTS } from "../keychron_models.mjs";
import { ALL_SHAPES, shapeKeys, keyPos, likelyEnter, KEYCODE } from "../at32layouts.mjs";
import { boardFromAt32 } from "../at32ui.mjs";
import { decodeBlock, encodeBlock, WIRE_SCAN } from "../at32block.mjs";
import { READY_MAPS, mapKeys } from "../at32maps.mjs";
import { boardFromBlock } from "../boardpatch.mjs";
import { INSTANT_BOARD } from "../instantbuild.mjs";
import { keycodeName, keycodeOf, pcKeys, pcText, readPcKeys } from "../keycode.mjs";
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c || !more ? "" : "  " + more)); if (!c) fails++; };
export const overlaps = (keys) => keys.flatMap((a, i) => keys.slice(i + 1).filter((b) =>
  a.x + a.w > b.x + 0.01 && b.x + b.w > a.x + 0.01 && a.y + a.h > b.y + 0.01 && b.y + b.h > a.y + 0.01).map((b) => [a.key, b.key]));
const bad = [];
for (const [name, b] of Object.entries(UI_BOARDS)) {
  const p = placeKeys(b.layout), o = overlaps(p.keys);
  if (o.length) bad.push(`${name}: keys ${o[0].join(" and ")} overlap`);
  if (p.keys.map((k) => k.key).sort((x, y) => x - y).some((k, i) => k !== i) || p.keys.length !== b.numKeys) bad.push(`${name}: keys missing`);
  if (b.defaultKeymap.some((l) => l.length !== b.numKeys)) bad.push(`${name}: keymap size`);
  if (p.keys.some((k) => k.x < 0 || k.y < 0)) bad.push(`${name}: a key outside the picture`);
}
ok(!bad.length, `${Object.keys(UI_BOARDS).length} keyboards drawn whole, no key on another ${bad.join("; ")}`);
const have = new Map(Object.values(UI_BOARDS).map((b) => [b.name.toLowerCase(), b]));
const lost = KEYCHRON_VARIANTS.filter((v) => { const b = have.get(v.name.toLowerCase().replace(/ (numpad|encoder)$/, "")) || have.get(v.name.toLowerCase()); return !b || b.numKeys !== v.keys; });
ok(!lost.length, `every Keychron / Lemokey model on the list has its picture ${lost.map((v) => v.name).join(", ")}`);
const iso = placeKeys(UI_BOARDS["Keychron Q1 HE ISO (Soul)"].layout).keys.find((k) => k.h === 2);
ok(iso.x === 13.75 && iso.y === 2.25 && iso.w === 1.25, `the ISO Enter spans two rows at the right edge (${JSON.stringify(iso)})`);
ok(placeKeys(UI_BOARDS["Keychron Q1 HE ANSI (Soul)"].layout).keys.filter((k) => k.knob).length === 1, "a knob board has one knob");
ok(!overlaps(placeKeys(BOARD.layout).keys).length && placeKeys(BOARD.layout).height === 5, "the MAD68 HE as before: 5 rows");
for (const id of ALL_SHAPES) ok(!overlaps(shapeKeys(id).map((k) => ({ ...k, key: k.index }))).length && shapeKeys(id).length <= 110, `finder shape ${id}: ${shapeKeys(id).length} keys`);
ok(overlaps([{ key: 0, x: 0, y: 0, w: 1, h: 2 }, { key: 1, x: 0.5, y: 1, w: 1, h: 1 }]).length === 1, "the overlap check itself sees an overlap");

// ---- 3.1.1: one table over every layout there is. A key's place on the
// picture, its number, what it sends and its name are four things
{
  // what the finder saves for a shape, drawn again as the page draws it
  const block = (name, keys) => { const at = (c) => keys.findIndex((k) => k.code === KEYCODE[c]), map = keys.map((k) => k.code);
    return boardFromBlock({ name, numKeys: keys.length, pos: keys.map((k) => { const [x, w, y] = keyPos(k); return { x: x / 4, w: w / 4, y }; }), keymap: [map, map, map, map], keySlot: null, stockPid: 0, keys: { a: at("KC_A"), d: at("KC_D"), w: at("KC_W"), s: at("KC_S") } }, BOARD); };
  const all = { ...UI_BOARDS, "MAD68 HE": BOARD, "Soul Instant 68": INSTANT_BOARD };
  for (const id of ALL_SHAPES) {
    // (through the bytes on the keyboard: they have no room for a key's height)
    const keys = shapeKeys(id), at = (c) => keys.findIndex((k) => k.code === KEYCODE[c]);
    const b = boardFromAt32(decodeBlock(encodeBlock({ name: id, numKeys: keys.length, scan: WIRE_SCAN, keys: { a: at("KC_A"), d: at("KC_D"), w: at("KC_W"), s: at("KC_S") }, keySite: keys.map((_, i) => i), keymap: [keys.map((k) => k.code), keys.map((k) => k.fn)], keyPos: keys.map(keyPos) })));
    const drawn = placeKeys(b.layout).keys;
    ok(keys.every((k, i) => { const d = drawn.find((x) => x.key === i); return d.x === k.x && d.y === k.y && d.w === k.w && d.h === k.h; }), `finder ${id}: saved and read back, every key where it was`);
    all[`finder ${id.toUpperCase()}`] = b;
  }
  for (const m of READY_MAPS) all[`map ${m.id}`] = block(m.name, mapKeys(m));
  const known = new Set(BOARD.keycodes.map(([, c]) => c)), odd = [];
  for (const [name, b] of Object.entries(all)) {
    const say = (t) => odd.push(`${name}: ${t}`), p = placeKeys(b.layout), nums = p.keys.map((k) => k.key), main = b.defaultKeymap[0];
    if (overlaps(p.keys).length) say(`keys ${overlaps(p.keys)[0]} overlap`);
    if (nums.some((k) => !Number.isInteger(k))) say("a key without a number");
    if (new Set(nums).size !== nums.length) say("a number twice");
    if (nums.length !== b.numKeys || Math.max(...nums) !== b.numKeys - 1) say(`${nums.length} keys drawn of ${b.numKeys}`);
    if (p.keys.some((k) => k.x < 0 || k.y < 0 || k.x + k.w > p.width + 0.001 || k.y + k.h > p.height + 0.001)) say("a key off the picture");
    if (p.keys.some((k) => k.w < 1 || k.h < 1)) say("a key too small to click");
    const twice = main.filter((c, k) => c > 1 && main.indexOf(c) !== k);
    if (twice.length) say(`two keys send ${twice}`);
    if (b.defaultKeymap.flat().some((c) => !known.has(c) && !(c >= BOARD.moMin && c < BOARD.moMin + 16))) say("a key nobody has a name for");
    // the movement pairs are places: found by what they send, whatever the cap says
    if ((b.pairs || []).length && b.pairs.flat().map((k) => main[k]).join() !== ["KC_A", "KC_D", "KC_W", "KC_S"].map((c) => KEYCODE[c]).join()) say("the pairs are not A/D and W/S");
    if (!(b.pairs || []).length && main.includes(KEYCODE.KC_W)) say("no pairs, and it has a W");
    // Enter: two rows high exactly where the board is ISO or JIS
    const enter = p.keys.find((k) => main[k.key] === KEYCODE.KC_ENTER);
    if (/ISO|JIS/.test(name) !== (enter?.h === 2)) say(`Enter is ${enter?.h} high`);
    if (/ISO/.test(name) && !main.includes(BOARD.keycodes.find(([n]) => n === "KC_NONUS_BACKSLASH")[1])) say("no key next to the short Shift");
  }
  ok(!odd.length, `${Object.keys(all).length} layouts: every key once, on the picture, on no other key, with one job; pairs on A D W S`, odd.slice(0, 6).join("; "));
  for (const m of READY_MAPS) ok(new Set(mapKeys(m).map((k) => k.site)).size === shapeKeys(m.shape).length, `map ${m.id}: every key its own place in the wiring`);
}

// ---- the PC's language: names only, never which key it is
{
  const abc = Object.fromEntries([..."abcdefghijklmnopqrstuvwxyz"].map((c) => ["Key" + c.toUpperCase(), c])), kc = (n) => KEYCODE["KC_" + n];
  const us = { ...abc, Backslash: "\\", IntlBackslash: "\\", Quote: "'", Semicolon: ";", Digit1: "1" };
  const read = (m) => readPcKeys(BOARD.keycodes, { getLayoutMap: async () => new Map(Object.entries(m)) });
  const T = [
    ["US", us, {}, "W A S D"],
    ["UK", { ...us, Backslash: "#" }, { BACKSLASH: "#", NONUS_HASH: "#" }, "W A S D"],
    ["AZERTY", { ...us, KeyQ: "a", KeyA: "q", KeyW: "z", KeyZ: "w", KeyM: ",", Semicolon: "m", Digit1: "&", Digit2: "é", IntlBackslash: "<" }, { Q: "A", A: "Q", W: "Z", Z: "W", M: ",", SEMICOLON: "M", 1: undefined, 2: undefined, NONUS_BACKSLASH: "\u2039" }, "Z Q S D"],
    ["QWERTZ", { ...us, KeyY: "z", KeyZ: "y", Minus: "\u00df", Semicolon: "\u00f6", Quote: "\u00e4" }, { Y: "Z", Z: "Y", MINUS: "\u00df", SEMICOLON: "\u00d6" }, "W A S D"],
    ["Turkish", { ...us, KeyI: "\u0131", Quote: "i" }, { I: "I", QUOTE: "\u0130" }, "W A S D"],
    ["Japanese", { ...us, IntlYen: "\u00a5", IntlRo: "\\", BracketRight: "[", Backslash: "]" }, { INTERNATIONAL_3: "\u00a5", INTERNATIONAL_1: "\\", RIGHT_BRACKET: "[", BACKSLASH: "]" }, "W A S D"],
    ["Dvorak", { ...us, KeyW: ",", KeyS: "o", KeyD: "e" }, { W: ",", S: "O", D: "E" }, ", A O E"],
    ["Russian", { ...Object.fromEntries(Object.keys(abc).map((k) => [k, "\u0444"])), Semicolon: "\u0436" }, { A: undefined, SEMICOLON: undefined }, "W A S D"],
    ["nothing told", {}, { Q: undefined }, "W A S D"],
  ];
  for (const [name, m, want, move] of T) {
    await read(m);
    const off = Object.entries(want).filter(([k, v]) => pcKeys.get(kc(k)) !== v), html = [...pcKeys.values()].filter((v) => /[<>&"]/.test(v) || [...v].length !== 1);
    ok(!off.length && !html.length && pcText("W A S D") === move && (name !== "US" || !pcKeys.size), `${name}: names as the PC types, movement is ${move}`, JSON.stringify([...pcKeys]));
    const enter = { US: "", UK: "iso", AZERTY: "iso", Japanese: "jis", "nothing told": "" }[name];
    if (enter !== undefined) ok(likelyEnter(pcKeys) === enter, `${name}: the key finder starts on the ${enter || "US"} Enter`);
    ok(keycodeOf("KeyQ", BOARD.keycodes) === kc("Q") && keycodeOf("Backslash", BOARD.keycodes) === kc("BACKSLASH"), `${name}: a pressed key is the same key`);
  }
  ok(!(await readPcKeys(BOARD.keycodes, undefined)) && !(await readPcKeys(BOARD.keycodes, { getLayoutMap: async () => { throw new Error("no"); } })) && !pcKeys.size, "a browser that doesn't tell: the US names");
  const none = ["KeyA", "Digit0", "F13", "F24", "Numpad5", "NumpadEnter", "IntlBackslash", "IntlRo", "IntlYen", "KanaMode", "Convert", "NonConvert", "Lang1", "Lang2", "AltRight", "ContextMenu"].filter((c) => keycodeOf(c, BOARD.keycodes) === null);
  ok(!none.length && keycodeName("Enter") !== keycodeName("NumpadEnter") && keycodeOf("Fn", BOARD.keycodes) === null, "ISO, JIS, Korean and number pad keys all have a code", none.join());
}
console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);
