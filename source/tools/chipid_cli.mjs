#!/usr/bin/env node
// Chip fingerprint from the command line: runs Soul HE's own app/chipid.mjs
// on one or more files and prints what it finds. Read-only: it only reads
// the files, never runs them and never talks to a keyboard.
//
//   node tools/chipid_cli.mjs <file> [more files]        plain lines
//   node tools/chipid_cli.mjs --json <file> [...]         one JSON object per file
//   node tools/chipid_cli.mjs --at 0x1000 <file>          look from this file offset on
//
// Use it on stock firmware files and updater packages (after unpacking them
// as data) to learn the architecture, the link address and the chip family.
import fs from "node:fs";
import crypto from "node:crypto";
import { fingerprint, chipLines, chipPhrase, hex8 } from "../app/chipid.mjs";

const args = process.argv.slice(2);
let json = false, at = 0;
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") json = true;
  else if (args[i] === "--at") at = Number(args[++i]);
  else if (args[i] === "-h" || args[i] === "--help") { console.log("usage: node tools/chipid_cli.mjs [--json] [--at OFFSET] FILE..."); process.exit(0); }
  else files.push(args[i]);
}
if (!files.length) { console.error("usage: node tools/chipid_cli.mjs [--json] [--at OFFSET] FILE..."); process.exit(2); }

let bad = 0;
for (const f of files) {
  let bytes;
  try { bytes = new Uint8Array(fs.readFileSync(f)); } catch (e) { console.error(`${f}: ${e.message}`); bad++; continue; }
  if (at) bytes = bytes.subarray(at);
  const sha = crypto.createHash("sha256").update(bytes).digest("hex");
  const r = fingerprint(bytes, { name: f });
  if (json) {
    const out = { file: f, sha256: sha, size: r.size, wrapper: r.wrapper, arch: r.arch, archText: r.archText, base: r.base != null ? hex8(r.base) : null,
      sp: r.sp != null ? hex8(r.sp) : null, reset: r.reset != null ? hex8(r.reset) : null, bootloaderKB: r.bootloaderKB, family: r.family, vendor: r.vendor,
      familyText: r.familyText, confidence: r.confidence, phrase: chipPhrase(r), container: r.container || null, secondSignals: r.secondSignals || [],
      scores: Object.fromEntries(Object.entries(r.scores).filter(([, s]) => s.score > 0).map(([k, s]) => [k, `${s.score}/${s.of} ${s.hits.join(",")}`])),
      strings: r.strings, usb: r.usb.map((d) => `${d.vid.toString(16).padStart(4, "0")}:${d.pid.toString(16).padStart(4, "0")}`), notes: r.notes };
    console.log(JSON.stringify(out));
  } else {
    console.log(`== ${f}  (${bytes.length} bytes, sha256 ${sha.slice(0, 16)}...)`);
    for (const l of chipLines(r)) console.log("  " + l);
    const sc = Object.entries(r.scores).filter(([, s]) => s.score > 0).map(([k, s]) => `${k} ${s.score}/${s.of}`).join(", ");
    if (sc) console.log(`  Scores: ${sc}`);
    console.log(`  In short: ${chipPhrase(r) || r.arch}`);
  }
}
process.exit(bad ? 1 : 0);
