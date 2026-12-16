// "Search this PC for my keyboard's firmware" check, plain Node (no
// Electron, runs on Linux): a pretend Windows user folder in a temp dir with
//   - iot_driver (Attack Shark's driver) in AppData\Roaming with a blockfile
//     web cache (index, data_0..3, f_000001): a brotli'd firmware in an
//     f_ file, a plain one in data_3 under a long address, a script that is
//     skipped; and its Cookies, Login Data, Local State, History, Network
//     Persistent State, Local Storage\leveldb, IndexedDB, Session Storage,
//     a "credentials" file and a "tokens" file, each holding a firmware, so
//     reading any of them would show,
//   - MonsGeek in AppData\Local with a Simple Cache entry (<hash>_0) holding
//     a gzip'd firmware,
//   - Temp with a firmware .tmp, a 65 MB file, and links out to a folder
//     outside (never followed),
//   - Downloads with a zip holding a firmware, and an app folder that is not
//     a keyboard app's.
// fs is wrapped: every path handed to any fs call is recorded, and none may
// be (or be inside) a denied one. All firmware here is made up in this file.
//   node desktop/tests/pcscan_check.js
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const P = require("../pcscan");

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// A made-up Cortex-M program (vector table, handlers, a USB device
// descriptor with the given ID), as app/tests/make_fx_samples.py lays one out
function program(seed, { size = 0x4000, base = 0x08000000, vid = 0x3151, pid = 0x502d } = {}) {
  const a = Buffer.alloc(size);
  for (let i = 0x200; i < size; i += 2) a.writeUInt16LE(0xbf00, i);
  a.writeUInt32LE(0x20018000, 0); a.writeUInt32LE(base + 0x211, 4);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) a.writeUInt32LE(i === 13 ? 0 : base + 0x201, i * 4);
  a.writeUInt16LE(0xb510, 0x200); a.writeUInt16LE(0xb510, 0x210);
  Buffer.from([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40, vid & 255, vid >> 8, pid & 255, pid >> 8, 0x00, 0x01, 0x01, 0x02, 0x03, 0x01]).copy(a, 0x500);
  let x = seed;
  for (let i = 0x1000; i < 0x1800; i++) { x = (x * 1103515245 + 12345) >>> 0; a[i] = x >>> 24; }
  return a;
}
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const pickle = (lines) => {
  const text = Buffer.from(lines.join("\0") + "\0\0", "latin1");
  const b = Buffer.alloc(4 + 4 + 16 + 4 + text.length + 3 & ~3);
  b.writeUInt32LE(b.length - 4, 0); b.writeInt32LE(0x40, 4); b.writeUInt32LE(text.length, 24); text.copy(b, 28);
  return b;
};

// A blockfile cache folder (Chromium's disk_cache/blockfile format)
function writeBlockfile(dir, entries) {
  fs.mkdirSync(dir, { recursive: true });
  const units = { 0: 36, 1: 256, 2: 1024, 3: 4096 }, files = { 0: [], 1: [], 2: [], 3: [] };
  const type = { 0: 1, 1: 2, 2: 3, 3: 4 };
  const put = (fileNo, bytes) => {
    const u = units[fileNo], nb = Math.ceil(bytes.length / u);
    if (nb > 4) throw new Error("too big for a block file");
    const start = files[fileNo].length;
    for (let i = 0; i < nb; i++) { const blk = Buffer.alloc(u); bytes.copy(blk, 0, i * u, Math.min(bytes.length, (i + 1) * u)); files[fileNo].push(blk); }
    return (0x80000000 | (type[fileNo] << 28) | ((nb - 1) << 24) | (fileNo << 16) | start) >>> 0;
  };
  let ext = 0;
  const external = (bytes) => { ext++; fs.writeFileSync(path.join(dir, `f_${ext.toString(16).padStart(6, "0")}`), bytes); return (0x80000000 | ext) >>> 0; };
  const addrs = [];
  for (const e of entries) {
    const key = Buffer.from(e.key, "latin1");
    const blocks = Math.ceil((96 + key.length + 1) / 256);
    const ent = Buffer.alloc(blocks * 256);
    ent.writeInt32LE(key.length, 32);
    key.copy(ent, 96);
    const hAddr = put(1, e.headers);
    const bAddr = e.where === "external" ? external(e.body) : put(e.where, e.body);
    ent.writeInt32LE(e.headers.length, 40); ent.writeInt32LE(e.body.length, 44);
    ent.writeUInt32LE(hAddr, 56); ent.writeUInt32LE(bAddr, 60);
    e.ent = ent;
  }
  // the entries themselves, in data_1; entry i+1 hangs off entry i's "next" when chained
  for (const e of entries) e.addr = put(1, Buffer.alloc(e.ent.length));
  entries.forEach((e, i) => {
    if (e.chainNext && entries[i + 1]) e.ent.writeUInt32LE(entries[i + 1].addr, 4);
    const start = e.addr & 0xffff;
    for (let k = 0; k * 256 < e.ent.length; k++) e.ent.copy(files[1][start + k], 0, k * 256, (k + 1) * 256);
  });
  const index = Buffer.alloc(368 + 0x10000 * 4);
  index.writeUInt32LE(0xc103cac3, 0); index.writeUInt32LE(0x30000, 4); index.writeInt32LE(entries.length, 8); index.writeInt32LE(0x10000, 28);
  let slot = 77;
  entries.forEach((e, i) => { if (!(i > 0 && entries[i - 1].chainNext)) { index.writeUInt32LE(e.addr, 368 + slot * 4); slot += 1311; } });
  fs.writeFileSync(path.join(dir, "index"), index);
  for (const f of [0, 1, 2, 3]) {
    const h = Buffer.alloc(8192);
    h.writeUInt32LE(0xc104cac3, 0); h.writeUInt32LE(0x20000, 4); h.writeInt16LE(f, 8); h.writeInt32LE(units[f], 12); h.writeInt32LE(files[f].length, 16);
    fs.writeFileSync(path.join(dir, `data_${f}`), Buffer.concat([h, ...files[f], Buffer.alloc(units[f] * 4)]));
  }
}

// A Simple Cache entry file (<hash>_0)
function simpleEntry(key, body, headers) {
  const k = Buffer.from(key, "latin1");
  const hdr = Buffer.alloc(24); hdr.writeUInt32LE(0xa7725c30, 0); hdr.writeUInt32LE(0xfcfb6d1b, 4); hdr.writeUInt32LE(5, 8); hdr.writeUInt32LE(k.length, 12);
  const eof = (flags, size) => { const b = Buffer.alloc(24); b.writeUInt32LE(0x970d41d8, 0); b.writeUInt32LE(0xf4fa6f45, 4); b.writeUInt32LE(flags, 8); b.writeInt32LE(size, 16); return b; };
  return Buffer.concat([hdr, k, body, eof(1, body.length), headers, crypto.createHash("sha256").update(k).digest(), eof(3, headers.length)]);
}

// A stored zip with one file
function zipOne(name, data) {
  const nm = Buffer.from(name), crc = zlib.crc32(data);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nm.length, 28);
  const cdOff = 30 + nm.length + data.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + nm.length, 12); end.writeUInt32LE(cdOff, 16);
  return Buffer.concat([lh, nm, data, cd, nm, end]);
}

(async () => {
  const fx = await import(path.join(__dirname, "..", "..", "app", "fwextract.mjs"));

  // 1. The deny list
  {
    const no = ["Cookies", "cookies-journal", "Login Data", "Login Data For Account", "Web Data", "Local State", "Network Persistent State", "History", "leveldb", "IndexedDB", "Local Storage",
      "Session Storage", "000005.ldb", "MANIFEST-000001", "CURRENT", "LOCK", "credentials.json", "Credentials", "auth_tokens.dat", "token.bin", "refresh-token", "user.session", "passwords.txt", "oauth.json", "client.pem", "app.key", "secrets.bin", "Service Worker", "Trust Tokens"];
    const yes = ["fw.bin", "data_1", "index", "f_000001", "0123456789abcdef_0", "Cache_Data", "Cache", "iot_driver", "author.txt", "upgrade.x1", "X68HE_v1.bin", "keyboard.hex", "Code Cache", "GPUCache"];
    ok(no.every(P.deniedName), "denied: cookies, sign-ins, browser storage, leveldb files, credentials, tokens, keys: " + no.filter((x) => !P.deniedName(x)).join(","));
    ok(!yes.some(P.deniedName), "not denied: firmware names, cache files, app folders: " + yes.filter(P.deniedName).join(","));
    ok(P.deniedPath("/u/AppData/Roaming/iot_driver/Local Storage/leveldb/000003.log") && P.deniedPath("C:\\Users\\you\\AppData\\Roaming\\x\\Network\\Cookies".replace(/\\/g, path.sep)), "a path is denied when any part is");
    ok(!P.deniedPath("/home/Auth/Downloads", "/home/Auth/Downloads") && P.deniedPath("/home/x/Local Storage", "/home/x/Local Storage"), "a searched folder's own parts: only the exact names count (a user called Auth can still search)");
    const src = fs.readFileSync(path.join(__dirname, "..", "pcscan.js"), "utf8");
    ok((src.match(/new Set\(\[\s*"cookies"/g) || []).length === 1 && !/updwatch|catcher/.test(src.match(/require\([^)]*\)/g).join(" ")), "the deny list is in one place (desktop/pcscan.js)");
  }

  // 2. Which folders are keyboard apps'
  {
    const t = { iot_driver: /Attack Shark/, "Attack Shark Driver": /Attack Shark/, "wootility-lekker": /Wootility/, LGHUB: /G HUB/, Corsair: /iCUE/, "steelseries-gg-client": /SteelSeries/,
      MonsGeek: /MonsGeek/, "MyAkkoStuff": /Akko/, "VGN Hub Data": /VGN/, "NuPhy Console": /NuPhy/, DrunkDeer: /DrunkDeer/, "Razer Synapse 3": /Razer/, MelGeek: /MelGeek/, MADLIONS: /MadLions/, "Keychron Launcher": /Keychron/, "Epomaker Driver": /Other/ };
    const bad = Object.entries(t).filter(([k, re]) => !re.test(P.appForFolder(k) || ""));
    ok(!bad.length, "known driver apps by folder name or brand word: " + bad.map((b) => b[0]).join(","));
    const not = ["Microsoft", "Paula", "Packages", "Gatekeeper", "npm", "Temp", "Google", "discord"];
    ok(!not.some((x) => P.appForFolder(x)), "other folders are not (short brand words must be whole words): " + not.filter((x) => P.appForFolder(x)).join(","));
  }

  // 3. Content-encoding
  {
    const body = program(9);
    const same = (a) => Buffer.from(a).equals(body);
    ok(same(P.decodeBody(zlib.gzipSync(body), "gzip")) && same(P.decodeBody(zlib.brotliCompressSync(body), "br")) && same(P.decodeBody(zlib.deflateSync(body), "deflate"))
      && same(P.decodeBody(zlib.deflateRawSync(body), "deflate")) && same(P.decodeBody(body, "")) && same(P.decodeBody(zlib.gzipSync(zlib.brotliCompressSync(body)), "br, gzip")), "gzip, br, deflate (zlib and raw), none, and two in a row are undone");
    let threw = false;
    try { P.decodeBody(zlib.gzipSync(Buffer.alloc(1 << 20)), "gzip", 1000); } catch { threw = true; }
    ok(threw, "a body that unpacks past the limit is refused");
    const h = P.headerInfo(pickle(["HTTP/1.1 200 OK", "Content-Type: application/octet-stream", "Content-Encoding: br"]));
    ok(h.status === 200 && h.encoding === "br" && h.type === "application/octet-stream", "stored headers: status, type, encoding");
    ok(P.keyUrl("1/0/_dk_https://a.example https://a.example https://cdn.a.example/fw/x.bin") === "https://cdn.a.example/fw/x.bin" && P.keyUrl("https://b.example/y") === "https://b.example/y", "the address in a cache key (with and without the isolation part)");
  }

  // 4. A pretend Windows user folder
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "pcscan-"));
  const U = (...p) => path.join(top, "Users", "you", ...p);
  const roaming = U("AppData", "Roaming"), local = U("AppData", "Local"), temp = U("AppData", "Local", "Temp"), downloads = U("Downloads"), outside = path.join(top, "Outside");
  for (const d of [roaming, local, temp, downloads, outside]) fs.mkdirSync(d, { recursive: true });
  const env = { APPDATA: roaming, LOCALAPPDATA: local, TEMP: temp };

  const fwA = program(1), fwB = program(2, { size: 0x3000 }), fwC = program(3), fwD = program(4), fwE = program(5), fwOut = program(6), fwDenied = program(7), fwOther = program(8);
  const iot = path.join(roaming, "iot_driver"), cacheA = path.join(iot, "Cache", "Cache_Data");
  const longUrl = "https://drv.example/firmware/" + "x".repeat(200) + "/X68HE_full.bin";
  writeBlockfile(cacheA, [
    { key: "1/0/_dk_https://drv.example https://drv.example https://drv.example/fw/X68HE_v1.bin", headers: pickle(["HTTP/1.1 200 OK", "content-type: application/octet-stream", "content-encoding: br"]), body: zlib.brotliCompressSync(fwA), where: "external", chainNext: true },
    { key: "1/0/_dk_https://drv.example https://drv.example " + longUrl, headers: pickle(["HTTP/1.1 200 OK", "content-type: application/octet-stream"]), body: fwB, where: 3 },
    { key: "1/0/_dk_https://drv.example https://drv.example https://drv.example/app.js", headers: pickle(["HTTP/1.1 200 OK", "content-type: application/javascript"]), body: Buffer.concat([Buffer.from("var x=1;"), fwOther]), where: "external" },
  ]);
  // what must never be opened
  const denied = [
    path.join(iot, "Cookies"), path.join(iot, "Network", "Cookies"), path.join(iot, "Login Data"), path.join(iot, "Web Data"), path.join(iot, "Local State"), path.join(iot, "History"),
    path.join(iot, "Network Persistent State"), path.join(iot, "Local Storage", "leveldb", "000003.log"), path.join(iot, "Local Storage", "leveldb", "000005.ldb"),
    path.join(iot, "IndexedDB", "https_drv.example_0.indexeddb.leveldb", "000003.log"), path.join(iot, "Session Storage", "000003.log"), path.join(iot, "credentials.bin"), path.join(iot, "tokens.dat"),
    path.join(temp, "auth_token.bin"), path.join(iot, "leveldb", "fw.bin"),
  ];
  for (const f of denied) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, fwDenied); }
  const deniedDirs = [path.join(iot, "Local Storage"), path.join(iot, "IndexedDB"), path.join(iot, "Session Storage"), path.join(iot, "leveldb")];

  const mons = path.join(local, "MonsGeek"), cacheB = path.join(mons, "Cache", "Cache_Data");
  fs.mkdirSync(path.join(cacheB, "index-dir"), { recursive: true });
  fs.writeFileSync(path.join(cacheB, "index"), Buffer.alloc(24));
  fs.writeFileSync(path.join(cacheB, "index-dir", "the-real-index"), Buffer.alloc(48));
  fs.writeFileSync(path.join(cacheB, "0123456789abcdef_0"), simpleEntry("1/0/_dk_https://m.example https://m.example https://dl.monsgeek.example/fw/M1.bin", zlib.gzipSync(fwC), pickle(["HTTP/1.1 200 OK", "Content-Type: application/octet-stream", "Content-Encoding: gzip"])));
  fs.writeFileSync(path.join(cacheB, "0123456789abcdef_1"), fwOther);   // code cache stream: skipped
  fs.writeFileSync(path.join(downloads, "x68he_update.zip"), zipOne("fw/firmware.bin", fwD));
  fs.mkdirSync(path.join(temp, "upd"), { recursive: true });
  fs.writeFileSync(path.join(temp, "upd", "ry1234.tmp"), fwE);
  fs.writeFileSync(path.join(temp, "readme.txt"), "nothing here");
  const fd = fs.openSync(path.join(temp, "huge.bin"), "w"); fs.ftruncateSync(fd, 65 << 20); fs.closeSync(fd);
  fs.writeFileSync(path.join(outside, "away.bin"), fwOut);
  fs.symlinkSync(outside, path.join(temp, "link-out"), "dir");
  fs.symlinkSync(path.join(outside, "away.bin"), path.join(temp, "link.bin"));
  fs.mkdirSync(path.join(roaming, "SomeOtherApp"), { recursive: true });
  fs.writeFileSync(path.join(roaming, "SomeOtherApp", "fw.bin"), fwOther);

  // fs, wrapped: every path any call gets
  const touched = [];
  const wfs = new Proxy(fs, { get(t, k) { const v = t[k]; return typeof v === "function" ? (...a) => { if (typeof a[0] === "string") touched.push([k, path.resolve(a[0])]); return v.apply(t, a); } : v; } });
  const reads = () => touched.filter(([k]) => /^(read|open)/.test(k) && k !== "readdirSync").map(([, p]) => p);

  // 5. Where it looks
  const roots = P.scanRoots({ env, platform: "win32", downloads, fs: wfs });
  const rp = roots.map((r) => r.path);
  ok(rp[0] === iot && rp.includes(mons) && rp.includes(temp) && rp.at(-1) === downloads, "roots: driver apps first (iot_driver, MonsGeek), then Temp, then Downloads: " + roots.map((r) => r.label).join(" | "));
  ok(!rp.some((r) => /SomeOtherApp|Outside/.test(r)) && rp.filter((r) => r === temp).length === 1, "an app that is not a keyboard app's is not searched; Temp once");
  ok(/Attack Shark Driver \(iot_driver\): AppData\\Roaming\\iot_driver/.test(roots[0].label), "each place is named for the owner: " + roots[0].label);
  const withPick = P.scanRoots({ env, platform: "win32", downloads, picked: outside });
  ok(withPick[0].path === outside && withPick[0].kind === "picked", "the folder the owner picks comes first");
  ok(/drive/.test(P.checkPicked(path.parse(top).root)) && /user folder/.test(P.checkPicked(os.homedir())) && /sign-ins/.test(P.checkPicked(path.join(iot, "Local Storage"))) && /exist/.test(P.checkPicked(path.join(top, "nope"))) && P.checkPicked(outside) === null, "picking: a drive, the user folder, browser storage and a missing folder are refused");

  // 6. The search
  const looked = [];
  const extract = (b, name) => { looked.push(name); return fx.extractFile(b, name); };
  const found = [], again = [], prog = [];
  const st = await P.scanPc({ roots, fs: wfs, extract, onFound: (it) => found.push(it), onAgain: (s, at) => again.push(at), onProgress: (p) => prog.push(p) });
  const by = (img) => found.find((f) => f.sha256 === sha(img));
  ok(st.reason === "done" && found.length === 5, `found 5 firmware images (${found.length}), ${st.files} files, ${st.cacheEntries} cached responses, ${st.seconds} s`);
  const a = by(fwA), b = by(fwB), c = by(fwC), d = by(fwD), e = by(fwE);
  ok(a && a.place.url === "https://drv.example/fw/X68HE_v1.bin" && a.place.cached && a.place.encoding === "br" && a.place.path === cacheA && /Attack Shark/.test(a.place.root), "blockfile cache: a brotli'd body in an f_ file, with its address");
  ok(b && b.place.url === longUrl && b.size === fwB.length, "blockfile cache: an entry over two blocks (long address), its body in data_3, reached through the 'next' chain");
  ok(c && c.place.url === "https://dl.monsgeek.example/fw/M1.bin" && c.place.encoding === "gzip" && /MonsGeek/.test(c.place.root), "Simple Cache: a gzip'd body in <hash>_0, with its address");
  ok(d && /x68he_update\.zip$/.test(d.place.path) && /fw\/firmware\.bin/.test(d.place.where) && d.place.kind === "downloads", "Downloads: a firmware inside a zip");
  ok(e && /ry1234\.tmp$/.test(e.place.path) && e.place.kind === "temp", "Temp: a firmware in a .tmp file");
  ok(found.every((f) => f.usb.includes("3151:502D") && f.bytes instanceof Uint8Array && f.bytes.length === f.size && /^[0-9a-f]{64}$/.test(f.sha256)), "each image carries its bytes, its SHA-256 and the USB ID built into it");
  ok(!found.some((f) => f.sha256 === sha(fwOut)) && st.links >= 2 && !reads().some((p) => p.startsWith(outside)), "links out of Temp are never followed (" + st.links + " links), nothing outside is read");
  ok(!found.some((f) => f.sha256 === sha(fwOther)) && !looked.includes("app.js"), "a cached script and an app that is not a keyboard app's are not looked in");
  ok(st.big === 1 && !reads().includes(path.join(temp, "huge.bin")), "a 65 MB file is skipped without being read");
  ok(!found.some((f) => f.sha256 === sha(fwDenied)) && st.denied >= 8, `nothing on the deny list was found (${st.denied} denied names)`);
  const bad = touched.filter(([, p]) => denied.some((x) => p === x || p.startsWith(x + path.sep)) || deniedDirs.some((x) => p === x || p.startsWith(x + path.sep)));
  ok(!bad.length, "fs never got a denied path (no stat, open, read or listing of Cookies, Login Data, Local State, History, leveldb, IndexedDB, credentials, tokens...): " + bad.slice(0, 3).map((x) => x.join(" ")).join("; "));
  ok(touched.some(([k, p]) => k === "readdirSync" && p === iot), "(the wrapper does see the calls: the iot_driver folder was listed)");
  ok(prog.length >= 1 && prog.at(-1).roots === roots.length && typeof prog.at(-1).files === "number", "progress is reported (files, place, which of the places)");

  // the same firmware in two places: listed once, with both places
  fs.writeFileSync(path.join(downloads, "copy_of_fw.bin"), fwE);
  const f2 = [], a2 = [];
  await P.scanPc({ roots, extract, onFound: (it) => f2.push(it), onAgain: (s, at) => a2.push([s, at]) });
  ok(f2.length === 5 && a2.some(([s, at]) => s === sha(fwE) && /copy_of_fw\.bin$/.test(at.path)), "the same firmware twice: listed once, the second place added");

  // 7. Limits and Stop
  {
    const s1 = await P.scanPc({ roots, extract, limits: { maxFiles: 2 } });
    ok(s1.reason === "files" && s1.files === 2, "stops after N files");
    let t = 0;
    const s2 = await P.scanPc({ roots, extract, limits: { maxSeconds: 5 }, now: () => (t += 2000) });
    ok(s2.reason === "time", "stops after M seconds");
    let stop = false;
    const f3 = [];
    const s3 = await P.scanPc({ roots, extract, shouldStop: () => stop, onFound: (it) => { f3.push(it); stop = true; } });
    ok(s3.reason === "stopped" && f3.length === 1, "Stop: it stops at once, keeping what it found");
    const s4 = await P.scanPc({ roots: [{ path: temp, label: "Temp", kind: "temp" }], extract, limits: { maxDepth: 0 } });
    ok(s4.files === 1, "depth limit: only the folder itself (" + s4.files + " file)");
  }

  // 8. The IPC handlers (pretend ipcMain, window, folder dialog), with the real extractor loaded from app/
  {
    const handlers = {}, sent = [];
    const ipcMain = { handle: (k, f) => { handlers[k] = f; } };
    const win = { isDestroyed: () => false, webContents: { send: (ch, m) => sent.push([ch, m]) } };
    let pick = path.parse(top).root;
    const app = { getPath: (k) => ({ downloads, appData: roaming, userData: path.join(top, "userData") })[k] };
    const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [pick] }) };
    P.registerPcScanIpc(ipcMain, () => win, { app, dialog, env, platform: "win32", moduleDirs: [path.join(__dirname, "..", "..", "app")] });
    ok(/drive/.test((await handlers["pcscan-pick"]()).error), "pick: a whole drive is refused");
    pick = outside;
    ok((await handlers["pcscan-pick"]()).folder === outside, "pick: a folder is taken");
    ok(/Pick a folder/.test((await handlers["pcscan-start"](null, "relative")).note), "start: a bad folder is refused");
    const r = await handlers["pcscan-start"](null, outside);
    ok(r.ok && r.roots[0].path === outside && r.roots.length === roots.length + 1, "start: the picked folder and the places on this PC");
    const again2 = await handlers["pcscan-start"](null, null);
    ok(again2.already, "a second start while one runs does not start another");
    for (let i = 0; i < 400 && !sent.some(([, m]) => m.type === "done"); i++) await new Promise((res) => setTimeout(res, 25));
    const msgs = sent.map(([, m]) => m);
    ok(sent.every(([ch]) => ch === "pcscan") && msgs[0].type === "started" && msgs.some((m) => m.type === "progress"), "news to the window: started, progress");
    const fnd = msgs.filter((m) => m.type === "found");
    ok(fnd.length === 6 && fnd.some((m) => m.item.place.kind === "picked" && m.item.sha256 === sha(fwOut)) && fnd.every((m) => m.item.bytes.length === m.item.size), "found: 6 images (the picked folder's too), each with its bytes");
    ok(msgs.at(-1).type === "done" && msgs.at(-1).reason === "done", "done: how it ended");
    // Stop through IPC
    sent.length = 0;
    await handlers["pcscan-start"](null, null);
    await handlers["pcscan-stop"]();
    for (let i = 0; i < 400 && !sent.some(([, m]) => m.type === "done"); i++) await new Promise((res) => setTimeout(res, 25));
    ok(sent.at(-1)[1].reason === "stopped", "Stop through the program: it ends as stopped");
  }

  fs.rmSync(top, { recursive: true, force: true });
  console.log(`\n${n - fails} of ${n} checks passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
