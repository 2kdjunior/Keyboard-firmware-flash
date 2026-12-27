// "A key presses by itself?" (deskcheck.mjs, Test > Check keys) with the
// pretend keyboard; window.pretendDesk plays the desk. Healthy, a stuck key
// (with Recalibrate), a desk that moves a group, a touched key, the saved
// report, unplugged half way, and no scrolling at 1280x860.
// usage: node deskcheck_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const fs = require("node:fs");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html";

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL);
  await page.click("#pretend");
  await page.waitForSelector("#onnow .onbox", { state: "attached" });
  await page.waitForFunction(() => /Soul firmware/.test(document.querySelector("#devfw").textContent));
  await page.click('.tabs button[data-tab="live"]');
  await page.click('.subtabs button[data-tab="check"]');
  await page.waitForSelector("#deskgo:not([disabled])");
  const tall = () => page.$eval(".app", (e) => e.scrollHeight - e.clientHeight);
  ok((await tall()) <= 0, `Check keys fits 1280x860 (${await tall()} px over)`);
  await page.screenshot({ path: "/tmp/v31-desk-idle.png" });

  const set = (d) => page.evaluate((d) => { window.pretendDesk = d; }, d);
  const text = () => page.$eval("#deskbox", (e) => e.innerText);
  const marked = (c) => page.$$eval(`#kb .k.mk-${c}`, (es) => es.length);
  const slideStep = () => page.waitForFunction(() => /Slide the keyboard slowly over your desk, hands off the keys/.test(document.querySelector("#deskbox").innerText), null, { timeout: 15000 });
  const result = () => page.waitForSelector("#deskagain", { timeout: 20000 });
  const report = async () => {
    await page.click("#deskclose");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#testreport")]);
    return fs.readFileSync(await dl.path(), "utf8");
  };

  // Healthy
  await page.click("#deskgo");
  ok(/Take your hands off the keyboard/.test(await text()), "step 1: hands off");
  await slideStep(); ok(true, "step 2: slide it over the desk");
  await result();
  ok(/Looks fine/.test(await text()) && !(await page.$("#deskrecal")), "healthy: looks fine, no Recalibrate");
  ok((await marked("ok")) === 68 && (await marked("bad")) === 0, "picture: all 68 green");
  ok(/5\. Does a key press by itself[\s\S]*Looks fine/.test(await report()), "report: fine");

  // Stuck key
  await set({ shift: { 20: 120 } });
  await page.click("#deskgo"); await result();
  ok(/reads wrong even here/.test(await text()) && (await marked("bad")) === 1, "stuck key named and marked");
  await page.screenshot({ path: "/tmp/v31-desk.png" });
  ok((await tall()) <= 0, `result fits (${await tall()} px over)`);
  // not with a finger on another key
  await set({ shift: { 20: 120, 40: 500 } });
  await page.click("#deskrecal");
  await page.waitForFunction(() => /Not recalibrated/.test(document.querySelector("#status").innerText), null, { timeout: 10000 });
  ok(true, "Recalibrate refused while another key is down");
  await set({ shift: { 20: 120 } });
  await page.click("#deskrecal");
  await page.waitForFunction(() => /Recalibrated\. Now check again/.test(document.querySelector("#status").innerText), null, { timeout: 10000 });
  ok(!(await page.$("#deskrecal")) && /Check my keys/.test(await text()), "recalibrated; says to run Check my keys");
  const rep = await report();
  ok(/reads wrong even here/.test(rep) && /read pressed with hands off/.test(rep), "report: stuck key with its numbers");

  // Desk moves a group
  await set(null);
  await page.click("#deskgo"); await slideStep();
  await set({ shift: { 1: 60, 2: -45, 3: 70, 15: 35 } });
  await result();
  ok(/your desk moves these keys/.test(await text()) && (await marked("some")) === 4, "desk: 4 keys named and marked");
  await page.screenshot({ path: "/tmp/v31-desk-group.png" });

  // Touched while sliding
  await set(null);
  await page.click("#deskagain"); await slideStep();
  await set({ shift: { 7: 600 } });
  await result();
  ok(/a person touched this key/.test(await text()) && (await marked("part")) === 1, "touched: try again");
  await page.click("#deskclose");
  ok((await marked("part")) === 0 && !!(await page.$("#calgo")), "Close: the other checks are back");

  // Unplugged half way
  await set(null);
  await page.click("#deskgo"); await slideStep();
  await set({ gone: true });
  await page.waitForFunction(() => /The key check stopped: the keyboard went away/.test(document.querySelector("#status").innerText), null, { timeout: 15000 });
  ok((await text()) === "", "unplugged half way: stopped, nothing left open");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" / ") : ""));

  await browser.close();
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
