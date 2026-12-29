// The app's protocol code against the real firmware build (in the emulator).
// usage: node protocol_vs_firmware.mjs firmware.elf
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { Keyboard, SOCD, AK, DKS, dksBits, encodeTapHold, encodeToggle, decodeAk } from "../protocol.mjs";
import { decodeStats, pollHz } from "../proto210.mjs";

const py = spawn("python3", [new URL("./emu_bridge.py", import.meta.url).pathname, process.argv[2]]);
const rl = createInterface({ input: py.stdout });
const lines = [];
let wake = null;
rl.on("line", (l) => { lines.push(l); if (wake) { const w = wake; wake = null; w(); } });
py.stderr.on("data", (d) => process.stderr.write(d));
const next = async () => { while (!lines.length) await new Promise((r) => (wake = r)); return lines.shift(); };
const tx = async (out) => {
  py.stdin.write(Buffer.from(out).toString("hex") + "\n");
  return Uint8Array.from(Buffer.from(await next(), "hex"));
};
const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

if ((await next()) !== "ready") throw new Error("emulator did not start");
const kb = new Keyboard(tx, 68);
const info = await kb.soulInfo();
ok(info.magic === "SOUL" && info.numKeys === 68 && info.numProfiles === 4 && info.ultraPoint === 6 && info.travelUm === 4000, "soulInfo " + JSON.stringify(info));
// libhmk options (the polling rate's bits on high-speed boards, app/polling.mjs)
const o0 = await kb.options();
ok((o0 & 0x3004) === 0x0004, `options: 8000 Hz bits by default (${o0.toString(16)})`);
await kb.setOptions(o0 | 0x2000);
ok((await kb.options()) === (o0 | 0x2000), "options: poll_slower saved and read back");
await kb.setOptions(o0);
// 2.25: Windows key lock is bit 4 (gui_lock_enabled; app/winlock.mjs): only that bit changes
ok((await kb.setWinLock(true)) === true && (await kb.options()) === (o0 | 0x10), "options: Windows key lock saved as bit 4, every other bit kept");
ok((await kb.setWinLock(false)) === false && (await kb.options()) === o0, "options: Windows key lock off again");
const act = await kb.actuations(0);
ok(act.length === 68 && act.every((a) => a.point === 116 && a.rtDown === 11 && a.rtUp === 11), "actuations: 68 keys at 116, Rapid Trigger on (11/11)");
const soul = await kb.soulKeys(0);
ok(soul.length === 68 && soul.every((s) => s.keyPrint && s.intent && !s.ultra && s.itPoint === 8), "soul keys: defaults (Intent Trigger + Key Print on)");
// write keys 29..34 (crosses a 10-key packet edge and a 15-key one)
const want = soul.slice(29, 35).map((s, i) => ({ ...s, intent: i % 2 === 0, ultra: i === 3, topDz: i, bottomDz: 2 * i, itSpeed: 7 + i, itPoint: 9 + i, itLift: 10 + i }));
await kb.setSoulKeys(0, 29, want);
const back = (await kb.soulKeys(0)).slice(29, 35);
ok(JSON.stringify(back) === JSON.stringify(want), "soul keys written and read back across packets");
const acts = act.slice(10, 20).map((a, i) => ({ point: 50 + i, rtDown: 5 + i, rtUp: 3 + i, continuous: i % 2 === 1 }));
await kb.setActuations(0, 10, acts);
ok(JSON.stringify((await kb.actuations(0)).slice(10, 20)) === JSON.stringify(acts), "actuations written and read back");
const km = await kb.keymap(0, 0);
ok(km.length === 68 && km[31] === 0x02 && km[33] === 0x05, "keymap layer 0: A and D where expected");
await kb.setKey(0, 2, 5, 0x10);
ok((await kb.keymap(0, 2))[5] === 0x10, "keymap write");
const pairs = await kb.pairs();
ok(pairs[0].a === 31 && pairs[0].b === 33 && pairs[1].a === 17 && pairs[1].b === 32 && pairs[0].socd === SOCD.UNKNOWN, "pairs A/D, W/S, no advice yet");
// Counter-strafe practice: the last switch per pair, after the 44 bytes
// older readers know
ok(pairs.lastChange && pairs.every((p) => p.lastTo === 255 && p.lastMs === 0), "pairs: last switch fields there, none yet");
ok((await kb.keyPrint(true)) === true && (await kb.soulInfo()).recording, "Key Print starts");
const kp = async (key, down, us) => { py.stdin.write(`kp ${key} ${down ? 1 : 0} ${us}\n`); if ((await next()) !== "ok") throw new Error("kp_logical"); };
await kp(31, 1, 1_000_000); await kp(31, 0, 1_100_000); await kp(33, 1, 1_112_000); // A -> D, gap 12 ms
await kp(17, 1, 2_000_000); await kp(32, 1, 2_050_000); await kp(17, 0, 2_070_000); // W -> S, both held 20 ms
const s1 = await kb.pairs();
ok(s1.lastChange && s1[0].changes === 1 && s1[0].gapMs === 12 && s1[0].lastMs === 12 && s1[0].lastTo === 33, "A to D: gap 12 ms " + JSON.stringify(s1[0]));
ok(s1[1].changes === 1 && s1[1].overlaps === 1 && s1[1].overlapMs === 20 && s1[1].lastMs === -20 && s1[1].lastTo === 32, "W to S: both held 20 ms " + JSON.stringify(s1[1]));
ok(s1[2].a === 255 && s1[2].lastTo === 255 && s1[3].lastTo === 255, "unused pairs: no switch");
await kp(31, 1, 3_000_000); await kp(33, 0, 3_031_000); // D -> A, both held 31 ms
const s2 = await kb.pairs();
ok(s2[0].changes === 2 && s2[0].overlaps === 1 && s2[0].lastMs === -31 && s2[0].lastTo === 31 && s2[0].gapMs === 12 && s2[0].overlapMs === 31, "D to A: both held 31 ms, averages as before " + JSON.stringify(s2[0]));
ok((await kb.keyPrint(false)) === false, "Key Print stops");
ok((await kb.pairs())[0].lastMs === -31, "last switch kept after stopping");
ok((await kb.keyPrint(true)) === true && (await kb.pairs()).every((p) => p.changes === 0 && p.lastTo === 255), "a new recording clears it");
ok((await kb.keyPrint(false)) === false, "Key Print stops again");
const st = await kb.kpStats();
ok(st.length === 68 && st.every((s) => s.strokes === 0), "stats: 68 keys, nothing recorded");
const sg = await kb.kpSuggestions();
ok(sg.length === 68 && sg.every((s) => !s.ok && s.point === 73 && s.topDz === 0 && s.bottomDz === 0), "suggestions: 68 keys, safe defaults, no dead zones");
ok((await kb.kpApply(0, [31, 33], true)) === 0, "apply with nothing recorded changes nothing");
let refused = false;
try { await kb.applySocd(0, 0, SOCD.UNKNOWN); } catch { refused = true; }
ok(refused, "SOCD 'use the advice' refused before there is advice");
ok((await kb.socdState(0)).every((x) => x.state === 0), "SOCD state: nothing on yet");
ok((await kb.applySocd(0, 0, SOCD.LAST)) === SOCD.LAST, "SOCD last input wins written");
let sst = await kb.socdState(0);
ok(sst[0].a === 31 && sst[0].b === 33 && sst[0].state === 1 && sst[1].state === 0, "SOCD state reads A/D last input wins " + JSON.stringify(sst));
ok((await kb.applySocd(0, 1, SOCD.DEEPER)) === SOCD.DEEPER && (await kb.socdState(0))[1].state === 2, "SOCD state reads W/S deeper key wins");
ok((await kb.socdState(1)).every((x) => x.state === 0), "SOCD state is per profile");
await kb.applySocd(0, 1, SOCD.NONE);
ok((await kb.applySocd(0, 0, SOCD.NONE)) === SOCD.NONE, "SOCD removed");
ok((await kb.socdState(0)).every((x) => x.state === 0), "SOCD state: off again");
let sr = await kb.socdSet(0, 17, 32, SOCD.FIRST);
ok(sr.result === 0 && JSON.stringify(await kb.socdList(0)) === JSON.stringify([{ a: 17, b: 32, mode: SOCD.FIRST }]), "SOCD on two picked keys: W first wins");
ok((await kb.socdState(0))[1].state === SOCD.FIRST, "Key Print pair W/S sees 'first key wins'");
sr = await kb.socdSet(0, 32, 17, SOCD.FIRST);
ok(sr.result === 0 && (await kb.socdState(0))[1].state === SOCD.SECOND, "picked the other way round: S first = W/S 'second key wins'");
sr = await kb.socdSet(0, 17, 31, SOCD.NEUTRAL);
ok(sr.result === 1 && sr.clash.includes(17) && sr.clash.includes(32), "clash reported " + JSON.stringify(sr));
sr = await kb.socdSet(0, 17, 31, SOCD.NEUTRAL, true);
ok(sr.result === 0 && JSON.stringify(await kb.socdList(0)) === JSON.stringify([{ a: 17, b: 31, mode: SOCD.NEUTRAL }]), "replaced when asked");
ok((await kb.socdSet(0, 17, 17, SOCD.LAST)).result === 4, "a key with itself refused");
ok((await kb.socdSet(0, 17, 31, SOCD.NONE)).result === 0 && (await kb.socdList(0)).length === 0, "pair removed");
const live = await kb.live();
ok(live.length === 68, "live: 68 keys");
const rgb = await kb.rgb();
ok(rgb.count === 52 && rgb.effect === 13, "lighting read " + JSON.stringify(rgb));
await kb.setRgb({ ...rgb, effect: 2, val: 100 });
const rgb2 = await kb.rgb();
ok(rgb2.effect === 2 && rgb2.val === 100, "lighting write");
ok((await kb.profile()) === 0 && (await kb.firmwareVersion()) > 0, "profile and firmware version");
// 2.06
ok([3, 4, 5].includes(info.version) && info.gameKeys && info.v207 && info.tournamentFlags === 0, "2.07+: settings v3/v4, game keys, Tournament mode off");
let lp = await kb.lowest();
ok(lp.bits === 0 && lp.keys.length === 68 && lp.keys.every((k) => k.speed === (k.reach ? 8 : 6) && k.firm === 38 && k.rest === 0 && !k.presses), "lowest: off, defaults for 68 keys");
ok((await kb.setLowest(2, true)) === 4 && (await kb.lowest()).bits === 4, "lowest on in profile 3");
await kb.setLowest(2, false);
await kb.resetLowest(5);
let q = await kb.setQuickStop(1, 0b11, 55);
ok(q.mask === 3 && q.ms === 55 && JSON.stringify(await kb.quickStop(1)) === JSON.stringify(q) && (await kb.quickStop(0)).mask === 0, "quick stop per profile");
let qsRefused = false; try { await kb.setQuickStop(0, 1, 200); } catch { qsRefused = true; }
ok(qsRefused, "quick stop 200 ms refused");
const mt = await kb.setMultiTap(0, [{ key: 18, count: 4, gapMs: 15 }, { key: 20, count: 2, gapMs: 30 }]);
ok(JSON.stringify(mt) === JSON.stringify([{ key: 18, count: 4, gapMs: 15 }, { key: 20, count: 2, gapMs: 30 }]), "multi-tap written and read back");
const unf = await kb.unfired();
ok(unf.length === 68 && unf.every((u) => u.count === 0), "unfired: 68 keys, none yet");
const aks = await kb.advancedKeys(0);
ok(aks.length === 32 && aks.every((b) => b.length === 12), "advanced keys read: 32 x 12 bytes");
const dks = new Uint8Array(12);
dks.set([0, 17, AK.DKS, 0x18, 0x7c, 0, 0, dksBits(DKS.PRESS, 0, 0, DKS.RELEASE), dksBits(0, DKS.PRESS, DKS.RELEASE, DKS.RELEASE), 0, 0, 191]);
await kb.setAdvancedKey(0, 3, dks);
const aks2 = await kb.advancedKeys(0);
ok(aks2[3].join() === dks.join() && aks2[2].every((x) => x === 0), "full press (DKS) written in slot 4 and read back");
await kb.setAdvancedKey(0, 3, new Uint8Array(12));
// 2.07
{
  // Tournament mode: an older program may have left it on; firmware from
  // 2.14 has none and answers off to everything
  const { retireTournament, RETIRED_KEY } = await import("../tournoff.mjs");
  await kb.cmd(0xd5, 1, 3);
  if (info.v210) await kb.cmd(0xd5, 3, 2);
  await kb.setKey(1, 1, 20, RETIRED_KEY);
  const r = await retireTournament(kb, await kb.soulInfo(), 4);
  ok(!r.stuck && r.keys >= 1 && (await kb.soulInfo()).tournamentFlags === 0 && (await kb.cmd(0xd5, 0))[2] === 0, "Tournament mode and its key taken off the keyboard " + JSON.stringify(r));
  ok((await kb.keymap(1, 1))[20] === 1, "its key is empty again");
}
// 2.08 (skipped on older firmware: INFO byte 24 is not 1)
const i8 = await kb.soulInfo();
if (!i8.v208) console.log("skip 2.08 checks: this firmware is older (INFO byte 24 is 0)");
else {
  ok((await kb.setProfile(1)) === 1 && (await kb.profile()) === 1, "set active profile 2 (0xB0)");
  ok((await kb.setProfile(0)) === 0 && (await kb.profile()) === 0, "back to profile 1");
  let badProfile = false; try { await kb.setProfile(9); } catch { badProfile = true; }
  ok(badProfile, "profile 10 refused");
  const mc = await kb.misclick();
  ok(mc === null || (mc >= 0 && mc < 68), `misclick with no key given: ${mc === null ? "none yet" : "key " + mc}`);
  ok((await kb.misclick(5)) === 5, "misclick on key 6 makes it stricter (0xB1)");
  await kb.resetLowest(5);
  const ng = await kb.neighbourGuard();
  ok(ng === 15, "neighbour guard on in every profile out of the box");
  ok((await kb.setNeighbourGuard(2, false)) === 11 && (await kb.setNeighbourGuard(2, true)) === 15, "neighbour guard per profile (0xB2)");
  await kb.resetKeyStats();
  const ks = await kb.keyStats();
  ok(ks.length === 68 && ks.every((k) => k.rest <= 4095 && k.bottom <= 4095 && k.deepest <= 255), "key stats: 68 keys (0xD6)");
  // 2.10: live learning (0xB5)
  const ln = await kb.learn();
  ok(ln.locked === 0 && ln.profiles === 4 && ln.menu && !ln.frozen && ln.trim.every((t) => t === 0), "learn: nothing locked, no trim, keyboard-only controls (0xB5) " + JSON.stringify(ln));
  // 2.25: byte 7 bit 0, the actuation and Rapid Trigger keys (the MAD68 build has them)
  ok(ln.onboard === true, "learn: this build has the actuation and Rapid Trigger keys (0xB5 byte 7)");
  const l2 = await kb.setLearn(1, true, -3);
  ok(l2.locked === 2 && l2.trim[1] === -3 && l2.trim[0] === 0, "learn: profile 2 locked, 3 steps looser");
  let badTrim = false; try { await kb.setLearn(1, false, 5); } catch { badTrim = true; }
  ok(badTrim && (await kb.learn()).trim[1] === -3, "learn: trim 5 refused, nothing changed");
  ok((await kb.setLearn(1, false, 0)).locked === 0, "learn: back to unlocked, no trim");
  // 2.18: every key adjusts itself (0xB5 with 3) and what else the keys learned (0xBB); byte 7 bit 1 says the build can
  if (!ln.adjusts) console.log("skip 2.18 checks: this build can't let every key adjust itself (0xB5 byte 7 bit 1 is 0)");
  else {
    ok(ln.adjustOn === 0, "adjust: off in every profile (0xB5 byte 20)");
    const a1 = await kb.setAdjust(1, true);
    ok(a1.adjustOn === 2 && a1.locked === 0 && a1.trim[1] === 0, "adjust: on in profile 2, answered as a read; lock and trim as they were");
    const a2 = await kb.setLearn(1, true, 2);
    ok(a2.adjustOn === 2 && a2.locked === 2 && a2.trim[1] === 2, "adjust: a lock and a trim leave it on");
    const more = await kb.lowestMore();
    ok(more !== null && more.bits === 2 && more.keys.length === 68, "learned: 68 keys, six an answer, and the bit per profile (0xBB)");
    ok((await kb.setLearn(1, false, 0)).adjustOn === 2, "adjust: and so does taking them off");
    ok((await kb.setAdjust(1, false)).adjustOn === 0 && (await kb.lowestMore()).bits === 0, "adjust: off again (0xB5 and 0xBB)");
    // 0xBB byte 58 (the profile the values in use are for) and the flag bits 3 to 6, against what 0xCF and the
    // actuation map say: bit 4 the let-go in use is the lift (a key that learns as with early presses, no Rapid
    // Trigger), bit 5 the speed step is over where the key starts, bit 6 the firm point is (0.6 mm and a step: 41)
    const { stepOf } = await import("../whylower.mjs");
    const told = async (what) => {
      const cf = await kb.lowest(), more = await kb.lowestMore(), act = await kb.actuations(cf.current), bad = [];
      more.keys.forEach((k, i) => {
        const c = cf.keys[i];
        if (k.over.slow !== (c.firm >= 41)) bad.push(`key ${i} bit 6`);
        if (k.over.speed !== (stepOf(c.speed, c.confirmMs) > (c.reach ? 4 : 2))) bad.push(`key ${i} bit 5`);
        if (k.lift !== (k.slow > 0 && !k.plain && !act[i].rtDown)) bad.push(`key ${i} bit 4`);
        if (k.lift && !k.letGo) bad.push(`key ${i} lift 0`);
        if (!k.slow && (k.plain || k.letGo)) bad.push(`key ${i} learns or not`);
      });
      ok(more.current === ln.current && more.current === cf.current && !bad.length, `learned, ${what}: byte 58 is the profile it is on, the flag bits fit 0xCF and the actuation map ${bad.slice(0, 4).join(", ")}`);
      return more;
    };
    const here = ln.current;
    ok((await told("both switches off")).keys.every((k) => !k.slow), "learned: no key learns in the profile it is on");
    await kb.setLowest(here, true);
    const inLp = await told("Lowest point mode");
    ok(inLp.keys.every((k) => !k.plain) && inLp.keys.filter((k) => k.slow > 0).length > 60, "learned: in Lowest point mode the keys learn, none as a plain key");
    // a marked misclick takes the key a step stricter, over where it starts: bit 5, until it is reset
    await kb.misclick(5);
    ok((await told("after a marked misclick")).keys[5].over.speed, "learned: key 6 is over its start after a marked misclick (bit 5)");
    await kb.resetLowest(5);
    ok(!(await told("after its reset")).keys[5].over.speed, "learned: and not after its reset");
    await kb.setLowest(here, false);
    await kb.setAdjust(here, true);
    ok((await told("every key adjusts itself")).keys.filter((k) => k.slow > 0).length > 60, "learned: with the switch on in the profile it is on, the keys learn there");
    await kb.setAdjust(here, false);
    ok((await told("both off again")).keys.every((k) => !k.slow), "learned: and none with it off again");
  }
  ok((await kb.missed()) === null, "missed it: no key to loosen yet");
}
// 2.10 tools (proto210.mjs): event log, traces, the profile switch answer (skipped on firmware without the event log)
const P10 = await import("../proto210.mjs");
if (!(await P10.hasEvents(kb))) console.log("skip 2.10 tool checks: no event log in this firmware");
else {
  const head0 = (await P10.readEvents(kb, 0xffff)).head;
  const all = await P10.readNewEvents(kb, (head0 + 1) & 0xffff);
  ok(all.events.some((e) => e.why === P10.WHY.MARK && e.key === 5), "event log: the misclick mark on key 6 is there (0xB4)");
  ok((await P10.readTraces(kb)).length === 0, "traces: none, no key was pressed (0xB6)");
  const sw = await P10.setProfileWait(kb, 1);
  ok(sw.profile === 1 && !sw.pending, "to profile 2 with no key down: at once");
  ok((await P10.setProfileWait(kb, 0)).profile === 0, "back to profile 1");
  await P10.clearEvents(kb);
  const after = await P10.readEvents(kb, head0);
  ok(after.events.length === 0 && after.size === 256, "event log cleared; it keeps 256");
}
// 2.10 USB speed (0xB7, usbspeed.mjs; MAD68 HE Limited builds only)
{
  const { readUsbSpeed, setUsbSpeed } = await import("../usbspeed.mjs");
  let us = null;
  try { us = await readUsbSpeed(kb); } catch { /* no 0xB7 */ }
  if (!us) console.log("skip 2.10 USB speed: this firmware has no 0xB7");
  else {
    ok(us.canHs && us.setting === 0 && !us.highNow && !us.fellBack && !us.hsPort, "USB speed: can do 8000 Hz, runs 1000 Hz (0xB7)");
    const s1 = await setUsbSpeed(kb, 8000);
    ok(s1.setting === 1 && s1.restart, "8000 Hz saved; the keyboard says it restarts to use it");
    const s0 = await setUsbSpeed(kb, 1000);
    ok(s0.setting === 0 && !s0.restart, "back to 1000 Hz before the restart: nothing to restart");
    let bad = false; try { await kb.cmd(0xb7, 1, 2); } catch { bad = true; }
    ok(bad, "USB speed 2 refused");
  }
}
// 2.11 Echo Guard (0xB8)
{
  const i11 = await kb.soulInfo();
  if (!i11.v211) console.log("skip 2.11 Echo Guard: this firmware is older");
  else {
    ok(i11.echoGuard, "INFO: this build has Echo Guard (byte 27)");
    const e0 = await kb.echoGuard();
    ok(e0.bits === 15 && e0.caught === 0 && e0.passed === 0 && e0.positions && e0.depth === 64 && e0.changed === 0 && e0.windowMs === 80 && e0.lagMs === 30,
      "Echo Guard on in every profile, nothing caught, 1.0 mm, 80/30 ms " + JSON.stringify(e0));
    ok((await kb.setEchoGuard(2, false)).bits === 11 && (await kb.setEchoGuard(2, true)).bits === 15, "Echo Guard per profile");
    let bad = false; try { await kb.setEchoGuard(4, true); } catch { bad = true; }
    ok(bad, "Echo Guard profile 5 refused");
    ok((await kb.forgetEcho()).changed === 0, "Echo Guard: forget learned depths");
    ok(i11.proof, "INFO: this build has the Proof Recorder (byte 28)");
    const p0 = await kb.proof();
    ok(p0.trialFloor === 26 && p0.defaultFloor === 26 && p0.floorBits === 0 && p0.floorUnits === 26, "Proof Recorder: trial floor 26, depth floor off " + JSON.stringify(p0));
    ok((await kb.setTrialFloor(40)).trialFloor === 40 && (await kb.setTrialFloor(26)).trialFloor === 26, "trial floor set and back");
    const f1 = await kb.setDepthFloor(1, true);
    ok(f1.floorBits === 2 && (await kb.setDepthFloor(1, false)).floorBits === 0, "depth floor on and off in profile 2 (saved)");
    let badF = false; try { await kb.setDepthFloor(4, true); } catch { badF = true; }
    ok(badF, "depth floor profile 5 refused");
    ok((await kb.resetProof()).fires === 0, "Proof Recorder: start counting again");
  }
}
// STATS (0xB3): r6 adds the rate in effect ([22]) and the flag for a host
// wait timed in the USB interrupt ([23] bit 0, Soul AT32 only)
{
  const st = decodeStats(await kb.cmd(0xb3));
  ok(st.pollKhz === (st.highSpeed ? 8 : 1) && pollHz(st) === st.pollKhz * 1000 && !st.waitInIrq,
    `STATS: ${st.pollKhz} kHz in effect (high speed ${st.highSpeed}), wait timed in the main loop on the MAD68`);
}
// "Always reading" (SCAN 22) from 2.17: the build says it has it, the switch works
{
  const { readLive, setLive } = await import("../reading.mjs");
  const st = decodeStats(await kb.cmd(0xb3));
  if (st.liveUs === null) console.log("skip always reading: this firmware does not have it");
  else {
    const l = await readLive(kb, st);
    ok(l?.on && !l.stopped && !st.scan.liveStopped, `always reading: on as it comes, not stopped (scan ${st.scan.now} of ${st.scan.best})`);
    ok(await setLive(kb, false) === false && (await readLive(kb, st)).on === false, "always reading: off");
    ok(await setLive(kb, true) === true && (await readLive(kb, st)).on === true, "and on again");
  }
}
// 2.25: tap-hold and toggle as the app builds them (keyjobs.mjs), macros,
// tick rate, gamepad and profile copy (share.mjs backups) against the build
{
  const th = encodeTapHold({ layer: 0, key: 30, tap: 0x27, hold: 0x7b, termMs: 250, holdOnOther: true });
  ok([...th].join() === [0, 30, AK.TAP_HOLD, 0x27, 0x7b, 250, 0, 1, 0, 0, 0, 0].join(), "tap-hold bytes: layer, key, type 3, tap, hold, term u16 LE, flag");
  await kb.setAdvancedKey(2, 5, th);
  await kb.setAdvancedKey(2, 6, encodeToggle({ layer: 1, key: 44, keycode: 0x7b, termMs: 300 }));
  const ak = await kb.advancedKeys(2);
  const a5 = decodeAk(ak[5]), a6 = decodeAk(ak[6]);
  ok(a5.type === AK.TAP_HOLD && a5.tap === 0x27 && a5.hold === 0x7b && a5.termMs === 250 && a5.holdOnOther, "tap-hold written and read back " + JSON.stringify(a5));
  ok(a6.type === AK.TOGGLE && a6.layer === 1 && a6.key === 44 && a6.keycode === 0x7b && a6.termMs === 300, "toggle written and read back " + JSON.stringify(a6));
  ok((await kb.socdSet(2, 30, 32, SOCD.LAST)).result === 2, "SOCD on a tap-hold key: refused (another advanced key)");
  let badT = false; try { await kb.setAdvancedKey(2, 7, encodeToggle({ layer: 9, key: 1, keycode: 4 })); } catch { badT = true; }
  ok(badT, "a toggle on a layer that doesn't exist: refused");
  ok((await kb.keysVersion()) === 1, "3.0: 0xBE says macros play to the end");
  const m = await kb.macros(2);
  ok(m.length === 512 && m[3] === 255 && m[0] === 0, "macros: 128 nodes, empty (next = none)");
  m.set([4, 2, 0, 1, 5, 2, 0, 255], 4 * 10);
  await kb.setMacros(2, m.slice(40, 48), 10);
  ok([...(await kb.macros(2)).slice(40, 48)].join() === "4,2,0,1,5,2,0,255", "macro nodes 10-11 written and read back");
  ok((await kb.tickRate(2)) === 30, "tick rate 30 by default");
  await kb.setTickRate(2, 12);
  ok((await kb.tickRate(2)) === 12, "tick rate written");
  const gb = await kb.gamepadButtons(2);
  ok(gb.length === 68 && gb.every((x) => x === 0), "gamepad buttons: 68, none");
  gb[31] = 18; gb[67] = 25;
  await kb.setGamepadButtons(2, gb);
  const gb2 = await kb.gamepadButtons(2);
  ok(gb2[31] === 18 && gb2[67] === 25, "gamepad buttons written across packets");
  const go = await kb.gamepadOptions(2);
  ok(go.join() === "4,20,85,95,165,170,255,255,9", "gamepad options default: curve and keyboard on + snappy " + go.join());
  await kb.setGamepadOptions(2, [0, 0, 80, 90, 160, 170, 255, 255, 5]);
  ok((await kb.gamepadOptions(2)).join() === "0,0,80,90,160,170,255,255,5", "gamepad options written");
  await kb.duplicateProfile(3, 2);
  ok(decodeAk((await kb.advancedKeys(3))[5]).type === AK.TAP_HOLD && (await kb.tickRate(3)) === 12 && (await kb.macros(3))[40] === 4, "duplicate profile 3 -> 4: advanced keys, tick rate, macros");
  await kb.cmd(11, 2); await kb.cmd(11, 3);   // RESET_PROFILE: back to defaults
  ok((await kb.advancedKeys(2)).every((b) => b[2] === AK.NONE) && (await kb.tickRate(3)) === 30, "profiles 3 and 4 reset");
}
py.stdin.end();
