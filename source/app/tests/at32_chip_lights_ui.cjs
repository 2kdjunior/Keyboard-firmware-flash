// The lights of a board with a light chip and a ready light map (the MAD Light
// 60 HE) in the program: a Soul AT32 keyboard in JS (at32_lights_mock.mjs,
// board ml60) with its keys set up. "Turn on the lights", the Lighting page,
// off for good, set up again; the lights stay dark; the pins refused; an older
// Soul AT32 that can't drive the chip.
//
// usage: node at32_chip_lights_ui.cjs   (app on 127.0.0.1:$PORT by app/run.py)
//   SHOTS=DIR also saves pictures there
const { chromium } = require("playwright");

const mock = ({ opts, seen }) => {
  const ls = { connect: [], disconnect: [] }, hid = [];
  window.__confirms = [];
  window.__seen = seen;
  class Hid {
    constructor(onReport) { Object.assign(this, { vendorId: 0x1209, productId: 0x0001, productName: "Soul AT32 HE", opened: false, onReport, ls: [] }); this.collections = [{ usagePage: 0xffab, usage: 1 }]; }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    reply(bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  async function soulBoots() {
    const { fakeKeyboard } = await import("/fake.mjs");
    const { decodeBlock } = await import("/at32block.mjs");
    const { LIGHT_WIRE } = await import("/at32light.mjs");
    const m = await import("/tests/at32_lights_mock.mjs");
    const pk = window.__pk = m.pretendKeyboard({ board: "ml60", ...opts });
    const blk = decodeBlock(m.ml60Wiring()), trns = new Array(blk.numKeys).fill(1);
    const fk = fakeKeyboard({ at32: { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]], extra: pk.tx } });
    const d = new Hid(async (dd, q) => dd.reply(q[0] === LIGHT_WIRE.id || q[0] === 0xca ? await pk.tx(q) : await fk(q)));
    hid.push(d); ls.connect.forEach((g) => g({ device: d }));
  }
  const ready = soulBoots();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [...hid], addEventListener: (t, f) => ls[t] && ls[t].push(f) } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "C:\\x", saveInfo: async (name, text) => { window.__report = { name, text }; return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = (t) => { window.__confirms.push(String(t)); return /lights come on/.test(t) ? window.__seen : true; };
};

(async () => {
  let fails = 0;
  const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const SHOTS = process.env.SHOTS;
  async function open(opts = {}, seen = true) {
    const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await p.addInitScript(mock, { opts, seen });
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
    await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 30000 });
    await p.click('.tabs [data-tab="light"]');
    await p.waitForSelector("#lightbox:not(.hidden)", { timeout: 20000 });
    return { p, errs, box: () => p.textContent("#lightbox"), status: () => p.textContent("#status"), asked: () => p.evaluate(() => window.__confirms),
      statusIs: (re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: 15000 }),
      shot: async (n) => { if (SHOTS) await (await p.$("#lightbox")).screenshot({ path: `${SHOTS}/${n}.png` }); } };
  }

  {
    const t = await open();
    await t.p.click('.tabs [data-tab="light"]');
    const controls = () => t.p.isVisible("#rgbsave");
    ok(/nothing to find/.test(await t.box()) && (await t.p.textContent("#lstart")) === "Turn on the lights", "the lights are off: one button, Turn on the lights");
    ok(!/Find the lights/.test(await t.box()), "no light finder on this keyboard");
    ok(!(await controls()), "Lights page: only the way to turn them on, no controls yet");
    await t.shot("chip-off");
    await t.p.click("#lstart");
    await t.statusIs(/The lights are on/);
    ok(/65 lights, 61 keys lit/.test(await t.status()), "status: " + await t.status());
    ok((await t.asked()).length === 1 && /lights come on/.test((await t.asked())[0]), "asked one thing: did they come on");
    ok(/set up: 65 lights/.test(await t.box()) && await controls(), "saved: the card says so and the controls are there");
    const st = await t.p.evaluate(() => ({ n: window.__pk.st.savedBytes.length, order: window.__pk.st.savedBytes[8], tests: window.__pk.st.tests }));
    ok(st.n === 909 && st.order === 4 && st.tests === 0, `the keyboard has the 909-byte light chip block, no test frames (${JSON.stringify(st)})`);
    await t.shot("chip-on");
    await t.p.click("#lforget");
    await t.statusIs(/The lights are off\. Press Turn on the lights/);
    ok(!(await controls()) && (await t.p.textContent("#lstart")) === "Turn on the lights", "off for good: back to the one button");
    ok(/^Turn the lights off for good\?/.test((await t.asked())[1]), "asked first");
    await t.p.click("#lstart");
    await t.statusIs(/The lights are on/);
    await t.p.click("#lstart");
    await t.p.waitForFunction(() => window.__confirms.filter((c) => /lights come on/.test(c)).length === 3, null, { timeout: 15000 });
    ok(true, "Set the lights up again runs it once more");
    ok(!/P[A-F]\d+|0x|undefined|\u2014/.test((await t.asked()).join() + await t.box()), "no pin names or codes");
    ok(t.errs.length === 0, "no page errors " + JSON.stringify(t.errs));
  }
  for (const [answered, re] of [[0, /did not answer Soul/], [1, /answers Soul/]]) {
    const t = await open({ answered }, false);
    await t.p.click("#lstart");
    await t.statusIs(/did not come on/);
    ok(re.test(await t.p.textContent("#lnote")) && /Look at the controls above first/.test(await t.p.textContent("#lnote")), `dark (chip answered ${answered}): ${await t.p.textContent("#lnote")}`);
    ok(await t.p.evaluate(() => !!window.__pk.st.saved), "the lights stay saved");
    if (!answered) await t.shot("chip-dark");
    await t.p.click("#lreport");
    await t.statusIs(/Saved the lights report/);
    const rep = await t.p.evaluate(() => window.__report.text);
    ok(new RegExp(`chip answered: ${answered ? "yes" : "no"}`).test(rep) && /lights come on: no/.test(rep) && /AW20216S/.test(rep), "the report says so");
    ok(t.errs.length === 0, "no page errors " + JSON.stringify(t.errs));
  }
  {
    const t = await open({ commitReason: 15 });
    await t.p.click("#lstart");
    await t.statusIs(/did not keep the lights/);
    ok(/another chip holds the light chip's select or clock pin/.test(await t.status()) && await t.p.isVisible("#lreport") && !(await t.p.isDisabled("#lstart")), "refused: says why, offers the report, can be tried again");
    ok((await t.asked()).length === 0, "nothing asked");
  }
  {
    const t = await open({ lightOps: 2 });
    const text = await t.box();
    ok(/needs a newer Soul AT32 on it \(1\.12\.0 or later\)/.test(text) && /press Update on this page/.test(text) && !(await t.p.$("#lstart")), "older Soul AT32: says how to get the lights, no button that can't work");
    await t.shot("chip-old");
    ok(/Restart in MadLions' update mode/.test(await t.p.textContent("#home")), "and that button is on the page");
    if (SHOTS) await t.p.screenshot({ path: `${SHOTS}/chip-old-page.png` });
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
