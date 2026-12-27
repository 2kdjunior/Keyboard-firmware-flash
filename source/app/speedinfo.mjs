// How fast is this keyboard, and is that as fast as it can be? Everything the
// firmware says about it, read together and put into one number, one verdict
// and one thing to do (the "Keyboard speed" card, usblink.mjs):
//   STATS (0xB3) [32..39]: how the keys are read, and why not the fastest way
//     (3.0: MAD68 HE Limited, soul-v1, Keychron / Lemokey)
//   SCAN (0xDE) op 20: the learnt settle time (3.0: Soul AT32; INFO 0xD8
//     out[29] = 2 says the op is there. On 1.15 to 1.17, out[29] = 1, op 20
//     was another command, so it is never sent there)
//   SCAN op 22: "always reading", and whether it stopped itself (reading.mjs)
//   0xB7 USB_SPEED, the USB link and the polling rate
// Older firmware leaves the parts it doesn't have out (null). No browser APIs
// here, so the tests can run it in Node.
import { usbVerdict, pollHz, speedFacts } from "./proto210.mjs";
import { readUsbSpeed } from "./usbspeed.mjs";

const INFO = 0xd8, SCAN = 0xde, SETTLE = 20;
const u16 = (r, o) => r[o] | (r[o + 1] << 8);
const u32 = (r, o) => (u16(r, o) | (u16(r, o + 2) << 16)) >>> 0;

// SCAN op 20's reply. runs: the scan runs by itself now (without it only the
// failed starts and the switch count)
export function decodeSettle(r) {
  const s = { reason: r[1], runs: r[1] !== 1, state: r[2], nowUs: u16(r, 4), defaultUs: u16(r, 6), ownerUs: r[8],
    failedStarts: r[9], provedUs: u16(r, 10), on: r[13] === 1, failedChecks: r[14], pairs: u32(r, 18) };
  if (!s.runs) s.state = s.nowUs = s.defaultUs = s.provedUs = s.pairs = 0;
  return s;
}
// null: this keyboard doesn't learn it (or runs older firmware). info: its
// INFO reply, when it was read already
export async function readSettle(kb, info = undefined) {
  if (info === undefined) info = await kb.cmd(INFO).catch(() => null);
  if (!info || info[29] !== 2) return null;
  return kb.cmd(SCAN, SETTLE, 0).then(decodeSettle, () => null);
}
export async function forgetSettle(kb) {
  const s = decodeSettle(await kb.cmd(SCAN, SETTLE, 2));
  if (s.reason === 4) throw new Error("The keyboard did not save it. Try again.");
  if (s.reason) throw new Error("The keyboard can't learn it right now. Unplug it, plug it back in and try again.");
  return s;
}

// What is there besides STATS: { settle, usb, slowPort (Soul AT32: its fast
// USB port is on a slow link, INFO [3] port and [40] link) }
export async function readSpeedExtras(kb) {
  const info = await kb.cmd(INFO).catch(() => null);
  return { settle: await readSettle(kb, info), usb: await readUsbSpeed(kb).catch(() => null), slowPort: !!info && info[3] === 2 && info[40] === 1 };
}

const SCAN_NAME = { 1: "one key after the other", 2: "three keys at once", 3: "by itself, without the main program", 4: "one key after the other, with the shortest wait that reads right" };
// How the keys are read, in words (null: this firmware doesn't say)
export function scanWords(s, settle) {
  if (s?.scan) return SCAN_NAME[s.scan.now] || null;
  if (settle) return settle.runs ? SCAN_NAME[3] : SCAN_NAME[1];
  return null;
}

const REPLUG = "Unplug it and plug it back in: it tries the fast way again.";
// { ok, text, todo } : the one thing worth saying. ok null = nothing wrong
// known yet, but not settled either (still learning, still counting)
// live: "always reading" (reading.mjs readLive). stay: the owner chose 1,000 Hz
export function speedVerdict(s, { settle = null, usb = null, slowPort = false, live = null, stay = false } = {}) {
  if (!s || !s.scansPerS) return { ok: null, text: "Still counting.", todo: "Press Measure in a moment." };
  const scan = s.scan;
  if (scan && scan.now !== scan.best) {
    if (scan.why === 5) { /* the board's own limit: nothing is wrong */ }
    else if (scan.why === 1 || scan.why === 3)
      return { ok: false, text: "It fell back to the safe, slower way of reading its keys.", todo: "The fast way did not read this keyboard exactly right. " + REPLUG + " If it says this again, the slower way is the right one for it." };
    else return { ok: false, text: "It fell back to the safe, slower way of reading its keys.", todo: REPLUG };
  }
  if (settle && !settle.runs) return { ok: false, text: "It fell back to the safe, slower way of reading its keys.", todo: REPLUG };
  if (live?.on && live.stopped)
    return { ok: false, text: "Always reading stopped by itself.", todo: "It didn't match the normal readings, so your keys are read the normal way. Unplug the keyboard and plug it back in to try it again." };
  if (usb?.canHs && !s.highSpeed && !(stay && !usb.setting)) {
    if (!usb.setting) return { ok: false, text: "It could answer the PC 8 times as often.", todo: "Pick 8000 Hz: it goes back to 1000 Hz by itself if your PC can't keep up.", use8k: true };
    return { ok: false, text: "It runs at 1000 Hz, not 8000 Hz.", todo: usb.fellBack || usb.hsPort ? "Plug it straight into a port on the back of the PC, not a hub, then pick 8000 Hz again." : "Unplug it and plug it back in." };
  }
  if (slowPort) return { ok: false, text: "It runs at 1000 Hz, not 8000 Hz.", todo: "Plug it straight into a USB port on the back of the PC, not a hub." };
  const link = usbVerdict(s);
  if (link && !link.ok) return { ok: false, text: "The USB port is slowing it down.", todo: "Try a port on the back of the PC, not a hub." };
  if (s.highSpeed && pollHz(s) < 8000) return { ok: false, text: `The PC asks it only ${pollHz(s).toLocaleString("en-US")} times a second.`, todo: "Pick 8000 Hz under Polling rate, above." };
  if (settle?.on && !settle.ownerUs && settle.state === 1)
    return { ok: null, text: "Fast, and still getting faster.", todo: "It is learning how short it can wait between keys. Leave the keys alone for a few minutes." };
  if (live && !live.on) return { ok: null, text: "Always reading is off.", todo: "With it on, a key you press is read more often." };
  if (usb?.canHs && !s.highSpeed) return { ok: true, text: "As fast as this keyboard can be at 1000 Hz.", todo: "" };
  return { ok: true, text: "As fast as this keyboard can be.", todo: "" };
}

// The learnt wait in one sentence (null: nothing to say)
export function settleWords(t) {
  if (!t) return null;
  if (!t.runs) return "The wait between keys is not learnt now: the keys are read the slower way.";
  if (t.ownerUs) return `It waits ${t.nowUs} us before each reading, as you set it.`;
  if (!t.on || t.state === 0) return `It waits ${t.nowUs} us before each reading, the safe wait.`;
  if (t.state === 1) return `Learning how short it can wait before each reading (${t.nowUs} us now). Leave the keys alone for a few minutes.`;
  if (t.state === 4) return `It waits ${t.nowUs} us before each reading. No shorter wait read right every time.`;
  return t.nowUs < t.defaultUs ? `It learnt to wait ${t.nowUs} us before each reading instead of ${t.defaultUs} us.`
    : t.nowUs > t.defaultUs ? `This board needs a longer wait: ${t.nowUs} us before each reading instead of ${t.defaultUs} us.`
    : `It waits ${t.nowUs} us before each reading. A shorter wait did not read right.`;
}

// Everything as plain text, for whoever helps. No chip ID and nothing typed.
// about: { name, soul, keys, app }
export function speedReport(about, s, extras = {}, raw = []) {
  const { settle = null, usb = null, live = null } = extras;
  const f = speedFacts(s, about.keys), v = speedVerdict(s, extras), us = (x) => `${x} us`;
  const lines = ["Soul HE speed report", `Keyboard: ${about.name}, ${about.keys} keys, Soul firmware ${about.soul}`,
    `Verdict: ${[v.text, v.todo].filter(Boolean).join(" ")}`,
    `Scans a second: ${s.scansPerS} (all keys once every ${f.roundMs === null ? "?" : f.roundMs.toFixed(3)} ms, ${f.readings} key readings a second)`,
    `Main loop: ${s.loopsPerS} passes a second`,
    `USB: ${s.highSpeed ? "high speed" : "full speed"}, the PC asks ${pollHz(s)} times a second`];
  if (s.oldAt32) lines.push("Waits: not timed right by this older firmware");
  else if (!s.changes) lines.push("Waits: no key was pressed while counting");
  else lines.push(`Reading to report: ${us(s.scanToReportUs)} average${s.scanToReportMaxUs === null ? "" : `, ${us(s.scanToReportMaxUs)} most`}`,
    `Report to PC: ${us(s.hostWaitUs)} average, ${us(s.hostWaitMaxUs)} most, late ${s.missedPerS} times a second`);
  if (s.liveUs !== null && s.liveUs !== undefined) lines.push(`Always reading: ${s.liveUs ? `a pressed key every ${us(s.liveUs)}` : "no key was pressed, or off"}${live ? `, switch ${live.on ? "on" : "off"}${live.stopped ? ", stopped by itself" : ""}${live.earlyUs ? `, own wait ${us(live.earlyUs)}` : ""}${live.earlyStopped ? ", own wait stopped by itself" : ""}` : ""}`);
  if (s.scan) lines.push(`Way of reading: ${s.scan.now} now, ${s.scan.best} best, reason ${s.scan.why}, ${s.scan.adcs} ADC${s.scan.adcs === 1 ? "" : "s"}, wait ${us(s.scan.settleUs)}, ${s.scan.checks} checks passed, largest difference ${s.scan.worst4 / 4} counts`);
  if (settle) lines.push(`Learnt wait: ${settle.runs ? `state ${settle.state}, ${us(settle.nowUs)} now, ${us(settle.defaultUs)} default, ${us(settle.provedUs)} proved, ${us(settle.ownerUs)} set by hand` : "the scan does not run by itself"}, ${settle.failedStarts} failed starts, ${settle.failedChecks} failed checks, ${settle.on ? "on" : "off"}`);
  if (s.scanRestarts) lines.push(`Key scan started again: ${s.scanRestarts} times since it was plugged in`);
  if (usb) lines.push(`USB speed setting: ${usb.setting ? "8000" : "1000"} Hz${usb.fellBack ? ", fell back" : ""}`);
  for (const [name, r] of raw) lines.push(`${name}: ${[...r].map((b) => b.toString(16).padStart(2, "0")).join("")}`);
  return lines.join("\n");
}
