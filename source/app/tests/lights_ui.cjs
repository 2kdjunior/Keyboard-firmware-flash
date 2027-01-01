// The Lights page and the Test verdicts with the pretend keyboard.
// usage: PORT=8816 node tests/lights_ui.cjs   (app served on 127.0.0.1:$PORT)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
let bad = 0;
const ok = (v, what) => { console.log(`${v ? "ok  " : "FAIL"} ${what}`); if (!v) bad++; };

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("dialog", (d) => d.accept());
  const fake = await (await fetch(`http://127.0.0.1:${PORT}/fake.mjs`)).text();
  await p.route("**/fake.mjs", (r) => r.fulfill({ contentType: "text/javascript", body: fake
    .replace("transport.typed = typed;", "transport.typed = typed; globalThis.__st = st;")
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
  await p.goto(`http://127.0.0.1:${PORT}/index.html`);
  await p.click("#pretend");
  await p.waitForFunction(() => document.body.classList.contains("connected") && /Soul firmware/.test(document.querySelector("#devfw").textContent), null, { timeout: 20000 });
  const tab = (t) => p.evaluate((x) => document.querySelector(`.tabs [data-tab="${x}"]`).click(), t);
  const picture = () => p.evaluate(() => [...document.querySelectorAll("#kb .k .fill")].map((e) => e.style.backgroundColor).join("|"));

  await tab("light"); await p.waitForTimeout(500);
  const a = await picture(); await p.waitForTimeout(400);
  const eff = await p.inputValue("#eff");
  const chips = await p.$$eval("[data-fx]", (l) => l.filter((e) => e.offsetParent).map((e) => ({ id: e.dataset.fx, t: e.textContent.trim() })));
  ok(chips.length > 3, `effects to pick from (${chips.length} in this group)`);
  ok(/%$/.test(await p.textContent("#valv")) && /°$/.test(await p.textContent("#huev")), "the sliders show brightness and colour");
  const other = chips.find((c) => c.id !== eff);
  await p.click(`[data-fx="${other.id}"]`); await p.waitForTimeout(400);
  ok(await p.inputValue("#eff") === other.id, `picked by its name (${other.t})`);
  ok(await picture() !== a, "the picture shows the new effect");
  await p.click("#rgbsave");
  await p.waitForFunction(() => /Lights saved/.test(document.querySelector("#status").textContent), null, { timeout: 10000 });
  ok(true, "saved");
  await tab("keymap"); await tab("light"); await p.waitForTimeout(500);
  ok(await p.inputValue("#eff") === other.id, "still picked after leaving the page");

  await p.click("#lngo");
  await p.waitForFunction(() => /Check again/.test(document.querySelector("#lngo")?.textContent || ""), null, { timeout: 30000 });
  ok((await p.textContent("#lightnoise")).length > 40, "a plain answer: " + (await p.textContent("#lightnoise > div")));
  await p.waitForTimeout(300);
  ok(await p.inputValue("#eff") === other.id, "the reading check puts the lights back");

  await p.click('[data-fxg="still"]');
  const customId = await p.evaluate(() => [...document.querySelector("#eff").options].find((o) => /own colours/i.test(o.textContent)).value);
  const solidId = await p.evaluate(() => [...document.querySelector("#eff").options].find((o) => /one colour/i.test(o.textContent)).value);
  await p.click(`[data-fx="${customId}"]`);
  const before = await p.evaluate(() => window.__st.keyColors.map((c) => c.join()));
  await p.click("#kb .k");
  await p.$eval("#hue", (el) => { el.value = 85; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.$eval("#sat", (el) => { el.value = 255; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.click(`[data-fx="${solidId}"]`);
  await p.click("#rgbsave");
  await p.waitForFunction(() => /Lights saved: One colour/.test(document.querySelector("#status").textContent), null, { timeout: 10000 });
  const after = await p.evaluate(() => window.__st.keyColors.map((c) => c.join()));
  ok(after.some((c, i) => c !== before[i]) && after.includes("0,255,0"), "own colours are kept even if Save is pressed on another effect");

  await p.click(`[data-fx="${customId}"]`);
  await p.click("#kb .k");
  await p.$eval("#hue", (el) => { el.value = 0; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.$eval("#sat", (el) => { el.value = 255; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.evaluate(() => { window.__holdCmd = 0xe3; window.__heldCmd = 0; });
  await p.click("#rgbsave");
  await p.waitForFunction(() => window.__heldCmd === 0xe3, null, { timeout: 10000 });
  await p.$eval("#hue", (el) => { el.value = 170; el.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.evaluate(() => { window.__holdCmd = 0; window.__releaseCmd(); });
  await p.waitForFunction(() => /changed while they were being written/.test(document.querySelector("#status").textContent), null, { timeout: 10000 });
  const mid = await p.evaluate(() => window.__st.keyColors.map((c) => c.join()));
  ok(mid.length > 20 && mid.every((c) => c === mid[0]), "Save writes the colours it started with, even if the keys are painted during the write");
  ok(await p.textContent("#lightdirty") === "Not saved yet", "the page stays dirty when the keys changed during Save");
  await p.click("#rgbsave");
  await p.waitForFunction(() => /Lights saved: Your own colours/.test(document.querySelector("#status").textContent), null, { timeout: 10000 });
  const blue = await p.evaluate(() => window.__st.keyColors.map((c) => c.join()));
  ok(blue.every((c) => c === blue[0]) && blue[0] !== mid[0], "a later Save still sends the colours the keyboard did not fully get");

  await p.click('[data-fxg="moving"]');
  const breath = await p.evaluate(() => [...document.querySelector("#eff").options].find((o) => /^Breathing$/.test(o.textContent.trim())).value);
  await p.click(`[data-fx="${breath}"]`);
  await p.click("#lngo");
  await p.waitForSelector("#lncancel");
  await p.click('[data-fxg="still"]');
  await p.click(`[data-fx="${solidId}"]`);
  await p.click("#rgbsave");
  await p.waitForFunction(() => /Lights saved: One colour/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  await p.waitForTimeout(400);
  ok((await p.evaluate(() => window.__st.rgb[0])) === +solidId, "Save during the reading check still leaves the saved effect on the keyboard");

  await tab("live"); await p.click('.subtabs button[data-tab="check"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !!document.querySelector("#testreport")), "Check keys offers a report to save");
  ok(await p.evaluate(() => { const s = document.querySelector(".app"); return s.scrollHeight - s.clientHeight; }) <= 1, "Check keys fits 1280x860");
  ok(!errs.length, "no page errors " + errs.join(" / "));
  await b.close();
  console.log(bad ? `${bad} FAILED` : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
