// A keyboard that still has an older Soul on it (2.03 to 2.15) or a newer one
// than this program knows, on this program: whatever its last answer left
// behind (oldsoul.mjs), it is taken for what it is, every page opens, nothing
// it can't do is offered, a change is saved and read back, a backup comes back
// the same, and the update bar says the right thing.
//   PORT=8823 node app/tests/oldsoul_ui.cjs   (app served there); ONLY=2.06,2.07 those; SHOTS=DIR
const fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const NOW = fs.readdirSync(path.join(__dirname, "../firmware")).map((n) => /^Soul68HE-v([\d.]+)\.bin$/.exec(n)).find(Boolean)[1];
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
// Controls and the 2.x they came with; keycodes of Soul's own keys the same
const SINCE = { "#lpon": 6, "#lpshow": 6, "#presetlow": 6, "#nguard": 8, "#btgo": 8, "#lngo": 8, "#calgo": 8, "#mckeymap": 8, "#lvlock": 10, "#evgo": 10, "#usbspeedrate": 10, "#speedcopy": 10,
  "#eguard": 11, "#flooron": 11, "#sfgo": 11, "#csgo": 10, "#swpick": 15, "#adjon": 18, "#savekeys, #presettype": 3, "#rgbsave, #lights select": 3 };
const CODES = { 0xf9: 8, 0xe1: 10, 0xfa: 10, 0xfb: 10, 0xfc: 10, 0xfd: 10, 0xfe: 10, 0xe2: 13, 0xe3: 13, 0xe4: 13, 0xe5: 13 };
const minor = (v) => +v.split(".")[1];

// One Soul keyboard on USB; what its answers left in the buffer: 5s, an old trap
// (byte 25 = 5 is the self-built Soul Instant 68), 1s (every feature byte on) and 2s
const mock = ({ version, left, name }) => {
  const hid = [];
  const ready = (async () => {
    const { oldSoul } = await import("/tests/oldsoul.mjs");
    const tx = window.__kb = oldSoul(version, { left: new Array(64).fill(left) }), was = JSON.parse(sessionStorage.getItem("st") || "null");
    if (was) for (const k of ["act", "soul"]) tx.st[k] = was[k];   // the same keyboard after the program was closed
    window.addEventListener("pagehide", () => sessionStorage.setItem("st", JSON.stringify({ act: tx.st.act, soul: tx.st.soul })));
    const ls = [];
    hid.push({ vendorId: 0x1209, productId: 1, productName: name, opened: false, collections: [{ usagePage: 0xffab, usage: 1 }],
      async open() { this.opened = true; }, async close() { this.opened = false; },
      addEventListener: (t, f) => { if (t === "inputreport") ls.push(f); }, removeEventListener: (t, f) => { if (ls.includes(f)) ls.splice(ls.indexOf(f), 1); },
      async sendReport(id, d) { const r = await tx(new Uint8Array(d)); setTimeout(() => ls.slice().forEach((f) => f({ reportId: 0, data: new DataView(r.buffer) }))); } });
  })();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [], addEventListener() {} } });
  window.soulDesktop = undefined;
  window.confirm = () => true;
};

(async () => {
  const b = await chromium.launch(), only = process.env.ONLY?.split(",");
  for (const [version, left] of [["2.03", 1], ["2.04", 2], ["2.05", 5], ["2.06", 1], ["2.07", 5], ["2.08", 1], ["2.09", 5], ["2.10", 1], ["2.11", 5], ["2.12", 1], ["2.13", 5], ["2.14", 1], ["2.15", 5], ["2.20", 5]]) {
    if (only && !only.includes(version)) continue;
    const cx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }), p = await cx.newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.text())) errs.push(m.text()); });
    await p.addInitScript(mock, { version, left, name: "Soul 68 HE" });
    try {
      const open = async (go) => { await go(); await p.waitForSelector("body.connected", { timeout: 20000 }); await p.waitForTimeout(700); };
      await open(() => p.goto(`http://127.0.0.1:${process.env.PORT || 8823}/?boxes`));
      const text = async (s) => (await p.textContent(s)).replace(/\s+/g, " ").trim();
      const v = minor(version), shown = v < 5 ? "2.04 or older" : v === 5 ? "2.05" : version;
      ok((await text("#devfw")) === `Soul firmware ${shown}` && (await text("#devname")) === "Soul 68 HE", `${version}: it is taken for what it is`, `${await text("#devname")}, ${await text("#devfw")}`);
      const older = v < minor(NOW), bar = await p.isVisible("#updbar");
      ok(bar === older && (!older || (await text("#updtext")).includes(`${NOW} (it has ${shown})`)), `${version}: ${older ? "the update is offered" : "no update is offered"}`, await text("#updtext"));
      if (version === "2.20") {   // going back can lose settings (soul_init starts over at a settings version it doesn't know): never a promise
        const asked = await p.evaluate(async () => {
          const was = window.confirm; let said = "";
          window.confirm = (t) => { said = t; return false; };
          document.querySelector("#scan").click();
          for (let i = 0, b; i < 100 && !said; i++) { await new Promise((r) => setTimeout(r, 50)); b = [...document.querySelectorAll("#devs .dev button")].find((x) => /^Install Soul firmware/.test(x.textContent.trim())); if (b) b.click(); }
          window.confirm = was;
          return `${document.querySelector("#devs .dev .st").textContent} ${said}`;
        });
        ok(/newer than this program's/.test(asked) && /over the newer 2\.20\?/.test(asked) && /check your settings after/.test(asked), `${version}: it is called newer, and going back is no promise about the settings`, asked);
      }

      // every page
      await p.evaluate(() => { window.__kb.log.length = 0; });
      const groups = await p.$$eval(".subtabs", (l) => Object.fromEntries(l.map((g) => [g.dataset.group, [...g.querySelectorAll("[data-tab]")].map((t) => t.dataset.tab)])));
      const seen = [], on = [], dead = [], words = [];
      for (const t of await p.$$eval(".tabs [data-tab]", (l) => l.map((x) => x.dataset.tab))) {
        await p.click(`.tabs [data-tab="${t}"]`);
        for (const s of groups[t] || [t]) {
          if (groups[t]?.length > 1) await p.click(`.subtabs[data-group="${t}"] [data-tab="${s}"]`);
          await p.waitForTimeout(250);
          seen.push(s);
          if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${version}-${s}.png`, fullPage: true });
          const at = await p.evaluate(() => [...document.querySelectorAll("[data-panel]")].filter((e) => e.offsetParent).map((e) => e.innerText).join("\n"));
          for (const id of await p.evaluate((l) => l.filter((q) => [...document.querySelectorAll(q)].some((e) => e.offsetParent && !e.disabled)), Object.keys(SINCE))) on.push(id);
          const bad = /undefined|NaN|\[object|null mm/.exec(at); if (bad) dead.push(`${s}: ${bad[0]}`);
          words.push(...(at.match(/[^\n]*(needs|need)[^\n]*2\.\d\d[^\n]*/gi) || []));
        }
      }
      ok(errs.length === 0 && dead.length === 0, `${version}: ${seen.length} pages open`, [...errs, ...dead].slice(0, 6).join(" | "));
      const wrong = Object.entries(SINCE).filter(([q, n]) => on.includes(q) !== v >= n).map(([q]) => q);
      ok(!wrong.length, `${version}: what it can do is offered, the rest is not`, wrong.join(" "));
      const codes = await p.$$eval("#kc option", (l) => l.map((o) => +o.value)), off = Object.entries(CODES).filter(([c, n]) => codes.includes(+c) !== v >= n).map(([c]) => (+c).toString(16));
      ok(!off.length && codes.length > 150, `${version}: so are the keys only a newer Soul knows`, off.join(" "));
      const stale = [...new Set(words)].filter((w) => !/or newer/.test(w));
      ok(stale.length === 0 && (v < 18 === words.length > 0), `${version}: what needs a newer Soul says "or newer"`, stale.join(" | "));

      // a change is saved, and is there after the program was closed
      await p.click('.tabs [data-tab="keys"]');
      const want = await p.evaluate(async () => {
        document.querySelector('[data-sel="none"]').click();
        document.querySelectorAll("#kb .k")[31].click();
        for (const [id, v] of [["ap", 60], ["itp", 22]]) { const e = document.getElementById(id); e.dataset.exact = "1"; e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }
        document.getElementById("savekeys").click();
        for (let i = 0; i < 100 && !/^Saved/.test(document.getElementById("status").textContent); i++) await new Promise((r) => setTimeout(r, 50));
        const { act, soul, profile } = window.__kb.st;
        return [act[profile][31][0], soul[profile][31][4], document.getElementById("status").textContent];
      });
      ok(want[0] === 60 && want[1] === 22 && /Saved/.test(want[2]), `${version}: a change is saved`, want.join());
      await open(() => p.reload());
      ok((await p.evaluate(() => document.querySelectorAll("#kb .k")[31].innerText)).includes("0.35"), `${version}: and read back`, await p.evaluate(() => document.querySelectorAll("#kb .k")[31].innerText));

      // the whole keyboard into a file and back
      await p.evaluate(() => document.querySelector('.subtabs [data-tab="share"], .subtabs [data-tab="board"]').click());
      const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }), p.evaluate(() => document.getElementById("shall").click())]);
      const file = path.join(require("node:os").tmpdir(), `oldsoul-${process.pid}-${version}.json`); await dl.saveAs(file);
      await p.setInputFiles("#shfile", file);
      await p.waitForFunction(() => document.querySelector("#shpreview").textContent.length > 10, null, { timeout: 15000 });
      ok(/Nothing would change/.test(await text("#shpreview")), `${version}: its own backup matches`, await text("#shpreview")); fs.unlinkSync(file);
      ok(errs.length === 0, `${version}: no page errors at the end`, errs.join(" | "));
    } catch (e) { ok(false, `${version}: ${e.message.split("\n")[0]}`, `${errs.join(" | ")} status: ${await p.textContent("#status").catch(() => "")}`); }
    await cx.close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
