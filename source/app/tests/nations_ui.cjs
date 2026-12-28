// Luminkey box (app/nationsui.mjs) end to end in the page, with the pretend
// Magger60 (app/fake_nations.mjs) as WebHID devices that change with its mode:
//  A. Only "Save the whole chip" is offered at first.
//  B. Save: read twice, kept in the program and saved as a 512 KB file.
//  C. Install Soul: the stock firmware restarts in update mode, Soul + the
//     keyboard's own settings go on, every byte checked, Soul starts.
//  D. The way back from Soul's card (nationsSoulActions): Soul leaves, the
//     stock firmware goes back byte for byte.
//  E. A read that differs: nothing kept, no install offered.
//  F. Two keyboards: with another one already in update mode nothing restarts
//     and nothing is written, from the box or from Soul's card.
//  G. The saved copy of one Magger60 does not go on another one, from the
//     stock firmware or from Soul.
// usage: PORT=8741 node app/tests/nations_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = (flaky) => {
  const L = { connect: [], disconnect: [] };
  const devs = {};
  const hidDev = (kb, vendorId, productId, collections) => {
    const on = [];
    return { vendorId, productId, productName: "Magger60 HE", collections, opened: false,
      async open() { this.opened = true; },
      addEventListener: (t, f) => t === "inputreport" && on.push(f),
      removeEventListener: (t, f) => { const i = on.indexOf(f); if (i >= 0) on.splice(i, 1); },
      async sendReport(id, data) {
        const r = await kb.request(new Uint8Array(data));
        if (r) Promise.resolve().then(() => on.slice().forEach((f) => f({ data: new DataView(r.buffer) })));
      } };
  };
  const now = (kb) => (kb.mode === "stock" ? [devs.stock] : kb.mode === "boot" ? [devs.boot] : []);
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => { const kb = window.__kb; if (!kb) return []; const l = now(kb); return !window.__other ? l : window.__other === "first" ? [devs.other, ...l] : [...l, devs.other]; },
    requestDevice: async () => [],
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.alert = (t) => { window.__alerts.push(t); };
  window.__alerts = [];
  window.__saved = [];
  window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT " + rel); return new Uint8Array(await r.arrayBuffer()); },
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveSettings: async () => "", saveInfo: async () => "", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_nations.mjs");
    const chip = F.makeChip();
    const kb = new F.FakeMagger60(F.makeChip(), flaky ? { flakyAt: 0x30000 } : {});
    devs.stock = hidDev(kb, 0x19f5, 0xfb49, [{ usagePage: 1, usage: 6 }, { usagePage: 1, usage: 0 }]);
    devs.boot = hidDev(kb, 0x19f5, 0xaf1f, [{ usagePage: 0xff00, usage: 1 }]);
    // another Magger60, in update mode: plugged in when window.__other is set
    window.__kb2 = new F.FakeMagger60(F.makeChip({ seed: 9 }), { mode: "boot" });
    devs.other = hidDev(window.__kb2, 0x19f5, 0xaf1f, [{ usagePage: 0xff00, usage: 1 }]);
    Object.assign(window, { __F: F, __kb: kb, __chip: chip });
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const page = async (flaky = false) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(mock, flaky);
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    await p.evaluate(() => localStorage.removeItem("soulhe-nations-chip"));
    await p.evaluate(() => import("/nationsui.mjs").then((m) => m.renderNations()));
    await p.waitForSelector("#nationscard");
    return p;
  };
  const msg = (p, re, ms = 120000) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#nxmsg")?.textContent || ""), re, { timeout: ms });

  const p = await page();
  // A
  const t0 = await p.textContent("#nationscard");
  ok(/Magger60 HE/.test(t0) && /beta/.test(t0) && (await p.$("#nxsave")) && !(await p.$("#nxinstall")), "A: the box offers only 'Save the whole chip' first");
  // B
  await p.click("#nxsave");
  await msg(p, "Whole chip saved|reads|bad");
  ok(/both reads matched/.test(await p.textContent("#nxmsg")), "B: " + (await p.textContent("#nxmsg")).slice(0, 90));
  const sv = await p.evaluate(() => ({ saved: window.__saved, kept: !!localStorage.getItem("soulhe-nations-chip"), mode: window.__kb.mode, same: window.__kb.flash.every((v, i) => v === window.__chip[i]) }));
  ok(sv.saved.length === 1 && sv.saved[0].size === 0x80000 && sv.kept && sv.mode === "stock" && sv.same, "B: 512 KB copy kept and saved; the keyboard unchanged");
  await p.waitForSelector("#nxinstall");
  // C
  await p.click("#nxinstall");
  await msg(p, "Soul N32H HE is on|problem|missing|Nothing");
  const c = await p.evaluate(async () => {
    const kb = window.__kb, N = await import("/nations.mjs");
    const soul = new Uint8Array(await (await fetch("/firmware/nations/Soul-N32H-v1.20.0.bin")).arrayBuffer());
    const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    return { msg: document.querySelector("#nxmsg").textContent, mode: kb.mode, soul: eq(kb.flash.subarray(N.L.app, N.L.app + soul.length), soul),
      settings: eq(kb.flash.subarray(N.L.settings, N.L.settingsEnd), window.__chip.subarray(N.L.settings, N.L.settingsEnd)), forbidden: kb.forbidden.length, violations: kb.violations,
      enter: kb.sent.filter((s) => s.p[0] === 0x5f).length };
  });
  ok(/Soul N32H HE is on/.test(c.msg) && c.mode === "soul", "C: Soul installed and started: " + c.msg.slice(0, 60));
  ok(c.soul && c.settings && c.forbidden === 0 && c.violations === 0 && c.enter === 1, "C: Soul at 0x08008000, settings pages unchanged, one enter packet, nothing outside the protocols");
  // D
  const d = await p.evaluate(async () => {
    const kb = window.__kb, m = await import("/nationsui.mjs");
    const link = { cmd: async (id, mode) => { const o = new Uint8Array(64); o[0] = id; o[1] = mode; await kb.request(o); throw new Error("restarting"); } };
    const acts = m.nationsSoulActions(link);
    await acts.find(([t]) => /stock Luminkey firmware back/.test(t))[1]();
    return { mode: kb.mode, same: kb.flash.subarray(0x8000).every((v, i) => v === window.__chip[0x8000 + i]), boot: kb.flash.subarray(0, 0x6000).every((v, i) => v === window.__chip[i]), alerts: window.__alerts };
  });
  ok(d.mode === "stock" && d.same && d.boot && d.alerts.length === 0, "D: from Soul's card the stock firmware goes back byte for byte " + d.alerts.join(" "));
  ok(p.errs.length === 0, "no page errors " + p.errs.join(" | "));
  await p.close();
  // E
  const q = await page(true);
  await q.click("#nxsave");
  await msg(q, "differ|saved");
  ok(/differ/.test(await q.textContent("#nxmsg")) && !(await q.$("#nxinstall")) && !(await q.evaluate(() => localStorage.getItem("soulhe-nations-chip"))), "E: two reads that differ: nothing kept, no install offered");
  await q.close();
  // F
  const save = async (w) => { await w.click("#nxsave"); await msg(w, "both reads matched"); };
  const soulLink = `(kb) => ({ cmd: async (id, ...a) => { const o = new Uint8Array(64); o[0] = id; o.set(a, 1); const r = await kb.request(o); if (!r) throw new Error("restarting"); return r; } })`;
  const act = (w, js, text) => w.evaluate(async ([js, link, text]) => { const m = await import("/nationsui.mjs"); await m.nationsSoulActions(eval(link)(eval(js))).find(([t]) => t.includes(text))[1](); }, [js, soulLink, text]);
  const said = (w) => w.evaluate(() => document.querySelector("#nxmsg")?.textContent || window.__alerts.join(" "));
  const wrote = (w) => w.evaluate(() => [window.__kb, window.__kb2].map((k) => k.ops.length));
  for (const order of ["first", "last"]) {
    const w = await page();
    await save(w);
    await w.evaluate((o) => { window.__other = o; }, order);
    await w.click("#nxinstall");
    await msg(w, "Unplug the other|is on|problem");
    ok(/Unplug the other one/.test(await said(w)) && (await wrote(w)).join() === "0,0" && await w.evaluate(() => window.__kb.mode === "stock"), `F: another one in update mode, listed ${order}: install does not start, nothing restarted: ` + (await said(w)));
    // Soul's card: the same
    await w.evaluate(() => { const s = window.__chip.slice(); window.__kb.flash.set(s); window.__kb.mode = "soul"; window.__alerts = []; });
    await act(w, "window.__kb", "stock Luminkey firmware back");
    ok(/Unplug the other one/.test(await said(w)) && (await wrote(w)).join() === "0,0" && await w.evaluate(() => window.__kb.mode === "soul"), `F: and from Soul's card, listed ${order}: Soul keeps running`);
    // both in update mode already
    await w.evaluate(() => { window.__kb.mode = "boot"; document.querySelector("#nxmsg") && (document.querySelector("#nxmsg").textContent = ""); });
    await w.evaluate(() => import("/nationsui.mjs").then((m) => m.renderNations()));
    await w.waitForSelector("#nxstock");
    await w.click("#nxstock");
    await msg(w, "in update mode. Unplug|back, with");
    ok(/Unplug the other one/.test(await said(w)) && (await wrote(w)).join() === "0,0", `F: two in update mode, listed ${order}: nothing is erased`);
    ok(w.errs.length === 0, "F: no page errors " + w.errs.join(" | "));
    await w.close();
  }
  // G
  {
    const w = await page();
    await save(w);
    await w.evaluate(() => { window.__kb.flash.set(window.__F.makeChip({ seed: 9 })); });   // the other keyboard, plugged in instead
    await w.click("#nxinstall");
    await msg(w, "Save again|is on|problem");
    ok(/Save again/.test(await said(w)) && (await wrote(w)).join() === "0,0" && await w.evaluate(() => window.__kb.mode === "stock"), "G: another Magger60 than the saved one: install does not start: " + (await said(w)));
    await w.evaluate(() => { window.__kb.mode = "soul"; window.__alerts = []; });
    await act(w, "window.__kb", "stock Luminkey firmware back");
    ok(/another keyboard/.test(await said(w)) && (await wrote(w)).join() === "0,0" && await w.evaluate(() => window.__kb.mode === "soul"), "G: Soul on another Magger60: the saved copy does not go on it: " + (await said(w)));
    await w.evaluate(() => { window.__kb.flash.set(window.__chip); });
    await act(w, "window.__kb", "stock Luminkey firmware back");
    ok(await w.evaluate(() => window.__kb.mode === "stock" && window.__kb.flash.subarray(0x8000).every((v, i) => v === window.__chip[0x8000 + i])), "G: on its own keyboard it does: " + (await said(w)));
    ok(w.errs.length === 0, "G: no page errors " + w.errs.join(" | "));
    await w.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
