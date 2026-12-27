// NuPhy Air75 HE, no case opening (beta), end to end in the program with the
// pretend keyboard (app/fake_nuphy.mjs, app/nuphyui.mjs):
//  A. Soul build not bundled yet: the box explains the way back first, saves
//     what can be read, and says "not built yet" (Install stays off).
//  B. With a Soul build: keep a stock file, save the identity, install from
//     the stock firmware (9-byte report -> 19F5:6F10 -> ERASE/PROGRAM/VERIFY/
//     END/SUCCESS), Soul starts; back-to-stock text; back in update mode the
//     kept stock file goes back on, byte for byte.
//  C. Refusals: an Air60 HE stock file, a file reaching the marker sector, a
//     Soul file with another identity block; and the packet guard (below
//     0x08005000, marker sector, identity block, ERASE with settings).
//  D. A DrunkDeer on 19F5 (FB3E) and an Air60 HE (FEE0) are not taken for an
//     Air75 HE: nothing sent, no install.
//  F. Another Soul keyboard next to it is not "Soul is on".
//  E. A browser tab (no Windows program): the update-mode device needs an OK.
// usage: PORT=8768 node nuphy_ui.cjs   (app served on 127.0.0.1:$PORT by app/run.py)
const SOUL_V = /SOUL_KEYCHRON_VERSION = "([\d.]+)"/.exec(require("fs").readFileSync(require("path").join(__dirname, "../keychron_models.mjs"), "utf8"))[1];   // the version on the buttons
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/?boxes`;
const SOUL = "firmware/nuphy/Soul-NuPhy-Air75HE-v2.15.bin";

const mock = ({ desktop, extra, grantNeeded }) => {
  const L = { connect: [], disconnect: [] };
  const hid = [];
  window.__granted = !grantNeeded;
  const add = (d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); };
  const drop = (d) => { const i = hid.indexOf(d); if (i >= 0) { hid.splice(i, 1); L.disconnect.forEach((f) => f({ device: d })); } };
  const visible = () => hid.filter((d) => window.__granted || d.productId !== 0x6f10);
  Object.defineProperty(navigator, "hid", { value: {
    getDevices: async () => visible(),
    requestDevice: async ({ filters }) => { window.__asked = filters; window.__granted = true; return hid.filter((d) => filters.some((f) => d.vendorId === f.vendorId && (f.productId == null || d.productId === f.productId))); },
    addEventListener: (t, f) => L[t] && L[t].push(f),
  } });
  window.confirm = () => true;
  window.__saved = [];
  if (desktop) window.soulDesktop = {
    readBundled: async (rel) => { const r = await fetch("/" + rel); if (!r.ok) throw new Error("ENOENT " + rel); return new Uint8Array(await r.arrayBuffer()); },
    saveSettings: async (name, text) => { window.__saved.push({ name, text }); return "C:\\Users\\you\\Documents\\Soul HE\\settings-backup\\" + name; },
    saveFirmware: async (kind, name, bytes) => { window.__saved.push({ kind, name, size: bytes.length }); return "C:\\Users\\you\\Documents\\Soul HE\\stock-backup\\" + name; },
    saveInfo: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.__ready = (async () => {
    const F = await import("/fake_nuphy.mjs");
    const { fakeKeyboard } = await import("/fake.mjs");
    const soulImage = F.makeSoulImage();
    const kb = F.fakeNuphy({
      plug: add, unplug: drop, soulImage,
      onApp: async (kind) => {
        if (kind !== "soul" || extra === "gone") return null;
        const fk = fakeKeyboard();
        return new F.FakeHid(0x1209, 0x0001, "Soul NuPhy", [[0xffab, 1]], async (d, q) => d.reply(await fk(q)));
      },
    });
    window.__kb = kb; window.__F = F; window.__add = add; window.__drop = drop; window.__hid = hid;
    if (extra === "drunkdeer") add(new F.FakeHid(0x19f5, 0xfb3e, "DrunkDeer A75 Ultra", [[0xff00, 1], [1, 0]], (d, p) => { (window.__dd ||= []).push([...p.subarray(0, 4)]); }));
    else if (extra === "air60") add(new F.FakeHid(0x19f5, 0xfee0, "NuPhy Air60 HE", [[1, 0]], (d, p) => { (window.__dd ||= []).push([...p.subarray(0, 4)]); }));
    else if (extra === "update") kb.plugUpdate();
    else kb.plugNormal();
    // another Soul keyboard, there all along; the Air75 HE never starts
    if (extra === "gone") add(new F.FakeHid(0x1209, 0x0001, "Soul 68 HE", [[0xffab, 1]], () => {}));
  })();
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const F = await import("../fake_nuphy.mjs");
  const soulImg = Buffer.from(F.makeSoulImage());
  const stockImg = Buffer.from(F.makeStockImage());
  const air60Img = Buffer.from(F.makeStockImage([0xf5, 0x19, 0xe0, 0xfe, 0x20, 0x01, 0xf5, 0x08]));
  const otherIdSoul = Buffer.from(F.makeSoulImage({ identity: [0xf5, 0x19, 0x20, 0x61, 0x10, 0x02, 0xf5, 0x08] }));
  const b = await chromium.launch();
  const page = async (opts, soulBytes = null) => {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    p.errs = [];
    p.on("pageerror", (e) => p.errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
    // No soulBytes: act as if the program had no Soul build bundled (the real one now is)
    await p.route("**/" + SOUL, (r) => soulBytes ? r.fulfill({ status: 200, contentType: "application/octet-stream", body: soulBytes }) : r.fulfill({ status: 404, body: "" }));
    await p.addInitScript(mock, { desktop: true, ...opts });
    await p.goto(URL);
    await p.evaluate(() => window.__ready);
    return p;
  };
  const text = async (p, sel) => (await p.textContent(sel)).replace(/\s+/g, " ");
  const msg = async (p, re, timeout = 120000) => {
    try { await p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#nuphymsg")?.textContent || ""), re.source, { timeout }); }
    catch (e) {
      console.log("WAITED FOR", re.source, "\nBOX:", await p.evaluate(() => document.querySelector("#nuphybox")?.textContent.replace(/\s+/g, " ")),
        "\nLOG:", await p.evaluate(() => JSON.stringify([window.__kb?.log, window.__kb?.bad])), "\nERRS:", JSON.stringify(p.errs));
      throw e;
    }
  };
  const choose = async (p, button, name, buffer) => {
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click(`#nuphycard button:has-text("${button}")`)]);
    await fc.setFiles({ name, mimeType: "application/octet-stream", buffer });
  };

  // A. Soul build not bundled
  {
    const p = await page({});
    await p.waitForSelector("#nuphycard");
    const card = await text(p, "#nuphycard");
    const order = await p.evaluate(() => { const c = document.querySelector("#nuphycard"); const w = c.querySelector("#nuphyway"), r = c.querySelector(".row"); return !!(w.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING); });
    ok(/The way back, first/.test(card) && /NuPhy's own updater/.test(card) && /LOVECHEN\/nuphy-firmware/.test(card) && order, "the way back is explained first (NuPhy's updater, LOVECHEN archive), above the buttons");
    ok(await p.evaluate(() => !!document.querySelector('#nuphyway a[href="https://github.com/LOVECHEN/nuphy-firmware/releases/tag/official-air75-he"]')), "links the Air75 HE stock files");
    ok(/not built yet/.test(card) && await p.isDisabled(`#nuphycard button:has-text("Install Soul NuPhy Air75 HE ${SOUL_V}")`), "Soul build missing: says not built yet, Install off");
    await p.waitForSelector("#devs .dev");   // the box and the list are drawn each on their own
    const dev = await text(p, "#devs");
    ok(/NuPhy Air75 HE/.test(dev) && /Artery AT32F405/.test(dev) && /Beta, no case opening/.test(dev), "the keyboard card: Air75 HE, AT32F405, no case opening (beta)");
    ok(/Supported with no case opening \(beta\): Soul goes on through NuPhy's own update mode/.test(dev) && !/key finder learns/.test(dev), "the keyboard card's status line is NuPhy's (not the Soul AT32 key-finder line)");
    await p.click('#nuphycard button:has-text("1. Save what can be read")');
    await msg(p, /Saved what can be read/);
    const saved = await p.evaluate(() => window.__saved);
    const rec = JSON.parse(saved.find((s) => /identity/.test(s.name)).text);
    ok(rec.usb === "19F5:6120" && rec.identityBlock === "F5 19 20 61 10 01 F5 08" && rec.interfaces.length === 2, "identity saved (USB IDs, HID interfaces, identity block) in Documents");
    ok((await p.evaluate(() => window.__kb.log)).length === 0, "nothing was sent to the keyboard to save it");
    ok(await p.isDisabled(`#nuphycard button:has-text("Install Soul NuPhy Air75 HE ${SOUL_V}")`), "Install still off without the Soul build");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-nuphy-notbuilt.png" });
    ok(p.errs.length === 0, "A: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // B. Install and the way back
  {
    const p = await page({}, soulImg);
    await p.waitForSelector("#nuphycard");
    ok(!/not built yet/.test(await text(p, "#nuphycard")), "with the Soul build bundled the box does not say not built yet");
    ok(await p.isDisabled(`#nuphycard button:has-text("2. Install Soul NuPhy Air75 HE ${SOUL_V} (beta)")`), "Install locked before the way back is ticked and the identity saved");
    await choose(p, "Keep a NuPhy stock file", "Air75HE_APP_V110.bin", stockImg);
    await msg(p, /Kept the stock file Air75HE_APP_V110\.bin/);
    await p.click('#nuphycard button:has-text("1. Save what can be read")');
    await msg(p, /Saved what can be read/);
    ok(await p.isDisabled('#nuphycard button:has-text("2. Install")'), "still locked until 'I know the way back' is ticked");
    await p.check("#nuphyack");
    await p.waitForSelector(`#nuphycard button:has-text("2. Install Soul NuPhy Air75 HE ${SOUL_V} (beta)"):not([disabled])`);
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-nuphy-ready.png" });
    await p.click(`#nuphycard button:has-text("2. Install Soul NuPhy Air75 HE ${SOUL_V} (beta)")`);
    await msg(p, /is on, with no case opening/);
    const kb = await p.evaluate(() => ({ log: window.__kb.log, bad: window.__kb.bad, sent: [...new Set(window.__kb.sent)], untouched: window.__kb.untouched() }));
    ok(kb.log.join() === "stock-report:550600020100000001,enter,erase,end,success,app:soul", "stock -> 9-byte report -> update mode -> erase, write, verify, end, success -> Soul: " + kb.log.join());
    ok(kb.bad.length === 0 && kb.untouched, "nothing below 0x08005000 or in the marker sector written; identity unchanged; no settings erase");
    ok(kb.sent.every((c) => c >= 0x80 && c <= 0x84), "only the documented bootloader commands were sent");
    ok(await p.evaluate(() => { const m = window.__kb.mem, s = window.__F.makeSoulImage(); for (let i = 0; i < s.length; i++) if (m[0x5000 + i] !== s[i]) return false; return true; }), "the Soul image is at 0x08005000, byte for byte (verified by the bootloader too)");
    await p.waitForFunction(() => /is on the Air75 HE \(beta\)/.test(document.querySelector("#nuphycard")?.textContent || ""));
    const card = await text(p, "#nuphycard");
    ok(/Back to stock: restart it in NuPhy's update mode, then NuPhy's updater with the stock file/.test(card) && /From Soul: restart the keyboard in NuPhy's update mode/.test(card), "Soul on: back-to-stock text");
    await (await p.$("#home")).screenshot({ path: "/tmp/ui-nuphy-soul.png" });
    // Soul restarts in NuPhy's update mode (its own button, pretend here)
    await p.evaluate(() => { for (const d of window.__hid.filter((x) => x.vendorId === 0x1209)) window.__drop(d); window.__kb.mem.fill(0xff, 0x20800, 0x21000); window.__kb.plugUpdate(); });
    await p.waitForSelector('#nuphycard button:has-text("Put the stock firmware back (NuPhy-Air75HE-stock-Air75HE_APP_V110.bin)")');
    ok(/NuPhy's update mode/.test(await text(p, "#nuphycard .st")), "update mode: the box says so");
    await p.waitForFunction(() => /It is in NuPhy's update mode\. Supported with no case opening \(beta\)/.test(document.querySelector("#devs").textContent));
    ok(true, "update mode: the keyboard card says NuPhy's update mode");
    await p.click('#nuphycard button:has-text("Put the stock firmware back")');
    await msg(p, /stock NuPhy firmware is back/);
    const kb2 = await p.evaluate(() => ({ log: window.__kb.log, bad: window.__kb.bad, untouched: window.__kb.untouched() }));
    ok(kb2.log.slice(-4).join() === "erase,end,success,app:stock" && kb2.bad.length === 0 && kb2.untouched, "the kept stock file went back through the same update mode; the stock keyboard started");
    ok(await p.evaluate(() => { const m = window.__kb.mem, s = window.__F.makeStockImage(); for (let i = 0; i < s.length; i++) if (m[0x5000 + i] !== s[i]) return false; return true; }), "the stock image is back at 0x08005000, byte for byte");
    ok(await p.evaluate(() => window.__saved.some((s) => s.kind === "stock" && s.size === 0x26fd8)), "the stock file was also kept in Documents");
    ok(p.errs.length === 0, "B: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // C. Refusals
  {
    const p = await page({ extra: "update" }, otherIdSoul);
    await p.waitForSelector("#nuphycard");
    await p.check("#nuphyack");
    await p.waitForSelector(`#nuphycard button:has-text("Install Soul NuPhy Air75 HE ${SOUL_V} (beta)"):not([disabled])`);
    await p.click(`#nuphycard button:has-text("Install Soul NuPhy Air75 HE ${SOUL_V} (beta)")`);
    await msg(p, /identity block/);
    ok((await p.evaluate(() => window.__kb.sent.length)) === 0, "a Soul file with another identity block: refused, nothing sent");
    await choose(p, "Put a NuPhy stock file on", "Air60HE_APP_V120.bin", air60Img);
    await msg(p, /not this keyboard's/);
    ok((await p.evaluate(() => window.__kb.sent.length)) === 0, "an Air60 HE stock file: refused, nothing sent");
    const big = Buffer.alloc(0x3a804, 0); stockImg.copy(big);
    await choose(p, "Put a NuPhy stock file on", "big.bin", big);
    await msg(p, /marker sector/);
    ok((await p.evaluate(() => window.__kb.sent.length)) === 0, "a file reaching the marker sector (0x0803F800): refused, nothing sent");
    const g = await p.evaluate(async () => {
      const N = await import("/nuphy.mjs");
      const t = (f) => { try { f(); return "sent"; } catch (e) { return e.message; } };
      const P = (off, data) => N.packet(N.CMD.PROGRAM, off, Uint8Array.from(data));
      const e2 = N.packet(N.CMD.ERASE); e2[6] = 2;
      const odd = new Uint8Array(64); odd[0] = 0x86;
      return {
        below: t(() => N.guardPacket(P(0xffffb000, new Array(32).fill(0)))),         // 0x08000000
        marker: t(() => N.guardPacket(P(0x3a800, [0xbc, 0xfa, 0, 0]))),             // 0x0803F800
        ident: t(() => N.guardPacket(P(0x1b000, [0xf5, 0x19, 0xe0, 0xfe, 0x20, 0x01, 0xf5, 0x08]))),
        flag: t(() => N.guardPacket(P(0x1b800, [0x51, 0xff, 0xff, 0xff]))),
        erase: t(() => N.guardPacket(e2)), odd: t(() => N.guardPacket(odd)),
        fine: t(() => N.guardPacket(P(0x1000, new Array(32).fill(1)))),
      };
    });
    ok(/outside 0x08005000/.test(g.below) && /marker sector/.test(g.marker), "packet guard: writes below 0x08005000 and into the marker sector refused");
    ok(/identity block/.test(g.ident) && /update mode/.test(g.flag) && /settings/.test(g.erase) && /not known/.test(g.odd) && g.fine === "sent", "packet guard: identity block, flag bit, ERASE with settings, unknown command refused; a normal write passes");
    ok(p.errs.length === 0, "C: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // D. Other boards on 19F5
  for (const [extra, re, what] of [["drunkdeer", /DrunkDeer keyboard \(on NuPhy's USB vendor ID\)/, "DrunkDeer 19F5:FB3E"], ["air60", /NuPhy Air60 HE/, "NuPhy Air60 HE 19F5:FEE0"]]) {
    const p = await page({ extra }, soulImg);
    await p.waitForFunction(() => document.querySelector("#devs .dev"));
    await p.waitForTimeout(800);
    const dev = await text(p, "#devs");
    ok(re.test(dev) && (extra === "drunkdeer" ? /not known/.test(dev) && /Not tried on a real one yet: Soul HE can learn the way/.test(dev) : /Artery AT32F405/.test(dev) && /Soul has no version for this chip or board yet/.test(dev)), `${what}: listed as ${extra === "drunkdeer" ? "research, chip not known" : "later"}`);
    ok((await p.evaluate(() => document.querySelector("#nuphybox").innerHTML)) === "" && !(await p.evaluate(() => window.__dd)), `${what}: not taken for an Air75 HE (no NuPhy box, nothing sent)`);
    ok(p.errs.length === 0, `${what}: no page errors ` + JSON.stringify(p.errs));
    await p.close();
  }

  // E. A browser tab: the update-mode device needs the user's OK
  {
    const p = await page({ desktop: false, grantNeeded: true }, soulImg);
    await p.waitForSelector("#nuphycard");
    page.download = p.waitForEvent("download");
    await p.click('#nuphycard button:has-text("1. Save what can be read")');
    const dl = await page.download;
    ok(/nuphy-air75he-identity-.*\.json/.test(dl.suggestedFilename()), "browser: the identity is downloaded as a file");
    await p.check("#nuphyack");
    await p.click(`#nuphycard button:has-text("2. Install Soul NuPhy Air75 HE ${SOUL_V} (beta)")`);
    await p.waitForSelector('#nuphyallow button:has-text("Allow the keyboard in update mode")', { timeout: 60000 });
    await p.click('#nuphyallow button:has-text("Allow the keyboard in update mode")');
    await msg(p, /is on, with no case opening/);
    ok(await p.evaluate(() => JSON.stringify(window.__asked) === JSON.stringify([{ vendorId: 0x19f5, productId: 0x6f10 }])), "browser: asked for 19F5:6F10 only, then installed");
    ok(await p.evaluate(() => window.__kb.bad.length === 0 && window.__kb.untouched()), "browser: protected areas untouched");
    ok(p.errs.length === 0, "E: no page errors " + JSON.stringify(p.errs));
    await p.close();
  }

  // F. Another Soul keyboard is plugged in, and the Air75 HE does not start
  {
    const p = await page({ extra: "gone" }, soulImg);
    await p.waitForSelector("#nuphycard");
    await p.click('#nuphycard button:has-text("1. Save what can be read")');
    await msg(p, /Saved what can be read/);
    await p.check("#nuphyack");
    await p.click('#nuphycard button:has-text("2. Install")');
    await msg(p, /is on, with no case opening|If Soul does not show up/);
    ok(/If Soul does not show up/.test(await text(p, "#nuphymsg")), "the other Soul keyboard is not taken for the one that was written");
    await p.close();
  }
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
