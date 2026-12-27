// Round 4 (stockcfg): which catalogue rows can have their settings changed on
// the STOCK firmware, with no flashing (app/stockcfg/, docs/STOCK-SETTINGS.md).
// Adds a field to existing rows only; install status never changes.
//   stockcfg "rongyuan"        RongYuan RY5088 boards: the model number (0x8F)
//                              still decides, but most models answer yes
//   stockcfg "rongyuan-check"  rows that mix chips (YiChip, WCH CH58x, any
//                              model on a whole vendor ID): decided by model number
//   stockcfg "aula"            AULA MINI 60 HE PRO (0C45:80A2 / 80B2)
//   stockcfg "drunkdeer"       DrunkDeer boards (the older ones can't be read
//                              back: the owner is asked before the first write)
//   stockcfg "madlions"        the 54 MadLions boards on OpenMAD's list
// app/devices.mjs imports this file.
import { PIDS as MADLIONS_PIDS } from "./stockcfg/madlions.mjs";

export const STOCKCFG_TEXT = {
  rongyuan: "Soul HE can change its settings without flashing: actuation, Rapid Trigger, Snap Tap, polling rate and profile, on the stock firmware (beta, box \"Change its settings, no flashing\" on this page).",
  "rongyuan-check": "Soul HE may be able to change its settings without flashing (beta): the box \"Change its settings, no flashing\" on this page checks its model number first.",
  aula: "Soul HE can change its settings without flashing: actuation, Rapid Trigger, polling rate and dead zones, on the stock firmware (beta, box \"Change its settings, no flashing\" on this page).",
  drunkdeer: "Soul HE can change its settings without flashing: actuation and Rapid Trigger for each key, on the stock firmware (box \"Change its settings, no flashing\" on this page). Not tried on a real one yet.",
  madlions: "Soul HE can change its settings without flashing: actuation and Rapid Trigger for each key, on the stock firmware (box \"Change its settings, no flashing\" on this page). Not tried on a real one yet.",
};

// Vendor IDs under which RongYuan Hall effect boards are listed
const RY_VIDS = new Set([0x3151, 0x39ab, 0x38ee, 0x374a, 0x379a, 0x046a, 0x0db0, 0x391d, 0x38a9, 0x39a8, 0x3984, 0x0984, 0x14a5, 0x2ea8, 0x3299, 0x331a, 0x54ab]);

export function stockcfgFor(row) {
  if (!row || row.updater) return null;   // in update mode the settings channel is gone
  if (row.vid === 0x352d) return "drunkdeer";
  if (row.vid === 0x373b) return MADLIONS_PIDS.includes(row.pid) ? "madlions" : null;
  if (row.vid === 0x0c45) return row.pids?.includes(0x80a2) && row.pids?.includes(0x80b2) ? "aula" : null;
  if (!RY_VIDS.has(row.vid)) return null;
  if (/not Hall/i.test(row.chip || "")) return null;
  const text = `${row.name || ""} ${row.chip || ""}`;
  if (!/RongYuan|RY5088/i.test(text)) return null;
  if (row.pids && /RY5088/.test(row.chip || "")) return "rongyuan";
  return "rongyuan-check";
}
