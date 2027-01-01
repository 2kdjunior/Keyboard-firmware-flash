// Open the case once, HPMicro HPM5300 box (app/opencaseui.mjs) end to end in
// the page, with the pretend ROM recovery mode (app/fake_hpmisp.mjs) as a
// WebHID device and the bundled Soul HPM file:
//  A. A signed stock firmware: the copy is saved, Soul is not offered.
//  B. Plain stock: Find, Save the whole chip (read twice, kept, saved to the
//     stock-backup folder); Install Soul (erase check, whole 1 MB written and
//     read back); the page's key finder hand-over runs.
//  C. Way back in the same session: the saved copy goes back.
//  D. Way back later (a new recovery-mode device with Soul on it, the copy
//     from this PC's storage): checked against the chip, written back.
//  E. Two chips in recovery mode: nothing is written.
// usage: PORT=8721 node app/tests/opencase_hpm_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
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
  window.__hid = hid;
  window.__plug = async (opts) => {
    const F = await import("/fake_hpmisp.mjs");
    const d = F.fakeHpmIsp(opts);
    hid.forEach((x) => L.disconnect.forEach((f) => f({ device: x })));
    hid.length = 0; hid.push(d); window.__dev = d;
    L.connect.forEach((f) => f({ device: d }));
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
  await p.waitForSelector("#ochpm h4");
  await p.evaluate(async () => { const m = await import("/opencaseui.mjs"); window.__ui = m.createOpenCaseUI({ connectSoul: async () => { window.__handover++; } }); });
  const msg = () => p.textContent("#ochpm .ocmsg");
  const waitMsg = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#ochpm .ocmsg")?.textContent + " " + document.querySelector("#ochpm .ocmsg")?.className), re, { timeout: 120000 });
  const h = await p.textContent("#ochpm");
  ok(/HPMicro HPM5300/.test(h) && /MelGeek/.test(h) && /read twice/.test(h) && /beta/.test(h), "the HPMicro box: title (beta), MelGeek / SparkLink, whole chip read twice");
  // A
  await p.evaluate(async () => { const F = await import("/fake_hpmisp.mjs"); return window.__plug({ flash: F.makeStockFlash({ signed: true }) }); });
  await p.click("#ochpm .ocfind");
  await p.waitForSelector("#ochpmsave");
  await p.click("#ochpmsave");
  await waitMsg("can't go on|bad");
  ok(/signed/.test(await msg()) && !(await p.$("#ochpminstall")), "A: signed stock: said so, Soul not offered");
  ok((await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length)) === 0, "A: not one flash write");
  // B
  await p.evaluate(async () => { const F = await import("/fake_hpmisp.mjs"); window.__stock = F.makeStockFlash(); return window.__plug({ flash: window.__stock }); });
  await p.click("#ochpm .ocfind");
  await p.waitForSelector("#ochpmsave");
  ok(!(await p.$("#ochpminstall")), "B: no install button before the chip is saved");
  await p.click("#ochpmsave");
  await waitMsg("both reads match|bad");
  ok(/read twice, both reads match/.test(await msg()) && (await p.evaluate(() => window.__saved.some((s) => /^hpm5300-whole-chip-/.test(s.name) && s.size === 1 << 20))), "B: whole chip read twice, kept and saved to the stock-backup folder");
  await p.waitForSelector("#ochpminstall");
  await p.click("#ochpminstall");
  await waitMsg("is written|bad");
  ok(/Soul HPM is written and read back/.test(await msg()) && /key finder/.test(await msg()), "B: install reports success: " + (await msg()).slice(0, 90));
  await p.waitForFunction(() => window.__handover === 1, null, { timeout: 5000 }).catch(() => {});
  const st = await p.evaluate(async () => {
    const H = await import("/hpmisp.mjs");
    const soul = new Uint8Array(await (await fetch("/firmware/hpm/Soul-HPM-v1.22.0.bin")).arrayBuffer());
    const want = H.buildInstallImage(soul, window.__stock);
    const d = window.__dev;
    return { same: d.mem.every((x, i) => x === want[i]), bad: d.log.filter((l) => l[0] === "forbidden").length, hand: window.__handover };
  });
  ok(st.same && st.bad === 0 && st.hand === 1, "B: the pretend chip holds the Soul install image, nothing forbidden sent, the key finder was called");
  // C: the copy saved in this session is checked first. A read that never answers is reported.
  await p.evaluate(() => {
    const d = window.__dev, orig = d.sendReport.bind(d);
    d.__origSend = orig;
    d.sendReport = async (id, data) => {
      const u = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
      if (u[0] === 0xa5 && u[3] === 5) return;
      return orig(id, data);
    };
  });
  let sessionChooser = false;
  p.once("filechooser", (fc) => { sessionChooser = true; fc.setFiles([]).catch(() => {}); });
  const sessionWrites = await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length);
  await p.click("#ochpmback");
  await waitMsg("stopped answering|Pick the saved file|bad");
  ok(/stopped answering/.test(await msg()) && !/Pick the saved file/.test(await msg()) && !sessionChooser && (await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length)) === sessionWrites, "C: a chip read that fails in this session is reported, and the file picker stays closed");
  await p.evaluate(() => { window.__dev.sendReport = window.__dev.__origSend; });
  // C put-back
  await p.click("#ochpmback");
  await waitMsg("back on|bad");
  ok(/saved copy is back on/.test(await msg()) && (await p.evaluate(() => window.__dev.mem.every((x, i) => x === window.__stock[i]))), "C: the saved copy goes back, byte for byte");
  // D
  await p.evaluate(async () => {
    const H = await import("/hpmisp.mjs");
    const soul = new Uint8Array(await (await fetch("/firmware/hpm/Soul-HPM-v1.22.0.bin")).arrayBuffer());
    return window.__plug({ flash: H.buildInstallImage(soul, window.__stock) });
  });
  await p.evaluate(() => window.__ui.notice());
  await p.waitForFunction(() => !!document.querySelector("#ochpmback"));
  ok(!(await p.$("#ochpminstall")), "D: a new recovery-mode session: no install before a new save");
  await p.click("#ochpmback");
  await waitMsg("back on|bad");
  ok(/saved copy is back on/.test(await msg()) && (await p.evaluate(() => window.__dev.mem.every((x, i) => x === window.__stock[i]))), "D: later, the copy kept on this PC is checked against the chip and goes back");
  await p.evaluate(() => {
    const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
    const other = Uint8Array.from(window.__stock); other[0x20000] ^= 0xff;
    const sha = "ff".repeat(32);
    localStorage.setItem("soulhe-opencase-hpm-copy-" + sha, JSON.stringify({ sha256: sha, name: "other-keyboard.bin", at: 1, b64: b64(other) }));
    const list = JSON.parse(localStorage.getItem("soulhe-opencase-hpm-copy-shas") || "[]");
    list.push(sha);
    localStorage.setItem("soulhe-opencase-hpm-copy-shas", JSON.stringify(list));
  });
  await p.reload();
  await p.evaluate(() => { for (const id of ["moreways", "opencasefold"]) { const d = document.getElementById(id); if (d) d.open = true; } });
  await p.waitForSelector("#ochpm h4");
  await p.evaluate(async () => { const m = await import("/opencaseui.mjs"); window.__ui = m.createOpenCaseUI({ connectSoul: async () => { window.__handover++; } }); });
  await p.evaluate(async () => {
    const rec = JSON.parse(localStorage.getItem("soulhe-opencase-hpm-copy"));
    const bin = atob(rec.b64), stock = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) stock[i] = bin.charCodeAt(i);
    window.__stock = stock;
    const H = await import("/hpmisp.mjs");
    const soul = new Uint8Array(await (await fetch("/firmware/hpm/Soul-HPM-v1.22.0.bin")).arrayBuffer());
    return window.__plug({ flash: H.buildInstallImage(soul, stock) });
  });
  await p.evaluate(() => window.__ui.notice());
  await p.waitForFunction(() => !!document.querySelector("#ochpmback"));
  const before = await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length);
  p.once("filechooser", (fc) => fc.setFiles([]).catch(() => {}));
  await p.click("#ochpmback");
  await waitMsg("More than one saved copy|back on|bad");
  ok(/More than one saved copy/.test(await msg()) && (await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length)) === before, "D: two kept copies: the program asks for the file and writes nothing");
  await p.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("soulhe-opencase-hpm-copy-") && k !== "soulhe-opencase-hpm-copy-shas" && k !== "soulhe-opencase-hpm-copy-file") {
      const rec = JSON.parse(localStorage.getItem(k) || "null");
      if (rec?.name === "other-keyboard.bin") localStorage.removeItem(k);
    }
    const list = JSON.parse(localStorage.getItem("soulhe-opencase-hpm-copy-shas") || "[]").filter((s) => s !== "ff".repeat(32));
    localStorage.setItem("soulhe-opencase-hpm-copy-shas", JSON.stringify(list));
  });
  const goodCopy = await p.evaluate(() => localStorage.getItem("soulhe-opencase-hpm-copy"));
  await p.evaluate(async () => {
    const rec = JSON.parse(localStorage.getItem("soulhe-opencase-hpm-copy"));
    const bin = atob(rec.b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    bytes[0] ^= 0xff;
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
    let t = ""; for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const next = JSON.stringify({ ...rec, sha256: sha, b64: btoa(t) });
    localStorage.setItem("soulhe-opencase-hpm-copy", next);
    localStorage.setItem("soulhe-opencase-hpm-copy-" + rec.sha256, next);
    localStorage.setItem("soulhe-opencase-hpm-copy-shas", JSON.stringify([rec.sha256]));
  });
  await p.reload();
  await p.evaluate(() => { for (const id of ["moreways", "opencasefold"]) { const d = document.getElementById(id); if (d) d.open = true; } });
  await p.waitForSelector("#ochpm h4");
  await p.evaluate(async () => { const m = await import("/opencaseui.mjs"); window.__ui = m.createOpenCaseUI({ connectSoul: async () => { window.__handover++; } }); });
  const stockBytes = await p.evaluate((raw) => {
    const rec = JSON.parse(raw);
    const bin = atob(rec.b64), stock = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) stock[i] = bin.charCodeAt(i);
    window.__stock = stock;
    return [...stock];
  }, goodCopy);
  await p.evaluate(async () => {
    const H = await import("/hpmisp.mjs");
    const soul = new Uint8Array(await (await fetch("/firmware/hpm/Soul-HPM-v1.22.0.bin")).arrayBuffer());
    return window.__plug({ flash: H.buildInstallImage(soul, window.__stock) });
  });
  await p.evaluate(() => window.__ui.notice());
  await p.waitForFunction(() => !!document.querySelector("#ochpmback"));
  const stockName = "hpm5300-whole-chip-saved.bin";
  const [hpmPick] = await Promise.all([p.waitForEvent("filechooser"), p.click("#ochpmback")]);
  await hpmPick.setFiles({ name: stockName, mimeType: "application/octet-stream", buffer: Buffer.from(stockBytes) });
  await waitMsg("back on|bad|another keyboard|set-up block");
  ok(/saved copy is back on/.test(await msg()) && (await p.evaluate(() => window.__dev.mem.every((x, i) => x === window.__stock[i]))), "D: a kept copy that does not match this chip opens the file picker, and the saved file goes back");
  // D: the chip cannot be read. Say so. Do not ask for a file.
  await p.evaluate(async () => window.__plug({ flash: window.__stock, readRefused: true }));
  await p.click("#ochpm .ocfind");
  await p.waitForSelector("#ochpmback");
  let readChooser = false;
  p.once("filechooser", (fc) => { readChooser = true; fc.setFiles([]).catch(() => {}); });
  const readWrites = await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length);
  await p.click("#ochpmback");
  await waitMsg("Could not read the flash|Pick the saved file|bad");
  ok(/Could not read the flash/.test(await msg()) && !/Pick the saved file/.test(await msg()) && !readChooser && (await p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length)) === readWrites, "D: a chip that cannot be read is reported, and the file picker stays closed");
  // E
  const writes = () => p.evaluate(() => window.__dev.log.filter((l) => l[0] === "write" && l[1] === 0x10000).length);
  await p.evaluate(async () => { const F = await import("/fake_hpmisp.mjs"); return window.__plug({ flash: F.makeStockFlash() }); });
  await p.click("#ochpm .ocfind");
  await p.waitForSelector("#ochpmback");
  await p.evaluate(async () => { const F = await import("/fake_hpmisp.mjs"); window.__hid.push(F.fakeHpmIsp({ flash: window.__stock })); });
  await p.click("#ochpmback");
  await waitMsg("Unplug the other|back on");
  ok(/Unplug the other one/.test(await msg()) && (await writes()) === 0, "E: two chips in recovery mode: nothing is written");
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
