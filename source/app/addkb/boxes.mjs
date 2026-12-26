// The brand boxes that already exist on the Home page, and how the wizard
// uses each one. The wizard never repeats what they do: it moves the box
// inside itself while it is needed and puts it back afterwards.
//
// ids   elements to bring in, in this order (missing ones are skipped)
// drive the wizard has the one big button and presses the box's own button
//       for it (found by its words); the box itself sits under "Details".
//       Without drive the box is shown as it is, with its own buttons.
// how   one or two short steps the owner does with their hands first
const SAVE = /^(?:1\. )?(?:Save the stock firmware|Get the stock firmware|Save its stock firmware|Choose the stock firmware|I have the maker's update file)/i;
const ASK = /^Check which model/i;
const PUT = /^(?:2\. )?(?:Install (?!.*(?:no way back|firmware file))|Build Soul for this keyboard)/i;
const UNDO = /^Put the stock/i;

export const BOXES = {
  devs: { ids: ["at32rec", "devs", "autobox"], drive: { ask: ASK, save: SAVE, install: PUT, back: UNDO } },
  at32: { ids: ["at32rec"], how: ["Unplug the keyboard and open its case.", "Find the pad marked BOOT. Touch it to 3.3 V while you plug the cable back in, then let go."], wait: "Waiting for the chip to answer. The card shows up here by itself." },
  opencase: { ids: ["opencasebox"], open: true },
  probe: { ids: ["probebox"], open: true },
  wooting: { ids: ["wootingbox"] },
  nuphy: { ids: ["nuphybox"] },
  w669: { ids: ["w669box"] },
  sonix: { ids: ["sonixbox"] },
  nations: { ids: ["nationsbox"] },
  sparklink: { ids: ["sparklinkbox"] },
  keychron: { ids: ["keychronbox"], open: true },
  stockcfg: { ids: ["stockcfgbox"] },
  soul: { ids: ["devs"], drive: { back: UNDO } },
  getstock: { ids: ["pcscanbox", "getstockbox", "fxbox"], open: true },
  finder: { ids: ["finderbox", "lightbox"] },
};

export function createHost(doc = document) {
  const away = new Map();   // element -> the marker where it belongs
  return {
    // Bring a box in. false: none of it is on this page
    show(id, into) {
      let any = false;
      for (const eid of BOXES[id]?.ids || [id]) {
        const el = doc.getElementById(eid);
        if (!el) continue;
        if (!away.has(el)) { const m = doc.createComment(eid); el.before(m); away.set(el, m); }
        into.append(el);
        if (BOXES[id]?.open) for (const d of el.querySelectorAll(":scope > details")) d.open = true;
        any = true;
      }
      return any;
    },
    // Everything back where it was
    restore() { for (const [el, m] of away) m.replaceWith(el); away.clear(); },
    // The box's own button for a job
    button(id, job) {
      const b = BOXES[id];
      if (job === "install" && id === "devs") {   // Build Soul opens a box of its own, with its own Install button
        const auto = doc.getElementById("autobox"), go = doc.getElementById("autoinstall");
        if (auto && go && !auto.classList.contains("hidden")) return go.disabled ? null : go;
      }
      const re = b?.drive?.[job];
      if (!re) return null;
      for (const eid of b.ids) for (const x of doc.getElementById(eid)?.querySelectorAll("button") || [])
        if (!x.disabled && re.test(x.textContent.trim())) return x;
      return null;
    },
  };
}
