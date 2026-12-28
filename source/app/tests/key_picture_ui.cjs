// The picture of every keyboard, clicked (3.1.1): each keycap answers in its
// middle and only for itself (tall Enter, knobs, number pad, split space),
// Shift-click takes the keys you see between two, not the numbers between
// them, and a PC with an AZERTY or QWERTZ layout reads its own letters.
// usage: node key_picture_ui.cjs   (app served on 127.0.0.1:$PORT)
const { chromium } = require("playwright");
const URL0 = `http://127.0.0.1:${process.env.PORT || 8768}/index.html`;
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
(async () => {
  const { UI_BOARDS } = await import("../ui/boards.mjs"), { placeKeys } = await import("../ui/layout.mjs");
  const browser = await chromium.launch(), errors = [];
  const open = async (board, pc = null, more = "") => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.accept());
    // what Windows' own keyboard layout types, as the browser tells it
    await page.addInitScript((m) => { Object.defineProperty(navigator, "keyboard", { value: { getLayoutMap: async () => new Map(Object.entries(m)) }, configurable: true }); }, pc || {});
    await page.goto(URL0 + (board ? `?board=${encodeURIComponent(board)}${more}` : ""));
    await page.click("#pretend"); await page.waitForFunction(() => document.body.classList.contains("connected") && document.querySelector("#kb .k .sub").textContent);
    return page;
  };
  const picked = (page) => page.$$eval("#kb .k", (d) => d.map((e, i) => (e.classList.contains("sel") ? i : -1)).filter((i) => i >= 0));
  const labels = (page) => page.$$eval("#kb .k .lab", (d) => d.map((e) => e.textContent));

  // ---- every keyboard
  const bad = [];
  let clicked = 0;
  const names = [...Object.keys(UI_BOARDS), ""], work = names.map((n) => n);
  const one = async (name) => {
    const page = await open(name), keys = name ? placeKeys(UI_BOARDS[name].layout).keys : null;
    const miss = await page.evaluate(() => { const kb = document.querySelector("#kb").getBoundingClientRect(), all = [...document.querySelectorAll("#kb .k")];
      return all.map((d, i) => { const r = d.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".k");
        return hit !== d ? `key ${i} is not under its own middle` : r.left < kb.left - 1 || r.right > kb.right + 1 || r.top < kb.top - 1 || r.bottom > kb.bottom + 1 ? `key ${i} is off the picture` : r.width < 14 || r.height < 14 ? `key ${i} is too small` : ""; }).filter(Boolean); });
    if (miss.length) bad.push(`${name}: ${miss.slice(0, 3).join(", ")}`);
    // a real click on the odd ones: tall, wide and the knob
    for (const [i, k] of (keys || []).entries()) if (k.h > 1 || k.knob || (k.w > 1.9 && k.y > 1)) {
      await page.locator("#kb .k").nth(i).click(); clicked++;
      if ((await picked(page)).join() !== String(i)) bad.push(`${name}: a click on key ${k.key} picked ${await picked(page)}`);
      await page.locator("#kb .k").nth(i).click();
    }
    await page.close();
  };
  await Promise.all([0, 1, 2].map(async () => { while (work.length) await one(work.shift()); }));
  ok(!bad.length, `${names.length} keyboards: every key answers in its middle, ${clicked} tall, wide and round ones clicked`, bad.slice(0, 5).join("; "));

  // ---- Shift-click on an ISO keyboard: Enter has a number from the row below
  let page = await open("Keychron Q1 HE ISO (Soul)");
  const L = await labels(page), key = (n) => page.locator("#kb .k").nth(L.indexOf(n));
  await key("P").click(); await key("Enter").click({ modifiers: ["Shift"] });
  ok((await picked(page)).map((i) => L[i]).join(" ") === "P [ ] Enter", "Shift-click from P to Enter picks the keys between them", (await picked(page)).map((i) => L[i]).join(" "));
  await page.close();

  // ---- a keyboard whose name this program doesn't know: never another one's picture
  page = await open("Keychron Q6 HE ISO (Soul)", null, "&nopicture");
  const plain = await labels(page), q6 = UI_BOARDS["Keychron Q6 HE ISO (Soul)"];
  ok(plain.length === 110 && plain[q6.pairs[0][0]] === "A" && plain[q6.pairs[1][0]] === "W", "no picture of this keyboard: all its 110 keys in plain rows, each with its own name", plain.length + " " + plain.slice(0, 20));
  page.close(); page = await open("Keychron K6 HE ANSI (Soul)", null, "&nopicture");
  ok((await page.$eval("#kb", (e) => e.children[13].offsetWidth)) < 60 && (await labels(page)).length === 68, "one with 68 keys doesn't get the MAD68 HE's picture either");
  page.close(); page = await open("Keychron Q6 HE ISO (Soul)", null, "&nopicture");
  await page.click('[data-sel="wasd"]'); ok((await picked(page)).join() === q6.pairs.flat().sort((a, b) => a - b).join(), "and W A S D are the right ones");
  await page.close();

  // ---- the PC's own layout. The keyboard stays the same: only the names change
  const abc = Object.fromEntries([..."abcdefghijklmnopqrstuvwxyz"].map((c) => ["Key" + c.toUpperCase(), c]));
  const FR = { ...abc, KeyQ: "a", KeyA: "q", KeyW: "z", KeyZ: "w", KeyM: ",", Semicolon: "m", Digit1: "&", Comma: ";", Period: ":", Slash: "!", Quote: "ù", IntlBackslash: "<", Backslash: "*" };
  const DE = { ...abc, KeyY: "z", KeyZ: "y", Minus: "ß", Semicolon: "ö", Quote: "ä", BracketLeft: "ü", BracketRight: "+", Backslash: "#", IntlBackslash: "<", Backquote: "^", Slash: "-" };
  const said = (p, re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: 10000 });
  page = await open("Keychron Q1 HE ISO (Soul)", FR);
  let l = await labels(page);
  const us = L;
  ok(l[us.indexOf("Q")] === "A" && l[us.indexOf("W")] === "Z" && l[us.indexOf("A")] === "Q" && l[us.indexOf(";")] === "M" && l[us.indexOf("1")] === "1" && l[us.indexOf("Enter")] === "Enter", "AZERTY: the keys are named as they type, the number row by its numbers", l.join(" "));
  await page.click('[data-sel="wasd"]');
  ok((await page.textContent('[data-sel="wasd"]')) === "Z Q S D" && (await picked(page)).join() === ["W", "A", "S", "D"].map((n) => us.indexOf(n)).sort((a, b) => a - b).join(), "the movement button says Z Q S D and picks the same four places");
  await page.click('.tabs [data-tab="socd"]'); await page.click('[data-sel="none"]').catch(() => {});
  ok(/for example Q and D/.test(await page.textContent("#socdpick")) && (await page.$$eval("#socdquick button", (b) => b.map((x) => x.textContent).join())) === "Q + D,Z + S", "SOCD: one click pairs Q + D and Z + S", await page.textContent("#socdquick"));
  await page.click("#socdquick button");
  ok((await picked(page)).join() === [us.indexOf("A"), us.indexOf("D")].join(), "and it is the pair a game reads as left and right");
  // Change a key: click it, then "A" in the list: it types A on this PC (the US keyboard's Q)
  await page.click('.tabs [data-tab="keymap"]');
  if ((await picked(page)).length) await page.evaluate(() => document.querySelectorAll("#kb .k.sel").forEach((e) => e.click()));
  await page.locator("#kb .k").nth(us.indexOf("Caps")).click();
  await page.fill("#kcsearch", "a"); await page.locator("#kcpal button").first().click(); await said(page, /Caps on Main now does A/);
  ok(await page.evaluate((i) => document.querySelectorAll("#kb .k")[i].querySelector(".lab").textContent, us.indexOf("Caps")) === "A", "a key set to A types A here, and shows it");
  await page.fill("#kcsearch", "");
  await page.click("#kmpress"); await page.locator("#kb .k").nth(us.indexOf("Tab")).click(); await page.keyboard.press("KeyQ"); await said(page, /Tab is now A\./);
  ok(true, "Change by pressing: the cap with A on it is A");
  // Windows switched to German while the program is open
  await page.keyboard.press("Escape"); await page.evaluate((m) => { navigator.keyboard.getLayoutMap = async () => new Map(Object.entries(m)); window.dispatchEvent(new Event("focus")); }, DE);
  await page.waitForFunction((i) => document.querySelectorAll("#kb .k")[i].querySelector(".lab").textContent === "Z", us.indexOf("Y"));
  l = await labels(page);
  ok(l[us.indexOf("Q")] === "Q" && l[us.indexOf("Z")] === "Y" && l[us.indexOf(";")] === "Ö" && l[us.indexOf("#")] === "#" && l[us.lastIndexOf("\\")] === "\u2039" && (await page.textContent('[data-sel="wasd"]')) === "W A S D", "QWERTZ from now on: Z and Y, umlauts, W A S D again", l.join(" "));
  await page.close();

  await browser.close();
  ok(!errors.length, "no page errors", errors.join("; "));
  console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);
})();
