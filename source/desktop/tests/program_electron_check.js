// The whole program (Electron 45, Linux, Xvfb) with the recording card in its
// own page (3.0): main.js starts and shows it, a maker's page is recorded
// through the real buttons, the trace comes back to the page; the page may not
// reach the web or anything it was not given; "Save a report" writes a file
// without names; a crashed page comes back; closing quits.
//   ./build-web.sh
//   ELECTRON=$PWD/node_modules/electron/dist/electron xvfb-run -a node tests/program_electron_check.js
// On the packed program, before every release:
//   APP=dist/win-unpacked/resources/app.asar ELECTRON=... xvfb-run -a node tests/program_electron_check.js
const fs = require("node:fs");
const os = require("node:os");
const http = require("node:http");
const path = require("node:path");
const { _electron } = require("playwright");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const BIN = process.env.ELECTRON;
if (!BIN) { console.log("skipped: set ELECTRON to the electron binary"); process.exit(0); }
const target = process.env.APP ? path.resolve(process.env.APP) : path.join(__dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "program-"));
const env = { ...process.env, SOULHE_CATCHER_TEST: "1", HOME: home, XDG_CONFIG_HOME: path.join(home, "cfg"), NODE_OPTIONS: "" };
const srv = http.createServer((q, s) => {
  s.setHeader("content-type", "text/html");
  s.end(`<!doctype html><title>Maker</title><script>(async () => {
    window.seen = [typeof soulDesktop, typeof require, typeof process, navigator.userAgent, await fetch("app://soul/index.html").then(() => "in", () => "out")];
    const [d] = await navigator.hid.getDevices(); await d.open();
    for (let i = 0; i < 600; i++) { const p = new Uint8Array(32); for (let j = 0; j < 32; j++) p[j] = (i * 7 + j * 13) | 1; p[0] = 2; await d.sendReport(4, p); }
    const b = new Promise((r) => navigator.hid.addEventListener("connect", r, { once: true })); const p = new Uint8Array(32); p[0] = 0xee; await d.sendReport(4, p); await b;
  })();</script>`);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const t0 = Date.now();
  const app = await _electron.launch({ executablePath: BIN, args: ["--no-sandbox", target], env, timeout: 30000 });
  const win = await app.firstWindow();
  await win.waitForFunction(() => { const t = document.querySelector("#devs")?.innerText || ""; return t && !/^Looking for keyboards/.test(t); }, null, { timeout: 20000 });
  console.log(`     started in ${Date.now() - t0} ms (with the test's own start)`);
  // (xvfb-run -s "-screen 0 911x512x24": a 1366x768 laptop at 150 %)
  const [size, min, room] = await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; return [w.getSize(), w.getMinimumSize(), Object.values(screen.getPrimaryDisplay().workAreaSize)]; });
  ok([0, 1].every((i) => size[i] <= room[i] && min[i] <= room[i]), "the window fits on this screen", JSON.stringify([size, min, room]));
  const mock = path.join(__dirname, "record_mock.js");
  await app.evaluate(({ session }, mock) => session.fromPartition("catcher").registerPreloadScript({ type: "frame", filePath: mock }), mock);

  // The card, in the program's page
  await win.evaluate(async () => {
    const { mountRecorder } = await import("./recordui.mjs");
    document.body.innerHTML = '<section id="r"></section>'; window.got = [];
    mountRecorder(document.getElementById("r"), { vid: 0x373b, pid: 0x105c, onTrace: (t, i) => got.push([t, i]) });
  });
  await win.click("[data-go=web]");
  await win.evaluate((u) => { const s = document.querySelector("#r select"), o = document.createElement("option"); o.value = u; s.append(o); s.value = u; }, `http://127.0.0.1:${srv.address().port}/x`);
  const [maker] = await Promise.all([app.waitForEvent("window"), win.click("#r button.primary")]);
  await win.waitForSelector(".soulrec-now[data-state=done]", { timeout: 20000 });
  const seen = await maker.evaluate(() => window.seen);
  ok(seen.slice(0, 3).join() === "undefined,undefined,undefined" && seen[4] === "out" && /Chrome\/\d/.test(seen[3]) && !/Electron|soul/i.test(seen[3]), "the maker's page finds nothing of this program, and sees Chrome", seen.join(" | "));
  await win.click("#r button.primary");
  const g = await win.waitForFunction(() => got[0], null, { timeout: 10000 }).then((h) => h.jsonValue());
  ok(g[0].events.filter((e) => e.k === "out").length === 601 && g[0].devices.length === 2 && g[1].update === true, "the recording comes back to the page, whole");
  ok(fs.existsSync(g[1].file) && JSON.parse(fs.readFileSync(g[1].file, "utf8")).events.length === g[0].events.length, "and is on the disk: " + path.relative(home, g[1].file));
  const usb = await win.evaluate(() => soulDesktop.recordUsbStatus());
  ok(usb.ok === false && usb.why === "windows", "USB recording says it is for Windows only");

  // What the page may do
  const may = await win.evaluate(async () => ({
    web: await fetch("https://example.com/").then(() => "in", () => "out"),
    up: await fetch("app://soul/../main.js").then((r) => r.status, () => 0), up2: await fetch("app://soul/%2e%2e%2fmain.js").then((r) => r.status, () => 0),
    note: await Notification.requestPermission().catch(() => "denied"), geo: await navigator.permissions.query({ name: "geolocation" }).then((p) => p.state),
    fw: await soulDesktop.readBundled("../main.js").then(() => "in", (e) => e.message), fw2: await soulDesktop.readBundled("index.html").then(() => "in", (e) => e.message),
    evil: await fetch("app://soul.evil/index.html").then((r) => r.status, () => 0),
    saved: await soulDesktop.readSaved("/etc/passwd").then(() => "in", (e) => e.message),
    dev: await soulDesktop.allowDevice(0x314b, 0x03ec), dev2: await soulDesktop.allowDevice("x", 1).then(() => "in", () => "out"),
  }));
  ok(may.web === "out" && may.up !== 200 && may.up2 !== 200 && may.note !== "granted" && may.geo !== "granted" && may.fw !== "in" && may.fw2 !== "in" && may.evil !== 200 && may.saved !== "in" && may.dev === true && may.dev2 === "out", "the page reaches no website, no file outside, no other app host, and no permission it does not need", JSON.stringify(may));
  const stayed = await win.evaluate(() => location.href);
  await win.evaluate(() => { location.href = "app://soul.evil/index.html"; });
  await sleep(400);
  ok((await win.evaluate(() => location.href)) === stayed && stayed.startsWith("app://soul/"), "the window does not navigate to a look-alike app host");
  await win.evaluate(() => { location.href = "app://soul:80/index.html"; });
  await sleep(400);
  ok((await win.evaluate(() => location.href)) === stayed, "the window does not navigate to the same host on another port");

  // The report, from the menu (the page is asked for the devices), then a crash
  await app.evaluate(({ shell, Menu }) => { shell.showItemInFolder = () => {}; Menu.getApplicationMenu().items[0].submenu.items[0].click(); });
  const dir = path.join(await app.evaluate(({ app }) => app.getPath("documents")), "Soul HE", "reports");
  for (let i = 0; i < 50 && !fs.existsSync(dir); i++) await sleep(100);
  await sleep(200);
  const rep = fs.existsSync(dir) ? fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), "utf8") : "";
  ok(/Program: \d+\.\d+\.\d+/.test(rep) && /page ready after \d+ ms/.test(rep) && /record: saved web recording/.test(rep) && !rep.includes(home) && !rep.includes(os.hostname()), "Save a report: version, start-up time, log, no folders", rep);
  console.log("     " + (/page ready after \d+ ms/.exec(rep) || [""])[0]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer());
  await sleep(4000);
  const alive = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('!!document.querySelector("#devs")')).catch(() => false);
  ok(alive, "a page that crashed comes back by itself");
  const gone = new Promise((r) => app.process().on("exit", () => r(true)));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
  ok(await Promise.race([gone, sleep(8000)]), "closing the window quits");
  srv.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
