// The small Soul images (fw/include/soul_small.h, docs/ANY-CHIP.md) leave some
// features out. INFO says which (protocol.mjs soulInfo().leftOut), and the
// program does not show them for that keyboard.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
export const LEFT = { GAMEPAD: 1, TRICKS: 2, LOWEST: 4, NEIGHBOURS: 8, EXTRAS: 16, OLD_FINDER: 32, FINDER: 64 };
const WORD = { TRICKS: "tricks", LOWEST: "lowest", NEIGHBOURS: "neighbours", EXTRAS: "extras" };
// What goes with each of them on the page
const GONE = {
  tricks: ["#cardfp"],
  lowest: ['[data-tab="lowest"]', "#pr-low", "#lpbox", "#adjbox"],
  neighbours: ["#gd-neighbour"],
  extras: ["#cardqs", "#cardmt", "#gd-misclick"],
};
// (4.0: the full Soul for the N32G43x leaves only the gamepad out)
export const padNote = "This keyboard's Soul has no gamepad: its chip has no room for it beside everything else.";
export const smallNote = "This keyboard runs the small Soul, because its chip or its maker's updater has no room for the full one. Some features are left out: lights, the gamepad, macros, full press, Quick Stop, Multi-tap and Lowest point mode.";

// Soul AT32 on chips with no room for everything comes as two files
// (devices.mjs `setup`). Which one is this?
//   "setup"     it has the key finder; no gamepad, no macros, no Lowest point mode
//   "everyday"  everything but the key finder
//   "whole"     one file with both: RongYuan, and every release before there were two
export const soulPart = (bits) => (bits & LEFT.FINDER ? "everyday" : (bits & 7) === 7 ? "setup" : "whole");
export const setupNote = "This keyboard still has the setup version of Soul, which finds the keys. The gamepad, macros, full press, Quick Stop, Multi-tap and Lowest point mode come with the full Soul: it goes on with one press, and your keys and settings stay.";

export const leftWords = (bits) => Object.entries(WORD).filter(([k]) => bits & LEFT[k]).map(([, w]) => w);

/** Hides what this keyboard's Soul does not have; 0 shows everything again */
export function showSmall(bits, doc = globalThis.document) {
  if (!doc) return;
  if (!doc.getElementById("smallcss")) {
    const st = doc.createElement("style");
    st.id = "smallcss";
    st.textContent = Object.entries(GONE).map(([w, list]) => `${list.map((s) => `html[data-left~="${w}"] ${s}`).join(", ")} { display:none !important; }`).join("\n");
    doc.head.appendChild(st);
  }
  doc.documentElement.dataset.left = leftWords(bits).join(" ");
}
