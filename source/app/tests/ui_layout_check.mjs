// Every key picture draws well (3.0): no two keys on top of each other, every
// key there once, sizes from numpad to full, ISO/JIS Enter and knobs; the
// finder's shapes and the MAD68 HE too.
//   node app/tests/ui_layout_check.mjs
import { placeKeys } from "../ui/layout.mjs";
import { UI_BOARDS } from "../ui/boards.mjs";
import { BOARD } from "../board.js";
import { KEYCHRON_VARIANTS } from "../keychron_models.mjs";
import { SHAPE_IDS, shapeKeys } from "../at32layouts.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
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
for (const id of SHAPE_IDS) ok(!overlaps(shapeKeys(id).map((k) => ({ ...k, key: k.index, h: 1 }))).length, `finder shape ${id}`);
ok(overlaps([{ key: 0, x: 0, y: 0, w: 1, h: 2 }, { key: 1, x: 0.5, y: 1, w: 1, h: 1 }]).length === 1, "the overlap check itself sees an overlap");
console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);
