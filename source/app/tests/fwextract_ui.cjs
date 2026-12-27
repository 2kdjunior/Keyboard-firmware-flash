// "Find the firmware in the maker's updater" (app/fwextractui.mjs) on the
// Home page, with pretend updaters made by make_fx_samples.py (no vendor
// firmware). A: desktop program with a MAD68 R plugged in: the updater .exe
// gives its MadLions file, in plain words and matched to the keyboard;
// Save keeps it in Documents; "Use as this keyboard's stock copy" keeps it
// exactly as the server copy is kept, and the keyboard's card then offers
// the no-case install. Nothing is sent to the keyboard by any of it.
// B: plain browser: a RongYuan zip (stock copy for model 2949, download),
// an encrypted file and a zip bomb (said plainly), and a whole folder.
// usage: PORT=8781 node fwextract_ui.cjs   (app served on PORT, default 8768)
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fxui-"));
execFileSync("python3", ["-I", path.join(__dirname, "make_fx_samples.py"), path.join(dir, "updaters")]);
fs.unlinkSync(path.join(dir, "updaters", "manifest.json"));
const S = (n) => path.join(dir, "updaters", n);

const mock = ({ desktop, plugged }) => {
  window.__sent = [];
  const mk = (vendorId, productId, productName) => ({ vendorId, productId, productName, opened: false,
    collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff60, usage: 0x61 }, { usagePage: 0xffff, usage: 1 }],
    open: async function () { this.opened = true; window.__sent.push("open"); }, close: async () => {}, addEventListener() {},
    sendReport: async () => window.__sent.push("report"), sendFeatureReport: async () => window.__sent.push("feature"),
    receiveFeatureReport: async () => { window.__sent.push("getfeature"); return new DataView(new ArrayBuffer(64)); } });
  const devices = plugged ? [mk(0x373b, 0x10a7, "MADLIONS MAD68 R")] : [];
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => devices, requestDevice: async () => [], addEventListener() {} } });
  if (desktop) {
    window.soulDesktop = {
      saveFirmware: async (kind, name, bytes) => { (window.__saved ||= []).push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup"; },
      readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
      saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
    };
  }
  window.confirm = () => true;
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const page = async (opts) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1000 }, acceptDownloads: true });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(mock, opts);
    await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
    await p.click("#moreways > summary");
    await p.click("#otherways > summary");
    await p.click("#getfw > summary");
    await p.waitForSelector("#fxcard");
    return p;
  };
  const choose = async (p, button, files) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click(button)]);
    await fc.setFiles(files);
  };
  const results = async (p) => (await p.textContent("#fxresults")).replace(/\s+/g, " ");
  const status = async (p) => (await p.textContent("#fxstatus")).replace(/\s+/g, " ");

  // A. desktop program, MAD68 R plugged in
  {
    const p = await page({ desktop: true, plugged: true });
    ok(/Find the firmware in the maker's updater/.test(await p.textContent("#fxcard")) && /Nothing in it is run/.test(await p.textContent("#fxcard")), "card on the first page, says nothing is run");
    await p.waitForFunction(() => document.querySelector("#fxkb").value === "usb:373B:10A7");
    ok(true, "the plugged-in keyboard is picked by itself (373B:10A7)");
    await p.waitForTimeout(500);
    const sentBefore = (await p.evaluate(() => window.__sent)).length;
    const savedBefore = (await p.evaluate(() => window.__saved || [])).length;
    await choose(p, "#fxpick", S("MAD68R_Updater.exe"));
    await p.waitForFunction(() => /Found 1 firmware image/.test(document.querySelector("#fxstatus").textContent));
    const r = await results(p);
    ok(/Found 1 firmware image: ?1\. MadLions program for an Artery AT32F405, 36 KB, version 1\.03, made for 373B:10A7 \(your keyboard\)\./.test(r), "plain words: MadLions program, AT32F405, 36 KB, 1.03, made for 373B:10A7 (your keyboard): " + r.slice(0, 200));
    ok(/Found in MAD68R_Updater\.exe > data after the program > firmware\/MAD68R\.bin/.test(r) && /SHA-256 [0-9a-f]{64}/.test(r), "says where it was found, and its SHA-256");
    ok(/Nothing in it was run/.test(await status(p)), "status: nothing in it was run");
    await p.click("#fxresults button[data-save='0']");
    await p.waitForFunction(() => /Saved .*\.bin in C:/.test(document.querySelector("#fxstatus").textContent));
    const saved = await p.evaluate(() => window.__saved);
    ok(saved.length === savedBefore + 1 && saved.at(-1).kind === "stock" && /^MadLions-373B-10A7-v1\.03-[0-9a-f]{8}\.bin$/.test(saved.at(-1).name) && saved.at(-1).size === 18 + 0x9000, "Save: Documents\\Soul HE\\stock-backup, the whole MadLions file: " + saved.at(-1).name);
    await p.click("#fxresults button[data-stock='0']");
    await p.waitForFunction(() => /Kept as the stock copy of the MADLIONS MAD68 R/.test(document.querySelector("#fxstatus").textContent));
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-cf-stock-1-4263")));
    ok(kept && kept.version === "1.03" && kept.size === 18 + 0x9000 && kept.from === "the maker's updater" && /^[0-9a-f]{64}$/.test(kept.sha), "kept as the MAD68 R's stock copy, as a server copy is kept (localStorage soulhe-cf-stock-1-4263)");
    ok((await p.evaluate(() => window.__saved)).some((x) => x.name === "MadLions-10A7-stock-1.03.bin"), "and in Documents under the stock copy's own name");
    await p.waitForFunction(() => [...document.querySelectorAll("#devs .dev")].some((d) => /stock firmware 1\.03 is saved/.test(d.textContent)), null, { timeout: 15000 });
    ok(true, "the MAD68 R card now says its stock firmware is saved (no-case install offered)");
    const sent = await p.evaluate(() => window.__sent);
    ok(!sent.slice(sentBefore).some((s) => s === "report" || s === "feature"), "nothing was sent to the keyboard by the finder: " + sent.slice(sentBefore).join(","));
    // two files at once: firmware that is no no-case keyboard's gets Save only
    await choose(p, "#fxpick", [S("rsrc_updater.exe"), S("hex_in_exe.exe")]);
    await p.waitForFunction(() => /Found 2 firmware images in 2 files/.test(document.querySelector("#fxstatus").textContent));
    const r2 = await results(p);
    ok(/Program from an Intel HEX file for an STM32F1-style chip, 8 KB, version 3\.2, made for 0483:5750\./.test(r2) && /Program for an Artery AT32 F4-class chip, 16 KB, made for 3434:0B60\./.test(r2), "two files at once: an RCDATA program and a HEX in a program's data: " + r2.slice(0, 300));
    ok(/resource FWENC\/KEYBOARD: this part is encrypted or scrambled \(96 KB\)\. Soul HE can't read it\./.test(r2) && /signed by its maker/.test(r2), "the encrypted resource is said plainly; the signed program noted");
    ok(!/stock copy/.test(r2), "no stock-copy button for firmware that is not a no-case keyboard's");
    await (await p.$("#fxcard")).screenshot({ path: "/tmp/ui-fwextract-desktop.png" });
    ok(p.errs.length === 0, "no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // B. plain browser, nothing plugged in
  {
    const p = await page({ desktop: false, plugged: false });
    await choose(p, "#fxpick", S("ID_2949_RY5088_AKKO_M1V5_TMR_V407.zip"));
    await p.waitForFunction(() => /Found 1 firmware image/.test(document.querySelector("#fxstatus").textContent));
    let r = await results(p);
    ok(/1\. RongYuan program \(with the maker's bootloader\) for an Artery AT32F405, 125 KB, version 407\./.test(r), "RongYuan x1 in a zip: plain words: " + r.slice(0, 160));
    ok(/Use as this keyboard's stock copy \(MonsGeek M1 V5 TMR\)/.test(r), "offered as the stock copy of model 2949 (named in the package)");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#fxresults button[data-save='0']")]);
    ok(/^RongYuan-2949-v407-[0-9a-f]{8}\.bin$/.test(dl.suggestedFilename()), "Save in a browser: a download " + dl.suggestedFilename());
    await p.click("#fxresults button[data-stock='0']");
    await p.waitForFunction(() => /Kept as the stock copy of the MonsGeek M1 V5 TMR/.test(document.querySelector("#fxstatus").textContent));
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-cf-stock-2-2949")));
    ok(kept && kept.matchedBy === "the package's name" && kept.from === "the maker's update file" && kept.devId === 2949 && kept.version === "v407" && kept.size < 0x23000, "kept like ryImport keeps it: matched by the package's name, the part from 0x08005000 only");
    // picking another RongYuan model does not move it: the package names 2949
    await p.selectOption("#fxkb", "ry:2307");
    ok(/MonsGeek M1 V5 TMR/.test(await results(p)), "the package's own model number wins over the one picked");

    await choose(p, "#fxpick", [S("encrypted_update.zip"), S("bomb.zip"), S("bomb_lie.zip"), S("tools.7z"), S("deep.zip")]);
    await p.waitForFunction(() => /No firmware image found in 5 files/.test(document.querySelector("#fxstatus").textContent), null, { timeout: 30000 });
    r = await results(p);
    ok(/update\.bin: this part is encrypted or scrambled \(128 KB\)\. Soul HE can't read it\./.test(r), "encrypted file: said plainly, nothing tried");
    ok(/big\.bin: It would unpack to more than 64 MB/.test(r) && /small\.bin: It unpacks to more than it says it does \(a zip bomb/.test(r), "both zip bombs refused, in plain words");
    ok(/A 7-Zip archive: Soul HE does not open those/.test(r) && /packed inside too many other files/.test(r), "7-Zip and a too-deep zip said plainly");

    await choose(p, "#fxfolder", path.join(dir, "updaters"));
    await p.waitForFunction(() => /firmware images? in \d+ files/.test(document.querySelector("#fxstatus").textContent), null, { timeout: 60000 });
    const st = await status(p);
    const n = +/Found (\d+) firmware/.exec(st)?.[1];
    ok(n === 11 && / in 15 files/.test(st), "a whole folder: 11 firmware images in 15 files: " + st);
    r = await results(p);
    ok(/NuPhy program for an Artery AT32F405, 112 KB, made for 19F5:6120/.test(r) && /Bytech \(BY\) program/.test(r) && /RISC-V program for a RISC-V chip \(WCH style\)/.test(r) && /S-record file/.test(r), "NuPhy, Bytech, RISC-V and S-record images named");
    await (await p.$("#fxcard")).screenshot({ path: "/tmp/ui-fwextract-folder.png" });
    ok(p.errs.length === 0, "no page errors " + JSON.stringify(p.errs));
    await p.close();
  }
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();
