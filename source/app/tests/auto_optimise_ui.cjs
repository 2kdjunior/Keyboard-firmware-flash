// Key Print's Auto optimise button with the pretend keyboard: refuses with no
// recording, tunes the movement keys (dead zones, Ultra Click) after one and
// leaves SOCD alone (CS2 and FACEIT ban it), unless the player ticks the box
// that says so; Undo puts everything back.
// usage: node auto_optimise_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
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
  const onnow = async () => page.$eval("#onnow", (e) => e.textContent.replace(/\s+/g, " "));
  const before = await onnow();
  ok(/Dead zones\s*none set/.test(before) && /Ultra Click\s*0 of 68/.test(before), "out of the box: no dead zones, no Ultra Click");
  await page.click('.tabs button[data-tab="print"]');
  await page.click("#autoopt");
  await page.waitForFunction(() => document.querySelector("#autoresult").innerText.length > 0);
  ok(/Nothing to optimise yet/.test(await page.$eval("#autoresult", (e) => e.innerText)), "no recording: tells you to record first, changes nothing");
  ok((await onnow()) === before, "no recording: keyboard unchanged");
  await page.click("#kpstart");
  await page.waitForFunction(() => /Presses still needed: .*[WASD] \d/.test(document.querySelector("#kpneed").textContent), null, { timeout: 8000 });
  ok(true, "while it records: " + (await page.textContent("#kpneed")));
  ok((await page.$$("#kpmini .mk")).length === 68, "a small picture shows which keys have enough");
  await page.waitForFunction(() => /^Enough for W A S D/.test(document.querySelector("#kpneed").textContent), null, { timeout: 30000 });
  ok((await page.$$("#kpmini .mk.done")).length === +(await page.textContent("#kpkeys")), "says when it is enough: " + (await page.textContent("#kpneed")));
  await page.waitForTimeout(2000);
  await page.click("#kpstop");
  await page.waitForSelector("#kptable table", { state: "attached" }); // the table is tucked under "Show every key's numbers"
  ok(/Dead zones top \/ bottom/.test(await page.$eval("#kptable", (e) => e.textContent)), "Key Print table shows the dead-zone suggestions");
  ok(/keys are ready to tune\. You press \d\.\d mm deep at \d+ mm\/s/.test(await page.textContent("#autosay")), "the recording in one sentence: " + (await page.textContent("#autosay")));
  ok(/^Auto optimise \d+ keys$/.test(await page.textContent("#autoopt")), "one button: " + (await page.textContent("#autoopt")));
  ok(!(await page.textContent("#autoresult")).trim(), "the old \"Nothing to optimise yet\" is gone");
  // Before anything is written: each key, from what to what, and why
  ok((await onnow()) === before && /Nothing has changed yet/.test(await page.textContent("#autosay")), "nothing written yet, and it says so");
  await page.click("#autoplan > summary");
  const plan = await page.$$eval("#autoplanlist li", (e) => e.map((x) => [x.childNodes[0].textContent + x.childNodes[1].textContent, x.querySelector("small").textContent]));
  console.log(plan.map((p) => "     | " + p.join(" / ")).join("\n"));
  ok(plan.length === +(await page.textContent("#kpkeys")) && plan.slice(0, 4).map((p) => p[0][0]).sort().join("") === "ADSW" && plan.every(([a, b]) => /\d \u2192 \d/.test(a) && b.length > 20), "the plan names every key, movement keys first");
  ok(plan.some(([a]) => { const m = /presses again after ([\d.]+) \u2192 ([\d.]+)/.exec(a); return m && +m[2] > +m[1]; }) && await page.isVisible("#autoagain"), "a key that needs more movement to press again: says why, and where to make it less");
  await page.uncheck("#autoall", { force: true }).catch(() => page.$eval("#autoall", (e) => { e.checked = false; e.dispatchEvent(new Event("change")); }));
  ok((await page.$$("#autoplanlist li")).length === 4, "the other keys left out: the plan too");
  await page.$eval("#autoall", (e) => { e.checked = true; e.dispatchEvent(new Event("change")); });
  const willBe = await page.evaluate(() => [...document.querySelectorAll("#autoplanlist li")].map((e) => [e.querySelector("b").textContent, (/slow press [\d.]+ \u2192 ([\d.]+)/.exec(e.textContent) || [])[1]]));
  if (process.env.SHOT) await (await page.$("#autobox2")).screenshot({ path: process.env.SHOT.replace(".png", "-plan.png") });
  await page.click("#autoopt");
  await page.waitForFunction(() => /Done:/.test(document.querySelector("#autoresult").innerText));
  ok(await page.isHidden("#autoplan"), "done: nothing is left on the plan");
  const says = await page.$$eval(".autosays li", (e) => e.map((x) => x.textContent));
  ok(/^[WASD ]+: .*because/.test(says[0]) && says.length <= 3, "one line per group, with why: " + says.join(" | "));
  await page.click("#autoeach > summary");
  const res = await page.$eval("#autoresult", (e) => e.innerText);
  console.log(res.split("\n").map((l) => "     | " + l).join("\n"));
  ok(/^Done: \d+ keys optimised in profile 1/.test(res), "result says how many keys");
  ok(["W", "A", "S", "D"].every((k) => new RegExp(`^${k}: (Ultra Click|Intent Trigger)`, "m").test(res)), "W A S D each listed with their new numbers");
  ok(willBe.every(([k, v]) => !v || res.includes(`${k}: `) && new RegExp(`^${k.replace(/[^\w ]/g, "\\$&")}: .*firm point ${v} mm`, "m").test(res)), "and each key got what the plan said");
  ok(!(await page.$eval("#autosocd", (e) => e.checked)), "the SOCD box is off out of the box");
  ok(/banned in CS2 \(Valve servers kick you\) and on FACEIT.*only OK in Valorant/s.test(await page.$eval("#autosocd", (e) => e.parentElement.textContent)), "the box says SOCD is banned in CS2 and FACEIT, only OK in Valorant");
  ok(/SOCD: not touched \(CS2 and FACEIT ban it\)/.test(res) && !/A \+ D: SOCD/.test(res), "SOCD left alone without the box");
  const after = await onnow();
  ok(/Ultra Click\s*\d+ of 68/.test(after) && !/Ultra Click\s*0 of 68/.test(after), "Ultra Click now on some movement keys");
  ok(!/Dead zones\s*none set/.test(after), "dead zones now set");
  ok(/SOCD\s*off/.test(after), "no SOCD on the keyboard summary");
  // Intent Trigger speed: never stricter than the Soul default (6) for a key
  // that did not misfire (round 5: half the average press slowed counter-strafes)
  const speeds = await page.$$eval("#kptable tbody tr", (rs) => rs.filter((r) => !/stricter/.test(r.cells[12].textContent)).map((r) => r.cells[10].textContent));
  ok(speeds.length && speeds.every((t) => !t || parseFloat(t.split("/")[1]) <= 95), "suggested Intent speeds at most the default 94 mm/s: " + speeds.slice(0, 6).join(", "));
  ok(await page.isVisible("#autoundo"), "Undo offered");
  await page.click("#autoundo");
  await page.waitForFunction(() => /Undone/.test(document.querySelector("#autoresult").innerText));
  ok(await page.isHidden("#autoundo"), "Undo gone once used");
  ok(await page.isVisible("#autoplan"), "and the plan is back");
  // The ticked keys have the same Undo
  await page.click("#kpdetails > summary");
  await page.click("#kpapply");
  await page.waitForFunction(() => document.querySelector("#autoundo").textContent === "Undo the suggestions" && !document.querySelector("#autoundo").classList.contains("hidden"));
  await page.click("#autoundo");
  await page.waitForFunction(() => /before the suggestions/.test(document.querySelector("#autoresult").innerText));
  ok((await onnow()) === before, "Use the suggestions: its Undo puts everything back");
  // With the box ticked: SOCD from the recording, as before
  await page.click("details.tuck:has(#autosocd) > summary");
  await page.check("#autosocd");
  await page.click("#autoopt");
  await page.waitForFunction(() => /Done:/.test(document.querySelector("#autoresult").innerText));
  const res2 = await page.$eval("#autoresult", (e) => e.innerText);
  ok(/A \+ D: SOCD (last input wins|deeper key wins)/.test(res2), "box ticked: A + D got SOCD from the recording");
  ok(/W \+ S: /.test(res2), "W + S reported");
  ok(/SOCD\s*A\/D/.test(await onnow()), "SOCD A/D shows on the keyboard summary");
  if (process.env.SHOT) await (await page.$("#autobox2")).screenshot({ path: process.env.SHOT });
  await page.click("#autoundo");
  await page.waitForFunction(() => /Undone/.test(document.querySelector("#autoresult").innerText));
  const undone = await onnow();
  ok(/Dead zones\s*none set/.test(undone) && /Ultra Click\s*0 of 68/.test(undone) && /SOCD\s*off/.test(undone), "Undo: dead zones, Ultra Click and SOCD back to how they were");
  await page.screenshot({ path: "/tmp/auto_opt.png", fullPage: true });
  ok(!errors.length, "no page errors " + errors.join("; "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
