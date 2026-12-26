// "Find the lights" in the program, end to end: a Soul AT32 keyboard the key
// finder has set up, its lights found (which pin turns them on, the colour
// order, the key under each light), saved, then the Lighting page, then
// Forget the lights.
//
// Default (the firmware's light command, after the merge): the real Soul AT32
// code in sa_ubridge on the pretend X68 (BOARD=ryrows, 68 keys). The key
// finder runs first (shape 65%, every key pressed in order, so Soul key i is
// the board's key i); then the lights. The pretend owner reads the lights from
// the bridge's "L" line (the last frame: count, then the colours) and presses
// keys with "K <key> <pct>"; the keyboard's live key readings (LIVE, which the
// pretend Soul answers from made-up numbers) come from the bridge's "A" scan.
// The bridge has no idea which key sits over which light, so the owner says:
// light i is over key i (i < 68), lights 68 and 69 have no key, light 70 is
// where the chain ends.
// MOCK=js: the JS pretend keyboard of at32_lights_check.mjs instead
// (app/tests/at32_lights_mock.mjs: 70 lights, INFO[28] 2, PB13 push-pull high
// switches their supply, as the X68 research has it), no bridge: runs before
// the merge. The probe finds PB13 after the one push-pull question (the
// pretend owner says yes), then one light question. It also runs a board
// whose lights are not found (the light wire held by another chip) and saves
// the lights report.
// The bridge (fw sa_ubridge): INFO[28] 1 or 2. With 2, op 14 with flags bit 1
// (probe only) must send no frame (the L line unchanged) and answer [1]
// status, [2] PA10 after, [3] before; the owner says yes to the push-pull
// question; a visual test must show its frame on the L line within ~300 ms
// (SPI sender; bit-bang tried only after a no).
//
// usage: [MOCK=js] [BOARD=ryrows] node at32_lights_ui.cjs   (app on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const MODE = process.env.MOCK === "js" ? "js" : "bridge";
const bin = process.env.BRIDGE_BIN || "/tmp/sa_ubridge_lights";
if (MODE === "bridge")
  execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
    ...["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`),
    `${T}/sa_ubridge.c`, `${T}/sa_universal_board.c`, "-o", bin]);

function bridge() {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); }
  });
  let chain = Promise.resolve();
  const line = (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); })));
  return { line, close: () => p.stdin.end() };
}

// The bridge's "L" line: L <frames> <count> then the colours, as rrggbb hex words or
// as numbers three to a light -> { count, lit: [index of each light that is on] , colours }
function parseL(text) {
  const t = String(text).trim().split(/\s+/).slice(2);
  const count = Number(t[0]) || 0;
  const rest = t.slice(1);
  let colours;
  if (rest.length && rest.every((w) => /^[0-9a-f]{6}$/i.test(w))) colours = rest.map((w) => [0, 2, 4].map((i) => parseInt(w.slice(i, i + 2), 16)));
  else {
    const nums = rest.map((w) => parseInt(w, /^[0-9a-f]+$/i.test(w) && /[a-f]/i.test(w) ? 16 : 10)).filter((x) => !Number.isNaN(x));
    colours = [];
    for (let i = 0; i + 2 < nums.length; i += 3) colours.push(nums.slice(i, i + 3));
  }
  colours = colours.slice(0, count || colours.length);
  return { count, colours, lit: colours.map((c, i) => (c.some((v) => v > 0) ? i : -1)).filter((i) => i >= 0) };
}

const mock = ({ mode, variant }) => {
  const hidL = { connect: [], disconnect: [] };
  const hid = [];
  window.__log = [];
  window.__confirms = [];
  const bridgeTx = async (out) => {
    const r = await window.__bridge("C " + [...out].map((b) => b.toString(16).padStart(2, "0")).join(""));
    return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16)));
  };
  class Hid {
    constructor(onReport) { Object.assign(this, { vendorId: 0x1209, productId: 0x0001, productName: "Soul AT32 HE", opened: false, onReport, ls: [] }); this.collections = [{ usagePage: 0xffab, usage: 1 }]; }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    reply(bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId: 0 })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.onReport(this, new Uint8Array(data)); }
  }
  const addHid = (d) => { hid.push(d); hidL.connect.forEach((f) => f({ device: d })); };
  const dropHid = (d) => { hid.splice(hid.indexOf(d), 1); hidL.disconnect.forEach((f) => f({ device: d })); };

  // The bridge's scan ("A": a value per Soul key) as the keyboard's live key
  // readings: travel from how far each key moved from where it rested
  let rest = null, lastA = null, lastAt = 0;
  async function liveFromBridge(out) {
    if (!lastA || performance.now() - lastAt > 15) {
      lastA = (await window.__bridge("A")).split(" ").slice(1).map(Number);
      lastAt = performance.now();
      if (!rest) rest = lastA.slice();
    }
    const r = new Uint8Array(64);
    r[0] = out[0];
    for (let i = 0; i < 31; i++) {
      const k = out[1] + i, d = Math.abs((lastA[k] ?? 0) - (rest[k] ?? 0));
      const travel = Math.max(0, Math.min(255, Math.round((d * 255) / 600)));
      r[1 + i * 2] = d < 40 ? 0 : travel; r[2 + i * 2] = d > 250 ? 1 : 0;
    }
    return r;
  }

  async function soulBoots() {
    const { fakeKeyboard } = await import("/fake.mjs");
    const { Keyboard } = await import("/protocol.mjs");
    const { At32Finder } = await import("/at32finder.mjs");
    const { decodeBlock } = await import("/at32block.mjs");
    const { LIGHT_WIRE } = await import("/at32light.mjs");
    let sa = bridgeTx;
    if (mode === "js") {
      const m = await import("/tests/at32_lights_mock.mjs");
      const pk = window.__pk ||= m.pretendKeyboard(variant === "held" ? { dataHeld: true } : { power: { pin: m.PIN("PB13"), mode: 5 } });
      window.__LED_KEY = m.LED_KEY;
      sa = pk.tx;
    }
    const f = new At32Finder(new Keyboard(sa, 110));
    const info = await f.info();
    let at32 = { numKeys: 110, extra: sa };
    if (info.state === 1) {
      const blk = decodeBlock(await f.readBlock());
      const trns = new Array(blk.numKeys).fill(1);
      at32 = { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]], extra: sa };
    }
    window.__log.push("boot:" + info.state + (info.wireScan ? ":wire" : "") + (info.light ? ":light" : ""));
    window.__saInfo = info;
    rest = null; lastA = null;
    const fk = fakeKeyboard({ at32 });
    const d = new Hid(async (dd, q) => {
      if (q[0] === 1) { window.__log.push("reboot"); if (mode !== "js") await window.__bridge("B"); setTimeout(() => { dropHid(d); setTimeout(soulBoots, 300); }, 50); return; }
      // the light command and the keyboard's own lighting go to the
      // keyboard (the pretend Soul answers 0xD6 itself otherwise)
      if (q[0] === LIGHT_WIRE.id && info.state === 1) return dd.reply(await sa(q));
      if (q[0] === 0xca && info.state === 1) return dd.reply(mode === "js" ? await sa(q) : await liveFromBridge(q));
      if ((q[0] === 0xe0 || q[0] === 0xe1) && mode !== "js") {
        const r = await bridgeTx(q);
        if (r[0] === q[0]) { window.__log.push("rgb-bridge"); return dd.reply(r); }
      }
      dd.reply(await fk(q));
    });
    addHid(d);
  }
  const ready = soulBoots();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [...hid], addEventListener: (t, f) => hidL[t] && hidL[t].push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "C:\\x", installRecoveryDriver: async () => ({ ok: true, code: 0 }),
    saveInfo: async (name, text) => { window.__report = { name, text }; return "C:\\x"; }, saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  // The pretend owner looks at the lights (window.__lights() -> {lit, colours})
  window.confirm = (t) => {
    window.__confirms.push(String(t));
    const pk = window.__pk;
    const s = pk ? { lit: pk.litList(), colours: pk.st.lit.map((c) => (c ? [c.r, c.g, c.b] : [0, 0, 0])) } : window.__seen || { lit: [], colours: [] };
    if (/lights come on/.test(t)) return s.lit.length > 0;
    const c = s.colours[0] || [0, 0, 0];
    if (/Is it red/.test(t)) return mode === "js" ? c[0] > c[1] && c[0] > c[2] : c.filter((v) => v > 0).length === 1;
    if (/Is it green/.test(t)) return c[1] > c[0] && c[1] > c[2];
    if (/firmly/.test(t)) return true;
    return true;
  };
};

(async () => {
  let fails = 0;
  const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const br = MODE === "bridge" ? bridge() : null;
  const b = await chromium.launch();
  const port = process.env.PORT || 8768;

  async function openPage(variant = "") {
    const p = await b.newPage({ viewport: { width: 1180, height: 1100 } });
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    if (br) await p.exposeFunction("__bridge", (l) => br.line(l));
    // what the lights show, before each question (the bridge: its L line;
    // the JS keyboard: its pretend lights)
    await p.exposeFunction("__lightsNow", async () => (br ? parseL(await br.line("L")) : null));
    await p.addInitScript(mock, { mode: MODE, variant });
    return { p, errs };
  }

  // confirm() is synchronous and can't ask the bridge: its lights are looked
  // at every 25 ms (the light test keeps them on 300 ms before it asks, so
  // the look is fresh). The JS keyboard is read at the question itself.
  async function watchLights(p) {
    if (!br) return;
    await p.evaluate(() => {
      const look = async () => { window.__seen = await window.__lightsNow(); setTimeout(look, 25); };
      look();
    });
  }

  if (MODE === "bridge") {
    const m = await br.line("M " + (process.env.BOARD || "ryrows"));
    ok(/^OK /.test(m), "pretend board: " + m);
  }
  const { p, errs } = await openPage();
  await p.goto(`http://127.0.0.1:${port}/?boxes`);

  if (MODE === "bridge") {
    // The key finder first: shape 65%, every key in order
    await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
    await p.selectOption("#fshape", "65");
    await p.fill("#fname", "X68 lights");
    await p.click("#fstart");
    await p.waitForFunction(() => /Press|stopped|went wrong/.test(document.querySelector("#fask").textContent), null, { timeout: 240000 });
    if (!/Press/.test(await p.textContent("#fask"))) throw new Error("the finder did not get to the key presses: " + (await p.textContent("#fask")));
    for (let i = 0; i < 68; i++) {
      const before = await p.textContent("#fnote");
      await br.line(`K ${i} 100`);
      await p.waitForTimeout(160);
      await br.line(`K ${i} 0`);
      await p.waitForFunction((x) => document.querySelector("#fnote").textContent !== x, before, { timeout: 8000 });
    }
    await p.click("#ffinish");
    await p.waitForFunction(() => document.querySelector("#devname").textContent === "X68 lights", null, { timeout: 60000 });
    const log = await p.evaluate(() => window.__log);
    if (!log.some((l) => /^boot:1:wire:light/.test(l))) {
      console.log("FAIL the keyboard has no light command (INFO byte 28): merge the firmware side first. Boot log: " + log.join(","));
      await b.close(); br.close(); process.exit(1);
    }
    await watchLights(p);
  }

  // The Lights card on the Lights page
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 30000 });
  await p.click('.tabs [data-tab="light"]');
  await p.waitForSelector("#lightbox:not(.hidden)", { timeout: 30000 });
  ok(/lights are off/.test(await p.textContent("#lightbox")), "Lights card: the lights are off, Soul doesn't know them yet");
  const controls = () => p.isVisible("#rgbsave");
  await p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 20000 });
  ok(!(await controls()) && await p.isVisible("#lstart"), "Lights page: only Find the lights, no controls before the lights are found");
  ok(!/P[A-F]\d+|0x/.test(await p.textContent("#lightbox")), "no pin names or codes on the card");

  // Find them: the probe first (no questions, "Checking pin i of n"), then
  // the lights shown with what it found
  await p.evaluate(() => {
    window.__notes = new Set();
    const keep = () => { const n = document.querySelector("#lnote"); if (n) window.__notes.add(n.textContent); };
    new MutationObserver(keep).observe(document.querySelector("#lightbox"), { subtree: true, childList: true, characterData: true });
  });
  await p.click("#lstart");
  await p.waitForFunction(() => /Light \d+ is on|couldn't find/.test(document.querySelector("#lask")?.textContent || ""), null, { timeout: 240000 });
  const asked = await p.evaluate(() => window.__confirms);
  const lightQs = asked.filter((t) => /lights come on/.test(t)).length;
  const notes = await p.evaluate(() => [...window.__notes]);
  if (MODE === "js") {
    ok(lightQs === 1, `the probe found the power switch: asked once if the lights came on (${lightQs})`);
    ok(asked.filter((t) => /firmly/.test(t)).length === 1 && /firmly/.test(asked[0]), "asked once, first, before switching the power on firmly");
    ok(notes.some((t) => /^Checking pin \d+ of \d+\.$/.test(t)) && notes.some((t) => /^Checking pin \d+ of \d+ \(power switched on firmly\)\.$/.test(t)),
      `progress while probing: Checking pin i of n (${notes.filter((t) => /Checking/.test(t)).slice(-1)})`);
  } else {
    ok(lightQs >= 1, `asked if the lights came on (${lightQs} times)`);
    console.log(`note: probe progress seen: ${notes.some((t) => /Checking pin/.test(t)) ? "yes" : "no (INFO[28] 1)"}`);
  }
  ok(asked.some((t) => /Is it red/.test(t)), "asked if the light is red");
  ok(asked.every((t) => !/P[A-F]\d+|0x|undefined/.test(t)), "no pin names or codes in the questions");

  // One light at a time: the owner presses the key under it
  const presses = { under: 0, none: 0 };
  for (let guard = 0; guard < 200; guard++) {
    const ask = await p.textContent("#lask");
    const m = /^Light (\d+) is on/.exec(ask);
    if (!m) break;
    const i = Number(m[1]) - 1;
    if (i === 20) await (await p.$("#lightbox")).screenshot({ path: `/tmp/ui-at32-lights-map-${MODE}.png` });
    let key, lit;
    if (MODE === "js") {
      lit = await p.evaluate(() => window.__pk.litList());
      key = lit.length ? await p.evaluate((l) => window.__LED_KEY[l], lit[0]) : undefined;
      if (lit.length && lit[0] !== i) ok(false, `light ${i + 1} asked, light ${lit[0] + 1} on`);
    } else {
      const L = parseL(await br.line("L"));
      lit = L.lit;
      if (i === 0 || i === 69) ok(L.lit.length === 1 && L.lit[0] === i, `bridge: light ${i + 1} alone is on (${L.lit.slice(0, 4)})`);
      key = i < 68 ? i : i < 70 ? undefined : null;
      if (i >= 70) lit = [];
    }
    const before = ask + (await p.textContent("#lnote"));
    if (!lit.length || key === null) { await p.click("#lnolight"); }
    else if (key === undefined) { await p.click("#lnokey"); presses.none++; }
    else {
      if (MODE === "js") await p.evaluate((k) => window.__pk.press(k), key);
      else { await br.line(`K ${key} 100`); await p.waitForTimeout(160); await br.line(`K ${key} 0`); }
      presses.under++;
    }
    await p.waitForFunction((x) => (document.querySelector("#lask").textContent + document.querySelector("#lnote").textContent) !== x
      || !/is on/.test(document.querySelector("#lask").textContent), before, { timeout: 15000 });
  }
  ok(presses.under === 68 && presses.none === 2, `68 keys pressed, 2 lights with no key (${presses.under}, ${presses.none})`);
  await p.waitForFunction(() => /set up: \d+ lights/.test(document.querySelector("#lightbox").textContent), null, { timeout: 30000 });
  ok(/set up: 70 lights/.test(await p.textContent("#lightbox")), "saved: the card says 70 lights");
  ok(/Lights saved: 70 lights, 68 under keys/.test(await p.textContent("#status")), "status: " + (await p.textContent("#status")));
  const info = await p.evaluate(async () => {
    const { Keyboard } = await import("/protocol.mjs");
    const { At32Lights, decodeLight } = await import("/at32light.mjs");
    const tx = window.__pk ? window.__pk.tx : async (out) => {
      const r = await window.__bridge("C " + [...out].map((x) => x.toString(16).padStart(2, "0")).join(""));
      return Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16)));
    };
    const l = new At32Lights(new Keyboard(tx, 68));
    const i = await l.info();
    const blk = decodeLight(await l.readSaved(), i.max);
    return { ...i, checkOk: blk?.checkOk, keyLed: blk?.keyLed.slice(0, 68), flags: blk?.flags.slice(0, 70) };
  });
  ok(info.saved && info.count === 70 && info.checkOk, `the keyboard keeps 70 lights (${JSON.stringify({ saved: info.saved, count: info.count, checkOk: info.checkOk })})`);
  if (MODE === "js") {
    const LED_KEY = await p.evaluate(() => window.__LED_KEY);
    ok(LED_KEY.every((k, led) => info.keyLed[k] === led), "every key has the light under it");
    ok(info.powerPin === 29 && info.powerMode === 5 && info.order === 0 && !info.bitbang, "kept: power switch PB13 push-pull high, GRB, SPI");
  } else {
    ok(info.keyLed.every((led, k) => led === k), "every key has its light (light i over key i)");
    ok(info.dataPin === 10 && info.order === 0, `kept: PA10, GRB (power ${info.powerPin}/${info.powerMode})`);
    const L = parseL(await br.line("L"));
    ok(L.count === 70, `the keyboard lights 70 after the save (L count ${L.count})`);
  }
  ok(info.flags[68] === 2 && info.flags[69] === 2 && info.flags.slice(0, 68).every((f) => f === 1 || f === 4), "flags: key lights 1 / 4, underglow 2");

  // The Lighting page is there now and its controls save
  ok(await controls(), "the controls are there once the lights are saved");
  await p.click('.tabs [data-tab="keymap"]');
  await p.click('.tabs [data-tab="light"]');
  await p.selectOption("#eff", "2");
  await p.fill("#hue", "170");
  await p.fill("#val", "120");
  const L0 = br ? parseL(await br.line("L")) : null;
  await p.click("#rgbsave");
  await p.waitForFunction(() => /Lighting saved/.test(document.querySelector("#status").textContent), null, { timeout: 10000 });
  ok(true, "Lighting saved");
  if (br) {
    const viaBridge = (await p.evaluate(() => window.__log)).includes("rgb-bridge");
    if (viaBridge) {
      await p.waitForTimeout(300);
      const L1 = parseL(await br.line("L"));
      ok(JSON.stringify(L1.colours.slice(0, 4)) !== JSON.stringify(L0.colours.slice(0, 4)), "the keyboard's lights changed with the new effect and colour");
    } else console.log("note: the bridge does not answer the lighting commands (0xE0/0xE1): checked in the program only");
  }


  // Forget the lights
  await p.click("#lforget");
  await p.waitForFunction(() => /lights are off/.test(document.querySelector("#lightbox").textContent), null, { timeout: 10000 });
  ok(!(await controls()), "Forget the lights: the controls are gone again");
  ok((await p.evaluate(() => window.__confirms)).some((t) => /^Forget the lights\?/.test(t)), "asked before forgetting");
  await (await p.$("#lightbox")).screenshot({ path: `/tmp/ui-at32-lights-${MODE}.png` });
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));

  // Lights not found (JS keyboard only): the light wire is held by another chip
  if (MODE === "js") {
    const q = await openPage("held");
    await q.p.goto(`http://127.0.0.1:${port}/?boxes`);
    await q.p.waitForFunction(() => document.body.classList.contains("connected"), null, { timeout: 30000 });
    await q.p.click('.tabs [data-tab="light"]');
    await q.p.waitForSelector("#lightbox:not(.hidden)", { timeout: 30000 });
    await q.p.click("#lstart");
    await q.p.waitForFunction(() => /couldn't find/.test(document.querySelector("#lask")?.textContent || ""), null, { timeout: 20000 });
    ok(/Soul couldn't find the lights on this keyboard/.test(await q.p.textContent("#lask")), "not found: says so plainly");
    ok(await q.p.isVisible("#lreport"), "offers the lights report");
    await q.p.click("#lreport");
    const rep = await q.p.evaluate(() => window.__report?.text || "");
    ok(/data pin held by another chip/.test(rep) && /tries \(/.test(rep) && /^  power none: before .* after .*: data pin held/m.test(rep), "lights report saved, says what was tried (the probe line)");
    ok(/no block saved/.test(rep) && /result: lights not found/.test(rep), "lights report: no block saved, the result");
    ok((await q.p.evaluate(() => window.__confirms)).length === 0, "nothing asked: the keyboard refused the light wire at once");
    ok(q.errs.length === 0, "no page errors " + JSON.stringify(q.errs));
  }
  await b.close();
  br?.close();
  console.log(fails ? `${fails} FAILED` : "all passed");
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
