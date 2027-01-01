// The first ten minutes, as an owner meets them (the real page, pretend USB):
//  - every step of the wizard says which keyboard it is about, and that Soul
//    takes the place of the maker's firmware;
//  - two alike plugged in: said before Start, gone once one is unplugged;
//  - a shared USB number: it does not claim to know the model;
//  - the cable out before, and in the middle of, an install: said in words an
//    owner can act on, and the install can be finished;
//  - no stock file at the maker's: the big button asks for the file it needs;
//  - after an install one thing at a time, then the first steps;
//  - Add another keyboard asks for the other one, not for this one's keys;
//  - a change that was not saved never passes for one the keyboard has: after a
//    failed save, other keys picked, another profile, the cable out, and a
//    keyboard that keeps its own number.
// usage: PORT=8768 node firstuse_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const src = fs.readFileSync(path.join(__dirname, "two_boards_ui.cjs"), "utf8");
const mock = new Function(`${src.slice(src.indexOf("const mock ="), src.indexOf("(async () => {\n  let fails"))}; return mock;`)();
const more = () => {
  const T = window.__t;
  T.plain = (vendorId, productId, productName) => T.add({ vendorId, productId, productName, opened: false, collections: [{ usagePage: 1, usage: 6 }], async open() { this.opened = true; }, async close() { this.opened = false; }, addEventListener() {}, removeEventListener() {} });
  Object.assign(window.soulDesktop, { downloadStock: async () => (T.noStock ? { folder: "", files: [] } : { folder: "C:\\x", files: ["C:\\x\\stock.bin"] }), readSaved: async () => {
    const image = new Uint8Array(1024), dv = new DataView(image.buffer);
    dv.setUint32(0, 0x2001ffe0, true); dv.setUint32(4, 0x08020101, true);
    const b = new Uint8Array(14 + image.length + 4), hv = new DataView(b.buffer);
    hv.setUint16(0, 0x373b); hv.setUint16(2, 0x105c); hv.setUint16(4, 0x373b); hv.setUint16(6, 0x2027);
    b[8] = 1; b[9] = 1; hv.setUint32(10, image.length); b.set(image, 14);
    let s = 0; for (const x of image) s = (s + x) >>> 0;
    hv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
    return b;
  } });
  // the cable comes out after n more writes to the updater
  T.cutAfter = (n) => {
    const add = T.add; T.add = (d) => {
      if (d.productName === "MadLions updater") { const f = d.onReport; let left = n; d.onReport = async (x, p) => { if (left-- <= 0) { T.remove(d); throw new Error("Failed to execute 'sendReport' on 'HIDDevice': Failed to write the report."); } return f(x, p); }; T.add = add; T.waiting = () => { d.onReport = f; add(d); }; }
      return add(d);
    };
  };
};
let fails = 0, last = null;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(), errs = [];
  const A = "3A002100124B5735312E3031", B = "3A0021001A4B5735312E3999";
  const open = async () => {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.addInitScript(mock); await p.addInitScript(more);
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/`); await p.waitForSelector("body.wizard .akb");
    last = p; return p;
  };
  const stock = (p, who, o = {}) => p.evaluate(([w, x]) => { (window.__d ??= {})[w] = window.__t.stock(w, x); }, [who, o]);
  const unplug = (p, who) => p.evaluate((w) => window.__t.remove(window.__d[w]), who);
  const soul = async (p, serial = A, who = "S") => { await p.evaluate(async ([w, s]) => { (window.__d ??= {})[w] = await window.__t.soul(s); }, [who, serial]); await p.waitForFunction(() => document.body.classList.contains("connected")); await p.waitForTimeout(500); };
  // (ms: an install comes before this screen. The pretend one takes about 12 s, a little more with every block the firmware grows by)
  const scr = (p, id, ms) => p.waitForSelector(`#addkb .akb[data-screen="${id}"]`, ms ? { timeout: ms } : undefined);
  const txt = (p) => p.evaluate(() => document.querySelector("#addkb").innerText.replace(/\s+/g, " "));
  const says = (p, re, sel = "#addkb", ms = 8000) => p.waitForFunction(([r, s]) => new RegExp(r).test(document.querySelector(s).innerText.replace(/\s+/g, " ")), [re.source, sel], { timeout: ms }).then(() => true, () => false);
  const main = (p) => p.click("#addkb .akb-go:not([disabled])");
  const primaries = (p) => p.evaluate(() => [...document.querySelectorAll("main button.primary")].filter((x) => x.offsetParent && x.checkVisibility()).map((x) => x.textContent.trim()));
  const status = (p) => p.innerText("#status");
  const slide = (p, v) => p.evaluate((x) => { const r = document.getElementById("ap"); r.value = x; r.dispatchEvent(new Event("input", { bubbles: true })); }, v);
  const cap = (p) => p.evaluate(() => document.querySelector("#kb .k .sub").textContent);
  const typing = async (p) => { await p.click("#presettype"); await says(p, /Typing setup/, "#status"); };   // every key 1.50 mm, shown on its cap

  { // the whole way on a keyboard we know
    const p = await open();
    await stock(p, "A", { serial: A }); await scr(p, "found"); let t = await txt(p);
    ok(/takes the place of the maker's firmware/.test(t), "found: says what will change", t);
    ok(!/two of these/.test(t), "one keyboard: no word about two");
    await main(p); await scr(p, "save"); ok(/MAD68 HE Limited/.test(await txt(p)), "save: names the keyboard");
    await unplug(p, "A"); ok(await says(p, /MAD68 HE Limited is not plugged in/), "cable out before anything is written: said", await txt(p));
    ok(!(await p.isVisible("#pretend")), "and the first screen's links stay on the first screen");
    await stock(p, "A", { serial: A }); await p.waitForSelector("#addkb .akb-go:not([disabled])"); ok(!/not plugged in/.test(await txt(p)), "back in: the word is gone");
    await main(p); await scr(p, "install"); t = await txt(p);
    ok(/MAD68 HE Limited/.test(t), "install: names the keyboard"); ok(!(await p.evaluate(() => document.getElementById("moreways").open)), "saving opens nothing else on the page");
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__t.cutAfter(60)); await main(p);
    ok(await says(p, /went away before it was done. Plug it back in, then press Install Soul again/, "#addkb", 30000), "cable out in the middle: says what to do", await txt(p));
    ok(!/Failed to|sendReport/.test(await p.innerText("body")), "no word of the browser's own");
    await p.waitForSelector("#addkb .akb-go[disabled]"); await p.evaluate(() => window.__t.waiting()); await main(p); await scr(p, "keys", 40000); await p.waitForTimeout(1500);
    ok((await primaries(p)).join() === "All my keys work", "installed: one thing to do", (await primaries(p)).join());
    await main(p); await scr(p, "done"); await main(p); await p.waitForTimeout(400);
    ok(await p.isVisible("#importbox") && !(await p.isVisible("#addkb")), "then the maker's settings that wait to be brought across");
    ok((await primaries(p)).join() === "Bring them across to profile 1", "and nothing else", (await primaries(p)).join());
    await p.click('.tabs [data-tab="keys"]'); await p.click('.tabs [data-tab="board"]'); await p.click('.subtabs [data-tab="home"]'); ok(await p.isVisible("#devs"), "the Firmware page is whole again on the next visit");
    await p.click("#importlater"); await p.click("#nextgo"); ok(await p.isVisible("#firstrun .stepline"), "then the first steps on Actuation");
    await p.context().close();
  }
  { // two alike
    const p = await open(); await stock(p, "A", { serial: A }); await stock(p, "B", { serial: B });
    ok(await says(p, /It looks like two of these are plugged in. Unplug the other one first/), "two alike: said before Start", await txt(p)); await p.waitForTimeout(700);
    await unplug(p, "B"); await p.waitForFunction(() => !/two of these/.test(document.querySelector("#addkb").innerText)).catch(() => {}); ok(!/two of these/.test(await txt(p)), "one unplugged: the word is gone");
    await p.context().close();
  }
  { // a USB number many models share
    const p = await open(); await p.evaluate(() => window.__t.plain(0x3151, 0x5030, "HE Keyboard")); await scr(p, "found"); const t = await txt(p);
    ok(!/knows this keyboard/.test(t) && /asks it which model it is/.test(t), "shared USB number: does not claim to know the model", t);
    await main(p); await p.waitForSelector(".akb-go:has-text('Check which model it is')"); ok(/which model it is first/.test(await txt(p)), "and the next step says why it asks", await txt(p));
    await p.context().close();
  }
  { // left in its update mode by an install that never finished
    const p = await open(); await p.evaluate(() => { const T = window.__t, d = T.stock("A", {}); T.remove(d); T.add(new d.constructor(0x373b, 0x2027, "MadLions updater", [0xff], async () => {})); }); await scr(p, "found");
    ok(/does not type until it gets one/.test(await txt(p)), "waiting in its update mode: says why it does not type"); await p.context().close();
  }
  { // the maker has no stock file
    const p = await open(); await p.evaluate(() => { window.__t.noStock = true; }); await stock(p, "V2", { pid: 0x1123, boot: 0x210e }); await scr(p, "found"); await main(p); await scr(p, "save");
    await p.waitForSelector(".akb-go:has-text('Save my stock firmware'):not([disabled])"); await main(p); await says(p, /No stock firmware could be found/);
    ok(await p.waitForSelector(".akb-go:has-text('Choose the stock firmware file')", { timeout: 3000 }).then(() => true, () => false), "no stock file at the maker's: the button asks for the file", await p.innerText(".akb-go"));
    ok(!(await p.innerText("#status").catch(() => "")), "said once, not twice");
    await p.context().close();
  }
  { // Add another keyboard
    const p = await open(); await soul(p); await p.click("#devbtn"); await p.click("#addother");
    ok(await says(p, /Plug in the other keyboard/, "#addkb", 3000), "add another: asks for the other one", await txt(p));
    await p.click("#addkb .ghost:has-text('Not now')"); ok(!(await p.isVisible("#addkb")) && await p.isVisible("#devs"), "Not now: back to Firmware");
    await p.click("#devbtn"); await p.click("#addother"); await stock(p, "A", { serial: B }); await scr(p, "found");
    await main(p); await scr(p, "save"); await p.waitForTimeout(1200); ok(await p.$('.akb[data-screen="save"]') && /MAD68 HE Limited/.test(await txt(p)), "the other one is added while this one stays plugged in");
    await main(p); await scr(p, "install"); await p.waitForTimeout(900); await main(p); await scr(p, "keys", 40000); await p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, B).catch(() => {});
    ok((await p.getAttribute("#devname", "title")) === `Chip ID ${B}`, "and Soul on the other one is what the last step checks", await p.getAttribute("#devname", "title"));
    await main(p); await scr(p, "done"); await main(p); await p.waitForTimeout(300); await p.click("#importlater"); ok(await p.isVisible("#firstrun .stepline"), "Not now to the old settings: straight on to the first steps");
    await p.context().close();
  }
  { // two with Soul: the menu under the name switches
    const p = await open(); await soul(p); await p.click("#devbtn"); ok(!(await p.isVisible("#devother")), "one Soul keyboard: no switch in the menu"); await p.keyboard.press("Escape");
    await p.evaluate(async (s) => { window.__d.S2 = await window.__t.soul(s); }, B); await p.waitForTimeout(600); await p.click("#devbtn"); await p.click("#devother");
    ok(await p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, B).then(() => true, () => false), "two: one click shows the other one");
    // and the other way round, with one that says nothing: the page goes back to the one it had
    await p.evaluate(() => { const d = window.__d.S; d.onReport = async () => { throw new Error("no answer"); }; }); await p.click("#devbtn"); await p.click("#devother");
    ok(await says(p, /other keyboard doesn't answer/, "#status", 20000), "the other one doesn't answer: it says so", await status(p));
    ok(await p.waitForFunction((s) => document.querySelector("#devname").title === `Chip ID ${s}`, B, { timeout: 5000 }).then(() => true, () => false) && (await p.innerText("#devname")) !== "No keyboard", "and the page is back on the one that did");
    await p.context().close();
  }
  { // saved, not saved, and what the keyboard has
    const p = await open(); await soul(p); await typing(p);
    ok(/^1\.5/.test(await cap(p)), "on the keyboard: 1.50 mm");
    await slide(p, 120); await p.click("#kb .k >> nth=3"); ok(await p.$eval("#savebar", (e) => e.classList.contains("dirty")) && (await p.innerText("#glsaved")) === "Not saved yet", "other keys picked with a change open: the change stays", await status(p)); await p.click('[data-sel="none"]');
    await p.click("#discard"); await p.waitForTimeout(200);
    await slide(p, 120); await p.click('[data-prof="1"]'); ok(await p.$eval("#savebar", (e) => e.classList.contains("dirty")) && (await p.innerText("#glsaved")) === "Not saved yet" && await says(p, /Showing profile 2.*not saved/i, "#status"), "another profile: the change stays", await status(p)); await p.click('[data-prof="0"]'); await says(p, /Showing profile 1/, "#status");
    await p.click("#discard"); await p.waitForTimeout(200);
    // the keyboard says no
    await p.evaluate(async () => { const { CMD } = await import("/protocol.mjs"), d = window.__d.S; d.was = d.onReport; d.onReport = async (x, q) => { if (q[0] === CMD.SET_ACTUATION_MAP) throw new Error("The device is busy."); return d.was(x, q); }; });
    await slide(p, 120); await p.click("#savekeys"); await says(p, /Not saved/, "#status"); ok(await p.isVisible("#savebar") && (await p.innerText("#glsaved")) === "Not saved yet", "a save that failed: the change is still there to save again");
    await p.evaluate(() => { const d = window.__d.S; d.onReport = d.was; }); await p.click("#discard"); await p.waitForTimeout(300);
    ok(/^1\.5/.test(await cap(p)), "Discard after it: the picture shows what the keyboard has", await cap(p));
    // a keyboard that keeps its own number
    await p.evaluate(async () => { const { CMD } = await import("/protocol.mjs"), d = window.__d.S; d.onReport = async (x, q) => { if (q[0] === CMD.SET_ACTUATION_MAP) q = Uint8Array.from(q, (v, i) => (i >= 4 && (i - 4) % 4 === 0 && v ? 100 : v)); return d.was(x, q); }; });
    await slide(p, 180); await p.click("#savekeys"); ok(await says(p, /kept its own number/, "#status"), "it answers yes but keeps another number: said, not called saved", await status(p));
    await p.evaluate(() => { const d = window.__d.S; d.onReport = d.was; });
    await slide(p, 190); await p.click("#savekeys"); ok(await says(p, /^Saved 68 keys/, "#status"), "and a real save is just Saved", await status(p));
    // the cable, also while it is reading another profile
    await p.click('[data-prof="2"]'); await unplug(p, "S"); await p.waitForTimeout(300); await soul(p); await says(p, /Connected/, "#status");
    await slide(p, 120); await unplug(p, "S"); await p.waitForTimeout(150);
    ok(/Not connected/.test(await p.innerText("header.top")) && !/Saved/.test(await p.innerText("#glsaved")), "unplugged: the top bar says so at once", await p.innerText("header.top"));
    ok(await says(p, /was unplugged.*not saved/i, "#status"), "and that the change was not saved", await status(p));
    await soul(p); ok(await p.innerText("#glsaved") === "Saved", "back: what it shows is what it has");
    await p.click('.tabs [data-tab="board"]'); await p.click('.subtabs [data-tab="home"]'); ok(/^Soul 68 HE/.test((await p.innerText("#devs .dev h4")).trim()), "Firmware names the keyboard", await p.innerText("#devs .dev h4"));
    await p.context().close();
  }
  ok(!errs.length, "no page errors", errs.join(" | "));
  await b.close(); console.log(fails ? `${fails} FAILED` : "all ok"); process.exitCode = fails ? 1 : 0;
})().catch(async (e) => { console.error("FAIL", e.message.split("\n")[0], "AT", await last?.evaluate(() => `${document.querySelector("#addkb").innerText} | ${document.querySelector("#status").textContent}`).catch(() => "")); process.exit(1); });
