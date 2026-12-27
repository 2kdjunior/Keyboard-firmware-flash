// The ready-made key map in the program: Soul AT32 is on a pretend MAD Light
// 60 HE (the real firmware code in sa_bridge), not set up. "Use the ready-made
// key map", a wrong key first, then the four check keys, and the keyboard
// restarts with all 61 keys. Then Stop, and the key finder still starts.
// usage: node at32_map_ui.cjs   (app on 127.0.0.1:$PORT by app/run.py)
//   SHOTS=DIR also saves pictures there
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const bin = process.env.BRIDGE_BIN || "/tmp/sa_bridge_map_ui";
execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  ...["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`),
  `${T}/sa_bridge.c`, `${T}/sa_fake_board.c`, "-o", bin]);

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
  const ls = { connect: [], disconnect: [] }, hid = [];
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
    window.__log.push("boot:" + info.state);
    const fk = fakeKeyboard({ at32 });
    const d = new Hid(async (dd, q) => {
      if (q[0] === 1) {
        window.__log.push("reboot"); await window.__bridge("B");
        setTimeout(() => { hid.splice(hid.indexOf(d), 1); ls.disconnect.forEach((g) => g({ device: d })); setTimeout(soulBoots, 300); }, 50);
        return;
      }
      dd.reply(await fk(q));
    });
    hid.push(d); ls.connect.forEach((g) => g({ device: d }));
  }
  const ready = soulBoots();
  Object.defineProperty(navigator, "hid", { value: { getDevices: async () => (await ready, [...hid]), requestDevice: async () => [], addEventListener: (t, f) => ls[t] && ls[t].push(f) } });
  window.confirm = () => true;
};

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const { READY_MAPS, mapKeys } = await import("../at32maps.mjs");
  const map = READY_MAPS[0], keys = mapKeys(map);
  const br = bridge();
  await br.line("M ml60");
  const b = await chromium.launch();
  const SHOTS = process.env.SHOTS;
  const p = await b.newPage({ viewport: { width: 1180, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await p.exposeFunction("__bridge", (l) => br.line(l));
  await p.addInitScript(mock);
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 8768) + "/?boxes");
  await p.waitForSelector("#finderbox:not(.hidden) #fmap", { timeout: 20000 });
  ok(/MAD Light 60 HE or MAD60 HE V2/.test(await p.textContent("#fready")), "the ready-made key map is offered, by keyboard name");
  if (SHOTS) await (await p.$("#finderbox")).screenshot({ path: `${SHOTS}/map-offer.png` });

  const asks = (label) => p.waitForFunction((l) => document.querySelector("#fask")?.textContent === `Press ${l} all the way down, then let go.`, label, { timeout: 15000 });
  const press = async (label) => {
    const s = keys.find((k) => k.label === label).site, before = await p.textContent("#fnote").catch(() => "");
    // On a busy PC a short press can fall between two of the finder's looks:
    // press again, longer, as a person would
    for (let hold = 170; ; hold *= 2) {
      await br.line(`P ${s} 100`);
      await p.waitForTimeout(hold);
      await br.line(`P ${s} 0`);
      const seen = await p.waitForFunction((t) => document.querySelector("#fnote")?.textContent !== t, before, { timeout: 4 * hold + 1500 }).then(() => true, () => false);
      if (seen) return;
      if (hold > 3000) throw new Error(`${label} pressed five times and not seen`);
    }
  };

  // Stop part way: nothing written, both ways on are open again. On a PC with
  // AZERTY it asks for the key by the letter on its cap: this place is Q there
  const pc = (m) => p.evaluate((l) => { Object.defineProperty(navigator, "keyboard", { configurable: true, value: { getLayoutMap: async () => new Map(l) } }); window.dispatchEvent(new Event("focus")); }, m);
  await pc([["KeyQ", "a"], ["KeyA", "q"], ["KeyW", "z"], ["KeyZ", "w"]]);
  await p.click("#fmap");
  await asks("Q");
  ok((await p.$$eval("#fpic > div", (d) => d.slice(14, 18).map((e) => e.textContent).join(" "))) === "Tab A Z E", "AZERTY: asked by the letter on the cap, and the picture reads A Z E");
  await pc([]);
  await p.click("#fstop");
  await p.waitForFunction(() => /Nothing was written/.test(document.querySelector("#status").textContent));
  ok(!(await p.isDisabled("#fmap")) && !(await p.isDisabled("#fstart")), "Stop: the map and the finder can both be started again");

  await p.click("#fmap");
  await asks("A");
  if (SHOTS) await (await p.$("#finderbox")).screenshot({ path: `${SHOTS}/map-press.png` });
  await press("S");
  ok(/Soul saw S, not A/.test(await p.textContent("#fnote")), "a wrong key is named: " + await p.textContent("#fnote"));
  ok(await p.isHidden("#fskip") && await p.isHidden("#ffinish"), "no Skip or Finish while the map is checked");
  for (const l of map.check) { await asks(l); await press(l); }
  await p.waitForFunction(() => document.querySelector("#devname").textContent === "MAD Light 60 HE", null, { timeout: 30000 });
  const log = await p.evaluate(() => window.__log);
  ok(log.includes("reboot") && log.at(-1) === "boot:1", "the keyboard restarted with its keys set up: " + log.join(","));
  ok((await p.$$eval("#kb > div", (els) => els.length)) >= 61, "the key picture has 61 keys");
  await br.line("A");
  const rest = (await br.line("A")).split(" ").slice(1).map(Number);
  let good = 0;
  for (let i = 0; i < 61; i++) {
    await br.line(`P ${keys[i].site} 100`);
    await br.line("A");
    const v = (await br.line("A")).split(" ").slice(1).map(Number);
    await br.line(`P ${keys[i].site} 0`);
    if (v[i] > rest[i] + 700) good++;
  }
  ok(good === 61, `all 61 keys work (${good})`);
  const s = (await br.line("S")).split(" ");
  ok(s[1] === "0" && s[2] === "0", `never drove a driven pin or a USB/SWD pin (${s.slice(1).join(" ")})`);
  // The lights came on by themselves after the map: the firmware's own light
  // code, on a pretend light chip
  await p.waitForFunction(() => /The lights are on: 65 lights, 61 keys lit/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  const chip = async () => { const [, resets, frames, faults, hex] = (await br.line("L")).split(" "); return { resets: +resets, frames: +frames, faults: +faults, on: hex.match(/../g).map((h) => parseInt(h, 16)) }; };
  let c = await chip();
  ok(c.frames > 0 && c.faults === 0, `the lights are set up after the map: ${c.frames} frames, ${c.faults} faults`);
  let right = 0;
  for (let i = 0; i < 65; i++) {
    await br.line(`X ${i} 200 100 50`);
    const now = (await chip()).on, [r, g, bl] = map.lights.reg[i];
    if (now.filter(Boolean).length === 3 && now[r] > now[g] && now[g] > now[bl] && now[bl] > 0) right++;
    await br.line(`X ${i} 0 0 0`);
  }
  ok(right === 65, `each of the 65 lights alone, red over green over blue on its own lines (${right})`);
  await br.line("B");
  await br.line("X 0 9 9 9"); await br.line("X 0 200 200 200");
  c = await chip();
  ok(c.on.filter(Boolean).length === 3 && c.faults === 0, "after a power cycle the lights come back");
  await br.line("X 0 0 0 0");
  await br.line("A");
  const lit0 = (await br.line("A")).split(" ").slice(1).map(Number);
  ok(rest.slice(0, 61).every((v, i) => Math.abs(v - lit0[i]) < 60), "the keys read the same with the lights on");
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/map-done.png` });

  // Forget it: the same offer again, and the key finder runs too
  await p.click("text=Forget the wiring and find the keys again");
  await p.waitForSelector("#finderbox:not(.hidden) #fmap");
  await p.selectOption("#fshape", "60fn");
  await p.click("#fstart");
  await p.waitForFunction(() => /^Press Esc/.test(document.querySelector("#fask").textContent), null, { timeout: 60000 });
  ok(/3 select pins/.test(await p.textContent("#fnote")), "the key finder works it out as well: " + await p.textContent("#fnote"));
  ok(await p.isVisible("#fskip"), "Skip is back for the key finder");
  await press("Esc");
  ok(/^Esc: found/.test(await p.textContent("#fnote")), "and finds the first key");
  ok(errs.length === 0, "no page errors " + JSON.stringify(errs));
  await b.close();
  br.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
