// Catalogue rows for the MCHOSE Ace 60 (Nations N32G43x, round 4,
// docs/MCHOSE.md), in app/devices.mjs's row shape. devices.mjs puts them in
// place of its own two Ace 60 rows.
//
// "research", not "beta": the update mode's commands are known (ace60-re),
// but not whether it is the bootloader or MCHOSE's program that reads
// Fn + Esc, nor what the bootloader checks before it starts a program. A
// Soul build that hangs could then leave no way back without a debug probe.
// So nothing here is offered on screen.
export const ACE60_NOTE = "A Nations N32G43x chip. Soul N32G HE has a research build for it, checked in an emulator only and not offered yet. MCHOSE's update mode (Fn + Esc while plugging in) takes a new program with no signature check, but it can't read the chip back, and neither can MCHOSE's own firmware. So the maker's stock file (from MCHOSE's web driver) must be saved first. One thing is still not known: whether Fn + Esc works when the program on the keyboard is not MCHOSE's.";

export const MCHOSE_ROWS = [
  {
    vid: 0x41e4, pids: [0x2101], name: "MCHOSE Ace 60",
    chip: "Nations N32G43x (ARM Cortex-M4F, full-speed USB)",
    status: "research",
    note: ACE60_NOTE,
  },
  {
    vid: 0x41e4, pids: [0x2102], updater: true, name: "MCHOSE Ace 60 in update mode",
    chip: "Nations N32G43x (ARM Cortex-M4F, full-speed USB)",
    status: "research",
    note: "MCHOSE's own update mode (Fn + Esc at plug-in). Soul has a writer for it, for research only (not offered yet). It needs the maker's stock file first, because this mode can't read the chip back. Untested on a keyboard. M HUB finishes MCHOSE's own updates from here.",
  },
];
