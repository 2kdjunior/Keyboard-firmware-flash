// Tuning made easier (3.0), with the pretend keyboard: numbers by typing,
// arrow keys and mouse wheel; an unsaved change on the picture; Try it next to
// the sliders; one Undo that belongs to the last change; first steps after an
// install; suggestions that follow the profile on screen; plain words when the
// keyboard goes away.
// usage: PORT=8815 node tune_ui.cjs
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html");
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  const text = (s) => page.textContent(s), nav = (t) => page.click(`.tabs [data-tab="${t}"]`);
  const until = (f, arg, ms = 8000) => page.waitForFunction(f, arg, { timeout: ms });
  await until(() => !document.querySelector("#ap").disabled);
  // (the 8000 Hz bar moves the page down once: the wheel test needs it to stay)
  await page.waitForSelector("#usbspeedrow[data-ready]", { state: "attached" });

  // Numbers
  const wOnPicture = () => page.$$eval("#kb .k", (ks) => ks.map((e) => e.textContent.replace(/\s+/g, " ").trim()).find((t) => /^W\s?\d/.test(t)));
  const was = await wOnPicture();
  await page.click("#apv"); await page.keyboard.type("1,25"); await page.keyboard.press("Enter");
  ok(/^1\.25 mm/.test(await text("#apv")), "typed 1,25: " + await text("#apv"));
  ok(await page.isEnabled("#savekeys"), "waits for Save");
  ok((await page.$$("#kb .unsaved")).length > 0 && (await wOnPicture()) !== was, `on the picture before saving (${was} -> ${await wOnPicture()})`);
  await page.keyboard.press("ArrowUp");
  ok(parseFloat(await text("#apv")) > 1.27, "arrow up: " + await text("#apv"));
  const up = parseFloat(await text("#apv"));
  await page.hover("#apv"); await page.mouse.wheel(0, 100);
  await until((v) => parseFloat(document.querySelector("#apv").textContent) < v, up);
  ok(true, "mouse wheel down: " + await text("#apv"));
  await page.click("#apv"); await page.keyboard.type("nonsense"); await page.keyboard.press("Enter");
  ok(/mm/.test(await text("#apv")) && parseFloat(await text("#apv")) < up, "words are ignored: " + await text("#apv"));
  await page.click("#discard");
  await until(() => !document.querySelector("#kb .unsaved"), null, 1000).catch(() => {});   // drawn on the next frame
  ok((await wOnPicture()) === was && !(await page.$("#kb .unsaved")), "Discard: the picture is back");
  const named = async (val, field) => ((await page.getAttribute(val, "aria-label")) || "").startsWith((await page.textContent(field)).trim() + ", ");
  ok(await named("#apv", "#aplabel"), "the number is named by the field: " + await page.getAttribute("#apv", "aria-label"));
  const modeWas = await page.$eval("input[name=mode]:checked", (e) => e.value);
  await page.click(`label.mode:has(input[value="${modeWas === "intent" ? "normal" : "intent"}"])`);
  await until(() => {
    const field = document.querySelector("#aplabel").textContent.trim();
    return (document.querySelector("#apv").getAttribute("aria-label") || "").startsWith(field + ", ");
  });
  ok(await named("#apv", "#aplabel"), "the name follows the field when the press mode changes: " + await page.getAttribute("#apv", "aria-label"));
  await page.click("#discard");
  await until(() => !document.querySelector("#savebar").classList.contains("dirty"));
  if (!(await page.isChecked("#rton"))) await page.click("#rton");
  if (!(await page.isChecked("#rtsplit"))) await page.click("#rtsplit");
  await until(() => {
    const field = document.querySelector("#rtdlabel").textContent.trim();
    return (document.querySelector("#rtdv").getAttribute("aria-label") || "").startsWith(field + ", ");
  });
  ok(await named("#rtdv", "#rtdlabel"), "split Rapid Trigger: the number is named by the new field: " + await page.getAttribute("#rtdv", "aria-label"));
  if (await page.isVisible("#discard")) await page.click("#discard");

  // Try it: the pretend keyboard shows a slow press, a fast one, and one more without coming up
  const says = (re) => until((r) => new RegExp(r).test(document.querySelector("#tisay").textContent), re, 14000).then(() => true, () => false);
  ok(await says("^W: slow, so it waits for \\d") && await says("^W: slow press, fired at \\d"), "Try it: a slow press waits for the deeper point");
  ok(await says("^W: fast press, fired at \\d"), "a fast press fires early");
  ok(await says("^W: let go, and still half down") && await says("^W: pressed again, without coming up"), "Rapid Trigger: let go and pressed again half way");
  await until(() => /pressed|going|let go/i.test(document.querySelector("#tryit").textContent) && /\d\.\d\d mm/.test(document.querySelector("#tryit").textContent), null, 15000);
  ok(true, "Try it follows the key: " + (await text("#tryit")).replace(/\s+/g, " ").trim());

  // Undo belongs to the last change
  await page.click("#presettype");
  await until(() => document.querySelector("#presetundo").textContent === "Undo Typing" && !document.querySelector("#presetundorow").classList.contains("hidden"));
  await page.click("#presetlow");
  await until(() => document.querySelector("#presetundo").textContent === "Undo Lowest point");
  ok(true, "one Undo, for the newest setup");
  await page.click("#presetundo");
  await until(() => document.querySelector("#presetundo").textContent === "Undo Typing");
  ok(/^W\s?1\.5/.test(await wOnPicture()), "back to Typing, which can be undone next: " + await wOnPicture());

  // First steps after an install (the button is on Home then)
  await page.evaluate(() => document.querySelector("#nextgo").click());
  ok(/Pick a quick setup/.test(await text("#firstrun .now")), "first steps: 1, pick a setup");
  await page.click("#bothall");
  await until(() => /Check my keys/.test(document.querySelector("#firstrun .now")?.textContent || ""));
  ok(await page.isVisible("#firstrun #calgo"), "a setup picked: 2, Check my keys, on the same page");
  await nav("light");
  ok(!(await page.$("#firstrun #calibbox")), "another page: the check is in Settings again");
  await nav("keys");
  await page.click("#firstrun #calgo");
  await page.waitForSelector("#caldone", { timeout: 15000 });
  await until(() => /6[0-9] of 68 keys/.test(document.querySelector("#calcount")?.textContent || ""), null, 15000);
  await page.click("#caldone");
  await page.waitForSelector("#caluse");
  await page.click("#caluse");
  await until(() => document.querySelector("#firstrun").classList.contains("hidden"));
  ok(!(await page.$("#firstrun #calibbox")) && !!(await page.$("#calibbox")), "points used: first steps finished, the check is back in Settings");

  // Suggestions are for the profile on screen
  await nav("print");
  await page.click("#kpstart");
  await page.waitForTimeout(6500);
  await page.click("#kpstop");
  await page.waitForSelector("#dnabox:not(.hidden) [data-sugg]");
  const suggestions = () => page.$$eval("#dnabox [data-sugg]", (b) => b.map((x) => x.parentElement.textContent.replace(/\s+/g, " ")).join("|"));
  const one = await suggestions();
  await page.click('[data-prof="1"]');
  await until((o) => [...document.querySelectorAll("#dnabox [data-sugg]")].map((x) => x.parentElement.textContent.replace(/\s+/g, " ")).join("|") !== o, one).catch(() => {});
  ok((await suggestions()) !== one, "another profile: the suggestions are worked out again");
  await page.click('[data-prof="0"]');
  await until(() => /Showing profile 1/.test(document.querySelector("#status").textContent));   // a press before that is not done, and says so (saveprofile_ui)
  await until((o) => [...document.querySelectorAll("#dnabox [data-sugg]")].map((x) => x.parentElement.textContent.replace(/\s+/g, " ")).join("|") === o, one).catch(() => {});
  await page.click("#dnabox [data-sugg]");
  await until(() => document.querySelector("#autoundo").textContent === "Undo this suggestion" && !document.querySelector("#autoundo").classList.contains("hidden"));
  await page.click("#autoundo");
  await until(() => /before this suggestion/.test(document.querySelector("#autoresult").textContent));
  ok((await suggestions()) === one, "a suggestion has an Undo too, and is offered again after it");

  ok(!errors.length, "no page errors " + errors.join("; "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
