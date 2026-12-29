// Catalogue rows for Nations N32H48x keyboards (round 4, docs/NATIONS.md), in
// app/devices.mjs's row shape. devices.mjs spreads NATIONS_ROWS (with
// nations: true) in place of its old Magger60 row, and uses
// MCHOSE_N32H_NOTE on the MCHOSE N32H group.
// Soul N32H HE: fw/keyboards/soul-n32h; installer: app/nations.mjs (the
// box of the keyboard's maker, app/nationsui.mjs). Checked in an emulator and against a
// pretend keyboard only; not yet run on a real keyboard.
export const MAGGER60_NOTE = "Beta, no case opening: Soul N32H HE goes on through Luminkey's own update mode. First the stock firmware reads the whole chip out twice (both reads must match) and the copy is kept, so the stock firmware and your settings can always go back the same way. If an install stops half way, the keyboard stays in update mode (Esc + left Ctrl at plug-in also gets there). Built from open-magger60's public findings; checked in an emulator and against a pretend keyboard, not yet run on a real one.";

export const TURBO8K_NOTE = "Beta, no case opening: Soul N32H HE goes on through MCHOSE's own update mode. First the stock firmware reads the whole chip out twice (both reads must match) and the copy is kept, so the stock firmware and your settings can always go back the same way. If an install stops half way, the keyboard stays in update mode, and MCHOSE's M HUB can put its own firmware back from there too. Its key map is ready, so there is no key finder to run. The lights stay off with Soul. Built from MCHOSE's own update file; checked in an emulator and against a pretend keyboard, not yet run on a real one. Only for the 8K version: the 16K version (USB 3837:3026) has another chip.";

export const MCHOSE_N32H_NOTE = "Needs a closer look: most likely the same Nations N32H48x chip and layout as the MCHOSE Ace 68 Turbo 8K, which Soul N32H HE has an install for. Not offered yet: nobody has checked this keyboard's own firmware file for how it reads its keys.";

export const NATIONS_ROWS = [
  { vid: 0x19f5, pids: [0xfb49], name: "Luminkey Magger60 HE", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta", note: MAGGER60_NOTE },
  { vid: 0x19f5, pids: [0xaf1f], updater: true, name: "Luminkey Magger60 HE in update mode", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta",
    note: "Luminkey's own update mode (its bootloader). The Luminkey box on this page installs Soul N32H HE or puts the stock firmware back from here, using the whole-chip copy saved earlier. " + MAGGER60_NOTE },
  { vid: 0x3837, pids: [0x3028], name: "MCHOSE Ace 68 Turbo 8K", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta", note: TURBO8K_NOTE },
  { vid: 0x3837, pids: [0x3029], updater: true, name: "MCHOSE Ace 68 Turbo 8K in update mode", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta",
    note: "MCHOSE's own update mode (its bootloader). The MCHOSE box on this page installs Soul N32H HE or puts the stock firmware back from here, using the whole-chip copy saved earlier. " + TURBO8K_NOTE },
];
