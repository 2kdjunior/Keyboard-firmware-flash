// "Add your keyboard" without a mouse, at 1000x700 and in the 911x512 of a
// 1366x768 screen at 150 %: every screen of the wizard is reached with Tab,
// Enter, Space and Esc only. On each: every control has a name, Tab goes to all
// of them and shows where it is, nothing is cut off sideways, text stands out.
//  A. the wizard's own screens, with the pretend keyboard of addkb_ui.cjs
//  B. the key finder and "press every key" in the real page, with the pretend
//     Soul AT32 keyboard of finder_shapes_ui.cjs
// (what "wrong" means comes from a11y_ui.cjs)
// usage: [PORT=8804] [ONLY=A|B] [SHOTS=dir] node addkb_keys_ui.cjs     (serves app/ itself)
const { chromium } = require("playwright");
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const APP = path.resolve(__dirname, ".."), PORT = +(process.env.PORT || 8804), SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8"), cut = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
const wiz = read("addkb_ui.cjs"), a11y = read("a11y_ui.cjs"), shapes = read("finder_shapes_ui.cjs");
const world = new Function(`${cut(wiz, "const world =", "(async () => {")}; return world;`)();
const { look, focused } = new Function(`${cut(a11y, "function look()", "(async () => {")}; return { look, focused };`)();
const mock = new Function(`${cut(shapes, "const mock =", "(async () => {")}; return mock;`)();

const INDEX = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const head = [...INDEX.matchAll(/<style>[\s\S]*?<\/style>|<link rel="stylesheet"[^>]*>/g)].map((m) => m[0]).join("\n");
const SMALL = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Add your keyboard</title>${head}<body><div class="app"><main style="padding:20px"><section id="addkb" data-manual></section></main></div></body></html>`;
const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/small.html") { r.setHeader("content-type", "text/html"); return r.end(SMALL); }
  const f = path.join(APP, p === "/" ? "index.html" : p);
  if (!f.startsWith(APP + path.sep) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r);
});

(async () => {
  let bad = 0;
  const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) bad++; };
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const b = await chromium.launch(), seen = new Set();

  // What is wrong with the screen on show, and the way round it with Tab
  async function walk(p, name, { tab = true } = {}) {
    await p.waitForTimeout(220);   // (colours fade in)
    const wrong = [], r = await p.evaluate(look);
    for (const n in r) for (const x of r[n]) wrong.push(`${n}: ${x}`);
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/w-${name.replace(/[^\w]+/g, "-")}.png` });
    if (tab) {
      await p.evaluate(() => { window.stops = new Set(); document.activeElement?.blur(); });
      let first = null, round = false; const at = new Set();
      for (let n = 0; n < 60 && !round; n++) {
        await p.keyboard.press("Tab"); const f = await p.evaluate(focused); if (!f) continue;
        first ??= f.n; if (at.has(f.n)) { round = f.n === first; continue; }
        at.add(f.n); if (!f.shows) wrong.push(`focus not shown: ${f.who}`); if (!f.top) wrong.push(`covered: ${f.who}`);
      }
      const missed = await p.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, a[href], summary")].filter((e) => e.checkVisibility() && !e.disabled && e.tabIndex >= 0 && !e.closest(".sr") && !window.stops.has(e.id || [e.tagName, ...[...e.attributes].filter((a) => a.name.startsWith("data-")).map((a) => a.name + a.value), e.textContent.slice(0, 40)].join())).map((e) => (e.id || e.textContent.trim()).slice(0, 30)));
      if (missed.length) wrong.push("Tab never gets to " + missed.join(", "));
      const any = await p.evaluate(() => [...document.querySelectorAll("button, input, select, summary")].some((e) => e.checkVisibility() && !e.disabled));
      if (any && !round) wrong.push("Tab does not come round");
    }
    ok(!wrong.length, name + (wrong.length ? "\n       " + [...new Set(wrong)].slice(0, 12).join("\n       ") : ""));
  }
  // Tab to the button that says so, and press it
  async function hit(p, re, key = "Enter") {
    for (let n = 0; n < 80; n++) {
      if (await p.evaluate((x) => { const e = document.activeElement, t = (e?.labels?.[0]?.textContent || e?.textContent || "").trim(); return !!e && e !== document.body && e.matches("button, summary, input, select") && !e.disabled && new RegExp(x).test(t); }, re)) return p.keyboard.press(key);
      await p.keyboard.press("Tab");
    }
    throw new Error(`no way to "${re}" with the Tab key: ${await p.evaluate(() => document.querySelector(".akb")?.dataset.screen)}`);
  }

  try {
    for (const [width, height] of [[1000, 700], [911, 512]]) {
      const size = `${width}x${height}`, errs = [];
      const page = async () => { const p = await b.newPage({ viewport: { width, height } }); p.setDefaultTimeout(8000); p.on("pageerror", (e) => errs.push(String(e))); return p; };
      const scr = async (p, id, opt) => {
        await p.waitForSelector(`.akb[data-screen="${id}"]`);
        const first = !seen.has(size + id); seen.add(size + id);
        // a new screen says so: its title has the focus, for a screen reader and the next Tab
        const h = await p.evaluate(() => { const e = document.activeElement; return e?.tagName === "H2" || !document.querySelector(".akb h2") ? "" : e?.id || e?.tagName; });
        if (first) { if (opt !== false && h && !["wait", "pick"].includes(id)) ok(false, `${size} ${id}: the focus is on ${h}, not on the new screen's title`); await walk(p, `${size} ${id}`, opt || {}); }
      };

      if (process.env.ONLY !== "B") {
        const p = await page();
        const open = async (opt = {}) => {
          await p.goto(`http://127.0.0.1:${PORT}/small.html`); if (!opt.stay) await p.evaluate(() => localStorage.clear());
          await p.evaluate(world, opt); await p.evaluate(async (o) => { if (!o.none) W.add(o.start === "soul" ? W.soul() : W.maker()); await W.start(); }, opt);
        };
        const learned = async (opt) => { await open(opt); await scr(p, "pick"); await hit(p, "Mystery"); await scr(p, "found"); await hit(p, "^Start$"); await scr(p, "record"); await hit(p, "^Start watching"); };
        const ready = async (opt) => { await learned(opt); await scr(p, "learned"); await hit(p, "^Put my firmware back"); await scr(p, "proofgood"); await hit(p, "^It types"); await scr(p, "ready"); await hit(p, "^I know", "Space"); };
        await open({ none: true }); await scr(p, "wait");
        await ready({}); await hit(p, "^Install Soul"); await scr(p, "keys", { tab: false });
        // Every key is being checked: Tab, Enter and Space count once, then do their own job
        for (const k of ["Enter", "Space", "Tab", "KeyA"]) await p.keyboard.press(k);
        ok(await p.evaluate(() => document.querySelectorAll(".akb-hit").length) >= 4 && await p.evaluate(() => document.querySelector(".akb").dataset.screen) === "keys", `${size} keys: Enter, Space and Tab are counted like any key`);
        await hit(p, "^All my keys work"); await scr(p, "done");
        await hit(p, "^Put my stock firmware back"); await scr(p, "back"); await hit(p, "^Put my stock firmware back"); await scr(p, "backdone");
        // a window from here: Esc closes it and gives the focus back
        await hit(p, "^Done"); await scr(p, "found"); await hit(p, "^Other ways"); await walk(p, `${size} found, other ways open`);
        await learned({ refuse: "The update is encrypted, so nobody else's firmware can go on." }); await scr(p, "refused");
        await hit(p, "^Tell us how it went"); await p.waitForSelector("dialog[open]"); await p.keyboard.press("Escape");
        ok(await p.evaluate(() => !document.querySelector("dialog[open]") && /Tell us/.test(document.activeElement?.textContent)), `${size} refused: Esc closes Tell us how it went, the focus is back`);
        await learned({ dead: true }); await scr(p, "learned"); await hit(p, "^Put my"); await scr(p, "prooffail");
        await ready({}); await p.evaluate(() => { W.opt.cut = true; }); await hit(p, "^Install Soul"); await scr(p, "cut");
        await ready({ nosoul: true }); await hit(p, "^Install Soul"); await scr(p, "nosoul");
        await learned({ nofit: true }); await scr(p, "learned"); await hit(p, "^Put my"); await scr(p, "proofgood"); await hit(p, "^It types"); await scr(p, "cantfit");
        await learned({}); await scr(p, "learned"); await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/addkb-stock/.test(k)) localStorage.removeItem(k); });
        await open({ stay: true }); await scr(p, "found"); await hit(p, "^(Carry on|Start)"); await scr(p, "needstock"); await hit(p, "^Where do I get"); await walk(p, `${size} needstock, where from open`);
        await open({ none: true }); await p.evaluate(() => { const d = W.maker(); Object.assign(d, { vendorId: 0x352d, productId: 0x2382, productName: "A75" }); W.add(d); }); await scr(p, "never");
        await p.close();
      }

      if (process.env.ONLY !== "A") {
        const T = path.resolve(APP, "../fw/keyboards/soul-at32/tests"), fw = path.resolve(APP, "../fw"), bin = `/tmp/sa_bridge_keys_${process.pid}`;
        if (!fs.existsSync(bin)) execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${fw}/include`, `-I${T}`, ...["soul_at32", "soul_rescue", "soul_wiring", "soul_finder"].map((f) => `${fw}/src/${f}.c`), `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);
        const br = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] }), q = []; let buf = "", chain = Promise.resolve();
        br.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { q.shift()?.(buf.slice(0, i)); buf = buf.slice(i + 1); } });
        const line = (s) => (chain = chain.then(() => new Promise((r) => { q.push(r); br.stdin.write(s + "\n"); })));
        await line("M ry");
        const p = await page(); p.setDefaultTimeout(40000); await p.exposeFunction("__bridge", line); await p.addInitScript(mock); await p.goto(`http://127.0.0.1:${PORT}/`);
        await p.waitForSelector("#addkb #finderbox:not(.hidden) #fstart:not([disabled])"); await scr(p, "finder");
        await p.focus("#fshape"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Tab"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown");
        ok(await p.inputValue("#fshape") === "65" && await p.inputValue("#fenter") === "jis", `${size} finder: the shape and the Enter are picked with the arrow keys`);
        await hit(p, "^Start$"); await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent));
        ok(await p.evaluate(() => document.activeElement?.id === "fask"), `${size} finder: the question has the focus, so it is read out`);
        await walk(p, `${size} finder, asking`);
        const site = (i) => (i % 14) * 1024 + Math.floor(i / 14) * 16, n = await p.$$eval("#fpic > div", (l) => l.length);
        const key = async (i) => { await p.evaluate(() => { document.querySelector("#fnote").textContent = "..."; });
          for (let hold = 130; hold < 3000; hold *= 2) { await line(`P ${site(i)} 100`); await p.waitForTimeout(hold); await line(`P ${site(i)} 0`); if (await p.waitForFunction(() => document.querySelector("#fnote").textContent !== "...", null, { timeout: 1500 + hold * 4 }).then(() => true, () => false)) return; } };
        await key(0); await key(1);
        await hit(p, "^Stop$"); await p.waitForSelector("#fresume:not(.hidden)"); await p.waitForTimeout(100);
        ok(await p.evaluate(() => document.activeElement?.id === "fresume"), `${size} finder: Stop leaves the focus on Carry on`);
        await walk(p, `${size} finder, stopped`);
        await hit(p, "^Carry on"); await p.waitForFunction(() => /^Press 2/.test(document.querySelector("#fask").textContent));
        for (let i = 2; i < n - 1; i++) await key(i);
        await hit(p, "^Skip this key"); await p.waitForFunction(() => /^All keys done/.test(document.querySelector("#fask").textContent));
        ok(await p.evaluate(() => document.activeElement?.id === "ffinish"), `${size} finder: after the last key the focus is on Finish and save`);
        await walk(p, `${size} finder, all done`);
        await hit(p, "^Finish and save"); await scr(p, "keys", { tab: false });
        const pic = await p.evaluate(() => ({ n: document.querySelectorAll(".akb-kb i").length, jis: ["変換", "¥"].every((t) => [...document.querySelectorAll(".akb-kb b")].some((e) => e.textContent === t)), say: document.querySelector(".akb").innerText }));
        ok(pic.n === n - 1 && pic.jis && !/stay dark/.test(pic.say), `${size} press every key: it is this keyboard's own picture, ${pic.n} keys`);
        ok(await p.evaluate(() => document.querySelector(".akb-kb").getBoundingClientRect().top >= 56 && document.querySelector(".akb-count").getBoundingClientRect().bottom <= innerHeight), `${size} press every key: the whole picture and the count are in view`);
        await p.keyboard.press("Tab"); await p.keyboard.press("Enter"); await p.evaluate(() => { for (const code of ["IntlYen", "IntlRo", "Convert", "Backslash"]) dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true })); });
        ok(await p.evaluate(() => document.querySelectorAll(".akb-hit").length) === 6 && /6 keys seen, of 71/.test(await p.textContent(".akb-count")), `${size} press every key: the Japanese keys turn green too: ${await p.textContent(".akb-count")}`);
        await hit(p, "^All my keys work"); await scr(p, "done");
        await p.close(); br.stdin.end();
      }
      ok(!errs.length, `${size}: no page errors ${errs}`);
    }
  } catch (e) { bad++; console.log("FAIL", e.stack || e); for (const p of b.contexts().flatMap((c) => c.pages())) { console.log("AT:", await p.evaluate(() => `${document.querySelector(".akb")?.dataset.screen} | ${document.querySelector(".akb")?.innerText} | ${document.querySelector("#fask")?.textContent}`).catch(() => "")); await p.screenshot({ path: "/tmp/addkb-keys-fail.png" }).catch(() => {}); } }
  await b.close(); server.close(); try { fs.unlinkSync(`/tmp/sa_bridge_keys_${process.pid}`); } catch { /* not made */ }
  console.log(bad ? `${bad} FAILED` : "all ok"); process.exit(bad ? 1 : 0);
})();
