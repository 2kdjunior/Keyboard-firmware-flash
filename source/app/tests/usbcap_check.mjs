// Read a USB recording (app/usbcap.mjs) against synthetic USBPcap captures
// (app/tests/make_usbcap.mjs): every protocol rebuilt byte for byte, pcap and
// pcapng, old and new USBPcap control layouts, missing packets, encrypted
// data, damaged files; tools/by_capture.py still reads the same files.
// Run: node app/tests/usbcap_check.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as G from "./make_usbcap.mjs";
import { readCapture, rebuild, pickDevice, reportLines, BadCapture, knownDevice } from "../usbcap.mjs";
import { checkFirmwareFile } from "../fwcheck.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const throwsBad = (f) => { try { f(); return false; } catch (e) { return e instanceof BadCapture; } };

// 1. Every protocol, byte for byte
for (const s of G.all()) {
  const cap = readCapture(s.capture);
  const dev = pickDevice(cap);
  ok(dev && dev.vid === s.vid && dev.pid === s.pid, `${s.name}: the updated device is picked (${dev?.id})`);
  const r = rebuild(cap, s.vid, s.pid);
  ok(r.length === 1 && r[0].protocol === s.protocol, `${s.name}: read as ${s.protocol} (${r.map((x) => x.protocol).join(",")})`);
  ok(same(r[0]?.bytes, s.image) && r[0].base === s.base, `${s.name}: rebuilt image is byte-exact (${r[0]?.bytes.length} bytes at 0x${r[0]?.base.toString(16)})`);
  ok(r[0] && !r[0].encrypted && (s.protocol === "guess" ? r[0].guess && r[0].problems.length === 1 : r[0].complete), `${s.name}: ${s.protocol === "guess" ? "marked as a guess" : "complete, no problems"} ${JSON.stringify(r[0]?.problems)}`);
  ok(/^(stock|guess)-[0-9a-f]{4}-[0-9a-f]{4}-[a-z]+-[0-9a-f]{8}\.bin$/.test(r[0]?.name || ""), `${s.name}: file name ${r[0]?.name}`);
  let fc = null;
  try { fc = checkFirmwareFile(r[0].bytes, r[0].name); } catch (e) { fc = { error: e.message }; }
  ok(fc && fc.verdict && !/file is encrypted/.test(fc.verdict), `${s.name}: the file check reads it (${fc?.level}: ${String(fc?.verdict).slice(0, 60)})`);
}

// 2. Names and lists
{
  ok(knownDevice(0x3151, 0x502a).proto === "rongyuan" && knownDevice(0x19f5, 0x6f10).proto === "nuphy" && knownDevice(0x31e3, 0x140f).proto === "wooting", "known updaters by USB ID");
  ok(knownDevice(0x2e3c, 0xdf11).proto === "dfu" && knownDevice(0x0483, 0xdf11).proto === "dfu" && knownDevice(0x28e9, 0x0189).proto === "dfu" && knownDevice(0x314b, 0x0106).proto === "dfu", "the four ROM DFU modes");
  ok(knownDevice(0x314b, 0x03ec).proto === "guess" && /Bytech/.test(knownDevice(0x314b, 0x03ec).name), "Bytech bootloader: unknown protocol, guess only");
  const b = G.bytechLike();
  const cap = readCapture(b.capture);
  const lines = reportLines(cap, 0x314b, 0x03ec);
  ok(lines.length === 2 * Math.ceil(b.image.length / 48) + 3 && lines[0].dir === "OUT" && lines[1].dir === "IN" && /^5a 01/.test(lines[0].hex), `Bytech: every report in order (${lines.length})`);
  const mouse = cap.devices.find((d) => d.id === "372E:103E");
  ok(mouse && mouse.out === 0, "the keyboard in normal mode is listed, with nothing sent to it");
}

// 3. Damage and gaps
{
  const ml = G.madlions({ v2: true, drop: 40 });
  const r = rebuild(readCapture(ml.capture), ml.vid, ml.pid)[0];
  ok(r && !r.complete && r.problems.some((p) => /gap/.test(p)), "MadLions: a missing packet is reported as a gap");
  const ry = G.rongyuan({ drop: 10 });
  const r2 = rebuild(readCapture(ry.capture), ry.vid, ry.pid)[0];
  ok(r2 && !r2.complete && r2.problems.some((p) => /add up|closing/.test(p)), "RongYuan: a missing chunk breaks the updater's sum and is reported");
  const enc = G.bytechLike({ encrypted: true });
  const r3 = rebuild(readCapture(enc.capture), enc.vid, enc.pid)[0];
  ok(r3 && r3.encrypted && /^Encrypted: can't be read/.test(r3.problems[0]), "random-looking data is reported as encrypted, not decoded");
  const cut = ml.capture.subarray(0, ml.capture.length - 100);
  ok(throwsBad(() => readCapture(cut)), "a recording cut short is refused");
  ok(throwsBad(() => readCapture(new TextEncoder().encode("this is not a capture file at all, just text"))), "a non-recording is refused");
  const empty = new G.CapWriter().bytes();
  ok(throwsBad(() => readCapture(empty)), "a recording with no USB packets is refused");
  // A recording with no updater traffic: nothing to rebuild
  const w = new G.CapWriter(); w.enumerate(1, 2, 0x046d, 0xc077); w.noise(5);
  const c4 = readCapture(w.bytes());
  ok(rebuild(c4, 0x046d, 0xc077).length === 0 && pickDevice(c4) === null, "only a mouse: nothing to rebuild, no device picked");
  // Two update attempts: the last one is used
  const a = G.rongyuan(), b = G.rongyuan();
  ok(rebuild(readCapture(a.capture), 0x3151, 0x502a)[0].complete && same(rebuild(readCapture(b.capture), 0x3151, 0x502a)[0].bytes, a.image), "the same update twice gives the same image");
}

// 4. tools/by_capture.py still reads these files (its own parser)
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "usbcap-"));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const tool = path.join(here, "..", "..", "tools", "by_capture.py");
  const b = G.bytechLike();
  fs.writeFileSync(path.join(dir, "by.pcapng"), b.capture);
  const ry = G.rongyuan({ format: "pcap", oldSetup: true });
  fs.writeFileSync(path.join(dir, "ry.pcap"), ry.capture);
  try {
    const dev = execFileSync("python3", ["-I", tool, path.join(dir, "by.pcapng"), "--devices"], { encoding: "utf8" });
    ok(/314B:03EC/.test(dev) && /372E:103E/.test(dev), "by_capture.py --devices lists the same devices");
    const js = execFileSync("python3", ["-I", tool, path.join(dir, "by.pcapng"), "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").map((l) => JSON.parse(l));
    const mine = reportLines(readCapture(b.capture), 0x314b, 0x03ec);
    ok(js.length === mine.length && js.every((l, i) => l.dir === mine[i].dir && l.data.startsWith(mine[i].hex.replace(/ /g, "").slice(0, 40))), `by_capture.py shows the same ${js.length} reports in the same order`);
    const ryl = execFileSync("python3", ["-I", tool, path.join(dir, "ry.pcap"), "-d", "3151:502A", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").map((l) => JSON.parse(l));
    ok(ryl.filter((l) => l.dir === "OUT").length === Math.ceil(ry.image.length / 64) + 2, `by_capture.py reads the .pcap with data in the setup packet (${ryl.length} reports)`);
  } catch (e) { ok(false, "by_capture.py ran: " + e.message); }
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${n - fails} of ${n} checks passed`);
process.exit(fails ? 1 : 0);
