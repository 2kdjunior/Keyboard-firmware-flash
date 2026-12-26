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
  ok(/Start-Sleep -Milliseconds 100\b/.test(PS_SCRIPT) && /if \(\$h -ne \$lh\)/.test(PS_SCRIPT) && PS_SCRIPT.indexOf("Get-Process") > PS_SCRIPT.indexOf("$h -ne $lh"),
    "script looks every 100 ms and runs Get-Process only when the window in front changes");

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
    const w = new GameWatcher({ platform: "win32", spawn, restartMs: 20, settleMs: 0 });
    ok(w.start((n) => seen.push(n)).ok && made.length === 1, "Windows: one PowerShell child");
    const c = made[0];
    ok(c.cmd === "powershell.exe" && c.args.includes("-EncodedCommand") && c.opts.windowsHide, "hidden PowerShell with the encoded script");
    ok(Buffer.from(c.args.at(-1), "base64").toString("utf16le") === PS_SCRIPT, "encoded script decodes back");
    c.stdout.emit("data", "FG explorer\r\nFG cs");
    c.stdout.emit("data", "2\r\nFG cs2\r\n");
    c.stdout.emit("data", "noise\nFG \nFG Overwatch\n");
    ok(JSON.stringify(seen) === JSON.stringify(["explorer.exe", "cs2.exe", "overwatch.exe"]), "names in order, split lines joined, repeats and 'nothing in front' dropped: " + JSON.stringify(seen));
    ok(w.start(() => {}).current === "overwatch.exe" && made.length === 1, "start again: same child, says what is in front");
    c.emit("exit", 1);
    await sleep(60);
    ok(made.length === 2, "child stopped by itself: started again");
    w.stop();
    ok(made[1].killed && !w.on, "stop kills the child");
    await sleep(60);
    ok(made.length === 2, "no restart after stop");
  }

  // Focus blips (2.10): a name counts once it stayed in front settleMs; a
  // blip to another window or to nothing does not switch
  {
    const { spawn, made } = fakeSpawn();
    const seen = [];
    const w = new GameWatcher({ platform: "win32", spawn, settleMs: 80 });
    w.start((n) => seen.push(n));
    const c = made[0];
    const say = (n) => c.stdout.emit("data", `FG ${n}\n`);
    say("cs2");
    await sleep(30);
    ok(seen.length === 0, "a new name waits for the settle time");
    await sleep(80);
    ok(JSON.stringify(seen) === '["cs2.exe"]', "cs2 in front 80 ms: passed on");
    say("discord"); await sleep(30); say("cs2"); await sleep(150);
    ok(JSON.stringify(seen) === '["cs2.exe"]', "Discord for 30 ms (a notification) then back to cs2: nothing switches");
    say(""); await sleep(150); say("cs2"); await sleep(150);
    ok(JSON.stringify(seen) === '["cs2.exe"]', "nothing in front for 150 ms: nothing switches");
    say("discord"); await sleep(30); say(""); await sleep(150);
    ok(JSON.stringify(seen) === '["cs2.exe"]', "Discord, then nothing in front: Discord never counted");
    say("explorer"); await sleep(150);
    ok(JSON.stringify(seen) === '["cs2.exe","explorer.exe"]', "a real alt-tab (explorer for 150 ms) switches");
    say("cs2"); w.stop(); await sleep(150);
    ok(seen.length === 2, "stopped while waiting: nothing passed on");
    ok(new GameWatcher({ platform: "win32", spawn }).settleMs === 1500, "settle time is 1.5 s by default");
  }

  // 3.0: a game with a rule counts sooner than anything else
  {
    const { spawn, made } = fakeSpawn();
    const seen = [];
    const w = new GameWatcher({ platform: "win32", spawn, settleMs: 200, quickMs: 30 });
    w.start((n) => seen.push(n), ["CS2.exe"]);
    const say = (n) => made[0].stdout.emit("data", `FG ${n}\n`);
    say("discord"); await sleep(80);
    ok(seen.length === 0, "Discord: still waiting after 80 ms");
    await sleep(170);
    say("cs2"); await sleep(80);
    ok(JSON.stringify(seen) === '["discord.exe","cs2.exe"]', "back in the game: counts after 30 ms: " + JSON.stringify(seen));
    say("discord"); await sleep(80); say("cs2"); await sleep(80);
    ok(seen.length === 2, "a look at Discord for 80 ms leaves the game's profile alone");
    w.start((n) => seen.push(n), []);
    say("discord"); await sleep(250); say("cs2"); await sleep(80);
    ok(seen.length === 3, "rule taken off: cs2 waits like anything else");
    w.stop();
    ok(new GameWatcher({ platform: "win32", spawn }).quickMs === 300, "0.3 s by default");
    ok(parseLine("FG osu!") === "osu!.exe" && parseLine("FG Baldur's Gate & co") === "baldur's gate & co.exe", "parse: osu! and names with ' or &");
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
    const w = registerWatcherIpc(ipcMain, () => win, { platform: "win32", spawn, settleMs: 0 });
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
