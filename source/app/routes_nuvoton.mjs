// Catalogue rows for Nuvoton M480 keyboards (round 3, docs/NUVOTON.md), in
// app/devices.mjs's row shape. devices.mjs imports these rows and keeps the
// open-the-case status and notes from app/routes_opencase.mjs (round 5).
import { M480_OPENCASE_NOTE, M480_LOADER_NOTE } from "./routes_opencase.mjs";

export const NUVOTON_ROWS = [
  {
    vid: 0x0416, pids: [0x7372],
    name: "IROK ND75 HE / MU68 / NA87, E-YOOSO HZ-94 or AJAZZ AK820 MAX HE (wired 8K)",
    chip: "Nuvoton M484 (Cortex-M4F, high-speed USB; Witmod board)",
    status: "opencase",
    note: M480_OPENCASE_NOTE,
  },
  {
    vid: 0x0416, pids: [0x3f00, 0xa316], updater: true,
    name: "Nuvoton ISP loader (a Nuvoton chip in its own update mode)",
    chip: "Nuvoton NuMicro (M480 when the part number says so)",
    status: "opencase",
    note: M480_LOADER_NOTE,
  },
];
