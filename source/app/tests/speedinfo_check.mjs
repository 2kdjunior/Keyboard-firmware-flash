// app/speedinfo.mjs: how fast, and is it as fast as it can be? The STATS bytes
// [32..39], the learnt settle (SCAN op 20) and the verdict, against
// docs/PROTOCOL.md's numbers. usage: node speedinfo_check.mjs
import { decodeStats } from "../proto210.mjs";
import { decodeSettle, readSettle, readSpeedExtras, forgetSettle, speedVerdict, settleWords, scanWords, speedReport } from "../speedinfo.mjs";
import { readLive, setLive, liveWords } from "../reading.mjs";
import { offers8k, usbSpeedView } from "../usbspeed.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { Keyboard } from "../protocol.mjs";
let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("FAIL", m); } };
const bytes = (at) => { const r = new Uint8Array(64); for (const [o, v] of Object.entries(at)) r.set(Array.isArray(v) ? v : [v], +o); return r; };
const le = (v, n) => [...Array(n)].map((_, i) => (v >>> (8 * i)) & 255);
const stats = (more = {}) => decodeStats(bytes({ 1: le(9000, 4), 5: le(3380, 4), 11: le(60, 2), 13: le(110, 2), 17: le(45, 2), 19: 1, 22: 8, 23: 0b1011, 24: le(70, 2), 26: le(12, 2), 32: [2, 2, 0, 9, 3, 6, 3, 0], ...more }));
stats.old = decodeStats(bytes({ 5: le(1540, 4), 23: 3, 32: [1, 2, 2, 0, 0, 0, 1] }));

ok(stats().scan.now === 2 && stats().scan.adcs === 3 && stats().scan.settleUs === 6 && stats().scan.worst4 === 3, "[32..39] read");
ok(stats.old.scan === null, "without bit 3 of [23] those bytes are left alone");
ok(speedVerdict(stats()).ok === true && /As fast as/.test(speedVerdict(stats()).text), "three ADCs, 8000 Hz: as fast as it can be");
for (const why of [1, 2, 3, 4]) {
  const v = speedVerdict(stats({ 32: [1, 2, why, 0, 0, 12, 1, 0] }));
  ok(v.ok === false && /fell back/.test(v.text) && /plug it back in/.test(v.todo), `fell back, reason ${why}: says so and what to do`);
}
ok(speedVerdict(stats({ 32: [1, 2, 5, 0, 0, 12, 1, 0] })).ok === true, "not possible with this wiring: that is as fast as it gets, nothing to do");
ok(speedVerdict(null).ok === null && speedVerdict(stats({ 5: le(0, 4) })).ok === null, "no whole second yet: still counting, no verdict");
ok(/slowing it down/.test(speedVerdict(stats({ 15: le(40, 2) })).text), "a slow port is named");
ok(/4,000 times/.test(speedVerdict(stats({ 22: 4 })).text), "4000 Hz picked: says 8000 is there");
const mad = { setting: 0, canHs: true, highNow: false, fellBack: false, hsPort: false };
ok(/8 times as often/.test(speedVerdict(stats({ 19: 0, 22: 1 }), { usb: mad }).text), "a board that can do 8000 Hz at 1000 Hz: pick it");
ok(/back of the PC/.test(speedVerdict(stats({ 19: 0, 22: 1 }), { usb: { ...mad, setting: 1, fellBack: true } }).todo), "8000 Hz fell back: the port");
ok(speedVerdict(stats({ 19: 0, 22: 1 }), { usb: { ...mad, canHs: false } }).ok === true, "a full-speed board at 1000 Hz is as fast as it can be");

ok(/not a hub/.test(speedVerdict(stats({ 19: 0, 22: 1 }), { slowPort: true }).todo), "a fast port on a slow link: the hub");

const settle = (o = {}) => decodeSettle(bytes({ 1: 0, 2: 3, 4: le(11, 2), 6: le(20, 2), 10: le(8, 2), 13: 1, 18: le(5000, 4), ...o }));
ok(settle().nowUs === 11 && settle().defaultUs === 20 && settle().provedUs === 8 && settle().pairs === 5000, "op 20's reply");
ok(/learnt to wait 11 us .* instead of 20 us/.test(settleWords(settle())), "learnt: both waits");
ok(speedVerdict(stats(), { settle: settle({ 2: 1 }) }).ok === null && /still getting faster/.test(speedVerdict(stats(), { settle: settle({ 2: 1 }) }).text), "still learning");
ok(speedVerdict(stats(), { settle: settle({ 2: 1, 8: 15 }) }).ok === true, "the owner's own wait: nothing to wait for");
// Reason 1: only [8], [9], [13], [14] count; the rest are leftovers of another reply
const off = settle({ 1: 1, 2: 3, 9: 3 });
ok(!off.runs && off.nowUs === 0 && off.failedStarts === 3 && /fell back/.test(speedVerdict(stats(), { settle: off }).text) && /not learnt now/.test(settleWords(off)), "the self-running scan stopped: fell back, no made-up waits");
ok(scanWords(stats()) === "three keys at once" && /by itself/.test(scanWords(stats.old, settle())) && scanWords(stats.old, null) === null, "how the keys are read, in words");

// Never send op 20 to a keyboard that did not say it has it (1.15 to 1.17: it was another command)
for (const [has, want] of [[0, 0], [1, 0], [2, 1]]) {
  const sent = [];
  const kb = new Keyboard(async (o) => { sent.push([o[0], o[1]]); return o[0] === 0xd8 ? bytes({ 0: 0xd8, 29: has }) : o[0] === 0xde ? bytes({ 0: 0xde, 1: 0, 2: 3, 4: le(9, 2), 6: le(20, 2), 13: 1 }) : bytes({ 0: 255 }); });
  const s = await readSettle(kb);
  ok(sent.filter((x) => x[0] === 0xde).length === want && !!s === !!want, `INFO [29] = ${has}: op 20 ${want ? "asked" : "not sent"}`);
}
const mk = new Keyboard(fakeKeyboard({ fw: "2.08" }));
const x = await readSpeedExtras(mk);
ok(x.settle === null && x.usb === null, "firmware 2.08: both parts left out, nothing thrown");
let said = "";
try { await forgetSettle(new Keyboard(async (o) => bytes({ 0: o[0], 1: 1 }))); } catch (e) { said = e.message; }
ok(/plug it back in/.test(said), "forget while it can't learn: says what to do");

// "Always reading": the keyboard says it has it (no list of keyboards here)
{
  const kb = new Keyboard(fakeKeyboard()), st = decodeStats(await kb.cmd(0xb3)), l = await readLive(kb, st);
  ok(st.liveUs === 99 && st.scan.now === 2 && !st.scan.liveStopped && l.on && l.runs && !l.stopped && !l.earlyUs, "a MAD68 on 2.16 says it has it");
  const x = await readSpeedExtras(kb);
  ok(offers8k(x.usb) && speedVerdict(st, { ...x, live: l }).use8k, "and at 1000 Hz: 8000 Hz is offered");
  const kept = speedVerdict(st, { ...x, live: l, stay: true });
  ok(kept.ok === true && !kept.use8k && /at 1000 Hz/.test(kept.text), "not to an owner who said no: as fast as it can be at 1000 Hz");
  ok(await setLive(kb, false) === false && (await readLive(kb, st)).on === false && decodeStats(await kb.cmd(0xb3)).liveUs === 0, "off, on the keyboard");
  const off = speedVerdict(st, { ...x, live: { ...l, on: false }, stay: true });
  ok(off.ok === null && /is off/.test(off.text), "off: the verdict says so");
  for (const [name, has] of [["Keychron Q1 HE ANSI (Soul)", true], ["Keychron Q6 HE ISO (Soul)", false], ["Wooting 80HE (Soul)", false]]) {
    const k = new Keyboard(fakeKeyboard({ board: { name, numKeys: 82 } })), t = decodeStats(await k.cmd(0xb3));
    const e = await readSpeedExtras(k);
    ok((t.liveUs !== null) === has && e.usb === null && !offers8k(e.usb), `${name}: ${has ? "has" : "does not have"} it, and is not offered 8000 Hz`);
  }
  ok(decodeStats(await new Keyboard(fakeKeyboard({ fw: "2.28" })).cmd(0xb3)).liveUs === null, "Soul before 2.16: not there");
}
// It stopped itself: STATS [39] on the MAD68, [6] = 2 on RongYuan boards
{
  const st = stats({ 23: 0b1111, 28: le(0, 2), 39: 3 }), kb = new Keyboard(async (o) => (o[0] === 0xde ? bytes({ 0: 0xde, 2: 1, 3: 0, 6: 0 }) : bytes({ 0: 255 })));
  const l = await readLive(kb, st), v = speedVerdict(st, { live: l });
  ok(l.stopped && v.ok === false && /Always reading stopped by itself/.test(v.text) && /plug it back in/.test(v.todo), "MAD68: stopped, says so and what to do");
  ok(!speedVerdict(st, { live: { ...l, on: false } }).text.includes("stopped"), "turned off anyway: not worth a word");
}
for (const [name, r, want] of [
  ["RongYuan, its own wait", { 4: 65, 6: 0 }, { stopped: false, earlyUs: 65, earlyStopped: false }],
  ["RongYuan, the shorter wait did not agree", { 4: 0, 6: 1 }, { stopped: false, earlyUs: 0, earlyStopped: true }],
  ["RongYuan, no live reading agreed", { 4: 0, 6: 2 }, { stopped: true }],
  ["an older build, INFO's bytes still there", { 1: 9, 4: 0, 5: 126, 6: 61 }, { stopped: false, earlyUs: 0, earlyStopped: false }]]) {
  const kb = new Keyboard(async (o) => (o[0] === 0xde ? bytes({ 0: 0xde, 2: 1, 3: 1, ...r }) : bytes({ 0: o[0] })));
  const l = await readLive(kb, stats.old);
  ok(l && l.on && Object.entries(want).every(([k, v]) => l[k] === v), `${name}: ${JSON.stringify(l)}`);
}
ok(/after 65 us/.test(liveWords({ on: true, runs: true, earlyUs: 65 })) && /full wait: the shorter one/.test(liveWords({ on: true, runs: true, earlyStopped: true })) && liveWords({ on: true, runs: true }) === null && liveWords(null) === null, "its own wait in words");
ok(!offers8k({ canHs: true, setting: 1, fellBack: true }) && !offers8k({ canHs: false, setting: 0 }) && !offers8k(null), "8000 Hz picked, or not possible: not offered");
ok(usbSpeedView({ canHs: true, setting: 0 }).rate === 1000, "the row still says 1000 Hz");

const rep = speedReport({ name: "MAD68 HE Limited", soul: "3.0", keys: 68 }, stats(), { settle: settle(), usb: { ...mad, setting: 1 } }, [["STATS", new Uint8Array([0xb3, 1])]]);
ok(/3380/.test(rep) && /229840 key readings/.test(rep) && /0\.75 counts/.test(rep) && /STATS: b301/.test(rep) && !/undefined|NaN|null/.test(rep), "the report: every number, no holes");
ok(!/undefined|NaN|null/.test(speedReport({ name: "x", soul: "2.10", keys: 104 }, stats.old)), "the report from older firmware: no holes");
console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
