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
//
// With `record` on (desktop/record.js) the same window also keeps every packet
// between the page and the keyboard: desktop/recpreload.js listens to the
// browser's USB calls and desktop/recorder.js writes them down.
const { BrowserWindow, session, net, app, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { docsOf, keepFile } = require("./keep");
const { bytesWithin } = require("./appurl");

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

// Which device a page gets when it asks for one. The page's own filter made the
// list; the program picks the keyboard being recorded, or the one that just
// showed up (its update mode is another USB device), and asks only when that
// does not settle it. An empty list waits: after a restart the page may ask
// before Windows has the keyboard back.
class Picker {
  constructor({ ask = askWhich, waitMs = 45000, settleMs = 300 } = {}) {
    this.ask = ask; this.waitMs = waitMs; this.settleMs = settleMs;
    this.want = {}; this.win = () => null;
    this.granted = new Set();        // what the owner's page was given, for as long as the program runs
    this.known = new Set();          // devices listed before
    this.open = new Set();
  }
  static key(kind, d) { return `${kind}:${Number(d.vendorId) || 0}:${Number(d.productId) || 0}`; }
  allowed(kind, d) { return this.granted.has(Picker.key(kind, d)); }
  cancel() { for (const end of [...this.open]) end(null); }
  // list: the devices now; onAdded(cb): news of more, returns "stop listening"
  choose(kind, list, onAdded, callback) {
    list = [...list];
    let timer = null, stop = () => {}, finished = false, deciding = false;
    const end = (d) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer); stop(); this.open.delete(end);
      if (d) this.granted.add(Picker.key(kind, d));
      for (const x of list) this.known.add(x.deviceId);
      try { callback(d ? d.deviceId : ""); } catch { /* the page went away */ }
    };
    const decide = () => {
      deciding = true;
      const best = this.rank(list);
      if (best.length === 1) end(best[0]);
      else Promise.resolve(this.ask(best, this.win())).then(end, () => end(null));
    };
    this.open.add(end);
    stop = onAdded((d) => {
      if (deciding || list.some((x) => x.deviceId === d.deviceId)) return;
      list.push(d);
      clearTimeout(timer);
      timer = setTimeout(decide, this.settleMs);      // its other parts follow
    });
    if (list.length) decide();
    else timer = setTimeout(() => end(null), this.waitMs);
  }
  // The likeliest devices: one when it is clear which
  rank(list) {
    const same = (a, b) => a.vendorId === b.vendorId && a.productId === b.productId && (a.name || a.productName) === (b.name || b.productName) && (a.serialNumber || "") === (b.serialNumber || "");
    const one = list.filter((d, i) => list.findIndex((x) => same(x, d)) === i);
    const { vid, pid } = this.want;
    const score = (d) => (vid && d.vendorId === vid ? (pid && d.productId === pid ? 3 : 2) : 0) + (this.known.size && !this.known.has(d.deviceId) ? 2 : 0);
    const top = Math.max(...one.map(score));
    return one.filter((d) => score(d) === top);
  }
}
async function askWhich(list, win) {
  const some = list.slice(0, 8);
  const hex = (n) => (n || 0).toString(16).toUpperCase().padStart(4, "0");
  const opts = { type: "question", title: "Which one is your keyboard?", message: "Which one is your keyboard?", buttons: [...some.map((d) => `${d.name || d.productName || d.displayName || d.portName || "USB device"} (${hex(d.vendorId)}:${hex(d.productId)})`), "None of these"], cancelId: some.length, noLink: true };
  const { response } = await (win && !win.isDestroyed() ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
  return some[response] || null;
}

const picker = new Picker();
let ready = null, listener = null, recording = false, openWin = null;
// The makers' pages' own session: nothing is kept after the program closes,
// and all a page may ask for is a USB device
function catcherSession() {
  if (ready) return ready;
  const ses = ready = session.fromPartition("catcher");
  // the browser name without this program's: some makers' pages let only Chrome in
  ses.setUserAgent(ses.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w.-]+\/[\w.-]+/g, ""));
  const USB = new Set(["hid", "usb", "serial"]);
  ses.setPermissionCheckHandler((wc, permission) => USB.has(permission));
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(USB.has(permission) || permission === "clipboard-sanitized-write"));
  ses.setDevicePermissionHandler((d) => picker.allowed(d.deviceType, d.device));
  const added = (event) => (cb) => { const f = (e, d) => cb(d && d.device ? d.device : d); ses.on(event, f); return () => ses.off(event, f); };
  ses.on("select-hid-device", (event, details, callback) => { event.preventDefault(); picker.choose("hid", details.deviceList, added("hid-device-added"), callback); });
  ses.on("select-usb-device", (event, details, callback) => { event.preventDefault(); picker.choose("usb", details.deviceList, added("usb-device-added"), callback); });
  ses.on("select-serial-port", (event, ports, wc, callback) => {
    event.preventDefault();
    const as = (p) => ({ ...p, deviceId: p.portId, vendorId: parseInt(p.vendorId || 0, 10), productId: parseInt(p.productId || 0, 10) });
    picker.choose("serial", ports.map(as), (cb) => added("serial-port-added")((p) => cb(as(p))), callback);
  });
  return ses;
}

// want: { vid, pid } of the keyboard; recorder: a desktop/recorder.js Recorder, or null
function openCatcher(startUrl, notify, { want = {}, recorder = null } = {}) {
  if (!allowedUrl(startUrl)) throw new Error("Only https:// addresses can be opened.");
  if (recording) throw new Error("A recording is running. Stop it first.");
  if (openWin && !openWin.isDestroyed()) throw new Error("A maker's page is already open. Close it first.");
  const site = safeName(new URL(startUrl).hostname);
  const folder = path.join(docsOf(app), "Soul HE", "caught-firmware", site);
  fs.mkdirSync(folder, { recursive: true });
  const log = path.join(folder, "caught.txt");
  const seen = new Set();
  const caught = [];

  const save = (name, buf, from) => {
    if (buf.length < MIN || buf.length > MAX) return;
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    if (seen.has(sha)) return;
    seen.add(sha);
    const file = keepFile(folder, safeName(name), buf);
    fs.appendFileSync(log, `${new Date().toISOString()}  ${path.basename(file)}  ${buf.length} bytes  sha256 ${sha}\r\n    from ${from}\r\n`);
    const item = { file, name: path.basename(file), size: buf.length, sha256: sha, from };
    caught.push(item);
    recorder?.file({ name: item.name, url: from.split(" (")[0], sha256: sha, size: buf.length });
    notify({ type: "caught", folder, item });
  };

  const fetchListed = async (u) => {
    if (seen.has("url:" + u) || !allowedUrl(u)) return;
    seen.add("url:" + u);
    try {
      const res = await net.fetch(u, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) return;
      const buf = await bytesWithin(res, MAX);
      if (buf) save(path.basename(new URL(u).pathname), buf, u + " (listed by the page)");
    } catch { /* gone or blocked */ }
  };

  const ses = catcherSession();
  picker.want = want;
  picker.win = () => win;
  ses.removeAllListeners("will-download");
  ses.on("will-download", (event, item) => {
    const said = item.getTotalBytes();
    if (said > MAX) { item.cancel(); return; }
    item.setSavePath(path.join(folder, safeName(item.getFilename())));
    item.once("done", (e, state) => {
      if (state !== "completed") return;
      const p = item.getSavePath();
      let buf;
      try {
        if (fs.statSync(p).size > MAX) { fs.unlinkSync(p); return; }
        buf = fs.readFileSync(p);
        fs.unlinkSync(p);
      } catch { return; }
      save(item.getFilename(), buf, item.getURL() + " (downloaded)");
    });
  });

  // The recording's listener goes in before the maker's scripts, in every
  // frame and pop-up of this window; without a recording it is not there at all
  if (listener) { ses.unregisterPreloadScript(listener); listener = null; }
  if (recorder) listener = ses.registerPreloadScript({ type: "frame", filePath: path.join(__dirname, "recpreload.js") });
  const webPreferences = { session: ses, contextIsolation: true, sandbox: true, nodeIntegrationInSubFrames: true, backgroundThrottling: false, spellcheck: false };
  const title = recorder ? "Recording - " + new URL(startUrl).hostname : "Firmware catcher - " + new URL(startUrl).hostname;
  const win = new BrowserWindow({ width: 1280, height: 860, title, autoHideMenuBar: true, icon: path.join(__dirname, "web", "icon.png"), webPreferences });
  const windows = new Set();
  const watch = (w) => {
    windows.add(w);
    w.once("closed", () => windows.delete(w));
    const wc = w.webContents;
    if (recorder) wc.on("preload-error", (e, file, err) => notify({ type: "failed", url: startUrl, why: "The recorder could not start: " + err.message }));
    if (recorder) wc.ipc.on("soul-record", (e, page, text) => recorder.add(String(page), String(text)));
    wc.on("will-navigate", (e) => { if (!allowedUrl(e.url)) e.preventDefault(); });
    // a page may ask "leave this page?"; closing the window always works
    wc.on("will-prevent-unload", (e) => e.preventDefault());
    wc.setWindowOpenHandler(({ url }) => (allowedUrl(url) || url === "about:blank" ? { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences } } : { action: "deny" }));
    wc.on("did-create-window", watch);
    catchFiles(wc);
  };
  const catchFiles = (wc) => {
    const dbg = wc.debugger;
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
    dbg.sendCommand("Network.enable", { maxResourceBufferSize: MAX, maxTotalBufferSize: 64 * 1024 * 1024 }).catch(() => { /* closed at once */ });
  };
  watch(win);
  if (recorder) {
    win.on("page-title-updated", (e) => e.preventDefault());
    // a half-written keyboard has no firmware: ask before the page goes away
    win.on("close", (e) => {
      if (recorder.state() !== "updating" || win.forceClose) return;
      const n = dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Keep it open", "Close anyway"], defaultId: 0, cancelId: 0, title: "The update is still running", message: "The update is still running.", detail: "Closing this window now can leave the keyboard without firmware. You could run the maker's update again to fix it." });
      if (n === 0) e.preventDefault();
    });
  }
  recording = !!recorder;
  openWin = win;
  win.on("closed", () => {
    if (openWin === win) openWin = null;
    if (recorder) recording = false;
    picker.cancel();
    for (const w of [...windows]) if (!w.isDestroyed()) w.destroy();
    notify({ type: "closed", folder, count: caught.length });
  });
  win.loadURL(startUrl).catch((e) => { if (!/ERR_ABORTED/.test(e.message)) notify({ type: "failed", url: startUrl, why: e.message }); });
  notify({ type: "opened", folder, url: startUrl });
  return { folder, win };
}

module.exports = { openCatcher, Picker, picker, looksLikeFirmware, urlsIn, allowedUrl };
