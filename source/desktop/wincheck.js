// "Windows check" (2.10): Windows settings that cost a keyboard taps or time.
// Read-only until the user presses a Fix button; every fix has an Undo.
//   filterkeys  Filter Keys switched on (Bounce Keys drops a re-press inside
//               its bounce time: it eats Rapid Trigger re-taps; Slow Keys
//               delays every press). Fix: turned off live through
//               SystemParametersInfo(SPI_SETFILTERKEYS); Undo puts the saved
//               values back.
//   filters     Keyboard class filter drivers besides Windows' own kbdclass
//               (UpperFilters of the keyboard class): in every keyboard's
//               path. Reported and named, never removed here (a wrong edit
//               leaves Windows with no keyboard).
//   hub         The Soul keyboard (USB 1209:0001) plugged in behind a hub.
//               Advice only: a port on the back of the PC.
// Runs reg.exe and PowerShell from the Electron main process (no native
// modules). The parsers are plain functions, tested on sample outputs
// (desktop/tests/wincheck_check.js).

const KB_CLASS = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e96b-e325-11ce-bfc1-08002be10318}";
const FK_KEY = "HKCU\\Control Panel\\Accessibility\\Keyboard Response";
const FKF_FILTERKEYSON = 0x1;

// Known keyboard filter drivers -> what installs them
const KNOWN_FILTERS = {
  keyboard: "Interception (a key remapping driver)",
  kbfiltr: "a keyboard filter sample driver (often left by remapping tools)",
  razerkbd: "Razer Synapse",
  lgbusenum: "Logitech software",
  corsairkb: "Corsair iCUE",
  synkbdfilter: "Synaptics touchpad software",
  hidguardian: "HidGuardian (game controller tools)",
};

// reg.exe query output -> { name: { type, value } } (value: string, number
// for REG_DWORD, string[] for REG_MULTI_SZ)
function parseRegQuery(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^\s{2,}(\S(?:.*?\S)?)\s{2,}(REG_\w+)\s{2,}(.*?)\s*$/.exec(raw) || /^\s{2,}(\S(?:.*?\S)?)\s{2,}(REG_\w+)\s*$/.exec(raw);
    if (!m) continue;
    const [, name, type, v = ""] = m;
    let value = v;
    if (type === "REG_DWORD" || type === "REG_QWORD") value = Number.parseInt(v, 16);
    else if (type === "REG_MULTI_SZ") value = v ? v.split("\\0").filter(Boolean) : [];
    out[name] = { type, value };
  }
  return out;
}

// The Keyboard Response key -> the Filter Keys state
function parseFilterKeys(text) {
  const r = parseRegQuery(text);
  const num = (n) => { const v = r[n]?.value; const x = typeof v === "number" ? v : Number.parseInt(v ?? "", 10); return Number.isFinite(x) ? x : 0; };
  const flags = num("Flags");
  const st = { flags, on: !!(flags & FKF_FILTERKEYSON), bounceMs: num("BounceTime"), delayMs: num("DelayBeforeAcceptance"),
    repeatMs: num("AutoRepeatRate"), waitMs: num("AutoRepeatDelay"), found: "Flags" in r };
  return st;
}

function checkFilterKeys(st) {
  if (!st.found) return { id: "filterkeys", state: "unknown", title: "Filter Keys", text: "Couldn't read the Filter Keys setting." };
  if (!st.on) return { id: "filterkeys", state: "ok", title: "Filter Keys", text: "Filter Keys is off. Every quick re-press reaches the game." };
  const what = [];
  if (st.bounceMs) what.push(`it ignores a key pressed again within ${st.bounceMs} ms (Bounce Keys): that eats Rapid Trigger re-taps`);
  if (st.delayMs) what.push(`it waits ${st.delayMs} ms before taking any press (Slow Keys)`);
  if (!what.length) what.push("it can start ignoring quick re-presses at any time");
  return { id: "filterkeys", state: "bad", title: "Filter Keys", fix: true,
    text: `Filter Keys is switched on: ${what.join(", and ")}. Holding the right Shift key for 8 seconds turns it on without asking.`,
    fixText: "Turn Filter Keys off (now and after a restart). Undo puts it back as it was." };
}

// UpperFilters of the keyboard class -> the extra drivers
function parseUpperFilters(text) {
  const r = parseRegQuery(text);
  const v = r.UpperFilters?.value;
  return Array.isArray(v) ? v : typeof v === "string" && v ? [v] : null;
}

function checkFilters(list) {
  if (!list) return { id: "filters", state: "unknown", title: "Keyboard filter drivers", text: "Couldn't read the keyboard filter drivers." };
  const extra = list.filter((f) => f.toLowerCase() !== "kbdclass");
  if (!extra.length) return { id: "filters", state: "ok", title: "Keyboard filter drivers", text: "Only Windows' own keyboard driver is in the way. Nothing else sees your key presses first." };
  const named = extra.map((f) => `${f}${KNOWN_FILTERS[f.toLowerCase()] ? ` (${KNOWN_FILTERS[f.toLowerCase()]})` : ""}`);
  return { id: "filters", state: "warn", title: "Keyboard filter drivers", extra,
    text: `Another driver sits between every keyboard and Windows: ${named.join(", ")}. If you don't use the program that installed it, remove that program from Settings → Apps. This program never removes a filter driver itself: a wrong edit leaves Windows with no keyboard.` };
}

// PowerShell's answer about the Soul keyboard's USB port (lines "LOC <path>")
const PORT_PS = `
$ErrorActionPreference = 'SilentlyContinue'
Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'USB\\VID_1209&PID_0001\\*' } | ForEach-Object {
  $p = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName 'DEVPKEY_Device_LocationPaths').Data
  if ($p) { foreach ($x in $p) { [Console]::Out.WriteLine('LOC ' + $x) } }
}
`;

// "LOC PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(3)" -> hubs between the PC's
// own port and the keyboard (0 = plugged straight into the PC)
function parsePorts(text) {
  const ports = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^LOC (.*\S)\s*$/.exec(line);
    if (!m || !/USBROOT\(/i.test(m[1])) continue;
    const after = m[1].slice(m[1].search(/USBROOT\(/i));
    const hops = (after.match(/#USB\(/gi) || []).length;
    ports.push({ path: m[1], hubs: Math.max(0, hops - 1) });
  }
  return ports;
}

function checkHub(ports) {
  if (!ports) return { id: "hub", state: "unknown", title: "USB port", text: "Couldn't read where the keyboard is plugged in." };
  if (!ports.length) return { id: "hub", state: "unknown", title: "USB port", text: "No Soul keyboard found on USB right now." };
  const worst = Math.max(...ports.map((p) => p.hubs));
  if (!worst) return { id: "hub", state: "ok", title: "USB port", text: "The keyboard is plugged straight into the PC." };
  return { id: "hub", state: "warn", title: "USB port",
    text: `The keyboard is plugged in behind ${worst === 1 ? "a hub" : `${worst} hubs`} (a monitor, a front-panel or desk hub). Its reports share the hub with everything else on it. Plug it into a port on the back of the PC. (The USB link card on the Keyboard page shows whether it matters here.)` };
}

// SPI_GETFILTERKEYS / SPI_SETFILTERKEYS through PowerShell. set: the values
// to write (flags, wait, delay, repeat, bounce); answers "FK flags wait
// delay repeat bounce" with what is in effect afterwards
function filterKeysPs(set) {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class SoulFk {
  [StructLayout(LayoutKind.Sequential)] public struct FILTERKEYS { public uint cbSize, dwFlags, iWaitMSec, iDelayMSec, iRepeatMSec, iBounceMSec; }
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SystemParametersInfo(uint a, uint s, ref FILTERKEYS p, uint w);
}
"@
$f = New-Object SoulFk+FILTERKEYS
$f.cbSize = [uint32][Runtime.InteropServices.Marshal]::SizeOf($f)
[void][SoulFk]::SystemParametersInfo(0x32, $f.cbSize, [ref]$f, 0)
${set ? `$f.dwFlags = [uint32]${set.flags >>> 0}; $f.iWaitMSec = [uint32]${set.waitMs >>> 0}; $f.iDelayMSec = [uint32]${set.delayMs >>> 0}; $f.iRepeatMSec = [uint32]${set.repeatMs >>> 0}; $f.iBounceMSec = [uint32]${set.bounceMs >>> 0}
if (-not [SoulFk]::SystemParametersInfo(0x33, $f.cbSize, [ref]$f, 3)) { throw 'set failed' }
[void][SoulFk]::SystemParametersInfo(0x32, $f.cbSize, [ref]$f, 0)` : ""}
[Console]::Out.WriteLine('FK ' + $f.dwFlags + ' ' + $f.iWaitMSec + ' ' + $f.iDelayMSec + ' ' + $f.iRepeatMSec + ' ' + $f.iBounceMSec)
`;
}

function parseFkLine(text) {
  const m = /^FK (\d+) (\d+) (\d+) (\d+) (\d+)\s*$/m.exec(String(text));
  if (!m) return null;
  const [flags, waitMs, delayMs, repeatMs, bounceMs] = m.slice(1).map(Number);
  return { flags, on: !!(flags & FKF_FILTERKEYSON), waitMs, delayMs, repeatMs, bounceMs, found: true };
}

// opts.run(cmd, args) -> Promise<{ code, stdout }>; opts.platform
class WinCheck {
  constructor(opts = {}) {
    this.platform = opts.platform || process.platform;
    this.run = opts.run || defaultRun;
    this.saved = new Map(); // fix id -> what to put back on Undo
  }
  get supported() { return this.platform === "win32"; }

  ps(script) {
    const enc = Buffer.from(script, "utf16le").toString("base64");
    return this.run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc]);
  }

  // Every check, read-only
  async check() {
    if (!this.supported) return { ok: false, note: "The Windows check works in the Windows program only." };
    const safe = async (f) => { try { return await f(); } catch { return null; } };
    const fk = await safe(async () => parseFilterKeys((await this.run("reg.exe", ["query", FK_KEY])).stdout));
    const filters = await safe(async () => parseUpperFilters((await this.run("reg.exe", ["query", KB_CLASS, "/v", "UpperFilters"])).stdout));
    const ports = await safe(async () => parsePorts((await this.ps(PORT_PS)).stdout));
    const checks = [fk ? checkFilterKeys(fk) : checkFilterKeys({ found: false }), checkFilters(filters), checkHub(ports)];
    for (const c of checks) if (this.saved.has(c.id)) c.undo = true;
    return { ok: true, checks };
  }

  // One fix, only when the user pressed its button
  async fix(id) {
    if (!this.supported) return { ok: false, note: "Windows program only." };
    if (id !== "filterkeys") return { ok: false, note: "There is no automatic fix for this one." };
    const before = parseFkLine((await this.ps(filterKeysPs(null))).stdout);
    if (!before) return { ok: false, note: "Couldn't read the Filter Keys setting." };
    if (!before.on) return { ok: true, note: "Filter Keys is already off." };
    const after = parseFkLine((await this.ps(filterKeysPs({ ...before, flags: before.flags & ~FKF_FILTERKEYSON }))).stdout);
    if (!after || after.on) return { ok: false, note: "Windows didn't take the change." };
    this.saved.set(id, before);
    return { ok: true, note: "Filter Keys is off. Quick re-presses reach the game again." };
  }

  async undo(id) {
    const before = this.saved.get(id);
    if (!before) return { ok: false, note: "Nothing to undo." };
    const back = parseFkLine((await this.ps(filterKeysPs(before))).stdout);
    if (!back || back.flags !== before.flags) return { ok: false, note: "Windows didn't take the change back." };
    this.saved.delete(id);
    return { ok: true, note: "Filter Keys is back as it was." };
  }
}

function defaultRun(cmd, args) {
  const { execFile } = require("node:child_process");
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout || "") }));
  });
}

// IPC: "wincheck-run" -> { ok, checks: [{ id, state ok|warn|bad|unknown,
// title, text, fix?, fixText?, undo? }] }; "wincheck-fix" / "wincheck-undo"
// (id) -> { ok, note }
function registerWinCheckIpc(ipcMain, opts = {}) {
  const w = new WinCheck(opts);
  ipcMain.handle("wincheck-run", () => w.check());
  ipcMain.handle("wincheck-fix", (e, id) => w.fix(String(id)));
  ipcMain.handle("wincheck-undo", (e, id) => w.undo(String(id)));
  return w;
}

module.exports = {
  WinCheck, registerWinCheckIpc, parseRegQuery, parseFilterKeys, checkFilterKeys, parseUpperFilters, checkFilters,
  parsePorts, checkHub, parseFkLine, filterKeysPs, PORT_PS, KB_CLASS, FK_KEY,
};
