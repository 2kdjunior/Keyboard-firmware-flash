// Stop-and-Shoot practice (shotdrill.mjs) with the pretend keyboard, on the
// Key Print > Practice page next to counter-strafe practice: hold A 500 ms, switch to
// D and click at once = "too early"; again and click about 100 ms later =
// "good"; again and hold D 400 ms then click = "over-tapped". Also: a click
// without a strafe is not counted, key repeat changes nothing, the keyboard's
// own timing of the switch shows under the shot (the pretend keyboard hears
// the typed keys), Valorant shows times only, an SOCD pair on A/D gets its
// line, the card starts Key Print and stops it again, it stops when you leave
// the page, and there are no page errors.
// usage: node shotdrill_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py, or PORT)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

async function open(context, query = "") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.dialogs = [];
  page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  page.errors = errors;
  return page;
}
// Pages sit in groups: the sidebar opens the group, the inner tab the page
const GROUP = { extras: "socd", bygame: "socd", lowest: "print", practice: "print", home: "board", check: "live", fired: "live" };
const tab = async (page, t) => {
  await page.click(`.tabs button[data-tab="${GROUP[t] || t}"]`);
  if (["socd", "print", "live", "board"].includes(GROUP[t] || t)) await page.click(`.subtabs button[data-tab="${t}"]`);
};
const fold = (page, sel) => page.$eval(sel + " details", (e) => e.textContent);
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const count = (page) => page.evaluate(() => +(document.querySelector("#shsum b")?.textContent || 0));

// Mouse over the pad first, so the shot itself is one quick mouse down
async function aim(page) {
  await page.$eval("#shpad", (e) => e.scrollIntoView({ block: "center" }));
  const b = await page.$eval("#shpad", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(b.x, b.y);
}
async function shoot(page) { await page.mouse.down(); await page.mouse.up(); }
// Full speed left, then let go of A and press D
async function strafeAndSwitch(page) {
  await page.keyboard.down("a");
  await page.waitForTimeout(500);
  await page.keyboard.up("a");
  await page.keyboard.down("d");
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await open(context);

  await tab(page, "practice");
  await page.waitForSelector("#shotbox:not(.hidden) #sdgo");
  const card = await text(page, "#shotbox");
  ok(/Stop-and-Shoot practice/.test(card) && /Practice only: it presses nothing\./.test(await fold(page, "#shotbox")), "card shown on Key Print > Practice, says it presses nothing");
  ok(/A model of flat-ground CS2 movement, good to about 10 ms\./.test(await fold(page, "#shotbox")), "says it is a model, good to about 10 ms");
  ok(!(await page.$("#shpad, #shclear, #shgun, #shchip")), "before the first start: only the title, a line and the button");
  ok(await page.evaluate(() => document.querySelector("#strafebox").nextElementSibling?.id === "shotbox"), "sits right after counter-strafe practice");
  ok(!(await page.$("#shsocd")), "no SOCD line: no pair on A/D");
  ok((await page.$eval("#kpstate", (e) => e.textContent)) === "Stopped", "Key Print not recording before");
  ok(/about 75 ms/.test(await page.$eval("#shotbox details", (e) => e.textContent)) && /about 207 ms/.test(await page.$eval("#shotbox details", (e) => e.textContent)), "explains 75 ms (tap the other key) and 207 ms (let go)");

  // Start: Key Print starts (no recording before, so no warning)
  await page.click("#sdgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  ok(page.dialogs.length === 0, "no warning: there was no recording to clear");
  ok(/on/.test(await text(page, "#shchip")), "practice on");
  await aim(page);

  // A click with no strafe is not counted
  await shoot(page);
  await page.waitForSelector("#shnote");
  ok(/Not counted: strafe first/.test(await text(page, "#shnote")) && (await count(page)) === 0, "a click without a strafe is not counted");

  // 1: switch and click at once
  await strafeAndSwitch(page);
  await shoot(page);
  await page.keyboard.up("d");
  await page.waitForFunction(() => document.querySelector("#shsum b")?.textContent === "1");
  ok((await text(page, "#shlast")) === "too early", "hold A 500 ms, switch, click at once: " + (await text(page, "#shlast")));
  ok(/About \d+% of full speed at the click, still sliding left/.test(await text(page, "#shwho")), "says about how fast, still sliding: " + (await text(page, "#shwho")));
  ok((await page.$$("#shcurve polyline")).length === 1 && (await page.$$("#shcurve circle")).length === 1, "speed curve with the shot marked");
  // the keyboard's own timing of that switch (the pretend keyboard heard the keys)
  await page.waitForSelector("#shkb", { timeout: 3000 }).catch(() => {});
  const kb = (await page.$("#shkb")) ? await text(page, "#shkb") : "";
  ok(/The keyboard timed that switch: A to D, (gap \d+ ms|both held \d+ ms|clean switch)\./.test(kb), "keyboard's own timing of the switch: " + kb);

  // 2: switch, then click about 100 ms later
  await page.waitForTimeout(300);
  await strafeAndSwitch(page);
  await page.waitForTimeout(100);
  await shoot(page);
  await page.waitForFunction(() => document.querySelector("#shsum b")?.textContent === "2");
  ok((await text(page, "#shlast")) === "good", "switch and click 100 ms later: " + (await text(page, "#shlast")));
  ok(/You waited \d+ ms after becoming accurate/.test(await text(page, "#shwho")), "says how long you waited: " + (await text(page, "#shwho")));
  // a second click on the same stop
  await shoot(page);
  await page.waitForSelector("#shnote");
  ok(/one shot counts for each stop/.test(await text(page, "#shnote")) && (await count(page)) === 2, "a second click on the same stop is not counted");
  await page.keyboard.up("d");

  // 3: switch, hold D 400 ms, click
  await page.waitForTimeout(300);
  await strafeAndSwitch(page);
  await page.waitForTimeout(400);
  await shoot(page);
  await page.keyboard.up("d");
  await page.waitForFunction(() => document.querySelector("#shsum b")?.textContent === "3");
  ok((await text(page, "#shlast")) === "over-tapped", "hold D 400 ms then click: " + (await text(page, "#shlast")));
  ok(/now moving right: you held D too long/.test(await text(page, "#shwho")), "says D was held too long");
  ok(/3 shots, 33% accurate\. Typical wait after becoming accurate: \d+ ms\./.test(await text(page, "#shsum")), "session line: " + (await text(page, "#shsum")));

  // Key repeat (a held key's repeats) makes no stop and no shot
  await page.waitForTimeout(300);
  await page.keyboard.down("a");
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(60); await page.keyboard.down("a"); } // repeat: true
  await shoot(page);
  await page.waitForSelector("#shnote");
  ok(/still moving the same way/.test(await text(page, "#shnote")) && (await count(page)) === 3, "holding A with key repeat and clicking: not counted");
  await page.keyboard.up("a");

  // Valorant: times only
  await page.selectOption("#shgun", "val");
  const vcard = await text(page, "#shotbox");
  const vmodel = await page.$eval("#shmodel", (e) => e.textContent);
  ok(/how long after your stop you clicked/.test(vcard) && /Valorant's own shooting error graph/.test(vmodel) && /Times only/.test(vmodel) && !/flat-ground CS2/.test(vcard + vmodel), "Valorant: times only, points to its own error graph");
  await aim(page);
  await strafeAndSwitch(page);
  await page.waitForTimeout(150);
  await shoot(page);
  await page.keyboard.up("d");
  await page.waitForFunction(() => document.querySelector("#shsum b")?.textContent === "1");
  const vlast = await text(page, "#shlast");
  ok(/^\d+ ms$/.test(vlast) && +vlast.split(" ")[0] >= 150 && +vlast.split(" ")[0] < 400, "Valorant: stop to click " + vlast);
  ok(!(await page.$("#shcurve")) && !/too early|good|over-tapped/.test(await text(page, "#shotbox")), "Valorant: no speed and no verdict");
  ok(/Typical time from stop to shot: \d+ ms/.test(await text(page, "#shsum")), "Valorant session line: " + (await text(page, "#shsum")));

  // Leaving the page stops it, and Key Print (which it started) stops too
  await tab(page, "socd");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Stopped");
  await tab(page, "practice");
  ok(/stopped/.test(await text(page, "#shchip")) && !(await page.$("#shpad")) && (await text(page, "#sdgo")) === "Start", "card stops when you leave the page; Key Print stopped again");
  // Keys after stopping change nothing
  await page.keyboard.down("a"); await page.waitForTimeout(300); await page.keyboard.up("a");
  ok((await count(page)) === 1, "keys after stopping are not watched");

  // An SOCD pair on A and D: one line says CS2 bans it
  await tab(page, "socd");
  for (const name of ["A", "D"]) await page.evaluate((n) => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab").textContent === n).click(), name);
  await page.click("#socdsave");
  await page.waitForFunction(() => /A \+ D/.test(document.querySelector("#socdlist").textContent));
  await tab(page, "practice");
  await page.waitForSelector("#shsocd");
  ok(/CS2 bans it/.test(await text(page, "#shsocd")) && /Take it off on Game keys, SOCD/.test(await text(page, "#shsocd")), "SOCD on A/D: " + (await text(page, "#shsocd")));

  // A recording before: starting warns that it is cleared, and stopping by hand
  await tab(page, "print");
  await page.click("#kpstart");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  await page.waitForTimeout(1200);
  await page.click("#kpstop");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Stopped");
  page.dialogs.length = 0;
  await tab(page, "practice");
  await page.click("#sdgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Recording");
  ok(page.dialogs.length === 1 && /switch timing needs Key Print/.test(page.dialogs[0]) && /clears the numbers of your last recording/.test(page.dialogs[0]), "warns before clearing the last recording: " + page.dialogs.join(" | "));
  await page.click("#sdgo");
  await page.waitForFunction(() => document.querySelector("#kpstate").textContent === "Stopped");
  ok(/Stop-and-Shoot practice stopped/.test(await text(page, "#status")), "Stop stops Key Print again");
  ok(!page.errors.length, "no page errors " + page.errors.join("; "));
  await page.close();

  // A build without the keyboard's switch timing: the card still works, without that line
  const old = await open(context, "?pretend=2.11");
  await tab(old, "practice");
  await old.waitForSelector("#shotbox:not(.hidden) #sdgo");
  await old.click("#sdgo");
  ok((await old.$eval("#kpstate", (e) => e.textContent)) === "Stopped" && old.dialogs.length === 0, "older firmware: card works, Key Print left alone");
  await aim(old);
  await strafeAndSwitch(old);
  await old.waitForTimeout(100);
  await shoot(old);
  await old.keyboard.up("d");
  await old.waitForFunction(() => document.querySelector("#shsum b")?.textContent === "1");
  ok((await text(old, "#shlast")) === "good" && !(await old.$("#shkb")), "older firmware: judged, no keyboard timing line");
  ok(!old.errors.length, "no page errors on older firmware " + old.errors.join("; "));
  await old.close();

  await browser.close();
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
