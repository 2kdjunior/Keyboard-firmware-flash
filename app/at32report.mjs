// Soul AT32 finder report: when the key finder can't work a board out, this
// records what the board looks like to Soul so its wiring can be worked out
// by hand and the finder taught. It uses the finder's own commands with the
// weak (~40 kOhm) pulls, the same as the finder; nothing is written to flash.
// Only the drive survey at the end drives pins, and only when the owner
// says yes (ask()) and the keyboard has SCAN op 10.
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
//   - newer Soul AT32 (SCAN op 11): raw readings of the woken inputs right
//     after the power switch first goes on (do they settle slowly), and the
//     ADC check: the held ADC pins (and two sensor inputs to compare) read
//     back to back with each pull, weak pulls only
//   - the drive survey (with the power on, owner's leave): the pins held by
//     a resistor or a part the weak pulls can't move (multiplexer selects,
//     a counter) driven push-pull for moments, each after a readback check:
//     which inputs move while driven, after pulses, and which pins (alone,
//     two or three together) bring out a key the owner holds down
//   - if the keyboard stops answering, what was learnt so far is kept
import { MODE, ADC_PIN, adcChannelOf, pinName } from "./at32block.mjs";
import { RAW_MODE } from "./at32finder.mjs";

const fmt = (m) => [...m].map(([c, v]) => `ch${c}=${v.avg}±${v.spread}`).join(" ");
const AWAKE = 300;
const awake = (v) => v > AWAKE && v < 4095 - AWAKE;

// ask(text) -> true / false: the owner's answer to a question (confirm())
export async function finderReport(finder, { progress = () => {}, lines = [], reason = "", ask = () => false } = {}) {
  const out = [];
  const say = (t) => out.push(t);
  try {
    await survey(finder, say, progress, lines, reason, ask);
  } catch (e) {
    say(`STOPPED: the keyboard stopped answering (${e?.message || e}). Everything above was read before that.`);
  }
  return out.join("\n") + "\n";
}

async function survey(finder, say, progress, lines, reason, ask) {
  const info = await finder.info();
  say("Soul AT32 finder report (4)");
  say(`time ${new Date().toISOString()}`);
  say(`info version=${info.version} state=${info.state} vendor=${info.vendor} universal=${info.universal} usbPort=${info.usbPort} crystal=${info.crystal} maxSites=${info.maxSites} usbSpeed=${info.usbSpeed} pollHz=${info.pollHz} keyReads=${info.keyReads}`);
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
  // Several pins that each wake inputs: one power switch per row of
  // sensors (the finder scans them one row at a time; this survey holds one)
  const rows = first.tries.filter((t) => t.woke.length && t.mode === power.mode);
  if (rows.length > 1)
    say(`row power switches: ${rows.map((t) => `${pinName(t.pin)} (${t.woke.length})`).join(" ")}, one per row of sensors`);
  say("");
  say(`===== with the sensor power ON (${pinName(power.pin)} pull-${power.mode} held from here on) =====`);
  await finder.setModes([[power.pin, pmode]]);
  const t0 = now();
  if (info.rawAdc) {
    const before = chans.filter((c) => awake(first.base.get(c).avg));
    await powerOnSettle(finder, say, [...new Set([...power.woke, ...before])].sort((a, b) => a - b), t0);
  }
  await sleep(50);
  const rest = usable.filter((p) => p !== power.pin);
  // The drive survey takes the last part of the bar when there is one
  const drv = info.driveSample;
  const on = await pass(finder, say, progress, { usable: rest, chans, power, pulses: true, span: [0.42, drv ? 0.28 : 0.5] });

  // Does the board stay up with the sensors powered: inputs every 0.5 s
  progress("Watching the sensors with the power on", drv ? 0.71 : 0.95);
  const watch = chans.filter((c) => awake(on.base.get(c).avg));
  const seq = [];
  for (let k = 0; k < 8; k++) {
    await sleep(500);
    const a = await finder.adc(watch, 8);
    seq.push(watch.map((c) => a.get(c).avg).join(","));
  }
  say(`awake inputs over 4 s (${watch.map((c) => `ch${c}`).join(",")}): ${seq.join(" | ")}`);
  if (info.rawAdc) await adcCheck(finder, say, progress, { rest, on, watch, at: drv ? 0.715 : 0.97 });
  if (drv) await driveSurvey(finder, say, progress, ask, { rest, on, watch, span: [0.72, 0.27] });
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
  return { follows, base, tries, probe: p1, probe2: p2 };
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

// Right after the sensor power first goes on: 28 raw readings back to back
// of each input, at about 0, 5, 20 and 100 ms (the real time is printed; the
// inputs are read one after the other)
const SETTLE_MS = [0, 5, 20, 100];
async function powerOnSettle(finder, say, inputs, t0) {
  if (!inputs.length) return;
  say(`power-on settle: 28 readings back to back of ${inputs.map((c) => `ch${c}`).join(",")}, ms after the power went on`);
  for (const ms of SETTLE_MS) {
    const left = ms - (now() - t0);
    if (left > 0) await sleep(left);
    for (const c of inputs) {
      const t = Math.round(now() - t0);
      const r = await rawRead(finder, c, RAW_MODE.ANALOG, 28, 0);
      say(`power-on settle ch${c} (${pinName(ADC_PIN[c])}) at ${t} ms: ${rawText(r)}`);
    }
  }
}

// A refused read is noted and the report goes on (if the keyboard has
// really stopped answering, the next command stops the report)
const rawRead = (finder, ch, mode, n, settle) => finder.rawAdc(ch, mode, n, settle).catch((e) => ({ status: -1, values: [], error: e?.message || String(e) }));
const rawText = (r) => (r.error ? `no answer (${r.error})` : r.status || !r.values.length ? "refused"
  : `${r.values.join(",")} (spread ${Math.max(...r.values) - Math.min(...r.values)})`);

// Held pins: not floating with the power on, not an awake sensor input
const heldPins = (rest, on, awakeChs) => rest.filter((p) => !on.follows.includes(p) && !awakeChs.includes(adcChannelOf(p)));

// The ADC check (power still on): each held ADC pin that is not a sensor
// input, and the first two awake inputs to compare, read 16 times back to
// back in each mode. Pulls only, nothing driven.
const CHECK_MODES = [[RAW_MODE.ANALOG, 0, "analog"], [RAW_MODE.ANALOG, 50, "analog"], [RAW_MODE.FLOAT, 50, "float"],
  [RAW_MODE.PULL_UP, 50, "pull-up"], [RAW_MODE.PULL_DOWN, 50, "pull-down"]];
async function adcCheck(finder, say, progress, { rest, on, watch, at }) {
  say("");
  say("===== ADC check =====");
  const held = heldPins(rest, on, watch).filter((p) => adcChannelOf(p) >= 0);
  const refs = watch.slice(0, 2).map((c) => ADC_PIN[c]);
  say(`16 readings back to back (mode/settle time): held ADC pins ${held.map(pinName).join(" ") || "none"}; sensor inputs to compare ${refs.map(pinName).join(" ") || "none"}`);
  for (const p of [...held, ...refs]) {
    progress(`Reading pin ${pinName(p)}`, at);
    for (const [mode, settle, word] of CHECK_MODES) {
      const r = await rawRead(finder, adcChannelOf(p), mode, 16, settle);
      say(`${pinName(p)} ${word}/${settle}us: ${rawText(r)}`);
    }
    await finder.setModes([[p, MODE.FLOAT]]);
  }
}

// The drive survey: the pins the weak pulls can't move (held by a resistor
// or another part) driven push-pull, with the owner's leave. The keyboard
// checks each pin follows about a microsecond after it starts driving it
// (else it lets go of all at once) and refuses an ADC pin whose own input
// moves by itself (another chip drives it).
const MOVE = 25, KEY = 300, MAX_COMBOS = 1500;
const HELD_KEYS = ["Esc", "Q", "A", "Z"];
const chList = (vals, base, cs) => cs.map((c) => `ch${c} ${base.get(c).avg}->${vals.get(c)}`).join(", ");

async function driveSurvey(finder, say, progress, ask, { rest, on, watch: awakeChs, span }) {
  const at = (f) => span[0] + span[1] * f;
  say("");
  say("===== drive survey =====");
  // Inputs to watch: awake, something drives them (a floating ADC pin reads
  // whatever charge is left on it) and steady (a noisy one would show keys
  // that are not there)
  const watch = awakeChs.filter((c) => !on.follows.includes(ADC_PIN[c]) && on.base.get(c).spread <= 150);
  const noisy = awakeChs.filter((c) => !watch.includes(c));
  if (noisy.length) say(`inputs not watched (floating or noisy): ${noisy.map((c) => `ch${c} ±${on.base.get(c).spread}`).join(" ")}`);
  if (!watch.length) { say("no steady sensor inputs to watch: skipped"); return; }
  // Held pins: not floating with the power on, not an awake sensor input
  const held = heldPins(rest, on, awakeChs);
  const busy = held.filter((p) => adcChannelOf(p) >= 0 && on.base.get(adcChannelOf(p))?.spread > 150);
  if (busy.length) say(`skipped (busy): ${busy.map((p) => `${pinName(p)} (ch${adcChannelOf(p)} ±${on.base.get(adcChannelOf(p)).spread})`).join(" ")}`);
  let cands = held.filter((p) => !busy.includes(p));
  if (!cands.length) { say("candidates: none (no held pins)"); return; }
  // Resting level: high if it read high with both pulls
  const restHigh = new Map(cands.map((p) => [p, (on.probe.get(p) & 3) === 3]));
  const opp = (p) => (restHigh.get(p) ? 0 : 1);
  const word = (p) => (opp(p) ? "high" : "low");
  say(`candidates (${cands.length}): ${cands.map((p) => `${pinName(p)}${restHigh.get(p) ? "(rests high)" : ""}`).join(" ")}`);
  if (!ask("Also try the pins that are held down?\n\n"
    + `${cands.length} pins are held by a part on the board, so the weak pulls can't move them. The pins that choose which key is read may be among them. Soul can drive each one for a moment and watch the sensors.\n\n`
    + "Before it drives a pin, it checks that the pin follows. A pin another chip holds fails that check and is left alone.\n\n"
    + "Then it asks you to hold down a few keys, one at a time.\n\nNothing is written to the keyboard.")) {
    say("not run: the owner said no");
    return;
  }
  const levels = (pins) => pins.reduce((m, p, i) => m | (opp(p) << i), 0);
  const failed = (r) => (r.status !== 3 ? `did not follow (status ${r.status}), let go`
    : r.raw ? `its input moved while being checked (busy): lo ${r.lo} hi ${r.hi}, readings ${r.raw.join(",")}`
      : "its input moves by itself (busy), left alone");
  const bad = new Set();

  // b. Each pin alone: while driven, then pulsed (a counter's clock)
  say(`each pin driven to the other level, inputs ${watch.map((c) => `ch${c}`).join(",")} (moves of ${MOVE}+ shown):`);
  for (let i = 0; i < cands.length; i++) {
    const p = cands[i];
    progress(`Driving pin ${pinName(p)}`, at((0.3 * i) / cands.length));
    const base = await finder.adc(watch, 8);
    const r = await finder.driveSample([p], levels([p]), watch, { settle: 30, samples: 4 });
    if (r.status) { say(`${pinName(p)} ${word(p)}: ${failed(r)}`); bad.add(p); continue; }
    const moved = watch.filter((c) => Math.abs(r.values.get(c) - base.get(c).avg) >= MOVE);
    say(`${pinName(p)} ${word(p)}: ${moved.length ? chList(r.values, base, moved) : "nothing"}`);
    for (const repeat of [1, 4]) {
      const pre = await finder.adc(watch, 8);
      const q = await finder.driveSample([p], levels([p]), [], { settle: 30, samples: 1, repeat });
      if (q.status) { say(`${pinName(p)} pulsed ${repeat}x: ${failed(q)}`); bad.add(p); break; }
      const a = await finder.adc(watch, 8);
      const vals = new Map(watch.map((c) => [c, a.get(c).avg]));
      const lasting = watch.filter((c) => Math.abs(vals.get(c) - pre.get(c).avg) >= MOVE);
      say(`${pinName(p)} pulsed ${repeat}x: ${lasting.length ? chList(vals, pre, lasting) + " (stays after)" : "nothing"}`);
    }
  }
  cands = cands.filter((p) => !bad.has(p));
  if (!cands.length) { say("held-key search: no pins left to try"); return; }

  // c. Held keys: which pins (alone, two, three) bring out a held key
  const combos = [];
  for (let a = 0; a < cands.length; a++) {
    combos.push([cands[a]]);
    for (let b = a + 1; b < cands.length; b++) {
      combos.push([cands[a], cands[b]]);
      for (let c = b + 1; c < cands.length; c++) combos.push([cands[a], cands[b], cands[c]]);
    }
  }
  combos.sort((x, y) => x.length - y.length);
  const tried = combos.slice(0, MAX_COMBOS);
  say(`held-key search: ${tried.length} combinations of ${cands.length} pins${tried.length < combos.length ? ` (first ${MAX_COMBOS} of ${combos.length})` : ""}, a hit = an input ${KEY}+ lower than with the same pins driven and no key held`);
  // Every combination once with no key held (before the first question):
  // what each input reads with those pins driven
  const sweeps = HELD_KEYS.length + 1;
  const sweep = async (k, what, chans) => {
    const res = [];
    for (let i = 0; i < tried.length; i++) {
      if (i % 20 === 0) progress(`${what}: ${i} of ${tried.length} pin combinations`, at(0.3 + (0.7 * (k + i / tried.length)) / sweeps));
      const pins = tried[i];
      res.push(await finder.driveSample(pins, levels(pins), chans, { settle: 30, samples: 4 }));
    }
    return res;
  };
  const base = await finder.adc(watch, 16);
  const ref = await sweep(0, "Driving pins with no key held", watch);
  for (let k = 0; k < HELD_KEYS.length; k++) {
    const key = HELD_KEYS[k];
    const last = k === HELD_KEYS.length - 1;
    if (!ask(`Hold down ${key} now and keep holding it, then press OK. ${last ? "Let go when the report is saved." : "Let go when the next question appears."}`)) {
      say(`${key}: skipped (the owner said no)`);
      continue;
    }
    const now = await finder.adc(watch, 8);
    const already = watch.filter((c) => now.get(c).avg <= base.get(c).avg - KEY);
    if (already.length)
      say(`${key} shows with nothing driven: ${chList(new Map(already.map((c) => [c, now.get(c).avg])), base, already)}`);
    const look = watch.filter((c) => !already.includes(c));
    const hits = [];
    let fails = 0;
    const got = look.length ? await sweep(k + 1, `Looking for ${key}`, look) : [];
    got.forEach((r, i) => {
      if (r.status || ref[i].status) { fails++; return; }
      const low = look.filter((c) => r.values.get(c) <= ref[i].values.get(c) - KEY);
      if (low.length) hits.push({ pins: tried[i], low, vals: r.values, ref: ref[i].values });
    });
    // A combination that adds pins to a smaller hit with the same inputs is
    // the same hit: listed under it
    const shown = [];
    for (const h of hits) {
      const sub = shown.find((g) => g.pins.every((p) => h.pins.includes(p)) && g.low.join() === h.low.join());
      if (sub) sub.also.push(...h.pins.filter((p) => !sub.pins.includes(p)));
      else shown.push({ ...h, also: [] });
    }
    if (!shown.length) say(`no combination showed ${key}${already.length ? " on another input" : ""}${fails ? ` (${fails} did not follow)` : ""}`);
    for (const h of shown) {
      const also = [...new Set(h.also)];
      say(`${key}: ${h.pins.map((p) => `${pinName(p)} ${word(p)}`).join(" + ")}: ${h.low.map((c) => `ch${c} ${h.ref.get(c)}->${h.vals.get(c)}`).join(", ")}${also.length ? ` (also with ${also.length === 1 ? "" : "any of "}${also.map(pinName).join(" ")} added)` : ""}`);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
