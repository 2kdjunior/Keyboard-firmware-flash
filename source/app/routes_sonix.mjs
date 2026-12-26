// Catalogue rows for the Sonix SN34F280 keyboards, to replace the "no" rows
// (SONIX_NOTE) in app/devices.mjs when the branches are merged. Kept in its own
// file so devices.mjs is not edited by this branch. See docs/SONIX.md.
//
// "beta": Soul features go on top of the maker's own firmware, case shut,
//         after the maker's stock file is kept (app/sonixui.mjs). Not yet run
//         on a real keyboard.
// Two stock versions have a hand-written recipe; for every other one the
// program makes it from the kept stock file (app/sonixauto.mjs), or says no.

export const SONIX_BETA_NOTE = "Soul features (Quick Stop, Multi-tap) are added to AULA's own firmware, so its Hall-effect sensing, Rapid Trigger, wireless and lighting stay as they are. The case stays shut. The chip can't hand its firmware back, so the maker's stock file is kept on this PC first and is the way back, through the same update channel. Needs stock firmware V1.53. Not yet run on a real keyboard.";
export const SONIX_RECIPE_NOTE = "Soul features (Quick Stop, Multi-tap) are added to the maker's own firmware, so its Hall-effect sensing, Rapid Trigger, wireless and lighting stay as they are. The case stays shut. Keep the maker's stock file first (its updater .exe is enough): the chip can't hand its firmware back, so that file is the way back, through the same update channel. Soul then looks for the places it needs in that file by itself; if even one of them is not clear, no Soul features are offered and nothing is changed. Not tried on a real one yet.";

// Round 4: a second recipe, written from AULA's public MINI 60 HE MAX V1.52
// updater (tools/sonix_overlay.py RECIPES, docs/SONIX.md).
export const SONIX_MAX_NOTE = "Soul features (Quick Stop, Multi-tap) are added to AULA's own firmware, so its Hall-effect sensing, Rapid Trigger and lighting stay as they are. The case stays shut. The chip can't hand its firmware back, so the maker's stock file is kept on this PC first and is the way back, through the same update channel. Needs stock firmware V1.52 (AULA's updater \"MINI 60 HE MAX_V1.52.exe\" is the stock file). Its addresses were read from that file by Soul and checked in an emulator, not by anyone on a real keyboard yet.";

export const SONIX_ROWS = [
  { vid: 0x0c45, pids: [0x80a2, 0x80b2], name: "AULA MINI 60 HE PRO (or Red Square Alumix 68 Yotei on 80A2)", chip: "Sonix SN34F280", status: "beta", note: SONIX_BETA_NOTE + " A Red Square Alumix 68 on the same ID gets features only if its stock file is AULA's V1.53." },
  { vid: 0x0c45, pids: [0x80a1], name: "AULA MINI 60 HE MAX", chip: "Sonix SN34F280", status: "beta", note: SONIX_MAX_NOTE },
  { vid: 0x0c45, pids: [0x8032], name: "AULA MINI 60 HE", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x38a6, pids: [0x2729, 0x2742], name: "AULA F75 HE", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x80b1, 0x8043], name: "AJAZZ AK820 / AK980 MAX HE (Sonix version)", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x8092], name: "Epomaker HE80", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x80b5], name: "Langtu BOOM68", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x80ac], name: "Red Square Alumix 104 Yotei", chip: "Sonix SN34F280 (most likely)", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x30fa, pids: [0x1440], name: "Fantech ATOM HE68 / HE68 Pro", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  // 3.0: SONiX SN34F280 by the vendor's own index, public stock 1.19 / 1.21 (PashOK7/HallJoy docs/current/DARK_PROJECT_FRAME83)
  { vid: 0x0c45, pids: [0x80f4], name: "Dark Project Frame 83 Grim / Fable", chip: "Sonix SN34F280", status: "beta", note: SONIX_RECIPE_NOTE },
  // Public stock 1.37 / 1.17 with the family's 0xAA/0x55 commands (HallJoy docs/current/IO_CATALOG_FIRMWARE); the chip mark was not read, the stock file has to prove it
  { vid: 0x0c45, pids: [0x0256], name: "IO Type 68 Magnetic", chip: "Sonix SN34F280 (most likely)", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x80d6], name: "IO Type 84 Magnetic", chip: "Sonix SN34F280 (most likely)", status: "beta", note: SONIX_RECIPE_NOTE },
  { vid: 0x0c45, pids: [0x7210], updater: true, name: "Sonix keyboard in update mode", chip: "Sonix SN34F280", status: "beta", note: "The chip's own update mode, shown after an update was cut off. The kept stock file (or Soul features) can be put on from here; the maker's tool can too." },
];
