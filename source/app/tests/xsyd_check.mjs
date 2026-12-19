// SparkLink / XSYD bootloader route (app/xsyd.mjs), research only, against the
// pretend bootloader (app/fake_xsyd.mjs) with an INVENTED test wire: frames,
// TEA, CRC-16/0x8408, the "not offered" gate, refusals, and failure paths.
// Run: node app/tests/xsyd_check.mjs
import {
  XSYD_OFFERED, XSYD_WIRE, XSYD_MODELS, xsydModel, isXsydBoot, frame, assembler, checksum, teaKey, teaEncrypt, teaDecrypt,
  crc16, wireMissing, checkImage, plan, guardFrame, flashXsyd, hidIo, TEA_KEYS, CHUNK,
} from "../xsyd.mjs";
import { fakeXsydBoot, TEST_WIRE } from "../fake_xsyd.mjs";
import { makeRiscvImage } from "../fake_wchisp.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const model = XSYD_MODELS[0];
const soul = makeRiscvImage({ size: 0x5a00, seed: 11, soul: true, linkAt: 0x4000 });
const stockImg = makeRiscvImage({ size: 0x19a58, seed: 4, linkAt: 0x4000 });   // 105,048 bytes like WIN 68 HE MAX 1.1.4
const stock = { name: "XS105_SI2828C_WIN 68 HE MAX_App_v1.1.4.bin", bytes: stockImg };
const R = { research: true, model, wire: TEST_WIRE };

// 1. The gate
{
  ok(XSYD_OFFERED === false, "the SparkLink route is not offered");
  ok(XSYD_MODELS.every((m) => !m.chipConfirmed), "no SparkLink board has a confirmed chip");
  ok(wireMissing(XSYD_WIRE).length === 9, `the shipped wire is all unknown (${wireMissing(XSYD_WIRE).length} fields)`);
  ok(Object.values(XSYD_WIRE.ops).every((v) => v === null) && Object.isFrozen(XSYD_WIRE), "no bootloader opcode is filled in, and the table is frozen");
  ok(wireMissing(TEST_WIRE).length === 0, "the invented test wire is complete");
  const io = { request: async () => { throw new Error("must not be called"); } };
  ok((await rejects(flashXsyd(io, { soul, stock, model, wire: TEST_WIRE }), /research only and not offered/))?.notOffered, "without research: true, refused before anything is sent");
  ok((await rejects(flashXsyd(io, { soul, stock, model, research: true }), /not known yet/))?.wireUnknown, "with the shipped (unknown) wire, refused before anything is sent");
  ok(refuses(() => plan(soul, XSYD_WIRE), /not known yet/), "no plan can be made from the shipped wire");
  ok((await rejects(flashXsyd(io, { soul, stock, model, wire: TEST_WIRE, research: false }), /not offered/)), "research flag needed even with a complete wire");
  ok(xsydModel(0x1ca2, 0x1902)?.id === "aula-win-he" && !xsydModel(0x1ca6, 0x3002), "models by app USB ID: AULA WIN HE only");
  ok(isXsydBoot({ vendorId: 0x1c4f, productId: 0xee88 }) && !isXsydBoot({ vendorId: 0x1c4f, productId: 0xee89 }), "bootloader ID 1C4F:EE88");
}

// 2. Frames, TEA, CRC
{
  // OpenAula's documented ping: 5C 02 0A 9C FF FF
  const ping = frame(0x0a, [0xff, 0xff]);
  ok(ping.length === 1 && same(ping[0].subarray(0, 6), [0x5c, 0x02, 0x0a, 0x9c, 0xff, 0xff]) && ping[0].subarray(6).every((x) => !x), "the documented ping frame 5C 02 0A 9C FF FF is rebuilt exactly (one zero-padded report)");
  ok(checksum(1, 0x00, [0x26]) === ((0x5c + 1 + 0 + 0x35 + 0x26) & 255), "checksum adds only the last payload byte");
  const big = frame(0x0d, new Uint8Array(248).fill(7));
  ok(big.length === 4 && big[0][1] === 248, "a 244-byte write fits in 4 reports");
  const a = assembler();
  let got = null;
  for (const r of big) got = a.push(r) || got;
  ok(got && got.op === 0x0d && got.payload.length === 248 && got.payload.every((x) => x === 7), "multi-report frames are put back together");
  // TEA: the classic test vector (key 0, plaintext 0) -> 41EA3A0A 94BAA940
  const z = teaEncrypt([0, 0], new Uint32Array(4));
  ok(z[0] === 0x41ea3a0a && z[1] === 0x94baa940, "TEA matches the published zero-key test vector");
  const k = teaKey(TEA_KEYS.KEY1);
  ok(k[0] === 0x01234567 && k[3] === 0x76543210 && teaKey(TEA_KEYS.KEY1, "le")[0] === 0x67452301, "TEA keys parse in both word orders");
  const e = teaEncrypt([0x11223344, 0x55667788], k);
  ok(same(teaDecrypt(e, k), [0x11223344, 0x55667788]), "TEA decrypt undoes encrypt");
  const check = new TextEncoder().encode("123456789");
  ok(crc16(check, "kermit") === 0x2189 && crc16(check, "x25") === 0x906e && crc16(check, "mcrf4xx") === 0x6f91, "CRC-16 poly 0x8408: KERMIT 2189, X-25 906E, MCRF4XX 6F91 (catalogue check values)");
}

// 3. Images and the guard
{
  ok(checkImage(soul, model).ok, "a Soul image linked at 0x4000 passes");
  ok(checkImage(stockImg, model, { kind: "stock" }).ok, "a stock-like image linked at 0x4000 passes as stock");
  ok(/not behind the SparkLink bootloader/.test(checkImage(makeRiscvImage({ soul: true }), model).errors.join()), "an image linked at 0 is refused");
  ok(/settings/.test(checkImage(makeRiscvImage({ size: 0x1c400, soul: true, linkAt: 0x4000 }), model).errors.join()), "an image reaching the settings pages is refused");
  ok(/not a Soul build/.test(checkImage(stockImg, model).errors.join()), "the stock file is not taken as Soul");
  const p = plan(soul, TEST_WIRE);
  ok(p.length === 3 + Math.ceil(soul.length / CHUNK) && p[0].step === "erase" && p.at(-1).step === "toapp", `plan: erase, ${Math.ceil(soul.length / CHUNK)} writes of 244 bytes, rcrc, toapp`);
  ok(refuses(() => guardFrame({ op: 0x0d, payload: [0, 0x30, 0, 0, 1, 2] }, TEST_WIRE), /outside the program area/), "a write into the XSYD bootloader (0x3000) refused");
  ok(refuses(() => guardFrame({ op: 0x0d, payload: [0, 0, 2, 0, 1, 2] }, TEST_WIRE), /outside the program area/), "a write into the settings (0x20000) refused");
  ok(refuses(() => guardFrame({ op: 0x77, payload: [] }, TEST_WIRE), /not one of the bootloader's five steps/), "an opcode that is not one of the five steps refused");
  ok(refuses(() => guardFrame({ op: 0x0d, payload: [0, 0x40, 0, 0, ...new Uint8Array(245)] }, TEST_WIRE), /1 to 244/), "a 245-byte write refused");
}

// 4. Whole write on the pretend bootloader (research mode, invented wire)
{
  const f = fakeXsydBoot({ flash: (() => { const m = new Uint8Array(256 * 1024).fill(0xff); m.set(stockImg, 0x4000); return m; })() });
  await f.dev.open();
  const r = await flashXsyd(hidIo(f.dev), { soul, stock, ...R });
  await new Promise((res) => setTimeout(res, 10));
  ok(same(f.mem.subarray(0x4000, 0x4000 + soul.length), soul), "research write: the program area holds the Soul image");
  ok(f.untouched() && f.bad.length === 0, "research write: XSYD bootloader and settings untouched, nothing it should never be asked");
  ok(f.log.join(",") === "sign,erase,rcrc,toapp" && r.crc === crc16(soul, "x25"), "research write: handshake, erase, writes, CRC compared, back to the app");
}

// 5. Refusals and failures
{
  const io = { request: async () => { throw new Error("must not be called"); } };
  ok((await rejects(flashXsyd(io, { soul, ...R }), /stock firmware file .* first/))?.needStock, "no stock file: refused before anything is sent (entering the bootloader erases the program)");
  ok((await rejects(flashXsyd(io, { soul, stock: { name: "s.bin", bytes: soul }, ...R }), /can't be the way back/))?.needStock, "a Soul file as the stock file: refused");
  ok(await rejects(flashXsyd(io, { soul: stockImg, stock, ...R }), /not a Soul build/), "a non-Soul file as Soul: refused");
  ok(await rejects(flashXsyd(io, { soul, stock, ...R, model: { ...model, chipConfirmed: false }, research: false }), /not offered/), "unconfirmed chip outside research: refused");
  // bad handshake
  let f = fakeXsydBoot({ badSign: true }); await f.dev.open();
  ok(await rejects(flashXsyd(hidIo(f.dev), { soul, stock, ...R }), /handshake did not match/) && !f.log.includes("erase"), "a wrong handshake answer: stops before erasing");
  // CRC mismatch
  f = fakeXsydBoot({ corruptAt: 0x4000 + 0x2345 }); await f.dev.open();
  const c = await rejects(flashXsyd(hidIo(f.dev), { soul, stock, ...R }), /check number/);
  ok(c && c.crcFailed && !f.log.includes("toapp"), "a byte that comes out wrong: the CRC check catches it, no jump to a bad program");
  // unplug mid-write
  f = fakeXsydBoot({ unplugAfter: 20 }); await f.dev.open();
  const u = await rejects(flashXsyd(hidIo(f.dev), { soul, stock, ...R }), /went away/);
  ok(u && u.unplugged && /maker's updater/.test(u.message), "unplugged mid-write: plain error, says the way back (maker's updater, offline mode)");
  ok(f.untouched(), "after the unplug the XSYD bootloader and settings are untouched (the board can still take the stock file)");
  // silent loader
  const silent = { request: (reps, ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("no answer")), 5)) };
  ok(await rejects(flashXsyd(silent, { soul, stock, ...R }), /stopped answering/), "a loader that never answers: timeout error");
}

// 6. A recording of a SparkLink update lists its 0x5C frames (app/usbcap.mjs xsydFrames)
{
  const { CapWriter } = await import("./make_usbcap.mjs");
  const { readCapture, xsydFrames } = await import("../usbcap.mjs");
  const w = new CapWriter();
  w.enumerate(1, 6, 0x1c4f, 0xee88);
  const f = fakeXsydBoot(); await f.dev.open();
  const io = hidIo(f.dev);
  const rec = {
    request: async (reports, ms) => {
      reports.forEach((r) => w.intOut(1, 6, 0x01, r));
      const got = await io.request(reports, ms);
      frame(got.op, got.payload).forEach((r) => w.intIn(1, 6, 0x81, r));
      return got;
    },
    send: async (reports) => { reports.forEach((r) => w.intOut(1, 6, 0x01, r)); return io.send(reports); },
  };
  await flashXsyd(rec, { soul, stock, ...R });
  const list = xsydFrames(readCapture(w.bytes()), 0x1c4f, 0xee88, 100000);
  const outs = list.filter((x) => x.dir === "out"), ins = list.filter((x) => x.dir === "in");
  ok(outs.length === 4 + Math.ceil(soul.length / CHUNK) && outs[0].op === 0x0b && outs[1].op === 0x0c && outs.at(-1).op === 0x0f, `xsydFrames lists every frame sent (${outs.length}), opcodes in order`);
  ok(ins.length === outs.length - 1 && ins.every((x) => x.op & 0x80), `xsydFrames lists the replies (${ins.length}, opcode | 0x80)`);
  ok(outs.some((x) => x.len === 248), "multi-report frames (244-byte writes) are put back together");
}

console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} SparkLink checks passed`);
process.exitCode = fails ? 1 : 0;
