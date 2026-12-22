// Keychron and Lemokey Hall effect keyboards: the 17 models / 35 layout
// variants in Keychron's GPL QMK source (branch 2025q3 @ 57e682c), every one an
// STM32F401xC (256 KB flash, 64 KB RAM) whose update mode is ST's ROM DFU,
// USB 0483:DF11. Source: research/any-keyboard-2026-12-16/keychron.md
// (per-model table; nothing here was run on a keyboard).

export const KEYCHRON_VID = 0x3434;
export const LEMOKEY_VID = 0x362d;
export const SOUL_KEYCHRON_VERSION = "2.10";

// [brand, model, [[layout, pid, keys]], entry]   entry: how to reach the update mode
const MODELS = [
  ["Keychron", "Q0 HE", [["Numpad", 0x0b00, 27]], "q0"],
  ["Keychron", "Q1 HE", [["ANSI", 0x0b10, 82], ["ISO", 0x0b11, 83], ["JIS", 0x0b12, 86]]],
  ["Keychron", "Q2 HE", [["ANSI", 0x0b20, 67]]],
  ["Keychron", "Q3 HE", [["ANSI", 0x0b30, 88], ["ISO", 0x0b31, 89], ["JIS", 0x0b32, 92]]],
  ["Keychron", "Q4 HE", [["ANSI", 0x0b40, 61]]],
  ["Keychron", "Q5 HE", [["ANSI", 0x0b50, 102], ["ISO", 0x0b51, 103], ["JIS", 0x0b52, 106]]],
  ["Keychron", "Q6 HE", [["ANSI", 0x0b60, 109], ["ISO", 0x0b61, 110], ["JIS", 0x0b62, 113]]],
  ["Keychron", "Q12 HE", [["ANSI", 0x0bc0, 103], ["ISO", 0x0bc1, 104]]],
  ["Keychron", "K2 HE", [["ANSI", 0x0e20, 84], ["ISO", 0x0e21, 85], ["JIS", 0x0e22, 87]]],
  ["Keychron", "K4 HE", [["ANSI", 0x0e40, 100], ["ISO", 0x0e41, 101], ["JIS", 0x0e42, 103]]],
  ["Keychron", "K6 HE", [["ANSI", 0x0e60, 68]]],
  ["Keychron", "K8 HE", [["ANSI", 0x0e80, 87], ["ISO", 0x0e81, 88], ["JIS", 0x0e82, 91]]],
  ["Keychron", "K10 HE", [["ANSI", 0x0ea0, 104], ["ISO", 0x0ea1, 105]]],
  ["Lemokey", "L1 HE", [["ANSI", 0x0510, 86]]],
  ["Lemokey", "P1 HE", [["ANSI", 0x0610, 82], ["ISO", 0x0611, 83], ["JIS", 0x0612, 86]]],
  ["Lemokey", "P2 HE", [["ANSI", 0x0620, 66]]],
  ["Lemokey", "P3 HE", [["ANSI", 0x0630, 87]]],
];

// One entry per layout variant: { id, brand, model, layout, name, vid, pid, keys, file, entry }
export const KEYCHRON_VARIANTS = MODELS.flatMap(([brand, model, layouts, entry = "esc"]) => layouts.map(([layout, pid, keys]) => {
  const id = `${model.replace(/ /g, "-")}${layout === "Numpad" ? "" : "-" + layout}`;
  return {
    id, brand, model, layout, name: `${brand} ${model}${layout === "Numpad" ? "" : " " + layout}`,
    vid: brand === "Keychron" ? KEYCHRON_VID : LEMOKEY_VID, pid, keys, entry,
    file: `firmware/keychron/Soul-Keychron-${id}-v${SOUL_KEYCHRON_VERSION}.bin`,
  };
}));
export const KEYCHRON_MODEL_COUNT = MODELS.length;

// Newer hardware revisions and models not in the public source: their USB
// IDs are known from Keychron's firmware page, their wiring and sensors are
// not ("updated hardware", TMR sensors on some). Research, never installed.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const KEYCHRON_RESEARCH = [
  { pids: range(0x0b13, 0x0b17), name: "Keychron Q1 HE (newer revision)" },
  { pids: [0x0b33, 0x0b34], name: "Keychron Q3 HE (newer revision)" },
  { pids: [0x0b53], name: "Keychron Q5 HE (newer revision)" },
  { pids: range(0x0b63, 0x0b66), name: "Keychron Q6 HE (newer revision)" },
  { pids: range(0x0e24, 0x0e2a), name: "Keychron K2 HE (newer revision)" },
  { pids: range(0x0e43, 0x0e46), name: "Keychron K4 HE (newer revision)" },
  { pids: range(0x0ea3, 0x0ead), name: "Keychron K10 HE (newer revision)" },
  { pids: [0x0ba8], name: "Keychron HE (newer model)" },
  { pids: [0x0bb0], name: "Keychron Q11 HE (split)" },
  // Round 5 (newer): in Keychron Launcher's product list (as saved by
  // PashOK7/HallJoy, docs/research/keychron-catalog-sources/87582673x),
  // not in Keychron's public source (2025q3, hall_effect_playground)
  { pids: [0x0e30, 0x0e31, 0x0e32], name: "Keychron K3 HE" },
];
// Wired-only 8000 Hz boards ("Q HE 8K"). Round 5 (newer, 2026-12-22):
// - USB IDs: Keychron Launcher's own product entries (vendorProductId and
//   pid fields), saved by PashOK7/HallJoy in
//   docs/research/keychron-catalog-sources/{875827216..875827296}-launcher.json
//   and firmware/10x0-*.json (Launcher API answers with the stock .bin URLs).
// - Every one of them has "bootloader": "XJ" in Launcher, where the
//   STM32F401 boards have none: not ST's ROM DFU.
// - Chip: Keychron's own spec page for the Q19 HE 8K says "MCU HPM5321
//   (1 MB)", the Lemokey L5 HE 8K launched with "RISC-V 32-bit HPM5321ICB"
//   (Notebookcheck, 2025-02-10), and the Q1 HE 8K page says "MCU 1MB", which
//   no STM32F401 / AT32F405 has. "XJ" reads as XianJi (先楫), HPMicro's
//   Chinese name. So: HPMicro HPM5321 (RISC-V) [strong inference].
// - None of them is in Keychron's public QMK source, so no wiring is known.
// The rows with pids: [] have no public USB ID: listed, never matched.
const KC8K = [
  ["Q1 HE 8K ANSI", [0x1010]], ["Q1 HE 8K ISO", [0x1011]], ["Q1 HE 8K JIS", [0x1012]],
  ["Q2 HE 8K", [0x1020]],
  ["Q3 HE 8K ANSI", [0x1030]], ["Q3 HE 8K ISO", [0x1031]], ["Q3 HE 8K JIS", [0x1032]],
  ["Q5 HE 8K", [0x1050]], ["Q6 HE 8K", [0x1060]],
  ["Q16 HE 8K", []], ["Q19 HE 8K", []],
];
export const KEYCHRON_8K = [
  ...KC8K.map(([m, pids]) => ({ id: m.replace(/ /g, "-"), name: `Keychron ${m}`, vid: KEYCHRON_VID, pids })),
  { id: "Lemokey-L5-HE-8K", name: "Lemokey L5 HE 8K", vid: LEMOKEY_VID, pids: [] },
];
export const KEYCHRON_8K_CHIP = "HPMicro HPM5321 (RISC-V), by Keychron's own specs [strong inference]";

export const keychronVariantByUsb = (vid, pid) => KEYCHRON_VARIANTS.find((v) => v.vid === vid && v.pid === pid) || null;
export const keychron8kByUsb = (vid, pid) => KEYCHRON_8K.find((k) => k.vid === vid && k.pids.includes(pid)) || null;
export const keychronResearchByUsb = (vid, pid) => (vid === KEYCHRON_VID ? KEYCHRON_RESEARCH.find((r) => r.pids.includes(pid)) : null) || keychron8kByUsb(vid, pid);

// How to put each board in its update mode (no case opening)
export function updateModeSteps(v) {
  const key = v.entry === "q0" ? "the 〇 key" : "Esc";
  const button = v.entry === "q0" ? "the reset button under the 0 key's keycap" : "the reset button under the spacebar keycap";
  return [
    "Set the switch on the back to Cable, and unplug the keyboard.",
    `Hold ${key} and plug the cable in, then let go. If that does nothing (no firmware, or Soul is on it), pull off ${v.entry === "q0" ? "the 0 keycap" : "the spacebar keycap"} and hold ${button} instead while plugging in.`,
    "The lights stay off and the keyboard does not type: it is in the chip's own update mode (it shows up as \"STM32 BOOTLOADER\", USB 0483:DF11).",
  ];
}
