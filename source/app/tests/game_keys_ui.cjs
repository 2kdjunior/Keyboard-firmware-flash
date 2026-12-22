// Soul HE 2.7.0 screens with the pretend keyboard: Lowest point mode, Game
// keys (Quick Stop, Multi-tap, full press), Your print suggestions, keymap
// picker, precision, key caps.
// usage: node game_keys_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1300, height: 1000 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html");
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" }); // folded on Home
  const onnow = async () => page.$eval("#onnow", (e) => e.textContent);
  ok(/Lowest point mode\s*off/.test(await onnow()), "On the keyboard now: Lowest point mode off");
  const key = (k) => page.locator("#kb .k").nth(k); // drawing order = layout order
  const keyByLabel = async (t) => { const n = await page.$$eval("#kb .k .lab", (els, t) => els.findIndex((e) => e.textContent === t), t); return page.locator("#kb .k").nth(n); };

  // The sidebar page, then its small tab
  const tab = async (t, sub) => {
    await page.click(`.tabs button[data-tab="${t}"]`);
    if (sub) await page.click(`.subtabs [data-tab="${sub}"]`);
  };

  // Lowest point mode
  await tab("print", "lowest");
  await page.check("#lpon");
  await page.waitForFunction(() => /on:/.test(document.querySelector("#onnow").textContent));
  ok(/Lowest point mode\s*on/.test(await onnow()), "switch on -> On the keyboard now says on");
  const subW = await (await keyByLabel("W")).locator(".sub").innerText();
  ok(/^0\.(1|0)\d$/.test(subW), `W's cap shows the lowest point (${subW})`);
  ok(await (await keyByLabel("W")).evaluate((e) => e.classList.contains("m-lp")), "W has the Lowest point dot");
  await page.click("#lpshow");
  await page.waitForSelector("#lptable table");
  const lpt = await page.$eval("#lptable", (e) => e.innerText);
  ok(/Misclicks caught/.test(lpt) && /strict/.test(lpt), "per-key table: misclicks and how strict");
  await tab("keys");
  ok(await page.isVisible("#lpkeynote"), "Key settings says Lowest point mode is on");
  await tab("print", "lowest");
  await page.uncheck("#lpon");
  await page.waitForFunction(() => /Lowest point mode\s*off/.test(document.querySelector("#onnow").textContent));
  ok(true, "switch off again");

  // Quick Stop, Multi-tap, full press
  await tab("game", "extras");
  await page.check('[data-qs="0"]');
  await page.click("#qssave");
  await page.waitForFunction(() => /Quick Stop on A\/D/.test(document.querySelector("#onnow").textContent));
  ok(true, "Quick Stop on A/D saved and shown");
  await (await keyByLabel("E")).click();
  await page.click("#mtadd");
  await page.waitForFunction(() => /Multi-tap on E/.test(document.querySelector("#onnow").textContent));
  ok(/E\s*4 presses, 15 ms apart/.test(await page.$eval("#mtlist", (e) => e.innerText)), "Multi-tap on E listed");
  await (await keyByLabel("E")).click(); // unpick
  await (await keyByLabel("W")).click();
  await page.click("#fpadd");
  await page.waitForFunction(() => /full press on W/.test(document.querySelector("#onnow").textContent));
  const fpl = await page.$eval("#fplist", (e) => e.innerText);
  ok(/W\s*adds Shift from 3\.00 mm/.test(fpl), `full press on W listed (${fpl.trim()})`);
  ok(/Full press \(from 3\.00 mm\) adds Shift/.test(await (await keyByLabel("W")).getAttribute("title")), "W's tooltip shows the full press");
  // A key in a SOCD pair can't take a full press
  await page.click('[data-fpdel]');
  await page.waitForFunction(() => !/full press on/.test(document.querySelector("#onnow").textContent));
  ok(true, "full press removed");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "-game.png", fullPage: true });

  // Your print
  await tab("print", "print");
  await page.click("#kpstart");
  await page.waitForTimeout(12000);
  await page.click("#kpstop");
  await page.waitForSelector("#dnabox:not(.hidden)");
  const dna = await page.$eval("#dnabox", (e) => e.innerText);
  console.log(dna.split("\n").filter(Boolean).map((l) => "     | " + l).join("\n"));
  ok(/Your print: (Heavy resting hand|Fast, light hand|Bottoms out|Light resting hand)/.test(dna), "hand type shown");
  ok(/Rest\s*[\d.]+ mm/.test(dna) && /Press\s*\d+ mm\/s/.test(dna) && /Release\s*\d+ mm\/s/.test(dna), "rest / press / hold / release numbers");
  ok(/Protect .*Q.* from misclicks/.test(dna), "suggests protecting brushed keys");
  ok(/Lower Space actuation to/.test(dna) || /Lower .* actuation to/.test(dna), "suggests a lower actuation for short taps");
  const btn = page.locator("[data-sugg]").first();
  await btn.click();
  await page.waitForFunction(() => document.querySelector("[data-sugg]").textContent === "Applied");
  ok(/Applied: Protect/.test(await page.$eval("#status", (e) => e.textContent)), "Apply writes it");
  if (process.env.SHOT) { await page.locator("#dnabox").scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT + "-print.png", fullPage: true }); }

  // Tournament mode (2.07)
  ok(/Soul firmware 2\.(0[789]|[1-9]\d)/.test(await page.$eval("#devfw", (e) => e.textContent)), "device pill says firmware 2.07 or newer");
  ok(/Tournament mode\s*off/.test(await onnow()), "On the keyboard now: Tournament mode off");
  await tab("game", "game");
  ok(await page.isVisible("#tmbox") && !(await page.isDisabled("#tmon")) && !(await page.isVisible("#tmold")), "Tournament mode switch on the Games page");
  await page.check("#tmon");
  await page.waitForFunction(() => /Tournament mode\s*on/.test(document.querySelector("#onnow").textContent));
  ok(await page.$eval("#gamecards", (e) => e.classList.contains("paused")) && /Tournament mode is on/.test(await page.$eval("#status", (e) => e.textContent)), "on: game cards paused, status says so");
  if (process.env.SHOT) { await page.locator("#tmbox").scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT + "-tournament.png" }); }
  await page.uncheck("#tmon");
  await page.waitForFunction(() => /Tournament mode\s*off/.test(document.querySelector("#onnow").textContent));
  ok(!(await page.$eval("#gamecards", (e) => e.classList.contains("paused"))), "off again: cards back");
  await tab("keys");
  ok((await page.$eval("#its", (e) => e.min)) === "3" && (await page.$eval("#itp", (e) => e.min)) === "4", "Intent sliders start at 3 (speed) and 4 (point)");

  // Keymap
  await tab("keymap");
  await page.fill("#kcsearch", "tournament");
  ok(await page.locator('[data-kcv="248"]').count() === 1, "keymap picker has the TOURNAMENT key");
  await page.fill("#kcsearch", "home");
  ok(await page.locator('[data-kcv]').count() >= 1, "search finds Home");
  await page.click('[data-layer="1"]');
  await (await keyByLabel("W")).click(); // unpick W
  await key(0).click();
  await page.locator('[data-kcv]').first().click();
  await page.waitForFunction(() => /on Fn now does/.test(document.querySelector("#status").textContent));
  ok(true, "key set on the Fn layer from the picker");
  await page.click("#kcclear");
  await page.waitForFunction(() => /does nothing/.test(document.querySelector("#status").textContent));
  ok(true, "Clear key");
  await page.click("#kcreset");
  await page.waitForFunction(() => /Fn reset/.test(document.querySelector("#status").textContent));
  ok(true, "Reset layer");

  // Precision and caps
  await tab("keys");
  await page.click("details.more:has(#precision) > summary");
  await page.click('[data-prec="1"]');
  ok((await page.$eval("#ap", (e) => e.step)) === "1" && /0\.016/.test(await page.$eval("#precnote", (e) => e.textContent)), "Ultra precision = one sensor step");
  const sub2 = await (await keyByLabel("A")).locator(".sub2").innerText();
  ok(/^0\.\d\d$/.test(sub2), `A's cap shows Rapid Trigger too (${sub2})`);
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
