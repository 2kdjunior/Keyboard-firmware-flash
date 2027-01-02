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
// - Round 2 (2026-12-16, docs/research/any-keyboard-r2/): MelGeek is HPMicro
//   RISC-V (melgeek-hpm.md); Bytech is APM32F405 class with Geehy's HS PHY and
//   W669 is Witmod / Ruilian Micro (bytech-w669.md); SteelSeries CRC32-only
//   updates, Corsair LPC55 (steelseries-pulsar-razer.md); SparkLink, MCHOSE,
//   more Sonix / Witmod M484 / Nordic boards (other-brands.md); DrunkDeer
//   update tools (update-mode-entry.md). Rows only where a report gives exact
//   USB IDs; a whole vendor ID is never listed when it also covers mice.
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
//            shut (app/casefree.mjs): MadLions boards on its Artery updater
//            (V2, MAD68 R, Pro, Light, Z60/Z68, ...), and RongYuan models whose
//            stock firmware RongYuan's server has. Not yet run on a real board.
//   "romdfu" a Keychron / Lemokey HE board (STM32F401): Soul goes on through
//            the chip's own ROM update mode (Esc or the reset button under
//            the spacebar while plugging in, USB 0483:DF11), no case opening,
//            after the whole chip is saved twice (app/keychronui.mjs). Beta:
//            not yet run on a real board.
//   "beta"   Soul goes on through the maker's own bootloader with no case
//            opening, but has not run on a real one yet (Wooting 80HE and
//            60HE+, app/wooting.mjs + app/wootingui.mjs; AULA MINI 60 HE PRO
//            V1.53, Soul features on the stock firmware, app/sonixui.mjs)
//   "opencase" (round 5) beta, case opened once: Soul HPM through the HPMicro
//            ROM recovery mode, Soul M480 through a debug probe or Nuvoton's
//            ISP loader (app/opencaseui.mjs, notes in app/routes_opencase.mjs).
//            Only rows whose route the host tests prove (backup + way back).
//
// Round 3 (2026-12-19, docs/CHANGES-2.16.md): rows from app/routes_identified.mjs
// (armids), app/routes_wch.mjs, app/routes_nuvoton.mjs, app/routes_sonix.mjs and
// app/routes_oddchips.mjs are merged below. New chip ports that are research
// only (Soul CH32V, Soul HPM, Soul M480) never change a row to an install:
// their rows stay "research" / "later" / "no" until the chip is confirmed and
// the route is offered on screen. Round 5: Soul HPM (ROM recovery) and Soul
// M480 (probe / ISP loader) are offered in the open-the-case box, so their
// rows are "opencase"; Soul CH32V rows stay research (no whole-chip stock).
//   "no"     no safe way known

import { KEYCHRON_VARIANTS, KEYCHRON_RESEARCH, KEYCHRON_8K, KEYCHRON_8K_CHIP, KEYCHRON_VID } from "./keychron_models.mjs";
import { ML2_MODELS, ML2_V2 } from "./casefree.mjs";
import { SONIX_ROWS } from "./routes_sonix.mjs";
import { NUVOTON_ROWS } from "./routes_nuvoton.mjs";
import { HPM_OPENCASE_NOTE, HPM_RECOVERY_NOTE, SPARKLINK_XS117_OPENCASE_NOTE, M480_OPENCASE_NOTE, M480_LOADER_NOTE } from "./routes_opencase.mjs";
import { stockcfgFor, STOCKCFG_TEXT } from "./routes_stockcfg.mjs";
import { MCHOSE_ROWS } from "./routes_mchose.mjs";
import { NATIONS_ROWS, MCHOSE_N32H_NOTE } from "./routes_nations.mjs";
import { SS_ROWS, CORSAIR_ROWS, LOGITECH_ROWS } from "./routes_mainstream.mjs";
import { SMALLBRANDS_ROWS, DD_ENC_NOTE, DD_BOOT_NOTE, DD_LPC55_NOTE, DD_GEN2_NOTE, SPARKLINK_OLDHEAD_NOTE } from "./routes_smallbrands.mjs";

export const MADLIONS_VID = 0x373b;
export const SOUL_USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };

// Firmware files bundled with the program, by the keyboard's normal PID
export const FIRMWARE = {
  0x105c: { file: "firmware/Soul68HE-v2.19.bin", version: "2.19", name: "Soul 68 HE", sha256: "bc8435cee002586ad7fa8c5a5212d84dc03423a57528e2e74319adfecb75c4fa" },
};

// Soul V1: one prebuilt file per key count for the other MadLions V1 boards.
// The program fills in the board's wiring from its own stock firmware
// (app/boardread.mjs + app/boardpatch.mjs) before installing it.
export const FIRMWARE_V1 = {
  version: "2.19",
  keys: Array.from({ length: 20 }, (_, i) => 56 + i),
  file: (n) => `firmware/soul-v1/soul-v1-k${n}.bin`,
  sha256: {
    56: "585c25fa684b04309d4a2ae2a6ea716e9fda67ec40aea91a86b7a83a0bbb4ae7",
    57: "20455ebbb15b2d707f288351e23a702fb4f2ee0b80ac61422473016825bbc01f",
    58: "f910e95e3588869304046976195e4054eb9a6a997cfbd7e78d92482e302bf97a",
    59: "aa97eea89deeb31886d5e725b80fa4ae19bb82c40e12bd05e421c8c1df3b4bc1",
    60: "4b409c41e06e3544583756044f9fea2ceb70362657eb2054958d0149c2e11045",
    61: "44f2324067afeca268fa2bc4530546e5c8445b4dfb511390b0c07dc8c6e4c8fd",
    62: "9697f3ebda362dc4c53c0ce98b4bafd4185327b870864841e0eb6074e9fa7974",
    63: "6e6845126f88ad65c305c10c384c202c4361a42e3d71552b6538088e622baf13",
    64: "1b78468c4c6c1acb4b2d4e79df2a8d00ec12768a2436f79c9ba0913109c8de40",
    65: "dbcd252b3299c1e3a3890490ed293eb2f4049cbc84313c7f8eb8d41a5ee9de50",
    66: "5c88fbb85ea61cf367a3f64643d13a02d51fa347bcab6e3cfb6cddfac5fda911",
    67: "03d7faf0940a18d4dd71fc8135ec64e281cabf3a893baa94d755d051e3b22020",
    68: "7d89b5d63c1d8f042d7ed7a2939c1d94c8f60f696be31c4b4e233deca37180fe",
    69: "fc8db03148401b403c219644260ef25499a32e4e1b3f8346950e382bcf663ae2",
    70: "0a506178363b49688f49b3849e1f4921e70596ca5182953fcafe3f9c92dc5dd7",
    71: "7c4b06f9ff75363cfc294a3319a1ce03b704b0473a3586367df2ad8c04de700e",
    72: "b3e99a56d391ddc7968f6c68ca28779998b7301a70b4c46c9f403fdabeffe7f9",
    73: "93b38fee8061f41b085247bfeb40f1f24d95ced5711945160ec0dce4d7027f63",
    74: "77505b9c8b28015d21016742ca867578659f5a832bab0efed916b4370a7ea394",
    75: "6ef9f94d078eae9f6ffb0921693dff5eeba49a2472ff81583988c325f4bd13a5",
  },
};

const ml = (pid, name, boot, status, chip, note = "") => ({ vid: MADLIONS_VID, pid, name: `MADLIONS ${name}`, boot, status, chip, note });
const atk = (pid, name, boot, status, chip, note = "") => ({ vid: MADLIONS_VID, pid, name: name.startsWith("ATK") ? name : `ATK ${name}`, brand: "ATK", boot, status, chip, note });
const DUCK = "MadLions controller (DUCKBREAD class), most likely Geehy APM32F405";
const ATK_DUCK_NOTE = "ATK sells it on the same controller as the MadLions V1 boards. Soul HE checks its stock firmware file first and only builds Soul for it if the file is the MadLions V1 layout, its wiring reads cleanly, and its way back to update mode is there. Get the file with Get any keyboard's firmware file (ATK hub). Not yet run on this keyboard.";
const ATK_OTHER_NOTE = "A different controller and updater from the MadLions boards; the Soul firmware can't go on it.";
const ATK_BITYUAN_NOTE = "Not possible: ATK's newer boards use a fast main chip (model not public) plus 12 to 15 helper chips that each read a few keys, with a different updater. The Soul firmware can't drive that.";
const V1 = "Geehy APM32F405 (MadLions V1)";
const V2 = "Artery AT32F405 (MadLions V2)";
const V1_NOTE = "Same chip and updater as the MAD68 HE Limited. Soul HE builds the Soul firmware for it from its own stock firmware file, and refuses if anything in that file does not add up. Not yet run on this keyboard.";
const V2_NOTE = "An Artery AT32F405 board. Soul AT32 goes on through MadLions' own updater, with no case opening: its stock firmware is saved first and goes back the same way, and the key finder learns the wiring while you press each key. If Soul ever fails to start, the keyboard sends itself back to that updater. With Soul AT32 the lights stay off (they come back with the stock firmware). Open firmware has run this way on the MAD60 HE V2 (Leiifa60-HE); Soul AT32 itself has not yet run on this keyboard.";
const ML2_CHIP = "Artery AT32 (on MadLions' own list of Artery boards)";
const ML2_NOTE = "MadLions' own updater lists it as an Artery chip, on the same update route as the MAD68 HE V2. Soul AT32 goes on through that updater with no case opening, but only after its stock firmware is saved and checked: it must be for this exact keyboard and for the chip Soul AT32 is built for. That saved file is the way back; if no stock firmware can be found for it, Soul AT32 is not offered. The key finder learns the wiring while you press each key. With Soul AT32 the lights stay off. Not yet run on this keyboard.";
// 10F6: the one board of that list Soul AT32 has run on, with a ready-made
// key map (app/at32maps.mjs)
const ML60_LIGHT_NOTE = "Soul AT32 goes on through MadLions' own updater with no case opening, after its stock firmware is saved and checked: that saved file is the way back. Soul AT32 has been installed on a real one and starts. Soul already knows where its 61 keys are (Use the ready-made key map), so no key finder is needed. It knows its lights too: from Soul AT32 1.12.0 they work through Soul (Turn on the lights, on the Home page). The lights have not been tried on a real one yet.";
const OLD_UPDATER_NOTE = "Not on MadLions' list of Artery boards: it uses MadLions' older updater, like the MAD68 HE. Which chip is inside has not been checked; its stock firmware file would tell (Check a firmware file).";
const RISCV = "WCH RISC-V (MadLions \"Fire\" controller)";
// Soul CH32V (round 3, docs/CH32V.md, docs/WCH-ISP.md): the route for WCH CH32V30x boards
const CH32V_ROUTE = "Soul CH32V (made for WCH CH32V30x chips) would go on through the chip's own loader: open the case once and hold its BOOT0 pin high while plugging in. That loader can't read the chip back, so Soul HE needs the maker's whole-chip stock file first and refuses without it. Research until the chip model is confirmed: not offered yet.";
const RISCV_NOTE = "A WCH RISC-V chip. " + CH32V_ROUTE;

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
  // The other boards on MadLions' Artery updater (app/casefree.mjs ML2_MODELS,
  // from MadLions' own driver: its Artery list and registry). The MAD60 HE
  // RGB (ISO) 1202 was listed as V1 here before; MadLions' driver puts its
  // update mode 2195 on the Artery list.
  ...ML2_MODELS.filter(([pid]) => !ML2_V2.has(pid))
    .map(([pid, name, boots]) => ({ ...ml(pid, name, boots[0], "casefree", ML2_CHIP, pid === 0x10f6 ? ML60_LIGHT_NOTE : ML2_NOTE), casefree: true })),
  // MadLions' older updater, not on its Artery list
  ...[[0x10ba, "MAD60 Light", 0x205e], [0x10b9, "MAD68 Light", 0x2062], [0x107d, "MAD Smart", 0x2035], [0x107e, "MAD Smart", 0x2036]]
    .map(([pid, name, boot]) => ml(pid, name, boot, "research", "not checked (MadLions' older updater)", OLD_UPDATER_NOTE)),
  // MadLions' "Fire" controller (ATK calls it ARBITER): WCH RISC-V. IDs from
  // MadLions' own driver registry; HallJoy read two of its stock images as
  // RV32 code for WCH chips (MAD68 Pro R 1109, NANO68 Pro 106D)
  ...[[0x1038, "FIRE68", 0x200f], [0x1047, "FIRE68", 0x2017], [0x104e, "FIRE68", 0x201a], [0x1052, "FIRE68", 0x201e], [0x1050, "FIRE68 (no lights)", 0x201c],
    [0x103b, "FIRE68 Pro", 0x2014], [0x1051, "FIRE68 Pro (no lights)", 0x201d], [0x1061, "FIRE68 Ultra", 0x202a], [0x10c1, "FIRE68 Ultra V2", 0x2066],
    [0x10eb, "FIRE68 Ultra V2", 0x207a], [0x10d5, "FIRE68 Ultra Limited", 0x2074], [0x10f2, "FIRE68 V2", 0x2081], [0x10f3, "FIRE68 V2", 0x2082],
    [0x10f4, "FIRE68 Pro V2", 0x2083], [0x10f5, "FIRE68 Pro V2", 0x2084], [0x1064, "NANO68", 0x202b], [0x106b, "NANO68 Pro", 0x202c],
    [0x106d, "NANO68 Pro", 0x202e], [0x10ff, "NANO68 Pro", 0x208b], [0x1100, "NANO68 Pro", 0x208c], [0x110c, "NANO68 Pro", 0x2103],
    [0x113a, "NANO68 Pro", 0x2125], [0x1143, "NANO68 Pro", 0x212c], [0x1101, "NANO68 Plus", 0x208c], [0x11a1, "NANO68 Ultra", 0x2165],
    [0x106e, "MAD68 R", 0x202f], [0x10a8, "MAD68 R", 0x204f], [0x10d3, "MAD 68 Pro R", 0x2072], [0x10d4, "MAD 68 Pro R", 0x2073],
    [0x1102, "MAD 68 Pro R", 0x208d], [0x1109, "MAD 68 Pro R", 0x2100], [0x1131, "MAD 68 Pro R", 0x211c]]
    .map(([pid, name, boot]) => ml(pid, name, boot, "research", RISCV, RISCV_NOTE)),
  // ATK (VXE / VGN) boards share MadLions' USB vendor ID. ATK's hub sorts them
  // into four controller classes; only DUCKBREAD is the MadLions controller.
  // Their update-mode IDs are not public for sure, so boot is null: the
  // auto-build takes it from the keyboard's own stock file header.
  atk(0x1048, "ATK68 V2 Pro", null, "family", DUCK, ATK_DUCK_NOTE),
  atk(0x1044, "RS7 RGB", null, "later", DUCK, "The MadLions controller (DUCKBREAD) like the ATK68 V2 Pro, but 6 rows of keys: the Soul V1 builds are for 5-row boards, so a 6-row build is needed first. Its stock file can be checked already (Check a firmware file)."),
  ...[[0x105e, "ATK68 V2"], [0x10c2, "ATK68 V2"]].map(([pid, name]) => atk(pid, name, 0x2029, "research", "WCH RISC-V, reported as CH32V305 / 307 (ATK ARBITER controller)", RISCV_NOTE)),
  atk(0x1005, "ATK68 Air", null, "no", "ATK GTECH controller (two chips)", ATK_OTHER_NOTE),
  ...[[[0x1082, 0x10af, 0x10b0, 0x1114, 0x115f, 0x1160, 0x1161, 0x12eb], "EDGE 60 HE"], [[0x11c5, 0x11c6, 0x11c7, 0x11fc], "60 RX"],
    [[0x113b, 0x113c, 0x113d, 0x1168, 0x1169, 0x116a], "EDGE 63 HE"], [[0x126a, 0x126b], "RS63 Air"],
    [[0x109c, 0x109d, 0x109e, 0x1162, 0x1163, 0x1164, 0x11b8, 0x11b9, 0x11d6, 0x11e8, 0x11e9, 0x11ea, 0x11eb, 0x12ad, 0x12ae, 0x12fc, 0x12fd], "RS6"],
    [[0x1112, 0x116b, 0x11e6, 0x120f, 0x1210, 0x12fe], "RS6 / 68 V3"], [[0x1259, 0x12f0], "RS6 Cube (68 V4)"], [[0x119a, 0x11c0, 0x11c1], "68 RX"],
    [[0x11d0, 0x1209, 0x125b, 0x125c, 0x1294, 0x12cf], "RS6 Air"], [[0x108e, 0x1090, 0x1206], "EDGE 75 HE"],
    [[0x1174, 0x1197, 0x1198, 0x11a8, 0x11ad, 0x11ae, 0x11af, 0x11b0, 0x11ba, 0x11da, 0x11df, 0x1220, 0x1221, 0x122b, 0x1257, 0x1258, 0x1295, 0x1318, 0x1335, 0x1336, 0x1339, 0x12c1], "RS7 V2 / Air"],
    [[0x11e0, 0x11e1], "RS7 Turbo"], [[0x1176, 0x1177, 0x1250], "Hex80"],
    // Round 5 (newer): ATK hub 3.2.35 (HallJoy hub-rs6-v2-facts.json): RS6 V2 4912, BITYUAN
    [[0x1330], "RS6 V2"]]
    .flatMap(([pids, name]) => pids.map((pid) => atk(pid, name, null, "no", "ATK BITYUAN controller (480 MHz class chip, model not public)", ATK_BITYUAN_NOTE))),
];

// Other makers' Hall effect keyboards: { vid, pids (null = any product of
// that maker), name, chip, status, note }. Only listed products show up,
// except where pids is null, so a maker's mice and webcams stay out of it.
const RY_CHIP = "Artery AT32F405 (RongYuan \"RY5088\" board)";
const RY_NOTE = "Made on RongYuan's Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS and about 60 other brands), an Artery AT32F405 chip. Soul AT32 goes on through the chip's own recovery mode: open the case once and hold its BOOT pad while plugging in. The whole chip (program, settings and calibration) is saved first and one button puts it back; the key finder learns the wiring while you press each key. With Soul AT32 the keyboard works by cable only, with the lights off (wireless and lighting come back with the saved copy). Not yet run on a real RongYuan board.";
const RY_CF_NOTE = "Made on RongYuan's Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS and about 60 other brands), an Artery AT32F405 chip. Soul AT32 goes on through RongYuan's own updater with no case opening, and the stock firmware goes back the same way, when a stock copy is saved first: for the 25 models on this USB ID whose stock firmware RongYuan's own server has (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75 Max, Akko TAC75 HE, TITAN68HE, ...), or any of its Artery models when the maker sent you its update file (ry_upgrade; the card reads it, nothing in it is run). Without a stock copy there is no way back that way, so Soul AT32 goes on only through the chip's recovery mode (case opened once, BOOT pad), where the whole chip is saved first. The card asks the keyboard its model number first: some boards with these USB IDs are not Artery chips, and those get nothing. The key finder learns the wiring while you press each key. With Soul AT32 the keyboard works by cable only, with the lights off. Not yet run on a real RongYuan board.";
// RongYuan boards on other USB vendor IDs: RongYuan's update mode is only
// confirmed on 3151 (3151:502A), so no case-free install on these, and say so
const RY_OWNID_HOW = "Press Check which model it is: the keyboard is only asked its model number. If it is an Artery AT32F405, Soul AT32 goes on through RongYuan's own updater with no case opening once a whole stock copy is saved: from RongYuan's server, the maker's update file, or a copy another owner of the same model made. That copy is the way back, and it also says how this keyboard shows up in update mode; if the keyboard shows up any other way, nothing is written. With no such copy: open the case once (BOOT pad), and the whole chip is saved first. By cable only, lights off, with Soul AT32. Not tried on a real one yet.";
const RY_NEWID_NOTE = "A RongYuan Hall effect board on a newer USB ID. Some boards with this ID are not Artery chips. " + RY_OWNID_HOW;
const RY_UNKNOWN_NOTE = "Nobody has reported this USB ID yet, so which chip is inside is not known and Soul HE offers no install. If this is a wireless receiver, plug the keyboard in by its cable instead. Press Save keyboard info: the file has what is needed to look into it.";
const RY_OWN_NOTE = (brand) => `${brand} has it made on RongYuan's Hall effect board (Artery AT32F405), under ${brand}'s own USB ID. ` + RY_OWNID_HOW;
const KC_NOTE = "Keychron's and Lemokey's Hall effect boards use an STM32F401 whose update mode is built into the chip (Cable mode, hold Esc or the reset button under the spacebar while plugging in), so no case opening, and a bad install can always be undone. Use the Keychron / Lemokey box on the Home page: it saves the whole chip twice first, installs the Soul build for your model, and puts the saved copy back on request. Wired only with Soul (the wireless module keeps its own firmware). Beta: not yet run on a real board.";
const KC_NEW_NOTE = "A newer Keychron HE revision or model that is not in Keychron's public source: its sensors and wiring are not known (some use TMR sensors). Press \"Ask the keyboard which chip it has\" in the Keychron / Lemokey box: if it answers STM32F401 a build with the key finder may follow.";
const KC_8K_NOTE = "Keychron's 8000 Hz HE boards (Q HE 8K, wired only). Not the STM32F401 of the other Keychron HE boards: Keychron's own specs name an HPMicro HPM5321 (RISC-V) on the Q19 HE 8K and 1 MB of flash on the Q1 HE 8K, and Keychron's updater lists a different kind of update mode for them (\"XJ\"). Soul HPM is built for that chip family, but only for research, and these boards are not in Keychron's public source, so how their sensors are wired is not known. Not offered: one look at a stock file (Keychron's updater has them) and at what the reset button starts would come first.";
// Sonix SN34F280 boards: rows in app/routes_sonix.mjs (SONIX_ROWS and its notes)
const YICHIP_NOTE = "Not possible for now: a YiChip chip (an ARM Cortex-M0). Its USB part has no public documents, so no open firmware can run on it yet.";
const BYTECH_CHIP = "Geehy APM32F405 class with Geehy's high-speed USB (Bytech board)";
const BYTECH_NOTE = "Needs a closer look: a Geehy APM32F405-class chip with Geehy's own high-speed USB, close to the chip in the MadLions V1 boards Soul already runs on. Its update files are not signed: the maker's updater only checks the keyboard's own ID number, and the stock firmware goes to update mode when it gets 7F AA 55 on report 09. Very likely no case opening. The missing piece is one recording of the maker's updater doing an update. The key wiring is partly read from a public stock file (a column chain on PC13 / PC14 / PC15 and sensor lines on PA0-PA7, PB0, PB1); which key sits where needs the board's full stock file.";
const W669_NOTE = "Made on Witmod's W669 board, an Artery AT32F405 chip (confirmed on the WIN 68 HE). Beta, no case opening: Soul AT32 goes on through Witmod's own update mode (unplug, hold the boot keys, plug in: S + G + C on the WIN 68 HE), the way the open Mirage 68 firmware does on a real WIN 68 HE. That update mode can't read the keyboard back, so the stock firmware comes first from the maker's own updater (.exe), which Soul HE only reads: no stock file, no install. AULA's updaters hold it; for Redragon boards no updater has been checked yet. The key finder then learns the wiring. Use the Witmod W669 box below. The other way, opening the case once for the chip's recovery mode (BOOT pad), may not reach the PC on this board (its USB-C goes to the chip's second USB port): not confirmed. Not yet run on this keyboard.";
const MELGEEK_NOTE = "An HPMicro RISC-V chip (HPM5300 family), not a Nuvoton one. MelGeek's updater only takes MelGeek's own files, so the case is opened once. " + HPM_OPENCASE_NOTE + " If the chip in recovery mode is not an HPM5300, nothing is sent.";
const MELGEEK_GUESS = " Only the MADE68 Pro's file has been checked; this model is most likely the same chip.";
const RAZER_NOTE = "Not possible yet: an NXP LPC55 chip Soul doesn't run on, and the keys are read by a second chip with encrypted firmware. This program never sends Razer keyboards anything (one Razer update command is known to wipe a keyboard's start-up code).";
const NOT_KNOWN_NOTE = (maker) => `Not known: ${maker} doesn't say which chip it uses and nobody has looked inside its update files, so Soul HE can't promise anything. Run ${maker}'s updater once while Soul HE watches: it then says if the updates are locked and which chip is inside. Until then nothing is sent to it.`;
const WOOT_60HEP_NOTE = "No case opening (beta): Soul goes on through Wooting's own bootloader, which is never written, so Fn + Backspace held at plug-in always gets back to Wooting's update mode. The stock firmware cannot be copied off a Wooting; the way back is Wootility's own update. The Wooting card has the steps. This route was used on a real 60HE+ to write a changed stock image and put stock back (wooting-spoof); Soul has not yet run on one.";
const WOOT_80HE_NOTE = "No case opening (beta): Soul goes on through Wooting's own bootloader, which is never written, so Pause + Right arrow held at plug-in always gets back to Wooting's update mode. The stock firmware cannot be copied off a Wooting; the way back is Wootility's own update. The Wooting card has the steps. Open firmware (openwoot) runs this way on real 80HEs; Soul has not yet run on one.";
const NUPHY_NOTE = "Beta, no case opening: Soul goes on through NuPhy's own update mode (19F5:6F10), the way the open-air75he project installs its firmware. NuPhy's update mode sits in a part of the chip this program never writes, so NuPhy's own updater (nuphy.io) with the stock firmware file always puts the stock firmware back; every stock file is archived at github.com/LOVECHEN/nuphy-firmware. Use the NuPhy Air75 HE box below. The wiring comes from a fixed board profile (two SPI converters), not the key finder. Not yet run on a real Air75 HE.";
const SPARKLINK_NOTE = "Needs a closer look: a SparkLink (XSYD) board. SparkLink makes boards on ARM chips, on RISC-V chips (its XS117 is an HPMicro chip) and on several chips at once. Which one this is is not known yet: one look at its stock firmware file would tell.";
const SPARKLINK_XS117_BETA_NOTE = "No case opening (beta): Soul HPM goes on through SparkLink's own loader, which is never written, in the SparkLink box on this page. The maker's stock file for this board is kept first (the loader can't send the firmware back); the stock firmware's own update step also leaves a backup copy in the loader, which brings stock back by itself if Soul does not start. Built and checked in the emulator and host tests; not yet run on a real keyboard.";
const SPARKLINK_ARM_NOTE = "Needs a closer look: an ARM chip (model not known yet) on a SparkLink board. One look at its stock firmware file would name the chip.";
const MCHOSE_ARM_NOTE = "Needs a closer look: most likely a Nations N32 chip (ARM), like the Luminkey Magger60 HE. Soul has no port for Nations chips yet. MCHOSE's updater checks no signature and its stock files are public, so a way with the case shut may come once a port exists.";
const MCHOSE_RISCV_NOTE = "A WCH RISC-V chip (by MCHOSE's own update file), with MCHOSE's bootloader at the start of the chip. " + CH32V_ROUTE;
const NORDIC_NOTE = "Not possible: a Nordic radio chip runs this keyboard, and Soul doesn't run on Nordic chips. Its updates are most likely locked by the maker too.";
const WCH_V30X_NOTE = "A WCH RISC-V chip, most likely a CH32V30x (by its stock firmware file). " + CH32V_ROUTE;
const NUPHY_RISCV_NOTE = WCH_V30X_NOTE + " NuPhy's own files start after its bootloader, so they can't be that whole-chip copy.";
const RY_CH58X_NOTE = "Not yet: a WCH CH58x chip with RongYuan's name printed on it. RongYuan's updater takes any program with the right chip label, so a way with the case shut is possible later. The port to this chip (Soul CH58x, for the CH584 \"RY6602\" boards) is built but has only been checked in an emulator, never on a keyboard, so it is not offered yet. The stock file has to be kept first: the chip can't be read back. The \"ry6609\" boards (8000 Hz) most likely need the CH585's high-speed USB, which Soul CH58x doesn't have yet.";
export const OTHER_BOARDS = [
  // Wooting (research/any-keyboard-2026-12-16/wooting.md): normal PID = base
  // + mode 0-2, update mode = base | 0x0F. The 80HE install is app/wooting.mjs.
  { vid: 0x31e3, pids: [0x1400, 0x1401, 0x1402], name: "Wooting 80HE", chip: "GigaDevice GD32F425", status: "beta", wooting: true, note: WOOT_80HE_NOTE },
  { vid: 0x31e3, pids: [0x140f], updater: true, name: "Wooting 80HE in update mode", chip: "GigaDevice GD32F425", status: "beta", wooting: true, note: "Wooting's own bootloader, waiting for a firmware (Wootility, or Soul from the Wooting card). Unplugging and plugging back in starts the firmware that is on it, unless an install was cut short. " + WOOT_80HE_NOTE },
  { vid: 0x31e3, pids: [0x1320, 0x1321, 0x1322], name: "Wooting 60HE+", chip: "GigaDevice GD32F303", status: "beta", wooting: true, note: WOOT_60HEP_NOTE },
  { vid: 0x31e3, pids: [0x132f], updater: true, name: "Wooting 60HE+ in update mode", chip: "GigaDevice GD32F303", status: "beta", wooting: true, note: "Wooting's own bootloader, waiting for a firmware (Wootility, or Soul from the Wooting card). Unplugging and plugging back in starts the firmware that is on it, unless an install was cut short. " + WOOT_60HEP_NOTE },
  ...[[0x1310, "60HE (ARM)"], [0x1230, "Two HE (ARM)"], [0x1500, "UwU"], [0x1510, "UwU RGB"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2, b | 0x0f], name: `Wooting ${name}`, chip: "ARM, model not published (probably GigaDevice GD32F303 class)", status: "research", note: "Probably the same Wooting bootloader route as the 60HE+, but its chip and update mode are not confirmed yet: one look at its stock firmware file would settle it." })),
  ...[[0x1340, "60HE v2"], [0x1410, "80HE+"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2, b | 0x0f], name: `Wooting ${name}`, chip: "not published", status: "no", note: "Not possible for now: its updates are reported to be signed (a secure bootloader with certificate attestation), so only Wooting's own firmware goes on. Nobody should try until its update file has been examined." })),
  ...[[0x1300, "60HE (AVR, 2022)"], [0x1220, "Two HE (AVR)"], [0x1100, "One"], [0x1200, "Two"], [0x1210, "Two Lekker"]].map(([b, name]) => ({ vid: 0x31e3, pids: [b, b + 1, b + 2], name: `Wooting ${name}`, chip: "Atmel ATxmega128A4U (8-bit)", status: "no", note: "Not possible: an 8-bit AVR chip with 8 KB of RAM. Soul needs a 32-bit chip." })),
  { vid: 0x31e3, pids: null, name: "Wooting keyboard (not a model this program knows)", chip: "GigaDevice GD32 (varies by model)", status: "no", note: "A Wooting model this program has no entry for. Press Save keyboard info: the file has what is needed to look into it." },
  // RongYuan RY5088 (Attack Shark and many more)
  // The product IDs do not tell the chip apart: the card asks the model
  // number (GET_INFOR) and decides by it (app/ry_platforms.mjs)
  { vid: 0x3151, pids: [0x5025, 0x5027, 0x5028, 0x5029, 0x502d, 0x502e, 0x502f, 0x5030, 0x5054], name: "RongYuan Hall effect keyboard (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, ...)", chip: RY_CHIP, status: "casefree", casefree: true, note: RY_CF_NOTE },
  // Only mechanical boards are known on this ID (RongYuan's registry; ry_platforms.mjs RY_NOT_HALL)
  { vid: 0x3151, pids: [0x5033], name: "RongYuan mechanical keyboard (GVSTONE GV8M-8K / GV10M-8K, FF101)", chip: "Artery AT32F405 in a keyboard that is not Hall effect", status: "no", note: "Not possible: its keys are mechanical switches, not Hall effect ones, so Soul can't read them." },
  { vid: 0x3151, pids: [0x502a], updater: true, name: "RongYuan Hall effect keyboard in update mode", chip: RY_CHIP, status: "casefree", casefree: true, note: "Its program was erased when it went into update mode: a firmware has to be installed here (the stock one, Soul AT32, or the maker's own driver finishes the update). " + RY_CF_NOTE },
  { vid: 0x3151, pids: [0x4010, 0x4015, 0x4035, 0x5002, 0x502c], name: "RongYuan Hall effect keyboard (YiChip board)", chip: "YiChip YC3121 / YC3123", status: "no", note: "A RongYuan board on a YiChip chip (FL Esports GP87HE / FL750 / D75HE, Yunzii RT68 / RT75 / RT80, MonsGeek MG75S HE, Akko MOD007B HE, VGN A75, Epomaker HE60 Lite, Attack Shark K85, ...). " + YICHIP_NOTE },
  { vid: 0x3151, pids: [0x4016], updater: true, name: "RongYuan YiChip keyboard in update mode", chip: "YiChip YC3121 / YC3123", status: "no", note: "RongYuan's own boot on its YiChip boards (seen as 3151:4016). The maker's driver finishes the update with the stock firmware; this program sends nothing to it. " + YICHIP_NOTE },
  // "RY6602" is a WCH CH584M with RongYuan's name on it; "ry6609" most likely a CH585 [guess]
  // (round 3 oddchips, docs/ODD-CHIPS.md, app/routes_oddchips.mjs)
  { vid: 0x3151, pids: [0x504c, 0x5056], name: "RongYuan Hall effect keyboard on a WCH chip (Attack Shark K86 HE, R86 / R96 Ultra, X87 Ultra, M86, X83 Pro, ...)", chip: "WCH CH584M (marked RY6602), or ry6609 (most likely WCH CH585)", status: "later", note: RY_CH58X_NOTE },
  // RongYuan's boot on those boards (tapir/epomaker-th80-v2-patches re/FINDINGS.md; app/ry6602.mjs, research only)
  { vid: 0x3151, pids: [0x5057], updater: true, name: "RongYuan WCH-chip keyboard in update mode (\"USB Keyboard Boot\")", chip: "WCH CH584M (marked RY6602), or ry6609 (most likely WCH CH585)", status: "research", note: "RongYuan's own boot on its WCH-chip boards. Its program was erased when it went into update mode: the maker's driver (with the stock firmware) finishes it. Soul CH58x through this boot is research only (checked in an emulator, never on a keyboard), so this program sends nothing to it. " + RY_CH58X_NOTE },
  { vid: 0x3151, pids: null, name: "RongYuan keyboard (not a model this program knows)", status: "no", note: "Many brands use RongYuan boards. Press Save keyboard info: the file has what is needed to look into it." },
  { vid: 0x39ab, pids: [0x9016], name: "RongYuan Hall effect keyboard, newer ID (Attack Shark X68 HE V2, X68 MAX, X83 HE, Womier M68 HE Pro)", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_NEWID_NOTE },
  { vid: 0x39ab, pids: [0x9007, 0x9008], name: "RongYuan Hall effect keyboard, newer ID (Attack Shark X83 Pro / Air / Ultra, ...)", chip: "Artery AT32F405, or a WCH CH584M (marked RY6602) / ry6609 (the model number tells)", status: "casefree", ryCheck: true, note: RY_NEWID_NOTE },
  // 39AB:9005 is also an optical board (RongYuan "RY8016" / KF109): the model number tells
  { vid: 0x39ab, pids: [0x9005], name: "RongYuan keyboard, newer ID (KF109, NYX60)", chip: "not Hall effect (optical switches)", status: "no", note: "Not possible: the boards known on this USB ID have optical switches, not Hall effect ones, so Soul can't read their keys." },
  // Exact product IDs, from RongYuan's own registry (app/stockcfg/ry_registry.mjs).
  // Any other product of these vendors may be a mouse, a wireless receiver or a
  // keyboard on another chip: looked at, never offered an install.
  { vid: 0x38ee, pids: [0x0001, 0x0009, 0x0040], name: "MonsGeek or Akko keyboard (RongYuan board)", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("MonsGeek and Akko") },
  { vid: 0x374a, pids: [0xa213, 0xa216, 0xa219, 0xa225, 0xa228, 0xa232, 0xa233, 0xa236, 0xa264], name: "VKMS keyboard (RongYuan board)", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("VKMS") },
  ...[[0x39ab, "RongYuan keyboard, newer ID"], [0x38ee, "MonsGeek or Akko keyboard"], [0x374a, "VKMS keyboard"], [0x379a, "Hator keyboard"]]
    .map(([vid, name]) => ({ vid, pids: null, name: `${name} (not a model this program knows)`, chip: "not known (maybe a RongYuan board)", status: "research", note: RY_UNKNOWN_NOTE })),
  // RongYuan-made boards under their brand's own USB ID: exact product IDs
  // only (these vendor IDs also cover mice and motherboards).
  // research/any-keyboard-r2/other-brands.md table A and B
  { vid: 0x379a, pids: [0x1803, 0x1809], name: "Hator Skyfall 65 / 80 MAG, GEO65HE (RongYuan board)", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("Hator") },
  { vid: 0x379a, pids: [0x1805, 0x1806], name: "Hator keyboard (RongYuan YiChip board)", chip: "YiChip YC3123", status: "no", note: YICHIP_NOTE },
  { vid: 0x046a, pids: [0x012d], name: "Cherry Xtrfy MX 8.2 Pro TMR", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("Cherry") },
  { vid: 0x046a, pids: [0x0141], name: "Cherry Xtrfy K5 Pro TMR", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("Cherry") },
  { vid: 0x0db0, pids: [0x32c0, 0xebbe], name: "MSI STRIKE 700 HE", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("MSI") },
  { vid: 0x391d, pids: [0x2001, 0x200d, 0x200f], name: "VGN Neon75 / Neon75 Air / Neon68 Turbo / Neon HE / 8670", chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE("VGN") },
  // 2026-12-27: the rest of RongYuan's registry on a brand's own USB ID (github.com/dniminenn/sharkfin
  // data/devices.json, internal names "ry5088_..."). Not here: 391D:2017 / 2023 (a Neon75 Turbo, reported
  // elsewhere as a board with several chips), 3151:502C and 3151:9016 (update mode or chip not sure)
  ...[[0x38a9, [0x0000, 0x0023], "FL Esports Q75HE / T80HE / CMK75 / APEX75 / GEO75HE / Alpha75, Lomz MVP or Hawk HK560", "FL Esports"], [0x38a9, [0x0015], "Womier K75 TMR", "Womier"], [0x38a9, [0x9016], "Epomaker HE68 Lite", "Epomaker"],
    [0x39a8, [0x9016], "AKETE GT60 V2 / K808 / K810 or Aurora 80", "AKETE"], [0x3984, [0x03e8, 0x03e9, 0x03ea, 0x03ec, 0x03ee], "strayfe 75% HE Pro, RXD 60 Pro HE or CNC60", "strayfe"], [0x0984, [0x03ed], "strayfe x PietSmiet 100 HE", "strayfe"],
    [0x14a5, [0xc046], "K114R magnetic keyboard", "K114R"], [0x2ea8, [0x2124], "Hammerwolf keyboard", "Hammerwolf"], [0x3299, [0x273f], "Krux Morr", "Krux"], [0x331a, [0x3010], "Fury Kanabo K6", "Fury"], [0x54ab, [0xd022], "K1 magnetic keyboard", "The brand"]]
    .map(([vid, pids, name, brand]) => ({ vid, pids, name: `${name} (RongYuan board)`, chip: RY_CHIP, status: "casefree", ryCheck: true, note: RY_OWN_NOTE(brand) })),
  { vid: 0x2e3c, pids: [0xdf11], updater: true, name: "Artery chip in its built-in recovery mode", chip: "Artery AT32", status: "recovery", note: "A keyboard on an Artery chip started with its BOOT pad held: the chip's own recovery mode, built into the chip so nothing can remove it. Soul HE saves the whole chip here, installs Soul AT32, and puts the saved copy back on request." },
  // Keychron / Lemokey (app/keychron_models.mjs: 35 variants from Keychron's GPL source)
  ...KEYCHRON_VARIANTS.map((v) => ({ vid: v.vid, pids: [v.pid], name: v.name, chip: "ST STM32F401", status: "romdfu", keychron: v.id, note: KC_NOTE })),
  ...KEYCHRON_RESEARCH.map((r) => ({ vid: KEYCHRON_VID, pids: r.pids, name: r.name, chip: "not known (probably ST STM32F401)", status: "research", note: KC_NEW_NOTE })),
  // 8K boards: USB IDs from Keychron Launcher's product list (round 5, keychron_models.mjs);
  // the ones with pids [] have no public ID: listed for the record, never matched
  ...KEYCHRON_8K.map((k) => ({ vid: k.vid, pids: k.pids, name: k.name, chip: KEYCHRON_8K_CHIP, status: "research", note: KC_8K_NOTE })),
  // AULA and the brands on the same boards: Sonix SN34F280 (round 3, docs/SONIX.md).
  // The AULA MINI 60 HE PRO (V1.53) gets Soul features on its stock firmware
  // (beta, the Sonix box: app/sonixui.mjs); for the others Soul finds its
  // places in the kept stock file (app/sonixauto.mjs).
  ...SONIX_ROWS.map((r) => ({ ...r, sonix: true })),
  // Bytech "BY" (BeiYing) board: Geehy APM32F405 class with Geehy's high-speed USB PHY (round 2,
  // docs/research/any-keyboard-r2/bytech-w669.md); updater 314B:03EC, unsigned, UUID tags only
  // (furycube-m68he-v2-firmware-fix). Akko TAC75 HE (BY) is on 38EE:0016, a RongYuan-shared ID: not listed here.
  { vid: 0x372e, pids: [0x103e], name: "AULA HERO HE (68 / 75 / 84 / 87 / 99 / 108, Air, XS, MINI) or WIN68 HE Ultra", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10a3], name: "FURYCUBE M68HE v2 / M35HE", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10bf, 0x10c0], name: "Royal Kludge RK68 HE", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x1058, 0x1042, 0x1043], name: "Royal Kludge RK-C60 / R75 Pro (magnetic) / RK_858", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x105c], name: "IPI QBZ65 / AURORA65 / RAIN65 (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  // Round 5 (bytechrk): GravaStar K98 Pro IDs from its GS HUB driver (sing2293/gravastar, BrimDeck);
  // Redragon K709 HE from AnalogSense (372E:105B) and he-control (K767-WL-M on the same ID)
  { vid: 0x372e, pids: [0x10e5, 0x10fe], name: "GravaStar Mercury K98 Pro (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x105b], name: "Redragon K709 HE (K709PLB-RGB-M) or K767-WL-M (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  // Redragon K729RGB-M OTIIM (HallJoy REDRAGON_OTIIM_K729: Redragon's driver, normal 19F5:FB3A / FB52, update AF08 / AF28)
  { vid: 0x19f5, pids: [0xfb3a, 0xfb52], name: "Redragon K729RGB-M OTIIM Magnetic", chip: "not known", status: "research", note: "Needs a closer look: the chip is not known yet. Redragon's own driver updates it through its own update mode (19F5:AF08 / AF28), and its stock file is on Redragon's update server: one look at that file would name the chip. Nothing is offered." },
  { vid: 0x19f5, pids: [0xaf08, 0xaf28], updater: true, name: "Redragon K729RGB-M in update mode", chip: "not known", status: "research", note: "The update mode of the Redragon K729RGB-M. This program doesn't write in this mode; Redragon's own driver finishes the update from here." },
  { vid: 0x372e, pids: [0x106c], name: "IPI QBZ75 / Aurora 75 / G75 (Bytech board), or an AULA HERO 8K receiver", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE + " If this is the wireless receiver, plug the keyboard in by cable instead." },
  { vid: 0x372e, pids: [0x10e0], name: "IPI AURORA65+ / AURORA 75 PRO+ / QBZ65+ / flash68+ (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10f8, 0x10f9], name: "IPI Flash75 (Deep Ocean / Thunder V2, Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x1083, 0x10e1], name: "Dareu COOL 68 / COOL 68 Series (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x314b, pids: [0x03ec], updater: true, name: "Geehy APM32 keyboard in update mode (AULA HERO HE and similar)", chip: "Geehy APM32F405 class", status: "research", note: "The update mode of Bytech boards (AULA HERO HE, FURYCUBE, IPI, Royal Kludge RK68 HE and similar). It stays in this mode until a good firmware goes on, so the maker's updater can always finish. This program doesn't write in this mode yet: how the maker's updater talks to it has not been recorded." },
  // SparkLink XS105 (round 3 ch32v / wchflash: docs/CH32V.md, docs/SPARKLINK.md)
  { vid: 0x1ca2, pids: [0x1901, 0x1902], name: "AULA WIN 60 / 68 HE PRO or MAX", chip: "RISC-V \"XS105\", maybe a WCH CH32V30x (not confirmed)", status: "research", note: "Research: a RISC-V chip on a SparkLink board, maybe a WCH CH32V30x. A Soul CH32V build for its layout exists, for research only. SparkLink's updater takes any file, but its commands are not public, so nothing is offered: one USB recording of the maker's updater and a confirmed chip are still needed." },
  { vid: 0x1ca5, pids: [0x0407, 0x0409], name: "AULA HERO 68 HE PRO / ULTRA (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  // W669 / Witmod board on Artery's USB vendor ID: Artery AT32F405, confirmed on the WIN 68 HE
  // (round 3 armids: levifrsn63/win68he-re, Aether-HE). The boards share 2E3C:C365 and one route.
  // Round 4 (w669): Witmod's update mode 2E3C:2F00 is written by app/w669.mjs (box: app/w669ui.mjs), stock file first
  { vid: 0x2e3c, pids: [0xc365], name: "AULA WIN 60 / 68 HE (standard) or KP-TE153, Redragon K673 HE / K686 HE / K617 HE / K552-M", chip: "Artery AT32F405 (Witmod W669 board)", status: "casefree", w669: true, beta: true, note: W669_NOTE },
  { vid: 0x2e3c, pids: [0x2f00], updater: true, name: "Witmod W669 keyboard in update mode (AULA WIN 60 / 68 HE, Redragon K673 HE, ...)", chip: "Artery AT32F405 (Witmod W669 board)", status: "casefree", w669: true, beta: true, note: "Witmod's own update mode, waiting for a firmware. The Witmod W669 box below puts Soul AT32 (beta) or the kept stock firmware on from here; the maker's updater works here too. " + W669_NOTE },
  // Nuvoton M480 (round 3, docs/NUVOTON.md, app/routes_nuvoton.mjs): round 5: open-the-case box (beta)
  // Round 5: open the case once (beta), app/routes_opencase.mjs
  ...NUVOTON_ROWS.map((r) => ({ ...r, status: "opencase", note: r.updater ? M480_LOADER_NOTE : M480_OPENCASE_NOTE })),
  // SparkLink / XSYD boards: exact product IDs only. Round 3 (armids, app/routes_identified.mjs):
  // XS117 = HPMicro HPM5300 (Soul HPM, research), XS125 "Gemini" = several chips (no),
  // the 1CA5 / XS135 / IROK lines are ARM with the part not known.
  { vid: 0x38a6, pids: Array.from({ length: 0x28f2 - 0x28de + 1 }, (_, i) => 0x28de + i), name: "AULA AG75 (SparkLink board)", chip: "not known (SparkLink V2 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca5, pids: [0x2201, 0x2202], name: "GravaStar Mercury V75 / V75 Pro", chip: "ARM Cortex-M, model not known (SparkLink board)", status: "research", note: SPARKLINK_ARM_NOTE },
  { vid: 0x1ca2, pids: [0x2201], name: "GravaStar Mercury V75 Lite", chip: "RISC-V, model not known (SparkLink board)", status: "research", note: "Needs a closer look: a RISC-V chip, model not known. Soul now runs on two RISC-V chips (WCH CH32V30x and HPMicro HPM5300, both research); one look at its stock firmware file would say whether either fits." },
  { vid: 0x1ca2, pids: [0x0401, 0x0402, 0x0406], name: "IROK NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68 (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca5, pids: [0x0806], name: "IROK magnetic keyboard (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca4, pids: [0x0601], name: "AJAZZ AK680 MAX (SparkLink board)", chip: "ARM Cortex-M, model not known (SparkLink \"XS135\")", status: "research", note: SPARKLINK_ARM_NOTE },
  { vid: 0x2f81, pids: [0x3007], name: "IROK MG75 V2", chip: "ARM Cortex-M, model not known", status: "research", note: "Needs a closer look: an ARM chip (model not known yet). Its updater holds a plain (not encrypted) program; one look at it would name the chip." },
  // Royal Kludge HE C-series on SparkLink 1CA2 (open-he-config). Round 5 (bytechrk): RK's own web driver
  // (drive2.rkgaming.com, offline copy Flalal/RKGaming-offline) updates them through SparkLink's V1 loader
  // 1C4F:EE88 (the app/xsyd.mjs wire) and refuses Epomaker MagForce / Gateron GT60 / Zynoo75 by name on these IDs
  { vid: 0x1ca2, pids: Array.from({ length: 0x161b - 0x1601 + 1 }, (_, i) => 0x1601 + i), name: "Royal Kludge HE (C61 / C68 / C84 / C87 / C96 / C98 HE, X87, M75 HE; SparkLink board; some of these IDs are also Epomaker MagForce, Gateron GT60 or Zynoo75 boards)", chip: "most likely a WCH CH32V RISC-V chip, like the AULA WIN 68 HE MAX on the same loader (a guess for RK)", status: "research", note: "Needs a closer look: RK's own web driver updates these boards through SparkLink's update mode (1C4F:EE88), the same one as the AULA WIN HE PRO / MAX, and Soul HE already knows its commands. That mode can't read the chip back, so RK's stock file (a download in RK's web driver) must be kept first. Still missing: the chip confirmed from one RK stock file, and each board's key wiring. Nothing is offered." },
  // SparkLink XS117 beta (round 4 sparkhpm: app/sparklink.mjs, app/sparklinkui.mjs, docs/SPARKLINK.md)
  { vid: 0x1ca6, pids: [0x300a], name: "Everglide AE64 Pro (SparkLink XS117 board)", chip: "HPMicro HPM5300 family (RISC-V, SparkLink \"XS117\", confirmed)", status: "beta", sparklink: true, note: SPARKLINK_XS117_BETA_NOTE },
  { vid: 0x1ca6, pids: [0x3002], name: "Everglide SU75 Pro (V1 board, SparkLink XS117)", chip: "HPMicro HPM5300 family (RISC-V, SparkLink \"XS117\")", status: "beta", sparklink: true, note: SPARKLINK_XS117_BETA_NOTE },
  { vid: 0x1ca6, pids: [0x3007], name: "Everglide SU75 Ultra / SU75 Pro V2 board (SparkLink \"Gemini\" board)", chip: "several chips (SparkLink XS125 board)", status: "no", note: "Not possible for now: this board splits the work over several chips, and Soul runs on one chip." },
  { vid: 0x1ca6, pids: Array.from({ length: 0x300f - 0x3001 + 1 }, (_, i) => 0x3001 + i).filter((p) => ![0x3002, 0x3007, 0x300a].includes(p)), name: "Everglide SU75 / AE68 Max (SparkLink board)", chip: "not known (SparkLink XS117 or XS125 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x5a01], name: "Weikav EG75 HE (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x5e01], name: "EWEADN magnetic keyboard (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x1a08, 0x1a0f, 0x1a10, 0x1a11], name: "IPI Flash75 Pro (\"Gemini\" three-chip board)", chip: "several chips (SparkLink XS125 board)", status: "no", note: "Not possible for now: this board splits the work over several chips, and Soul runs on one chip." },
  { vid: 0x36a7, pids: [0xf887], name: "WLMOUSE Ying75 (SparkLink XS117 board)", chip: "HPMicro HPM5300 family (RISC-V, SparkLink \"XS117\")", status: "opencase", note: SPARKLINK_XS117_OPENCASE_NOTE },
  { vid: 0x1ca3, pids: [0x0701], name: "Chilkey Slice75 HE (SparkLink XS117 board)", chip: "HPMicro HPM5300 family (RISC-V, SparkLink \"XS117\")", status: "opencase", note: SPARKLINK_XS117_OPENCASE_NOTE },
  { vid: 0x1c4f, pids: [0xee88], updater: true, name: "SparkLink keyboard in update mode (AULA WIN HE PRO, Royal Kludge HE, IROK, ...)", chip: "not known (SparkLink board)", status: "research", note: "The update mode of SparkLink (XSYD) boards. This program doesn't write in this mode; the maker's own updater finishes the update from here." },
  // HPMicro chip in its own ROM recovery mode (app/hpmisp.mjs; round 5: open-the-case box, beta)
  { vid: 0x34b7, pids: [0x0005], updater: true, name: "HPMicro chip in its built-in recovery mode (MelGeek and others)", chip: "HPMicro HPM5300 family", status: "opencase", note: HPM_RECOVERY_NOTE },
  // MCHOSE (M HUB, round 2 other-brands.md G; round 3 armids + ch32v). ARM boards: Nations N32
  // [likely], no Soul port. 41E4:2132 is the Ace 68 Air III (not the Ace 75 8K, which is 3837:303C);
  // the Mix 87 III is 3837:300D. WCH RISC-V boards (app at 0x5000): Soul CH32V, research.
  ...[[0x3837, 0x300d, "Mix 87 III"], [0x3837, 0x3003, "Ace 68 III"], [0x41e4, 0x2132, "Ace 68 Air III"], [0x3837, 0x300a, "Ace 68 Air 2"],
    [0x3837, 0x3024, "Ace 68 V2 III"], [0x3837, 0x303c, "Ace 75 8K"]]
    .map(([vid, pid, name]) => ({ vid, pids: [pid], name: `MCHOSE ${name}`, chip: "most likely Nations N32H48x (ARM Cortex-M4F)", status: "research", note: MCHOSE_N32H_NOTE })),
  // MCHOSE Ace 60 (round 4, docs/MCHOSE.md, app/routes_mchose.mjs): Soul N32G is research only
  ...MCHOSE_ROWS,
  { vid: 0x41e4, pids: [0x2103, 0x2112, 0x2114, 0x2116, 0x2118, 0x211a, 0x211c, 0x2120, 0x2122, 0x2126], name: "MCHOSE Jet 75 / Zero75X / Ace 68 / Ace 68 Pro / Ace 60 Pro / Ace 60X / Mix 87 (first versions)", chip: "WCH RISC-V (CH32V30x class)", status: "research", note: MCHOSE_RISCV_NOTE },
  { vid: 0x3837, pids: [0x3002], name: "MCHOSE keyboard (WCH RISC-V)", chip: "WCH RISC-V (CH32V30x class)", status: "research", note: MCHOSE_RISCV_NOTE },
  { vid: 0x3837, pids: [0x3007, 0x3026, 0x302d], name: "MCHOSE Ace 68 GT / Ace 68 Turbo 16K / GT75", chip: "newer WCH RISC-V chip (two programs)", status: "no", note: "Not possible for now: a newer WCH RISC-V chip that runs two programs. Soul has no version for that chip yet. The Ace 68 Turbo's 8K version (USB 3837:3028) is another chip, and that one is supported." },
  { vid: 0x3837, pids: [0x3040, 0x301d, 0x3020, 0x3008], name: "MCHOSE Ace 60 Pro ISO / Ace 75 16K / GOD 60 / Jet 75 III", chip: "not known", status: "research", note: "Needs a closer look: MCHOSE makes boards on ARM and on RISC-V chips, and no update file for this one has been checked yet." },
  // Luminkey Magger60 HE (on NuPhy's USB vendor ID): Nations N32H48x, confirmed by open-magger60
  // Round 4: Soul N32H HE through the maker's own update mode (beta, the maker's box: app/nationsui.mjs).
  // The MCHOSE Ace 68 Turbo 8K the same way since 2026-12-29
  ...NATIONS_ROWS.map((r) => ({ ...r, nations: true })),
  // DrunkDeer (deerios/DrunkDeerFirmware updaters, read statically)
  { vid: 0x352d, pids: [0x2382, 0x2383, 0x2384, 0x2386, 0x2391], name: "DrunkDeer A75 / A75 Pro / G60 / G65 / G75", chip: "RongYuan RY7203 (ARM Cortex-M0 class, maker not known; encrypted updates)", status: "no", note: DD_ENC_NOTE },
  { vid: 0x352d, pids: [0x1101], updater: true, name: "DrunkDeer keyboard in update mode", chip: "RongYuan RY7203 (ARM Cortex-M0 class, maker not known; encrypted updates)", status: "no", note: DD_BOOT_NOTE },
  { vid: 0x352d, pids: [0x2387], name: "DrunkDeer A75 Ultra / A75 Master", chip: "NXP LPC55 (LPC55S2x class)", status: "later", note: DD_LPC55_NOTE },
  { vid: 0x1fc9, pids: [0x0021], updater: true, name: "NXP chip in its built-in update mode (DrunkDeer A75 Ultra and others)", chip: "NXP LPC55", status: "later", note: "The update mode built into NXP LPC55 chips. Soul has no port for this chip yet, so this program doesn't write in this mode." },
  { vid: 0x19f5, pids: [0xfb3e, 0xfb5e, 0xfb5c, 0xfb63, 0xfb50, 0xfb42, 0xfb7b], name: "DrunkDeer keyboard (on NuPhy's USB vendor ID)", chip: "not known", status: "research", note: DD_GEN2_NOTE },
  // Round 5 (smallbrands): newer DrunkDeer IDs and Pulsar (app/routes_smallbrands.mjs)
  ...SMALLBRANDS_ROWS,
  { vid: 0x352d, pids: null, name: "DrunkDeer keyboard (not a model this program knows)", chip: "not known", status: "research", note: "Press Save keyboard info: the file has what is needed to look into it." },
  // MadLions boards on GigaDevice's USB vendor ID (updater exe holds a plain Cortex-M image)
  // Round 5 (newer): MadLions says "in-house dual 288 MHz processor"; the program starts at 0x08008000 with
  // its stack at 0x20017068 (HallJoy STATIC_AUDIT); the updater is Panchip's "PAN108xDfu" tool. 288 MHz
  // fits an Artery AT32F435/437 [guess], which Soul has no port for; GD32F4 parts stop at 240 MHz.
  { vid: 0x28e9, pids: [0x31fd], name: "MADLIONS Titan68 Turbo", chip: "ARM Cortex-M at 288 MHz, model not known (maybe an Artery AT32F435 class chip)", status: "research", note: "Its updater holds a plain (not encrypted) program, but which chip it is and how the updater talks to it are not known yet. MadLions only says \"dual 288 MHz processor\": no chip Soul runs on goes that fast, so it most likely needs a new port. Its updater file can go in Check a firmware file." },
  { vid: 0x28e9, pids: [0x3265], name: "MADLIONS MAD68 V2 Dual", chip: "not known (GigaDevice's USB ID, so maybe a GD32)", status: "research", note: "Which chip is inside and how it updates are not known yet." },
  // MelGeek (round 2, docs/research/any-keyboard-r2/melgeek-hpm.md): the MADE68 Pro .mg holds a
  // plain RISC-V program with HPMicro addresses; 0416 is a reused Nuvoton/Winbond vendor ID.
  // Round 3: Soul HPM (docs/HPM.md), through the chip's ROM recovery mode (round 5: open-the-case box, beta).
  // Round 5: open the case once (beta) through the ROM recovery mode, app/routes_opencase.mjs
  { vid: 0x0416, pids: [0x0110], name: "MelGeek MADE68 Pro", chip: "HPMicro RISC-V (HPM5300 family best fit)", status: "opencase", note: MELGEEK_NOTE },
  ...[[0x0112, "Real67"], [0x0114, "MADE68 Air"]]
    .map(([pid, name]) => ({ vid: 0x0416, pids: [pid], name: `MelGeek ${name}`, chip: "most likely HPMicro RISC-V (like the MADE68 Pro)", status: "opencase", note: MELGEEK_NOTE + MELGEEK_GUESS })),
  // Dareu (round 3 armids): ARM program in its updater files, part not known
  { vid: 0x260d, pids: [0x0117, 0x0119, 0x0123, 0x0127, 0x0198, 0x0199, 0x0214, 0x0229], name: "Dareu EK60 HE / COOL 60 (TK599)", chip: "ARM Cortex-M, model not known", status: "research", note: "Needs a closer look: its updater files hold an ARM program, but which chip it is has not been worked out. One look at its stock firmware file in Check a firmware file may tell." },
  // Big brands (research of 2026-12-16, docs/research/any-keyboard/big-brands.md)
  // SteelSeries (round 5, app/routes_mainstream.mjs): chips, update-mode IDs, what is owed
  ...SS_ROWS,
  // Razer: NEVER send the bootloader read command 0x10/0x83 (see FORBIDDEN_COMMANDS below)
  ...[[[0x02a6, 0x02cf], "Huntsman V3 Pro"], [[0x02a7], "Huntsman V3 Pro TKL"], [[0x02b0], "Huntsman V3 Pro Mini"]]
    .map(([pids, name]) => ({ vid: 0x1532, pids, name: `Razer ${name}`, chip: "NXP LPC5528 + an encrypted key-reading chip", status: "no", note: RAZER_NOTE })),
  { vid: 0x1532, pids: [0x110e], updater: true, name: "Razer keyboard in update mode", chip: "NXP LPC55", status: "no", note: RAZER_NOTE },
  { vid: 0x1532, pids: [0x0266, 0x0282, 0x02e4, 0x02ea], name: "Razer Huntsman analog / HE Magnetic (V2 Analog, Mini Analog, V3 HE Magnetic)", chip: "not known", status: "no", note: "Not known: Razer doesn't say which chip it uses. This program never sends Razer keyboards anything." },
  // Corsair and Logitech (round 5, app/routes_mainstream.mjs)
  ...CORSAIR_ROWS,
  ...LOGITECH_ROWS,
  { vid: 0x342d, pids: Array.from({ length: 0xe3f4 - 0xe3d7 + 1 }, (_, i) => 0xe3d7 + i), name: "Glorious GMMK 3 HE / Pro HE", chip: "YiChip YC3121-L (+ Nordic radio)", status: "no", note: YICHIP_NOTE },
  { vid: 0x3794, pids: Array.from({ length: 0xb33b - 0xb300 + 1 }, (_, i) => 0xb300 + i), name: "Glorious GMMK 3 HE / Pro HE", chip: "YiChip YC3121-L (+ Nordic radio)", status: "no", note: YICHIP_NOTE },
  { vid: 0x0b05, pids: [0x1b7e], name: "ASUS ROG Falchion Ace HFX", chip: "not known", status: "research", note: NOT_KNOWN_NOTE("ASUS") },
  { vid: 0x0b05, pids: [0x1c10, 0x1c12], name: "ASUS ROG Azoth 96 HE", chip: "Nordic nRF54H20", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c11], updater: true, name: "ASUS ROG Azoth 96 HE in update mode", chip: "Nordic nRF54H20", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c2f, 0x1c31], name: "ASUS ROG Falcata", chip: "Nordic nRF54H class (likely)", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c30], updater: true, name: "ASUS ROG Falcata in update mode", chip: "Nordic nRF54H class (likely)", status: "no", note: NORDIC_NOTE },
  { vid: 0x03f0, pids: [0x0cc2], name: "HyperX Origins 2 65", chip: "not known", status: "research", note: NOT_KNOWN_NOTE("HyperX") },
  // Akko TAC75 HE (BY revision): a Bytech board on Akko's own 38EE:0016 (round 5; HallJoy AKKO_TAC75_HE_BY,
  // the MonsGeek/Akko driver lists 38EE:0016 for Akko). Without this row the 38EE catch-all called it RongYuan.
  { vid: 0x38ee, pids: [0x0016], name: "Akko TAC75 HE (BY revision, Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  // Others
  { vid: 0x1a81, pids: [0x207e, 0x2083, 0x2075, 0x2082], name: "ATK68 / ATK68 L / ATK75 (first version)", chip: "two chips (ATK GTECH controller)", status: "no", note: ATK_OTHER_NOTE },
  // NuPhy (USB vendor ID 19F5). The same vendor ID is on some DrunkDeer and
  // FuryCube boards, so only these products count as NuPhy's, and only the
  // Air75 HE (6120 / update mode 6F10) is acted on (app/nuphy.mjs, app/nuphyui.mjs).
  // Research of 2026-12-16 (open-air75he, LOVECHEN/nuphy-firmware stock files).
  { vid: 0x19f5, pids: [0x6120], name: "NuPhy Air75 HE", chip: "Artery AT32F405", status: "casefree", nuphy: true, beta: true, note: NUPHY_NOTE },
  { vid: 0x19f5, pids: [0x6f10], updater: true, name: "NuPhy Air75 HE in NuPhy's update mode", chip: "Artery AT32F405", status: "casefree", nuphy: true, beta: true, note: "NuPhy's own update mode (its bootloader), waiting for a firmware. NuPhy's updater (nuphy.io) or the NuPhy Air75 HE box below puts the stock firmware on from here. " + NUPHY_NOTE },
  { vid: 0x19f5, pids: [0xfee0], name: "NuPhy Air60 HE", chip: "Artery AT32F405 (from its stock firmware file)", status: "later", note: "Same platform as the Air75 HE by its stock firmware file (same NuPhy update mode and flash layout; a second, independent read of its v1.20 file found the same program start 0x08005000 and the same 216 MHz timer set-up as the Air75 HE), but how its keys are wired is not known yet, so there is no Soul build for it. One look at its board, or a careful read of its stock file, would give the wiring." },
  { vid: 0x19f5, pids: [0x6112, 0x6113], name: "NuPhy Halo65 HE", chip: "WCH CH32V30x class (RISC-V)", status: "research", note: NUPHY_RISCV_NOTE },
  { vid: 0x19f5, pids: [0xfe70, 0xfe71], name: "NuPhy Field75 HE", chip: "WCH CH32V30x class (RISC-V)", status: "research", note: NUPHY_RISCV_NOTE },
  // Round 5 (newer): Field75 HE V2, 19F5:6132 (PantoYT/nuphy-tools nuphyhid.py, one wired unit; HallJoy
  // OPEN_KEYBOARD_PROTOCOLS). Its stock files are archived (LOVECHEN official-field75-he-v2) but were not
  // reachable from here, so its chip is not checked; the V1 is RISC-V.
  { vid: 0x19f5, pids: [0x6132], name: "NuPhy Field75 HE V2", chip: "not checked (the first Field75 HE is a WCH RISC-V chip)", status: "research", note: "Needs a closer look: NuPhy makes its Hall effect boards on two platforms (ARM like the Air75 HE, RISC-V like the first Field75 HE). Which one the V2 is has not been checked; its stock firmware file (NuPhy's updater has it) would tell. Nothing is offered for it." },
  // The same ODM's WCH RISC-V boards on 19F5 (round 2 other-brands.md H)
  { vid: 0x19f5, pids: [0xfb28], name: "FuryCube M30HE", chip: "WCH RISC-V (CH32V30x class)", status: "research", note: WCH_V30X_NOTE },
  { vid: 0x19f5, pids: [0xff8b], updater: true, name: "FuryCube M30HE in update mode", chip: "WCH RISC-V (CH32V30x class)", status: "research", note: WCH_V30X_NOTE },
  { vid: 0x19f5, pids: [0x6135, 0x6139, 0x6131], name: "NuPhy BH65 / WH80 / WINMIX (magnetic)", chip: "not known (ARM or RISC-V)", status: "research", note: "NuPhy makes its Hall effect boards on two platforms (ARM like the Air75 HE, RISC-V like the Halo65 HE). Which one this is has not been checked; its stock firmware file would tell. (The BH65 is wired only at 8000 Hz, which both platforms can do, so that does not settle it.)" },
];
// Round 4 (stockcfg): rows whose stock firmware settings Soul HE can change
// without flashing (app/stockcfg/, app/routes_stockcfg.mjs). Install status unchanged.
for (const b of [...KEYBOARDS, ...OTHER_BOARDS]) { const s = stockcfgFor(b); if (s) Object.assign(b, { stockcfg: s, stockcfgText: STOCKCFG_TEXT[s] }); }
// Commands this program must never send to a keyboard, whatever button was
// pressed. Checked on every HID report the page sends (app/sendguard.mjs).
// - Razer: the bootloader read command 0x10/0x83, sent outside an update,
//   made a Huntsman Mini's bootloader erase its own vector table: dead until
//   a debug probe (Almo7aya/qmk-razer, razer_bootloader_protocol.md). The
//   program sends Razer keyboards nothing at all, so any Razer report is
//   refused; the 0x10/0x83 pair is named so it stays refused if that changes.
export const FORBIDDEN_COMMANDS = [
  { vid: 0x1532, all: true, why: "This program never sends anything to Razer keyboards." },
  { vid: 0x1532, bytes: [0x10, 0x83], why: "Razer's bootloader read command (0x10/0x83) can wipe the keyboard's start-up code." },
];
// The rule a report breaks, or null. data: the report's bytes (without the report ID)
export function forbiddenCommand(vendorId, reportId, data) {
  const b = data instanceof Uint8Array ? data : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data || []);
  const head = [reportId & 0xff, ...b.subarray(0, 16)];
  for (const r of FORBIDDEN_COMMANDS) {
    if (r.vid !== vendorId) continue;
    if (r.bytes && head.some((x, i) => r.bytes.every((y, j) => head[i + j] === y))) return r;
  }
  return FORBIDDEN_COMMANDS.find((r) => r.vid === vendorId && r.all) || null;
}

// Kept for older callers: the Wooting note
export const OTHER_VENDORS = { 0x31e3: OTHER_BOARDS.find((b) => b.vid === 0x31e3 && !b.pids) };

// Every USB vendor ID this program looks at (the Windows program asks for
// access to these only; nothing is sent to a keyboard until a button is pressed)
export const KNOWN_VIDS = [...new Set([MADLIONS_VID, SOUL_USB.vendorId, ...OTHER_BOARDS.map((b) => b.vid)])];

export const STATUS_TEXT = {
  ready: "Supported: the Soul firmware can go on this keyboard",
  family: "Supported by auto-build: Soul is set up for it from its own stock firmware",
  later: "Soul has no version for this chip or board yet",
  research: "Not tried on a real one yet: Soul HE can learn the way by watching the maker's own updater once. If Soul fits the chip it offers the install; if not, nothing is changed",
  recovery: "Supported through the chip's recovery mode (Soul AT32): open the case once, the key finder learns the wiring",
  casefree: "Supported with no case opening (Soul AT32 through the maker's own updater): the key finder learns the wiring",
  romdfu: "Beta, no case opening: Soul goes on through the chip's own update mode (Keychron / Lemokey box below), after the whole chip is saved",
  beta: "No case opening (beta): Soul goes on through the maker's own bootloader; not yet run on a real keyboard",
  opencase: "Beta, open the case once: Soul goes on through the chip's own loader (open-the-case box, under Other ways), after the whole chip is saved or the maker's stock file is loaded; not yet run on a real keyboard",
  no: "Not supported",
};

// Soul AT32: one build for every Artery AT32F405 board, installed through
// the chip's ROM recovery mode; the key finder writes its wiring block.
// setup: these chips have no room for the key finder and every feature at
// once, so there are two files (small.mjs soulPart, soulparts.mjs). `file` is
// for every day (all but the finder), `setup` finds the keys (it has the
// finder, but no gamepad, no macros and no Lowest point mode). Both keep the
// key setup and the settings in the same places.
export const FIRMWARE_AT32 = { version: "1.22.0", file: "firmware/soul-at32/Soul-AT32-v1.22.0.bin", setup: "firmware/soul-at32/Soul-AT32-setup-v1.22.0.bin", sha256: "6139c65c5e7f44f375902750f33202f65fd43e91a466b18ae3d5a3bdbea6edec", setupSha256: "631f1ed24f8cf75e87a049e230f69604054c7f7454043d97c26453b6f3c93bfc", kb: 128 };
// Soul AT32 behind the makers' own updaters (app/casefree.mjs), by vendor.
// (RongYuan's has room for everything: one file)
export const FIRMWARE_CASEFREE = {
  1: { version: "1.22.0", file: "firmware/soul-at32/Soul-AT32-ML2-v1.22.0.bin", setup: "firmware/soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin", sha256: "c95b28911dcfe5d6c2efed022883011334f6ddc04ac7080b905d6345e9476cd4", setupSha256: "1bd466983a19681933b97664edc378e491dcd7b7a5a5c8a7c2af26923fe9b1e2", maker: "MadLions" },
  2: { version: "1.22.0", file: "firmware/soul-at32/Soul-AT32-RY-v1.22.0.bin", sha256: "d4da5ce2b65e82cad95176f51c44fff85785a2b4fcf499f4adf774277883c2db", maker: "RongYuan" },
};
// MadLions: the start-up test build of Soul-AT32-ML2 (fw/keyboards/
// soul-at32-ml2-test): the same Soul, but each way back to the updater it
// takes by itself first keeps it off USB for a time that says why
// (ml2StartVerdict), and its first stack word and Reset_Handler are where the
// stock firmware has them.
export const FIRMWARE_ML2_TEST = { version: "1.22.0", file: "firmware/soul-at32/Soul-AT32-ML2-test-v1.22.0.bin", sha256: "b74a6fbf3c349893904b414adf781fd43dfa455a0a5e5892602da21b8c8124d0", maker: "MadLions" };

// Not keyboards, though their maker's keyboards are on the list: mice and
// wireless receivers. A receiver passes questions on to the keyboard behind
// it, so it must never be taken for the keyboard on its cable.
//  - RongYuan mice and receiver (3151): research/ry5088_devices.json,
//    docs/research/attackshark.md ("8K-DGKB", 5038 and its update mode 5039)
//  - Bytech, Sonix, MelGeek, ASUS receivers: docs/research/
const NOT_KEYBOARDS = { 0x3151: [0x4026, 0x402a, 0x5032, 0x5038, 0x5039, 0x503a, 0x5043], 0x372e: [0x1000], 0x0c45: [0xfefe], 0x0416: [0xe324], 0x0b05: [0x1ad0, 0x1ad1] };
const NOT_KB_NAME = /mouse|mice\b|headset|webcam|camera|speaker|microphone|controller|gamepad|joystick|dongle|receiver|tablet|CMSIS-DAP|monitor|hub\b/i;
// name: what the device calls itself, for a device not known by its exact ID
export const notKeyboard = (vendorId, productId, name = "") => !!NOT_KEYBOARDS[vendorId]?.includes(productId) || NOT_KB_NAME.test(name || "");

// What a HID device (vendorId, productId) is, as far as this program knows.
// name (optional): a maker's product nobody listed is left out when it calls
// itself a mouse, a receiver or the like
export function identify(vendorId, productId, name = "") {
  if (vendorId === SOUL_USB.vendorId && productId === SOUL_USB.productId)
    return { kind: "soul", status: "ready", name: "Keyboard with the Soul (or another libhmk) firmware" };
  const byNormal = KEYBOARDS.find((k) => k.vid === vendorId && k.pid === productId);
  if (byNormal) return { kind: "stock", ...byNormal };
  const byBoot = KEYBOARDS.find((k) => k.vid === vendorId && k.boot === productId);
  if (byBoot) return { kind: "updater", ...byBoot };
  const listed = OTHER_BOARDS.find((b) => b.vid === vendorId && b.pids?.includes(productId));
  if (!listed && notKeyboard(vendorId, productId, name)) return null;
  const other = listed || OTHER_BOARDS.find((b) => b.vid === vendorId && !b.pids);
  if (other) return { kind: "other", vid: vendorId, pid: productId, ...other };
  if (vendorId === MADLIONS_VID)
    return { kind: "unknown", vid: vendorId, pid: productId, status: "no", name: "MadLions keyboard (not on this program's list)",
      note: "Press Save keyboard info, then Tell us how it went and drag the file in: it has what is needed to look into this keyboard." };
  return null;
}
