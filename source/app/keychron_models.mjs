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
  "K10-HE-ANSI": "f701b9897b3704ae2c350841eed0715c63548bfa1dbad180de7b86d629e2601b",
  "K10-HE-ISO": "bceaff56a8c67f86ecc9423abce05a02d066471122b10bc89858c9ea3173da9f",
  "K2-HE-ANSI": "c40fd59ad788064cdaa14204c3ac57b9b51a62efeaddcd0ef16cfce57387da1f",
  "K2-HE-ISO": "edba8c90f0b950cc5f47ca26db138e8b054d3a1f025fa9cfab06dbb8ab6de324",
  "K2-HE-JIS": "b863410fc1b92e7334cf772dd4a00c09cb86060ac16352e2e0b49e11ed39a6cf",
  "K4-HE-ANSI": "c3d287a53ac7f6ab36f25cb9dc1f295a3852b9941a8756cb9d70283442ca2388",
  "K4-HE-ISO": "f06439f93b29847572cac8b29376c0a868d1a76d95355b71ac07449a093bcc8f",
  "K4-HE-JIS": "d89d405a992d3a5280f9db6b966f95d93f3ede8254d637efc8a4db22620f828e",
  "K6-HE-ANSI": "d78d6dc90774ac6d6247ff37a150a685ded44e2064d3de825922082a07f2dd4c",
  "K8-HE-ANSI": "d8779098ad1ea3fef253fc41395b99f365ee507afa874b45f78518f077efa04a",
  "K8-HE-ISO": "0d57ab01bdd8074cf5c94a395365b89c63e7878a30d95426cffb146d46062398",
  "K8-HE-JIS": "383f529ca83967b55669228c4207db19ee56edbe15a4ef8584ceeb40059595d6",
  "L1-HE-ANSI": "4167c5a4fe0df857c0fac3dabb94ac3bc7162ed0b8b721afdb3540dcc66b4982",
  "P1-HE-ANSI": "f14f0a60531302e32c3514d5d14d645ef70be3e43e016c27ad9a9ab9d34f922e",
  "P1-HE-ISO": "6bfc86082e9726dcc6d6c40c16ebdab340bc7dcdd9d00740e0fd08d2aa00e6cc",
  "P1-HE-JIS": "6bafc8fea3918723f8c0d30625fb7b9e29d44ab99ca5cb3a1132f215278e3ff0",
  "P2-HE-ANSI": "6d295e955da859333dda7bcf08f28b187b8e38d8200ae215d2525718420aa065",
  "P3-HE-ANSI": "fdd748ea7975c227441667deadd4acfa898486b4b4ba09c60cbdb0a2cadac885",
  "Q0-HE": "f307d140821d84a749b4d38cdbc08d532567ae57324de8e6dff29950200c22f0",
  "Q1-HE-ANSI": "57e36f4ac7316b5eca1765ff7f2d890f9688f01fa045b0f4cafdceb67a454897",
  "Q1-HE-ISO": "85d6f9b4d895b72d2b71ea7b962911739d7da9f0cf8241b257caf42de671e2f3",
  "Q1-HE-JIS": "f41bab3911f9229b1de59449bb7bec3467178e99800378c572e02484c00f23b0",
  "Q12-HE-ANSI": "dd245e2f5ebc0e6b60e86a4b68f7fa085f047fdb27b8106723be17acf8febef6",
  "Q12-HE-ISO": "5c0617a00b972271a25b28e9d117dc0b23f1c9053acb25cee2a177384ef74d37",
  "Q2-HE-ANSI": "295cc8ba52f4be4b4ad74c07edb99129daefbdae028b1791340c3dfe14e43077",
  "Q3-HE-ANSI": "5da87d3aacc749e1efb4e8f973942e421061d8fb8f6f11c7969b1fb343fdd92f",
  "Q3-HE-ISO": "8d0f322dab6d51ec48773eaee901cdf7a7363044f4145be08ad142383d34a713",
  "Q3-HE-JIS": "5ab8fd6b3a80a961541a482c1069c5161aa94678660cc5b1b049c02d225597e1",
  "Q4-HE-ANSI": "ab54f64148156a0d0e0f1fda97a3837ad99bdc1715fad9b285e85ec2241dab68",
  "Q5-HE-ANSI": "32c3344f3e9cf8f87b2bebbeb7b53c8e944a79ab2fe0bc84885db6f4f3272c10",
  "Q5-HE-ISO": "06c792a9b935face03d291aae9ab3842c5dcd9add4fedd6f6df2ff5fc09a40e3",
  "Q5-HE-JIS": "1f641433e4c6de6efd8db7dd953c01ad137d63d4edf43287a371fb177b5b725a",
  "Q6-HE-ANSI": "0174d7b01ef209d21d7fdf680c17ba050e7260ee35c7785c568d96f9393b39d1",
  "Q6-HE-ISO": "3b172053b0ca94eeafe076fb4af0db3b4ffe6e368f5663de0728a466f0e1ac09",
  "Q6-HE-JIS": "66875b4e35b910dc574583f54d5d0cd29b4952045212234b71e4c4fcc8ddf466",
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
