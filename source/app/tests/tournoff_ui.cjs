// Tournament mode is gone (2.26): a keyboard an older program left it on gets
// it switched off when it connects, with a note, once.
// usage: node tournoff_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const open = async (q) => {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.goto(`http://127.0.0.1:${process.env.PORT || 8768}/index.html${q}`);
    await page.click("#pretend");
    await page.waitForSelector("#onnow .onbox", { state: "attached" });
    return page;
  };
  // What the keyboard answers to 0xD5 and what is on Fn + T
  const now = (page) => page.evaluate(async () => {
    const call = async (...b) => [...(await window.pretendKeyboard(Uint8Array.from([...b, ...new Array(64 - b.length).fill(0)])))];
    const info = await call(0xc0), flags = await call(0xd5, 0), prof = await call(0xd5, 2).catch(() => [0, 0]);
    return { info: info[23], flags: flags[1], bits: prof[1] };
  });
  for (const [q, why, bits] of [["?tournament=1", "the switch was on", true], ["?tourprofiles=2", "profile 2 was marked", true], ["?pretend=2.07&tournament=1", "firmware 2.07, the switch was on", false], ["?pretend=2.09&tournament=3", "firmware 2.09, on with SOCD kept", false]]) {
    const page = await open(q);
    const s = await now(page);
    ok(s.info === 0 && s.flags === 0 && (!bits || s.bits === 0), `${why}: off on the keyboard ${JSON.stringify(s)}`);
    ok(await page.isVisible("#tmgone") && /switched off on this keyboard.*SOCD.*work again.*CS2 kicks/.test(await page.textContent("#tmgonetext")), `${why}: the note says what works again`);
    if (process.env.SHOT && q === "?tournament=1") await page.screenshot({ path: process.env.SHOT + "-note.png" });
    await page.click("#tmgoneok");
    ok(await page.isHidden("#tmgone"), "OK closes it");
    ok(!page.errors.length, "no page errors " + page.errors.join(" | "));
    await page.close();
  }
  for (const q of ["", "?tournament=2", "?pretend=2.07", "?pretend=2.10"]) {
    const page = await open(q);
    ok(await page.isHidden("#tmgone") && (await now(page)).flags === 0, `${q || "a new keyboard"}: it was off, no note`);
    ok(!page.errors.length, "no page errors " + page.errors.join(" | "));
    await page.close();
  }
  await browser.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exitCode = fails ? 1 : 0;
})();
