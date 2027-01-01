// Open the case once, Nuvoton M480 box (app/opencaseui.mjs) end to end in the
// page, with the pretend CMSIS-DAP probe (app/fake_probe.mjs) wired to the
// pretend M480 (app/fake_m480swd.mjs), and Nuvoton's LDROM loader
// (app/fake_m480swd.mjs m480IspHid around app/fake_nuvoton.mjs); the bundled
// Soul M480 file:
//  A. A locked chip: identified, said so, no save, no install.
//  B. Connect the probe: identified (part, chip ID, not locked); Save the whole
//     chip (read twice, kept, saved); Install Soul M480 (read back); the
//     page's key finder hand-over runs.
//  C. Way back: the kept copy for this chip ID goes back.
//  D. Nuvoton's own loader: stock file first, Soul goes on, the stock file
//     goes back.
// usage: PORT=8721 node app/tests/opencase_m480_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const usb = [], hid = [];
  window.__usb = usb; window.__hid = hid;
  Object.defineProperty(navigator, "usb", { value: {
    getDevices: async () => usb.slice(),
    requestDevice: async ({ filters }) => { const d = usb.find((x) => filters.some((f) => f.vendorId === x.vendorId && f.productId === x.productId)); if (!d) throw new Error("none"); return d; },
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid.slice(),
    requestDevice: async ({ filters }) => hid.filter((x) => filters.some((f) => f.vendorId === x.vendorId && f.productId === x.productId)),
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__saved = []; window.__handover = 0;
  window.soulDesktop = {
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveInfo: async () => "", saveSettings: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__probe = async (opts) => {
    const P = await import("/fake_probe.mjs"), M = await import("/fake_m480swd.mjs");
    const chip = M.fakeM480Swd(opts);
    usb.length = 0; usb.push(P.fakeProbe({ chip }));
    window.__chip = chip; window.__stock = Uint8Array.from(chip.mem);
    return true;
  };
  window.__loader = async () => {
    const N = await import("/fake_nuvoton.mjs"), M = await import("/fake_m480swd.mjs");
    window.__lstock = M.makeWitmodImage();
    const f = new N.FakeM480({ image: window.__lstock });
    hid.length = 0; hid.push(M.m480IspHid(f, { onRun: (d) => { const i = hid.indexOf(d); if (i >= 0) hid.splice(i, 1); } }));
    window.__ldr = f;
    return true;
  };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(String(e.stack || e)));
  await p.addInitScript(mock);
  await p.goto(URL);
  await p.evaluate(() => { for (const id of ["moreways", "opencasefold"]) { const d = document.getElementById(id); if (d) d.open = true; } });   // the box sits in closed folds
  await p.waitForSelector("#ocm480 h4");
  await p.evaluate(async () => { const m = await import("/opencaseui.mjs"); window.__ui = m.createOpenCaseUI({ connectSoul: async () => { window.__handover++; } }); });
  const msg = () => p.textContent("#ocm480 .ocmsg");
  const waitMsg = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#ocm480 .ocmsg")?.textContent + " " + document.querySelector("#ocm480 .ocmsg")?.className), re, { timeout: 180000 });
  const h = await p.textContent("#ocm480");
  ok(/Nuvoton M480/.test(h) && /Witmod/.test(h) && /ICE/.test(h) && /beta/.test(h), "the Nuvoton box: title (beta), Witmod boards, a probe on the ICE pads");
  // A
  await p.evaluate(() => window.__probe({ locked: true }));
  await p.click("#ocm480 .ocfind");
  await waitMsg("locked|bad");
  ok(/locked/.test(await msg()) && !(await p.$("#ocm480save")) && !(await p.$("#ocm480install")), "A: a locked chip: said so, no save, no install");
  ok((await p.evaluate(() => window.__chip.log.filter((l) => l[0] === "erase" || l[0] === "program").length + window.__chip.bad.length)) === 0, "A: nothing erased or written");
  // B
  await p.evaluate(() => window.__probe({}));
  await p.click("#ocm480 .ocfind");
  await p.waitForSelector("#ocm480save", { timeout: 30000 });
  const t = await p.textContent("#ocm480 .ocflow");
  ok(/M484SIDAE/.test(t) && /512 KB/.test(t) && /Not locked/.test(t) && !(await p.$("#ocm480install")), "B: identified (" + t.replace(/\s+/g, " ").slice(0, 80) + "), no install before a save");
  await p.evaluate(() => { window.__hid.length = 0; window.__hid.push({ vendorId: 0xc251, productId: 0xf001, productName: "Generic CMSIS-DAP" }); });
  await p.click("#ocm480save");
  await waitMsg("Two debug probes|both reads match|bad");
  ok(/Two debug probes/.test(await msg()), "B: a USB probe and a HID probe with no serial number: nothing is saved");
  await p.evaluate(() => { window.__hid.length = 0; document.querySelector("#ocm480 .ocmsg").className = "note ocmsg"; });
  await p.click("#ocm480save");
  await waitMsg("both reads match|bad");
  ok(/read twice, both reads match/.test(await msg()) && (await p.evaluate(() => window.__saved.some((s) => /^m480-[0-9A-F]{24}-512KB-.*\.bin$/.test(s.name) && s.size === 512 * 1024))), "B: whole chip read twice, kept and saved under its chip ID");
  await p.waitForSelector("#ocm480install");
  await p.click("#ocm480install");
  await waitMsg("is written|bad");
  await p.waitForFunction(() => window.__handover === 1, null, { timeout: 5000 }).catch(() => {});
  const st = await p.evaluate(async () => {
    const soul = new Uint8Array(await (await fetch("/firmware/m480/Soul-M480-v1.22.0.bin")).arrayBuffer());
    const c = window.__chip;
    return { soul: soul.every((x, i) => c.mem[i] === x), above: c.mem.subarray(0x40000).every((x, i) => x === window.__stock[0x40000 + i]), bad: c.bad.length, hand: window.__handover };
  });
  ok(/Soul M480 is written and read back/.test(await msg()) && st.soul && st.above && st.bad === 0 && st.hand === 1, "B: Soul M480 is on the pretend chip (above 256 KB untouched), nothing forbidden, the key finder was called");
  // C
  await p.click("#ocm480back");
  await waitMsg("back on|bad");
  ok(/saved copy is back on/.test(await msg()) && (await p.evaluate(() => window.__chip.mem.every((x, i) => x === window.__stock[i]))), "C: the kept copy goes back, byte for byte");
  await p.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^soulhe-opencase-m480-copy-/.test(k)) || "soulhe-opencase-m480-copy";
    const rec = JSON.parse(localStorage.getItem(key));
    rec.b64 = rec.b64.slice(0, -4) + "AAAA";
    localStorage.setItem(key, JSON.stringify(rec));
    localStorage.removeItem("soulhe-opencase-m480-copy");
  });
  const savedName = await p.evaluate(() => window.__saved.find((s) => /^m480-/.test(s.name))?.name);
  const stockCopy = Buffer.from(await p.evaluate(() => [...window.__stock]));
  const [pick] = await Promise.all([p.waitForEvent("filechooser"), p.click("#ocm480back")]);
  await pick.setFiles({ name: savedName, mimeType: "application/octet-stream", buffer: stockCopy });
  await waitMsg("back on|bad");
  ok(/saved copy is back on/.test(await msg()) && (await p.evaluate(() => window.__chip.mem.every((x, i) => x === window.__stock[i]))), "C: a damaged kept copy opens the file picker, and the saved file goes back");
  // D
  await p.evaluate(() => window.__loader());
  await p.evaluate(() => { document.querySelector("#ocm480 details:last-of-type").open = true; });
  await p.click("#ocnuvofind");
  await p.waitForSelector("#ocnuvostock");
  ok(!(await p.$("#ocnuvoinstall")), "D: Nuvoton's loader found: no install before the stock file");
  const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#ocnuvostock")]);
  const stockBuf = Buffer.from(await p.evaluate(() => [...window.__lstock]));
  await fc.setFiles({ name: "nd75-whole-chip.bin", mimeType: "application/octet-stream", buffer: stockBuf });
  await p.waitForSelector("#ocnuvoinstall");
  ok(/M484,01,KB/.test(await msg()), "D: the stock file is checked (Witmod identity) and kept");
  await p.click("#ocnuvoinstall");
  await waitMsg("is written|bad");
  ok(/Soul M480 is written/.test(await msg()) && (await p.evaluate(async () => { const s = new Uint8Array(await (await fetch("/firmware/m480/Soul-M480-v1.22.0.bin")).arrayBuffer()); return s.every((x, i) => window.__ldr.aprom[i] === x) && window.__ldr.bad.length === 0; })), "D: Soul M480 goes on through the loader, nothing forbidden");
  await p.waitForFunction(() => window.__handover === 2, null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(200);
  await p.evaluate(() => window.__loader());
  await p.evaluate(() => { document.querySelector("#ocm480 details:last-of-type").open = true; });
  await p.click("#ocnuvofind");
  await p.waitForSelector("#ocnuvoback");
  // another keyboard in the same loader: nothing is written
  await p.evaluate(() => { const l = navigator.hid.getDevices; window.__two = l; navigator.hid.getDevices = async () => { const a = await l(); return [...a, { ...a[0], vendorId: a[0].vendorId, productId: a[0].productId, collections: a[0].collections }]; }; });
  await p.click("#ocnuvoback");
  await waitMsg("Unplug the other|back on");
  ok(/Unplug the other one/.test(await msg()), "D: two keyboards in Nuvoton's loader: nothing is written: " + (await msg()));
  await p.evaluate(() => { navigator.hid.getDevices = window.__two; document.querySelector("#ocm480 .ocmsg").className = "note ocmsg"; });
  await p.click("#ocnuvoback");
  await waitMsg("back on|bad");
  ok(/stock file is back on/.test(await msg()), "D: the stock file goes back through the loader");
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
