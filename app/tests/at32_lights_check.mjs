// "Find the lights" (app/at32light.mjs) against a pretend Soul AT32 keyboard
// in JS (at32_lights_mock.mjs): a 65% board the key finder has set up (68
// keys), with the light command (ops 0..6, INFO[28] 2: the probe and the
// bit-bang sender; 1: the older command) and a pretend chain of 70 WS2812
// lights on PA10 (68 under the keys in serpentine order, then 2 underglow),
// GRB unless told otherwise.
// A pretend owner answers the questions from what the lights show and presses
// the key under each lit light (through the keyboard's live key readings).
//
//   node app/tests/at32_lights_check.mjs        (VERBOSE=1: every check)
import { Keyboard } from "../protocol.mjs";
import { At32Finder } from "../at32finder.mjs";
import { decodeBlock, ADC_PIN } from "../at32block.mjs";
import { fnv1a } from "../boardpatch.mjs";
import { pretendKeyboard, PIN, SHAPE, WIRING, LED_KEY } from "./at32_lights_mock.mjs";
import {
  At32Lights, LIGHT_WIRE, LIGHT_OPS, POWER, ORDER, ORDER_BITBANG, TEST, TEST_FLAG, LED_FLAG, DATA_PIN, POWER_PINS, MAP_COLOUR,
  LIKELY_POWER, NEVER_POWER, encodeLight, decodeLight, ledLayout, lightBlockSize, wiringPins, lightTries, powerCandidates, isRailSwitch,
  lightingAvailable, mapLights, buildLights, lightsReport, isModifier, pinName,
} from "../at32light.mjs";

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log("FAIL", msg); } else if (process.env.VERBOSE) console.log("ok  ", msg); };
// The pretend owner: answers from what the lights show
function owner(kbd, { pushPull = false, script = {} } = {}) {
  const asked = [];
  const ask = async (t) => {
    asked.push(t);
    if (/lights come on/.test(t)) return kbd.litList().length > 0;
    const c = kbd.st.lit[0];
    if (/Is it red/.test(t)) return !!c && c.r > c.g && c.r > c.b;
    if (/Is it green/.test(t)) return !!c && c.g > c.r && c.g > c.b;
    throw new Error("unexpected question " + t);
  };
  const askPushPull = async (t) => { asked.push(t); return pushPull; };
  return { asked, ask, askPushPull, script };
}

async function setUp(opts) {
  const kbd = pretendKeyboard(opts);
  // every command sent, in order
  kbd.outs = [];
  const tx = async (out) => { kbd.outs.push(Uint8Array.from(out)); return kbd.tx(out); };
  const kb = new Keyboard(tx, SHAPE.length);
  const finder = new At32Finder(kb);
  const saInfo = await finder.info();
  const blk = decodeBlock(await finder.readBlock());
  const lights = new At32Lights(kb, { pollMs: 1, showMs: 1, restMs: 0, wire: opts?.wire || LIGHT_WIRE });
  return { kbd, kb, finder, saInfo, blk, lights };
}

// The mapping, as the pretend owner does it: the key under the lit light
// (script: { [led]: [actions...] } for wrong keys, back, taken keys)
function mapper(kbd, lights, { script = {} } = {}) {
  const done = {};
  return async (i) => {
    const lit = kbd.litList();
    const plan = script[i];
    if (plan && (done[i] ||= 0) < plan.length) {
      const a = plan[done[i]++];
      if (a.press !== undefined) { kbd.press(a.press); return { key: await lights.waitKey({ numKeys: SHAPE.length }) }; }
      return a;
    }
    if (!lit.length) return { end: true };
    if (lit.length !== 1) throw new Error(`more than one light on (${lit})`);
    const key = LED_KEY[lit[0]];
    if (key === undefined) return { none: true };
    kbd.press(key);
    return { key: await lights.waitKey({ numKeys: SHAPE.length }) };
  };
}

// ---------------------------------------------------------------------------
// 1. The block: encode / decode round trip, the check, the layout
// ---------------------------------------------------------------------------
{
  const max = 128;
  ok(lightBlockSize(max) === 4 + 7 + 110 + max * 3 + 4, `block size ${lightBlockSize(max)} = 4 + 7 + 110 + 3 * max + 4`);
  const keyLed = new Array(110).fill(255);
  keyLed[0] = 0; keyLed[5] = 1; keyLed[67] = 69;
  const b = { dataPin: 10, powerPin: 42, powerMode: POWER.PULL_UP, order: ORDER.RGB, count: 70, maxBrightness: 140, keyLed,
    points: [...Array(70).keys()].map((i) => [i * 3, i % 65]), flags: [...Array(70).keys()].map((i) => (i < 68 ? 4 : 2)) };
  const bytes = encodeLight(b, max);
  ok(new TextDecoder().decode(bytes.slice(0, 4)) === "SLIT" && bytes[4] === 1, "magic SLIT, version 1");
  ok(bytes[5] === 10 && bytes[6] === 42 && bytes[7] === 1 && bytes[8] === 1 && bytes[9] === 70 && bytes[10] === 140, "header bytes in order: data, power, mode, order, count, brightness");
  ok(bytes[11] === 0 && bytes[16] === 1 && bytes[11 + 67] === 69 && bytes[11 + 1] === 255 && bytes[11 + 109] === 255, "key_led per Soul key, 255 none, 110 of them");
  ok(bytes[121] === 0 && bytes[122] === 0 && bytes[121 + 2 * 69] === 207 && bytes[121 + 2 * 69 + 1] === 4, "points (x, y) per light after key_led");
  ok(bytes[121 + 256] === 4 && bytes[121 + 256 + 69] === 2 && bytes[121 + 256 + 70] === 0, "flags per light after the points");
  const check = new DataView(bytes.buffer).getUint32(bytes.length - 4, true);
  let h = 2166136261;
  for (let i = 0; i < bytes.length - 4; i++) h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
  ok(check === h && check === fnv1a(bytes, bytes.length - 4), `check is FNV-1a over everything before it (${check.toString(16)})`);
  const d = decodeLight(bytes, max);
  ok(d && d.checkOk && d.count === 70 && d.powerPin === 42 && d.order === ORDER.RGB && d.maxBrightness === 140, "decodes back");
  ok(JSON.stringify(d.keyLed) === JSON.stringify(keyLed) && JSON.stringify(d.points.slice(0, 70)) === JSON.stringify(b.points)
    && JSON.stringify(d.flags.slice(0, 70)) === JSON.stringify(b.flags), "key_led, points and flags round trip");
  ok(decodeLight(bytes).max === max, "max worked out from the size");
  const bad = bytes.slice(); bad[200] ^= 1;
  ok(!decodeLight(bad, max).checkOk, "a changed byte fails the check");
  ok(decodeLight(new Uint8Array(lightBlockSize(max)), max) === null, "no magic: not a light block");
  const np = encodeLight({ ...b, powerPin: POWER.NONE, powerMode: 1 }, max);
  ok(np[6] === 255 && np[7] === 0, "no power pin: 255, mode 0");
  let threw = false;
  try { encodeLight({ ...b, count: 129 }, max); } catch { threw = true; }
  ok(threw, "more lights than max refused");
}

// ---------------------------------------------------------------------------
// 2. Points and flags
// ---------------------------------------------------------------------------
{
  const blk = decodeBlock(WIRING);
  const keyLed = new Array(110).fill(255);
  LED_KEY.forEach((k, led) => { keyLed[k] = led; });
  const { points, flags } = ledLayout(blk.keyPos, keyLed, 70, blk.keymap[0]);
  ok(points.length === 70 && points.every((p) => p[0] >= 0 && p[0] <= 224 && p[1] >= 0 && p[1] <= 64), "70 points, x 0..224, y 0..64");
  const esc = points[keyLed[0]], del = points[keyLed[14]], right = points[keyLed[67]];
  ok(esc[0] === 0 && esc[1] === 0, `Esc top left (${esc})`);
  ok(del[0] === 224 && del[1] === 0, `Del top right (${del})`);
  ok(right[0] === 224 && right[1] === 64, `Right arrow bottom right (${right})`);
  const space = points[keyLed[61]];
  ok(space[1] === 64 && space[0] > 60 && space[0] < 120, `Space on the bottom row, left of middle (${space})`);
  ok(flags[keyLed[0]] === LED_FLAG.MODIFIER && flags[keyLed[44]] === LED_FLAG.MODIFIER && flags[keyLed[58]] === LED_FLAG.MODIFIER
    && flags[keyLed[63]] === LED_FLAG.MODIFIER, "Esc, Shift, Ctrl, Fn are modifiers (1)");
  ok(flags[keyLed[16]] === LED_FLAG.KEYLIGHT && flags[keyLed[61]] === LED_FLAG.KEYLIGHT && flags[keyLed[1]] === LED_FLAG.KEYLIGHT, "Q, Space, 1 are key lights (4)");
  ok(flags[68] === LED_FLAG.UNDERGLOW && flags[69] === LED_FLAG.UNDERGLOW, "the two lights with no key are underglow (2)");
  ok(points[68][1] === 64 && points[69][1] === 64 && points[68][0] === 0 && points[69][0] === 224, `underglow at the end of the chain along the bottom edge (${points[68]} ${points[69]})`);
  // a light with no key between two key lights sits between them
  const k2 = [...keyLed]; k2[1] = 255;
  const mid = ledLayout(blk.keyPos, k2, 70, blk.keymap[0]);
  ok(mid.flags[1] === LED_FLAG.UNDERGLOW && mid.points[1][0] === Math.round((points[0][0] + points[2][0]) / 2), `a keyless light between two key lights gets their middle (${mid.points[1]})`);
  ok(isModifier(193) && !isModifier(2), "Fn (layer key) is a modifier, A is not");
}

// ---------------------------------------------------------------------------
// 3. Pins the wiring uses; the probe's candidates; the visual tries, in order
// ---------------------------------------------------------------------------
{
  const used = wiringPins(decodeBlock(WIRING));
  ok(["PC6", "PC7", "PC8", "PA8"].every((p) => used.has(PIN(p))) && used.has(ADC_PIN[9]) && !used.has(PIN("PC10")), "wiring pins: select, hold and sensor pins");
  // the X68 as its board shows it: five row power switches, 15 sensor inputs (SOULWIRE)
  const wire = { stages: [{ kind: 2, flags: 0x10, pins: [PIN("PA8"), PIN("PC6"), PIN("PC7"), PIN("PC8"), PIN("PC9")], clock: 255, data: 255, reset: 255, latch: 255 }],
    hold: [], src: { kind: 1, ch: [...Array(15).keys()], spi: [[255, 255, 255], [255, 255, 255]], spiCs: 255 } };
  const blkWire = { ...decodeBlock(WIRING), scan: { wire: true } };
  const usedW = wiringPins(blkWire, wire);
  ok(["PA8", "PC6", "PC9", "PC4", "PA0"].every((p) => usedW.has(PIN(p))) && !usedW.has(PIN("PC10")), "SOULWIRE pins: row switches and sensor inputs");

  // The probe's candidates: every pin Soul may use, the likely ones first
  const { saInfo } = await setUp({});
  const c = powerCandidates(usedW, saInfo.usable);
  ok(["PB13", "PB8", "PB9", "PF7", "PC13"].every((p, i) => c[i] === PIN(p)), `PB13, PB8, PB9, PF7, PC13 first (${c.slice(0, 6).map(pinName).join(" ")})`);
  ok(c.every((p) => saInfo.usable.includes(p) && !usedW.has(p)), "only pins Soul may use that the wiring doesn't");
  const never = ["PA10", "PA11", "PA12", "PA13", "PA14", "PB11", "PB14", "PB15", "PC14", "PC15", "PF0", "PF1"];
  ok(never.every((p) => !c.includes(PIN(p))) && never.every((p) => NEVER_POWER.has(PIN(p))), "never the data pin, USB, SWD, the crystals or PB11 (not bonded out)");
  ok(saInfo.usable.includes(PIN("PB11")) && !c.includes(PIN("PB11")), "PB11 left out even when INFO lists it");
  ok(c.includes(PIN("PA15")) && c.includes(PIN("PD2")) && c.includes(PIN("PF4")) && c.length === new Set(c).size, `the rest follow, once each (${c.length} pins)`);
  const c0 = powerCandidates(new Set(), []);
  ok(c0[0] === PIN("PB13") && c0.includes(PIN("PC10")) && c0.every((p) => !NEVER_POWER.has(p)), "INFO lists no pins: every Soul AT32 pin but the never ones");
  ok(powerCandidates(new Set(), [PIN("PC11"), PIN("PB13"), PIN("PA12")]).join() === [PIN("PB13"), PIN("PC11")].join(), "a short usable list: PB13 first, USB left out");

  // The visual tries (older firmware, and the last resort)
  ok(POWER_PINS.slice(0, 5).join() === LIKELY_POWER.join(), "visual tries: the likely pins first");
  const t = lightTries(usedW);
  ok(t.length <= 12, `at most 12 tries (${t.length})`);
  ok(t[0].powerPin === POWER.NONE, "first try: the data pin alone");
  ok(t[1].powerPin === PIN("PB13") && t[1].powerMode === POWER.PULL_UP, "then PB13 with the weak pull-up");
  const ups = t.filter((x) => x.powerMode === POWER.PULL_UP), downs = t.filter((x) => x.powerMode === POWER.PULL_DOWN);
  ok(ups.length === 7 && downs.length === 4 && t.indexOf(downs[0]) > t.indexOf(ups[6]), "weak pull-ups first (7 pins), then pull-downs (4)");
  ok(t.every((x) => !usedW.has(x.powerPin) && x.powerPin !== DATA_PIN), "never a wiring pin or the data pin");
  ok(t.every((x) => x.powerMode !== POWER.HIGH && x.powerMode !== POWER.LOW), "no push-pull without the owner's yes");
  const t2 = lightTries(new Set([PIN("PB13"), PIN("PB8")]));
  ok(t2[1].powerPin === PIN("PB9"), "pins the wiring uses are skipped");
  const t3 = lightTries(usedW, [PIN("PC11"), PIN("PB13")]);
  ok(t3.length === 5 && t3[1].powerPin === PIN("PB13") && t3[2].powerPin === PIN("PC11") && t3[3].powerMode === POWER.PULL_DOWN, "only pins Soul may use");
  const pp = lightTries(usedW, [], true);
  ok(pp.length === 7 && pp[0].powerPin === PIN("PB13") && pp[0].powerMode === POWER.HIGH && pp.slice(0, 5).every((x) => x.powerMode === POWER.HIGH)
    && pp.slice(5).every((x) => x.powerMode === POWER.LOW), "push-pull list: PB13 high first, 5 high then 2 low");
}

// ---------------------------------------------------------------------------
// 4. Lighting page flag; INFO says the light command exists (and which)
// ---------------------------------------------------------------------------
{
  ok(!lightingAvailable({ light: false }, { present: true, saved: true }), "no light command: no Lighting page");
  ok(!lightingAvailable({ light: true }, { present: true, saved: false }), "lights not saved: no Lighting page");
  ok(!lightingAvailable({ light: true }, { present: false, saved: true }), "no driver: no Lighting page");
  ok(lightingAvailable({ light: true }, { present: true, saved: true }), "lights saved: Lighting page");
  ok(!lightingAvailable(null, null), "nothing known: no Lighting page");
  const a = await setUp({ light: false });
  ok(a.saInfo.light === false && a.saInfo.lightOps === 0 && a.saInfo.state === 1, "INFO byte 28 = 0: no light command");
  const b = await setUp({ lightOps: 1 });
  ok(b.saInfo.light === true && b.saInfo.lightOps === 1 && b.saInfo.rawAdc === true && b.saInfo.driveSample === true, "INFO byte 28 = 1: the older light command (26, 27 still read)");
  const c = await setUp({});
  ok(c.saInfo.light === true && c.saInfo.lightOps === LIGHT_OPS.PROBE, "INFO byte 28 = 2: the light command with the probe and the bit-bang sender");
  // Nothing saved: the new firmware says 255 / 0, the older one leaves junk; both ignored
  const ni = await c.lights.info();
  ok(!ni.saved && ni.dataPin === null && ni.powerPin === null && ni.count === 0 && ni.order === null && ni.maxBrightness === null, "new firmware, nothing saved: no fields");
  const oi = await b.lights.info();
  ok(!oi.saved && oi.dataPin === null && oi.powerPin === null && oi.count === 0 && oi.maxBrightness === null && b.lights.maxBrightness === null,
    "older firmware, nothing saved: its junk fields ignored");
  for (const [label, s, i] of [["new", c.saInfo, ni], ["older", b.saInfo, oi]]) {
    const rep = lightsReport({ saInfo: s, light: i });
    const line = rep.split("\n").find((l) => l.startsWith("light info"));
    ok(/no block saved/.test(line) && !/data|power|count|order|brightness|PE8|PA5|undefined|null/.test(line), `${label} firmware, nothing saved: report says "no block saved" (${line})`);
  }
}

// ---------------------------------------------------------------------------
// 5. The whole flow
// ---------------------------------------------------------------------------
const lightQs = (asked) => asked.filter((t) => /lights come on/.test(t));
const firmQs = (asked) => asked.filter((t) => /firmly/.test(t));
const find = (r, own, extra = {}) => r.lights.findPin({ ask: own.ask, askPushPull: own.askPushPull, used: wiringPins(r.blk), usable: r.saInfo.usable, lightOps: r.saInfo.lightOps, ...extra });
// the light ops sent, in order: "probe" (op 1 with the probe flag), "test", "off", ...
const lightSeq = (kbd) => kbd.outs.filter((o) => o[0] === LIGHT_WIRE.id && o[1] >= 13 && o[1] <= 19)
  .map((o) => (o[1] === 14 ? (o[12] & TEST_FLAG.PROBE ? "probe" : "test") : ["info", "test", "off", "stage", "commit", "read", "forget"][o[1] - 13]));

async function wholeFlow(opts, { expectTries, expectOrder, script, label }) {
  const r = await setUp(opts);
  const { kbd, lights, saInfo, blk } = r;
  const info = await lights.info();
  ok(info.present && info.max === 128 && !info.saved, `${label}: light info, driver present, max 128, nothing saved`);
  const own = owner(kbd, { pushPull: opts.pushPullYes });
  const pin = await find(r, own);
  if (expectTries === "fail") return { pin, own, kbd, lights, saInfo };
  ok(!pin.failed, `${label}: lights found (${JSON.stringify(pin.tries)})`);
  if (expectTries) {
    const got = pin.tries.map((t) => `${t.powerPin}/${t.powerPin === 255 ? 0 : t.powerMode}${t.bitbang ? "b" : ""}${t.n === 1 ? "1" : ""}`);
    const want = expectTries.map(([p, m, x = ""]) => `${p}/${p === 255 ? 0 : m}${x}`);
    ok(got.join(" ") === want.join(" "), `${label}: shown in order and stopped at the first yes (${got.join(" ")} | want ${want.join(" ")})`);
  }
  const first = kbd.st.sent[0];
  ok(first.count === 128 && first.first === 0 && first.n === 128 && first.rgb.every((c) => c > 0 && c <= 64) && first.data === DATA_PIN, `${label}: the first try lights the first 128 in dim white`);
  ok(kbd.litList().length === 0, `${label}: lights off after the question`);
  const sentBefore = kbd.st.sent.length;
  const order = await lights.findOrder(pin, own.ask);
  ok(order === expectOrder, `${label}: colour order ${order}`);
  ok(kbd.litList().length === 0, `${label}: lights off after the colour question`);
  const steps = [];
  const mapped = await mapLights(lights, pin, order, { next: mapper(kbd, lights, { script }), numKeys: SHAPE.length, onStep: (i, lk, why) => steps.push([i, why?.taken]) });
  ok(mapped && mapped.count === 70, `${label}: the chain ends after 70 lights (${mapped?.count})`);
  const good = LED_KEY.every((k, led) => mapped.keyLed[k] === led);
  ok(good, `${label}: every key has the light under it`);
  ok(mapped.ledKey[68] === -1 && mapped.ledKey[69] === -1, `${label}: the 2 underglow lights have no key`);
  const mapSent = kbd.st.sent.filter((s) => s.n === 1 && s.rgb.join() === MAP_COLOUR.join());
  ok(mapSent.every((s) => s.order === order && s.count === 128), `${label}: each light lit alone in the found colour order`);
  ok(kbd.st.sent.slice(sentBefore).every((s) => s.bitbang === !!pin.bitbang && s.power === pin.powerPin), `${label}: colours and mapping sent with the sender and power pin that lit the lights`);
  ok(kbd.litList().length === 0, `${label}: lights off after the mapping`);
  const block = buildLights(lights, { pin, order, mapped, blk });
  ok(block[8] === (order | (pin.bitbang ? ORDER_BITBANG : 0)), `${label}: block order byte ${block[8]} (bit 1: bit-bang)`);
  await lights.save(block);
  const after = await lights.info();
  ok(after.saved && after.count === 70 && after.order === order && after.bitbang === !!pin.bitbang && after.powerPin === pin.powerPin && after.powerMode === pin.powerMode,
    `${label}: saved, INFO tells it back (${JSON.stringify(after)})`);
  const back = decodeLight(await lights.readSaved(), lights.max);
  ok(back && back.checkOk && Buffer.from(encodeLight(back, lights.max)).equals(Buffer.from(block)), `${label}: read back the same block`);
  ok(back.flags[68] === LED_FLAG.UNDERGLOW && back.flags[mapped.keyLed[0]] === LED_FLAG.MODIFIER && back.flags[mapped.keyLed[16]] === LED_FLAG.KEYLIGHT, `${label}: flags saved`);
  ok(lightingAvailable(saInfo, after), `${label}: Lighting page available now`);
  const report = lightsReport({ saInfo, light: after, pin, used: wiringPins(blk) });
  return { pin, own, kbd, lights, mapped, steps, saInfo, report, block, blk };
}

// The supply is always on (no power pin), SPI lights them
{
  const r = await wholeFlow({}, { expectTries: [[255, 0]], expectOrder: ORDER.GRB, label: "PA10 alone" });
  ok(r.pin.alwaysOn === true && r.kbd.st.probes.length === 1 && r.kbd.st.probes[0].power === 255, "always on: one probe (PA10 alone, high before any power pin), no pin probed");
  ok(lightQs(r.own.asked).length === 1 && firmQs(r.own.asked).length === 0, "one question to find the lights, no push-pull question");
  ok(r.own.asked.every((t) => !/P[A-F]\d|0x|pin/.test(t)), "no pin names or codes in the questions");
  ok(/supply always on .*: yes/.test(r.report) && /power none: before 1 after 1: ok/.test(r.report) && /result: lights came on with power none, spi sender, 128 lights/.test(r.report),
    "report: always on, the probe, SPI lit them");
  await r.lights.forget();
  const f = await r.lights.info();
  ok(!f.saved && !lightingAvailable(r.saInfo, f), "Forget the lights: nothing saved, no Lighting page");
}

// The X68 as the research has it: PB13 push-pull high switches the supply
{
  const pb13 = PIN("PB13");
  const r = await wholeFlow({ power: { pin: pb13, mode: POWER.HIGH }, pushPullYes: true },
    { expectTries: [[pb13, POWER.HIGH]], expectOrder: ORDER.GRB, label: "PB13 high (probe)" });
  ok(r.pin.powerPin === pb13 && r.pin.powerMode === POWER.HIGH && !r.pin.bitbang && r.pin.alwaysOn === false, "PB13 push-pull high found by the probe, SPI lights them");
  ok(lightQs(r.own.asked).length === 1 && firmQs(r.own.asked).length === 1 && r.own.asked.length === 3, `one push-pull question, one light question, one colour question (${r.own.asked.length})`);
  ok(/firmly/.test(r.own.asked[0]), "the push-pull question comes first: the weak probe asks nothing");
  const pr = r.kbd.st.probes;
  const cands = powerCandidates(wiringPins(r.blk), r.saInfo.usable);
  ok(pr.length === 1 + 4 * cands.length, `probes: PA10 alone, every candidate pulled up and down, then high and low (${pr.length}, ${cands.length} candidates)`);
  ok(pr[1].power === pb13 && pr[1].mode === POWER.PULL_UP && pr[1 + 2 * cands.length].power === pb13 && pr[1 + 2 * cands.length].mode === POWER.HIGH, "PB13 probed first in each mode");
  const firstPP = pr.findIndex((x) => x.mode === POWER.HIGH || x.mode === POWER.LOW);
  ok(firstPP === 1 + 2 * cands.length && pr.slice(0, firstPP).every((x) => x.mode !== POWER.HIGH && x.mode !== POWER.LOW), "no push-pull before every weak probe and the owner's yes");
  ok(pr.every((x) => x.power === 255 || cands.includes(x.power)), "only candidates probed");
  ok(pr.every((x) => x.settle === 0), "settle 0: the firmware's own 50 ms");
  const seq = lightSeq(r.kbd);
  ok(seq.every((op, i) => op !== "probe" || seq[i + 1] === "off"), "the power goes off after every probe");
  ok(r.pin.probes.filter(isRailSwitch).map((x) => x.powerPin).join() === String(pb13), "one power switch found: PB13");
  ok(/  power PB13 push-pull high: before 0 after 1: ok, power switch/.test(r.report), "report: the PB13 probe line");
  ok(/  power PB13 pull-up: before 0 after 0: ok\n/.test(r.report), "report: the weak PB13 probe line");
  ok(/power switches found by the probe: PB13 push-pull high/.test(r.report) && /result: lights came on with power PB13 push-pull high, spi sender/.test(r.report), "report: what lit them");
  ok(/light info: .*saved yes data PA10 power PB13 push-pull high count 70 order GRB sender spi/.test(r.report), "report: the saved block");
}

// The probe finds the switch but only the bit-bang sender lights the chain
{
  const pb13 = PIN("PB13");
  const r = await wholeFlow({ power: { pin: pb13, mode: POWER.HIGH }, pushPullYes: true, sender: "bitbang" },
    { expectTries: [[pb13, POWER.HIGH], [pb13, POWER.HIGH, "b"]], expectOrder: ORDER.GRB, label: "bit-bang only" });
  ok(r.pin.bitbang === true && r.pin.tries[0].yes === false && r.pin.tries[1].yes === true, "SPI: no lights; bit-bang: lights");
  ok(r.block[8] === ORDER_BITBANG && decodeLight(r.block, 128).bitbang, "saved with order bit 1 (bit-bang)");
  ok(/result: lights came on with power PB13 push-pull high, bit-bang sender/.test(r.report) && /sender bit-bang/.test(r.report)
    && /  data PA10 power PB13 push-pull high spi 128 lights: ok, no lights/.test(r.report) && /  data PA10 power PB13 push-pull high bit-bang 128 lights: ok, lights came on/.test(r.report),
  "report: SPI tried, bit-bang lit them");
  const outs = r.kbd.outs.filter((o) => o[0] === 0xde && o[1] === 14 && !(o[12] & TEST_FLAG.PROBE));
  ok(outs.slice(1).every((o) => o[12] === TEST_FLAG.BITBANG), "every test after SPI failed carries flags bit 0");
}

// A pull-up switch: found with no question at all before the lights show
{
  const pc10 = PIN("PC10");
  const r = await wholeFlow({ power: { pin: pc10, mode: POWER.PULL_UP } }, { expectTries: [[pc10, POWER.PULL_UP]], expectOrder: ORDER.GRB, label: "PC10 pull-up (probe)" });
  ok(r.own.asked.length === 2 && firmQs(r.own.asked).length === 0, `one light question and one colour question, never push-pull (${r.own.asked.length})`);
  ok(r.kbd.st.probes.every((x) => x.mode !== POWER.HIGH && x.mode !== POWER.LOW), "no push-pull probe");
}

// The supply can light only one at a time: the many-lights tries fail, one light works
{
  const pc10 = PIN("PC10");
  const r = await wholeFlow({ power: { pin: pc10, mode: POWER.PULL_DOWN }, maxLit: 1 },
    { expectTries: [[pc10, POWER.PULL_DOWN], [pc10, POWER.PULL_DOWN, "b"], [pc10, POWER.PULL_DOWN, "1"]], expectOrder: ORDER.GRB, label: "one light" });
  ok(r.pin.n === 1 && !r.pin.bitbang && r.own.asked.some((t) => /even just one/.test(t)), "found with one light, asked about one light");
  ok(/result: lights came on with power PC10 pull-down, spi sender, one light/.test(r.report), "report: one light");
}

// Always on, but only bit-bang lights them
{
  const r = await wholeFlow({ sender: "bitbang" }, { expectTries: [[255, 0], [255, 0, "b"]], expectOrder: ORDER.GRB, label: "always on, bit-bang" });
  ok(r.pin.alwaysOn && r.pin.bitbang && r.pin.powerPin === POWER.NONE && lightQs(r.own.asked).length === 2, "always on: SPI then bit-bang, no power pin");
}

// Nothing found by the probe (PA10 always reads low): the data pin alone,
// then the visual tries (PC11 pull-up lights them)
{
  const pc11 = PIN("PC11");
  const r = await wholeFlow({ power: { pin: pc11, mode: POWER.PULL_UP }, pa10: 0 }, {
    expectTries: [[255, 0], [255, 0, "b"], ...lightTries(new Set()).slice(1, 8).map((t) => [t.powerPin, t.powerMode])],
    expectOrder: ORDER.GRB, label: "probe finds nothing",
  });
  ok(r.pin.powerPin === pc11 && r.pin.powerMode === POWER.PULL_UP && r.pin.alwaysOn === false, "found by the visual tries");
  ok(firmQs(r.own.asked).length === 1, "push-pull asked once (owner: no)");
  ok(r.kbd.st.sent.every((s) => s.mode !== POWER.HIGH && s.mode !== POWER.LOW) && r.kbd.st.probes.every((x) => x.mode !== POWER.HIGH && x.mode !== POWER.LOW), "owner said no: never push-pull");
  ok(/power switches found by the probe: none/.test(r.report), "report: no switch found");
}
// ... and with the owner's yes, the firm visual tries follow without asking again (PB13 push-pull high early)
{
  const pb8 = PIN("PB8");
  const r = await wholeFlow({ power: { pin: pb8, mode: POWER.LOW }, pa10: 0, pushPullYes: true }, {
    expectTries: [[255, 0], [255, 0, "b"], ...lightTries(new Set()).slice(1).map((t) => [t.powerPin, t.powerMode]), ...lightTries(new Set(), [], true).map((t) => [t.powerPin, t.powerMode])],
    expectOrder: ORDER.GRB, label: "probe finds nothing, push-pull",
  });
  ok(firmQs(r.own.asked).length === 1 && r.pin.powerPin === pb8 && r.pin.powerMode === POWER.LOW, "asked once, PB8 low found by the firm visual tries");
  const firstFirm = r.pin.tries.find((t) => t.powerMode === POWER.HIGH);
  ok(firstFirm.powerPin === PIN("PB13"), "PB13 push-pull high is the first firm try");
}

// The colour order on an RGB chip
{
  const r = await wholeFlow({ chip: "RGB" }, { expectTries: [[255, 0]], expectOrder: ORDER.RGB, label: "RGB chip" });
  ok(r.own.asked.some((t) => /Is it red/.test(t)) && r.own.asked.some((t) => /Is it green/.test(t)), "asked red, then green");
  const c = r.kbd.st.sent.filter((s) => s.n === 1 && s.rgb.join() === MAP_COLOUR.join());
  ok(c.length >= 70 && c.every((s) => s.order === ORDER.RGB), "mapping sent in RGB order");
}

// The owner presses a wrong key, goes back one light, presses a key that has
// a light already
{
  const script = {
    5: [{ press: LED_KEY[6] }],          // wrong: the key of light 7
    6: [{ back: true }],                   // back to light 6
    10: [{ press: LED_KEY[0] }],         // Esc already has light 1
  };
  const r = await wholeFlow({}, { expectTries: [[255, 0]], expectOrder: ORDER.GRB, script, label: "wrong key, back, taken" });
  ok(r.steps.some(([i, taken]) => i === 10 && taken === LED_KEY[0]), "a key with a light already is caught");
  ok(r.steps.filter(([i, taken]) => i === 5 && taken === undefined).length === 2, "light 6 asked again after Back one light");
}

// Stop: nothing saved, lights off
{
  const r = await setUp({});
  const own = owner(r.kbd);
  const pin = await find(r, own);
  const res = await mapLights(r.lights, pin, ORDER.GRB, { next: async (i) => (i === 3 ? { stop: true } : mapper(r.kbd, r.lights)(i)), numKeys: SHAPE.length });
  ok(res === null && r.kbd.litList().length === 0 && !(await r.lights.info()).saved, "Stop: nothing saved, lights off");
}

// The exact bytes: a probe and a test
{
  const r = await setUp({ power: { pin: PIN("PB13"), mode: POWER.HIGH } });
  await r.lights.info();
  r.kbd.outs.length = 0;
  const pr = await r.lights.probe(PIN("PB13"), POWER.HIGH);
  const o = r.kbd.outs[0];
  ok([...o.slice(0, 15)].join() === [0xde, 14, 10, 29, 5, 128, 0, 128, 0, 0, 0, 0, 2, 0, 0].join(), `probe bytes: DE 0E 0A 1D 05 80 00 80 00 00 00 00 02 00 (${[...o.slice(0, 15)].map((x) => x.toString(16)).join(" ")})`);
  ok(r.kbd.outs[1][0] === 0xde && r.kbd.outs[1][1] === 15, "then off (op 15)");
  ok(pr.before === 0 && pr.after === 1 && pr.status === 0 && isRailSwitch(pr), "reply: [1] status, [2] after, [3] before");
  r.kbd.outs.length = 0;
  await r.lights.test({ powerPin: PIN("PB13"), powerMode: POWER.HIGH, count: 128, first: 3, n: 1, rgb: [1, 2, 3], order: ORDER.RGB, bitbang: true });
  ok([...r.kbd.outs[0].slice(0, 15)].join() === [0xde, 14, 10, 29, 5, 128, 3, 1, 1, 2, 3, 1, 1, 0, 0].join(), "test bytes: data, power, mode, count, first, n, r, g, b, order, flags (bit 0 bit-bang), settle");
  await r.lights.test({ count: 128, n: 128 });
  ok([...r.kbd.outs[1].slice(0, 15)].join() === [0xde, 14, 10, 255, 0, 128, 0, 128, 40, 40, 40, 0, 0, 0, 0].join(), "no power pin: 255, mode 0, flags 0 (SPI)");
}

// ---------------------------------------------------------------------------
// 6. Older firmware (INFO[28] 1): no probe, the visual tries as before
// ---------------------------------------------------------------------------
{
  const pc10 = PIN("PC10");
  const r = await wholeFlow({ power: { pin: pc10, mode: POWER.PULL_UP }, lightOps: 1 },
    { expectTries: lightTries(new Set()).slice(0, 7).map((t) => [t.powerPin, t.powerMode]), expectOrder: ORDER.GRB, label: "older firmware, PC10 pull-up" });
  ok(r.kbd.st.probes.length === 0 && r.kbd.outs.every((o) => !(o[0] === 0xde && o[1] === 14 && o[12])), "older firmware: never a probe, flags always 0");
  ok(r.pin.alwaysOn === null && !r.pin.bitbang && r.block[8] === 0, "older firmware: SPI, order byte 0 / 1 only");
  ok(/INFO\[28\] 1: older light command, no probe/.test(r.report) && /lights' supply always on: not probed/.test(r.report) && /probes .*; 0\):/.test(r.report), "report: older firmware, no probes");
}
{
  const pb13 = PIN("PB13");
  const r = await wholeFlow({ power: { pin: pb13, mode: POWER.HIGH }, lightOps: 1, pushPullYes: true },
    { expectTries: [...lightTries(new Set()).map((t) => [t.powerPin, t.powerMode]), [pb13, POWER.HIGH]], expectOrder: ORDER.GRB, label: "older firmware, PB13 high" });
  ok(firmQs(r.own.asked).length === 1 && lightQs(r.own.asked).length === 13, `older firmware: 12 weak tries, one push-pull question, PB13 high first (${lightQs(r.own.asked).length})`);
}

// ---------------------------------------------------------------------------
// 7. Refusals
// ---------------------------------------------------------------------------
// The data pin is held by another chip: stop at once, no question
for (const lightOps of [2, 1]) {
  const r = await wholeFlow({ dataHeld: true, lightOps }, { expectTries: "fail", label: "data held" });
  ok(r.pin.failed === "held" && r.pin.tries.length + r.pin.probes.length === 1 && r.own.asked.length === 0, `INFO[28] ${lightOps}: data pin held: stops at the first, nothing asked`);
  const rep = lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), pin: r.pin });
  ok(/data pin held by another chip/.test(rep) && /result: lights not found \(the data pin is held/.test(rep), "the lights report says why");
}
// The keyboard refuses a power pin (status 1): recorded, the next one found
{
  const r = await setUp({ refused: [PIN("PB13")], power: { pin: PIN("PB8"), mode: POWER.PULL_UP } });
  const own = owner(r.kbd);
  const pin = await find(r, own);
  const pb13 = pin.probes.find((x) => x.powerPin === PIN("PB13"));
  ok(!pin.failed && pin.powerPin === PIN("PB8") && pb13.status === TEST.REFUSED && own.asked.length === 1, `a refused power pin is recorded, no question (${own.asked.length} questions)`);
  ok(/  power PB13 pull-up: before 0 after 0: refused/.test(lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), pin })), "report: refused");
}
// Push-pull refused (the pin fails the drive check, status 3): recorded, skipped
{
  const pb13 = PIN("PB13"), pb8 = PIN("PB8");
  const r = await setUp({ ppRefused: [pb13], power: { pin: pb8, mode: POWER.HIGH } });
  const own = owner(r.kbd, { pushPull: true });
  const pin = await find(r, own);
  const st = pin.probes.find((x) => x.powerPin === pb13 && x.powerMode === POWER.HIGH);
  ok(!pin.failed && pin.powerPin === pb8 && pin.powerMode === POWER.HIGH && st.status === TEST.PUSH_PULL_REFUSED && !isRailSwitch(st), "PB13 push-pull refused, PB8 high found");
  ok(/  power PB13 push-pull high: before \S+ after \S+: push-pull refused/.test(lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), pin })), "report: push-pull refused");
}
// No lights anywhere: every probe, every try, failed; the report lists it all
{
  const r = await wholeFlow({ power: { pin: PIN("PA15"), mode: POWER.HIGH }, pa10: 0 }, { expectTries: "fail", label: "no lights" });
  ok(r.pin.failed === "none" && r.pin.tries.length === 2 + 11 && lightQs(r.own.asked).length === 13 && firmQs(r.own.asked).length === 1,
    `none found: PA10 alone both ways + 11 weak tries, asked once about push-pull (${r.pin.tries.length})`);
  ok(r.kbd.st.sent.every((s) => s.mode !== POWER.HIGH && s.mode !== POWER.LOW), "owner said no: never push-pull");
  const rep = lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), pin: r.pin, used: wiringPins(decodeBlock(WIRING)) });
  const probeLines = rep.split("\n").filter((l) => /^  power /.test(l));
  ok(probeLines.length === r.pin.probes.length && probeLines.length > 40, `report: one line per probe (${probeLines.length})`);
  ok(/no lights/.test(rep) && /result: lights not found \(no way tried lit them\)/.test(rep) && /no block saved/.test(rep), "report: the tries, the result, no block saved");
}

// A search that stops half way (the keyboard unplugged at a question): what it
// did so far is still there for the lights report
{
  const r = await setUp({ power: { pin: PIN("PB13"), mode: POWER.HIGH } });
  const own = owner(r.kbd, { pushPull: true });
  let threw = false;
  try { await find(r, { ...own, ask: async () => { throw new Error("unplugged"); } }); } catch { threw = true; }
  const s = r.lights.search;
  ok(threw && s && s.probes.length > 100 && s.tries.length === 1 && s.alwaysOn === false, `stopped at the first question: ${s?.probes.length} probes and 1 try kept`);
  const rep = lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), tries: s.tries, probes: s.probes });
  ok(/  power PB13 push-pull high: before 0 after 1: ok, power switch/.test(rep) && /result: not run/.test(rep), "report from the half-way search");
}

// ---------------------------------------------------------------------------
// 8. The command in one place: the same flow through SCAN ops 13..19
// ---------------------------------------------------------------------------
for (const wire of [{ id: 0xde, op: (n) => [13 + n], outShift: 0 }, { id: 0xde, op: (n) => [13, n], outShift: 1 }]) {
  const label = `framing ${wire.op(1).join(",")}/${wire.outShift}`;
  const r = await setUp({ wire, power: { pin: PIN("PB13"), mode: POWER.HIGH } });
  const info = await r.lights.info();
  ok(info.present && info.max === 128, `${label}: info`);
  const own = owner(r.kbd, { pushPull: true });
  const pin = await find(r, own);
  ok(!pin.failed && pin.powerPin === PIN("PB13") && r.kbd.st.sent[0].data === DATA_PIN && r.kbd.st.sent[0].count === 128, `${label}: probe and test op fields in place`);
  const mapped = await mapLights(r.lights, pin, ORDER.GRB, { next: mapper(r.kbd, r.lights), numKeys: SHAPE.length });
  await r.lights.save(buildLights(r.lights, { pin, order: ORDER.GRB, mapped, blk: r.blk }));
  const back = decodeLight(await r.lights.readSaved(), 128);
  ok((await r.lights.info()).saved && back?.checkOk && back.count === 70, `${label}: save and read back`);
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
