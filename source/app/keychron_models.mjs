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
  "K10-HE-ANSI": "27d5f3566564739d47c97066fbf9c9dbd7c29ae486c722b45b3dc7c60e28f634",
  "K10-HE-ISO": "1416f15cbddc0aeba34baf3d92a1d8784e66665ccaaba6143d29ed9191c3dd27",
  "K2-HE-ANSI": "62fa69746ad5281cc885f01e2ae21bc4cbf107d2cadb1c6d9c55c6bfe44729ab",
  "K2-HE-ISO": "03d0822deed77dfabde629b83602139d0c90b0c9aafa2c2778b5347d7fc14ca8",
  "K2-HE-JIS": "cde4f3e4314b73e37566d9f1ef2e403c5aa2b0c1f23a8b44bc97ec774e2e840d",
  "K4-HE-ANSI": "e6fa294ea46d4b163c519dca932b61f604fb2e55100710018f663673e9882a46",
  "K4-HE-ISO": "f2cb783b536749d224943791cef76d94d6b8c5d94dcd4c734433fc67ce61788e",
  "K4-HE-JIS": "386a7f8ceb619ece37e435c1b69d8a4388c0f892a4b02c98c39e780a8134211b",
  "K6-HE-ANSI": "34d057a95eddff2f4f33416c73ea3c0d6fc45388b93debd2adfb7bc856d299b6",
  "K8-HE-ANSI": "45b3758309c05d545003608d36e048bd74dcaf743b9ea2af7192d4450bf116b6",
  "K8-HE-ISO": "41e2bbce43056981663b1b0b7e952ba4ae4bad934b4fe1d9796ae4e98eaee354",
  "K8-HE-JIS": "ebbf2ba5d6907ac7005e13cf2fba2014b0d592b5e00b152e746735da460970cb",
  "L1-HE-ANSI": "97728c5289c804d17a73f990ae8f00d1bc5b27a3a69a4f9dc6cac8583b0d53f5",
  "P1-HE-ANSI": "e5113fc45dd1660ee57ac3411a209ddf298875cb085e75b02aaaa6f2bcc12a36",
  "P1-HE-ISO": "55275d4d3f6139722a336e44ca258d622f84820000e9104352eaccefc2d1dfb1",
  "P1-HE-JIS": "ae403d69af89e2a9adda0fb4a015122c028ebb8d8103cbcdec405adb89edf0a6",
  "P2-HE-ANSI": "5e729b1d08f19a5c498650e3a35ca9bfe981ad81b7be8d78d63fa41940aac469",
  "P3-HE-ANSI": "afb408a223253af6e5fd80ec1f0242702f9509a791b53cab7073b3c0b9c58653",
  "Q0-HE": "4f8032a54ae2af09b55382042d7b09b8ca831f4c9a26b8b513203c143708baae",
  "Q1-HE-ANSI": "c7ed53b590517179e66f0fdf5e046aa04d669825260a991399c4e4740855e763",
  "Q1-HE-ISO": "e95cea0270bbc228a08622cce4acc08fdf6ab1735d57d1adec0191f41563229c",
  "Q1-HE-JIS": "2d53109a162541ab7ecfecdb2d125084e7c66a2617a2096fec8a1f3678e9fcaf",
  "Q12-HE-ANSI": "4d1e6784c541ad680516492e39834de74f4e7d88ce4033f2d787799f9d13d9ae",
  "Q12-HE-ISO": "53890731e9d0474246f8e82e06ac36adda17b926dea4142dfd97f36166e26cde",
  "Q2-HE-ANSI": "1816523550097c85aa428af82d2ff879a18770173429586e903a19e3ad2dff29",
  "Q3-HE-ANSI": "4fe73c9602028cd8c5cc64b68e8b919384071fe06aaad435e65b8a888f446f44",
  "Q3-HE-ISO": "072b0e8843cfe3112ec14e7d5749e15b42b6012c34c952a1cbc9b06a17d66984",
  "Q3-HE-JIS": "86cf8221cc5e5ced709622a36b12045d925350ed2a09858d4171d0599e1da17a",
  "Q4-HE-ANSI": "301089568c27087551dd360ba528a05ecd170e1ba636cf33c67053e79cc34620",
  "Q5-HE-ANSI": "2708e3e7660a90df1e7f63a4a36b9b8c96aa9f5527e4139bf0851462e006ec45",
  "Q5-HE-ISO": "8c06dab17aa988e78506503d46f27d5c31378395a861b18240842a4989ea729a",
  "Q5-HE-JIS": "711d8049568dd555b3693a7d98c76037a0f53628b944259481a83d9022a84a2b",
  "Q6-HE-ANSI": "3a2d2780861c3736a07280dd26c0c639e088a1b98af1d5c599ea4edd0a00044c",
  "Q6-HE-ISO": "dd1a3659644d007ef1b39a5e8a5923430112aaaff0436366bcb8c458198a9507",
  "Q6-HE-JIS": "0837519f3c46ba22941f4fb4a071e960095d121a65581a8d3438f4fd974ac6f1",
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
