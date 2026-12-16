// "Search this PC for my keyboard's firmware" (the desktop program only).
// One search, started by the owner, with a Stop button: it looks through
//   - %TEMP% and %LOCALAPPDATA%\Temp,
//   - the folders of known keyboard driver apps in %APPDATA%, %LOCALAPPDATA%
//     and %LOCALAPPDATA%\Programs (KNOWN_APPS below, and any folder whose
//     name has one of their brand words in it),
//   - the user's Downloads, and one folder the owner picks,
// and runs the firmware finder (app/fwextract.mjs, bytes only) on what it
// finds there. Inside the driver apps' folders it also reads their web
// caches (Chromium / Electron "Cache\Cache_Data": the blockfile format,
// index + data_0..3 + f_xxxxxx, and the Simple Cache format, <hash>_0), so a
// firmware the app once downloaded is found with the address it came from.
//
// What it never does:
//   - open or read anything on the DENY list below (sign-ins, cookies,
//     passwords, history, browser storage): those names are checked before
//     any file call on them (desktop/tests/pcscan_check.js wraps fs to prove
//     it),
//   - follow a link or junction out of the folder it is searching,
//   - read a file over 64 MB, or go on past LIMITS (files, bytes, seconds),
//   - upload, run, decrypt or change anything, or talk to a keyboard.
//
// Plain Node (no Electron in here), so the check runs it on Linux.
const path = require("node:path");
const nodeFs = require("node:fs");
const zlib = require("node:zlib");
const os = require("node:os");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");

//--------------------------------------------------------------------+
// Never opened, never read. The one place this is decided.
//--------------------------------------------------------------------+
// Exact names (any case), files or folders
const DENY_NAMES = new Set([
  "cookies", "cookies-journal", "extension cookies", "safe browsing cookies", "safe browsing cookies-journal",
  "login data", "login data-journal", "login data for account", "login data for account-journal",
  "web data", "web data-journal", "local state", "network persistent state",
  "history", "history-journal", "archived history", "top sites", "top sites-journal", "visited links", "shortcuts", "favicons",
  "preferences", "secure preferences", "trust tokens", "trust tokens-journal", "reporting and nel", "reporting and nel-journal",
  "transportsecurity", "sct auditing pending reports", "network action predictor", "affiliation database",
  // browser storage folders (leveldb, IndexedDB and friends)
  "leveldb", "indexeddb", "local storage", "session storage", "sync data", "databases", "shared_proto_db",
  "webstorage", "blob_storage", "service worker", "local extension settings", "sync extension settings",
  "extension state", "managed extension settings", "storage", "file system", "shared storage",
  // leveldb's own files, wherever they are
  "current", "lock", "log", "log.old",
]);
// Names that look like sign-ins or keys
const DENY_WORDS = /(credential|token|passw|secret|cookie|login|logon|oauth|session|apikey|api[-_ ]key|private[-_ ]?key|wallet|keychain|keyring|(^|[^a-z])auth([^a-z]|$|enticat|oriz))/i;
// leveldb tables and logs, keys and certificates
const DENY_EXT = /(\.(ldb|pem|key|pfx|p12|kdbx|jks|keystore|crt|cer)$|^manifest-\d+$)/i;

// Is this name (one file or folder) on the deny list?
function deniedName(name) {
  const n = String(name).toLowerCase();
  return DENY_NAMES.has(n) || DENY_WORDS.test(n) || DENY_EXT.test(n);
}
// A whole path: every part below `root` by name; the root's own parts only
// by the exact names (a user called "Auth" can still search Downloads)
function deniedPath(p, root = null) {
  const parts = path.resolve(p).split(/[\\/]+/).filter(Boolean);
  const rootParts = root ? path.resolve(root).split(/[\\/]+/).filter(Boolean).length : 0;
  return parts.some((x, i) => (i < rootParts ? DENY_NAMES.has(x.toLowerCase()) : deniedName(x)));
}

//--------------------------------------------------------------------+
// Where to look
//--------------------------------------------------------------------+
// Keyboard driver apps: folder names they are known to use (exact, any
// case) and brand words. Any folder in %APPDATA%, %LOCALAPPDATA% or
// %LOCALAPPDATA%\Programs whose name holds a brand word is searched too.
const KNOWN_APPS = [
  { app: "Attack Shark Driver (iot_driver)", folders: ["iot_driver", "iot-driver", "Attack Shark Driver", "AttackShark Driver", "AttackShark"], words: ["attack shark", "attackshark", "iot_driver", "rongyuan", "ry_upgrade"] },
  { app: "MonsGeek", folders: ["MonsGeek", "MonsGeek Driver", "monsgeek-driver"], words: ["monsgeek"] },
  { app: "Akko Cloud", folders: ["Akko Cloud", "AkkoCloud", "Akko Cloud Driver"], words: ["akko"] },
  { app: "AULA", folders: ["AULA", "AULA Driver", "AULA HE"], words: ["aula"] },
  { app: "VGN / ATK hub", folders: ["VGN", "VGN Hub", "ATK HUB", "ATK", "VXE"], words: ["vgn", "atk", "vxe", "atkhub"] },
  { app: "MadLions", folders: ["MadLions", "MADLIONS", "Mad Lions"], words: ["madlions", "mad lions"] },
  { app: "NuPhy Console", folders: ["NuPhy Console", "nuphy-console", "NuPhyIO"], words: ["nuphy"] },
  { app: "Wootility", folders: ["wootility-lekker", "wootility", "Wooting"], words: ["wootility", "wooting"] },
  { app: "Keychron Launcher", folders: ["Keychron", "Keychron Launcher"], words: ["keychron"] },
  { app: "DrunkDeer", folders: ["DrunkDeer", "drunkdeer-antler"], words: ["drunkdeer"] },
  { app: "Razer Synapse", folders: ["Razer", "Razer Synapse", "Razer Synapse 3", "RazerAppEngine"], words: ["razer"] },
  { app: "SteelSeries GG", folders: ["SteelSeries", "steelseries-gg-client", "SteelSeries GG"], words: ["steelseries"] },
  { app: "Corsair iCUE", folders: ["Corsair", "CUE4", "CUE5", "iCUE"], words: ["corsair", "icue"] },
  { app: "Logitech G HUB", folders: ["LGHUB", "G HUB", "Logitech"], words: ["lghub", "g hub", "logitech", "logi"] },
  { app: "MelGeek Hive", folders: ["MelGeek", "MelGeek Hive", "melgeek-hive", "Hive"], words: ["melgeek"] },
  // other RongYuan-made boards' drivers
  { app: "Other keyboard drivers", folders: [], words: ["epomaker", "ajazz", "yunzii", "skyloong", "gamakay", "keydous", "mambasnake", "royal kludge", "royalkludge", "womier", "redragon", "glorious", "ducky", "varmilo", "leobog", "rk driver"] },
];
const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "");
const tokens = (s) => String(s).split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean).map((t) => t.toLowerCase());
// Which known app a folder name belongs to (null: none). Short words (VGN,
// ATK, AULA...) must be a whole word of the name; longer ones anywhere in it.
function appForFolder(name) {
  const n = String(name).toLowerCase(), sq = squash(name), tk = tokens(name);
  for (const a of KNOWN_APPS) {
    if (a.folders.some((f) => f.toLowerCase() === n)) return a.app;
    for (const w of a.words) {
      const ws = squash(w);
      if (ws.length >= 5 ? sq.includes(ws) : tk.includes(ws)) return a.app;
    }
  }
  return null;
}

// The places to search on this PC: [{ path, kind, label }], driver apps first
function scanRoots({ env = process.env, platform = process.platform, downloads = null, appData = null, picked = null, fs = nodeFs } = {}) {
  const out = [];
  const isDir = (p) => { try { const s = fs.lstatSync(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
  const add = (p, kind, label) => {
    if (!p) return;
    const r = path.resolve(p);
    if (deniedPath(r, r) || !isDir(r)) return;
    if (out.some((o) => o.path === r || inside(r, o.path))) return;
    for (let i = out.length - 1; i >= 0; i--) if (inside(out[i].path, r)) out.splice(i, 1);   // a wider one replaces the narrower
    out.push({ path: r, kind, label });
  };
  if (picked) add(picked, "picked", "The folder you picked");
  const appHomes = platform === "win32"
    ? [[env.APPDATA, "AppData\\Roaming"], [env.LOCALAPPDATA, "AppData\\Local"], [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs"), "AppData\\Local\\Programs"]]
    : [[appData, "app data"]];
  for (const [home, where] of appHomes) {
    if (!home || !isDir(home)) continue;
    let names = [];
    try { names = fs.readdirSync(home, { withFileTypes: true }); } catch { continue; }
    for (const d of names) {
      if (!d.isDirectory() || d.isSymbolicLink() || deniedName(d.name)) continue;
      const app = appForFolder(d.name);
      if (app) add(path.join(home, d.name), "app", `${app}: ${where}\\${d.name}`);
    }
  }
  if (platform === "win32") {
    add(env.TEMP || env.TMP, "temp", "Temp");
    add(env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Temp"), "temp", "Temp");
  } else add(os.tmpdir(), "temp", "Temp");
  add(downloads, "downloads", "Downloads");
  return out;
}

// A folder the owner picked: a real folder, not a whole drive or user folder
function checkPicked(p, fs = nodeFs, home = os.homedir()) {
  if (typeof p !== "string" || !p || !path.isAbsolute(p)) return "Pick a folder.";
  const r = path.resolve(p);
  if (path.parse(r).root === r) return "A whole drive is too much to search. Pick a folder.";
  if (path.resolve(home) === r) return "Your whole user folder is too much to search. Pick a folder in it.";
  if (deniedPath(r, r) || deniedName(path.basename(r))) return "That folder holds sign-ins or browser data. Soul HE does not look in it.";
  try { if (!fs.statSync(r).isDirectory()) return "That is not a folder."; } catch { return "That folder does not exist."; }
  return null;
}

//--------------------------------------------------------------------+
// Limits
//--------------------------------------------------------------------+
const LIMITS = {
  maxFile: 64 << 20,          // one file (or one cached response) at most
  maxFiles: 4000,             // files read in one search
  maxBytes: 2 * 1024 ** 3,    // bytes read in one search (2 GB)
  maxSeconds: 180,            // then it stops by itself
  maxDepth: 10,               // folders inside a searched folder
  maxCacheEntries: 6000,      // cached responses in one search
};

// Files that are never a keyboard firmware: not opened
const SKIP_EXT = /\.(js|mjs|cjs|json|xml|ya?ml|ini|log|png|jpe?g|gif|ico|bmp|webp|svg|tiff?|heic|mp3|mp4|m4a|mkv|mov|avi|wav|flac|ogg|webm|ttf|otf|woff2?|eot|css|html?|map|pdb|lnk|url|etl|evtx|pf|docx?|xlsx?|pptx?|pdf|db|sqlite3?|db-wal|db-shm|db-journal|sys|cat|inf|mui|msp|iso|vhdx?|crdownload|partial|tmp\.lock)$/i;
// Files that come with every Electron or Windows program
const RUNTIME = /^(chrome_\d+percent\.pak|resources\.pak|icudtl\.dat|v8_context_snapshot\.bin|snapshot_blob\.bin|LICENSES\.chromium\.html|ffmpeg\.dll|libEGL\.dll|libGLESv2\.dll|vk_swiftshader\.dll|vk_swiftshader_icd\.json|vulkan-1\.dll|d3dcompiler_47\.dll|vcruntime\d+(_\d)?\.dll|msvcp\d+\.dll|ucrtbase\.dll|api-ms-win-[\w-]+\.dll|Qt\d\w*\.dll|[\w-]+\.pak)$/i;
// Cached responses that are never firmware (by their type or address)
const SKIP_TYPE = /^(text\/(html|css|javascript)|application\/(x-)?javascript|application\/json|image\/|font\/|audio\/|video\/|application\/(font|x-font|wasm))/i;
const SKIP_URL = /\.(js|mjs|css|html?|png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf|json|map|mp4|webm|mp3)(\?|#|$)/i;

//--------------------------------------------------------------------+
// Chromium / Electron HTTP caches
//--------------------------------------------------------------------+
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const i32 = (b, o) => le32(b, o) | 0;
const latin1 = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1");
const SIMPLE_MAGIC = [0xa7725c30, 0xfcfb6d1b];   // SimpleFileHeader initial magic (uint64, low word first)
const SIMPLE_EOF = [0x970d41d8, 0xf4fa6f45];     // SimpleFileEOF final magic
const BLOCK_INDEX = 0xc103cac3, BLOCK_DATA = 0xc104cac3;
const SIMPLE_NAME = /^[0-9a-f]{16}_0$/;
const SIMPLE_OTHER = /^([0-9a-f]{16}_(1|s)|the-real-index|index-dir)$/;

// The address in a cache key ("1/0/_dk_https://a https://a https://a/fw.bin")
function keyUrl(key) {
  const parts = String(key).split(/\s+/).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) { const m = /(https?:\/\/\S+)$/.exec(parts[i]); if (m) return m[1]; }
  return parts.at(-1) || "";
}
// What the stored response headers say (the headers are text with \0 between lines)
function headerInfo(h) {
  const t = h ? latin1(h) : "";
  const get = (n) => { const m = new RegExp(`(?:^|[\\0\\r\\n])${n}:[ \\t]*([^\\0\\r\\n]*)`, "i").exec(t); return m ? m[1].trim() : ""; };
  const st = /HTTP\/[\d.]+ (\d{3})/.exec(t);
  return { status: st ? +st[1] : 0, encoding: get("content-encoding").toLowerCase(), type: get("content-type").toLowerCase() };
}
// Undo the content-encoding a body was stored with (the cache keeps it as it came)
function decodeBody(body, encoding, max = LIMITS.maxFile) {
  const list = String(encoding || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => s && s !== "identity");
  let b = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const opts = { maxOutputLength: max };
  for (const e of list.reverse()) {
    if (e === "gzip" || e === "x-gzip") b = zlib.gunzipSync(b, opts);
    else if (e === "deflate") { try { b = zlib.inflateSync(b, opts); } catch { b = zlib.inflateRawSync(b, opts); } }
    else if (e === "br") b = zlib.brotliDecompressSync(b, opts);
    else if (e === "zstd" && zlib.zstdDecompressSync) b = zlib.zstdDecompressSync(b, opts);
    else throw new Error("unknown content-encoding " + e);
  }
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

// One Simple Cache entry file (<hash>_0): { url, headers, body } or null.
// Layout: header (24) | key | stream 1 (the body) | EOF (24) | stream 0
// (the headers) | key SHA-256 (32, if flagged) | EOF (24).
function parseSimpleEntry(b) {
  if (b.length < 72 || le32(b, 0) !== SIMPLE_MAGIC[0] || le32(b, 4) !== SIMPLE_MAGIC[1]) return null;
  const keyLen = le32(b, 12);
  if (24 + keyLen > b.length) return null;
  const eof = (o) => (o >= 0 && o + 24 <= b.length && le32(b, o) === SIMPLE_EOF[0] && le32(b, o + 4) === SIMPLE_EOF[1]) ? { flags: le32(b, o + 8), size: i32(b, o + 16) } : null;
  const e0 = eof(b.length - 24);
  if (!e0 || e0.size < 0) return null;
  const s0 = b.length - 24 - (e0.flags & 2 ? 32 : 0) - e0.size;
  const e1 = eof(s0 - 24);
  if (!e1 || e1.size < 0) return null;
  const s1 = s0 - 24 - e1.size;
  if (s1 !== 24 + keyLen) return null;
  return { url: keyUrl(latin1(b.subarray(24, 24 + keyLen))), headers: b.subarray(s0, s0 + e0.size), body: b.subarray(s1, s1 + e1.size) };
}

// A blockfile cache folder (index, data_0..3, f_xxxxxx): every entry's
// { url, headers, body }. read(name) gives a file's bytes (or null).
function parseBlockfile(read, { maxEntries = LIMITS.maxCacheEntries, maxBody = LIMITS.maxFile } = {}) {
  const index = read("index");
  if (!index || index.length < 368 + 4 || le32(index, 0) !== BLOCK_INDEX) return null;
  const tableLen = Math.min(le32(index, 28) || 0x10000, (index.length - 368) >> 2);
  const data = new Map();
  const dataFile = (n) => {
    if (!data.has(n)) {
      const d = n <= 255 ? read(`data_${n}`) : null;
      data.set(n, d && d.length >= 8192 && le32(d, 0) === BLOCK_DATA ? d : null);
    }
    return data.get(n);
  };
  // The bytes at a cache address (initialized bit, file type, file / blocks)
  const at = (addr, size) => {
    if (!(addr & 0x80000000) || size <= 0 || size > maxBody) return null;
    const type = (addr >>> 28) & 7;
    if (type === 0) {
      const f = read(`f_${(addr & 0x0fffffff).toString(16).padStart(6, "0")}`);
      return f && f.length >= size ? f.subarray(0, size) : f;
    }
    const d = dataFile((addr >>> 16) & 0xff);
    if (!d) return null;
    const blk = { 1: 36, 2: 256, 3: 1024, 4: 4096, 5: 8, 6: 104, 7: 48 }[type];
    const unit = i32(d, 12) || blk;
    const start = 8192 + (addr & 0xffff) * unit, n = ((addr >>> 24) & 3) + 1;
    if (start >= d.length) return null;
    return d.subarray(start, Math.min(d.length, start + Math.min(size, n * unit)));
  };
  const out = [], seen = new Set();
  for (let i = 0; i < tableLen && out.length < maxEntries; i++) {
    let addr = le32(index, 368 + i * 4);
    for (let hops = 0; addr && hops < 64 && !seen.has(addr) && out.length < maxEntries; hops++) {
      seen.add(addr);
      const blocks = ((addr >>> 24) & 3) + 1;
      const e = at(addr, blocks * 256);
      if (!e || e.length < 96) break;
      const keyLen = i32(e, 32), longKey = le32(e, 36);
      let key = null;
      if (longKey) key = at(longKey, keyLen);
      else if (keyLen > 0 && 96 + keyLen <= e.length) key = e.subarray(96, 96 + keyLen);
      const size = [0, 1].map((k) => i32(e, 40 + k * 4)), where = [0, 1].map((k) => le32(e, 56 + k * 4));
      const body = size[1] > 0 ? at(where[1], size[1]) : null;
      if (key) out.push({ url: keyUrl(latin1(key)), headers: size[0] > 0 ? at(where[0], size[0]) : null, body, bodySize: size[1] });
      addr = le32(e, 4);
    }
  }
  return out;
}

//--------------------------------------------------------------------+
// The search
//--------------------------------------------------------------------+
const inside = (p, root) => { const r = path.relative(root, p); return r === "" || (!!r && !r.startsWith("..") && !path.isAbsolute(r)); };
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");

// opts: { roots: [{ path, kind, label }], extract(bytes, name) -> the
//   result of fwextract.mjs extractFile, fs, limits, onProgress(p),
//   onFound(item), onAgain(sha256, place), shouldStop(), now() }
// Resolves to { reason, files, bytes, cacheEntries, denied, links, big, images, unreadable, seconds }.
async function scanPc(opts) {
  const fs = opts.fs || nodeFs;
  const L = { ...LIMITS, ...(opts.limits || {}) };
  const now = opts.now || Date.now;
  const tick = opts.yield || (() => new Promise((r) => setImmediate(r)));
  const roots = opts.roots || [];
  const t0 = now();
  const st = { reason: "done", files: 0, bytes: 0, cacheEntries: 0, denied: 0, links: 0, big: 0, images: 0, unreadable: [], seconds: 0 };
  const found = new Map();   // sha256 -> item
  let lastProgress = 0, place = "", rootIndex = 0;

  const over = () => {
    if (opts.shouldStop?.()) return (st.reason = "stopped");
    if (now() - t0 > L.maxSeconds * 1000) return (st.reason = "time");
    if (st.files >= L.maxFiles) return (st.reason = "files");
    if (st.bytes >= L.maxBytes) return (st.reason = "bytes");
    return null;
  };
  const progress = (force = false) => {
    const t = now();
    if (!force && t - lastProgress < 200) return;
    lastProgress = t;
    opts.onProgress?.({ files: st.files, cacheEntries: st.cacheEntries, found: found.size, place, root: rootIndex, roots: roots.length, seconds: Math.round((t - t0) / 1000), limitSeconds: L.maxSeconds });
  };
  // Read a file that has passed the deny check: never a link, never too big
  const readFile = (p) => {
    let s;
    try { s = fs.lstatSync(p); } catch { return null; }
    if (s.isSymbolicLink()) { st.links++; return null; }
    if (!s.isFile() || s.size === 0) return null;
    if (s.size > L.maxFile) { st.big++; return null; }
    let b;
    try { b = fs.readFileSync(p); } catch { return null; }
    st.bytes += b.length;
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  };
  // Run the finder on one piece of bytes and report what it found
  const look = (bytes, name, loc) => {
    let r;
    try { r = opts.extract(bytes, name); } catch { return; }
    for (const u of r.unreadable || []) if (st.unreadable.length < 20) st.unreadable.push({ where: `${loc.path} > ${u.where}`, size: u.size });
    for (const im of r.images || []) {
      const file = im.file || im.bytes;
      const sha = sha256(file);
      const at = { ...loc, where: im.where };
      if (found.has(sha)) { found.get(sha).also.push(at); opts.onAgain?.(sha, at); continue; }
      const item = {
        sha256: sha, kind: im.kind, base: im.base, size: im.size, arch: im.arch, usb: im.usb, versions: im.versions,
        sizeGuess: im.sizeGuess, signed: im.signed, extra: im.extra, hints: r.hints, fileName: name,
        bytes: new Uint8Array(im.bytes), file: im.file === im.bytes ? null : new Uint8Array(file),
        place: at, also: [],
      };
      found.set(sha, item);
      st.images++;
      opts.onFound?.(item);
    }
  };
  // One cached response
  const lookCached = (e, cacheDir, root) => {
    if (!e.body || !e.body.length || st.cacheEntries >= L.maxCacheEntries) return;
    const h = headerInfo(e.headers);
    if ((h.status && (h.status < 200 || h.status >= 300)) || SKIP_TYPE.test(h.type) || SKIP_URL.test(e.url)) return;
    st.cacheEntries++;
    let body = e.body;
    if (e.bodySize && body.length < e.bodySize) return;   // cut short: the rest was never stored
    try { body = decodeBody(body, h.encoding, L.maxFile); } catch { /* look at it as it is */ }
    let name = "download";
    try { name = decodeURIComponent(new URL(e.url).pathname.split("/").pop() || "download"); } catch { /* keep */ }
    look(body, name, { root: root.label, kind: root.kind, path: cacheDir, url: e.url, cached: true, encoding: h.encoding || "" });
  };

  for (rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    const root = roots[rootIndex];
    if (deniedPath(root.path, root.path)) { st.denied++; continue; }
    let realRoot;
    try { realRoot = fs.realpathSync(root.path); } catch { continue; }
    const stack = [{ dir: root.path, depth: 0 }];
    while (stack.length) {
      if (over()) break;
      const { dir, depth } = stack.pop();
      // never out of the root, whatever a junction says
      try { if (!inside(fs.realpathSync(dir), realRoot)) { st.links++; continue; } } catch { continue; }
      let list;
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      place = dir;
      progress();
      const names = new Set(list.map((d) => d.name));
      const subdirs = [];
      const done = new Set();
      // A blockfile cache here?
      if (names.has("index") && names.has("data_1") && !deniedName("index")) {
        const read = (n) => (names.has(n) && !deniedName(n) ? readFile(path.join(dir, n)) : null);
        let entries = null;
        try { entries = parseBlockfile(read, { maxEntries: L.maxCacheEntries - st.cacheEntries, maxBody: L.maxFile }); } catch { entries = null; }
        if (entries) {
          for (const n of names) if (n === "index" || /^data_\d+$/.test(n) || /^f_[0-9a-f]{6}$/.test(n)) done.add(n);
          for (const e of entries) { if (over()) break; lookCached(e, dir, root); progress(); await tick(); }
        }
      }
      for (const d of list) {
        if (over()) break;
        if (done.has(d.name)) continue;
        if (deniedName(d.name)) { st.denied++; continue; }
        if (d.isSymbolicLink()) { st.links++; continue; }
        const p = path.join(dir, d.name);
        if (d.isDirectory()) { if (depth + 1 <= L.maxDepth) subdirs.push({ dir: p, depth: depth + 1 }); continue; }
        if (!d.isFile()) continue;
        if (SIMPLE_OTHER.test(d.name) || (d.name === "index" && names.has("index-dir"))) continue;
        if (SKIP_EXT.test(d.name) || RUNTIME.test(d.name)) continue;
        const b = readFile(p);
        if (!b) continue;
        st.files++;
        if (SIMPLE_NAME.test(d.name)) {
          const e = parseSimpleEntry(b);
          if (e) { lookCached(e, dir, root); progress(); await tick(); continue; }
        }
        look(b, d.name, { root: root.label, kind: root.kind, path: p });
        progress();
        await tick();
      }
      // folders in name order (popped from the end)
      subdirs.sort((a, b) => (a.dir < b.dir ? 1 : -1));
      stack.push(...subdirs);
    }
    if (st.reason !== "done") break;
  }
  st.seconds = Math.round((now() - t0) / 1000);
  progress(true);
  return st;
}

//--------------------------------------------------------------------+
// The extractor (app/fwextract.mjs), loaded once
//--------------------------------------------------------------------+
let extractor = null;
async function loadExtractor(dirs, { fs = nodeFs, scratch = null } = {}) {
  if (extractor) return extractor;
  let lastErr = null;
  for (const d of dirs) {
    const f = path.join(d, "fwextract.mjs");
    try { if (!fs.existsSync(f)) continue; } catch { continue; }
    try { extractor = await import(pathToFileURL(f).href); return extractor; } catch (e) { lastErr = e; }
    // inside a packed program the import may fail: copy the page modules out once
    if (scratch) {
      try {
        fs.mkdirSync(scratch, { recursive: true });
        for (const n of fs.readdirSync(d)) if (n.endsWith(".mjs")) fs.writeFileSync(path.join(scratch, n), fs.readFileSync(path.join(d, n)));
        extractor = await import(pathToFileURL(path.join(scratch, "fwextract.mjs")).href);
        return extractor;
      } catch (e) { lastErr = e; }
    }
  }
  throw lastErr || new Error("The firmware finder is missing from this program.");
}

//--------------------------------------------------------------------+
// IPC for the page: "pcscan-start" (picked folder or null), "pcscan-stop",
// "pcscan-pick" (a folder dialog). News goes to the window as "pcscan":
//   { type: "started", roots }, { type: "progress", ... },
//   { type: "found", item } (the image's bytes come with it),
//   { type: "again", sha256, place }, { type: "done", ...summary }
//--------------------------------------------------------------------+
function registerPcScanIpc(ipcMain, getWin, { app, dialog, fs = nodeFs, env = process.env, platform = process.platform, limits, roots: fixedRoots, extract, moduleDirs } = {}) {
  const send = (msg) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send("pcscan", msg); };
  let running = null;
  ipcMain.handle("pcscan-start", async (e, picked = null) => {
    if (running) return { ok: true, already: true };
    if (picked != null) { const bad = checkPicked(picked, fs); if (bad) return { ok: false, note: bad }; }
    const get = (n) => { try { return app.getPath(n); } catch { return null; } };
    const roots = fixedRoots || scanRoots({ env, platform, fs, downloads: get("downloads"), appData: get("appData"), picked });
    if (!roots.length) return { ok: false, note: "None of the places to search exist on this PC." };
    let ex = extract;
    if (!ex) {
      try {
        const m = await loadExtractor(moduleDirs || [path.join(__dirname, "web"), path.join(__dirname, "..", "app")], { fs, scratch: get("userData") && path.join(get("userData"), "finder") });
        ex = (bytes, name) => m.extractFile(bytes, name);
      } catch (err) { return { ok: false, note: "The firmware finder could not start: " + err.message }; }
    }
    const job = { stop: false };
    running = job;
    send({ type: "started", roots: roots.map((r) => ({ label: r.label, path: r.path, kind: r.kind })) });
    scanPc({
      roots, fs, limits, extract: ex, shouldStop: () => job.stop,
      onProgress: (p) => send({ type: "progress", ...p }),
      onFound: (item) => send({ type: "found", item }),
      onAgain: (sha, at) => send({ type: "again", sha256: sha, place: at }),
    }).then((r) => send({ type: "done", ...r }), (err) => send({ type: "done", reason: "error", note: err.message }))
      .finally(() => { running = null; });
    return { ok: true, roots: roots.map((r) => ({ label: r.label, path: r.path, kind: r.kind })) };
  });
  ipcMain.handle("pcscan-stop", () => { if (running) running.stop = true; return { ok: true }; });
  ipcMain.handle("pcscan-pick", async () => {
    if (!dialog) return null;
    const win = getWin();
    const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: "A folder to search for keyboard firmware", properties: ["openDirectory"] });
    if (r.canceled || !r.filePaths?.[0]) return null;
    const bad = checkPicked(r.filePaths[0], fs);
    return bad ? { error: bad } : { folder: r.filePaths[0] };
  });
  return { stop: () => { if (running) running.stop = true; }, get running() { return !!running; } };
}

module.exports = {
  DENY_NAMES, DENY_WORDS, DENY_EXT, deniedName, deniedPath, KNOWN_APPS, appForFolder, scanRoots, checkPicked, LIMITS,
  keyUrl, headerInfo, decodeBody, parseSimpleEntry, parseBlockfile, scanPc, loadExtractor, registerPcScanIpc,
};
