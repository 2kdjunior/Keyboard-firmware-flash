// Soul AT32 end to end in the program, with pretend devices: an Artery chip in
// its recovery mode holding a RongYuan board's firmware -> save the whole chip
// -> install Soul AT32 -> the key finder (the real firmware code in
// sa_bridge, the pretend RongYuan wiring) -> settings pages -> back to
// recovery mode -> put the saved copy back.
// The two files (devices.mjs `setup`): the install puts the setup file on; the
// everyday one follows by itself once the keys are found, with the keys kept;
// that step blocked, and that step cut off half way; the key finder wanted
// again: the setup file goes on first.
// usage: node at32_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
//   SHOTS=DIR node at32_ui.cjs   also saves the guide's pictures in DIR
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");
const S = require("./at32_setup.cjs");

const root = path.resolve(__dirname, "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const bin = process.env.BRIDGE_BIN || "/tmp/sa_bridge_ui";
execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  ...["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`),
  `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);

function bridge() {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); }
  });
  // one line at a time, in order
  let chain = Promise.resolve();
  const line = (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); })));
  return { line, close: () => p.stdin.end() };
}

const mock = () => {
  const hidL = { connect: [], disconnect: [] }, usbL = { connect: [], disconnect: [] };
  const hid = [], usb = [];
  window.__log = [];
  // A RongYuan board's chip: 256 KB, "AT32F405 8KMKB" at 0x5000
  const stock = new Uint8Array(256 * 1024);
  let x = 12345;
  for (let i = 0; i < stock.length; i++) { x = (x * 1103515245 + 12345) >>> 0; stock[i] = x >>> 24; }
  stock.set([0x00, 0x80, 0x01, 0x20, 0x01, 0x01, 0x00, 0x08], 0);
  stock.set([..."AT32F405 8KMKB"].map((c) => c.charCodeAt(0)), 0x5000);
  window.__stock = stock;
  const bridgeTx = async (out) => {
    const r = await window.__bridge("C " + [...out].map((b) => b.toString(16).padStart(2, "0")).join(""));
    return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16)));
  };
  class Hid {
    constructor(onReport) { Object.assign(this, { vendorId: 0x1209, productId: 0x0001, productName: "Soul AT32 HE", opened: false, onReport, ls: [] }); this.collections = [{ usagePage: 0xffab, usage: 1 }]; }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    reply(bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  const addHid = (d) => { hid.push(d); hidL.connect.forEach((f) => f({ device: d })); };
  const dropHid = (d) => { hid.splice(hid.indexOf(d), 1); hidL.disconnect.forEach((f) => f({ device: d })); };
  const addUsb = (d) => { usb.push(d); usbL.connect.forEach((f) => f({ device: d })); };
  const dropUsb = (d) => { usb.splice(usb.indexOf(d), 1); usbL.disconnect.forEach((f) => f({ device: d })); };

  // Soul AT32 running on the chip: finder commands go to the real firmware
  // code; reboot = power cycle; bootloader = back to recovery mode
  async function soulBoots() {
    const { fakeKeyboard } = await import("/fake.mjs");
    const { Keyboard } = await import("/protocol.mjs");
    const { At32Finder } = await import("/at32finder.mjs");
    const { decodeBlock } = await import("/at32block.mjs");
    const f = new At32Finder(new Keyboard(bridgeTx, 110));
    const info = await f.info();
    let at32 = { numKeys: 110, extra: bridgeTx };
    if (info.state === 1) {
      const blk = decodeBlock(await f.readBlock());
      const trns = new Array(blk.numKeys).fill(1);
      at32 = { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]], extra: bridgeTx };
    }
    window.__log.push("boot:" + info.state);
    // The key setup page, as it is on the chip after the program (86 KB)
    const page = 86 * 1024;
    if (info.state === 1) window.__chip.set((await f.readBlock()).slice(0, 2048), page);
    const fk = fakeKeyboard({ at32, part: () => window.__part(window.__chip, 0, "at32") });
    window.__soulParts.push(window.__part(window.__chip, 0, "at32"));
    const d = new Hid(async (dd, q) => {
      if (q[0] === 0xe4) { const a = ((q[1] | (q[2] << 8) | (q[3] << 16) | (q[4] << 24)) >>> 0) - 0x08000000; dd.reply([0xe4, ...window.__chip.subarray(a, a + q[5]), ...new Array(63 - q[5]).fill(0)]); return; }
      if (q[0] === 0xdf && q[1] === 3) window.__chip.fill(0xff, page, page + 2048);   // forget
      if (q[0] === 1) { window.__log.push("reboot"); await window.__bridge("B"); setTimeout(() => { dropHid(d); setTimeout(soulBoots, 300); }, 50); return; }
      if (q[0] === 2) { window.__log.push("to-recovery"); setTimeout(() => { dropHid(d); setTimeout(recovery, 300); }, 50); return; }
      dd.reply(await fk(q));
    });
    addHid(d);
  }
  let dfuDev = null;
  async function recovery() {
    const { fakeDfuDevice } = await import("/fake_dfu.mjs");
    const dev = fakeDfuDevice({ flash: window.__chip || stock, xfer: 2048, onLeave: (me) => {
      window.__chip = me.mem; window.__log.push("leave");
      setTimeout(async () => {
        dropUsb(me);
        // Soul AT32 starts if its vectors are there
        if (me.mem[3] === 0x20 && /SOUL/.test(new TextDecoder("latin1").decode(me.mem.subarray(0, 0x14000)))) {
          await window.__bridge("B"); soulBoots();
        }
      }, 200);
    } });
    window.__dfu = dfuDev = dev;
    if (window.__cut) {   // the cable comes out half way through the write
      let n = 0; const out = dev.controlTransferOut.bind(dev);
      dev.controlTransferOut = async (...a) => { if (window.__cut && ++n > 60) { window.__cut = false; throw new Error("The device was disconnected."); } return out(...a); };
    }
    addUsb(dev);
  }
  window.__other = { plug: async () => { const { fakeDfuDevice } = await import("/fake_dfu.mjs"); addUsb(window.__o = fakeDfuDevice({ flash: stock.slice(), xfer: 2048 })); }, pull: () => dropUsb(window.__o) };
  window.__soulParts = []; window.__said = []; window.__asks = [];
  addEventListener("DOMContentLoaded", () => { const s = document.querySelector("#status"); new MutationObserver(() => { if (s.textContent && window.__said.at(-1) !== s.textContent) window.__said.push(s.textContent); }).observe(s, { childList: true, characterData: true, subtree: true }); });
  const ready = recovery();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => [], addEventListener: (t, f) => hidL[t] && hidL[t].push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => (await ready, [...usb]), requestDevice: async () => usb[0], addEventListener: (t, f) => usbL[t] && usbL[t].push(f) } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async (kind, name, bytes) => { window.__saved = { kind, name, bytes }; return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup"; },
    installRecoveryDriver: async (...ids) => { window.__driver = { ids, said: document.querySelector("#status").textContent }; return { ok: true, code: 0 }; },
    saveInfo: async (name, text) => { window.__report = { name, text }; return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = (t) => { window.__asks.push(t); return true; };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const br = bridge();
  await br.line("M ry");
  await br.line(`E ${3 * 16 + 2} 1`); // a radio IRQ line something else drives high
  const b = await chromium.launch();
  const SHOTS = process.env.SHOTS;
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  // a guide picture: the element, with a red ring round the button to press
  const shot = async (sel, name, ring) => {
    if (!SHOTS) return;
    if (ring) await p.evaluate((r) => { const e = document.querySelector(r); if (e) { e.dataset.ring = "1"; e.style.outline = "3px solid #ff3b3b"; e.style.outlineOffset = "2px"; } }, ring);
    await (await p.$(sel)).screenshot({ path: `${SHOTS}/${name}` });
    await p.evaluate(() => document.querySelectorAll("[data-ring]").forEach((e) => { e.style.outline = ""; delete e.dataset.ring; }));
  };
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.exposeFunction("__bridge", (l) => br.line(l));
  await S.serve(p);
  await p.addInitScript(S.mock);
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForSelector(".dev.recovery");
  const card = (await p.textContent(".dev.recovery")).replace(/\s+/g, " ");
  ok(/recovery mode/.test(card) && /No whole-chip copy saved yet/.test(card), "recovery-mode card shows, nothing saved yet");
  ok(await p.isDisabled(".dev.recovery >> text=2. Install Soul AT32"), "Install is locked until the chip is saved");
  await (await p.$("#home")).screenshot({ path: "/tmp/ui-at32-recovery.png" });
  await shot(".dev.recovery", "23-recovery-mode.png", ".dev.recovery button");

  await p.click(".dev.recovery >> text=Install the recovery driver");
  await p.waitForFunction(() => /Recovery driver installed/.test(document.querySelector("#status").textContent));
  const drv = await p.evaluate(() => window.__driver);
  ok(drv.ids.join() === `${0x2e3c},${0xdf11}` && /replaces/.test(drv.said), `the driver is for this chip only, and what it replaces is said before Windows asks (${drv.said})`);

  // 1. Save the whole chip
  await p.click(".dev.recovery >> text=1. Save the whole chip");
  await p.waitForFunction(() => window.__saved);
  const saved = await p.evaluate(() => ({ name: window.__saved.name, same: window.__saved.bytes.length === window.__stock.length && window.__saved.bytes.every((v, i) => v === window.__stock[i]) }));
  ok(saved.same && /^AT32-rongyuan-256KB-/.test(saved.name), `whole chip saved byte for byte as ${saved.name}`);
  ok(/read twice and matched/.test(await p.textContent("#status")), "status says it was read twice");
  ok(await p.evaluate(() => !!localStorage.getItem("soulhe-at32-stock")), "a copy is kept in the program too");

  // 2. Install Soul AT32
  await p.waitForSelector(".dev.recovery button:has-text('2. Install Soul AT32'):not([disabled])");
  await shot(".dev.recovery", "24-chip-saved.png", ".dev.recovery button:nth-of-type(2)");
  // another keyboard of the same model in recovery mode now: the copy is not its way back
  await p.evaluate(() => { window.__dfu.mem[200001] ^= 1; window.__was = window.__dfu.mem.slice(); });
  await p.click(".dev.recovery >> text=2. Install Soul AT32");
  await p.waitForFunction(() => /not the chip you saved/.test(document.querySelector("#status").textContent));
  ok(await p.evaluate(() => window.__dfu.mem.every((v, i) => v === window.__was[i])), "another chip than the saved one: nothing written");
  await p.evaluate(() => { window.__dfu.mem[200001] ^= 1; });
  await p.waitForSelector(".dev.recovery button:has-text('2. Install Soul AT32'):not([disabled])");
  await p.click(".dev.recovery >> text=2. Install Soul AT32");
  await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
  const chip = await p.evaluate(async (setup) => {
    const fw = new Uint8Array(await (await fetch("/firmware/soul-at32/" + setup)).arrayBuffer());
    const m = window.__chip, s = window.__stock;
    let fwOk = true, blank = true, rest = true;
    for (let i = 0; i < 128 * 1024; i++) { if (i < fw.length) { if (m[i] !== fw[i]) fwOk = false; } else if (m[i] !== 0xff) blank = false; }
    for (let i = 128 * 1024; i < s.length; i++) if (m[i] !== s[i]) rest = false;
    return { fwOk, blank, rest, ob: window.__dfu.log.some((l) => l[0] === "option-bytes-write") };
  }, S.file("at32", "setup"));
  ok(chip.fwOk && chip.blank, "the setup file of Soul AT32 (it has the key finder) written at the start of flash, the rest of 128 KB blank (wiring and settings empty)");
  ok(chip.rest, "nothing past 128 KB was touched");
  ok(!chip.ob, "the option bytes (alt 1) were never written");
  ok((await p.textContent("#devname")) === "Soul AT32 (not set up)", "the keyboard shows as Soul AT32, not set up");
  ok(await p.isHidden("#settings"), "settings stay hidden until the finder has run");
  await (await p.$("#home")).screenshot({ path: "/tmp/ui-at32-finder-start.png" });

  // 2b. A finder report (what a board the finder can't work out looks like)
  await p.click("#freport");
  await p.waitForFunction(() => window.__report, null, { timeout: 120000 });
  const rep = await p.evaluate(() => window.__report);
  ok(/^soul-at32-finder-report-.*\.txt$/.test(rep.name) && /^Soul AT32 finder report/.test(rep.text), "finder report saved as a text file: " + rep.name);
  ok(/floating: .*PA4/.test(rep.text) && /driven: /.test(rep.text), "report: which pins float and which are driven");
  ok(/watched inputs \(ADC pins something drives\): ch2\/PA2/.test(rep.text), "report: the sensor input is watched");
  ok(/pulse PA5 \(idle low\), channels 2, before \d+:/.test(rep.text) && /  12: /.test(rep.text) && /pulse PB0 \(idle low\): nothing/.test(rep.text), "report: pulsing the counter clock moves the sensor; an unused pin does nothing");
  ok(/Saved the finder report/.test(await p.textContent("#status")), "status says where the report is");
  ok((await p.textContent("#devname")) === "Soul AT32 (not set up)", "still not set up: the report wrote nothing");

  // 3. Key finder on a 60% board
  await p.selectOption("#fshape", "60");
  await p.fill("#fname", SHOTS ? "My Attack Shark" : "Test board");
  await shot("#finderbox", "25-key-finder-start.png", "#fstart");
  await p.click("#fstart");
  await p.waitForFunction(() => /Press/.test(document.querySelector("#fask").textContent), null, { timeout: 60000 });
  const note = await p.textContent("#fnote");
  ok(/1 sensor input, 3 select pins, a column counter/.test(note), "finder found the wiring: " + note);
  const site = (step, addr, input) => (step * 64 + addr) * 16 + input;
  const press = async (s) => {
    const before = await p.textContent("#fnote");
    // On a busy PC a short press can fall between two of the finder's looks:
    // press again, longer, as a person would
    for (let hold = 160; ; hold *= 2) {
      await br.line(`P ${s} 100`);
      await p.waitForTimeout(hold);
      await br.line(`P ${s} 0`);
      const seen = await p.waitForFunction((x) => document.querySelector("#fnote").textContent !== x, before, { timeout: 4 * hold + 1500 }).then(() => true, () => false);
      if (seen) return p.textContent("#fnote");
      if (hold > 3000) throw new Error(`key ${s} pressed five times and not seen`);
    }
  };
  const part = () => p.evaluate(() => window.__part(window.__chip, 0, "at32"));
  const said = (re, timeout = 60000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source, { timeout })
    .catch(async () => { throw new Error(`waited for ${re}, status: ${await p.textContent("#status")}; log ${await p.evaluate(() => window.__log.join())}`); });
  const total = 61;
  let found = 0;
  for (let i = 0; i < total; i++) {
    const t = await press(site(i % 14, Math.floor(i / 14), 0));
    if (/found \(place/.test(t)) found++;
    if (i === 3) {
      const again = await press(site(0, 0, 0));
      ok(/already found/.test(again), "pressing a found key again is caught: " + again);
    }
    if (i === 30) { await (await p.$("#finderbox")).screenshot({ path: "/tmp/ui-at32-finder-keys.png" }); await shot("#finderbox", "26-key-finder-keys.png"); }
  }
  ok(found === total, `all ${total} keys found (${found})`);
  ok(/All keys done/.test(await p.textContent("#fask")), "finder says all keys are done");
  await shot("#finderbox", "27-key-finder-done.png", "#ffinish");
  await p.click("#ffinish");
  await p.waitForFunction(() => /^(Test board|My Attack Shark)$/.test(document.querySelector("#devname").textContent), null, { timeout: 30000 });
  ok(await p.evaluate(() => !document.querySelector("#settings").classList.contains("hidden")), "settings shown after setup");
  // The everyday file follows by itself, and the keys stay
  await said(/^Done: the full Soul AT32 [\d.]+ is on the keyboard\. Your keys and settings stayed on it\.$/);
  ok(await p.evaluate(() => window.__said.some((t) => t === "Your keys are set up. Now the full Soul goes on: about 20 seconds, leave the keyboard plugged in.")), "the keys are found: said that the full Soul goes on now");
  const whole = await p.evaluate(async (f) => { const fw = new Uint8Array(await (await fetch("/firmware/soul-at32/" + f)).arrayBuffer()); return { fw: fw.every((v, i) => window.__chip[i] === v), key: new TextDecoder().decode(window.__chip.subarray(86 * 1024, 86 * 1024 + 8)), rest: window.__chip.subarray(128 * 1024).every((v, i) => v === window.__stock[128 * 1024 + i]) }; }, S.file("at32"));
  ok(whole.fw && whole.key === "SOULAT32" && whole.rest, "the everyday file is on, byte for byte; the key setup after it and the rest of the chip were not touched");
  ok(await p.evaluate(() => window.__log.slice(-5).join() === "reboot,boot:1,to-recovery,leave,boot:1" && window.__soulParts.join() === "setup,setup,everyday"), "setup file, keys found, everyday file with the same keys: " + await p.evaluate(() => window.__log.join() + " " + window.__soulParts.join()));
  ok(await p.isHidden("#updbar") && (await p.textContent("#devname")) !== "Soul AT32 (not set up)", "nothing is left to put on");
  ok(await p.evaluate(() => localStorage.getItem("soulhe-at32-updating")) === null, "no unfinished update is left over");
  const log = await p.evaluate(() => window.__log);
  ok(log.includes("reboot") && log.includes("boot:1"), "keyboard restarted with its wiring set up: " + log.join(","));
  const caps = await p.$$eval("#kb > div", (els) => els.length);
  ok(caps >= total, `key picture has the ${total} keys (${caps})`);
  const home = (await p.textContent("#home")).replace(/\s+/g, " ");
  ok(/set up for "(Test board|My Attack Shark)" by the key finder/.test(home), "Home says Soul AT32 is set up by the key finder");
  const s = (await br.line("S")).split(" ");
  ok(s[1] === "0" && s[2] === "0", `never drove a driven pin or a USB/SWD pin (${s.slice(1).join(" ")})`);
  await (await p.$("#home")).screenshot({ path: "/tmp/ui-at32-setup.png" });
  await shot("#devs .dev", "28-soul-at32-on.png", "#devs .dev button:nth-of-type(2)");

  // 3b. The key finder again: it is not in the everyday file. Then its last step
  // is blocked, by another keyboard that waits in recovery mode
  const again = async (what) => {
    await p.evaluate(() => { window.__asks = []; });
    await p.evaluate(() => [...document.querySelectorAll("#devs .dev button")].find((b) => /Forget the wiring/.test(b.textContent)).click());
    await p.waitForSelector("#finderbox:not(.hidden) #fstart:not([disabled])", { timeout: 60000 });
    const asked = await p.evaluate(() => window.__asks);
    ok(asked.length === 1 && /setup version of Soul, so that goes on first/.test(asked[0]) && await part() === "setup", `${what}: asked once, the setup file is on, then the key finder`);
    ok(await p.evaluate(() => window.__chip.subarray(86 * 1024, 86 * 1024 + 8).every((v) => v === 0xff)), `${what}: the old key setup is forgotten`);
    await p.click("#fstart");
    await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent), null, { timeout: 60000 });
    for (let i = 0; i < 3; i++) await press(site(i, 0, 0));
  };
  await again("find the keys again");
  await p.evaluate(() => window.__other.plug());
  await p.click("#ffinish");
  await said(/^Your keys are set up and they work, but the full Soul is not on yet\. Another keyboard is plugged in and in recovery mode/);
  ok(await part() === "setup" && await p.evaluate(() => window.__log.at(-1)) === "boot:1", "the full Soul can't go on: the keyboard still works with the setup file, and that is said");
  await p.waitForSelector("#updbar:not(.hidden)");
  ok(/full Soul is ready/.test(await p.textContent("#updtext")) && (await p.textContent("#updgo")) === "Put it on", "the bar at the top keeps offering it, with the same version number: " + await p.textContent("#updtext"));
  await p.evaluate(() => window.__other.pull());
  await p.click("#updgo");
  await said(/^Done: the full Soul AT32/);
  ok(await part() === "everyday" && await p.isHidden("#updbar"), "Put it on: the everyday file is on, and the bar is gone");

  // 3c. and it is cut off half way
  await again("and again");
  await p.evaluate(() => { window.__cut = true; });
  await p.click("#ffinish");
  await said(/^Your keys are saved on the keyboard, but the full Soul is not on yet, and the keyboard does not type until it is\./);
  await p.waitForSelector("#at32rec >> text=Finish the update to Soul AT32", { timeout: 15000 });
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-at32-updating")).part) === "everyday", "cut off half way: the note says which file it is getting");
  await p.click("#at32rec >> text=Finish the update to Soul AT32");
  await said(/^Done: the full Soul AT32 .* Your keys and settings stayed on it\./);
  ok(await part() === "everyday" && await p.evaluate(() => window.__log.at(-1)) === "boot:1", "Finish the update writes the everyday file, and the keys work");

  // 4. Back to recovery mode and put the stock firmware back
  await p.evaluate(() => [...document.querySelectorAll("#devs .dev button")].find((b) => /Restart in recovery mode/.test(b.textContent)).click());
  await p.waitForSelector(".dev.recovery", { timeout: 15000 });
  await p.click(".dev.recovery >> text=Put the saved copy back");
  await p.waitForFunction(() => /saved copy is back/.test(document.querySelector("#status").textContent), null, { timeout: 30000 });
  const back = await p.evaluate(() => window.__chip.every((v, i) => v === window.__stock[i]));
  ok(back, "the whole chip is back to the stock copy, byte for byte");
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
  br.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
