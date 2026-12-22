// Soul 2.08 features with the pretend keyboard: travel graph and "Make this
// key stricter", Check my keys, per-game setups, neighbour guard and the
// misclick key, profile file and share code, switch by game (with a stand-in
// for the Windows program), and the same pages on a 2.07 keyboard.
// usage: node features_208_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
// Pages with parts (the bar at the top of the page): open the page, then the part
const GROUP = { socd: "game", extras: "game", lowest: "print", practice: "print", light: "keymap", check: "live", fired: "live" };
const tab = async (page, t) => {
  await page.click(`.tabs button[data-tab="${GROUP[t] || t}"]`);
  if (GROUP[t]) await page.click(`.subtabs button[data-tab="${t}"]`);
};
// "Everything that is on" is a closed fold on Home: read it open or closed
const onNow = (page) => page.$eval("#onnow", (e) => e.textContent.replace(/\s+/g, " "));
// A game's setup: its small button, then its panel
const game = async (page, id) => {
  if ((await page.getAttribute(`[data-gpick="${id}"]`, "aria-pressed")) !== "true") await page.click(`[data-gpick="${id}"]`);
  await page.waitForSelector(`#gppanel[data-game="${id}"]`);
};
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });
  const page = await open(context);
  ok(/2\.13/.test(await page.textContent("#devfw")), "pretend keyboard says firmware 2.13");

  // Travel graph
  await tab(page, "live");
  for (const k of [16, 17, 18, 31]) await page.locator("#kb .k").nth(k).click();
  await page.waitForFunction(() => document.querySelectorAll("#travelbox canvas").length === 4);
  ok(true, "travel graph: one plot per picked key (Q W E A)");
  // the live view starts by itself on this page
  await page.waitForFunction(() => document.querySelector("#livebtn").textContent === "Pause live view");
  await page.waitForFunction(() => /[1-9] (near miss|brush)/.test(document.querySelector("#travelbox").innerText), null, { timeout: 30000 });
  ok(true, "travel graph marks brushes or near misses: " + (await page.$$eval("[data-tgc]", (es) => es.map((e) => e.textContent).join(" / "))));
  const px = await page.$eval("#travelbox canvas", (c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) n++; return n; });
  ok(px > 1000, "travel graph draws lines");
  await page.click('#tgzoom [data-tgz="top"]');
  ok((await page.getAttribute('[data-tgz="top"]', "aria-pressed")) === "true", "Top 1 mm zoom");
  await page.click('[data-tgstrict="17"]');
  await statusIs(page, /W is a little stricter now/);
  ok(true, "Make this key stricter on W (0xB1 with the key)");
  await page.click("#livebtn");
  await page.click('[data-sel="none"]');

  // Check my keys, offered after Recalibrate
  await tab(page, "check");
  await page.click("#recal");
  await page.waitForFunction(() => { const e = document.querySelector("#calibbox"); return e.classList.contains("offered") && /Recalibrated/.test(e.innerText); });
  ok(true, "Recalibrate offers Check my keys");
  await page.click("#calgo");
  ok(/Take your hands off/.test(await text(page, "#calibbox")), "step 1: hands off");
  await page.waitForSelector("#caldone", { timeout: 15000 });
  ok(/Press every key all the way down/.test(await text(page, "#calibbox")), "step 2: press every key");
  await page.waitForFunction(() => /6[0-9] of 68 keys/.test(document.querySelector("#calcount")?.textContent || ""), null, { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.click("#caldone");
  await page.waitForSelector("#caluse");
  const res = await text(page, "#calibbox");
  ok(/10\s*noisy/.test(res) && /1\s*not pressed all the way/.test(res) && /1\s*read differently/.test(res), "result: 10 noisy (bottom row), 1 not pressed all the way, 1 reads differently");
  ok(/Not pressed all the way: N/.test(res) && /Reads differently from the others: I/.test(res) && /moving lighting effect/.test(res), "result in plain words");
  ok((await page.$$("#calmini .mk")).length === 68, "result picture: 68 keys");
  const row = async (name) => page.$$eval("#calibbox tbody tr", (rs, n) => rs.map((r) => [...r.cells].map((c) => c.textContent)).find((c) => c[0] === n), name);
  ok((await row("Space"))[5] === "1.82 mm", "nothing changed before Use these points");
  await page.click("#caluse");
  await statusIs(page, /Safe lowest points set on 68 keys in profile 1; noisy keys start stricter/);
  const sp = await row("Space");
  ok(sp[4] === sp[5] && sp[4] === "0.44 mm", `Space now fires at its safe point (${sp[4]})`);
  await page.click("#calundo");
  await statusIs(page, /Undone/);
  ok((await row("Space"))[5] === "1.82 mm", "Undo puts it back");

  // Per-game setups
  await tab(page, "home");
  ok(!(await page.$("#gppanel")) && !(await page.$("[data-gp]")), "one row of games, nothing picked at first");
  let all = (await page.evaluate(() => document.body.innerText)).toLowerCase();
  const names = { cs2: "Counter-Strike 2", valorant: "Valorant", fortnite: "Fortnite", apex: "Apex Legends", ow2: "Overwatch 2", typing: "Typing" };
  const seen = [], dated = [];
  for (const id of Object.keys(names)) {
    await game(page, id);
    const gp = await text(page, "#gamepresets");
    if ((await page.$$("#gppanel")).length === 1 && gp.includes(names[id]) && await page.isVisible(`[data-gp="${id}"]`)) seen.push(id);
    if (/Rules change; check your event's rulebook\. Last checked 16 Dec 2026\./.test(gp)) dated.push(id);
    all += gp.toLowerCase();
  }
  ok(seen.length === 6, "six setups, one panel at a time: CS2, Valorant, Fortnite, Apex, Overwatch 2, Typing (" + seen.join() + ")");
  ok(dated.join() === "cs2,valorant,fortnite,apex,ow2", "dated rules note with every game");
  await page.click('[data-gpick="typing"]');
  ok(!(await page.$("#gppanel")), "picking it again closes the panel");
  await game(page, "valorant");
  ok(!/\blegal\b|undetectable/.test(all), "never says legal or undetectable");
  await page.check("#gpkeepsocd");
  await page.click('[data-gp="valorant"]');
  await statusIs(page, /Valorant setup on profile 1: .*Lowest point mode on.*neighbour guard on.*Tournament mode on \(SOCD kept\)/);
  let onnow = await onNow(page);
  ok(/Lowest point mode\s*on/.test(onnow) && /Tournament mode\s*on/.test(onnow), "Valorant: Lowest point mode and Tournament mode on");
  await tab(page, "game");
  ok(await page.isChecked("#tmon") && await page.isChecked("#tmkeepsocd"), "Game keys: Tournament on, SOCD kept");
  await tab(page, "home");
  await page.click("#gpundo");
  await statusIs(page, /Valorant setup undone/);
  onnow = await onNow(page);
  ok(/Lowest point mode\s*off/.test(onnow) && /Tournament mode\s*off/.test(onnow), "Undo: both back off");
  await game(page, "cs2");
  ok(/Valve kicks players for snap-tap-style input/.test(await text(page, "#gppanel")) && !(await page.$("#gpkeepsocd")), "CS2: the ban is said, no keep-SOCD tick");
  await page.click('[data-gp="cs2"]');
  await statusIs(page, /Counter-Strike 2 setup on profile 1: Rapid Trigger 0\.15 mm/);
  ok(!/SOCD kept/.test(await text(page, "#status")), "CS2: SOCD not kept");
  await game(page, "typing");
  await page.click('[data-gp="typing"]');
  await statusIs(page, /Typing setup on profile 1: Rapid Trigger off, slow presses fire at 1\.50 mm, Lowest point mode off, Tournament mode off/);
  onnow = await onNow(page);
  ok(/Rapid Trigger\s*0 of 68/.test(onnow) && /Tournament mode\s*off/.test(onnow), "Typing: Rapid Trigger and Tournament mode off");
  await page.click("#gpundo");
  await statusIs(page, /Typing setup undone/);
  ok(/Tournament mode\s*on/.test(await onNow(page)), "Undo Typing: back to the CS2 setup");

  // Tournament mode: keep SOCD on its own
  await tab(page, "game");
  await page.uncheck("#tmon");
  await statusIs(page, /Tournament mode is off/);
  await page.check("#tmon");
  await statusIs(page, /Tournament mode is on/);
  await page.uncheck("#tmkeepsocd").catch(() => {});
  await page.check("#tmkeepsocd");
  await statusIs(page, /SOCD stays on while Tournament mode is on/);
  await page.uncheck("#tmon");
  await statusIs(page, /Tournament mode is off/);
  await page.check("#tmon");
  ok(await page.isChecked("#tmkeepsocd"), "turning Tournament mode off and on keeps the SOCD choice");
  await page.uncheck("#tmkeepsocd"); await page.uncheck("#tmon");
  ok(/Windows program only/.test(await text(page, "#watchbox")), "switch by game in a browser: Windows program only");

  // Neighbour guard and the misclick key
  await tab(page, "lowest");
  await page.waitForSelector("#guardbox details[data-fold]");
  // open every "How it works" (they stay open when the card is drawn again)
  await page.$$eval("#guardbox details[data-fold]", (ds) => ds.forEach((d) => { d.open = true; }));
  ok(await page.isChecked("#nguard"), "neighbour guard on out of the box");
  await page.uncheck("#nguard");
  await statusIs(page, /Neighbour guard is off in profile 1/);
  await page.check("#nguard");
  await statusIs(page, /Neighbour guard is on in profile 1/);
  // 2.11: Echo Guard, on out of the box, per profile, with what it caught
  ok(await page.isChecked("#eguard"), "Echo Guard on out of the box");
  ok(/12<\/b> finger dips stopped, 3 of them pressed on through/.test(await page.$eval("#echostats", (e) => e.innerHTML)), "Echo Guard shows what it caught");
  ok(/1\.0 mm deep/.test(await text(page, "#echobox")), "Echo Guard names its depth in mm");
  await page.uncheck("#eguard");
  await statusIs(page, /Echo Guard is off in profile 1/);
  await page.waitForFunction(() => document.querySelector("#eguard") && !document.querySelector("#eguard").checked);
  await page.check("#eguard");
  await statusIs(page, /Echo Guard is on in profile 1/);
  await page.click("#eforget");
  await statusIs(page, /back to its starting depth/);
  await page.waitForFunction(() => !document.querySelector("#eforget"));
  ok(true, "Echo Guard: off, on and Undo what the misclick keys taught it");
  // 2.11: the Proof Recorder and the depth floor it earns
  ok(/You marked 34 misclicks; a 0\.41 mm floor would have stopped 15 of them \(44%\)\. Of your other 1806 presses it would have blocked 3 \(0\.17%\)/.test(await text(page, "#proofstats")), "Proof Recorder: what the floor would have done " + (await text(page, "#proofstats")));
  ok(/Proven on your hands/.test(await text(page, "#proofbox")), "Proof Recorder: proven (44% caught, 0.17% blocked)");
  await page.click("#flooron");
  await statusIs(page, /The depth floor is on in profile 1/);
  await page.waitForSelector("#flooroff");
  ok(/0\.41 mm floor is on in profile 1/.test(await text(page, "#proofbox")), "depth floor on in profile 1");
  await page.click("#flooroff");
  await statusIs(page, /The depth floor is off in profile 1/);
  await page.click("#proofreset");
  await statusIs(page, /starts counting again/);
  await page.waitForFunction(() => /No misclicks marked yet/.test(document.querySelector("#proofstats")?.innerText || ""));
  ok(/After 30 marks/.test(await text(page, "#proofbox")) && !(await page.$("#flooron")), "after Start counting again: collecting, no floor button");
  // 2.10: the default Fn layer has the misclick key on Fn + Backspace
  await page.waitForFunction(() => /It is on Fn \+ Bksp/.test(document.querySelector("#mcwhere")?.innerText || ""));
  ok(!(await page.$("#mcput")), "misclick key on Fn + Backspace out of the box (2.10 Fn layer)");
  await tab(page, "keymap");
  ok(await page.$('[data-kcv="249"]') !== null && await page.$('[data-kcv="248"]') !== null, "keymap picker offers MISCLICK and TOURNAMENT");
  await page.click("#guardbox #mckeymap").catch(() => {});

  // Profile file and share code
  await tab(page, "board");
  await page.click("#shcodefold summary");   // the share code is in a fold (2.25)
  await page.click("#shmake");
  await page.waitForFunction(() => document.querySelector("#shcode").value.length > 0);
  const code = await page.$eval("#shcode", (e) => e.value);
  ok(/^SOUL1-[\w-]+$/.test(code) && code.length < 400, `share code (${code.length} characters)`);
  const dl = page.waitForEvent("download");
  await page.click("#shsave");
  const file = path.join(os.tmpdir(), "a208-profile.json");
  await (await dl).saveAs(file);
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  ok(json.soulhe === 2 && json.kind === "profile" && json.act.length === 68 && json.keymap.length === 4 && json.guard === true && json.keymap[1][13] === 249, "file: whole profile, keymap with the misclick key, neighbour guard");
  await page.selectOption("#profile", { value: "1" });
  await page.waitForFunction(() => /profile\s*2/.test(document.querySelector("#shsave").innerText));
  await page.fill("#shpaste", code);
  await page.click("#shcheck");
  await page.waitForSelector("#shgo");
  const prev = await text(page, "#shpreview");
  // 2.10: every profile has the misclick key on Fn + Backspace out of the
  // box, so the keymap no longer differs here
  ok(/Load the share code onto profile 2\?/.test(prev) && !/Keymap:/.test(prev), "preview says what will change and asks first " + JSON.stringify(prev));
  await page.click("#shgo");
  await statusIs(page, /Loaded onto profile 2/);
  await page.fill("#shpaste", code);
  await page.click("#shcheck");
  await page.waitForFunction(() => /already matches/.test(document.querySelector("#shpreview").innerText));
  ok(true, "loaded: profile 2 now matches the code");
  await page.click("#shcancel");
  await page.click("#shundo");
  await statusIs(page, /Undone\. Profile 2 is back/);
  await page.fill("#shpaste", code);
  await page.click("#shcheck");
  await page.waitForSelector("#shgo");
  ok(true, "Undo: profile 2 differs from the code again");
  await page.click("#shcancel");
  json.act[17].point = 30;
  fs.writeFileSync(file, JSON.stringify(json));
  await page.setInputFiles("#shfile", file);
  await page.waitForSelector("#shgo");
  ok(/Actuation on 1 key \(W\)|Actuation on \d+ keys/.test(await text(page, "#shpreview")), "a file shows its changes too");
  await page.click("#shcancel");
  await page.fill("#shpaste", "SOUL1-nonsense!!");
  await page.click("#shcheck");
  await page.waitForFunction(() => /damaged|cut short|not a Soul/.test(document.querySelector("#shpreview").innerText));
  ok(true, "a broken code is refused in plain words");
  ok(!page.errors.length, "no page errors " + page.errors.join(" | "));

  // Switch by game, with a stand-in for the Windows program
  const desk = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await desk.addInitScript(() => {
    window.__watch = [];
    window.soulDesktop = {
      watchGames: async (on) => { window.__watch.push(on); return { ok: true, current: null }; },
      onForeground: (cb) => { window.__fg = cb; },
    };
  });
  const w = await open(desk);
  await tab(w, "game");
  await w.click("#wgpriv > summary");
  ok(!(await w.isChecked("#wgon")) && /Off until you turn it on/.test(await text(w, "#watchbox")) && /reads only the name of the program in front/.test(await text(w, "#watchbox")), "off by default, says it reads only the program name");
  await w.click("#wglist > summary");
  await w.selectOption('[data-wgp="0"]', { value: "1" });
  await w.check("#wgon");
  await w.waitForFunction(() => window.__watch.at(-1) === true);
  await w.evaluate(() => window.__fg("cs2.exe"));
  await statusIs(w, /Counter-Strike 2 is in front: profile 2, Tournament mode on/);
  ok((await w.$eval("#profile", (e) => e.value)) === "1" && /Tournament mode\s*on/.test(await onNow(w)), "CS2 in front: profile 2 shown, Tournament mode on (0xB0, 0xD5)");
  await w.evaluate(() => window.__fg("explorer.exe"));
  await w.waitForFunction(() => /explorer\.exe.*not on the list/.test(document.querySelector("#wgnow").innerText));
  ok(true, "a program not on the list leaves the keyboard alone");
  await w.selectOption("#wgother", { value: "0" });
  await statusIs(w, /explorer\.exe is in front: profile 1/);
  ok((await w.$eval("#profile", (e) => e.value)) === "0", "'anything else' rule: back to profile 1");
  await w.selectOption("#wgadd", { value: "" });
  await w.fill("#wgexe", "MyGame");
  await w.click("#wgaddbtn");
  ok(/mygame\.exe/.test(await text(w, "#watchbox")), "another program added by name");
  const saved = await w.evaluate(() => JSON.parse(localStorage.getItem("soulhe-kb-pretend-watch")));
  ok(saved.on && saved.rules[0].profile === 1 && saved.rules.some((r) => r.exe === "mygame.exe"), "choices kept on this PC");
  await w.uncheck("#wgon");
  await w.waitForFunction(() => window.__watch.at(-1) === false);
  ok(true, "turning it off stops the watcher");
  ok(!w.errors.length, "no page errors (switch by game) " + w.errors.join(" | "));

  // A 2.10 keyboard: no Echo Guard panel, the rest as before
  const t10 = await open(desk, "?pretend=2.10");
  ok(/2\.10/.test(await t10.textContent("#devfw")), "pretend 2.10 keyboard");
  await tab(t10, "lowest");
  await t10.waitForSelector("#nguard");
  ok(!(await t10.$("#eguard")) && !(await t10.$("#proofbox")), "2.10: no Echo Guard switch, no Proof Recorder");
  ok(!t10.errors.length, "no page errors (2.10) " + t10.errors.join(" | "));
  await t10.close();

  // A 2.07 keyboard: the 2.08 parts say what they need
  const o = await open(desk, "?pretend=2.07");
  ok(/2\.07/.test(await o.textContent("#devfw")), "pretend 2.07 keyboard");
  await tab(o, "check");
  ok(/Check my keys needs Soul firmware 2\.08/.test(await text(o, "#calibbox")) && !(await o.$("#calgo")), "Check my keys: needs firmware 2.08");
  await o.click("#recal");
  await statusIs(o, /Recalibrated/);
  ok(!(await o.$eval("#calibbox", (e) => e.classList.contains("offered"))), "no offer after Recalibrate on 2.07");
  await tab(o, "lowest");
  ok(/needs Soul firmware 2\.08/.test(await text(o, "#guardbox")) && !(await o.$("#nguard")), "neighbour guard: needs firmware 2.08");
  await tab(o, "live");
  ok(!(await o.$("[data-tgstrict]")) && /Make this key stricter needs Soul firmware 2\.08/.test(await text(o, "#travelbox")) && (await o.$$("#travelbox canvas")).length === 4, "travel graph works, Make this key stricter needs 2.08");
  await tab(o, "game");
  ok(/Switch by game needs Soul firmware 2\.08/.test(await text(o, "#watchbox")) && await o.isDisabled("#wgon"), "switch by game: needs firmware 2.08");
  ok(await o.isDisabled("#tmkeepsocd"), "keep SOCD: needs 2.08");
  await tab(o, "home");
  await game(o, "valorant");
  ok(await o.isDisabled("#gpkeepsocd") && /needs firmware 2\.08/.test(await text(o, "#gamepresets")), "Valorant's keep-SOCD needs 2.08");
  await game(o, "cs2");
  await o.click('[data-gp="cs2"]');
  await statusIs(o, /Counter-Strike 2 setup on profile 1: .*Tournament mode on/);
  ok(/Tournament mode\s*on/.test(await onNow(o)), "CS2 setup on 2.07: Tournament mode on");
  await tab(o, "board");
  await o.click("#shcodefold summary");
  await o.click("#shmake");
  await o.waitForFunction(() => document.querySelector("#shcode").value.length > 0);
  ok(/^SOUL1-/.test(await o.$eval("#shcode", (e) => e.value)) && !/neighbour guard/.test(await o.textContent("#sharebox")), "share code works on 2.07 (no neighbour guard)");
  ok(!o.errors.length, "no page errors (2.07) " + o.errors.join(" | "));

  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
