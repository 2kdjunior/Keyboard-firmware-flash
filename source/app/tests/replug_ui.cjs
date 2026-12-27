// 3.0: keyboards that come, go, sleep and don't answer. A pretend USB with two
// Soul keyboards: a keyboard that is slow after plugging in is tried again;
// one that went deaf while the PC slept is connected again; the other one
// takes over when the shown one is unplugged; each has its own kept copies;
// a copy of one goes onto the other, bigger one, key for key; a keyboard that
// comes back at its defaults is asked about.
// usage: PORT=8817 node replug_ui.cjs
const { chromium } = require("playwright");
const mock = () => {
  const L = { connect: [], disconnect: [] }, hid = [], all = {};
  class Hid {
    constructor(name, fk, usb) { Object.assign(this, { name, fk, vendorId: 0x1209, productId: 1, productName: usb, opened: false, ls: [], deaf: 0, collections: [{ usagePage: 0xffab, usage: 1 }] }); }
    async open() { this.opened = true; } async close() { this.opened = false; this.ls = []; this.deaf = 0; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); } removeEventListener() {}
    async sendReport(id, data) {
      if (!this.opened || !hid.includes(this)) throw new Error("not open");
      window.cmds = (window.cmds || 0) + 1;
      if (this.fail) { this.fail--; throw new Error("The device is busy."); }
      if (this.deaf) return;
      const dv = new DataView(Uint8Array.from(await this.fk(new Uint8Array(data))).buffer);
      setTimeout(() => this.ls.forEach((f) => f({ data: dv, reportId: 0 })), 0);
    }
  }
  window.make = async (name, o) => {
      const { fakeKeyboard } = await import("/fake.mjs"), { UI_BOARDS } = await import("/ui/boards.mjs"), b = UI_BOARDS[o.usb];
      all[name] = new Hid(name, fakeKeyboard({ serial: o.serial, ...(b && { board: { numKeys: b.numKeys, keymap: b.defaultKeymap, pairs: b.pairs } }) }), o.usb || "Soul 68 HE");
  };
  window.plug = (name, o = {}) => {
    const d = all[name]; d.opened = false; d.ls = []; d.fail = o.fail || 0; hid.push(d); L.connect.forEach((f) => f({ device: d }));
  };
  window.unplug = (n) => { const d = all[n]; hid.splice(hid.indexOf(d), 1); d.opened = false; L.disconnect.forEach((f) => f({ device: d })); };
  window.nameless = (n) => { all[n].productName = ""; };
  window.deafen = (n) => { all[n].deaf = 1; };
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => [...hid], addEventListener: (t, f) => L[t]?.push(f), removeEventListener() {} } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.files = {};
  window.soulDesktop = { onCatcher() {}, readBundled: async () => new Uint8Array(8), watchGames: async () => ({ ok: true, current: null }), onForeground() {}, openFolder: async () => {},
    keepBackup: async (n, t) => { files[n] = t; }, keptBackups: async () => Object.keys(files), readBackup: async (n) => files[n], onWoke: (f) => { window.wake = f; }, onSeen: (f) => { window.see = f; } };
};
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1180, height: 860 } }), errs = [], loaded = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => /^\[backup\]/.test(m.text()) && console.log(m.text())); p.on("dialog", (d) => d.accept()); p.on("request", (r) => loaded.push(r.url().split("/").pop()));
  await p.addInitScript(mock);
  await p.goto(`http://127.0.0.1:${process.env.PORT || 8817}/index.html?keptquiet=300`);
  const name = () => p.textContent("#devname"), is = (n, ms = 9000) => p.waitForFunction((n) => document.querySelector("#devname").textContent === n && document.body.classList.contains("connected"), n, { timeout: ms }).then(() => true, () => false);
  const files = () => p.evaluate(() => Object.keys(files)), says = (re, ms = 9000) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").innerText), re.source, { timeout: ms }).then(() => true, () => false);

  const BIG = "Keychron K10 HE ANSI (Soul)";
  // made before the page shows another board: the pretend keyboard shares the page's board.js
  await p.evaluate(async (usb) => { const A = "AAAA00001111222233334444"; await make("A", { serial: A }); await make("A at its defaults", { serial: A }); await make("B", { serial: "BBBB00001111222233334444", usb }); }, BIG);
  await p.evaluate(() => plug("A", { fail: 2 }));
  ok(await is("Soul 68 HE"), "a keyboard that doesn't answer right after plugging in is tried again", (await name()) + " / " + (await p.innerText("#status")) + " / " + errs.join("|"));
  await p.waitForFunction(() => Object.keys(files).length === 1, null, { timeout: 8000 });
  ok(/^Soul-68-HE_[0-9a-f]{8}_.*_auto\.json$/.test((await files())[0]) && !/AAAA0000/.test(JSON.stringify(await p.evaluate(() => files))), "its settings are kept, without its chip number: " + (await files())[0]);
  await p.click("#presettype"); await says(/Typing setup/);
  await p.waitForFunction(() => Object.keys(files).length === 2, null, { timeout: 8000 });

  await p.evaluate(() => { deafen("A"); wake(); });
  await p.waitForTimeout(8000);
  ok(await is("Soul 68 HE") && (await p.evaluate(() => { document.querySelector('.tabs [data-tab="board"]').click(); return true; })) && /Typing/.test(await p.textContent("#devprof")), "deaf after the PC slept: connected again by itself");
  const i0 = await p.evaluate(() => window.cmds); await p.waitForTimeout(3500); const n0 = await p.evaluate(() => window.cmds), idle = n0 - i0; await p.evaluate(() => wake()); await p.waitForTimeout(3500);
  ok((await p.evaluate(() => window.cmds)) - n0 < idle + 15, "one that still answers is left alone", `${idle} commands without, ${(await p.evaluate(() => window.cmds)) - n0} with`);

  await p.evaluate(() => plug("B")); await p.waitForTimeout(800);
  ok((await name()) === "Soul 68 HE", "a second one plugged in: the page stays on the first");
  await p.evaluate(() => { localStorage.setItem("soulhe-madlions-settings", JSON.stringify({ pid: 0x105c, name: "MAD68 HE", at: new Date().toISOString(), raw: {}, applied: false })); unplug("A"); });
  ok(await p.waitForFunction(() => document.querySelector("#kb").children.length === 104 && document.body.classList.contains("connected"), null, { timeout: 9000 }).then(() => true, () => false), "the first unplugged: the other one takes over, no empty page");
  ok(await is("Keychron K10 HE ANSI"), "and it goes by its own name", await name());
  ok(await p.evaluate(() => { const v = JSON.parse(localStorage.getItem("soulhe-madlions-settings")); localStorage.removeItem("soulhe-madlions-settings"); return !v.kb; }) && !(await p.isVisible("#importbox")), "a MadLions keyboard's own settings are not taken by, or offered to, a Keychron");
  await p.waitForFunction(() => Object.keys(files).length === 3, null, { timeout: 8000 });
  await p.click('.tabs [data-tab="board"]');
  ok((await p.locator("#shkept > ul [data-kept]").count()) === 1 && (await p.locator('[data-fold="keptother"] [data-kept]').count()) === 1, "it shows its own copies, and the other keyboard's newest apart");
  await p.click('[data-fold="keptother"] summary'); await p.click('[data-fold="keptother"] [data-kept]');
  await p.waitForSelector("#shgo"); const first = await p.textContent("#shpreview");
  ok(/Saved on Soul 68 HE, which has other keys/.test(first) && /keys here aren't in it and stay as they are/.test(first) && !/Restored|are back/.test(await p.textContent("#status")), "a copy of a keyboard with other keys: what goes where is shown first, nothing is written yet", first);
  await p.click("#shgo");
  const w = await says(/Your settings are back on the keyboard/, 30000); ok(w && /Typing/.test(await p.textContent("#devprof")) === false, "the 68-key copy goes onto the 104-key keyboard", await p.innerText("#status"));
  const depth = await p.evaluate(() => { const at = (t) => [...document.querySelectorAll("#kb .k")].find((e) => e.querySelector(".lab").textContent === t)?.querySelector(".sub").textContent; return [at("A"), at("Num 7")]; });
  ok(depth[0] === "1.5" && depth[1] !== "1.5", "A has its 1.50 mm, the number pad keeps its own", depth.join());
  await p.waitForSelector("#shundo"); await p.click("#shundo"); ok(await says(/Restore undone/, 30000), "with Undo");

  await p.evaluate(() => unplug("B")); await p.waitForTimeout(400);
  await p.evaluate(() => plug("A at its defaults"));   // been to the stock firmware and back
  ok(await is("Soul 68 HE") && await p.waitForSelector("#backbar:not(.hidden)", { timeout: 9000 }).then(() => true, () => false), "back at its defaults: asked if its settings should go back on");
  await p.click("#backgo"); ok(await says(/Your settings are back/, 30000) && /Typing/.test(await p.textContent("#devprof")), "yes: they are back");
  await p.evaluate(() => unplug("A at its defaults")); await p.waitForTimeout(3200);
  ok(!(await p.evaluate(() => document.body.classList.contains("connected"))) && /was unplugged/.test(await p.innerText("#status")), "the last one unplugged: said plainly");
  // a Soul keyboard that gives no USB name: 68 keys, but whose? Plain rows, never the MAD68 HE's picture
  await p.evaluate(async (usb) => { await make("no name", { serial: "CCCC00001111222233334444", usb }); nameless("no name"); plug("no name"); }, "Keychron K6 HE ANSI (Soul)");
  ok(await is("Your keyboard") && (await p.$$eval("#kb .k", (k) => new Set(k.map((x) => x.style.width)).size === 1 && k.length === 68)), "no USB name: its 68 keys in plain rows, no other keyboard's picture or name", await name());
  ok(await p.waitForFunction(() => /Connected to Soul on your keyboard/.test(document.querySelector("#status").textContent), null, { timeout: 5000 }).then(() => true, () => false), "and it is called your keyboard", await p.textContent("#status") + " / " + (await p.getAttribute("#status", "class")));
  ok(!errs.length, "no page errors", errs.join(" | "));
  await b.close(); console.log(fails ? `${fails} FAILED` : "all ok"); process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
