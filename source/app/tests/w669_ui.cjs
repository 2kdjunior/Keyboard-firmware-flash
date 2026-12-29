// Witmod W669 box (app/w669ui.mjs), end to end in the program with the
// pretend keyboard (app/fake_w669.mjs):
//  A. Soul build not bundled: the way back first; keep the stock file from a
//     pretend AULA updater (.exe, read as data); Install stays off.
//  B. With a Soul build: Install is locked until the stock file is kept and
//     the way back ticked; install through 2E3C:2F00 (the owner "holds the
//     boot keys": the test plugs the update mode), Soul starts with the
//     stock info block; back to stock from Soul (LEAVE 1 -> update mode ->
//     the kept stock program), byte for byte; only the one write packet sent.
//  C. An updater with no W669 program: refused, nothing kept, nothing sent.
//  D. Another Soul keyboard next to it is not "Soul is on".
// usage: PORT=8743 node w669_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;
const { file } = require("./at32_setup.cjs");
const SETUP = "firmware/soul-at32/" + file("w669", "setup");
const SOUL = "firmware/soul-at32/Soul-AT32-W669-v1.22.0.bin";

const mock = () => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  const add = (d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); };
  const drop = (d) => { const i = hid.indexOf(d); if (i >= 0) { hid.splice(i, 1); L.disconnect.forEach((f) => f({ device: d })); } };
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => hid.slice(),
    requestDevice: async ({ filters }) => hid.filter((d) => filters.some((f) => d.vendorId === f.vendorId && (f.productId == null || d.productId === f.productId))),
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__saved = [];
  window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT " + rel); return new Uint8Array(await r.arrayBuffer()); },
    saveSettings: async (name, text) => { window.__saved.push({ name, text }); return "C:\\Users\\you\\Documents\\Soul HE\\settings-backup\\" + name; },
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveInfo: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_w669.mjs");
    const stockApp = F.makeStockApp();
    const kb = F.fakeW669({
      plug: add, unplug: drop, stockApp,
      onApp: async (kind) => {
        if (kind === "soul") {
          if (window.__gone) return null;
          const d = new F.FakeHid(0x1209, 0x0001, "Soul AT32", [{ usagePage: 0xffab, usage: 1 }], async (dev, q) => {
            (window.__soulCmds ||= []).push([...q.subarray(0, 2)]);
            if (q[0] === 0xd7) { drop(dev); if (q[1] === 1) window.__kb.mem.fill(0xff, 0x10000, 0x10800); window.__kb.plugUpdate(); }
          });
          return d;
        }
        return new F.FakeHid(0x2e3c, 0xc365, "WIN 68 HE", [{ usagePage: 0xff1b, usage: 0x91 }], async () => { window.__kb.bad.push("stock report"); });
      },
    });
    window.__kb = kb; window.__F = F; window.__add = add; window.__drop = drop; window.__hid = hid; window.__stock = stockApp;
    kb.plugNormal();
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const F = await import("../fake_w669.mjs");
  const exe = Buffer.from(F.makeUpdaterExe(F.makeStockApp()));
  const soulImg = Buffer.from(F.makeSoulImage());
  // The setup file (it finds the keys): another length, so it is told apart on the chip
  const setupImg = Buffer.from(F.makeSoulImage({ length: 0x1a000 }));
  const b = await chromium.launch();
  const page = async (soulBytes = null) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
    await p.route("**/" + SOUL, (r) => soulBytes ? r.fulfill({ status: 200, contentType: "application/octet-stream", body: soulBytes }) : r.fulfill({ status: 404, body: "" }));
    if (soulBytes) await p.route("**/" + SETUP, (r) => r.fulfill({ status: 200, contentType: "application/octet-stream", body: setupImg }));
    else await p.route("**/" + SETUP, (r) => r.fulfill({ status: 404, body: "" }));
    await p.addInitScript(mock);
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    return p;
  };
  const text = async (p, sel) => (await p.textContent(sel)).replace(/\s+/g, " ");
  const msg = async (p, re, timeout = 60000) => {
    try { await p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#w669msg")?.textContent || ""), re.source, { timeout }); }
    catch (e) {
      console.log("WAITED FOR", re.source, "\nBOX:", await p.evaluate(() => document.querySelector("#w669box")?.textContent.replace(/\s+/g, " ")),
        "\nLOG:", await p.evaluate(() => JSON.stringify([window.__kb?.log, window.__kb?.bad])), "\nERRS:", JSON.stringify(p.errs));
      throw e;
    }
  };
  const choose = async (p, button, name, buffer) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click(`#w669card button:has-text("${button}")`)]);
    await fc.setFiles({ name, mimeType: "application/octet-stream", buffer });
  };

  // A. Not bundled
  {
    const p = await page();
    await p.waitForSelector("#w669card");
    const card = await text(p, "#w669card");
    ok(/The way back, first/.test(card) && /S \+ G \+ C|maker's manual/.test(card) && /never runs it/.test(card), "the way back first: boot keys, the updater is only read");
    ok(/not built yet/.test(card) && await p.isDisabled('#w669card button:has-text("2. Install")'), "Soul build missing: not built yet, Install off");
    await p.waitForSelector("#devs .dev");   // the box and the list are drawn each on their own
    const dev = await text(p, "#devs");
    ok(/AULA WIN 60 \/ 68 HE/.test(dev) && /Witmod's own update mode/.test(dev), "the keyboard card: W669, Witmod's update mode");
    await choose(p, "1. Keep the stock file", "GD278CKB_W669KBSI_SI2828HEARGB_V31430.exe", exe);
    await msg(p, /Kept: AULA WIN 68 HE \(standard\), stock firmware V3\.14\.30/);
    ok(/S \+ G \+ C/.test(await text(p, "#w669msg")), "the kept file names its update-mode keys (S + G + C)");
    ok(await p.evaluate(() => window.__saved.some((s) => s.kind === "stock") && window.__saved.some((s) => /\.json$/.test(s.name || ""))), "stock program and its record kept in Documents");
    ok((await p.evaluate(() => window.__kb.sent.length)) === 0, "nothing sent to the keyboard to keep the stock file");
    ok(p.errs.length === 0, "A: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // B. Install and back
  {
    const p = await page(soulImg);
    await p.waitForSelector("#w669card");
    ok(await p.isDisabled('#w669card button:has-text("2. Install")'), "Install locked before the stock file is kept");
    await choose(p, "1. Keep the stock file", "AULA.exe", exe);
    await msg(p, /Kept:/);
    ok(await p.isDisabled('#w669card button:has-text("2. Install")'), "still locked until the way back is ticked");
    await p.check("#w669ack");
    await p.waitForSelector('#w669card button:has-text("2. Install Soul AT32 (W669) 1.22.0 (beta)"):not([disabled])');
    await p.click('#w669card button:has-text("2. Install")');
    await p.waitForFunction(() => /hold S \+ G \+ C/.test(document.querySelector("#w669prog span")?.textContent || ""));
    ok(true, "install asks the owner to replug holding S + G + C");
    await p.evaluate(() => { for (const d of window.__hid.filter((x) => x.productId === 0xc365)) window.__drop(d); window.__kb.plugUpdate(); });
    await msg(p, /is on, with no case opening/);
    const kb = await p.evaluate(() => ({ log: window.__kb.log, bad: window.__kb.bad, untouched: window.__kb.untouched(), sent: window.__kb.sent.map((s) => s[1]) }));
    ok(kb.log.join() === "update-mode,erase,end,app:soul" && kb.bad.length === 0 && kb.untouched, "update mode -> erase, write, end -> Soul; bootloader and identity record untouched: " + kb.log.join());
    ok(kb.sent.every((c) => c === 0x0c), "only the one write packet was sent");
    ok(await p.evaluate(() => { const m = window.__kb.mem; return (m[0x41e4] | (m[0x41e5] << 8) | (m[0x41e6] << 16)) === 0x1a000; }), "a fresh install puts the setup file on: the one with the key finder");
    ok(await p.evaluate(() => { const m = window.__kb.mem; const io = 0x10040; const s = window.__stock, so = 0x1be00; for (let i = 0x50; i < 0x80; i++) if (m[io + i] !== s[so + i]) return false; return String.fromCharCode(...m.subarray(io, io + 9)) === "SOUL,W669"; }),
      "Soul on the chip carries the stock file's info block (boot keys)");
    await p.waitForSelector('#w669card button:has-text("Put the stock firmware back (AULA WIN 68 HE (standard))")');
    await p.click('#w669card button:has-text("Put the stock firmware back")');
    await msg(p, /stock firmware is back/);
    const kb2 = await p.evaluate(() => ({ log: window.__kb.log, bad: window.__kb.bad, untouched: window.__kb.untouched(), cmds: window.__soulCmds }));
    ok(JSON.stringify(kb2.cmds.filter((c) => c[0] === 0xd7)) === "[[215,1]]" && kb2.cmds.every((c) => [0, 0xd7, 0xd8].includes(c[0])) && kb2.log.slice(-4).join() === "update-mode,erase,end,app:stock" && kb2.bad.length === 0 && kb2.untouched,
      "Soul LEAVE 1 -> update mode -> the kept stock program -> the stock keyboard: " + kb2.log.join() + " cmds=" + JSON.stringify(kb2.cmds) + " bad=" + JSON.stringify(kb2.bad) + " untouched=" + kb2.untouched);
    ok(await p.evaluate(() => { const m = window.__kb.mem, s = window.__stock; for (let i = 0; i < s.length; i++) { const a = 0x4000 + i; if (a >= 0x21800 && a < 0x22000) continue; if (m[a] !== s[i]) return false; } return true; }), "the stock program is back at 0x08004000, byte for byte");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-w669.png" });
    ok(p.errs.length === 0, "B: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // C. A file with no W669 program
  {
    const p = await page(soulImg);
    await p.waitForSelector("#w669card");
    await choose(p, "1. Keep the stock file", "other.exe", Buffer.concat([Buffer.from("MZ"), Buffer.alloc(70000, 7)]));
    await msg(p, /No stock firmware for this keyboard in other\.exe/);
    ok(await p.isDisabled('#w669card button:has-text("2. Install")') && (await p.evaluate(() => window.__kb.sent.length)) === 0, "refused: nothing kept, Install off, nothing sent");
    ok(p.errs.length === 0, "C: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // D. Another Soul keyboard is plugged in, and this one does not start
  {
    const p = await page(soulImg);
    await p.waitForSelector("#w669card");
    await choose(p, "1. Keep the stock file", "updater.exe", exe);
    await msg(p, /Kept: /);
    await p.check("#w669ack");
    await p.evaluate(() => { window.__gone = true; window.__add(new window.__F.FakeHid(0x1209, 0x0001, "Soul 68 HE", [{ usagePage: 0xffab, usage: 1 }], async () => {})); });
    await p.click('#w669card button:has-text("2. Install")');
    await p.waitForTimeout(600);
    await p.evaluate(() => window.__kb.plugUpdate());
    await msg(p, /is on, with no case opening|If Soul does not show up/);
    ok(/If Soul does not show up/.test(await p.textContent("#w669msg")), "the other Soul keyboard is not taken for the one that was written");
    await p.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
