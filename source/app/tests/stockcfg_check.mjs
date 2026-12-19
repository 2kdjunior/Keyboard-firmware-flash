// Settings without flashing (app/stockcfg/*) against the pretend keyboards:
//  1. RongYuan gen2 (RY5088): detect by model number, read, read-modify-write
//     (only the changed slots and columns move, one flash save), presets leave
//     keys with maker modes alone, Snap Tap pairs, polling, profile, Undo puts
//     every read value back byte for byte, stale replies don't fool the reader.
//  2. RongYuan yc500 (YC3121, firmware 2.00+): byte columns, same round trip.
//  3. Refusals: unknown model, unknown command set, unchecked chip line
//     (read-only), old yc500 firmware, out-of-range values; never a blocked
//     or unknown command (the guard throws before the report leaves).
//  4. AULA MINI 60 HE PRO: read, write actuation / Rapid Trigger / polling /
//     dead zones, Undo, refusals, other Sonix boards not matched.
// Run: node app/tests/stockcfg_check.mjs
import * as RY from "../stockcfg/rongyuan.mjs";
import * as AU from "../stockcfg/aula.mjs";
import { FakeRongYuan } from "../stockcfg/fake_rongyuan.mjs";
import { FakeAula } from "../stockcfg/fake_aula.mjs";
import { openStock, driverFor, snapshot, clone, applyPreset, setSnapPair, STOCK_PRESETS, USAGE, REGISTRY_SIZE } from "../stockcfg/index.mjs";
import { identify, OTHER_BOARDS } from "../devices.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throws = async (f, re, m) => { try { await f(); ok(false, m + " (did not refuse)"); } catch (e) { ok(re.test(e.message), `${m}: "${e.message.slice(0, 90)}"`); } };
const FAST = { waitMs: 0, gapMs: 0, settleMs: 0 };
const deep = (x) => JSON.parse(JSON.stringify(x));
const key = (s, u) => s.keys.find((k) => k.usage === u);
const opsOf = (fk) => [...new Set(fk.sent.map((b) => b[0]))].sort((a, b) => a - b);

// ---------------------------------------------------------------- 1. gen2
{
  const fk = new FakeRongYuan();
  const flash0 = deep(fk.cols);
  const s = await openStock(fk.asHid(), FAST);
  ok(s.driver.id === "rongyuan" && s.info.devId === 2949 && s.info.level === "write" && s.info.firmware === "v408", "gen2: MonsGeek M1 V5 TMR (2949) found by model number, writable, firmware v408");
  const cur = await s.driver.readSettings(s.io, s.info);
  ok(cur.keys.length === 68 && cur.unitMm === 0.01, "gen2: 68 keys read (empty slots skipped), 0.01 mm a count");
  const W = key(cur, USAGE.W), SP = key(cur, 0x2c), CAPS = key(cur, 0x39);
  ok(Math.abs(W.actuation - 2) < 1e-9 && Math.abs(W.release - 2.8) < 1e-9 && !W.rt && Math.abs(W.bottomDz - 0.3) < 1e-9, "gen2: W reads 2.00 / 2.80 mm, Rapid Trigger off, bottom dead zone 0.30");
  ok(SP.kind === "other" && CAPS.kind === "other", "gen2: keys set to DKS / mod-tap in the maker's app read as 'other'");
  ok(cur.polling === 1000 && cur.pollingChoices.join() === "125,250,500,1000" && cur.profile === 0 && cur.profiles === 4, "gen2: 1000 Hz (8K not offered on a board running 1K), profile 1 of 4");
  const before = snapshot(cur);

  // Read-modify-write of one key
  const want = clone(cur);
  Object.assign(key(want, USAGE.W), { actuation: 1.2, rt: true, rtPress: 0.15, rtRelease: 0.15 });
  fk.sent.length = 0;
  const got = await s.driver.writeSettings(s.io, s.info, cur, want);
  const gW = key(got, USAGE.W);
  ok(Math.abs(gW.actuation - 1.2) < 1e-9 && gW.rt && Math.abs(gW.rtPress - 0.15) < 1e-9, "gen2: W written and read back (1.20 mm, Rapid Trigger 0.15)");
  const sets = fk.sent.filter((b) => b[0] === 0x65);
  ok(sets.length === 3 + 5 + 5 + 5 && sets.filter((b) => b[4]).length === 1 && fk.saves === 1,
    `gen2: only the changed columns are written (${sets.length} pages), the save flag once`);
  const changedSlots = new Set();
  for (const c of Object.keys(fk.cols[0])) fk.cols[0][c].forEach((v, i) => { if (v !== flash0[0][c][i]) changedSlots.add(i); });
  ok([...changedSlots].join() === String(W.slot), "gen2: no other slot changed, byte for byte");
  ok(opsOf(fk).every((o) => [0x65, 0x84, 0x83, 0x8a, 0xe5].includes(o)) && fk.bad.length === 0 && fk.harmed.length === 0, "gen2: only settings commands sent; the fake saw nothing unknown or dangerous");

  // A preset on every key: maker-mode keys keep their mode and values
  const cs2 = STOCK_PRESETS.find((p) => p.id === "cs2");
  const p = await s.driver.writeSettings(s.io, s.info, got, applyPreset(got, cs2));
  ok(p.keys.filter((k) => k.kind !== "other").every((k) => Math.abs(k.actuation - 1.2) < 1e-9 && k.rt && Math.abs(k.rtPress - 0.15) < 1e-9), "gen2: the CS2 preset sets every plain key to 1.20 mm + Rapid Trigger 0.15");
  ok(fk.cols[0][7][SP.slot] === 2 && fk.cols[0][7][CAPS.slot] === 3 && fk.cols[0][0][SP.slot] === 200, "gen2: DKS and mod-tap keys untouched by the preset");

  // Snap Tap A/D
  const sn = await s.driver.writeSettings(s.io, s.info, p, setSnapPair(p, clone(p), USAGE.A, USAGE.D, true));
  const A = key(sn, USAGE.A), D = key(sn, USAGE.D);
  ok(A.kind === "snap" && D.kind === "snap" && A.partner === D.slot && D.partner === A.slot && A.rt, "gen2: Snap Tap A/D: both kind 7, pointing at each other, Rapid Trigger kept");
  await throws(() => s.driver.writeSettings(s.io, s.info, sn, setSnapPair(sn, clone(sn), USAGE.A, 0x2c, true)), /special mode/, "gen2: Snap Tap on a DKS key refused");
  const half = clone(sn); key(half, USAGE.A).partner = key(half, USAGE.W).slot;
  await throws(() => s.driver.writeSettings(s.io, s.info, sn, half), /pairs/, "gen2: a one-sided Snap Tap pair refused");

  // Polling and profile
  const pol = await s.driver.writeSettings(s.io, s.info, sn, { ...clone(sn), polling: 500 });
  ok(pol.polling === 500 && fk.pollingCode === 4, "gen2: polling 1000 -> 500 Hz");
  await throws(() => s.driver.writeSettings(s.io, s.info, pol, { ...clone(pol), polling: 8000 }), /not offered/, "gen2: 8000 Hz refused when not offered");
  const mixed = applyPreset(pol, cs2); mixed.profile = 1; key(mixed, USAGE.W).actuation = 2.5;
  await throws(() => s.driver.writeSettings(s.io, s.info, pol, mixed), /on its own/, "gen2: profile switch mixed with key changes refused");
  const pr = await s.driver.writeSettings(s.io, s.info, pol, { ...clone(pol), profile: 1 });
  ok(pr.profile === 1 && fk.profile === 1 && Math.abs(key(pr, USAGE.W).actuation - 2) < 1e-9, "gen2: switched to profile 2, whose keys are its own");

  // Range checks: nothing sent
  const cnt = fk.sent.length, big = clone(pr); key(big, USAGE.W).actuation = 5;
  await throws(() => s.driver.writeSettings(s.io, s.info, pr, big), /between/, "gen2: actuation 5 mm refused");
  ok(fk.sent.length === cnt, "gen2: ...and nothing was sent for it");

  // Undo: back to profile 1 and every value as read, byte for byte
  const u = await s.driver.undo(s.io, s.info, before);
  ok(u.profile === 0 && fk.profile === 0 && fk.pollingCode === 3, "gen2: Undo puts profile 1 and 1000 Hz back");
  ok(JSON.stringify(fk.cols[0]) === JSON.stringify(flash0[0]), "gen2: Undo restores every column of profile 1 byte for byte");
  ok(fk.bad.length === 0 && fk.harmed.length === 0, "gen2: whole session: no unknown or dangerous command reached the keyboard");
}

// Guard: blocked and unknown commands never leave
{
  const fk = new FakeRongYuan();
  const s = await openStock(fk.asHid(), FAST);
  const sent = fk.sent.length;
  for (const [bytes, what] of [[[0x7f, 0x55, 0xaa, 0x55, 0xaa], "update mode entry"], [[0xc5, 0x3a], "update preparation"], [[0x01], "factory reset"], [[0xac], "flash chip erase"],
    [[0x1c, 1], "calibration"], [[0x0a, 0, 0xff, 0, 56, 1, 0], "keymap write"], [[0x99], "an unknown command"], [[0x65, 0, 1, 5, 1], "a column write past the end"], [[0x65, 4, 1, 0, 1], "a DKS column write"], [[0x04, 9], "profile 10"]]) {
    let refused = false;
    try { await s.io.put(bytes); } catch (e) { refused = !!e.refused; }
    ok(refused, `guard: ${what} refused before sending`);
  }
  ok(fk.sent.length === sent && fk.harmed.length === 0, "guard: none of them reached the keyboard");
  ok(RY.BLOCKED.has(0x7f) && RY.BLOCKED.has(0xc5) && RY.BLOCKED.has(0xac) && RY.BLOCKED.has(0x1c) && RY.BLOCKED.has(0x1e), "guard: update, erase and calibration commands are on the named block list");
}

// Stale replies (a feature read can return the previous answer)
{
  const fk = new FakeRongYuan({ staleEvery: 3 });
  const s = await openStock(fk.asHid(), FAST);
  const cur = await s.driver.readSettings(s.io, s.info);
  ok(cur.keys.length === 68 && cur.keys.every((k) => Math.abs(k.actuation - 2) < 1e-9 || k.kind === "other"), "stale replies: pages read until two agree; every key still reads right");
}

// Scale by firmware version
ok(RY.columns("gen2", 0x0507).unit === 0.005 && RY.columns("gen2", 0x0209).unit === 0.1 && RY.columns("gen2", 0x0309).unit === 0.01, "gen2 scale: 0.1 mm below v300, 0.01 from v300, 0.005 from v500");

// ---------------------------------------------------------------- 2. yc500
{
  const fk = new FakeRongYuan({ devId: 1618, family: "yc500", revision: 0x0200, version: 0x0200 });
  const flash0 = deep(fk.cols);
  const s = await openStock(fk.asHid(), FAST);
  ok(s.info.level === "write" && s.info.firmware === "2.00" && s.info.model.name === "ER75", "yc500: PIIFOXDRIVER ER75 (1618, YC3121) firmware 2.00, writable");
  const cur = await s.driver.readSettings(s.io, s.info);
  const W = key(cur, USAGE.W);
  ok(cur.keys.length === 68 && Math.abs(W.actuation - 1.9) < 1e-9 && Math.abs(W.release - 2.9) < 1e-9 && Math.abs(W.rtPress - 0.3) < 1e-9 && Math.abs(W.bottomDz - 0.6) < 1e-9 && cur.polling === null && !cur.can.profile,
    "yc500: tenths with the offset of one (1.90 / 2.90, steps 0.30, dead zone 0.60 from the bottom); no polling or profile control");
  const want = clone(cur); Object.assign(key(want, USAGE.W), { actuation: 1.2, rt: true, rtPress: 0.5, rtRelease: 0.4, bottomDz: 0.3 });
  const got = await s.driver.writeSettings(s.io, s.info, cur, want);
  const g = key(got, USAGE.W);
  ok(Math.abs(g.actuation - 1.2) < 1e-9 && g.rt && Math.abs(g.rtPress - 0.5) < 1e-9 && Math.abs(g.rtRelease - 0.4) < 1e-9 && Math.abs(g.bottomDz - 0.3) < 1e-9 && fk.cols[0][0][W.slot] === 11, "yc500: W written as bytes (1.20 mm = 11) and read back");
  ok(fk.sent.filter((b) => b[0] === 0x65).every((b) => b[3] < 3) && fk.saves === 1, "yc500: byte columns in 3 pages, one save");
  await s.driver.undo(s.io, s.info, snapshot(cur));
  ok(JSON.stringify(fk.cols) === JSON.stringify(flash0) && fk.bad.length === 0, "yc500: Undo restores every column byte for byte; nothing unknown sent");
}

// ---------------------------------------------------------------- 3. refusals
{
  const unknown = new FakeRongYuan({ devId: 9999 });
  await throws(() => openStock(unknown.asHid(), FAST), /not on the list/, "refuses a model number not on the list");
  ok(unknown.sent.length === 1 && unknown.sent[0][0] === 0x8f, "...after sending only the model-number question");
  const nofam = new FakeRongYuan({ devId: 1475 });
  await throws(() => openStock(nofam.asHid(), FAST), /command set/, "refuses a board whose command set is not known (Keydous NJ81-CP)");
  ok(nofam.sent.length === 1, "...after only the model-number question");
  const old = new FakeRongYuan({ devId: 1466, family: "yc500", revision: 0x0107 });
  await throws(() => openStock(old.asHid(), FAST), /below 2\.00/, "refuses a yc500 board below firmware 2.00 (Attack Shark K85 1.07)");
  ok(old.sent.every((b) => b[0] === 0x8f || b[0] === 0x80), "...after only the model and version questions");
  const ro = new FakeRongYuan({ devId: 2311 });   // MageGee MK-BOX: gen2 on a YC3121, unchecked line
  const s = await openStock(ro.asHid(), FAST);
  const cur = await s.driver.readSettings(s.io, s.info);
  ok(s.info.level === "read" && cur.keys.length === 68 && !cur.can.actuation && cur.pollingChoices.length === 0, "unchecked chip line (gen2 on YC3121): settings shown read-only");
  const w = clone(cur); key(w, USAGE.W).actuation = 1;
  await throws(() => s.driver.writeSettings(s.io, s.info, cur, w), /read-only|not been checked/, "unchecked chip line: write refused");
  let guardSaid = "";
  try { await s.io.put([0x65, 0, 1, 0, 1]); } catch (e) { guardSaid = e.message; }
  ok(/read-only/.test(guardSaid) && !ro.sent.some((b) => b[0] === 0x65 || b[0] === 0x03 || b[0] === 0x04), "unchecked chip line: even a direct column write is stopped by the guard; no write ever sent");
  ok(driverFor({ vendorId: 0x3151, productId: 0x5030, collections: [{ usagePage: 1, usage: 6 }] }) === null, "a device without the settings collection is not matched");
}

// ---------------------------------------------------------------- 4. AULA
{
  const fk = new FakeAula();
  const s = await openStock(fk.asHid(), { gapMs: 0, settleMs: 0 });
  ok(s.driver.id === "aula" && s.info.firmware === "V1.53" && s.info.level === "write", "AULA: MINI 60 HE PRO V1.53 found, writable");
  const cur = await s.driver.readSettings(s.io, s.info);
  const W = key(cur, USAGE.W), A = key(cur, USAGE.A), Q = key(cur, 0x14);
  ok(cur.keys.length === 61 && Math.abs(W.actuation - 1.2) < 1e-9 && W.rt && Math.abs(W.rtPress - 0.15) < 1e-9 && Math.abs(Q.actuation - 1.5) < 1e-9, "AULA: 61 keys; W 1.20 mm + Rapid Trigger 0.15 from the maker's app; untouched keys at the firmware's 1.50");
  ok(cur.polling === 1000 && cur.deadzone.top === 0 && !cur.can.snap && !cur.can.profile, "AULA: 1000 Hz, dead zones 0; no Snap Tap or profile control (not documented)");
  const rt0 = fk.blocks[23].slice(), g0 = fk.blocks[17].slice();
  const want = clone(cur); Object.assign(key(want, USAGE.A), { actuation: 0.8, rtPress: 0.1, rtRelease: 0.12 }); want.polling = 500; want.deadzone = { top: 0.1, bottom: 0.2 };
  fk.sent.length = 0;
  const got = await s.driver.writeSettings(s.io, s.info, cur, want);
  ok(Math.abs(key(got, USAGE.A).actuation - 0.8) < 1e-9 && got.polling === 500 && got.deadzone.bottom === 0.2 && fk.rt(A.slot).act === 0.8, "AULA: A 0.80 mm, 500 Hz, dead zones 0.10 / 0.20 written and read back");
  const diff = []; fk.blocks[23].forEach((v, i) => { if (v !== rt0[i]) diff.push(i); });
  ok(diff.every((i) => Math.floor(i / 8) === A.slot), "AULA: only A's 8 bytes changed in the 1008-byte block");
  ok([...new Set(fk.sent.map((b) => b[1]))].every((c) => [17, 18, 23, 31, 33, 39].includes(c)) && fk.bad.length === 0, "AULA: only read / write settings commands sent");
  await s.driver.undo(s.io, s.info, snapshot(cur));
  ok(fk.blocks[23].every((v, i) => v === rt0[i]) && fk.blocks[17].every((v, i) => v === g0[i]), "AULA: Undo restores both blocks byte for byte");
  for (const [cmd, what] of [[15, "factory reset"], [79, "flash download"], [100, "calibration"], [0x55, "update mode magic"], [34, "key write"]]) {
    const p = new Uint8Array(32); p.set([0xaa, cmd]);
    let refused = false; try { await s.io.request(cmd, 8); } catch (e) { refused = !!e.refused; }
    ok(refused, `AULA guard: ${what} refused`);
  }
  const other = new FakeAula({ pid: 0x80b2 }); other.blocks[16].set([0x32, 0x80], 6);   // says it is 0C45:8032
  await throws(() => openStock(other.asHid(), { gapMs: 0, settleMs: 0 }), /not an AULA MINI 60 HE PRO/, "AULA: a board that reports another model is refused");
  ok(other.sent.length > 0 && other.sent.every((b) => b[1] === 16), "...after only the device-info read");
  ok(driverFor({ vendorId: 0x0c45, productId: 0x8032, collections: [{ usagePage: 0xff68, usage: 0x61 }] }) === null, "AULA: other Sonix boards (MINI 60 HE 0C45:8032) are not matched");
}

// ---------------------------------------------------------------- catalogue
{
  const ry = OTHER_BOARDS.filter((b) => b.stockcfg?.startsWith("rongyuan")), au = OTHER_BOARDS.filter((b) => b.stockcfg === "aula");
  ok(ry.length >= 10 && ry.every((b) => [0x3151, 0x39ab, 0x38ee, 0x374a, 0x379a, 0x046a, 0x0db0, 0x391d].includes(b.vid)), `catalogue: ${ry.length} RongYuan rows say settings can change without flashing`);
  ok(au.length === 1 && au[0].pids.join() === [0x80a2, 0x80b2].join(), "catalogue: the AULA MINI 60 HE PRO row says so too");
  ok(identify(0x3151, 0x5030).status === "casefree" && identify(0x3151, 0x5030).stockcfg === "rongyuan", "catalogue: 3151:5030 keeps its install status (casefree) and gains the settings route");
  ok(identify(0x3151, 0x4035).stockcfg === "rongyuan-check" && identify(0x3151, 0x4035).status === "no", "catalogue: a YiChip RongYuan board stays 'no' for installs, settings by model number");
  ok(REGISTRY_SIZE === 835, `registry: ${REGISTRY_SIZE} RongYuan Hall effect models by model number`);
}

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ok (${n} checks)`);
process.exit(fails ? 1 : 0);
