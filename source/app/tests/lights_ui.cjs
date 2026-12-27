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

  await tab("live"); await p.click('.subtabs button[data-tab="check"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !!document.querySelector("#testreport")), "Check keys offers a report to save");
  ok(await p.evaluate(() => { const s = document.querySelector(".app"); return s.scrollHeight - s.clientHeight; }) <= 1, "Check keys fits 1280x860");
  ok(!errs.length, "no page errors " + errs.join(" / "));
  await b.close();
  console.log(bad ? `${bad} FAILED` : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL " + e.message); process.exit(1); });
