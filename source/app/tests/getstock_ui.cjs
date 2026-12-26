// "Get any keyboard's firmware file": the two newer ways (app/getstockui.mjs)
//  A. The program (fake IPC): both catchers shown together; Start watching,
//     pick the updater's folder, caught files with a verdict, a missed file,
//     the 15-minute stop; Show folder.
//  B. Read a USB recording (synthetic captures from make_usbcap.mjs): the
//     updated device is picked, the MadLions image is rebuilt and saved byte
//     for byte; NuPhy; the Bytech-like guess is marked and its reports shown;
//     an encrypted transfer says so; a non-recording is refused.
//  C. A browser tab (no program): the watcher says program only; a recording
//     still rebuilds and downloads.
//  D. Nothing here talks to a keyboard.
// usage: PORT=8782 node tests/getstock_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = ({ desktop }) => {
  window.__calls = []; window.__saved = [];
  if (!desktop) return;
  window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT"); return new Uint8Array(await r.arrayBuffer()); },
    saveSettings: async () => "C:\\x", saveInfo: async () => "C:\\x",
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, bytes: Array.from(bytes) }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    openCatcher: async () => {}, onCatcher() {},
    showFolder: async (f) => { window.__calls.push(["show", f]); },
    watchUpdater: async (on, extra) => {
      window.__calls.push(["watch", on, extra]);
      if (on) return { ok: true, folder: "C:\\Users\\you\\Documents\\Soul HE\\caught-firmware\\2026-12-16_10-00-00", roots: ["a", "b", "c", "d", extra].filter(Boolean), until: Date.now() + 15 * 60000 };
      setTimeout(() => window.__upd({ type: "stopped", reason: "user", count: 2, folder: "C:\\Users\\you\\Documents\\Soul HE\\caught-firmware\\2026-12-16_10-00-00" }), 5);
      return { ok: true };
    },
    pickUpdaterFolder: async () => { window.__calls.push(["pick"]); return { folder: "C:\\Program Files (x86)\\Maker\\Updater" }; },
    onUpdWatch: (cb) => { window.__upd = cb; },
  };
};

(async () => {
  let fails = 0, n = 0;
  const ok = (c, m) => { n++; if (!c) { console.log("FAIL", m); fails++; } else console.log("ok  ", m); };
  const G = await import("./make_usbcap.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "getstock-ui-"));
  const ml = G.madlions({ v2: true }), np = G.nuphy(), by = G.bytechLike(), enc = G.bytechLike({ encrypted: true });
  const files = {};
  for (const [k, s] of Object.entries({ ml, np, by, enc })) { files[k] = path.join(dir, `${k}.pcapng`); fs.writeFileSync(files[k], s.capture); }
  files.txt = path.join(dir, "notes.pcapng"); fs.writeFileSync(files.txt, "this is not a recording, only some text in a file");

  const b = await chromium.launch();
  const open = async (desktop) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 }, acceptDownloads: true });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
    await p.addInitScript(mock, { desktop });
    await p.goto(URL);
    await p.waitForSelector("#gswatch", { state: "attached" });
    await p.evaluate(() => { document.getElementById("moreways").open = true; document.getElementById("otherways").open = true; document.getElementById("getfw").open = true; });
    return p;
  };
  const text = (p, sel) => p.$eval(sel, (e) => e.textContent);

  // A. The program
  {
    const p = await open(true);
    ok(await p.isVisible("#gswebtitle") && await p.isVisible("#gswtitle") && (await text(p, "#gswebtitle")) === "Updater in a web page" && (await text(p, "#gswtitle")) === "Updater program on this PC", "both catchers on one card: Updater in a web page / Updater program on this PC");
    const order = await p.evaluate(() => { const a = document.getElementById("gswebtitle"), c = document.getElementById("catcherrow"), w = document.getElementById("gswtitle"); return !!(a.compareDocumentPosition(c) & 4) && !!(c.compareDocumentPosition(w) & 4); });
    ok(order, "the web catcher comes first, the program watcher right after");
    ok(/Start watching[\s\S]*Run your maker's updater[\s\S]*Stop/.test(await text(p, "#gswatch ol")), "three steps: start, run the updater, stop");
    ok(await p.isEnabled("#gswstart") && !(await p.isEnabled("#gswstop")), "Start on, Stop off");
    await p.click("#gswfolder");
    ok(/Also watching: Updater/.test(await text(p, "#gswfolder")), "the updater's folder can be added");
    await p.click("#gswstart");
    await p.waitForFunction(() => /Watching 5 folders/.test(document.getElementById("gswstate").textContent));
    const calls = await p.evaluate(() => window.__calls);
    ok(calls.some((c) => c[0] === "watch" && c[1] === true && c[2] === "C:\\Program Files (x86)\\Maker\\Updater"), "Start asks the program to watch, with the extra folder");
    ok(!(await p.isEnabled("#gswstart")) && await p.isEnabled("#gswstop") && !(await p.isEnabled("#gswfolder")), "while watching: Stop on, Start and the folder off");
    ok(/stops by itself at/.test(await text(p, "#gswstate")), "it says when it stops by itself");
    // a caught program image and a caught zip
    await p.evaluate(([img]) => {
      const f = "C:\\Users\\you\\Documents\\Soul HE\\caught-firmware\\2026-12-16_10-00-00";
      window.__upd({ type: "copying", name: "kb_fw.bin", size: img.length });
      window.__upd({ type: "caught", folder: f, item: { name: "kb_fw.bin", size: img.length, from: "C:\\Users\\you\\AppData\\Local\\Temp\\upd\\kb_fw.bin", gone: true, bytes: new Uint8Array(img), file: f + "\\kb_fw.bin" } });
      window.__upd({ type: "caught", folder: f, item: { name: "pack.zip", size: 9000, from: "C:\\Users\\you\\Downloads\\pack.zip", bytes: new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(60).fill(0)]), file: f + "\\pack.zip" } });
      window.__upd({ type: "missed", name: "never.bin", from: "C:\\Users\\you\\AppData\\Local\\Temp\\never.bin" });
    }, [Array.from(ml.image)]);
    const list = await text(p, "#gswlist");
    ok(/kb_fw\.bin/.test(list) && /updater deleted it/.test(list) && /Program starts at 0x08010000/.test(list), "a caught file shows with where it came from and the file check's lines");
    ok(/A zip package/.test(list), "a caught zip says to unzip it");
    ok(/Missed: the updater kept this file locked/.test(list), "a file locked until deleted is shown as missed");
    ok(/Caught 2 files so far/.test(await text(p, "#gswstate")), "it counts the caught files");
    await p.click("#gswlist .dev:nth-child(2) button");
    ok((await p.evaluate(() => window.__calls)).some((c) => c[0] === "show" && /caught-firmware/.test(c[1])), "Show folder opens the caught-firmware folder");
    await p.click("#gswstop");
    await p.waitForFunction(() => /Kept 2 files/.test(document.getElementById("gswstate").textContent));
    ok(await p.isEnabled("#gswstart") && !(await p.isEnabled("#gswstop")), "after Stop: Start on again");
    await p.evaluate(() => window.__upd({ type: "stopped", reason: "time", count: 0, folder: "C:\\x" }));
    ok(/Stopped after 15 minutes\. No firmware file went by/.test(await text(p, "#gswstate")), "the 15-minute stop is explained, with the next thing to try");

    // B. Read a USB recording (in the program)
    await p.setInputFiles("#gsrecfile", files.ml);
    await p.waitForSelector("#gsrecout .dev");
    const devs = await text(p, "#gsrecdevs");
    ok(/373B:210E/.test(devs) && /373B:1123/.test(devs) && !/046D:C077/.test(devs), "devices that were sent data are listed; the mouse is not");
    ok(await p.$eval("#gsrecdevs button.primary", (e) => e.dataset.dev) === "373B:210E", "the updater the image went to is picked");
    const out = await text(p, "#gsrecout");
    ok(/MadLions updater: 373B:210E/.test(out) && /Rebuilt\./.test(out) && /from 0x08010000/.test(out) && /Program starts at 0x08010000/.test(out), "the MadLions image is rebuilt and checked");
    await p.click("#gsrecout .gssave");
    await p.waitForFunction(() => window.__saved.length === 1);
    const saved = await p.evaluate(() => window.__saved[0]);
    ok(saved.kind === "stock" && /^stock-373b-210e-madlions-08010000\.bin$/.test(saved.name) && saved.bytes.length === ml.image.length && saved.bytes.every((x, i) => x === ml.image[i]), "Save as stock file: the exact image, in the stock-backup folder");
    ok(/Saved: C:\\Users/.test(await text(p, "#gsrecout .dev .row .note")), "it says where it was saved");
    await p.click('#gsrecdevs button[data-dev="373B:1123"]');
    ok(/nothing to rebuild/.test(await text(p, "#gsrecout")) && await p.isVisible("#gsreports[open]"), "picking the keyboard in normal mode: nothing to rebuild, its reports shown");

    await p.setInputFiles("#gsrecfile", files.np);
    await p.waitForSelector("#gsrecout .dev");
    ok(/NuPhy update mode: 19F5:6F10/.test(await text(p, "#gsrecout")) && /VERIFY packets carry the same data/.test(await text(p, "#gsrecout")), "NuPhy: rebuilt, checked against its VERIFY packets");

    await p.setInputFiles("#gsrecfile", files.by);
    await p.waitForSelector("#gsrecout .dev");
    const bo = await text(p, "#gsrecout");
    ok(/Unknown protocol \(guess\): 314B:03EC/.test(bo) && /Guess: /.test(bo) && /Save the guess/.test(bo), "Bytech: the rebuild is clearly marked as a guess");
    ok(await p.isVisible("#gsreports[open]") && /OUT  interrupt ep 02\s+5a 01/.test(await text(p, "#gsreports pre")), "Bytech: the HID reports are shown in order");

    await p.setInputFiles("#gsrecfile", files.enc);
    await p.waitForSelector("#gsrecout .dev");
    ok(/Encrypted: can't be read\./.test(await text(p, "#gsrecout .dev .st")), "encrypted data: \"Encrypted: can't be read\"");

    await p.setInputFiles("#gsrecfile", files.txt);
    await p.waitForFunction(() => /not a Wireshark recording/.test(document.getElementById("gsrecstate").textContent));
    ok(!(await p.$("#gsrecout .dev")), "a file that is not a recording is refused, nothing shown");
    ok(/USBPcap/.test(await p.$eval("#gsrechow", (e) => e.textContent)) && /root hub/.test(await p.$eval("#gsrechow", (e) => e.textContent)) && /\.pcapng/.test(await p.$eval("#gsrechow", (e) => e.textContent)), "how to make a recording: USBPcap, root hub, .pcapng");
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await p.close();
  }

  // C. A browser tab
  {
    const p = await open(false);
    ok(await p.isHidden("#gswrow") && /Soul HE program for Windows/.test(await text(p, "#gswstate")), "browser: the watcher says it works in the program");
    await p.setInputFiles("#gsrecfile", files.ml);
    await p.waitForSelector("#gsrecout .dev");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#gsrecout .gssave")]);
    const got = fs.readFileSync(await dl.path());
    ok(dl.suggestedFilename() === "stock-373b-210e-madlions-08010000.bin" && got.equals(Buffer.from(ml.image)), "browser: the rebuilt image downloads, byte for byte");
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await p.close();
  }

  // D. Nothing talks to a keyboard
  {
    const src = ["../getstockui.mjs", "../usbcap.mjs"].map((f) => fs.readFileSync(path.join(__dirname, f), "utf8")).join("\n");
    ok(!/navigator\.(hid|usb)|sendReport|sendFeatureReport|controlTransfer|requestDevice/.test(src), "no WebHID / WebUSB call in the new modules");
  }

  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${n - fails} of ${n} checks passed`);
  process.exit(fails ? 1 : 0);
})();
