// The real program (Electron 45) on Linux under Xvfb (2.25): it starts with
// its window, the page in a window hidden by --hidden still runs its timers
// at full speed (backgroundThrottling off: Switch by game must switch on
// time from the tray), closing with Switch by game off quits, and a second
// copy only brings the first one forward. Windows-only parts (the game
// watcher, the sign-in entry) are checked with stand-ins in tray_check.js.
//   ./build-web.sh
//   ELECTRON=/path/to/node_modules/electron/dist/electron xvfb-run -a node tests/tray_electron_check.js
// Run it on the packed program too, before every release (2.25.1):
//   APP=dist/win-unpacked/resources/app.asar ELECTRON=... xvfb-run -a node tests/tray_electron_check.js
const path = require("node:path");
const { spawn } = require("node:child_process");
const { _electron } = require("playwright");

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DIR = path.join(__dirname, "..");
const BIN = process.env.ELECTRON;
if (!BIN) { console.log("skipped: set ELECTRON to the electron binary"); process.exit(0); }
const ARGS = ["--no-sandbox", process.env.APP ? path.resolve(process.env.APP) : DIR];
const env = { ...process.env, ELECTRON_ENABLE_LOGGING: "0" };

const launch = (extra = []) => _electron.launch({ executablePath: BIN, args: [...ARGS, ...extra], env, timeout: 30000 });
const exited = (app) => new Promise((r) => { const p = app.process(); if (p.exitCode !== null) r(p.exitCode); else p.on("exit", (c) => r(c)); });

(async () => {
  // 1. Normal start: one window that shows, not throttled
  {
    const app = await launch();
    const win = await app.firstWindow();
    await win.waitForLoadState("domcontentloaded");
    const st = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      return { n: BrowserWindow.getAllWindows().length, visible: w.isVisible(), bt: w.webContents.getBackgroundThrottling() };
    });
    ok(st.n === 1 && st.visible, "normal start: one window, showing");
    ok(st.bt === false, "the page is never slowed down in the background (backgroundThrottling off)");
    ok(/Soul/.test(await win.title()) && (await win.evaluate(() => !!window.soulDesktop?.startWithWindows)), "the page loads with the program's tray parts: " + (await win.title()));
    // The page's own script really started (2.25.1): it looked for keyboards
    // and said what it found. A module missing from web/ leaves "Looking…".
    const looked = await win.waitForFunction(() => { const t = document.querySelector("#devs")?.innerText || ""; return t && !/^Looking for keyboards/.test(t) ? t : null; }, null, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => null);
    ok(looked, "the page started and looked for keyboards: " + (looked || "still on its first text").slice(0, 80));
    // Switch by game is off (and Linux has no game watcher): closing quits
    const gone = exited(app);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    const code = await Promise.race([gone, sleep(10000).then(() => "still running")]);
    ok(code !== "still running", `Switch by game off: closing the window quits (exit ${code})`);
  }

  // 2. --hidden (the Windows sign-in entry): no window shows, the page runs
  //    at full speed; a second copy brings the first forward and leaves
  {
    const app = await launch(["--hidden"]);
    const win = await app.firstWindow();
    await win.waitForLoadState("domcontentloaded");
    const vis = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
    ok(vis === false, "--hidden: the window does not show");
    const ticks = await win.evaluate(() => new Promise((r) => { let n = 0; const t = setInterval(() => n++, 20); setTimeout(() => { clearInterval(t); r(n); }, 1000); }));
    ok(ticks >= 30, `hidden page keeps its timers: ${ticks} ticks of 20 ms in 1 s`);
    const second = spawn(BIN, ARGS, { env, stdio: "ignore" });
    const code2 = await Promise.race([new Promise((r) => second.on("exit", (c) => r(c))), sleep(15000).then(() => "still running")]);
    if (code2 === "still running") second.kill();
    ok(code2 === 0, `a second copy leaves at once (exit ${code2})`);
    let shown = false;
    for (let i = 0; i < 20 && !shown; i++) { await sleep(200); shown = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()); }
    ok(shown, "and the first copy's window shows");
    await app.close();
  }
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
