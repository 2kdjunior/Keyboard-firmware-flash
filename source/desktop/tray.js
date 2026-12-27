// Running in the background (2.25): while Switch by game is on, closing the
// window hides it to the tray (the icons by the clock) instead of quitting,
// so the keyboard keeps following the game in front. The tray menu has Open
// Soul HE, Switch by game (on/off) and Quit. "Start with Windows (in the
// tray)" is opt-in: a Windows sign-in entry that opens this program with
// --hidden.
//
// Why the window stays alive (hidden) instead of moving the switching to this
// process: the keyboard is reached over WebHID, which lives in the page. The
// page already reconnects by itself after a replug or sleep (navigator.hid
// "connect"), and it alone knows the keyboard's id and its rules. Moving that
// here would need a native USB module (node-hid) in a portable exe and a
// second copy of the protocol, and two owners of one keyboard would fight.
// A hidden BrowserWindow with backgroundThrottling off keeps its timers
// running at full speed and holds the keyboard the same as when it shows.
//
// Plain Node with Electron's parts passed in, so desktop/tests/tray_check.js
// can run it on Linux with stand-ins.

const HIDDEN_ARG = "--hidden";

// What closing the window does: "hide" (to the tray) or "close" (quit).
// quitting: Quit was chosen (tray menu, Windows shutting down, a second
// copy asked us to go); watching: Switch by game is running; atLogin: the
// owner asked for Start with Windows (in the tray), so they expect it there.
function closeAction({ quitting = false, watching = false, atLogin = false, trayOk = true } = {}) {
  if (quitting || !trayOk) return "close";
  return watching || atLogin ? "hide" : "close";
}

// Started by the Windows sign-in entry: open in the tray, no window
const startsHidden = (argv) => Array.isArray(argv) && argv.includes(HIDDEN_ARG);

// The sign-in entry. The Windows build is a portable exe: process.execPath
// is a copy unpacked into Temp for this run, so the entry must point at the
// .exe the owner keeps (electron-builder sets PORTABLE_EXECUTABLE_FILE).
function loginItem(on, { env = process.env, execPath = process.execPath } = {}) {
  return { openAtLogin: !!on, path: env.PORTABLE_EXECUTABLE_FILE || execPath, args: [HIDDEN_ARG] };
}

// The tray menu's items (template for Menu.buildFromTemplate)
function menuTemplate({ watching, open, toggleWatch, quit }) {
  return [
    { label: "Open Soul HE", click: open },
    { label: "Switch by game", type: "checkbox", checked: !!watching, click: () => toggleWatch(!watching) },
    { type: "separator" },
    { label: "Quit", click: quit },
  ];
}

// deps: { app, Tray, Menu, icon, platform, env, execPath, argv,
//   getWin: () => BrowserWindow|null, isWatching: () => bool,
//   sendToPage: (channel, value) }
function createBackground(deps) {
  const { app, Tray, Menu, icon } = deps;
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const execPath = deps.execPath || process.execPath;
  const win32 = platform === "win32";
  let tray = null, quitting = false, hinted = false;
  const hidden = startsHidden(deps.argv || process.argv);

  function atLogin() {
    if (!win32) return false;
    try {
      const it = loginItem(true, { env, execPath });
      return !!app.getLoginItemSettings({ path: it.path, args: it.args }).openAtLogin;
    } catch { return false; }
  }
  // The sign-in entry names one file, and every version is a new file
  // (Soul-HE-3.0.0.exe): it would go on starting the old one, or nothing once
  // that is deleted. Opened by hand from another file, the entry follows.
  function moved() {
    if (!win32 || hidden) return false;
    try {
      const me = loginItem(true, { env, execPath }).path, low = (p) => String(p || "").replace(/"/g, "").toLowerCase();
      const old = (app.getLoginItemSettings({ path: me, args: [HIDDEN_ARG] }).launchItems || [])
        .find((x) => (x.args || []).includes(HIDDEN_ARG) && /[\\/]soul[- ]?he[^\\/]*\.exe$/.test(low(x.path)) && low(x.path) !== low(me));
      if (!old) return false;
      app.setLoginItemSettings(loginItem(true, { env, execPath }));
      return true;
    } catch { return false; }
  }
  const watching = () => { try { return !!deps.isWatching(); } catch { return false; } };

  function show() {
    const w = deps.getWin();
    if (!w || w.isDestroyed()) return;
    if (w.isMinimized?.()) w.restore();
    w.show();
    w.focus();
  }
  function quit() { quitting = true; app.quit(); }
  function toggleWatch(on) {
    deps.sendToPage("tray-watch", !!on);
    // the page answers by turning the watcher on or off (or says why it
    // can't); a checkbox Electron ticked by itself is put right after
    setTimeout(update, 1500);
  }

  // The tray icon is there while it is useful: Switch by game on, Start with
  // Windows on, or the window hidden
  function update() {
    const w = deps.getWin();
    const want = watching() || atLogin() || (w && !w.isDestroyed() && !w.isVisible());
    if (!want) { if (tray) { tray.destroy(); tray = null; } return; }
    try {
      if (!tray) {
        tray = new Tray(icon);
        tray.on("click", show);
        tray.on("double-click", show);
      }
      tray.setToolTip(watching() ? "Soul HE: Switch by game is on" : "Soul HE");
      tray.setContextMenu(Menu.buildFromTemplate(menuTemplate({ watching: watching(), open: show, toggleWatch, quit })));
    } catch {
      tray = null;   // no tray on this desktop: closing quits, and nothing stays out of reach
      if (w && !w.isDestroyed() && !w.isVisible()) w.show();
    }
  }

  // win.on("close", e => bg.onClose(e, win))
  function onClose(e, w) {
    update();
    if (closeAction({ quitting, watching: watching(), atLogin: atLogin(), trayOk: !!tray }) === "close") return "close";
    e.preventDefault();
    w.hide();
    update();
    if (!hinted && tray?.displayBalloon) {
      hinted = true;
      try { tray.displayBalloon({ title: "Soul HE is still running", content: `${watching() ? "Switch by game keeps working. " : ""}Right-click the Soul HE icon here to quit.`, iconType: "info" }); } catch { /* fine */ }
    }
    return "hide";
  }

  // The page's "Start with Windows (in the tray)": null reads, true/false sets
  function startWithWindows(on) {
    if (!win32) return { ok: false, on: false, note: "Start with Windows is in the Windows program only." };
    if (on === true || on === false) app.setLoginItemSettings(loginItem(on, { env, execPath }));
    const now = atLogin();
    update();
    return { ok: true, on: now };
  }

  return {
    hidden, show, quit, update, onClose, startWithWindows, moved,
    get quitting() { return quitting; },
    set quitting(v) { quitting = !!v; },
    get tray() { return tray; },
  };
}

module.exports = { createBackground, closeAction, startsHidden, loginItem, menuTemplate, HIDDEN_ARG };
