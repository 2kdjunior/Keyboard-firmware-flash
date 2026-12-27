// The same few checks for every way Soul HE writes to a keyboard, whatever
// the maker:
//
//   onlyOne(list, what)   two of the same keyboard on this PC: USB cannot say
//                         which is which, so nothing is written
//   sameTwice(devices)    two keyboards that look the same on USB
//   sameChip(now, copy)   is this the chip that copy was made of
//   kept({...})           a copy of the stock firmware has to be somewhere
//                         before anything is erased
//   watchWrites()         while a box writes: no sleep, and closing or
//                         reloading the program asks first
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

// list: the devices (or parts of devices) a write could go to, one entry each
export function onlyOne(list, what, rest = "Nothing was written.") {
  if (list.length > 1) throw new Error(`Two keyboards are ${what}. Unplug the other one, so it is clear which one is meant. ${rest}`);
  return list[0] || null;
}

const ids = (l) => (l || []).map((r) => r.reportId || 0).join(".");
const looks = (d) => (d.collections || []).map((c) => `${c.usagePage}:${c.usage}:${ids(c.inputReports)}:${ids(c.outputReports)}:${ids(c.featureReports)}`).sort().join("|");
// Parts of one keyboard differ from each other. normal: the parts it had when
// it was learned (a keyboard may really have the same part twice)
export function sameTwice(devices, normal = []) {
  const n = new Map(), usual = new Map();
  const uses = (d) => (Array.isArray(d) ? d : d.collections || []).map((c) => `${c.usagePage}:${c.usage}`);
  for (const u of uses(normal)) usual.set(u, (usual.get(u) || 0) + 1);
  for (const d of devices) { const k = looks(d); if (!k) continue; n.set(k, (n.get(k) || 0) + 1); }
  for (const d of devices) if (looks(d) && n.get(looks(d)) > 1 && !uses(d).every((u) => (usual.get(u) || 0) >= n.get(looks(d)))) return true;
  return false;
}

// The same for a list that may hold the parts of one keyboard
export const oneKeyboard = (list, what, rest) => onlyOne(sameTwice(list) ? list : list.slice(0, 1), what, rest);

// The chip in front of us against a copy of a whole chip: the same one, or one
// where a write was cut off (each page is the copy's, empty, or Soul's)
export function sameChip(now, copy, ours = new Uint8Array(0), page = 2048) {
  if (!now?.length || now.length !== copy?.length) return false;
  for (let at = 0; at < now.length; at += page) {
    let mine = true, empty = true, soul = true;
    for (let i = at; i < Math.min(at + page, now.length); i++) { const b = now[i]; if (b !== copy[i]) mine = false; if (b !== 0xff) empty = false; if (b !== (ours[i] ?? 0xff)) soul = false; }
    if (!mine && !empty && !soul) return false;
  }
  return true;
}

// where: the file the program wrote and read back ("" when it could not).
// inProgram: it is in the program's own storage too. A browser's download can't
// be checked, so there the owner has to look.
export function kept({ where = "", inProgram = false, desktop = false, name = "", ask = (t) => globalThis.confirm(t) }) {
  if (inProgram || (desktop && where)) return true;
  if (!desktop && where && ask(`This browser has no room to keep the copy of your keyboard. A file was sent to your downloads: ${name || where}.\n\nIt is the only way back. Look for it now. Is it there?`)) return true;
  throw new Error(`The copy could not be kept on this PC (no room, or no access to the Documents folder), so nothing will be written to the keyboard. Make some room and save it again.`);
}

// Every box that writes shows one of these while it does
export const WRITING = ["body.flashing", ".ocprog:not(.hidden)", ...["nxprog", "kcprog", "nuphyprog", "w669prog", "sonixprog", "slprog", "probebar"].map((i) => `#${i}:not(.hidden)`),
  ...["proof", "writing", "backing"].map((s) => `.akb[data-screen="${s}"]`)].join(",");
export const isWriting = (doc = document) => !!doc.querySelector(WRITING);

export function watchWrites({ doc = document, win = window, desktop = win.soulDesktop || null, every = 300 } = {}) {
  if (win.__soulWatchesWrites) return;
  win.__soulWatchesWrites = true;
  let on = false, lock = null;
  const awake = async (v) => {
    if (desktop?.writing) return void desktop.writing(v).catch(() => {});
    try { if (v) lock = await win.navigator.wakeLock?.request("screen"); else { await lock?.release(); lock = null; } } catch { /* not allowed here */ }
  };
  const look = () => { const now = isWriting(doc); if (now !== on) { on = now; awake(now); } };
  win.setInterval(look, every);
  // The start of a write is told at once: Windows may sign out right then, and
  // only the program can say that it is busy
  if (win.MutationObserver && doc.documentElement) new win.MutationObserver(look).observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "data-screen"] });
  win.addEventListener("beforeunload", (e) => { if (isWriting(doc)) { e.preventDefault(); e.returnValue = "A keyboard is being written."; } });
}
if (typeof window !== "undefined" && typeof document !== "undefined") watchWrites();
