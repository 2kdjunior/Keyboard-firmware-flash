// The small Soul images on the page: what they leave out is not shown, nothing
// asks for it; and "Install Soul" for any keyboard on the probe screen.
// usage: PORT=8811 node small_ui.cjs   (app served there)
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), errs = [];
  const open = async (q, init) => {
    const ctx = await b.newContext({ viewport: { width: 1180, height: 1000 } });
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept());
    await p.goto(`http://127.0.0.1:${PORT}/${q}`);
    return p;
  };
  const shown = (p, s) => p.$eval(s, (e) => getComputedStyle(e).display !== "none");
  for (const small of [false, true]) {
    const p = await open(small ? "?pretend=small" : ""), w = small ? "small" : "full";
    await p.click("#pretend");
    await p.waitForFunction(() => document.body.classList.contains("connected"));
    for (const s of ["#cardqs", "#cardmt", "#cardfp", '.subtabs [data-tab="lowest"]', "#pr-low"]) ok((await shown(p, s)) === !small, `${w}: ${s} ${small ? "is not there" : "is there"}`);
    ok((await p.$$("#techsmall")).length === (small ? 1 : 0), `${w}: ${small ? "one line says what is left out" : "no such line"}`);
    await p.click('.tabs button[data-tab="keys"]');
    ok(await p.isVisible("#kb .k"), `${w}: the keys are shown`);
    await p.waitForSelector("#gd-misclick", { state: "attached", timeout: 5000 }).catch(() => {});
    if (await p.$("#gd-misclick")) ok((await shown(p, "#gd-misclick")) === !small, `${w}: the misclick key`);
    await p.context().close();
  }
  const probe = () => {
    if (location.protocol !== "http:") return;
    const ready = import("/fake_probe.mjs").then((m) => { window.__dev = m.fakeProbe({ chip: "gd32f303", via: "usb" }); });
    const list = async () => { await ready; return [window.__dev]; };
    Object.defineProperty(navigator, "usb", { value: { getDevices: list, requestDevice: async () => (await list())[0], addEventListener() {} } });
    window.soulDesktop = { readBundled: async (r) => new Uint8Array(await (await fetch("/" + r)).arrayBuffer()), saveFirmware: async (k, n) => n, saveInfo: async () => "x", saveSettings: async () => "x", onCatcher() {}, openCatcher: async () => {} };
    window.confirm = (t) => { window.__asked = t; return true; };
  };
  for (const tick of [false, true]) {
    const p = await open("?boxes", probe);
    const wait = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#probestatus").textContent), re.source, { timeout: 60000 });
    await p.click("#moreways > summary"); await p.click("#probeui > summary");
    await p.click("#probeusb"); await wait(/Probe connected/);
    await p.click("#probeid"); await p.waitForSelector("#probeany");
    ok(await p.isDisabled("#probeany") && /not tried on a real one/.test(await p.textContent("#probeany")), "GD32F303: Install Soul waits for the save, and says it was never tried");
    await p.click("#probesave"); await wait(/Saved the whole chip/);
    const writes = () => p.evaluate(() => window.__dev.chip.log.filter((l) => l[0] === "w").length);
    const before = await writes();
    await p.click("#probeany"); await p.waitForSelector("#probelast");
    ok((await writes()) === before && !(await p.isChecked("#probeselftick")), "no way back found: said first, not ticked, nothing written");
    if (tick) await p.check("#probeselftick");
    await p.click("#probeselfgo"); await wait(/Soul is on/);
    const asked = await p.evaluate(() => window.__asked);
    ok(/deleting its own first page/.test(asked) === tick && (await writes()) > before, tick ? "ticked: with the last resort, and the question says so" : "not ticked: Soul goes on without it");
    ok(await p.evaluate(() => !window.__dev.chip.log.some((l) => ["option-bytes-write", "mass-erase"].includes(l[0]))), "no option bytes, no mass erase");
    await p.context().close();
  }
  ok(!errs.length, `no page errors ${errs.join("; ").slice(0, 300)}`);
  await b.close();
  console.log(fails ? `${fails} failed` : "all good");
  process.exit(fails ? 1 : 0);
})();
