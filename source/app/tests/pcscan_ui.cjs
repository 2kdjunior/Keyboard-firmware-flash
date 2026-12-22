// "Search this PC for my keyboard's firmware" (app/pcscanui.mjs) with a
// pretend program (fake IPC: scanPc / pickScanFolder / onPcScan). The images
// it "finds" are real finder results on made-up files (make_fx_samples.py
// and a made-up program in this file): no vendor firmware.
//  A. MAD68 R plugged in: Search, an added folder, progress, two images (one
//     from a driver's download cache, with its address), the plugged-in
//     match, the same image in a second place, Save, Use as this keyboard's
//     stock copy (kept exactly as the finder card keeps it), Stop.
//  B. Attack Shark X68 HE plugged in, nothing found: the next steps in order,
//     and no promise of a copy from RongYuan's server (models 2270, 2472,
//     2902 have none); once the card reads model 2472 it says so; a model the
//     server has (2268) is pointed at Get the stock firmware.
//  C. Nothing plugged in: the RongYuan step is general.
//  D. A browser tab: one line saying it needs the program.
//  E. Nothing here talks to a keyboard.
// usage: cd app && PORT=8783 python3 run.py &   then   PORT=8783 node tests/pcscan_ui.cjs
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const PORT = process.env.PORT || 8783;

const mock = ({ desktop, plugged }) => {
  window.__calls = []; window.__saved = []; window.__sent = [];
  const mk = ([vendorId, productId, productName]) => ({ vendorId, productId, productName, opened: false,
    collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff60, usage: 0x61 }, { usagePage: 0xffff, usage: 2 }],
    open: async function () { this.opened = true; window.__sent.push("open"); }, close: async () => {}, addEventListener() {},
    sendReport: async () => window.__sent.push("report"), sendFeatureReport: async () => window.__sent.push("feature"),
    receiveFeatureReport: async () => { window.__sent.push("getfeature"); return new DataView(new ArrayBuffer(64)); } });
  const devices = (plugged || []).map(mk);
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => devices, requestDevice: async () => [], addEventListener() {} } });
  window.confirm = () => true;
  if (!desktop) return;
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveSettings: async () => "C:\\x", saveInfo: async () => "C:\\x", openCatcher: async () => {}, onCatcher() {},
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    scanPc: async (on, extra) => {
      window.__calls.push(["scan", on, extra]);
      if (!on) { setTimeout(() => window.__pcs({ type: "done", reason: "stopped", files: 40, cacheEntries: 3, seconds: 2, big: 0 }), 5); return { ok: true }; }
      return { ok: true, roots: [extra && { label: "The folder you picked", path: extra, kind: "picked" }, { label: "Attack Shark Driver (iot_driver): AppData\\Roaming\\iot_driver", path: "C:\\Users\\you\\AppData\\Roaming\\iot_driver", kind: "app" },
        { label: "Temp", path: "C:\\Users\\you\\AppData\\Local\\Temp", kind: "temp" }, { label: "Downloads", path: "C:\\Users\\you\\Downloads", kind: "downloads" }].filter(Boolean) };
    },
    pickScanFolder: async () => { window.__calls.push(["pick"]); return { folder: "D:\\Drivers\\X68HE" }; },
    onPcScan: (cb) => { window.__pcs = cb; },
  };
};

// A made-up program with a USB descriptor 3151:502D (as in desktop/tests/pcscan_check.js)
function program(seed) {
  const a = Buffer.alloc(0x4000);
  for (let i = 0x200; i < a.length; i += 2) a.writeUInt16LE(0xbf00, i);
  a.writeUInt32LE(0x20018000, 0); a.writeUInt32LE(0x08000211, 4);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) a.writeUInt32LE(i === 13 ? 0 : 0x08000201, i * 4);
  a.writeUInt16LE(0xb510, 0x200); a.writeUInt16LE(0xb510, 0x210);
  Buffer.from([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40, 0x51, 0x31, 0x2d, 0x50, 0x00, 0x01, 0x01, 0x02, 0x03, 0x01]).copy(a, 0x500);
  let x = seed;
  for (let i = 0x1000; i < 0x1800; i++) { x = (x * 1103515245 + 12345) >>> 0; a[i] = x >>> 24; }
  return a;
}

(async () => {
  let fails = 0, n = 0;
  const ok = (c, m) => { n++; if (!c) { console.log("FAIL", m); fails++; } else console.log("ok  ", m); };
  const fx = await import(path.join(__dirname, "..", "fwextract.mjs"));
  const crypto = require("crypto");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcscan-ui-"));
  execFileSync("python3", ["-I", path.join(__dirname, "make_fx_samples.py"), dir]);
  // what desktop/pcscan.js sends for an image (arrays for the page)
  const item = (bytes, name, place) => {
    const r = fx.extractFile(new Uint8Array(bytes), name), im = r.images[0];
    const file = im.file || im.bytes;
    return { sha256: crypto.createHash("sha256").update(file).digest("hex"), kind: im.kind, base: im.base, size: im.size, arch: im.arch, usb: im.usb, versions: im.versions,
      sizeGuess: im.sizeGuess, signed: im.signed, extra: im.extra, hints: r.hints, fileName: name, bytes: Array.from(im.bytes), file: im.file === im.bytes ? null : Array.from(file), place, also: [] };
  };
  const mad = item(fs.readFileSync(path.join(dir, "MAD68R_Updater.exe")), "MAD68R_Updater.exe", { root: "Downloads", kind: "downloads", path: "C:\\Users\\you\\Downloads\\MAD68R_Updater.exe", where: "MAD68R_Updater.exe > data after the program > firmware/MAD68R.bin" });
  const cached = item(program(1), "X68HE_v1.bin", { root: "Attack Shark Driver (iot_driver): AppData\\Roaming\\iot_driver", kind: "app", path: "C:\\Users\\you\\AppData\\Roaming\\iot_driver\\Cache\\Cache_Data", url: "https://drv.example/fw/X68HE_v1.bin", cached: true, encoding: "br", where: "X68HE_v1.bin" });

  const b = await chromium.launch();
  const open = async (opts) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 }, acceptDownloads: true });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(mock, opts);
    await p.goto(`http://127.0.0.1:${PORT}/`);
    await p.waitForSelector("#pcstitle", { state: "attached" });
    await p.evaluate(() => { document.getElementById("moreways").open = true; document.getElementById("otherways").open = true; document.getElementById("getfw").open = true; });
    await p.waitForTimeout(400);
    return p;
  };
  const text = async (p, sel) => (await p.textContent(sel)).replace(/\s+/g, " ");

  // A. MAD68 R plugged in
  {
    const p = await open({ desktop: true, plugged: [[0x373b, 0x10a7, "MADLIONS MAD68 R"]] });
    const sentBefore = (await p.evaluate(() => window.__sent)).length;
    ok(/Search this PC for my keyboard's firmware/.test(await text(p, "#pcscan")) && /Nothing is uploaded, run or sent to the keyboard/.test(await text(p, "#pcscan")), "the card: its title, and that nothing is uploaded, run or sent");
    const order = await p.evaluate(() => { const a = document.getElementById("pcscanbox"), g = document.getElementById("getstockbox"); return !!(a.compareDocumentPosition(g) & 4); });
    ok(order, "it sits under Get any keyboard's firmware file, before the updater watcher and the USB recording");
    ok(/sign-ins, cookies, saved passwords, history or browser storage/.test(await text(p, "#pcswhat")) && /64 MB/.test(await text(p, "#pcswhat")), "what it never reads, and its limits, in plain words");
    ok(await p.isEnabled("#pcsgo") && !(await p.isEnabled("#pcsstop")), "Search on, Stop off");
    await p.click("#pcsfolder");
    ok(/Also searching: X68HE/.test(await text(p, "#pcsfolder")), "a folder can be added");
    await p.click("#pcsgo");
    await p.waitForFunction(() => /Searching 4 places/.test(document.getElementById("pcsstate").textContent));
    ok((await p.evaluate(() => window.__calls)).some((c) => c[0] === "scan" && c[1] === true && c[2] === "D:\\Drivers\\X68HE"), "Search asks the program, with the added folder");
    ok(!(await p.isEnabled("#pcsgo")) && await p.isEnabled("#pcsstop") && await p.isVisible("#pcsbar"), "while searching: Stop on, a progress bar");
    await p.evaluate(() => window.__pcs({ type: "progress", files: 12, cacheEntries: 3, found: 0, place: "C:\\x", root: 1, roots: 4, seconds: 1 }));
    ok(/Searching Attack Shark Driver \(iot_driver\): AppData\\Roaming\\iot_driver \(place 2 of 4\)… 12 files and 3 cached downloads looked at/.test(await text(p, "#pcsstate")), "progress: which place, how many files: " + await text(p, "#pcsstate"));
    await p.evaluate(([a, c]) => { window.__pcs({ type: "found", item: c }); window.__pcs({ type: "found", item: a }); }, [mad, cached]);
    await p.waitForSelector("#pcslist .dev:nth-child(2)");
    const cards = await p.$$eval("#pcslist .dev", (ds) => ds.map((d) => ({ cls: d.className, t: d.textContent.replace(/\s+/g, " ") })));
    ok(/Program for an? .*16 KB\./.test(cards[0].t) && /Downloaded by Attack Shark Driver \(iot_driver\) from https:\/\/drv\.example\/fw\/X68HE_v1\.bin \(kept in its download cache, C:\\Users\\you\\AppData\\Roaming\\iot_driver\\Cache\\Cache_Data\)/.test(cards[0].t), "a cached image: what it is, and the address it was downloaded from: " + cards[0].t.slice(0, 260));
    ok(/It is for 3151:502D, not the keyboard plugged in\./.test(cards[0].t) && /family/.test(cards[0].cls), "it is not for the MAD68 R plugged in, and says so");
    ok(/MadLions program for an Artery AT32F405, 36 KB, version 1\.03\./.test(cards[1].t) && /It is for the keyboard plugged in \(373B:10A7\)\./.test(cards[1].t) && /ready/.test(cards[1].cls), "the MadLions image: plain words, and it matches the keyboard plugged in");
    ok(/Found in Downloads: C:\\Users\\you\\Downloads\\MAD68R_Updater\.exe \(data after the program > firmware\/MAD68R\.bin\)/.test(cards[1].t) && /SHA-256 [0-9a-f]{64}/.test(cards[1].t), "where it was: the file and the part inside it");
    ok(!/stock copy/.test(cards[0].t) && /Use as this keyboard's stock copy \(MADLIONS MAD68 R\)/.test(cards[1].t), "Use as this keyboard's stock copy only where it can be one");
    await p.evaluate((s) => window.__pcs({ type: "again", sha256: s, place: { root: "Temp", kind: "temp", path: "C:\\Users\\you\\AppData\\Local\\Temp\\upd\\fw.tmp", where: "fw.tmp" } }), mad.sha256);
    ok(/Also in: C:\\Users\\you\\AppData\\Local\\Temp\\upd\\fw\.tmp\./.test(await text(p, "#pcslist .dev:nth-child(2)")), "the same image in a second place: listed once, both places");
    await p.click("#pcslist .dev:nth-child(2) .pcssave");
    await p.waitForFunction(() => window.__saved.length === 1);
    const s1 = await p.evaluate(() => window.__saved[0]);
    ok(s1.kind === "stock" && /^MadLions-373B-10A7-v1\.03-[0-9a-f]{8}\.bin$/.test(s1.name) && s1.size === 18 + 0x9000, "Save: the whole MadLions file into stock-backup: " + s1.name);
    ok(/Saved as C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\MadLions/.test(await text(p, "#pcslist .dev:nth-child(2) .pcsmsg")), "it says where it was saved");
    await p.click("#pcslist .dev:nth-child(2) .pcsstock");
    await p.waitForFunction(() => /Kept as the stock copy of the MADLIONS MAD68 R/.test(document.querySelector("#pcslist .dev:nth-child(2) .pcsmsg").textContent));
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-cf-stock-1-4263")));
    ok(kept && kept.version === "1.03" && kept.size === 18 + 0x9000 && /^[0-9a-f]{64}$/.test(kept.sha) && (await p.evaluate(() => window.__saved)).some((x) => x.name === "MadLions-10A7-stock-1.03.bin"), "Use as this keyboard's stock copy: kept the same way the finder card keeps it (keepStock)");
    await p.waitForFunction(() => [...document.querySelectorAll("#devs .dev")].some((d) => /stock firmware 1\.03 is saved/.test(d.textContent)), null, { timeout: 15000 });
    ok(true, "the MAD68 R's own card now has its stock copy");
    await p.click("#pcsstop");
    await p.waitForFunction(() => /^Stopped\./.test(document.getElementById("pcsstate").textContent));
    ok((await p.evaluate(() => window.__calls)).some((c) => c[0] === "scan" && c[1] === false), "Stop asks the program to stop");
    ok(/Stopped\. Looked at 40 files and 3 cached downloads in 2 s\. Found 2 firmware images\. Nothing was uploaded, run or sent to the keyboard\./.test(await text(p, "#pcsstate")) && await p.isEnabled("#pcsgo") && await p.isHidden("#pcsbar"), "after Stop: what was looked at, what was found; Search on again");
    ok(!(await p.$("#pcssteps")), "no next steps when something was found");
    const sent = await p.evaluate(() => window.__sent);
    ok(!sent.slice(sentBefore).some((s) => s === "report" || s === "feature"), "nothing was sent to the keyboard: " + sent.slice(sentBefore).join(","));
    await (await p.$("#pcscan")).screenshot({ path: "/tmp/ui-pcscan-found.png" });
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await p.close();
  }

  // B. Attack Shark X68 HE plugged in, nothing found
  {
    const p = await open({ desktop: true, plugged: [[0x3151, 0x502d, "X68HE"]] });
    await p.click("#pcsgo");
    await p.waitForFunction(() => /Searching/.test(document.getElementById("pcsstate").textContent));
    await p.evaluate(() => window.__pcs({ type: "done", reason: "done", files: 812, cacheEntries: 41, seconds: 23, big: 2 }));
    await p.waitForSelector("#pcssteps");
    ok(/^Done\. Looked at 812 files and 41 cached downloads in 23 s\. 2 files over 64 MB skipped\./.test(await text(p, "#pcsstate")), "done: what was looked at, in plain words");
    const lead = await text(p, "#pcsnext > p");
    ok(/No firmware file was found on this PC\. That is usual when the keyboard is already up to date: driver apps only download the firmware during an update/.test(lead), "nothing found: said plainly, and why that is usual");
    let steps = await p.$$eval("#pcssteps li", (li) => li.map((x) => x.textContent));
    ok(steps.length === 4 && /Check which model it is/.test(steps[0]) && /support/.test(steps[1]) && /USB recording/.test(steps[2]) && /recovery mode/.test(steps[3]), "four next steps, in order: model check, the maker's support, a USB recording, recovery mode");
    ok(/AttackShark X68HE \(RongYuan model 2270, 2472, 2902\)\. RongYuan's server has no stock firmware for any of those/.test(steps[0]) && !/Get the stock firmware|server has its stock firmware/.test(steps[0]), "X68 HE: models 2270, 2472, 2902, and no promise of a copy from RongYuan's server: " + steps[0]);
    ok(/ry_upgrade/.test(steps[1]) && /3151:502D/.test(steps[1]) && /Find the firmware in the maker's updater/.test(steps[1]), "support: ask for the offline update file (ry_upgrade), with the keyboard's USB ID");
    ok(/already up to date, there is nothing to record/.test(steps[2]), "a USB recording needs an update to run, said plainly");
    ok(/BOOT pad/.test(steps[3]) && /saves the whole chip/.test(steps[3]), "recovery mode: the whole chip is saved first");
    // the keyboard's card reads its model number
    await p.evaluate(() => window.dispatchEvent(new CustomEvent("soulhe-ry-model", { detail: { vid: 0x3151, pid: 0x502d, devId: 2472, version: "v105" } })));
    await p.waitForFunction(() => /model 2472/.test(document.querySelector("#pcssteps li").textContent));
    steps = await p.$$eval("#pcssteps li", (li) => li.map((x) => x.textContent));
    ok(/Your AttackShark X68HE is RongYuan model 2472\. RongYuan's server has no stock firmware for it, so this way gives nothing\. Go to the next step\./.test(steps[0]), "model 2472 read: no copy on RongYuan's server, go on: " + steps[0]);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent("soulhe-ry-model", { detail: { vid: 0x3151, pid: 0x502d, devId: 2268, version: "v105" } })));
    await p.waitForFunction(() => /model 2268/.test(document.querySelector("#pcssteps li").textContent));
    steps = await p.$$eval("#pcssteps li", (li) => li.map((x) => x.textContent));
    ok(/Your AttackShark X65HE is RongYuan model 2268, and RongYuan's server has its stock firmware\. On its card on the Home page, press Get the stock firmware \(RongYuan's server\)\./.test(steps[0]), "a model the server has (2268): pointed at Get the stock firmware");
    // a RongYuan image found for that keyboard can become its stock copy only when the model allows it
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await (await p.$("#pcscan")).screenshot({ path: "/tmp/ui-pcscan-none.png" });
    await p.close();
  }

  // C. Nothing plugged in
  {
    const p = await open({ desktop: true, plugged: [] });
    await p.click("#pcsgo");
    await p.waitForFunction(() => /Searching/.test(document.getElementById("pcsstate").textContent));
    await p.evaluate(() => window.__pcs({ type: "done", reason: "time", files: 4000, cacheEntries: 0, seconds: 180, big: 0 }));
    await p.waitForSelector("#pcssteps");
    ok(/^Stopped at the time limit\./.test(await text(p, "#pcsstate")), "the time limit is said plainly");
    const s0 = await p.textContent("#pcssteps li");
    ok(/RongYuan-made boards .* press Check which model it is\. The program then asks RongYuan's server by that model number\. The server has stock firmware for \d+ of the \d+ models/.test(s0), "no keyboard plugged in: the RongYuan step is general: " + s0);
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await p.close();
  }

  // D. A browser tab
  {
    const p = await open({ desktop: false, plugged: [] });
    ok(await p.isHidden("#pcsrow") && (await text(p, "#pcsstate")) === "Searching this PC needs the Soul HE program for Windows.", "browser: one line, it needs the program");
    ok(!p.errs.length, "no page errors " + p.errs.join(" | "));
    await p.close();
  }

  // E. Nothing talks to a keyboard or the network
  {
    const src = fs.readFileSync(path.join(__dirname, "..", "pcscanui.mjs"), "utf8");
    ok(!/sendReport|sendFeatureReport|receiveFeatureReport|controlTransfer|requestDevice|navigator\.usb|fetch\(|XMLHttpRequest|WebSocket/.test(src), "pcscanui.mjs: no WebHID sends, no WebUSB, no network");
  }

  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${n - fails} of ${n} checks passed`);
  process.exit(fails ? 1 : 0);
})();
