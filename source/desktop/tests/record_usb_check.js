// Recording a maker's Windows program with USBPcap, on Linux with stand-ins:
// the cleaning of a capture (pcapfilter.js) on made-up USBPcap recordings of
// every updater app/usbcap.mjs knows, with a mouse, typing, a USB stick and a
// second hub in them; finding USBPcap; and the start and stop with a pretend
// PowerShell that checks the script it is given.
//   node desktop/tests/record_usb_check.js
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { filterCapture, hidParts } = require("../pcapfilter");
const { UsbRecorder, findUsbPcap, parseHubs, captureScript } = require("../usbrec");

let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
// A keyboard: a plain keyboard part (0x81), an all-keys part with media keys (0x83) and the maker's part (0x82 / 0x02)
const CONFIG = Uint8Array.from([9, 2, 91, 0, 3, 1, 0, 0xa0, 50,
  9, 4, 0, 0, 1, 3, 1, 1, 0, 9, 0x21, 0x11, 1, 0, 1, 0x22, 63, 0, 7, 5, 0x81, 3, 8, 0, 1,
  9, 4, 1, 0, 1, 3, 0, 0, 0, 9, 0x21, 0x11, 1, 0, 1, 0x22, 63, 0, 7, 5, 0x83, 3, 32, 0, 1,
  9, 4, 2, 0, 2, 3, 0, 0, 0, 9, 0x21, 0x11, 1, 0, 1, 0x22, 34, 0, 7, 5, 0x82, 3, 64, 0, 1, 7, 5, 0x02, 3, 64, 0, 1]);
const STICK = Uint8Array.from([9, 2, 32, 0, 1, 1, 0, 0x80, 50, 9, 4, 0, 0, 2, 8, 6, 80, 0, 7, 5, 0x81, 2, 0, 2, 0, 7, 5, 0x02, 2, 0, 2, 0]);
const KEYS = [0, 0, 0x13, 0x04, 0x16, 0x16];     // "pass" typed

(async () => {
  const cap = await import("../../app/tests/make_usbcap.mjs");
  const { readCapture, rebuild } = await import("../../app/usbcap.mjs");
  const hubOf = (f) => { const w = new cap.CapWriter({ format: "pcap" }); f(w); return Buffer.from(w.bytes()); };
  const has = (buf, bytes) => buf.includes(Buffer.from(bytes));

  // 1. A whole evening on one hub: typing, a mouse, a USB stick, then the update
  const img = cap.makeImage(6000, { reset: 0x080101c1, seed: 9 });
  const pk = (i) => Uint8Array.from([0xaa, i & 255, i >> 8, ...img.subarray(i * 60, i * 60 + 60), ...new Array(Math.max(0, 60 - img.subarray(i * 60, i * 60 + 60).length)).fill(0), 1]);
  const hub1 = hubOf((w) => {
    w.enumerate(1, 2, 0x046d, 0xc077, { config: Uint8Array.from([9, 2, 34, 0, 1, 1, 0, 0xa0, 50, 9, 4, 0, 0, 1, 3, 1, 2, 0, 9, 0x21, 0x11, 1, 0, 1, 0x22, 52, 0, 7, 5, 0x81, 3, 4, 0, 10]) });
    w.enumerate(1, 5, 0x373b, 0x105c, { config: CONFIG });
    w.enumerate(1, 7, 0x0781, 0x5567, { config: STICK });
    w.noise(5);
    w.intIn(1, 5, 0x81, KEYS); w.intIn(1, 5, 0x83, [6, ...KEYS]);
    w.raw({ info: 0, bus: 1, dev: 7, ep: 2, xfer: 3, data: Buffer.from("my private letter".repeat(400)), irp: w.nextIrp() });
    w.setReport(1, 5, 2, 0, [2], 0);                                // caps lock light: not a talk with the part
    for (let i = 0; i < 3; i++) { w.intOut(1, 5, 0x02, pk(i)); w.intIn(1, 5, 0x82, [0x55, i, 9, 9, 9, 9, 9, 9]); }
    w.t += 3_000_000;
    w.enumerate(1, 9, 0x314b, 0x03ec);                              // the update mode: another maker's USB ID
    for (let i = 0; i < 100; i++) { w.intOut(1, 9, 0x01, pk(i)); w.intIn(1, 9, 0x81, [0xaa, 0]); }
    w.enumerate(1, 10, 0x0781, 0x5567, { config: STICK });           // the stick, put in while recording
    w.raw({ info: 0, bus: 1, dev: 10, ep: 2, xfer: 3, data: Buffer.from("another letter".repeat(300)), irp: w.nextIrp() });
    w.enumerate(1, 11, 0x373b, 0x105c, { config: CONFIG });
    w.control(1, 11, [0x81, 6, 0, 0x22, 1, 0, 40, 0], null, Uint8Array.from([0x05, 1, 0x09, 6, 0xa1, 1, 0x85, 6, 0x05, 7, 0x75, 8, 0x95, 6, 0x81, 0, 0xc0]));
    w.intIn(1, 11, 0x83, [6, ...KEYS]);
  });
  const hub2 = hubOf((w) => { w.enumerate(2, 3, 0x1111, 0x2222); w.t += 2_000_000; w.enumerate(2, 4, 0x3333, 0x4444, { config: CONFIG }); for (let i = 0; i < 90; i++) w.intOut(2, 4, 2, pk(i)); });
  ok(has(hub1, KEYS) && has(hub1, "my private") && has(hub1, "another letter"), "(the raw capture has the typing and the letters in it)");
  const f = filterCapture([hub1, hub2], { vid: 0x373b, pid: 0x105c });
  const ids = f.devices.map((d) => d.vid.toString(16) + ":" + d.pid.toString(16)).join();
  ok(ids === "373b:105c,314b:3ec,373b:105c", "kept: the keyboard, its update mode, the keyboard back", ids);
  ok(!has(f.pcap, KEYS), "what was typed is gone (plain part, all-keys part, and after the restart)");
  ok(!has(f.pcap, "my private") && !has(f.pcap, "another letter"), "so is a USB stick's traffic, also one put in while recording");
  const back = readCapture(new Uint8Array(f.pcap));
  const outs = (vid) => back.transfers.filter((t) => t.vid === vid && t.dir === "out" && t.type === "interrupt");
  ok(outs(0x314b).length === 100 && outs(0x314b).every((t, i) => Buffer.from(t.data).equals(Buffer.from(pk(i)))), "every packet of the update is there, byte for byte, in order");
  ok(outs(0x373b).length === 3 && back.transfers.filter((t) => t.vid === 0x373b && t.ep === 0x82).length === 3, "and the talk with the keyboard's own settings part");
  ok(filterCapture([hub1, hub2]).devices.map((d) => d.vid).includes(0x314b), "without the keyboard's ID the updated device is found by what was sent to it");

  // 2. Every updater app/usbcap.mjs knows: the cleaned recording rebuilds the same file
  const bad = [];
  const toPcap = (bytes) => { const w = new cap.CapWriter({ format: "pcap" }); for (const p of require_packets(bytes)) w.pk.push(p); return Buffer.from(w.bytes()); };
  const { packets } = await import("../../app/usbcap.mjs");
  const require_packets = (b) => packets(b).map((p) => ({ t: Math.round(p.t * 1e6), data: p.data }));
  const list = cap.all();
  for (const s of list) {
    const c = filterCapture([toPcap(s.capture)], { vid: s.vid, pid: s.pid });
    const [a] = rebuild(readCapture(s.capture), s.vid, s.pid), [b] = rebuild(readCapture(new Uint8Array(c.pcap)), s.vid, s.pid);
    if (!a || !b || a.base !== b.base || !Buffer.from(a.bytes).equals(Buffer.from(b.bytes)) || a.problems.join() !== b.problems.join()) bad.push(s.name);
  }
  ok(!bad.length && list.length > 8, `${list.length} makers' updates rebuild the same from the cleaned recording`, bad.join());
  ok(filterCapture([hub1.subarray(0, hub1.length - 7), Buffer.alloc(3), Buffer.alloc(0)], { vid: 0x373b }).devices.length === 3, "a capture cut off at the end is still read");
  const parts = hidParts(Uint8Array.from([0x05, 1, 0x09, 6, 0xa1, 1, 0x85, 1, 0x81, 0, 0xc0, 0x06, 0, 0xff, 0x09, 1, 0xa1, 1, 0x85, 4, 0x81, 0, 0x91, 0, 0xc0]));
  ok(parts.length === 2 && parts[0].usage === 6 && parts[0].ids.has(1) && parts[1].page === 0xff00 && parts[1].ids.has(4), "reads a report descriptor's parts");

  // 3. Finding USBPcap, only where an administrator installed it
  const env = { ProgramFiles: "C:\\Program Files", SystemRoot: "C:\\Windows" };
  const EXE = "C:\\Program Files\\USBPcap\\USBPcapCMD.exe";
  const only = (p) => ({ existsSync: (x) => x === p });
  ok(findUsbPcap({ env, platform: "win32", fs: only(EXE) }) === EXE && findUsbPcap({ env, platform: "win32", fs: only("C:\\Users\\x\\USBPcapCMD.exe") }) === null, "USBPcap is looked for in Program Files only");
  ok(parseHubs("extcap {version=1.5.4.0}{help=x}\r\ninterface {value=\\\\.\\USBPcap1}{display=USBPcap1}\r\ninterface {value=\\\\.\\USBPcap2}{display=USBPcap2}\r\n").join() === "\\\\.\\USBPcap1,\\\\.\\USBPcap2", "lists the hubs");

  // 4. Start and stop, with a pretend Windows
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "record usb'"));
  let script = null, asked = 0, yes = true;
  const ffs = { ...fs, existsSync: (p) => p === EXE || fs.existsSync(p) };
  const exec = (file, args, opts, cb) => {
    if (file === EXE) return cb(null, "interface {value=\\\\.\\USBPcap1}{display=USBPcap1}\ninterface {value=\\\\.\\USBPcap2}{display=USBPcap2}\n", "");
    asked++;
    const outer = Buffer.from(args.at(-1), "base64").toString("utf16le");
    if (!yes) return cb(new Error("The operation was canceled by the user."), "", "");
    script = Buffer.from(/-EncodedCommand ([\w+/=]+)'/.exec(outer)[1], "base64").toString("utf16le");
    ok(file === "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" && /-Verb RunAs/.test(outer) && args.at(-1).length < 30000, "asks Windows once for permission, with Windows' own PowerShell");
    const dir = /\$dir = '((?:[^']|'')+)'/.exec(script)[1].replace(/''/g, "'");
    fs.writeFileSync(path.join(dir, "started"), "2");
    const t = setInterval(() => { if (!fs.existsSync(path.join(dir, "stop"))) return; clearInterval(t); fs.writeFileSync(path.join(dir, "hub1.pcap"), hub1); fs.writeFileSync(path.join(dir, "hub2.pcap"), hub2); fs.writeFileSync(path.join(dir, "finished"), "1"); }, 20);
    cb(null, "", "");
  };
  const u = new UsbRecorder({ fs: ffs, env, platform: "win32", exec, tmp, sleep: (ms) => new Promise((r) => setTimeout(r, ms / 10)) });
  const st = await u.start();
  ok(st.ok && st.hubs === 2 && u.on && asked === 1, "starts on both hubs");
  ok(script.includes(`-FilePath '${EXE}'`) && script.includes("'\\\\.\\USBPcap1','\\\\.\\USBPcap2'") && script.includes("-A --inject-descriptors") && /Stop-Process/.test(script) && script.includes(`Get-Process -Id ${process.pid}`), "the script records everything on every hub, and ends by itself if Soul HE goes");
  ok((script.match(/[{]/g) || []).length === (script.match(/[}]/g) || []).length && (script.match(/\(/g) || []).length === (script.match(/\)/g) || []).length, "its brackets close");
  const r = await u.stop({ vid: 0x373b, pid: 0x105c });
  ok(r.devices.length === 3 && !has(r.pcap, KEYS) && !u.on, "Stop gives the cleaned recording");
  ok(!fs.readdirSync(tmp).length, "and the raw one is deleted");
  yes = false;
  const no = await u.start();
  ok(!no.ok && no.why === "refused" && !u.on, "No to Windows' question: nothing runs, and it says so");
  ok((await new UsbRecorder({ fs: { existsSync: () => false }, env, platform: "win32" }).status()).why === "missing", "no USBPcap: says it is missing");
  ok((await new UsbRecorder({ fs: ffs, env, platform: "win32", exec: (f, a, o, cb) => cb(null, "", "") }).status()).why === "restart", "installed but not running: asks for a restart");
  fs.rmSync(tmp, { recursive: true, force: true });
  if (process.env.SHOW) console.log(captureScript({ exe: EXE, hubs: ["\\\\.\\USBPcap1"], dir: "C:\\Users\\a b\\Temp\\x", parent: 4 }));
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
