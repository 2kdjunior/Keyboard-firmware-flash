// Which keyboards can take the Soul firmware, and how far along each one is.
//
// Sources (December 2026):
// - MadLions product and bootloader IDs: the vendor's own web configurator
//   registry, as tabulated by acciaw/OpenMAD (src/mad68/devices.py).
// - V1 boards (Geehy APM32F405, vendor bootloader at 0x08000000, app at
//   0x08020000): thienanbeou/unmad-firmware (MAD60 HE Limited 0x105D, run on
//   hardware) and our own read of the MAD68 HE Limited 0x105C stock file.
// - V2 boards (Artery AT32F405, high-speed USB): Leiifa/Leiifa60-HE runs open
//   firmware on the MAD60 HE V2; libhmk (GPL-3) has the AT32F405 port.
// - Wooting: Mewski/openwoot runs open firmware on the Wooting 80HE through
//   Wooting's own bootloader; by product ID per wooting.md (2026-12-16).
// - Other brands (research of 2026-12-15, public sources only, see
//   docs/other-brands.md): ATK/VXE IDs and controller classes from the ATK hub
//   bundle as tabulated by PashOK7/HallJoy; RongYuan "RY5088" boards (Attack
//   Shark, MonsGeek, Akko, Ajazz, Epomaker, ...) from dot-agi/ry5088-flasher
//   and dniminenn/sharkfin; Keychron/Lemokey HE from Keychron's own GPL QMK
//   source; AULA platforms from cvanelteren/OpenAula, shizunavn/OpenAula,
//   caioalonso/win-68-he-tool and HallJoy.
//
// status:
//   "ready"  the Soul firmware for this exact keyboard ships with this program
//   "family" same chip and updater as a ready board, but its wiring has not
//            been read yet: needs that keyboard's stock firmware file first
//   "later"  open firmware exists for this chip, the Soul features are not
//            ported to it yet
//   "research" a chip Soul could run on, but how it updates or how it is
//            wired is not known yet
//   "recovery" an Artery AT32F405 board: Soul AT32 goes on through the chip's
//            own ROM recovery mode (case opened once, BOOT pad held at
//            plug-in), after the whole chip is saved; the key finder learns
//            the wiring (app/at32finder.mjs). Not yet run on a real board.
//   "casefree" an Artery AT32F405 board whose maker's own updater can take
//            Soul AT32 and give the stock firmware back, so the case stays
//            shut (app/casefree.mjs): MadLions V2, and RongYuan models whose
//            stock firmware RongYuan's server has. Not yet run on a real board.
//   "beta"   Soul goes on through the maker's own bootloader with no case
//            opening, but has not run on a real one yet (Wooting 80HE,
//            app/wooting.mjs + app/wootingui.mjs)
//   "no"     no safe way known

export const MADLIONS_VID = 0x373b;
export const SOUL_USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };

// Firmware files bundled with the program, by the keyboard's normal PID
export const FIRMWARE = {
  0x105c: { file: "firmware/Soul68HE-v2.09.bin", version: "2.09", name: "Soul 68 HE" },
};

// Soul V1: one prebuilt file per key count for the other MadLions V1 boards.
// The program fills in the board's wiring from its own stock firmware
// (app/boardread.mjs + app/boardpatch.mjs) before installing it.
export const FIRMWARE_V1 = {
  version: "2.09",
  keys: Array.from({ length: 20 }, (_, i) => 56 + i),
  file: (n) => `firmware/soul-v1/soul-v1-k${n}.bin`,
};

const ml = (pid, name, boot, status, chip, note = "") => ({ vid: MADLIONS_VID, pid, name: `MADLIONS ${name}`, boot, status, chip, note });
const atk = (pid, name, boot, status, chip, note = "") => ({ vid: MADLIONS_VID, pid, name: name.startsWith("ATK") ? name : `ATK ${name}`, brand: "ATK", boot, status, chip, note });
const DUCK = "MadLions controller (DUCKBREAD class), most likely Geehy APM32F405";
const ATK_DUCK_NOTE = "ATK sells it on the same controller as the MadLions V1 boards. Soul HE checks its stock firmware file first and only builds Soul for it if the file is the MadLions V1 layout, its wiring reads cleanly, and its way back to update mode is there. Get the file with Get any keyboard's firmware file (ATK hub). Not yet run on this keyboard.";
const ATK_OTHER_NOTE = "A different controller and updater from the MadLions boards; the Soul firmware can't go on it.";
const ATK_BITYUAN_NOTE = "ATK's newer boards use a much faster chip whose model is not public, with a different updater. The Soul firmware can't go on it.";
const V1 = "Geehy APM32F405 (MadLions V1)";
const V2 = "Artery AT32F405 (MadLions V2)";
const V1_NOTE = "Same chip and updater as the MAD68 HE Limited. Soul HE builds the Soul firmware for it from its own stock firmware file, and refuses if anything in that file does not add up. Not yet run on this keyboard.";
const V2_NOTE = "An Artery AT32F405 board. Soul AT32 goes on through MadLions' own updater, with no case opening: its stock firmware is saved first and goes back the same way, and the key finder learns the wiring while you press each key. If Soul ever fails to start, the keyboard sends itself back to that updater. With Soul AT32 the lights stay off (they come back with the stock firmware). Open firmware has run this way on the MAD60 HE V2 (Leiifa60-HE); Soul AT32 itself has not yet run on this keyboard.";
const UNKNOWN_NOTE = "MadLions sells it on the same controller software, but which chip is inside has not been checked.";

export const KEYBOARDS = [
  // ready
  ml(0x105c, "MAD68 HE Limited", 0x2027, "ready", V1, "Soul 68 HE firmware included, and running on real MAD68 HE Limited keyboards."),
  // V1, 65% / 68
  ml(0x1057, "MAD68 HE", 0x2023, "family", V1, V1_NOTE),
  ml(0x1058, "MAD68 HE RGB", 0x2024, "family", V1, V1_NOTE),
  ml(0x1059, "MAD68 HE Ultra", 0x2025, "family", V1, V1_NOTE),
  ml(0x105a, "MAD68 HE Limited", 0x2026, "family", V1, V1_NOTE),
  // V1, 60%
  ml(0x105d, "MAD60 HE Limited", 0x2028, "family", V1, V1_NOTE + " Open firmware (unmad-firmware) already runs on this exact board."),
  ml(0x1053, "MAD60 HE", 0x201f, "family", V1, V1_NOTE),
  ml(0x1054, "MAD60 HE RGB", 0x2020, "family", V1, V1_NOTE),
  ml(0x1202, "MAD60 HE RGB (ISO)", 0x2195, "family", V1, V1_NOTE),
  ml(0x1055, "MAD60 HE Ultra", 0x2021, "family", V1, V1_NOTE),
  ml(0x1056, "MAD60 HE Limited", 0x2022, "family", V1, V1_NOTE),
  // V2
  { ...ml(0x1120, "MAD60 HE V2", 0x210b, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x1121, "MAD60 HE V2 RGB", 0x210c, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x1122, "MAD60 HE V2 Ultra", 0x210d, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x11c2, "MAD60 HE RGB V2", 0x2179, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x1123, "MAD68 HE V2", 0x210e, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x1124, "MAD68 HE V2 RGB", 0x210f, "casefree", V2, V2_NOTE), casefree: true },
  { ...ml(0x1125, "MAD68 HE V2 Ultra", 0x2110, "casefree", V2, V2_NOTE), casefree: true },
  // MadLions, chip not checked
  ...[[0x10a7, "MAD68 R", 0x204e], [0x10d6, "MAD68 Pro", 0x2075], [0x10d7, "MAD68 Pro", 0x2076], [0x10ae, "MAD68 Pro", 0x2054],
    [0x10bd, "MAD68 Pro", 0x2064], [0x1108, "MAD68 Pro", 0x2091], [0x10b8, "MAD68 Light", 0x2061], [0x10b9, "MAD68 Light", 0x2062],
    [0x1144, "MAD Light 68 HE", 0x212d], [0x1139, "MAG68", 0x2124], [0x1136, "Z68", 0x2121], [0x1137, "Z68", 0x2122], [0x1138, "Z68", 0x2123],
    [0x10a9, "FIRE68", 0x2050], [0x10aa, "FIRE68 Pro", 0x2051], [0x10ab, "FIRE68 Ultra", 0x2052], [0x1077, "FIRE68 Ultra Limited", 0x2031],
    [0x10a3, "NANO68", 0x204a], [0x10c5, "NANO68", 0x206a], [0x10a4, "NANO68 Pro", 0x204b], [0x10a5, "NANO68 Pro", 0x204c],
    [0x10ad, "MAD60 Pro", 0x2053], [0x1103, "MAD60 Pro", 0x208e], [0x1104, "MAD60 Pro", 0x208f], [0x1105, "MAD60 Pro", 0x2090],
    [0x110a, "MAD60 Pro", 0x2101], [0x10bc, "MAD60 Pro", 0x2063], [0x10ba, "MAD60 Light", 0x205e], [0x10bb, "MAD60 Light", 0x2060],
    [0x110b, "MAD63 HE", 0x2102], [0x10f6, "MAD Light 60 HE", 0x2085], [0x112a, "Z60", 0x2115], [0x112b, "Z60", 0x2116],
    [0x112c, "Z60", 0x2117], [0x107d, "MAD Smart", 0x2035], [0x107e, "MAD Smart", 0x2036]]
    .map(([pid, name, boot]) => ml(pid, name, boot, "no", "not checked", UNKNOWN_NOTE)),
  // ATK (VXE / VGN) boards share MadLions' USB vendor ID. ATK's hub sorts them
  // into four controller classes; only DUCKBREAD is the MadLions controller.
  // Their update-mode IDs are not public for sure, so boot is null: the
  // auto-build takes it from the keyboard's own stock file header.
  atk(0x1048, "ATK68 V2 Pro", null, "family", DUCK, ATK_DUCK_NOTE),
  atk(0x1044, "RS7 RGB", null, "later", DUCK, "The MadLions controller (DUCKBREAD) like the ATK68 V2 Pro, but 6 rows of keys: the Soul V1 builds are for 5-row boards, so a 6-row build is needed first. Its stock file can be checked already (Check a firmware file)."),
  ...[[0x105e, "ATK68 V2"], [0x10c2, "ATK68 V2"]].map(([pid, name]) => atk(pid, name, 0x2029, "no", "ATK ARBITER controller (reported as a WCH RISC-V chip)", ATK_OTHER_NOTE)),
  atk(0x1005, "ATK68 Air", null, "no", "ATK GTECH controller (two chips)", ATK_OTHER_NOTE),
  ...[[[0x1082, 0x10af, 0x10b0, 0x1114, 0x115f, 0x1160, 0x1161, 0x12eb], "EDGE 60 HE"], [[0x11c5, 0x11c6, 0x11c7, 0x11fc], "60 RX"],
    [[0x113b, 0x113c, 0x113d, 0x1168, 0x1169, 0x116a], "EDGE 63 HE"], [[0x126a, 0x126b], "RS63 Air"],
    [[0x109c, 0x109d, 0x109e, 0x1162, 0x1163, 0x1164, 0x11b8, 0x11b9, 0x11d6, 0x11e8, 0x11e9, 0x11ea, 0x11eb, 0x12ad, 0x12ae, 0x12fc, 0x12fd], "RS6"],
    [[0x1112, 0x116b, 0x11e6, 0x120f, 0x1210, 0x12fe], "RS6 / 68 V3"], [[0x1259, 0x12f0], "RS6 Cube (68 V4)"], [[0x119a, 0x11c0, 0x11c1], "68 RX"],
    [[0x11d0, 0x1209, 0x125b, 0x125c, 0x1294, 0x12cf], "RS6 Air"], [[0x108e, 0x1090, 0x1206], "EDGE 75 HE"],
    [[0x1174, 0x1197, 0x1198, 0x11a8, 0x11ad, 0x11ae, 0x11af, 0x11b0, 0x11ba, 0x11da, 0x11df, 0x1220, 0x1221, 0x122b, 0x1257, 0x1258, 0x1295, 0x1318, 0x1335, 0x1336, 0x1339, 0x12c1], "RS7 V2 / Air"],
    [[0x11e0, 0x11e1], "RS7 Turbo"], [[0x1176, 0x1177, 0x1250], "Hex80"]]
    .flatMap(([pids, name]) => pids.map((pid) => atk(pid, name, null, "no", "ATK BITYUAN controller (480 MHz class chip, model not public)", ATK_BITYUAN_NOTE))),
];

// Other makers' Hall effect keyboards: { vid, pids (null = any product of
// that maker), name, chip, status, note }. Only listed products show up,
// except where pids is null, so a maker's mice and webcams stay out of it.
const RY_CHIP = "Artery AT32F405 (RongYuan \"RY5088\" board)";
const RY_NOTE = "Made on RongYuan's Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS and about 60 other brands), an Artery AT32F405 chip. Soul AT32 goes on through the chip's own recovery mode: open the case once and hold its BOOT pad while plugging in. The whole chip (program, settings and calibration) is saved first and one button puts it back; the key finder learns the wiring while you press each key. With Soul AT32 the keyboard works by cable only, with the lights off (wireless and lighting come back with the saved copy). Not yet run on a real RongYuan board.";
const RY_CF_NOTE = "Made on RongYuan's Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS and about 60 other brands), an Artery AT32F405 chip. For the 34 models whose stock firmware RongYuan's own server has (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75, Hator, TITAN68HE, ...), Soul AT32 goes on through RongYuan's own updater with no case opening, and the stock firmware goes back the same way. Other models have no way back that way, so for them Soul AT32 goes on only through the chip's recovery mode (case opened once, BOOT pad), where the whole chip is saved first. The key finder learns the wiring while you press each key. With Soul AT32 the keyboard works by cable only, with the lights off. Not yet run on a real RongYuan board.";
const KC_NOTE = "Keychron's Hall effect boards use an STM32F401 whose update mode is in the chip itself (Esc or the reset button while plugging in), so a bad build can always be undone, and Keychron publishes the full wiring. Soul has to be ported to this chip first; it is the safest next brand.";
const WOOT_80HE_NOTE = "No case opening (beta): Soul goes on through Wooting's own bootloader, which is never written, so Pause + Right arrow held at plug-in always gets back to Wooting's update mode. The stock firmware cannot be copied off a Wooting; the way back is Wootility's own update. The Wooting card has the steps. Open firmware (openwoot) runs this way on real 80HEs; Soul has not yet run on one.";
const SONIX_NOTE = "A Sonix SN32 chip. Its update method is known and a stock file can go back on, but nothing open reads Hall effect keys on this chip yet, so Soul would be a large reverse-engineering job.";
export const OTHER_BOARDS = [
  // Wooting (research/any-keyboard-2026-12-16/wooting.md): normal PID = base
  // + mode 0-2, update mode = base | 0x0F. The 80HE install is app/wooting.mjs.
  { vid: 0x31e3, pids: [0x1400, 0x1401, 0x1402], name: "Wooting 80HE", chip: "GigaDevice GD32F425", status: "beta", wooting: true, note: WOOT_80HE_NOTE },
  { vid: 0x31e3, pids: [0x140f], updater: true, name: "Wooting 80HE in update mode", chip: "GigaDevice GD32F425", status: "beta", wooting: true, note: "Wooting's own bootloader, waiting for a firmware (Wootility, or Soul from the Wooting card). Unplugging and plugging back in starts the firmware that is on it, unless an install was cut short. " + WOOT_80HE_NOTE },
  { vid: 0x31e3, pids: [0x1320, 0x1321, 0x1322, 0x132f], name: "Wooting 60HE+", chip: "GigaDevice GD32F303", status: "later", note: "Later: the route through Wooting's own bootloader is proven on the 60HE+ (a patched stock image was written and stock put back, no case opening), but the Soul build for its chip is not made yet." },
  ...[[0x1310, "60HE (ARM)"], [0x1230, "Two HE (ARM)"], [0x1500, "UwU"], [0x1510, "UwU RGB"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2, b | 0x0f], name: `Wooting ${name}`, chip: "ARM, model not published (probably GigaDevice GD32F303 class)", status: "research", note: "Probably the same Wooting bootloader route as the 60HE+, but its chip and update mode are not confirmed yet: one look at its stock firmware file would settle it." })),
  ...[[0x1340, "60HE v2"], [0x1410, "80HE+"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2, b | 0x0f], name: `Wooting ${name}`, chip: "not published", status: "no", note: "Not possible for now: its updates are reported to be signed (a secure bootloader with certificate attestation), so only Wooting's own firmware goes on. Nobody should try until its update file has been examined." })),
  ...[[0x1300, "60HE (AVR, 2022)"], [0x1220, "Two HE (AVR)"], [0x1100, "One"], [0x1200, "Two"], [0x1210, "Two Lekker"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2], name: `Wooting ${name}`, chip: "Atmel ATxmega128A4U (8-bit)", status: "no", note: "Not possible: an 8-bit AVR chip with 8 KB of RAM. Soul runs on ARM chips only." })),
  { vid: 0x31e3, pids: null, name: "Wooting keyboard (not a model this program knows)", chip: "GigaDevice GD32 (varies by model)", status: "no", note: "A Wooting model this program has no entry for. Press Save keyboard info: the file has what is needed to look into it." },
  // RongYuan RY5088 (Attack Shark and many more)
  { vid: 0x3151, pids: [0x5029, 0x502d, 0x502f, 0x5030, 0x5033], name: "RongYuan Hall effect keyboard (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, ...)", chip: RY_CHIP, status: "casefree", casefree: true, note: RY_CF_NOTE },
  { vid: 0x3151, pids: [0x502a], updater: true, name: "RongYuan Hall effect keyboard in update mode", chip: RY_CHIP, status: "casefree", casefree: true, note: "Its program was erased when it went into update mode: a firmware has to be installed here (the stock one, Soul AT32, or the maker's own driver finishes the update). " + RY_CF_NOTE },
  { vid: 0x3151, pids: [0x4010, 0x4035, 0x502c], name: "RongYuan Hall effect keyboard (older YiChip board)", chip: "YiChip YC3121", status: "no", note: "An older RongYuan board on a YiChip chip that open Hall effect firmware doesn't run on." },
  { vid: 0x3151, pids: null, name: "RongYuan keyboard (not a model this program knows)", status: "no", note: "Many brands use RongYuan boards. Press Save keyboard info: the file has what is needed to look into it." },
  { vid: 0x39ab, pids: null, name: "RongYuan Hall effect keyboard, newer ID (Attack Shark X68 HE V2, X68 MAX, X83 HE, ...)", chip: RY_CHIP, status: "recovery", note: "Newer RongYuan boards with their own USB ID. " + RY_NOTE },
  { vid: 0x38ee, pids: null, name: "MonsGeek keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  { vid: 0x374a, pids: null, name: "VKMS keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  { vid: 0x379a, pids: null, name: "Hator keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  { vid: 0x2e3c, pids: [0xdf11], updater: true, name: "Artery chip in its built-in recovery mode", chip: "Artery AT32", status: "recovery", note: "A keyboard on an Artery chip started with its BOOT pad held: the chip's own recovery mode, built into the chip so nothing can remove it. Soul HE saves the whole chip here, installs Soul AT32, and puts the saved copy back on request." },
  // Keychron / Lemokey
  ...[[[0x0b00, "Q0 HE"], [0x0b10, "Q1 HE"], [0x0b11, "Q1 HE"], [0x0b12, "Q1 HE"], [0x0b20, "Q2 HE"], [0x0b30, "Q3 HE"], [0x0b31, "Q3 HE"], [0x0b32, "Q3 HE"],
    [0x0b40, "Q4 HE"], [0x0b50, "Q5 HE"], [0x0b60, "Q6 HE"], [0x0b61, "Q6 HE"], [0x0b62, "Q6 HE"], [0x0bc0, "Q12 HE"], [0x0bc1, "Q12 HE"],
    [0x0e20, "K2 HE"], [0x0e21, "K2 HE"], [0x0e22, "K2 HE"], [0x0e40, "K4 HE"], [0x0e41, "K4 HE"], [0x0e60, "K6 HE"],
    [0x0e80, "K8 HE"], [0x0e81, "K8 HE"], [0x0e82, "K8 HE"], [0x0ea0, "K10 HE"], [0x0ea1, "K10 HE"]]]
    .flat().map(([pid, name]) => ({ vid: 0x3434, pids: [pid], name: `Keychron ${name}`, chip: "ST STM32F401", status: "later", note: KC_NOTE })),
  ...[[0x0510, "L1 HE"], [0x0610, "P1 HE"], [0x0620, "P2 HE"], [0x0630, "P3 HE"]]
    .map(([pid, name]) => ({ vid: 0x362d, pids: [pid], name: `Lemokey ${name}`, chip: "ST STM32F401", status: "later", note: KC_NOTE.replace("Keychron's", "Lemokey's (Keychron's brand)") })),
  // AULA and the brands on the same boards
  { vid: 0x0c45, pids: [0x80a2, 0x80b2, 0x8032, 0x80a1], name: "AULA MINI 60 HE (PRO / MAX)", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x38a6, pids: [0x2729, 0x2742], name: "AULA F75 HE", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x80b1, 0x8043], name: "AJAZZ AK820 / AK980 MAX HE", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x8092], name: "Epomaker HE80", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x7210], updater: true, name: "Sonix keyboard in update mode", chip: "Sonix SN32", status: "no", note: "Its update mode is in the chip, so the maker's tool can always finish an update. " + SONIX_NOTE },
  { vid: 0x372e, pids: [0x103e], name: "AULA HERO HE (68 / 75 / 84 / 87 / 99 / 108, Air, XS, MINI) or WIN68 HE Ultra", chip: "Geehy APM32 (Bytech board)", status: "research", note: "A Geehy chip like the MadLions V1 boards, and its firmware file is not encrypted, but the update tool's protocol and the wiring are not known yet. A recording of one update with the maker's tool, and its stock firmware file, would settle it." },
  { vid: 0x314b, pids: [0x03ec], updater: true, name: "Geehy APM32 keyboard in update mode (AULA HERO HE and similar)", chip: "Geehy APM32", status: "research", note: "The update mode of Bytech boards (AULA HERO HE and similar). This program doesn't write in this mode yet." },
  { vid: 0x1ca2, pids: [0x1901, 0x1902], name: "AULA WIN 60 / 68 HE PRO or MAX", chip: "RISC-V (XS105 class)", status: "no", note: "A RISC-V chip: the Soul firmware is built for ARM chips, so it would need a new port from scratch." },
  { vid: 0x1ca5, pids: [0x0407, 0x0409], name: "AULA HERO 68 HE PRO / ULTRA", chip: "not known", status: "research", note: "Same maker's board as the AULA WIN HE PRO; which chip is inside is not known yet." },
  { vid: 0x2e3c, pids: [0xc365], name: "AULA WIN 60 / 68 HE (standard)", chip: "ARM Cortex-M (model not known)", status: "research", note: "Updated only by a signed Windows tool; the chip model is not known yet." },
  { vid: 0x38a6, pids: Array.from({ length: 0x28f2 - 0x28de + 1 }, (_, i) => 0x28de + i), name: "AULA AG75", chip: "not known", status: "research", note: "Only its USB IDs are known so far." },
  // Others
  { vid: 0x1a81, pids: [0x207e, 0x2083, 0x2075, 0x2082], name: "ATK68 / ATK68 L / ATK75 (first version)", chip: "two chips (ATK GTECH controller)", status: "no", note: ATK_OTHER_NOTE },
  { vid: 0x352d, pids: null, name: "DrunkDeer keyboard", chip: "not known (RongYuan updater)", status: "research", note: "Updated with RongYuan's tool, so probably a RongYuan board, but its chip is not known yet." },
  { vid: 0x19f5, pids: [0x6120], name: "NuPhy Air75 HE", chip: "not known", status: "research", note: "NuPhy's firmware is closed and the chip is not known yet." },
  { vid: 0x19f5, pids: [0x6f10], updater: true, name: "NuPhy Air75 HE in update mode", chip: "not known", status: "research", note: "NuPhy's firmware is closed and the chip is not known yet." },
];
// Kept for older callers: the Wooting note
export const OTHER_VENDORS = { 0x31e3: OTHER_BOARDS.find((b) => b.vid === 0x31e3 && !b.pids) };

// Every USB vendor ID this program looks at (the Windows program asks for
// access to these only; nothing is sent to a keyboard until a button is pressed)
export const KNOWN_VIDS = [...new Set([MADLIONS_VID, SOUL_USB.vendorId, ...OTHER_BOARDS.map((b) => b.vid)])];

export const STATUS_TEXT = {
  ready: "Supported: the Soul firmware can go on this keyboard",
  family: "Supported by auto-build: Soul is set up for it from its own stock firmware",
  later: "Not yet: possible later (Soul has to be ported to this board first)",
  research: "Not yet: needs a closer look (how it updates or how it is wired isn't known yet)",
  recovery: "Supported through the chip's recovery mode (Soul AT32): open the case once, the key finder learns the wiring",
  casefree: "Supported with no case opening (Soul AT32 through the maker's own updater): the key finder learns the wiring",
  beta: "No case opening (beta): Soul goes on through the maker's own bootloader; not yet run on a real keyboard",
  no: "Not supported",
};

// Soul AT32: one build for every Artery AT32F405 board, installed through
// the chip's ROM recovery mode; the key finder writes its wiring block
export const FIRMWARE_AT32 = { version: "1.4", file: "firmware/soul-at32/Soul-AT32-v1.4.bin", kb: 128 };
// Soul AT32 behind the makers' own updaters (app/casefree.mjs), by vendor
export const FIRMWARE_CASEFREE = {
  1: { version: "1.4", file: "firmware/soul-at32/Soul-AT32-ML2-v1.4.bin", maker: "MadLions" },
  2: { version: "1.4", file: "firmware/soul-at32/Soul-AT32-RY-v1.4.bin", maker: "RongYuan" },
};

// What a HID device (vendorId, productId) is, as far as this program knows
export function identify(vendorId, productId) {
  if (vendorId === SOUL_USB.vendorId && productId === SOUL_USB.productId)
    return { kind: "soul", status: "ready", name: "Keyboard with the Soul (or another libhmk) firmware" };
  const byNormal = KEYBOARDS.find((k) => k.vid === vendorId && k.pid === productId);
  if (byNormal) return { kind: "stock", ...byNormal };
  const byBoot = KEYBOARDS.find((k) => k.vid === vendorId && k.boot === productId);
  if (byBoot) return { kind: "updater", ...byBoot };
  const other = OTHER_BOARDS.find((b) => b.vid === vendorId && b.pids?.includes(productId))
    || OTHER_BOARDS.find((b) => b.vid === vendorId && !b.pids);
  if (other) return { kind: "other", vid: vendorId, pid: productId, ...other };
  if (vendorId === MADLIONS_VID)
    return { kind: "unknown", vid: vendorId, pid: productId, status: "no", name: "MadLions keyboard (not on this program's list)",
      note: "Press Save keyboard info and send the file: it has what is needed to look into this keyboard." };
  return null;
}
