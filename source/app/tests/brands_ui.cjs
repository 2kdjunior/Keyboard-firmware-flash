// Other brands on the home page: an Attack Shark (RongYuan) board, a Keychron
// Q6 HE, an AULA HERO 68 HE and a webcam plugged in at once. Each known board
// gets a card saying what it needs (the RongYuan one: check its model, then
// no case opening or the recovery mode), nothing is sent to any of them, the webcam
// is ignored, and Which keyboards work lists the brands. Round 2 adds a
// GravaStar Mercury V75 (SparkLink, ARM), an MCHOSE Ace 68 GT (WCH RISC-V), a
// FuryCube M30HE on NuPhy's vendor ID and a WLMOUSE mouse (not listed).
// usage: PORT=8773 node brands_ui.cjs   (app served on PORT, default 8768)
const { chromium } = require("playwright");
const mock = () => {
  window.__sent = [];
  const mk = (vendorId, productId, productName) => ({ vendorId, productId, productName, opened: false, collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xffff, usage: 1 }],
    open: async function () { this.opened = true; window.__sent.push("open"); }, close: async () => {}, addEventListener() {},
    sendReport: async () => window.__sent.push("report"), sendFeatureReport: async () => window.__sent.push("feature"), receiveFeatureReport: async () => window.__sent.push("getfeature") });
  const devices = [mk(0x3151, 0x5030, "X68PRO HE"), mk(0x3434, 0x0b60, "Keychron Q6 HE"), mk(0x372e, 0x103e, "AULA HERO 68 HE"), mk(0x0c45, 0x6366, "USB Camera"),
    mk(0x1ca5, 0x2201, "GravaStar Mercury V75"), mk(0x3837, 0x3007, "MCHOSE Ace 68 GT"), mk(0x19f5, 0xfb28, "FuryCube M30HE"), mk(0x36a7, 0x0001, "WLMOUSE mouse")];
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => devices, requestDevice: async () => [], addEventListener() {} } });
  window.soulDesktop = { saveInfo: async (n, t) => { window.__info = t; return "C:\\x\\" + n; }, onCatcher() {}, openCatcher: async () => {}, readBundled: async () => new Uint8Array() };
};
(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForFunction(() => document.querySelectorAll(".dev").length >= 6);
  const cards = await p.$$eval(".dev", (ds) => ds.map((d) => d.textContent.replace(/\s+/g, " ")));
  ok(cards.length === 6, `6 cards (the webcam and the mouse are left out): ${cards.length}`);
  ok(cards.some((c) => /RongYuan/.test(c) && /Attack Shark/.test(c) && /recovery mode/.test(c) && /BOOT pad/.test(c) && /saved first/.test(c)), "Attack Shark board: RongYuan, through the chip's recovery mode (BOOT pad, whole chip saved first)");
  ok(cards.some((c) => /Keychron Q6 HE/.test(c) && /STM32F401/.test(c)), "Keychron Q6 HE: STM32F401, possible later");
  ok(cards.some((c) => /AULA HERO/.test(c) && /closer look/.test(c) && /APM32F405/.test(c) && /one recording of the maker's updater/.test(c)), "AULA HERO 68 HE: needs a closer look (APM32F405 class, one recording of the updater)");
  ok(cards.some((c) => /GravaStar Mercury V75/.test(c) && /SparkLink/.test(c) && /closer look/.test(c)), "GravaStar Mercury V75: SparkLink ARM board, needs a closer look");
  ok(cards.some((c) => /MCHOSE Ace 68 GT/.test(c) && /RISC-V/.test(c) && /Not supported/.test(c)), "MCHOSE Ace 68 GT: WCH RISC-V, not supported");
  ok(cards.some((c) => /FuryCube M30HE/.test(c) && /RISC-V/.test(c) && /Not tried on a real one yet: Soul HE can learn the way/.test(c) && /Soul CH32V/.test(c) && /not offered yet/.test(c)) && !cards.some((c) => /FuryCube/.test(c) && /NuPhy Air75 HE box/.test(c)), "FuryCube M30HE on NuPhy's ID: WCH RISC-V, research (Soul CH32V, not offered), no NuPhy install");
  ok(!cards.some((c) => /Install|Build Soul/.test(c)), "no install or build button on any of them");
  await p.click(".dev:has-text('Attack Shark') >> text=Save keyboard info");
  await p.waitForFunction(() => window.__info);
  const info = await p.evaluate(() => window.__info);
  ok(/VID_3151&PID_5030/.test(info) && /What this program knows/.test(info) && /photo of the chip/.test(info), "keyboard info file names the IDs, what is known and what to send");
  ok((await p.evaluate(() => window.__sent)).length === 0, "nothing was opened or sent to any of these keyboards");
  await p.evaluate(() => { document.getElementById("moreways").open = true; });
  await p.click("text=Which keyboards work?");
  const sup = (await p.textContent("#supported")).replace(/\s+/g, " ");
  ok(/ATK68 V2 Pro/.test(sup) && /Attack Shark/.test(sup) && /Keychron Q0-Q6/.test(sup) && /AULA HERO/.test(sup) && /Sonix/.test(sup), "Which keyboards work lists ATK, Attack Shark, Keychron and AULA");
  ok(/MelGeek MADE68 Pro[^:]*an HPMicro chip: Soul HPM through the chip.s recovery mode/.test(sup) && /Soul CH32V/.test(sup) && /AULA MINI 60 HE PRO with stock firmware V1\.53/.test(sup) && /Nations N32/.test(sup) && /SparkLink boards/.test(sup) && /MCHOSE Mix 87 III/.test(sup) && /Witmod/.test(sup) && /Langtu BOOM68/.test(sup) && /Azoth 96 HE/.test(sup) && /Corsair K70 MAX \(most likely an NXP LPC55/.test(sup) && /Redragon K709PLB/.test(sup), "Which keyboards work has the round-2 brands (MelGeek open case once, SparkLink, MCHOSE, Witmod, Sonix, Nordic, Corsair, Bytech)");
  ok(!/MelGeek \(encrypted updates\)/.test(sup), "MelGeek is no longer listed as not possible");
  await (await p.$("#home")).screenshot({ path: "/tmp/ui-brands.png" });
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
