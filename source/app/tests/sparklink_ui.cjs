// SparkLink XS117 box (app/sparklinkui.mjs) end to end in the page, with the
// pretend keyboard (app/fake_sparklink.mjs) as WebHID devices:
//  A. Only "Choose the stock file" before a stock file is kept.
//  B. A stock file for another board is refused; the right one is kept and
//     saved to the stock-backup folder.
//  C. A Soul file is chosen, Soul is installed through 08 01 / 08 02 / 08 03
//     / 08 04: the pretend keyboard runs Soul, its backup bank holds stock,
//     only known reports were sent.
//  D. Soul's side: "Check the backup copy" reads the backup bank through
//     Soul's read-memory command and finds the kept stock file; "Update mode"
//     starts the loader; "Put the stock firmware back" writes it back.
// usage: PORT=8745 node app/tests/sparklink_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid.slice(),
    requestDevice: async () => hid.slice(),
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.__hid = hid;
  window.confirm = () => true;
  window.__saved = [];
  window.soulDesktop = {
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveSettings: async () => "", saveInfo: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_sparklink.mjs");
    const stock = F.makeStockContainer();
    const kb = F.fakeSparklink({
      stock,
      plug: (d) => { if (d.kind === "soul") { window.__soul = d; return; } d.opened = false; const o = d.open.bind(d); d.open = async () => { await o(); d.opened = true; }; hid.push(d); L.connect.forEach((f) => f({ device: d })); },
      unplug: (d) => { if (d.kind === "soul") { window.__soul = null; return; } const i = hid.indexOf(d); if (i >= 0) hid.splice(i, 1); L.disconnect.forEach((f) => f({ device: d })); },
    }).start();
    Object.assign(window, { __F: F, __kb: kb, __stock: stock });
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const F = await import("../fake_sparklink.mjs");
  const stock = Buffer.from(F.makeStockContainer());
  const other = Buffer.from(F.makeStockContainer({ board: 0x00300002 }));
  const soul = Buffer.from(F.makeSoulProgram());

  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(String(e)));
  await p.addInitScript(mock);
  await p.goto(URL);
  await p.evaluate(() => window.__ready);
  // the page's own boxes first: the box made last has the place
  await p.evaluate(async () => { const m = await import("/lazyboxes.mjs"); while (!m.boxesLoaded()) await new Promise((r) => setTimeout(r, 20)); await m.loadBoxes(); });
  // the page's Soul connection, stood in for: kb.cmd(0xE4 read, 2 update mode) on the pretend Soul
  const ui = await p.evaluateHandle(async () => {
    const m = await import("/sparklinkui.mjs");
    const kb = { async cmd(c, ...a) {
      const s = window.__soul; if (!s) throw new Error("gone");
      if (c === 0xe4) { const addr = (a[0] | (a[1] << 8) | (a[2] << 16) | (a[3] << 24)) >>> 0; const d = await s.readMemory(addr, a[4]); const r = new Uint8Array(64); r[0] = 0xe4; r.set(d, 1); return r; }
      if (c === 2) { await s.enterUpdater(); return new Uint8Array(64); }
      throw new Error("unknown " + c);
    } };
    return window.__ui = m.createSparkLinkUI({ kb: () => (window.__soul ? kb : null), vendor: () => (window.__soul ? 16 : 0) });
  });
  await p.waitForSelector("#sparklinkcard");
  const choose = async (sel, buf, name) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click(sel)]);
    await fc.setFiles({ name, mimeType: "application/octet-stream", buffer: buf });
  };
  const msg = () => p.textContent("#slmsg");

  // A
  const t0 = await p.textContent("#sparklinkcard");
  ok(/AE64 Pro/.test(t0) && /never written/.test(t0) && /kept first/.test(t0), "A: the box names the keyboard and says the stock file comes first");
  ok(!(await p.$("#slinstall")) && !(await p.$("#slsoul")), "A: no Soul or install button before a stock file is kept");
  // B
  await choose("#slkeep", other, "su75.bin");
  await p.waitForFunction(() => /board/.test(document.querySelector("#slmsg")?.textContent || ""));
  ok(/0x00300002/.test(await msg()) && !(await p.$("#slsoul")), "B: a stock file for another board is refused");
  await choose("#slkeep", stock, "ae64.bin");
  await p.waitForSelector("#slsoul");
  ok(/kept/.test(await msg()) && (await p.evaluate(() => window.__saved.length)) === 1, "B: the right stock file is checked, kept and saved to the stock-backup folder");
  // a redraw from before the file was kept, still waiting for the keyboard, does not take the Install button away again
  await p.evaluate(async () => {
    const kept = localStorage.getItem("soulhe-sparklink-stock"), d = window.__kb.device, open = d.open;
    localStorage.removeItem("soulhe-sparklink-stock");
    let asked, go; const was = new Promise((r) => { asked = r; }), hold = new Promise((r) => { go = r; });
    d.opened = false; d.open = async () => { asked(); await hold; };
    const slow = window.__ui.render(); await was;
    d.opened = true; d.open = open;
    localStorage.setItem("soulhe-sparklink-stock", kept);
    await window.__ui.render(); go(); await slow;
  });
  ok(await p.$("#slinstall"), "B: an older redraw that comes late leaves the Install button there");
  // C
  await choose("#slsoul", soul, "soul-hpm-sparklink.bin");
  await p.waitForSelector("#slinstall");
  ok(/08 01|backup bank/.test(await msg()), "C: choosing Soul shows the plan");
  // the same model twice: the one waiting in its loader could be written instead
  await p.evaluate(async () => { const F = window.__F; let d; F.fakeSparklink({ stock: window.__stock, plug: (x) => { d = x; }, unplug() {} }).start(); await new Promise((r) => setTimeout(r, 50)); window.__hid.push(d); window.__twin = d; });
  await p.click("#slinstall");
  await p.waitForFunction(() => /Unplug the other|Soul is written/.test(document.querySelector("#slmsg")?.textContent), null, { timeout: 90000 });
  const twin = await msg();
  ok(/Unplug the other one/.test(twin) && await p.evaluate(() => window.__kb.mode === "app"), "C: two of the same model: nothing restarted, nothing written: " + twin);
  await p.evaluate(() => { window.__hid.splice(window.__hid.indexOf(window.__twin), 1); });
  await p.click("#slinstall");
  await p.waitForFunction((was) => { const m = document.querySelector("#slmsg"); return m && m.textContent !== was && /\b(ok|bad)\b/.test(m.className); }, twin, { timeout: 90000 });
  ok(/Soul is written/.test(await msg()), "C: install reports success: " + (await msg()).slice(0, 90));
  await p.waitForTimeout(100);
  const after = await p.evaluate(() => ({ mode: window.__kb.mode, soul: window.__kb.activeIsSoul(), backup: window.__kb.backupIs(window.__stock), bad: window.__kb.bad.length, untouched: window.__kb.untouched() }));
  ok(after.mode === "soul" && after.soul && after.backup && after.bad === 0 && after.untouched, "C: the keyboard runs Soul, the backup bank holds stock, nothing unknown sent, loader untouched");
  // D
  await p.waitForSelector("#slcheck", { timeout: 20000 });
  await p.click("#slcheck");
  await p.waitForFunction(() => /backup copy is|bad/.test(document.querySelector("#slmsg")?.textContent + document.querySelector("#slmsg")?.className), null, { timeout: 60000 });
  ok(/your kept stock file, byte for byte/.test(await msg()), "D: Soul reads the backup bank: it is the kept stock file");
  await p.click("#slupdate");
  await p.waitForSelector("#slstock", { timeout: 5000 });
  ok(await p.$("#slbackup"), "D: in the loader, the checked backup copy is offered as a way back too");
  await p.click("#slstock");
  await p.waitForFunction(() => /stock firmware is back|bad/.test(document.querySelector("#slmsg")?.textContent + document.querySelector("#slmsg")?.className), null, { timeout: 90000 });
  await p.waitForTimeout(100);
  ok(/stock firmware is back/.test(await msg()) && (await p.evaluate(() => window.__kb.mode === "app" && window.__kb.activeIsStock(window.__stock))), "D: the stock file goes back; the keyboard runs stock");
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await ui.dispose();
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
