// Sonix SN34F280 box (app/sonixui.mjs) end to end in the page, with the
// pretend keyboard (app/fake_sonix.mjs) as WebHID devices:
//  A. No stock file kept: only "Choose the stock file" is offered.
//  B. A stock file for another keyboard is refused; the right one (as the
//     maker's .exe-less .bin) is kept; Soul features are offered (the test
//     adds a recipe for the made-up stand-in image).
//  C. Install Soul features: the pretend chip ends with stock + overlay, the
//     loader untouched, only known frames sent; then stock goes back.
//  D. A stock version without a recipe: no Soul features, the way back stays.
//  E. MINI 60 HE MAX (0C45:80A1): a stock file with a packed descriptor that
//     Soul knows by its recipe is kept without asking; the install uses the
//     MAX build (hook 0x153FC -> cave 0x19000).
//  F. A stock file kept for a MINI 60 HE PRO is not offered on a MAX, and the
//     MAX's own file does not push it out.
//  G. A keyboard left in the chip's loader (0C45:7210): each kept file has its
//     own button, and it goes back through that loader. Two loaders: nothing.
// usage: PORT=8726 node app/tests/sonix_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;
const OVERLAY = "firmware/sonix/soul-sonix-overlay.json";

const mock = (arg) => {
  const A = arg || {};
  const pid = A.pid || 0x80a2, pname = A.name || "MINI 60 HE PRO";
  const L = { connect: [], disconnect: [] };
  const hid = [];
  for (const [k, v] of Object.entries(A.kept || {})) localStorage.setItem(k, JSON.stringify(v));
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid,
    requestDevice: async () => hid,
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => { window.__asked = (window.__asked || 0) + 1; return !A.noConfirm; };
  window.__saved = [];
  window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT " + rel); return new Uint8Array(await r.arrayBuffer()); },
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveSettings: async () => "", saveInfo: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_sonix.mjs");
    const stock = A.max ? F.makeStandin({ pid, descriptor: false, recipe: A.max }) : F.makeStandin();
    const kb = new F.FakeSonix({ stock });
    if (A.max) kb.pid = pid;
    if (A.loaders) {   // only keyboards whose update was cut off
      window.__kbs = Array.from({ length: A.loaders }, () => { const k = new F.FakeSonix({ stock: new Uint8Array(0x7e000) }); k.replug(); return k; });
      for (const k of window.__kbs) hid.push(Object.assign(k.asHid(), { opened: false, async open() { this.opened = true; } }));
      return;
    }
    const kbd = { vendorId: 0x0c45, productId: pid, productName: pname, opened: true, collections: [{ usagePage: 1, usage: 6, featureReports: [] }], async open() {} };
    const cfg = { vendorId: 0x0c45, productId: pid, productName: pname, opened: true, collections: [{ usagePage: 0xff68, usage: 0x61, featureReports: [] }], async open() {} };
    const isp = Object.assign(kb.asHid(), { productName: pname, opened: false, async open() { this.opened = true; } });
    hid.push(kbd, cfg, isp);
    L.connect.forEach((f) => f({ device: kbd }));
    Object.assign(window, { __F: F, __kb: kb, __stock: stock });
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const F = await import("../fake_sonix.mjs");
  const S = await import("../sonix.mjs");
  const stock = Buffer.from(F.makeStandin());
  const other = Buffer.from(F.makeStandin({ pid: 0x80b5 }));
  const unknownVersion = Buffer.from(F.makeStandin({ seed: 99 }));
  const ovJson = JSON.parse(fs.readFileSync(path.join(__dirname, "..", OVERLAY), "utf8"));
  const withRecipe = JSON.parse(JSON.stringify(ovJson));
  withRecipe.recipes.push({ ...ovJson.recipes[0], id: "test-standin", name: "the made-up test image", sha256: crypto.createHash("sha256").update(stock).digest("hex") });

  const b = await chromium.launch();
  const maxR = ovJson.recipes.find((r) => r.id === "aula-mini60hemax-v1.52");
  const maxStock = Buffer.from(F.makeStandin({ pid: 0x80a1, descriptor: false, recipe: maxR }));
  withRecipe.recipes.push({ ...maxR, id: "test-standin-max", name: "the made-up MAX test image", sha256: crypto.createHash("sha256").update(maxStock).digest("hex") });
  const page = async (arg) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.route("**/" + OVERLAY, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(withRecipe) }));
    await p.addInitScript(mock, arg || null);
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    await p.evaluate(() => import("/sonixui.mjs").then((m) => m.renderSonix()));
    await p.waitForSelector("#sonixcard");
    return p;
  };
  const choose = async (p, buf, name) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#sxkeep")]);
    await fc.setFiles({ name, mimeType: "application/octet-stream", buffer: buf });
  };

  const p = await page();
  // A
  const t0 = await p.textContent("#sonixcard");
  ok(/MINI 60 HE PRO/.test(t0) && /can't be read back/.test(t0), "A: the box names the keyboard and says why the stock file comes first");
  ok(!(await p.$("#sxinstall")) && !(await p.$("#sxstock")), "A: no install and no way-back button before a stock file is kept");
  // B
  await choose(p, other, "boom68.bin");
  await p.waitForFunction(() => /not this keyboard/.test(document.querySelector("#sonixmsg")?.textContent || ""));
  ok(!(await p.$("#sxinstall")), "B: a BOOM68 stock file is refused on a MINI 60 HE PRO");
  await choose(p, stock, "mini60.bin");
  await p.waitForSelector("#sxinstall");
  ok(/kept/.test(await p.textContent("#sonixmsg")) && (await p.evaluate(() => window.__saved.length)) === 1, "B: the right stock file is checked, kept and saved to the stock-backup folder");
  ok(/made-up test image/.test(await p.textContent("#sonixcard")), "B: Soul features are offered for a stock version with a recipe");
  // C
  await p.selectOption("#sxmk", "f");
  await p.click("#sxinstall");
  await p.waitForFunction(() => /Soul features are on|bad/.test(document.querySelector("#sonixmsg")?.textContent + document.querySelector("#sonixmsg")?.className), null, { timeout: 60000 });
  const after = await p.evaluate(async () => {
    const kb = window.__kb, S = await import("/sonix.mjs");
    const run = kb.running;
    let diff = 0; for (let i = 0; i < run.length; i++) if (run[i] !== window.__stock[i]) diff++;
    return { msg: document.querySelector("#sonixmsg").textContent, diff, loader: kb.loaderIntact, unknown: kb.unknown.length, cmds: kb.log.map((x) => x.cmd).join(), mode: kb.mode, hook: S.decodeBL(0x13fec, run.subarray(0x13fec, 0x13ff0)) };
  });
  ok(/Soul features are on/.test(after.msg), "C: install reports success: " + after.msg.slice(0, 80));
  ok(after.diff > 0 && after.diff < 1500 && after.hook === ovJson.entry, `C: the chip holds stock + overlay (${after.diff} bytes differ, hook -> overlay)`);
  ok(after.loader && after.unknown === 0 && after.cmds === "magic,1,2,4,5,7" && after.mode === "app", "C: loader untouched, only known frames, keyboard restarted");
  await p.click("#sxstock");
  await p.waitForFunction(() => /stock firmware is back/.test(document.querySelector("#sonixmsg")?.textContent || ""), null, { timeout: 60000 });
  ok(await p.evaluate(() => window.__kb.running.every((v, i) => v === window.__stock[i])), "C: stock goes back byte for byte");
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await p.close();
  // D
  const q = await page();
  await choose(q, unknownVersion, "mini60-other-version.bin");
  await q.waitForSelector("#sxstock");
  ok(!(await q.$("#sxinstall")) && /could not find its way in this stock version/.test(await q.textContent("#sonixcard")), "D: an unknown stock version gets no Soul features, but the way back is offered");
  await q.close();
  // E
  const m = await page({ pid: 0x80a1, name: "MINI60HE MAX", max: maxR, noConfirm: true });
  ok(/MINI 60 HE MAX/.test(await m.textContent("#sonixcard")), "E: the box names the MINI 60 HE MAX");
  await choose(m, maxStock, "MINI 60 HE MAX_V1.52.bin");
  await m.waitForSelector("#sxinstall");
  ok((await m.evaluate(() => window.__asked || 0)) === 0 && /made-up MAX test image/.test(await m.textContent("#sonixcard")), "E: a known stock file with a packed descriptor is kept without asking; Soul features offered");
  await m.click("#sxinstall");
  await m.waitForFunction(() => /Soul features are on|bad/.test(document.querySelector("#sonixmsg")?.textContent + document.querySelector("#sonixmsg")?.className), null, { timeout: 60000 });
  const am = await m.evaluate(async () => {
    const kb = window.__kb, S = await import("/sonix.mjs");
    const run = kb.running;
    let out = 0; for (let i = 0; i < run.length; i++) if (run[i] !== window.__stock[i] && !(i >= 0x153fc && i < 0x15400) && !(i >= 0x19000 && i < 0x1a000)) out++;
    return { msg: document.querySelector("#sonixmsg").textContent, out, hook: S.decodeBL(0x153fc, run.subarray(0x153fc, 0x15400)), cmds: kb.log.map((x) => x.cmd).join() };
  });
  ok(/Soul features are on/.test(am.msg) && am.out === 0 && am.hook === maxR.overlay.entry && am.cmds === "magic,1,2,4,5,7", `E: MAX install: hook 0x153FC -> 0x${am.hook.toString(16)}, nothing outside hook + cave changed`);
  // the same MAX file on a MINI 60 HE PRO is refused
  const w = await page();
  await choose(w, maxStock, "MINI 60 HE MAX_V1.52.bin");
  await w.waitForFunction(() => /not this keyboard/.test(document.querySelector("#sonixmsg")?.textContent || ""));
  ok(!(await w.$("#sxinstall")), "E: the MAX stock file is refused on a MINI 60 HE PRO");
  ok(m.errs.length === 0 && w.errs.length === 0, "E: no page errors " + m.errs.concat(w.errs).join(" | "));
  await m.close(); await w.close();
  // F
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const rec = (pid, model, buf, confirmed) => ({ model, vid: 0x0c45, pid, sha256: sha(buf), confirmed, b64: buf.toString("base64") });
  const pro = rec(0x80a2, "AULA MINI 60 HE PRO", stock, false);
  const kept = (arg, recs) => page({ ...arg, kept: recs });   // a program that already holds these copies
  const f = await kept({ pid: 0x80a1, name: "MINI60HE MAX", max: maxR }, { "soulhe-sonix-stock": pro });
  ok(!(await f.$("#sxstock")) && !(await f.$("#sxinstall")) && /Keep the maker's stock file/.test(await f.textContent("#sonixcard")), "F: a stock file kept for a MINI 60 HE PRO is not offered on a MAX");
  await choose(f, maxStock, "MINI 60 HE MAX_V1.52.bin");
  await f.waitForSelector("#sxinstall");
  const both = await f.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("soulhe-sonix-stock")).map((k) => [k, JSON.parse(localStorage.getItem(k)).pid]));
  ok(both.length === 2 && both.find(([k]) => k === "soulhe-sonix-stock")[1] === 0x80a1 && both.some(([, p]) => p === 0x80a2), "F: the MAX's file is kept, and the PRO's stays: " + JSON.stringify(both));
  ok(await f.evaluate(() => window.__kb.log.length === 0), "F: nothing was sent to the keyboard");
  await f.close();
  // G
  const keys = { "soulhe-sonix-stock": rec(0x80a1, "AULA MINI 60 HE MAX", maxStock, true), "soulhe-sonix-stock-0C45-80A2": pro };
  const g = await kept({ loaders: 1 }, keys);
  const names = await g.$$eval("#sonixcard button.sxback", (l) => l.map((x) => x.textContent));
  ok(names.length === 2 && /MAX/.test(names[0]) && /PRO/.test(names[1]), "G: in the chip's loader each kept file has its own button: " + names.join(" | "));
  await g.click('#sonixcard button.sxback:has-text("PRO")');
  await g.waitForFunction(() => /stock firmware is back|bad/.test(document.querySelector("#sonixmsg")?.textContent + document.querySelector("#sonixmsg")?.className), null, { timeout: 60000 });
  ok(/stock firmware is back/.test(await g.textContent("#sonixmsg")) && await g.evaluate(async () => { const want = (await import("/fake_sonix.mjs")).makeStandin(); return window.__kbs[0].running.every((v, i) => v === want[i]); }), "G: the stock file goes back through the loader's own USB ID: " + (await g.textContent("#sonixmsg")));
  await g.close();
  const h = await kept({ loaders: 2 }, { "soulhe-sonix-stock": pro });
  await h.click("#sonixcard button.sxback");
  await h.waitForFunction(() => document.querySelector("#sonixmsg")?.textContent, null, { timeout: 60000 });
  ok(/Unplug the other one/.test(await h.textContent("#sonixmsg")) && await h.evaluate(() => window.__kbs.every((k) => k.log.length === 0)), "G: two keyboards in the loader: nothing is sent: " + (await h.textContent("#sonixmsg")));
  ok([f, g, h].every((x) => x.errs.length === 0), "F, G: no page errors " + [f, g, h].flatMap((x) => x.errs).join(" | "));
  await h.close();
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
