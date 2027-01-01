// Status lights on the Lights page, Mac keyboard and Caps Word in Settings,
// with the pretend keyboard (3.1).
//   PORT=8818 node app/tests/statuslights_ui.cjs   (app served there)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const file = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // window.__st: the pretend keyboard's memory; __refuse: commands it refuses
  await page.route("**/fake.mjs", (r) => r.fulfill({ contentType: "text/javascript", body: file("fake.mjs")
    .replace("transport.typed = typed;", "transport.typed = typed; globalThis.__st = st;")
    .replace("switch (id) {", "if ((globalThis.__refuse || []).includes(id)) return refuse(); if (globalThis.__refuseOnce === id) { globalThis.__refuseOnce = 0; return refuse(); } if (id === 0xeb && globalThis.__refuseLayerReads > 0) { globalThis.__refuseLayerReads--; return refuse(); } if (id === 0xe8) globalThis.__capsSets = (globalThis.__capsSets || 0) + 1; if (id === 0xec) globalThis.__layerSets = (globalThis.__layerSets || 0) + 1; switch (id) {")
    .replace("  return transport;\n}", `  const send = transport;
  const wrapped = async (out) => {
    if (globalThis.__holdCmd === out[0]) {
      globalThis.__heldCmd = out[0];
      await new Promise((ok) => { globalThis.__releaseCmd = ok; });
    }
    return send(out);
  };
  wrapped.typed = send.typed; wrapped.st = send.st; wrapped.options = send.options;
  wrapped.hand = send.hand; wrapped.rtp = send.rtp; wrapped.fnKey = send.fnKey;
  return wrapped;
}`) }));
  const go = async (refuse = [], query = "?options=0x1044") => {
    await page.goto(`http://127.0.0.1:${process.env.PORT || 8818}/index.html${query}`);
    await page.evaluate((x) => { window.__refuse = x; }, refuse);
    await page.click("#pretend");
    await page.waitForSelector("#onnow .onbox", { state: "attached" });
  };
  const tab = (t) => page.click(`.tabs [data-tab="${t}"]`);
  const opts = () => page.evaluate(() => window.pretendOptions());
  const st = (k) => page.evaluate((k) => window.__st[k], k);
  const until = (f, a) => page.waitForFunction(f, a, { timeout: 6000 }).then(() => true, () => false);
  const optsAre = (v) => until((v) => window.pretendOptions() === v, v);
  const pick = (id, hex) => page.$eval(id, (e, hex) => { e.value = hex; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, hex);
  const tall = () => page.evaluate(() => { const s = document.querySelector(".app"); return s.scrollHeight - s.clientHeight; });

  await go();
  await tab("light");
  ok(await page.isVisible("#stfold summary") && (await tall()) <= 1, "one folded line, the page still fits 1280x860");
  await page.click("#stfold summary");
  ok(await until(() => document.querySelector("#stcapson").checked), "Caps light is on as the keyboard has it");
  ok(await page.$$eval("#stcols input[type=color]", (e) => e.length) === 3, "a colour for Fn, Layer 2 and Layer 3");
  const was = await st("capsHsv");
  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255"), "Caps colour written");
  await pick("#stcaps", "#1ee6f0");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Caps colour stays as picked after the keyboard answers");
  await page.click("#stundo");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255"), "Undo: the last Caps colour");
  await page.click("#stundo");
  ok(await until((w) => window.__st.capsHsv.join() === w, was.join()), "Undo: the colour as it was");
  const l2 = (await st("layerHsv"))[1];
  await pick("#stlayer2", "#0000ff");
  ok(await until(() => window.__st.layerHsv[1].join() === "170,255,255" && window.__st.layerHsv[0].join() !== "170,255,255"), "Layer 2 colour written, only it");
  await page.hover('[data-stshow="1"]');
  ok(await page.$$eval("#kb .k[data-stlt]", (e) => e.length) > 5, "pointing at Fn shows its keys on the picture");
  await page.hover("#stcaps");
  const got = await page.$$eval("#kb .k[data-stlt]", (e) => e.map((x) => x.querySelector(".lab")?.textContent));
  ok(got.join() === "Caps", "and Caps for Caps Lock: " + got.join());
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-lights.png`, fullPage: true });
  await page.click("#stcapson");
  ok(await optsAre(0x10c4), "Caps light off: its bit and no other");
  await page.click("#stlayeron");
  ok(await optsAre(0x11c4), "Layer light off: its bit and no other");
  await page.selectOption("#stmode", "3");
  ok(await optsAre(0x17c4), "other keys: the mode's two bits");
  await page.click("#stundo"); ok(await optsAre(0x11c4), "Undo: the mode");
  await page.click("#stundo"); ok(await optsAre(0x10c4), "Undo: the layer light");
  await page.click("#stundo"); ok(await optsAre(0x1044), "Undo: the Caps light");
  ok((await st("layerHsv"))[1].join() === "170,255,255", "earlier changes keep their own Undo");
  await page.click("#stundo");
  ok(await until((w) => window.__st.layerHsv[1].join() === w, l2.join()), "Undo: the layer colour");

  const l2b = (await st("layerHsv"))[1];
  await page.evaluate(() => { window.__holdCmd = 0xeb; window.__heldCmd = 0; });
  await tab("keymap"); await tab("light");
  ok(await until(() => window.__heldCmd === 0xeb), "a refresh is reading the layer colours");
  await pick("#stlayer2", "#ff0000");
  await page.evaluate(() => { window.__refuseLayerReads = 1; window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => document.querySelector("#stlayerrow").classList.contains("hidden")), "that refresh drops the layer list before the colour is stored");
  ok(await until(() => /Saved:|Not saved:/.test(document.querySelector("#status").textContent)), "the layer colour write finishes");
  ok((await st("layerHsv"))[1].join() === "0,255,255", "the keyboard got the new layer colour");
  ok(/Saved:/.test(await page.textContent("#status")), "a layer colour still saves if the layer list went away: " + await page.textContent("#status"));
  await tab("keymap"); await tab("light");
  if (!(await page.$eval("#stfold", (e) => e.open))) await page.click("#stfold summary");
  ok(await until(() => !document.querySelector("#stundo").classList.contains("hidden")), "that colour change still recorded Undo");
  await page.click("#stundo");
  ok(await until((w) => window.__st.layerHsv[1].join() === w, l2b.join()), "Undo of the saved layer colour");

  await pick("#stlayer2", "#00ff00");
  ok(await until(() => window.__st.layerHsv[1].join() === "85,255,255"), "Layer 2 green for the Undo missing-layers check");
  await page.evaluate(() => { window.__refuse = [0xeb]; });
  await tab("keymap"); await tab("light");
  ok(await until(() => document.querySelector("#stlayerrow").classList.contains("hidden")), "a refresh without layer colours drops the layer list");
  await page.evaluate(() => { window.__refuse = []; });
  if (!(await page.$eval("#stfold", (e) => e.open))) await page.click("#stfold summary");
  await page.click("#stundo");
  ok(await until(() => /Undone:|Undo stopped:/.test(document.querySelector("#status").textContent)), "Undo finishes");
  ok(/Undone:/.test(await page.textContent("#status")), "Undo still puts the layer colour back if the layer list went away: " + await page.textContent("#status"));
  ok(await until((w) => window.__st.layerHsv[1].join() === w, l2b.join()), "Undo wrote the colour from before the green pick");

  await page.evaluate(() => { window.__holdCmd = 0xe7; window.__heldCmd = 0; });
  await tab("keymap"); await tab("light");
  ok(await until(() => window.__heldCmd === 0xe7), "a refresh is reading the Caps colour");
  if (!(await page.$eval("#stfold", (e) => e.open))) await page.click("#stfold summary");
  await pick("#stcaps", "#1ee6f0");
  ok(await page.$eval("#stcaps", (e) => e.value) === "#1ee6f0", "the Caps picker keeps a colour chosen while the refresh is held");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "130,223,240"), "the Caps colour chosen during the refresh is written");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "that Caps colour stays as picked after the refresh redraws");

  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255"), "Caps green before a queued second pick");
  await page.evaluate(() => { window.__holdCmd = 0xe8; window.__heldCmd = 0; });
  await pick("#stcaps", "#0000ff");
  ok(await until(() => window.__heldCmd === 0xe8), "the Caps colour write is held");
  await pick("#stcaps", "#1ee6f0");
  ok(await page.$eval("#stcaps", (e) => e.value) === "#1ee6f0", "the Caps picker keeps a colour chosen while an earlier write is held");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "130,223,240"), "the Caps colour chosen during the earlier write is written");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "that Caps colour stays as picked after the earlier write redraws");

  const capsSets = await page.evaluate(() => window.__capsSets || 0);
  await pick("#stcaps", "#1ee3f0");
  ok(await until((n) => (window.__capsSets || 0) > n && window.__st.capsHsv.join() === "130,223,240" && document.querySelector("#stcaps").value === "#1ee3f0", capsSets), "a nearby Caps shade can share the keyboard HSV");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Undo puts the Caps shade from before that nearby pick back");

  await page.evaluate(() => { window.__holdCmd = 0xeb; window.__heldCmd = 0; });
  await tab("keymap"); await tab("light");
  ok(await until(() => window.__heldCmd === 0xeb), "a refresh is reading the layer colours");
  if (!(await page.$eval("#stfold", (e) => e.open))) await page.click("#stfold summary");
  await pick("#stlayer2", "#1ee6f0");
  ok(await page.$eval("#stlayer2", (e) => e.value) === "#1ee6f0", "the layer picker keeps a colour chosen while the refresh is held");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.layerHsv[1].join() === "130,223,240"), "the layer colour chosen during the refresh is written");
  ok(await until(() => document.querySelector("#stlayer2").value === "#1ee6f0"), "that layer colour stays as picked after the refresh redraws");
  const layerSets = await page.evaluate(() => window.__layerSets || 0);
  await pick("#stlayer2", "#1ee3f0");
  ok(await until((n) => (window.__layerSets || 0) > n && document.querySelector("#stlayer2").value === "#1ee3f0", layerSets), "a nearby layer shade can share the keyboard HSV");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stlayer2").value === "#1ee6f0"), "Undo puts the layer shade from before that nearby pick back");

  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255"), "Caps green before Undo waits for a queued colour");
  await page.evaluate(() => { window.__holdCmd = 0xe7; window.__heldCmd = 0; });
  await tab("keymap"); await tab("light");
  ok(await until(() => window.__heldCmd === 0xe7), "a refresh is reading before Undo");
  if (!(await page.$eval("#stfold", (e) => e.open))) await page.click("#stfold summary");
  await pick("#stcaps", "#0000ff");
  ok(await page.$eval("#stcaps", (e) => e.value) === "#0000ff", "Caps blue is chosen while that refresh is held");
  await page.click("#stundo");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255"), "Undo waits for the queued Caps colour, then puts green back");
  ok(await until(() => document.querySelector("#stcaps").value === "#00ff00"), "the Caps picker shows green after that Undo");

  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255" && document.querySelector("#stcaps").value === "#00ff00"), "Caps green before two queued picks");
  await page.evaluate(() => { window.__holdCmd = 0xe8; window.__heldCmd = 0; });
  await pick("#stcaps", "#1ee6f0");
  ok(await until(() => window.__heldCmd === 0xe8), "the first queued Caps colour write is held");
  await pick("#stcaps", "#0000ff");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "170,255,255" && document.querySelector("#stcaps").value === "#0000ff"), "the second queued Caps colour is written");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Undo of the second queued pick restores the shade that write had just saved");

  await pick("#stcaps", "#1ee6f0");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Caps shade before a failed later pick");
  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__st.capsHsv.join() === "85,255,255" && document.querySelector("#stcaps").value === "#00ff00"), "Caps green before a failed later pick");
  await page.evaluate(() => { window.__refuse = [0xe8]; });
  await pick("#stcaps", "#0000ff");
  ok(await until(() => /Not saved:/.test(document.querySelector("#status").textContent)), "a later Caps colour write can fail");
  await page.evaluate(() => { window.__refuse = []; });
  ok(await until(() => document.querySelector("#stcaps").value === "#00ff00"), "the failed pick leaves the saved Caps shade");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Undo of the earlier Caps colour still restores the shade from before that change");

  const beforeFailSets = await page.evaluate(() => window.__capsSets || 0);
  await pick("#stcaps", "#1ee6f0");
  ok(await until((n) => (window.__capsSets || 0) > n && window.__st.capsHsv.join() === "130,223,240" && document.querySelector("#stcaps").value === "#1ee6f0", beforeFailSets), "Caps shade before a queued pick whose write fails");
  await page.evaluate(() => { window.__holdCmd = 0xe8; window.__heldCmd = 0; });
  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__heldCmd === 0xe8), "the Caps colour write that will fail is held");
  await pick("#stcaps", "#0000ff");
  await page.evaluate(() => { window.__refuseOnce = 0xe8; window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "170,255,255" && document.querySelector("#stcaps").value === "#0000ff"), "the later Caps colour is written after the earlier write fails");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Undo of that later Caps colour restores the shade that stayed saved");

  const beforeUndoSets = await page.evaluate(() => window.__capsSets || 0);
  await pick("#stcaps", "#1ee6f0");
  ok(await until((n) => (window.__capsSets || 0) > n && window.__st.capsHsv.join() === "130,223,240" && document.querySelector("#stcaps").value === "#1ee6f0", beforeUndoSets), "Caps shade before Undo runs ahead of a later pick");
  await page.evaluate(() => { window.__holdCmd = 0xe8; window.__heldCmd = 0; });
  await pick("#stcaps", "#00ff00");
  ok(await until(() => window.__heldCmd === 0xe8), "the Caps colour Undo will revert is held");
  await page.click("#stundo");
  await pick("#stcaps", "#0000ff");
  await page.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  ok(await until(() => window.__st.capsHsv.join() === "170,255,255" && document.querySelector("#stcaps").value === "#0000ff"), "the later Caps colour is written after Undo puts the earlier colour back");
  await page.click("#stundo");
  ok(await until(() => document.querySelector("#stcaps").value === "#1ee6f0"), "Undo of that later Caps colour restores the shade Undo left saved");

  await tab("board");
  ok(await page.isVisible("#macrow") && await page.isChecked("#macon") && !(await page.isChecked("#cwordon")), "Settings shows the switches as they are (Mac on)");
  ok(/Alt and the Windows key trade places.*Fn \+ \S+ flips it too/.test(await page.textContent("#macnote")), "says what it does: " + await page.textContent("#macnote"));
  await page.click("#cwordon"); ok(await optsAre(0x1844), "Caps Word: bit 11 only");
  await page.click("#macon"); ok(await optsAre(0x1804), "Mac off: bit 6 only");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-settings.png` });
  await page.click("#macundo"); ok(await optsAre(0x1844), "Undo: Mac back on");
  // the Windows key lock changed meanwhile stays through an Undo
  await page.evaluate(() => { window.__st.options |= 0x10; });
  await page.click("#cwordundo"); ok(await optsAre(0x1054), "Undo: Caps Word off, the lock set since stays");

  await go([0xe0]);
  await tab("light");
  ok(!(await page.isVisible("#stlights")), "no lights: no Status lights");
  await tab("board");
  ok(await page.isVisible("#macrow"), "the switches stay");
  await go([0xe7, 0xeb]);
  await tab("light");
  ok(!(await page.isVisible("#stlights")), "colours refused: hidden");
  await go([0xeb]);
  await tab("light");
  ok(await page.isVisible("#stlights") && await page.$eval("#stlayerrow", (e) => e.classList.contains("hidden")), "one colour a layer refused: Caps only");
  await go([9]);
  await tab("board");
  ok(!(await page.isVisible("#macrow")) && !(await page.isVisible("#cwordrow")), "options refused: no switches");
  ok(!errors.length, "no page errors " + errors.join(" / "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
