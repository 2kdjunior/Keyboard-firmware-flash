// Keychron and Lemokey Hall effect keyboards: the 17 models / 35 layout
// variants in Keychron's GPL QMK source (branch 2025q3 @ 57e682c), every one an
// STM32F401xC (256 KB flash, 64 KB RAM) whose update mode is ST's ROM DFU,
// USB 0483:DF11. Source: research/any-keyboard-2026-12-16/keychron.md
// (per-model table; nothing here was run on a keyboard).

export const KEYCHRON_VID = 0x3434;
export const LEMOKEY_VID = 0x362d;
export const SOUL_KEYCHRON_VERSION = "2.19";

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

// SHA-256 of each bundled Soul build, from docs/FIRMWARE-3.0.md
const KEYCHRON_SHA256 = {
  "K10-HE-ANSI": "94c49d42089624691fe78bba4d58f41c468f8da1b88aa393ca6305e3d408e495",
  "K10-HE-ISO": "61da0d14af387bf3824e3fcb22b1c29e75a0c41c033668f84e745c8e5fff7631",
  "K2-HE-ANSI": "fa7a9732ed19662c6f9f5185b0e9fac3b9d68f4c77144db42aefeec733ae8e1e",
  "K2-HE-ISO": "c9f49aa3d9005d3e4e651f26f89e310faf8904f08b60db04ecd391f64e4565eb",
  "K2-HE-JIS": "44636a83eea54ed83ca98a6c059f5e019d0eae8142c4817f5760784436a85d8a",
  "K4-HE-ANSI": "6a3970790d216af835291aeab64e5d7b12ace91fb368005d7d10fb7f0bac6c5a",
  "K4-HE-ISO": "a653bf7273baf81eee4c2c55a06eae61f81d2bf798d285631683a09f29a7e21d",
  "K4-HE-JIS": "86bfe93558607249c39b481688a6a4e5f89e4514c55f469d3c9e56429d51b992",
  "K6-HE-ANSI": "d26d169b6aeda3104c4c5049c58b0c630f1a14f55e47bad4335a9a4802f3f078",
  "K8-HE-ANSI": "2afc5a11f33d4db6ac52fe06ab0ccc07a71de191c4e07eab07b625e66b4cb52d",
  "K8-HE-ISO": "834df7b09035a84ded81896cf21f94233d851ba38a58bd050fbfe4cb07bb357e",
  "K8-HE-JIS": "d9a7dce99d002bf9123f83833239730984436fee716aed3e12b723ef490efe1b",
  "L1-HE-ANSI": "9c9c2224790c6d86b7075a6442105814996d02275e555c7cd8e9899664cddf20",
  "P1-HE-ANSI": "4205146f47a2cd6bb1b956a9231677749b23b9f534fe431eb6209504f71d4193",
  "P1-HE-ISO": "e4ee5799e9e40fb7bff6e6f0c444389778adff263c40ca01a47d25feb592e721",
  "P1-HE-JIS": "f9985f540aebc30df8b86c682b1b91f071719810456beaa93e1425d0e8645e5b",
  "P2-HE-ANSI": "9279c3eaf173e5b9287e98b869b4921d5706cc3f7e115134209d75d94b7ed6ef",
  "P3-HE-ANSI": "5985ae47b863f77fbb1b7882133e944f7f00f62c292543c2073efb741de04b12",
  "Q0-HE": "0e76f121952068dafbf2d1f2987d6d5d241493d1b381be8839e0e60d0ead5d8d",
  "Q1-HE-ANSI": "b5abc6d286ca51fe87b926263a64f57170656c8946a967c85475886c2beb93bc",
  "Q1-HE-ISO": "b32b09781b04f08bad747c33aadb9a4e91140ccd81f61f564d6c05ad5a53c90f",
  "Q1-HE-JIS": "60e5a3e24ae108406560a9cb4586aef0beccd54a162755305563e93905f2a817",
  "Q12-HE-ANSI": "e81aed7aca6abd02ce6e772b7cec6849537a82601506d0e9fada278741ea16d2",
  "Q12-HE-ISO": "93919faa619fa51105974787b6f8dd88e277ba696efea7007a3cf77aeb9d7fe3",
  "Q2-HE-ANSI": "2bc0872c9fdb8d26a975fe64145ec67604b59f52c57c53f12b9e08de6a038572",
  "Q3-HE-ANSI": "998ab93d095ce5205d6f4e3d7b98d4ca721786688aa231b6f25acabce42d0f24",
  "Q3-HE-ISO": "762de798d6b26b726dd8d97b813ce2a75051fb305eaaefb418925b3af2d2f63e",
  "Q3-HE-JIS": "548e19df5659e602576423a6a5ffc77d5223fcef52148979d4b901222578179c",
  "Q4-HE-ANSI": "738252bb1ca2c95db9f758a3b0212109b359bbfffd28d4144424c9b0c797ca8e",
  "Q5-HE-ANSI": "34e549b02e8ee7e26e5605e0a48234e4fc950e2a606a751b4088d13d88d85d1e",
  "Q5-HE-ISO": "fc6bd01c71ca407fe0b032210f119906ba97620116f4972fda38eee50f2b9298",
  "Q5-HE-JIS": "7a65c0e0429af875a01f1caae569533704f689d9ff91cc3d48ecebf8129cb116",
  "Q6-HE-ANSI": "d076a03c8dbfe8243de15f371bdcf8d4d18af4724bd0c5751d5b76ac67426fca",
  "Q6-HE-ISO": "5079a6381cba5e501aa640093c0176a4a2008f4e86252ad3fa9cd4d6b6b96170",
  "Q6-HE-JIS": "84e77b0091010b901976dff431503c787ef7809d327e15e9475d1c95b67e339f",
};

// One entry per layout variant: { id, brand, model, layout, name, vid, pid, keys, file, sha256, entry }
export const KEYCHRON_VARIANTS = MODELS.flatMap(([brand, model, layouts, entry = "esc"]) => layouts.map(([layout, pid, keys]) => {
  const id = `${model.replace(/ /g, "-")}${layout === "Numpad" ? "" : "-" + layout}`;
  return {
    id, brand, model, layout, name: `${brand} ${model}${layout === "Numpad" ? "" : " " + layout}`,
    vid: brand === "Keychron" ? KEYCHRON_VID : LEMOKEY_VID, pid, keys, entry,
    file: `firmware/keychron/Soul-Keychron-${id}-v${SOUL_KEYCHRON_VERSION}.bin`,
    sha256: KEYCHRON_SHA256[id],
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
