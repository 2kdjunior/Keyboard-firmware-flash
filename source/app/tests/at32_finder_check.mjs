// The key finder (app/at32finder.mjs) against the real Soul AT32 firmware
// code (fw/src/soul_at32.c) running on pretend keyboards
// (fw/keyboards/soul-at32/tests/sa_bridge.c). Builds the bridge with cc.
//
//   node app/tests/at32_finder_check.mjs
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Keyboard } from "../protocol.mjs";
import { At32Finder, FinderError } from "../at32finder.mjs";
import { decodeBlock, site, siteAddr, siteInput, pinName, ADC_PIN, FLAG } from "../at32block.mjs";
import { READY_MAPS, mapKeys, readyMapFor } from "../at32maps.mjs";
import { shapeKeys, keyPos, KEYCODE, SHAPE_IDS, withLiveFn } from "../at32layouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
// BIN_TAG: a suffix for the test programs, for runs side by side
const tag = process.env.BIN_TAG || "";
const bridgeBin = `/tmp/sa_bridge_check${tag}`;
const checkBin = `/tmp/sa_host_check${tag}`;
const fwSrc = ["soul_at32.c", "soul_rescue.c", "soul_wiring.c", "soul_finder.c"].map((f) => `${root}/fw/src/${f}`);
const cc = (out, main, board = "sa_fake_board.c") => execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  ...fwSrc, `${T}/${main}`, `${T}/${board}`, "-o", out]);
cc(bridgeBin, "sa_bridge.c");
cc(checkBin, "sa_host_test.c");
// The universal finder's pretend boards (fw/tests/finder/fake.c) as Soul AT32 keyboards
const ubridgeBin = `/tmp/sa_ubridge_check${tag}`;
cc(ubridgeBin, "sa_ubridge.c", "sa_universal_board.c");

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log("FAIL", msg); } };

function bridge(bin = bridgeBin) {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"] });
  let buf = "";
  const waiting = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      waiting.shift()?.(line);
    }
  });
  const line = (s) => new Promise((res) => { waiting.push(res); p.stdin.write(s + "\n"); });
  const tx = async (out) => {
    const r = await line("C " + Buffer.from(out).toString("hex"));
    return new Uint8Array(Buffer.from(r.slice(2), "hex"));
  };
  return { line, tx, close: () => p.stdin.end() };
}

// One press and what the finder makes of it. Held until the finder has looked
// three times, then let go: by a clock (it was 15 ms) a busy PC let go before
// the second look, and the finder waited for good for a press that was over.
async function tap(f, b, key, more = {}) {
  const stop = new AbortController(), look = f.top;
  let looks = 0, seen = () => {};
  f.top = async (...a) => {
    const r = await look.apply(f, a);
    if (++looks > 500) stop.abort();       // never found: say so instead of waiting for good
    seen(); return r;
  };
  try {
    const got = f.waitForKey({ poll: 1, signal: stop.signal, ...more }).catch((e) => { console.log(`  ${key}: ${e.message}`); return { site: -1, delta: 0 }; });
    await b.line(`${key} 100`);
    const from = looks;
    await Promise.race([got, new Promise((res) => { seen = () => { if (looks >= from + 3) res(); }; })]);
    await b.line(`${key} 0`);
    return await got;
  } finally { f.top = look; }
}

async function run(model, shape, siteOf, expect, planSiteOf = siteOf) {
  const b = bridge();
  await b.line(`M ${model}`);
  if (model === "ry") await b.line(`E ${3 * 16 + 2} 1`); // a radio IRQ line, driven high
  const kb = new Keyboard(b.tx, 110);
  const logs = [];
  const f = new At32Finder(kb, { log: (s) => logs.push(s) });
  const info = await f.info();
  ok(info.state === 0, `${model}: blank keyboard (state ${info.state})`);
  let res;
  try {
    res = await f.discover();
  } catch (e) {
    console.log(logs.join("\n"));
    throw e;
  }
  const plan = res.plan;
  ok(JSON.stringify(plan.addr) === JSON.stringify(expect.addr), `${model}: address pins ${plan.addr.map(pinName)} (want ${expect.addr.map(pinName)})`);
  ok(plan.clock === expect.clock, `${model}: clock ${pinName(plan.clock)}`);
  ok(plan.reset === expect.reset, `${model}: reset ${pinName(plan.reset)}`);
  ok(JSON.stringify(plan.inputs) === JSON.stringify(expect.inputs), `${model}: inputs ${plan.inputs}`);

  // Press every key of the shape, one at a time
  const keys = shapeKeys(shape);
  const found = [];
  for (let i = 0; i < keys.length; i++) {
    const s = siteOf(i);
    const got = await tap(f, b, `P ${s}`);
    if (got.site !== planSiteOf(i)) { ok(false, `${model}: key ${keys[i].label} found at ${got.site}, pressed ${s}`); break; }
    found.push({ ...keys[i], site: got.site, delta: got.delta, pos: keyPos(keys[i]) });
  }
  ok(found.length === keys.length, `${model}: all ${keys.length} keys found (${found.length})`);
  const travel = Math.min(...found.map((k) => Math.abs(k.delta)));
  ok(travel > 500, `${model}: travel ${travel}`);
  ok(found.every((k) => Math.sign(k.delta) === expect.sign), `${model}: pressed direction`);
  const timing = await f.tuneTiming(found.map((k) => k.site), travel);
  ok(timing.settleUs === 20, `${model}: timing ${timing.settleUs} us (Clean Read: never under 20)`);
  const block = f.buildBlock(found, { name: `Pretend ${model}`, timing });
  writeFileSync(`/tmp/sa_${model}${tag}.bin`, block);
  const c = JSON.parse(execFileSync(checkBin, [`/tmp/sa_${model}${tag}.bin`]).toString());
  ok(c.reason === 0 && c.check_ok, `${model}: firmware accepts the JS block ${JSON.stringify(c)}`);
  const dec = decodeBlock(block);
  ok(dec.checkOk && dec.numKeys === keys.length, `${model}: block decodes`);
  ok(!!(dec.scan.flags & FLAG.INVERT) === (expect.sign < 0), `${model}: invert flag`);
  ok(!(dec.scan.flags & FLAG.WEAK), `${model}: committed scan drives normally`);
  const esc = keys.findIndex((k) => k.code === KEYCODE.KC_ESCAPE), a = keys.findIndex((k) => k.code === KEYCODE.KC_A);
  ok(dec.keys.esc === esc && dec.keys.a === a, `${model}: Esc / A indexes`);

  await f.commit(block);
  const st = await b.line("B");
  ok(st === "OK 1", `${model}: keyboard runs the wiring after a power cycle (${st})`);
  const v0 = (await b.line("A")).split(" ").slice(1).map(Number);
  await b.line(`P ${siteOf(a)} 100`);
  const v1 = (await b.line("A")).split(" ").slice(1).map(Number);
  ok(v1[a] > v0[a] + 500, `${model}: key A reads deeper when pressed (${v0[a]} -> ${v1[a]})`);
  ok(Math.abs(v1[a + 1] - v0[a + 1]) < 20, `${model}: the key next to it does not move`);
  ok(v0[keys.length] === 0, `${model}: unused key slots read 0`);
  const info2 = await f.info();
  ok(info2.state === 1 && info2.numKeys === keys.length, `${model}: info after setup`);
  let refused = false;
  try { await f.discover(); } catch (e) { refused = e instanceof FinderError; }
  ok(refused, `${model}: finder refuses on a set-up keyboard`);
  const back = await f.readBlock();
  ok(Buffer.from(back).equals(Buffer.from(block)), `${model}: the block reads back`);
  const s = (await b.line("S")).split(" ");
  ok(s[1] === "0", `${model}: never drove a pin something else drives (${s[1]})`);
  ok(s[2] === "0", `${model}: never touched a USB / SWD / crystal pin (${s[2]})`);
  await f.forget();
  ok((await f.info()).state === 0, `${model}: forget the wiring`);
  b.close();
}

const P = (port, pin) => port * 16 + pin;
await run("ry", "60", (i) => site(i % 14, Math.floor(i / 14), 0),
  { addr: [P(2, 6), P(2, 7), P(2, 8)], clock: P(0, 5), reset: P(0, 4), inputs: [2], sign: -1 });
// The pretend V2 board's inputs in its own order; the finder lists them by channel
const V2 = [3, 4, 5, 6, 7, 14, 15, 8, 9], V2_SORTED = [...V2].sort((x, y) => x - y);
await run("v2", "65", (i) => site(0, i % 8, Math.floor(i / 8)),
  { addr: [P(2, 1), P(2, 2), P(2, 3)], clock: 255, reset: 255, inputs: V2_SORTED, sign: 1 },
  (i) => site(0, i % 8, V2_SORTED.indexOf(V2[Math.floor(i / 8)])));

// Two keys at once, one rolled into the next, and a run gone on with later
{
  const b = bridge(); await b.line("M ry");
  const f = new At32Finder(new Keyboard(b.tx, 110)); await f.discover();
  // go(f): what happens to the keys while the finder waits for one
  const looks = async (go) => { const look = f.top; let n = 0, seen = () => {}; f.top = async (...a) => { const r = await look.apply(f, a); n++; seen(); return r; };
    const after = (k) => new Promise((res) => { const at = n + k; seen = () => { if (n >= at) res(); }; });
    const got = f.waitForKey({ poll: 1 }); try { await go((k) => Promise.race([after(k), got])); return await got; } finally { f.top = look; } };
  const Q = site(3, 1, 0), W = site(4, 1, 0), A = site(3, 2, 0);
  const both = (x, y) => looks(async (after) => { await b.line(`P ${x} 100`); await b.line(`P ${y} 95`); await after(4); await b.line(`P ${x} 0`); await after(3); await b.line(`P ${y} 0`); });
  let g = await both(Q, W); ok(g.two === W || g.site === W, `two keys side by side at once: said (${g.site}, ${g.two})`);
  g = await both(Q, A); ok(g.two === A || g.site === A, `two keys above each other: said (${g.site}, ${g.two})`);
  g = await looks(async (after) => { await b.line(`P ${Q} 100`); await after(5); await b.line(`P ${W} 100`); await after(4); await b.line(`P ${Q} 0`); await after(3); });
  ok(g.site === Q && g.two === undefined, "the next key pressed before the first is up: still the first one"); await b.line(`P ${W} 0`);
  g = await looks(async (after) => { await b.line(`P ${Q} 100`); await b.line(`P ${W} 40`); await after(4); await b.line(`P ${W} 0`); await b.line(`P ${Q} 0`); });
  ok(g.site === Q && g.two === undefined, "a finger that brushes the next key doesn't count");
  // unplugged, and looked at again
  const was = f.wiring(), place = f.placeOf(W);
  await b.line("B"); const f2 = new At32Finder(new Keyboard(b.tx, 110)); await f2.discover();
  ok(f2.wiring() === was && f2.siteOf(place) === W, "the same keyboard later: the same wiring, the key at its place");
  f2.plan = { ...f2.plan, inputs: [5, ...f2.plan.inputs] }; f2.sites = [W, W + 1];
  ok(f2.siteOf(place) === W + 1 && f2.siteOf([4, 1, 9]) === null, "also when the inputs come in another order; an input that is gone is no place");
  b.close();
}

// The MAD Light 60 HE (sensors that all rest alike, three ADC pins that are
// no sensors, one of them jumping by 1100): the finder gets every key, at its
// own place and not at the empty place after it
const MAP = READY_MAPS[0], MKEYS = mapKeys(MAP);
const ML_FOUND = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15]; // PC4 (ch14) dropped
await run("ml60", MAP.shape, (i) => MKEYS[i].site,
  { addr: [P(1, 3), P(1, 4), P(1, 5)], clock: 255, reset: 255, inputs: ML_FOUND, sign: -1 },
  (i) => site(0, siteAddr(MKEYS[i].site), ML_FOUND.indexOf(MAP.inputs[siteInput(MKEYS[i].site)])));

// The ready-made map: no finder, all 61 keys
{
  ok(MKEYS.length === 61 && new Set(MKEYS.map((k) => k.site)).size === 61, "map: 61 keys in 61 places");
  const at = (label, n = 0) => { const k = MKEYS.filter((x) => x.label === label)[n]; return [siteAddr(k.site), pinName(ADC_PIN[MAP.inputs[siteInput(k.site)]])].join(" "); };
  // spot checks against the stock firmware's key table
  for (const [l, want, n] of [["Esc", "1 PB1"], ["W", "4 PC5"], ["A", "0 PC5"], ["S", "5 PC5"], ["D", "0 PA0"], ["Space", "3 PA2"],
    ["Backspace", "7 PA7"], ["Enter", "5 PA7"], ["Shift", "4 PB1", 0], ["Shift", "3 PA7", 1], ["Fn", "1 PA7"], ["Ctrl", "0 PA7", 1]])
    ok(at(l, n) === want, `map: ${l} at select ${at(l, n)} (want ${want})`);
  const checks = MAP.check.map((l) => siteAddr(MKEYS.find((k) => k.label === l).site));
  ok([1, 2, 4].every((bit) => checks.some((a) => a & bit) && checks.some((a) => !(a & bit))), `map: the check keys use every select pin both ways (${checks})`);

  const b = bridge();
  await b.line("M ml60");
  const logs = [];
  const f = new At32Finder(new Keyboard(b.tx, 110), { log: (s) => logs.push(s) });
  const info = await f.info();
  ok(readyMapFor(info) === MAP && !readyMapFor({ vendor: 0 }) && !readyMapFor({ vendor: 2 }), `map: offered on a MadLions Artery board only (vendor ${info.vendor})`);
  const keys = await f.useMap(MAP);
  const only = new Set(keys.map((k) => k.site));
  let hits = 0, delta = 0;
  for (const k of keys) {
    const got = await tap(f, b, `P ${k.site}`, { only });
    if (got.site === k.site) hits++;
    delta = got.delta;
  }
  ok(hits === 61, `map: every key is where the map says (${hits})`);
  const all = keys.map((k) => ({ ...k, delta, pos: keyPos(k) }));
  const timing = await f.tuneTiming(all.map((k) => k.site), Math.abs(delta), all);
  const block = f.buildBlock(all, { name: MAP.name, timing });
  await f.commit(block);
  ok((await b.line("B")) === "OK 1", "map: the keyboard runs it after a power cycle");
  const read = async () => (await b.line("A")).split(" ").slice(1).map(Number);
  await read();
  const v0 = await read();
  let alone = 0;
  for (let i = 0; i < 61; i++) {
    await b.line(`P ${keys[i].site} 100`);
    await read();
    const v = await read();
    await b.line(`P ${keys[i].site} 0`);
    if (v[i] > v0[i] + 700 && v.every((x, j) => j === i || Math.abs(x - v0[j]) < 40)) alone++;
  }
  ok(alone === 61, `map: each of the 61 keys reads its own press and moves no other key (${alone})`);
  const s = (await b.line("S")).split(" ");
  ok(s[1] === "0" && s[2] === "0", `map: never drove a driven pin or touched a USB / SWD pin (${s.slice(1)})`);
  let again = "";
  try { await f.useMap(MAP); } catch (e) { again = e.message; }
  ok(/already set up/.test(again), "map: refused on a set-up keyboard");
  b.close();
  // Other wiring: refused, nothing written
  for (const [model, prep] of [["ry", null], ["v2", null], ["ml60", `E ${P(1, 4)} 1`]]) {
    const o = bridge();
    await o.line(`M ${model}`);
    if (prep) await o.line(prep);
    let why = "";
    try { await new At32Finder(new Keyboard(o.tx, 110)).useMap(MAP); } catch (e) { why = e instanceof FinderError ? e.message : "crash " + e.message; }
    const st = (await o.line("S")).split(" ");
    console.log(`  ${model}${prep ? " (PB4 held)" : ""}: ${why || "accepted (the four check keys decide)"}`);
    if (prep) ok(/PB4 is held/.test(why), "map: a held select pin refuses it");
    ok(!/^crash/.test(why) && st[1] === "0" && st[3] === "0", `map on ${model}: nothing driven or written`);
    o.close();
  }
}

//--------------------------------------------------------------------
// The universal finder: boards the first finder refuses, learnt end to end
// (the first finder tries, refuses, the firmware's finder learns the scan,
// every key pressed, timing, both blocks committed, power cycles)
//--------------------------------------------------------------------
const { decodeWire, STAGE, SF, VALUE } = await import("../at32wire.mjs");

async function runWire(model, expect) {
  const b = bridge(ubridgeBin);
  const [, , nkeysText, usb] = (await b.line(`M ${model}`)).split(" ");
  const forbidden = (await b.line("F")).split(" ").slice(1).map(Number);
  const kb = new Keyboard(b.tx, 110);
  const logs = [];
  const f = new At32Finder(kb, { log: (s) => logs.push(s), forbidden, pollMs: 0 });
  const info = await f.info();
  ok(info.state === 0 && info.universal === 1, `${model}: blank keyboard with the universal finder (${info.state}, ${info.universal})`);
  const steps = [];
  let res;
  try {
    res = await f.discover((t) => steps.push(t));
  } catch (e) {
    console.log(logs.join("\n"));
    ok(false, `${model}: ${e.message}`);
    b.close();
    return;
  }
  ok((res.engine || "first") === (expect.engine || "wire"), `${model}: ${res.engine || "first"} finder (first one said: ${f.firstRefusal || "-"})`);
  if (res.engine !== "wire") { b.close(); return; }
  const w = res.wire;
  ok(JSON.stringify(w.stages.map((s) => s.kind)) === JSON.stringify(expect.kinds), `${model}: stages ${w.stages.map((s) => s.kind)} (${res.text})`);
  ok(w.src.ninputs === expect.inputs && w.hold.length === expect.holds, `${model}: ${w.src.ninputs} inputs, ${w.hold.length} holds`);
  if (expect.check) ok(expect.check(w), `${model}: ${expect.checkText}`);
  ok(steps.some((t) => /Trying each free pin/.test(t)), `${model}: progress in plain words (${steps.length} updates)`);

  // Every physical key, one at a time (the first 61 as a 60% board, the rest as extras)
  const nk = Math.min(Number(nkeysText), 110);
  const shape = shapeKeys("60");
  const found = [];
  for (let i = 0; i < nk; i++) {
    const got = await tap(f, b, `K ${i}`);
    if (found.some((k) => k.site === got.site)) { ok(false, `${model}: key ${i} found where key ${found.find((k) => k.site === got.site).i} was`); break; }
    const k = i < shape.length ? shape[i] : { label: `Extra ${i}`, code: 0, fn: 1, x: i - shape.length, w: 1, y: 5 };
    found.push({ ...k, i, site: got.site, delta: got.delta, pos: keyPos(k) });
  }
  ok(found.length === nk, `${model}: all ${nk} keys found (${found.length})`);
  const travel = Math.min(...found.map((k) => Math.abs(k.delta)));
  ok(travel > 500, `${model}: travel ${travel}`);
  const timing = await f.tuneTiming(found.map((k) => k.site), travel, found);
  ok(timing.settleUs <= 10, `${model}: fast timing ${timing.settleUs} us`);
  const block = f.buildBlock(found, { name: `Pretend ${model}`, timing });
  const dw = decodeWire(block.wire);
  ok(dw.magicOk && dw.checkOk && dw.nkeys === nk && dw.valueMode === expect.value, `${model}: SOULWIRE block with ${dw.nkeys} keys, value mode ${dw.valueMode}`);
  const dec = decodeBlock(block);
  ok(dec.checkOk && dec.scan.flags === FLAG.WIRE && dec.usbPort === Number(usb), `${model}: wiring block points at it (usb ${dec.usbPort})`);
  await f.commit(block);
  const ka = found.findIndex((k) => k.code === KEYCODE.KC_A), a = ka >= 0 ? ka : 5;
  for (let cycle = 0; cycle < 2; cycle++) {
    const st = await b.line("B");
    ok(st === "OK 1", `${model}: runs from the SOULWIRE block after power cycle ${cycle + 1} (${st})`);
    const v0 = (await b.line("A")).split(" ").slice(1).map(Number);
    await b.line(`K ${found[a].i} 100`);
    const v1 = (await b.line("A")).split(" ").slice(1).map(Number);
    await b.line(`K ${found[a].i} 0`);
    ok(v1[a] > v0[a] + 400 && Math.abs(v1[a + 1] - v0[a + 1]) < 40, `${model}: key A reads deeper when pressed (${v0[a]} -> ${v1[a]}), its neighbour stays`);
  }
  const info2 = await f.info();
  ok(info2.state === 1 && info2.wireScan && info2.numKeys === nk, `${model}: info after setup`);
  ok(Buffer.from(await f.readWire()).equals(Buffer.from(block.wire)), `${model}: the SOULWIRE block reads back`);
  ok(Buffer.from(await f.readBlock()).equals(Buffer.from(block)), `${model}: the wiring block reads back`);
  const s = (await b.line("S")).split(" ");
  ok(s[1] === "0", `${model}: never drove a pin something else drives (${s[1]})`);
  ok(s[2] === "0", `${model}: never touched a pin the board keeps off limits (${s[2]})`);
  await f.forget();
  ok((await f.info()).state === 0 && (await f.readWire()).every((x) => x === 0xff), `${model}: forget clears both blocks`);
  if (model === "keychron" || model === "noreset") {   // a run gone on with after the cable was out
    const was = f.wiring(); await b.line("B"); const later = new At32Finder(new Keyboard(b.tx, 110)); await later.discover();
    if (model === "noreset") ok(was === "" && later.wiring() === "", `${model}: a counter that starts anywhere: nothing is kept for later`);
    else ok(later.wiring() === was && found.every((k) => later.siteOf(f.placeOf(k.site)) === k.site), `${model}: looked at again, the same wiring and places`);
  }
  b.close();
}

await runWire("keychron", { kinds: [STAGE.SHIFT], inputs: 6, holds: 1, value: VALUE.INVERT,
  check: (w) => w.stages[0].clock === P(1, 5) && w.stages[0].data === P(1, 3) && w.stages[0].reset === P(3, 2) && w.stages[0].flags & SF.RESET_LOW && w.hold[0] === P(2, 13),
  checkText: "74HC164: clock PB5, data PB3, reset PD2 (active low), sensor power PC13 held" });
await runWire("v1", { kinds: [STAGE.ONE_HOT], inputs: 5, holds: 0, value: VALUE.RAW,
  check: (w) => w.stages[0].npins === 15 && w.stages[0].pins.includes(P(0, 11)) && w.stages[0].flags & SF.ACTIVE_LOW,
  checkText: "15 column lines (active low), PA11 / PA12 among them: USB is on the HS pair" });
await runWire("noreset", { kinds: [STAGE.COUNTER, STAGE.BINARY], inputs: 1, holds: 0, value: VALUE.INVERT,
  check: (w) => w.stages[0].reset === 255 && w.stages[0].flags & SF.SYNC && w.stages[0].states === 16,
  checkText: "counter with no reset line, 16 steps, lines itself up at start" });
await runWire("he16", { kinds: [STAGE.BINARY], inputs: 2, holds: 0, value: VALUE.INVERT,
  check: (w) => JSON.stringify(w.stages[0].pins) === JSON.stringify([P(2, 13), P(2, 14), P(2, 15)]),
  checkText: "select PC13 PC14 PC15: the crystal pins, free on this board" });
await runWire("woot80", { kinds: [STAGE.BINARY], inputs: 6, holds: 4, value: VALUE.FOLD });
// A board the first finder handles stays with it
await runWire("v2", { engine: "first" });

// Live learning on the Fn layer (1.11.0): every shape puts SP_LEARN on the
// L key's Fn layer (and the other menu keys on theirs); withLiveFn fills
// only transparent Fn keys and leaves the rest alone
{
  const K = KEYCODE;
  const LIVE = [["KC_L", "SP_LEARN"], ["KC_LEFT_BRACKET", "SP_LOOSER"], ["KC_RIGHT_BRACKET", "SP_STRICTER"],
    ["KC_K", "SP_LEARN_RESET"], ["KC_J", "SP_NOISE_CHECK"], ["KC_ENTER", "SP_MISSED"],
    ["KC_BACKSPACE", "SP_MISCLICK"],
    // 2.25: actuation and Rapid Trigger from the keyboard
    ["KC_COMMA", "SP_ACTUATION_HIGHER"], ["KC_DOT", "SP_ACTUATION_DEEPER"],
    ["KC_SEMICOLON", "SP_RAPID_TRIGGER_MORE"], ["KC_QUOTE", "SP_RAPID_TRIGGER_LESS"],
    ["KC_T", "SP_RTP_PLUS"]];
  for (const id of SHAPE_IDS) {
    const keys = shapeKeys(id);
    const l = keys.find((k) => k.code === K.KC_L);
    ok(l && l.fn === K.SP_LEARN, `shape ${id}: Fn + L is SP_LEARN (${l && l.fn})`);
    const wrong = LIVE.filter(([a, b]) => keys.find((k) => k.code === K[a])?.fn !== K[b]).map(([a]) => a);
    ok(!wrong.length, `shape ${id}: every live learning key on its Fn key (wrong: ${wrong})`);
    ok(keys.find((k) => k.code === K.KC_1)?.fn === K.KC_F1, `shape ${id}: Fn + 1 still F1`);
  }
  const base = [K.KC_L, K.KC_K, K.KC_T, K.KC_ENTER, K.KC_A, K.KC_J];
  const fn = [K.KC_TRANSPARENT, K.KC_HOME, K.KC_TRANSPARENT, K.KC_NO, K.KC_TRANSPARENT, K.KC_F5];
  const got = withLiveFn(base, fn);
  ok(JSON.stringify(got) === JSON.stringify([K.SP_LEARN, K.KC_HOME, K.SP_RTP_PLUS, K.KC_NO, K.KC_TRANSPARENT, K.KC_F5]),
    `withLiveFn fills only transparent Fn keys over a live key (${got})`);
  ok(JSON.stringify(fn) === JSON.stringify([K.KC_TRANSPARENT, K.KC_HOME, K.KC_TRANSPARENT, K.KC_NO, K.KC_TRANSPARENT, K.KC_F5]),
    "withLiveFn leaves its input alone");
}

console.log(`${n} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
