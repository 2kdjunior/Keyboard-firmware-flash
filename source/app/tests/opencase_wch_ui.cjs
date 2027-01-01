// Open the case once, WCH CH32V box (app/opencaseui.mjs) end to end in the
// page, with the pretend WCH ROM loader (app/fake_wchisp.mjs) as a WebUSB
// device and the bundled Soul CH32V files:
//  A. The box is on the Home page: title, one line, one button, the rest folded.
//  B. Find the chip: chip, RAM split and build are shown; no install button
//     before a stock file is kept.
//  C. A maker's app-only update file is refused as the stock file; the
//     whole-chip file is kept (and saved to the stock-backup folder).
//  D. Install: the 96 KB build is written (the chip is set to 128 KB RAM),
//     Soul's own pages are cleared, the page's key finder hand-over runs.
//  E. Way back: plugged in again in the loader, "Put the stock firmware
//     back" writes the kept stock file.
//  F. A read-protected chip: refused on screen, nothing erased.
// usage: PORT=8721 node app/tests/opencase_wch_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const usb = [];
  Object.defineProperty(navigator, "usb", { value: {
    getDevices: async () => usb.slice(),
    requestDevice: async ({ filters }) => { const d = usb.find((x) => filters.some((f) => f.vendorId === x.vendorId && f.productId === x.productId)); if (!d) throw new Error("none"); return d; },
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__saved = []; window.__info = []; window.__handover = 0;
  window.soulDesktop = {
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveInfo: async (name, text) => { window.__info.push({ name, text }); return name; },
    saveSettings: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__plug = async (opts) => {
    const F = await import("/fake_wchisp.mjs");
    const d = F.fakeWchIsp({ ...opts, onReset: (x) => { const i = usb.indexOf(x); if (i >= 0) usb.splice(i, 1); L.disconnect.forEach((f) => f({ device: x })); } });
    usb.length = 0; usb.push(d); window.__dev = d;
    L.connect.forEach((f) => f({ device: d }));
    return true;
  };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const F = await import("../fake_wchisp.mjs");
  const stock = F.makeRiscvImage({ size: 0x9000 });
  const appOnly = Buffer.from(F.makeRiscvImage({ size: 0x9000, linkAt: 0x5000 }));
  const flash = new Uint8Array(256 * 1024).fill(0xe3); flash.set(stock); for (let i = 0; i < 0x400; i++) flash[0x2e000 + i] = i & 255;
  const fs = require("node:fs"), path = require("node:path");
  const soul96 = fs.readFileSync(path.join(__dirname, "../firmware/ch32v/Soul-CH32V-96K-v1.22.0.bin"));

  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
  p.errs = [];
  p.on("pageerror", (e) => p.errs.push(String(e.stack || e)));
  await p.addInitScript(mock);
  await p.goto(URL);
  await p.evaluate(() => { for (const id of ["moreways", "opencasefold"]) { const d = document.getElementById(id); if (d) d.open = true; } });   // the box sits in closed folds
  await p.waitForSelector("#ocwch h4");
  // A
  const a = await p.evaluate(() => { const c = document.querySelector("#ocwch"); return { h: c.querySelector("h4").textContent, line: c.querySelector("p.note").textContent, buttons: [...c.querySelectorAll(":scope > .row button")].length, tucks: c.querySelectorAll("details.tuck").length, open: [...c.querySelectorAll("details")].some((d) => d.open), inHome: !!c.closest("#home") }; });
  ok(/WCH CH32V/.test(a.h) && /beta/.test(a.h) && /whole-chip stock file first/.test(a.line) && a.buttons === 1 && a.tucks >= 1 && !a.open && a.inHome, "A: the WCH box sits on Home: title (beta), one line, one button, the rest folded");
  ok(await p.evaluate(() => !!document.querySelector("#ochpm h4") && !!document.querySelector("#ocm480 h4")), "A: the HPMicro and Nuvoton boxes are there too");
  // the test's own box (a later createOpenCaseUI takes the box over), with a key finder hand-over it can see
  await p.evaluate(async () => { const m = await import("/opencaseui.mjs"); window.__ui = m.createOpenCaseUI({ connectSoul: async () => { window.__handover++; } }); });
  // B
  await p.evaluate((f) => window.__plug({ flash: Uint8Array.from(f) }), [...flash]);
  await p.click("#ocwch .ocfind");
  await p.waitForFunction(() => /CH32V307VCT6/.test(document.querySelector("#ocwch .ocflow")?.textContent || ""));
  const t = await p.textContent("#ocwch .ocflow");
  ok(/128 KB of RAM/.test(t) && /soul-ch32v-96k/.test(t) && /110 keys/.test(t), "B: chip, RAM split and the build it gets are shown: " + t.replace(/\s+/g, " ").slice(0, 120));
  ok(!(await p.$("#ocwchinstall")), "B: no install button before a stock file is kept");
  const choose = async (sel, buf, name) => { const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click(sel)]); await fc.setFiles({ name, mimeType: "application/octet-stream", buffer: buf }); };
  // C
  await choose("#ocwchstock", appOnly, "atk68v2-update.bin");
  await p.waitForFunction(() => /way back|bootloader/.test(document.querySelector("#ocwch .ocmsg")?.textContent || ""));
  ok(/bootloader/.test(await p.textContent("#ocwch .ocmsg")) && !(await p.$("#ocwchinstall")), "C: an app-only update file is refused as the way back");
  await choose("#ocwchstock", Buffer.from(stock), "atk68v2-whole-chip.bin");
  await p.waitForSelector("#ocwchinstall");
  ok(/kept/.test(await p.textContent("#ocwch .ocmsg")) && /373B:105E/.test(await p.textContent("#ocwch .ocmsg")) && (await p.evaluate(() => window.__saved.some((s) => /wch-CH32V307VCT6-.*-stock-/.test(s.name)))), "C: the whole-chip file is checked, kept for this chip ID, USB identity shown, and saved to the stock-backup folder");
  await p.evaluate(() => {
    const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
    localStorage.setItem("soulhe-opencase-wch-stock", JSON.stringify({ uid: "OTHER-CHIP", chip: "CH32V307VCT6", name: "other-chip-stock.bin", size: 4, sha256: "00", at: 1, b64: b64(Uint8Array.of(1, 2, 3, 4)) }));
  });
  await choose("#ocwchstock", Buffer.from(stock), "atk68v2-whole-chip.bin");
  await p.waitForFunction(() => /kept for chip ID/.test(document.querySelector("#ocwch .ocmsg")?.textContent || ""));
  const moved = await p.evaluate(() => ({ legacy: localStorage.getItem("soulhe-opencase-wch-stock"), other: JSON.parse(localStorage.getItem("soulhe-opencase-wch-stock-OTHER-CHIP") || "null") }));
  ok(!moved.legacy && moved.other?.uid === "OTHER-CHIP" && moved.other?.name === "other-chip-stock.bin", "C: saving this chip moves the old shared stock record under the other chip's ID");
  const otherBoard = Buffer.from(stock); otherBoard[0x4008] = 0xa2; otherBoard[0x4009] = 0x1c; otherBoard[0x400a] = 0x01; otherBoard[0x400b] = 0x19;
  await choose("#ocwchstock", otherBoard, "another-board.bin");
  await p.waitForFunction(() => /another keyboard|kept/.test(document.querySelector("#ocwch .ocmsg")?.textContent || ""));
  ok(/another keyboard/.test(await p.textContent("#ocwch .ocmsg")) && /atk68v2-whole-chip.bin/.test(await p.textContent("#ocwch .ocflow")), "C: another board's file (different USB identity) is refused, and the kept file stays");
  // D
  await p.click("#ocwchinstall");
  await p.waitForFunction(() => /is written|bad/.test(document.querySelector("#ocwch .ocmsg")?.textContent + document.querySelector("#ocwch .ocmsg")?.className), null, { timeout: 90000 });
  const msg = await p.textContent("#ocwch .ocmsg");
  ok(/soul-ch32v-96k\) is written/.test(msg) && /key finder/.test(msg), "D: install reports success and the key finder hand-over: " + msg.slice(0, 100));
  const mem = await p.evaluate(() => [...window.__dev.mem.subarray(0, 0x30000)]);
  ok([...soul96].every((x, i) => mem[i] === x) && mem.slice(0x2e000, 0x2e400).every((x) => x === 0xe3), "D: Soul CH32V 96 KB is on the pretend chip, Soul's own pages are cleared");
  await p.waitForFunction(() => window.__handover === 1, null, { timeout: 5000 }).catch(() => {});
  ok((await p.evaluate(() => window.__handover)) === 1 && (await p.evaluate(() => window.__info.some((i) => /way-back/.test(i.name)))), "D: the way-back record was saved and the page's key finder was called");
  ok((await p.evaluate(() => window.__dev.bad.length)) === 0, "D: no command outside the documented set");
  // E
  await p.evaluate((m) => window.__plug({ flash: Uint8Array.from(m) }), mem);
  await p.waitForSelector("#ocwchback", { timeout: 5000 });
  ok(/Stock file kept for this chip ID: atk68v2-whole-chip.bin/.test(await p.textContent("#ocwch .ocflow")), "E: back in the loader, the kept stock file for this chip ID is offered");
  await p.click("#ocwchback");
  await p.waitForFunction(() => /back on|bad/.test(document.querySelector("#ocwch .ocmsg")?.textContent + document.querySelector("#ocwch .ocmsg")?.className), null, { timeout: 90000 });
  const back = await p.evaluate(() => [...window.__dev.mem.subarray(0, 0x9000)]);
  ok(/stock firmware is back on/.test(await p.textContent("#ocwch .ocmsg")) && [...stock].every((x, i) => back[i] === x), "E: the stock file is back on the pretend chip");
  // F
  await p.evaluate((f) => window.__plug({ flash: Uint8Array.from(f), rdpr: 0x00 }), [...flash]);
  await p.waitForFunction(() => /read-protected/.test(document.querySelector("#ocwch .ocflow")?.textContent || ""), null, { timeout: 5000 });
  ok(!(await p.$("#ocwchinstall")) && !(await p.$("#ocwchstock")) && (await p.evaluate(() => !window.__dev.log.some((l) => l.startsWith("erase")))), "F: a read-protected chip: said so, no buttons, nothing erased");
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
