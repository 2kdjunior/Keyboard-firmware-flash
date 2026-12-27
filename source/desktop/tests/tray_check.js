// Tray check (2.25), plain Node (no Electron, runs on Linux): what closing
// the window does, the tray menu, Quit, the --hidden start and the Windows
// sign-in entry, with stand-ins for app, Tray, Menu and the window; and that
// main.js wires them (single copy, backgroundThrottling off, hidden start).
//   node desktop/tests/tray_check.js
const fs = require("node:fs");
const path = require("node:path");
const { createBackground, closeAction, startsHidden, loginItem, menuTemplate } = require("../tray");
const { registerWatcherIpc } = require("../watcher");

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The decision on its own
ok(closeAction({ watching: true }) === "hide", "Switch by game on: closing hides");
ok(closeAction({ watching: false }) === "close", "Switch by game off: closing quits");
ok(closeAction({ atLogin: true }) === "hide", "Start with Windows on: closing hides");
ok(closeAction({ watching: true, quitting: true }) === "close", "Quit chosen: closes even with Switch by game on");
ok(closeAction({ watching: true, trayOk: false }) === "close", "no tray on this desktop: closes (never an invisible program)");
ok(startsHidden(["soul.exe", "--hidden"]) && !startsHidden(["soul.exe"]) && !startsHidden(undefined), "--hidden means start in the tray");
{
  const a = loginItem(true, { env: { PORTABLE_EXECUTABLE_FILE: "D:\\Games\\Soul-HE-2.25.0.exe" }, execPath: "C:\\Temp\\2abc\\Soul HE.exe" });
  ok(a.openAtLogin && a.path === "D:\\Games\\Soul-HE-2.25.0.exe" && JSON.stringify(a.args) === '["--hidden"]', "sign-in entry: the portable .exe the owner keeps (not the Temp copy), with --hidden");
  const b = loginItem(false, { env: {}, execPath: "C:\\Program Files\\Soul HE\\Soul HE.exe" });
  ok(!b.openAtLogin && b.path === "C:\\Program Files\\Soul HE\\Soul HE.exe", "not portable: the program's own path; off turns it off");
}
{
  const calls = [];
  const t = menuTemplate({ watching: true, open: () => calls.push("open"), toggleWatch: (on) => calls.push("watch " + on), quit: () => calls.push("quit") });
  ok(t.map((i) => i.label || i.type).join("|") === "Open Soul HE|Switch by game|separator|Quit", "menu: Open Soul HE, Switch by game, Quit");
  ok(t[1].type === "checkbox" && t[1].checked === true, "Switch by game is a ticked box while on");
  t[0].click(); t[1].click(); t[3].click();
  ok(calls.join(",") === "open,watch false,quit", "menu items open, turn Switch by game off, quit");
}

// Stand-ins for Electron
function standIns({ platform = "win32", argv = ["soul.exe"], env = {} } = {}) {
  const log = [];
  const login = { openAtLogin: false, path: null, args: null };
  const app = {
    quit: () => log.push("quit"),
    getLoginItemSettings: (o) => ({ openAtLogin: login.openAtLogin && o.path === login.path && JSON.stringify(o.args) === JSON.stringify(login.args) }),
    setLoginItemSettings: (o) => { Object.assign(login, o); log.push("login " + o.openAtLogin); },
  };
  const trays = [];
  class Tray {
    constructor(icon) { this.icon = icon; this.handlers = {}; this.menu = null; this.tip = ""; this.destroyed = false; this.balloons = []; trays.push(this); }
    on(ev, f) { this.handlers[ev] = f; }
    setToolTip(t) { this.tip = t; }
    setContextMenu(m) { this.menu = m; }
    displayBalloon(o) { this.balloons.push(o); }
    destroy() { this.destroyed = true; }
  }
  const Menu = { buildFromTemplate: (t) => ({ items: t }) };
  const win = {
    visible: true, destroyed: false, focused: 0,
    isDestroyed() { return this.destroyed; }, isVisible() { return this.visible; }, isMinimized() { return false; },
    show() { this.visible = true; }, hide() { this.visible = false; }, focus() { this.focused++; }, restore() {},
  };
  let watching = false;
  const sent = [];
  const bg = createBackground({
    app, Tray, Menu, icon: "icon.png", platform, env, execPath: "C:\\Temp\\x\\Soul HE.exe", argv,
    getWin: () => win, isWatching: () => watching, sendToPage: (ch, v) => sent.push([ch, v]),
  });
  const close = () => { let prevented = false; const r = bg.onClose({ preventDefault: () => { prevented = true; } }, win); return { r, prevented }; };
  return { bg, app, log, login, trays, win, sent, close, setWatching: (v) => { watching = v; } };
}

(async () => {
  // Switch by game off: no tray, closing quits as before
  {
    const s = standIns();
    s.bg.update();
    ok(s.trays.length === 0, "nothing on: no tray icon");
    const c = s.close();
    ok(c.r === "close" && !c.prevented && s.win.visible, "Switch by game off: the window closes (the program quits)");
  }
  // Switch by game on: tray icon, closing hides, the tray brings it back
  {
    const s = standIns();
    s.setWatching(true); s.bg.update();
    const tray = s.trays[0];
    ok(tray && /Switch by game is on/.test(tray.tip), "Switch by game on: tray icon, says so");
    ok(tray.menu.items[1].checked === true, "tray menu: Switch by game ticked");
    const c = s.close();
    ok(c.r === "hide" && c.prevented && !s.win.visible, "closing hides the window instead of quitting");
    ok(tray.balloons.length === 1 && /still running/.test(tray.balloons[0].title), "the first time, a note by the clock says it is still running");
    s.win.show(); s.close();
    ok(tray.balloons.length === 1, "the note shows once");
    tray.handlers.click();
    ok(s.win.visible && s.win.focused > 0, "clicking the tray icon opens the window");
    s.win.hide();
    tray.menu.items[0].click();
    ok(s.win.visible, "Open Soul HE opens the window");
    tray.menu.items[1].click();
    ok(JSON.stringify(s.sent) === '[["tray-watch",false]]', "Switch by game in the tray menu asks the page to turn it off");
    s.setWatching(false);
    await sleep(1600);
    ok(tray.destroyed, "once it is off (and the window shows), the tray icon goes");
    s.setWatching(true); s.bg.update();
    s.trays.at(-1).menu.items[3].click();
    ok(s.log.includes("quit") && s.bg.quitting, "Quit quits");
    const c2 = s.close();
    ok(c2.r === "close" && !c2.prevented, "after Quit, closing really closes");
  }
  // Start with Windows (in the tray)
  {
    const s = standIns({ env: { PORTABLE_EXECUTABLE_FILE: "D:\\Soul-HE.exe" } });
    ok(s.bg.startWithWindows(null).on === false && !s.log.some((l) => l.startsWith("login")), "reading it changes nothing; off by default");
    const r = s.bg.startWithWindows(true);
    ok(r.ok && r.on && s.login.path === "D:\\Soul-HE.exe" && s.login.args[0] === "--hidden", "on: a sign-in entry for the .exe with --hidden");
    ok(s.trays.length === 1, "on: the tray icon is there");
    ok(s.close().r === "hide", "on: closing hides even with Switch by game off");
    ok(s.bg.startWithWindows(false).on === false && s.login.openAtLogin === false, "off: the entry goes");
    const lin = standIns({ platform: "linux" });
    const r2 = lin.bg.startWithWindows(true);
    ok(!r2.ok && /Windows program only/.test(r2.note) && !lin.log.length, "Linux: says Windows only, sets nothing");
  }
  // Each version is a new file: the entry follows the one opened by hand
  {
    const old = "D:\\Soul-HE-2.28.0.exe", now = "D:\\Soul-HE-3.0.0.exe";
    const mk = (argv, items) => { const s = standIns({ argv, env: { PORTABLE_EXECUTABLE_FILE: now } }); const get = s.app.getLoginItemSettings; s.app.getLoginItemSettings = (o) => ({ ...get(o), launchItems: items }); return s; };
    const item = (p, args = ["--hidden"]) => ({ name: "x", path: p, args });
    let s = mk(["x"], [item("C:\\Other\\Steam.exe", ["-silent"]), item(old)]);
    ok(s.bg.moved() && s.login.path === now && s.login.openAtLogin, "a new version opened by hand: Windows starts that one from now on");
    s = mk(["x", "--hidden"], [item(old)]); ok(!s.bg.moved() && !s.log.length, "started by Windows itself: the entry stays");
    s = mk(["x"], [item(now)]); ok(!s.bg.moved() && !s.log.length, "the same file: nothing to change");
    s = mk(["x"], [item("C:\\Other\\Steam.exe", ["--hidden"])]); ok(!s.bg.moved() && !s.log.length, "never on, or only other programs: nothing is added");
  }
  // Started by the sign-in entry
  {
    const s = standIns({ argv: ["Soul HE.exe", "--hidden"] });
    ok(s.bg.hidden, "--hidden: starts in the tray");
    s.win.visible = false; s.bg.update();
    ok(s.trays.length === 1, "hidden window: the tray icon is there to open it");
  }
  // A desktop with no tray (Tray throws): closing quits
  {
    const s = standIns();
    s.setWatching(true);
    const bad = createBackground({
      app: s.app, Tray: class { constructor() { throw new Error("no tray"); } }, Menu: { buildFromTemplate: (t) => t }, icon: "x",
      platform: "win32", env: {}, argv: [], getWin: () => s.win, isWatching: () => true, sendToPage: () => {},
    });
    const c = (() => { let p = false; const r = bad.onClose({ preventDefault: () => { p = true; } }, s.win); return { r, p }; })();
    s.win.visible = false; bad.update();
    ok(s.win.visible, "no tray possible and started hidden: the window shows");
    ok(c.r === "close" && !c.p, "no tray possible: closing quits instead of leaving an invisible program");
  }
  // The game watcher tells the tray when it turns on or off
  {
    const handlers = new Map(), changes = [];
    const spawn = () => { const { EventEmitter } = require("node:events"); const c = new EventEmitter(); c.stdout = new EventEmitter(); c.kill = () => {}; return c; };
    registerWatcherIpc({ handle: (ch, f) => handlers.set(ch, f) }, () => null, { platform: "win32", spawn, onChange: (on) => changes.push(on) });
    await handlers.get("watch-games")({}, true);
    await handlers.get("watch-games")({}, false);
    ok(JSON.stringify(changes) === "[true,false]", "watch-games on/off reaches the tray (onChange)");
  }
  // main.js wires it
  {
    const main = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
    ok(/requestSingleInstanceLock\(\)/.test(main) && /second-instance/.test(main), "main.js: one copy at a time; a second start shows the first");
    ok(/second-instance", \(e, argv\) => \{ if \(!startsHidden\(argv\)\) bg\.show/.test(main), "main.js: Windows' own second start does not pull the window up");
    ok(/powerMonitor\.on\("resume"/.test(main) && /bg\.moved\(\)/.test(main), "main.js: tells the page when the PC wakes up");
    ok(/backgroundThrottling:\s*false/.test(main), "main.js: the hidden page is not slowed down");
    ok(/show:\s*!bg\.hidden/.test(main) && /win\.on\("close", \(e\) => \{[\s\S]{0,1200}?\n    bg\.onClose\(e, win\);\n  \}\);/.test(main), "main.js: --hidden start, close goes through the tray");
    ok(/before-quit/.test(main) && /session-end/.test(main), "main.js: Quit and Windows shutting down really quit");
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
    ok(pkg.build.files.includes("tray.js"), "package.json ships tray.js");
    const pre = fs.readFileSync(path.join(__dirname, "..", "preload.js"), "utf8");
    ok(/onTrayWatch/.test(pre) && /startWithWindows/.test(pre) && /showWindow/.test(pre), "preload.js: tray-watch, start-with-windows and show-window for the page");
  }
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})();
