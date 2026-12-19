// Catalogue rows for Nuvoton M480 keyboards (round 3, docs/NUVOTON.md), in
// app/devices.mjs's row shape. Not wired in: the lead merges them (the
// 0416:7372 row replaces the one in devices.mjs).
export const NUVOTON_ROWS = [
  {
    vid: 0x0416, pids: [0x7372],
    name: "IROK ND75 HE / MU68 / NA87, E-YOOSO HZ-94 or AJAZZ AK820 MAX HE (wired 8K)",
    chip: "Nuvoton M484 (Cortex-M4F, high-speed USB; Witmod board)",
    status: "research",
    note: "Soul now has a build for this chip (Soul M480 HE), checked in an emulator only. There is no way in without opening the case yet: the maker's updater speaks a protocol that is not public. With the case open, a debug probe on the chip's ICE pads can save the whole chip first, if the chip is not locked. Soul refuses a locked chip. Keep the maker's stock file before anything else.",
  },
  {
    vid: 0x0416, pids: [0x3f00, 0xa316], updater: true,
    name: "Nuvoton ISP loader (a Nuvoton chip in its own update mode)",
    chip: "Nuvoton NuMicro (M480 when the part number says so)",
    status: "research",
    note: "Nuvoton's own update mode. Soul can write its M480 build through it, but only after you load the maker's stock file (this mode cannot read the chip back) and only on a chip that is not locked. Untested on a keyboard.",
  },
];
