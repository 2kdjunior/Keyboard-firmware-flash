// Round 5 (smallbrands): catalogue rows for DrunkDeer, Pulsar and the SparkLink
// "old head" boards (WLMOUSE Ying75, Chilkey Slice75 HE). None of them is an
// install: every row here is "research", "later" or "no". Wired into
// app/devices.mjs (the DrunkDeer and Ying75 / Slice75 rows use these notes,
// the new USB IDs come from SMALLBRANDS_ROWS). Write-up: docs/SMALLBRANDS.md
// and research/any-keyboard-r5/smallbrands.md.
//
// Sources (public, read as data, nothing run):
// - DrunkDeer: deerios/DrunkDeerFirmware (DrunkdeerUpdater V2.3.4 config.ini,
//   update_config.ini, DualBankBoot.bin, A75Ultra.bin); the DrunkDeer web
//   driver bundle as mirrored by nefryttttt/DrunkDeerOfflineDriver (web 1.1.12,
//   WebHID filter list); oixro/DrunkDeer-Control-MacOS (MIT,
//   BootloaderProtocol.swift: the RYMicro loader wire, used on a real A75);
//   svumo/DrunkDeer-Control docs (firmware-updater-assessment.md,
//   firmware-flash-research.md: USB capture of an A75 Pro update; the live
//   update server names the X60 image "lpcxpresso55s28_..."),
//   fedes1to/drunkdeer-a75-linux research/enc-analysis.md (.enc = 16-byte
//   block cipher, per-file key, tag = XOR of the file's words).
// - Pulsar: penguinwokrs/lol-match-alert (GPL-3) device files built from
//   Pulsar's web driver bbb.pulsar.gg: 3710:2402 "nKey" app (QMK-style
//   lighting numbers, raw HID usage page FF60), 3710:2404 / 2502 / 2504 "sKey"
//   app (SayoDevice firmware); support.pulsar.gg (UF2 drive PULSARUF2);
//   Pulsar's own launch post for the PCMK 3 HE TKL ("Multi-MCU").
// - Ying75: matijuguera/wlmouse-ying75-auto-profiler FIRMWARE_ANALYSIS.md and
//   patch_firmware_brightness.py (file layout); PashOK7/HallJoy
//   docs/current/WLMOUSE_YING75_2026-10-05.md (web hub uses the 0x5C "KB2"
//   protocol, the same as SparkLink's V1 boards).

export const DD_ENC_NOTE = "Not possible: DrunkDeer's updates for these models are encrypted (AES-like, a different key for every file, opened only inside the keyboard) and go on with RongYuan's update tool. The chip is RongYuan's own \"RY7203\" (an ARM Cortex-M0 class part, maker not known), which Soul doesn't run on, and Soul can't be packed into that encrypted form. DrunkDeer's own updater always puts the stock firmware back.";

export const DD_BOOT_NOTE = "DrunkDeer's (RongYuan's) update mode, \"RY USB Adapter\". " + DD_ENC_NOTE;

export const DD_LPC55_NOTE = "Later: needs a new port. An NXP LPC55 chip (LPC55S2x class; the X60's update file is named after the LPC55S28). DrunkDeer's updater for it ships NXP's standard tool (blhost) and DrunkDeer's own start-up program (DualBankBoot), and its files are plain (not encrypted, no signature), so the stock firmware can always go back the same way. The keyboard reaches the chip's built-in update mode (1FC9:0021) on a command from the updater, so no case opening; that command has not been recorded yet. Soul has no LPC55 port, so nothing is offered.";

export const DD_NEWID_NOTE = "A DrunkDeer keyboard on a newer USB ID (listed by DrunkDeer's own web driver). DrunkDeer makes two kinds: RongYuan RY7203 boards with encrypted updates (no way in) and NXP LPC55 boards (A75 Ultra, A75 Master, X60: a port would be needed). The USB ID doesn't tell which one this is. Press Save keyboard info: the file has what is needed to look into it.";

export const DD_GEN2_NOTE = "A newer DrunkDeer board on the same USB vendor ID as NuPhy (DrunkDeer's \"Keyboard 2.0\" web driver). Which chip is inside and how it updates are not known yet. Its own software keeps working as before.";

export const PULSAR_NOTE = "Needs a closer look: Pulsar updates this keyboard by turning it into a USB drive (PULSARUF2) that takes a .uf2 file, which is case-free by design. Which chip it has is not public, and Pulsar's download pages could not be read from here. One stock .uf2 file names the chip family (UF2 files carry it). Its own software keeps working as before.";

export const PULSAR_SAYO_NOTE = "Needs a closer look: this keyboard runs SayoDevice's firmware (Pulsar's \"sKey\" web app). SayoDevice's own Hall effect pads use WCH CH32V307 RISC-V chips; Pulsar says the PCMK 3 HE uses more than one chip. Which chips, and how its update checks a file, are not known. One stock update file would tell. Its own software keeps working as before.";

export const SPARKLINK_OLDHEAD_NOTE = "Research: a SparkLink XS117 board, which is an HPMicro HPM5300 chip (RISC-V). Its keyboard firmware speaks SparkLink's older \"KB2\" protocol (0x5C frames), the same as the SparkLink V1 loader this program knows (research only). Its stock file starts at 0x80020000 with a 92-byte head (the bytes 5A 5A A5 A5 at offset 4, a CRC-32 of the rest at 0x1C), not the AE64 Pro format, so a Soul HPM build for it would need that head and this loader. Not offered yet: one USB recording of the maker's update (to confirm the loader and its USB ID) is still needed.";

// New USB IDs (exact product IDs only: these vendor IDs also cover mice)
export const SMALLBRANDS_ROWS = [
  // DrunkDeer web driver 1.1.12 filter list (352D:238F ... 23B6 are not in the V2.3.4 updater's table)
  { vid: 0x352d, pids: [0x238f, 0x2390, 0x2394, 0x23b3, 0x23b4, 0x23b5, 0x23b6], name: "DrunkDeer keyboard (newer USB ID: G65 / G60 / X60 / A75 revisions)", chip: "RongYuan RY7203 or NXP LPC55 (the USB ID doesn't tell)", status: "research", note: DD_NEWID_NOTE },
  { vid: 0x1a81, pids: [0x2094], name: "DrunkDeer keyboard on another maker's USB ID (listed by DrunkDeer's web driver)", chip: "not known", status: "research", note: DD_NEWID_NOTE },
  // Pulsar (VID 3710 also covers Pulsar mice and dongles: exact IDs only)
  { vid: 0x3710, pids: [0x2402], name: "Pulsar PCMK 2 HE TKL", chip: "not known (UF2 update drive)", status: "research", note: PULSAR_NOTE },
  { vid: 0x3710, pids: [0x2404], name: "Pulsar PCMK 3 HE 60", chip: "not known (SayoDevice firmware; maybe WCH CH32V30x, not confirmed)", status: "research", note: PULSAR_SAYO_NOTE },
  { vid: 0x3710, pids: [0x2502, 0x2504], name: "Pulsar PCMK 3 HE TKL", chip: "several chips (\"Multi-MCU\"), not known", status: "research", note: PULSAR_SAYO_NOTE },
];
