// The Windows driver button (main.js as it is, in Electron) hands QMK's
// installer the one chip in front of us, never the whole list: the installer
// takes away the drivers other programs put on every ID it is given.
//   ./build-web.sh
//   xvfb-run -a $ELECTRON --no-sandbox tests/driver_electron_check.js
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), cp = require("node:child_process"), { EventEmitter } = require("node:events");
const { app, BrowserWindow } = require("electron");
const { driverFor } = require("../driver");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "driver-"));
app.setPath("userData", path.join(home, "data")); app.setPath("documents", path.join(home, "Documents")); app.setPath("temp", home);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const text = fs.readFileSync(path.join(__dirname, "../drivers/drivers.txt"), "utf8"), rows = (t) => t.split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
for (const l of rows(text)) { const [, name, v, p] = l.split(","); ok(driverFor(text, parseInt(v, 16), parseInt(p, 16)) === `${l}\n`, `${name}: its own line only`); }
ok(driverFor(text.replace(/\n/g, "\r\n"), 0x0483, 0xdf11).split("\n").length === 2, "with Windows line ends too");
ok([[0x3151, 0x4001], [undefined, undefined], ["0483", "DF11"], [0x0483, null]].every(([v, p]) => driverFor(text, v, p) === ""), "nothing for a keyboard, or for no chip at all");
require("../main.js");
app.whenReady().then(async () => {
  while (!BrowserWindow.getAllWindows()[0]) await new Promise((r) => setTimeout(r, 50));
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  if (wc.isLoading()) await new Promise((r) => wc.once("did-finish-load", r));
  const runs = [], spawn = cp.spawn, here = process.platform;
  cp.spawn = (exe, args) => {
    const c = new EventEmitter(), cmd = args.at(-1), list = /'"([^"]+)"'/.exec(cmd)?.[1];
    runs.push({ cmd, list, text: list && fs.readFileSync(list, "utf8") });
    setImmediate(() => c.emit("exit", 0)); return c;
  };
  Object.defineProperty(process, "platform", { value: "win32" });
  const ask = (...a) => wc.executeJavaScript(`soulDesktop.installRecoveryDriver(${a.join()}).catch((e) => ({ ok: false, error: e.message }))`, true);
  const one = await ask(0x2e3c, 0xdf11), none = await ask(0x3151, 0x4001), bare = await ask();
  Object.defineProperty(process, "platform", { value: here }); cp.spawn = spawn;
  ok(one.ok && runs.length === 1 && rows(runs[0].text).length === 1 && /,2E3C,DF11,/.test(runs[0].text), `the installer gets one chip: ${JSON.stringify(runs[0]?.text)}`);
  ok(runs[0] && /'--all','--force'/.test(runs[0].cmd) && /-Verb RunAs/.test(runs[0].cmd) && !fs.existsSync(runs[0].list), "asks Windows once, and its list is gone after");
  ok(!none.ok && !bare.ok && runs.length === 1, `anything else starts nothing: ${none.error}`);
  console.log(fails ? `${fails} FAILED` : "all ok");
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.error("FAIL", e); app.exit(1); });
