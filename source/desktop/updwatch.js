// Updater watcher ("Catch it while the updater runs"): many makers' Windows
// updaters download the firmware into %TEMP%, %LOCALAPPDATA%, %APPDATA%,
// their own install folder or Downloads, write it to the keyboard, then
// delete it. While this is on (the owner starts it, it stops by itself after
// 15 minutes), every NEW or CHANGED file in those folders that looks like
// firmware is copied into Documents\Soul HE\caught-firmware\<time>\ before the
// updater can delete it.
//
//  - Looks like firmware: a firmware extension (.bin .hex .fw .dfu .uf2 .mg .x1
//    .zip .img .upd .dat), or by its first bytes (an ARM Cortex-M vector table,
//    Intel HEX, a zip, UF2, DfuSe, a MadLions or RongYuan header), 4 KB to 8 MB.
//  - Copied when it appears and again on every change; the last copy is kept.
//    A file the updater holds locked is tried again every 50 ms for a few
//    seconds. When the file has been quiet for 2 s, or is deleted, or the
//    watch stops, its copy is final and the page is told.
//  - Nothing outside those folders is read. Nothing is uploaded anywhere.
//    Nothing is run. It only reads and copies files.
//
// Plain Node (fs.watch with recursive: true), so desktop/tests/updwatch_check.js
// runs it on Linux against a temp folder tree.
const path = require("node:path");
const nodeFs = require("node:fs");
const crypto = require("node:crypto");
const os = require("node:os");
const { docsOf } = require("./keep");

const FW_EXT = /\.(bin|hex|fw|dfu|uf2|mg|x1|zip|img|upd|dat)$/i;
// Files that are never firmware: not even their first bytes are read
const SKIP_EXT = /\.(txt|log|json|xml|ini|cfg|conf|yaml|yml|db|sqlite|sqlite3|db-wal|db-shm|ldb|lock|pf|etl|evtx|png|jpe?g|gif|ico|bmp|webp|svg|mp3|mp4|wav|ogg|webm|ttf|otf|woff2?|js|mjs|css|html?|map|dll|exe|sys|msi|cab|pdb|lnk|url|ps1|bat|cmd|vbs|reg|py|pyc|md|pdf|docx?|xlsx?|pptx?|crdownload|partial)$/i;
// Busy places with nothing of a keyboard updater's in them (browser and GPU caches, Windows' own)
const NOISY = /[\\/](Google[\\/]Chrome|Microsoft[\\/]Edge|BraveSoftware|Mozilla|Opera Software|Vivaldi|Microsoft[\\/]Windows[\\/](INetCache|WebCache|Explorer|Caches|Notifications)|D3DSCache|NVIDIA[\\/](DXCache|GLCache)|AMD[\\/]DxCache|CrashDumps|Cache_Data|Code Cache|GPUCache|Service Worker|Packages[\\/][^\\/]+[\\/](AC|LocalCache)|Temp[\\/]WinSAT)([\\/]|$)/i;
const MIN = 4 * 1024, MAX = 8 * 1024 * 1024;
const LOCKED = new Set(["EBUSY", "EPERM", "EACCES", "EAGAIN", "ELOCKED"]);

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

// What the first bytes of a file say it is (null: not firmware-looking)
function sniff(head, size) {
  if (!head || head.length < 16) return null;
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return "zip";
  if (le32(head, 0) === 0x0a324655 && le32(head, 4) === 0x9e5d5157) return "uf2";
  const text = Buffer.from(head.subarray(0, 16)).toString("latin1");
  if (/^:[0-9A-Fa-f]{10}/.test(text)) return "intel-hex";
  if (text.startsWith("DfuSe")) return "dfuse";
  if (text.startsWith("AT32F405 8KMKB")) return "rongyuan";
  if (size > 18 && 14 + be32(head, 10) + 4 === size && head[0] !== 0 && (head[4] || head[5])) return "madlions";
  const sp = le32(head, 0), reset = le32(head, 4), nmi = le32(head, 8), hard = le32(head, 12);
  const code = (v) => (v & 1) === 1 && ((v >= 0x08000000 && v < 0x08400000) || (v >= 0x100 && v < 0x00200000) || (v >= 0x10000000 && v < 0x10400000));
  if (sp >= 0x20000000 && sp <= 0x20100000 && (sp & 3) === 0 && code(reset) && (code(nmi) || nmi === 0) && (code(hard) || hard === 0) && (nmi || hard)) return "arm-vectors";
  return null;
}

// Is this file one to copy? by name first, then (if the name says nothing) by its first bytes
function looksLikeFirmware(name, size, head) {
  if (size < MIN || size > MAX) return null;
  if (FW_EXT.test(name)) return "name";
  if (SKIP_EXT.test(name)) return null;
  return sniff(head, size);
}

const safeName = (s) => String(s).replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 90) || "file";
const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
const inside = (p, root) => { const r = path.relative(root, p); return r === "" || (!!r && !r.startsWith("..") && !path.isAbsolute(r)); };

// Drop roots that do not exist or sit inside another root
function cleanRoots(roots, fs = nodeFs) {
  const ok = [...new Set(roots.filter(Boolean).map((r) => path.resolve(r)))].filter((r) => { try { return fs.statSync(r).isDirectory(); } catch { return false; } });
  return ok.filter((r) => !ok.some((o) => o !== r && inside(r, o)));
}

class UpdaterWatcher {
  // opts: { roots, destRoot (…\caught-firmware), exclude: [paths], fs, watch, maxMs,
  //         settleMs, retryMs, retries, maxFiles, notify(msg), now }
  constructor(opts = {}) {
    this.fs = opts.fs || nodeFs;
    this.watchFn = opts.watch || ((p, o, cb) => nodeFs.watch(p, o, cb));
    this.rootsWanted = opts.roots || [];
    this.destRoot = opts.destRoot;
    this.exclude = (opts.exclude || []).filter(Boolean).map((p) => path.resolve(p));
    this.maxMs = opts.maxMs ?? 15 * 60 * 1000;
    this.settleMs = opts.settleMs ?? 2000;
    this.retryMs = opts.retryMs ?? 50;
    this.retries = opts.retries ?? 100;
    this.maxFiles = opts.maxFiles ?? 300;
    this.notify = opts.notify || (() => {});
    this.on = false;
    this.watchers = [];
    this.files = new Map();          // source path -> state
    this.caught = [];
    this.shas = new Set();
    this.ignored = new Map();        // source path -> times its first bytes said "not firmware"
  }

  start(extra = null) {
    if (this.on) return { ok: true, folder: this.folder, roots: this.roots, until: this.until, already: true };
    const roots = cleanRoots(extra ? [...this.rootsWanted, extra] : this.rootsWanted, this.fs);
    if (!roots.length) return { ok: false, note: "None of the folders to watch exist on this PC." };
    this.folder = path.join(this.destRoot, stamp());
    this.exclude.push(path.resolve(this.destRoot));
    this.roots = roots;
    this.files.clear(); this.caught = []; this.shas.clear(); this.ignored.clear();
    this.on = true;
    this.watchers = [];
    const failed = [];
    for (const root of roots) {
      try {
        const w = this.watchFn(root, { recursive: true, persistent: false }, (ev, name) => { if (name) this.event(path.join(root, String(name))); });
        w.on?.("error", () => { /* a folder went away: the others keep going */ });
        this.watchers.push(w);
      } catch { failed.push(root); }
    }
    if (!this.watchers.length) { this.on = false; return { ok: false, note: "This PC would not let the folders be watched." }; }
    this.roots = roots.filter((r) => !failed.includes(r));
    this.until = Date.now() + this.maxMs;
    this.timer = setTimeout(() => this.stop("time"), this.maxMs);
    this.notify({ type: "started", folder: this.folder, roots: this.roots, until: this.until });
    return { ok: true, folder: this.folder, roots: this.roots, until: this.until };
  }

  skip(p) {
    if (!this.on) return true;
    if (this.exclude.some((x) => inside(p, x))) return true;
    if (!this.roots.some((r) => inside(p, r))) return true;     // never anything outside the watched folders
    const rel = this.roots.map((r) => path.relative(r, p)).find((r) => r && !r.startsWith(".."));
    return NOISY.test(path.sep + (rel || ""));
  }

  event(p) {
    if (this.skip(p)) return;
    let st = this.files.get(p);
    if (st && st.timer) clearTimeout(st.timer);
    let info;
    try { info = this.fs.statSync(p); } catch (e) {
      if (st) this.finish(st, e.code === "ENOENT" ? "gone" : "unreadable");
      return;
    }
    if (!info.isFile()) return;
    if (!st) {
      if (this.caught.length + this.files.size >= this.maxFiles) return;
      if (info.size > MAX) return;
      const name = path.basename(p);
      if (!FW_EXT.test(name)) {
        if (SKIP_EXT.test(name) || info.size < MIN) return;
        if ((this.ignored.get(p) || 0) >= 5) return;
      }
      st = { src: p, name, dest: null, size: 0, sha: null, copies: 0, tries: 0, timer: null, retry: null, final: false, by: null };
      this.files.set(p, st);
    } else if (st.final) {
      // changed again after its copy was final: a new version
      st.final = false; st.dest = null; st.sha = null; st.copies = 0;
    }
    this.copy(st);
    if (this.files.get(p) === st) st.timer = setTimeout(() => { st.timer = null; this.copy(st); this.finish(st, "quiet"); }, this.settleMs);
  }

  // Read the whole file and keep it, unless it is the same as the last copy
  copy(st) {
    if (!this.on || st.final) return;
    let buf;
    try {
      // a name that says nothing: its first 64 bytes decide before the rest is read
      if (!st.by && !FW_EXT.test(st.name)) {
        const fd = this.fs.openSync(st.src, "r");
        const head = Buffer.alloc(64);
        let n = 0, size = 0;
        try { n = this.fs.readSync(fd, head, 0, 64, 0); size = this.fs.fstatSync(fd).size; } finally { this.fs.closeSync(fd); }
        if (size >= MIN && size <= MAX) {
          const by = looksLikeFirmware(st.name, size, head.subarray(0, n));
          if (!by) { this.ignored.set(st.src, (this.ignored.get(st.src) || 0) + 1); this.drop(st); return; }
        }
      }
      buf = this.fs.readFileSync(st.src);
    } catch (e) {
      if (LOCKED.has(e.code) && st.tries < this.retries) {
        st.tries++;
        clearTimeout(st.retry);
        st.retry = setTimeout(() => { st.retry = null; this.copy(st); }, this.retryMs);
        return;
      }
      if (e.code === "ENOENT") this.finish(st, "gone");
      else if (LOCKED.has(e.code)) { st.lockedOut = true; this.finish(st, "locked"); }
      return;
    }
    st.tries = 0;
    if (buf.length < MIN || buf.length > MAX) return;     // still being written, or too big
    if (!st.by) {
      const by = looksLikeFirmware(st.name, buf.length, buf.subarray(0, 64));
      if (!by) {
        this.ignored.set(st.src, (this.ignored.get(st.src) || 0) + 1);
        this.drop(st);
        return;
      }
      st.by = by;
    }
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    if (sha === st.sha) return;
    try {
      this.fs.mkdirSync(this.folder, { recursive: true });
      if (!st.dest) {
        const base = safeName(st.name);
        let dest = path.join(this.folder, base), n = 2;
        const taken = (d) => this.fs.existsSync(d) || [...this.files.values()].some((o) => o !== st && o.dest === d);
        while (taken(dest)) dest = path.join(this.folder, base.replace(/(\.[^.]*)?$/, `-${n++}$1`));
        st.dest = dest;
      }
      this.fs.writeFileSync(st.dest + ".part", buf);
      this.fs.renameSync(st.dest + ".part", st.dest);
    } catch { return; }
    st.sha = sha; st.size = buf.length; st.copies++;
    if (st.copies === 1) this.notify({ type: "copying", name: st.name, from: st.src, size: buf.length });
  }

  drop(st) {
    clearTimeout(st.timer); clearTimeout(st.retry);
    if (this.files.get(st.src) === st) this.files.delete(st.src);
  }

  // The copy is final: tell the page (once per distinct file)
  finish(st, why) {
    if (st.final) return;
    clearTimeout(st.timer); clearTimeout(st.retry);
    st.timer = st.retry = null;
    if (!st.dest || !st.sha) {
      this.drop(st);
      if (why === "locked" || (why === "gone" && st.tries)) this.notify({ type: "missed", name: st.name, from: st.src, why: "The updater kept this file locked until it deleted it, so no copy could be made." });
      return;
    }
    st.final = true;
    if (this.shas.has(st.sha)) {
      // the same file again (moved, or written twice): one copy is enough
      try { this.fs.unlinkSync(st.dest); } catch { /* fine */ }
      this.files.delete(st.src);
      return;
    }
    this.shas.add(st.sha);
    const item = { file: st.dest, name: path.basename(st.dest), from: st.src, size: st.size, sha256: st.sha, gone: why === "gone", copies: st.copies, by: st.by };
    this.caught.push(item);
    try {
      this.fs.appendFileSync(path.join(this.folder, "caught.txt"),
        `${new Date().toISOString()}  ${item.name}  ${item.size} bytes  sha256 ${item.sha256}\r\n    from ${item.from}${item.gone ? " (the updater deleted it)" : ""}\r\n`);
    } catch { /* the copy itself is what matters */ }
    this.notify({ type: "caught", folder: this.folder, item });
    if (why === "gone") this.files.delete(st.src);
  }

  stop(reason = "user") {
    if (!this.on) return { ok: true, count: this.caught.length, folder: this.folder };
    clearTimeout(this.timer);
    for (const w of this.watchers) try { w.close(); } catch { /* gone */ }
    this.watchers = [];
    // one last copy of everything still open, then final
    for (const st of [...this.files.values()]) {
      if (st.final) continue;
      clearTimeout(st.timer); clearTimeout(st.retry);
      this.copy(st);
      this.finish(st, "stop");
    }
    this.on = false;
    this.files.clear();
    const r = { ok: true, count: this.caught.length, folder: this.folder, reason };
    this.notify({ type: "stopped", ...r });
    return r;
  }
}

// The folders to watch on this PC (Windows: %TEMP%, %LOCALAPPDATA%, %APPDATA%, Downloads)
function defaultRoots(app, env = process.env, platform = process.platform) {
  const get = (n) => { try { return app.getPath(n); } catch { return null; } };
  if (platform === "win32") return [env.TEMP || os.tmpdir(), env.LOCALAPPDATA, env.APPDATA, get("downloads")].filter(Boolean);
  return [os.tmpdir(), get("appData"), get("downloads")].filter(Boolean);
}

// A folder the owner picked (the updater's install folder): a real folder,
// not a whole drive and not the whole user folder
function checkExtra(p, fs = nodeFs, home = os.homedir()) {
  if (typeof p !== "string" || !p || !path.isAbsolute(p)) return "Pick a folder.";
  const r = path.resolve(p);
  if (path.parse(r).root === r) return "A whole drive is too much to watch. Pick the updater's own folder.";
  if (path.resolve(home) === r) return "Your whole user folder is too much to watch. Pick the updater's own folder.";
  try { if (!fs.statSync(r).isDirectory()) return "That is not a folder."; } catch { return "That folder does not exist."; }
  return null;
}

// IPC for the page: "updwatch-start" (extra folder or null), "updwatch-stop",
// "updwatch-pick" (a folder dialog); news goes to the window as "updwatch".
// A caught file's bytes are sent with it so the page can check it.
function registerUpdWatchIpc(ipcMain, getWin, { app, dialog, fs = nodeFs, watch, maxMs, settleMs, roots, destRoot } = {}) {
  const send = (msg) => {
    const win = getWin();
    if (!win || win.isDestroyed()) return;
    if (msg.type === "caught") { try { msg = { ...msg, item: { ...msg.item, bytes: new Uint8Array(fs.readFileSync(msg.item.file)) } }; } catch { /* sent without bytes */ } }
    win.webContents.send("updwatch", msg);
  };
  let w = null;
  ipcMain.handle("updwatch-start", (e, extra = null) => {
    if (extra != null) { const bad = checkExtra(extra, fs); if (bad) return { ok: false, note: bad }; }
    if (w && w.on) return w.start();
    const docs = path.join(docsOf(app), "Soul HE");
    w = new UpdaterWatcher({
      roots: roots || defaultRoots(app), destRoot: destRoot || path.join(docs, "caught-firmware"),
      exclude: [docs, (() => { try { return app.getPath("userData"); } catch { return null; } })()],
      fs, watch, maxMs, settleMs, notify: send,
    });
    return w.start(extra);
  });
  ipcMain.handle("updwatch-stop", () => (w ? w.stop("user") : { ok: true, count: 0 }));
  ipcMain.handle("updwatch-pick", async () => {
    if (!dialog) return null;
    const win = getWin();
    const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: "The folder your maker's updater is installed in", properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths?.[0]) return null;
    const bad = checkExtra(r.filePaths[0], fs);
    return bad ? { error: bad } : { folder: r.filePaths[0] };
  });
  return { stop: () => w?.stop("quit"), get watcher() { return w; } };
}

module.exports = { UpdaterWatcher, registerUpdWatchIpc, looksLikeFirmware, sniff, cleanRoots, defaultRoots, checkExtra, FW_EXT, MIN, MAX };
