// Which chip is inside, and which Soul route fits, for the big "not known yet"
// groups of round 2 (SparkLink / XSYD, MCHOSE, W669, Royal Kludge HE and the
// brands with no chip on record). Round 3 research "armids", 2026-12-19:
// docs/research/any-keyboard-r3/armids.md has the full table and every source.
//
// Read only. devices.mjs already lists these USB IDs; this table is the
// research record of chip and route. A row with `supersedes` says what an
// older devices.mjs row used to say about that USB ID, and why.
//
// Fields of a row:
//   brand, model       as sold
//   vid, pid           normal USB ID (pid: a number, a list, or null when not public)
//   productString      only when several models share one VID:PID (W669 boards)
//   bootVidPid         "VVVV:PPPP" of the maker's update mode, when known
//   chip               the chip, in plain words
//   chipSure           "confirmed" (a stock or open image, or a board photo, read
//                      by us or a named public project), "likely" (same platform
//                      as a confirmed board, strong second facts), "guess", "unknown"
//   evidence           where that comes from (short; the write-up has the links)
//   route              an id from ROUTES below
//   caseFree           true when the maker's own update mode (reached with the
//                      case shut) takes an unsigned image AND the stock firmware
//                      can be put back the same way (a public stock file, or the
//                      user's own copy taken before anything is erased).
//                      Says nothing about whether Soul HE already does it: see owed.
//   wayBack            how stock goes back on that route
//   owed               what is still missing before Soul HE can offer it
//   nextPort           (only with route "none") the port that would open it
//   supersedes         (only when the VID:PID is already in devices.mjs with a
//                      status this route doesn't match) what changes and why

// Routes. "existing" ones shipped in Soul HE 2.15.11 (or are its research build);
// the others are the new ports being built in round 3.
export const ROUTES = {
  "at32-romdfu": { existing: true, statuses: ["recovery", "casefree"], text: "Soul AT32 + key finder through the Artery chip's own ROM recovery mode (2E3C:DF11, BOOT pad held at plug-in: open the case once)" },
  "at32-casefree": { existing: true, statuses: ["casefree"], text: "Soul AT32 through the maker's own updater (MadLions Artery updater, RongYuan server images, NuPhy), case shut" },
  "stm32f401-romdfu": { existing: true, statuses: ["romdfu"], text: "Keychron / Lemokey HE: STM32F401 ROM update mode (0483:DF11), case shut" },
  "madlions-v1": { existing: true, statuses: ["ready", "family"], text: "Soul V1 (APM32F405) through the MadLions bootloader" },
  "wooting": { existing: true, statuses: ["beta", "later"], text: "Wooting factory bootloader (80HE beta)" },
  "bytech": { existing: true, statuses: ["research"], text: "Bytech / Geehy APM32F4 research build (soul-bytech), needs one update capture" },
  "ch32v": { existing: false, statuses: ["later", "research", "no"], text: "new WCH CH32V30x port (round 3)" },
  "hpm": { existing: true, statuses: ["opencase", "later", "research", "no"], text: "Soul HPM through the HPMicro chip's own ROM recovery mode (34B7:0005, BOOT pins set: open the case once; round 5 beta, app/opencaseui.mjs)" },
  "sparklink-xs117": { existing: true, statuses: ["beta", "research", "later"], text: "Soul HPM (soul-hpm-sparklink) through SparkLink's own XS117 loader, case shut (round 4 beta: app/sparklink.mjs)" },
  "m480": { existing: true, statuses: ["opencase", "later", "research", "no"], text: "Soul M480 through a debug probe on the ICE pads or Nuvoton's ISP loader (open the case once; round 5 beta, app/opencaseui.mjs)" },
  "sonix": { existing: true, statuses: ["beta", "later", "research", "no"], text: "Sonix SN34F280 overlay through the chip's own update channel (interface 3, or loader 0C45:7210), case shut (beta: app/sonix.mjs)" },
  "w669-casefree": { existing: true, statuses: ["casefree"], text: "Soul AT32 through Witmod's own update mode (2E3C:2F00), case shut; stock file kept first (app/w669.mjs)" },
  "gd32f303": { existing: true, statuses: ["beta", "later", "research", "no"], text: "Wooting 60HE+: Soul through Wooting's factory bootloader, case shut (beta: app/wooting.mjs)" },
  "none": { existing: false, statuses: ["no", "research"], text: "no Soul route yet" },
  "nations-casefree": { existing: true, statuses: ["beta", "research"], text: "Soul N32H HE through the maker's own bootloader, case shut (round 4: Luminkey Magger60 HE beta; MCHOSE N32H research), app/nations.mjs" },
};

// Short-hands for the shared facts
const W669_EVID = "Witmod W669 board on Artery's USB vendor ID. WIN 68 HE (SI2828HEARGB): register map (CRM 0x40023800, DWC2 USB 0x40040000, chip ID read at 0x1FFFF7E0) "
  + "and an open firmware (levifrsn63/win68he-re \"Mirage 68\") that runs on the board, linked at 0x08004000 behind a 16 KB HID bootloader; our fingerprint of that build: Artery AT32 F4 class, high confidence. "
  + "Five boards share 2E3C:C365 and the W669 firmware string; Aether-HE (GPL-3) lists WIN 60 HE, WIN 68 HE and KP-TE153 on it.";
const W669_OWED = "The case-shut install is built (app/w669.mjs, beta): stock file kept first, then Soul AT32 or the kept stock through Witmod 2E3C:2F00. "
  + "Owed: one run on a real keyboard other than the confirmed WIN 68 HE, and the Redragon model codes (K686 / K552 / K617) once a stock file names them.";
const W669_WAY_AULA = "AULA's own updater .exe holds bootloader + app unencrypted (WIN 68 HE 3.14.30 at file offsets 0x2CFE08 / 0x2D3E08); Soul HE takes the user's copy and checks it before erasing";
const W669_WAY_USER = "no public stock file found: the user must give Soul HE the maker's updater first (the W669 bootloader can't read back), or use the ROM recovery route, which saves the whole chip";
const XS117_EVID = "SparkLink XS117 = HPMicro HPM5300 family: the AE64 Pro stock files (SparkLink app file, CRC-32 checks) fingerprint as RISC-V with 6/6 HPM addresses and CherryUSB; "
  + "the bootloader read-back (tuk3kCS/everglide-ae64-pro-webdriver) has the HPM NOR config tag 0xFCF90002 at 0x80000400 and an HPM boot header at 0x80001000.";
const XS117_OWED = "the HPM port linked at 0x80021000 inside a SparkLink app file (magic 0xBEAF5AA5, board ID, CRC-32), payload at most 252 KiB, bootloader (0x80000000-0x8001FFFF) and settings (0x800A0000+) left alone; "
  + "a SparkLink update writer in Soul HE (HID cmd 08 01 enter, 08 02 chunks of 56, 08 03 check, 08 04 reset); the stock file for this board ID saved first.";
const XS117_BUILT = "round 4 built it (soul-hpm-sparklink, app/sparklink.mjs, beta): one run on a real board; on boards other than the AE64 Pro the layout is checked from the stock file at install time.";
const XS117_WAY = "stock app files are on SparkLink's server per board ID (getKeyboardFirmware); the bootloader keeps a backup copy at 0x80060000 and restores it by itself if the new app fails its check";
const XS125_NOTE = "\"Gemini\" (shuangzixin) board: an ARM Cortex-M main chip (program after a 4 KiB header, run at 0x08009000) plus helper chips; Soul runs on one chip";
const NATIONS_EVID = "Same layout as the Luminkey Magger60 HE (Nations N32H48x, confirmed by oliverwang1107/open-magger60): ARM app at 0x08008000, settings pages 0x0802A000/0x0802C000 written in 8 KiB steps, "
  + "the same 55/AA command set with E0 flash read and the byte-7 flag (PashOK7/HallJoy MCHOSE_ARM_FAMILY + MCHOSE_MIX87_LOG35). Part number not read from an MCHOSE image.";
const NATIONS_OWED = "one MCHOSE image through chipid (the new N32H4 map and app-ID marker settle it); a Nations N32H48x port of Soul (DWC2 high-speed USB at 0x40040000 like AT32, so TinyUSB's dwc2 driver fits; "
  + "open-magger60, Apache-2.0, has a register-level port that runs on the Magger60); a writer for the M HUB bootloader (81 erase, 80 write 32 B, 82 verify, 83/84 end; no signature).";
const NATIONS_WAY = "MCHOSE's stock images are public (M HUB CDN); the running stock app answers E0 flash reads, so bootloader and settings can be saved first; the bootloader can't overwrite itself";
const SPARK_ARM_OWED = "one stock image through chipid (vendor hosts are blocked from this sandbox)";
const UNKNOWN_OWED = "one stock firmware file or one clear photo of the main chip";

const w669 = (brand, model, productString, chipSure, way) => ({ brand, model, vid: 0x2e3c, pid: 0xc365, productString, bootVidPid: "2E3C:2F00",
  chip: "Artery AT32F405 (RCT7 on the WIN 68 HE)", chipSure, evidence: W669_EVID, route: "w669-casefree", caseFree: true, wayBack: way, owed: W669_OWED });
const mchoseArm = (model, vid, pid) => ({ brand: "MCHOSE", model, vid, pid, bootVidPid: null, chip: "Nations N32H48x class (ARM Cortex-M4F, high-speed USB)", chipSure: "likely",
  evidence: NATIONS_EVID, route: "nations-casefree", caseFree: true, wayBack: NATIONS_WAY + "; until E0 is proven on MCHOSE, the maker's stock file is required first (app/nations.mjs)",
  owed: "round 4 built Soul N32H HE and the writer (app/nations.mjs); owed: MCHOSE's update-mode USB ID, one M HUB update capture showing the same 81/80/82/83/84 bootloader, and whether its stock app answers E0. Update-mode USB ID not public yet (Ace 60 uses 41E4:2102)." });
const unknown = (brand, model, extra = "", vid = null, pid = null) => ({ brand, model, vid, pid, bootVidPid: null, chip: "not known", chipSure: "unknown",
  evidence: "No stock file or chip photo in public sources (TechPowerUp, reviews, HallJoy brand sheets)." + (extra ? " " + extra : ""), route: "none", caseFree: false, wayBack: "not known", owed: UNKNOWN_OWED });

export const ROUTES_IDENTIFIED = [
  // --- W669 / Witmod on 2E3C:C365: Artery AT32F405 -------------------------------------
  w669("AULA", "WIN 68 HE (standard)", "SI2828HEARGB", "confirmed", W669_WAY_AULA),
  w669("AULA", "WIN 68 HE (standard, KZ)", "SI2828KZHEARGB", "likely", W669_WAY_AULA),
  w669("AULA", "WIN 60 HE (standard)", "SI2825HEARGB", "likely", W669_WAY_AULA),
  w669("AULA", "WIN 60 HE (standard, KZ)", "SI2825KZHEARGB", "likely", W669_WAY_AULA),
  w669("AULA", "KP-TE153", "SI2851UKKZHEARGB", "likely", W669_WAY_AULA),
  w669("Redragon", "K673 HE", "7272BRHEXYXK673JCARGB", "likely", W669_WAY_USER),
  w669("Redragon", "K686 HE", "K686 (W669 7431...)", "likely", W669_WAY_USER),
  w669("Redragon", "K552-M / Kumara RT Magnetic", "K552 (W669 7295...)", "likely", W669_WAY_USER),

  // --- SparkLink / XSYD XS117: HPMicro HPM5300 ---------------------------------------------
  { brand: "Everglide", model: "AE64 Pro", vid: 0x1ca6, pid: 0x300a, bootVidPid: "1CA6:300A (same ID, run mode 255)", chip: "HPMicro HPM5300 family (RISC-V, \"XS117\")", chipSure: "confirmed",
    evidence: XS117_EVID + " Six stock files (v0.0.5.0-v0.1.3.0) checked here, all board 0x0030000A.", route: "sparklink-xs117", caseFree: true, wayBack: XS117_WAY, owed: XS117_BUILT },
  { brand: "Everglide", model: "SU75 Pro (V1 PCB \"SU75 Pro_XS117\")", vid: 0x1ca6, pid: 0x3002, bootVidPid: null, chip: "HPMicro HPM5300 family (RISC-V, \"XS117\")", chipSure: "likely",
    evidence: "SparkLink's server lists chip XS117 and six XS117_C048P002 files for board 0x00300002 (HallJoy EVERGLIDE_SU75_REVISIONS). " + XS117_EVID, route: "sparklink-xs117", caseFree: true, wayBack: XS117_WAY, owed: XS117_BUILT,
    supersedes: "devices.mjs lists 1CA6:3001-300F as one SparkLink row with the chip not known; 3002 is XS117 (HPM)" },
  { brand: "WLMOUSE", model: "Ying75", vid: 0x36a7, pid: 0xf887, bootVidPid: null, chip: "HPMicro HPM5300 family (RISC-V, \"XS117\")", chipSure: "likely",
    evidence: "Stock file XS117_YING75_App_v1.0.2 (older SparkLink header): RISC-V, code at 0x8002xxxx, stack at 0xA0000 (the top of HPM5300 data RAM), CherryUSB names (matijuguera/wlmouse-ying75-auto-profiler, HallJoy WLMOUSE_YING75).",
    route: "hpm", caseFree: true, wayBack: "stock file on WLMOUSE's download page; same XS117 bootloader [likely]", owed: XS117_OWED + " The older header (92 bytes, magic 0xA5A55A5A at 4) must be checked on this board.",
    supersedes: "devices.mjs: chip not known (research); it is XS117 = HPM, route hpm" },
  { brand: "Chilkey", model: "Slice75 HE", vid: 0x1ca3, pid: 0x0701, bootVidPid: null, chip: "HPMicro HPM5300 family (RISC-V, \"XS117\")", chipSure: "likely",
    evidence: "Stock file XS117_75HE_App_v1.1.7.3 is a RISC-V image with the same matrix offset as Ying75 (HallJoy MONSGEEK_AKKO_PROTOCOL / SUPPORTED_HARDWARE).",
    route: "hpm", caseFree: true, wayBack: "stock file in the maker's console manifest (slice75he.chilkey.com /update/update.json)", owed: XS117_OWED,
    supersedes: "devices.mjs: chip not known (research); it is XS117 = HPM, route hpm" },

  // --- SparkLink XS125 "Gemini": several chips ---------------------------------------------
  { brand: "Everglide", model: "SU75 Ultra / SU75 Pro V2 PCB (\"SU75 Ultra_SZX\")", vid: 0x1ca6, pid: 0x3007, bootVidPid: null, chip: "ARM Cortex-M main chip + helper chips (\"XS125\")", chipSure: "likely",
    evidence: XS125_NOTE + "; SparkLink catalog class shuangzixin; HallJoy replayed the XS125 0.0.6.0 image at 0x08009000.", route: "none", caseFree: false, wayBack: "SparkLink server images", owed: "a way for one Soul chip to read all keys; not planned",
    supersedes: "devices.mjs lists 1CA6:3001-300F as research; 3007 is a several-chip board (no)" },
  { brand: "IPI", model: "Flash75 Pro (\"Gemini tri-chip\")", vid: 0x1ca6, pid: [0x1a08, 0x1a0f, 0x1a10, 0x1a11], bootVidPid: null, chip: "ARM Cortex-M main chip + helper chips (\"XS125\")", chipSure: "likely",
    evidence: XS125_NOTE + "; files XS125_C026P016_FLASH75Pro_App (HallJoy ipi-flash75-pro-source).", route: "none", caseFree: false, wayBack: "IPI's server images", owed: "not planned (several chips)" },

  // --- SparkLink on ARM, part not known ------------------------------------------------------
  { brand: "GravaStar", model: "Mercury V75 / V75 Pro", vid: 0x1ca5, pid: [0x2201, 0x2202], bootVidPid: null, chip: "ARM Cortex-M with RT-Thread, part not known", chipSure: "unknown",
    evidence: "HallJoy GRAVASTAR_MERCURY_V75 static analysis of the unpacked GravaStar75.exe (three images; the Lite is RISC-V).", route: "none", caseFree: false, wayBack: "GravaStar's updater holds the images", owed: SPARK_ARM_OWED },
  { brand: "AULA", model: "HERO 68 HE PRO", vid: 0x1ca5, pid: 0x0409, bootVidPid: null, chip: "not known (SparkLink 1CA5 board, board ID 0x06050409)", chipSure: "unknown",
    evidence: "AULA's updater holds HERO 68 HE PRO 0.1.5 (HallJoy AULA_EXPERIMENTAL_SUPPORT_SYNC); not readable from here (aulacn.com blocked). Round 2's \"XS105 RISC-V\" for it had no source.", route: "none", caseFree: false, wayBack: "AULA's updater", owed: SPARK_ARM_OWED },
  { brand: "AULA", model: "HERO 68 HE ULTRA", vid: 0x1ca5, pid: 0x0407, bootVidPid: null, chip: "not known (SparkLink 1CA5 board)", chipSure: "unknown",
    evidence: "No image or board proof public.", route: "none", caseFree: false, wayBack: "not known", owed: SPARK_ARM_OWED },
  { brand: "AJAZZ", model: "AK680 MAX (SparkPlayJoy)", vid: 0x1ca4, pid: 0x0601, bootVidPid: null, chip: "ARM Cortex-M with RT-Thread, part not known (\"XS135\")", chipSure: "unknown",
    evidence: "Firmware string XS135_AK680MAX_App (swrd1337/OpenDriver docs/PROTOCOL.md).", route: "none", caseFree: false, wayBack: "not known", owed: SPARK_ARM_OWED },
  { brand: "IROK", model: "MG75 Pro (JingTai / SparkLink V1)", vid: null, pid: null, bootVidPid: "1C4F:EE88 [likely]", chip: "ARM Cortex-M, part not known", chipSure: "unknown",
    evidence: "Vector table at file 0x1000, image at 0x08040000 + file offset (HallJoy MG75_PRO_V2_REVIEW).", route: "none", caseFree: false, wayBack: "IROK's updater", owed: SPARK_ARM_OWED + "; its USB ID" },
  { brand: "IROK", model: "MG75 V2", vid: 0x2f81, pid: 0x3007, bootVidPid: null, chip: "ARM Cortex-M, part not known", chipSure: "unknown",
    evidence: "IROK's .NET updater MG75V2-20260713-v1.21-A.exe carries a 393,904-byte image loaded at 0x08006000 (\"IAP_Demo\") (HallJoy MG75_PRO_V2_REVIEW).", route: "none", caseFree: false, wayBack: "IROK's updater", owed: SPARK_ARM_OWED },
  { brand: "AULA", model: "AG75 (SparkLink V2)", vid: 0x38a6, pid: [0x28de, 0x28df, 0x28e0, 0x28e1, 0x28f0, 0x28f1, 0x28f2], bootVidPid: null, chip: "not known", chipSure: "unknown",
    evidence: "No image reached (heu.aulacn.com blocked).", route: "none", caseFree: false, wayBack: "not known", owed: SPARK_ARM_OWED },

  // --- Royal Kludge HE C-series: SparkLink 1CA2 ------------------------------------------------
  { brand: "Royal Kludge", model: "M75 HE", vid: 0x1ca2, pid: 0x160a, bootVidPid: null, chip: "SparkLink 1CA2 board; RISC-V XS105 class (WCH CH32V30x) [guess]", chipSure: "guess",
    evidence: "RK's web driver lists its HE boards as 1CA2:1601-161B on the SparkLink protocol 1.0.7 (darsaliq00/open-he-config, GPL-3); its update page goes through SparkLink's V1 loader 1C4F:EE88 (usage page FFA0; SIGN / ERASE / WRITE / RCRC / TOAPP, the app/xsyd.mjs wire) (Flalal/RKGaming-offline, round 5). The other 1CA2 boards with a known chip are RISC-V (AULA WIN 68 HE PRO XS105, GravaStar V75 Lite).",
    route: "ch32v", caseFree: false, wayBack: "RK's own stock file, kept first: RK's web driver downloads it from drive2.rkgaming.com/fw/<fwName> (update.json by VID:PID); the SparkLink V1 loader (1C4F:EE88) it updates through has no read-back (round 5 bytechrk)", owed: "one RK HE stock file to confirm the chip before any route is offered; the key wiring" },
  { brand: "Royal Kludge", model: "C87 HE", vid: 0x1ca2, pid: 0x1607, bootVidPid: null, chip: "SparkLink 1CA2 board; RISC-V XS105 class [guess]", chipSure: "guess",
    evidence: "As RK M75 HE (open-he-config, tested by two owners).", route: "ch32v", caseFree: false, wayBack: "RK's own stock file kept first (drive2.rkgaming.com/fw, by VID:PID); no read-back", owed: "one RK HE stock file" },
  { brand: "Royal Kludge", model: "C68 / C84 / C96 / C98 HE (8 kHz) and other RK HE boards", vid: 0x1ca2,
    pid: Array.from({ length: 0x161b - 0x1601 + 1 }, (_, i) => 0x1601 + i).filter((p) => p !== 0x160a && p !== 0x1607), bootVidPid: null,
    chip: "SparkLink 1CA2 board; RISC-V XS105 class [guess]", chipSure: "guess", evidence: "RK web driver range 1CA2:1601-161B; which PID is which model is not public.",
    route: "ch32v", caseFree: false, wayBack: "RK's own stock file kept first (drive2.rkgaming.com/fw, by VID:PID); no read-back", owed: "one RK HE stock file; the PID of each model (some IDs are shared with Epomaker MagForce / Gateron GT60 / Zynoo75)" },

  // --- MCHOSE ARM: Nations ------------------------------------------------------------------
  { brand: "MCHOSE", model: "Ace 60", vid: 0x41e4, pid: 0x2101, bootVidPid: "41E4:2102 (Fn+Esc at plug-in)", chip: "Nations N32G43x (ARM Cortex-M4F, full-speed USB)", chipSure: "likely",
    evidence: "backaround/ace60-re (MIT) names the MCU and documents the bootloader; HallJoy MCHOSE_ACE60: app at 0x08004000, 2 KiB flash pages.",
    route: "none", nextPort: "n32g43x", caseFree: true, wayBack: "public 1.20 image (M HUB CDN) written back through the same update mode (stock file first); bootloader verify command. NOT app flash reads: Ace 60 1.20 does not handle E0 (HallJoy MCHOSE_ACE60 LOG53)",
    owed: "Soul N32G research build exists (round 4, docs/MCHOSE.md); still owed: whether Fn+Esc is read by the bootloader or by MCHOSE's program, what the bootloader checks before starting a program, how far its erase goes (one look at the stock image settles most of it)",
    supersedes: "devices.mjs groups 41E4:2101 with the MCHOSE ARM boards (chip not known); it is a Nations N32G43x" },
  mchoseArm("Mix 87 III", 0x3837, 0x300d),
  { ...mchoseArm("Ace 68 III", 0x3837, 0x3003), supersedes: "devices.mjs: ARM, chip not known; now Nations N32H48x class [likely], no Soul route yet" },
  { ...mchoseArm("Ace 68 Air III", 0x41e4, 0x2132), supersedes: "devices.mjs names 41E4:2132 \"Ace 75 8K\"; HallJoy's image survey says Ace 68 Air III (Ace 75 8K is 3837:303C)" },
  { ...mchoseArm("Ace 68 Air 2", 0x3837, 0x300a), supersedes: "devices.mjs: ARM, chip not known; now Nations N32H48x class [likely]" },
  { ...mchoseArm("Ace 68 V2 III", 0x3837, 0x3024), supersedes: "devices.mjs: ARM, chip not known; now Nations N32H48x class [likely]" },
  { ...mchoseArm("Ace 68 Turbo 8K", 0x3837, 0x3028), bootVidPid: "3837:3029", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", chipSure: "confirmed",
    evidence: "MCHOSE's own V1.14 update file: every peripheral address in it is the N32H48x's, the flash layout is the Magger60 HE's, and its E0 command run in an emulator reads back the whole chip. M HUB's code: update mode 3837:3029, 81/80/82/83/84, no signature.",
    wayBack: NATIONS_WAY, owed: "the install is built (app/nations.mjs, ready-made key map in app/at32maps.mjs) and checked in an emulator and against a pretend keyboard; owed: one run on a real Ace 68 Turbo 8K (its bootloader was not seen, only MCHOSE's updater for it), and its lights" },
  { ...mchoseArm("Ace 75 8K", 0x3837, 0x303c), supersedes: "devices.mjs: ARM, chip not known; now Nations N32H48x class [likely]" },

  // --- Luminkey (the confirmed Nations board) -----------------------------------------------
  { brand: "Luminkey", model: "Magger60 HE", vid: 0x19f5, pid: 0xfb49, bootVidPid: "19F5:AF1F (Esc + Left Ctrl at plug-in)", chip: "Nations N32H48x (Cortex-M4F 240 MHz, 512 KB flash, high-speed USB)", chipSure: "confirmed",
    evidence: "oliverwang1107/open-magger60 (Apache-2.0): registers checked against Nations' SVD, its own firmware runs on the keyboard, full bootloader study.",
    route: "nations-casefree", caseFree: true, wayBack: "the running stock app reads out bootloader + settings (E0); the vendor bootloader (81/80/82/83/84, no signature) puts the stock file back and can't overwrite itself",
    owed: "round 4: Soul N32H HE (fw/keyboards/soul-n32h) and app/nations.mjs are built and checked in an emulator and against a pretend keyboard; owed: one run on a real Magger60 (USB HS bring-up, the ADC pairing, the reset flags)" },
  unknown("Luminkey", "Magger68 HE / Luminkey65 HE Ultra / Luminkey75 V2 HE / Titan75 HE", "Same maker as the Magger60 HE (Nations N32H48x) [guess]; TechPowerUp's Magger68 Pro HE teardown could not name its chip."),

  // --- Bytech board from this list -------------------------------------------------------------
  { brand: "Dareu", model: "COOL 68", vid: 0x372e, pid: 0x1083, bootVidPid: null, chip: "Geehy APM32F4 class (Bytech board)", chipSure: "likely",
    evidence: "Bytech vendor ID 372E (fernandoorteganu-glitch/Cool-68-open-driver, via HallJoy OPEN_KEYBOARD_PROTOCOLS).", route: "bytech", caseFree: true, wayBack: "as the other Bytech boards (bytech-w669.md)", owed: "the Bytech update capture (as all Bytech boards)" },

  // --- No chip on record ------------------------------------------------------------------------
  { ...unknown("Dareu", "EK60 HE / COOL 60 (TK599)", "Its updater .dat files hold an ARM program at 0x0800xxxx (HallJoy DAREU_EK60_HE); part not identified.", 0x260d, [0x0117, 0x0119, 0x0123, 0x0127, 0x0198, 0x0199, 0x0214, 0x0229]), chip: "ARM Cortex-M, part not known" },
  unknown("Dareu", "A75 HE / EK75 RT / EK75 RT 8K / GT87 TMR / Cool68 Pro"),
  unknown("IQUNIX", "EZ60 / EZ63 / EV63 / EZ75 / EZ80", "Large QFP + analog muxes, 8 kHz, web driver ev.iqunix.com."),
  unknown("Lamzu", "Atlantis Pro (HE keyboard)"),
  unknown("Varmilo", "Muse65 HE / Muse75 HE / Minilo75 HE", "TechPowerUp: \"a USB microcontroller I was unable to identify\"."),
  unknown("Machenike", "K500-M61 / K500-M81"),
  unknown("Darmoshark", "K7 MAX / KT68 MAX / TOP75"),
  unknown("Durgod", "K100 HE"),
  unknown("Higround", "Basecamp 65HE / Default 65HE"),
  unknown("Endgame Gear", "KB65HE / KB65HE 8K"),
  unknown("Arbiter Studio", "Polar 65 HE / Polar 75 Pro / ARC 65 HE", "TechPowerUp teardown names no chip."),
];

const key = (vid, pid) => `${vid.toString(16).padStart(4, "0")}:${pid.toString(16).padStart(4, "0")}`;
export const pidList = (row) => (row.pid == null ? [] : Array.isArray(row.pid) ? row.pid : [row.pid]);

// The rows for a USB ID (several when boards share one ID; productString picks among them)
export function identifiedFor(vid, pid, productString = null) {
  const rows = ROUTES_IDENTIFIED.filter((r) => r.vid === vid && pidList(r).includes(pid));
  if (productString && rows.length > 1) {
    const hit = rows.find((r) => r.productString && productString.includes(r.productString.split(" ")[0]));
    if (hit) return [hit];
  }
  return rows;
}

// Counts for the write-up
export function routeSummary() {
  const out = {};
  for (const r of ROUTES_IDENTIFIED) out[r.route] = (out[r.route] || 0) + 1;
  return out;
}
export const usbKey = key;
