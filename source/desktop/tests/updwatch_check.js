// Updater watcher check, plain Node (no Electron, runs on Linux): the
// firmware sniffing, the folder rules, and the watcher itself against a temp
// folder tree with real fs.watch: files created and deleted at once, written
// in pieces, renamed, locked by "the updater" (a stand-in fs that says EBUSY),
// noise that must not be copied, the 15-minute stop (shortened), and the IPC
// handlers with a pretend ipcMain, window and folder dialog.
//   node desktop/tests/updwatch_check.js
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { UpdaterWatcher, registerUpdWatchIpc, looksLikeFirmware, sniff, cleanRoots, checkExtra, defaultRoots } = require("../updwatch");

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { for (let t = 0; t < ms; t += 25) { if (f()) return true; await sleep(25); } return !!f(); };

function program(size, seed = 1) {
  const b = Buffer.alloc(size);
  let x = seed;
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = (x >>> 26) & 63; }
  b.writeUInt32LE(0x20008000, 0); b.writeUInt32LE(0x08010201, 4); b.writeUInt32LE(0x08010301, 8); b.writeUInt32LE(0x08010305, 12);
  return b;
}
const hexText = (n) => Array.from({ length: n }, (_, i) => `:10${(i * 16 & 0xffff).toString(16).padStart(4, "0").toUpperCase()}00${"00112233445566778899AABBCCDDEEFF"}${"00"}`).join("\r\n") + "\r\n:00000001FF\r\n";

(async () => {
  // 1. What looks like firmware
  {
    ok(sniff(program(8192), 8192) === "arm-vectors", "sniff: an ARM vector table");
    ok(sniff(Buffer.from(hexText(2)), 9000) === "intel-hex", "sniff: Intel HEX");
    ok(sniff(Buffer.from("PK\x03\x04" + "x".repeat(40), "latin1"), 9000) === "zip", "sniff: zip");
    ok(sniff(Buffer.from("Hello there, this is a text file."), 9000) === null, "sniff: text is not firmware");
    const ml = Buffer.alloc(64); ml.writeUInt16BE(0x373b, 0); ml.writeUInt16BE(0x1123, 2); ml.writeUInt16BE(0x373b, 4); ml.writeUInt16BE(0x210e, 6); ml.writeUInt32BE(10000, 10);
    ok(sniff(ml, 10018) === "madlions", "sniff: a MadLions updater file header");
    ok(looksLikeFirmware("fw.BIN", 5000, Buffer.alloc(64)) === "name" && looksLikeFirmware("pack.x1", 5000, null) === "name" && looksLikeFirmware("a.dat", 5000, null) === "name", "by name: .bin .x1 .dat");
    ok(looksLikeFirmware("fw.bin", 1000, null) === null && looksLikeFirmware("fw.bin", 9 * 1024 * 1024, null) === null, "size: under 4 KB and over 8 MB are left");
    ok(looksLikeFirmware("trace.log", 9000, program(64)) === null && looksLikeFirmware("payload", 9000, program(64)) === "arm-vectors", "a .log is never read; a file with no extension goes by its first bytes");
  }

  // 2. Folder rules
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "updwatch-"));
  const R = (...p) => path.join(top, ...p);
  for (const d of ["Temp", "Local", "Roaming", "Downloads", "Install", "Elsewhere", "Docs"]) fs.mkdirSync(R(d), { recursive: true });
  {
    const c = cleanRoots([R("Local"), R("Local", "Temp-inside"), R("Missing"), R("Downloads"), R("Local")]);
    ok(c.length === 2 && c.includes(R("Local")) && c.includes(R("Downloads")), "roots: missing and repeated folders dropped");
    fs.mkdirSync(R("Local", "Temp"), { recursive: true });
    ok(cleanRoots([R("Local"), R("Local", "Temp")]).length === 1, "roots: a folder inside another is watched once");
    ok(/drive/.test(checkExtra(path.parse(top).root)) && /user folder/.test(checkExtra(os.homedir())) && /exist/.test(checkExtra(R("Nope"))) && /Pick/.test(checkExtra("relative/path")), "extra folder: a drive, the user folder, a missing or relative path are refused");
    ok(checkExtra(R("Install")) === null, "extra folder: a real folder is taken");
    const app = { getPath: (n) => ({ downloads: "C:\\Users\\you\\Downloads", appData: "/home/you/.config" })[n] };
    const w = defaultRoots(app, { TEMP: "C:\\T", LOCALAPPDATA: "C:\\L", APPDATA: "C:\\A" }, "win32");
    ok(w.join("|") === "C:\\T|C:\\L|C:\\A|C:\\Users\\you\\Downloads", "Windows: Temp, LocalAppData, AppData, Downloads");
  }

  // 3. The watcher on real folders, with a stand-in fs that can lock files
  const locked = new Set();
  const busy = (p) => { if (locked.has(path.resolve(String(p)))) { const e = new Error("EBUSY: resource busy or locked"); e.code = "EBUSY"; throw e; } };
  const lockFs = { ...fs, readFileSync: (p, ...a) => { busy(p); return fs.readFileSync(p, ...a); }, openSync: (p, ...a) => { busy(p); return fs.openSync(p, ...a); } };
  const msgs = [];
  const destRoot = R("Downloads", "Soul HE", "caught-firmware");     // inside a watched folder on purpose: its own copies must not be caught again
  const w = new UpdaterWatcher({ roots: [R("Temp"), R("Local"), R("Roaming"), R("Downloads")], destRoot, fs: lockFs, settleMs: 300, retryMs: 20, retries: 40, notify: (m) => msgs.push(m) });
  const s = w.start(R("Install"));
  ok(s.ok && s.roots.length === 5 && s.folder.startsWith(destRoot) && s.until > Date.now() + 14 * 60 * 1000, `started on 5 folders, copies into ${path.relative(top, s.folder)}, stops by itself in 15 minutes`);
  await sleep(150);
  const caught = () => msgs.filter((m) => m.type === "caught").map((m) => m.item);
  const by = (name) => caught().find((i) => i.name.startsWith(name));

  // a. created, flashed, deleted at once
  const a = program(64 * 1024, 2);
  fs.mkdirSync(R("Temp", "upd_8F2A"), { recursive: true });
  await sleep(100);
  fs.writeFileSync(R("Temp", "upd_8F2A", "kb_fw.bin"), a);
  await sleep(40);
  fs.unlinkSync(R("Temp", "upd_8F2A", "kb_fw.bin"));
  ok(await until(() => by("kb_fw")), "a file created and deleted within 40 ms is caught");
  ok(by("kb_fw") && by("kb_fw").gone && fs.readFileSync(by("kb_fw").file).equals(a), "its copy is complete and says the updater deleted it");

  // b. written in pieces (the updater downloading it)
  const hex = Buffer.from(hexText(600));
  fs.mkdirSync(R("Local", "Maker", "Updater"), { recursive: true });
  await sleep(100);
  const hp = R("Local", "Maker", "Updater", "firmware.hex");
  for (let o = 0; o < hex.length; o += 8192) { fs.appendFileSync(hp, hex.subarray(o, o + 8192)); await sleep(15); }
  ok(await until(() => by("firmware")), "a file written in pieces is caught once it is quiet");
  ok(by("firmware") && fs.readFileSync(by("firmware").file).equals(hex) && caught().filter((i) => i.name.startsWith("firmware")).length === 1, "the copy is the whole file, kept once (the last copy)");

  // c. a firmware with no telling name, by its first bytes
  const c = program(20000, 3);
  fs.mkdirSync(R("Roaming", "Maker"), { recursive: true });
  await sleep(100);
  fs.writeFileSync(R("Roaming", "Maker", "payload"), c);
  ok(await until(() => by("payload")), "a file with no extension that starts like an ARM program is caught");
  ok(by("payload") && by("payload").by === "arm-vectors" && fs.readFileSync(by("payload").file).equals(c), "it was taken for its vector table, copied whole");

  // d. noise that must be left alone
  fs.writeFileSync(R("Roaming", "Maker", "settings.json"), Buffer.alloc(20000, 0x41));
  fs.writeFileSync(R("Roaming", "Maker", "notes"), Buffer.alloc(20000, 0x20));
  fs.writeFileSync(R("Temp", "tiny.bin"), Buffer.alloc(1000));
  fs.writeFileSync(R("Temp", "trace.log"), program(20000, 9));
  fs.mkdirSync(R("Local", "Google", "Chrome", "User Data", "Default"), { recursive: true });
  await sleep(100);
  fs.writeFileSync(R("Local", "Google", "Chrome", "User Data", "Default", "cache.bin"), program(9000, 4));
  fs.writeFileSync(R("Elsewhere", "outside.bin"), program(9000, 5));
  await sleep(700);
  ok(!by("settings") && !by("notes") && !by("tiny") && !by("trace") && !by("cache") && !by("outside"), "left alone: text, a .log, a too-small file, a browser cache, a folder not watched");

  // e. locked by the updater for a while, then let go
  const e = program(30000, 6);
  const ep = R("Downloads", "locked_fw.bin");
  locked.add(path.resolve(ep));
  fs.writeFileSync(ep, e);
  setTimeout(() => locked.delete(path.resolve(ep)), 250);
  ok(await until(() => by("locked_fw")), "a file locked by the updater is copied once it lets go");
  ok(by("locked_fw") && fs.readFileSync(by("locked_fw").file).equals(e), "the copy after the lock is complete");

  // f. locked until it is deleted: nothing to copy, and it says so
  const fp = R("Temp", "never.bin");
  locked.add(path.resolve(fp));
  fs.writeFileSync(fp, program(30000, 7));
  await sleep(200);
  fs.unlinkSync(fp);
  ok(await until(() => msgs.some((m) => m.type === "missed" && m.name === "never.bin")), "a file locked until deleted is reported as missed");
  ok(!by("never"), "and nothing half-copied is kept");

  // g. the same file moved to another folder: one copy
  const g = program(40000, 8);
  fs.writeFileSync(R("Temp", "move_me.bin"), g);
  await sleep(80);
  fs.renameSync(R("Temp", "move_me.bin"), R("Install", "moved.bin"));
  await sleep(900);
  const gs = caught().filter((i) => fs.readFileSync(i.file).equals(g));
  ok(gs.length === 1, `the same file seen in two places is kept once (${gs.length})`);
  const inFolder = fs.readdirSync(w.folder).filter((f) => !f.endsWith(".txt"));
  ok(inFolder.length === caught().length, `no extra copies left in the folder (${inFolder.join(",")} vs ${caught().map((i) => i.name).join(",")})`);

  // h. changed again after its copy was final: a second version
  const h1 = program(12000, 10), h2 = program(12000, 11);
  fs.writeFileSync(R("Install", "app.fw"), h1);
  await until(() => by("app"));
  await sleep(100);
  fs.writeFileSync(R("Install", "app.fw"), h2);
  ok(await until(() => caught().filter((i) => i.name.startsWith("app")).length === 2), "a file rewritten later gives a second copy");
  const hs = caught().filter((i) => i.name.startsWith("app"));
  ok(hs.length === 2 && fs.readFileSync(hs[0].file).equals(h1) && fs.readFileSync(hs[1].file).equals(h2) && hs[0].file !== hs[1].file, "both versions kept, each exact, under different names");

  // i. the log of what was caught
  const log = fs.readFileSync(path.join(w.folder, "caught.txt"), "utf8");
  ok(/kb_fw\.bin/.test(log) && /sha256 [0-9a-f]{64}/.test(log) && /updater deleted it/.test(log), "caught.txt lists each file, its hash and where it came from");

  // j. stop: a file still being written is copied as it is and made final
  const j = program(50000, 12);
  fs.writeFileSync(R("Temp", "late.bin"), j);
  await sleep(80);
  const st = w.stop();
  ok(st.ok && st.count === caught().length && by("late") && fs.readFileSync(by("late").file).equals(j), "Stop keeps the last copy of a file still open");
  ok(msgs.at(-1).type === "stopped" && msgs.at(-1).reason === "user", "the page is told it stopped");
  const before = caught().length;
  fs.writeFileSync(R("Temp", "after.bin"), program(9000, 13));
  await sleep(500);
  ok(caught().length === before, "nothing is copied after Stop");
  ok(msgs.every((m) => !m.from || m.from.startsWith(top)) && caught().every((i) => i.file.startsWith(destRoot)), "everything read was inside the watched folders; every copy is in the caught-firmware folder");

  // 4. The 15-minute stop (shortened)
  {
    const m2 = [];
    const w2 = new UpdaterWatcher({ roots: [R("Temp")], destRoot: R("Docs", "caught"), maxMs: 300, settleMs: 100, notify: (m) => m2.push(m) });
    w2.start();
    ok(await until(() => m2.some((m) => m.type === "stopped" && m.reason === "time"), 2000) && !w2.on, "it stops by itself when the time is up");
    const w3 = new UpdaterWatcher({ roots: [R("Missing")], destRoot: R("Docs", "caught") });
    ok(!w3.start().ok, "no folder to watch: it says so and does not start");
  }

  // 5. IPC with a pretend ipcMain, window and dialog
  {
    const handlers = new Map(), sent = [];
    const ipcMain = { handle: (ch, f) => handlers.set(ch, f) };
    const win = { isDestroyed: () => false, webContents: { send: (ch, m) => sent.push([ch, m]) } };
    let pick = { canceled: false, filePaths: [R("Install")] };
    const dialog = { showOpenDialog: async () => pick };
    const app = { getPath: (n) => ({ documents: R("Docs"), userData: R("Roaming", "Soul HE"), downloads: R("Downloads") })[n] };
    const reg = registerUpdWatchIpc(ipcMain, () => win, { app, dialog, roots: [R("Temp"), R("Roaming")], settleMs: 150 });
    ok(["updwatch-start", "updwatch-stop", "updwatch-pick"].every((c) => handlers.has(c)), "IPC: start, stop and pick are handled");
    ok((await handlers.get("updwatch-pick")()).folder === R("Install"), "IPC pick: the folder chosen in the dialog");
    pick = { canceled: false, filePaths: [path.parse(top).root] };
    ok(/drive/.test((await handlers.get("updwatch-pick")()).error), "IPC pick: a whole drive is refused");
    pick = { canceled: true, filePaths: [] };
    ok((await handlers.get("updwatch-pick")()) === null, "IPC pick: cancel gives nothing");
    ok(!(await handlers.get("updwatch-start")({}, path.parse(top).root)).ok, "IPC start: a bad extra folder is refused");
    const r = await handlers.get("updwatch-start")({}, R("Install"));
    ok(r.ok && r.folder.startsWith(path.join(R("Docs"), "Soul HE", "caught-firmware")) && r.roots.includes(R("Install")), "IPC start: copies go to Documents\\Soul HE\\caught-firmware\\<time>");
    await sleep(150);
    const k = program(10000, 14);
    fs.writeFileSync(R("Install", "ipc_fw.bin"), k);
    ok(await until(() => sent.some(([ch, m]) => ch === "updwatch" && m.type === "caught")), "IPC: the window is told about a caught file");
    const cm = sent.find(([, m]) => m.type === "caught")[1];
    ok(cm.item.bytes instanceof Uint8Array && Buffer.from(cm.item.bytes).equals(k) && cm.item.name === "ipc_fw.bin", "IPC: with the file's bytes, for the page's own check");
    fs.mkdirSync(R("Roaming", "Soul HE"), { recursive: true });
    await sleep(100);
    fs.writeFileSync(R("Roaming", "Soul HE", "x.bin"), program(9000, 15));
    await sleep(400);
    ok(!sent.some(([, m]) => m.item && m.item.name === "x.bin"), "IPC: the program's own data folder is not watched");
    const s2 = await handlers.get("updwatch-stop")();
    ok(s2.ok && s2.count === 1 && sent.at(-1)[1].type === "stopped", "IPC stop: one file kept, the window is told");
    reg.stop();
  }
  // Documents missing: copies still go to the next best place, no crash
  {
    const handlers = new Map();
    const ipcMain = { handle: (ch, f) => handlers.set(ch, f) };
    const win = { isDestroyed: () => false, webContents: { send: () => {} } };
    const home = R("FallbackHome"), data = R("FallbackData");
    fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(data, { recursive: true });
    const app = { getPath: (n) => { if (n === "documents") throw new Error("no Documents"); return ({ home, userData: data, downloads: R("Downloads") })[n]; } };
    registerUpdWatchIpc(ipcMain, () => win, { app, roots: [R("Temp")], settleMs: 80 });
    const r = await handlers.get("updwatch-start")({}, null);
    ok(r.ok && r.folder.startsWith(path.join(home, "Documents", "Soul HE", "caught-firmware")), "IPC start: no Documents folder, copies go to the next best place");
    await handlers.get("updwatch-stop")();
  }

  fs.rmSync(top, { recursive: true, force: true });
  console.log(`\n${n - fails} of ${n} checks passed`);
  process.exit(fails ? 1 : 0);
})();
