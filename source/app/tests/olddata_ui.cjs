// What an older Soul HE left on the PC, opened by this one, and the way back:
// what this one leaves, opened by 3.1.1. The old programs are the released
// ones, out of this repository's tags, run in a browser with their own pretend
// keyboard: they make the data (backup, profile file, share code, Switch by
// game rules, the list of keyboards, "On every profile", copies kept by
// itself), nothing of it is written by hand here. The keyboard is at its
// defaults when the other program meets it, so all that comes back came out
// of the data.
//   node app/tests/olddata_ui.cjs     ONLY=v2.28.0,back  those
const fs = require("node:fs"), path = require("node:path"), http = require("node:http"), os = require("node:os");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
const APP = path.join(__dirname, ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "olddata-"));
const SERIAL = "3A002100124B5735312E3031", ID = `soul68-${SERIAL}`;
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const TYPES = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".css": "text/css" };
const serve = (dir) => new Promise((done) => {
  const s = http.createServer((q, r) => {
    let f = path.join(dir, path.normalize(decodeURIComponent(q.url.split("?")[0])));
    if (f.endsWith(path.sep)) f += "index.html";
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(e ? "" : d); });
  }).listen(0, "127.0.0.1", () => done(s));
});
const checkout = (tag) => { const d = path.join(tmp, tag); fs.mkdirSync(d); execFileSync("tar", ["-x", "-C", d], { input: execFileSync("git", ["-C", path.join(APP, "../.."), "archive", `${tag}:source/app`], { maxBuffer: 1 << 30 }) }); return d; };

// The page's one keyboard (whichever program's own fake.mjs), and a program
// around the page so that Switch by game is there. set: give it settings
const mock = ({ serial, set, store }) => {
  if (store && !sessionStorage.getItem("filled")) { sessionStorage.setItem("filled", "1"); for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); }
  const hid = [];
  const ready = (async () => {
    const { fakeKeyboard } = await import("/fake.mjs"), { Keyboard, CMD } = await import("/protocol.mjs"), { BOARD } = await import("/board.js");
    const tx = fakeKeyboard({ serial }), kb = new Keyboard(async (q) => tx(q)), ls = [], all = [...Array(BOARD.numProfiles).keys()], keys = [...Array(68).keys()];
    const soul = async (p) => { const l = []; for (let o = 0; o < 68; o += 10) l.push(...(await kb.cmd(CMD.SOUL_GET_KEYS, p, o)).slice(1, 61)); return keys.map((k) => l.slice(k * 6, k * 6 + 6)); };
    if (set) for (const p of all) {
      await kb.setActuations(p, 0, keys.map((k) => ({ point: 40 + ((k * 7 + p * 11) % 90), rtDown: 5 + (k % 9), rtUp: 6 + (p + k) % 8, continuous: k % 2 > 0 })));
      const own = (await soul(p)).map((s, k) => [s[0], k % 11, (k + p) % 13, ...s.slice(3)]);
      for (let o = 0; o < 68; o += 10) await kb.cmd(CMD.SOUL_SET_KEYS, p, o, Math.min(10, 68 - o), own.slice(o, o + 10).flat());
      const map = await kb.keymap(p, 0);
      await kb.setKey(p, 0, 20, map[21 + p]); await kb.setKey(p, 0, 21 + p, map[20]);
      await kb.socdSet(p, 31, 33, 1 + (p % 3)); await kb.setQuickStop(p, p, 50 + p);
      await kb.setLowest(p, p < 2); await kb.setNeighbourGuard(p, p > 0);
    }
    // what a backup is there for, as the keyboard has it, profile by profile
    window.__has = async () => {
      const out = [], low = (await kb.lowest()).bits, guard = await kb.neighbourGuard();
      for (const p of all) { const q = await kb.quickStop(p); out.push({ act: await kb.actuations(p), soul: await soul(p), keymap: [await kb.keymap(p, 0), await kb.keymap(p, 1)], socd: (await kb.socdList(p)).map(({ a, b, mode }) => [a, b, mode]), stop: [q.mask, q.ms], lowest: low >> p & 1, guard: guard >> p & 1 }); }
      return JSON.parse(JSON.stringify(out));
    };
    hid.push({ vendorId: 0x1209, productId: 1, productName: "Soul 68 HE", opened: false, collections: [{ usagePage: 0xffab, usage: 1 }],
      async open() { this.opened = true; }, async close() { this.opened = false; },
      addEventListener: (t, f) => { if (t === "inputreport") ls.push(f); }, removeEventListener: (t, f) => { if (ls.includes(f)) ls.splice(ls.indexOf(f), 1); },
      async sendReport(id, d) { const r = Uint8Array.from(await tx(new Uint8Array(d))); setTimeout(() => ls.slice().forEach((f) => f({ reportId: 0, data: new DataView(r.buffer) }))); } });
  })();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [], addEventListener() {} } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.confirm = () => true;
  window.soulDesktop = { readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()), saveFirmware: async () => "C:\\x", saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x",
    onCatcher() {}, openCatcher: async () => {}, watchGames: async (on) => { window.__watch = on; return { ok: true, current: null }; }, onForeground: (f) => { window.__fg = f; } };
};

const TAGS = ["v2.15.12", "v2.20.0", "v2.25.1", "v2.28.0", "v3.0.0", "v3.1.1"];
try { for (const t of TAGS) execFileSync("git", ["-C", APP, "cat-file", "-e", `${t}^{commit}`], { stdio: "ignore" }); }
catch { console.log("skipped: the released versions are not in this git copy"); process.exit(0); }

(async () => {
  const b = await chromium.launch(), only = process.env.ONLY?.split(",");
  const open = async (url, arg) => {
    const cx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }), p = await cx.newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.addInitScript(mock, { serial: SERIAL, ...arg });
    await p.goto(`${url}/?boxes`);
    await p.waitForFunction(() => document.body.classList.contains("connected") && document.getElementById("shsave"), null, { timeout: 20000 })
      .catch(async () => { throw new Error(`it does not connect: ${errs.join(" | ")} ${await p.evaluate(() => document.body.className + " " + document.querySelector("#status").textContent)}`); });
    await p.waitForTimeout(800);
    return { p, cx, errs, has: () => p.evaluate(() => window.__has()) };
  };
  const click = (p, s) => p.evaluate((q) => document.querySelector(q).click(), s);
  const words = async (p, s) => (await p.textContent(s)).replace(/\s+/g, " ").trim();
  // Everything one program can leave on the PC for this keyboard
  async function make(url, name) {
    const t = await open(url, { set: true }), { p } = t, out = {};
    const save = async (s) => { const [d] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }), click(p, s)]), f = path.join(tmp, `${name}-${s.slice(1)}.json`); await d.saveAs(f); return f; };
    out.profile = await save("#shsave");
    if (await p.$("#shall")) out.whole = await save("#shall");
    await click(p, "#shmake");
    await p.waitForFunction(() => document.getElementById("shcode").value.length > 20);
    out.code = await p.inputValue("#shcode");
    await p.evaluate(() => { const s = document.querySelector('[data-wgp="1"]'); s.value = "2"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(p, "#wgon");
    if (await p.$("#kmevery input")) await click(p, "#kmevery input");
    out.has = await t.has();
    await p.waitForTimeout(3500);   // a copy kept by itself
    out.store = await p.evaluate(() => ({ ...localStorage }));
    out.errs = t.errs;
    await t.cx.close();
    return out;
  }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const differs = (a, b) => a.flatMap((x, p) => Object.keys(x).filter((k) => !eq(x[k], b[p][k])).map((k) => `${k} of profile ${p + 1}${x[k].flat ? ": " + x[k].flat().flatMap((v, i) => (eq(v, b[p][k].flat()[i]) ? [] : [`${i} ${JSON.stringify(v)} ${JSON.stringify(b[p][k].flat()[i])}`])).slice(0, 3).join("; ") : ""}`)).join(", ");
  // One program's data, in the other
  async function take(url, d, name) {
    const kinds = Object.keys(d.store), kept = kinds.filter((k) => k.startsWith("soulhe-kept-"));
    ok(kinds.includes(`soulhe-kb-${ID}-watch`) && kinds.includes("soulhe-keyboards-v1") && !d.errs.length, `${name}: the data is made (${kinds.length} things kept, ${kept.length} of them copies)`, `${kinds} ${d.errs}`);
    const t = await open(url, { store: d.store }), { p } = t;
    ok(await p.isHidden("#kbswap"), `${name}: it is the same keyboard as before`);
    const cfg = JSON.parse(d.store[`soulhe-kb-${ID}-watch`]);
    const sel = await p.$$eval("[data-wgp]", (l) => l.map((e) => +e.value));
    ok((await p.isChecked("#wgon")) && eq(sel, cfg.rules.map((r) => r.profile)) && sel[1] === 2, `${name}: Switch by game is on, with its ${sel.length} games`, sel.join());
    await p.evaluate((g) => window.__fg(g), cfg.rules[1].exe);
    await p.waitForFunction(() => document.querySelector("#profile").value === "2", null, { timeout: 8000 }).then(() => ok(true, `${name}: and it switches`), () => ok(false, `${name}: and it switches`));
    await p.evaluate(() => { const e = document.querySelector("#profile"); e.value = "0"; e.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.waitForTimeout(2000);
    if (kept.length && await p.$("#shkept")) {
      await p.waitForSelector("#backbar:not(.hidden)", { timeout: 9000 }).catch(() => {});
      ok(await p.isVisible("#backbar"), `${name}: the settings it kept by itself are offered back`, await words(p, "#shkept"));
      ok((await p.$$("#shkept [data-kept]")).length === kept.length, `${name}: and are in the list`);
    }
    // Fn+T was Tournament mode (0xF8) up to 2.25: that key is gone, and nothing takes its place
    for (const x of d.has) x.keymap = x.keymap.map((l) => l.map((c) => (c === 0xf8 ? 1 : c)));
    const was = await t.has();
    const load = async (what, go, want) => {
      await p.evaluate(() => { document.getElementById("shpreview").innerHTML = ""; });
      await go();
      await p.waitForFunction(() => document.getElementById("shpreview").textContent.trim().length > 10, null, { timeout: 15000 });
      const said = await words(p, "#shpreview");
      if (!(await p.$("#shgo"))) return ok(false, `${name}: ${what} goes on`, said);
      await click(p, "#shgo");
      await p.waitForFunction(() => !document.getElementById("shgo"), null, { timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(400);
      const now = await t.has(), miss = want(now);
      ok(!miss, `${name}: ${what} goes on, all of it`, `${miss} | ${said.slice(0, 200)} | ${await words(p, "#status")}`);
    };
    const one = (now) => differs(d.has.slice(0, 1), now);
    await load("a share code", async () => { await p.evaluate((c) => { document.getElementById("shpaste").value = c; }, d.code); await click(p, "#shcheck"); }, one);
    await click(p, "#shundo");
    await p.waitForFunction(() => /^Undone/.test(document.getElementById("status").textContent), null, { timeout: 30000 }).catch(() => {});
    ok(!differs(was, await t.has()), `${name}: and comes off again`, `${differs(was, await t.has())} | ${await words(p, "#status")}`);
    await load("a profile file", () => p.setInputFiles("#shfile", d.profile), one);
    if (d.whole) await load("a backup of the whole keyboard", () => p.setInputFiles("#shfile", d.whole), (now) => differs(d.has, now));
    // nothing of it is gone afterwards
    const after = await p.evaluate(() => ({ ...localStorage })), fresh = (k) => k === "soulhe-keyboards-v1" || k === "soulhe-seen-usb";
    const gone = kinds.filter((k) => !(k in after) || (!fresh(k) && !k.endsWith("-watch") && after[k] !== d.store[k]));
    ok(!gone.length && JSON.parse(after["soulhe-keyboards-v1"]).boards[ID].first === JSON.parse(d.store["soulhe-keyboards-v1"]).boards[ID].first, `${name}: nothing it kept is lost or changed`, gone.join(" "));
    ok(!t.errs.length, `${name}: no page errors`, t.errs.join(" | "));
    await t.cx.close();
  }

  const now = await serve(APP), at = (s) => `http://127.0.0.1:${s.address().port}`;
  for (const tag of TAGS) {
    if (only && !only.includes(tag) && !(tag === "v3.1.1" && only.includes("back"))) continue;
    const old = await serve(checkout(tag));
    try {
      if (!only || only.includes(tag)) await take(at(now), await make(at(old), tag), `${tag} -> now`);
      if (tag === "v3.1.1" && (!only || only.includes("back"))) await take(at(old), await make(at(now), "now"), `now -> ${tag}`);
    } catch (e) { ok(false, `${tag}: ${e.message.split("\n").slice(0, 3).join(" ")}`); }
    old.close(); old.closeAllConnections();
  }
  await b.close(); now.close(); now.closeAllConnections();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
