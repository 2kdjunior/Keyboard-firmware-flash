// Soul HE desktop program: the Soul 68 HE app in its own window, with USB
// (WebHID) access to keyboards, the bundled firmware, and a stock backup.
const { app, BrowserWindow, protocol, net, ipcMain, session, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const WEB = path.join(__dirname, "web");
const ORIGIN = "app://soul";
// Keyboards this program may talk to: MadLions, the Soul firmware (pid.codes
// 1209:0001) and Wooting (only to say it is not supported)
const VENDORS = new Set([0x373b, 0x1209, 0x31e3]);

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1180, height: 900, minWidth: 900, minHeight: 640,
    backgroundColor: "#0f1115", title: "Soul HE", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  win.loadURL(`${ORIGIN}/index.html`);
  // Links to the web open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN)) e.preventDefault(); });
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
    const file = path.normalize(path.join(WEB, rel));
    if (!file.startsWith(WEB)) return new Response("no", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const ses = session.defaultSession;
  // Only our own pages get USB, and only for the keyboards above
  ses.setPermissionCheckHandler((wc, permission, origin) => permission === "hid" && origin === ORIGIN);
  ses.setDevicePermissionHandler((d) => d.deviceType === "hid" && d.origin === ORIGIN && VENDORS.has(d.device.vendorId));
  ses.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    const pick = details.deviceList.find((d) => VENDORS.has(d.vendorId));
    callback(pick ? pick.deviceId : "");
  });
  createWindow();
});
app.on("window-all-closed", () => app.quit());

// The bundled firmware file (path inside web/, checked to stay inside it)
ipcMain.handle("read-bundled", (e, rel) => {
  const file = path.normalize(path.join(WEB, rel));
  if (!file.startsWith(path.join(WEB, "firmware"))) throw new Error("not a bundled firmware file");
  return new Uint8Array(fs.readFileSync(file));
});

// Save the keyboard's stock firmware from MadLions' own update server, the
// same files its web updater installs, into Documents\Soul HE\stock-backup
const MARKS = { 0x2027: "Mad68" };
ipcMain.handle("download-stock", async (e, vid, boot) => {
  const mark = MARKS[boot];
  if (!mark) throw new Error("no stock download known for this keyboard");
  const folder = path.join(app.getPath("documents"), "Soul HE", "stock-backup");
  fs.mkdirSync(folder, { recursive: true });
  const files = [];
  for (const suffix of ["/list", "-private", "-performance"]) {
    const url = `https://api-hub-cloud.atk.pro/firmware/${vid}/${boot}/${mark}${suffix}`;
    const res = await net.fetch(url);
    if (!res.ok) continue;
    const data = (await res.json()).data;
    for (const entry of Array.isArray(data) ? data : data ? [data] : []) {
      const bin = await net.fetch(entry.file);
      if (!bin.ok) continue;
      const dest = path.join(folder, `${mark}_${suffix.replace(/[/-]/g, "")}_v${entry.version}.bin`);
      fs.writeFileSync(dest, Buffer.from(await bin.arrayBuffer()));
      files.push(dest);
    }
  }
  return { folder, files };
});
