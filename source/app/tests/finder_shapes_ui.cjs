// The key finder as the owner of a keyboard Soul has no picture for, on the
// real page with a pretend Soul AT32 keyboard (the real finder code in
// sa_bridge, the pretend RongYuan wiring): an ISO 60 %, a JIS 65 %, a TKL, a
// full size with number pad and a 75 % with a knob. Every key of the shape is
// pressed, saved, and the picture afterwards is the keyboard that was on the
// desk. On the way: a key that doesn't answer, one pressed twice, the wrong
// one, two at once, the cable out half way, Stop, the program closed half way.
// usage: [ONLY=iso60] [SHOTS=dir] node finder_shapes_ui.cjs   (app on 127.0.0.1:$PORT)
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path"), fs = require("node:fs");
const root = path.resolve(__dirname, "../.."), T = path.join(root, "fw/keyboards/soul-at32/tests"), SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const bin = process.env.BRIDGE_BIN || `/tmp/sa_bridge_shapes_${process.pid}`;
execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`, ...["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`), `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);

function bridge() {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] }), waiting = [];
  let buf = "", chain = Promise.resolve();
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); } });
  return { line: (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); }))), close: () => p.stdin.end() };
}

// The keyboard: Soul AT32 on it, whatever the bridge says about its wiring
const mock = () => {
  const L = { connect: [], disconnect: [] }, hid = [];
  const tx = async (out) => { const r = await window.__bridge("C " + [...out].map((b) => b.toString(16).padStart(2, "0")).join("")); return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16))); };
  const drop = (d) => { d.gone = true; hid.splice(hid.indexOf(d), 1); L.disconnect.forEach((f) => f({ device: d })); };
  async function plug(serial = "50524554454E440000000001") {
    const { fakeKeyboard } = await import("/fake.mjs"), { Keyboard } = await import("/protocol.mjs"), { At32Finder } = await import("/at32finder.mjs"), { decodeBlock } = await import("/at32block.mjs");
    const f = new At32Finder(new Keyboard(tx, 110)), info = await f.info();
    let at32 = { numKeys: 110, extra: tx };
    if (info.state === 1) { const b = decodeBlock(await f.readBlock()), no = new Array(b.numKeys).fill(1); at32 = { numKeys: b.numKeys, keymap: [b.keymap[0], b.keymap[1], no, no], pairs: [[b.keys.a, b.keys.d], [b.keys.w, b.keys.s]], extra: tx }; }
    const fk = fakeKeyboard({ at32, serial });
    const d = { vendorId: 0x1209, productId: 1, productName: "Soul AT32 HE", opened: false, collections: [{ usagePage: 0xffab, usage: 1 }], ls: [],
      async open() { this.opened = true; }, async close() { this.opened = false; }, addEventListener(t, f2) { if (t === "inputreport") this.ls.push(f2); }, removeEventListener() {},
      async sendReport(id, data) {
        if (this.gone) throw new DOMException("Failed to write the report.", "NotAllowedError");
        const q = new Uint8Array(data);
        if (q[0] === 1) { await window.__bridge("B"); setTimeout(() => { drop(d); setTimeout(() => plug(serial), 200); }, 30); return; }
        const r = await fk(q), v = new DataView(Uint8Array.from(r).buffer);
        setTimeout(() => this.ls.forEach((g) => g({ data: v, reportId: 0 })), 0);
      } };
    window.__kb = d; hid.push(d); L.connect.forEach((g) => g({ device: d }));
  }
  window.__plug = plug; window.__unplug = () => drop(window.__kb);
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => [], addEventListener: (t, f) => L[t]?.push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => null, addEventListener() {} } });
  window.soulDesktop = { readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()), saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x", saveFirmware: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {} };
  window.confirm = () => true;
  if (!sessionStorage.getItem("off")) plug();
};

(async () => {
  let bad = 0;
  const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) bad++; };
  const { shapeKeys, shapeId, KEYCODE } = await import(path.join(root, "app/at32layouts.mjs"));
  const site = (i) => (i % 14) * 1024 + Math.floor(i / 14) * 16;   // 14 columns, 8 rows
  const b = await chromium.launch(), URL = "http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes";

  async function desk(size = { width: 1180, height: 900 }) {
    const br = bridge(); await br.line("M ry");
    const p = await b.newPage({ viewport: size }); p.setDefaultTimeout(60000);
    p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e)));
    await p.exposeFunction("__bridge", (l) => br.line(l)); await p.addInitScript(mock); await p.goto(URL);
    await p.waitForSelector("#finderbox:not(.hidden) #fstart:not([disabled])");
    const ask = () => p.textContent("#fask"), note = () => p.textContent("#fnote");
    // Keys go down together, and up; until the page has something to say about it
    const press = async (...keys) => {
      await p.evaluate(() => { document.querySelector("#fnote").textContent = "..."; });
      for (let hold = 130; ; hold *= 2) {
        await Promise.all(keys.map((k) => br.line(`P ${site(k)} 100`))); await p.waitForTimeout(hold);
        await Promise.all(keys.map((k) => br.line(`P ${site(k)} 0`)));
        if (await p.waitForFunction(() => document.querySelector("#fnote").textContent !== "...", null, { timeout: 1500 + hold * 4 }).then(() => true, () => false)) return note();
        if (hold > 3000) throw new Error(`key ${keys} not seen`);
      }
    };
    const start = async (shape, enter, name) => { if (await p.$("#fenter")) await p.selectOption("#fenter", enter); await p.selectOption("#fshape", shape); await p.fill("#fname", name); await p.click("#fstart"); await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent)); };
    const finish = async (name) => { await p.click("#ffinish"); await p.waitForSelector("#finderbox", { state: "hidden" }); await p.waitForFunction((n) => document.querySelector("#devname").textContent === n, name); await p.waitForFunction(() => !document.querySelector("#settings").classList.contains("hidden")); };
    // The picture in the settings: what each cap says and where it is, in keys
    const picture = () => p.evaluate(() => [...document.querySelectorAll("#kb .k")].map((k) => ({ t: k.querySelector(".lab").textContent, x: parseFloat(k.style.left) / 52, y: parseFloat(k.style.top), h: parseFloat(k.style.height), w: parseFloat(k.style.width) })));
    const keymap = () => p.evaluate(async () => { const { At32Finder } = await import("/at32finder.mjs"), { Keyboard } = await import("/protocol.mjs"), { decodeBlock } = await import("/at32block.mjs");
      const tx = async (out) => { const r = await window.__bridge("C " + [...out].map((x) => x.toString(16).padStart(2, "0")).join("")); return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16))); };
      const k = decodeBlock(await new At32Finder(new Keyboard(tx, 110)).readBlock()); return { code: k.keymap[0], site: k.keySite }; });
    const shot = async (n) => { if (SHOTS && /page$/.test(n)) { await p.click('.tabs button[data-tab="keys"]'); await p.waitForTimeout(200); } if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
    return { p, br, ask, note, press, start, finish, picture, keymap, shot, end: async () => { ok(!p.errs.length, "no page errors " + p.errs); await p.close(); br.close(); } };
  }
  const want = (id) => !process.env.ONLY || process.env.ONLY === id;
  // Key i of the shape sits at place i: what each saved place types is what the shape says
  const right = async (d, keys, skip = []) => { const m = await d.keymap(), w = keys.map((k, i) => [i, k.code]).filter(([i]) => !skip.includes(i)); return m.code.length === w.length && w.every(([i, c]) => m.code[m.site.indexOf(site(i))] === c); };

  try {
    // ---- An ISO 60 %, and everything that can go wrong on the way
    if (want("iso60")) {
      const d = await desk(), { p } = d, id = shapeId("60", "iso"), keys = shapeKeys(id), at = (n) => keys.findIndex((k) => k.code === KEYCODE[n]);
      await d.start("60", "iso", "My ISO"); await d.shot("iso60-first");
      ok(keys.length === 62 && (await p.$$("#fpic > div")).length === 62, "ISO 60: 62 keys on the picture");
      for (let i = 0; i < 3; i++) await d.press(i);
      ok(/^Press 3 /.test(await d.ask()), "three keys in: " + await d.ask());
      // the same key twice: said, and it still asks for the next one
      ok(/2 again \(already found\)/.test(await d.press(2)) && /^Press 3 /.test(await d.ask()), "a key pressed twice: " + await d.note());
      // two at once: nothing is taken, and the right one alone is
      let t = await d.press(3, 4);
      ok(/^Two keys went down at once\. Press only 3\./.test(t) && /^Press 3 /.test(await d.ask()), "two keys at once: " + t);
      await d.press(3); ok(/^Press 4 /.test(await d.ask()), "then the one it asked for");
      // the wrong one: 5 for 4; later 5 is taken, and one click on the picture puts it right
      await d.press(5); t = await d.press(5);
      ok(/That was 4 again/.test(t) && /Was 4 wrong\? Click it on the picture/.test(t), "a wrong key is noticed when its own turn comes: " + t);
      await p.click("#fpic [data-i='4']"); ok(await p.waitForFunction(() => /^Press 4 /.test(document.querySelector("#fask").textContent), null, { timeout: 3000 }).then(() => true, () => false), "a click on the picture asks for that key again");
      await d.press(4); ok(/^Press 5 /.test(await d.ask()), "and goes on where it was, nothing else to do again: " + await d.ask());
      // back over keys that are right keeps them
      await p.click("#fback"); await p.waitForFunction(() => /^Press 4 /.test(document.querySelector("#fask").textContent)); await d.press(4);
      ok(/^Press 5 /.test(await d.ask()), "Back one key loses nothing either");
      // the tall Enter and the two extra keys
      for (let i = 5; i < 30; i++) await d.press(i);
      // the cable comes out half way
      await p.evaluate(() => window.__unplug());
      await p.waitForFunction(() => /went away/.test(document.querySelector("#fask").textContent));
      t = await d.ask(); ok(/Plug it back in/.test(t) && /30 keys you did are kept/.test(t), "the cable out: " + t); await d.shot("iso60-cable");
      await d.br.line("B"); await p.evaluate(() => window.__plug());
      await p.waitForSelector("#fresume:not(.hidden):not([disabled])");
      ok(/Carry on \(30 keys done\)/.test(await p.textContent("#fresume")) && (await p.$$eval("#finderbox button.primary", (l) => l.filter((x) => x.checkVisibility()).length)) === 1, "plugged in again: Carry on is the one big button"); await d.shot("iso60-again");
      await p.click("#fresume"); await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent));
      ok((await d.ask()).startsWith(`Press ${keys[30].label} `) && /Carrying on/.test(await d.note()), "it asks for the next key: " + await d.ask());
      for (let i = 30; i < at("KC_NONUS_BACKSLASH"); i++) await d.press(i);
      ok(/^Press \\ \(right of the left Shift\)/.test(await d.ask()), "the key by the short Shift is asked for by its place: " + await d.ask()); await d.shot("iso60-shift");
      // the program closed half way, and started again
      await d.br.line("B"); await p.reload(); await p.waitForSelector("#fresume:not(.hidden):not([disabled])");
      ok(await p.inputValue("#fname") === "My ISO" && await p.inputValue("#fenter") === "iso", "closed and started again: the name and the shape are still there");
      await p.click("#fresume"); await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent));
      // Stop, and on again
      await p.click("#fstop"); await p.waitForFunction(() => /Key finder stopped/.test(document.querySelector("#status").textContent));
      ok(/keys you did are kept/.test(await p.textContent("#status")), "Stop keeps them too"); await p.click("#fresume"); await p.waitForFunction(() => /^Press/.test(document.querySelector("#fask").textContent) && document.querySelector("#fnote").textContent);
      // a dead key: after a while it says what to do
      const dead = at("KC_X");
      for (let i = at("KC_NONUS_BACKSLASH"); i < dead; i++) await d.press(i);
      await p.waitForFunction(() => /doesn't answer, press Skip this key/.test(document.querySelector("#fnote").textContent), null, { timeout: 20000 }); ok(true, "a key that doesn't answer: " + await d.note());
      await p.click("#fskip"); await p.waitForFunction(() => /skipped/.test(document.querySelector("#fnote").textContent));
      for (let i = dead + 1; i < keys.length; i++) await d.press(i);
      ok(/^All keys done/.test(await d.ask()), "all keys done"); await d.shot("iso60-done");
      await d.finish("My ISO"); await p.waitForTimeout(300); await d.shot("iso60-page");
      ok(await right(d, keys, [dead]), "ISO 60: every place types its own key, the dead one is left out");
      const pic = await d.picture(), enter = pic.find((k) => k.t === "Enter"), one = pic.find((k) => k.t === "Tab");
      ok(pic.length === 61 && enter.h > one.h * 1.9, `the picture after: 61 keys, Enter is tall (${enter.h} against ${one.h})`);
      // one key turns out wrong a day later: only that one is done again
      await p.click('.tabs button[data-tab="board"]'); await p.click('.subtabs button[data-tab="home"]'); await p.click("text=Forget the wiring and find the keys again");
      await p.waitForSelector("#fresume:not(.hidden):not([disabled])"); ok(/61 keys done/.test(await p.textContent("#fresume")), "find the keys again: they are all still known");
      await p.click("#fresume"); await p.waitForFunction(() => /^All keys done/.test(document.querySelector("#fask").textContent));
      await p.click(`#fpic [data-i='${dead}']`); await p.waitForFunction(() => /^Press X /.test(document.querySelector("#fask").textContent)); await d.press(dead);
      ok(/^All keys done/.test(await d.ask()), "one click, one press"); await d.finish("My ISO"); ok(await right(d, keys), "and all 62 are right");
      await d.end();
    }
    // ---- Another keyboard never gets the first one's keys
    if (want("other")) {
      const d = await desk(), { p } = d; await d.start("60", "", "One"); for (let i = 0; i < 4; i++) await d.press(i);
      await p.evaluate(() => window.__unplug()); await d.br.line("B"); await p.evaluate(() => window.__plug("50524554454E440000000002"));
      await p.waitForFunction(() => document.querySelector("#fstart") && !document.querySelector("#fstart").disabled && document.querySelector("#fstage").classList.contains("hidden"));
      ok(await p.isHidden("#fresume") && await p.isVisible("#fstart"), "another keyboard of the same kind starts from its first key");
      // Stop while it is still watching the board
      await p.click("#fstart"); await p.waitForTimeout(150); await p.click("#fstop");
      ok(await p.waitForFunction(() => /Key finder stopped/.test(document.querySelector("#status").textContent), null, { timeout: 8000 }).then(() => true, () => false), "Stop works while it watches the board");
      // One is set up and on its Actuation page; then the other one, not set up yet, is plugged in instead
      await d.start("60", "", "One"); for (let i = 0; i < 18; i++) await d.press(i);
      await d.finish("One"); await p.click('.tabs button[data-tab="keys"]');
      await p.evaluate(() => { const e = document.querySelector("#ap"); e.value = +e.value + 40; e.dispatchEvent(new Event("input", { bubbles: true })); }); await p.waitForSelector("#savebar.dirty");
      await p.evaluate(() => window.__unplug()); await d.br.line("M ry"); await d.br.line("B"); await p.evaluate(() => window.__plug("50524554454E440000000003"));
      await p.waitForFunction(() => /not set up/.test(document.querySelector("#devname").textContent)); await p.waitForTimeout(400);
      ok(await p.isVisible("#finderbox #fstart") && await p.isHidden("#kb") && await p.isDisabled('.tabs button[data-tab="keys"]'), "a keyboard that is not set up, plugged in for one that is: its key finder shows, not the last one's keys");
      ok(/not saved, so it is gone/.test(await p.textContent("#status")), "and the change not saved on the last one is not dropped without a word: " + await p.textContent("#status"));
      // Its own firmware goes back on: Soul leaves for it, so its settings are not "on the keyboard"
      const said = async () => { await p.evaluate(() => { document.querySelector("#status").textContent = ""; window.__unplug(); }); await p.waitForFunction(() => /was unplugged/.test(document.querySelector("#devfw").textContent), null, { timeout: 6000 }); await p.waitForTimeout(200); return p.textContent("#status"); };
      await p.evaluate(() => { const e = document.createElement("div"); e.id = "tback"; e.className = "akb"; e.dataset.screen = "backing"; document.body.append(e); });
      let t = await said(); ok(!/unplugged/.test(t), "while firmware is written, nothing says that its settings are on it: " + t);
      await p.evaluate(() => { document.querySelector("#tback").remove(); window.__plug("50524554454E440000000003"); }); await p.waitForFunction(() => /not set up/.test(document.querySelector("#devname").textContent)); await p.waitForTimeout(400);
      t = await said(); ok(/show again when you plug it in/.test(t), "and a cable pulled out is still said: " + t);
      await d.end();
    }
    // ---- The others, straight through
    for (const [tag, shape, enter, name, size, check] of [
      ["jis65", "65", "jis", "My JIS", [1000, 700], (pic) => ["変換", "無変換", "かな", "¥", "ろ"].every((t) => pic.some((k) => k.t === t)) && pic.find((k) => k.t === "Enter").h > 60],
      ["tkl", "tkl", "", "My TKL", [1000, 700], (pic) => pic.length === 87 && pic.some((k) => k.t === "PrtSc")],
      ["full", "full", "", "My full size", [911, 512], (pic) => pic.length === 104 && pic.find((k) => k.t === "Num +").h > 60 && pic.find((k) => k.t === "Num ↵").h > 60],
      ["knob75", "75", "", "My 75", [911, 512], (pic) => pic.length === 82 && pic.some((k) => k.t === "Home")],
    ]) if (want(tag)) {
      const d = await desk({ width: size[0], height: size[1] }), { p } = d, keys = shapeKeys(shapeId(shape, enter));
      await d.start(shape, enter, name); await d.shot(tag + "-first");
      const fits = await p.evaluate(() => { f = document.querySelector("#fpic").getBoundingClientRect(), b2 = document.querySelector("#finderbox").getBoundingClientRect(), s = document.querySelector("#fskip"), q = document.querySelector("#fask").getBoundingClientRect(); return { wide: f.right <= b2.right + 1, page: document.documentElement.scrollWidth <= innerWidth, both: q.top >= 56 && s.getBoundingClientRect().bottom <= innerHeight }; });
      ok(fits.wide && fits.page && fits.both, `${tag} at ${size.join("x")}: the question, the picture and the buttons fit (${JSON.stringify(fits)})`);
      const skip = [], asked = [];
      for (let i = 0; i < keys.length; i++) {
        asked.push((await d.ask()).split(" all the way")[0]);
        // the knob is where the shape has Del: no key there, Del is one of its own
        if (tag === "knob75" && keys[i].code === KEYCODE.KC_DELETE) { await p.click("#fskip"); await p.waitForFunction(() => /skipped/.test(document.querySelector("#fnote").textContent)); skip.push(i); continue; }
        await d.press(i);
      }
      if (tag === "full") ok(asked.includes("Press 7 (on the number pad)") && asked.includes("Press Shift (on the right)"), "keys there are two of are asked for by their place");
      ok(/^All keys done/.test(await d.ask()), `${tag}: all ${keys.length} keys asked for`);
      if (tag === "knob75") { ok(/a knob is no key/.test(await d.ask()), "the knob: said that it is no key"); await d.press(100); await d.press(101); await p.click("#fback"); await p.waitForFunction(() => document.querySelectorAll("#fpic > div").length === 83); ok(true, "an extra key by mistake can be taken out again");
        // the other one again: said, and a click takes it out, as it says
        await d.press(101); const n = await d.press(100); await p.click("#fpic > div:nth-child(83)");
        ok(/Was Extra 1 wrong\? Click it on the picture to take it out/.test(n) && await p.waitForFunction(() => document.querySelectorAll("#fpic > div").length === 83 && document.querySelector("#fpic > div:last-child").textContent === "Extra 1", null, { timeout: 3000 }).then(() => true, () => false), "a click on an extra key takes that one out: " + n);
        // the key that was skipped, found as an extra one: asked for again, it is that key
        await d.press(skip[0]); await p.click(`#fpic [data-i='${skip[0]}']`); await p.waitForFunction(() => /^Press Del/.test(document.querySelector("#fask").textContent)); await d.press(skip[0]);
        ok(/^All keys done/.test(await d.ask()) && (await p.$$("#fpic > div")).length === 83, "an extra key that is really a key of the picture: one click and one press, " + await d.note());
        await p.click(`#fpic [data-i='${skip[0]}']`); await p.waitForFunction(() => /^Press Del/.test(document.querySelector("#fask").textContent)); await p.click("#fskip"); await p.waitForFunction(() => /^All keys done/.test(document.querySelector("#fask").textContent)); }
      await d.shot(tag + "-done"); await d.finish(name); await p.waitForTimeout(300); await d.shot(tag + "-page");
      const pic = await d.picture();
      if (tag !== "knob75") ok(await right(d, keys), `${tag}: every place types its own key`);
      ok(check(pic), `${tag}: the picture after is this keyboard (${pic.length} keys)`);
      await d.end();
    }
  } catch (e) { bad++; console.log("FAIL", e.stack || e); for (const p of b.contexts().flatMap((c) => c.pages())) console.log("AT:", await p.evaluate(() => ["#fask", "#fnote", "#status", "#devname"].map((s) => document.querySelector(s)?.textContent).join(" | ")).catch(() => ""), p.errs); }
  await b.close(); try { fs.unlinkSync(bin); } catch { /* given from outside */ }
  console.log(bad ? `${bad} FAILED` : "all ok"); process.exit(bad ? 1 : 0);
})();
