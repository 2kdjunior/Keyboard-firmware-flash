const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const url = "http://127.0.0.1:" + (process.env.PORT || 8887) + "/index.html";
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || "/usr/bin/chromium"});
  try {
    const page = await browser.newPage({acceptDownloads:true});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    async function open(query) {
      await page.goto(url + query);
      await page.click("#pretend");
      await page.click('button[data-tab="live"]');
    }
    await open("");
    await page.locator("#rawtrace-panel").waitFor({state:"visible"});
    await page.selectOption("#rawtrace-key","12");
    await page.selectOption("#rawtrace-edge","0");
    await page.click("#rawtrace-arm");
    await page.waitForFunction(() => /armed/i.test(document.querySelector("#rawtrace-status").textContent));
    await page.click("#rawtrace-freeze");
    await page.waitForFunction(() => /frozen/i.test(document.querySelector("#rawtrace-status").textContent));
    await page.click("#rawtrace-read");
    await page.waitForFunction(() => document.querySelector("#rawtrace-table tbody tr") !== null);
    const download = page.waitForEvent("download");
    await page.click("#rawtrace-export");
    const csv = await fs.readFile(await (await download).path(),"utf8");
    assert.match(csv,/rawTravel,travel,flags/);
    assert.match(csv,/\r?\n\d+,12,0,0,0,/);
    await page.click("#rawtrace-clear");
    await page.waitForFunction(() => !document.querySelector("#rawtrace-table tbody tr") &&
      /off/i.test(document.querySelector("#rawtrace-status").textContent));
    await page.selectOption("#rawtrace-key","17");
    await page.selectOption("#rawtrace-edge","1");
    await page.click("#rawtrace-arm");
    await page.waitForFunction(() => /frozen/i.test(document.querySelector("#rawtrace-status").textContent));
    await page.click("#rawtrace-read");
    await page.waitForFunction(() => document.querySelectorAll("#rawtrace-table tbody tr").length === 128);
    assert.match(await page.textContent("#rawtrace-summary"), /Press at sample 96/);
    assert.match(await page.locator("#rawtrace-table tbody tr").nth(96).textContent(), /trigger/);
    await open("?pretend=2.11");
    await page.waitForFunction(() => document.querySelector("#rawtrace-panel")?.offsetParent == null);
    assert.deepEqual(errors,[]);
    console.log("Raw trace UI capture, CSV and legacy checks passed");
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode = 1;});
