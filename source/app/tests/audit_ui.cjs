// The wrong keyboard, on the real page with the pretend keyboards of
// casefree_ui.cjs: another model with the same USB number, another keyboard
// already waiting in update mode, two of them, and a full PC. Nothing may be
// sent in any of them.
// usage: PORT=8812 node audit_ui.cjs     (app served on that port)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const { execFileSync } = require("node:child_process");
const S = require("./at32_setup.cjs");
const src = fs.readFileSync(path.join(__dirname, "casefree_ui.cjs"), "utf8");
const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
// the model it says can change, and a second board in update mode can be plugged in
const world = part("const mock =", "(async () => {").replace("model & 255, model >> 8", "(window.__model ?? model) & 255, (window.__model ?? model) >> 8")
  .replaceAll("add(stock());", "add(stock()); window.__second = () => add(updater());").replace("else add(normal());", "else add(normal()); window.__second = () => add(updater());");
const mock = new Function(`${world}; return mock;`)();
const { ryStock, ryZip } = new Function("execFileSync", `${part("const ryStock =", "// The maker's update packages")}${part("const ryZip =", "const mock =")}; return { ryStock, ryZip };`)(execFileSync);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch();
  const page = async (scenario) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
    p.setDefaultTimeout(30000);
    await p.exposeFunction("__bridge", async () => "");
    await S.serve(p); await p.addInitScript(S.mock);
    await p.addInitScript(mock, { scenario, ml: { files: [S.file("ml2"), S.file("ml2", "setup")] }, ryZipB64: ryZip.toString("base64"), ryStockB64: ryStock.toString("base64"), pkgSliceB64: "" });
    await p.goto(`http://127.0.0.1:${process.env.PORT || 8768}/?boxes`);
    await p.waitForSelector(".dev.casefree");
    return p;
  };
  const say = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#status").textContent), re.source);
  const sent = (p) => p.evaluate(() => window.__log.filter((l) => /to-updater|isp|erase/.test(l)).join() + (window.__wrote ? " wrote" : ""));
  const GO = ".dev.casefree >> text=Install Soul AT32 (no case opening)";
  try {
    const ry = async () => {
      const p = await page("ry");
      await p.click(".dev.casefree button:has-text('Check which model it is')"); await p.locator(".dev.casefree button:has-text('stock firmware')").first().click();
      await say(p, /Saved the stock firmware/); await p.waitForSelector(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])");
      return p;
    };
    let p = await ry();
    await p.evaluate(() => { window.__model = 2247; });
    await p.click(GO); await say(p, /another model now/); ok(await sent(p) === "", `another model behind the same USB number: nothing sent (${await sent(p)})`);
    await p.close(); p = await ry(); await p.evaluate(() => window.__second());
    await p.waitForTimeout(700); await p.locator(GO).first().click(); await say(p, /in update mode\. Unplug it first/); ok(await sent(p) === "", `RongYuan, another one waiting in update mode: nothing sent (${await sent(p)})`);
    await p.close();
    p = await page("ml2");
    await p.evaluate(() => { const s = Storage.prototype.setItem; window.__free = () => { Storage.prototype.setItem = s; }; Storage.prototype.setItem = function (k, v) { if (/cf-stock/.test(k)) throw new Error("full"); return s.call(this, k, v); }; });
    await p.click(".dev.casefree >> text=1. Save the stock firmware"); await say(p, /storage on this PC is full/);
    ok(await p.isDisabled(".dev.casefree >> text=2. Install Soul AT32 (no case opening)"), "no room for the copy: said, and Install stays locked");
    await p.evaluate(() => window.__free()); await p.click(".dev.casefree >> text=1. Save the stock firmware"); await say(p, /Saved the stock firmware/);
    await p.evaluate(() => window.__second()); await p.waitForTimeout(700);
    await p.locator(".dev.casefree button:has-text('Install Soul AT32 (no case opening)'):not([disabled])").first().click(); await say(p, /in update mode\. Unplug it first/);
    ok(await sent(p) === "", `MadLions, another one waiting in update mode: nothing sent (${await sent(p)})`);
    await p.close();
  } catch (e) {
    ok(false, e.message.split("\n")[0]);
    for (const p of b.contexts().flatMap((c) => c.pages())) console.log(await p.evaluate(() => `${document.getElementById("status").textContent} | ${window.__log} | ${[...document.querySelectorAll(".dev.casefree")].map((x) => x.innerText).join(" || ")}`));
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);
})();
