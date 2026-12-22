// Round 5 (2026-12-22): the big-brand Hall effect / magnetic / TMR keyboards
// (SteelSeries, Corsair, Logitech, Razer, ASUS ROG, HyperX, Cooler Master,
// Endgame Gear, Glorious, Cherry, Turtle Beach / Roccat, Lemokey, Ducky,
// Varmilo, Leopold, Akko / MonsGeek boards that are not RongYuan).
// Research: docs/MAINSTREAM.md and research/any-keyboard-r5/mainstream.md.
//
// Result of this round: none of these boards has a chip Soul builds for AND a
// way in that can be undone, so no row here is an install. The rows below
// replace the older SteelSeries / Corsair / Logitech rows in devices.mjs with
// the right chips, the missing update-mode IDs and an honest "what is owed".
//
// Sources (public only, nothing run on a keyboard):
// - SteelSeries IDs and GG images: Ven0m0/steelseriesgg-rs
//   docs/development/gg-keyboard-apis.md (normal PID / update PID table) and
//   firmware-notes.md (TKL 2023 image: base 0x08009000, stack top 0x2000A000,
//   2 KB flash pages, same image family as the Apex Pro Mini); OpenRGB
//   SteelSeriesDevices.h (1640 = Apex Pro Gen 3, 1642 = Apex Pro TKL Gen 3);
//   HallJoy STEELSERIES_FAMILY_REVIEW (1640 runs the Gen 1 4.16.8 firmware).
// - Apex Pro Mini: Zephyr board doc (STM32L412RB, 40 KB RAM, 128 KB flash,
//   factory read protection + PCROP + WRP, SWD header only).
// - Apex Pro (Gen 1): TechPowerUp teardown (STM32F103VC + STM32F103RC).
// - Apex Pro Mini Wireless: Ripthulhu/steelseries-apex-pro-mini-wl-zmk
//   (nRF52833 + STM32G0 scanner, both locked, SWD only).
// - Corsair: HallJoy IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX (K70 MAX image
//   base 0x10000, SP 0x20030000, USB stack in on-chip ROM through 0x13001100),
//   CORSAIR_K70_PRO_TKL (key samples arrive through a receive parser),
//   CORSAIR_VANGUARD_PRO96 (1,905,760-byte image at 0x08020000, sensor RAM
//   at 0x20051EA0).
// - Logitech: HallJoy LOGITECH_RAPID (PRO X2 RAPID 046D:C364; update mode
//   046D:ABDB; DFU body ~8 bits/byte entropy); fwupd logitech-hidpp (signed DFU).

const SS_GEN3_CHIP = "most likely ST STM32L412 (like the Apex Pro Mini), not confirmed";
const SS_GEN3_NOTE = "No way in yet. By its firmware file inside SteelSeries GG this is most likely an ST STM32L412, the chip of the Apex Pro Mini (128 KB of program space, 40 KB of memory). One chip reads the keys. Soul has no port for this chip family yet. The chip's own recovery mode is no good: SteelSeries locks the Mini's chip (read protection), so getting in that way erases everything, SteelSeries' update mode included, and GG can't put that back. The only way in that could be undone is SteelSeries GG's own updater (it checks files with a CRC32 checksum, not a signature), but how the keyboard's update mode takes a file has never been recorded. Owed: one USB recording of a GG firmware update on this keyboard, and an STM32L4 port.";
const SS_GEN1_CHIP = "two ST STM32F103 chips (VC + RC)";
const SS_GEN1_NOTE = "No way in yet. Two older ST STM32F103 chips (TechPowerUp's teardown of the first Apex Pro; the Gen 3 full-size board runs the same firmware family). Soul has no port for this chip, and the chip's own recovery mode talks over a serial port, not USB, so it would mean opening the case and wiring a serial adapter. SteelSeries GG ships the firmware unencrypted (one 1 MB file with both chips' programs), so SteelSeries' own update mode might take Soul, but its file format has never been recorded. Owed: a USB recording of a GG update and an STM32F1 port.";
const SS_MINI_NOTE = "Not possible without losing the stock firmware: the chip (ST STM32L412RB) is read-protected, so the only way in is a debug probe that erases it, and SteelSeries GG can't put the stock firmware back afterwards.";
const SS_MINI_WL_NOTE = "Not possible without losing the stock firmware: a Nordic nRF52833 radio chip runs it and a second ST chip (STM32G0) reads the keys, and SteelSeries locks both. An open firmware (ZMK) has run on it, but only through a debug probe on the radio chip, with no way back to stock. Soul doesn't run on Nordic chips.";
const SS_TKL_WL_NOTE = "A wireless board: SteelSeries GG ships a Nordic radio image and a separate ST image for it, so a radio chip runs it. Not known enough, and Soul doesn't run on Nordic radio chips.";

// [normal PID, update-mode PID, name, chip, note, status] (steelseriesgg-rs PID table)
const SS = [
  [0x1628, 0x1629, "Apex Pro TKL (2023)", SS_GEN3_CHIP, SS_GEN3_NOTE, "research"],
  [0x1642, 0x1643, "Apex Pro TKL Gen 3", SS_GEN3_CHIP, SS_GEN3_NOTE, "research"],
  [0x1660, 0x1661, "Apex Pro TKL Gen 3 Cyber edition", SS_GEN3_CHIP, SS_GEN3_NOTE, "research"],
  [0x1662, 0x1663, "Apex Pro TKL Gen 3 Steel edition", SS_GEN3_CHIP, SS_GEN3_NOTE, "research"],
  [0x1610, 0x1611, "Apex Pro", SS_GEN1_CHIP, SS_GEN1_NOTE, "research"],
  [0x1614, 0x1615, "Apex Pro TKL (first version)", SS_GEN1_CHIP, SS_GEN1_NOTE, "research"],
  [0x1640, 0x1641, "Apex Pro Gen 3 (full size)", SS_GEN1_CHIP, SS_GEN1_NOTE, "research"],
  [0x161e, 0x161f, "Apex Pro Mini", "ST STM32L412RB", SS_MINI_NOTE, "no"],
  [0x1648, 0x1649, "Apex Pro Mini Gen 3", "ST STM32L412RB (like the first Mini)", SS_MINI_NOTE, "no"],
];
export const SS_ROWS = [
  ...SS.flatMap(([pid, boot, name, chip, note, status]) => [false, true].map((up) => ({
    vid: 0x1038, pids: [up ? boot : pid], updater: up || undefined, name: `SteelSeries ${name}${up ? " in update mode" : ""}`, chip, status, note }))),
  { vid: 0x1038, pids: [0x1624, 0x1626], name: "SteelSeries Apex Pro Mini Wireless", chip: "Nordic nRF52833 + ST STM32G0 key reader", status: "no", note: SS_MINI_WL_NOTE },
  { vid: 0x1038, pids: [0x1625, 0x1627], updater: true, name: "SteelSeries Apex Pro Mini Wireless in update mode", chip: "Nordic nRF52833 + ST STM32G0 key reader", status: "no", note: SS_MINI_WL_NOTE },
  { vid: 0x1038, pids: [0x1630, 0x1632, 0x1644, 0x1646], name: "SteelSeries Apex Pro TKL Wireless (2023 / Gen 3)", chip: "Nordic radio chip + ST STM32", status: "no", note: SS_TKL_WL_NOTE },
  { vid: 0x1038, pids: [0x1631, 0x1633, 0x1645, 0x1647], updater: true, name: "SteelSeries Apex Pro TKL Wireless in update mode", chip: "Nordic radio chip + ST STM32", status: "no", note: SS_TKL_WL_NOTE },
];

const CS_KEEP = " Its own software keeps working as before.";
export const CORSAIR_ROWS = [
  { vid: 0x1b1c, pids: [0x1bc0], name: "Corsair K70 MAX", chip: "NXP LPC55 class (likely, by its update file)", status: "research",
    note: "No way in yet. Most likely an NXP LPC55 chip: its update file (not encrypted) calls a USB stack built into the chip and sits above a 64 KB Corsair loader. Soul has no port for this chip. NXP's own recovery mode can be locked by the maker, and whether Corsair's updater checks a signature is not known. Owed: a photo of the chip, one USB recording of a Corsair update, and an LPC55 port." + CS_KEEP },
  { vid: 0x1b1c, pids: [0x2b14], name: "Corsair K70 PRO TKL", chip: "ARM Cortex-M (model not known), most likely with a second key-reading chip", status: "research",
    note: "No way in yet. The main chip's update files are plain (not encrypted), but its firmware receives the key readings from another part over a link, so most likely a second chip reads the keys, as on Razer's boards. The chip model, that second chip and Corsair's update check are all not known." + CS_KEEP },
  { vid: 0x1b1c, pids: [0x2b0e], name: "Corsair VANGUARD PRO 96", chip: "ARM Cortex-M with 2 MB of program space and 330 KB of RAM or more (model not known)", status: "research",
    note: "No way in yet. Its 1.9 MB update file is plain (not encrypted) and starts after a 128 KB Corsair loader, so the chip has at least 2 MB of program space and 330 KB of memory: an ST STM32H5 / U5 / F7, GigaDevice GD32F470 or Artery AT32F437 class chip. If it is a GigaDevice or Artery chip, Soul's chip layers are close. One look at the file's chip registers would tell; Corsair's download server could not be reached for this check. Corsair's update check is not known." + CS_KEEP },
];

const LOGI_NOTE = "Locked: Logitech's updater only takes files signed by Logitech, its update files are encrypted, and a Nordic radio chip runs it, which Soul doesn't run on." + CS_KEEP;
export const LOGITECH_ROWS = [
  { vid: 0x046d, pids: [0xc35b, 0xc363, 0xc364], name: "Logitech G PRO X TKL RAPID / G515 RAPID TKL / PRO X2 RAPID", chip: "Nordic nRF52833 + a Hall chip under each key", status: "no", note: LOGI_NOTE },
  { vid: 0x046d, pids: [0xabdb], updater: true, name: "Logitech G PRO X TKL RAPID in update mode", chip: "Nordic nRF52833", status: "no", note: LOGI_NOTE },
];

// Boards checked this round that have no USB ID in any public source (or are
// not Hall), so they get no catalogue row: verdict and what is owed.
// verdict: "no" (no way in yet), "covered" (an existing route already covers it),
// "not-hall" (inductive / optical / mechanical: Soul's sensing doesn't apply).
export const MAINSTREAM_NOTES = [
  { brand: "Corsair", model: "MAKR 75 / MAKR PRO 75 (magnetic)", chip: "not known", verdict: "no", owed: "one stock update file (Corsair Web Hub) or a chip photo" },
  { brand: "Corsair", model: "K65 PLUS", chip: "Nordic nRF52810 radio + main chip not identified", verdict: "not-hall", owed: "mechanical switches" },
  { brand: "ASUS ROG", model: "Falchion Ace 75 HE", chip: "not known", verdict: "no", owed: "USB ID, a Gear Link update file or a chip photo" },
  { brand: "ASUS ROG", model: "Falchion RX Low Profile", chip: "-", verdict: "not-hall", owed: "optical RX switches" },
  { brand: "ASUS ROG", model: "Azoth Extreme", chip: "-", verdict: "not-hall", owed: "mechanical switches" },
  { brand: "ASUS ROG", model: "Strix Scope II 96 HE", chip: "-", verdict: "no", owed: "no such Hall product found" },
  { brand: "HyperX", model: "Origins 2 Pro 65 (magnetic)", chip: "not known", verdict: "no", owed: "USB ID and a chip photo or NGENUITY update file" },
  { brand: "HyperX", model: "Alloy Rapid HE / Alloy Rise", chip: "-", verdict: "not-hall", owed: "no Alloy Hall board found; Alloy Rise is mechanical" },
  { brand: "Cooler Master", model: "MK770 / CK721 (and MK850 Aimpad)", chip: "-", verdict: "not-hall", owed: "mechanical; the MK850 has 8 Aimpad analog keys, not Hall" },
  { brand: "Endgame Gear", model: "KB65HE / KB65HE 8K", chip: "not known", verdict: "no", owed: "its firmware is posted on GitHub (EndgameGear/KB65HE releases): one look at that file names the chip; USB ID" },
  { brand: "Turtle Beach", model: "Vulcan II TKL Pro", chip: "ARM Cortex-M3 (spec sheet), model not known", verdict: "no", owed: "USB ID and a Swarm II update file or chip photo" },
  { brand: "Roccat", model: "Vulcan II / Isku+ Force FX", chip: "-", verdict: "not-hall", owed: "no Roccat Hall board; Isku+ Force FX has 6 pressure keys" },
  { brand: "Lemokey", model: "L1 / P1 / P2 / P3 HE", chip: "ST STM32F401", verdict: "covered", owed: "Keychron / Lemokey box (romdfu), already in the catalogue" },
  { brand: "Lemokey", model: "L0 HE, L5 HE 8K", chip: "not in Keychron's public source (8K: probably Artery AT32F405 like Keychron's 8K boards [guess])", verdict: "no", owed: "USB ID and Keychron's source or a stock file" },
  { brand: "Ducky", model: "One X / One X Mini", chip: "-", verdict: "not-hall", owed: "Cherry inductive switches" },
  { brand: "Ducky", model: "OK HE 65 / 75 / 98 (wired, 8 kHz, Ducky Hub web driver)", chip: "not known", verdict: "no", owed: "USB ID and a chip photo or stock file" },
  { brand: "Varmilo", model: "Muse65 HE, Muse75 HE, Minilo75 HE, Victory65 / 75", chip: "not identified (TechPowerUp could not read it)", verdict: "no", owed: "USB ID and a stock file" },
  { brand: "Leopold", model: "-", chip: "-", verdict: "no", owed: "no Leopold Hall board found" },
  { brand: "Cherry Xtrfy", model: "MX 8.2 Pro TMR, K5 Pro TMR", chip: "Artery AT32F405 (RongYuan RY5088 board, TMR sensors)", verdict: "covered", owed: "Soul AT32 recovery route (046A rows); TMR range untested" },
  { brand: "Glorious", model: "GMMK 3 HE / Pro HE", chip: "YiChip YC3121-L + Nordic nRF52820", verdict: "no", owed: "YiChip has no public USB documents" },
  { brand: "Razer", model: "Huntsman V3 Pro / TKL / Mini / 8KHz, V3 HE Magnetic", chip: "NXP LPC55 + encrypted analog chip (V3 Pro); V3 HE not known", verdict: "no", owed: "nothing is ever sent to a Razer board" },
  { brand: "Akko", model: "TAC75 HE (BY revision)", chip: "Geehy APM32F405 class (Bytech board)", verdict: "no", owed: "a Bytech update capture (row 38EE:0016 added, research)" },
];
