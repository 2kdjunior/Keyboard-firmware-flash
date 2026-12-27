// Key Print on a Soul AT32 keyboard, in the program, against the real firmware:
// the RongYuan build (build/soul-at32-ry, as on the Attack Shark X68 HE) runs
// in the emulator (fw/keyboards/soul-at32/tests/kp_emu.py --bridge), every
// command the page sends goes to it, and the pretend owner moves the keys
// ("K <key> <pct>", "F <ms>"). The key finder's result (a 65% wiring block,
// keys in the order the finder asks for them) is committed first and the
// keyboard restarts, as after "Finish and save".
// Then: Key Print page, Start a new recording, presses, Stop: the presses are
// read back (the table, "keys have enough presses", Your print), Auto optimise
// puts the suggestions on the keys, Undo takes them off.
// NOISE=<counts> plays sensor noise into every reading (kp_emu.py): the X68's
// sensors are noisy, and the matrix then leaves some keys reading a little
// pressed at rest; every press must still be read back, and nothing else.
// usage: [ELF=build/soul-at32-ry/firmware.elf] [NOISE=8] node at32_keyprint_ui.cjs   (app on 127.0.0.1:$PORT by app/run.py)
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const root = path.resolve(__dirname, "../..");
const elf = path.resolve(root, process.env.ELF || "build/soul-at32-ry/firmware.elf");
if (!fs.existsSync(elf) || process.env.BUILD) execFileSync("python3", ["build.py", "-k", "soul-at32-ry"], { cwd: root, stdio: "inherit" });

function bridge() {
  const p = spawn("python3", [path.join(root, "fw/keyboards/soul-at32/tests/kp_emu.py"), elf, "--bridge"], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(l); }
  });
  let chain = Promise.resolve();
  const ready = new Promise((res) => waiting.push(res));
  const line = (s) => (chain = chain.then(() => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); })));
  return { ready, line, close: () => p.stdin.end() };
}

const mock = () => {
  const hidL = { connect: [], disconnect: [] };
  const hid = [];
  window.__log = [];
  class Hid {
    constructor() { Object.assign(this, { vendorId: 0x1209, productId: 0x0001, productName: "Soul AT32 HE", opened: false, ls: [] }); this.collections = [{ usagePage: 0xffab, usage: 1 }]; }
    async open() { this.opened = true; } async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener() {}
    async sendReport(id, data) {
      if (!this.opened) throw new Error("not open");
      const q = new Uint8Array(data);
      const r = await window.__bridge("C " + [...q].map((b) => b.toString(16).padStart(2, "0")).join(""));
      if (q[0] === 1) {
        // REBOOT: the keyboard drops off USB and comes back
        window.__log.push("reboot");
        setTimeout(() => { dropHid(this); setTimeout(() => addHid(new Hid()), 300); }, 50);
        return;
      }
      const bytes = Uint8Array.from(r.slice(2).match(/../g).map((h) => parseInt(h, 16)));
      const dv = new DataView(bytes.buffer);
      setTimeout(() => this.ls.forEach((f) => f({ data: dv, reportId: 0 })), 1);
    }
  }
  const addHid = (d) => { hid.push(d); hidL.connect.forEach((f) => f({ device: d })); };
  const dropHid = (d) => { hid.splice(hid.indexOf(d), 1); hidL.disconnect.forEach((f) => f({ device: d })); };
  addHid(new Hid());
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => [...hid], requestDevice: async () => [...hid], addEventListener: (t, f) => hidL[t] && hidL[t].push(f) } });
  Object.defineProperty(navigator, "usb", { value: { getDevices: async () => [], requestDevice: async () => { throw new Error("none"); }, addEventListener() {} } });
  window.soulDesktop = {
    readBundled: async (rel) => new Uint8Array(await (await fetch("/" + rel)).arrayBuffer()),
    saveFirmware: async () => "C:\\x", installRecoveryDriver: async () => ({ ok: true, code: 0 }),
    saveInfo: async () => "C:\\x", saveSettings: async () => "C:\\x", onCatcher() {}, openCatcher: async () => {},
  };
  window.confirm = () => true;
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const br = bridge();
  ok(/^ready 0/.test(await br.ready), "the real Soul AT32 RongYuan build runs, no wiring yet");

  // The key finder's result on the X68: the 65% shape, every key pressed in
  // order (key i = the shape's key i), written as "Finish and save" does
  const { encodeBlock, WIRE_SCAN, SA } = await import(path.join(root, "app/at32block.mjs"));
  const { shapeKeys, keyPos, KEYCODE: KC } = await import(path.join(root, "app/at32layouts.mjs"));
  const keys = shapeKeys("65");
  const find = (code) => { const i = keys.findIndex((k) => k.code === code); return i < 0 ? SA.NONE : i; };
  const block = encodeBlock({
    name: "Attack Shark X68", numKeys: keys.length, travel: 800, scan: WIRE_SCAN,
    keys: { esc: find(KC.KC_ESCAPE), caps: find(KC.KC_CAPS_LOCK), a: find(KC.KC_A), d: find(KC.KC_D), w: find(KC.KC_W), s: find(KC.KC_S) },
    keySite: keys.map((_, i) => 16 + i), keymap: [keys.map((k) => k.code ?? 0), keys.map((k) => k.fn ?? 1)], keyPos: keys.map(keyPos),
  });
  const A = find(KC.KC_A), D = find(KC.KC_D), W = find(KC.KC_W), S = find(KC.KC_S);
  ok(/^OK 1/.test(await br.line("W " + Buffer.from(block).toString("hex"))), `wiring saved, ${keys.length} keys (A ${A}, D ${D}, W ${W}, S ${S}), keyboard restarted`);

  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.exposeFunction("__bridge", (l) => br.line(l));
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForFunction(() => document.querySelector("#devname").textContent === "Attack Shark X68", null, { timeout: 60000 });
  ok(true, "connected: the program shows the X68 from its wiring block");
  await p.click('.tabs [data-tab="print"]');
  await p.click("#kpstart");
  await p.waitForFunction(() => /Recording/.test(document.querySelector("#kpstate").textContent), null, { timeout: 10000 });
  ok(true, "Key Print is recording");

  // Play: WASD strafing (A and D overlapping now and then), and some typing
  const press = async (k, pct = 70, hold = 60, after = 140) => {
    await br.line(`K ${k} ${pct}`); await br.line(`F ${30 + hold}`);
    await br.line(`K ${k} 0`); await br.line(`F ${after}`);
  };
  const typing = [find(KC.KC_E), find(KC.KC_R), find(KC.KC_Q), find(KC.KC_SPACE)];
  for (let i = 0; i < 12; i++) {
    for (const k of [W, S]) await press(k, 60 + (i % 3) * 5);
    for (const k of typing) await press(k, 80);
    // A held, D pressed in, A let go, D let go
    await br.line(`K ${A} 65`); await br.line("F 80");
    await br.line(`K ${D} 65`); await br.line("F 50");
    await br.line(`K ${A} 0`); await br.line("F 80");
    await br.line(`K ${D} 0`); await br.line("F 160");
  }
  await p.click("#kpstop");
  await p.waitForFunction(() => /Stopped/.test(document.querySelector("#kpstate").textContent) && document.querySelector("#kptable table"), null, { timeout: 30000 })
    .catch(() => {});
  const table = await p.textContent("#kptable");
  const rows = await p.$$eval("#kptable tbody tr", (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent.trim())));
  const presses = Object.fromEntries(rows.map((r) => [r[1], +r[2]]));
  console.log("     read back:", JSON.stringify(presses));
  ok(rows.length >= 8, `the recording is read back: ${rows.length} keys in the table (${table.slice(0, 80)})`);
  ok(presses.A === 12 && presses.D === 12 && presses.W === 12 && presses.S === 12, `W A S D: 12 presses each`);
  ok(["E", "R", "Q", "Space"].every((n) => presses[n] === 12), "E R Q Space: 12 presses each");
  ok(rows.length === 8, "no other key has any: " + rows.map((r) => r[1]).join(" "));
  ok(+(await p.textContent("#kpkeys")) >= 8, `"keys have enough presses": ${await p.textContent("#kpkeys")}`);
  ok(await p.isVisible("#dnabox"), "Your print is drawn: " + (await p.textContent("#dnatype")));

  // Auto optimise: the suggestions go on the keys; Undo takes them off
  // (SOCD only with its box ticked: CS2 and FACEIT ban it)
  await p.click("details.tuck:has(#autosocd) > summary");
  await p.check("#autosocd");
  ok((await p.$$("#autoplanlist li")).length >= 8, "what changes on each key, before it is written: " + (await p.textContent("#autoplanlist li")));
  await p.click("#autoopt");
  await p.waitForFunction(() => /Done: \d+ keys? optimised|Nothing|stopped/.test(document.querySelector("#autoresult").textContent), null, { timeout: 30000 });
  const res = await p.textContent("#autoresult");
  ok(/Done: \d+ keys optimised/.test(res) && +res.match(/Done: (\d+)/)[1] >= 8, "Auto optimise: " + res.slice(0, 120));
  ok(!(await p.$$eval("#autoplanlist li", (e) => e.filter((x) => /\u2192/.test(x.textContent)).length)), "every key has the numbers the plan said (this is the real firmware)");
  ok(/A \+ D: SOCD (last input wins|deeper key wins)/.test(res), "Auto optimise writes SOCD on A + D");
  await p.click("#autoundo");
  await p.waitForFunction(() => /Undone/.test(document.querySelector("#autoresult").textContent), null, { timeout: 30000 });
  ok(true, "Undo puts the keys back");
  // The SOCD page reads Key Print's advice for the finder's pairs
  await p.click('.tabs [data-tab="socd"]');
  await p.click('.subtabs [data-tab="socd"]');
  await p.click("details.tuck:has(#pairs) > summary");
  await p.click("#pairsread");
  await p.waitForFunction(() => document.querySelector("#pairs .pair"), null, { timeout: 10000 });
  const pairsText = await p.textContent("#pairs");
  ok(/Last input wins \(you roll|Deeper key wins \(/.test(pairsText) && /\d+ direction changes, \d+ with both down/.test(pairsText),
    "SOCD page: Key Print's advice for A + D " + (pairsText.match(/\d+ direction changes[^)]*\)?/) || [""])[0]);
  await p.screenshot({ path: "/tmp/ui-at32-keyprint.png" }).catch(() => {});
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
  br.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
