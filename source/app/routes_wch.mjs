// Catalogue rows proposed for the two RISC-V routes (app/wchisp.mjs and
// app/xsyd.mjs). Live WCH / XSYD rows are written in app/devices.mjs; this
// file is the research list those rows were taken from. Every row stays
// offered: false. Whether the WCH open-the-case box stays reachable while
// catalogue rows say research is a product decision, not a change here.
//
// route "wch-isp": open the case once, hold BOOT0 high while plugging in;
//   WCH's ROM loader (4348:55E0) takes the write. Needs the maker's
//   whole-chip stock file loaded first (the loader can't read the chip back).
// route "xsyd": SparkLink bootloader 1C4F:EE88, case-free. RESEARCH ONLY,
//   not offered (XSYD_OFFERED = false): command bytes and chip not confirmed.

export const WCH_ROUTES = [
  {
    route: "wch-isp", vid: 0x373b, pids: [0x105e, 0x10c2], name: "ATK68 V2 (ARBITER controller)",
    chip: "WCH CH32V305/307 reported (or CH32F20x on some ARBITER boards): the loader's IDENTIFY says which",
    offered: false, needs: ["a Soul build for CH32V30x (ch32v port)", "the maker's whole-chip stock file", "the BOOT0 pad's place on the PCB"],
    note: "Open the case once. WCH's loader cannot read the chip, so Soul HE refuses to start until the maker's whole-chip file is loaded.",
  },
  {
    route: "wch-isp", vid: 0x19f5, pids: [0x6112, 0x6113, 0xfe70, 0xfe71], name: "NuPhy Halo65 HE / Field75 HE",
    chip: "WCH CH32V30x class (RISC-V, guess), app at 0x5000 behind NuPhy's bootloader",
    offered: false, needs: ["a Soul build for CH32V30x", "a whole-chip stock file (NuPhy publishes app-only files, which are refused as the way back)"],
    note: "Research: NuPhy's public files start at 0x5000, so they can't restore the chip through WCH's loader.",
  },
  {
    route: "xsyd", vid: 0x1ca2, pids: [0x1901, 0x1902], name: "AULA WIN 60 / 68 HE PRO or MAX",
    chip: "XS105 / SI2828C, RV32IMC, CH32V30x-like (guess)",
    offered: false, needs: ["one USB capture of the maker's updater (bootloader command bytes)", "chip confirmed", "a Soul build linked at 0x4000"],
    note: "Research only: app/xsyd.mjs refuses unless called with research: true.",
  },
];
