// Lowest point and ghost check (ghostcheck.mjs, Test > Check keys) with the
// pretend keyboard: a pretend finger holds A, Q, Z and S in turn. With 5%
// carry-over (?ghost=5) the result says ghosting, names the key, marks it on
// the picture and saves a report; with none it says "No ghosting"; Cancel
// changes nothing; and it never sends anything but reads.
// usage: node ghostcheck_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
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
// Pages sit in groups: the sidebar opens the group, the inner tab the page
const GROUP = { extras: "socd", bygame: "socd", lowest: "print", practice: "print", home: "board", check: "live", fired: "live" };
const tab = async (page, t) => {
  await page.click(`.tabs button[data-tab="${GROUP[t] || t}"]`);
  if (["socd", "print", "live", "board"].includes(GROUP[t] || t)) await page.click(`.subtabs button[data-tab="${t}"]`);
};
const fold = (page, sel) => page.$eval(sel + " details", (e) => e.textContent);
const text = (page, sel) => page.$eval(sel, (e) => e.innerText);
const statusIs = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#status").innerText), re.source, { timeout: 15000 });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true });

  // 5% carry-over: a ghost on the key read after A
  const page = await open(context, "?ghost=5");
  await tab(page, "check");
  await page.waitForSelector("#gcgo");
  ok(/reads only and changes nothing/.test(await page.textContent("#h-ghost")), "card says it reads only");
  ok(/pretend finger/.test(await page.textContent("#h-ghost")), "pretend keyboard: a pretend finger presses the keys");
  await page.click("#gcgo");
  ok(/Take your hands off the keyboard/.test(await text(page, "#ghostbox")), "step 1: hands off");
  await page.waitForFunction(() => /Press and hold A all the way down/.test(document.querySelector("#ghostbox").innerText), null, { timeout: 15000 });
  ok(true, "step 2: press and hold A");
  await page.waitForFunction(() => /Keep holding A down/.test(document.querySelector("#ghostbox").innerText), null, { timeout: 15000 });
  ok(true, "keep holding A");
  await page.waitForFunction(() => /Now let go of A/.test(document.querySelector("#ghostbox").innerText), null, { timeout: 15000 });
  ok(true, "now let go of A");
  for (const k of ["Q", "Z", "S"]) {
    await page.waitForFunction((k) => new RegExp(`Press and hold ${k} all the way down`).test(document.querySelector("#ghostbox").innerText), k, { timeout: 20000 });
    ok(true, `then ${k}`);
  }
  await page.waitForSelector("#gcsave", { timeout: 40000 });
  const res = await text(page, "#ghostbox");
  ok(/Ghosting found/.test(res), "result: ghosting found");
  const m = res.match(/Holding A moves (\S+) by ([\d.]+) mm \(([\d.]+)% of A's press\)/);
  ok(!!m && Math.abs(parseFloat(m[3]) - 5) <= 0.3, `result in plain words: ${m ? m[0] : res.slice(0, 200)}`);
  ok(/Update the firmware/.test(res) && /Clean Read/.test(res), "says to update the firmware and check again");
  ok(/Most keys can safely go to about \d\.\d\d mm/.test(res), "how low the keys can go");
  const bad = await page.$$eval("#kb .k.mk-bad", (es) => es.map((e) => e.querySelector(".lab").textContent));
  ok(bad.length >= 1 && m && bad.includes(m[1]), `picture marks the ghost key (${bad.join(", ")})`);
  ok((await page.$$eval("#kb .k .sub", (es) => es.filter((e) => /^\d\.\d\d$/.test(e.textContent)).length)) === 68, "picture: 68 keys with a lowest point");
  await statusIs(page, /Ghost check: \d+ keys? showed a ghost/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#gcsave")]);
  const file = await dl.path();
  const rep = fs.readFileSync(file, "utf8");
  ok(/^ghost-check-pretend-\d{4}-\d{2}-\d{2}\.txt$/.test(dl.suggestedFilename()), `report file name ${dl.suggestedFilename()}`);
  ok(/Ghosts found:/.test(rep) && /Holding A moves/.test(rep) && /nothing on the keyboard was changed/.test(rep), "report: ghosts and reads-only");
  ok(rep.split("\n").filter((l) => / mm  noise /.test(l)).length === 68, "report: a line per key");
  await statusIs(page, /Saved the ghost check report/);
  ok(page.errors.length === 0, "no page errors" + (page.errors.length ? ": " + page.errors.join(" / ") : ""));

  // No carry-over: no ghosting
  const p2 = await open(context);
  await tab(p2, "check");
  await p2.click("#gcgo");
  await p2.waitForSelector("#gcsave", { timeout: 60000 });
  const r2 = await text(p2, "#ghostbox");
  ok(/No ghosting\./.test(r2) && !/Ghosting found/.test(r2), "no carry-over: No ghosting");
  ok((await p2.$$("#kb .k.mk-bad")).length === 0, "no key marked");
  await statusIs(p2, /no ghosting found/);

  // Cancel
  await p2.click("#gcagain");
  await p2.waitForSelector("#gccancel");
  await p2.click("#gccancel");
  await statusIs(p2, /Ghost check cancelled. Nothing was changed/);
  ok(!!(await p2.$("#gcgo")) && !!(await p2.$("#gcshow")), "cancel: back to the start, the last result kept");
  ok(p2.errors.length === 0, "no page errors" + (p2.errors.length ? ": " + p2.errors.join(" / ") : ""));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
