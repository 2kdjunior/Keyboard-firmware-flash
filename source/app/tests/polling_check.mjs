// app/polling.mjs: the polling rate's option bits, what the page offers, and
// the plain-words line about key reads. usage: node polling_check.mjs
import { RATES, POLL_BITS, rateFromOptions, optionsWithRate, pollChoices, readsLine } from "../polling.mjs";
import { CMD_USB_SPEED, HELP, parseUsbSpeed, usbSpeedView, readUsbSpeed, setUsbSpeed } from "../usbspeed.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { Keyboard } from "../protocol.mjs";

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL", m); } };

// Bits as fw/include/usb_poll.h has them (USB_POLL_OPTION_BITS)
ok(POLL_BITS === 0x3004, "the option bits match the firmware's");
ok(rateFromOptions(0x0004) === 8000, "default options (fast on): 8000 Hz");
ok(rateFromOptions(0x0000) === 1000, "fast off: 1000 Hz");
ok(rateFromOptions(0x3000) === 1000, "fast off, slower bits set: still 1000 Hz");
ok([0x0004, 0x1004, 0x2004, 0x3004].map(rateFromOptions).join() === "8000,4000,2000,1000", "each halving");
// Every other option is kept (XInput bit 0, WASD swap bit 3, caps word bit 11, reserved 14..15)
const others = 0x1 | 0x8 | 0x800 | 0xc000;
for (const r of RATES) {
  const raw = optionsWithRate(others | 0x3000, r);
  ok(rateFromOptions(raw) === r && (raw & ~POLL_BITS) === others, `${r} Hz: other options kept (${raw.toString(16)})`);
}
let threw = false;
try { optionsWithRate(0, 500); } catch { threw = true; }
ok(threw, "a rate the keyboard can't do is refused");

// What the page offers
ok(!pollChoices(null).show && !pollChoices({ usbSpeed: 0, usbPort: 2 }).show, "older firmware (no rate bytes): hidden");
const hs = pollChoices({ usbSpeed: 2, usbPort: 2 });
ok(hs.show && !hs.locked && hs.rates.join() === "8000,4000,2000,1000", "high speed: four rates");
const fs = pollChoices({ usbSpeed: 1, usbPort: 1 });
ok(fs.show && fs.locked && fs.rates.join() === "1000" && /wired/.test(fs.why), "full-speed port: locked at 1000 Hz, says it's the wiring");
const fsOnHs = pollChoices({ usbSpeed: 1, usbPort: 2 });
ok(fsOnHs.locked && /USB 1\.1 port or hub/.test(fsOnHs.why), "high-speed port on a full-speed link: says to plug it straight in");

// A board that can switch to its high-speed port (MAD68 HE Limited, 0xB7):
// 1000 Hz is never called the wiring
const fsHsCapable = pollChoices({ usbSpeed: 1, usbPort: 1, hsCapable: true });
ok(fsHsCapable.locked && !/wired/.test(fsHsCapable.why) && /8000 Hz/.test(fsHsCapable.why), "HS-capable board on full speed: not 'the wiring'");

// 0xB7 USB_SPEED (usbspeed.mjs)
ok(CMD_USB_SPEED === 0xb7, "command 0xB7");
ok(/8000 Hz: faster\. If your PC or USB port can't keep up, the keyboard goes back to 1000 Hz by itself\./.test(HELP), "the plain-words help line");
const reply = (b) => { const r = new Uint8Array(64); r[0] = 0xb7; r.set(b, 1); return r; };
const p0 = parseUsbSpeed(reply([0, 0, 1, 0, 0]));
ok(p0.setting === 0 && !p0.highNow && p0.canHs && !p0.fellBack && !p0.hsPort && !p0.restart, "parse: off");
ok(parseUsbSpeed(reply([1, 0, 1, 0, 0, 1])).restart, "parse: restart flag [6]");
ok(!usbSpeedView(null).show && !usbSpeedView(parseUsbSpeed(reply([0, 0, 0, 0, 0]))).show, "refused or not HS-capable: hidden");
const vOff = usbSpeedView(p0);
ok(vOff.show && vOff.rate === 1000 && vOff.now === 1000 && /1000 Hz now/.test(vOff.note), "off: 1000 Hz");
const vOn = usbSpeedView(parseUsbSpeed(reply([1, 1, 1, 0, 1])));
ok(vOn.rate === 8000 && vOn.now === 8000 && /8000 Hz now/.test(vOn.note), "on and running at 8000 Hz");
const vFell = usbSpeedView(parseUsbSpeed(reply([1, 0, 1, 1, 0])));
ok(vFell.rate === 8000 && vFell.now === 1000 && /went back to 1000 Hz/.test(vFell.note), "fell back: says so, plainly");
const vHub = usbSpeedView(parseUsbSpeed(reply([1, 0, 1, 0, 1])));
ok(vHub.now === 1000 && /USB hub or front-panel port in between/.test(vHub.note), "high-speed port behind a full-speed hub");
const vReplug = usbSpeedView(parseUsbSpeed(reply([1, 0, 1, 0, 0])));
ok(/plug it back in/.test(vReplug.note), "picked but not in use yet: replug");
// Against the pretend MAD68 (fake.mjs answers 0xB7 as the firmware does)
{
  const kb = new Keyboard(fakeKeyboard());
  let s = await readUsbSpeed(kb);
  ok(s.canHs && s.setting === 0 && !s.highNow, "pretend MAD68: can do high speed, set to full");
  s = await setUsbSpeed(kb, 8000);
  ok(s.setting === 1 && s.restart && s.highNow, "pretend MAD68: 8000 Hz restarts and runs at 8000 Hz");
  s = await setUsbSpeed(kb, 8000);
  ok(!s.restart, "the same rate again: no restart");
  s = await setUsbSpeed(kb, 1000);
  ok(s.setting === 0 && s.restart && !s.highNow, "back to 1000 Hz restarts");
  const slow = new Keyboard(fakeKeyboard({ usb: { noHs: true } }));
  s = await setUsbSpeed(slow, 8000);
  ok(s.fellBack && !s.highNow && /went back/.test(usbSpeedView(s).note), "a PC that can't keep up: back to 1000 Hz, said plainly");
  let refused = false;
  try { await kb.cmd(0xb7, 1, 2); } catch { refused = true; }
  ok(refused, "a speed of 2 is refused");
  refused = false;
  try { await readUsbSpeed(new Keyboard(fakeKeyboard({ fw: "2.09" }))); } catch { refused = true; }
  ok(refused, "2.09 firmware: no 0xB7, the row stays hidden");
}

// Key reads, in plain words
ok(/still counting/.test(readsLine(0, 8000)), "no count yet: says so");
const l = readsLine(930, 8000);
ok(/930 times a second \(every 1\.08 ms\)/.test(l) && /within about 1\.2 ms at 8,000 Hz \(2\.08 ms at 1,000 Hz\)/.test(l) && /Most of that is reading the keys/.test(l), "930 reads at 8000 Hz: " + l);
ok(/within about 2\.08 ms at 1,000 Hz\.$/.test(readsLine(930, 1000, false)), "locked: no talk of other rates");
ok(!/Most of that/.test(readsLine(8000, 8000)), "a scan as fast as the polling: no 'mostly reading' line");

// The options are read again when the rate is saved: a Windows key lock put on
// meanwhile (Fn + Win, Switch by game) stays on
{
  const { createPolling } = await import("../polling.mjs");
  const el = () => ({ classList: { toggle() {} }, dataset: {}, addEventListener() {}, value: "", textContent: "", innerHTML: "" }), els = {};
  const $ = (id) => (els[id] ||= el());
  let options = 0x0004, refuse = false;
  const tx = async (o) => { const r = new Uint8Array(64); r[0] = o[0];
    if (o[0] === 0xd8) { r[3] = 2; r[40] = 2; r[41] = 8; r[42] = 100; }
    else if (o[0] === 9) { if (refuse) r[0] = 255; r[1] = options & 255; r[2] = options >> 8; }
    else if (o[0] === 10) options = o[1] | (o[2] << 8);
    else r[0] = 255;
    return r; };
  const kb = new Keyboard(tx), said = [];
  const p = createPolling({ $, status: (t, c) => said.push([t, c]), getKb: () => kb, setBusy() {}, reconnect: async () => {}, hidGone: async () => {} });
  await p.refresh();
  await kb.setWinLock(true);
  $("pollrate").value = "4000";
  await p.apply();
  ok(rateFromOptions(options) === 4000 && (options & 16), `a rate change keeps the Windows key lock turned on meanwhile (${options.toString(16)})`);
}

// reconnect() can return without the keyboard, the way the page does when it
// does not show up. That is not "back at the new rate", and the controls come on again.
{
  const { createPolling } = await import("../polling.mjs");
  const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, addEventListener() {}, value: "4000", textContent: "", innerHTML: "", disabled: false });
  const els = {};
  const $ = (id) => (els[id] ||= el());
  let options = 0x0004, live = true;
  const tx = async (o) => { const r = new Uint8Array(64); r[0] = o[0];
    if (o[0] === 0xd8) { r[3] = 2; r[40] = 2; r[41] = 8; r[42] = 100; }
    else if (o[0] === 9) { r[1] = options & 255; r[2] = options >> 8; }
    else if (o[0] === 10) options = o[1] | (o[2] << 8);
    else r[0] = 255;
    return r; };
  const kb = new Keyboard(tx), said = [];
  const p = createPolling({
    $, status: (t, c) => said.push([t, c]), getKb: () => (live ? kb : null), setBusy() {},
    reconnect: async () => { live = false; }, hidGone: async () => {},
  });
  await p.refresh();
  $("pollrate").value = "4000";
  await p.apply();
  ok(rateFromOptions(options) === 4000, "the rate is saved even if the keyboard does not come back");
  ok(said.some(([t, c]) => c === "bad" && /saved, but the keyboard did not come back/.test(t) && !/back at/.test(t)),
    "and the page does not say it is back: " + said.map(([t]) => t).join(" | "));
  ok($("pollsave").disabled === true && $("pollrate").disabled === true, "with no keyboard the rate controls stay off");
}

{
  const { createPolling } = await import("../polling.mjs");
  const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, addEventListener() {}, value: "4000", textContent: "", innerHTML: "", disabled: false });
  const els = {};
  const $ = (id) => (els[id] ||= el());
  let options = 0x0004, dead = false;
  const tx = async (o) => {
    if (dead) throw new Error("The keyboard did not answer");
    const r = new Uint8Array(64); r[0] = o[0];
    if (o[0] === 0xd8) { r[3] = 2; r[40] = 2; r[41] = 8; r[42] = 100; }
    else if (o[0] === 9) { r[1] = options & 255; r[2] = options >> 8; }
    else if (o[0] === 10) options = o[1] | (o[2] << 8);
    else r[0] = 255;
    return r;
  };
  const kb = new Keyboard(tx), said = [];
  const p = createPolling({
    $, status: (t, c) => said.push([t, c]), getKb: () => kb, setBusy() {},
    reconnect: async () => { dead = true; }, hidGone: async () => {},
  });
  await p.refresh();
  $("pollrate").disabled = false;
  $("pollrate").value = "2000";
  await p.apply();
  ok(said.some(([t, c]) => c === "bad" && /did not come back/.test(t) && !/back at 2/.test(t)),
    "a keyboard that does not answer after reconnect is not called back: " + said.map(([t]) => t).join(" | "));
}

console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
