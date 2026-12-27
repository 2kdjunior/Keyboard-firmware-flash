// A redraw that comes late: a box (or the list of keyboards) asked which
// keyboards there are before this one was plugged in, and hears it only after
// a newer redraw has drawn the keyboard. It must not take the card away again,
// and the list must not show a keyboard twice.
// usage: PORT=8768 node boxes_redraw_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;

const mock = () => {
  const L = { connect: [], disconnect: [] };
  window.__hid = [];
  window.__hold = null;   // the next one who asks waits for this
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => { const now = window.__hid.slice(), h = window.__hold; window.__hold = null; if (h) await h; return now; },
    requestDevice: async () => window.__hid.slice(),
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.__dev = (vendorId, productId, cols) => ({ vendorId, productId, productName: "Keyboard", opened: false,
    collections: cols.map(([usagePage, usage]) => ({ usagePage, usage, outputReports: [{ reportId: 0, items: [{ reportCount: 64, reportSize: 8 }] }], inputReports: [], featureReports: [] })),
    async open() { this.opened = true; }, async close() { this.opened = false; }, addEventListener() {}, removeEventListener() {},
    async sendReport() { throw new Error("busy"); }, async sendFeatureReport() { throw new Error("busy"); }, async receiveFeatureReport() { throw new Error("busy"); } });
  // before: asked with nothing plugged in, answered last
  window.__late = async (render, dev, drawn = async () => {}) => {
    let go; window.__hid = []; window.__hold = new Promise((r) => { go = r; });
    const old = render();
    for (let t = 0; window.__hold && t < 200; t++) await new Promise((r) => setTimeout(r, 10));
    window.__hid = [dev];
    await render(); await drawn(); go(); await old; await new Promise((r) => setTimeout(r, 50));
  };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(mock);
  await p.goto(`http://127.0.0.1:${PORT}/?boxes`);
  await p.evaluate(async () => { const m = await import("/lazyboxes.mjs"); while (!m.boxesLoaded()) await new Promise((r) => setTimeout(r, 20)); await m.loadBoxes(); });
  for (const [name, box, file, fn, dev] of [
    ["NuPhy", "nuphybox", "/nuphyui.mjs", "renderNuphy", [0x19f5, 0x6120, [[1, 6], [1, 0]]]],
    ["Witmod", "w669box", "/w669ui.mjs", "renderW669", [0x2e3c, 0xc365, [[1, 6]]]],
    ["Sonix", "sonixbox", "/sonixui.mjs", "renderSonix", [0x0c45, 0x80a2, [[1, 6]]]],
    ["Luminkey", "nationsbox", "/nationsui.mjs", "renderNations", null],
    ["Its settings", "stockcfgbox", "/stockcfgui.mjs", "renderStockcfg", [0x352d, 0x2383, [[0xff00, 0]]]],
    ["Wooting", "wootingbox", null, null, [0x31e3, 0x1400, [[0xff55, 1]]]],
  ]) {
    const html = await p.evaluate(async ({ box, file, fn, dev }) => {
      const N = await import("/nations.mjs");
      const d = window.__dev(...(dev || [N.LUMINKEY_VID, N.MAGGER60_PID, [[1, 0]]]));
      await window.__late(file ? (await import(file))[fn] : window.soulWooting.render, d);
      return document.getElementById(box).innerHTML.length;
    }, { box, file, fn, dev });
    ok(html > 0, `${name}: the box stays when an older redraw comes late`);
  }
  // The list on Home
  const cards = await p.evaluate(async () => {
    const devs = document.getElementById("devs"), press = async () => { document.getElementById("scan").click(); };
    await window.__late(press, window.__dev(0x0c45, 0x80a2, [[1, 6]]), async () => { for (let t = 0; !devs.querySelector(".dev") && t < 200; t++) await new Promise((r) => setTimeout(r, 10)); });
    await new Promise((r) => setTimeout(r, 300));
    return devs.querySelectorAll(".dev").length;
  });
  ok(cards === 1, `Home: one card for the one keyboard when an older look comes late (${cards})`);
  ok(errs.length === 0, "no page errors " + errs.join(" | "));
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
