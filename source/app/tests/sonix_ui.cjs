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
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
