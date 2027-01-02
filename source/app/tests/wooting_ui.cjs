// Wooting 80HE with no case opening, end to end in the program with a pretend
// 80HE and its factory bootloader (app/fake_wooting.mjs, app/wootingui.mjs):
//  A. detect; Install refused until the details are saved and the way back
//     agreed; save; install through bootloader 2.3 (256-byte reports):
//     unlock, start, blocks, last block + CRC-24, only then reboot; nothing
//     below 0x08008000 or on the serial page touched; back-to-stock text.
//  B. bootloader 2.0 (64-byte reports), the stock program does not switch by
//     itself: the card asks for Pause + Right arrow, which is "held".
//  C. a block arrives damaged: the CRC-24 does not match, the new firmware is
//     not allowed to start, the keyboard stays in update mode.
//  D. no Soul build in the program yet (browser, file missing): "not built
//     yet", Install refused, nothing sent.
//  E. an image built for 0x08000000 (it would sit in Wooting's bootloader):
//     refused, nothing written; plus the image checks on their own.
//  G. (inside A) Soul running: "Put it in Wooting's update mode" sends Soul's
//     own command (64-byte report, byte 0 = 2), the bootloader shows up; a
//     replug starts Soul again, and its card is found by USB name alone.
//  H. Another Soul keyboard next to it is not "Soul is on".
//  F. 60HE+ (31E3:1320, bootloader 2.0, 64-byte reports, no LastBlock) with
//     the real Soul 60HE+ build: installed, Fn + Backspace and Wootility as
//     the way back (more in app/tests/wooting60_check.mjs).
// usage: node wooting_ui.cjs   (app served on 127.0.0.1:$PORT, default 8768)
const SOUL_V = /SOUL_KEYCHRON_VERSION = "([\d.]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "../keychron_models.mjs"), "utf8"))[1];   // the version on the buttons
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const PORT = process.env.PORT || 8768;
const APP = path.join(__dirname, "..");

// A pretend Soul build for the 80HE: vectors at 0x08008000. Used only where
// the page must refuse a copy (section E) or check an image on its own.
function soulImage(base = 0x08008000, len = 0x9c40) {
  const b = Buffer.alloc(len);
  let x = 4242;
  for (let i = 8; i < len; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  b.writeUInt32LE(0x20030000, 0); b.writeUInt32LE(base + 0x401, 4);
  return b;
}

const mock = ({ opts, imgB64, filesB64, desktop, serve }) => {
  window.__log = [];
  const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const img = imgB64 ? unb64(imgB64) : null;
  const files = {};
  for (const [rel, b64] of Object.entries(filesB64 || {})) files[rel] = unb64(b64);
  const ready = import("/fake_wooting.mjs").then((m) => {
    window.__fake = m.fakeWooting80HE({ ...opts, soulImage: opts.soulIsImage && img ? img : null });
    return window.__fake;
  });
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => [...await (await ready).hid.getDevices(), ...(window.__others || [])],
    requestDevice: async (o) => (await ready).hid.requestDevice(o),
    addEventListener: (t, f) => { ready.then((fk) => fk.hid.addEventListener(t, f)); },
    removeEventListener() {},
  } });
  if (desktop) {
    window.soulDesktop = {
      readBundled: async (rel) => {
        window.__log.push("read:" + rel);
        if (serve === "given") { if (!img) throw new Error("ENOENT"); return img; }
        if (files[rel]) return files[rel];
        throw new Error("ENOENT");
      },
      saveInfo: async (name, text) => { (window.__info ||= []).push({ name, text }); return "C:\\Users\\you\\Documents\\Soul HE\\keyboard-info\\" + name; },
      saveFirmware: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
    };
  }
  window.confirm = (t) => { (window.__confirms ||= []).push(t); return true; };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const W = await import(path.join(__dirname, "../wooting.mjs"));
  const b = await chromium.launch();
  const real80 = fs.readFileSync(path.join(APP, W.MODELS[0x1400].firmware.file));
  const real60 = fs.readFileSync(path.join(APP, W.MODELS[0x1320].firmware.file));
  const filesB64 = {
    [W.MODELS[0x1400].firmware.file]: real80.toString("base64"),
    [W.MODELS[0x1320].firmware.file]: real60.toString("base64"),
  };
  const img = real80;
  const page = async (opts, { image = img, desktop = true, serve = "bundled" } = {}) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
    await p.addInitScript(mock, { opts, imgB64: image ? image.toString("base64") : null, filesB64, desktop, serve });
    // No image: act as if the program had no Soul build bundled (the real one now is)
    if (!image) await p.route("**/firmware/wooting/**", (r) => r.fulfill({ status: 404, body: "" }));
    await p.goto(`http://127.0.0.1:${PORT}/?boxes`);
    return p;
  };
  const text = async (p, sel) => (await p.textContent(sel)).replace(/\s+/g, " ");
  const waitStatus = (p, re, timeout = 90000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source, { timeout });
  const fakeLog = (p) => p.evaluate(() => window.__fake.log);
  const card = "#wootingbox .dev";

  // A. 80HE, bootloader 2.3
  {
    const p = await page({ soulIsImage: true });
    await p.waitForSelector(card);
    let c = await text(p, card);
    ok(/Wooting 80HE/.test(c) && /no case opening \(beta\)/.test(c) && /31E3:1400/.test(c), "detect: Wooting 80HE card, no case opening (beta)");
    await p.waitForFunction(() => [...document.querySelectorAll("#devs .dev")].some((d) => /Wooting 80HE/.test(d.textContent)));
    const devCard = await p.$eval("#devs .dev", (d) => d.className + " " + d.textContent.replace(/\s+/g, " "));
    ok(/beta/.test(devCard) && /No case opening \(beta\)/.test(devCard) && !/Not supported/.test(devCard), "the device list says no case opening (beta), not 'not supported'");
    ok(await p.isDisabled(`${card} >> text=2. Install Soul ${SOUL_V} (no case opening, beta)`), "Install locked until the details are saved and the way back agreed");
    const refused = await p.evaluate(() => window.soulWooting.install(0x1400).then(() => "went", (e) => e.message));
    ok(/Save the Wooting 80HE's details/.test(refused) && /Nothing was written/.test(refused), "install without a saved copy/plan is refused: " + refused);
    ok(!(await fakeLog(p)).some((l) => /^(to-update|bl:)/.test(l)), "nothing was sent to the keyboard");
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports \(stock firmware 2\.14\.1\)/);
    const info = await p.evaluate(() => window.__info);
    ok(info.length === 1 && /2\.14\.1/.test(info[0].text) && /Wootility/.test(info[0].text) && /Pause/.test(info[0].text) && /\.txt$/.test(info[0].name), "details + way back saved in Documents\\Soul HE\\keyboard-info");
    ok((await p.evaluate(() => window.__confirms))[0].includes("cannot be copied off"), "the user is told the stock firmware cannot be copied, and the way back is Wootility");
    ok((await fakeLog(p)).filter((l) => l.startsWith("stock:")).join() === "stock:1,stock:3,stock:3,stock:19", "only read commands were sent (version, serial, settings)");
    await p.waitForSelector(`${card} button:has-text('Install Soul ${SOUL_V} (no case opening, beta)'):not([disabled])`);
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-wooting-saved.png" });
    await p.click(`${card} >> text=Install Soul ${SOUL_V} (no case opening, beta)`);
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on the Wooting 80HE`));
    const log = await fakeLog(p);
    const n = Math.ceil(img.length / 256);
    const seq = log.filter((l) => /^(to-update|bl:|boot:)/.test(l));
    const want = ["to-update:0", "bl:0", "bl:1", "bl:9", "bl:6:ffaaffbb", `bl:2:${n.toString(16)}`, "bl:8", "bl:4", "bl:5:1", "boot:soul"];
    ok(JSON.stringify(seq) === JSON.stringify(want), "update mode (option bits 0), ping, version, serial, unlock, start, blocks, last block, CRC, then reboot(1): " + seq.join(","));
    ok(!log.includes("combo-off!") && !log.some((l) => /refused|bad|overflow|below/.test(l)), "no refused or malformed command");
    const chk = await p.evaluate(({ n }) => {
      const f = window.__fake, c = f.chip, o = f.original;
      for (let i = 0; i < 0x8000; i++) if (c[i] !== o[i]) return "bootloader changed at " + i;
      for (let i = 0xfe000; i < c.length; i++) if (c[i] !== o[i]) return "serial page changed at " + i;
      const w = globalThis.__wootWrites;
      if (Math.min(...w) !== 0x08008000 || w.length !== n) return "writes " + w.length + " from " + Math.min(...w).toString(16);
      return "ok";
    }, { n });
    ok(chk === "ok", "nothing below 0x08008000 or on the serial page was written; blocks from 0x08008000 only: " + chk);
    ok(await p.evaluate((b64) => { const s = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)), c = window.__fake.chip; for (let i = 0; i < s.length; i++) if (c[0x8000 + i] !== s[i]) return false; return true; }, img.toString("base64")), "the Soul image is at 0x08008000, byte for byte");
    await p.waitForFunction(() => /Soul on your Wooting 80HE/.test(document.querySelector("#wootingbox").textContent));
    c = await text(p, card);
    ok(/Soul on your Wooting 80HE/.test(c) && /Wootility/.test(c), "after the install: a Soul card with the way back");
    const back = await p.$eval(`${card} .wootback`, (e) => e.textContent.replace(/\s+/g, " "));
    ok(/Open Wootility/.test(back) && /firmware update, accept it/.test(back) && /Pause \(the top-right key\) \+ Right arrow/.test(back) && /restore/.test(back), "back to stock: Wootility update, or the key combination then Wootility's restore");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-wooting-done.png" });
    // G. Soul is running: its card puts it in Wooting's update mode through
    // Soul's own command, and a replug starts Soul again
    ok(/Put it in Wooting's update mode/.test(c) && new RegExp(`Soul ${SOUL_V} is running`).test(c) && /USB 1209:0001 "Soul 80HE"/.test(c), "G: Soul card: running, update-mode button, found by its USB name");
    await p.waitForFunction(() => window.__fake.log.includes("soul:0:0"));   // the main program asks Soul for its version when it shows up: that first
    const before = (await fakeLog(p)).length;
    await p.click(`${card} button:has-text("Put it in Wooting's update mode")`);
    await waitStatus(p, /The Wooting 80HE is in Wooting's update mode\..*Wootility/, 20000);
    const lg = (await fakeLog(p)).slice(before);
    ok(lg.filter((l) => l.startsWith("soul:")).join() === "soul:0:2" && !lg.some((l) => /^(bl:|to-update)/.test(l)), "G: one 64-byte Soul report, command 2 (update mode); nothing sent to the bootloader: " + lg.join());
    await p.waitForFunction(() => /It is in Wooting's update mode/.test(document.querySelector("#wootingbox").textContent));
    ok(true, "G: the 80HE card shows it in update mode, ready to install again or for Wootility");
    await p.evaluate(() => { localStorage.removeItem("soulhe-wooting-installed"); window.__fake.replug(); });
    await p.waitForFunction(() => /Soul on your Wooting 80HE/.test(document.querySelector("#wootingbox").textContent));
    c = await text(p, card);
    ok(/Soul is running on this Wooting 80HE/.test(c) && /Put it in Wooting's update mode/.test(c) && !/Forget this install/.test(c), "G: replug starts Soul again; its card shows from the USB name alone, without the install record");
    ok(p.errs.length === 0, "A: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // B. bootloader 2.0 (64-byte reports); the stock program does not switch: key combination
  {
    const p = await page({ soulIsImage: true, bootVersion: "2.0", ignoreToUpdate: true });
    await p.waitForSelector(card);
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports/);
    await p.click(`${card} >> text=Install Soul ${SOUL_V} (no case opening, beta)`);
    await waitStatus(p, /did not switch to update mode by itself.*Pause \(the top-right key\) \+ Right arrow/, 40000);
    ok(true, "the program asks for Pause + Right arrow at plug-in");
    await p.evaluate(() => window.__fake.holdCombo());
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on the Wooting 80HE`));
    const log = await fakeLog(p);
    ok(log.includes("bl:5:1") && log.includes("boot:soul") && !log.some((l) => /bad-report-size|overflow|refused/.test(l)), "64-byte reports: written, checked, started: " + log.filter((l) => /^(bl:[0-9]:|boot)/.test(l)).join(","));
    ok(await p.evaluate(() => { const f = window.__fake; for (let i = 0; i < 0x8000; i++) if (f.chip[i] !== f.original[i]) return false; return true; }), "bootloader untouched");
    ok(p.errs.length === 0, "B: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // C. a damaged block: the CRC-24 check stops it before the image is marked complete
  {
    const p = await page({ soulIsImage: true, corruptBlock: 7 });
    await p.waitForSelector(card);
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports/);
    await p.click(`${card} >> text=Install Soul ${SOUL_V} (no case opening, beta)`);
    await waitStatus(p, /does not match the file.*stays in update mode/);
    const log = await fakeLog(p);
    ok(log.includes("bl:4") && !log.includes("bl:5:1") && !log.some((l) => l.startsWith("boot:")), "CRC-24 mismatch: no reboot(1), the new firmware is not allowed to start");
    await p.waitForFunction(() => /It is in Wooting's update mode/.test(document.querySelector("#wootingbox").textContent));   // (the card before it speaks of update mode too)
    ok(/in Wooting's update mode/.test(await text(p, card)), "the card shows it waiting in Wooting's update mode (install again, or Wootility)");
    ok(p.errs.length === 0, "C: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // D. the Soul build is not in the program yet (browser, the file is missing)
  {
    const p = await page({}, { image: null, desktop: false });
    await p.waitForSelector(card);
    await p.waitForFunction(() => /not built yet/.test(document.querySelector("#wootingbox").textContent));
    const c = await text(p, card);
    ok(/Soul-Wooting-80HE-v2\.19\.bin\) is not built yet/.test(c), "card: the Soul build is not built yet");
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports/);
    await p.waitForSelector(`${card} button:has-text('Install Soul (not built yet)')`);
    ok(await p.isDisabled(`${card} >> text=Install Soul (not built yet)`), "Install stays off without the image, even with the details saved");
    const r = await p.evaluate(() => window.soulWooting.install(0x1400).then(() => "went", (e) => e.message));
    ok(/not built yet/.test(r) && /Nothing was written/.test(r), "install refused: " + r);
    ok(!(await fakeLog(p)).some((l) => /^(to-update|bl:)/.test(l)), "nothing but the read commands was sent");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-wooting-notbuilt.png" });
    ok(p.errs.length === 0, "D: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // E. an image built for 0x08000000 would land on Wooting's bootloader: refused
  {
    const low = soulImage(0x08000000);
    const p = await page({ soulIsImage: true }, { image: low, serve: "given" });
    await p.waitForSelector(card);
    await p.waitForFunction(() => /damaged/.test(document.querySelector("#wootingbox").textContent));
    const c = await text(p, card);
    ok(/This program's copy of firmware\/wooting\/Soul-Wooting-80HE-v2\.19\.bin is damaged/.test(c), "E: a copy whose hash does not match is refused as damaged: " + c);
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports/);
    ok(await p.isDisabled(`${card} >> text=Install Soul (not built yet)`), "E: Install stays off for that copy");
    const r = await p.evaluate(() => window.soulWooting.install(0x1400).then(() => "went", (e) => e.message));
    ok(/damaged|not built yet|not right/.test(r) && /Nothing was written/.test(r), "E: install of a copy whose hash does not match is refused: " + r);
    ok(!(await fakeLog(p)).some((l) => /^(to-update|bl:)/.test(l)) && !(await p.evaluate(() => globalThis.__wootWrites)), "nothing was sent or written");
    ok(p.errs.length === 0, "E: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  // F. 60HE+ (bootloader 2.0, 64-byte reports, LastBlock unsupported) with
  // the real Soul 60HE+ build from app/firmware/wooting
  {
    const real = real60;
    const p = await page({ soulIsImage: true, model: "60he+", bootVersion: "2.0", stockVersion: [2, 14, 2] }, { image: real });
    await p.waitForSelector(card);
    let c = await text(p, card);
    ok(/Wooting 60HE\+/.test(c) && /no case opening \(beta\)/.test(c) && /31E3:1320/.test(c) && /Fn \+ Backspace/.test(c), "F: Wooting 60HE+ card, no case opening (beta), Fn + Backspace");
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 60HE\+ reports \(stock firmware 2\.14\.2\)/);
    await p.waitForSelector(`${card} button:has-text('Install Soul ${SOUL_V} (no case opening, beta)'):not([disabled])`);
    await p.click(`${card} >> text=Install Soul ${SOUL_V} (no case opening, beta)`);
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on the Wooting 60HE\+`));
    const n = Math.ceil(real.length / 256);
    const seq = (await fakeLog(p)).filter((l) => /^(to-update|bl:|boot:)/.test(l));
    const want = ["to-update:0", "bl:0", "bl:1", "bl:9", "bl:6:ffaaffbb", `bl:2:${n.toString(16)}`, "bl:8", "bl:4", "bl:5:1", "boot:soul"];
    ok(JSON.stringify(seq) === JSON.stringify(want), "F: update mode, unlock, start, blocks, LastBlock (0x66, skipped), CRC-24, then reboot(1): " + seq.join(","));
    const chk = await p.evaluate(({ n }) => {
      const f = window.__fake, c = f.chip, o = f.original;
      for (let i = 0; i < 0x7000; i++) if (c[i] !== o[i]) return "bootloader changed at " + i;
      for (let i = 0xfd000; i < c.length; i++) if (c[i] !== o[i]) return "Wooting pages changed at " + i;
      const w = globalThis.__wootWrites;
      if (Math.min(...w) !== 0x08007000 || w.length !== n || Math.max(...w) + 256 > 0x08040000) return "writes " + w.length + " from " + Math.min(...w).toString(16);
      return f.log.some((l) => /bad-report-size|refused|overflow|below/.test(l)) ? "bad command" : "ok";
    }, { n });
    ok(chk === "ok", "F: blocks only from 0x08007000 to below 0x08040000, four 64-byte reports each, bootloader and Wooting pages untouched: " + chk);
    await p.waitForFunction(() => /Soul on your Wooting 60HE\+/.test(document.querySelector("#wootingbox").textContent));
    const back = await p.$eval(`${card} .wootback`, (e) => e.textContent.replace(/\s+/g, " "));
    ok(/Open Wootility/.test(back) && /Fn \+ Backspace/.test(back), "F: back to stock is Wootility, with Fn + Backspace");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-wooting60-done.png" });
    ok(p.errs.length === 0, "F: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // H. Another Soul keyboard is plugged in, and the 80HE does not start
  {
    const p = await page({ soulIsImage: false });
    await p.waitForSelector(card);
    await p.click(`${card} >> text=1. Save its details and the way back`);
    await waitStatus(p, /Saved what the Wooting 80HE reports/);
    await p.evaluate(() => { window.__others = [{ vendorId: 0x1209, productId: 1, productName: "Soul 68 HE", collections: [{ usagePage: 0xffab, usage: 1 }], opened: false, open: async () => { throw new Error("busy"); }, close: async () => {}, addEventListener() {} }]; });
    await p.click(`${card} >> text=Install Soul ${SOUL_V} (no case opening, beta)`);
    await waitStatus(p, /is on the Wooting 80HE|Written and checked/);
    ok(/^Written and checked, but|^Written and checked\. If Soul/.test(await p.textContent("#status")), "H: the other Soul keyboard is not taken for the one that was written");
    await p.close();
  }

  // The checks on their own
  {
    const t = (f) => { try { f(); return "passed"; } catch (e) { return e.message; } };
    ok(W.crc24(Uint8Array.from([1, 2, 3, 4])) === 1 && W.crc24(Uint8Array.from({ length: 256 }, (_, i) => i)) === 0xef3f62, "CRC-24 test vectors (0x000001, 0xEF3F62)");
    ok(/below 0x08008000/.test(t(() => W.checkImage({ base: 0x08000000, bytes: soulImage() }, 0x1400))), "a HEX image starting at 0x08000000 is refused");
    ok(/0x08004000/.test(t(() => W.checkImage({ base: 0x08004000, bytes: soulImage() }, 0x1400))), "a HEX image starting at 0x08004000 is refused");
    const hexOf = (base, data) => {
      const L = [], rec = (type, addr, d) => { const b = [d.length, (addr >> 8) & 255, addr & 255, type, ...d]; b.push((256 - (b.reduce((s, x) => s + x, 0) & 255)) & 255); L.push(":" + b.map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase()); };
      rec(4, 0, [(base >>> 24) & 255, (base >>> 16) & 255]);
      for (let o = 0; o < data.length; o += 16) rec(0, (base + o) & 0xffff, [...data.subarray(o, o + 16)]);
      rec(1, 0, []); return L.join("\n");
    };
    const lowHex = W.parseIntelHex(hexOf(0x08000000, soulImage(0x08000000, 0x800)));
    ok(lowHex.base === 0x08000000 && /below 0x08008000/.test(t(() => W.checkImage(lowHex, 0x1400))), "an Intel HEX file with records at 0x08000000 is refused");
    ok(W.checkImage(W.parseIntelHex(hexOf(0x08008000, soulImage(0x08008000, 0x800))), 0x1400).count === 8, "an Intel HEX file at 0x08008000 is taken (8 blocks)");
    ok(/outside/.test(t(() => W.blockAddress(0x1400, -1, 10))) && /outside/.test(t(() => W.blockAddress(0x1400, 3936, 3937))) && W.blockAddress(0x1400, 0, 1) === 0x08008000, "a block can only land between 0x08008000 and the serial page 0x080FE000");
    ok(/more than the 3936 blocks/.test(t(() => W.checkImage(soulImage(0x08008000, 3937 * 256), 0x1400))), "an image past the serial page is refused");
    ok(W.blockingGaps(0x1320).length === 0 && [0x1310, 0x1230, 0x1340, 0x1410].every((p) => W.blockingGaps(p).some((g) => g.id === "not-offered")),
      "60HE+: no blocking gap (app/tests/wooting60_check.mjs); 60HE (ARM), Two HE (ARM), 60HE v2, 80HE+: not offered");
    ok(W.blockingGaps(0x1400).length === 0, "no blocking gap left for the 80HE (read-back and stock copy are not possible, and say so)");
    ok(JSON.stringify([...W.stockToUpdate()]) === JSON.stringify([0xd1, 0xda, 2, 0, 0, 0, 0]), "enter update mode is D1 DA 02 with option bits 0 (the key combination stays on)");
  }
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
