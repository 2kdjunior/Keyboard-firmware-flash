// app/polling.mjs: the polling rate's option bits, what the page offers, and
// the plain-words line about key reads. usage: node polling_check.mjs
import { RATES, POLL_BITS, rateFromOptions, optionsWithRate, pollChoices, readsLine } from "../polling.mjs";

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

// Key reads, in plain words
ok(/still counting/.test(readsLine(0, 8000)), "no count yet: says so");
const l = readsLine(930, 8000);
ok(/930 times a second \(every 1\.08 ms\)/.test(l) && /within about 1\.2 ms at 8,000 Hz \(2\.08 ms at 1,000 Hz\)/.test(l) && /Most of that is reading the keys/.test(l), "930 reads at 8000 Hz: " + l);
ok(/within about 2\.08 ms at 1,000 Hz\.$/.test(readsLine(930, 1000, false)), "locked: no talk of other rates");
ok(!/Most of that/.test(readsLine(8000, 8000)), "a scan as fast as the polling: no 'mostly reading' line");

console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
