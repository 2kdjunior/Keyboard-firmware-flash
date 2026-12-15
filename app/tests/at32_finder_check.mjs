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
import { decodeBlock, site, pinName, FLAG } from "../at32block.mjs";
import { shapeKeys, keyPos, KEYCODE } from "../at32layouts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const T = path.join(root, "fw/keyboards/soul-at32/tests");
const bridgeBin = "/tmp/sa_bridge_check";
const checkBin = "/tmp/sa_host_check";
const cc = (out, main) => execFileSync("cc", ["-O1", "-DSA_HOST_TEST", `-I${root}/fw/include`, `-I${T}`,
  `${root}/fw/src/soul_at32.c`, `${root}/fw/src/soul_rescue.c`, `${T}/${main}`, `${T}/sa_fake_board.c`, "-o", out]);
cc(bridgeBin, "sa_bridge.c");
cc(checkBin, "sa_host_test.c");

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log("FAIL", msg); } };

function bridge() {
  const p = spawn(bridgeBin, [], { stdio: ["pipe", "pipe", "inherit"] });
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
    const wait = f.waitForKey({ poll: 1 });
    await b.line(`P ${s} 100`);
    await new Promise((r) => setTimeout(r, 15));
    await b.line(`P ${s} 0`);
    const got = await wait;
    if (got.site !== planSiteOf(i)) { ok(false, `${model}: key ${keys[i].label} found at ${got.site}, pressed ${s}`); break; }
    found.push({ ...keys[i], site: got.site, delta: got.delta, pos: keyPos(keys[i]) });
  }
  ok(found.length === keys.length, `${model}: all ${keys.length} keys found (${found.length})`);
  const travel = Math.min(...found.map((k) => Math.abs(k.delta)));
  ok(travel > 500, `${model}: travel ${travel}`);
  ok(found.every((k) => Math.sign(k.delta) === expect.sign), `${model}: pressed direction`);
  const timing = await f.tuneTiming(found.map((k) => k.site), travel);
  ok(timing.settleUs <= 10, `${model}: fast timing ${timing.settleUs} us`);
  const block = f.buildBlock(found, { name: `Pretend ${model}`, timing });
  writeFileSync(`/tmp/sa_${model}.bin`, block);
  const c = JSON.parse(execFileSync(checkBin, [`/tmp/sa_${model}.bin`]).toString());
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

console.log(`${n} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
