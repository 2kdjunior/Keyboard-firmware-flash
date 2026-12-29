// Rapid Trigger + on the Actuation page (rtplus.mjs) with the pretend
// keyboard. Today's firmware and older: no switch, no option. ?pretend=4.0:
// the switch, what it saves (flag bit 3, the key's other flags kept), the
// reasons it is greyed out, the line that says what the key has learned (the
// test writes the key's row with window.pretendKeyboard.rtp.set), Forget,
// "Off the floor only", and the limit of 8 keys, and of 2 with &rtslots=2.
// usage: node rtplus_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
const A = 31, D = 33;   // the pretend keyboard's A and D

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (query) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    page.on("pageerror", (e) => errors.push(query + ": " + e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + query);
    await page.click("#pretend");
    await page.waitForSelector("#onnow .onbox", { state: "attached" });
    await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
    await page.click('.tabs button[data-tab="keys"]');
    await page.waitForTimeout(300);
    return page;
  };
  const cap = (page, name) => page.evaluateHandle((n) => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab").textContent === n), name);
  // (a click adds a key to the ones picked: Clear first)
  const pick = async (page, ...names) => { await page.click('[data-sel="none"]'); for (const n of names) await (await cap(page, n)).click(); await page.waitForTimeout(150); };
  const onNow = (page) => page.$eval("#onnow", (e) => e.textContent);
  const said = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: 15000 });
  const line = (page) => page.$eval("#rtpline", (e) => e.textContent);
  const lineIs = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector("#rtpline").textContent), re.source, { timeout: 6000 }).then(() => true, () => false);
  const sw = (page) => page.$eval("#rtp", (e) => ({ off: e.disabled, on: e.checked }));
  const flags = (page, k) => page.evaluate((k) => window.pretendKeyboard.st.soul[0][k].join(), k);
  const flagged = (page) => page.evaluate(() => window.pretendKeyboard.st.soul[0].map((s, k) => (s[0] & 8 ? k : -1)).filter((k) => k >= 0).join());
  const learned = (page, k, f) => page.evaluate(([k, f]) => window.pretendKeyboard.rtp.set(k, f), [k, f]);
  // (the status line may still say "Saved" from the save before: empty it, and wait until nothing is left to save)
  const save = async (page, re) => {
    await page.evaluate(() => { document.querySelector("#status").textContent = ""; });
    await page.click("#savekeys"); await said(page, re);
    await page.waitForFunction(() => !document.querySelector("#savebar").classList.contains("dirty") && document.querySelector("#savekeys").disabled, null, { timeout: 15000 });
    await page.waitForTimeout(150);
  };

  // ---- Today's firmware, and an older one: nothing of it shows. (The pretend
  // keyboard as it comes is today's too, until FAKE_DEFAULT_FW in fake.mjs says 4.0)
  const { FAKE_DEFAULT_FW } = await import("../fake.mjs");
  for (const q of ["?boxes&pretend=3.3", "?boxes&pretend=2.28", ...(FAKE_DEFAULT_FW === "4.0" ? [] : ["?boxes"])]) {
    const page = await open(q);
    await pick(page, "A");
    await page.click("#moregrp details.more > summary");
    ok(!(await page.isVisible("#rtpbox")) && !(await page.isVisible("#rtp")) && !(await page.isVisible("#rtpoptrow")), `${q}: no switch and no option`);
    ok(!/Rapid Trigger \+/.test(await onNow(page)), `${q}: "On now" does not name it`);
    ok(await page.evaluate(() => !window.pretendKeyboard.rtp), `${q}: that pretend keyboard has none`);
    await page.close();
  }

  // ---- 4.0, 8 keys at once
  let page = await open("?boxes&pretend=4.0");
  ok(await page.isVisible("#rtp"), "4.0: the switch shows under Rapid Trigger");
  ok((await page.$eval("#rtprow label", (e) => e.textContent)) === "Rapid Trigger +", 'it is called "Rapid Trigger +"');
  ok((await sw(page)).off && /^Pick a key first, A or D for example\. Up to 8 keys at once\.$/.test(await line(page)), "nothing picked: greyed out, " + (await line(page)));
  ok(/Rapid Trigger \+\s*off/.test(await onNow(page)), '"On now" says it is off');

  await pick(page, "A");
  let s = await sw(page);
  ok(!s.off && !s.on && (await line(page)) === "", "A picked: the switch can be used, and is off");
  ok(await page.$eval("#rtp", (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom <= innerHeight; }), "the switch is in the window at 1280x860");
  await page.click('[popovertarget="h-rtp"]'); await page.waitForTimeout(100);
  const help = await page.$eval("#h-rtp", (e) => (e.matches(":popover-open") ? e.innerText : ""));
  ok(/before the key has risen/.test(help) && /never later than Rapid Trigger/.test(help) && /about 13 let-gos/.test(help) && /loses power/.test(help) && /not for jump or fire/.test(help) && /Pressure check/.test(help), "the ? says what it does, in a few lines");
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);

  // Saving: bit 3, and nothing else of the key or of another key
  const before = await flags(page, A);
  await page.check("#rtp");
  ok((await line(page)) === "Save to turn it on." && /1 key changed/.test(await page.textContent("#savenote")), "switched on: " + (await line(page)));
  await save(page, /Saved 1 key /);
  ok(before === "3,0,0,6,8,8" && (await flags(page, A)) === "11,0,0,6,8,8", `saved: A's flags ${before.split(",")[0]} -> ${(await flags(page, A)).split(",")[0]} (bit 3 set, Intent Trigger and Key Print kept), its numbers as they were`);
  ok((await flagged(page)) === String(A), "no other key got it");
  ok(await lineIs(page, /^Learning this key: let go of it a few times\.$/), "saved and on: " + (await line(page)));
  ok(!(await page.isVisible("#rtpforget")), "nothing learned yet: no Forget button");
  ok(/Rapid Trigger \+\s*on A \(up to 8 keys at once\)/.test(await onNow(page)), '"On now" names the key');
  ok(/Rapid Trigger \+ on/.test(await (await cap(page, "A")).getAttribute("title")), "the key's own note says so too");

  // What the key has learned, as the keyboard says it (read about once a second)
  const rows = [
    [{ seat: 2000, seats: 2, spread: 2, noise: 16, step: 3 }, /^Learning: 2 of 4\.$/],
    [{ seat: 2000, seats: 9, spread: 4, squash: 14, noise: 16, score: 5, step: 5 }, /^Off the floor part: working\. Pressure part: proving itself, 5 of 12\.$/],
    [{ seat: 2000, seats: 9, spread: 4, squash: 14, noise: 16, lead: 31, score: 24, step: 5, flags: 1 }, /^Off the floor part: working\. Pressure part: on, about 7\.8 ms sooner\.$/],
    [{ seat: 2000, seats: 9, spread: 4, squash: 14, noise: 16, lead: 31, score: 24, step: 5, flags: 1, wrongs: 3 }, /on, about 7\.8 ms sooner\. Taken back 3 times\.$/],
    [{ seat: 2000, seats: 9, spread: 30, squash: 14, noise: 16, step: 5 }, /^Off the floor part: still learning/],
    [{ seat: 2000, seats: 20, spread: 4, squash: 2, noise: 16, step: 5 }, /^This key's floor gives too little for the pressure part\. The off-the-floor part still works\.$/],
  ];
  for (const [f, re] of rows) { await learned(page, A, f); ok(await lineIs(page, re), "learned: " + (await line(page))); }
  ok(await page.isVisible("#rtpforget"), "something learned: the Forget button shows");
  await page.screenshot({ path: "/tmp/v40-rtplus.png" });

  // The option for the whole keyboard, in "More for these keys"
  await learned(page, A, rows[2][0]);
  await page.click("#moregrp details.more > summary");
  ok(await page.isVisible("#rtpfloor") && !(await page.isChecked("#rtpfloor")), '"Off the floor only" is in More for these keys, off');
  await page.check("#rtpfloor"); await said(page, /Rapid Trigger \+: off the floor only, on every key\. Saved on the keyboard\./);
  ok(await page.evaluate(() => window.pretendKeyboard.rtp.options === 1), "the keyboard has option bit 0");
  ok(await lineIs(page, /Pressure part: switched off \(Off the floor only\)\.$/), "the key's line: " + (await line(page)));
  ok((await flags(page, A)) === "11,0,0,6,8,8" && /^Saved$/.test(await page.textContent("#glsaved")), "it is saved at once, and no key setting changed");
  await page.uncheck("#rtpfloor"); await said(page, /the pressure part may let go again/);
  ok(await page.evaluate(() => window.pretendKeyboard.rtp.options === 0), "and off again");
  await page.click("#moregrp details.more > summary");

  // Forget
  await page.click("#rtpforget"); await said(page, /A starts learning again\./);
  ok(await page.evaluate((k) => { const r = window.pretendKeyboard.rtp.row(k); return r[8] === 0 && r[0] === 0 && r[1] === 0 && r[14] === k + 1; }, A), "Forget: the keyboard's row for A is empty again, still A's");
  ok(await lineIs(page, /^Learning this key: let go of it a few times\.$/) && !(await page.isVisible("#rtpforget")), "and the line starts over: " + (await line(page)));

  // Greyed out, and why
  await pick(page, "S"); await page.uncheck("#rton");
  ok((await sw(page)).off && (await line(page)) === "Turn Rapid Trigger on for this key first.", "a key without Rapid Trigger: " + (await line(page)));
  await page.click("#discard"); await page.waitForTimeout(150);
  ok(!(await sw(page)).off, "Rapid Trigger back on: the switch can be used");
  await pick(page, "Fn1");
  ok((await sw(page)).off && /^Fn1 is a layer or menu key\. Those never let go early\.$/.test(await line(page)), "a layer key: " + (await line(page)));
  await pick(page, "A"); await page.uncheck("#rton");
  s = await sw(page);
  ok(!s.off && s.on && (await line(page)) === "Rapid Trigger is off on this key, so it does nothing there.", "on, and Rapid Trigger taken away: it can still be switched off, " + (await line(page)));
  await page.click("#discard"); await page.waitForTimeout(150);

  // Ultra Click's flag stays too, both ways
  await pick(page, "D"); await page.click("label.mode:has(input[value=ultra])"); await save(page, /Saved 1 key /);
  const ultra = await flags(page, D);
  await page.check("#rtp"); await save(page, /Saved 1 key /);
  const both = await flags(page, D);
  await page.uncheck("#rtp");
  ok((await line(page)) === "Save to turn it off.", "switched off: " + (await line(page)));
  await save(page, /Saved 1 key /);
  ok((+ultra.split(",")[0] & 4) === 4 && +both.split(",")[0] === (+ultra.split(",")[0] | 8) && (await flags(page, D)) === ultra, `a key with Ultra Click: flags ${ultra.split(",")[0]} -> ${both.split(",")[0]} -> ${(await flags(page, D)).split(",")[0]}`);

  // Eight keys, and no ninth
  await page.click('[data-sel="wasd"]'); await page.waitForTimeout(150);
  s = await sw(page);
  ok(!s.off && await page.$eval("#rtprow", (e) => e.classList.contains("mixed")), "W A S D picked, A has it: Keys differ, and it can be switched");
  if (s.on) await page.uncheck("#rtp");
  await page.check("#rtp"); await save(page, /Saved 4 keys/);
  ok((await line(page)) === "Pick one of them alone to see what it has learned.", "several keys: " + (await line(page)));
  await pick(page, "Q", "E", "R", "F"); await page.check("#rtp"); await save(page, /Saved 4 keys/);
  ok((await flagged(page)).split(",").length === 8 && await page.evaluate(() => window.pretendKeyboard.rtp.keys().every((k) => k >= 0)), "8 keys have it, each has a place on the keyboard");
  await pick(page, "G");
  s = await sw(page);
  ok(s.off && !s.on && /^Up to 8 keys at once\. On now: .*and 4 more\.$/.test(await line(page)), "a ninth: " + (await line(page)));
  await pick(page, "G", "H");
  ok((await sw(page)).off && /^Up to 8 keys at once\. On now: /.test(await line(page)), "nor two more");
  await pick(page, "A");
  s = await sw(page);
  ok(!s.off && s.on, "one that has it can be switched off");
  await page.uncheck("#rtp"); await save(page, /Saved 1 key /);
  ok((await flags(page, A)) === "3,0,0,6,8,8" && await page.evaluate((k) => !window.pretendKeyboard.rtp.keys().includes(k), A), "A off: its flags are 3 again, and its place is free");
  await pick(page, "G");
  ok(!(await sw(page)).off && (await line(page)) === "", "now G can have it");
  // another profile has none of it
  await page.click('[data-prof="1"]'); await said(page, /Showing profile 2/);
  await pick(page, "A");
  ok(!(await sw(page)).on && !(await sw(page)).off && /Rapid Trigger \+\s*off/.test(await onNow(page)), "profile 2: off on every key, free to switch on");
  await page.close();

  // ---- A small chip: 2 keys at once
  page = await open("?boxes&pretend=4.0&rtslots=2");
  ok(/Up to 2 keys at once\.$/.test(await line(page)), "2 at once: " + (await line(page)));
  await page.click('[data-sel="wasd"]'); await page.waitForTimeout(150);
  ok((await sw(page)).off && (await line(page)) === "Up to 2 keys at once. Pick fewer.", "four keys picked: " + (await line(page)));
  await pick(page, "A", "D"); await page.check("#rtp"); await save(page, /Saved 2 keys/);
  ok((await flagged(page)) === `${A},${D}` && await page.evaluate(() => window.pretendKeyboard.rtp.keys().join()) === `${A},${D}`, "A and D have it");
  await pick(page, "W");
  ok((await sw(page)).off && (await line(page)) === "Up to 2 keys at once. On now: A, D.", "a third: " + (await line(page)));
  ok(/Rapid Trigger \+\s*on A D \(up to 2 keys at once\)/.test(await onNow(page)), '"On now": A D, up to 2');
  await pick(page, "D");
  await learned(page, D, { seat: 1800, seats: 5, spread: 2, squash: 20, noise: 12, lead: 40, score: 24, step: 5, flags: 1, wrongs: 1 });
  ok(await lineIs(page, /on, about 10\.0 ms sooner\. Taken back once\.$/), "D's line: " + (await line(page)));
  await pick(page, "A"); await page.uncheck("#rtp"); await save(page, /Saved 1 key /);
  await pick(page, "W");
  ok(!(await sw(page)).off, "A off: W can have it");
  await page.close();

  ok(!errors.length, "no page errors " + errors.join(" | "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
