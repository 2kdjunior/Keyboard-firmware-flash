// Makes every picture of guide/Soul-HE-guide.md by itself, with pretend
// keyboards: the settings pages with the built-in pretend keyboard, the
// add-a-keyboard wizard with the pretend devices of its own page tests
// (app/tests/addkb_ui.cjs and casefree_ui.cjs), so nothing here is drawn by hand
// and nothing reaches a real keyboard.
//
//   node source/tools/guide_shots.cjs              all pictures
//   node source/tools/guide_shots.cjs 07 socd      only those with this in their name
//   PORT=8818 OUT=dir SRC=source-folder ...        other port, folder, or copy of the source
//
// Pictures are WebP at twice the size on screen. A picture that can't be made
// is named at the end (exit code 1) and the old one is left as it was. A full
// run without a fault deletes the pictures the guide and the Discord posts no
// longer use, and says when they ask for one that is not there.
// Needs: node, playwright, and cc for the key finder pictures.
const { chromium } = require("playwright");
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { execFileSync, spawn } = require("node:child_process");

const ROOT = path.resolve(process.env.SRC || path.join(__dirname, "..")), APP = path.join(ROOT, "app"), GUIDE = path.resolve(__dirname, "../../guide");
const OUT = path.resolve(process.env.OUT || path.join(GUIDE, "images")), PORT = +(process.env.PORT || 8818);
const only = process.argv.slice(2), QUALITY = 0.82, SIZE = { width: 1280, height: 860 }, TALL = { width: 1280, height: 1300 };   // TALL: for what is longer than the window
const URL0 = `http://127.0.0.1:${PORT}/`;

const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".png": "image/png" };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split("?")[0]), f = path.join(APP, p === "/" ? "index.html" : p);
  if (!f.startsWith(APP + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r);
});

//------------------------------------------------- pretend devices, from the page tests
const testSource = (name) => fs.readFileSync(path.join(APP, "tests", name), "utf8");
function cut(src, from, to, file) {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`${file} has changed: no "${a < 0 ? from : to}" to take the pretend keyboard from`);
  return src.slice(a, b);
}
// A keyboard nobody has heard of, and stand-ins for the maker's updater
const world = () => new Function(`${cut(testSource("addkb_ui.cjs"), "const world =", "(async () => {", "addkb_ui.cjs")}; return world;`)()
  .toString().replaceAll("Mystery 65 HE", "Brand X 65 HE");
// A MadLions or RongYuan keyboard with its maker's updater
function makers() {
  const src = testSource("casefree_ui.cjs");
  const mock = new Function(`${cut(src, "const mock =", "(async () => {", "casefree_ui.cjs")}; return mock;`)();
  const ry = cut(src, "const ryStock =", "// The maker's update packages", "casefree_ui.cjs") + cut(src, "const ryZip =", "const mock =", "casefree_ui.cjs");
  return { mock, ...new Function("execFileSync", `${ry}; return { ryStock, ryZip };`)(execFileSync) };
}
// The real key finder code on a pretend 60% board
function finderBoard() {
  const T = path.join(ROOT, "fw/keyboards/soul-at32/tests"), bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "guide-")), "bridge");
  execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${ROOT}/fw/include`, `-I${T}`, ...["soul_at32", "soul_wiring", "soul_finder", "soul_rescue"].map((x) => `${ROOT}/fw/src/${x}.c`), `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] }), wait = [];
  let buf = "", chain = Promise.resolve();
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { wait.shift()?.(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  return { line: (s) => (chain = chain.then(() => new Promise((r) => { wait.push(r); p.stdin.write(s + "\n"); }))), close: () => { p.stdin.end(); p.kill(); } };
}
// The Windows program's side: what a page asks it for, with made-up answers
const program = () => {
  const L = {};
  const own = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "Documents\\Soul HE\\stock-backup", saveInfo: async (n) => n, saveSettings: async () => "Documents\\Soul HE\\settings-backup",
    onRecord: (f) => { L.rec = f; return () => {}; }, recordWeb: async () => ({ ok: true }), recordUsb: async () => ({ ok: true, hubs: 1 }), recordUsbStatus: async () => ({ ok: true }), recordStop: async () => ({ ok: true }),
    onForeground: (f) => { L.front = f; }, watchGames: async () => true, startWithWindows: async () => false, winCheck: async () => null, ryCloud: async () => null,
    onCatcher() {}, onPcScan() {}, onTrayWatch() {}, onUpdWatch() {},
  };
  window.guideProgram = L;
  window.soulDesktop = { ...own, ...window.soulDesktop };
};

//------------------------------------------------------------------ taking them
const WIZ = [".akb"];   // the wizard as a whole
const made = [], failed = [];
let browser, desk;
async function newPage(size = SIZE) {
  const p = await browser.newPage({ viewport: size, deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
  p.setDefaultTimeout(12000);
  if (process.env.DEBUG) { p.on("pageerror", (e) => console.log("page:", e.message)); p.on("console", (m) => m.type() === "error" && console.log("page:", m.text())); }
  p.on("dialog", (d) => d.accept().catch(() => {}));
  return p;
}
const wants = (name) => !only.length || only.some((o) => name.includes(o));
// sel: one or more things to show (the picture is the box round all of them),
// or nothing for the whole window
async function snap(page, name, sel = null, { pad = sel === WIZ ? 20 : 7, max = 0 } = {}) {
  if (!wants(name)) return;
  await page.evaluate(() => { document.getElementById("status")?.classList.add("gone"); document.activeElement?.blur?.(); });
  await page.mouse.move(2, 850);
  await page.waitForTimeout(300);
  let opt = {};
  if (sel) {
    const list = [].concat(sel);
    const r = await page.evaluate((list) => {
      const b = list.flatMap((s) => [...document.querySelectorAll(s)]).filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()).filter((x) => x.width && x.height);
      if (!b.length) return null;
      const x = Math.min(...b.map((v) => v.left)) + scrollX, y = Math.min(...b.map((v) => v.top)) + scrollY;
      return { x, y, w: Math.max(...b.map((v) => v.right)) + scrollX - x, h: Math.max(...b.map((v) => v.bottom)) + scrollY - y, W: document.documentElement.scrollWidth, H: document.documentElement.scrollHeight };
    }, list);
    if (!r) throw new Error("nothing on the page matches " + list.join(", "));
    const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
    opt = { fullPage: true, clip: { x, y, width: Math.min(r.W - x, r.w + 2 * pad), height: Math.min(r.H - y, max || r.h + 2 * pad) } };
  }
  const png = await page.screenshot({ ...opt, animations: "disabled" });
  const webp = await desk.evaluate(async ([b64, q]) => {
    const i = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob()), c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height });
    c.getContext("2d").drawImage(i, 0, 0);
    return c.toDataURL("image/webp", q).split(",")[1];
  }, [png.toString("base64"), QUALITY]);
  const data = Buffer.from(webp, "base64");
  fs.writeFileSync(path.join(OUT, name + ".webp"), data);
  made.push(name); console.log("made ", name + ".webp", Math.round(data.length / 1024) + " KB");
}
// One group of pictures. A fault in it costs only what comes after it in the group
async function group(names, fn) {
  const mine = names.filter(wants);
  if (!mine.length) return;
  let why = "", pages = [];
  try { await fn((p) => (pages.push(p), p)); } catch (e) { why = String(e.message || e).split("\n")[0]; }
  for (const n of mine) if (!made.includes(n)) { failed.push(n); console.log("FAIL ", n, why || "was never taken"); }
  for (const p of pages) await p.close().catch(() => {});
}

//--------------------------------------------------------------- the wizard
const scr = (p, id) => p.waitForSelector(`.akb[data-screen="${id}"]`);
const main = (p) => p.click(".akb-go:not([disabled])");
async function unknown(keep, opt = {}, size) {
  const p = keep(await newPage(size));
  await p.addInitScript(program);
  await p.addInitScript({ content: `(${world()})(${JSON.stringify(opt)}); (${(o) => {
    // the wizard's own parts are the test's stand-ins, except the recording card: that one is the real one
    W.mods.record = async () => { const m = await import("/recordui.mjs"); return { mountRecorder: (el, x) => { W.rec = x; return m.mountRecorder(el, { ...x, desktop: window.soulDesktop }); } }; };
    Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => null, addEventListener() {}, removeEventListener() {} }, configurable: true });
    if (!o.none) W.add(o.start === "soul" ? W.soul() : W.maker());
  }})(${JSON.stringify(opt)});` });
  await p.route(/\/addkb\/addkb\.mjs$/, (r) => r.fulfill({ contentType: "text/javascript", body: `export async function mountAddKb(el, env) {
    el.setAttribute("data-manual", "");
    const { mountAddKb } = await import("./addkb.mjs?real");
    W.ui = mountAddKb(el, { ...env, mods: W.mods, ms: { poll: 20, back: 600, soul: 600, tick: 40, attach: 150, settle: 40 }, wait: { look: 15, first: 500, restart: 500, leave: 900 }, page: { soul: () => ({ setUp: true }), done() {} } });
  }` }));
  await p.goto(URL0);
  return p;
}
async function known(keep, board, scenario, m, size) {
  const p = keep(await newPage(size));
  p.setDefaultTimeout(40000);
  await p.exposeFunction("__bridge", board.line);
  await p.addInitScript(m.mock, { scenario, ryZipB64: m.ryZip.toString("base64"), ryStockB64: m.ryStock.toString("base64"), pkgSliceB64: "" });
  await p.addInitScript(program);
  await p.goto(URL0);
  await scr(p, "found");
  return p;
}

async function wizard() {
  // 1. A keyboard Soul HE knows: found, way back, install, keys
  await group(["01-plug-in"], async (keep) => { const p = await unknown(keep, { none: true }); await scr(p, "wait"); await snap(p, "01-plug-in", [".top", "main"], { pad: 0, max: 520 }); });
  await group(["02-found", "03-install", "04-key-finder", "16-stock-back"], async (keep) => {
    const m = makers(), board = finderBoard();
    try {
      await board.line("M ry");
      const p = await known(keep, board, "ml2", m, TALL);
      await snap(p, "02-found", WIZ);
      await main(p); await scr(p, "save");
      await p.waitForSelector(".akb-go:has-text('Save my stock firmware'):not([disabled])");
      await main(p); await scr(p, "install"); await p.waitForSelector(".akb-go:not([disabled])");
      await main(p);
      await p.waitForFunction(() => parseFloat(document.getElementById("flashbar")?.style.width) > 35 && document.querySelector("#addkb #flashbox")?.offsetParent).then(() => snap(p, "03-install", WIZ)).catch((e) => { failed.push("03-install"); console.log("FAIL  03-install", e.message.split("\n")[0]); });
      await scr(p, "finder"); await p.waitForSelector("#addkb #finderbox:not(.hidden) #fstart");
      await p.selectOption("#fshape", "65"); await p.fill("#fname", "My MAD68");
      if (wants("04-key-finder")) {
        await p.click("#fstart");
        await p.waitForFunction(() => /Press/.test(document.querySelector("#fask").textContent), null, { timeout: 60000 });
        for (let i = 0; i < 30; i++) {
          const before = await p.textContent("#fnote");
          await board.line(`P ${((i % 14) * 64 + Math.floor(i / 14)) * 16} 100`); await p.waitForTimeout(160); await board.line(`P ${((i % 14) * 64 + Math.floor(i / 14)) * 16} 0`);
          await p.waitForFunction((b) => document.querySelector("#fnote").textContent !== b, before, { timeout: 5000 });
        }
        await snap(p, "04-key-finder", [".akb-steps", "#fnote"], { pad: 20 });
      }
      await p.click('.akb-do .ghost:has-text("Put my stock firmware back")'); await scr(p, "back"); await p.waitForSelector(".akb-go:not([disabled])"); await snap(p, "16-stock-back", WIZ);
    } finally { board.close(); }
  });

  // 2. A keyboard Soul HE has never seen: learn from the maker's updater
  await group(["10-not-seen-before", "11-watch-the-updater", "12-watching", "13-own-firmware-first", "05-press-every-key", "06-ready"], async (keep) => {
    const p = await unknown(keep);
    await scr(p, "pick"); await p.click("[data-pick='0']"); await scr(p, "found"); await snap(p, "10-not-seen-before", WIZ);
    await main(p); await scr(p, "record"); await p.waitForSelector("[data-go=web]"); await snap(p, "11-watch-the-updater", WIZ);
    await p.click("[data-go=web]"); await p.waitForSelector(".akb select");
    await p.evaluate(() => { const s = document.querySelector(".akb select"), o = [...s.options].find((x) => x.value.startsWith("https://")); s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.click(".akb-rec button.primary"); await p.waitForSelector(".soulrec-now");
    await p.evaluate(() => guideProgram.rec({ type: "state", mode: "web", state: "updating", sure: true, ms: 42000, updated: 61440 })); await snap(p, "12-watching", WIZ);
    await p.evaluate(() => W.rec.onTrace({ format: "soulhe-trace", v: 1, devices: [{ id: 0, vid: 0x1234, pid: 0x5678 }], events: [] }, { files: [] }));
    await scr(p, "learned"); await snap(p, "13-own-firmware-first", WIZ);
    await main(p); await scr(p, "proofgood");
    await main(p); await scr(p, "ready"); if (await p.$("#akb-oneway")) await p.check("#akb-oneway");
    await main(p); await scr(p, "keys");
    for (const k of [..."qwertyasdfgzxcv123456", "Escape", "Tab", "CapsLock", " "]) await p.keyboard.press(k);
    await snap(p, "05-press-every-key", WIZ);
    await main(p); await scr(p, "done"); await snap(p, "06-ready", WIZ);
  });
  await group(["07-other-ways"], async (keep) => {
    const p = await unknown(keep, {}, TALL);
    await scr(p, "pick"); await p.click("[data-pick='0']"); await scr(p, "found"); await p.click(".akb-fold > summary"); await snap(p, "07-other-ways", [".akb-way", ".akb-fold"]);
  });
  // 3. Open once, settings only
  await group(["14-open-once"], async (keep) => {
    const m = makers(), board = finderBoard();
    try {
      await board.line("M ry");
      const p = await known(keep, board, "ry", m);
      await p.click(".akb-fold > summary"); await p.click("[data-way='open-at32']"); await scr(p, "save"); await snap(p, "14-open-once", WIZ);
    } finally { board.close(); }
  });
  await group(["15-settings-only"], async (keep) => {
    const p = await unknown(keep, { none: true }); await scr(p, "wait");
    await p.evaluate(() => { const d = W.maker(); Object.assign(d, { vendorId: 0x352d, productId: 0x2382, productName: "DrunkDeer A75" }); W.add(d); });
    await scr(p, "never"); await snap(p, "15-settings-only", WIZ);
  });
}

//--------------------------------------------------------------- the pages
async function pages() {
  const at = async (p, tab, sub) => { await p.click(`.tabs button[data-tab="${tab}"]`); if (sub) await p.click(`.subtabs button[data-tab="${sub}"]`); await p.waitForTimeout(250); };
  const cap = (p, n) => p.evaluateHandle((x) => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab")?.textContent === x), n);
  const open = async (keep, size) => {
    const p = keep(await newPage(size));
    await p.addInitScript(program);
    await p.addInitScript(() => { localStorage.setItem("soulhe-guide", "1"); localStorage.setItem("soulhe-keep-rate", '["pretend"]'); });   // (no 8000 Hz bar in the way)
    await p.goto(URL0); await p.waitForSelector("#pretend", { state: "attached" });
    await p.evaluate(() => document.getElementById("pretend").click());
    await p.waitForFunction(() => document.body.classList.contains("connected")); await p.waitForTimeout(500);
    // a guide is about a real keyboard: the "pretend" notes would only confuse
    await p.addStyleTag({ content: "#pretendbar,#tinext{display:none!important}" });
    await p.evaluate(() => { document.getElementById("devname").textContent = "Soul 68 HE"; document.getElementById("devpill").className = "devpill on"; });
    return p;
  };
  // each page on its own, so one that changed costs one picture
  const one = (names, fn, size) => group(names, async (keep) => fn(await open(keep, size)));
  const slide = (p, id, v) => p.$eval(id, (e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  await one(["30-actuation", "31-save"], async (p) => {
    await at(p, "keys");
    await p.waitForFunction(() => /fast press, fired/.test(document.getElementById("tisay").textContent) && document.getElementById("tryit").classList.contains("down"));   // Try it with a key down
    await snap(p, "30-actuation");
    await p.click('[data-sel="wasd"]'); await slide(p, "#rtd", 10); await snap(p, "31-save");
  });
  await one(["32-keys"], async (p) => { await at(p, "keymap"); await (await cap(p, "Caps")).asElement()?.click(); await snap(p, "32-keys"); });
  await one(["33-socd"], async (p) => { await at(p, "socd"); await (await cap(p, "A")).asElement().click(); await (await cap(p, "D")).asElement().click(); await snap(p, "33-socd"); });
  await one(["34-quick-stop"], async (p) => { await at(p, "socd", "extras"); await snap(p, "34-quick-stop", "#gamecards"); }, TALL);
  await one(["35-switch-by-game"], async (p) => { await at(p, "socd", "bygame"); await p.evaluate(() => document.querySelectorAll("#watchbox details").forEach((d) => { d.open = true; })); await snap(p, "35-switch-by-game", "#watchbox"); }, TALL);
  await one(["43-controller"], async (p) => {
    await at(p, "socd", "pad"); await p.click(".switch:has(#padon)"); await p.waitForTimeout(2500); await p.click('[data-pad="drive"]'); await p.waitForTimeout(600); await snap(p, "43-controller");
  });
  await one(["36-key-print", "37-your-print", "44-what-changes"], async (p) => {
    await at(p, "print"); await snap(p, "36-key-print", ["#pagebar", '[data-panel="print"] .stepline', "#recbar", '[data-panel="print"] .auto:not(.hidden)']);
    await p.click("#kpstart"); await p.waitForTimeout(1500); await p.click("#kpstop"); await p.waitForTimeout(700);
    if (await p.isEnabled("#kpread")) await p.click("#kpread").catch(() => {});
    await p.waitForSelector("#dnabox:not(.hidden)"); await snap(p, "37-your-print", "#dnabox");
    await p.click("#autoplan > summary"); await p.waitForSelector("#autoplanlist li"); await snap(p, "44-what-changes", "#autoplan");
  });
  await one(["45-blind-test"], async (p) => {   // two profiles that differ, or it has nothing to compare
    await p.click("#profseg button:nth-of-type(2)"); await p.waitForTimeout(500);
    await at(p, "keys"); await slide(p, "#rtd", 10); await p.click("#savekeys"); await p.waitForTimeout(700);
    await at(p, "print", "practice"); await snap(p, "45-blind-test", "#blindbox");
  });
  await one(["38-lowest-point"], async (p) => { await at(p, "print", "lowest"); if (!(await p.isChecked("#lpon"))) await p.click("#lpon", { force: true }); await p.waitForTimeout(600); await snap(p, "38-lowest-point", ["#lpbox", "#livebox", "#guardbox"]); });
  await one(["39-lights"], async (p) => { await at(p, "light"); await snap(p, "39-lights"); });
  await one(["40-watch-keys"], async (p) => { await at(p, "live"); await p.waitForTimeout(3500); await snap(p, "40-watch-keys"); });
  await one(["41-check-keys"], async (p) => { await at(p, "live", "check"); await snap(p, "41-check-keys", '[data-panel="check"]'); });
  await one(["42-settings"], async (p) => { await p.evaluate(() => localStorage.removeItem("soulhe-keep-rate")); await at(p, "board"); await snap(p, "42-settings"); });
}

// What the texts ask for against what is there
function tidy() {
  const texts = ["Soul-HE-guide.md", "Discord-posts.md"].map((f) => path.join(GUIDE, f)).filter(fs.existsSync).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const used = new Set([...texts.matchAll(/images\/([\w.-]+\.(?:webp|png|jpe?g))/g)].map((m) => m[1])), have = fs.readdirSync(OUT);
  let bad = 0;
  for (const f of used) if (!have.includes(f)) { bad++; console.log("FAIL  the texts ask for a picture that is not made:", f); }
  if (!only.length && !failed.length && !bad && OUT === path.join(GUIDE, "images"))
    for (const f of have) if (/\.(webp|png|jpe?g)$/.test(f) && !used.has(f)) { fs.rmSync(path.join(OUT, f)); console.log("gone ", f, "(not used any more)"); }
  const kb = Math.round(fs.readdirSync(OUT).reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0) / 1024);
  console.log(`${made.length} made, ${failed.length} failed, pictures folder ${kb} KB`);
  return bad;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise((r, j) => server.once("error", j).listen(PORT, "127.0.0.1", r));
  browser = await chromium.launch();
  desk = await browser.newPage();
  let bad = 0;
  try { await wizard(); await pages(); bad = tidy(); } finally { await browser.close(); server.close(); }
  process.exit(failed.length || bad ? 1 : 0);
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
