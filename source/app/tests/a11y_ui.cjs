// Every page without a mouse, in a small or scaled window, with the pretend
// keyboard: each control has a name, Tab goes to all of them and shows where it
// is, nothing is cut off sideways, text stands out enough (WCAG AA), menus and
// dialogs close with Esc and give the focus back, keys on the picture are picked
// with the arrow keys and Enter.
// usage: PORT=8768 node a11y_ui.cjs
const { chromium } = require("playwright");
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const PAGES = [["keys"], ["keymap"], ["socd"], ["socd", "extras"], ["socd", "bygame"], ["print"], ["print", "lowest"], ["print", "practice"], ["light"], ["live"], ["live", "check"], ["live", "fired"], ["board"], ["board", "home"]];
// 1000x700 and 1366x768 as they are, then 1366x768 at 125, 150 and 200 %
const SIZES = [[1000, 700], [1366, 768], [1093, 614], [911, 512], [683, 384]];

// In the page: what is wrong with the controls and the text on show
function look() {
  const out = { names: [], wide: [], pale: [] };
  const seen = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !e.closest(".sr, .hidden, #profile") && e.checkVisibility(); };
  const who = (e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + String(e.className?.baseVal ?? e.className).trim().split(/\s+/).join(".")) + ` "${(e.textContent || e.value || "").trim().replace(/\s+/g, " ").slice(0, 24)}"`;
  const nameOf = (e) => (e.getAttribute("aria-labelledby") || "").split(/\s+/).map((i) => document.getElementById(i)?.textContent || "").join(" ").trim() || (e.getAttribute("aria-label") || "").trim() || [...(e.labels || [])].map((l) => l.textContent).join(" ").trim() || (/^(BUTTON|A|SUMMARY)$/.test(e.tagName) || e.getAttribute("role") === "button" ? e.textContent.trim() : "") || (e.title || "").trim();
  for (const e of document.querySelectorAll("button, input, select, textarea, a[href], summary, [role=button], [tabindex='0']")) if (seen(e) && !nameOf(e)) out.names.push(who(e));

  // Cut off: past the window's edge, or in a box that hides what is too wide
  if (document.documentElement.scrollWidth > innerWidth) out.wide.push("the page scrolls sideways");
  const app = document.querySelector(".app"); if (app.scrollWidth > app.clientWidth + 1) out.wide.push(`the page is ${app.scrollWidth - app.clientWidth} wider than the window`);
  for (const e of document.querySelectorAll("button, input, select, summary, a, p, h2, h4, b, small, label, span, td")) {
    if (!seen(e) || e.closest(".k, .tablewrap, .mk, [aria-hidden=true]")) continue;
    const r = e.getBoundingClientRect();
    if (r.right > innerWidth + 1 || r.left < -1) out.wide.push(who(e));
    else if (!e.matches(".q") && /^(BUTTON|SELECT)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).textOverflow !== "ellipsis") out.wide.push("text wider than its button: " + who(e));
  }

  // Contrast: the text's colour on what lies under it
  const rgba = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [r, g, b, a]; };
  const over = (t, u) => { const a = t[3]; return [0, 1, 2].map((i) => t[i] * a + u[i] * (1 - a)).concat(1); };
  const lum = (c) => { const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const under = (e) => {
    const chain = []; for (let x = e; x; x = x.parentElement) chain.unshift(x);
    let c = [17, 18, 20, 1];
    for (const x of chain) {
      let b = rgba(getComputedStyle(x).backgroundColor); if (b && b[3]) c = over(b, c);
      if (x.classList.contains("k")) { b = rgba(getComputedStyle(x, "::before").backgroundColor); if (b && b[3]) c = over(b, c); }   // the cap's face
    }
    return c;
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), pale = new Map();
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || !e || /^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) || !seen(e) || e.closest(":disabled, [aria-disabled=true], .gone, #status")) continue;
    if (e.closest("label")?.control?.disabled) continue;
    const s = getComputedStyle(e), bg = under(e);
    let fg = rgba(e.closest("svg") ? s.fill : s.color); if (!fg) continue;
    let o = 1; for (let x = e; x; x = x.parentElement) o *= +getComputedStyle(x).opacity;
    fg = over([fg[0], fg[1], fg[2], fg[3] * o], bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05), px = parseFloat(s.fontSize);
    if (ratio < (px >= 24 || (px >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5)) pale.set(who(e), ratio.toFixed(2));
  }
  out.pale = [...pale].map(([w, r]) => `${w} ${r}`);
  return out;
}
// Where the focus is and whether it shows
function focused() {
  const e = document.activeElement;
  if (!e || e === document.body) return null;
  const mark = (x, p) => { const s = getComputedStyle(x, p); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1) || (p && s.boxShadow.includes("4px")); };
  const host = e.closest(".mode"), r = (e.type === "radio" && host ? host : e).getBoundingClientRect();
  const shows = e.matches("[type=range]") ? matchMedia("(forced-colors: none)").matches && e.matches(":focus-visible") : mark(e) || (host && mark(host));
  const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), y);
  const top = r.height > innerHeight - 60 || (hit && (hit === e || e.contains(hit) || hit.contains(e) || host?.contains(hit) || hit.closest("label")?.control === e));
  // (a card that is drawn again has new elements: known by what they are)
  const id = e.id || [e.tagName, ...[...e.attributes].filter((a) => a.name.startsWith("data-")).map((a) => a.name + a.value), e.textContent.slice(0, 40)].join();
  (window.stops ||= new Set()).add(id);
  return { n: id, shows: !!shows, top: !!top, tag: e.tagName, k: e.classList.contains("k"), who: (e.id ? "#" + e.id : e.tagName + "." + e.className) + " " + (e.textContent || "").trim().slice(0, 20), y: Math.round(r.top) };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async ([width, height], query = "") => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + query);
    await page.waitForTimeout(300);
    return page;
  };
  const connect = async (page) => { await page.evaluate(() => document.querySelector("#pretend").click()); await page.waitForFunction(() => document.body.classList.contains("connected")); await page.waitForTimeout(300); };
  const go = async (page, [t, sub]) => { await page.click(`.tabs button[data-tab="${t}"]`); if (sub) await page.click(`.subtabs button[data-tab="${sub}"]`); await page.waitForTimeout(150); };
  const unfold = (page) => page.evaluate(() => document.querySelectorAll("details").forEach((d) => { if (d.checkVisibility()) d.open = true; }));

  // ---- Wizard first screen: Tab follows what is on the page
  {
    const page = await open(SIZES[0]);
    await page.waitForSelector("body.wizard #addkb .akb, body.wizard #addkb [data-screen]", { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press("Tab");
    ok(await page.evaluate(() => !!document.activeElement?.closest("#addkb")), "wizard first screen: Tab goes to the wizard before the helper links");
    await page.close();
  }

  // ---- Names, cut-offs and contrast: every page, folds closed and open, every size
  for (const size of SIZES) {
    const page = await open(size), at = size.join("x"), bad = { names: new Set(), wide: new Set(), pale: new Set() };
    const add = async (where) => { const r = await page.evaluate(look); for (const n in r) for (const x of r[n]) bad[n].add(`${where}: ${x}`); };
    await add("first");
    await unfold(page); await page.waitForTimeout(60); await add("first open");
    await connect(page);
    for (const p of PAGES) {
      const name = p[1] || p[0];
      await go(page, p); await add(name);
      await unfold(page); await page.waitForTimeout(60); await add(name + " open");
    }
    for (const [n, what] of [["names", "every control has a name"], ["wide", "nothing is cut off sideways"], ["pale", "text stands out (4.5 to 1)"]])
      ok(!bad[n].size, `${at}: ${what}${bad[n].size ? `\n       ${[...bad[n]].slice(0, 60).join("\n       ")}` : ""}`);
    await page.close();
  }

  // ---- Tab: reaches everything, shows where it is, comes round again
  for (const size of [SIZES[0], SIZES[4]]) {
    const page = await open(size);
    await connect(page);
    for (const p of PAGES) {
      await go(page, p);
      if (p[1] === "fired") {   // the list grows while the pretend keyboard types: the focus stays where it is
        await page.focus('[data-evonly="0"]'); await page.waitForTimeout(1500);
        ok(await page.evaluate(() => document.activeElement?.dataset.evonly === "0"), "What fired: a list that is drawn again keeps the focus");
        await page.click("#evgo");
      }
      await page.evaluate(() => { window.stops = new Set(); document.querySelector("#status").textContent = ""; document.activeElement?.blur(); document.querySelector(".app").scrollTop = 0; });
      const stops = new Map(), hidden = new Set(), under = new Set();
      let n = 0, round = false, first = null;
      for (; n < 220; n++) {
        await page.keyboard.press("Tab");
        const f = await page.evaluate(focused);
        if (!f) continue;
        first ??= f.n;
        if (stops.has(f.n)) { if (f.n === first) { round = true; break; } continue; }
        stops.set(f.n, f);
        if (!f.shows) hidden.add(f.who);
        if (!f.top) under.add(f.who);
      }
      const missed = await page.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, a[href], summary")].filter((e) => e.checkVisibility() && !e.disabled && e.tabIndex >= 0 && !e.closest(".sr") && e.type !== "radio" && !window.stops.has(e.id || [e.tagName, ...[...e.attributes].filter((a) => a.name.startsWith("data-")).map((a) => a.name + a.value), e.textContent.slice(0, 40)].join())).map((e) => (e.id || e.textContent.trim()).slice(0, 30)));
      const name = `${size.join("x")} ${p[1] || p[0]}`;
      ok(round && !missed.length && !hidden.size && !under.size, `${name}: Tab goes round ${stops.size} stops and shows where it is` + (round ? "" : " (never came round)") + (missed.length ? " MISSED " + missed.join(", ") : "") + (hidden.size ? " NOT SHOWN " + [...hidden].join(", ") : "") + (under.size ? " COVERED " + [...under].join(", ") : ""));
      const caps = [...stops.values()].filter((f) => f.k).length;
      ok(caps === (["keys", "keymap", "socd", "extras", "live", "fired"].includes(p[1] || p[0]) ? 1 : 0), `${name}: the picture is one stop where a key does something, none elsewhere (${caps})`);
    }
    await page.close();
  }

  // ---- The states in between: a change waiting for Save, a recording, its results, the "?" notes, the windows
  for (const size of [SIZES[0], SIZES[4]]) {
    const page = await open(size), at = size.join("x"), bad = new Set();
    const add = async (where) => { const r = await page.evaluate(look); for (const n in r) for (const x of r[n]) bad.add(`${n} ${where}: ${x}`); };
    const key = (k) => page.keyboard.press(k), on = (f, a) => page.evaluate(f, a);
    const until = (f, a, timeout = 8000) => page.waitForFunction(f, a, { timeout }).then(() => true, () => false);
    // a window: Enter opens it, Esc closes it, the focus is back
    await page.focus("[data-kbcheck]"); await key("Enter");
    ok(await until(() => document.querySelector("#kbcheck")?.open), `${at}: Which keyboards work opens with Enter`);
    await page.keyboard.type("68"); await add("kbcheck"); await key("Escape");
    if (await on(() => document.querySelector("#kbcheck").open)) await key("Escape");   // the first one empties the search box
    ok(await on(() => !document.querySelector("#kbcheck").open && document.activeElement?.matches("[data-kbcheck]")), `${at}: Esc closes it and gives the focus back`);
    await connect(page);
    await go(page, ["live", "check"]);
    await page.focus('[data-panel="check"] [data-tell]'); await key("Enter"); await page.waitForTimeout(100); await add("tell us");
    ok(await on(() => !!document.querySelector("dialog[open]")?.contains(document.activeElement)), `${at}: Tell us how it went opens with the focus in it`);
    await key("Escape");
    ok(await on(() => !document.querySelector("dialog[open]") && document.activeElement?.hasAttribute("data-tell")), `${at}: Esc closes it and gives the focus back`);

    // the "?" notes and the menus
    for (const p of PAGES) {
      await go(page, p);
      for (const id of await on(() => [...document.querySelectorAll("[popovertarget]")].filter((b) => b.checkVisibility() && !b.disabled).map((b) => b.getAttribute("popovertarget")))) {
        await page.focus(`[popovertarget="${id}"]`); await page.waitForTimeout(60);   // (the page may scroll to it)
        await key("Enter"); await page.waitForTimeout(30);
        const r = await on((i) => { const d = document.getElementById(i), b = d.getBoundingClientRect(); return { open: d.matches(":popover-open"), in: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight }; }, id);
        await page.waitForTimeout(170); await add(id); await key("Escape");
        const back = await on((i) => !document.getElementById(i).matches(":popover-open") && document.activeElement?.getAttribute("popovertarget") === i, id);
        if (!r.open || !r.in || !back) bad.add(`note ${id}: ${r.open ? "" : "did not open "}${r.in ? "" : "past the window's edge "}${back ? "" : "Esc did not give the focus back"}`);
      }
    }

    // the rail: all of it in view, and the arrow keys go along it
    ok(await on(() => { const t = document.querySelector(".tabs"); return t.scrollHeight <= t.clientHeight + 1; }), `${at}: the rail shows every page, Settings too`);
    await page.focus('.tabs [data-tab="keys"]'); await key("ArrowDown"); await key("ArrowDown"); await key("Enter");
    await page.focus('.subtabs [data-tab="socd"]'); await key("ArrowRight"); await key("Enter");
    ok(await on(() => document.body.dataset.page === "extras"), `${at}: the arrow keys and Enter open a page and its small tabs`);

    // the picture: arrows and Enter
    await go(page, ["keys"]);
    await page.focus("#kb .k[tabindex='0']");
    const name = () => on(() => (document.activeElement?.getAttribute("aria-label") || "").split(",")[0]);
    const way = [await name()];
    for (const k of ["ArrowDown", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) { await key(k); way.push(await name()); }
    ok(way.join() === "Escape,Tab,Q,W,S,A,Q", `${at}: the arrow keys walk over the picture: ${way.join(" ")}`);
    ok(/fires at/.test(await on(() => document.activeElement?.getAttribute("aria-label") || "")), `${at}: a key's name includes the numbers on the cap`);
    await page.evaluate(() => { const ap = document.querySelector("#ap"); ap.value = 80; ap.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForTimeout(80);
    ok(await on(() => { const d = document.activeElement; const sub = d?.querySelector?.(".sub")?.textContent || ""; const name = d?.getAttribute("aria-label") || ""; return !!sub && name.includes(sub) && /not saved yet/.test(name); }), `${at}: an unsaved Actuation change is in the key's name, with the number on the cap`);
    await page.click("#discard"); await page.waitForTimeout(80);
    await page.focus("#kb .k[tabindex='0']");
    await key("ArrowRight"); await key("Enter");
    ok(/1 key picked: W/.test(await page.textContent("#selinfo")), `${at}: Enter picks the key: ${await page.textContent("#selinfo")}`);
    await key("Tab"); await key("Shift+Tab");
    ok((await name()) === "W", `${at}: Tab leaves the picture and comes back to the same key`);

    // a change waiting for Save: the bar never lies over what has the focus
    await page.focus("#ap"); await key("ArrowRight"); await page.waitForTimeout(250); await add("not saved");
    const covered = [];
    for (let i = 0; i < 12; i++) { await key("Tab"); const f = await on(focused); if (f && !f.top) covered.push(f.who); }
    ok(!covered.length, `${at}: the save bar covers nothing you Tab to ${covered}`);
    await key("Control+s"); await until(() => /^Saved/.test(document.querySelector("#status").textContent));

    // Pick by pressing takes every key: holding Esc is the way out
    await page.focus("#presspick"); await key("Enter");
    await key("Tab");
    ok(/Hold Esc/.test(await page.textContent("#status")), `${at}: Pick by pressing: Tab says how to stop`);
    await page.keyboard.down("Escape"); await page.waitForTimeout(1100); await page.keyboard.up("Escape");
    ok(await on(() => document.querySelector("#presspick").getAttribute("aria-pressed") === "false" && document.activeElement.id === "presspick"), `${at}: Esc held for a second stops it`);
    await go(page, ["live", "check"]);
    await page.focus("#keytestopen"); await key("Enter"); await page.waitForTimeout(100); await add("key test");
    await page.keyboard.down("Escape"); await page.waitForTimeout(1100); await page.keyboard.up("Escape"); await key("Enter");
    ok(await on(() => !document.body.classList.contains("keytesting")), `${at}: and it ends the key test`);

    // Key Print
    await go(page, ["print"]);
    await page.focus("#kpstart"); await key("Enter"); await until(() => document.querySelector("#recbar").classList.contains("rec")); await page.waitForTimeout(1800); await add("recording");
    await until(() => /^Enough/.test(document.querySelector("#kpneed").textContent), null, 30000);
    await page.focus("#kpstop"); await key("Enter"); await page.waitForSelector("#kptable table", { state: "attached" });
    await unfold(page); await page.waitForTimeout(100); await add("results");
    await page.focus("#autoopt"); await key("Enter"); await until(() => /Done:/.test(document.querySelector("#autoresult").textContent)); await unfold(page); await page.waitForTimeout(100); await add("done");
    ok(!bad.size, `${at}: names, cut-offs and contrast hold in between ${bad.size ? "\n       " + [...bad].slice(0, 60).join("\n       ") : ""}`);
    await page.close();
  }

  // ---- Older firmware on the keyboard: the "needs newer firmware" cards too
  {
    const page = await open(SIZES[0], "?pretend=2.07"), bad = new Set();
    await connect(page);
    for (const p of PAGES) { await go(page, p); await unfold(page); await page.waitForTimeout(60); const r = await page.evaluate(look); for (const n in r) for (const x of r[n]) bad.add(`${n} ${p[1] || p[0]}: ${x}`); }
    ok(!bad.size, `older firmware: names, cut-offs and contrast ${bad.size ? "\n       " + [...bad].join("\n       ") : ""}`);
  }

  ok(!errors.length, "no page errors " + errors.join("; "));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})();
