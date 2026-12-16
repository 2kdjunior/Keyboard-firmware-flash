// Other brands on the home page: an Attack Shark (RongYuan) board, a Keychron
// Q6 HE, an AULA HERO 68 HE and a webcam plugged in at once. Each known board
// gets a card saying what it needs (the RongYuan one: check its model, then
// no case opening or the recovery mode), nothing is sent to any of them, the webcam
// is ignored, and Which keyboards work lists the brands.
// usage: node brands_ui.cjs   (app served on :8768)
const { chromium } = require("playwright");
const mock = () => {
  window.__sent = [];
  const mk = (vendorId, productId, productName) => ({ vendorId, productId, productName, opened: false, collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xffff, usage: 1 }],
    open: async function () { this.opened = true; window.__sent.push("open"); }, close: async () => {}, addEventListener() {},
    sendReport: async () => window.__sent.push("report"), sendFeatureReport: async () => window.__sent.push("feature"), receiveFeatureReport: async () => window.__sent.push("getfeature") });
  const devices = [mk(0x3151, 0x5030, "X68PRO HE"), mk(0x3434, 0x0b60, "Keychron Q6 HE"), mk(0x372e, 0x103e, "AULA HERO 68 HE"), mk(0x0c45, 0x6366, "USB Camera")];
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
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/");
  await p.waitForFunction(() => document.querySelectorAll(".dev").length >= 3);
  const cards = await p.$$eval(".dev", (ds) => ds.map((d) => d.textContent.replace(/\s+/g, " ")));
  ok(cards.length === 3, `3 cards (the webcam is left out): ${cards.length}`);
  ok(cards.some((c) => /RongYuan/.test(c) && /Attack Shark/.test(c) && /recovery mode/.test(c) && /BOOT pad/.test(c) && /saved first/.test(c)), "Attack Shark board: RongYuan, through the chip's recovery mode (BOOT pad, whole chip saved first)");
  ok(cards.some((c) => /Keychron Q6 HE/.test(c) && /STM32F401/.test(c)), "Keychron Q6 HE: STM32F401, possible later");
  ok(cards.some((c) => /AULA HERO/.test(c) && /closer look/.test(c)), "AULA HERO 68 HE: needs a closer look");
  ok(!cards.some((c) => /Install|Build Soul/.test(c)), "no install or build button on any of them");
  await p.click(".dev:has-text('Attack Shark') >> text=Save keyboard info");
  await p.waitForFunction(() => window.__info);
  const info = await p.evaluate(() => window.__info);
  ok(/VID_3151&PID_5030/.test(info) && /What this program knows/.test(info) && /photo of the chip/.test(info), "keyboard info file names the IDs, what is known and what to send");
  ok((await p.evaluate(() => window.__sent)).length === 0, "nothing was opened or sent to any of these keyboards");
  await p.click("text=Which keyboards work?");
  const sup = (await p.textContent("#supported")).replace(/\s+/g, " ");
  ok(/ATK68 V2 Pro/.test(sup) && /Attack Shark/.test(sup) && /Keychron Q0-Q6/.test(sup) && /AULA HERO/.test(sup) && /Sonix/.test(sup), "Which keyboards work lists ATK, Attack Shark, Keychron and AULA");
  await (await p.$("#home")).screenshot({ path: "/tmp/ui-brands.png" });
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
})();
