// Game watcher (opt-in, off by default): which program's window is in
// front, about once a second, on Windows. It reads only the process name
// (for example "cs2"), nothing else. No native modules: one long-running
// PowerShell child asks user32 (GetForegroundWindow and
// GetWindowThreadProcessId) and prints "FG <name>" when the name changes.
// Elsewhere (Linux, macOS) it does nothing and says so.
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class SoulFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
$last = $null
while ($true) {
  $n = ''
  $h = [SoulFg]::GetForegroundWindow()
  if ($h -ne [IntPtr]::Zero) {
    $p = [uint32]0
    [void][SoulFg]::GetWindowThreadProcessId($h, [ref]$p)
    if ($p -ne 0) { $q = Get-Process -Id $p; if ($q) { $n = $q.ProcessName } }
  }
  if ($n -ne $last) { [Console]::Out.WriteLine('FG ' + $n); [Console]::Out.Flush(); $last = $n }
  Start-Sleep -Milliseconds 1000
}
`;

// "FG cs2" -> "cs2.exe"; "FG " -> "" (no window in front); anything else -> null
function parseLine(line) {
  const m = /^FG ?(.*)$/.exec(String(line).replace(/\r$/, ""));
  if (!m) return null;
  const n = m[1].trim();
  if (!n) return "";
  if (!/^[\w .()+-]{1,100}$/.test(n)) return null;
  return n.toLowerCase().endsWith(".exe") ? n.toLowerCase() : n.toLowerCase() + ".exe";
}

// opts: { platform, spawn (child_process.spawn or a stand-in), restartMs }
class GameWatcher {
  constructor(opts = {}) {
    this.platform = opts.platform || process.platform;
    this.spawn = opts.spawn || require("node:child_process").spawn;
    this.restartMs = opts.restartMs ?? 5000;
    this.child = null;
    this.on = false;
    this.current = null;
    this.listener = null;
    this.restarts = 0;
    this.timer = null;
  }
  get supported() { return this.platform === "win32"; }

  start(listener) {
    this.listener = listener;
    if (!this.supported) return { ok: false, note: "The game watcher works in the Windows program only." };
    if (this.on) return { ok: true, current: this.current };
    this.on = true;
    this.restarts = 0;
    this.launch();
    return { ok: true, current: this.current };
  }

  launch() {
    const enc = Buffer.from(PS_SCRIPT, "utf16le").toString("base64");
    let child;
    try {
      child = this.spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    } catch (e) { this.retry(); return; }
    this.child = child;
    let buf = "";
    child.stdout.setEncoding?.("utf8");
    child.stdout.on("data", (d) => {
      buf += String(d);
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const name = parseLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (name === null || name === this.current) continue;
        this.current = name;
        try { this.listener?.(name); } catch { /* the page went away */ }
      }
    });
    child.on("error", () => { if (this.child === child) { this.child = null; this.retry(); } });
    child.on("exit", () => { if (this.child === child) { this.child = null; this.retry(); } });
  }

  // PowerShell stopped by itself: start it again a few times, then give up
  retry() {
    if (!this.on || this.restarts >= 5) return;
    this.restarts++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.on && !this.child) this.launch(); }, this.restartMs);
  }

  stop() {
    this.on = false;
    clearTimeout(this.timer);
    const c = this.child;
    this.child = null;
    this.current = null;
    if (c) try { c.kill(); } catch { /* already gone */ }
    return { ok: true };
  }
}

// The page asks for it over IPC: "watch-games" (true/false) answers
// { ok, note?, current? }; each change of the program in front is sent to the
// window as "foreground" with the name ("" = no window in front)
function registerWatcherIpc(ipcMain, getWin, opts = {}) {
  const w = new GameWatcher(opts);
  ipcMain.handle("watch-games", (e, on) => {
    if (!on) return w.stop();
    return w.start((name) => {
      const win = getWin();
      if (win && !win.isDestroyed()) win.webContents.send("foreground", name);
    });
  });
  return w;
}

module.exports = { GameWatcher, registerWatcherIpc, parseLine, PS_SCRIPT };
