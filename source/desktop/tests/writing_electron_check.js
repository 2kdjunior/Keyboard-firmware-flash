// While a keyboard is written the program (Electron, main.js as it is) keeps
// the PC awake, and neither a reload nor closing it just happens. Started by
// Electron itself: Playwright would answer the page's questions on its own.
//   ./build-web.sh
//   xvfb-run -a $ELECTRON --no-sandbox tests/writing_electron_check.js
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { app, BrowserWindow, dialog, powerSaveBlocker, shell } = require("electron");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "writing-"));
app.setPath("userData", path.join(home, "data")); app.setPath("documents", path.join(home, "Documents"));
app.setAppPath?.(path.join(__dirname, ".."));
let fails = 0, asked = 0, answer = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
dialog.showMessageBoxSync = () => { asked++; return answer; };
shell.showItemInFolder = () => {}; shell.openPath = async () => "";
require("../main.js");
app.whenReady().then(async () => {
  while (!BrowserWindow.getAllWindows()[0]) await sleep(50);
  const win = BrowserWindow.getAllWindows()[0], wc = win.webContents;
  if (wc.isLoading()) await new Promise((r) => wc.once("did-finish-load", r));
  await sleep(1500);
  const js = (t) => wc.executeJavaScript(t, true);
  await js('window.mark = 1; document.body.classList.add("flashing"); 0'); await sleep(900);
  ok(powerSaveBlocker.isStarted(0), "while a keyboard is written the PC stays awake");
  wc.reload(); await sleep(900);
  ok(await js("window.mark === 1") && asked === 1, "a reload in the middle asks, and the page stays");
  win.close(); await sleep(500);
  ok(!win.isDestroyed() && await js("window.mark === 1") && asked === 2, "closing in the middle asks, and the program stays");
  app.quit(); await sleep(500);
  ok(!win.isDestroyed() && asked === 3, "so does Quit");
  const two = await js(`(async () => { const a = await soulDesktop.saveFirmware("stock", "t-stock.bin", new Uint8Array(9000).fill(1)); return [a, await soulDesktop.saveFirmware("stock", "t-stock.bin", new Uint8Array(9000).fill(2)), await soulDesktop.saveInfo("t-learned.json", "{}")]; })()`);
  ok(two[0] !== two[1] && fs.readFileSync(two[0])[5] === 1 && fs.readFileSync(two[1])[5] === 2 && fs.existsSync(two[2]), "copies never replace an older one, and a shared file can be saved");
  const set = await js(`(async () => [await soulDesktop.saveSettings("t-set.json", "A"), await soulDesktop.saveSettings("t-set.json", "B"), await soulDesktop.saveSettings("t-set.json", "A")])()`);
  ok(set[0] !== set[1] && set[2] === set[0] && fs.readFileSync(set[0], "utf8") === "A" && fs.readFileSync(set[1], "utf8") === "B", "settings of a second keyboard on the same day don't take the first one's file");
  await js('document.body.classList.remove("flashing"); 0'); await sleep(900);
  ok(!powerSaveBlocker.isStarted(0), "written: the PC may sleep again");
  await js('document.body.classList.add("flashing"); 0'); await sleep(900);
  answer = 1; win.close(); await sleep(1500);
  ok(win.isDestroyed() && asked === 4, "Close anyway closes, asked once");
  console.log(fails ? `${fails} FAILED` : "all ok");
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.error("FAIL", e); app.exit(1); });
app.on("will-quit", (e) => e.preventDefault());   // the last check is after the window is gone
