// Catalogue rows for Nations N32H48x keyboards (round 4, docs/NATIONS.md), in
// app/devices.mjs's row shape. devices.mjs spreads NATIONS_ROWS (with
// nations: true) in place of its old Magger60 row, and uses
// MCHOSE_N32H_NOTE on the MCHOSE N32H group.
// Soul N32H HE: fw/keyboards/soul-n32h; installer: app/nations.mjs (the
// Luminkey box, app/nationsui.mjs). Checked in an emulator and against a
// pretend keyboard only; not yet run on a real keyboard.
export const MAGGER60_NOTE = "Beta, no case opening: Soul N32H HE goes on through Luminkey's own update mode. First the stock firmware reads the whole chip out twice (both reads must match) and the copy is kept, so the stock firmware and your settings can always go back the same way. If an install stops half way, the keyboard stays in update mode (Esc + left Ctrl at plug-in also gets there). Built from open-magger60's public findings; checked in an emulator and against a pretend keyboard, not yet run on a real one.";

export const MCHOSE_N32H_NOTE = "Needs a closer look: most likely the same Nations N32H48x chip and layout as the Luminkey Magger60 HE, and Soul now has a build for it (Soul N32H HE). Not offered yet: MCHOSE's update-mode USB ID and whether its stock firmware can read the chip back are not confirmed. Until they are, the maker's stock file would be needed before anything is erased.";

export const NATIONS_ROWS = [
  { vid: 0x19f5, pids: [0xfb49], name: "Luminkey Magger60 HE", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta", note: MAGGER60_NOTE },
  { vid: 0x19f5, pids: [0xaf1f], updater: true, name: "Luminkey Magger60 HE in update mode", chip: "Nations N32H48x (ARM Cortex-M4F, high-speed USB)", status: "beta",
    note: "Luminkey's own update mode (its bootloader). The Luminkey box on this page installs Soul N32H HE or puts the stock firmware back from here, using the whole-chip copy saved earlier. " + MAGGER60_NOTE },
];
