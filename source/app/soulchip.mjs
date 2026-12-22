// Which chip a running Soul universal build sits on, and how that chip gets
// back into its own update mode. Soul AT32, Soul CH32V, Soul HPM and Soul M480
// all use the same USB ID (1209:0001) and the same command set, so the only
// thing that tells them apart on the PC is the USB product name the build
// gives itself (keyboard.json "name": "Soul AT32 HE", "Soul CH32V HE ...",
// "Soul HPM HE", "Soul M480 HE").
//
// "Restart in recovery mode" used to assume an Artery chip: send libhmk's
// COMMAND_BOOTLOADER, then wait for the Artery recovery mode (2E3C:DF11).
// The other chips behave differently:
//   CH32V: no way in from software (the ROM loader needs BOOT0 at plug-in);
//          the command only restarts the keyboard. So: tell the owner, don't
//          restart.
//   HPM:   the build asks the chip's ROM for its recovery mode (34B7:0005),
//          unless the maker turned that off in OTP; then the BOOT pins.
//   M480:  the build starts the program in the chip's LDROM if there is one
//          (Nuvoton's ISP-HID 0416:3F00 or the maker's loader); without one
//          it only restarts, and the way in is the debug pads.
// See docs/CH32V.md, docs/HPM.md, docs/NUVOTON.md.

export const SOUL_CHIPS = {
  at32: { name: "Soul AT32", chip: "Artery AT32F405", sendCommand: true, waitArtery: true, devices: [{ vendorId: 0x2e3c, productId: 0xdf11 }] },
  ch32v: { name: "Soul CH32V", chip: "WCH CH32V30x", sendCommand: false, waitArtery: false, devices: [{ vendorId: 0x4348, productId: 0x55e0 }, { vendorId: 0x1a86, productId: 0x55e0 }] },
  hpm: { name: "Soul HPM", chip: "HPMicro HPM5300", sendCommand: true, waitArtery: false, devices: [{ vendorId: 0x34b7, productId: 0x0005 }] },
  m480: { name: "Soul M480", chip: "Nuvoton M480", sendCommand: true, waitArtery: false, devices: [{ vendorId: 0x0416, productId: 0x3f00 }, { vendorId: 0x0416, productId: 0xa316 }] },
};

// productName: the HID device's product string. Unknown or missing: Soul AT32
// (what every older build is, and what the program did before).
export function soulChipOf(productName) {
  const n = String(productName || "");
  if (/^Soul CH32V\b/i.test(n)) return "ch32v";
  if (/^Soul HPM\b/i.test(n)) return "hpm";
  if (/^Soul M480\b/i.test(n)) return "m480";
  return "at32";
}

// What "Restart in recovery mode" does on this chip, in plain words.
// -> { chip, sendCommand, waitArtery, confirm, after, steps: [..] }
export function recoveryPlan(productName) {
  const chip = soulChipOf(productName);
  const c = SOUL_CHIPS[chip];
  if (chip === "ch32v") {
    return {
      ...c, chip,
      confirm: null,
      after: "This keyboard has a WCH CH32V chip. It can't restart into the chip's update mode by itself, so nothing was restarted.",
      steps: [
        "Unplug the keyboard and open the case.",
        "Find the chip's BOOT0 pin or pad. Hold it at 3.3 V while you plug the keyboard in (BOOT1 stays low).",
        "The chip shows up as WCH ISP (USB 4348:55E0). Let go of BOOT0.",
        "Write your saved whole-chip stock file there. That chip can't be read back, so the stock file you kept before Soul went on is the only way back.",
      ],
    };
  }
  if (chip === "hpm") {
    return {
      ...c, chip,
      confirm: "Restart the keyboard in its chip's recovery mode?\n\nThis is an HPMicro chip: it should show up as HPMicro recovery mode (USB 34B7:0005). The keyboard stops typing until something is installed again.",
      after: "The keyboard was asked to restart in the HPMicro recovery mode (USB 34B7:0005).",
      steps: [
        "It should show up as HPMicro recovery mode (USB 34B7:0005) within a few seconds.",
        "If nothing shows up, the maker has turned that off: unplug, open the case, hold BOOT1 (PA03) high and BOOT0 (PA02) low while you plug it in.",
        "Write your saved whole-chip stock file there.",
      ],
    };
  }
  if (chip === "m480") {
    return {
      ...c, chip,
      confirm: "Restart the keyboard in its chip's loader?\n\nThis is a Nuvoton M480 chip: if it has a loader (Nuvoton ISP, USB 0416:3F00, or the maker's own), that starts; if not, the keyboard only restarts. The keyboard stops typing until something is installed again.",
      after: "The keyboard was asked to start its chip's loader.",
      steps: [
        "If the chip has a loader, it shows up now (Nuvoton ISP is USB 0416:3F00; a maker's loader has the maker's own ID).",
        "If the keyboard only came back as a keyboard, the chip has no loader: the way back is the debug pads (ICE_DAT, ICE_CLK) and a debug probe, with the case open.",
        "Write your saved whole-chip stock file there.",
      ],
    };
  }
  return {
    ...c, chip,
    confirm: "Restart the keyboard in its chip's recovery mode?\n\nThere you can put the saved whole-chip copy back. The keyboard stops typing until something is installed again.",
    after: "",
    steps: [],
  };
}
