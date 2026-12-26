// Records the USB traffic of a maker's Windows updater (an .exe) with USBPcap,
// the free capture driver Wireshark uses. This program does not come with it:
// it is a driver, and its owner decides about drivers. When it is installed,
// this runs it for them: one question from Windows (administrator), then every
// USB port hub is recorded until Stop, and the recording is cleaned
// (pcapfilter.js) before it is kept.
//
// USBPcap (github.com/desowin/usbpcap): the driver is GPL-2.0, its command
// line program USBPcapCMD.exe BSD-2-Clause. How USBPcapCMD works (its cmd.c,
// 1.5.4.0): `--extcap-interfaces` lists the hubs without administrator rights;
// `-d \\.\USBPcapN -o file -A --inject-descriptors` records everything on a
// hub, with the IDs of what is already plugged in, and needs administrator
// rights (started without them it asks for them itself, once per hub). It has
// no stop command of its own that works from outside (only "q" in its own
// console window) and Wireshark ends it by ending the process, so a small
// PowerShell script, run once as administrator, starts one per hub, waits for
// a file called "stop", and ends them. An ordinary program can't end an
// administrator's.
//
// Why every hub: which one the keyboard is on can only be read by opening
// them, and the files can't be read while they are written. The cleaning
// keeps the keyboard's hub and throws the others away.
const path = require("node:path");
const nodeFs = require("node:fs");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { filterCapture } = require("./pcapfilter");

const PAGE = "https://desowin.org/usbpcap/";
const INSTALLER = "https://github.com/desowin/usbpcap/releases/latest";
const MAX_MINUTES = 20, MAX_BYTES = 1024 * 1024 * 1024;

// USBPcapCMD.exe on this PC, only from Program Files: it is started as
// administrator, so a copy in a folder anyone can write to is not used
function findUsbPcap({ env = process.env, fs = nodeFs, platform = process.platform } = {}) {
  if (platform !== "win32") return null;
  const homes = [env.ProgramW6432, env.ProgramFiles, env["ProgramFiles(x86)"]].filter(Boolean);
  for (const h of new Set(homes)) for (const p of ["USBPcap\\USBPcapCMD.exe", "Wireshark\\extcap\\USBPcapCMD.exe", "Wireshark\\extcap\\wireshark\\USBPcapCMD.exe"]) {
    const f = path.win32.join(h, p);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// "interface {value=\\.\USBPcap1}{display=USBPcap1}" lines -> ["\\.\USBPcap1", ...]
const parseHubs = (text) => [...String(text).matchAll(/^interface \{value=(\\\\\.\\USBPcap\d+)\}/gm)].map((m) => m[1]);

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";      // a PowerShell string
const encoded = (script) => Buffer.from(script, "utf16le").toString("base64");

// The administrator's part. It gets its text on its command line (not from a
// file another program could change) and does only this.
function captureScript({ exe, hubs, dir, parent, minutes = MAX_MINUTES, maxBytes = MAX_BYTES }) {
  return [
    "$ErrorActionPreference = 'Stop'",
    `$dir = ${q(dir)}`,
    "$all = @()",
    "try {",
    `  $n = 0; foreach ($hub in @(${hubs.map(q).join(",")})) {`,
    "    $n++",
    `    $a = '-d ' + $hub + ' -o "' + $dir + '\\hub' + $n + '.pcap" -b 8388608 -A --inject-descriptors'`,
    `    $all += Start-Process -FilePath ${q(exe)} -ArgumentList $a -WindowStyle Hidden -PassThru`,
    "  }",
    "  Start-Sleep -Milliseconds 700",
    "  if (@($all | Where-Object { -not $_.HasExited }).Count -eq 0) { throw 'USBPcap stopped by itself' }",
    "  Set-Content -Path ($dir + '\\started') -Value $all.Count",
    `  $end = (Get-Date).AddMinutes(${minutes})`,
    `  while (-not (Test-Path ($dir + '\\stop')) -and (Get-Date) -lt $end -and (Get-Process -Id ${parent | 0} -ErrorAction SilentlyContinue)) {`,
    "    Start-Sleep -Milliseconds 300",
    "    $sum = 0; foreach ($f in [IO.Directory]::GetFiles($dir, '*.pcap')) { $sum += (New-Object IO.FileInfo $f).Length }",
    `    if ($sum -gt ${maxBytes}) { break }`,
    "  }",
    "  Start-Sleep -Milliseconds 800",
    "} catch { Set-Content -Path ($dir + '\\failed') -Value $_.Exception.Message }",
    "finally {",
    "  foreach ($p in $all) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }",
    "  Start-Sleep -Milliseconds 300",
    "  Set-Content -Path ($dir + '\\finished') -Value 1",
    // Soul HE has gone: nobody will clean this recording, so none of it stays
    `  if ((Test-Path ($dir + '\\discard')) -or -not (Get-Process -Id ${parent | 0} -ErrorAction SilentlyContinue)) { Remove-Item -Path $dir -Recurse -Force -ErrorAction SilentlyContinue }`,
    "}",
  ].join("\n");
}

class UsbRecorder {
  constructor({ fs = nodeFs, env = process.env, platform = process.platform, exec = execFile, tmp = os.tmpdir(), pid = process.pid, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), limits = {} } = {}) {
    Object.assign(this, { fs, env, platform, exec, tmp, pid, sleep });
    this.wait = { start: 90000, stop: 15000, ...limits };
    this.dir = null;
  }
  get on() { return !!this.dir; }
  powershell() { return path.win32.join(this.env.SystemRoot || "C:\\Windows", "System32\\WindowsPowerShell\\v1.0\\powershell.exe"); }
  run(file, args, timeout) {
    return new Promise((res) => this.exec(file, args, { windowsHide: true, timeout, maxBuffer: 1 << 20 }, (err, stdout, stderr) => res({ ok: !err, out: String(stdout || ""), err: String(stderr || err?.message || "") })));
  }
  async status() {
    if (this.platform !== "win32") return { ok: false, why: "windows", page: INSTALLER };
    const exe = findUsbPcap(this);
    if (!exe) return { ok: false, why: "missing", page: INSTALLER };
    const r = await this.run(exe, ["--extcap-interfaces"], 8000);
    const hubs = parseHubs(r.out);
    return hubs.length ? { ok: true, exe, hubs } : { ok: false, why: "restart", page: INSTALLER };
  }
  async start() {
    if (this.on) throw new Error("A recording is running. Stop it first.");
    const s = await this.status();
    if (!s.ok) return s;
    const dir = this.dir = this.fs.mkdtempSync(path.join(this.tmp, "soulhe-usb-"));
    const has = (n) => this.fs.existsSync(path.join(dir, n));
    const inner = encoded(captureScript({ exe: s.exe, hubs: s.hubs, dir, parent: this.pid }));
    const ps = this.powershell();
    const outer = `Start-Process -FilePath ${q(ps)} -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${inner}' -Verb RunAs -WindowStyle Hidden`;
    const r = await this.run(ps, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(outer)], this.wait.start);
    const no = (why, note) => { this.clear(); return { ok: false, why, note }; };
    if (!r.ok) return no("refused", "Windows did not let the recording start. Press Yes when it asks.");
    for (let ms = 0; ms < 20000 && !has("started"); ms += 100) {
      if (has("finished")) return no("failed", "USBPcap could not start. Restart the PC, then try again.");
      await this.sleep(100);
    }
    if (!has("started")) { this.touch("stop"); return no("failed", "USBPcap could not start. Restart the PC, then try again."); }
    return { ok: true, hubs: s.hubs.length };
  }
  touch(name) { try { this.fs.writeFileSync(path.join(this.dir, name), "1"); } catch { /* gone */ } }
  // Stop, clean and hand over: { pcap, devices, kept, left }
  async stop(want = {}) {
    if (!this.on) return null;
    this.touch("stop");
    for (let ms = 0; ms < this.wait.stop && !this.fs.existsSync(path.join(this.dir, "finished")); ms += 100) await this.sleep(100);
    try {
      const files = this.fs.readdirSync(this.dir).filter((f) => f.endsWith(".pcap")).sort();
      return filterCapture(files.map((f) => this.fs.readFileSync(path.join(this.dir, f))), want);
    } finally { this.clear(); }
  }
  // Leaving the program: the administrator's part ends and deletes what it has
  quit() { if (this.on) { this.touch("discard"); this.touch("stop"); } }
  clear() {
    const d = this.dir;
    this.dir = null;
    if (!d) return;
    const rm = (n) => { try { this.fs.rmSync(d, { recursive: true, force: true }); } catch { if (n) setTimeout(() => rm(n - 1), 2000).unref?.(); } };
    if (this.fs.existsSync(path.join(d, "finished"))) rm(3);
    else setTimeout(() => rm(3), 5000).unref?.();
  }
}

module.exports = { UsbRecorder, findUsbPcap, parseHubs, captureScript, encoded, PAGE, INSTALLER };
