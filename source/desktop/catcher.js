// Firmware catcher: opens a keyboard maker's own web driver / updater page in a
// window of this program, and keeps a copy of every firmware file that page
// downloads (or lists), in Documents\Soul HE\caught-firmware\<site>.
//
// Nothing is read off the keyboard itself: the chips in these keyboards lock
// their flash against reading, and the makers' updaters only ever write. The
// one place a stock file shows up is when the maker's page fetches it from the
// maker's server, so that is where it is caught. The page runs exactly as it
// would in Chrome; this only watches its network traffic (Chrome DevTools
// protocol) and saves files that look like firmware.
const { BrowserWindow, session, net, app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

const FW_EXT = /\.(bin|hex|fw|dfu|img|upd|ota|uf2|fwpkg|rbl|ebin)(\?|#|$)/i;
const NOT_FW_MIME = /^(text\/(html|css|javascript)|application\/(javascript|x-javascript|json|wasm)|image\/|font\/|audio\/|video\/)/i;
const MIN = 4 * 1024, MAX = 8 * 1024 * 1024;

function allowedUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol === "https:") return true;
  // plain http only for the program's own self-test
  return process.env.SOULHE_CATCHER_TEST === "1" && u.protocol === "http:" && u.hostname === "127.0.0.1";
}

function looksLikeFirmware(url, mime, size) {
  if (size !== undefined && (size < MIN || size > MAX)) return false;
  if (FW_EXT.test(url)) return true;
  if (/octet-stream|x-binary|x-msdownload/i.test(mime || "")) return true;
  return false;
}

function safeName(s) { return String(s).replace(/[^\w.-]+/g, "_").slice(0, 90) || "file"; }

// URLs of firmware files inside a JSON or text reply (an update list)
function urlsIn(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/https?:\\?\/\\?\/[^\s"'<>]+/g)) {
    const u = m[0].replace(/\\\//g, "/");
    if (FW_EXT.test(u)) out.add(u);
  }
  return [...out];
}

function openCatcher(startUrl, notify) {
  if (!allowedUrl(startUrl)) throw new Error("Only https:// addresses can be opened.");
  const site = safeName(new URL(startUrl).hostname);
  const folder = path.join(app.getPath("documents"), "Soul HE", "caught-firmware", site);
  fs.mkdirSync(folder, { recursive: true });
  const log = path.join(folder, "caught.txt");
  const seen = new Set();
  const caught = [];

  const save = (name, buf, from) => {
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    if (seen.has(sha)) return;
    seen.add(sha);
    let file = path.join(folder, safeName(name));
    if (fs.existsSync(file)) file = file.replace(/(\.\w+)?$/, `-${sha.slice(0, 8)}$1`);
    fs.writeFileSync(file, buf);
    fs.appendFileSync(log, `${new Date().toISOString()}  ${path.basename(file)}  ${buf.length} bytes  sha256 ${sha}\r\n    from ${from}\r\n`);
    const item = { file, name: path.basename(file), size: buf.length, sha256: sha, from };
    caught.push(item);
    notify({ type: "caught", folder, item });
  };

  const fetchListed = async (u) => {
    if (seen.has("url:" + u) || !allowedUrl(u)) return;
    seen.add("url:" + u);
    try {
      const res = await net.fetch(u);
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length >= MIN && buf.length <= MAX) save(path.basename(new URL(u).pathname), buf, u + " (listed by the page)");
    } catch { /* gone or blocked */ }
  };

  const ses = session.fromPartition("catcher");
  ses.setPermissionCheckHandler((wc, permission) => permission === "hid");
  ses.setDevicePermissionHandler((d) => d.deviceType === "hid");
  ses.removeAllListeners("select-hid-device");
  ses.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    callback(details.deviceList[0] ? details.deviceList[0].deviceId : "");
  });
  ses.removeAllListeners("will-download");
  ses.on("will-download", (event, item) => {
    item.setSavePath(path.join(folder, safeName(item.getFilename())));
    item.once("done", (e, state) => {
      if (state !== "completed") return;
      const p = item.getSavePath();
      const buf = fs.readFileSync(p);
      fs.unlinkSync(p);
      save(item.getFilename(), buf, item.getURL() + " (downloaded)");
    });
  });

  const win = new BrowserWindow({
    width: 1280, height: 860, title: "Firmware catcher - " + new URL(startUrl).hostname, autoHideMenuBar: true,
    icon: path.join(__dirname, "web", "icon.png"),
    webPreferences: { session: ses, contextIsolation: true, sandbox: true },
  });
  const dbg = win.webContents.debugger;
  const pending = new Map();
  dbg.attach("1.3");
  dbg.on("message", async (e, method, params) => {
    if (method === "Network.responseReceived") {
      pending.set(params.requestId, { url: params.response.url, mime: params.response.mimeType });
    } else if (method === "Network.loadingFinished") {
      const r = pending.get(params.requestId);
      pending.delete(params.requestId);
      if (!r) return;
      const size = params.encodedDataLength;
      const fw = looksLikeFirmware(r.url, r.mime, size) && !NOT_FW_MIME.test(r.mime || "");
      const list = /json|text\/plain/i.test(r.mime || "");
      if (!fw && !list) return;
      try {
        const body = await dbg.sendCommand("Network.getResponseBody", { requestId: params.requestId });
        if (fw) {
          const buf = body.base64Encoded ? Buffer.from(body.body, "base64") : Buffer.from(body.body, "latin1");
          if (buf.length >= MIN && buf.length <= MAX) save(path.basename(new URL(r.url).pathname) || "firmware.bin", buf, r.url);
        } else {
          const text = body.base64Encoded ? Buffer.from(body.body, "base64").toString("utf8") : body.body;
          for (const u of urlsIn(text)) fetchListed(u);
        }
      } catch { /* body no longer kept */ }
    } else if (method === "Network.loadingFailed") pending.delete(params.requestId);
  });
  dbg.sendCommand("Network.enable", { maxResourceBufferSize: MAX, maxTotalBufferSize: 64 * 1024 * 1024 });
  win.webContents.setWindowOpenHandler(({ url }) => (allowedUrl(url) ? { action: "allow", overrideBrowserWindowOptions: { webPreferences: { session: ses } } } : { action: "deny" }));
  win.on("closed", () => notify({ type: "closed", folder, count: caught.length }));
  win.loadURL(startUrl);
  notify({ type: "opened", folder, url: startUrl });
  return { folder };
}

module.exports = { openCatcher, looksLikeFirmware, urlsIn, allowedUrl };
