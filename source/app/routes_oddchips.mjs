// Catalogue rows from the "odd chips" round (2026-12-19): keyboards Soul HE
// cannot take yet, with the reason and what is still owed. Same row shape as
// the other route files: {brand, model, vid, pid, chip, evidence, route,
// caseFree, owed}. caseFree is true only when Soul HE can do it today; none of
// these can. vid / pid are the keyboard's normal USB IDs (null = not known).
// Full write-up: docs/ODD-CHIPS.md.

const RY = 0x3151;
const SF = "dniminenn/sharkfin devices.json + docs/PROTOCOL.md";
const RYBOOT = "RongYuan vendor boot (7F 55 AA 55 AA, then BA C0 / BA C2); no read-back, so the stock file must be in hand first";
const YC_OWED = "a YC3121 / YC3123 chip port: needs public USB register documentation (only a confidential datasheet exists) or a clean-room study of the stock USB driver";
const CH_OWED = "a Soul port to WCH CH58x (RISC-V); the board's stock file from RongYuan's server before anything is erased";

export const ROUTES_ODDCHIPS = [
  // YiChip YC3121 / YC3123 (RongYuan yc3121 / yc500 / yc3123 platforms)
  { brand: "Attack Shark", model: "K86 HE (dev 1168)", vid: RY, pid: 0x4015, chip: "YiChip YC3121 (Cortex-M0)", evidence: `${SF}; boot 3151:4016 seen on hardware`, route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Attack Shark", model: "K86 HE (dev 2730)", vid: RY, pid: 0x5002, chip: "YiChip YC3123", evidence: SF, route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Attack Shark", model: "K85 (dev 1466)", vid: RY, pid: 0x502d, chip: "YiChip YC3121", evidence: "RongYuan catalogue platform yc3121", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Attack Shark", model: "X65 HE, first version (dev 1025)", vid: RY, pid: 0x4010, chip: "YiChip YC3121 (yc500 firmware)", evidence: "RongYuan catalogue", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Attack Shark", model: "X85 Pro / X85 Max", vid: RY, pid: 0x4015, chip: "YiChip YC3121 / YC3123", evidence: "RongYuan catalogue", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "MonsGeek / Akko", model: "MG75S HE, M1W HE, MOD007B V3 HE", vid: RY, pid: null, chip: "YiChip YC3121", evidence: "RongYuan catalogue platform yc3121 (round 1)", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Yunzii", model: "RT68 / RT75 / RT80", vid: RY, pid: 0x4015, chip: "YiChip YC3121", evidence: "Womier catalogue; HallJoy", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "FL Esports", model: "GP87HE, FL750, GP75HE UK", vid: RY, pid: 0x502c, chip: "YiChip YC3121", evidence: "ry5088-flasher device table", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "Hator", model: "HTK4100UA (dev 2936)", vid: RY, pid: null, chip: "YiChip YC3123", evidence: SF, route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "FEKER", model: "K75 (dev 1195)", vid: RY, pid: null, chip: "YiChip YC3121", evidence: "official K75 upgrade bundle (public stock file, host blocked here)", route: RYBOOT, caseFree: false, owed: YC_OWED },
  { brand: "GamaKay", model: "TK75HE (first 2024 units)", vid: null, pid: null, chip: "YiChip YC3x", evidence: "TechPowerUp teardown", route: "unknown", caseFree: false, owed: YC_OWED },
  { brand: "Glorious", model: "GMMK 3 HE / Pro HE / Pro HE Wireless", vid: 0x342d, pid: 0xe3d7, chip: "YiChip YC3121-L + Nordic nRF52820", evidence: "TechPowerUp teardown", route: "Glorious Core updater (own protocol, not captured)", caseFree: false, owed: `${YC_OWED}; one capture of a Glorious Core update` },

  // RongYuan "RY6602" = WCH CH584M, "ry6609" = CH585 [guess]
  { brand: "Attack Shark", model: "K86 HE (dev 4094)", vid: RY, pid: 0x5056, chip: "WCH CH584M (\"RY6602\")", evidence: `${SF}; Prog-Vinsu/k86-screen-config`, route: `${RYBOOT}; boot 3151:5057 starts any app with the right chip tag (no signature)`, caseFree: false, owed: CH_OWED },
  { brand: "Attack Shark", model: "X85 (dev 4039), M86 (dev 4012)", vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: SF, route: RYBOOT, caseFree: false, owed: CH_OWED },
  { brand: "Attack Shark x AJAZZ", model: "AK029 (ry6602_ysx_ak029_v2)", vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: SF, route: RYBOOT, caseFree: false, owed: CH_OWED },
  { brand: "Epomaker", model: "TH80 V2 (dev 3573, mechanical; the proof board)", vid: RY, pid: 0x5056, chip: "WCH CH584M (\"RY6602\")", evidence: "tapir/epomaker-th80-v2-patches: patched firmware runs through the vendor boot", route: RYBOOT, caseFree: false, owed: "not a Hall-effect board" },
  { brand: "Attack Shark", model: "R86 Ultra, R96 Pro / Ultra, X87 Ultra (ry6609 revisions)", vid: RY, pid: null, chip: "RongYuan ry6609: WCH CH585 [guess]", evidence: SF, route: "RongYuan vendor boot [guess]", caseFree: false, owed: `${CH_OWED}; confirm the chip (a board photo or one stock file)` },

  // SteelSeries (VID 1038; bootloader PID = app PID + 1)
  { brand: "SteelSeries", model: "Apex Pro TKL 2023", vid: 0x1038, pid: 0x1628, chip: "STM32L4-class [guess] (128 KB flash, 40 KB RAM)", evidence: "steelseriesgg-rs firmware-notes (GG image 1.19.7, base 0x08009000)", route: "GG update through boot PID 0x1629 (SSFWFIZZ); bootloader never published", caseFree: false, owed: "one USB capture of a GG update; a board photo naming the chip; an STM32L4 port" },
  { brand: "SteelSeries", model: "Apex Pro TKL 2024 / Gen 3", vid: 0x1038, pid: 0x1642, chip: "as TKL 2023 [guess]", evidence: "steelseriesgg-rs", route: "GG, boot 0x1643", caseFree: false, owed: "as TKL 2023" },
  { brand: "SteelSeries", model: "Apex Pro TKL 2024 Cyber / Steel", vid: 0x1038, pid: 0x1660, chip: "as TKL 2023 [guess]", evidence: "steelseriesgg-rs", route: "GG, boot 0x1661 / 0x1663", caseFree: false, owed: "as TKL 2023" },
  { brand: "SteelSeries", model: "Apex Pro Mini / Mini 2024", vid: 0x1038, pid: 0x161e, chip: "STM32L412RB (read-out protected)", evidence: "Zephyr board page", route: "open case (SWD under the space bar), one-way: stock cannot be read back", caseFree: false, owed: "an STM32L4 port; owners must accept losing stock" },
  { brand: "SteelSeries", model: "Apex Pro (Gen 1) / Apex Pro 2024", vid: 0x1038, pid: 0x1610, chip: "2x STM32F103", evidence: "TechPowerUp; GG 1 MB container", route: "GG (two chips: keyboard + lighting)", caseFree: false, owed: "an STM32F1 port and a two-chip design; capture of a GG update" },

  // UF2 boards
  { brand: "Pulsar", model: "PCMK 2 HE TKL", vid: null, pid: null, chip: "not public", evidence: "Pulsar support article (PULSARUF2 drive)", route: "UF2 drag-and-drop from the Bibimbap web driver", caseFree: false, owed: "the stock .uf2 (Pulsar's site is blocked here) to read the family ID and addresses; then a Soul port for that chip and tools/uf2pack.py --like" },
  { brand: "Lamzu", model: "Atlantis keyboards", vid: null, pid: null, chip: "not public", evidence: "none found for a UF2 update", route: "unknown", caseFree: false, owed: "how the update works" },
  { brand: "ATK", model: "HE keyboards", vid: 0x373b, pid: null, chip: "see MadLions / ATK rows", evidence: "ATK guide: update.bat, MCU1 / MCU2 folders (not UF2)", route: "not UF2", caseFree: false, owed: "none for UF2" },

  // Quick refresh only
  { brand: "Sinowealth / BYK", model: "8051 keyboards (BY Tech Redragon and others)", vid: 0x258a, pid: null, chip: "Sinowealth SH68F90 / BYK916 (8051)", evidence: "sinowealth-kb-tool; round 1", route: "HID ISP (readable), but no Hall-effect board on these chips", caseFree: false, owed: "nothing: an 8-bit chip cannot run Soul" },
  { brand: "DrunkDeer", model: "A75 / A75 Pro / G60 / G65 / G75", vid: 0x352d, pid: 0x2383, chip: "not known (RongYuan \"RY7203\" project)", evidence: "DrunkDeer updater: encrypted .enc", route: "encrypted RongYuan update", caseFree: false, owed: "the chip, and a way past the encryption" },
  { brand: "DrunkDeer", model: "A75 Ultra / A75 Master", vid: 0x352d, pid: 0x2387, chip: "NXP LPC55xx", evidence: "DrunkdeerUpdater (MCUXpresso strings, blhost)", route: "NXP ROM ISP (1FC9:0021) through the maker's updater", caseFree: false, owed: "an LPC55 port; the Hall front end (external ADC [guess])" },
  { brand: "Razer", model: "Huntsman V3 Pro / TKL / Mini", vid: 0x1532, pid: 0x02b0, chip: "NXP LPC55xx + encrypted analog chip", evidence: "Almo7aya/qmk-razer", route: "none: a read command bricked a Huntsman; Soul HE never sends 0x10 / 0x83", caseFree: false, owed: "nothing planned" },
  { brand: "Corsair", model: "K70 MAX / K65 Plus", vid: 0x1b1c, pid: 0x1bc0, chip: "not public (hidden on purpose)", evidence: "Tom's Hardware, TechPowerUp", route: "iCUE; format not public", caseFree: false, owed: "nothing planned" },
  { brand: "Logitech", model: "G PRO X TKL RAPID / G515 RAPID", vid: 0x046d, pid: 0xc35b, chip: "not public", evidence: "HID++ DfuControlSigned; fwupd", route: "signed updates", caseFree: false, owed: "nothing planned" },
  { brand: "ASUS", model: "ROG Hall-effect boards (nRF54H20 reported)", vid: 0x0b05, pid: null, chip: "not confirmed here", evidence: "no public teardown found this round", route: "Armoury Crate; not studied (on nRF54H20 a separate secure core controls start-up [guess])", caseFree: false, owed: "nothing planned" },
];
