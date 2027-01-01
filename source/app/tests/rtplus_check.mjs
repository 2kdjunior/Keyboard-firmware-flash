// Rapid Trigger + (Soul HE 4.0 and 4.1) in the program, against the pretend
// keyboard: the per-key flag (bit 3) round trips and leaves the three older
// flags alone; the 18-byte row of command 0xBF decodes, with "the floor gives
// little" (stiff) as the firmware works it out, and 4.1's `sway` and bit 5;
// the pretend 4.0 and 4.1 keyboards answer 0xBF (read in pages of 3, forget,
// the options with only bit 0; 4.1 says in bit 7 of the answer that its
// pressure part works on a stiff floor too, and bit 7 is never sent back);
// share codes, files, whole-keyboard backups, Undo and Auto optimise keep the
// flag; older firmware has none of it; the words of the status line on both
// firmwares, and when the switch is shut. Every keyboard here names its
// firmware, so nothing depends on FAKE_DEFAULT_FW.
// usage: node app/tests/rtplus_check.mjs
import fs from "node:fs";
import { Keyboard, CMD, FLAG, decodeSoulKey, encodeSoulKey, decodeRtpRow, rtpReply, rtpStiff, rtpFloorWorks, RTP_ROW, RTP_ROWS, RTP_OPT, RTP_HAS_STIFF, RTP_SWAY_MIN, RTP_SWAY_FIRST, RTP_STIFF_FAST, RTP_STIFF_MEAN, RTP_NOISE_MAX, RTP_SCORE_ON, KP_APPLY_INTENT, KP_APPLY_ULTRA } from "../protocol.mjs";
import { fakeKeyboard, encodeRtpRow, FAKE_DEFAULT_FW, FAKE_RTP_FW } from "../fake.mjs";
import { BOARD } from "../board.js";
import { collect, collectKeyboard, toJson, fromJson, applyProfile, applyKeyboard, describeChanges, describeKeyboard, toCode, fromCode, pack, unpack, normalise, fitRtPlus } from "../share.mjs";
import { readAll, putAll } from "../undo.mjs";
import { isWrite, sameSettings } from "../autobackup.mjs";
import { rtPlusWords, rtPlusGate, SEATS_LONG } from "../rtplus.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const N = BOARD.numKeys, A = 31, D = 33, W = 17, S = 32;
const refused = async (f) => { try { await f(); return false; } catch (e) { return /refused/.test(e.message); } };
const newKb = (fw, o = {}) => { const t = fakeKeyboard({ fw, ...o }); return [new Keyboard(t, N), t]; };
const new40 = (o) => newKb("4.0", o), new41 = (o) => newKb("4.1", o);
// (what the firmware's header says: read from the source, so a change there shows here)
const header = fs.readFileSync(new URL("../../core/soul_rtp.h", import.meta.url), "utf8");
const define = (name) => +new RegExp(`^#define ${name} (\\d+)`, "m").exec(header)[1];
const flag = async (kb, p, keys, on = true) => { const s = await kb.soulKeys(p); for (const k of keys) s[k].rtPlus = on; await kb.setSoulKeys(p, 0, s); };

// ---- the flag
{
  let fine = true;
  for (let f = 0; f < 16; f++) {
    const b = [f, 3, 4, 6, 8, 9], k = decodeSoulKey(b);
    fine &&= same(encodeSoulKey(k), b) && k.rtPlus === !!(f & 8) && k.intent === !!(f & 1) && k.keyPrint === !!(f & 2) && k.ultra === !!(f & 4);
    // switching it leaves the other three as they were
    fine &&= encodeSoulKey({ ...k, rtPlus: !k.rtPlus })[0] === (f ^ 8);
  }
  ok(fine && FLAG.RTP === 8, "flag: bit 3 there and back for all 16 flag bytes, and switching it leaves bits 0 to 2 alone");
  ok(encodeSoulKey({ intent: true, keyPrint: true, ultra: false, topDz: 0, bottomDz: 0, itSpeed: 6, itPoint: 8, itLift: 8 })[0] === 3, "flag: settings from before it (no field) write bit 3 as 0");
  ok(Object.keys(decodeSoulKey([0, 0, 0, 0, 0, 0])).at(-1) === "rtPlus", "flag: the new field comes last (files and the page compare settings as text)");
}

// ---- one row
{
  const f = { key: A, seat: 0x7531, spread: 5, squash: 22, noise: 14, lead: 31, score: 17, step: 3, seats: 40, flags: 1, clean: 9, odd: 2, wrongs: 6, trim: -2, state: 2, bits: 1 | 16 };
  const b = encodeRtpRow(f), r = decodeRtpRow(b, 4);
  ok(b.length === RTP_ROW && b[0] === 0x31 && b[1] === 0x75 && b[14] === A + 1 && b[15] === 0 && b[13] === 0xfe, "row: 18 bytes, seat little endian, key + 1 at 14, trim signed at 13");
  ok(r.slot === 4 && r.key === A && r.seat === 0x7531 && r.seatCounts === 0x7531 / 16 && r.spread === 5 && r.squash === 22 && r.noise === 14 && r.lead === 31 && r.leadMs === 7.75
    && r.score === 17 && r.step === 3 && r.seats === 40 && r.on && r.clean === 9 && r.odd === 2 && r.wrongs === 6 && r.trim === -2 && r.state === 2 && r.pressed && r.letGo,
  "row: every field decodes (lead 31 quarter ms = 7.75 ms, trim -2)");
  ok(decodeRtpRow(encodeRtpRow({ seat: 999, seats: 30 })) === null && decodeRtpRow(new Uint8Array(RTP_ROW)) === null && decodeRtpRow(new Uint8Array(10)) === null, "row: key + 1 = 0 is a free slot (the rest is ignored), a short row is none");
  // 4.1: byte 15 is `sway`, bit 5 of the bits says the pressure call was made the stiff floor's way
  ok(r.sway === 0 && r.stiffCall === false, "row from 4.0: sway is 0 and no stiff call");
  const b41 = encodeRtpRow({ ...f, sway: 23, bits: 1 | 8 | 32 }), r41 = decodeRtpRow(b41, 4);
  ok(b41[15] === 23 && b41[17] === 41 && r41.sway === 23 && r41.stiffCall && r41.pressed && !r41.letGo && r41.noise === 14 && r41.key === A && r41.state === 2, "row from 4.1: sway at byte 15 (1/64 of a count), bit 5 = the stiff floor's way; the other fields where they were");
  ok(same({ ...r41, sway: 0, bits: 17, stiffCall: false, letGo: true }, r), "and a 4.1 row differs from the 4.0 one in those fields only");
  ok(RTP_SWAY_MIN === 15 && RTP_SWAY_FIRST === 64 && RTP_STIFF_FAST === 11 && RTP_STIFF_MEAN === 5 && RTP_HAS_STIFF === 0x80, "4.1's numbers: sway at least 15 and 64 at first, 11 and 5 of 32, bit 7");
  ok(define("RTP_SWAY_MIN") === RTP_SWAY_MIN && define("RTP_SWAY_FIRST") === RTP_SWAY_FIRST && define("RTP_STIFF_FAST") === RTP_STIFF_FAST && define("RTP_STIFF_MEAN") === RTP_STIFF_MEAN && define("RTP_NOISE_MAX") === RTP_NOISE_MAX && define("RTP_SCORE_ON") === RTP_SCORE_ON
    && /SOUL_RTP_HAS_STIFF = 1u << 7/.test(fs.readFileSync(new URL("../../fw/include/soul_plus.h", import.meta.url), "utf8")), "and they are the firmware's (core/soul_rtp.h, fw/include/soul_plus.h)");
  // "too stiff": seats >= 16 and squash*16 < 6*q + spread*16, q = noise within 8..32
  const stiff = (seats, squash, noise, spread) => rtpStiff({ seats, squash, noise, spread });
  ok(stiff(16, 5, 16, 0) && !stiff(16, 6, 16, 0) && !stiff(15, 0, 16, 0), "stiff: noise 16 needs squash 6, and only from 16 seats on");
  ok(stiff(20, 2, 2, 0) && !stiff(20, 3, 2, 0), "stiff: a quiet key (noise 2 counted as 8) needs squash 3");
  ok(stiff(20, 11, 200, 0) && !stiff(20, 12, 200, 0), "stiff: a noisy key (noise 200 counted as 32) needs squash 12");
  ok(stiff(20, 9, 16, 4) && !stiff(20, 10, 16, 4), "stiff: the spread of the seats (4 half counts) is added: needs 10");
  ok(rtpFloorWorks({ seats: 4, spread: 12 }) && !rtpFloorWorks({ seats: 3, spread: 0 }) && !rtpFloorWorks({ seats: 9, spread: 13 }), "off the floor: at work from 4 seats that lie within 12 half counts");
  // a whole answer
  const ans = new Uint8Array(64); ans.set([CMD.RTP, 8, 1, RTP_ROW]); ans.set(encodeRtpRow({ key: 7, seats: 1 }), 4); ans.set(encodeRtpRow({ key: 9, seats: 2 }), 4 + 2 * RTP_ROW);
  const a = rtpReply(ans, 3);
  ok(a.slots === 8 && a.floorOnly && a.options === 1 && a.perPage === RTP_ROWS && same(a.rows.map((x) => [x.slot, x.key]), [[3, 7], [5, 9]]), "answer: slots, options, 3 rows from the slot asked for, the free one left out");
  ok(a.hasStiff === false, "answer from 4.0 (bit 7 clear): hasStiff is false");
  // 4.1: bit 7 of the options byte is the keyboard's to say. It is not an option
  const with7 = (o) => { const x = ans.slice(); x[2] = o; return rtpReply(x, 3); };
  ok(with7(0x80).hasStiff && with7(0x80).options === 0 && !with7(0x80).floorOnly && with7(0x81).hasStiff && with7(0x81).options === 1 && with7(0x81).floorOnly, "answer from 4.1: bit 7 is hasStiff, and `options` is what may be set again (0x81 reads as 1)");
  ok(same(with7(0x81).rows, a.rows) && with7(0x81).slots === 8, "and the rows and slots read the same");
  const longer = new Uint8Array(64); longer.set([CMD.RTP, 2, 0, 24]); longer.set(encodeRtpRow({ key: 1, seats: 5 }), 4); longer.set(encodeRtpRow({ key: 2, seats: 6 }), 4 + 24);
  ok(same(rtpReply(longer).rows.map((x) => [x.key, x.seats]), [[1, 5], [2, 6]]), "answer: a later firmware's longer rows (24 bytes) still read by their first 18");
  let threw = false; try { rtpReply(Uint8Array.from({ length: 64 }, (_, i) => (i === 3 ? 8 : 0))); } catch { threw = true; }
  ok(threw, "answer: rows shorter than 18 bytes are not guessed at");
}

// ---- the pretend 4.0 and 4.1 keyboards: all of this on both
for (const fw of ["4.0", "4.1"]) {
  const v41 = fw === "4.1", new40 = (o) => newKb(fw, o);   // (in this part: a keyboard of this firmware)
  const [kb, t] = new40();
  const info = await kb.soulInfo();
  ok(info.rtPlus && info.rtPlusSlots === 8 && info.v217 && info.soul === (v41 ? "2.19" : "2.18"), `${fw}: INFO says Rapid Trigger +, 8 keys at once, Soul ${info.soul}`);
  ok(same((await kb.rtPlusAll()).rows, []) && (await kb.rtPlus()).slots === 8, `${fw}: no key has it out of the box`);
  // what 4.1 adds: bit 7 in every answer (read, forget, set), never in what is set
  const bit7 = async (...q) => !!((await kb.cmd(CMD.RTP, ...q))[2] & 0x80);
  ok((await bit7(0, 0)) === v41 && (await bit7(0, 6)) === v41 && (await bit7(0, 200)) === v41 && (await bit7(1, 255)) === v41 && (await bit7(2, 0)) === v41 && t.rtp.stiff === v41,
    `${fw}: bit 7 of the options byte is ${v41 ? "set" : "clear"} in the answer to a read, a forget and a set`);
  ok((await kb.rtPlus()).hasStiff === v41 && (await kb.rtPlusAll()).hasStiff === v41 && (await kb.rtPlusKey(A)).hasStiff === v41 && (await kb.rtPlusForget()).hasStiff === v41 && (await kb.setRtPlusOptions(0)).hasStiff === v41,
    `${fw}: hasStiff is ${v41} from every call (one page, all slots, one key, forget, set)`);
  ok((await kb.rtPlus()).options === 0 && t.rtp.options === 0, `${fw}: the options read as 0 (bit 7 is not one of them)`);
  // the flag is kept, next to the other three
  const before = await kb.soulKeys(0);
  await kb.setSoulKeys(0, A, [{ ...before[A], rtPlus: true }]);
  const after = await kb.soulKeys(0);
  ok(after[A].rtPlus && same({ ...after[A], rtPlus: false }, before[A]) && t.st.soul[0][A][0] === (FLAG.INTENT | FLAG.PRINT | FLAG.RTP) && same(after.filter((x) => x.rtPlus).length, 1), `${fw}: bit 3 is kept, the key's other flags and numbers stay, no other key gets it`);
  // the first `slots` flagged keys, lowest first; pages of 3
  const ten = [W, A, S, D, 2, 5, 40, 50, 60, 66];
  await flag(kb, 0, ten);
  const all = await kb.rtPlusAll();
  ok(all.rows.length === 8 && same(all.rows.map((r) => r.key).sort((x, y) => x - y), [...ten].sort((x, y) => x - y).filter((k) => k !== A).slice(0, 7).concat(A).sort((x, y) => x - y)), `8 slots for 10 flagged keys: A keeps the one it had, then the lowest (${all.rows.map((r) => r.key)})`);
  ok(all.rows.every((r) => r.seat === 0 && r.seats === 0 && r.step === 2 && r.noise === 16 && !r.on && r.sway === (v41 ? 64 : 0) && !r.stiffCall), `a new slot starts as the firmware's rtp_forget leaves it (step 2, noise 16, sway ${v41 ? 64 : 0})`);
  const pages = [await kb.rtPlus(0), await kb.rtPlus(3), await kb.rtPlus(6), await kb.rtPlus(8), await kb.rtPlus(200)];
  ok(same(pages.map((p) => p.rows.length), [3, 3, 2, 0, 0]) && same(pages.flatMap((p) => p.rows.map((r) => r.slot)), [0, 1, 2, 3, 4, 5, 6, 7]), "read: 3 rows a page, the last page has 2, past the end none");
  const sent = [];
  const kb2 = new Keyboard(async (o) => { if (o[0] === CMD.RTP) sent.push([o[1], o[2]]); return t(o); }, N);
  await kb2.rtPlusAll();
  ok(same(sent, [[0, 0], [0, 3], [0, 6]]), "every slot: three reads, from slots 0, 3 and 6");
  sent.length = 0;
  const one = await kb2.rtPlusKey(A, all.rows.find((r) => r.key === A).slot);
  ok(one.row.key === A && sent.length === 1 && (await kb2.rtPlusKey(1)).row === null, "one key: one read when it is still where it was; a key without a slot is null");
  // what a key has learned, forget
  ok(t.rtp.set(A, { seat: 16000, seats: 20, squash: 30, score: 14, flags: 1, lead: 40, wrongs: 2 }) && !t.rtp.set(1, { seats: 1 }), "tests can put learned state into a key's slot (and not into a key without one)");
  t.rtp.set(D, { seat: 15000, seats: 5 });
  let rowA = (await kb.rtPlusKey(A)).row;
  ok(rowA.on && rowA.seats === 20 && rowA.leadMs === 10 && rowA.wrongs === 2, "and the program reads it back");
  const f1 = await kb.rtPlusForget(A);
  rowA = (await kb.rtPlusKey(A)).row;
  ok(rowA.seats === 0 && rowA.seat === 0 && !rowA.on && rowA.step === 2 && rowA.sway === (v41 ? 64 : 0) && (await kb.rtPlusKey(D)).row.seats === 5 && f1.rows[0].slot === 0, "forget one key: that key starts again, the others keep theirs; the answer starts at slot 0");
  // a row holds what this firmware can say: sway and bit 5 on 4.1 only
  t.rtp.set(D, { seat: 15000, seats: 5, sway: 21, bits: 1 | 8 | 32 });
  const rowD = (await kb.rtPlusKey(D)).row;
  ok(v41 ? rowD.sway === 21 && rowD.stiffCall && rowD.bits === 41 : rowD.sway === 0 && !rowD.stiffCall && rowD.bits === 9, `${fw}: a row's sway is ${rowD.sway} and its bits ${rowD.bits} (${v41 ? "kept" : "4.0 has neither: byte 15 is 0 and bit 5 never set"})`);
  t.rtp.set(D, { seat: 15000, seats: 5 });
  ok((await kb.rtPlusKey(D)).row.sway === (v41 ? 64 : 0), `${fw}: a row a test gives no sway has ${v41 ? "the 64 it starts with" : 0}`);
  await kb.rtPlusForget();
  ok((await kb.rtPlusAll()).rows.every((r) => r.seats === 0) && (await kb.rtPlusAll()).rows.length === 8, "forget all: every key starts again, and keeps its slot");
  // the options
  const o1 = await kb.setRtPlusOptions(RTP_OPT.FLOOR_ONLY);
  ok(o1.floorOnly && o1.options === 1 && o1.hasStiff === v41 && (await kb.rtPlus()).options === 1 && t.rtp.options === 1 && (await kb.cmd(CMD.RTP, 0, 0))[2] === (v41 ? 0x81 : 1), `options: off the floor only is saved (the byte in the answer: ${v41 ? "0x81" : 1}, the option: 1)`);
  ok(await refused(() => kb.setRtPlusOptions(2)) && await refused(() => kb.setRtPlusOptions(3)) && await refused(() => kb.cmd(CMD.RTP, 3, 0)) && (await kb.rtPlus()).options === 1, "options: any bit but bit 0 is refused, as is an op the keyboard does not know; nothing changes");
  // bit 7 is refused in a set, as the firmware does, and the program never sends it
  ok(await refused(() => kb.cmd(CMD.RTP, 2, 0x80)) && await refused(() => kb.cmd(CMD.RTP, 2, 0x81)) && (await kb.rtPlus()).options === 1 && t.rtp.options === 1, "options: a set with bit 7 is refused (0x80, 0x81); nothing changes");
  const sets = [];
  const spy = new Keyboard(async (o) => { if (o[0] === CMD.RTP && o[1] === 2) sets.push(o[2]); return t(o); }, N);
  const back7 = await spy.setRtPlusOptions((await spy.cmd(CMD.RTP, 0, 0))[2]);   // (the byte as the keyboard says it, bit 7 and all)
  await spy.setRtPlusOptions(0x80); await spy.setRtPlusOptions(0x81); await spy.setRtPlusOptions((await spy.rtPlus()).options);
  ok(same(sets, [1, 0, 1, 1]) && back7.options === 1 && t.rtp.options === 1, `options: setRtPlusOptions takes bit 7 off whatever it is given (sent: ${sets})`);
  ok(!(await kb.setRtPlusOptions(0)).floorOnly, "options: and off again");
  // a key that loses the flag gives its slot back; the other profile has its own keys
  await flag(kb, 0, [2], false);
  ok(!(await kb.rtPlusAll()).rows.some((r) => r.key === 2) && (await kb.rtPlusAll()).rows.length === 8, "a key that loses the flag gives its slot to the next flagged key");
  await flag(kb, 1, [W]);
  await kb.setProfile(1);
  ok(same((await kb.rtPlusAll()).rows.map((r) => r.key), [W]), "the slots follow the profile that is on");
  // a keyboard with a small chip
  const [small, ts] = new40({ rtSlots: 2 });
  ok((await small.soulInfo()).rtPlusSlots === 2, "rtSlots 2: INFO says 2 keys at once");
  await flag(small, 0, [D, A, W]);
  ok(same((await small.rtPlusAll()).rows.map((r) => r.key), [W, A]) && same(ts.rtp.keys(), [W, A]) && same((await small.soulKeys(0)).filter((x) => x.rtPlus).length, 3), "rtSlots 2: the two lowest flagged keys have it; the third keeps its flag and waits");
  // the firmware's way: a key that has a slot keeps it, also when a lower key is flagged later
  const [late] = new40({ rtSlots: 2 });
  await flag(late, 0, [A, D]); await late.rtPlus();
  await flag(late, 0, [W]);
  ok(same((await late.rtPlusAll()).rows.map((r) => r.key), [A, D]), "(as the firmware: a key flagged later does not push out one that has a slot, even with a lower number)");
}
{
  // a 4.1 file built without the stiff floor's way (SOUL_RTP_STIFF 0): Soul 2.19, and all else as 4.0
  const [kb, t] = new41({ rtStiff: false });
  await flag(kb, 0, [A]);
  t.rtp.set(A, { seat: 16000, seats: 20, sway: 30, bits: 1 | 8 | 32 });
  const a = await kb.rtPlusKey(A);
  ok((await kb.soulInfo()).soul === "2.19" && !a.hasStiff && !((await kb.cmd(CMD.RTP, 0, 0))[2] & 0x80) && !t.rtp.stiff && a.row.sway === 64 && !a.row.stiffCall, "4.1 built without it: Soul 2.19, bit 7 clear, sway stays the 64 a forget leaves, no bit 5");
  ok(await refused(() => kb.cmd(CMD.RTP, 2, 0x80)) && (await kb.setRtPlusOptions(1)).options === 1, "and its options are bit 0 alone, as everywhere");
  // which firmware the pretend keyboard has when none is asked for is one constant; the names stay what they are when it changes
  ok(FAKE_DEFAULT_FW in FAKE_RTP_FW && same(FAKE_RTP_FW, { "4.0": { rev: 11, stiff: false }, "4.1": { rev: 12, stiff: true } }), `the pretend firmwares with Rapid Trigger +: 4.0 (INFO byte 24 = 11) and 4.1 (12); the default is ${FAKE_DEFAULT_FW}`);
  const dflt = fakeKeyboard(), named = fakeKeyboard({ fw: FAKE_DEFAULT_FW });
  const info = async (x) => [...(await x(Uint8Array.from({ length: 64 }, (_, i) => (i ? 0 : CMD.SOUL_INFO))))].join();
  ok((await info(dflt)) === (await info(named)) && dflt.rtp.stiff === named.rtp.stiff, "a pretend keyboard asked for by no name is the default's, byte for byte in INFO");
  ok((await new Keyboard(fakeKeyboard({ fw: "3.3" }), N).soulInfo()).soul === (await new Keyboard(dflt, N).soulInfo()).soul, "and the newest without Rapid Trigger + (3.3) says the default's Soul version, so the page offers it no update");
}

// ---- older firmware
for (const fw of ["", "3.3", "2.07", "2.11", "2.28", "small"]) {
  if (fw === "" && FAKE_DEFAULT_FW in FAKE_RTP_FW) continue;   // (the default has Rapid Trigger +: then it is the part above)
  const t = fakeKeyboard({ fw }), kb = new Keyboard(t, N), info = await kb.soulInfo();
  await flag(kb, 0, [A]);
  ok(!info.rtPlus && info.rtPlusSlots === 0 && !(await kb.soulKeys(0))[A].rtPlus && t.st.soul[0][A][0] === (FLAG.INTENT | FLAG.PRINT) && await refused(() => kb.rtPlus()) && t.rtp === undefined,
    `${fw || "the default pretend keyboard"}: INFO says no, bit 3 is dropped (the other flags stay), 0xBF is refused`);
}
{
  // text left in the answer by the chip ID is not a yes
  const t = fakeKeyboard(), kb = new Keyboard(async (o) => { const r = await t(o); if (o[0] === CMD.SOUL_INFO) { r[30] = 0x31; r[31] = 0x38; } return r; }, N);
  const i = await kb.soulInfo();
  ok(!i.rtPlus && i.rtPlusSlots === 0, "INFO byte 30 must be exactly 1: text left there ('1', '8') is not Rapid Trigger +");
}

// ---- sharing and the other ways settings are written whole
{
  const caps = { N, layers: BOARD.numLayers, gameKeys: true, v207: true, v208: true, echoGuard: true, proof: true, rtPlus: true, numProfiles: BOARD.numProfiles };
  const words = { keyName: (k) => "#" + k, label: () => "", mm: (u) => `${u}u` };
  const [kb] = new40();
  await flag(kb, 0, [A, D]);
  await kb.setRtPlusOptions(1);
  const o = await collect(kb, 0, caps);
  ok(o.soul[A].rtPlus && o.soul[D].rtPlus && o.soul.filter((s) => s.rtPlus).length === 2, "collect: the flag is read");
  // a file
  const file = fromJson(toJson(o, { board: "Soul 68 HE" }));
  ok(file.soul[A].rtPlus && file.soul[D].rtPlus && !file.soul[W].rtPlus && same(file.soul, o.soul), "file: there and back, key for key the same");
  const oldFile = JSON.parse(toJson(o)); for (const s of oldFile.soul) delete s.rtPlus;
  ok(normalise(oldFile).soul.every((s) => s.rtPlus === false) && same(Object.keys(normalise(oldFile).soul[0]), Object.keys(o.soul[0])), "file from before 4.0 (no such field): off on every key, and the same fields in the same order");
  // a share code
  const code = await fromCode(await toCode(o));
  ok(code.soul[A].rtPlus && code.soul[D].rtPlus && code.soul.filter((s) => s.rtPlus).length === 2 && unpack(pack(o)).soul[A].rtPlus, "share code: there and back");
  // onto another 4.0 keyboard, an older one, and one that holds 2
  const [other, to] = new40();
  const cur = await collect(other, 0, caps);
  const lines = describeChanges(cur, file, words);
  ok(lines.some((l) => l === `Rapid Trigger + on for #${A}, #${D}`) && !lines.some((l) => /Intent Trigger numbers/.test(l)), `preview: says which keys get it (${lines.join(" | ")})`);
  await applyProfile(other, 0, file, cur, caps);
  ok(to.st.soul[0][A][0] === 11 && to.st.soul[0][D][0] === 11 && to.st.soul[0][W][0] === 3, "load: the flag is written, with the other flags");
  ok(describeChanges(await collect(other, 0, caps), cur, words).some((l) => l === `Rapid Trigger + off for #${A}, #${D}`), "preview the other way: says which keys lose it");
  const [fit2, off2] = fitRtPlus(file, 1), [fit0, off0] = fitRtPlus(file, 0), [fit8, off8] = fitRtPlus(file, 8);
  ok(same(off2, [D]) && fit2.soul[A].rtPlus && !fit2.soul[D].rtPlus && same(off0, [A, D]) && !fit0.soul.some((s) => s.rtPlus) && fit8 === file && !off8.length && file.soul[D].rtPlus,
    "fit: a keyboard that holds fewer keeps the lowest keys, one without it keeps none, and the file itself is not changed");
  const old = new Keyboard(fakeKeyboard({ fw: "2.28" }), N);
  await applyProfile(old, 0, file, await collect(old, 0, { ...caps, rtPlus: false }), caps);
  ok(!(await old.soulKeys(0)).some((s) => s.rtPlus) && (await old.soulKeys(0))[A].intent, "load onto older firmware: goes on without the flag, nothing else lost");
  // the whole keyboard, with the option
  const whole = await collectKeyboard(kb, caps), back = fromJson(toJson(whole));
  ok(whole.rtPlusOptions === 1 && back.rtPlusOptions === 1 && back.profiles[0].soul[A].rtPlus, "whole-keyboard backup: the flag and the option are in it");
  const [fresh, tf] = new40();
  const curAll = await collectKeyboard(fresh, caps);
  ok(describeKeyboard(curAll, back, words).some((g) => g.lines.includes("Rapid Trigger +: off the floor only on")), "restore preview: names the option");
  await applyKeyboard(fresh, back, curAll, caps);
  ok(tf.rtp.options === 1 && tf.st.soul[0][A][0] & FLAG.RTP && tf.st.soul[0][D][0] & FLAG.RTP, "restore: the flag and the option are back");
  const noOpt = await collectKeyboard(new Keyboard(fakeKeyboard(), N), { ...caps, rtPlus: false });
  ok(noOpt.rtPlusOptions === null && !/rtPlusOptions/.test(toJson(noOpt)) && fromJson(toJson(noOpt)).rtPlusOptions === null, "a keyboard without it: no option in the backup, and 0xBF is not asked for");
  ok(isWrite(CMD.RTP, [2, 1]) && !isWrite(CMD.RTP, [0, 0]) && !isWrite(CMD.RTP, [1, 255]), "kept copies: setting the option counts as a change, reading and forgetting do not");
  // 4.1: bit 7 of the answer is not a setting. It is in no backup, and no restore sends it
  {
    const [k41] = new41();
    await flag(k41, 0, [A, D]); await k41.setRtPlusOptions(1);
    const w41 = await collectKeyboard(k41, caps);
    ok(w41.rtPlusOptions === 1 && JSON.parse(toJson(w41)).rtPlusOptions === 1, "4.1 backup: the option in it is 1, as from 4.0 (the keyboard's byte is 0x81)");
    const [k40] = new40(), [k41b] = new41();
    const [same40, same41] = [await collectKeyboard(k40, caps), await collectKeyboard(k41b, caps)];
    ok(same40.rtPlusOptions === 0 && same41.rtPlusOptions === 0 && sameSettings(fromJson(toJson(same40)), fromJson(toJson(same41))), "kept copies: the same settings on 4.0 and on 4.1 count as the same (an update to 4.1 is not a change of settings)");
    const sets = [];
    const mk = (fw) => { const t = fakeKeyboard({ fw }); return [new Keyboard(async (o) => { if (o[0] === CMD.RTP && o[1] === 2) sets.push(o[2]); return t(o); }, N), t]; };
    for (const [from, to] of [["4.1", "4.1"], ["4.1", "4.0"], ["4.0", "4.1"]]) {
      const [src] = mk(from), [dst, td] = mk(to);
      await flag(src, 0, [A]); await src.setRtPlusOptions(1);
      const file = fromJson(toJson(await collectKeyboard(src, caps))), cur = await collectKeyboard(dst, caps);
      const says = describeKeyboard(cur, file, words).flatMap((g) => g.lines).filter((l) => /off the floor only/.test(l));
      await applyKeyboard(dst, file, cur, caps);
      const after = describeKeyboard(await collectKeyboard(dst, caps), file, words).flatMap((g) => g.lines).filter((l) => /Rapid Trigger \+/.test(l));
      ok(td.rtp.options === 1 && td.st.soul[0][A][0] & FLAG.RTP && same(says, ["Rapid Trigger +: off the floor only on"]) && !after.length, `a backup from ${from} onto ${to}: the option and the switch go on, and a second look finds nothing left to change`);
    }
    ok(sets.length === 6 && sets.every((v) => v === 1), `every set sent in those backups and restores has bit 0 alone (${sets})`);
    // (no version of the program writes the keyboard's byte into a file; if one held it, bit 7 is dropped on the way in)
    const odd = JSON.parse(toJson(w41)); odd.rtPlusOptions = 0x81;
    ok(fromJson(JSON.stringify(odd)).rtPlusOptions === 1, "a file with 0x81 in it reads as 1");
  }
  // Undo's own copy of a profile
  const [u, tu] = new40();
  await flag(u, 0, [A]);
  const snap = await readAll(u, 0, { gameKeys: true, v208: true });
  await u.cmd(CMD.SOUL_RESET);
  ok(!(tu.st.soul[0][A][0] & FLAG.RTP), "(a reset of the Soul settings clears it)");
  await putAll(u, snap);
  ok(tu.st.soul[0][A][0] === 11, "Undo: puts the flag back");
  // Auto optimise on the keyboard (0xC6) and a copied profile
  await u.keyPrint(true); tu.st.recStart -= 60000; await u.keyPrint(false);
  const n = await u.kpApply(0, [A, D], KP_APPLY_INTENT | KP_APPLY_ULTRA);
  ok(n === 2 && tu.st.soul[0][A][0] & FLAG.RTP && !(tu.st.soul[0][D][0] & FLAG.RTP), "Auto optimise: the key keeps it, and no other key gets it");
  await u.duplicateProfile(2, 0);
  ok(tu.st.soul[2][A][0] & FLAG.RTP, "a copied profile has it too");
  // nothing in the program rebuilds a key's settings field by field without it
  const dir = new URL("..", import.meta.url), bad = [];
  for (const f of fs.readdirSync(dir).filter((x) => /\.(mjs|html)$/.test(x))) {
    const L = fs.readFileSync(new URL(f, dir), "utf8").split("\n");
    L.forEach((l, i) => { if (/\bintent\s*:/.test(l) && /\bkeyPrint\s*:/.test(l) && !/rtPlus/.test(L.slice(i, i + 3).join("\n"))) bad.push(`${f}:${i + 1}`); });
  }
  ok(!bad.length, `every place that writes a key's flags one by one has rtPlus too${bad.length ? ": " + bad.join(", ") : ""}`);
}

// ---- the status line
{
  const row = (f) => decodeRtpRow(encodeRtpRow({ key: A, ...f }));
  const says = (f, text, o) => { const t = rtPlusWords(f && row(f), o); ok(t === text, `words: ${t}`); };
  says(null, "Getting ready…");
  says({}, "Learning this key: let go of it a few times.");
  says({ seat: 16000, seats: 1 }, "Learning: 1 of 4.");
  says({ seat: 16000, seats: 3 }, "Learning: 3 of 4.");
  says({ seat: 16000, seats: 4, spread: 3, score: 0 }, "Off the floor part: working. Pressure part: proving itself, 0 of 12.");
  says({ seat: 16000, seats: 9, spread: 3, score: 7, squash: 20 }, "Off the floor part: working. Pressure part: proving itself, 7 of 12.");
  says({ seat: 16000, seats: 30, spread: 3, score: 19, squash: 20, noise: 16, flags: 1, lead: 31 }, "Off the floor part: working. Pressure part: on, about 7.8 ms sooner.");
  says({ seat: 16000, seats: 30, spread: 3, score: 19, squash: 20, noise: 16, flags: 1, lead: 30, wrongs: 3 }, "Off the floor part: working. Pressure part: on, about 7.5 ms sooner. Taken back 3 times.");
  says({ seat: 16000, seats: 30, spread: 3, score: 12, squash: 20, noise: 16, flags: 1, lead: 12, wrongs: 1 }, "Off the floor part: working. Pressure part: on, about 3.0 ms sooner. Taken back once.");
  says({ seat: 16000, seats: 30, spread: 3, squash: 2, noise: 16 }, "This key's floor gives too little for the pressure part. The off-the-floor part still works.");
  says({ seat: 16000, seats: 30, spread: 3, squash: 2, noise: 16, wrongs: 2 }, "This key's floor gives too little for the pressure part. The off-the-floor part still works. Taken back 2 times.");
  says({ seat: 16000, seats: 15, spread: 3, squash: 2, noise: 16, score: 1 }, "Off the floor part: working. Pressure part: proving itself, 1 of 12.");
  says({ seat: 16000, seats: 30, spread: 3, score: 19, squash: 20, noise: 16, flags: 1, lead: 30 }, "Off the floor part: working. Pressure part: switched off (Off the floor only).", { floorOnly: true });
  ok(/^Off the floor part: still learning/.test(rtPlusWords(row({ seat: 16000, seats: 8, spread: 20 }))), "words: seats that lie too far apart: the off-the-floor part is still learning");
  // however long such a key has learned, firmware without the stiff floor's way says the 4.0 line
  says({ seat: 16000, seats: 200, spread: 3, squash: 2, noise: 16 }, "This key's floor gives too little for the pressure part. The off-the-floor part still works.");
  says({ seat: 16000, seats: 30, spread: 3, squash: 2, noise: 16 }, "This key's floor gives too little for the pressure part. The off-the-floor part still works.", { hasStiff: false });

  // ---- 4.1, a keyboard whose pressure part works on a stiff floor too (hasStiff)
  const S = { hasStiff: true };
  const LITTLE = "This key's floor gives little, so the pressure part can only see the last moment before the key rises and gains less than on a floor that gives.";
  const stiffKey = { seat: 16000, spread: 3, squash: 2, noise: 16, sway: 14 };   // (stiff from 16 let-gos on: squash 2 against the 6 it would need)
  // a key whose floor gives enough reads the same on both firmwares, state for state
  says(null, "Getting ready…", S);
  says({}, "Learning this key: let go of it a few times.", S);
  says({ seat: 16000, seats: 3 }, "Learning: 3 of 4.", S);
  says({ seat: 16000, seats: 9, spread: 3, score: 7, squash: 20 }, "Off the floor part: working. Pressure part: proving itself, 7 of 12.", S);
  says({ seat: 16000, seats: 30, spread: 3, score: 19, squash: 20, noise: 16, flags: 1, lead: 30, wrongs: 3 }, "Off the floor part: working. Pressure part: on, about 7.5 ms sooner. Taken back 3 times.", S);
  says({ seat: 16000, seats: 200, spread: 3, score: 3, squash: 20, noise: 16 }, "Off the floor part: working. Pressure part: proving itself, 3 of 12.", S);
  // a stiff floor: the same statuses, and one sentence about the floor
  says({ ...stiffKey, seats: 15, score: 1 }, "Off the floor part: working. Pressure part: proving itself, 1 of 12.", S);
  says({ ...stiffKey, seats: 16, score: 1 }, `Off the floor part: working. Pressure part: proving itself, 1 of 12. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 30, score: 5, lead: 14 }, `Off the floor part: working. Pressure part: proving itself, 5 of 12. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 30, score: 14, flags: 1, lead: 14 }, `Off the floor part: working. Pressure part: on, about 3.5 ms sooner. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 30, score: 14, flags: 1, lead: 14, wrongs: 2 }, `Off the floor part: working. Pressure part: on, about 3.5 ms sooner. Taken back 2 times. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 255, score: 24, flags: 1, lead: 18, wrongs: 1 }, `Off the floor part: working. Pressure part: on, about 4.5 ms sooner. Taken back once. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 30, score: 2, lead: 14, wrongs: 4 }, `Off the floor part: working. Pressure part: proving itself, 2 of 12. Taken back 4 times. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 30, spread: 20, squash: 9, score: 2 }, `Off the floor part: still learning, the key does not come to rest at the same place each time. Pressure part: proving itself, 2 of 12. ${LITTLE}`, S);
  // many let-gos and still not on: it says so, and how far it got
  ok(SEATS_LONG === 64, "a stiff key that is still not on after 64 let-gos is told so");
  says({ ...stiffKey, seats: 63 }, `Off the floor part: working. Pressure part: proving itself, 0 of 12. ${LITTLE}`, S);
  says({ ...stiffKey, seats: 64 }, "This key's floor gives little, and the pressure part has found nothing to gain on it so far. The off-the-floor part still works.", S);
  says({ ...stiffKey, seats: 255 }, "This key's floor gives little, and the pressure part has found nothing to gain on it so far. The off-the-floor part still works.", S);
  says({ ...stiffKey, seats: 64, score: 5, lead: 9 }, "This key's floor gives little, and the pressure part has found too little to gain on it so far (5 of 12). The off-the-floor part still works.", S);
  says({ ...stiffKey, seats: 120, score: 0, lead: 9, wrongs: 3 }, "This key's floor gives little, and the pressure part has found too little to gain on it so far (0 of 12). The off-the-floor part still works. Taken back 3 times.", S);
  says({ ...stiffKey, seats: 120, score: 11, lead: 9, wrongs: 1 }, "This key's floor gives little, and the pressure part has found too little to gain on it so far (11 of 12). The off-the-floor part still works. Taken back once.", S);
  says({ ...stiffKey, seats: 90, spread: 20, squash: 9 }, "This key's floor gives little, and the pressure part has found nothing to gain on it so far. Off the floor part: still learning, the key does not come to rest at the same place each time.", S);
  says({ ...stiffKey, seats: 64, score: 12, flags: 1, lead: 9 }, `Off the floor part: working. Pressure part: on, about 2.3 ms sooner. ${LITTLE}`, S);
  // "Off the floor only": the pressure part is switched off, on a stiff floor as on any other
  says({ ...stiffKey, seats: 30, score: 14, flags: 1, lead: 14 }, "Off the floor part: working. Pressure part: switched off (Off the floor only).", { hasStiff: true, floorOnly: true });
  says({ ...stiffKey, seats: 200 }, "Off the floor part: working. Pressure part: switched off (Off the floor only).", { hasStiff: true, floorOnly: true });
  says({ ...stiffKey, seats: 200 }, "This key's floor gives too little for the pressure part. The off-the-floor part still works.", { floorOnly: true });

  // Every row there can be, both ways. Without hasStiff: letter for letter what 4.0 said (its function, kept here).
  // With it: the same wherever the floor gives enough, and no sentence a program could not know from the row.
  const times = (n) => (n === 1 ? "once" : n >= 255 ? "255 times or more" : `${n} times`);
  const words40 = (row, { floorOnly = false } = {}) => {
    if (!row) return "Getting ready…";
    if (!row.seat || !row.seats) return "Learning this key: let go of it a few times.";
    if (row.seats < 4) return `Learning: ${row.seats} of 4.`;
    const back = row.wrongs ? ` Taken back ${times(row.wrongs)}.` : "";
    const floor = row.floorWorks ? "Off the floor part: working." : "Off the floor part: still learning, the key does not come to rest at the same place each time.";
    if (row.stiff) return `This key's floor gives too little for the pressure part. ${row.floorWorks ? "The off-the-floor part still works." : floor}${back}`;
    const pressure = floorOnly ? "Pressure part: switched off (Off the floor only)."
      : row.on ? `Pressure part: on, about ${row.leadMs.toFixed(1)} ms sooner.`
      : `Pressure part: proving itself, ${Math.min(row.score, 12)} of 12.`;
    return `${floor} ${pressure}${back}`;
  };
  const FLOOR = "(Off the floor part: working\\.|Off the floor part: still learning, the key does not come to rest at the same place each time\\.)";
  const BACK = "( Taken back (once|\\d+ times|255 times or more)\\.)?";
  const shapes = [/^Learning this key: let go of it a few times\.$/, /^Learning: [123] of 4\.$/,
    new RegExp(`^${FLOOR} Pressure part: (switched off \\(Off the floor only\\)|on, about \\d+\\.\\d ms sooner|proving itself, \\d+ of 12)\\.${BACK}( ${LITTLE.replace(/[.']/g, "\\$&")})?$`),
    new RegExp(`^This key's floor gives little, and the pressure part has found (nothing to gain on it so far|too little to gain on it so far \\(\\d+ of 12\\))\\. (The off-the-floor part still works\\.|${FLOOR.slice(1, -1).split("|")[1]})${BACK}$`)];
  let n = 0, same40 = 0, sameSoft = 0, odd = [], noted = 0, long = 0;
  for (const seats of [0, 1, 3, 4, 15, 16, 63, 64, 255]) for (const squash of [0, 2, 9, 20]) for (const spread of [3, 20]) for (const score of [0, 5, 12, 24]) for (const flags of [0, 1])
    for (const wrongs of [0, 1, 3, 255]) for (const lead of [0, 14]) for (const noise of [4, 16, 40]) for (const floorOnly of [false, true]) {
      const r = row({ seat: seats ? 16000 : 0, seats, squash, spread, score, flags, wrongs, lead, noise, sway: 14 });
      const was = words40(r, { floorOnly }), old = rtPlusWords(r, { floorOnly }), now = rtPlusWords(r, { floorOnly, hasStiff: true });
      n++; if (old === was) same40++;
      if (!r.stiff) { if (now === was) sameSoft++; else odd.push(now); }
      else if (!shapes.some((re) => re.test(now)) || /too little for the pressure part/.test(now)) odd.push(now);
      if (now.endsWith(LITTLE)) noted++;
      if (/so far/.test(now)) { long++; if (r.on || floorOnly || r.seats < 64 || !r.stiff || (r.lead ? !/too little/.test(now) : !/nothing/.test(now))) odd.push(now); }
      if (/[—–]|Pressure Trigger|\bstiff\b/.test(old + now)) odd.push(now);
    }
  ok(same40 === n && n === 27648, `words: firmware without it says letter for letter what 4.0 said, for all ${n} rows tried`);
  ok(!odd.length && noted > 0 && long > 0 && sameSoft > 0, `words: with it, a key whose floor gives enough reads as before (${sameSoft} rows), a stiff one has one of the known sentences (${noted} with the note, ${long} "so far")${odd.length ? ": " + odd.slice(0, 3).join(" | ") : ""}`);
  // The only numbers in a line are the row's own: none is promised
  ok(!/\d/.test(LITTLE) && !/\d/.test(rtPlusWords(row({ ...stiffKey, seats: 64 }), S)), "words: the sentences about a stiff floor name no number");
  // and from the keyboard to the line: the answer's hasStiff decides, nothing else
  for (const [fw, o, want] of [["4.0", {}, /^This key's floor gives too little for the pressure part\. The off-the-floor part still works\.$/], ["4.1", {}, /^Off the floor part: working\. Pressure part: on, about 3\.5 ms sooner\. This key's floor gives little, so /],
    ["4.1", { rtStiff: false }, /^This key's floor gives too little for the pressure part\. The off-the-floor part still works\.$/]]) {
    const [kb, t] = newKb(fw, o);
    await flag(kb, 0, [A]);
    t.rtp.set(A, { ...stiffKey, seats: 30, score: 14, flags: 1, lead: 14 });
    const a = await kb.rtPlusKey(A), text = rtPlusWords(a.row, a);
    ok(a.row.stiff && want.test(text), `pretend ${fw}${o.rtStiff === false ? " built without it" : ""}, a stiff key that is on: ${text}`);
  }
}

// ---- when the switch is shut
{
  const name = (k) => ({ [A]: "A", [D]: "D", [W]: "W", [S]: "S", 63: "Fn1" })[k] || "#" + k;
  const on = new Set(), noRt = new Set(), layer = new Set([63]), all = [...Array(N).keys()];
  const gate = (keys, checked = false, slots = 8) => rtPlusGate({ keys, all, has: (k) => on.has(k), rt: (k) => !noRt.has(k), plain: (k) => layer.has(k), checked, slots, name });
  const is = (g, disabled, why, what) => ok(g.disabled === disabled && (why instanceof RegExp ? why.test(g.why) : g.why === why), `switch, ${what}: ${g.disabled ? "shut" : "open"}${g.why ? ` "${g.why}"` : ""}`);
  is(gate([]), true, "Pick a key first, A or D for example. Up to 8 keys at once.", "nothing picked");
  is(gate([A]), false, "", "A picked");
  is(gate([A, D]), false, "", "A and D picked");
  noRt.add(A);
  is(gate([A]), true, "Turn Rapid Trigger on for this key first.", "A without Rapid Trigger");
  is(gate([D, A]), true, "Turn Rapid Trigger on for A first.", "D and A, A without Rapid Trigger");
  is(gate([A], true), false, "Rapid Trigger is off on this key, so it does nothing there.", "A has it but no Rapid Trigger (can be turned off)");
  noRt.clear();
  is(gate([63]), true, "Fn1 is a layer or menu key. Those never let go early.", "a layer key");
  is(gate([63], true), false, "Fn1 is a layer or menu key, so it does nothing there.", "a layer key that has it (can be turned off)");
  for (const k of [1, 2, 3, 4, 5, 6, 7, 8]) on.add(k);
  is(gate([A]), true, "Up to 8 keys at once. On now: #1, #2, #3, #4 and 4 more.", "8 other keys have it");
  is(gate([3], true), false, "", "one of the 8 (can be turned off)");
  is(gate([]), true, "On for #1, #2, #3, #4 and 4 more. Pick a key to change it.", "nothing picked, 8 on");
  on.delete(8);
  is(gate([A]), false, "", "7 other keys have it");
  is(gate([A, D]), true, /^Up to 8 keys at once\. On now:/, "7 others and two picked");
  is(gate([3, A]), false, "", "one of the 7 and one more picked: 8 in all");
  on.clear(); on.add(W); on.add(S);
  is(gate([A], false, 2), true, "Up to 2 keys at once. On now: W, S.", "a keyboard that holds 2, both taken");
  is(gate([W], true, 2), false, "", "a keyboard that holds 2: one of them can be turned off");
  on.clear();
  is(gate([A, D, W], false, 2), true, "Up to 2 keys at once. Pick fewer.", "a keyboard that holds 2, three picked");
  is(gate([A, D], false, 2), false, "", "a keyboard that holds 2, two picked");
}

console.log(fails ? `${fails} failed` : "all ok");
process.exit(fails ? 1 : 0);
