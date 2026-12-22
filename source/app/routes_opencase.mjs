// Round 5 (r5-opencase): catalogue notes for the "open the case once" routes
// of app/opencaseui.mjs (the box on the Home page). app/devices.mjs uses these
// for the rows whose status is "opencase". A row only gets that status when
// the host tests prove both the backup and the way back for its route:
//   - HPMicro HPM5300 through the chip's ROM recovery mode (34B7:0005):
//     tests/opencase_hpm_check.mjs + opencase_hpm_ui.cjs
//   - Nuvoton M480 through a debug probe on the ICE pads, or through
//     Nuvoton's own ISP loader (0416:3F00 / A316) with the stock file first:
//     tests/opencase_m480_check.mjs + opencase_m480_ui.cjs
// The WCH CH32V box works too (tests/opencase_wch_check.mjs), but every
// listed WCH keyboard has a maker bootloader whose public files hold only the
// app, not the whole chip, so no WCH row is moved: the box is there for
// anyone who already has a whole-chip copy of their own board.

export const OPENCASE_STATUS = "opencase";

const UNTESTED = " Built and checked in the emulator and host tests; not yet run on a real keyboard.";

export const HPM_OPENCASE_NOTE =
  "Beta, open the case once: Soul HPM goes on through the HPMicro chip's built-in recovery mode (BOOT pins set at plug-in), " +
  "in the open-the-case box on the Home page. The whole chip is read twice and kept first; a locked, signed or encrypted chip is refused " +
  "before anything is written, and the kept copy puts the stock firmware back through the same mode." + UNTESTED;

export const HPM_RECOVERY_NOTE =
  "The recovery mode built into HPMicro chips, started with the BOOT pins set at plug-in (case open). The open-the-case box on the Home page " +
  "reads the whole chip twice and keeps it, refuses a locked or encrypted chip, then installs Soul HPM (beta) or puts a kept copy back." + UNTESTED;

export const SPARKLINK_XS117_OPENCASE_NOTE =
  "A SparkLink XS117 board, which is an HPMicro HPM5300 chip (RISC-V). Beta, open the case once: Soul HPM goes on through the chip's built-in " +
  "recovery mode, in the open-the-case box on the Home page, after the whole chip is read twice and kept (a locked chip is refused). " +
  "No case opening may come later through SparkLink's own loader, but not yet: its keyboard firmware speaks SparkLink's older \"KB2\" protocol (0x5C frames) and uses an older SparkLink head: " +
  "its stock file starts at 0x80020000 with a 92-byte head (5A 5A A5 A5 at offset 4, a CRC-32 of the rest), not the AE64 Pro format. " +
  "Not offered yet that way: one USB recording of the maker's update is still needed." + UNTESTED;

export const M480_OPENCASE_NOTE =
  "A Nuvoton M484 on Witmod's board. Beta, open the case once: a debug probe (CMSIS-DAP, such as a Raspberry Pi Pico) on the chip's ICE pads " +
  "saves the whole chip twice, then Soul M480 goes on; the kept copy puts the stock firmware back the same way. A locked chip is refused, and " +
  "nothing outside the program area is ever written. Use the open-the-case box on the Home page." + UNTESTED;

export const M480_LOADER_NOTE =
  "Nuvoton's own update mode, built into the chip. The open-the-case box on the Home page can put Soul M480 on through it (beta), but only " +
  "after you load the maker's whole-chip stock file, because this mode can't read the chip back; it refuses a locked chip, and the same " +
  "stock file goes back the same way." + UNTESTED;

// The rows (vid:pid, upper-case hex) app/devices.mjs moves to "opencase", by route
export const OPENCASE_IDS = {
  hpm: ["0416:0110", "0416:0112", "0416:0114", "34B7:0005", "36A7:F887", "1CA3:0701"],
  m480: ["0416:7372", "0416:3F00", "0416:A316"],
  ch32v: [],
};
