// The makers' own boxes and the other ways in (3.0): a third of the program's
// code, and nothing a keyboard that already runs Soul needs. They load when
// something else is plugged in, when nothing is, or when their place on the
// page is opened. Each one puts itself on the page when it loads.
let going = null;
export const boxesLoaded = () => !!going;
export function loadBoxes(own = {}) {
  return going ??= (async () => {
    const got = await Promise.allSettled([
      import("./keychronui.mjs"), import("./wootingui.mjs"), import("./nuphyui.mjs"), import("./w669ui.mjs"), import("./sonixui.mjs"),
      import("./stockcfgui.mjs"),     // settings for your keyboard, no flashing
      import("./nationsui.mjs"),      // Luminkey Magger60 HE (Nations N32H48x)
      import("./probeui.mjs"),
      import("./fwextractui.mjs"),    // find the firmware in the maker's updater (reads files only)
      import("./getstockui.mjs"),     // updater watcher and USB recording
      import("./pcscanui.mjs"),       // search this PC (the program only, reads files only)
      import("./sparklinkui.mjs").then((m) => m.createSparkLinkUI(own.sparklink())),   // SparkLink XS117
      import("./opencaseui.mjs").then((m) => m.createOpenCaseUI(own.opencase())),      // open the case once
    ]);
    for (const r of got) if (r.status === "rejected") console.error(r.reason);
  })();
}
