// Soul AT32 finder report: when the key finder can't work a board out, this
// records what the board looks like to Soul so its wiring can be worked out
// by hand and the finder taught. It only uses the finder's own commands with
// the weak (~40 kOhm) pulls, the same as the finder: nothing is driven,
// nothing is written to flash.
//
//   - every usable pin: does it follow the weak pull-up and pull-down
//   - every ADC channel with all pins floating (average, spread)
//   - each usable pin (driven ones too: a weak pull never fights anything;
//     a sensor power switch behind a transistor does not float) held with
//     the pull-up, then the pull-down: which ADC channels move, how far
//   - the sensor power switch (a pin whose pull wakes inputs that sat near
//     ground): if there is one, it is held on and the whole survey runs
//     again with the sensors powered, every pin pulsed too, and the sensor
//     inputs watched for a few seconds (does the board stay up)
//   - if the keyboard stops answering, what was learnt so far is kept
import { MODE, ADC_PIN, pinName } from "./at32block.mjs";

const fmt = (m) => [...m].map(([c, v]) => `ch${c}=${v.avg}±${v.spread}`).join(" ");
const AWAKE = 300;
const awake = (v) => v > AWAKE && v < 4095 - AWAKE;

export async function finderReport(finder, { progress = () => {}, lines = [], reason = "" } = {}) {
  const out = [];
  const say = (t) => out.push(t);
  try {
    await survey(finder, say, progress, lines, reason);
  } catch (e) {
    say(`STOPPED: the keyboard stopped answering (${e?.message || e}). Everything above was read before that.`);
  }
  return out.join("\n") + "\n";
}

async function survey(finder, say, progress, lines, reason) {
  const info = await finder.info();
  say("Soul AT32 finder report (2)");
  say(`time ${new Date().toISOString()}`);
  say(`info version=${info.version} state=${info.state} vendor=${info.vendor} universal=${info.universal} usbPort=${info.usbPort} crystal=${info.crystal} maxSites=${info.maxSites}`);
  if (reason) say(`finder said: ${reason}`);
  for (const l of lines) say(`log: ${l}`);
  const usable = info.usable.filter((p) => !finder.forbidden.includes(p));
  say(`usable pins (${usable.length}): ${usable.map(pinName).join(" ")}`);
  const chans = ADC_PIN.map((_, c) => c).filter((c) => usable.includes(ADC_PIN[c]));

  // Everything floating, sensors as they come up
  const first = await pass(finder, say, progress, { usable, chans, power: null, pulses: false, span: [0.02, 0.4] });

  // The sensor power switch: the pin and pull that wakes the most inputs
  let power = null;
  for (const t of first.tries) {
    const n = t.woke.length;
    if (n && (!power || n > power.woke.length)) power = t;
  }
  if (!power) {
    say("sensor power switch: none found (no pin's pull woke a sensor input)");
    // Without one, pulse every free pin as before
    await pulses(finder, say, progress, { pins: first.follows, chans, base: first.base, follows: first.follows, span: [0.45, 0.5] });
    progress("Done", 1);
    return;
  }
  const pmode = power.mode === "up" ? MODE.PULL_UP : MODE.PULL_DOWN;
  say(`sensor power switch: ${pinName(power.pin)} pull-${power.mode} wakes ${power.woke.map((c) => `ch${c}`).join(" ")}`);
  say("");
  say(`===== with the sensor power ON (${pinName(power.pin)} pull-${power.mode} held from here on) =====`);
  await finder.setModes([[power.pin, pmode]]);
  await sleep(50);
  const rest = usable.filter((p) => p !== power.pin);
  const on = await pass(finder, say, progress, { usable: rest, chans, power, pulses: true, span: [0.42, 0.5] });

  // Does the board stay up with the sensors powered: inputs every 0.5 s
  progress("Watching the sensors with the power on", 0.95);
  const watch = chans.filter((c) => awake(on.base.get(c).avg));
  const seq = [];
  for (let k = 0; k < 8; k++) {
    await sleep(500);
    const a = await finder.adc(watch, 8);
    seq.push(watch.map((c) => a.get(c).avg).join(","));
  }
  say(`awake inputs over 4 s (${watch.map((c) => `ch${c}`).join(",")}): ${seq.join(" | ")}`);
  await finder.setModes([[power.pin, MODE.FLOAT]]);
  progress("Done", 1);
}

// One survey: probe, ADC, every pin's pulls (and pulses with the power on)
async function pass(finder, say, progress, { usable, chans, power, pulses: doPulses, span }) {
  const [s0, sw] = span;
  const at = (f) => s0 + sw * f;
  const hold = power ? [[power.pin, power.mode === "up" ? MODE.PULL_UP : MODE.PULL_DOWN]] : [];
  const rehold = async () => { if (hold.length) await finder.setModes(hold); };

  progress("Looking at every pin", at(0));
  const p1 = await finder.probe(usable);
  await rehold();
  const p2 = await finder.probe(usable);
  await rehold();
  const follows = usable.filter((p) => p1.get(p) & p2.get(p) & 4);
  say("probe (bit0 high with pull-up, bit1 high with pull-down, bit2 followed both), twice:");
  say(usable.map((p) => `${pinName(p)}:${p1.get(p)}/${p2.get(p)}`).join(" "));
  say(`floating: ${follows.map(pinName).join(" ")}`);
  say(`driven:   ${usable.filter((p) => !follows.includes(p)).map(pinName).join(" ")}`);

  progress("Reading every sensor input", at(0.05));
  const base = await finder.adc(chans, 32);
  say(`adc: ${fmt(base)}`);
  const base2 = await finder.adc(chans, 32);
  say(`adc again: ${fmt(base2)}`);

  // Each usable pin held both ways: which channels move
  const tries = [], movers = [];
  for (let i = 0; i < usable.length; i++) {
    const p = usable[i];
    progress(`Trying pin ${pinName(p)}`, at(0.1 + (0.5 * i) / usable.length));
    const res = [];
    for (const mode of [MODE.PULL_UP, MODE.PULL_DOWN]) {
      await finder.setModes([[p, mode]]);
      if (!power) await sleep(3); // a supply coming up
      const a = await finder.adc(chans, 16);
      await finder.setModes([[p, MODE.FLOAT]]);
      const moved = chans.filter((c) => c !== chans.find((x) => ADC_PIN[x] === p) &&
        Math.abs(a.get(c).avg - base.get(c).avg) > Math.max(25, 4 * base.get(c).spread));
      const woke = moved.filter((c) => !awake(base.get(c).avg) && base.get(c).avg <= AWAKE && awake(a.get(c).avg));
      const m = mode === MODE.PULL_UP ? "up" : "down";
      tries.push({ pin: p, mode: m, woke });
      res.push(`${m}: ${moved.length ? moved.map((c) => `ch${c} ${base.get(c).avg}->${a.get(c).avg}`).join(", ") : "nothing"}`);
      if (moved.length && !movers.includes(p)) movers.push(p);
    }
    say(`pin ${pinName(p)}${follows.includes(p) ? "" : " (driven)"}  ${res.join(" | ")}`);
  }
  say(`pins that move a sensor input: ${movers.map(pinName).join(" ") || "none"}`);

  if (doPulses) await pulses(finder, say, progress, { pins: usable, chans, base, follows, span: [at(0.6), sw * 0.4], rehold });
  return { follows, base, tries };
}

// A counter clock or shift clock only shows when pulsed: 12 weak pulses on
// each pin, each way, watching the inputs something drives
async function pulses(finder, say, progress, { pins, chans, base, follows, span, rehold = async () => {} }) {
  const watch = chans.filter((c) => !follows.includes(ADC_PIN[c]));
  say(`watched inputs (ADC pins something drives): ${watch.map((c) => `ch${c}/${pinName(ADC_PIN[c])}`).join(" ") || "none"}`);
  const look = watch.length ? watch : chans;
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    progress(`Stepping pin ${pinName(p)}`, span[0] + (span[1] * i) / pins.length);
    for (const inverted of [false, true]) {
      const pre = await finder.adc(look, 8);
      const seq = [];
      for (let k = 0; k < 12; k++) {
        if (inverted) await finder.pulseInverted(p); else await finder.pulse(p);
        const a = await finder.adc(look, 8);
        seq.push(look.map((c) => a.get(c).avg));
      }
      await finder.setModes([[p, MODE.FLOAT]]);
      await rehold();
      const changed = look.filter((c, j) => seq.some((v) => Math.abs(v[j] - pre.get(c).avg) > Math.max(25, 4 * base.get(c).spread)));
      if (!changed.length) { say(`pulse ${pinName(p)} ${inverted ? "(idle high)" : "(idle low)"}: nothing`); continue; }
      say(`pulse ${pinName(p)} ${inverted ? "(idle high)" : "(idle low)"}, channels ${look.join(",")}, before ${look.map((c) => pre.get(c).avg).join(",")}:`);
      seq.forEach((v, k) => say(`  ${k + 1}: ${v.join(",")}`));
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
