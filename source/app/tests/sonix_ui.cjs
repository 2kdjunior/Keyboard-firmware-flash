// Sonix SN34F280 box (app/sonixui.mjs) end to end in the page, with the
// pretend keyboard (app/fake_sonix.mjs) as WebHID devices:
//  A. No stock file kept: only "Choose the stock file" is offered.
//  B. A stock file for another keyboard is refused; the right one (as the
//     maker's .exe-less .bin) is kept; Soul features are offered (the test
//     adds a recipe for the made-up stand-in image).
//  C. Install Soul features: the pretend chip ends with stock + overlay, the
//     loader untouched, only known frames sent; then stock goes back.
//  D. A stock version without a recipe: no Soul features, the way back stays.
// usage: PORT=8726 node app/tests/sonix_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/`;
const OVERLAY = "firmware/sonix/soul-sonix-overlay.json";

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid,
    requestDevice: async () => hid,
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__saved = [];
  window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT " + rel); return new Uint8Array(await r.arrayBuffer()); },
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveSettings: async () => "", saveInfo: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_sonix.mjs");
    const stock = F.makeStandin();
    const kb = new F.FakeSonix({ stock });
    const kbd = { vendorId: 0x0c45, productId: 0x80a2, productName: "MINI 60 HE PRO", opened: true, collections: [{ usagePage: 1, usage: 6, featureReports: [] }], async open() {} };
    const cfg = { vendorId: 0x0c45, productId: 0x80a2, productName: "MINI 60 HE PRO", opened: true, collections: [{ usagePage: 0xff68, usage: 0x61, featureReports: [] }], async open() {} };
    const isp = Object.assign(kb.asHid(), { productName: "MINI 60 HE PRO", opened: false, async open() { this.opened = true; } });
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
  const page = async () => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.route("**/" + OVERLAY, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(withRecipe) }));
    await p.addInitScript(mock);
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
  ok(!(await q.$("#sxinstall")) && /no recipe/.test(await q.textContent("#sonixcard")), "D: an unknown stock version gets no Soul features, but the way back is offered");
  await q.close();
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
