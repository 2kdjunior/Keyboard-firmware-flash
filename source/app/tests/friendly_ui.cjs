// Soul HE 2.8.0 layout with the pretend keyboard: sidebar pages, start steps,
// Quick setups (+ Undo), Pick by pressing, the save bar (Discard, Ctrl+S).
// usage: node friendly_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html?boxes");
  const navOff = await page.$$eval(".tabs button", (bs) => bs.filter((b) => b.disabled).map((b) => b.dataset.tab));
  ok(navOff.length === 7 && !(await page.isVisible(".tabs")), "before a keyboard: no page is open and the rail is hidden");
  ok(await page.isVisible("#startsteps") && !(await page.isVisible("#kbsec")), "start steps shown, no keyboard picture yet");
  await page.click("#pretend");
  await page.waitForFunction(() => document.body.classList.contains("connected"));
  ok(!(await page.$$eval(".tabs button", (bs) => bs.some((b) => b.disabled))), "connected: every page opens");
  ok(/Pretend keyboard/.test(await page.textContent("#devpill")) && /Soul firmware 2\.\d\d/.test(await page.textContent("#devfw")), "sidebar shows the keyboard and its Soul firmware");
  ok(!(await page.isVisible("#startsteps")) && !(await page.isVisible("#pretend")), "start steps and connect buttons go away");
  const onnow = () => page.$eval("#onnow", (e) => e.textContent.replace(/\s+/g, " "));
  const before = await onnow();

  // Quick setups
  ok(/On now/.test(await page.textContent("#bothall")), "Competitive says On now (the default already has it)");
  await page.click("#presetmove");
  await page.waitForSelector("#presetundorow:not(.hidden)");
  let t = await onnow();
  ok(/Ultra Click\s*4 of 68/.test(t) && /A\/D: last key pressed wins/.test(t) && /W\/S: last key pressed wins/.test(t), "Movement keys: Ultra Click on 4 keys, both pairs last key wins");
  await page.click("#presetundo");
  await page.waitForFunction(() => document.querySelector("#presetundorow").classList.contains("hidden"));
  ok((await onnow()) === before, "Undo Movement keys: everything as before");
  await page.click("#presettype");
  await page.waitForSelector("#presetundorow:not(.hidden)");
  t = await onnow();
  ok(/Rapid Trigger\s*0 of 68/.test(t) && /Intent Trigger\s*0 of 68/.test(t), "Typing: Rapid Trigger and Intent Trigger off everywhere");
  ok(await page.isVisible("#kbsec") && await page.isVisible("#ap"), "connected: Actuation is open, with the keyboard picture");
  const w = await page.$$eval("#kb .k", (els) => els.findIndex((e) => e.querySelector(".lab").textContent === "W"));
  await page.locator("#kb .k").nth(w).click();
  ok((await page.locator("#kb .k").nth(w).locator(".sub").innerText()) === "1.5", "W's cap shows 1.5 mm after Typing");
  await page.click('.tabs button[data-tab="keymap"]');
  await page.click('.tabs button[data-tab="keys"]');
  await page.click("#presetundo");
  await page.waitForFunction(() => document.querySelector("#presetundorow").classList.contains("hidden"));
  ok((await onnow()) === before, "Undo Typing: everything as before");
  await page.click("#presetlow");
  await page.waitForFunction(() => /Lowest point mode\s*on/.test(document.querySelector("#onnow").textContent.replace(/\s+/g, " ")));
  await page.waitForTimeout(300); ok(true, "Lowest point: switched on " + await page.textContent("#status"));
  await page.click("#presetundo");
  await page.waitForFunction(() => /Lowest point mode\s*off/.test(document.querySelector("#onnow").textContent.replace(/\s+/g, " ")));
  ok((await onnow()) === before, "Undo Lowest point: off again");

  // Save bar
  await page.click('.tabs button[data-tab="keys"]');
  ok(/W/.test(await page.textContent("#selinfo")), "the picked key is named under the picture");
  const ap0 = await page.$eval("#ap", (e) => e.value);
  await page.$eval("#ap", (e) => { e.value = 60; e.dispatchEvent(new Event("input")); });
  ok(await page.$eval("#savebar", (e) => e.classList.contains("dirty")) && await page.isVisible("#discard"), "a change lights up the save bar with Discard");
  await page.click("#discard");
  ok(!(await page.$eval("#savebar", (e) => e.classList.contains("dirty"))) && (await page.$eval("#ap", (e) => e.value)) === ap0, "Discard puts the slider back");
  await page.$eval("#ap", (e) => { e.value = 60; e.dispatchEvent(new Event("input")); });   // 0.94 mm: lands on 0.90
  await page.keyboard.press("Control+s");
  await page.waitForFunction(() => /Saved 1 key/.test(document.querySelector("#status").textContent));
  const wt = await page.locator("#kb .k").nth(w).getAttribute("title"); ok(/Slow press fires at 0\.90 mm/.test(wt) && /fast press fires at 0\.13 mm/.test(wt), "Ctrl+S saved W: " + wt.split("\n").slice(1, 3).join(" / "));

  // Pick by pressing: the pretend keys move now and then
  await page.click('[data-sel="none"]');
  await page.click("#presspick");
  ok((await page.getAttribute("#presspick", "aria-pressed")) === "true", "Pick by pressing on");
  await page.waitForFunction(() => /picked/.test(document.querySelector("#selinfo").textContent), null, { timeout: 15000 });
  ok(true, "pressing keys on the keyboard picks them: " + (await page.textContent("#selinfo")));
  await page.focus('[data-sel="all"]');
  const n1 = await page.$$eval("#kb .k.sel", (e) => e.length);
  await page.keyboard.press("Space");
  ok((await page.$$eval("#kb .k.sel", (e) => e.length)) < 68 || n1 === 68, "while picking, Space on the keyboard doesn't press the focused button");
  await page.click('.tabs button[data-tab="light"]');
  ok((await page.getAttribute("#presspick", "aria-pressed")) === "false" && !(await page.isVisible("#presspick")), "leaving the key pages stops picking");
  await page.click('.tabs button[data-tab="print"]');
  ok(!(await page.isVisible("#kbsec")), "Key Print needs no picture: hidden there");

  // A narrow window: the picture shrinks instead of scrolling
  await page.click('.tabs button[data-tab="keys"]');
  await page.setViewportSize({ width: 960, height: 760 });
  await page.waitForTimeout(200);
  const fit = await page.evaluate(() => { const b = document.querySelector("#kbsec .kbscroll"); return b.scrollWidth <= b.clientWidth + 1; });
  ok(fit, "narrow window: the keyboard picture fits");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  ok(!errors.length, "no page errors " + JSON.stringify(errors));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
