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
//            opening, but has not run on a real one yet (Wooting 80HE,
//            app/wooting.mjs + app/wootingui.mjs)
//   "no"     no safe way known

import { KEYCHRON_VARIANTS, KEYCHRON_RESEARCH, KEYCHRON_8K, KEYCHRON_VID } from "./keychron_models.mjs";
import { ML2_MODELS, ML2_V2 } from "./casefree.mjs";

export const MADLIONS_VID = 0x373b;
export const SOUL_USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };

// Firmware files bundled with the program, by the keyboard's normal PID
export const FIRMWARE = {
  0x105c: { file: "firmware/Soul68HE-v2.12.bin", version: "2.12", name: "Soul 68 HE" },
};

// Soul V1: one prebuilt file per key count for the other MadLions V1 boards.
// The program fills in the board's wiring from its own stock firmware
// (app/boardread.mjs + app/boardpatch.mjs) before installing it.
export const FIRMWARE_V1 = {
  version: "2.10",
  keys: Array.from({ length: 20 }, (_, i) => 56 + i),
  file: (n) => `firmware/soul-v1/soul-v1-k${n}.bin`,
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
const RISCV_NOTE = "A WCH RISC-V chip: Soul is built for ARM chips, so it needs a new chip port first.";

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
    .map(([pid, name, boot]) => ml(pid, name, boot, "later", RISCV, RISCV_NOTE)),
  // ATK (VXE / VGN) boards share MadLions' USB vendor ID. ATK's hub sorts them
  // into four controller classes; only DUCKBREAD is the MadLions controller.
  // Their update-mode IDs are not public for sure, so boot is null: the
  // auto-build takes it from the keyboard's own stock file header.
  atk(0x1048, "ATK68 V2 Pro", null, "family", DUCK, ATK_DUCK_NOTE),
  atk(0x1044, "RS7 RGB", null, "later", DUCK, "The MadLions controller (DUCKBREAD) like the ATK68 V2 Pro, but 6 rows of keys: the Soul V1 builds are for 5-row boards, so a 6-row build is needed first. Its stock file can be checked already (Check a firmware file)."),
  ...[[0x105e, "ATK68 V2"], [0x10c2, "ATK68 V2"]].map(([pid, name]) => atk(pid, name, 0x2029, "later", "WCH RISC-V (ATK ARBITER controller)", RISCV_NOTE)),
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
const RY_CF_NOTE = "Made on RongYuan's Hall effect board (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Gamakay, VKMS and about 60 other brands), an Artery AT32F405 chip. Soul AT32 goes on through RongYuan's own updater with no case opening, and the stock firmware goes back the same way, when a stock copy is saved first: for the 25 models on this USB ID whose stock firmware RongYuan's own server has (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75 Max, Akko TAC75 HE, TITAN68HE, ...), or any of its Artery models when the maker sent you its update file (ry_upgrade; the card reads it, nothing in it is run). Without a stock copy there is no way back that way, so Soul AT32 goes on only through the chip's recovery mode (case opened once, BOOT pad), where the whole chip is saved first. The card asks the keyboard its model number first: some boards with these USB IDs are not Artery chips, and those get nothing. The key finder learns the wiring while you press each key. With Soul AT32 the keyboard works by cable only, with the lights off. Not yet run on a real RongYuan board.";
// RongYuan boards on other USB vendor IDs: RongYuan's update mode is only
// confirmed on 3151 (3151:502A), so no case-free install on these, and say so
const RY_NEWID_NOTE = "A RongYuan Hall effect board on a newer USB ID. The update mode behind this ID is not confirmed, so there is no install without opening the case, even with the maker's update file. Some boards with this ID are not Artery chips: press Check which model it is. If it is an Artery AT32F405, Soul AT32 goes on through the chip's recovery mode: open the case once and hold its BOOT pad while plugging in. The whole chip is saved first and one button puts it back; the key finder learns the wiring. Not yet run on a real board.";
const RY_OWN_NOTE = (brand) => `${brand} has it made on RongYuan's Hall effect board (Artery AT32F405), under ${brand}'s own USB ID. The update mode behind that ID is not confirmed, so there is no install without opening the case, even with the maker's update file. Soul AT32 goes on through the chip's recovery mode: open the case once and hold its BOOT pad while plugging in. The whole chip is saved first and one button puts it back; the key finder learns the wiring. Not yet run on this keyboard.`;
const KC_NOTE = "Keychron's and Lemokey's Hall effect boards use an STM32F401 whose update mode is built into the chip (Cable mode, hold Esc or the reset button under the spacebar while plugging in), so no case opening, and a bad install can always be undone. Use the Keychron / Lemokey box on the Home page: it saves the whole chip twice first, installs the Soul build for your model, and puts the saved copy back on request. Wired only with Soul (the wireless module keeps its own firmware). Beta: not yet run on a real board.";
const KC_NEW_NOTE = "A newer Keychron HE revision or model that is not in Keychron's public source: its sensors and wiring are not known (some use TMR sensors). Press \"Ask the keyboard which chip it has\" in the Keychron / Lemokey box: if it answers STM32F401 a build with the key finder may follow.";
const KC_8K_NOTE = "Keychron's 8000 Hz HE boards: wired only, chip not public. Every Keychron 8K board in the public source is an Artery AT32F405, so these probably are too [guess]; if so the reset button would show the Artery recovery mode (2E3C:DF11) and Soul AT32 with the key finder could cover them. Not checked.";
const SONIX_NOTE = "Not possible: a Sonix SN34F280 chip. Soul can't run on it: it has too little memory, no USB code Soul could use, and nothing open reads Hall effect keys on it. Its update method is known, so the stock file can always go back on with the maker's tool.";
const YICHIP_NOTE = "Not possible: a YiChip chip. There are no open tools or code for it, so open Hall effect firmware doesn't run on it.";
const BYTECH_CHIP = "Geehy APM32F405 class with Geehy's high-speed USB (Bytech board)";
const BYTECH_NOTE = "Needs a closer look: a Geehy APM32F405-class chip with Geehy's own high-speed USB, close to the chip in the MadLions V1 boards Soul already runs on. Its update files are not signed: the maker's updater only checks the keyboard's own ID number, and the stock firmware goes to update mode when it gets 7F AA 55 on report 09. Very likely no case opening. The missing piece is one recording of the maker's updater doing an update.";
const W669_NOTE = "Made on Witmod's board (Ruilian Micro). Probably an Artery AT32 chip: its USB ID is Artery's and its firmware fits an AT32F405. If so, Soul AT32 goes on through the chip's own recovery mode: open the case once and hold its BOOT pad while plugging in. The whole chip is saved first and one button puts it back; the key finder learns the wiring. If no recovery card shows up, it isn't that chip. Not yet run on this keyboard.";
const MELGEEK_NOTE = "Later: needs a large new port. MelGeek's chip is an HPMicro RISC-V chip (its update file shows it), not a Nuvoton one, and Soul runs on ARM chips only. There is no way in with the case shut: MelGeek's updater only takes MelGeek's own files. Opening the case once (the chip's BOOT pins or its debug pads) may work, if MelGeek didn't lock the chip at the factory.";
const MELGEEK_GUESS = " Only the MADE68 Pro's file has been checked; this model is most likely the same chip.";
const RAZER_NOTE = "Not possible yet: an NXP LPC55 chip Soul doesn't run on, and the keys are read by a second chip with encrypted firmware. This program never sends Razer keyboards anything (one Razer update command is known to wipe a keyboard's start-up code).";
const NOT_KNOWN_NOTE = (maker) => `Not known: ${maker} doesn't say which chip it uses and nobody has looked inside its update files, so treat it as locked. Its own software keeps working as before.`;
const WOOT_80HE_NOTE = "No case opening (beta): Soul goes on through Wooting's own bootloader, which is never written, so Pause + Right arrow held at plug-in always gets back to Wooting's update mode. The stock firmware cannot be copied off a Wooting; the way back is Wootility's own update. The Wooting card has the steps. Open firmware (openwoot) runs this way on real 80HEs; Soul has not yet run on one.";
const NUPHY_NOTE = "Beta, no case opening: Soul goes on through NuPhy's own update mode (19F5:6F10), the way the open-air75he project installs its firmware. NuPhy's update mode sits in a part of the chip this program never writes, so NuPhy's own updater (nuphy.io) with the stock firmware file always puts the stock firmware back; every stock file is archived at github.com/LOVECHEN/nuphy-firmware. Use the NuPhy Air75 HE box below. The wiring comes from a fixed board profile (two SPI converters), not the key finder. Not yet run on a real Air75 HE.";
const DD_ENC_NOTE = "Not possible: DrunkDeer's updates for these models are encrypted (AES) and go on with RongYuan's update tool, so neither the chip nor a way in is known.";
const SPARKLINK_NOTE = "Needs a closer look: a SparkLink (XSYD) board, which comes with an ARM chip or a RISC-V chip. SparkLink's updater took any file on the boards checked so far, so if this one has an ARM chip Soul could follow with no case opening. Which chip it has is not known yet: one look at its stock firmware file would tell.";
const MCHOSE_ARM_NOTE = "Needs a closer look: MCHOSE's update file for it is ARM code, so Soul could run on it, but the chip model, how its updater works and whether it checks a signature are not known yet.";
const MCHOSE_RISCV_NOTE = "Not possible: a WCH RISC-V chip (by MCHOSE's own update file). The Soul firmware is built for ARM chips, so it would need a new port from scratch.";
const NORDIC_NOTE = "Not possible: a Nordic radio chip runs this keyboard, and Soul doesn't run on Nordic chips. Its updates are most likely locked by the maker too.";
const NUPHY_RISCV_NOTE = "A WCH RISC-V chip (by its stock firmware file): the Soul firmware is built for ARM chips, so it would need a new port from scratch.";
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
  // The product IDs do not tell the chip apart: the card asks the model
  // number (GET_INFOR) and decides by it (app/ry_platforms.mjs)
  { vid: 0x3151, pids: [0x5025, 0x5027, 0x5028, 0x5029, 0x502d, 0x502e, 0x502f, 0x5030, 0x5033, 0x5054], name: "RongYuan Hall effect keyboard (Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, ...)", chip: RY_CHIP, status: "casefree", casefree: true, note: RY_CF_NOTE },
  { vid: 0x3151, pids: [0x502a], updater: true, name: "RongYuan Hall effect keyboard in update mode", chip: RY_CHIP, status: "casefree", casefree: true, note: "Its program was erased when it went into update mode: a firmware has to be installed here (the stock one, Soul AT32, or the maker's own driver finishes the update). " + RY_CF_NOTE },
  { vid: 0x3151, pids: [0x4010, 0x4015, 0x4035, 0x5002, 0x502c], name: "RongYuan Hall effect keyboard (YiChip board)", chip: "YiChip YC3121 / YC3123", status: "no", note: "A RongYuan board on a YiChip chip (Attack Shark K86 HE, X85 Pro, Yunzii RT68, ...). " + YICHIP_NOTE },
  { vid: 0x3151, pids: [0x504c, 0x5056], name: "RongYuan Hall effect keyboard (RongYuan's own chip)", chip: "RongYuan ry6602 / ry6609", status: "no", note: "Not possible: a RongYuan board on RongYuan's own ry6602 / ry6609 chip (Attack Shark R86 / R96 Ultra, X87 Ultra, M86, X83 Pro, ...), not an Artery chip. Soul runs on Artery, ST and Geehy chips only." },
  { vid: 0x3151, pids: null, name: "RongYuan keyboard (not a model this program knows)", status: "no", note: "Many brands use RongYuan boards. Press Save keyboard info: the file has what is needed to look into it." },
  { vid: 0x39ab, pids: [0x9016], name: "RongYuan Hall effect keyboard, newer ID (Attack Shark X68 HE V2, X68 MAX, X83 HE, Womier M68 HE Pro)", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_NEWID_NOTE },
  { vid: 0x39ab, pids: [0x9007, 0x9008], name: "RongYuan Hall effect keyboard, newer ID (Attack Shark X83 Pro / Air / Ultra, ...)", chip: "Artery AT32F405 or RongYuan's own ry6602 / ry6609 (the model number tells)", status: "recovery", ryCheck: true, note: RY_NEWID_NOTE },
  { vid: 0x39ab, pids: null, name: "RongYuan Hall effect keyboard, newer ID", chip: "probably Artery AT32F405 (RongYuan board); the model number tells", status: "recovery", ryCheck: true, note: RY_NEWID_NOTE },
  { vid: 0x38ee, pids: null, name: "MonsGeek keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  { vid: 0x374a, pids: null, name: "VKMS keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  { vid: 0x379a, pids: null, name: "Hator keyboard (RongYuan board)", chip: RY_CHIP, status: "recovery", note: RY_NOTE },
  // RongYuan-made boards under their brand's own USB ID: exact product IDs
  // only (these vendor IDs also cover mice and motherboards).
  // research/any-keyboard-r2/other-brands.md table A and B
  { vid: 0x379a, pids: [0x1803, 0x1809], name: "Hator Skyfall 65 / 80 MAG, GEO65HE (RongYuan board)", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_OWN_NOTE("Hator") },
  { vid: 0x379a, pids: [0x1805, 0x1806], name: "Hator keyboard (RongYuan YiChip board)", chip: "YiChip YC3123", status: "no", note: YICHIP_NOTE },
  { vid: 0x046a, pids: [0x012d], name: "Cherry Xtrfy MX 8.2 Pro TMR", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_OWN_NOTE("Cherry") },
  { vid: 0x046a, pids: [0x0141], name: "Cherry Xtrfy K5 Pro TMR", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_OWN_NOTE("Cherry") },
  { vid: 0x0db0, pids: [0x32c0, 0xebbe], name: "MSI STRIKE 700 HE", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_OWN_NOTE("MSI") },
  { vid: 0x391d, pids: [0x2001], name: "VGN Neon75 / Neon HE / 8670", chip: RY_CHIP, status: "recovery", ryCheck: true, note: RY_OWN_NOTE("VGN") },
  { vid: 0x2e3c, pids: [0xdf11], updater: true, name: "Artery chip in its built-in recovery mode", chip: "Artery AT32", status: "recovery", note: "A keyboard on an Artery chip started with its BOOT pad held: the chip's own recovery mode, built into the chip so nothing can remove it. Soul HE saves the whole chip here, installs Soul AT32, and puts the saved copy back on request." },
  // Keychron / Lemokey (app/keychron_models.mjs: 35 variants from Keychron's GPL source)
  ...KEYCHRON_VARIANTS.map((v) => ({ vid: v.vid, pids: [v.pid], name: v.name, chip: "ST STM32F401", status: "romdfu", keychron: v.id, note: KC_NOTE })),
  ...KEYCHRON_RESEARCH.map((r) => ({ vid: KEYCHRON_VID, pids: r.pids, name: r.name, chip: "not known (probably ST STM32F401)", status: "research", note: KC_NEW_NOTE })),
  // No public USB IDs: listed for the record, never matched
  ...KEYCHRON_8K.map((k) => ({ vid: KEYCHRON_VID, pids: [], name: k.name, chip: "not known (maybe Artery AT32F405)", status: "research", note: KC_8K_NOTE })),
  // AULA and the brands on the same boards
  { vid: 0x0c45, pids: [0x80a2, 0x80b2, 0x8032, 0x80a1], name: "AULA MINI 60 HE (PRO / MAX) or Red Square Alumix 68 Yotei", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x38a6, pids: [0x2729, 0x2742], name: "AULA F75 HE", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x80b1, 0x8043], name: "AJAZZ AK820 / AK980 MAX HE", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x8092], name: "Epomaker HE80", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  // Round 2 (docs/research/any-keyboard-r2/other-brands.md C): more Sonix SN34F280 boards
  { vid: 0x0c45, pids: [0x80b5], name: "Langtu BOOM68", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x80ac], name: "Red Square Alumix 104 Yotei", chip: "Sonix SN34F280 (most likely)", status: "no", note: SONIX_NOTE },
  { vid: 0x30fa, pids: [0x1440], name: "Fantech ATOM HE68 / HE68 Pro", chip: "Sonix SN34F280", status: "no", note: SONIX_NOTE },
  { vid: 0x0c45, pids: [0x7210], updater: true, name: "Sonix keyboard in update mode", chip: "Sonix SN32", status: "no", note: "Its update mode is in the chip, so the maker's tool can always finish an update. " + SONIX_NOTE },
  // Bytech "BY" (BeiYing) board: Geehy APM32F405 class with Geehy's high-speed USB PHY (round 2,
  // docs/research/any-keyboard-r2/bytech-w669.md); updater 314B:03EC, unsigned, UUID tags only
  // (furycube-m68he-v2-firmware-fix). Akko TAC75 HE (BY) is on 38EE:0016, a RongYuan-shared ID: not listed here.
  { vid: 0x372e, pids: [0x103e], name: "AULA HERO HE (68 / 75 / 84 / 87 / 99 / 108, Air, XS, MINI) or WIN68 HE Ultra", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10a3], name: "FURYCUBE M68HE v2 / M35HE", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10bf, 0x10c0], name: "Royal Kludge RK68 HE", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x1058, 0x1042, 0x1043], name: "Royal Kludge RK-C60 / R75 Pro (magnetic) / RK_858", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x105c], name: "IPI QBZ65 / AURORA65 / RAIN65 or GravaStar K98 Pro (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x106c], name: "IPI QBZ75 / Aurora 75 / G75 (Bytech board), or an AULA HERO 8K receiver", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE + " If this is the wireless receiver, plug the keyboard in by cable instead." },
  { vid: 0x372e, pids: [0x10e0], name: "IPI AURORA65+ / AURORA 75 PRO+ / QBZ65+ / flash68+ (Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x372e, pids: [0x10f8, 0x10f9], name: "IPI Flash75 (Deep Ocean / Thunder V2, Bytech board)", chip: BYTECH_CHIP, status: "research", note: BYTECH_NOTE },
  { vid: 0x314b, pids: [0x03ec], updater: true, name: "Geehy APM32 keyboard in update mode (AULA HERO HE and similar)", chip: "Geehy APM32F405 class", status: "research", note: "The update mode of Bytech boards (AULA HERO HE, FURYCUBE, IPI, Royal Kludge RK68 HE and similar). It stays in this mode until a good firmware goes on, so the maker's updater can always finish. This program doesn't write in this mode yet: how the maker's updater talks to it has not been recorded." },
  { vid: 0x1ca2, pids: [0x1901, 0x1902], name: "AULA WIN 60 / 68 HE PRO or MAX", chip: "RISC-V, most likely WCH CH32V30x (\"XS105\")", status: "later", note: "A RISC-V chip, most likely a WCH CH32V30x, and its updater takes any file. The Soul firmware is built for ARM chips, so it needs a port to this chip first (the same port would also cover the ATK68 V2)." },
  { vid: 0x1ca5, pids: [0x0407, 0x0409], name: "AULA HERO 68 HE PRO / ULTRA", chip: "not known", status: "research", note: "Same maker's board as the AULA WIN HE PRO; which chip is inside is not known yet." },
  // W669 / Witmod (Ruilian Micro) board: 2E3C is Artery's USB vendor ID; 256 KiB image at 0x0801xxxx
  // (HallJoy, chip-families research; round 2 bytech-w669.md: update protocol still not public)
  { vid: 0x2e3c, pids: [0xc365], name: "AULA WIN 60 / 68 HE (standard) or KP-TE153, Redragon K673 HE / K686 HE / K617 HE / K552-M", chip: "probably Artery AT32 (the USB ID is Artery's)", status: "recovery", note: W669_NOTE },
  { vid: 0x0416, pids: [0x7372], name: "IROK ND75 HE / MU68 / NA87, E-YOOSO HZ-94 or AJAZZ AK820 MAX HE (wired 8K)", chip: "Nuvoton M484 (Witmod board, Ruilian Micro)", status: "no", note: "Not possible yet: a Nuvoton M484 chip on Witmod's board. Soul has no port for it, and there is no known way in short of a debug probe." },
  // SparkLink / XSYD boards (round 2 other-brands.md F): exact product IDs only
  { vid: 0x38a6, pids: Array.from({ length: 0x28f2 - 0x28de + 1 }, (_, i) => 0x28de + i), name: "AULA AG75 (SparkLink board)", chip: "not known (SparkLink V2 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca5, pids: [0x2201, 0x2202], name: "GravaStar Mercury V75 / V75 Pro", chip: "ARM Cortex-M, model not known (SparkLink board)", status: "research", note: "Needs a closer look: an ARM chip (model not known yet) on a SparkLink board, so Soul could run on it. SparkLink's updater took any file on the boards checked so far. One look at its stock firmware file would name the chip." },
  { vid: 0x1ca2, pids: [0x2201], name: "GravaStar Mercury V75 Lite", chip: "RISC-V (SparkLink board)", status: "no", note: "Not possible: a RISC-V chip. The Soul firmware is built for ARM chips, so it would need a new port." },
  { vid: 0x1ca2, pids: [0x0401, 0x0402, 0x0406], name: "IROK NA87 Pro / ND63 / MU68 Pro / Mercury68 / Mars68 (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca5, pids: [0x0806], name: "IROK magnetic keyboard (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: Array.from({ length: 0x300f - 0x3001 + 1 }, (_, i) => 0x3001 + i), name: "Everglide SU75 Pro / SU75 Ultra / AE68 Max (SparkLink board)", chip: "not known (SparkLink XS117 or XS125 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x5a01], name: "Weikav EG75 HE (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x5e01], name: "EWEADN magnetic keyboard (SparkLink board)", chip: "not known (SparkLink board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca6, pids: [0x1a08, 0x1a0f, 0x1a10, 0x1a11], name: "IPI Flash75 Pro (\"Gemini\" three-chip board)", chip: "several chips (SparkLink XS125 board)", status: "no", note: "Not possible for now: this board splits the work over several chips, and Soul runs on one chip." },
  { vid: 0x36a7, pids: [0xf887], name: "WLMOUSE Ying75 (SparkLink board)", chip: "not known (SparkLink XS117 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1ca3, pids: [0x0701], name: "Chilkey Slice75 HE (SparkLink board)", chip: "not known (SparkLink XS117 board)", status: "research", note: SPARKLINK_NOTE },
  { vid: 0x1c4f, pids: [0xee88], updater: true, name: "SparkLink keyboard in update mode (AULA WIN HE PRO, IROK, ...)", chip: "not known (SparkLink board)", status: "research", note: "The update mode of SparkLink (XSYD) boards. This program doesn't write in this mode; the maker's own updater finishes the update from here." },
  // MCHOSE (M HUB, round 2 other-brands.md G): three platforms, by MCHOSE's own update files
  { vid: 0x3837, pids: [0x3003, 0x300a, 0x3024, 0x3028, 0x303c], name: "MCHOSE Mix 87 III / Ace 68 III / Ace 68 Air III / Air 2 / V2 III / Turbo 8K", chip: "ARM Cortex-M, model not known", status: "research", note: MCHOSE_ARM_NOTE },
  { vid: 0x41e4, pids: [0x2132, 0x2101], name: "MCHOSE Ace 75 8K / Ace 60", chip: "ARM Cortex-M, model not known", status: "research", note: MCHOSE_ARM_NOTE },
  { vid: 0x41e4, pids: [0x2103, 0x2112, 0x2114, 0x2116, 0x2118, 0x211a, 0x211c, 0x2120, 0x2122, 0x2126], name: "MCHOSE Jet 75 / Zero75X / Ace 68 / Ace 68 Pro / Ace 60 Pro / Ace 60X / Mix 87 (first versions)", chip: "WCH RISC-V", status: "no", note: MCHOSE_RISCV_NOTE },
  { vid: 0x3837, pids: [0x3002], name: "MCHOSE keyboard (WCH RISC-V)", chip: "WCH RISC-V", status: "no", note: MCHOSE_RISCV_NOTE },
  { vid: 0x3837, pids: [0x3007, 0x3026], name: "MCHOSE Ace 68 GT / Ace 68 Turbo 16K", chip: "newer WCH RISC-V chip (two programs)", status: "no", note: MCHOSE_RISCV_NOTE },
  { vid: 0x3837, pids: [0x3040, 0x301d, 0x3020, 0x3008, 0x302d], name: "MCHOSE Ace 60 Pro ISO / Ace 75 16K / GOD 60 / Jet 75 III / GT75", chip: "not known", status: "research", note: "Needs a closer look: MCHOSE makes boards on ARM and on RISC-V chips, and no update file for this one has been checked yet." },
  // DrunkDeer (deerios/DrunkDeerFirmware updaters, read statically)
  { vid: 0x352d, pids: [0x2382, 0x2383, 0x2384, 0x2386, 0x2391], name: "DrunkDeer A75 / A75 Pro / G60 / G65 / G75", chip: "not known (RongYuan RY72xx class, encrypted updates)", status: "no", note: DD_ENC_NOTE },
  { vid: 0x352d, pids: [0x1101], updater: true, name: "DrunkDeer keyboard in update mode", chip: "not known (RongYuan RY72xx class, encrypted updates)", status: "no", note: DD_ENC_NOTE },
  { vid: 0x352d, pids: [0x2387], name: "DrunkDeer A75 Ultra / A75 Master", chip: "NXP LPC55 (LPC55S2x class)", status: "later", note: "Later: needs a new port. An NXP LPC55 chip. DrunkDeer's updater for it ships NXP's standard tool (blhost) and DrunkDeer's own start-up program (DualBankBoot), and its files are plain (not encrypted), so the stock firmware can always go back the same way. How the keyboard gets to the chip's built-in update mode without opening the case is not confirmed yet." },
  { vid: 0x1fc9, pids: [0x0021], updater: true, name: "NXP chip in its built-in update mode (DrunkDeer A75 Ultra and others)", chip: "NXP LPC55", status: "later", note: "The update mode built into NXP LPC55 chips. Soul has no port for this chip yet, so this program doesn't write in this mode." },
  { vid: 0x19f5, pids: [0xfb3e, 0xfb5e, 0xfb5c, 0xfb63, 0xfb50, 0xfb42, 0xfb7b], name: "DrunkDeer keyboard (on NuPhy's USB vendor ID)", chip: "not known", status: "research", note: "A newer DrunkDeer board on the same USB vendor ID as NuPhy; which chip is inside is not known yet." },
  { vid: 0x352d, pids: null, name: "DrunkDeer keyboard (not a model this program knows)", chip: "not known", status: "research", note: "Press Save keyboard info: the file has what is needed to look into it." },
  // MadLions boards on GigaDevice's USB vendor ID (updater exe holds a plain Cortex-M image)
  { vid: 0x28e9, pids: [0x31fd], name: "MADLIONS Titan68 Turbo", chip: "ARM Cortex-M, maker not known (GigaDevice's USB ID, so maybe a GD32)", status: "research", note: "Its updater holds a plain (not encrypted) program, but which chip it is and how the updater talks to it are not known yet. Its updater file can go in Check a firmware file." },
  { vid: 0x28e9, pids: [0x3265], name: "MADLIONS MAD68 V2 Dual", chip: "not known (GigaDevice's USB ID, so maybe a GD32)", status: "research", note: "Which chip is inside and how it updates are not known yet." },
  // MelGeek (round 2, docs/research/any-keyboard-r2/melgeek-hpm.md): the MADE68 Pro .mg holds a
  // plain RISC-V program with HPMicro addresses; 0416 is a reused Nuvoton/Winbond vendor ID.
  { vid: 0x0416, pids: [0x0110], name: "MelGeek MADE68 Pro", chip: "HPMicro RISC-V (HPM5300 family best fit)", status: "later", note: MELGEEK_NOTE },
  ...[[0x0112, "Real67"], [0x0114, "MADE68 Air"]]
    .map(([pid, name]) => ({ vid: 0x0416, pids: [pid], name: `MelGeek ${name}`, chip: "most likely HPMicro RISC-V (like the MADE68 Pro)", status: "later", note: MELGEEK_NOTE + MELGEEK_GUESS })),
  // Big brands (research of 2026-12-16, docs/research/any-keyboard/big-brands.md)
  // SteelSeries: GG ships plain firmware images; update mode = normal PID + 1 (steelseriesgg-rs)
  // [normal PID, update-mode PID or null where the source doesn't give it]
  ...[[0x1628, 0x1629, "Apex Pro TKL (2023)"], [0x1642, 0x1643, "Apex Pro TKL (Gen 3)"], [0x1660, 0x1661, "Apex Pro TKL (Gen 3)"], [0x1662, 0x1663, "Apex Pro TKL (Gen 3)"]]
    .flatMap(([pid, boot, name]) => [false, true].filter((up) => !up || boot).map((up) => ({ vid: 0x1038, pids: [up ? boot : pid], updater: up || undefined, name: `SteelSeries ${name}${up ? " in update mode" : ""}`, chip: "ST STM32 (probably STM32L4 class, not confirmed)", status: "research",
      note: "Needs a closer look: maybe through SteelSeries GG's own updater, with no case opening. One chip reads the keys (no second chip), GG ships its firmware unencrypted, and SteelSeries' update protocol checks files with a simple checksum (CRC32), not a signature (open fwupd tool). But how this keyboard's own update mode takes a file has never been recorded, so whether it takes one SteelSeries didn't make is not known. Soul also needs a port to this chip first." }))),
  ...[[0x1610, null, "Apex Pro"], [0x1640, 0x1641, "Apex Pro (2024)"]]
    .flatMap(([pid, boot, name]) => [false, true].filter((up) => !up || boot).map((up) => ({ vid: 0x1038, pids: [up ? boot : pid], updater: up || undefined, name: `SteelSeries ${name}${up ? " in update mode" : ""}`, chip: "two ST STM32F103 chips", status: "research",
      note: "Two older ST chips. SteelSeries GG ships their firmware unencrypted, so its updater might be a way in, but that is not tried, and Soul would need a port to this chip first." }))),
  ...[[0x161e, null, "Apex Pro Mini"], [0x1648, 0x1649, "Apex Pro Mini (2024)"]]
    .flatMap(([pid, boot, name]) => [false, true].filter((up) => !up || boot).map((up) => ({ vid: 0x1038, pids: [up ? boot : pid], updater: up || undefined, name: `SteelSeries ${name}${up ? " in update mode" : ""}`, chip: "ST STM32L412RB", status: "no",
      note: "Not possible without losing the stock firmware: the chip is read-protected, so the only way in is a debug probe that erases it, and SteelSeries GG can't put the stock firmware back afterwards." }))),
  { vid: 0x1038, pids: [0x1630, 0x1632, 0x1644, 0x1646], name: "SteelSeries Apex Pro TKL Wireless", chip: "radio chip + ST STM32 (not confirmed)", status: "no", note: "A wireless board with a radio chip and a separate key-reading chip. Not known enough, and Soul doesn't run on radio chips." },
  // Razer: NEVER send the bootloader read command 0x10/0x83 (see FORBIDDEN_COMMANDS below)
  ...[[[0x02a6, 0x02cf], "Huntsman V3 Pro"], [[0x02a7], "Huntsman V3 Pro TKL"], [[0x02b0], "Huntsman V3 Pro Mini"]]
    .map(([pids, name]) => ({ vid: 0x1532, pids, name: `Razer ${name}`, chip: "NXP LPC5528 + an encrypted key-reading chip", status: "no", note: RAZER_NOTE })),
  { vid: 0x1532, pids: [0x110e], updater: true, name: "Razer keyboard in update mode", chip: "NXP LPC55", status: "no", note: RAZER_NOTE },
  { vid: 0x1532, pids: [0x0266, 0x0282, 0x02e4, 0x02ea], name: "Razer Huntsman analog / HE Magnetic (V2 Analog, Mini Analog, V3 HE Magnetic)", chip: "not known", status: "no", note: NOT_KNOWN_NOTE("Razer") + " This program never sends Razer keyboards anything." },
  // Corsair (round 2 other-brands.md I): plain update images, signing not known
  { vid: 0x1b1c, pids: [0x1bc0], name: "Corsair K70 MAX", chip: "NXP LPC55 (likely, by its update file)", status: "research", note: "Needs a closer look: most likely an NXP LPC55 chip (its update file is not encrypted). Whether Corsair's updater checks a signature is not known, and Soul has no port for this chip yet. Its own software keeps working as before." },
  { vid: 0x1b1c, pids: [0x2b14], name: "Corsair K70 PRO TKL", chip: "ARM Cortex-M, model not known", status: "research", note: "Needs a closer look: an ARM chip (model not known yet) with plain (not encrypted) update files. How Corsair's updater checks a file is not known. Its own software keeps working as before." },
  { vid: 0x1b1c, pids: [0x2b0e], name: "Corsair VANGUARD PRO 96", chip: "ARM Cortex-M with a lot of RAM, model not known", status: "research", note: "Needs a closer look: an ARM chip (model not known yet) with plain (not encrypted) update files. How Corsair's updater checks a file is not known. Its own software keeps working as before." },
  { vid: 0x046d, pids: [0xc35b, 0xc363], name: "Logitech G PRO X TKL RAPID / G515 RAPID TKL", chip: "Nordic nRF52833 + a Hall chip under each key", status: "no", note: "Locked: Logitech's updater only takes files signed by Logitech, its update files are encrypted, and a Nordic radio chip runs it, which Soul doesn't run on. Its own software keeps working as before." },
  { vid: 0x342d, pids: Array.from({ length: 0xe3f4 - 0xe3d7 + 1 }, (_, i) => 0xe3d7 + i), name: "Glorious GMMK 3 HE / Pro HE", chip: "YiChip YC3121-L (+ Nordic radio)", status: "no", note: YICHIP_NOTE },
  { vid: 0x3794, pids: Array.from({ length: 0xb33b - 0xb300 + 1 }, (_, i) => 0xb300 + i), name: "Glorious GMMK 3 HE / Pro HE", chip: "YiChip YC3121-L (+ Nordic radio)", status: "no", note: YICHIP_NOTE },
  { vid: 0x0b05, pids: [0x1b7e], name: "ASUS ROG Falchion Ace HFX", chip: "not known", status: "no", note: NOT_KNOWN_NOTE("ASUS") },
  { vid: 0x0b05, pids: [0x1c10, 0x1c12], name: "ASUS ROG Azoth 96 HE", chip: "Nordic nRF54H20", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c11], updater: true, name: "ASUS ROG Azoth 96 HE in update mode", chip: "Nordic nRF54H20", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c2f, 0x1c31], name: "ASUS ROG Falcata", chip: "Nordic nRF54H class (likely)", status: "no", note: NORDIC_NOTE },
  { vid: 0x0b05, pids: [0x1c30], updater: true, name: "ASUS ROG Falcata in update mode", chip: "Nordic nRF54H class (likely)", status: "no", note: NORDIC_NOTE },
  { vid: 0x03f0, pids: [0x0cc2], name: "HyperX Origins 2 65", chip: "not known", status: "no", note: NOT_KNOWN_NOTE("HyperX") },
  // Others
  { vid: 0x1a81, pids: [0x207e, 0x2083, 0x2075, 0x2082], name: "ATK68 / ATK68 L / ATK75 (first version)", chip: "two chips (ATK GTECH controller)", status: "no", note: ATK_OTHER_NOTE },
  // NuPhy (USB vendor ID 19F5). The same vendor ID is on some DrunkDeer and
  // FuryCube boards, so only these products count as NuPhy's, and only the
  // Air75 HE (6120 / update mode 6F10) is acted on (app/nuphy.mjs, app/nuphyui.mjs).
  // Research of 2026-12-16 (open-air75he, LOVECHEN/nuphy-firmware stock files).
  { vid: 0x19f5, pids: [0x6120], name: "NuPhy Air75 HE", chip: "Artery AT32F405", status: "casefree", nuphy: true, beta: true, note: NUPHY_NOTE },
  { vid: 0x19f5, pids: [0x6f10], updater: true, name: "NuPhy Air75 HE in NuPhy's update mode", chip: "Artery AT32F405", status: "casefree", nuphy: true, beta: true, note: "NuPhy's own update mode (its bootloader), waiting for a firmware. NuPhy's updater (nuphy.io) or the NuPhy Air75 HE box below puts the stock firmware on from here. " + NUPHY_NOTE },
  { vid: 0x19f5, pids: [0xfee0], name: "NuPhy Air60 HE", chip: "Artery AT32F405 (from its stock firmware file)", status: "later", note: "Same platform as the Air75 HE by its stock firmware file (same NuPhy update mode and flash layout), but how its keys are wired is not known yet, so there is no Soul build for it. One look at its board, or a careful read of its stock file, would give the wiring." },
  { vid: 0x19f5, pids: [0x6112, 0x6113], name: "NuPhy Halo65 HE", chip: "WCH CH32V30x class (RISC-V)", status: "no", note: NUPHY_RISCV_NOTE },
  { vid: 0x19f5, pids: [0xfe70, 0xfe71], name: "NuPhy Field75 HE", chip: "WCH CH32V30x class (RISC-V)", status: "no", note: NUPHY_RISCV_NOTE },
  // The same ODM's WCH RISC-V boards on 19F5 (round 2 other-brands.md H)
  { vid: 0x19f5, pids: [0xfb28], name: "FuryCube M30HE", chip: "WCH RISC-V (CH32V30x class)", status: "no", note: NUPHY_RISCV_NOTE },
  { vid: 0x19f5, pids: [0xff8b], updater: true, name: "FuryCube M30HE in update mode", chip: "WCH RISC-V (CH32V30x class)", status: "no", note: NUPHY_RISCV_NOTE },
  { vid: 0x19f5, pids: [0x6135, 0x6139, 0x6131], name: "NuPhy BH65 / WH80 / WINMIX (magnetic)", chip: "not known (ARM or RISC-V)", status: "research", note: "NuPhy makes its Hall effect boards on two platforms (ARM like the Air75 HE, RISC-V like the Halo65 HE). Which one this is has not been checked; its stock firmware file would tell." },
];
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
  later: "Not yet: possible later (Soul has to be ported to this board first)",
  research: "Not yet: needs a closer look (how it updates or how it is wired isn't known yet)",
  recovery: "Supported through the chip's recovery mode (Soul AT32): open the case once, the key finder learns the wiring",
  casefree: "Supported with no case opening (Soul AT32 through the maker's own updater): the key finder learns the wiring",
  romdfu: "Beta, no case opening: Soul goes on through the chip's own update mode (Keychron / Lemokey box below), after the whole chip is saved",
  beta: "No case opening (beta): Soul goes on through the maker's own bootloader; not yet run on a real keyboard",
  no: "Not supported",
};

// Soul AT32: one build for every Artery AT32F405 board, installed through
// the chip's ROM recovery mode; the key finder writes its wiring block
export const FIRMWARE_AT32 = { version: "1.14.0", file: "firmware/soul-at32/Soul-AT32-v1.14.0.bin", kb: 128 };
// Soul AT32 behind the makers' own updaters (app/casefree.mjs), by vendor
export const FIRMWARE_CASEFREE = {
  1: { version: "1.14.0", file: "firmware/soul-at32/Soul-AT32-ML2-v1.14.0.bin", maker: "MadLions" },
  2: { version: "1.14.0", file: "firmware/soul-at32/Soul-AT32-RY-v1.14.0.bin", maker: "RongYuan" },
};
// MadLions: the start-up test build of Soul-AT32-ML2 (fw/keyboards/
// soul-at32-ml2-test): the same Soul, but each way back to the updater it
// takes by itself first keeps it off USB for a time that says why
// (ml2StartVerdict), and its first stack word and Reset_Handler are where the
// stock firmware has them.
export const FIRMWARE_ML2_TEST = { version: "1.14.0", file: "firmware/soul-at32/Soul-AT32-ML2-test-v1.14.0.bin", maker: "MadLions" };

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
