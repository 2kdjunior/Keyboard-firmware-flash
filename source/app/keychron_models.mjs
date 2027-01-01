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
  "K10-HE-ANSI": "e574c38bab3faad2ad56e19f3513cbb0c492b86c1c1f9df35326d45892d6b0d5",
  "K10-HE-ISO": "996d7689f45db7a6673baca1caaf4b526f800023546ac66158f88389924e1bcd",
  "K2-HE-ANSI": "882c3b22e4737c9ae25e9e15df23b5984dc1677d66a0a7a876fda1069e6393ea",
  "K2-HE-ISO": "c110327ba27cf928d617453b015f4d31c95944f06d3bde6b9c5bfcb998b910b2",
  "K2-HE-JIS": "836f04b940265619d93e6110098d796c2dd236155a49adbede53a34e2265cc14",
  "K4-HE-ANSI": "a5e11b5ea87af6c3300486aaca17ab0e667967450cfdeda9a870a0053d187eae",
  "K4-HE-ISO": "cb0a9cab1e817fedeaab5a6a41bfa867649be006935216566d012a45fee77c18",
  "K4-HE-JIS": "be2ef08e931c187b0a753bc82859a4b1b975441065fa94a5c427acf32517f3d3",
  "K6-HE-ANSI": "2011756921ca72727950bc94b96760cec231ff6fc5c7b54ee2daa73e94c89b5f",
  "K8-HE-ANSI": "459bbb4dd38ace537a314e034bc8f4eb73ae0daa9d3f16d9cbac920164034073",
  "K8-HE-ISO": "408bc3d315364e8f3c86311f39d7ab0069bfaed31248c0a7f8b80e80fe417e3b",
  "K8-HE-JIS": "b36c581302ddf160f539f86a62b3675cf49f5928fdad931bd1c7197fea8edf86",
  "L1-HE-ANSI": "fe52d31ebc0efd490d1ee08884870267b9dd7d5b4a9061132930ee1b3939c808",
  "P1-HE-ANSI": "12a786441fba0ce1459b5bfc68b4d35f30c0056cc0a21313eb446de5684b62a6",
  "P1-HE-ISO": "fe9f9743b6303bb6e4a8196bbe719e2c54f8708fb926da22c6c06668c366c1f9",
  "P1-HE-JIS": "9032cc75f41785c6ce99f5cf6ef38c31e214295d67493dc429427a94806c2c58",
  "P2-HE-ANSI": "0354124ea337019fa521afd54c9b9ed2b158604bd4fdd19b05254992961e69a2",
  "P3-HE-ANSI": "7350b4b8ce0c01a62e58f94ba969e5cdc20974c2972a42ebc2ed760d4f810e2e",
  "Q0-HE": "6c9e02b30147338780ae1345ef3af8e02a14f7e5a19c16e2dd28784bc26faf1b",
  "Q1-HE-ANSI": "c4ac7829628f37141f0c8138096541fcb9ac257655c45839290b1145da3be1e4",
  "Q1-HE-ISO": "26f2cd17051109a41bc76b686b0089c98dedc752d5c5d54cc5b0501e3711ec58",
  "Q1-HE-JIS": "017a4277d13034b2701a50164b827a9ef102dbb27b65c0c36c1710be35d79eca",
  "Q12-HE-ANSI": "bf2897b16e0af95732baa3052e8ae13dac433f90a1f5b3eeb744ac46f1c30056",
  "Q12-HE-ISO": "a31e5afcc3949f1a93de4455d27811cfbfe3c5d827ba71e1d639f6bd5d33d12b",
  "Q2-HE-ANSI": "4903dbb1124625df50ef9878f259a729accc3657c57761e40e503ba1b7bdeea0",
  "Q3-HE-ANSI": "28d43f3ecc3b87a50ca6cfc5080df64cd75b353e97aae2202bda798b2b475500",
  "Q3-HE-ISO": "4cf2c49430a86c247d0e33edc384e16b48c324c26419c7b51f84da8325316ab2",
  "Q3-HE-JIS": "54555596da46a6ddc3fbf40f123071cab45c1f3fa9804e56b8ce70463eb502cf",
  "Q4-HE-ANSI": "309bdc4a2f7a2366742c7a079c0bed3d3de07b10cb06a8a05f698676b2d704b4",
  "Q5-HE-ANSI": "923b2e2c7c3b60de0e51c1a110bf54234dac2be95a26bc148f421296e1c37ed2",
  "Q5-HE-ISO": "3dd52cb06ae122b9be99241554065de7fd98df8261231f5394347b8e116089fa",
  "Q5-HE-JIS": "f06c91054c9a200bd3d585ff130becf3831a57ec243acb9f373c280f6e58fec7",
  "Q6-HE-ANSI": "d7b5fc92fffe204dc7b540fed75c70b1a77622c760d802c90975e4bdc1502e31",
  "Q6-HE-ISO": "c3b6c0504a1d9a24f7c9ae51dc68632cb44c53306354539fa088d086b0ab6378",
  "Q6-HE-JIS": "643417bb16509130b74b06c04993b5f47fa7853d43d4e8df07e618e923d1cce7",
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
