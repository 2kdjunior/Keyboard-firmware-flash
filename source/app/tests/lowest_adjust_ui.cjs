// Soul 2.18, "Let every key adjust itself", with the pretend keyboard: the
// switch per profile on Key Print, Lowest point mode (on, off, another
// profile, older firmware), what each key learned with the new columns
// (lets go after, usual depth, why not lower), the note on Actuation and the
// keys' tooltips, and a share code that carries the switch (preview, load, Undo).
// usage: node lowest_adjust_ui.cjs   (app served on 127.0.0.1:8768 by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
const W = 17, A = 31, S = 32, D = 33, Q = 16, E = 18, SPACE = 61, FN = 63;   // the pretend keyboard's made-up keys (fake.mjs)

async function open(browser, query = "") {
  const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } });
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.text())) page.errors.push(m.text()); });
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + query);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  return page;
}
const tab = async (page, t, sub) => {
  await page.click(`.tabs button[data-tab="${t}"]`);
  if (sub) await page.click(`.subtabs [data-tab="${sub}"]`);
};
const text = async (page, sel) => (await page.$eval(sel, (e) => e.innerText)).replace(/\s+/g, " ").trim();
const said = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });
const onnow = async (page) => (await page.$eval("#onnow", (e) => e.textContent)).replace(/\s+/g, " ");
// The table, read again from the keyboard: its headers, and a row by key number as { header: cell }
const table = async (page) => {
  await page.click("#lpshow");
  await page.waitForSelector("#lptable table");
  await page.waitForTimeout(150);
  return page.$eval("#lptable", (box) => {
    const cell = (c) => c.innerText.replace(/\s*\n\s*/g, " | ").trim();
    const heads = [...box.querySelectorAll("thead th")].map(cell);
    const rows = {};
    for (const tr of box.querySelectorAll("tbody tr")) rows[tr.dataset.lpkey] = Object.fromEntries([...tr.children].map((c, i) => [heads[i] || "reset", cell(c)]));
    return { heads: heads.filter(Boolean), rows, count: box.querySelectorAll("tbody tr").length, resets: box.querySelectorAll("[data-lpreset]").length, notes: [...box.querySelectorAll("p.note")].map((p) => p.innerText).join(" ") };
  });
};
// A key's tooltip on the picture, and W set to fire at 0.20 mm (13 units), saved
const tip = (page, k) => page.evaluate((n) => document.querySelectorAll("#kb .k")[n].title, k);
const ADJ_TIP = "Adjusts itself: it plays with what it learned (Key Print, Lowest point mode)";
const lowW = async (page) => {
  await tab(page, "keys");
  await page.evaluate((k) => document.querySelectorAll("#kb .k")[k].click(), W);
  await page.$eval("#ap", (e) => { e.dataset.exact = "1"; e.value = 13; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.click("#savekeys"); await said(page, /^Saved 1 key /);
  await page.click('[data-sel="none"]');
  await tab(page, "print", "lowest");
};
const OLD_HEADS = ["Key", "Presses", "Misclicks caught", "How strict", "Fires on purpose at", "Slow press fires at", "Top dead zone"];
const NEW_HEADS = ["Key", "Presses", "Misclicks caught", "How strict", "Fires on purpose at", "Slow press fires at", "Lets go after", "Usual depth", "Top dead zone", "Why not lower"];
const DASH = "\u2013";

(async () => {
  const browser = await chromium.launch();

  // ---- the newest firmware
  let page = await open(browser);
  await tab(page, "print", "lowest");
  await page.waitForFunction(() => !document.querySelector("#adjon").disabled);
  ok((await text(page, "#adjbox h4 > span")) === "Let every key adjust itself" && !(await page.isChecked("#adjon")) && !(await page.isVisible("#adjchip")), "the card: Let every key adjust itself, a switch, off");
  const card = await page.$eval("#adjbox", (b) => ({ kids: [...b.children].map((c) => c.tagName + (c.className ? "." + c.className.split(" ")[0] : "")).join(" "), open: b.querySelector("details").open, switches: b.querySelectorAll("input, button, select").length,
    line: b.querySelector(":scope > p.note").innerText, label: b.querySelector("#adjon").closest("label").innerText.trim(), all: b.textContent }));
  ok(card.kids === "H4 P.note DETAILS.tuck" && !card.open && card.switches === 1, "a title, one line, one switch; the rest is folded away", JSON.stringify(card.kids));
  ok(card.line === "Each key learns how you press it and tunes its own numbers while you play. It switches nothing on or off." && card.label === "Let every key adjust itself", "the line says what it does, and that nothing gets switched on", card.line);
  ok(!/[\u2014]/.test(card.all) && !(await page.$("#adjold")), "no long dashes, and no word about a newer firmware");
  await page.click("#adjbox details > summary");
  ok(/Fn and other layer keys never learn/.test(await text(page, "#adjbox details")) && /0\.60 mm/.test(await text(page, "#adjbox details")), "How it works opens to the rest");
  await page.click("#adjbox details > summary");
  await page.click("#lpbox details.tuck > summary");
  ok(await page.isVisible("#lphow") && !(await page.isVisible("#lphowold")) && /Every 32 clean presses a key goes one step lower/.test(await text(page, "#lphow")), "How it learns tells of the steps lower");
  await page.click("#lpbox details.tuck > summary");
  ok(!/Every key adjusts itself\s*on/.test(await onnow(page)) && /Every key adjusts itself\s*off/.test(await onnow(page)), "Everything that is on: off");
  ok(!(await tip(page, W)).includes("Adjusts itself") && /Ultra Click|Intent Trigger/.test(await tip(page, W)), "W's tooltip: its own numbers, no word about adjusting");

  // on
  await page.check("#adjon");
  await said(page, /Every key adjusts itself in profile 1 now\. Nothing was switched on or off\./);
  ok(await page.isChecked("#adjon") && (await text(page, "#adjchip")) === "on in profile 1" && await page.isVisible("#adjchip"), "switched on: the chip says on in profile 1");
  ok(!(await page.isChecked("#lpon")) && /Lowest point mode\s*off/.test(await onnow(page)) && /Every key adjusts itself\s*on/.test(await onnow(page)), "Lowest point mode stays off; Everything that is on says it");
  ok(await page.isVisible("#lpfacts"), "the counts show while keys learn");
  const tw = (await tip(page, W)).split("\n");
  ok(tw[0] === "W" && tw[1] === ADJ_TIP && tw.length > 3 && /Ultra Click|Intent Trigger/.test(tw[2]), "W's tooltip says it adjusts itself, before its own numbers", tw.slice(0, 3).join(" / "));
  ok(!(await tip(page, FN)).includes("Adjusts itself"), "the Fn key's does not: it never learns");
  await page.waitForFunction(() => /learning in profile 1/.test(document.querySelector("#livebox")?.innerText || ""), null, { timeout: 15000 });
  ok(true, "the keyboard-only card says learning in profile 1");

  // what each key learned
  let t = await table(page);
  ok(JSON.stringify(t.heads) === JSON.stringify(NEW_HEADS), "the table: the columns it had, and Lets go after, Usual depth, Why not lower", t.heads.join(", "));
  ok(t.count === 68 && t.resets === 68, "every key has its row and its Reset");
  const w = t.rows[W];
  ok(w.Key === "W" && w["Slow press fires at"] === "0.40 mm" && w["Lets go after"] === "0.11 mm, 0.06 finer" && w["Usual depth"] === "2.82 mm", "W: its slow press point, its let-go with what it learned, its usual depth", JSON.stringify(w));
  ok(w["Why not lower"] === "Nothing in the way: a step lower every 32 clean presses", "W: nothing in the way", w["Why not lower"]);
  ok(t.rows[A]["Why not lower"] === "Slow press: on trial after a step lower", "A: on trial after a step lower", t.rows[A]["Why not lower"]);
  ok(t.rows[D]["Why not lower"] === "How strict: being careful, next step after 512 clean presses", "D: being careful", t.rows[D]["Why not lower"]);
  ok(t.rows[Q]["Why not lower"] === "Slow press: held by a resting finger that sank 0.45 mm" && t.rows[Q]["Slow press fires at"] === "0.60 mm", "Q: held by a resting finger that sank 0.45 mm", JSON.stringify(t.rows[Q]));
  ok(/^How strict: held by a brush at 94 mm\/s \| Slow press: /.test(t.rows[E]["Why not lower"]), "E: held by a brush at 94 mm/s, a line for each value", t.rows[E]["Why not lower"]);
  ok(t.rows[SPACE]["Why not lower"] === "Let go: held by the finger's bounce (0.14 mm)" && t.rows[SPACE]["Lets go after"] === "0.19 mm, 0.02 wider", "Space: held by the finger's bounce", JSON.stringify(t.rows[SPACE]));
  ok(t.rows[S]["Why not lower"] === "At its lowest" && t.rows[S]["Slow press fires at"] === "0.20 mm" && /^0\.05 mm, /.test(t.rows[S]["Lets go after"]), "S: at its lowest", JSON.stringify(t.rows[S]));
  const fn = t.rows[FN];
  ok(["Slow press fires at", "Lets go after", "Usual depth", "Why not lower"].every((h) => fn[h] === DASH), "the Fn key never learns: dashes", JSON.stringify(fn));
  ok(/^(loose|normal|strict|very strict) \(\d+ mm\/s\)$/.test(w["How strict"]) && /^0\.\d\d mm$/.test(w["Fires on purpose at"]) && /^0\.\d\d mm$/.test(w["Top dead zone"]), "the columns it had read as before", JSON.stringify(w));
  ok(/in this profile/.test(t.notes) && /A dash: the key does not learn there/.test(t.notes) && !/never fires later than the key's own actuation point/.test(t.notes) && !/has one point/.test(t.notes), "the notes under it fit a key that tends lower");
  ok(!/undefined|NaN|\[object|null/.test(JSON.stringify(t)) && !/\u2014/.test(JSON.stringify(t)), "nothing undefined, no long dashes in the table");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page does not scroll sideways with the table open");

  // the note on Actuation
  await tab(page, "keys");
  ok(await page.isVisible("#lpkeynote") && /^Every key adjusts itself in profile 1, so keys fire and let go where they learned to/.test(await text(page, "#lpkeynote")) && /Key Print, Lowest point mode/.test(await text(page, "#lpkeynote")), "Actuation says every key adjusts itself in profile 1", await text(page, "#lpkeynote"));

  // a key without early presses learns its one point: W as a Normal key at 2 mm
  await page.evaluate((k) => document.querySelectorAll("#kb .k")[k].click(), W);
  await page.click('#modes .mode:has(input[value="normal"])');
  await page.$eval("#ap", (e) => { e.dataset.exact = "1"; e.value = 128; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.click("#savekeys"); await said(page, /^Saved 1 key /);
  ok(await page.isVisible("#lpkeynote"), "the note stays while a key is picked");
  await page.click('[data-sel="none"]');
  await tab(page, "print", "lowest");
  t = await table(page);
  ok(t.rows[W]["How strict"] === DASH && t.rows[W]["Fires on purpose at"] === DASH, "W without early presses: no How strict, no Fires on purpose at", JSON.stringify(t.rows[W]));
  ok(/^0\.\d\d mm$/.test(t.rows[W]["Slow press fires at"]) && parseFloat(t.rows[W]["Slow press fires at"]) <= 0.6 && /^0\.\d\d mm/.test(t.rows[W]["Lets go after"]), "it fires at what it learned (0.60 mm or lower, not at its 2 mm) and has its let-go", JSON.stringify(t.rows[W]));
  ok(!/How strict/.test(t.rows[W]["Why not lower"]) && t.rows[W]["Why not lower"] !== DASH, "and its why not lower is about its point and its let-go only", t.rows[W]["Why not lower"]);
  ok(t.rows[D]["How strict"] !== DASH && t.rows[D]["Fires on purpose at"] !== DASH, "the keys with early presses as before");
  ok((await tip(page, W)).split("\n").slice(1, 3).join("/") === `${ADJ_TIP}/No Intent Trigger`, "W's tooltip: it adjusts itself, without early presses too", (await tip(page, W)).split("\n").slice(0, 4).join(" / "));
  ok(/A key without Intent Trigger or Ultra Click has one point: it is the one under Slow press\./.test(t.notes), "and the note under the table says where its one point is");

  // another profile
  await page.click('[data-prof="1"]'); await said(page, /Showing profile 2/);
  ok(!(await page.isChecked("#adjon")) && !(await page.isVisible("#adjchip")) && !(await page.isDisabled("#adjon")), "profile 2: off there");
  t = await table(page);
  ok(/in profile 1, the one it is on now/.test(t.notes) && t.rows[D]["Slow press fires at"] !== DASH, "the table says it shows profile 1, the one the keyboard is on", t.notes.slice(-330));
  await tab(page, "keys");
  ok(!(await page.isVisible("#lpkeynote")) && !(await tip(page, D)).includes("Adjusts itself"), "Actuation, profile 2: no note, and no word in the tooltips");
  await tab(page, "print", "lowest");
  await page.check("#adjon");
  await said(page, /Every key adjusts itself in profile 2 now/);
  ok((await text(page, "#adjchip")) === "on in profile 2", "switched on in profile 2 as well");
  await page.click('[data-prof="0"]'); await said(page, /Showing profile 1/);
  ok(await page.isChecked("#adjon") && (await text(page, "#adjchip")) === "on in profile 1", "profile 1 kept its own");

  // with Lowest point mode on as well, that is what Actuation tells of
  await page.check("#lpon"); await said(page, /Lowest point mode is on in profile 1/);
  ok(await page.isChecked("#adjon") && /Lowest point mode\s*on/.test(await onnow(page)) && /Every key adjusts itself\s*on/.test(await onnow(page)), "Lowest point mode on: the switch stays on");
  await tab(page, "keys");
  ok(/^Lowest point mode is on/.test(await text(page, "#lpkeynote")), "Actuation: Lowest point mode is on");
  ok(/^D\nLowest point mode: a press on purpose fires at 0\.10 mm\nLearned: a slow press fires at 0\.60 mm, /.test(await tip(page, D)) && !(await tip(page, D)).includes("Adjusts itself"), "the tooltips are Lowest point mode's then", (await tip(page, D)).split("\n").slice(0, 3).join(" / "));
  await tab(page, "print", "lowest");
  await page.uncheck("#lpon"); await said(page, /Lowest point mode is off in profile 1/);
  ok(await page.isChecked("#adjon"), "Lowest point mode off again: the switch stays on");

  // off
  await page.uncheck("#adjon");
  await said(page, /The keys in profile 1 no longer adjust themselves\. They keep what they learned for the next time\./);
  ok(!(await page.isChecked("#adjon")) && !(await page.isVisible("#adjchip")) && /Every key adjusts itself\s*off/.test(await onnow(page)) && !(await page.isVisible("#lpfacts")), "switched off: no chip, Everything that is on says off");
  t = await table(page);
  ok(Object.values(t.rows).every((r) => r["Slow press fires at"] === DASH && r["Lets go after"] === DASH && r["Why not lower"] === DASH), "no key learns in this profile now: dashes");
  ok(t.rows[D]["Usual depth"] === "2.76 mm" && /mm\/s/.test(t.rows[D]["How strict"]), "what they learned is kept, and still shown", JSON.stringify(t.rows[D]));
  await tab(page, "keys");
  ok(!(await page.isVisible("#lpkeynote")) && !(await tip(page, D)).includes("Adjusts itself"), "Actuation: the note is gone, and the word in the tooltips");
  await page.click('[data-prof="1"]'); await said(page, /Showing profile 2/);
  await tab(page, "print", "lowest");
  ok(await page.isChecked("#adjon"), "profile 2 is still on");
  ok(!page.errors.length, "no page errors " + page.errors.join(" | "));
  await page.close();

  // ---- a share code carries the switch: made on profile 1 (on), loaded onto profile 2 (off), and Undo
  page = await open(browser);
  await tab(page, "print", "lowest");
  await page.waitForFunction(() => !document.querySelector("#adjon").disabled);
  await page.check("#adjon"); await said(page, /Every key adjusts itself in profile 1 now/);
  await tab(page, "board");
  await page.waitForSelector("#shmake", { state: "attached" });
  ok(/Lowest point mode, whether every key adjusts itself, /.test(await page.textContent("#shwhat")), "What is in a backup names it");
  await page.click("#shcodefold summary");
  await page.click("#shmake");
  await page.waitForFunction(() => document.querySelector("#shcode").value.length > 20);
  const code = await page.$eval("#shcode", (e) => e.value);
  await page.click('[data-prof="1"]'); await said(page, /Showing profile 2/);
  await page.fill("#shpaste", code);
  await page.click("#shcheck");
  await page.waitForSelector("#shgo");
  ok((await text(page, "#shpreview")).includes("Every key adjusts itself off → on"), "the code onto profile 2: the preview says Every key adjusts itself off → on", await text(page, "#shpreview"));
  await page.click("#shgo"); await said(page, /Loaded onto profile 2\. Press Undo/);
  await tab(page, "print", "lowest");
  ok(await page.isChecked("#adjon") && (await text(page, "#adjchip")) === "on in profile 2" && /Every key adjusts itself\s*on/.test(await onnow(page)), "loaded: it is on in profile 2");
  await tab(page, "board");
  await page.click("#shundo"); await said(page, /Undone\. Profile 2 is back/);
  await tab(page, "print", "lowest");
  ok(!(await page.isChecked("#adjon")) && !(await page.isVisible("#adjchip")), "Undo: off again in profile 2");
  await page.click('[data-prof="0"]'); await said(page, /Showing profile 1/);
  ok(await page.isChecked("#adjon"), "and still on in profile 1");
  // a quick setup, and its Undo, leave the switch as it is
  await tab(page, "keys");
  await page.click("#presettype"); await said(page, /Typing setup in profile 1: every key presses at 1\.50 mm/);
  ok(/Every key adjusts itself\s*on/.test(await onnow(page)) && await page.isVisible("#lpkeynote"), "the Typing quick setup leaves it on");
  await page.click("#presetundo"); await said(page, /Typing undone/);
  await tab(page, "print", "lowest");
  ok(await page.isChecked("#adjon") && /Every key adjusts itself\s*on/.test(await onnow(page)), "and so does its Undo");
  ok(!page.errors.length, "no page errors " + page.errors.join(" | "));
  await page.close();

  // ---- firmware 2.17: it can't
  page = await open(browser, "?pretend=2.17");
  await tab(page, "print", "lowest");
  await page.waitForFunction(() => !document.querySelector("#lpon").disabled);
  ok(await page.isDisabled("#adjon") && !(await page.isChecked("#adjon")) && !(await page.isVisible("#adjchip")), "2.17: the switch is there, greyed out");
  ok((await text(page, "#adjold")) === "Letting every key adjust itself needs Soul firmware 2.18 or newer. Update it under Settings, Firmware; your settings stay." && (await page.$$("#adjold")).length === 1, "one line says it needs Soul firmware 2.18 or newer", await text(page, "#adjold"));
  ok(await page.$eval("#adjbox", (b) => [...b.children].map((c) => c.tagName).join(" ") === "H4 P DETAILS P" && !b.querySelector("details").open), "under the card as it was, still folded");
  await page.click("#lpbox details.tuck > summary");
  ok(await page.isVisible("#lphowold") && !(await page.isVisible("#lphow")) && /a run of clean presses loosens it again/.test(await text(page, "#lphowold")), "How it learns is the one for this firmware");
  ok(!/Every key adjusts itself/.test(await onnow(page)), "Everything that is on has no line for it");
  await lowW(page);
  await page.check("#lpon"); await said(page, /Lowest point mode is on in profile 1/);
  t = await table(page);
  ok(JSON.stringify(t.heads) === JSON.stringify(OLD_HEADS) && t.count === 68, "the table is the one it had", t.heads.join(", "));
  // from 2.10 a slow press fires where the key learned (0.60 mm to start), not at its own actuation point when that is higher up (0.20 mm)
  ok(t.rows[W]["Slow press fires at"] === "0.60 mm" && t.rows[D]["Slow press fires at"] === "0.60 mm", "W, set to fire at 0.20 mm: a slow press fires at the 0.60 mm it learned", JSON.stringify(t.rows[W]));
  ok(/A slow press fires at the point the key learned, also when that is deeper than the key's own actuation point\./.test(t.notes) && !/never fires later/.test(t.notes), "and the note under the table says so", t.notes.slice(-140));
  ok(/\nLearned: a slow press fires at 0\.60 mm, top dead zone /.test(await tip(page, W)) && !(await tip(page, W)).includes("Adjusts itself"), "W's tooltip the same", (await tip(page, W)).split("\n").slice(0, 3).join(" / "));
  await tab(page, "keys");
  ok(/^Lowest point mode is on/.test(await text(page, "#lpkeynote")), "Actuation: Lowest point mode is on, as before");
  await tab(page, "print", "lowest");
  await page.uncheck("#lpon"); await said(page, /Lowest point mode is off in profile 1/);
  await tab(page, "keys");
  ok(!(await page.isVisible("#lpkeynote")), "and no note with it off");
  // the code made above, with the switch on in it: this firmware can't, so nothing is said or done about it
  await tab(page, "board");
  await page.waitForSelector("#shmake", { state: "attached" });
  ok(!/adjusts itself/.test(await page.textContent("#shwhat")), "2.17: What is in a backup does not name it");
  await page.click("#shcodefold summary");
  await page.fill("#shpaste", code);
  await page.click("#shcheck");
  await page.waitForFunction(() => /Load the share code onto profile 1\?/.test(document.querySelector("#shpreview").innerText));
  ok(!/adjusts itself/.test(await text(page, "#shpreview")), "2.17: a code with the switch on: the preview says nothing about it", await text(page, "#shpreview"));
  if (await page.$("#shgo")) { await page.click("#shgo"); await said(page, /Loaded onto profile 1\. Press Undo/); }
  ok(!page.errors.length, "2.17: no page errors " + page.errors.join(" | "));
  await page.close();

  // ---- firmware 2.09 (no learning from the keyboard at all) and 2.05 (no Lowest point mode)
  for (const fw of ["2.09", "2.05"]) {
    page = await open(browser, "?pretend=" + fw);
    await tab(page, "print", "lowest");
    await page.waitForTimeout(400);
    ok(await page.isDisabled("#adjon") && /needs Soul firmware 2\.18 or newer/.test(await text(page, "#adjold")) && (await page.$$("#adjold")).length === 1, `${fw}: greyed out, with its line`);
    if (fw === "2.09") {   // up to 2.09 a slow press never fired deeper than the key's own actuation point: said as it was
      await lowW(page);
      await page.check("#lpon"); await said(page, /Lowest point mode is on in profile 1/);
      t = await table(page);
      ok(t.rows[W]["Slow press fires at"] === "0.20 mm" && /A slow press never fires later than the key's own actuation point\./.test(t.notes), "2.09: W fires at its own 0.20 mm, and the note is the one for it", JSON.stringify(t.rows[W]));
      ok(/\nLearned: a slow press fires at 0\.20 mm, /.test(await tip(page, W)), "2.09: W's tooltip the same");
    }
    ok(!page.errors.length, `${fw}: no page errors ` + page.errors.join(" | "));
    await page.close();
  }

  await browser.close();
  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
