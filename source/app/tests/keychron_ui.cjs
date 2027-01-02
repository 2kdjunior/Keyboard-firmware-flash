// Keychron / Lemokey HE through ST's ROM update mode (0483:DF11), in the
// program with pretend devices: a pretend STM32F401 (fake_dfu.mjs) holding a
// Keychron Q1 HE ISO's firmware, the Windows program's file access, and a
// Keychron board in normal mode answering A7 02. Nothing reaches hardware.
//  - a DF11 chip is left alone until a Keychron model is picked
//  - a layout that is not the F401's 256 KB is refused before any read
//  - two reads that differ, a locked chip and a chip reading zeros are refused
//  - save twice -> the model is recognised from the copy's USB descriptor ->
//    install (written, read back, started) -> back to stock, also after a reload
//  - "not built yet" when the model's Soul file is missing
//  - the raw-HID chip question (read-only)
//  - two keyboards: a copy of one model never goes on another, and a chip that
//    does not say what it is waits until the other one is unplugged
//  - a write that was cut off goes on after a restart of the program
//  - a chip that has only Soul on it: no promise of a way back to stock
// usage: node keychron_ui.cjs   (app served on 127.0.0.1:$PORT, default 8768)
const SOUL_V = /SOUL_KEYCHRON_VERSION = "([\d.]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "../keychron_models.mjs"), "utf8"))[1];   // the version on the buttons
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const PORT = process.env.PORT || 8768;
const URL0 = `http://127.0.0.1:${PORT}/?boxes`;

const mock = ({ isoB64, damaged }) => {
  const K = 1024;
  // The stock Keychron Q1 HE ISO chip: program, its USB descriptor 3434:0B11, settings in sector 5
  const stock = () => {
    const m = new Uint8Array(256 * K).fill(0xff);
    let x = 777;
    for (let i = 0; i < 0x1a000; i++) { x = (x * 1103515245 + 12345) >>> 0; m[i] = x >>> 24; }
    m.set([0x00, 0x00, 0x01, 0x20, 0x99, 0x01, 0x00, 0x08], 0);
    for (let i = 0x8000; i < 0x8100; i++) m[i] = 0;   // keep the random bytes from making a second descriptor near it
    m.set([0x12, 0x01, 0x00, 0x02, 0, 0, 0, 0x40, 0x34, 0x34, 0x11, 0x0b, 0x01, 0x01, 1, 2, 3, 1], 0x8010);
    for (let i = 0x20000; i < 0x20400; i++) m[i] = i & 0x7f;
    return m;
  };
  // The bundled Q1 HE ISO build: its SHA-256 is the one the page checks.
  // A damaged copy is the same bytes with one bit flipped, so the check refuses it.
  const bundled = Uint8Array.from(atob(isoB64), (c) => c.charCodeAt(0));
  const soul = () => bundled;
  const served = () => { if (!damaged) return bundled; const f = bundled.slice(); f[0x200] ^= 1; return f; };
  // A Soul chip image with no model name in it, for the case where the chip does not say which keyboard it is
  const namelessSoul = () => {
    const f = new Uint8Array(96 * K);
    for (let i = 8; i < f.length; i++) f[i] = (i * 29 + (i >> 8)) & 0x7f;
    f.set([0x00, 0x00, 0x01, 0x20, 0x01, 0x02, 0x00, 0x08], 0);
    f.set([0x12, 0x01, 0x00, 0x02, 0xef, 2, 1, 0x40, 0x09, 0x12, 0x01, 0x00, 0x09, 0x02, 1, 2, 3, 1], 0x4000);
    return f;
  };
  window.__stockChip = stock;
  window.__soulFw = soul;
  const usbL = { connect: [], disconnect: [] };
  const usb = [];
  window.__log = [];
  window.__devs = [];
  window.__addDfu = async (opts = {}) => {
    const { fakeStm32DfuDevice } = await import("/fake_dfu.mjs");
    const dev = fakeStm32DfuDevice({ flash: window.__chip || stock(), ...opts, onLeave: (me) => {
      window.__chip = me.mem; window.__log.push("leave");
      setTimeout(() => { usb.splice(usb.indexOf(me), 1); usbL.disconnect.forEach((f) => f({ device: me })); }, 50);
    } });
    window.__dev = dev; window.__devs.push(dev);
    usb.push(dev); usbL.connect.forEach((f) => f({ device: dev }));
    return true;
  };
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [...usb], requestDevice: async () => usb[0], addEventListener: (t, f) => usbL[t] && usbL[t].push(f) } });
  // A Keychron Q1 HE ANSI in normal mode: its raw HID answers A7 02
  const kc = { vendorId: 0x3434, productId: 0x0b10, productName: "Keychron Q1 HE", opened: false, ls: [],
    collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff60, usage: 0x61 }],
    async open() { this.opened = true; window.__log.push("hid-open"); }, async close() { this.opened = false; },
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }, removeEventListener(t, f) { this.ls = this.ls.filter((g) => g !== f); },
    async sendReport(id, data) {
      const q = new Uint8Array(data); window.__log.push("hid-send:" + [...q.subarray(0, 2)].map((b) => b.toString(16)).join(" "));
      const r = new Uint8Array(32); const mcu = [..."STM32F401"].map((c) => c.charCodeAt(0));
      r.set([0xa7, 0x02, 0, 1, mcu.length, ...mcu, 2, 1, 1]);
      setTimeout(() => this.ls.forEach((f) => f({ data: new DataView(r.buffer), reportId: 0 })), 5);
    } };
  const hidDevs = window.__hidKeychron ? [kc] : [];
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => hidDevs, requestDevice: async () => hidDevs, addEventListener() {} } });
  window.soulDesktop = {
    readBundled: async (rel) => {
      if (rel === "firmware/keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin") return served();
      if (/^firmware\/keychron\//.test(rel)) throw new Error("ENOENT " + rel);
      return new Uint8Array(await (await fetch("/" + rel)).arrayBuffer());
    },
    saveFirmware: async (kind, name, bytes) => { (window.__saved ||= []).push({ kind, name, bytes }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup"; },
    installRecoveryDriver: async (...ids) => { window.__driver = { ids, said: document.querySelector("#kcstatus").textContent }; return { ok: true, code: 0 }; },
    saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = (t) => { (window.__asked ||= []).push(t); return true; };
  // the same Q1 HE as an ANSI: same first sectors, another USB ID (3434:0B10)
  window.__ansiChip = () => { const m = stock(); m[0x801a] = 0x10; return m; };
  // a chip running Soul for a model (Soul's own builds say it: "Keychron Q1 HE ANSI (Soul)")
  window.__soulChip = (name = "") => { const m = new Uint8Array(256 * K).fill(0xff); m.set(namelessSoul()); m.set(new TextEncoder().encode(name ? `${name} (Soul)\0` : ""), 0x5000); return m; };
  window.__is = (dev, want) => dev.mem.length === want.length && dev.mem.every((v, i) => v === want[i]);
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  // desktop/main.js RECOVERY = dfu.mjs ROM_DFU
  {
    const main = fs.readFileSync(path.join(__dirname, "../../desktop/main.js"), "utf8");
    const block = /const RECOVERY = \[([\s\S]*?)\];/.exec(main)[1];
    const ids = [...block.matchAll(/vendorId: 0x([0-9a-f]+), productId: 0x([0-9a-f]+)/gi)].map((m) => `${m[1]}:${m[2]}`.toLowerCase()).sort();
    const { ROM_DFU } = await import(path.join(__dirname, "../dfu.mjs"));
    const want = ROM_DFU.map((r) => `${r.vendorId.toString(16).padStart(4, "0")}:${r.productId.toString(16).padStart(4, "0")}`).sort();
    ok(JSON.stringify(ids) === JSON.stringify(want), `desktop/main.js RECOVERY = the ROM recovery modes in dfu.mjs (${ids.join(", ")})`);
    const drv = fs.readFileSync(path.join(__dirname, "../../desktop/drivers/drivers.txt"), "utf8");
    ok(want.every((w) => new RegExp(`,${w.replace(":", ",")},`, "i").test(drv)), "the Windows driver list covers every one of them");
  }
  const b = await chromium.launch();
  const errs = [];
  const ISO = fs.readFileSync(path.join(__dirname, "../firmware/keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin"));
  const page = async (pre = "", { damaged = false } = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1180, height: 1000 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/ENOENT/.test(m.text())) errs.push(m.text()); });
    if (pre) await p.addInitScript(pre);
    await p.addInitScript(mock, { isoB64: ISO.toString("base64"), damaged });
    await p.goto(URL0);
    await p.waitForSelector("#kcdet", { state: "attached" });
    return p;
  };
  const st = (p) => p.textContent("#kcstatus");
  const card = "#keychronbox .kc-card";
  const click = async (p, text) => p.click(`${card} button:has-text("${text}")`);
  const waitStatus = (p, re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#kcstatus").textContent), re.source, { timeout: 30000 }).catch(async (e) => { throw new Error(`${e.message.split("\n")[0]} waiting for ${re}; status: ${await st(p)}`); });
  // the chip restarts after leave: wait for its card to go before the next one comes
  const gone = (p) => p.waitForFunction(() => !document.querySelector("#keychronbox .kc-card"), null, { timeout: 5000 });
  const reads = (p) => p.evaluate(() => window.__devs.flatMap((d) => d.log).filter((l) => l[0] === "read").length);
  const neverOB = (p) => p.evaluate(() => window.__devs.every((d) => !d.log.some((l) => l[0] === "option-bytes-write" || l[0] === "write-unerased" || (l[0] === "alt" && l[1] !== 0))));

  // 1. A DF11 chip with no Keychron model picked: left alone
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    const t = (await p.textContent(card)).replace(/\s+/g, " ");
    ok(/0483:DF11/.test(t) && /does nothing with it until you pick/.test(t), "update-mode chip shown, with 'pick your model first'");
    ok(!(await p.$(`${card} button:has-text("Save the whole chip")`)), "no Save / Install / Back to stock buttons before a model is picked");
    ok(await p.evaluate(() => !window.__dev.opened && window.__dev.log.length === 0), "the chip was not even opened");
    ok(await p.evaluate(() => document.querySelector("#kcdet").open), "the Keychron box opens by itself when a chip is in update mode");
    ok(await p.isVisible(card), "and its card shows (the fold around it opens too)");
    await (await p.$("#keychronbox")).screenshot({ path: "/tmp/ui-keychron-nopick.png" });
    await click(p, "Install the update-mode driver"); await waitStatus(p, /Driver installed/);
    const drv = await p.evaluate(() => window.__driver);
    ok(drv.ids.join() === `${0x0483},${0xdf11}` && /replaces/.test(drv.said) && /ST's own driver/.test(drv.said), `the driver is for this chip only, and what it replaces is said before Windows asks (${drv.said})`);
    await p.close();
  }
  // 2. Model picked, but the chip's layout is a 512 KB STM32F4: refused before any read
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu({ layout: "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,03*128Kg" }));
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ANSI");
    await p.waitForSelector(`${card} button:has-text("1. Save the whole chip")`);
    ok(await p.isDisabled(`${card} button:has-text("2. Install Soul")`), "Install is locked until the chip is saved");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /not the STM32F401 with 256 KB/);
    ok(/512 KB/.test(await st(p)), "a 512 KB STM32F4 layout is refused: " + (await st(p)));
    ok((await reads(p)) === 0, "nothing was read from it");
    await p.close();
  }
  // 3. Two reads that differ
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu({ flaky: true }));
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /came back different/);
    ok(true, "two whole-chip reads that differ are refused: " + (await st(p)));
    ok(await p.evaluate(() => !window.__saved && !localStorage.getItem("soulhe-keychron-stock-Q1-HE-ISO")), "nothing was kept");
    ok(await p.isDisabled(`${card} button:has-text("2. Install Soul")`), "Install stays locked");
    await p.close();
  }
  // 4. Locked chip (reads stall) and a chip that reads zeros
  for (const [opt, re, what] of [[{ locked: true }, /refuses to be read/, "read stalls"], [{ zeros: true }, /only zeros/, "reads only zeros"]]) {
    const p = await page();
    await p.evaluate((o) => window.__addDfu(o), opt);
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, re);
    ok(await p.evaluate(() => !window.__saved), `locked chip (${what}): refused, nothing saved: ${await st(p)}`);
    ok(await p.isDisabled(`${card} button:has-text("2. Install Soul")`), "Install stays locked");
    await p.close();
  }
  // 5. Not built yet: a model whose Soul file is missing
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "K6-HE-ANSI");
    await p.waitForSelector(`${card} button:has-text("not built yet")`);
    ok(/not built yet/.test(await p.textContent("#kcsteps")) && await p.isDisabled(`${card} button:has-text("not built yet")`), "K6 HE: 'not built yet', Install disabled");
    await p.close();
  }
  // 5b. A bundled copy whose hash does not match: the model stays picked, Save stays, the damaged-file message is shown
  {
    const p = await page("", { damaged: true });
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    await p.waitForSelector(`${card} button:has-text("1. Save the whole chip")`);
    await waitStatus(p, /This program's copy of firmware\/keychron\/Soul-Keychron-Q1-HE-ISO-v2\.19\.bin is damaged/);
    const steps = await p.textContent("#kcsteps");
    ok(/Q1 HE ISO/.test(steps) && /damaged/.test(steps) && !/Pick your model first/.test(steps), "a damaged copy keeps the model picked and says the copy is damaged: " + steps.replace(/\s+/g, " ").slice(0, 180));
    ok(await p.isDisabled(`${card} button:has-text("2. Install Soul")`), "Install stays off for a damaged copy");
    ok((await reads(p)) === 0, "nothing was read from the chip");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /read twice and matched/);
    ok(/read twice and matched/.test(await st(p)) && !/is damaged/.test(await st(p)), "the save result stays on the status line while the damaged copy is still picked: " + (await st(p)));
    ok(/damaged/.test(await p.textContent("#kcsteps")), "the damaged-file message stays on the card after the save");
    await p.selectOption("#kcmodel", "K6-HE-ANSI");
    await p.waitForSelector(`${card} button:has-text("not built yet")`);
    ok(!/is damaged/.test(await st(p)), "changing model clears the damaged-file warning: " + (await st(p)));
    await p.close();
  }
  // 6. The whole route: save (model recognised from the copy) -> install -> back to stock, and again after a reload
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ANSI");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /read twice and matched/);
    const s1 = await st(p);
    ok(/Q1 HE ISO, so that model is picked now/.test(s1) && (await p.inputValue("#kcmodel")) === "Q1-HE-ISO", "the copy's USB descriptor (3434:0B11) says Q1 HE ISO; the pick follows it");
    const saved = await p.evaluate(() => { const s = window.__saved[0], st0 = window.__stockChip(); return { name: s.name, same: s.bytes.length === st0.length && s.bytes.every((v, i) => v === st0[i]) }; });
    ok(saved.same && /^Keychron-Q1-HE-ISO-keychron-256KB-/.test(saved.name), `whole chip saved byte for byte as ${saved.name}`);
    ok(await p.evaluate(() => !!localStorage.getItem("soulhe-keychron-stock-Q1-HE-ISO")), "a copy is kept in the program too");
    await p.waitForSelector(`${card} button:has-text("2. Install Soul ${SOUL_V} for Keychron Q1 HE ISO"):not([disabled])`);
    await (await p.$("#keychronbox")).screenshot({ path: "/tmp/ui-keychron-saved.png" });
    await click(p, `2. Install Soul ${SOUL_V}`);
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on the Keychron Q1 HE ISO`));
    const chip = await p.evaluate(() => {
      const m = window.__chip, fw = window.__soulFw();
      let fwOk = true, blank = true;
      for (let i = 0; i < m.length; i++) { if (i < fw.length) { if (m[i] !== fw[i]) fwOk = false; } else if (m[i] !== 0xff) blank = false; }
      const d = window.__devs[0].log;
      return { fwOk, blank, left: window.__log.includes("leave"), verify: d.filter((l) => l[0] === "read").length, erases: d.filter((l) => l[0] === "erase").map((l) => l[2]) };
    });
    ok(chip.fwOk && chip.blank, "Soul written at the start, the rest of the 256 KB blank (sector 5 settings erased)");
    ok(JSON.stringify(chip.erases) === JSON.stringify([16384, 16384, 16384, 16384, 65536, 131072]), "erased by sector: 4 x 16 KB, 64 KB, 128 KB");
    ok(chip.left, "the chip was started after the check read");
    ok(await neverOB(p), "only the Internal Flash alternate was used: never the option bytes, OTP or device feature");
    // back in update mode (reset button), same session: Back to stock
    await gone(p);
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(`${card} button:has-text("Back to stock"):not([disabled])`);
    await click(p, "Back to stock");
    await waitStatus(p, /has its saved Keychron firmware back/);
    ok(await p.evaluate(() => { const s = window.__stockChip(); return window.__chip.every((v, i) => v === s[i]); }), "back to stock: the chip is the saved copy again, byte for byte");
    // Install again, then reload the program: the kept copy still puts the stock back
    await gone(p);
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(`${card} button:has-text("2. Install Soul ${SOUL_V}"):not([disabled])`);
    await click(p, `2. Install Soul ${SOUL_V}`);
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on`));
    await gone(p);
    await p.evaluate(() => { const c = window.__chip.subarray(0, 0x18000); let t = ""; for (let i = 0; i < c.length; i += 0x4000) t += String.fromCharCode(...c.subarray(i, i + 0x4000)); sessionStorage.setItem("chip", btoa(t)); });
    await p.reload();
    await p.waitForSelector("#kcdet", { state: "attached" });
    await p.evaluate(() => {
      const head = Uint8Array.from(atob(sessionStorage.getItem("chip")), (c) => c.charCodeAt(0));
      const m = new Uint8Array(256 * 1024).fill(0xff); m.set(head); window.__chip = m;
      return window.__addDfu();
    });
    ok((await p.inputValue("#kcmodel")) === "Q1-HE-ISO", "after a reload the model pick is remembered");
    ok(await p.isDisabled(`${card} button:has-text("2. Install Soul")`), "after a reload Install needs a new save first");
    await click(p, "Back to stock");
    await waitStatus(p, /has its saved Keychron firmware back/);
    ok(await p.evaluate(() => { const s = window.__stockChip(); return window.__chip.every((v, i) => v === s[i]); }), "after a reload, Back to stock (kept copy) puts the stock firmware back over Soul");
    // A chip holding something else, no save this session: Back to stock refuses
    await p.reload();
    await p.waitForSelector("#kcdet", { state: "attached" });
    await p.evaluate(() => {
      const m = new Uint8Array(256 * 1024).fill(0xff);
      for (let i = 8; i < 0x10000; i++) m[i] = (i * 3) & 0x7f;
      m.set([0x00, 0x00, 0x01, 0x20, 0x01, 0x01, 0x00, 0x08], 0);
      m.set([0x12, 0x01, 0x00, 0x02, 0, 0, 0, 0x40, 0x83, 0x04, 0x50, 0x57, 0x00, 0x01, 1, 2, 3, 1], 0x3000);
      window.__chip = m; window.__other = m.slice();
      return window.__addDfu();
    });
    await click(p, "Back to stock");
    await waitStatus(p, /holds something else/);
    ok(await p.evaluate(() => window.__chip.every((v, i) => v === window.__other[i])), "a chip holding another maker's program is not overwritten by Back to stock: " + (await st(p)));
    ok(await neverOB(p), "still never the option bytes");
    await p.close();
  }
  // 7. A copy of the wrong size from a file is refused (Back to stock from a file)
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    const [chooser] = await Promise.all([p.waitForEvent("filechooser"), click(p, "Back to stock from a file")]);
    const f = "/tmp/kc-small.bin"; fs.writeFileSync(f, Buffer.alloc(128 * 1024, 0x11));
    await chooser.setFiles(f);
    await waitStatus(p, /only a whole-chip copy/);
    ok((await p.evaluate(() => window.__devs[0].log.filter((l) => l[0] === "write").length)) === 0, "a 128 KB file is refused for Back to stock: " + (await st(p)));
    await p.close();
  }
  // 8. Normal mode: ask the board which chip it has (read-only)
  {
    const p = await page("window.__hidKeychron = true;");
    await p.evaluate(() => { document.querySelector("#moreways").open = true; document.querySelector("#kcdet").open = true; });
    await p.click("#kcident");
    await waitStatus(p, /answers/);
    const s = await st(p);
    ok(/Keychron Q1 HE ANSI answers: chip STM32F401, STM32 ROM update mode/.test(s) && (await p.inputValue("#kcmodel")) === "Q1-HE-ANSI", "A7 02: the Q1 HE ANSI says STM32F401; the model is picked: " + s);
    const log = await p.evaluate(() => window.__log.filter((l) => l.startsWith("hid-send")));
    ok(log.length === 1 && log[0] === "hid-send:a7 2", "only one report was sent (A7 02, DFU_INFO_GET)");
    await (await p.$("#keychronbox")).screenshot({ path: "/tmp/ui-keychron-ident.png" });
    await p.close();
  }
  // 9. Two keyboards in update mode: the copy of a Q1 HE ISO, then the buttons on the Q1 HE ANSI's card
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /read twice and matched/);
    await p.evaluate(() => window.__addDfu({ flash: window.__ansiChip() }));
    await p.waitForFunction((c) => document.querySelectorAll(c).length === 2, card);
    const second = (text) => p.click(`${card}:nth-child(2) button:has-text("${text}")`);
    await second("Back to stock");
    await waitStatus(p, /This chip is a|back\. Unplug/);
    ok(/This chip is a Keychron Q1 HE ANSI/.test(await st(p)) && await p.evaluate(() => window.__is(window.__devs[1], window.__ansiChip()) && !window.__asked), "a Q1 HE ISO copy does not go on a Q1 HE ANSI, saved this time or not: " + (await st(p)));
    await second("2. Install Soul");
    await waitStatus(p, /not the chip that was saved|Soul [\d.]+ is on/);
    ok(/not the chip that was saved/.test(await st(p)) && await p.evaluate(() => window.__is(window.__devs[1], window.__ansiChip())), "Install compares the whole chip, not only its first sector: " + (await st(p)));
    // The other one runs Soul for the ANSI, or for a model it does not say
    const swap = async (js) => { await p.evaluate(`window.__devs[1].mem.set(${js})`); };
    await swap('window.__soulChip("Keychron Q1 HE ANSI")');
    await second("Back to stock");
    await waitStatus(p, /This chip is a|back\. Unplug/);
    ok(/This chip is a Keychron Q1 HE ANSI/.test(await st(p)), "Soul says which keyboard it was built for, so its chip is not taken for a Q1 HE ISO either");
    await swap("window.__soulChip()");
    await second("Back to stock");
    await waitStatus(p, /Two keyboards are in update mode|back\. Unplug/);
    ok(/Unplug the other one/.test(await st(p)) && await p.evaluate(() => window.__is(window.__devs[1], window.__soulChip())), "a chip that does not say what it is, with two plugged in: nothing is erased: " + (await st(p)));
    await p.close();
  }
  // 10. A write that is cut off (cable out), then the program restarted: Back to stock still goes on
  for (const [what, name, at] of [["Install Soul", "2. Install Soul", 0x9000], ["Back to stock", "Back to stock", 0x5400]]) {
    const p = await page();
    await p.evaluate(() => window.__addDfu());
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ISO");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /read twice and matched/);
    await p.evaluate(([soul, at]) => {
      const d = window.__dev, out = d.controlTransferOut;
      if (soul) d.mem.set(window.__soulChip("Keychron Q1 HE ISO"));
      d.controlTransferOut = async function (s, b) { if (d.log.some((l) => l[0] === "write" && l[1] >= 0x08000000 + at)) throw new Error("The device was disconnected."); return out.call(this, s, b); };
    }, [what === "Back to stock", at]);
    await click(p, name);
    await waitStatus(p, /disconnected/);
    await p.evaluate(() => { let t = ""; const c = window.__dev.mem; for (let i = 0; i < c.length; i += 0x4000) t += String.fromCharCode(...c.subarray(i, i + 0x4000)); sessionStorage.setItem("chip", btoa(t)); });
    await p.reload();
    await p.waitForSelector("#kcdet", { state: "attached" });
    await p.evaluate(() => window.__addDfu({ flash: Uint8Array.from(atob(sessionStorage.getItem("chip")), (c) => c.charCodeAt(0)) }));
    await p.waitForSelector(card);
    await click(p, "Back to stock");
    await waitStatus(p, /has its saved Keychron firmware back|holds something else/);
    ok(await p.evaluate(() => window.__is(window.__dev, window.__stockChip())), `${what} cut off half way, program restarted: Back to stock finishes it: ` + (await st(p)));
    await p.close();
  }
  // 11. Only Soul on the chip and no Keychron copy on this PC: said, not promised away
  {
    const p = await page();
    await p.evaluate(() => window.__addDfu({ flash: window.__soulChip("Keychron Q1 HE ISO") }));
    await p.waitForSelector(card);
    await p.selectOption("#kcmodel", "Q1-HE-ANSI");
    await click(p, "1. Save the whole chip");
    await waitStatus(p, /read twice and matched/);
    ok((await p.inputValue("#kcmodel")) === "Q1-HE-ISO" && /no copy of Keychron's own firmware/.test(await st(p)), "a Soul-only save says there is no stock copy, and picks the model Soul was built for: " + (await st(p)));
    ok(await p.isDisabled(`${card} button:text-is("Back to stock")`), "Back to stock stays off");
    await click(p, `2. Install Soul ${SOUL_V}`);
    await waitStatus(p, new RegExp(`Soul ${SOUL_V} is on`));
    const q = await p.evaluate(() => window.__asked[0]);
    ok(/no copy of Keychron's own firmware/.test(q) && !/puts them back/.test(q) && !/press Back to stock/.test(await st(p)), "the question before the install does not call the Soul copy a way back");
    await p.close();
  }
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
