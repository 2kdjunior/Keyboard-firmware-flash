// Serve app/ on localhost, then run this script with Playwright.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  try {
    for (const legacy of [true, false]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("dialog", d => d.accept());
      page.setDefaultTimeout(8000);
      await page.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/index.html" + (legacy ? "?pretend=2.10" : ""));
      await page.click("#pretend");
      await page.click('[data-tab="print"]');
      await page.waitForSelector("#kpstart:enabled");
      assert.equal(await page.isVisible("#gapopt"), !legacy);
      if (!legacy) {
        await page.check("#gapopt");
        await page.click("#kpstart");
        await page.waitForSelector("#kpstop:enabled");
        assert.equal(await page.isChecked("#gapopt"), false);
        await page.waitForFunction(() => document.querySelector("#kptime").textContent >= "0:02");
        await page.click("#kpstop");
        await page.waitForSelector("#gapresults");
        const text = await page.textContent("#gapresults");
        assert.match(text, /D → A: 5 ms/);
        assert.match(text, /A → D: 40 ms/);
        await page.click("#kpstart");
        await page.waitForSelector("#gapresults", { state: "hidden" });
        await page.click("#kpstop");
        await page.waitForSelector("#kpstop:disabled");
        assert.equal(await page.isVisible("#gapresults"), false);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log("Key Print direction UI passed on current and legacy pretend boards");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
