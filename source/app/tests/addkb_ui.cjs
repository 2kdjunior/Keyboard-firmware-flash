// "Add your keyboard" in a browser (app/addkb/), with pretend keyboards.
//  A. A keyboard nobody has heard of, on a small page of its own: found ->
//     record -> learned -> proof (stock goes back on) -> Soul -> keys ->
//     share the file -> stock back. Then each thing that can go wrong: a
//     recording that is not enough or does not explain everything, a proof
//     that fails, the cable out in the middle, Soul not starting, a different
//     keyboard, a chip Soul does not fit, no way back found (the tick), a
//     part of the program missing, a full PC, and a restart half way.
//  B. Known keyboards, on the real page (index.html with the section and its
//     hooks added): MadLions MAD68 HE V2 and a RongYuan board from the pretend
//     keyboards of casefree_ui.cjs, driven to Soul and back by the wizard's
//     own big button. The boxes go back where they were afterwards.
// usage: [PORT=8803] [SHOTS=dir] node addkb_ui.cjs     (serves app/ itself)
const { chromium } = require("playwright");
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const S = require("./at32_setup.cjs");
const APP = path.resolve(__dirname, ".."), PORT = +(process.env.PORT || 8803), SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const INDEX = fs.readFileSync(path.join(APP, "index.html"), "utf8");
// What index.html needs for the wizard (also the merge note in the report)
const SECTION = `<section id="addkb"></section>`;
const HOOKS = `
import { setAddKbPage } from "./addkb/addkb.mjs";
setAddKbPage({ scan, connectSoul, link: () => kb || at32Kb, soul: () => (at32Kb ? { setUp: false } : kb && document.body.classList.contains("connected") ? { setUp: true } : null),
  findAgain: () => at32ui.forget(kb || at32Kb), done: () => goPage("keys") });
`;
const withWizard = INDEX.includes('id="addkb"') ? INDEX : INDEX.replace('<div class="steps" id="startsteps"', SECTION + '\n  <div class="steps hidden" id="startsteps"').replace(/<\/script>\s*<\/body>/, () => HOOKS + "</script>\n</body>");
const styles = [...INDEX.matchAll(/<style>[\s\S]*?<\/style>/g)].map((m) => m[0]).join("\n");
const SMALL = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Add your keyboard</title>${styles}<body><main style="padding-top:32px"><section id="addkb" data-manual></section></main></body></html>`;
const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/" || p === "/small.html") { r.setHeader("content-type", "text/html"); return r.end(p === "/" ? withWizard : SMALL); }
  const f = path.join(APP, p);
  if (!f.startsWith(APP + path.sep) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r);
});

//---------------------------------------------------------------------------
// A pretend keyboard of an unknown maker, and stand-ins for the parts other
// files bring (recorder, learn, link, anyfw) that keep to their interfaces.
const world = (opt) => {
  const L = { connect: [], disconnect: [] }, hid = [];
  const W = window.W = { opt: { ...opt }, writes: [], log: [] };
  const dev = (vid, pid, name, cols) => ({ vendorId: vid, productId: pid, productName: name, opened: false, collections: cols.map(([usagePage, usage]) => ({ usagePage, usage })),
    async open() { if (W.opt.mute && W.writes.length) throw new Error("no"); this.opened = true; }, async close() { this.opened = false; }, addEventListener() {}, removeEventListener() {},
    async sendReport(id, b) { W.log.push("cmd:" + b[0].toString(16)); if (b[0] === 0xd7) { W.drop(this); setTimeout(() => W.add(W.updater()), 60); } } });
  W.add = (d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); };
  W.drop = (d) => { const i = hid.indexOf(d); if (i >= 0) { hid.splice(i, 1); L.disconnect.forEach((f) => f({ device: d })); } };
  W.all = () => [...hid]; W.clear = () => { for (const d of [...hid]) W.drop(d); };
  W.maker = () => dev(0x1234, 0x5678, "Mystery 65 HE", [[1, 6], [0xff00, 1]]);
  W.updater = () => dev(0x1234, 0x0bad, "Mystery update", [[0xff01, 1]]);
  W.soul = () => dev(0x1209, 1, "Soul AT32 HE", [[0xffab, 1]]);
  W.other = () => dev(0x4321, 0x1111, "Other 75 HE", [[1, 6], [0xff00, 1]]);
  W.mouse = () => dev(0x4321, 0x2222, "Fast Mouse", [[1, 2], [0xff00, 1]]);
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => { W.asked = (W.asked || 0) + 1; return []; }, addEventListener: (t, f) => L[t]?.push(f) }, configurable: true });
  Object.defineProperty(navigator, "usb", { value: undefined, configurable: true });

  // Its stock program (vector table at the start, then made-up bytes)
  const stock = W.stock = new Uint8Array(0x6000); const v = new DataView(stock.buffer);
  for (let i = 0; i < stock.length; i++) stock[i] = (i * 73 + (i >> 5)) & 255;
  v.setUint32(0, 0x20018000, true); v.setUint32(4, 0x08005101, true);
  const soulBytes = W.soulBytes = new Uint8Array(0x5000).fill(0x5a);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  W.mods = {
    record: async () => ({ mountRecorder(el, o) { W.rec = o; el.innerHTML = `<button class="primary" id="fakerec">Start watching</button>`; el.firstChild.onclick = () => o.onTrace({ format: "soulhe-trace", v: 1, devices: [{ id: 0, vid: W.opt.traceVid || 0x1234, pid: 0x5678 }], events: [] }); } }),
    learn: async () => ({
      readTrace: async (t) => (t instanceof Uint8Array ? JSON.parse(new TextDecoder().decode(t)) : t),
      learn: async (_t, o) => W.opt.needfile && !o?.stock?.length ? { ok: false, code: "not-found", why: "Pieces are missing." } : W.opt.refuse ? { ok: false, why: W.opt.refuse } : { ok: true, template: { v: 1, app: 0x08005000, say: ["a5"], sections: [{ ch: { k: "out", r: 0 } }], device: { vid: 0x1234, pid: 0x0bad, collections: [{ usagePage: 0xff01, usage: 1 }] }, enter: { from: { vid: 0x1234, pid: 0x5678 }, to: { vid: 0x1234, pid: 0x0bad }, sameId: false, steps: [{ k: "o", ch: { k: "out", r: 0 }, b: "a5" }] } }, chip: W.opt.chip ?? "at32f405", stock: { bytes: stock, base: 0x08005000 }, proof: { packets: 420, explained: W.opt.explained ?? 420 } },
      vet: () => ({ ok: !W.opt.vet, why: "This file is not safe to use." }),
      canCarry: (t, b) => ({ ok: b.length < 0x20000, why: "too big" }),
      saveTemplate: (t) => JSON.stringify(t),
      imageBytes: (b) => (b instanceof Uint8Array ? b : new Uint8Array(b)),
      enter: async (t, link) => {
        if (W.opt.noenter) throw new Error("The keyboard did not go into its update mode.");
        if (link.of[0].productId !== (W.opt.second ? 0x1111 : 0x5678)) throw new Error("wrong channel"); W.entered = true;
        for (const d of [...hid]) W.drop(d); setTimeout(() => W.add(W.updater()), 40);
      },
      replay: async (t, bytes, link, { onProgress }) => {
        if (link.of[0].productId !== 0x0bad) throw new Error("not in update mode");
        const from = W.entered ? "stock" : "updater"; W.entered = false;
        W.log.push(`replay:${from}:${same(bytes, stock) ? "stock" : same(bytes, soulBytes) ? "soul" : "?"}`);
        for (let i = 1; i <= 10; i++) {
          await wait(W.opt.slow || 15); onProgress(i / 10, "Writing");
          if (i === 5 && W.opt.cut) { W.opt.cut = false; W.clear(); throw new Error("The keyboard stopped answering half way."); }
        }
        W.writes.push(bytes.length); W.clear(); await wait(40);
        if (same(bytes, stock)) { if (!W.opt.dead) W.add(W.opt.second ? W.other() : W.maker()); } else if (!W.opt.nosoul) W.add(W.soul());
      },
    }),
    link: async () => ({ hidLink: (of) => ({ of, close() {} }) }),
    anyfw: async () => ({ soulFor: async (o) => { W.asks = [...(W.asks || []), o]; if (W.opt.nofit) return { ok: false, why: "This chip has too little memory for Soul." };
      if (W.opt.oneway && !o.selfErase) return { ok: false, why: "x", need: "selfErase" }; return { ok: true, bytes: soulBytes, back: W.opt.oneway ? "self" : "maker", notes: [] }; } }),
  };
  for (const id of W.opt.missing || []) W.mods[id] = async () => { throw new Error("404"); };
  W.start = async () => {
    const { mountAddKb } = await import("/addkb/addkb.mjs");
    const env = { mods: W.mods, desktop: W.opt.web ? null : { saveFirmware: async (k, n) => { W.log.push("save:" + n); return "Documents\\Soul HE\\stock-backup"; }, saveInfo: async (n, t) => { W.shared = t; return n; }, saveSettings: async (n, t) => { W.how = [n, t]; return n; } },
      ms: { poll: 20, back: 600, soul: 600, tick: 40, attach: 150, settle: 40 }, wait: { look: 15, first: 500, restart: 500, leave: 900 }, page: W.page || {} };
    W.ui = mountAddKb(document.getElementById("addkb"), env);
  };
};

(async () => {
  let bad = 0, n = 0;
  const ok = (c, m) => { n++; if (c) console.log("ok  ", m); else { bad++; console.log("FAIL", m); } };
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const b = await chromium.launch();
  const URL = `http://127.0.0.1:${PORT}`;
  const open = async (opt = {}, keep = null) => {
    const p = keep || await b.newPage({ viewport: { width: 1280, height: 860 } });
    if (!keep) { p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e))); p.setDefaultTimeout(8000); }
    await p.goto(URL + "/small.html");
    if (!opt.stay) await p.evaluate(() => localStorage.clear());
    await p.evaluate(world, opt);
    await p.evaluate(async (o) => { if (!o.none) W.add(o.start === "soul" ? W.soul() : W.maker()); await W.start(); }, opt);
    return p;
  };
  const scr = (p, id) => p.waitForSelector(`.akb[data-screen="${id}"]`);
  const main = (p) => p.click(".akb-go:not([disabled])");
  const more = (p, t) => p.click(`.akb-do .ghost:has-text("${t}")`);
  const txt = (p) => p.evaluate(() => document.querySelector(".akb").innerText.replace(/\s+/g, " "));
  const log = (p) => p.evaluate(() => W.log.join(" "));
  const shot = async (p, name) => {
    if (!SHOTS) return;
    for (const [w, h] of [[1280, 860], [1000, 700]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(260); await p.screenshot({ path: `${SHOTS}/${name}-${w}.png` }); }
    await p.setViewportSize({ width: 1280, height: 860 });
  };
  // One big button at most, no sideways scroll, no odd dashes, on every screen we pass
  const tidy = async (p, name) => {
    const r = await p.evaluate(() => ({ big: [...document.querySelectorAll(".akb button.primary")].filter((x) => x.offsetParent && !x.closest("details:not([open])")).length, wide: document.documentElement.scrollWidth > innerWidth + 1, dash: /[\u2014\u2013]|undefined|\[object|NaN/.test(document.querySelector(".akb").innerText), steps: document.querySelectorAll(".akb-steps li").length }));
    ok(r.big <= 1 && !r.wide && !r.dash && r.steps === 4, `${name}: one main button, fits, plain (${JSON.stringify(r)})`);
  };
  const toLearned = async (p) => { await scr(p, "found"); await main(p); await scr(p, "record"); await p.click("#fakerec"); };
  const toReady = async (p) => { await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "proofgood"); await main(p); await scr(p, "ready"); if (!/one way/.test(await txt(p))) await p.check("#akb-oneway"); };

  try {
    let p;
    if (process.env.ONLY !== "B") {
    // A1. the whole way
    p = await open({ none: true });
    await scr(p, "wait"); await tidy(p, "nothing plugged in"); await shot(p, "1-wait");
    await p.evaluate(() => W.add(W.mouse())); await p.waitForTimeout(150);
    ok(await p.$('.akb[data-screen="wait"]'), "a mouse is not taken for a keyboard");
    await p.evaluate(() => W.add(W.maker())); await scr(p, "pick"); await tidy(p, "not on our list: asks"); await shot(p, "1-pick");
    await p.click("[data-pick='0']"); await scr(p, "found");
    let t = await txt(p);
    ok(/Mystery 65 HE/.test(t) && /Not tried on a real one yet/.test(t) && /Case stays shut/.test(t) && /saved first/.test(t), "found: name, not tried yet, case shut, way back");
    await tidy(p, "found"); await shot(p, "1-found");
    await p.click(".akb-fold summary"); t = await txt(p);
    ok(/Open the case once/.test(t) && /Keep it as it is/.test(t) && /If none of these work/.test(t), "other ways hold the rest of the ladder"); await shot(p, "1-found-other");
    await main(p); await scr(p, "record"); await tidy(p, "record"); await shot(p, "2-record");
    ok(await p.evaluate(() => W.rec.vid === 0x1234 && W.rec.pid === 0x5678), "the recorder is told which keyboard");
    // the maker's updater makes it go away and come back: the wizard stays put
    await p.evaluate(async () => { W.clear(); await new Promise((r) => setTimeout(r, 120)); W.add(W.updater()); await new Promise((r) => setTimeout(r, 120)); W.clear(); W.add(W.maker()); });
    await p.waitForTimeout(150); ok(await p.$("#fakerec"), "recording survives the keyboard coming and going");
    await p.click("#fakerec"); await scr(p, "learned"); t = await txt(p);
    ok(/420 messages/.test(t) && /stock-backup/.test(t), "learned: says how much was checked and where the copy is"); await tidy(p, "learned"); await shot(p, "2-learned");
    ok(!(await log(p)).includes("replay"), "nothing written before the owner says so");
    ok(await p.evaluate(async () => { const v = JSON.parse(localStorage.getItem("soulhe-addkb-stock-1234-5678")); return atob(v.b64).length === W.stock.length && W.log.some((l) => /^save:.*stock\.bin$/.test(l)); }), "stock firmware kept in the program and in Documents first");
    ok(await p.evaluate(() => /-learned\.json$/.test(W.how?.[0]) && JSON.parse(W.how[1]).stock.sha256.length === 64), "how it goes back on is kept next to it, for when this program's own memory is cleared");
    await p.evaluate(() => { W.opt.slow = 60; }); await main(p); await scr(p, "proof"); await p.waitForTimeout(350); await tidy(p, "proof"); await shot(p, "2-proof"); await p.evaluate(() => { W.opt.slow = 0; });
    await scr(p, "proofgood"); ok((await log(p)).match(/replay\S*/g).join() === "replay:stock:stock", "the first thing written is the owner's own firmware"); await shot(p, "2-proofgood");
    await main(p); await scr(p, "ready"); await tidy(p, "ready"); await shot(p, "3-ready");
    ok(await p.isDisabled(".akb-go") && /worked out the chip/.test(await txt(p)), "chip only worked out, not on our list: the owner agrees first"); await p.check("#akb-oneway");
    ok(await p.evaluate(() => W.asks[0].appOrigin === 0x08005000 && W.asks[0].chip === "at32f405" && !W.asks[0].selfErase && W.asks[0].stock.bytes.length === W.stock.length), "Soul is made for its chip and start");
    await main(p); await scr(p, "keys"); ok(/replay:stock:soul/.test(await log(p)), "then Soul");
    for (const k of ["a", "b", "Escape", "Shift", "1"]) await p.keyboard.press(k);
    ok(/5 keys seen/.test(await txt(p)) && (await p.evaluate(() => [...document.querySelectorAll(".akb-hit")].map((x) => x.textContent).sort().join())) === "1,A,B,Esc,Shift", "the pressed keys turn green, and only those"); await tidy(p, "keys"); await shot(p, "4-keys");
    await main(p); await scr(p, "done"); await tidy(p, "done"); await shot(p, "4-done");
    await more(p, "Tell us how it went"); await p.waitForFunction(() => /Step reached/.test(document.querySelector("#tellbox[open] #telltext")?.textContent || ""));
    const told = await p.$eval("#telltext", (e) => e.textContent); ok(/^Worked: Mystery 65 HE/.test(told) && /USB ID: 1234:5678/.test(told) && /Chip: at32f405/.test(told), "done: tells how it went, filled in"); await shot(p, "4-tell"); await p.click("#tellbox [data-close]");
    await more(p, "Share what I learned"); await p.waitForSelector(".akb-say.akb-good");
    const shared = await p.evaluate(() => W.shared); ok(JSON.parse(shared).format === "soulhe-learned" && !shared.includes("b64"), "the shared file is made, without the maker's firmware");
    await more(p, "Put my stock firmware back"); await scr(p, "back"); await tidy(p, "back"); await shot(p, "4-back"); await main(p); await scr(p, "backdone");
    ok(/cmd:d7 replay:updater:stock$/.test(await log(p)), "back: Soul hands over to the updater, the stock firmware goes on"); await shot(p, "4-backdone");
    await main(p); await scr(p, "found"); ok(!p.errs.length, "no page errors " + p.errs);

    // A2. the next owner opens that file
    p = await open({}, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await scr(p, "found"); await p.click(".akb-fold summary");
    const file = (name, body) => ({ name, mimeType: "application/json", buffer: Buffer.from(body) });
    const give = async (click, f) => { const [c] = await Promise.all([p.waitForEvent("filechooser"), click()]); await c.setFiles(f); };
    await give(() => p.click("[data-open-learned]"), file("x.json", shared.replace("22136", "1")));
    await p.waitForSelector(".akb-say.akb-bad"); ok(/not for this one/.test(await txt(p)), "a file for another keyboard is refused");
    await give(() => p.click("[data-open-learned]"), file("x.json", shared)); await scr(p, "needstock"); await tidy(p, "next owner: bring the stock file"); await shot(p, "2-needstock");
    const stockBuf = Buffer.from(await p.evaluate(() => [...W.stock]));
    await give(() => main(p), { name: "stock.bin", mimeType: "application/octet-stream", buffer: stockBuf });
    await scr(p, "learned"); await main(p); await scr(p, "proofgood"); ok(/^\S*save:\S+ replay:stock:stock$/.test(await log(p)), "no recording, but the proof still comes first");
    // A3. restart half way: carries on from there
    p = await open({ stay: true }, p); await scr(p, "found"); ok(/Carry on/.test(await txt(p)) && /already learned/.test(await txt(p)), "after a restart: knows the keyboard, Carry on");
    await main(p); await scr(p, "ready"); ok(await p.isDisabled(".akb-go"), "and it is where it was, not agreed to yet"); await p.check("#akb-oneway");
    p = await open({ stay: true, start: "soul" }, p); await scr(p, "keys"); ok(await p.evaluate(() => W.ui.state.key === "1234-5678"), "restarted with Soul on it: straight to the keys, still knows which keyboard it is");
    await more(p, "Some keys are wrong"); await scr(p, "back"); ok(/Some keys are wrong/.test(await txt(p)), "wrong keys: a way on");
    ok(!/Find my keys again/.test(await txt(p)), "no key search to run again: not offered");
    for (const finds of [false, true]) {   // Soul with its keys built in (MAD68 HE), or found by the key finder
      await more(p, "Keep Soul"); await scr(p, "keys"); await p.evaluate((finds) => W.ui.setPage({ soul: () => ({ setUp: true, finds }), findAgain: async () => { W.asked = true; } }), finds); await p.waitForTimeout(150);
      await more(p, "Some keys are wrong"); await scr(p, "back"); const t = await txt(p);
      ok(/Find my keys again/.test(t) === finds && /key search/.test(t) === finds && /Recalibrate/.test(t) !== finds, finds ? "keys found by the key finder: Find my keys again" : "keys built in: no key search offered, Recalibrate named");
    }

    // A4. what can go wrong
    p = await open({ refuse: "The update is encrypted, so nobody else's firmware can go on." }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "refused");
    ok(/encrypted/.test(await txt(p)) && /Nothing was changed/.test(await txt(p)), "refused: says why"); await tidy(p, "refused"); await shot(p, "x-refused");
    await more(p, "Tell us how it went"); await p.waitForFunction(() => /What it said/.test(document.querySelector("#tellbox[open] #telltext")?.textContent || ""));
    ok(/^Did not work: [\s\S]*encrypted/.test(await p.$eval("#telltext", (e) => e.textContent)), "a failure screen: did not work, with what it said"); await p.click("#tellbox [data-close]");
    ok(!(await log(p)).includes("replay") && !(await p.evaluate(() => localStorage.getItem("soulhe-addkb-learned-1234-5678"))), "and nothing is written or kept");
    p = await open({ explained: 419 }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "refused"); ok(/could not rebuild every message/.test(await txt(p)), "one message not explained: not trusted");
    p = await open({ traceVid: 0x9999 }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "refused"); ok(/another keyboard/.test(await txt(p)), "a recording of another keyboard is refused");
    // The app closed after learning, before the proof: it still comes first
    p = await open({}, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned");
    p = await open({ stay: true }, p); await scr(p, "found"); await main(p); await scr(p, "learned"); ok(!/replay/.test(await log(p)), "closed before the proof: no Soul on offer yet");
    await main(p); await scr(p, "proofgood"); ok(/replay:stock:stock$/.test(await log(p)), "and the owner's own firmware still goes first");
    // A recording that needs the maker's file
    p = await open({ needfile: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "refused");
    await give(() => more(p, "Add the maker's firmware file"), file("stock.bin", "maker's file")); await scr(p, "learned"); ok(true, "the maker's own file helps a recording that was not enough");
    p = await open({ dead: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "prooffail");
    ok(/will not go on/.test(await txt(p)), "proof failed: no Soul"); await tidy(p, "proof failed"); await shot(p, "x-prooffail");
    await p.evaluate(() => { W.opt.dead = false; W.add(W.updater()); }); await main(p); await scr(p, "proofgood"); ok(/replay:updater:stock$/.test(await log(p)), "Try again finishes it from the update mode");
    p = await open({ noenter: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "prooffail"); ok(/Nothing was written/.test(await txt(p)), "never went into update mode: says nothing was written");
    p = await open({ mute: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "prooffail"); ok(/does not answer/.test(await txt(p)), "back but silent: the proof failed");
    p = await open({}, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toReady(p); await p.evaluate(() => { W.opt.cut = true; }); await main(p); await scr(p, "cut"); await tidy(p, "cable out"); await shot(p, "x-cut");
    await p.evaluate(() => W.add(W.updater())); await main(p); await scr(p, "keys"); ok(/replay:updater:soul$/.test(await log(p)), "cable out in the middle: plug in, Finish the install");
    p = await open({ nosoul: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toReady(p); await main(p); await scr(p, "nosoul"); await tidy(p, "Soul did not start"); await shot(p, "x-nosoul");
    await p.evaluate(() => W.add(W.updater())); await main(p); await scr(p, "backdone"); ok(/replay:updater:stock$/.test(await log(p)), "Soul did not start: the stock firmware goes back");
    p = await open({ nosoul: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toReady(p); await main(p); await scr(p, "nosoul"); await p.evaluate(() => W.add(W.soul())); await scr(p, "keys"); ok(true, "Soul shows up late: goes on by itself");
    p = await open({}, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toReady(p); await p.evaluate(() => { W.clear(); W.add(W.other()); }); await p.waitForTimeout(150); await main(p); await p.waitForSelector(".akb-say.akb-bad");
    ok(/different keyboard \(Other 75 HE\)/.test(await txt(p)) && !/soul$/.test(await log(p)), "a different keyboard: nothing is written to it"); await shot(p, "x-other");
    p = await open({ nofit: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "proofgood"); await main(p); await scr(p, "cantfit"); ok(/too little memory/.test(await txt(p)), "Soul does not fit: says so"); await tidy(p, "does not fit");
    p = await open({ chip: "" }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toLearned(p); await scr(p, "learned"); await main(p); await scr(p, "proofgood"); await main(p); await scr(p, "cantfit"); ok(/never guesses/.test(await txt(p)), "chip not known: no guessing");
    p = await open({ oneway: true }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await toReady(p); ok(await p.isDisabled(".akb-go"), "no way back found: Install is locked"); await shot(p, "x-oneway");
    await p.evaluate(() => document.querySelector(".akb-go").onclick()); await p.waitForTimeout(80); ok(!/soul/.test(await log(p)), "even when pressed from code"); await p.check("#akb-oneway"); await main(p); await scr(p, "keys"); ok(true, "the owner's tick unlocks it");
    p = await open({ missing: ["record"] }, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await scr(p, "found"); await main(p); await scr(p, "record"); await p.waitForSelector(".akb-say.akb-bad"); ok(/not in this version/.test(await txt(p)), "recorder missing: a plain sentence, and a recording can still be opened"); await tidy(p, "part missing");
    const trace = JSON.stringify({ format: "soulhe-trace", v: 1, devices: [{ id: 0, vid: 0x1234, pid: 0x5678 }], events: [] });
    await give(() => more(p, "I already have a recording"), file("t.json", trace)); await scr(p, "learned"); ok(true, "from a recording file");
    await p.evaluate(() => { const v = JSON.parse(localStorage.getItem("soulhe-addkb-stock-1234-5678")); v.b64 = "AAAA" + v.b64.slice(4); localStorage.setItem("soulhe-addkb-stock-1234-5678", JSON.stringify(v)); }); await main(p); await p.waitForSelector(".akb-say.akb-bad"); ok(/gone or damaged/.test(await txt(p)) && !(await log(p)).includes("replay"), "the saved copy got damaged: nothing is written");
    p = await open({}, p); await scr(p, "pick"); await p.click("[data-pick='0']"); await scr(p, "found"); await p.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/addkb-stock/.test(k)) throw new Error("full"); return s.call(this, k, v); }; });
    await toLearned(p); await scr(p, "refused"); ok(/could not be kept/.test(await txt(p)), "PC full: stops before the keyboard is touched");
    p = await open({ web: true, none: true }, p); await scr(p, "wait"); await main(p); ok(await p.evaluate(() => W.asked === 1), "in a browser: asks for the keyboard with the browser's own list");
    ok(!p.errs.length, "no page errors " + p.errs);
    // A4b. closed, or the PC off, in the middle of a write: the keyboard waits
    // under its updater's USB number, and the wizard still knows it
    const start = async (q) => { await scr(q, "pick"); await q.click("[data-pick='0']"); };
    p = await open({}, p); await start(p); await toReady(p); await p.evaluate(() => { W.opt.slow = 60; }); await main(p); await scr(p, "writing"); await p.waitForTimeout(150);
    p = await open({ stay: true, none: true }, p); await scr(p, "wait"); await p.evaluate(() => W.add(W.updater())); await scr(p, "cut");
    ok(/The last try was not finished/.test(await txt(p)), "closed while Soul went on: it knows the waiting keyboard"); await tidy(p, "closed half way");
    await main(p); await scr(p, "keys"); ok(/replay:updater:soul$/.test(await log(p)), "and finishes it");
    p = await open({}, p); await start(p); await toLearned(p); await scr(p, "learned"); await p.evaluate(() => { W.opt.slow = 60; }); await main(p); await scr(p, "proof"); await p.waitForTimeout(150);
    p = await open({ stay: true, none: true }, p); await p.evaluate(() => W.add(W.updater())); await scr(p, "prooffail"); await main(p); await scr(p, "proofgood"); ok(/replay:updater:stock$/.test(await log(p)), "closed during the proof: Try again finishes it");
    // A4c. another model with the same USB number: nothing learned for the first one counts
    p = await open({ stay: true, none: true }, p); await p.evaluate(() => { const d = W.maker(); d.productName = "Mystery 75 Pro"; W.add(d); }); await scr(p, "found"); await main(p); await scr(p, "record");
    ok(/Mystery 75 Pro/.test(await txt(p)) && !/replay/.test(await log(p)), "another model with the same USB number: learned on its own, nothing written");
    // A4d. two keyboards with Soul: the learned firmware only goes back on its own
    const board = (id) => p.evaluate((x) => { const k = { serial: async () => x, cmd: async () => { W.keysRead = true; throw new Error("no"); } }; W.ui.setPage({ link: () => k, soul: () => ({ setUp: true }) }); }, id);
    p = await open({}, p); await start(p); await board("0123456789ABCDEF01234567"); await start(p).catch(() => {}); await toReady(p); await main(p); await scr(p, "keys");
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem("soulhe-addkb-learned-1234-5678")).soul === "0123456789ABCDEF01234567"), "the chip's own number is remembered");
    await board("FFFF456789ABCDEF01234567"); await p.waitForTimeout(150); await more(p, "Some keys are wrong"); await scr(p, "back"); await main(p); await p.waitForSelector(".akb-say.akb-bad");
    ok(/another keyboard with Soul/.test(await txt(p)) && !/cmd:d7/.test(await log(p)), "another Soul keyboard: the stock firmware does not go on it");
    await more(p, "Keep Soul"); await scr(p, "keys"); await main(p); await scr(p, "done"); await more(p, "Share what I learned"); await p.waitForSelector(".akb-say.akb-good"); ok(!(await p.evaluate(() => W.keysRead)), "nor is its key map shared as this one's");
    await board("0123456789ABCDEF01234567"); await p.waitForTimeout(150); await more(p, "Share what I learned"); await p.waitForFunction(() => W.keysRead); await more(p, "Put my stock firmware back"); await scr(p, "back"); await main(p); await scr(p, "backdone"); ok(true, "its own: goes back");
    // A4f. another Soul keyboard comes in while the half written one is out: it is
    // never taken for it, and the maker's firmware of the one never goes to the other
    const soulPage = (setUp) => p.evaluate((u) => W.ui.setPage({ soul: () => (W.all().some((d) => d.productId === 1) ? { setUp: u } : null), link: () => null }), setUp);
    const cutOff = async (setUp) => { p = await open({}, p); await start(p); await toReady(p); await soulPage(setUp); await p.evaluate(() => { W.opt.cut = true; }); await main(p); await scr(p, "cut"); await p.evaluate(() => W.add(W.soul())); };
    await cutOff(true); await p.waitForTimeout(700); ok(await p.$('.akb[data-screen="cut"]'), "another Soul keyboard, with its keys set up: still on the one that was cut off");
    await more(p, "Put my stock firmware back"); await scr(p, "backfail"); ok(!/cmd:d7|replay:updater/.test(await log(p)), "nothing is asked of the other one");
    await p.evaluate(() => W.add(W.updater())); await main(p); await scr(p, "backdone"); ok(/replay:updater:stock$/.test(await log(p)), "the cut off one back in: it gets its firmware");
    await cutOff(false); await scr(p, "finder"); await soulPage(true); await scr(p, "keys"); await more(p, "Some keys are wrong"); await scr(p, "back"); await main(p); await scr(p, "backdone");
    ok(/cmd:d7 replay:updater:stock$/.test(await log(p)), "Soul did get on it before it broke off: on to its keys, and its way back works");
    // A4g. "Add another keyboard" next to a Soul one: one nobody listed is seen too, and one that waits for a firmware
    p = await open({ start: "soul" }, p); await scr(p, "keys"); await p.evaluate(() => W.ui.add()); await scr(p, "wait"); await p.evaluate(() => W.add(W.maker())); await scr(p, "pick");
    ok((await p.$$("[data-pick]")).length === 1 && /Mystery 65 HE/.test(await txt(p)), "add another: a keyboard nobody listed shows up next to the Soul one, and only that");
    // One keyboard with two parts of its maker's kind (other report numbers) is not two; two the same are
    const part = (id) => `W.add((() => { const d = W.maker(); d.collections = d.collections.map((c) => ({ ...c, inputReports: [{ reportId: ${id} }], outputReports: [], featureReports: [] })); return d; })())`;
    p = await open({ none: true }, p); await p.evaluate(part(4)); await p.evaluate(part(7)); await start(p); await scr(p, "found"); ok(!/two of these/.test(await txt(p)), "one keyboard with two alike parts is not called two");
    p = await open({ none: true }, p); await p.evaluate(part(4)); await p.evaluate(part(4)); await start(p); await scr(p, "found"); ok(/two of these are plugged in/.test(await txt(p)), "two of the same still are");
    const closed = async (opt) => { p = await open({}, p); await start(p); await toReady(p); await p.evaluate(() => { W.opt.slow = 60; }); await main(p); await scr(p, "writing"); await p.waitForTimeout(150); p = await open({ stay: true, none: true, ...opt }, p); await scr(p, "wait"); };
    await closed({}); await soulPage(true); await p.evaluate(() => W.add(W.soul())); await scr(p, "keys"); ok(await p.evaluate(() => W.ui.state.key === null), "started again with only the other Soul keyboard: it is not called the half written one");
    await p.evaluate(() => { W.add(W.updater()); W.ui.add(); }); await scr(p, "cut"); await main(p); await scr(p, "keys"); ok(/^replay:updater:soul$/.test(await log(p)), "add another: the one that waits for a firmware is known, and finished");
    // Two models with the same maker's updater: one done meanwhile doesn't make the program forget the one that still waits
    await closed({ second: true });
    await p.evaluate(() => { const l = JSON.parse(localStorage.getItem("soulhe-addkb-learned-1234-5678")), from = { vid: 0x4321, pid: 0x1111, name: "Other 75 HE", collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff00, usage: 1 }] };
      l.name = l.usbName = "Other 75 HE"; l.proven = false; l.template.enter = { ...l.template.enter, from }; localStorage.setItem("soulhe-addkb-learned-4321-1111", JSON.stringify(l)); localStorage.setItem("soulhe-addkb-stock-4321-1111", localStorage.getItem("soulhe-addkb-stock-1234-5678")); W.add(W.other()); });
    await scr(p, "found"); await main(p); await scr(p, "learned"); await main(p); await scr(p, "proofgood");
    await p.evaluate(() => W.clear()); p = await open({ stay: true, none: true }, p); await scr(p, "wait"); await p.evaluate(() => W.add(W.updater())); await scr(p, "cut");
    ok(/Mystery 65 HE/.test(await txt(p)) && !/Other 75/.test(await txt(p)), "two models with one updater: the one that waits is still the one that was cut off");
    // A4h. half written, and this version has no Soul for it, or the copy is damaged: never "works as before"
    await closed({ nofit: true }); await p.evaluate(() => W.add(W.updater())); await scr(p, "backfail"); ok(!/works as before/.test(await txt(p)), "half written and no Soul for it: says so"); await main(p); await scr(p, "backdone"); ok(true, "and its own firmware goes back");
    await closed({}); await p.evaluate(() => { localStorage.setItem("soulhe-addkb-stock-1234-5678", "null"); W.add(W.updater()); }); await scr(p, "needstock");
    await give(() => main(p), { name: "stock.bin", mimeType: "application/octet-stream", buffer: stockBuf }); await scr(p, "learned"); await main(p); await scr(p, "proofgood"); ok(/replay:updater:stock$/.test(await log(p)), "half written and the copy damaged: the file you bring goes on the waiting keyboard");
    // A4e. a shared file that is not safe
    p = await open({ vet: true }, p); await start(p); await scr(p, "found"); await p.click(".akb-fold summary"); await give(() => p.click("[data-open-learned]"), file("x.json", shared)); await p.waitForSelector(".akb-say.akb-bad");
    ok(/not safe/.test(await txt(p)) && !(await p.evaluate(() => localStorage.getItem("soulhe-addkb-learned-1234-5678"))), "a file that would harm: refused, nothing kept");
    // A5. keyboards that can't
    for (const [vid, pid, name, re, set] of [[0x352d, 0x2382, "A75", /scrambles/, true], [0x1532, 0x02a6, "Huntsman", /never sends them anything/], [0x31e3, 0x1300, "60HE", /too small/], [0x3151, 0x4015, "K86", /no version for the chip/, true]]) {
      p = await open({ none: true }, p); await p.evaluate(([v, q, m]) => { const d = W.maker(); Object.assign(d, { vendorId: v, productId: q, productName: m }); W.add(d); }, [vid, pid, name]); await scr(p, "never");
      ok(re.test(await txt(p)) && !!(await p.$(".akb-go")) === !!set, `${name}: can't, said plainly${set ? ", settings still offered" : ""}`); if (pid === 0x2382 || set) await shot(p, `1-never-${name}`);
    }
    await tidy(p, "can't"); await p.close();
    }

    // B. known keyboards on the real page
    if (process.env.ONLY !== "A") {
      const src = fs.readFileSync(path.join(__dirname, "casefree_ui.cjs"), "utf8");
      const mock = new Function(`${src.slice(src.indexOf("const mock ="), src.indexOf("(async () => {"))}; return mock;`)();
      const ry = src.slice(src.indexOf("const ryStock ="), src.indexOf("// The maker's update packages")) + src.slice(src.indexOf("const ryZip ="), src.indexOf("const mock ="));
      const { ryStock, ryZip } = new Function("execFileSync", `${ry}; return { ryStock, ryZip };`)(execFileSync);
      const root = path.resolve(APP, ".."), T = path.join(root, "fw/keyboards/soul-at32/tests"), bin = process.env.BRIDGE_BIN || "/tmp/sa_bridge_addkb";
      execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`, ...["soul_at32", "soul_wiring", "soul_finder", "soul_rescue"].map((x) => `${root}/fw/src/${x}.c`), `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);
      const br = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] }), q = []; let buf = "", chain = Promise.resolve();
      br.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { q.shift()?.(buf.slice(0, i)); buf = buf.slice(i + 1); } });
      const line = (s) => (chain = chain.then(() => new Promise((r) => { q.push(r); br.stdin.write(s + "\n"); })));
      for (const [scenario, name] of [["ml2", "MAD68 HE V2"], ["ry", "FUN60"]]) {
        await line("M ry");
        p = await b.newPage({ viewport: { width: 1280, height: 860 } }); p.errs = []; p.setDefaultTimeout(40000); p.on("pageerror", (e) => p.errs.push(String(e)));
        await p.exposeFunction("__bridge", line);
        await S.serve(p); await p.addInitScript(S.mock);
        await p.addInitScript(mock, { scenario, ml: { files: [S.file("ml2"), S.file("ml2", "setup")] }, ryZipB64: ryZip.toString("base64"), ryStockB64: ryStock.toString("base64"), pkgSliceB64: "" });
        await p.goto(URL + "/");
        await scr(p, "found"); await tidy(p, `${name}: found`); await shot(p, `b-${scenario}-1-found`);
        const home = await p.evaluate(() => [...document.getElementById("home").children].map((x) => x.id).join());
        ok(await p.evaluate(() => !window.__log.length), `${name}: nothing sent before Start`);
        await main(p); await scr(p, "save"); await tidy(p, `${name}: save`); await shot(p, `b-${scenario}-2-save`);
        if (scenario === "ry") { await p.waitForSelector(".akb-go:has-text('Check which model it is'):not([disabled])"); await main(p); }
        await p.waitForSelector(".akb-go:has-text('Save my stock firmware'):not([disabled])"); await main(p);
        await scr(p, "install"); ok(await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("soulhe-cf-stock-"))), `${name}: stock firmware saved, on to install`);
        await p.waitForSelector(".akb-go:not([disabled])"); await tidy(p, `${name}: install`); await shot(p, `b-${scenario}-3-install`);
        await main(p); await scr(p, "finder"); await p.waitForSelector("#addkb #finderbox:not(.hidden) #fstart"); await tidy(p, `${name}: finder`); await shot(p, `b-${scenario}-4-finder`);
        const l = await p.evaluate(() => window.__log.join()); ok(/soul:/.test(l) && !/bad-addr/.test(l), `${name}: Soul is on, the key finder is in the wizard`);
        await more(p, "Put my stock firmware back"); await scr(p, "back"); await p.waitForSelector(".akb-go:not([disabled])"); await main(p); await scr(p, "backdone");
        ok(await p.evaluate(() => window.__log.includes("stock-back")), `${name}: and back to stock`);
        await main(p); await scr(p, "found");
        ok(home === await p.evaluate(() => [...document.getElementById("home").children].map((x) => x.id).join()) && await p.evaluate(() => document.getElementById("devs").parentElement.id === "home"), `${name}: the old boxes are back where they were`);
        ok(!p.errs.length, `${name}: no page errors ${p.errs}`);
        await p.close();
      }
      // The same USB number, but the keyboard answers with a model on another chip:
      // nothing is saved or written, and the wizard goes to the way that is left
      {
        const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
        await S.serve(p); await p.addInitScript(S.mock);
        await p.addInitScript(mock, { scenario: "ry-other", ml: { files: [S.file("ml2"), S.file("ml2", "setup")] }, ryZipB64: "", ryStockB64: "", pkgSliceB64: "" });
        await p.goto(URL + "/"); await scr(p, "found"); await main(p); await scr(p, "save");
        await p.waitForSelector(".akb-go:has-text('Check which model it is'):not([disabled])"); await main(p);
        await p.waitForFunction(() => document.querySelector(".akb")?.dataset.screen !== "save", null, { timeout: 8000 }).catch(() => {});
        const s = await p.evaluate(() => ({ screen: document.querySelector(".akb")?.dataset.screen, go: document.querySelector(".akb-go")?.innerText || "", log: window.__log.join() }));
        ok(s.screen === "found" && !/stock|install/i.test(s.go) && s.log === "infor", `another chip behind the same USB number: on to the way that is left, nothing written (${JSON.stringify(s)})`);
        await tidy(p, "another chip: found"); await shot(p, "b-ry-other");
        await p.close();
      }
      br.stdin.end();
    }
  } catch (e) {
    bad++; console.log("FAIL", e.stack || e);
    for (const c of b.contexts()) for (const p of c.pages()) { console.log("AT:", await p.evaluate(() => `${document.querySelector(".akb")?.dataset.screen} | ${document.querySelector(".akb")?.innerText} | ${document.getElementById("status")?.textContent} | ${window.__log || ""}`).catch(() => "")); await p.screenshot({ path: "/tmp/addkb-fail.png" }).catch(() => {}); }
  }
  await b.close(); server.close();
  console.log(bad ? `${bad} FAILED` : `all ${n} checks passed`);
  process.exit(bad ? 1 : 0);
})();
