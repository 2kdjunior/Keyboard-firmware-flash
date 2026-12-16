// Game watcher check, plain Node (no Electron, runs on Linux): the line
// parser, the PowerShell child as a stand-in (names, repeats, restart,
// stop), and the IPC handler with a pretend ipcMain and window.
//   node desktop/tests/watcher_check.js
const { EventEmitter } = require("node:events");
const { GameWatcher, registerWatcherIpc, parseLine, PS_SCRIPT } = require("../watcher");

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in for child_process.spawn: a child whose stdout we write
function fakeSpawn() {
  const made = [];
  const spawn = (cmd, args, opts) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.killed = false;
    c.kill = () => { c.killed = true; setImmediate(() => c.emit("exit", null)); };
    c.cmd = cmd; c.args = args; c.opts = opts;
    made.push(c);
    return c;
  };
  return { spawn, made };
}

(async () => {
  ok(parseLine("FG cs2") === "cs2.exe" && parseLine("FG cs2\r") === "cs2.exe", "parse: a name gets .exe, lower case, CR dropped");
  ok(parseLine("FG VALORANT-Win64-Shipping") === "valorant-win64-shipping.exe", "parse: long game names");
  ok(parseLine("FG ") === "" && parseLine("FG") === "", "parse: nothing in front");
  ok(parseLine("hello") === null && parseLine("FG a;rm -rf /") === null, "parse: other lines and odd names ignored");
  ok(/GetForegroundWindow/.test(PS_SCRIPT) && /GetWindowThreadProcessId/.test(PS_SCRIPT) && !/MainWindowTitle/.test(PS_SCRIPT), "script asks user32 for the window and reads only the process name");

  // Not on Windows: nothing starts
  {
    const { spawn, made } = fakeSpawn();
    const w = new GameWatcher({ platform: "linux", spawn });
    const r = w.start(() => {});
    ok(!r.ok && /Windows/.test(r.note) && made.length === 0, "Linux: says Windows only, starts nothing");
    ok(w.stop().ok, "Linux: stop is harmless");
  }

  // Windows, with the stand-in child
  {
    const { spawn, made } = fakeSpawn();
    const seen = [];
    const w = new GameWatcher({ platform: "win32", spawn, restartMs: 20 });
    ok(w.start((n) => seen.push(n)).ok && made.length === 1, "Windows: one PowerShell child");
    const c = made[0];
    ok(c.cmd === "powershell.exe" && c.args.includes("-EncodedCommand") && c.opts.windowsHide, "hidden PowerShell with the encoded script");
    ok(Buffer.from(c.args.at(-1), "base64").toString("utf16le") === PS_SCRIPT, "encoded script decodes back");
    c.stdout.emit("data", "FG explorer\r\nFG cs");
    c.stdout.emit("data", "2\r\nFG cs2\r\n");
    c.stdout.emit("data", "noise\nFG \nFG Overwatch\n");
    ok(JSON.stringify(seen) === JSON.stringify(["explorer.exe", "cs2.exe", "", "overwatch.exe"]), "names in order, split lines joined, repeats dropped: " + JSON.stringify(seen));
    ok(w.start(() => {}).current === "overwatch.exe" && made.length === 1, "start again: same child, says what is in front");
    c.emit("exit", 1);
    await sleep(60);
    ok(made.length === 2, "child stopped by itself: started again");
    w.stop();
    ok(made[1].killed && !w.on, "stop kills the child");
    await sleep(60);
    ok(made.length === 2, "no restart after stop");
  }

  // Gives up after a few failed starts
  {
    let n = 0;
    const spawn = () => { n++; throw new Error("no powershell"); };
    const w = new GameWatcher({ platform: "win32", spawn, restartMs: 5 });
    w.start(() => {});
    await sleep(150);
    ok(n === 6, `no PowerShell: tried ${n} times, then stopped`);
    w.stop();
  }

  // IPC: pretend ipcMain and window
  {
    const { spawn, made } = fakeSpawn();
    const handlers = new Map(), sent = [];
    const ipcMain = { handle: (ch, f) => handlers.set(ch, f) };
    const win = { isDestroyed: () => false, webContents: { send: (ch, v) => sent.push([ch, v]) } };
    const w = registerWatcherIpc(ipcMain, () => win, { platform: "win32", spawn });
    ok(handlers.has("watch-games"), "IPC handler watch-games registered");
    const r = await handlers.get("watch-games")({}, true);
    ok(r.ok && made.length === 1, "watch-games true starts the watcher");
    made[0].stdout.emit("data", "FG FortniteClient-Win64-Shipping\n");
    ok(sent.length === 1 && sent[0][0] === "foreground" && sent[0][1] === "fortniteclient-win64-shipping.exe", "the window gets 'foreground' with the name");
    await handlers.get("watch-games")({}, false);
    ok(!w.on && made[0].killed, "watch-games false stops it");
    const lin = registerWatcherIpc({ handle: (ch, f) => handlers.set("linux", f) }, () => win, { platform: "linux", spawn });
    const r2 = await handlers.get("linux")({}, true);
    ok(!r2.ok && /Windows program only/.test(r2.note) && !lin.on, "IPC on Linux: answers 'Windows program only'");
  }

  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})();
