// Status lights, Mac keyboard and Caps Word (3.1), plain Node: the option bits
// against the firmware's own struct, one change keeping every other bit, the
// colours both ways, the keys a layer lights, and backup and restore.
//   node app/tests/statuslights_check.mjs
import fs from "node:fs";
import { Keyboard, OPT, CMD } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { hsvToHex, hexToHsv, shownHex, layerKeys, modeOf, modeBits, MODES } from "../statuslights.mjs";
import { collectKeyboard, applyKeyboard, describeKeyboard, toJson, fromJson } from "../share.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const h = fs.readFileSync(new URL("../../fw/include/eeconfig.h", import.meta.url), "utf8");
const body = /struct __attribute__\(\(packed\)\) \{((?:(?!struct)[\s\S])*?)\};\s*uint16_t raw;\s*\} eeconfig_options_t;/.exec(h)[1];
const bits = {};
let at = 0;
for (const m of body.replace(/\/\/.*$/gm, "").matchAll(/\b(?:bool|uint16_t|uint8_t)\s+(\w+)\s*:\s*(\d+)\s*;/g)) { bits[m[1]] = [at, +m[2]]; at += +m[2]; }
const mask = (n) => ((1 << bits[n][1]) - 1) << bits[n][0];
ok(OPT.MAC === mask("mac_mode_enabled") && OPT.CAPS_LIGHT_OFF === mask("caps_indicator_disabled") && OPT.LAYER_LIGHT_OFF === mask("layer_indicator_disabled")
  && OPT.LAYER_MODE === mask("layer_indicator_mode") && OPT.SHIFT_CAPS_WORD === mask("caps_word_both_shifts"), "the option bits are the firmware's");
const enumBody = /typedef enum \{\s*(LAYER_INDICATOR_EFFECT[\s\S]*?)\} layer_indicator_mode_t/.exec(h)[1];
ok([...enumBody.matchAll(/LAYER_INDICATOR_\w+/g)].length === MODES.length && /EFFECT = 0,\s*LAYER_INDICATOR_OFF,\s*LAYER_INDICATOR_WHOLE_BOARD,\s*LAYER_INDICATOR_PASS_THROUGH/.test(enumBody), "the four modes, in the firmware's order");
ok([0, 1, 2, 3].every((m) => modeOf(0xf1ff & ~OPT.LAYER_MODE | modeBits(m)) === m), "mode in and out of the options word");

{
  const sent = [];
  const fake = fakeKeyboard({ options: 0xf05d });
  const kb = new Keyboard(async (out) => { sent.push(out[0]); return fake(out); }, 68);
  for (const [m, v] of [[OPT.MAC, 0], [OPT.MAC, OPT.MAC], [OPT.LAYER_MODE, modeBits(2)], [OPT.SHIFT_CAPS_WORD, OPT.SHIFT_CAPS_WORD], [OPT.CAPS_LIGHT_OFF, OPT.CAPS_LIGHT_OFF]]) {
    const was = fake.options();
    await kb.setOptionBits(m, v);
    ok((fake.options() & ~m) === (was & ~m) && (fake.options() & m) === v, `mask 0x${m.toString(16)}: 0x${was.toString(16)} -> 0x${fake.options().toString(16)}, no other bit`);
  }
  const n = sent.filter((c) => c === CMD.SET_OPTIONS).length;
  await kb.setOptionBits(OPT.MAC, OPT.MAC);
  ok(sent.filter((c) => c === CMD.SET_OPTIONS).length === n, "nothing to change: nothing written");
}

ok(hsvToHex([0, 255, 255]) === "#ff0000" && same(hexToHsv("#ff0000"), [0, 255, 255]), "red both ways");
ok(same(hexToHsv("#00ff00"), [85, 255, 255]) && same(hexToHsv("#ffffff"), [0, 0, 255]) && same(hexToHsv("#000000"), [0, 0, 0]), "green, white, black");
ok(same(hexToHsv("#ffffff", 180), [0, 0, 180]) && hsvToHex([0, 0, 180], 180) === "#ffffff", "a keyboard with less than full brightness");
ok(shownHex("#000101", hexToHsv("#000101"), 255) === "#000101" && shownHex("#00ff00", [0, 255, 255], 255) === "#ff0000", "the picker keeps a colour that still matches the keyboard");
ok(shownHex("#1ee3f0", hexToHsv("#1ee6f0"), 255) === "#1ee3f0" && shownHex("#1ee6f0", hexToHsv("#1ee6f0"), 255) === "#1ee6f0", "a nearby shade can map to the same HSV the keyboard already has");

{
  const maps = [[4, 5, 6, 0], [1, 9, 1, 0]];
  ok(same([...layerKeys(maps, [], 1, 0)], [1]), "a layer lights the keys that do something on it");
  ok(layerKeys(maps, [], 1, 2).size === 4 && same([...layerKeys(maps, [], 1, 3)].sort(), [0, 1, 2]), "whole board; and what passes through");
  ok(layerKeys(maps, [[1, 2, 3]], 1, 0).has(2), "an advanced key on the layer counts");
}

// Backup: options and colours go in, show in the preview, and come back
{
  const fake = fakeKeyboard({ options: 0x0044 });
  const kb = new Keyboard(async (out) => fake(out), 68);
  const caps = { N: 68, layers: 4, gameKeys: true, v208: true, numProfiles: 4 };
  const file = toJson(await collectKeyboard(kb, caps), {});
  const colour = await kb.rgbCaps(), l2 = await kb.rgbLayer(2);
  await kb.setRgbCaps([1, 2, 3]); await kb.setRgbLayer(2, [4, 5, 6]);
  await kb.setOptionBits(OPT.MAC | OPT.SHIFT_CAPS_WORD | OPT.LAYER_MODE | OPT.CAPS_LIGHT_OFF, OPT.SHIFT_CAPS_WORD | modeBits(3));
  const next = fromJson(file), cur = await collectKeyboard(kb, caps);
  const lines = describeKeyboard(cur, next, { keyName: String, label: String, mm: String }).flatMap((g) => g.lines).join(" / ");
  ok(/Caps Lock light colour/.test(lines) && /Layer light colours/.test(lines) && /Caps Word, status lights/.test(lines), "the preview names them: " + lines);
  await applyKeyboard(kb, next, cur, caps);
  ok(same(await kb.rgbCaps(), colour) && same(await kb.rgbLayer(2), l2) && fake.options() === 0x0044, "restore puts colours and options back");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
