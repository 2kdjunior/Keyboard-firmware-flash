// Other brands from the 2026-12-16 research on the home page, and the chip
// fingerprint in Check a firmware file. A Razer Huntsman V3 Pro, a SteelSeries
// Apex Pro TKL, an AULA WIN 68 HE (W669, Artery AT32F405) and a MelGeek MADE68
// Pro are plugged in: each gets a card with its plain reason, and nothing is
// opened or sent to any of them (Razer above all). Then a RISC-V update file
// goes into Check a firmware file and the verdict names the chip.
// usage: PORT=8786 node chipid_ui.cjs   (app served on PORT, default 8768)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const mock = () => {
  window.__sent = [];
  const mk = (vendorId, productId, productName) => ({ vendorId, productId, productName, opened: false, collections: [{ usagePage: 1, usage: 6 }],
    open: async function () { this.opened = true; window.__sent.push("open"); }, close: async () => {}, addEventListener() {},
    sendReport: async () => window.__sent.push("report"), sendFeatureReport: async () => window.__sent.push("feature"), receiveFeatureReport: async () => window.__sent.push("getfeature") });
  const devices = [mk(0x1532, 0x02a6, "Razer Huntsman V3 Pro"), mk(0x1038, 0x1628, "SteelSeries Apex Pro TKL"), mk(0x2e3c, 0xc365, "AULA WIN68 HE"), mk(0x0416, 0x0110, "MADE68 Pro")];
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => devices, requestDevice: async () => [], addEventListener() {} } });
  window.soulDesktop = { saveInfo: async (n, t) => { window.__info = t; return "C:\\x\\" + n; }, onCatcher() {}, openCatcher: async () => {}, readBundled: async () => new Uint8Array() };
};
// A small WCH-style RISC-V image: j at 0, no-op table, LUI/ADDI for USBHS, SysTick, RCC, FLASH, GPIOA
function riscvFile() {
  const a = Buffer.alloc(0x2000);
  a.writeUInt32LE(0x0000006f | (0x100 << 20), 0);
  for (let i = 4; i < 0x100; i += 4) a.writeUInt32LE(0x13, i);
  let o = 0x1100;
  for (const c of [0x40023400, 0xe000f000, 0x40021000, 0x40022000, 0x40010800]) {
    const hi = ((c + 0x800) & 0xfffff000) >>> 0, lo = (c - hi) << 20 >> 20;
    a.writeUInt32LE((hi | (10 << 7) | 0x37) >>> 0, o);
    a.writeUInt32LE((((lo & 0xfff) << 20) | (10 << 15) | (10 << 7) | 0x13) >>> 0, o + 4);
    o += 8;
  }
  return a;
}
(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(mock);
  await p.goto(`http://127.0.0.1:${PORT}/?boxes`);
  await p.waitForFunction(() => document.querySelectorAll(".dev").length >= 4);
  const cards = await p.$$eval(".dev:not(#w669card)", (ds) => ds.map((d) => d.textContent.replace(/\s+/g, " ")));
  ok(/Witmod W669/.test((await p.textContent("#w669card")) || ""), "the W669 case-free box is offered beside the cards (w669_ui.cjs tests it)");
  ok(cards.length === 4, `4 cards: ${cards.length}`);
  ok(cards.some((c) => /Razer Huntsman V3 Pro/.test(c) && /Not possible yet/.test(c) && /never sends Razer keyboards anything/.test(c)), "Razer Huntsman V3 Pro: not possible yet, nothing is ever sent to it");
  ok(cards.some((c) => /SteelSeries Apex Pro TKL \(2023\)/.test(c) && /SteelSeries GG/.test(c) && /Not tried on a real one yet: Soul HE can learn the way/.test(c)), "SteelSeries Apex Pro TKL 2023: maybe through SteelSeries GG's updater");
  ok(cards.some((c) => /AULA WIN 60 \/ 68 HE \(standard\)/.test(c) && /Artery AT32F405/.test(c) && /BOOT pad/.test(c)), "AULA WIN 68 HE (W669): Artery AT32F405, recovery mode with the BOOT pad");
  ok(cards.some((c) => /MelGeek MADE68 Pro/.test(c) && /HPMicro RISC-V/.test(c) && /open the case once/.test(c) && /Soul HPM/.test(c) && /open-the-case box/.test(c)), "MelGeek MADE68 Pro: HPMicro RISC-V, open the case once (beta, Soul HPM in the open-the-case box)");
  ok(!cards.some((c) => /Install|Build Soul/.test(c)), "no install or build button on any of them");
  await p.click(".dev:has-text('Razer') >> text=Save keyboard info");
  await p.waitForFunction(() => window.__info);
  ok((await p.evaluate(() => window.__sent)).length === 0, "nothing was opened or sent to any of these keyboards");
  // The send guard is on the real HIDDevice too (when the browser has one)
  const guard = await p.evaluate(() => (typeof HIDDevice === "undefined" ? "none" : String(!!HIDDevice.prototype.__soulGuard)));
  ok(guard === "none" || guard === "true", `send guard installed on HIDDevice (${guard})`);
  // Which keyboards work
  await p.click("#moreways > summary");
  await p.click("text=Which keyboards work?");
  const sup = (await p.textContent("#supported")).replace(/\s+/g, " ");
  ok(/MelGeek/.test(sup) && /Razer/.test(sup) && /SteelSeries Apex Pro TKL/.test(sup) && /Redragon K673/.test(sup) && /DrunkDeer A75 Ultra/.test(sup) && /Pulsar/.test(sup), "Which keyboards work lists the new brands");
  // Check a firmware file: a RISC-V update file
  await p.evaluate(() => { document.getElementById("moreways").open = true; document.getElementById("otherways").open = true; document.getElementById("getfw").open = true; });
  await p.setInputFiles("#checkfile", { name: "Halo65HE_V119.bin", mimeType: "application/octet-stream", buffer: riscvFile() });
  await p.waitForFunction(() => document.querySelector("#caught .dev"));
  const got = (await p.textContent("#caught .dev")).replace(/\s+/g, " ");
  ok(/RISC-V/.test(got) && /WCH CH32V/.test(got) && /Chip check/.test(got) && /needs a port/.test(got), "the file check names the RISC-V chip in plain words");
  await (await p.$("#caught")).screenshot({ path: "/tmp/ui-chipid.png" });
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
