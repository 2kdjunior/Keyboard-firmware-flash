// Soul HE desktop program: the Soul 68 HE app in its own window, with USB
// (WebHID) access to keyboards, the bundled firmware, and a stock backup.
const T0 = Date.now();
const { app, BrowserWindow, protocol, net, ipcMain: ipc, session, shell, dialog, Tray, Menu, powerMonitor, powerSaveBlocker, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { openCatcher } = require("./catcher");
const { registerWatcherIpc } = require("./watcher");
const { registerUpdWatchIpc } = require("./updwatch");
const { registerPcScanIpc } = require("./pcscan");
const { createBackground, startsHidden } = require("./tray");
const { registerRecordIpc } = require("./record");
const { createLog, scrubber, reportText } = require("./logbook");
const { docsOf, keepFile, createWriting } = require("./keep");
let docsAt = "";
const docs = () => docsAt || (docsAt = docsOf(app));
const { createBackups } = require("./backups");
const { createNewVersion } = require("./newver");
const { isIssueUrl } = require("./issueurl");
const { driverFor } = require("./driver");
const { ORIGIN, isOurUrl, fileFromAppUrl, bundledFile, savedPath, bytesWithin } = require("./appurl");
const FW_MAX = 8 << 20;   // catcher.js and updwatch.js: a keyboard firmware is never bigger

// One copy at a time (2.25): a second copy would fight the first for the
// keyboard. Opening it again shows the copy that runs (perhaps in the tray).
if (!app.requestSingleInstanceLock()) app.exit(0);

const WEB = path.join(__dirname, "web");

// The program's own log (3.0): what went wrong, for "Save a report". It stays
// on this PC, with names and folders taken out as it is written.
const scrub = scrubber({ more: [app.getPath("userData"), docs(), process.env.PORTABLE_EXECUTABLE_DIR] });
const log = createLog({ dir: path.join(app.getPath("userData"), "logs"), scrub });
log.write("start", `Soul HE ${app.getVersion()}`);
process.on("uncaughtException", (e) => log.write("program error", e));
process.on("unhandledRejection", (e) => log.write("program error", e));
app.on("child-process-gone", (e, d) => { if (d.reason !== "clean-exit") log.write("part stopped", `${d.type} ${d.name || ""} ${d.reason} ${d.exitCode}`); });

// Only Soul HE's own page may ask the program for anything: a maker's page
// (recording window) has no way in, and is refused here even if it found one
const ours = (e) => { try { return isOurUrl(e.senderFrame.url); } catch { return false; } };
const ipcMain = {
  handle: (channel, fn) => ipc.handle(channel, async (e, ...a) => {
    if (!ours(e)) throw new Error("not allowed");
    try { return await fn(e, ...a); } catch (err) { log.write(channel, err.message); throw err; }
  }),
  on: (channel, fn) => ipc.on(channel, (e, ...a) => { if (ours(e)) fn(e, ...a); }),
};
// Keyboards this program may see: MadLions/ATK, the Soul firmware (pid.codes
// 1209:0001), and other brands' Hall effect boards (only to say what each one
// needs; nothing is sent to them). NuPhy's 19F5 is shared with some DrunkDeer
// and FuryCube boards: the page acts only on the NuPhy Air75 HE, 19F5:6120 and
// its update mode 19F5:6F10 (app/nuphy.mjs).
// Keep in step with KNOWN_VIDS in app/devices.mjs (app/tests/brands_check.mjs checks it).
// 0x046a (Cherry), 0x0db0 (MSI) and 0x391d (VGN): the page lists only their
// RongYuan-made keyboards, by exact product ID.
// 0x31e3 (Wooting) is by vendor, so it covers the 80HE (31E3:1400) and its
// update mode (31E3:140F) that app/wooting.mjs writes through.
const VENDORS = new Set([0x373b, 0x1209, 0x31e3, 0x3151, 0x39ab, 0x38ee, 0x374a, 0x379a, 0x2e3c, 0x3434, 0x362d, 0x0c45, 0x38a6, 0x372e, 0x314b, 0x1ca2, 0x1ca5, 0x1a81, 0x352d, 0x19f5,
  0x0416, 0x1fc9, 0x28e9, 0x1038, 0x1532, 0x1b1c, 0x046d, 0x342d, 0x3794, 0x0b05, 0x03f0,
  0x30fa, 0x1ca6, 0x36a7, 0x1ca3, 0x1c4f, 0x3837, 0x41e4, 0x046a, 0x0db0, 0x391d,
  0x1ca4, 0x2f81, 0x34b7, 0x260d,
  0x3710, 0x38a9, 0x39a8, 0x3984, 0x0984, 0x14a5, 0x2ea8, 0x3299, 0x331a, 0x54ab]);

// Chip recovery modes (USB DFU in the chip's ROM) the program may use over WebUSB
// Keep in step with ROM_DFU in app/dfu.mjs (app/tests/keychron_ui.cjs checks it)
const RECOVERY = [
  { vendorId: 0x2e3c, productId: 0xdf11 },   // Artery AT32
  { vendorId: 0x0483, productId: 0xdf11 },   // ST STM32 (Keychron / Lemokey HE; the page acts on it only after a Keychron card is picked)
  { vendorId: 0x28e9, productId: 0x0189 },   // GigaDevice GD32
  { vendorId: 0x314b, productId: 0x0106 },   // Geehy APM32
];

// Debug probes (CMSIS-DAP) for the "Any keyboard: debug probe" route
// (app/probeui.mjs): WebUSB for CMSIS-DAP v2, WebHID for v1 probes, which
// also qualify by "CMSIS-DAP" in their product name.
// Keep in step with PROBE_USB in app/probe/transport.mjs (app/tests/probe_check.mjs checks it)
const PROBES = [
  { vendorId: 0x2e8a, productId: 0x000c },   // Raspberry Pi Debug Probe / Pico debugprobe
  { vendorId: 0x1a86, productId: 0x8012 },   // WCH-LinkE, ARM (CMSIS-DAP) mode
  { vendorId: 0x0d28, productId: 0x0204 },   // DAPLink / mbed CMSIS-DAP
];
const isProbe = (d) => PROBES.some((p) => p.vendorId === d.vendorId && p.productId === d.productId);
const isProbeHid = (d) => isProbe(d) || /CMSIS-DAP/i.test(d.name || d.productName || "");
// WCH's own chip loader (ROM ISP, bulk transfers, not DFU) for CH32V/F boards:
// app/wchisp.mjs WCH_ISP_USB. Not DFU, so kept out of RECOVERY.
const WCH_ISP = [
  { vendorId: 0x4348, productId: 0x55e0 },
  { vendorId: 0x1a86, productId: 0x55e0 },
];
// Sonix SN34F280 keyboards (app/sonixui.mjs): the update channel is HID
// interface 3 of the running keyboard; where the system gives that interface
// no HID driver (Linux), the page falls back to WebUSB on the same device.
// After a cut-off update the chip's own loader shows up as 0C45:7210.
// Keep in step with SONIX_MODELS and LOADER in app/sonix.mjs
// (app/tests/sonix_check.mjs checks it). Not DFU, so kept out of RECOVERY.
const SONIX_USB = [
  { vendorId: 0x0c45, productId: 0x7210 },   // the chip's loader (one interface)
  { vendorId: 0x0c45, productId: 0x80a2 }, { vendorId: 0x0c45, productId: 0x80b2 },   // AULA MINI 60 HE PRO
  { vendorId: 0x0c45, productId: 0x80a1 }, { vendorId: 0x0c45, productId: 0x8032 },   // AULA MINI 60 HE MAX / HE
  { vendorId: 0x38a6, productId: 0x2729 }, { vendorId: 0x38a6, productId: 0x2742 },   // AULA F75 HE
  { vendorId: 0x0c45, productId: 0x80b1 }, { vendorId: 0x0c45, productId: 0x8043 },   // AJAZZ AK820 / AK980 MAX HE (Sonix)
  { vendorId: 0x0c45, productId: 0x8092 },   // Epomaker HE80
  { vendorId: 0x0c45, productId: 0x80b5 },   // Langtu BOOM68
  { vendorId: 0x0c45, productId: 0x80f4 }, { vendorId: 0x0c45, productId: 0x0256 }, { vendorId: 0x0c45, productId: 0x80d6 },   // Dark Project Frame 83, IO Type 68 / 84
  { vendorId: 0x0c45, productId: 0x80ac },   // Red Square Alumix 104 Yotei
  { vendorId: 0x30fa, productId: 0x1440 },   // Fantech ATOM HE68
];
const isRecovery = (d) => RECOVERY.some((r) => r.vendorId === d.vendorId && r.productId === d.productId)
  || WCH_ISP.some((r) => r.vendorId === d.vendorId && r.productId === d.productId)
  || SONIX_USB.some((r) => r.vendorId === d.vendorId && r.productId === d.productId);

// Any keyboard (3.0): besides the makers above, the page may see any HID device
// that has a part of its maker's own (usage page FF00 and up: where settings
// and updates go), and so nearly every Hall effect keyboard and its update
// mode. The page lists only what app/devices.mjs or app/route.mjs knows how to
// treat, and app/sendguard.mjs still checks every report it sends. A plain
// keyboard or mouse with no such part stays invisible.
const hasMakerPart = (d) => (d.collections || []).some((c) => c.usagePage >= 0xff00);
// USB devices the page named (allow-device): the update mode in a recording
const named = new Set();
const isNamed = (d) => named.has(`${d.vendorId}:${d.productId}`);
const mayHid = (d) => VENDORS.has(d.vendorId) || isProbeHid(d) || hasMakerPart(d) || isNamed(d);

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
]);

// Besides USB (asked through the handlers below), the page may only copy text
const PAGE_MAY = new Set(["hid", "usb", "clipboard-sanitized-write"]);

const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

// The page loads only its own files: no scripts, frames or calls to the web
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

// Nothing here checks spelling, yet Chromium fetches a dictionary from Google
// at every start as long as a language is set
app.on("session-created", (s) => { try { s.setSpellCheckerLanguages([]); s.setSpellCheckerEnabled(false); } catch { /* the system's own checker: nothing to fetch */ } });

let mainWin = null;
// A box in the page is writing to a keyboard: awake, and closing asks first
const writing = createWriting({ powerSaveBlocker, ask: () => dialog.showMessageBoxSync(mainWin, { type: "warning", buttons: ["Keep going", "Close anyway"], defaultId: 0, cancelId: 0, title: "Your keyboard is being written", message: "Soul HE is still writing to your keyboard.", detail: "If you close it now, the keyboard does not type until this is finished. It would wait for a firmware, and Soul HE can finish it later." }) === 1 });
ipcMain.handle("writing", (e, on) => writing.set(on === true));
function createWindow() {
  // never bigger than the screen has room for (a laptop at 150 or 200 %)
  const room = screen.getPrimaryDisplay().workAreaSize, fit = (w, h) => [Math.min(w, room.width), Math.min(h, room.height)];
  const [width, height] = fit(1180, 900), [minWidth, minHeight] = fit(900, 640);
  const win = mainWin = new BrowserWindow({
    width, height, minWidth, minHeight,
    backgroundColor: "#0f1115", title: "Soul HE", autoHideMenuBar: true,
    icon: path.join(__dirname, "web", "icon.png"),
    // started by Windows sign-in (--hidden): in the tray, no window
    show: !bg.hidden,
    // hidden in the tray, the page still switches profiles on time
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, backgroundThrottling: false, spellcheck: false },
  });
  const wc = win.webContents;
  wc.once("did-finish-load", () => log.write("start", `page ready after ${Date.now() - T0} ms`));
  wc.on("console-message", (e) => { if (e.level === "error") log.write("page error", `${e.message} (${String(e.sourceId).split("/").pop()}:${e.lineNumber})`); });
  wc.on("did-fail-load", (e, code, why, url, main) => { if (main) log.write("page did not open", `${why} ${code}`); });
  wc.on("did-finish-load", () => writing.set(false));
  // The page is writing and does not want to go. Reload or close: preventDefault lets it go
  wc.on("will-prevent-unload", (e) => { if (writing.mayLeave(true)) e.preventDefault(); else bg.quitting = false; });
  wc.on("unresponsive", () => log.write("page", "not answering"));
  // A page that crashed comes back by itself, once a minute at most
  let again = 0;
  wc.on("render-process-gone", (e, d) => {
    log.write("page crashed", `${d.reason} ${d.exitCode}`);
    if (d.reason === "clean-exit" || bg.quitting || Date.now() - again < 60000) return;
    again = Date.now();
    setTimeout(() => { if (!win.isDestroyed()) wc.reload(); }, 500);
  });
  win.loadURL(`${ORIGIN}/index.html`);
  // Closing hides to the tray while Switch by game is on (tray.js)
  win.on("close", (e) => {
    // a keyboard half way through its maker's update has no firmware on it
    if (recording.updating && !bg.quitting) {
      const n = dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Keep going", "Close anyway"], defaultId: 0, cancelId: 0, title: "The update is still running", message: "Your keyboard's update is still running.", detail: "Closing Soul HE now closes the maker's page too, and can leave the keyboard without firmware." });
      if (n === 0) { e.preventDefault(); return; }
    }
    if (!writing.mayLeave()) { e.preventDefault(); return; }
    bg.onClose(e, win);
  });
  win.on("closed", () => app.quit());        // a maker's window left open does not keep the program running
  win.on("query-session-end", (e) => { if (writing.on) e.preventDefault(); });   // Windows says that this program is busy
  win.on("session-end", () => { bg.quitting = true; });   // Windows signing out or shutting down
  // The page stops drawing and reading live views while nobody can see it
  const seen = () => { bg.update(); if (!win.isDestroyed()) win.webContents.send("window-seen", win.isVisible() && !win.isMinimized()); };
  for (const ev of ["show", "hide", "minimize", "restore"]) win.on(ev, seen);
  wc.on("did-finish-load", seen);
  // Links to the web open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!isOurUrl(url)) e.preventDefault(); });
}

app.whenReady().then(() => {
  protocol.handle("app", async (req) => {
    const got = fileFromAppUrl(WEB, req.url);
    if (got.status) return new Response("no", { status: got.status });
    // read here instead of through net.fetch: over a hundred small files at each start
    let body;
    try { body = await fs.promises.readFile(got.file); } catch { return new Response("no", { status: 404 }); }
    const headers = { "content-type": TYPES[path.extname(got.file)] || "application/octet-stream" };
    if (got.file.endsWith(".html")) headers["content-security-policy"] = CSP;
    return new Response(body, { headers });
  });
  Menu.setApplicationMenu(menu());
  const ses = session.defaultSession;
  // Only our own page gets USB, and only for the devices above
  ses.setPermissionCheckHandler((wc, permission, origin) => (permission === "hid" || permission === "usb") && origin === ORIGIN);
  ses.setPermissionRequestHandler((wc, permission, cb, d) => cb(PAGE_MAY.has(permission) && isOurUrl(d.requestingUrl)));
  // WebUSB only for the chip recovery modes this program writes in, debug probes, and an update mode the page named
  ses.setDevicePermissionHandler((d) => d.origin === ORIGIN && (d.deviceType === "hid" ? mayHid(d.device) : d.deviceType === "usb" && (isRecovery(d.device) || isProbe(d.device) || isNamed(d.device))));
  ses.on("select-usb-device", (event, details, callback) => {
    event.preventDefault();
    const pick = details.deviceList.find(isNamed) || details.deviceList.find(isRecovery) || details.deviceList.find(isProbe);
    callback(pick ? pick.deviceId : "");
  });
  ses.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    // a keyboard request lists only keyboards (it filters by their vendor IDs);
    // a probe request may also list keyboards with a vendor page, so a probe wins
    const pick = details.deviceList.find(isNamed) || details.deviceList.find(isProbeHid) || details.deviceList.find((d) => VENDORS.has(d.vendorId)) || details.deviceList.find(hasMakerPart);
    callback(pick ? pick.deviceId : "");
  });
  bg.moved();
  createWindow();
  bg.update();
  // Awake again: the keyboard may have come back without saying so
  powerMonitor.on("resume", () => { log.write("power", "awake again"); if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send("woke"); });
});
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (e) => { if (!writing.mayLeave()) { e.preventDefault(); bg.quitting = false; return; } bg.quitting = true; recording.quit(); });
// Opened again: show the copy that runs. Not when Windows' sign-in entry did it.
app.on("second-instance", (e, argv) => { if (!startsHidden(argv)) bg.show(); });

// Game watcher (off until the page turns it on): the name of the program in
// front, so the page can switch profile per game. The
// tray icon follows it (on: closing the window keeps it running).
const gameWatcher = registerWatcherIpc(ipcMain, () => mainWin, { onChange: () => bg.update() });
app.on("will-quit", () => gameWatcher.stop());
const bg = createBackground({
  app, Tray, Menu, icon: path.join(__dirname, "web", "icon.png"),
  getWin: () => mainWin, isWatching: () => gameWatcher.on,
  sendToPage: (ch, v) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, v); },
});
// "Start with Windows (in the tray)", off until the page's checkbox (null reads it)
ipcMain.handle("start-with-windows", (e, on) => bg.startWithWindows(on === true || on === false ? on : null));
// The tray's Switch by game could not turn on (no keyboard yet): show why
ipcMain.handle("show-window", () => bg.show());
// Windows check (2.10): reads Windows settings that cost taps or time; a fix
// runs only when the page's Fix button is pressed, and has an Undo
require("./wincheck").registerWinCheckIpc(ipcMain);

// The bundled firmware file (path inside web/, checked to stay inside it)
ipcMain.handle("read-bundled", (e, rel) => new Uint8Array(fs.readFileSync(bundledFile(WEB, rel))));

// Firmware catcher: a maker's own updater page in a window of this program,
// keeping a copy of every firmware file it downloads (see catcher.js)
ipcMain.handle("open-catcher", (e, url) => openCatcher(String(url), (msg) => {
  if (!mainWin || mainWin.isDestroyed()) return;
  if (msg.type === "caught") msg.item.bytes = new Uint8Array(fs.readFileSync(msg.item.file));
  mainWin.webContents.send("catcher", msg);
}));

// Record my keyboard's own update (3.0): the maker's page in the same kind of
// window, with every packet between it and the keyboard written down, or a
// maker's Windows program through USBPcap (see record.js)
const recording = registerRecordIpc(ipcMain, () => mainWin, { app, log: log.write });

// The update mode in a recording (app/learn): the page names it by its IDs, so
// it can be opened when it shows up. Only while the program runs.
ipcMain.handle("allow-device", (e, vid, pid) => {
  if (![vid, pid].every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffff) || !vid || named.size > 100) throw new Error("not a USB device");
  named.add(`${vid}:${pid}`);
  return true;
});

// "Save a report": one text file to send when something is wrong (logbook.js).
// info: { devices, usb, notes } from the page; from the menu, the page is
// asked for what it sees.
function saveReport(info = {}) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const text = reportText({ version: app.getVersion(), devices: list(info.devices), usb: list(info.usb), notes: info.notes || "", log: log.tail(200), scrub });
  const folder = path.join(docs(), "Soul HE", "reports");
  fs.mkdirSync(folder, { recursive: true });
  const stem = `soul-he-report-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}`;
  let file = path.join(folder, `${stem}.txt`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(folder, `${stem}-${n}.txt`);
  fs.writeFileSync(file, text);
  return file;
}
ipcMain.handle("save-report", (e, info) => { const file = saveReport(info || {}); shell.showItemInFolder(file); return file; });
const SEEN = `Promise.all([navigator.hid?.getDevices() ?? [], navigator.usb?.getDevices() ?? []]).then(([h, u]) => ({
  devices: h.map((d) => ({ vendorId: d.vendorId, productId: d.productId, productName: d.productName, collections: d.collections.map((c) => ({ usagePage: c.usagePage, usage: c.usage })) })),
  usb: u.map((d) => ({ vendorId: d.vendorId, productId: d.productId, productName: d.productName })) }))`;
async function reportFromMenu() {
  let info = {};
  try { info = await Promise.race([mainWin.webContents.executeJavaScript(SEEN), new Promise((r) => setTimeout(() => r({}), 3000))]); } catch { /* the page is gone: the log says why */ }
  shell.showItemInFolder(saveReport(info));
}
const openDocs = (sub) => { const f = path.join(docs(), "Soul HE", sub); fs.mkdirSync(f, { recursive: true }); shell.openPath(f); };
ipcMain.handle("open-folder", (e, sub) => { if (!["backups", "reports", "recordings"].includes(sub)) throw new Error("not a folder of this program"); openDocs(sub); });
// The menu (press Alt). The usual copy and paste keys come with "Edit".
const menu = () => Menu.buildFromTemplate([
  { label: "Soul HE", submenu: [
    { label: "Save a report…", click: reportFromMenu },
    { label: "Open the backups folder", click: () => openDocs("backups") },
    { label: "Open the recordings folder", click: () => openDocs("recordings") },
    { type: "separator" },
    { label: "Reload the page", accelerator: "CmdOrCtrl+R", click: () => mainWin?.webContents.reload() },
    { label: "Quit", accelerator: "CmdOrCtrl+Q", click: () => app.quit() },
  ] },
  { role: "editMenu", label: "Edit" },
  { label: "View", submenu: [{ role: "zoomIn" }, { role: "zoomOut" }, { role: "resetZoom" }, { role: "togglefullscreen" }] },
]);

// Updater watcher (off until the page turns it on, stops by itself after 15
// minutes): copies firmware-looking files a maker's updater program puts in
// Temp, AppData, Downloads or its own folder, before it deletes them, into
// Documents\Soul HE\caught-firmware (see updwatch.js). Reads and copies only.
const updWatcher = registerUpdWatchIpc(ipcMain, () => mainWin, { app, dialog });
app.on("will-quit", () => updWatcher.stop());

// Search this PC (one search, started by the owner, with Stop): Temp, the
// folders and download caches of known keyboard driver apps, Downloads and
// one picked folder, for a firmware an app left behind (see pcscan.js).
// Reads only; never opens sign-ins, cookies, history or browser storage.
const pcScan = registerPcScanIpc(ipcMain, () => mainWin, { app, dialog });
app.on("will-quit", () => pcScan.stop());

// Read back a file this program saved (stock downloads), to check it
ipcMain.handle("read-saved", (e, file) => {
  const p = savedPath(path.join(docs(), "Soul HE"), file);
  if (!p) throw new Error("not a file this program saved");
  return new Uint8Array(fs.readFileSync(p));
});
ipcMain.handle("show-folder", (e, folder) => {
  const p = savedPath(path.join(docs(), "Soul HE"), folder);
  if (p) shell.openPath(p);
});

// Keep a copy of the MadLions settings read off the keyboard, in
// Documents\Soul HE\settings-backup (plain JSON, a name the page picks)
ipcMain.handle("save-settings", (e, name, text) => {
  if (!/^[\w.-]{1,80}\.json$/.test(name) || typeof text !== "string" || text.length > 1e6) throw new Error("bad settings file");
  return keepFile(path.join(docs(), "Soul HE", "settings-backup"), name, Buffer.from(text));   // another keyboard's file with that name stays
});

// The keyboard's settings, kept by itself (backups.js, app/autobackup.mjs)
const backups = createBackups({ folder: () => path.join(docs(), "Soul HE", "backups") });
ipcMain.handle("backup-keep", (e, name, text) => backups.keep(name, text));
ipcMain.handle("backup-list", () => backups.list());
ipcMain.handle("backup-read", (e, name) => backups.read(name));

// "Soul HE 3.0.1 is out" (newver.js): null asks (once a day at most), true or
// false turns it on or off. The page only gets a version and a link.
const newVersion = createNewVersion({ dir: app.getPath("userData"), version: app.getVersion(), fetch: (u, o) => net.fetch(u, o) });
ipcMain.handle("new-version", (e, on) => (typeof on === "boolean" ? newVersion.set(on) : newVersion.check()));
ipcMain.handle("open-new-version", async () => { const l = (await newVersion.check()).latest; if (l) shell.openExternal(l.url); return !!l; });

// "Tell us how it went" (app/feedback.mjs): the user's and PC's name and their
// folders out of the text, and only this repository's new-issue address opens,
// in the normal browser. The person presses Submit there.
ipcMain.handle("for-issue", (e, texts) => ({ version: app.getVersion(), texts: (Array.isArray(texts) ? texts : []).slice(0, 20).map((t) => scrub(String(t).slice(0, 4000))) }));
ipcMain.handle("open-issue", async (e, url) => { if (!isIssueUrl(url)) return false; await shell.openExternal(url); return true; });

// Firmware files the auto-build used and made: the keyboard's stock file in
// Documents\Soul HE\stock-backup, the Soul file built for it in ...\built
ipcMain.handle("save-firmware", (e, kind, name, bytes) => {
  const sub = { stock: "stock-backup", built: "built" }[kind];
  if (!sub || !/^[\w.-]{1,100}\.bin$/.test(String(name)) || !(bytes instanceof Uint8Array) || bytes.length > 4 << 20) throw new Error("bad firmware file");
  const folder = path.join(docs(), "Soul HE", sub);
  return keepFile(folder, name, bytes, { replace: kind === "built" });   // read back from the disk
});

// Keyboard info as a text file in Documents\Soul HE\keyboard-info, opened in
// Notepad (or whatever opens .txt files) so it can be read or sent on
ipcMain.handle("save-info", async (e, name, text) => {
  if (!/^[\w.-]{1,80}\.(txt|json)$/.test(name) || typeof text !== "string" || text.length > 1e6) throw new Error("bad info file");
  const folder = path.join(docs(), "Soul HE", "keyboard-info");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, name);
  fs.writeFileSync(file, text.replace(/\r?\n/g, "\r\n"));
  if (/txt$/.test(name)) shell.openPath(file); else shell.showItemInFolder(file);   // .json: to pass on
  return file;
});

// Save the keyboard's stock firmware from MadLions' own update server, the
// same files its web updater installs, into Documents\Soul HE\stock-backup.
// The address is firmware/<vid>/<update-mode pid>/<model mark>. The page
// passes the marks to try (app/casefree.mjs stockMarks: the name from
// MadLions' own driver, then the other case); without them "Mad68" /
// "Mad60" are guessed from the model name, the other one tried next.
ipcMain.handle("download-stock", async (e, vid, boot, name = "", given = []) => {
  if (vid !== 0x373b || !Number.isInteger(boot) || boot < 0 || boot > 0xffff) throw new Error("not a MadLions keyboard");
  const ok = Array.isArray(given) && given.length <= 6 && given.every((m) => typeof m === "string" && /^[A-Za-z0-9-]{1,32}$/.test(m));
  const marks = ok && given.length ? given : /60|63/.test(String(name)) ? ["Mad60", "Mad68"] : ["Mad68", "Mad60"];
  const folder = path.join(docs(), "Soul HE", "stock-backup");
  fs.mkdirSync(folder, { recursive: true });
  const files = [];
  const model = String(name).replace(/^MADLIONS /, "").replace(/[^\w]+/g, "-");
  for (const mark of marks) {
    for (const suffix of ["/list", "-private", "-performance"]) {
      const url = `https://api-hub-cloud.atk.pro/firmware/${vid}/${boot}/${mark}${suffix}`;
      let res;
      try { res = await net.fetch(url, { signal: AbortSignal.timeout(20000) }); } catch { continue; }
      if (!res.ok) continue;
      let data;
      try { data = (await res.json()).data; } catch { continue; }
      for (const entry of Array.isArray(data) ? data : data ? [data] : []) {
        if (!entry || typeof entry.file !== "string" || !entry.file.startsWith("https://")) continue;
        let bin;
        try { bin = await net.fetch(entry.file, { signal: AbortSignal.timeout(30000) }); } catch { continue; }
        if (!bin.ok) continue;
        const bytes = await bytesWithin(bin, FW_MAX);
        if (!bytes) continue;
        const dest = path.join(folder, `${model || mark}_${suffix.replace(/[/-]/g, "")}_v${String(entry.version).replace(/[^\w.]/g, "")}.bin`);
        files.push(keepFile(folder, path.basename(dest), bytes));
      }
    }
    if (files.length) break;
  }
  return { folder, files };
});

// A RongYuan keyboard's stock firmware from RongYuan's own firmware server
// (the one its maker's driver updates from; no sign-in). By the dev_id the
// keyboard reports. The page unpacks and checks it (app/casefree.mjs).
ipcMain.handle("ry-cloud", async (e, devId) => {
  if (!Number.isInteger(devId) || devId <= 0 || devId > 0xffff) throw new Error("bad model number");
  const api = "https://api2.rongyuan.tech:3816";
  const res = await net.fetch(`${api}/api/v2/get_fw_version`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dev_id: devId }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`RongYuan's server has no firmware for model ${devId} (HTTP ${res.status}).`);
  const j = await res.json();
  const data = j && (j.data || j);
  const file = data && data.file_path;
  if (typeof file !== "string" || !/^[\w./-]{1,200}$/.test(file) || file.includes("..")) throw new Error(`RongYuan's server has no firmware for model ${devId}.`);
  const bin = await net.fetch(`${api}/download/${file}`, { signal: AbortSignal.timeout(30000) });
  if (!bin.ok) throw new Error(`The firmware download from RongYuan failed (HTTP ${bin.status}).`);
  const bytes = await bytesWithin(bin, 4 << 20);
  if (!bytes) throw new Error("The download from RongYuan is far too big for a keyboard firmware.");
  return { bytes: new Uint8Array(bytes), version: String(data.version_str || ""), file };
});

// Windows needs a driver (its own WinUSB) on the chip's recovery mode before
// WebUSB can reach it: QMK's driver installer, for the chip in front of us only
// (its line of drivers/drivers.txt): it replaces what other programs put there.
// It asks for administrator rights; resolves when it has finished.
ipcMain.handle("install-recovery-driver", async (e, vid, pid) => {
  if (process.platform !== "win32") return { ok: true, note: "Only Windows needs a driver." };
  const dir = app.isPackaged ? path.join(process.resourcesPath, "drivers") : path.join(__dirname, "drivers");
  const exe = path.join(dir, "qmk_driver_installer.exe"), all = path.join(dir, "drivers.txt");
  if (!fs.existsSync(exe) || !fs.existsSync(all)) throw new Error("The driver installer is missing from this program.");
  const one = driverFor(fs.readFileSync(all, "utf8"), vid, pid);
  if (!one) throw new Error("This program has no driver for that chip.");
  const tmp = fs.mkdtempSync(path.join(app.getPath("temp"), "soul-he-driver-")), list = path.join(tmp, "driver.txt");
  fs.writeFileSync(list, one);
  const { spawn } = require("node:child_process");
  const ps = `$p = Start-Process -FilePath '${exe.replace(/'/g, "''")}' -ArgumentList '--all','--force','"${list.replace(/'/g, "''")}"' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
  return await new Promise((resolve) => {
    const c = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true });
    c.on("exit", (code) => resolve({ ok: code === 0, code }));
    c.on("error", (e) => resolve({ ok: false, error: e.message }));
  }).finally(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows clears it */ } });
});
