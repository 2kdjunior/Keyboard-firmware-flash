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
//   - each pin that moved something: 24 weak pulses, ADC after each (a
//     counter clock shows a repeating pattern)
import { MODE, ADC_PIN, pinName } from "./at32block.mjs";

const fmt = (m) => [...m].map(([c, v]) => `ch${c}=${v.avg}±${v.spread}`).join(" ");

export async function finderReport(finder, { progress = () => {}, lines = [], reason = "" } = {}) {
  const out = [];
  const say = (t) => out.push(t);
  const info = await finder.info();
  say("Soul AT32 finder report");
  say(`time ${new Date().toISOString()}`);
  say(`info version=${info.version} state=${info.state} vendor=${info.vendor} universal=${info.universal} usbPort=${info.usbPort} crystal=${info.crystal} maxSites=${info.maxSites}`);
  if (reason) say(`finder said: ${reason}`);
  for (const l of lines) say(`log: ${l}`);
  const usable = info.usable.filter((p) => !finder.forbidden.includes(p));
  say(`usable pins (${usable.length}): ${usable.map(pinName).join(" ")}`);

  progress("Looking at every pin", 0.05);
  const p1 = await finder.probe(usable), p2 = await finder.probe(usable);
  const follows = usable.filter((p) => p1.get(p) & p2.get(p) & 4);
  say("probe (bit0 high with pull-up, bit1 high with pull-down, bit2 followed both), twice:");
  say(usable.map((p) => `${pinName(p)}:${p1.get(p)}/${p2.get(p)}`).join(" "));
  say(`floating: ${follows.map(pinName).join(" ")}`);
  say(`driven:   ${usable.filter((p) => !follows.includes(p)).map(pinName).join(" ")}`);

  const chans = ADC_PIN.map((_, c) => c).filter((c) => usable.includes(ADC_PIN[c]));
  progress("Reading every sensor input", 0.1);
  const base = await finder.adc(chans, 32);
  say(`adc, all floating: ${fmt(base)}`);
  const base2 = await finder.adc(chans, 32);
  say(`adc, again:        ${fmt(base2)}`);

  // Each usable pin held both ways: which channels move
  const movers = [];
  const ctrl = follows;
  for (let i = 0; i < usable.length; i++) {
    const p = usable[i];
    progress(`Trying pin ${pinName(p)}`, 0.15 + (0.55 * i) / usable.length);
    const res = [];
    for (const mode of [MODE.PULL_UP, MODE.PULL_DOWN]) {
      await finder.setModes([[p, mode]]);
      const a = await finder.adc(chans, 16);
      await finder.setModes([[p, MODE.FLOAT]]);
      const moved = chans.filter((c) => Math.abs(a.get(c).avg - base.get(c).avg) > Math.max(40, 4 * base.get(c).spread));
      res.push(`${mode === MODE.PULL_UP ? "up" : "down"}: ${moved.length ? moved.map((c) => `ch${c} ${base.get(c).avg}->${a.get(c).avg}`).join(", ") : "nothing"}`);
      if (moved.length && !movers.includes(p)) movers.push(p);
    }
    say(`pin ${pinName(p)}${follows.includes(p) ? "" : " (driven)"}  ${res.join(" | ")}`);
  }
  say(`pins that move a sensor input: ${movers.map(pinName).join(" ") || "none"}`);

  // A counter clock or shift clock only shows when pulsed: 12 weak pulses
  // on every floating pin, each way, watching the inputs something drives
  const watch = chans.filter((c) => !follows.includes(ADC_PIN[c]));
  say(`watched inputs (ADC pins something drives): ${watch.map((c) => `ch${c}/${pinName(ADC_PIN[c])}`).join(" ") || "none"}`);
  const look = watch.length ? watch : chans;
  for (let i = 0; i < ctrl.length; i++) {
    const p = ctrl[i];
    progress(`Stepping pin ${pinName(p)}`, 0.7 + (0.28 * i) / ctrl.length);
    for (const inverted of [false, true]) {
      const pre = await finder.adc(look, 8);
      const seq = [];
      for (let k = 0; k < 12; k++) {
        if (inverted) await finder.pulseInverted(p); else await finder.pulse(p);
        const a = await finder.adc(look, 8);
        seq.push(look.map((c) => a.get(c).avg));
      }
      await finder.setModes([[p, MODE.FLOAT]]);
      const changed = look.filter((c, j) => seq.some((v) => Math.abs(v[j] - pre.get(c).avg) > Math.max(40, 4 * base.get(c).spread)));
      if (!changed.length) { say(`pulse ${pinName(p)} ${inverted ? "(idle high)" : "(idle low)"}: nothing`); continue; }
      say(`pulse ${pinName(p)} ${inverted ? "(idle high)" : "(idle low)"}, channels ${look.join(",")}, before ${look.map((c) => pre.get(c).avg).join(",")}:`);
      seq.forEach((v, k) => say(`  ${k + 1}: ${v.join(",")}`));
    }
  }
  progress("Done", 1);
  return out.join("\n") + "\n";
}
