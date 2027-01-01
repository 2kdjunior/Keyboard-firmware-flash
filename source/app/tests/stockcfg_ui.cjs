// "Change its settings, no flashing" box (app/stockcfgui.mjs) end to
// end in the page, with the pretend keyboards (app/stockcfg/fake_*.mjs) as
// WebHID devices:
//  A. RongYuan RY5088 board: the box appears, reads nothing until "Read its
//     settings"; a Soul HE game setup, one key edited, Snap Tap A/D and the
//     polling rate are written and read back; Undo puts every value back;
//     no unknown or dangerous command reaches the keyboard; the Home card says
//     settings can change without flashing.
//  B. AULA MINI 60 HE PRO: actuation and dead zones, no Snap Tap control, Undo.
//  C. A RongYuan model on an unchecked chip line: read-only, no Save.
//  E. DrunkDeer G65 (can't be read): asked first, "no" sends nothing, "yes"
//     sends every key, Undo goes to the values shown before.
//  F. MadLions FIRE68: read, a game setup, Undo.
//  D. A model number not on the list: refused with a plain message.
// usage: PORT=8746 node app/tests/stockcfg_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;

const mock = (kind) => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid,
    requestDevice: async () => hid,
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__stockcfgFast = true;
  window.__ready = (async () => {
    if (kind.startsWith("ry")) {
      const F = await import("/stockcfg/fake_rongyuan.mjs");
      const devId = kind === "ry-readonly" ? 2311 : kind === "ry-unknown" ? 9999 : 2949;
      const kb = new F.FakeRongYuan({ devId });
      const kbd = { vendorId: 0x3151, productId: 0x5030, productName: "Pretend RongYuan HE", opened: true, collections: [{ usagePage: 1, usage: 6 }], async open() {} };
      hid.push(kbd, kb.asHid());
      window.__kb = kb;
      window.__flash0 = JSON.stringify(kb.cols[0]);
    } else if (kind === "drunkdeer" || kind === "madlions") {
      const F = kind === "drunkdeer" ? await import("/stockcfg/fake_drunkdeer.mjs") : await import("/stockcfg/fake_madlions.mjs");
      const kb = kind === "drunkdeer" ? new F.FakeDrunkDeer() : new F.FakeMadLions();
      hid.push(kb.asHid());
      window.__kb = kb;
      window.__t0 = JSON.stringify(Object.values(kb.t).map((x) => [...x]));
    } else {
      const F = await import("/stockcfg/fake_aula.mjs");
      const kb = new F.FakeAula();
      if (kind === "aula-ctrl") kb.blocks[31].set([2, 0, 0xe0, 0], 28 * 4);   // Caps set to Ctrl in the maker's app: two keys send Ctrl
      hid.push(kb.asHid());
      window.__kb = kb;
      window.__rt0 = Array.from(kb.blocks[23]).join();
      window.__g0 = Array.from(kb.blocks[17]).join();
    }
    L.connect.forEach((f) => f({ device: hid[0] }));
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const page = async (kind) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1400 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(mock, kind);
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    await p.evaluate(() => import("/stockcfgui.mjs").then((m) => m.renderStockcfg()));
    await p.waitForSelector("#stockcfgcard");
    return p;
  };
  const idle = (p) => p.waitForFunction(() => !/Talking/.test(document.querySelector("#scmsg")?.textContent || ""));
  const slide = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  const fold = (p, n) => p.evaluate((n) => { document.querySelector(`#stockcfgcard details[data-fold="${n}"]`).open = true; }, n);
  const click = async (p, sel) => { await p.click(sel); await idle(p); };

  // A. RongYuan
  {
    const p = await page("ry");
    const t0 = await p.textContent("#stockcfgcard");
    ok(/Change its settings, no flashing/.test(t0) && /Not tried on a real one yet/.test(t0) && /keeps its maker's firmware/.test(t0), "A: the box says it keeps its firmware and that nobody tried it on a real one");
    ok(await p.evaluate(() => !window.__kb.sent.some((b) => b[0] === 0xe5 || b[0] === 0x65)), "A: no settings read or write before the button");
    await click(p, "#scread");
    const t1 = await p.textContent("#stockcfgcard");
    ok(/MonsGeek M1 V5 TMR/.test(t1) && /firmware v408/.test(t1) && (await p.$$("#sckeys [data-slot]")).length === 68, "A: model, firmware and 68 keys shown after reading");
    ok(/fires at 1\.20 mm, Rapid Trigger 0\.15 mm/.test(await p.getAttribute("[data-preset=cs2]", "title")) && (await p.$("#scsnap")) && (await p.$("#scpoll")) && (await p.$("#scprof")), "A: Soul HE game setups, Snap Tap A/D, polling rate and profile offered");
    // Game setup
    await click(p, "[data-preset='cs2']");
    ok(/Counter-Strike 2: set on every key\. Saved and checked/.test(await p.textContent("#scmsg")), "A: CS2 setup saved and read back");
    ok(await p.evaluate(() => { const c = window.__kb.cols[0]; return c[0][17] === 120 && (c[7][17] & 0x80) && c[2][17] === 15 && c[7][61] === 2 && c[0][61] === 200; }), "A: plain keys at 1.20 mm + RT 0.15 on the keyboard; the DKS key untouched");
    ok(!!(await p.$("#scundo")), "A: Undo offered");
    // One key
    const w = await p.$("#sckeys [title^='W:']");
    await w.click();
    await slide(p, "#sc-actuation", 0.5);
    ok(/Save to 1 key$/.test(await p.innerText("#scsave")), "A: the button says how many keys");
    await click(p, "#scsave");
    ok(await p.evaluate(() => window.__kb.cols[0][0][17] === 50), "A: W alone changed to 0.50 mm");
    ok(await p.evaluate(() => window.__kb.cols[0][7][17] & 0x80 && window.__kb.cols[0][2][17] === 15), "A: only the number that was moved: W's Rapid Trigger is as it was");
    // Nothing picked: every key
    await p.click("#scnone"); await slide(p, "#sc-actuation", 0.8); await click(p, "#scsave");
    ok(await p.evaluate(() => window.__kb.cols[0][0][17] === 80 && window.__kb.cols[0][0][31] === 80 && window.__kb.cols[0][0][61] === 200), "A: nothing picked is every key, but not the one with a special mode");
    const fits = await p.$eval("#stockcfgcard", (c) => ({ wide: c.scrollWidth > c.clientWidth, dash: /[\u2013\u2014]/.test(c.innerText), over: [...c.querySelectorAll("#sckeys .k")].some((a, i, l) => l.slice(i + 1).some((b) => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return x.left < y.right - 2 && y.left < x.right - 2 && x.top < y.bottom - 2 && y.top < x.bottom - 2; })) }));
    ok(!fits.wide && !fits.dash && !fits.over, "A: fits, plain words, no key on another " + JSON.stringify(fits));
    // Snap Tap and polling
    await fold(p, "whole"); await p.check("#scsnap"); await idle(p);
    ok(await p.evaluate(() => { const c = window.__kb.cols[0]; return (c[7][31] & 0x7f) === 7 && (c[7][33] & 0x7f) === 7 && c[9][31] === 33 && c[9][33] === 31; }), "A: Snap Tap on A / D written as a pair");
    await p.selectOption("#scpoll", "500"); await idle(p);
    ok(await p.evaluate(() => window.__kb.pollingCode === 4), "A: polling rate 500 Hz written");
    await p.selectOption("#scprof", { value: "1" }); await idle(p);
    ok(await p.evaluate(() => window.__kb.profile === 1) && !!(await p.$("#scundo")), "A: profile switch is kept for Undo");
    // Undo
    await click(p, "#scundo");
    ok(/Undo done/.test(await p.textContent("#scmsg")), "A: Undo done");
    ok(await p.evaluate(() => JSON.stringify(window.__kb.cols[0]) === window.__flash0 && window.__kb.pollingCode === 3 && window.__kb.profile === 0), "A: every column, the polling rate and the profile back");
    ok(await p.evaluate(() => window.__kb.bad.length === 0 && window.__kb.harmed.length === 0), "A: no unknown or dangerous command reached the keyboard");
    ok(await p.evaluate(() => window.__kb.sent.every((b) => [0x8f, 0x83, 0x84, 0x8a, 0xe5, 0x65, 0x03, 0x04].includes(b[0]))), "A: only identify and settings commands were sent");
    // The Home card
    await p.evaluate(() => document.getElementById("scan")?.click());
    await p.waitForTimeout(600);
    const devs = await p.evaluate(() => document.getElementById("devs")?.textContent || "");
    ok(/can change its settings without flashing/.test(devs), "A: the Home card says Soul HE can change its settings without flashing");
    ok(!p.errs.length, "A: no page errors" + (p.errs.length ? ": " + p.errs.join(" | ") : ""));
    await p.close();
  }

  // B. AULA
  {
    const p = await page("aula");
    await click(p, "#scread");
    const t = await p.textContent("#stockcfgcard");
    ok(/AULA MINI 60 HE PRO/.test(t) && /V1\.53/.test(t) && (await p.$$("#sckeys [data-slot]")).length === 61, "B: AULA MINI 60 HE PRO V1.53, 61 keys");
    ok(!(await p.$("#scsnap")) && !(await p.$("#scprof")) && (await p.$("#scdzsave")), "B: no Snap Tap or profile control; dead zones offered");
    await fold(p, "whole"); await slide(p, "#scdzb", 0.3);
    await click(p, "#scdzsave");
    ok(await p.evaluate(() => window.__kb.blocks[17][9] === 30), "B: bottom dead zone 0.30 mm written");
    await click(p, "[data-preset='valorant']");
    ok(await p.evaluate(() => window.__kb.rt(29).act === 1.2 && window.__kb.rt(29).on), "B: Valorant setup on A: 1.20 mm + Rapid Trigger");
    await click(p, "#scundo");
    ok(await p.evaluate(() => Array.from(window.__kb.blocks[23]).join() === window.__rt0 && Array.from(window.__kb.blocks[17]).join() === window.__g0), "B: Undo restores both settings blocks byte for byte");
    ok(await p.evaluate(() => window.__kb.bad.length === 0 && window.__kb.sent.every((b) => [16, 17, 18, 23, 31, 33, 39].includes(b[1]))), "B: only settings commands sent");
    ok(!p.errs.length, "B: no page errors" + (p.errs.length ? ": " + p.errs.join(" | ") : ""));
    await p.close();
  }

  // C. read-only chip line
  {
    const p = await page("ry-readonly");
    await click(p, "#scread");
    const t = await p.textContent("#stockcfgcard");
    ok(/shown but not changed/.test(t) && /not been checked/.test(t) && !(await p.$("#scsave")) && !(await p.$("[data-preset]")), "C: unchecked chip line shown read-only, no Save and no setups");
    ok(await p.evaluate(() => !window.__kb.sent.some((b) => [0x65, 0x03, 0x04].includes(b[0]))), "C: nothing written");
    await p.close();
  }

  // D. unknown model
  {
    const p = await page("ry-unknown");
    await click(p, "#scread");
    ok(/not on the list/.test(await p.textContent("#scmsg")) && !(await p.$("#sckeys")), "D: an unknown model is refused in plain words");
    ok(await p.evaluate(() => window.__kb.sent.every((b) => b[0] === 0x8f)), "D: only the model-number question was sent");
    await p.close();
  }

  // E. DrunkDeer G65
  {
    const p = await page("drunkdeer");
    await click(p, "#scread");
    ok(/can't be read/.test(await p.textContent("#stockcfgcard")), "E: says this model can't be read");
    await p.evaluate(() => { window.__said = []; window.confirm = (t) => { window.__said.push(t); return window.__said.length > 1; }; window.__n = window.__kb.sent.length; });
    await click(p, "[data-preset='valorant']");
    ok(await p.evaluate(() => /replaces the actuation/.test(window.__said[0]) && window.__kb.sent.length === window.__n), "E: asked first; no sends nothing");
    await click(p, "[data-preset='valorant']");
    ok(await p.evaluate(() => window.__kb.t[1][43] === 1.2 && window.__kb.rapid === 1) && /can't be read back/.test(await p.textContent("#scmsg")), "E: yes sends the setup, and the page does not claim it read it back");
    ok(await p.$$eval("#sc-rtRelease", (e) => +e[0].value > 0), "E: Rapid Trigger never shows a distance of 0");
    await click(p, "#scundo");
    ok(await p.evaluate(() => window.__kb.t[1].every((v) => v === 2) && window.__kb.rapid === 0 && !window.__kb.bad.length), "E: Undo goes to DrunkDeer's own values, as it said");
    ok(!p.errs.length, "E: no page errors " + p.errs.join(" | "));
    await p.close();
  }
  // F. MadLions FIRE68
  {
    const p = await page("madlions");
    await click(p, "#scread");
    await click(p, "[data-preset='cs2']");
    ok(await p.evaluate(() => window.__kb.saves === 2 && !window.__kb.bad.length), "F: MadLions: the CS2 setup saved, both tables once");
    await click(p, "#scundo");
    ok(await p.evaluate(() => JSON.stringify(Object.values(window.__kb.t).map((x) => [...x])) === window.__t0) && !p.errs.length, "F: Undo puts both tables back");
    await p.close();
  }
  { // two keys with the same job: each has its own place on the picture
    const p = await page("aula-ctrl");
    await p.waitForSelector("#stockcfgcard button"); await p.click("#stockcfgcard button"); await p.waitForSelector("#sckeys button");
    const hid = await p.$$eval("#sckeys button", (d) => d.filter((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("button") !== e; }).map((e) => e.title));
    ok(!hid.length && (await p.$$("#sckeys button")).length === 61, `B2. Caps set to Ctrl in the maker's app: no key hidden under another ${hid}`);
    await p.close();
  }
  { // two look-alike keyboards: nothing is written
    const p = await b.newPage({ viewport: { width: 1180, height: 1400 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(() => {
      const L = { connect: [], disconnect: [] };
      const hid = [];
      Object.defineProperty(navigator, "hid", { value: { getDevices: async () => hid, requestDevice: async () => hid, addEventListener: (t, f) => L[t] && L[t].push(f) } });
      window.confirm = () => true;
      window.__stockcfgFast = true;
      window.__ready = (async () => {
        const F = await import("/stockcfg/fake_drunkdeer.mjs");
        const a = new F.FakeDrunkDeer(), b = new F.FakeDrunkDeer();
        hid.push(a.asHid(), b.asHid());
        window.__a = a; window.__b = b;
        L.connect.forEach((f) => f({ device: hid[0] }));
      })();
    });
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    await p.evaluate(() => import("/stockcfgui.mjs").then((m) => m.renderStockcfg()));
    await p.waitForSelector("#stockcfgcard");
    ok(/Two keyboards/.test(await p.textContent("#stockcfgcard")) && !(await p.$("#scread")), "two look-alike keyboards: asked to unplug one, nothing read");
    ok(await p.evaluate(() => window.__a.sent.length === 0 && window.__b.sent.length === 0), "two look-alike keyboards: nothing sent");
    await p.close();
  }
  { // two different stock keyboards: still only one at a time
    const p = await b.newPage({ viewport: { width: 1180, height: 1400 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.addInitScript(() => {
      const L = { connect: [], disconnect: [] };
      const hid = [];
      Object.defineProperty(navigator, "hid", { value: { getDevices: async () => hid, requestDevice: async () => hid, addEventListener: (t, f) => L[t] && L[t].push(f) } });
      window.confirm = () => true;
      window.__stockcfgFast = true;
      window.__ready = (async () => {
        const D = await import("/stockcfg/fake_drunkdeer.mjs");
        const M = await import("/stockcfg/fake_madlions.mjs");
        const a = new D.FakeDrunkDeer(), b = new M.FakeMadLions();
        hid.push(a.asHid(), b.asHid());
        window.__a = a; window.__b = b;
        L.connect.forEach((f) => f({ device: hid[0] }));
      })();
    });
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    await p.evaluate(() => import("/stockcfgui.mjs").then((m) => m.renderStockcfg()));
    await p.waitForSelector("#stockcfgcard");
    ok(/Two keyboards/.test(await p.textContent("#stockcfgcard")) && !(await p.$("#scread")), "two different stock keyboards: asked to unplug one, nothing read");
    ok(await p.evaluate(() => window.__a.sent.length === 0 && window.__b.sent.length === 0), "two different stock keyboards: nothing sent");
    await p.close();
  }
  await b.close();
  console.log(process.exitCode ? "SOME FAILED" : "all ok");
})();
