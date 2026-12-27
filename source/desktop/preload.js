// What the page may ask the program for: the bundled firmware, a stock
// backup, saving the keyboard's MadLions settings as a file, and the game
// watcher (the name of the program in front, only while it is turned on) and
// its tray (2.25). Everything else goes through WebHID in the page itself.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("soulDesktop", {
  readBundled: (rel) => ipcRenderer.invoke("read-bundled", rel),
  downloadStock: (vid, boot, name, marks) => ipcRenderer.invoke("download-stock", vid, boot, name, Array.isArray(marks) ? marks : []),
  saveSettings: (name, text) => ipcRenderer.invoke("save-settings", name, text),
  saveInfo: (name, text) => ipcRenderer.invoke("save-info", name, text),
  saveFirmware: (kind, name, bytes) => ipcRenderer.invoke("save-firmware", kind, name, bytes),
  // A keyboard is being written: the PC stays awake and closing asks (3.0, app/safewrite.mjs)
  writing: (on) => ipcRenderer.invoke("writing", on === true),
  openCatcher: (url) => ipcRenderer.invoke("open-catcher", url),
  onCatcher: (cb) => ipcRenderer.on("catcher", (e, msg) => cb(msg)),
  // Record the maker's own update (3.0, app/recordui.mjs). { url, vid, pid } opens the
  // maker's page and records; { vid, pid } for a Windows program needs USBPcap
  // (usbStatus: { ok } or { why: "missing" | "restart", page }). News as "record".
  recordWeb: (o) => ipcRenderer.invoke("record-web", o),
  recordUsb: (o) => ipcRenderer.invoke("record-usb", o),
  recordUsbStatus: () => ipcRenderer.invoke("record-usb-status"),
  recordStop: (force = false) => ipcRenderer.invoke("record-stop", force === true),
  onRecord: (cb) => { const f = (e, msg) => cb(msg); ipcRenderer.on("record", f); return () => ipcRenderer.off("record", f); },
  // Let the page open this USB device (the update mode found in a recording)
  allowDevice: (vid, pid) => ipcRenderer.invoke("allow-device", vid, pid),
  // One text file for support: { devices, usb, notes } from the page
  saveReport: (info) => ipcRenderer.invoke("save-report", info),
  // "Tell us how it went": names and folders out of the text; open the filled-in GitHub issue
  forIssue: (texts) => ipcRenderer.invoke("for-issue", texts),
  openIssue: (url) => ipcRenderer.invoke("open-issue", url),
  // Copies of the keyboard's settings, in Documents\Soul HE\backups (3.0)
  keepBackup: (name, text) => ipcRenderer.invoke("backup-keep", name, text),
  keptBackups: () => ipcRenderer.invoke("backup-list"),
  readBackup: (name) => ipcRenderer.invoke("backup-read", name),
  openFolder: (sub) => ipcRenderer.invoke("open-folder", String(sub)),
  // A newer Soul HE (3.0): null asks, true/false sets; { on, version, latest: { version, url } or null }
  newVersion: (on = null) => ipcRenderer.invoke("new-version", on === true || on === false ? on : null),
  openNewVersion: () => ipcRenderer.invoke("open-new-version"),
  // The PC woke up; the window can be seen or not (tray, minimized)
  onWoke: (cb) => ipcRenderer.on("woke", () => cb()),
  onSeen: (cb) => ipcRenderer.on("window-seen", (e, on) => cb(!!on)),
  // Updater watcher: start (with an extra folder or null), stop, pick a folder; news as "updwatch"
  watchUpdater: (on, extra = null) => ipcRenderer.invoke(on ? "updwatch-start" : "updwatch-stop", typeof extra === "string" ? extra : null),
  pickUpdaterFolder: () => ipcRenderer.invoke("updwatch-pick"),
  onUpdWatch: (cb) => ipcRenderer.on("updwatch", (e, msg) => cb(msg)),
  // Search this PC for a firmware a keyboard app left behind: start (with a picked folder or null), stop, pick a folder; news as "pcscan"
  scanPc: (on, extra = null) => ipcRenderer.invoke(on ? "pcscan-start" : "pcscan-stop", typeof extra === "string" ? extra : null),
  pickScanFolder: () => ipcRenderer.invoke("pcscan-pick"),
  onPcScan: (cb) => ipcRenderer.on("pcscan", (e, msg) => cb(msg)),
  readSaved: (file) => ipcRenderer.invoke("read-saved", file),
  showFolder: (folder) => ipcRenderer.invoke("show-folder", folder),
  installRecoveryDriver: (vid, pid) => ipcRenderer.invoke("install-recovery-driver", vid, pid),
  ryCloud: (devId) => ipcRenderer.invoke("ry-cloud", devId),
  watchGames: (on, games) => ipcRenderer.invoke("watch-games", !!on, games),
  onForeground: (cb) => ipcRenderer.on("foreground", (e, name) => cb(String(name))),
  // 2.25: in the tray. The tray menu's Switch by game on/off comes as "tray-watch";
  // Start with Windows (in the tray): null reads it, true/false sets it
  onTrayWatch: (cb) => ipcRenderer.on("tray-watch", (e, on) => cb(!!on)),
  startWithWindows: (on = null) => ipcRenderer.invoke("start-with-windows", on === true || on === false ? on : null),
  showWindow: () => ipcRenderer.invoke("show-window"),
  // Windows check (2.10): read-only checks; a fix / undo only on the user's button press
  winCheck: () => ipcRenderer.invoke("wincheck-run"),
  winFix: (id) => ipcRenderer.invoke("wincheck-fix", String(id)),
  winUndo: (id) => ipcRenderer.invoke("wincheck-undo", String(id)),
});
