// The program's "Your keyboard" page end to end, with pretend USB devices:
// a stock MAD68 HE Limited -> the MadLions updater -> the Soul firmware.
// usage: node install_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
const mock = () => {
  const listeners = { connect: [], disconnect: [] };
  const devices = [];
  const flash = new Uint8Array(0x60000).fill(0xff);
  const log = [];
  window.__flash = flash; window.__log = log;
  class Dev {
    constructor(vid, pid, name, pages, onReport) {
      Object.assign(this, { vendorId: vid, productId: pid, productName: name, opened: false, onReport, ls: [] });
      this.collections = pages.map((p) => ({ usagePage: p, usage: 1 }));
    }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    reply(bytes) { const data = new DataView(new Uint8Array(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  const add = (d) => { devices.push(d); listeners.connect.forEach((f) => f({ device: d })); };
  const remove = (d) => { devices.splice(devices.indexOf(d), 1); listeners.disconnect.forEach((f) => f({ device: d })); };
  let erased = false;
  const updater = new Dev(0x373b, 0x2027, "MadLions updater", [0xff], async (d, p) => {
    let acc = 0; for (let i = 0; i < 63; i++) acc |= p[i];
    if (p[0] !== 0xaa || acc !== p[63]) return;
    log.push(p[1]);
    if (p[1] === 0x02) erased = true;
    if (p[1] === 0x03) {
      const addr = ((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0;
      if (!erased) return;
      flash.set(p.subarray(9, 9 + p[7]), addr - 0x08020000);
    }
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63];
    d.reply(r);
    if (p[1] === 0x96) setTimeout(async () => {
      remove(updater);
      const { fakeKeyboard } = await import("/fake.mjs");
      const fk = fakeKeyboard();
      add(new Dev(0x1209, 0x0001, "Soul 68 HE", [0xffab], async (dd, q) => {
        if (q[0] === window.__hold) { window.__hold = null; window.__held = true; await new Promise((r) => { window.__go = r; }); }   // this one's answer waits for __go()
        dd.reply(await fk(q));
      }));
    }, 300);
  });
  let fs = null;
  const stock = new Dev(0x373b, 0x105c, "MAD68 HE", [0x01, 0xff60], async (d, p) => {
    if (p[0] === 0x96 && p[3] === 0x98) {
      log.push("iap:" + [...p.slice(0, 4)].map((x) => x.toString(16)).join(" "));
      setTimeout(() => { remove(stock); add(updater); }, 400);
      return;
    }
    if (p[0] === 0x03 || p[0] === 0x05 || p[0] === 0x07 || p[0] === 0x09 || p[0] === 0x0a || p[0] === 0x13) window.__stockWrites = (window.__stockWrites || 0) + 1;
    fs ??= (await import("/fake_stock.mjs")).fakeStock();
    d.reply(fs(p));
  });
  devices.push(stock);
  // the same keyboard again, or another one that already waits in update mode
  window.__twin = (pid, page) => { const d = new Dev(0x373b, pid, "twin", [page], async () => { log.push("twin"); }); add(d); return () => remove(d); };
  devices.push(new Dev(0x046d, 0xc08b, "Some mouse", [0xff00], async () => {}));
  devices.push(new Dev(0x373b, 0x1053, "MAD60 HE", [0x01], async () => {}));
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => [...devices],
    requestDevice: async () => [],
    addEventListener: (t, f) => listeners[t] && listeners[t].push(f),
  } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    downloadStock: async (...a) => (window.__dl = a, { folder: "C:\\Users\\you\\Documents\\Soul HE\\stock-backup", files: ["Mad68_list_v1.01.bin"] }),
    openCatcher: async (url) => { window.__catchUrl = url; window.__catcherCb({ type: "opened", url, folder: "C:\\Users\\you\\Documents\\Soul HE\\caught-firmware\\hub.f.gg" }); },
    onCatcher: (cb) => { window.__catcherCb = cb; },
    readSaved: async () => {
      const image = new Uint8Array(1024);
      const dv = new DataView(image.buffer);
      dv.setUint32(0, 0x2001ffe0, true); dv.setUint32(4, 0x08020101, true);
      const b = new Uint8Array(14 + image.length + 4), hv = new DataView(b.buffer);
      hv.setUint16(0, 0x373b); hv.setUint16(2, 0x105c); hv.setUint16(4, 0x373b); hv.setUint16(6, 0x2027);
      b[8] = 1; b[9] = 1; hv.setUint32(10, image.length); b.set(image, 14);
      let s = 0; for (const x of image) s = (s + x) >>> 0;
      hv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
      return b;
    },
    saveInfo: async (name, text) => { window.__info = { name, text }; return "C:\\Users\\you\\Documents\\Soul HE\\keyboard-info\\" + name; },
    saveSettings: async (name, text) => { window.__savedSettings = { name, text }; return "C:\\Users\\you\\Documents\\Soul HE\\settings-backup\\" + name; },
  };
  window.confirm = () => true;
};
(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 900 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForSelector("#devs .dev");
  const devs = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/MAD68 HE Limited/.test(devs) && /Supported/.test(devs) && !/mouse/i.test(devs), "finds the stock MAD68 HE Limited, says it is supported, ignores the mouse");
  ok(await p.isHidden("#settings"), "settings stay hidden until a Soul keyboard is connected");
  await p.click("text=Save its stock firmware");
  await p.waitForTimeout(200);
  ok(await p.evaluate(() => window.__dl && window.__dl[1] === 0x201f && /MAD60 HE/.test(window.__dl[2])), "a not-yet-supported MadLions board can save its stock firmware too: " + JSON.stringify(await p.evaluate(() => window.__dl)));
  await p.waitForSelector(".stockset ul", { timeout: 10000 });
  const card = (await p.textContent(".stockset")).replace(/\s+/g, " ");
  console.log("     card:", card);
  ok(/Actuation: 1.20 mm on 64 keys, 0.40 mm on W A S D/.test(card) && /Rapid Trigger on W A S D \(press 0.15 mm, let go 0.10 mm\)/.test(card), "reads the stock actuation and Rapid Trigger per key");
  ok(/top 0.08 mm, bottom 0.15 mm/.test(card) && /A \+ D \(last input wins\)/.test(card) && /W \+ S \(deeper key wins\)/.test(card), "reads the stock dead zones and SOCD pairs");
  ok(/Caps → Ctrl/.test(card), "reads the stock keymap (Caps Lock made Ctrl)");
  ok(await p.evaluate(() => /madlions-settings-.*\.json/.test(window.__savedSettings?.name || "")), "keeps a copy as a file in Documents");
  ok(await p.evaluate(() => !window.__stockWrites), "reading sent nothing that writes to the stock firmware");
  await p.click(".dev.ready >> text=Save keyboard info");
  await p.waitForFunction(() => window.__info);
  const info = await p.evaluate(() => window.__info.text);
  console.log(info.split("\n").map((l) => "     | " + l).join("\n"));
  ok(/Normal:\s+VID_373B&PID_105C/.test(info) && /Update mode:\s+VID_373B&PID_2027/.test(info), "keyboard info file has the normal and update-mode USB IDs");
  ok(/keyboard-info-VID_373B-PID_105C-.*\.txt/.test(await p.evaluate(() => window.__info.name)), "saved as a .txt file named after the keyboard");
  ok(/Actuation: 1.20 mm/.test(info) && /settings format 9/.test(info), "it also lists the stock firmware's settings");
  await p.screenshot({ path: "/tmp/ui-found.png" });
  ok(!(await p.$("text=Install Soul 68 HE 2.19")), "Install stays off until the stock firmware is kept");
  await p.click("text=Save the stock firmware first");
  await p.waitForSelector("text=Install Soul 68 HE 2.19");
  ok(/Saved 1 stock file/.test(await p.textContent("#status")), "stock backup button reports where it saved");
  ok(await p.evaluate(() => !!localStorage.getItem("soulhe-stock-file-4188")), "the saved stock file is kept in the program");
  ok(/Supported now: MADLIONS MAD68 HE Limited/.test(await p.textContent("#caught")), "the saved stock file is checked straight away");
  await p.setInputFiles("#checkfile", process.env.STOCK_105C || "/mnt/project-files/madlions-68he/stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin");
  await p.waitForFunction(() => document.querySelectorAll("#caught .dev").length >= 2);
  const chk = (await p.textContent("#caught .dev")).replace(/\s+/g, " ");
  ok(/Supported now/.test(chk) && /VID_373B&PID_2027/.test(chk) && /APM32F405/.test(chk), "Check a firmware file reads the IDs and chip from the file: " + chk.slice(0, 120));
  ok(await p.isVisible("#catchopen"), "the program shows the firmware catcher");
  await p.click("#catchopen");
  ok(await p.evaluate(() => window.__catchUrl === "https://hub.f.gg/"), "it opens the MadLions updater page in the catcher");
  await p.evaluate(async () => {
    const b = new Uint8Array(await (await fetch("/firmware/Soul68HE-v2.19.bin")).arrayBuffer());
    b[3] = 0x53; b[7] = 0x1f; b[5] = 0x20;   // pretend it is the MAD60 HE's file (373B:1053, update mode 201F)
    let sum = 0; const len = (b[10] << 24) | (b[11] << 16) | (b[12] << 8) | b[13];
    window.__catcherCb({ type: "caught", folder: "x", item: { name: "Mad60_list_v1.02.bin", size: b.length, bytes: b } });
  });
  const c2 = (await p.textContent("#caught .dev")).replace(/\s+/g, " ");
  ok(/Mad60_list_v1.02.bin/.test(c2) && /Usable: same chip/.test(c2) && /MAD60 HE/.test(c2), "a caught MAD60 HE file gets the verdict Usable: " + c2.slice(0, 140));
  for (const [pid, page, what] of [[0x2027, 0xff, "another keyboard waiting in update mode"], [0x105c, 0xff60, "two of the same keyboard"]]) {
    await p.evaluate(([a, b]) => { window.__gone = window.__twin(a, b); }, [pid, page]); await p.waitForTimeout(500);
    await p.evaluate(() => { document.querySelector("#status").textContent = ""; });   // not the last round's words
    await p.locator("text=Install Soul 68 HE 2.19").first().click();
    await p.waitForFunction(() => /Unplug (it|the other one)/.test(document.querySelector("#status").textContent));
    ok(await p.evaluate(() => !window.__log.length), `${what}: nothing is sent to either`);
    await p.evaluate(() => window.__gone()); await p.waitForTimeout(500);
  }
  await p.click("text=Install Soul 68 HE 2.19");
  await p.waitForSelector("#flashbox:not(.hidden)");
  await p.waitForTimeout(600);
  await p.screenshot({ path: "/tmp/ui-flashing.png" });
  await p.waitForSelector("#settings:not(.hidden)", { state: "attached", timeout: 60000 });
  await p.waitForTimeout(800);
  const st = await p.textContent("#status");
  ok(/Done: firmware 2.19/.test(st) || /Connected/.test(st), "install finished: " + st);
  const same = await p.evaluate(async () => {
    const f = new Uint8Array(await (await fetch("/firmware/Soul68HE-v2.19.bin")).arrayBuffer());
    const n = (f[10] << 24) | (f[11] << 16) | (f[12] << 8) | f[13];
    const img = f.subarray(14, 14 + n);
    return img.every((x, i) => x === window.__flash[i]);
  });
  ok(same, "the pretend updater received exactly the bundled image");
  const log = await p.evaluate(() => window.__log);
  ok(log[0] === "iap:96 96 96 98" && log[1] === 1 && log[2] === 2 && log.at(-1) === 0x96, "stock -> updater packet, then AA 01, AA 02, data, AA 96");
  const devs2 = (await p.textContent("#devs")).replace(/\s+/g, " ");
  ok(/Soul firmware is on it/.test(devs2), "after install the page shows the Soul firmware and its settings");
  await p.evaluate(() => { window.__info = null; });
  await p.click(".dev:has-text(\"Soul firmware is on it\") >> text=Save keyboard info");
  await p.waitForFunction(() => window.__info);
  const info2 = await p.evaluate(() => window.__info.text);
  ok(/Update mode:\s+VID_373B&PID_2027\s+\(seen by this program/.test(info2) && /Now \(Soul firmware\):\s+VID_1209&PID_0001/.test(info2), "after the install the info file shows the update-mode ID as really seen");
  await p.waitForSelector("#importbox:not(.hidden)");
  ok(/Bring them across to profile 1/.test(await p.textContent("#importgo")), "after install it offers to bring the MadLions settings across");
  await (await p.$("#importbox")).screenshot({ path: "/tmp/ui-import.png" });
  const onnow = async () => (await p.textContent("#onnow")).replace(/\s+/g, " ");
  const before = await onnow();
  await p.click("#importgo");
  await p.waitForFunction(() => /Done: profile 1/.test(document.querySelector("#importresult").textContent));
  const after = await onnow();
  console.log("     after:", after);
  ok(/Rapid Trigger\s*4 of 68 keys/.test(after), "Rapid Trigger now only on the 4 keys it was on in MadLions");
  ok(/A\/D: last key pressed wins/.test(after) && /W\/S: deeper key wins/.test(after), "both SOCD pairs came across");
  ok(/Dead zones\s*every key/.test(after), "dead zones came across");
  await p.click('.tabs button[data-tab="keys"]');
  const caps = await p.$$eval(".k", (els) => els[30].textContent);
  ok(/Ctrl/.test(caps), "Caps Lock is Ctrl on the keyboard picture: " + caps);
  await p.click('.tabs button[data-tab="board"]'); await p.click('.subtabs button[data-tab="home"]');
  await p.click("#importundo");
  await p.waitForFunction(() => /Undone/.test(document.querySelector("#importresult").textContent));
  ok((await onnow()) === before, "Undo puts every setting back");
  // Undo takes its turn: a save or another profile pressed while it writes comes after it, whole
  const SET_ACT = 131, prof = async (n) => { await p.click(`#profseg [data-prof="${n - 1}"]`); await p.waitForFunction((n) => new RegExp(`Showing profile ${n}`).test(document.querySelector("#status").textContent), n); };
  const says = (re) => p.waitForFunction((re) => new RegExp(re).test(document.querySelector("#status").textContent), re.source, { timeout: 8000 }).catch(async () => console.log("     status: " + await p.textContent("#status")));
  const undoAnd = async (press) => {
    await p.evaluate(() => document.querySelector("#importagain").click());
    await p.evaluate(() => document.querySelector("#importgo").click());
    await p.waitForFunction(() => /Done: profile 1/.test(document.querySelector("#importresult").textContent));
    await p.evaluate((c) => { window.__held = false; window.__hold = c; document.querySelector("#importundo").click(); }, SET_ACT);
    await p.waitForFunction(() => window.__held);
    await p.evaluate((s) => document.querySelector(s).click(), press);
    await p.waitForTimeout(200);
    await p.evaluate(() => window.__go());
    await p.waitForFunction(() => /Undone/.test(document.querySelector("#importresult").textContent));
  };
  await prof(2); const two = await onnow(); await prof(1);
  await p.evaluate(() => document.querySelector("#presettype").click());
  await says(/Typing setup in profile 1/);
  const typing = await onnow();
  await p.evaluate(() => document.querySelector("#presetundo").click());
  await says(/undone/);
  await undoAnd("#presettype");
  await says(/Typing setup in profile 1/);
  await prof(2); await prof(1);   // read again from the keyboard
  ok(typing !== before && (await onnow()) === typing, "a quick setup pressed while Undo writes: whole, after it");
  await p.evaluate(() => document.querySelector("#presetundo").click());
  await says(/undone/);
  ok((await onnow()) === before, "and its own Undo goes back to what the first Undo had put back");
  await undoAnd('#profseg [data-prof="1"]');
  await says(/Showing profile 2/);
  ok((await onnow()) === two && (await p.$eval("#profile", (e) => e.value)) === "1", "another profile pressed while Undo writes: shown, with its own settings");
  await prof(1);
  ok((await onnow()) === before, "and Undo is whole on the first one");
  await p.screenshot({ path: "/tmp/ui-done.png", fullPage: false });
  ok(!errs.length, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
