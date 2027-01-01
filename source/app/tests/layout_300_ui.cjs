// Soul HE 3.0 layout with the pretend keyboard: the first screen, the rail,
// the picture that stays put, "nothing picked = every key", profile buttons,
// the "?" notes, the keyboard menu, the wizard's place, other keyboards' pictures.
// usage: node layout_300_ui.cjs   (app served on 127.0.0.1:PORT, 8768 by default)
const { chromium } = require("playwright");
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const BOXES = ["wootingbox", "nuphybox", "w669box", "sonixbox", "nationsbox", "sparklinkbox", "instantbox", "keychronbox", "probebox", "opencasebox", "getstockbox", "pcscanbox", "fxbox", "at32rec", "devs", "finderbox", "lightbox", "autobox", "flashbox"];
const PAGES = [["keys"], ["keymap"], ["socd"], ["socd", "extras"], ["socd", "bygame"], ["print"], ["print", "lowest"], ["print", "practice"], ["light"], ["live"], ["live", "check"], ["live", "fired"], ["board"], ["board", "home"]];
const WITH_PICTURE = ["keys", "keymap", "socd", "extras", "bygame", "light", "live", "check", "fired"];

(async () => {
  const browser = await chromium.launch();
  const open = async (query = "", size = { width: 1280, height: 860 }, stub = null) => {
    const page = await browser.newPage({ viewport: size });
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    if (stub) await page.route("**/addkb/*.mjs", (r) => (/addkb\.mjs$/.test(r.request().url()) ? r.fulfill({ contentType: "text/javascript", body: stub }) : r.fulfill({ status: 404 })));
    await page.goto(URL + query);
    return page;
  };
  const connect = async (page) => { await page.click("#pretend"); await page.waitForFunction(() => document.body.classList.contains("connected")); await page.waitForTimeout(300); };
  const go = async (page, [t, sub]) => { await page.click(`.tabs button[data-tab="${t}"]`); if (sub) await page.click(`.subtabs button[data-tab="${sub}"]`); };
  const cap = (page, name) => page.evaluateHandle((n) => [...document.querySelectorAll("#kb .k")].find((d) => d.querySelector(".lab").textContent === n), name);
  const slide = (page, id, v) => page.$eval(id, (e, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  const said = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.querySelector("#status").textContent), re.source, { timeout: 15000 });

  // ---- First screen
  let page = await open("?boxes");
  ok((await page.title()) === "Soul HE" && (await page.textContent("h1")).trim() === "Soul HE", "the program is called Soul HE");
  ok(await page.isVisible("text=Plug in your keyboard") && await page.isVisible("#connect") && !(await page.isVisible(".tabs")) && !(await page.isVisible("#kbsec")) && !(await page.isVisible("#profseg")), "no keyboard: one screen, one button, no rail, no picture, no profiles");
  ok(await page.evaluate((ids) => ids.every((id) => document.querySelectorAll("#" + id).length === 1), BOXES), "every maker's box is in the page once");
  ok(await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; }), "no id twice");
  await page.click("#moreways > summary");
  ok(await page.isVisible("#whichkb") && await page.isVisible("#otherways") && await page.isVisible("#keychronbox") && await page.isVisible("#opencasefold"), "Other keyboards and other ways in opens to the lists and boxes");
  await page.click("#moreways > summary");

  // ---- Connected
  await connect(page);
  await page.evaluate(() => { const s = document.querySelector("#status"); s.textContent = ""; s.classList.add("gone"); });
  ok(await page.isVisible('[data-panel="keys"]') && await page.isVisible("#ap"), "connected: Actuation opens by itself");
  ok((await page.$$eval(".tabs button", (b) => b.map((x) => x.textContent.trim()).join())) === "Actuation,Keys,Game keys,Key Print,Lights,Test,Settings", "seven pages in the rail");
  ok(await page.$$eval(".tabs [role=tab]", (b) => b.every((x) => x.getAttribute("aria-controls") && document.getElementById(x.getAttribute("aria-controls"))?.getAttribute("role") === "tabpanel")), "each rail tab names its panel");
  await page.click('.tabs button[data-tab="board"]'); await page.click('.subtabs button[data-tab="home"]');
  ok((await page.textContent("#pagetitle")) === "Firmware", "the Firmware tab is titled Firmware");
  await page.click('.tabs button[data-tab="keys"]');
  ok(await page.$$eval(".tabs button", (b) => b.every((x) => x.tabIndex === 0 && x.getBoundingClientRect().height >= 44)), "rail buttons: big enough, and Tab reaches them");
  const fits = await page.evaluate(() => ["bothall", "gamebtn", "modes", "itp", "ap", "rton", "rtd"].map((id) => document.getElementById(id).getBoundingClientRect()).every((r) => r.height > 0 && r.bottom <= innerHeight));
  ok(fits, "Actuation: quick setups, press mode, sliders and Rapid Trigger fit 1280x860 without scrolling");
  ok(!(await page.$$eval('[data-panel="keys"] :is(button, input)', (e) => e.filter((x) => x.offsetParent && x.disabled).map((x) => x.id))).filter((x) => !["bothall", "savekeys", "rtp"].includes(x)).length, "nothing on Actuation is greyed out with no key picked");   // (Rapid Trigger + is for up to 8 keys, never for all: its line says "Pick a key first", rtplus_ui)

  // The picture stays where it is
  await page.evaluate(() => { const s = document.querySelector("#status"); s.textContent = ""; s.classList.add("gone"); });
  const at = [], odd = [], wide = [];
  for (const p of PAGES) {
    await go(page, p); await page.waitForTimeout(80);
    const name = p[1] || p[0];
    const r = await page.evaluate(() => { const k = document.querySelector("#kbsec"), b = document.querySelector("#kb").getBoundingClientRect(); return { on: !!k.offsetParent, at: [b.x, b.y, b.width].map(Math.round).join(), side: document.documentElement.scrollWidth > innerWidth }; });
    if (r.on !== WITH_PICTURE.includes(name)) odd.push(name);
    if (r.on) at.push(r.at);
    if (r.side) wide.push(name);
  }
  ok(!odd.length && at.length === WITH_PICTURE.length, "the keyboard picture is on every page about keys, and only there " + odd);
  ok(new Set(at).size === 1, "it never moves between pages: " + [...new Set(at)].join(" / "));
  ok(!wide.length, "no page scrolls sideways " + wide);
  await go(page, ["keys"]);
  const toastClear = await page.evaluate(() => {
    const s = document.querySelector("#status");
    s.classList.remove("gone"); s.textContent = "Connected to the pretend keyboard.";
    const st = s.getBoundingClientRect(), tr = document.querySelector("#tryit").getBoundingClientRect();
    const overlap = st.height > 0 && tr.height > 0 && !(st.bottom < tr.top || st.top > tr.bottom || st.right < tr.left || st.left > tr.right);
    s.textContent = ""; s.classList.add("gone");
    return { overlap };
  });
  ok(!toastClear.overlap, "the toast stays clear of Try it");

  // ---- Nothing picked = every key, and only what you touch changes
  await go(page, ["keys"]);
  ok(/Changing all 68 keys/.test(await page.textContent("#selinfo")), "nothing picked: says it changes all 68 keys");
  await (await cap(page, "W")).click();
  await slide(page, "#rtd", 30); await page.click("#savekeys"); await said(page, /Saved 1 key /);
  const w = await (await cap(page, "W")).getAttribute("title"), q = await (await cap(page, "Q")).getAttribute("title");
  ok(w !== q, "W alone has its own Rapid Trigger number");
  await page.click('[data-sel="none"]');
  ok(await page.$eval("#rtd", (e) => e.closest(".row").classList.contains("mixed")), "all keys: Rapid Trigger says Keys differ");
  await slide(page, "#ap", 80);
  ok(/68 keys changed/.test((await page.textContent("#savenote"))), "moving the depth: " + (await page.textContent("#savenote")));
  ok((await page.textContent("#glsaved")) === "Not saved yet", "top bar: Not saved yet");
  await page.waitForTimeout(80);
  const pending = await (await cap(page, "W")).evaluate((d) => ({ title: d.title, aria: d.getAttribute("aria-label"), sub: d.querySelector(".sub").textContent }));
  ok(/Not saved yet/.test(pending.title) && pending.title.includes(pending.sub), "unsaved: the key title follows the number on the cap: " + pending.title.split("\n").slice(-2).join(" / "));
  ok(pending.aria.includes(pending.sub) && /not saved yet/.test(pending.aria), "unsaved: the key name follows the number on the cap: " + pending.aria);
  await page.click("#savekeys"); await said(page, /Saved 68 keys/);
  const w2 = await (await cap(page, "W")).getAttribute("title"), q2 = await (await cap(page, "Q")).getAttribute("title");
  const rt = (t) => t.split("\n").filter((l) => /Rapid|press again|lets? go/i.test(l)).join();
  ok(rt(w2) === rt(w) && rt(q2) === rt(q) && w2 !== w, "saved on all 68, and W kept its own Rapid Trigger number");
  ok((await page.textContent("#glsaved")) === "Saved", "top bar: Saved");
  await slide(page, "#ap", 90);
  await (await cap(page, "W")).click();
  ok(await page.$eval("#savebar", (e) => e.classList.contains("dirty")) && (await page.textContent("#glsaved")) === "Not saved yet", "picking another key keeps the unsaved Actuation change");
  await page.click("#discard");
  await page.click('[data-sel="none"]');

  // A later edit on another key must not copy the earlier field, and a failed save must not mark the keys picked during it
  const only = async (name) => { await page.click('[data-sel="none"]'); await (await cap(page, name)).click(); };
  const line = async (name, re) => ((await (await cap(page, name)).getAttribute("title")) || "").split("\n").find((l) => re.test(l)) || "";
  await only("W");
  const wSlow = await line("W", /Slow press|Actuation point/), wRt = await line("W", /Rapid Trigger/);
  const qSlow = await line("Q", /Slow press|Actuation point/), qRt = await line("Q", /Rapid Trigger/);
  await slide(page, "#ap", 50);
  await page.waitForTimeout(80);
  const wHeld = await line("W", /Slow press|Actuation point/);
  await only("Q");
  await slide(page, "#rtd", 40);
  await page.waitForTimeout(80);
  ok(wHeld !== wSlow && (await line("W", /Slow press|Actuation point/)) === wHeld && (await line("W", /Rapid Trigger/)) === wRt, "W keeps its own unsaved depth after Q is edited: " + (await line("W", /Slow press|Actuation point/)));
  ok((await line("Q", /Slow press|Actuation point/)) === qSlow && (await line("Q", /Rapid Trigger/)) !== qRt, "Q takes only the Rapid Trigger change: " + (await (await cap(page, "Q")).getAttribute("title")).split("\n").slice(1, 4).join(" / "));
  await page.click("#savekeys"); await said(page, /Saved 2 keys/);
  ok((await line("W", /Slow press|Actuation point/)) === wHeld && (await line("Q", /Slow press|Actuation point/)) === qSlow, "Save writes W's depth and leaves Q's depth");
  await only("W");
  await slide(page, "#ap", 90);
  await page.evaluate(async () => { const { CMD } = await import("/protocol.mjs"); window.__pretendGate = async (out, raw) => { if (out[0] === CMD.SET_ACTUATION_MAP) { await new Promise((r) => { window.__saveGo = r; }); throw new Error("The device is busy."); } return raw(out); }; });
  await page.click("#savekeys");
  await page.waitForFunction(() => typeof window.__saveGo === "function");
  await only("Q");
  await page.evaluate(() => window.__saveGo());
  await said(page, /Not saved/);
  ok(/1 key changed/.test(await page.textContent("#savenote")), "a failed save keeps only the key that was edited: " + (await page.textContent("#savenote")));
  await page.evaluate(() => { window.__pretendGate = null; });
  await page.click("#savekeys"); await said(page, /Saved 1 key/);
  ok((await line("Q", /Slow press|Actuation point/)) === qSlow, "the key picked during the failed save is not written");
  await page.click('[data-sel="none"]');

  // A change that does not move the numbers on the cap still has to leave the key name after Discard or Save
  await only("W");
  const wBefore = await (await cap(page, "W")).evaluate((d) => ({ title: d.title, aria: d.getAttribute("aria-label") }));
  await slide(page, "#tdz", 10);
  await page.waitForTimeout(80);
  ok(/Not saved yet/.test(await (await cap(page, "W")).getAttribute("title")) && /not saved yet/.test(await (await cap(page, "W")).getAttribute("aria-label")), "a dead zone change is named as not saved");
  await page.click("#discard"); await page.waitForTimeout(80);
  const wDiscard = await (await cap(page, "W")).evaluate((d) => ({ title: d.title, aria: d.getAttribute("aria-label") }));
  ok(wDiscard.title === wBefore.title && !/not saved yet/i.test(wDiscard.aria), "Discard puts the key name back: " + wDiscard.aria);
  await slide(page, "#tdz", 10);
  await page.click("#savekeys"); await said(page, /Saved 1 key/);
  await page.waitForTimeout(80);
  const wSaved = await (await cap(page, "W")).evaluate((d) => ({ title: d.title, aria: d.getAttribute("aria-label") }));
  ok(/Dead zones: top/.test(wSaved.title) && !/not saved yet/i.test(wSaved.title) && !/not saved yet/i.test(wSaved.aria), "Save puts the key name back: " + wSaved.aria);
  await slide(page, "#tdz", 0); await page.click("#savekeys"); await said(page, /Saved 1 key/);

  // Rapid Trigger + follows the held Rapid Trigger change after another key is picked
  await only("W");
  if (await page.isChecked("#rton")) await page.click("#rton");
  await page.waitForTimeout(80);
  ok(await page.$eval("#rtp", (e) => e.disabled) && /Turn Rapid Trigger on/.test(await page.textContent("#rtpline")), "Rapid Trigger off: Rapid Trigger + waits");
  await page.click("#rton"); await page.waitForTimeout(80);
  ok(await page.isChecked("#rton") && !(await page.$eval("#rtp", (e) => e.disabled)), "Rapid Trigger on again: Rapid Trigger + can be used");
  await page.click("#rton"); await page.waitForTimeout(80);
  await only("Q"); await only("W"); await page.waitForTimeout(80);
  ok(!(await page.isChecked("#rton")) && await page.$eval("#rtp", (e) => e.disabled) && /Turn Rapid Trigger on/.test(await page.textContent("#rtpline")), "back on W: Rapid Trigger + still follows the unsaved Rapid Trigger change");
  await page.click("#discard");
  await only("W"); await slide(page, "#tdz", 10); await page.waitForTimeout(40);
  if (await page.isChecked("#rton")) await page.click("#rton");
  await page.waitForTimeout(80);
  ok(!(await page.isChecked("#rton")) && await page.$eval("#rtp", (e) => e.disabled) && /Turn Rapid Trigger on/.test(await page.textContent("#rtpline")), "after another unsaved change: Rapid Trigger off still makes Rapid Trigger + wait");
  await page.click("#discard");
  await page.click('[data-sel="none"]');

  // Lights dirty: the top bar says so, and the Actuation save bar stays on other pages
  await go(page, ["light"]); await page.waitForTimeout(200);
  const nowFx = await page.inputValue("#eff");
  const otherFx = await page.$$eval("[data-fx]", (l, now) => l.find((e) => e.offsetParent && e.dataset.fx !== now)?.dataset.fx, nowFx);
  if (otherFx) await page.click(`[data-fx="${otherFx}"]`);
  else await page.$eval("#val", (e) => { e.value = +e.value === 255 ? 200 : 255; e.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(120);
  ok(/Not saved yet/.test(await page.textContent("#lightdirty")) && (await page.textContent("#glsaved")) === "Not saved yet", "Lights dirty: the top bar says Not saved yet");
  await page.keyboard.press("Control+s"); await said(page, /Lights saved/);
  ok((await page.textContent("#glsaved")) === "Saved", "Ctrl+S on Lights saves the lights");
  await go(page, ["keys"]);
  await slide(page, "#ap", 80);
  ok(await page.isVisible("#savebar"), "a change on Actuation: the save bar is there");
  await go(page, ["light"]);
  ok(await page.isVisible("#savebar") && (await page.textContent("#glsaved")) === "Not saved yet", "leaving Actuation: the save bar stays, and the top bar still says Not saved yet");
  await page.click("#discard");
  ok(!(await page.isVisible("#savebar")), "Discard from another page puts the Actuation change away");
  await go(page, ["keys"]);

  // Quick setups never lead to a dead end
  await page.click("#presetlow"); await said(page, /Lowest point mode is on/);
  ok(!(await page.isDisabled("#bothall")), "Lowest point on: Competitive can still be pressed");
  await page.click("#bothall"); await said(page, /Rapid Trigger and Intent Trigger are on for every key/);
  ok(/Lowest point mode\s*off/.test((await page.textContent("#onnow")).replace(/\s+/g, " ")) && /On now/.test(await page.textContent("#bothall")), "Competitive: Lowest point mode goes off, On now");
  await page.click("#presetundo"); await said(page, /Competitive undone/);
  ok(/Lowest point mode\s*on/.test((await page.textContent("#onnow")).replace(/\s+/g, " ")), "Undo: Lowest point mode is back");

  // ---- Profiles: four buttons
  ok((await page.$$("#profseg button")).length === 4 && (await page.getAttribute('[data-prof="0"]', "aria-pressed")) === "true", "four profile buttons, 1 pressed");
  await page.click('[data-prof="2"]'); await said(page, /Showing profile 3/);
  ok((await page.$eval("#profile", (e) => e.value)) === "2" && (await page.getAttribute('[data-prof="2"]', "aria-pressed")) === "true", "3 shows profile 3");
  await page.focus('[data-prof="0"]'); await page.keyboard.press("Enter"); await said(page, /Showing profile 1/);
  ok(true, "and back with the keyboard");

  // ---- "?" notes and the keyboard menu
  await page.click('[popovertarget="h-rt"]'); await page.waitForTimeout(100);
  ok(await page.isVisible("#h-rt") && (await page.getAttribute('[popovertarget="h-rt"]', "aria-expanded")) === "true", "? opens its note");
  await page.keyboard.press("Escape"); await page.waitForTimeout(250);
  ok(!(await page.isVisible("#h-rt")), "Esc closes it");
  await page.click("#devbtn");
  ok(/Soul firmware 2\.\d\d/.test(await page.textContent("#devmenu")) && await page.isVisible("#addother"), "the keyboard's name opens its menu");
  await page.click("#addother"); await page.waitForTimeout(300);
  ok(await page.isVisible('[data-panel="home"]') && await page.$eval("#moreways", (e) => e.open) && !(await page.isVisible("#devmenu")), "Add another keyboard, without the wizard: the other ways in are open");
  ok(!page.errors.length, "no page errors " + page.errors.join(" | "));
  await page.close();

  // ---- The wizard's first screen: Tab follows what is on the page
  page = await open();
  await page.waitForSelector("body.wizard #addkb .akb, body.wizard #addkb [data-screen]", { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Tab");
  const firstTab = await page.evaluate(() => { const e = document.activeElement; return { inWiz: !!e?.closest("#addkb"), id: e?.id || "", text: (e?.textContent || "").trim().slice(0, 40) }; });
  ok(firstTab.inWiz, "Tab on the wizard's first screen goes to the wizard before the helper links: " + JSON.stringify(firstTab));
  await page.close();

  // ---- The wizard's place (a stand-in for app/addkb)
  const stub = `export function setAddKbPage(page) { window.__env = { page }; document.querySelector("#addkb").innerHTML = '<div data-screen="wait"><h2>Add your keyboard</h2></div>'; }`;
  page = await open("", undefined, stub);
  await page.waitForFunction(() => window.__env);
  ok(await page.isVisible("#addkb h2") && !(await page.isVisible("#connect")) && await page.isVisible("#pretend") && await page.isVisible("#moreways"), "with the wizard: it is the first screen, the pretend keyboard and the folds stay");
  ok(await page.evaluate(() => ["scan", "connectSoul", "link", "soul", "findAgain", "done"].every((k) => typeof window.__env.page[k] === "function")), "it gets the page's hooks");
  await connect(page);
  ok(await page.isVisible("#ap") && !(await page.isVisible("#addkb")), "a keyboard connected: straight to Actuation");
  await page.click("#devbtn"); await page.click("#addother"); await page.waitForTimeout(200);
  ok(await page.isVisible("#addkb h2"), "Add another keyboard shows the wizard");
  await page.evaluate(() => window.__env.page.done());
  ok(await page.isVisible("#ap") && !(await page.isVisible("#addkb")), "done: back to Actuation");
  await page.close();
  page = await open("", undefined, stub); await page.waitForFunction(() => window.__env);
  await page.evaluate(() => { document.querySelector("#addkb").innerHTML = '<div data-screen="writing">Writing</div>'; }); await page.waitForTimeout(100);
  await page.evaluate(() => { document.querySelector("#addkb").innerHTML = '<div data-screen="start">Soul is on</div>'; document.querySelector("#pretend").click(); });
  await page.waitForFunction(() => document.body.classList.contains("connected")); await page.waitForTimeout(300);
  ok(await page.isVisible("#addkb > div") && !(await page.isVisible("#ap")), "Soul just put on by the wizard: it keeps the page for its last steps");
  ok(!page.errors.length, "no page errors (wizard) " + page.errors.join(" | "));
  await page.close();

  // ---- Other keyboards: every size, two windows
  for (const [name, keys] of [["Soul 60HE+", 61], ["Keychron K2 HE ISO (Soul)", 0], ["Keychron Q1 HE ISO (Soul)", 0], ["Keychron Q3 HE JIS (Soul)", 0], ["Keychron Q6 HE ISO (Soul)", 0], ["Keychron Q0 HE (Soul)", 0]]) {
    const bad = [];
    for (const size of [{ width: 1280, height: 860 }, { width: 1000, height: 700 }]) {
      const p = await open("?boxes&board=" + encodeURIComponent(name), size);
      await connect(p);
      const r = await p.evaluate(() => {
        const box = document.querySelector("#kbsec").getBoundingClientRect(), ks = [...document.querySelectorAll("#kb .k")].map((e) => e.getBoundingClientRect());
        let hit = 0; ks.forEach((a, i) => ks.slice(i + 1).forEach((b) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) hit++; }));
        return { n: ks.length, out: ks.filter((k) => k.left < box.left || k.right > box.right).length, hit, high: Math.max(...ks.map((k) => k.bottom)) > innerHeight / 2 + 40,
          cut: [...document.querySelectorAll("#kb .lab")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent), side: document.documentElement.scrollWidth > innerWidth };
      });
      if ((keys && r.n !== keys) || r.n < 20 || r.out || r.hit || r.high || r.cut.length || r.side || p.errors.length) bad.push(`${size.width}: ${JSON.stringify(r)} ${p.errors}`);
      if (name.includes("Q0") && (await p.isVisible('[data-sel="wasd"]') || !(await p.isDisabled("#presetmove")))) bad.push("offers W A S D on a number pad");
      await p.close();
    }
    ok(!bad.length, `${name}: picture fits both windows, no key on another, no name cut ${bad.join(" | ")}`);
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
