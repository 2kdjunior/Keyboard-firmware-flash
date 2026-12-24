// app/lanes.mjs + polling.mjs: 16,000 Hz (command 0xBC), in words and against
// the pretend keyboard.   node app/tests/lanes_check.mjs
import { lanesVerdict, parseLanes, readLanes, setLanes, startLanesTest, TRY_MS } from "../lanes.mjs";
import { pollChoices, shownRate, lanesLine, rateFromOptions } from "../polling.mjs";
import { Keyboard } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL " + m); } };
const nap = (t) => new Promise((r) => setTimeout(r, t));
const HS = { usbSpeed: 2 }, FS = { usbSpeed: 1, usbPort: 2 };

ok(pollChoices(HS).rates[0] === 8000 && pollChoices(HS, { setting: 0 }).rates.join() === "16000,8000,4000,2000,1000", "16,000 Hz only when the keyboard can");
ok(pollChoices(FS, { setting: 1 }).rates.join() === "1000", "full speed: 1000 Hz as before");
ok(shownRate(4, { setting: 1 }) === 16000 && shownRate(4, { setting: 2 }) === 8000 && shownRate(4, null) === 8000 && shownRate(0x1004, { setting: 1 }) === 4000, "the rate shown");
ok(lanesLine(null) === "" && /didn't accept 16,000 Hz/.test(lanesLine({ setting: 2 })) && /splits the keys/.test(lanesLine({ setting: 0 })), "the sentence");

for (const pc of ["together", "apart", "one", "refuses"]) {
  globalThis.__soulFakeLanes = { setting: 0, pc };
  const f = fakeKeyboard(), kb = new Keyboard(f);
  await setLanes(kb, false, 2000);
  ok(rateFromOptions(f.options()) === 2000 && (await readLanes(kb)).setting === 0, pc + ": 2000 Hz, one keyboard");
  await setLanes(kb, true, 16000);
  const s = await readLanes(kb);
  ok(rateFromOptions(f.options()) === 8000 && s.setting === (pc === "refuses" ? 2 : 1) && s.inUse === (pc === "together" || pc === "apart"), pc + ": 16,000 Hz picked");
  ok(lanesVerdict(s) === null, pc + ": nothing said before the test");
  ok((await startLanesTest(kb)).testing, pc + ": the test runs");
  await nap(TRY_MS);
  const t = await readLanes(kb), v = lanesVerdict(t);
  if (pc === "together") ok(v.ok && /takes 16,000 reports/.test(v.text) && /at the same moment: one key alone is no faster/.test(v.text) && Math.abs(t.test.gap.mean - 1.5) < 0.1, v.text);
  if (pc === "apart") ok(v.ok && /come 0\.06 ms apart: one key alone is no faster/.test(v.text) && Math.abs(t.test.gap.mean - 62.5) < 0.1, v.text);
  if (pc === "one") ok(!v.ok && /doesn't take the second half/.test(v.text) && /8,000 Hz as before/.test(v.text), v.text);
  if (pc === "refuses") ok(v.ok && v.text === "Your PC takes 8,000 reports a second.", v.text);
  let refused = 0;
  for (const a of [[3], [1, 2, 0], [1, 1, 1], [1, 0, 4]]) await kb.cmd(0xbc, ...a).catch(() => refused++);
  ok(refused === 4, pc + ": nonsense is refused");
}
delete globalThis.__soulFakeLanes;
ok((await readLanes(new Keyboard(fakeKeyboard()))) === null, "a keyboard without 0xBC: not offered");

// The firmware's own reply (lanes_emu.py prints the same layout): a slow PC
const r = new Uint8Array(64); r[1] = 1; r[2] = 2; r[4] = 2; r[5] = 216;
const dv = new DataView(r.buffer);
[2000, 12000, 11000, 9000, 216, 21600, 4320 * 10000, 10000, 0, 0, 0, 0].forEach((v, i) => dv.setUint32(8 + 4 * i, v, true));
const s = parseLanes(r), v = lanesVerdict(s);
ok(!v.ok && /takes 11,500 reports a second, not all 16,000/.test(v.text) && s.test.gap.min === 1 && s.test.gap.max === 100 && s.test.secondFirst && s.test.afterStart === null, v.text);

console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
