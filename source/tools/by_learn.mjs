#!/usr/bin/env node
// Learn how the maker's updater writes a Bytech "BY" board (GEEHY_USB_V2,
// update mode 314B:03EC) from ONE USBPcap recording of it writing the
// owner's own stock firmware.bin (docs/BYTECH.md, "Recording one update").
//
//   node tools/by_learn.mjs update.pcapng firmware.bin [-o template.json]
//
// Prints what it found, in plain words, and whether the template rebuilds
// every frame of the recording byte for byte. Reads files only: it never
// talks to a USB device. The template is research material: nothing in the
// app writes with it (app/bytech_iap.mjs, writeWithTemplate needs
// { research: true }).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { readFileSync, writeFileSync } from "node:fs";
import { readCapture } from "../app/usbcap.mjs";
import { eventsFromCapture, learn, describe } from "../app/bytech_iap.mjs";

const args = process.argv.slice(2);
const o = args.indexOf("-o");
const out = o >= 0 ? args.splice(o, 2)[1] : null;
const [capFile, stockFile] = args;
if (!capFile || !stockFile) {
  console.error("usage: node tools/by_learn.mjs update.pcapng firmware.bin [-o template.json]");
  process.exit(2);
}
const cap = readCapture(new Uint8Array(readFileSync(capFile)));
const events = eventsFromCapture(cap);
if (!events.length) {
  console.error("No frames to the BY update mode (314B:03EC) in this recording. Devices seen:");
  for (const d of cap.devices) console.error(`  ${d.id}  ${d.out} out / ${d.in} in  ${d.name || ""}`);
  process.exit(1);
}
// the board in normal mode: the 372E device that got frames just before
const normalDev = cap.devices.find((d) => d.vid === 0x372e && d.out > 0);
const normal = normalDev ? eventsFromCapture(cap, { vid: normalDev.vid, pid: normalDev.pid }) : null;
try {
  const tpl = learn(events, new Uint8Array(readFileSync(stockFile)), { normal, normalId: normalDev?.id || null });
  console.log(describe(tpl));
  console.log(`\nThe template rebuilds all ${tpl.check.frames} recorded frames byte for byte.`);
  if (out) { writeFileSync(out, JSON.stringify(tpl, null, 1)); console.log(`Saved ${out}`); }
} catch (e) {
  console.error(`Could not learn the protocol: ${e.message}`);
  process.exit(1);
}
