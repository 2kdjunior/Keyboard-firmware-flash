// The "Any keyboard: debug probe" screens end to end, with the pretend probe
// and pretend chips of app/fake_probe.mjs: connect, identify (read-only), save
// the whole chip (twice, compared, saved through the program), install Soul,
// put the copy back byte for byte; HID probes; locked, permanently locked,
// silent and clone chips stop with nothing written; a copy of another chip is
// refused.
// usage: node probe_ui.cjs   (app served on 127.0.0.1:$PORT, default 8768, by app/run.py)
const { chromium } = require("playwright");
const S = require("./at32_setup.cjs");
const PORT = process.env.PORT || 8768;

const mock = () => {
  if (location.protocol !== "http:") return;   // the blank page before goto
  const chip = new URLSearchParams(location.search).get("probechip") || "stm32f405";
  const via = new URLSearchParams(location.search).get("via") || "usb";
  const ready = import("/fake_probe.mjs").then((m) => {
    window.__dev = m.fakeProbe({ chip, via });
    window.__stock = window.__dev.chip.mem ? Uint8Array.from(window.__dev.chip.mem) : null;
  });
  const usbList = async () => { await ready; return via === "usb" ? [window.__dev] : []; };
  const hidList = async () => { await ready; return via === "hid" ? [window.__dev] : []; };
  Object.defineProperty(navigator, "usb", { value: { getDevices: usbList, requestDevice: async () => (await usbList())[0], addEventListener() {} } });
  Object.defineProperty(navigator, "hid", { value: { getDevices: hidList, requestDevice: async () => hidList(), addEventListener() {} } });
  window.__saved = [];
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, bytes }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveInfo: async (name, text) => { window.__info = { name, text }; return "C:\\Users\\you\\Documents\\Soul HE\\keyboard-info\\" + name; },
    saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = () => true;
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1180, height: 1000 } });
  await ctx.addInitScript(mock);
  const errs = [];
  const page = async (q) => {
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await S.serve(p);
    await p.goto(`http://127.0.0.1:${PORT}/?boxes&${q}`);
    await p.waitForSelector("#probeui", { state: "attached" });
    await p.click("#moreways > summary");
    await p.click("#probeui > summary");
    return p;
  };
  const status = (p) => p.textContent("#probestatus");
  const waitStatus = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#probestatus").textContent), re.source, { timeout: 60000 });
  const bad = (p) => p.evaluate(() => window.__dev.chip.log.filter((l) => l[0] === "option-bytes-write" || l[0] === "mass-erase").length);
  const writes = (p) => p.evaluate(() => (window.__dev.chip.log || []).filter((l) => l[0] === "w").length);

  // MadLions V1 chip (STM32F405) over WebUSB: the whole route
  let p = await page("probechip=stm32f405");
  const intro = (await p.textContent("#probebox")).replace(/\s+/g, " ");
  ok(/Raspberry Pi Debug Probe/.test(intro) && /Pico/.test(intro) && /\$4-12/.test(intro), "what to buy: Pi Debug Probe or a Pico, $4-12");
  ok(/GND/.test(intro) && /SWDIO/.test(intro) && /SWCLK/.test(intro) && /NRST/.test(intro) && /leave unconnected/.test(intro) && /3\.3 V only/.test(intro), "how to wire: GND, SWDIO, SWCLK, optional NRST, 3V3 left unconnected, 3.3 V only");
  ok(/Locked chips/.test(intro) && /Permanently locked/.test(intro) && /None of this has been run on a real probe/.test(intro), "honest warnings shown");
  ok(await p.isHidden("#probeid"), "Identify appears only after a probe is connected");
  await p.click("#probeusb");
  await waitStatus(p, /Probe connected/);
  ok(/Debug Probe \(CMSIS-DAP\)/.test(await p.textContent("#probeinfo")) && /CMSIS-DAP v2/.test(await p.textContent("#probeinfo")), "probe shown: name, CMSIS-DAP v2 over USB");
  await p.click("#probeid");
  await p.waitForSelector("#probeverdict");
  const card = (await p.textContent("#probeverdict")).replace(/\s+/g, " ");
  ok((await p.getAttribute("#probeverdict", "data-verdict")) === "soul" && /STM32F405/.test(card) && /0033002E3138510B37363834/.test(card) && /1024 KB/.test(card) && /RDP level 0/.test(card), "identity card: STM32F405, unique ID, 1024 KB, RDP level 0, Soul can go on");
  ok(await writes(p) === 0, "identifying wrote nothing to the chip");
  ok(await p.isDisabled("#probeinstall"), "Install is locked until the chip is saved");
  ok(await p.isDisabled("#proberestore"), "nothing to put back yet");
  await (await p.$("#probebox")).screenshot({ path: "/tmp/ui-probe-identified.png" });
  await p.evaluate(() => { navigator.hid.getDevices = async () => [{ vendorId: 0xc251, productId: 0xf001, productName: "Generic CMSIS-DAP" }]; });
  await p.click("#probesave");
  await waitStatus(p, /Two debug probes|Saved the whole chip/);
  ok(/Two debug probes/.test(await status(p)), "a USB probe and a HID probe with no serial number: nothing is saved");
  await p.evaluate(() => { navigator.hid.getDevices = async () => []; });
  await p.click("#probesave");
  await waitStatus(p, /Saved the whole chip/);
  const saved = await p.evaluate(() => ({ n: window.__saved.length, name: window.__saved[0]?.name, kind: window.__saved[0]?.kind, same: window.__saved[0]?.bytes.every((v, i) => v === window.__stock[i]) && window.__saved[0].bytes.length === window.__stock.length }));
  ok(saved.n === 1 && saved.kind === "stock" && saved.same && /^probe-stf4-0033002E3138510B37363834-1024KB-/.test(saved.name), `whole chip saved byte for byte to stock-backup as ${saved.name}`);
  ok(/read twice and matched/.test(await status(p)) && /MadLions V1 layout/.test(await status(p)), "status: read twice and matched, MadLions V1 layout");
  ok(await p.evaluate(() => !!localStorage.getItem("soulhe-probe-copy-0033002E3138510B37363834")), "a copy is kept in the program too");
  await p.waitForSelector("#probeinstall:not([disabled])");
  await p.click("#probeinstall");
  await waitStatus(p, /Soul is on/);
  const v1 = await p.evaluate(async () => {
    const f = new Uint8Array(await (await fetch("/firmware/Soul68HE-v2.19.bin")).arrayBuffer());
    const img = f.subarray(14, f.length - 4), m = window.__dev.chip.mem, s = window.__stock;
    let boot = true, app = true, rest = true;
    for (let i = 0; i < 0x20000; i++) if (m[i] !== s[i]) boot = false;
    for (let i = 0; i < img.length; i++) if (m[0x20000 + i] !== img[i]) app = false;
    for (let i = 0x40000; i < m.length; i++) if (m[i] !== s[i]) rest = false;
    return { boot, app, rest, erased: window.__dev.chip.log.filter((l) => l[0] === "erase").map((l) => l[1]) };
  });
  ok(v1.app && v1.boot && v1.rest && v1.erased.join() === "5", "Soul 68 HE at 0x08020000; MadLions bootloader, settings and the rest untouched; only sector 5 erased");
  ok(await bad(p) === 0, "no option-byte write, no mass erase");
  await p.click("#proberestore");
  await waitStatus(p, /saved copy is back/);
  ok(await p.evaluate(() => window.__dev.chip.mem.every((v, i) => v === window.__stock[i])), "the saved copy is back on the chip byte for byte");
  await p.click("#probereport");
  await waitStatus(p, /Report saved/);
  ok(await p.evaluate(() => /Unique ID: 0033002E3138510B37363834/.test(window.__info.text) && /Signal: DBGMCU IDCODE/.test(window.__info.text)), "report saved: chip, unique ID, the signals");
  // a copy from another chip (file name with another unique ID) is refused
  const other = await p.evaluate(() => Array.from(window.__stock.subarray(0, 1024 * 1024)));
  p.once("filechooser", (fc) => fc.setFiles({ name: "probe-stf4-0048002A3233510E30333937-1024KB-2026-12-16-10-00-00.bin", mimeType: "application/octet-stream", buffer: Buffer.from(other) }));
  await p.click("#probefile");
  await waitStatus(p, /from another chip/);
  ok(true, "a copy whose name carries another chip's ID is refused: " + (await status(p)).slice(0, 70));
  p.once("filechooser", (fc) => fc.setFiles({ name: "stock.bin", mimeType: "application/octet-stream", buffer: Buffer.from(other) }));
  await p.click("#probefile");
  await waitStatus(p, /not saved by this program through a probe/);
  ok(true, "a file without a chip ID in its name is refused");
  await p.close();

  // Artery AT32F405 over an older HID probe
  p = await page("probechip=at32f405&via=hid");
  await p.click("#probehid");
  await waitStatus(p, /Probe connected/);
  ok(/CMSIS-DAP v1 \(HID\)/.test(await p.textContent("#probeinfo")), "HID probe connected (CMSIS-DAP v1)");
  await p.click("#probeid");
  await p.waitForSelector("#probeverdict");
  ok((await p.getAttribute("#probeverdict", "data-verdict")) === "soul" && /AT32F402\/F405/.test(await p.textContent("#probeverdict")), "AT32F405 identified: Soul AT32 can go on");
  await p.click("#probesave");
  await waitStatus(p, /Saved the whole chip/);
  ok(/RongYuan/.test(await status(p)), "the copy is recognised as a RongYuan board");
  await p.waitForSelector("#probeinstall:not([disabled])");
  ok(/Soul AT32/.test(await p.textContent("#probeinstall")), "the button says Soul AT32");
  await p.click("#probeinstall");
  await waitStatus(p, /Soul AT32 is on/);
  const at = await p.evaluate(async (name) => {
    const f = new Uint8Array(await (await fetch("/firmware/soul-at32/" + name)).arrayBuffer());
    const m = window.__dev.chip.mem, s = window.__stock;
    return f.every((v, i) => m[i] === v) && m.subarray(f.length, 0x20000).every((v) => v === 0xff) && m.subarray(0x20000).every((v, i) => v === s[0x20000 + i]);
  }, S.file("at32", "setup"));
  ok(at, "the setup file of Soul AT32 (it finds the keys) written in the first 128 KB, nothing past it touched");
  await p.click("#proberestore");
  await waitStatus(p, /saved copy is back/);
  ok(await p.evaluate(() => window.__dev.chip.mem.every((v, i) => v === window.__stock[i])) && await bad(p) === 0, "AT32: stock back byte for byte, no USD write, no bank erase");
  await p.close();

  // chips where it stops
  for (const [chip, verdict, re] of [["rdp1", "locked", /Locked: the stock firmware cannot be saved/], ["rdp2", "silent", /No answer from the chip/], ["clone", "conflict", /ID numbers disagree/], ["gd32f4", "backup", /Soul needs a port/]]) {
    p = await page("probechip=" + chip);
    await p.click("#probeusb");
    await waitStatus(p, /Probe connected/);
    await p.click("#probeid");
    await p.waitForSelector("#probeverdict");
    const v = await p.getAttribute("#probeverdict", "data-verdict");
    const t = (await p.textContent("#probeverdict")).replace(/\s+/g, " ");
    const canSave = !!(await p.$("#probesave")), canInstall = !!(await p.$("#probeinstall"));
    ok(v === verdict && re.test(t) && canSave === (verdict === "backup") && !canInstall, `${chip}: ${verdict}, ${canSave ? "save offered, " : ""}no install offered`);
    if (chip === "rdp1") { ok(/lost forever/.test(t) && /does not offer it/.test(t), "locked: explains that unlocking erases the stock firmware for good, and is not offered"); await (await p.$("#probebox")).screenshot({ path: "/tmp/ui-probe-locked.png" }); }
    if (chip !== "rdp2") ok(await writes(p) === 0, `${chip}: nothing written`);
    await p.close();
  }
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
