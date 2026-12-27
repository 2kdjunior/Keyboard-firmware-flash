// Game watcher (opt-in, off by default): which program's window is in
// front, on Windows. It reads only the process name (for example "cs2"),
// nothing else. No native modules: one long-running PowerShell child asks
// user32 (GetForegroundWindow, every 100 ms, and GetWindowThreadProcessId
// with Get-Process only when the window in front changes) and prints
// "FG <name>" when the name changes. A name is passed on to the page only
// once it has stayed in front for settleMs (1.5 s), and "no window in front"
// never is: a focus blip (a notification, a launcher popping up, the moment
// between two windows) does not switch the keyboard's profile mid-match.
// A game the page has a rule for counts after quickMs (0.3 s) instead: coming
// back to it must not leave you on the desktop's profile for 1.5 s.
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
$lh = [IntPtr]::Zero
$n = ''
while ($true) {
  $h = [SoulFg]::GetForegroundWindow()
  if ($h -ne $lh) {
    $lh = $h
    $n = ''
    if ($h -ne [IntPtr]::Zero) {
      $p = [uint32]0
      [void][SoulFg]::GetWindowThreadProcessId($h, [ref]$p)
      if ($p -ne 0) { $q = Get-Process -Id $p; if ($q) { $n = $q.ProcessName } }
    }
  }
  if ($n -ne $last) { [Console]::Out.WriteLine('FG ' + $n); [Console]::Out.Flush(); $last = $n }
  Start-Sleep -Milliseconds 100
}
`;

// "FG cs2" -> "cs2.exe"; "FG " -> "" (no window in front); anything else -> null
function parseLine(line) {
  const m = /^FG ?(.*)$/.exec(String(line).replace(/\r$/, ""));
  if (!m) return null;
  const n = m[1].trim();
  if (!n) return "";
  if (!/^[^\\/:*?"<>|\x00-\x1f]{1,100}$/.test(n)) return null; // what a file name can't have ("osu!" is fine)
  return n.toLowerCase().endsWith(".exe") ? n.toLowerCase() : n.toLowerCase() + ".exe";
}

// opts: { platform, spawn (child_process.spawn or a stand-in), restartMs,
// settleMs (how long a name must stay in front before it counts) }
class GameWatcher {
  constructor(opts = {}) {
    this.platform = opts.platform || process.platform;
    this.spawn = opts.spawn || require("node:child_process").spawn;
    this.restartMs = opts.restartMs ?? 5000;
    this.settleMs = opts.settleMs ?? 1500;
    this.quickMs = Math.min(opts.quickMs ?? 300, this.settleMs);
    this.games = new Set(); // names that count after quickMs (lower case, .exe)
    this.child = null;
    this.on = false;
    this.current = null;
    this.seen = null;      // the last name PowerShell said ("" = nothing in front)
    this.listener = null;
    this.restarts = 0;
    this.timer = null;
    this.settle = null;
  }

  // A name from PowerShell: passed on once it stayed in front settleMs
  saw(name) {
    this.seen = name;
    clearTimeout(this.settle);
    this.settle = null;
    if (name === "" || name === this.current) return;
    const go = () => {
      this.settle = null;
      if (!this.on || this.seen !== name || name === this.current) return;
      this.current = name;
      try { this.listener?.(name); } catch { /* the page went away */ }
    };
    const wait = this.games.has(name) ? this.quickMs : this.settleMs;
    if (wait <= 0) go();
    else this.settle = setTimeout(go, wait);
  }
  get supported() { return this.platform === "win32"; }

  start(listener, games) {
    this.listener = listener;
    if (Array.isArray(games)) this.games = new Set(games.slice(0, 200).map((g) => String(g).toLowerCase()));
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
    // ran for a minute: an old crash no longer counts towards giving up
    clearTimeout(this.steady);
    this.steady = setTimeout(() => { if (this.child === child) this.restarts = 0; }, 60000);
    this.steady.unref?.();
    let buf = "";
    child.stdout.setEncoding?.("utf8");
    child.stdout.on("data", (d) => {
      buf += String(d);
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const name = parseLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (name !== null) this.saw(name);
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
    clearTimeout(this.steady);
    clearTimeout(this.settle);
    this.settle = null;
    const c = this.child;
    this.child = null;
    this.current = null;
    this.seen = null;
    if (c) try { c.kill(); } catch { /* already gone */ }
    return { ok: true };
  }
}

// The page asks for it over IPC: "watch-games" (true/false, and the program
// names that have a rule) answers
// { ok, note?, current? }; each change of the program in front is sent to the
// window as "foreground" with the name, once it has stayed in front 1.5 s
// (never "": nothing in front leaves the keyboard as it is). The window may
// be hidden in the tray (tray.js): it still gets the names and switches.
// opts.onChange(on): after each turn on or off (the tray follows it)
function registerWatcherIpc(ipcMain, getWin, opts = {}) {
  const w = new GameWatcher(opts);
  ipcMain.handle("watch-games", (e, on, games) => {
    const r = on ? w.start((name) => {
      const win = getWin();
      if (win && !win.isDestroyed()) win.webContents.send("foreground", name);
    }, games) : w.stop();
    try { opts.onChange?.(w.on); } catch { /* the tray is optional */ }
    return r;
  });
  return w;
}

module.exports = { GameWatcher, registerWatcherIpc, parseLine, PS_SCRIPT };
