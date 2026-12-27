// "Tell us how it went" (feedback.mjs) on the real page: the button on Test,
// the exact text shown first, nothing opens before Worked or Did not work is
// picked, the address carries what is shown, the program's own names are
// taken out, the details file; and "Worked for 2 people" (tried.json) in the
// keyboard list and on the wizard's found screen, only when there is an entry.
// usage: [PORT=8871] [SHOT=file.png] node feedback_ui.cjs     (serves app/ itself)
const { chromium } = require("playwright");
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const APP = path.resolve(__dirname, ".."), PORT = +(process.env.PORT || 8871);
const TYPES = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/small.html") { r.setHeader("content-type", "text/html"); return r.end(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="ui/app.css"><body><main><section id="addkb" data-manual></section></main>`); }
  const f = path.join(APP, p === "/" ? "index.html" : p);
  if (!f.startsWith(APP + path.sep) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(r);
});
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL_ = `http://127.0.0.1:${PORT}`;

(async () => {
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
  const browser = await chromium.launch();
  const open = async (tried) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    if (tried) await ctx.route("**/tried.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ list: tried }) }));
    const p = await ctx.newPage();
    p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
    p.setDefaultTimeout(10000);
    return p;
  };
  try {
    let p = await open();
    await p.goto(URL_ + "/index.html");
    await p.click("#pretend");
    await p.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
    await p.click('.tabs button[data-tab="live"]'); await p.click('.subtabs button[data-tab="check"]');
    await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); }; });
    await p.click('[data-panel="check"] [data-tell]');
    await p.waitForFunction(() => document.querySelector("#tellbox[open] #telltext")?.textContent);
    const shown = () => p.$eval("#telltext", (e) => e.textContent);
    let t = await shown();
    ok(/^Report: /.test(t) && /Keyboard: .*\(pretend\)/.test(t) && /Soul HE in a browser, Soul firmware/.test(t), "the text is shown first: keyboard and versions");
    ok(await p.isDisabled("#tellopen"), "nothing opens before Worked or Did not work");
    ok(/public and need a free account/.test(await p.$eval("#tellbox", (e) => e.innerText)), "says that issues are public and need an account");
    await p.click('#tellbox [data-result="worked"]');
    await p.fill("#tellsaid", "Fine. Log in C:\\Users\\Jane Doe\\x.txt");
    await p.waitForFunction(() => /In my words: Fine/.test(document.querySelector("#telltext").textContent) && !document.querySelector("#tellopen").disabled);
    t = await shown();
    ok(/^Worked: /.test(t) && !/Jane/.test(t), "the person's line goes in, without a folder");
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    ok(await p.evaluate(() => { const d = document.querySelector("#tellbox"); return d.scrollHeight <= d.clientHeight + 1; }), "the panel fits 1280x860 without scrolling");
    ok((await p.evaluate(() => __opened.length)) === 0, "nothing opened by itself");
    await p.click("#tellopen");
    const u = new URL(await p.evaluate(() => __opened[0]));
    ok(u.origin + u.pathname === "https://github.com/2kdjunior/Keyboard-firmware-flash/issues/new" && u.searchParams.get("result") === "Worked" && t.includes(u.searchParams.get("keyboard")) && t.includes(u.searchParams.get("said")), "Open on GitHub: the address carries what is shown");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#tellfile")]);
    const file = fs.readFileSync(await dl.path(), "utf8");
    ok(/Soul HE details/.test(file) && /Does every key work\?/.test(file) && /Settings now:/.test(file) && !/Jane/.test(file), "the details file: the text, the settings, the checks");
    // in the program: its own scrubbing, its version, its two calls
    await p.click("#tellbox [data-close]");
    await p.evaluate(() => {
      window.__calls = [];
      window.soulDesktop = {
        forIssue: async (texts) => ({ version: "3.1.0", texts: texts.map((x) => x.replace(/janesmith/gi, "<user>")) }),
        openIssue: async (u) => { __calls.push(u); return true; },
        saveReport: async (i) => { __calls.push(i.notes); return "Documents\\Soul HE\\reports\\r.txt"; },
      };
    });
    await p.click('[data-panel="check"] [data-tell]');
    await p.click('#tellbox [data-result="failed"]');
    await p.fill("#tellkb", "janesmith's MAD68 <b>&#? @x");
    await p.waitForFunction(() => /Keyboard: \(user\)/.test(document.querySelector("#telltext").textContent) && !document.querySelector("#tellopen").disabled);
    t = await shown();
    ok(/Soul HE 3\.1\.0/.test(t) && !/janesmith|<|@/.test(t), "the program takes the user's name out and says its version");
    await p.click("#tellopen"); await p.click("#tellfile");
    await p.waitForFunction(() => __calls.length === 2);
    ok(await p.evaluate(() => /issues\/new\?template=tried\.yml/.test(__calls[0]) && /Did%20not%20work/.test(__calls[0]) && /Did not work/.test(__calls[1])), "through the program: open and save");
    // the keyboard list: nothing without an entry
    const list = async (page, q) => { await page.evaluate(async (q) => (await import("./kbcheck.mjs")).openKeyboardCheck(q), q); return page.$eval("#kbcheck .res", (e) => e.innerText); };
    await p.evaluate(() => document.querySelector("#tellbox").close());
    ok(!/Worked for|Did not work/.test(await list(p, "mad68")), "tried.json is empty: the list says nothing about it");
    ok(!p.errs.length, "no page errors " + p.errs);
    // with entries (made up, for the test only)
    const entries = [{ brand: "MadLions", model: "MAD68 HE", worked: 2 }, { brand: "MadLions", model: "MAD68 Pro", failed: 1 }];
    p = await open(entries);
    await p.goto(URL_ + "/index.html");
    const txt = await list(p, "mad68");
    ok(/Worked for 2 people\./.test(txt) && /Did not work for 1\./.test(txt) && (txt.match(/Worked for/g) || []).length === 1, "with an entry: its row says so");
    // the wizard's found screen, for that keyboard and no other
    for (const [name, want] of [["MAD68 HE", true], ["MAD68 HE V9", false]]) {
      p = await open(entries);
      await p.goto(URL_ + "/small.html");
      await p.evaluate(async (name) => {
        const d = { vendorId: 0x1234, productId: 0x5678, productName: name, opened: false, collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xff00, usage: 1 }] };
        const { mountAddKb } = await import("./addkb/addkb.mjs");
        mountAddKb(document.getElementById("addkb"), { hid: { getDevices: async () => [d], addEventListener() {} }, usb: null, desktop: null });
      }, name);
      await p.click("[data-pick='0']");
      await p.waitForSelector('.akb[data-screen="found"]'); await p.waitForTimeout(300);
      ok((await p.$$(".akb-tried")).length === (want ? 1 : 0), `wizard, ${name}: ${want ? "says it worked for 2" : "says nothing"}`);
    }
  } finally { await browser.close(); server.close(); }
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})();
