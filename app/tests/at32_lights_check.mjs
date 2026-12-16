// "Find the lights" (app/at32light.mjs) against a pretend Soul AT32 keyboard
// in JS (at32_lights_mock.mjs): a 65% board the key finder has set up (68
// keys), with the light command (ops 0..6) and a pretend chain of 70 WS2812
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
  At32Lights, LIGHT_WIRE, LIGHT_OP, POWER, ORDER, TEST, LED_FLAG, DATA_PIN, POWER_PINS, MAP_COLOUR,
  encodeLight, decodeLight, lightBlockSize, ledLayout, wiringPins, lightTries, lightingAvailable, mapLights, buildLights,
  lightsReport, isModifier,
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
  const kb = new Keyboard(kbd.tx, SHAPE.length);
  const finder = new At32Finder(kb);
  const saInfo = await finder.info();
  const blk = decodeBlock(await finder.readBlock());
  const lights = new At32Lights(kb, { pollMs: 1, showMs: 1, wire: opts?.wire || LIGHT_WIRE });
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
// 3. Pins the wiring uses; the tries, in order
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
  const t = lightTries(usedW);
  ok(t.length <= 12, `at most 12 tries (${t.length})`);
  ok(t[0].powerPin === POWER.NONE, "first try: the data pin alone");
  ok(t[1].powerPin === PIN("PC10") && t[1].powerMode === POWER.PULL_UP, "then PC10 with the weak pull-up");
  const ups = t.filter((x) => x.powerMode === POWER.PULL_UP), downs = t.filter((x) => x.powerMode === POWER.PULL_DOWN);
  ok(ups.length === 7 && downs.length === 4 && t.indexOf(downs[0]) > t.indexOf(ups[6]), "weak pull-ups first (7 pins), then pull-downs (4)");
  ok(t.every((x) => !usedW.has(x.powerPin) && x.powerPin !== DATA_PIN), "never a wiring pin or the data pin");
  ok(t.every((x) => x.powerMode !== POWER.HIGH && x.powerMode !== POWER.LOW), "no push-pull without the owner's yes");
  const t2 = lightTries(new Set([PIN("PC10"), PIN("PC11")]));
  ok(t2[1].powerPin === PIN("PC12"), "pins the wiring uses are skipped");
  const t3 = lightTries(usedW, [PIN("PC11"), PIN("PB13")]);
  ok(t3.length === 5 && t3[1].powerPin === PIN("PC11") && t3[2].powerPin === PIN("PB13") && t3[3].powerMode === POWER.PULL_DOWN, "only pins Soul may use");
  const pp = lightTries(usedW, [], true);
  ok(pp.length <= 6 && pp.every((x) => x.powerMode === POWER.HIGH || x.powerMode === POWER.LOW) && pp[0].powerMode === POWER.HIGH, "push-pull list: high first, at most 6");
  ok(POWER_PINS.length <= 12, "short candidate list");
}

// ---------------------------------------------------------------------------
// 4. Lighting page flag; INFO says the light command exists
// ---------------------------------------------------------------------------
{
  ok(!lightingAvailable({ light: false }, { present: true, saved: true }), "no light command: no Lighting page");
  ok(!lightingAvailable({ light: true }, { present: true, saved: false }), "lights not saved: no Lighting page");
  ok(!lightingAvailable({ light: true }, { present: false, saved: true }), "no driver: no Lighting page");
  ok(lightingAvailable({ light: true }, { present: true, saved: true }), "lights saved: Lighting page");
  ok(!lightingAvailable(null, null), "nothing known: no Lighting page");
  const a = await setUp({ light: false });
  ok(a.saInfo.light === false && a.saInfo.state === 1, "INFO byte 28 = 0: no light command");
  const b = await setUp({});
  ok(b.saInfo.light === true && b.saInfo.rawAdc === true && b.saInfo.driveSample === true, "INFO byte 28 = 1: light command (26, 27 still read)");
}

// ---------------------------------------------------------------------------
// 5. The whole flow: lights on PA10, no power pin, GRB
// ---------------------------------------------------------------------------
async function wholeFlow(opts, { expectTries, expectOrder, script, label }) {
  const { kbd, lights, saInfo, blk } = await setUp(opts);
  const info = await lights.info();
  ok(info.present && info.max === 128 && !info.saved, `${label}: light info, driver present, max 128, nothing saved`);
  const own = owner(kbd, { pushPull: opts.pushPullYes });
  const pin = await lights.findPin({ ask: own.ask, askPushPull: own.askPushPull, used: wiringPins(blk), usable: saInfo.usable });
  if (expectTries === "fail") return { pin, own, kbd, lights };
  ok(!pin.failed, `${label}: lights found (${JSON.stringify(pin.tries)})`);
  ok(pin.tries.length === expectTries.length && pin.tries.every((t, i) => t.powerPin === expectTries[i][0] && (t.powerPin === 255 || t.powerMode === expectTries[i][1])),
    `${label}: tried in order and stopped at the first yes (${pin.tries.map((t) => t.powerPin + "/" + t.powerMode).join(" ")})`);
  const first = kbd.st.sent[0];
  ok(first.count === 128 && first.first === 0 && first.n === 128 && first.rgb.every((c) => c > 0 && c <= 64) && first.data === DATA_PIN, `${label}: each try lights the first 128 in dim white`);
  ok(kbd.litList().length === 0, `${label}: lights off after the question`);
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
  const shown = kbd.st.sent.length && kbd.st.lit;
  ok(shown && kbd.litList().length === 0, `${label}: lights off after the mapping`);
  const block = buildLights(lights, { pin, order, mapped, blk });
  await lights.save(block);
  const after = await lights.info();
  ok(after.saved && after.count === 70 && after.order === order && after.powerPin === pin.powerPin && after.powerMode === pin.powerMode,
    `${label}: saved, INFO tells it back (${JSON.stringify(after)})`);
  const back = decodeLight(await lights.readSaved(), lights.max);
  ok(back && back.checkOk && Buffer.from(encodeLight(back, lights.max)).equals(Buffer.from(block)), `${label}: read back the same block`);
  ok(back.flags[68] === LED_FLAG.UNDERGLOW && back.flags[mapped.keyLed[0]] === LED_FLAG.MODIFIER && back.flags[mapped.keyLed[16]] === LED_FLAG.KEYLIGHT, `${label}: flags saved`);
  ok(lightingAvailable(saInfo, after), `${label}: Lighting page available now`);
  return { pin, own, kbd, lights, mapped, steps, saInfo };
}

{
  const r = await wholeFlow({}, { expectTries: [[255, 0]], expectOrder: ORDER.GRB, label: "PA10 alone" });
  ok(r.own.asked.filter((t) => /lights come on/.test(t)).length === 1, "one question to find the pin");
  ok(r.own.asked.every((t) => !/P[A-F]\d|0x|pin/.test(t)), "no pin names or codes in the questions");
  await r.lights.forget();
  const f = await r.lights.info();
  ok(!f.saved && !lightingAvailable(r.saInfo, f), "Forget the lights: nothing saved, no Lighting page");
}

// A board whose lights need PC10 pulled up (a power switch)
{
  const pc10 = PIN("PC10");
  const r = await wholeFlow({ power: { pin: pc10, mode: POWER.PULL_UP } },
    { expectTries: [[255, 0], [pc10, POWER.PULL_UP]], expectOrder: ORDER.GRB, label: "PC10 pull-up" });
  ok(r.own.asked.length === 3, `two light questions and one colour question (${r.own.asked.length})`);
}

// A board that needs PC12 pulled down: every pull-up first
{
  const pc12 = PIN("PC12");
  const r = await setUp({ power: { pin: pc12, mode: POWER.PULL_DOWN } });
  const own = owner(r.kbd);
  const pin = await r.lights.findPin({ ask: own.ask, used: wiringPins(r.blk), usable: r.saInfo.usable });
  const ups = pin.tries.filter((t) => t.powerMode === POWER.PULL_UP).length;
  ok(!pin.failed && pin.powerPin === pc12 && pin.powerMode === POWER.PULL_DOWN && ups === 7 && pin.tries.length === 11,
    `PC12 pull-down found after the 7 pull-ups (${pin.tries.length} tries)`);
}

// RGB chip: red shows green, the order is swapped
{
  const r = await wholeFlow({ chip: "RGB" }, { expectTries: [[255, 0]], expectOrder: ORDER.RGB, label: "RGB chip" });
  ok(r.own.asked.some((t) => /Is it red/.test(t)) && r.own.asked.some((t) => /Is it green/.test(t)), "asked red, then green");
  // with the order swapped, the mapping colour shows as sent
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
  const { kbd, lights, blk, saInfo } = await setUp({});
  const own = owner(kbd);
  const pin = await lights.findPin({ ask: own.ask, used: wiringPins(blk), usable: saInfo.usable });
  const res = await mapLights(lights, pin, ORDER.GRB, { next: async (i) => (i === 3 ? { stop: true } : mapper(kbd, lights)(i)), numKeys: SHAPE.length });
  ok(res === null && kbd.litList().length === 0 && !(await lights.info()).saved, "Stop: nothing saved, lights off");
}

// ---------------------------------------------------------------------------
// 6. Refusals
// ---------------------------------------------------------------------------
// The data pin is held by another chip: stop at once, no question
{
  const r = await wholeFlow({ dataHeld: true }, { expectTries: "fail", label: "data held" });
  ok(r.pin.failed === "held" && r.pin.tries.length === 1 && r.own.asked.length === 0, "data pin held: stops, nothing asked");
  ok(/data pin held by another chip/.test(lightsReport({ saInfo: { version: 9, light: true }, light: await r.lights.info(), tries: r.pin.tries })), "the lights report says why");
}
// The keyboard refuses a power pin (status 1): skipped, no question
{
  const { kbd, lights, blk, saInfo } = await setUp({ refused: [PIN("PC10")], power: { pin: PIN("PC11"), mode: POWER.PULL_UP } });
  const own = owner(kbd);
  const pin = await lights.findPin({ ask: own.ask, used: wiringPins(blk), usable: saInfo.usable });
  ok(!pin.failed && pin.powerPin === PIN("PC11") && pin.tries[1].status === TEST.REFUSED && own.asked.length === 2,
    `a refused power pin is skipped without a question (${own.asked.length} questions)`);
}
// No lights anywhere: every weak try, then the push-pull question; owner says no
{
  const r = await wholeFlow({ power: { pin: PIN("PC13"), mode: POWER.HIGH } }, { expectTries: "fail", label: "no lights" });
  ok(r.pin.failed === "none" && r.pin.tries.length === 12 && r.own.asked.filter((t) => /lights come on/.test(t)).length === 12, `12 weak tries, 12 questions (${r.pin.tries.length})`);
  const ppq = r.own.asked.filter((t) => /firmly/.test(t));
  ok(ppq.length === 1 && !/P[A-F]\d|0x/.test(ppq[0]), "asked once, in plain words, before switching power on firmly");
  ok(r.kbd.st.sent.every((s) => s.mode !== POWER.HIGH && s.mode !== POWER.LOW), "owner said no: never push-pull");
  ok(/no lights/.test(lightsReport({ saInfo: r.saInfo, light: await r.lights.info(), tries: r.pin.tries })), "the lights report lists the tries");
}
// Push-pull with the owner's yes: the keyboard refuses PC10 push-pull (status 3), PC12 high works
{
  const pc12 = PIN("PC12");
  const r = await wholeFlow({ power: { pin: pc12, mode: POWER.HIGH }, ppRefused: [PIN("PC10")], pushPullYes: true }, {
    expectTries: [[255, 0], ...lightTries(new Set()).slice(1).map((t) => [t.powerPin, t.powerMode]), [PIN("PC10"), POWER.HIGH], [PIN("PC11"), POWER.HIGH], [pc12, POWER.HIGH]],
    expectOrder: ORDER.GRB, label: "push-pull PC12",
  });
  const ppTries = r.pin.tries.filter((t) => t.powerMode === POWER.HIGH);
  ok(ppTries[0].status === TEST.PUSH_PULL_REFUSED && ppTries[0].yes === undefined, "push-pull refused by the keyboard: skipped, no question");
  ok(r.pin.powerMode === POWER.HIGH && r.pin.powerPin === pc12, "push-pull high on PC12 kept");
}

// ---------------------------------------------------------------------------
// 7. The command in one place: the same flow through SCAN ops 13..19
// ---------------------------------------------------------------------------
for (const wire of [{ id: 0xde, op: (n) => [13 + n], outShift: 0 }, { id: 0xde, op: (n) => [13, n], outShift: 1 }]) {
  const label = `framing ${wire.op(1).join(",")}/${wire.outShift}`;
  const { kbd, lights, blk, saInfo } = await setUp({ wire });
  const info = await lights.info();
  ok(info.present && info.max === 128, `${label}: info`);
  const own = owner(kbd);
  const pin = await lights.findPin({ ask: own.ask, used: wiringPins(blk), usable: saInfo.usable });
  ok(!pin.failed && kbd.st.sent[0].data === DATA_PIN && kbd.st.sent[0].count === 128, `${label}: test op fields in place`);
  const mapped = await mapLights(lights, pin, ORDER.GRB, { next: mapper(kbd, lights), numKeys: SHAPE.length });
  await lights.save(buildLights(lights, { pin, order: ORDER.GRB, mapped, blk }));
  const back = decodeLight(await lights.readSaved(), 128);
  ok((await lights.info()).saved && back?.checkOk && back.count === 70, `${label}: save and read back`);
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
