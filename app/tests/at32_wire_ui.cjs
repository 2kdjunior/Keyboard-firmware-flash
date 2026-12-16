// Soul AT32's universal finder in the program, with a pretend keyboard: Soul
// AT32 is already on a Keychron-style board (columns from a 74HC164 shift
// register, sensor power on a held pin) that the first (quick) finder does
// not know. The program falls back to the finder in the keyboard (the real
// firmware code in sa_ubridge: soul_at32.c + soul_finder.c + soul_wiring.c),
// the same press-each-key steps follow, and the keyboard restarts scanning
// from its SOULWIRE page.
// BOARD=rypower: a RongYuan board whose sensors, multiplexer and counter sit
// on a supply PF7 switches (Attack Shark X68 HE): found and kept on.
// BOARD=rydrive: a copy of the X68 whose 8:1 multiplexers are selected by
// PC6 PC7 PC8 held low by resistors (sensor power PA8, nine inputs): the
// weak-pull finder only finds the inputs, the program asks to let Soul drive
// the checked select pins, and the second run finds the whole matrix.
// BOARD=rydriveadc: the same with the select on ADC pins PA1 PA4 PA5 (quiet
// near ground) and PA0 PA3 PC3 toggled by another chip (never driven).
// usage: [BOARD=rypower|rydrive|rydriveadc] node at32_wire_ui.cjs   (app on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const bin = process.env.BRIDGE_BIN || "/tmp/sa_ubridge_ui";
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

const mock = () => {
  const hidL = { connect: [], disconnect: [] };
  const hid = [];
  window.__log = [];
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
  async function soulBoots() {
    const { fakeKeyboard } = await import("/fake.mjs");
    const { Keyboard } = await import("/protocol.mjs");
    const { At32Finder } = await import("/at32finder.mjs");
    const { decodeBlock } = await import("/at32block.mjs");
    const f = new At32Finder(new Keyboard(bridgeTx, 110));
    const info = await f.info();
    let at32 = { numKeys: 110, extra: bridgeTx };
    if (info.state === 1) {
      const blk = decodeBlock(await f.readBlock());
      const trns = new Array(blk.numKeys).fill(1);
      at32 = { numKeys: blk.numKeys, keymap: [blk.keymap[0], blk.keymap[1], trns, trns], pairs: [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]], extra: bridgeTx };
    }
    window.__log.push("boot:" + info.state + (info.wireScan ? ":wire" : ""));
    const fk = fakeKeyboard({ at32 });
    const d = new Hid(async (dd, q) => {
      if (q[0] === 1) { window.__log.push("reboot"); await window.__bridge("B"); setTimeout(() => { dropHid(d); setTimeout(soulBoots, 300); }, 50); return; }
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
  window.__confirms = [];
  window.confirm = (t) => { window.__confirms.push(String(t)); return true; };
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const br = bridge();
  const board = process.env.BOARD || "keychron";
  ok(new RegExp("^OK " + board).test(await br.line("M " + board)), `pretend ${board} board with Soul AT32, not set up`);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.exposeFunction("__bridge", (l) => br.line(l));
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/");
  await p.waitForSelector("#finderbox:not(.hidden)", { timeout: 30000 });
  ok((await p.textContent("#devname")) === "Soul AT32 (not set up)", "the keyboard shows as Soul AT32, not set up");

  if (board === "rypower") {
    // The finder report first: it finds the sensor power switch and looks
    // again with it on
    await p.click("#freport");
    await p.waitForFunction(() => window.__report, null, { timeout: 240000 });
    const rep = await p.evaluate(() => window.__report.text);
    require("fs").writeFileSync(process.env.REPORT_OUT || "/tmp/rypower-report.txt", rep);
    ok(/sensor power switch: PF7 pull-up wakes .*ch2/.test(rep), "report: finds the sensor power switch");
    ok(/with the sensor power ON \(PF7 pull-up/.test(rep) && /floating: .*PA4/.test(rep.split("power ON")[1]), "report: looks again with the power on (the counter pins float then)");
    ok(/pulse PA5 \(idle low\), channels/.test(rep), "report: the column counter's clock shows when pulsed with the power on");
    ok(/awake inputs over 4 s/.test(rep) && !/STOPPED/.test(rep), "report: watches the inputs with the power on, board stays up");
  }
  await p.selectOption("#fshape", "60");
  await p.fill("#fname", "Wire board");
  const notes = [];
  await p.exposeFunction("__note", (t) => notes.push(t));
  await p.evaluate(() => new MutationObserver(() => window.__note(document.querySelector("#fnote").textContent))
    .observe(document.querySelector("#fnote"), { childList: true, characterData: true, subtree: true }));
  await p.click("#fstart");
  await p.waitForFunction(() => /Press|stopped|went wrong/.test(document.querySelector("#fask").textContent), null, { timeout: 240000 })
    .catch(() => {});
  const ask = await p.textContent("#fask");
  if (!/Press/.test(ask)) throw new Error("the finder did not get to the key presses: " + ask + " / " + (await p.textContent("#fnote")) + " / asked: " + JSON.stringify(await p.evaluate(() => window.__confirms)));
  const note = await p.textContent("#fnote");
  ok(/does not know, so the keyboard worked it out itself/.test(note), "falls back to the finder in the keyboard, says so plainly");
  const asked = (await p.evaluate(() => window.__confirms)).filter((t) => /millionth of a second/.test(t));
  const drives = board === "rydrive" || board === "rydriveadc";
  if (drives) {
    ok(asked.length === 1 && /found only \d+ places? for keys, but this keyboard has 61 keys|could not find where its 61 keys/.test(asked[0]), "asked once, in plain words, to let Soul drive the select pins: " + JSON.stringify(asked[0]));
    ok(asked.length === 1 && /another chip holds fails that check/.test(asked[0]) && /Nothing is written .* until you press Finish/.test(asked[0]) && !/0x|PC\d|PA\d/.test(asked[0]), "the question says how pins are checked, and no codes or pin names");
    ok((board === "rydrive" ? /3 select pins \(PC6 PC7 PC8\)/ : /3 select pins \(PA1 PA4 PA5\)/).test(note) && /sensor power switch \(PA8, kept on\)/.test(note), "wiring told in plain words, select pins and power switch found: " + note);
    ok(/Soul drives after a safety check/.test(note), "the note says the select pins are driven after a safety check");
  } else ok(asked.length === 0, "no question about driving pins (enough places found with the weak pulls)");
  if (board === "rypower")
    ok(/column counter/i.test(note) && /sensor power switch \(PF7, kept on\)/.test(note), "wiring told in plain words, power switch found: " + note);
  else if (board === "keychron") ok(/shift register/i.test(note) && /held/i.test(note), "wiring told in plain words: " + note);
  if (!drives) ok(!/safety check/.test(note), "no driven select pins with the weak pulls enough");
  ok(notes.some((t) => /Trying each free pin|Watching|Looking/i.test(t)), `progress shown while the keyboard works (${notes.length} updates)`);
  ok(!/0x|undefined|NaN/.test(notes.join(" ")), "no codes or blanks in the progress text");

  const press = async (i) => {
    const before = await p.textContent("#fnote");
    await br.line(`K ${i} 100`);
    await p.waitForTimeout(160);
    await br.line(`K ${i} 0`);
    await p.waitForFunction((x) => document.querySelector("#fnote").textContent !== x, before, { timeout: 8000 });
    return p.textContent("#fnote");
  };
  const total = 24;
  let found = 0;
  for (let i = 0; i < total; i++) {
    const t = await press(i);
    if (/found \(place \d+\)/.test(t)) found++;
    if (i === 2) ok(/already found/.test(await press(0)), "pressing a found key again is caught");
  }
  ok(found === total, `${total} keys found, one place each (${found})`);
  await p.click("#ffinish");
  await p.waitForFunction(() => document.querySelector("#devname").textContent === "Wire board", null, { timeout: 60000 });
  const log = await p.evaluate(() => window.__log);
  ok(log.includes("reboot") && log.includes("boot:1:wire"), "keyboard restarted scanning from its SOULWIRE page: " + log.join(","));
  ok(await p.evaluate(() => !document.querySelector("#settings").classList.contains("hidden")), "settings shown after setup");
  const v0 = (await br.line("A")).split(" ").slice(1).map(Number);
  await br.line("K 3 100");
  const v1 = (await br.line("A")).split(" ").slice(1).map(Number);
  await br.line("K 3 0");
  ok(v1[3] > v0[3] + 400 && Math.abs(v1[4] - v0[4]) < 40, `the fourth key reads deeper when pressed (${v0[3]} -> ${v1[3]})`);
  const s = (await br.line("S")).split(" ");
  ok(s[1] === "0" && s[2] === "0", `never drove a driven pin or an off-limits pin (${s.slice(1).join(" ")})`);
  await (await p.$("#home")).screenshot({ path: `/tmp/ui-at32-wire-setup-${board}.png` });
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
  br.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
