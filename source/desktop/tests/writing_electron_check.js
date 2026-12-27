// While a keyboard is written the program (Electron, main.js as it is) keeps
// the PC awake, and neither a reload nor closing it just happens. Started by
// Electron itself: Playwright would answer the page's questions on its own.
//   ./build-web.sh
//   xvfb-run -a $ELECTRON --no-sandbox tests/writing_electron_check.js
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawnSync } = require("node:child_process");
const { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, shell } = require("electron");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "writing-"));
app.setPath("userData", path.join(home, "data")); app.setPath("documents", path.join(home, "Documents"));
app.setAppPath?.(path.join(__dirname, ".."));
let fails = 0, asked = 0, answer = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
dialog.showMessageBoxSync = () => { asked++; return answer; };
shell.showItemInFolder = () => {}; shell.openPath = async () => "";
const handle = ipcMain.handle; let told = null;
ipcMain.handle = function (ch, f) { if (ch === "writing" && !told) told = f; return handle.call(this, ch, f); };
require("../main.js");
// The ways it ends, each in a program of its own: name -> [what it shows, how]
const ENDS = {
  quit: ["nothing is written: Quit quits, no question", async (win, js, untold, gone) => { app.quit(); return await gone(8000) && asked === 0; }],
  reload: ["and a reload reloads", async (win, js) => { await js("window.mark = 1; 0"); win.webContents.reload(); await sleep(2500); return await js("window.mark === undefined") && asked === 0; }],
  early: ["Close anyway in the first moment of a write closes, asked once", async (win, js, untold, gone) => { untold(); answer = 1; await js('document.body.classList.add("flashing"); 0'); win.close(); return await gone(8000) && asked === 1; }],
  hung: ["a page that hangs can still be closed", async (win, js, untold, gone) => { js("for (;;);").catch(() => {}); await sleep(500); win.close(); return await gone(20000) && asked === 0; }],
  hungwriting: ["one that hangs in a write asks, and Close anyway closes it", async (win, js, untold, gone) => { await js('document.body.classList.add("flashing"); 0'); await sleep(900); js("for (;;);").catch(() => {}); await sleep(500); answer = 1; win.close(); return await gone(20000) && asked === 1; }],
};
const END = ENDS[process.env.WRITING_END];
app.whenReady().then(async () => {
  while (!BrowserWindow.getAllWindows()[0]) await sleep(50);
  const win = BrowserWindow.getAllWindows()[0], wc = win.webContents;
  if (wc.isLoading()) await new Promise((r) => wc.once("did-finish-load", r));
  await sleep(1500);
  const js = (t) => wc.executeJavaScript(t, true);
  // The page looks 3 times a second whether a box is writing, then tells the
  // program: here that word never arrives, as in the first moment of a write
  const untold = () => { ipcMain.removeHandler("writing"); ipcMain.handle("writing", () => {}); };
  const gone = async (ms) => { for (const end = Date.now() + ms; !win.isDestroyed() && Date.now() < end;) await sleep(50); return win.isDestroyed(); };
  if (END) return app.exit(await END[1](win, js, untold, gone) ? 0 : 1);
  untold();
  await js('window.mark = 1; document.body.classList.add("flashing"); 0');
  wc.reload(); await sleep(900);
  ok(await js("window.mark === 1") && asked === 1, "a reload in the first moment of a write asks, and the page stays");
  win.close(); await sleep(500);
  ok(!win.isDestroyed() && await js("window.mark === 1") && asked === 2, "so does closing");
  app.quit(); await sleep(500);
  ok(!win.isDestroyed() && await js("window.mark === 1") && asked === 3, "and Quit");
  await js('document.body.classList.remove("flashing"); 0'); await sleep(400);
  ipcMain.removeHandler("writing"); ipcMain.handle("writing", told); asked = 0;
  // Windows may sign out in the first moment of a write: the program knows at
  // once, whenever it starts between two looks of the page
  let told1 = 0, early = 0;
  ipcMain.removeHandler("writing"); ipcMain.handle("writing", (e, on) => { if (on) told1 = Date.now(); });
  for (let i = 0; i < 6; i++) {
    told1 = 0; await js('document.body.classList.add("flashing"); 0'); await sleep(60); if (told1) early++;
    await js('document.body.classList.remove("flashing"); 0'); await sleep(350 + i * 47);
  }
  ok(early === 6, `the program knows of a write at once (${early} of 6)`);
  ipcMain.removeHandler("writing"); ipcMain.handle("writing", told); asked = 0;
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
  for (const [k, [what]] of Object.entries(ENDS)) ok(spawnSync(process.execPath, process.argv.slice(1), { env: { ...process.env, WRITING_END: k }, timeout: 60000 }).status === 0, what);
  console.log(fails ? `${fails} FAILED` : "all ok");
  app.exit(fails ? 1 : 0);
}).catch((e) => { console.error("FAIL", e); app.exit(1); });
app.on("will-quit", (e) => e.preventDefault());   // the last check is after the window is gone
