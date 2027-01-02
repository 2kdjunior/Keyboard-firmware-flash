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
  "K10-HE-ANSI": "81049533296e297578aaf08081db5ed105fcfb787094c8ba5b8a7ab128000c2d",
  "K10-HE-ISO": "1c7fb6c420c9767c613430ab38e7ae41f59b5b13d9bf6b4b7529c761e95149f1",
  "K2-HE-ANSI": "edd1abadd43f2b9d0cb6eca3dde39af0b8fc135cde0b16e7dcdeb1702ce85cb7",
  "K2-HE-ISO": "e74571f4696d843bad6be47db29b788efad861e5e6a8908ddd482561eafbf2ad",
  "K2-HE-JIS": "aeea91a4017501c1ba354c53bbda67980b51683de2daa820445fdcce4c198cca",
  "K4-HE-ANSI": "f76f5edb8130502c344e1141f89fe7f2aa11e3be1bb26959eaaf30312ec59474",
  "K4-HE-ISO": "50ce25143331d8643f4223fd5aeb7575526886fc9cba99278fe0d38f3c40d342",
  "K4-HE-JIS": "e5477fb8454488ee927727f91093dd82ef5083bd4e9aa4d1ea5e55c9926457bd",
  "K6-HE-ANSI": "d9d25e7d31e8ef8483e296ba1b64caf578c5930134c36a631cf907f1f7fb81e6",
  "K8-HE-ANSI": "3ffde65a5d3cb26d4165084a350b4ae236b39735b8f0cf9d8f2443d64a627efc",
  "K8-HE-ISO": "17164ae0a0f3832e3506b4c63a86db3f96c78e201fe6c43157b33cec62c7c924",
  "K8-HE-JIS": "edb9a81a56090ae0d347c61112a36486045fbd4367e922653000684c60716c60",
  "L1-HE-ANSI": "cb23c0d438ba744e2597924b3b022893d5e9f815b875c7e3cec5654abe2ad367",
  "P1-HE-ANSI": "2f5ef7a363029a06a6979b5c9c3652ba982945062b8102fcffffb8d6aae54b18",
  "P1-HE-ISO": "9a50637f0cd348b67feea99f82ea4968047f014e338bf3481ba5b37093fb3297",
  "P1-HE-JIS": "8c3094abae8e3a072539eaa100eb6d2883eb605819c968c775933f3ce8036b8d",
  "P2-HE-ANSI": "8aaa2bd13b58a4668b85ccf62c2fa115dd757c8edb5933ced07a66c06e8093cb",
  "P3-HE-ANSI": "033df7862f8ddf71d4ea746fe1fd833d792be68cd314334a171f226eb5a48b63",
  "Q0-HE": "45744b2a612640eed4343dd322510d9f9f7760bbcc39e85be7a93cd508502d3f",
  "Q1-HE-ANSI": "af33253b8d2facad5914cda02303ec9644936e8d5aa16c5a4b361a8f8657e528",
  "Q1-HE-ISO": "fa134be9567910e726714dc90a2c20f4df159ff37353701434b445789f4c91c8",
  "Q1-HE-JIS": "99693b33f939a2f5fb3e731b8733b47b40a7db7c799d72f92ccfddb7c0466bd1",
  "Q12-HE-ANSI": "e2279b5adf5201170d3397e157c5d0dc93fff5b17f53525bb15aeebc0d662834",
  "Q12-HE-ISO": "5ac9c05045ee2b1851f7a0e5aa800b72f5187fd79a1ed76706d688f7e3fb9d39",
  "Q2-HE-ANSI": "08eadd044ce97f88980261effae543e9e03757f7aea65f62f579b9fad0a48336",
  "Q3-HE-ANSI": "5720f653766c855422204a1d3000e6b0a13640dd374b4d7a9120a21789dd3c89",
  "Q3-HE-ISO": "2a67fbc39f3229bf4a0731bb8c9c1adaa7b90afbf41fbf6eb57e2364365eba98",
  "Q3-HE-JIS": "866b658ef7bddc65c41d932ed7ea6855e6dd3e2938cb1c018c48de6dbb043c89",
  "Q4-HE-ANSI": "1b972e6b0433bce44e99de36fcdd06f0bd6efa2135b5e77caff4601b3d1ab27b",
  "Q5-HE-ANSI": "b90100054c6032893d9a0a19789c10dedbe02921cb191b8025c6b2fdaab2764c",
  "Q5-HE-ISO": "fbf52f26cddee823a60a62e68ab787e8fe0505a38cced8dc592a1dfdca97dea9",
  "Q5-HE-JIS": "6c4482e0055249edd394218043be6ce64fa2c2f6a315c0610965f65deba4ed5a",
  "Q6-HE-ANSI": "3ee511fb01b79b1f79455baf9cd34b7b3c7fcef0d4ef5b98f09a4ed24c6e0dab",
  "Q6-HE-ISO": "3d226e7996a56ee801cdecc388a0db32395f2ae09fbdfba0673a66a125b3359c",
  "Q6-HE-JIS": "e3506e2132b8d8d79348dcea04823bab945ebcef3caa7fc0fc9c647f15a383ba",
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
