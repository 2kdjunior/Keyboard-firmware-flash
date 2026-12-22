// SparkLink V1 loader route (app/xsyd.mjs), not offered, against the pretend
// keyboard and loader (app/fake_xsyd.mjs): the wire read from SparkLink's own
// MIT packages (frames, signature, CRC-16 KERMIT), the "not offered" gate,
// the frame guard, a whole write from the running firmware, and the failures.
// Run: node app/tests/xsyd_check.mjs
import {
  XSYD_OFFERED, XSYD_WIRE, XSYD_MODELS, xsydModel, isXsydBoot, frame, assembler, checksum, signature, tea16, crc16, padImage,
  wireMissing, checkImage, guard, flashXsyd, hidIo, signPayload, writePayload, erasePayload, syncPayload, parseSync, CHUNK,
} from "../xsyd.mjs";
import { fakeXsyd } from "../fake_xsyd.mjs";
import { makeRiscvImage } from "../fake_wchisp.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hex = (b) => Buffer.from(b).toString("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fast = { delay: () => Promise.resolve() };

const model = XSYD_MODELS[0];
const soul = makeRiscvImage({ size: 0x5a00, seed: 11, soul: true, linkAt: 0x4000 });
const stockImg = makeRiscvImage({ size: 0x19a58, seed: 4, linkAt: 0x4000 });   // 105,048 bytes like WIN 68 HE MAX 1.1.4
const stock = { name: "XS105_SI2828C_WIN 68 HE MAX_App_v1.1.4.bin", bytes: stockImg };
const R = { research: true, model, ...fast };

// A rig: the pretend keyboard plus a reconnect that waits for the loader
function rig(opts = {}) {
  const plugged = [];
  const kb = fakeXsyd({ plug: (d) => plugged.push(d), unplug: (d) => { const i = plugged.indexOf(d); if (i >= 0) plugged.splice(i, 1); }, ...opts });
  const waitFor = async (m) => { for (let t = 0; t < 2000; t += 5) { const d = plugged.find((x) => x.mode === m); if (d) { await d.open(); return d; } await sleep(5); } throw new Error("no device"); };
  return { kb, waitFor, reconnect: async () => hidIo(await waitFor("loader")) };
}

// 1. The gate
{
  ok(XSYD_OFFERED === false, "the SparkLink V1 route is not offered");
  ok(XSYD_MODELS.every((m) => !m.chipConfirmed), "no V1 SparkLink board has a confirmed chip");
  ok(wireMissing(XSYD_WIRE).length === 0 && Object.isFrozen(XSYD_WIRE) && Object.isFrozen(XSYD_WIRE.ops), "the wire is complete (from SparkLink's own MIT packages) and frozen");
  ok(XSYD_WIRE.ops.sign === 0x08 && XSYD_WIRE.ops.erase === 0x09 && XSYD_WIRE.ops.reboot === 0x0a && XSYD_WIRE.ops.toapp === 0x0b && XSYD_WIRE.ops.write === 0x0c && XSYD_WIRE.ops.rcrc === 0x0e, "ops: SIGN 08, ERASE 09, REBOOT 0A, TOAPP 0B, WRITE 0C, RCRC 0E");
  ok(same(Object.values(XSYD_WIRE.unlock), [2, 3, 4, 5, 6]), "unlock codes: SIGN 2, ERASE 3, REBOOT 4, TOBOOT 5, WRITE 6");
  const io = { request: async () => { throw new Error("must not be called"); } };
  ok((await rejects(flashXsyd(io, { soul, stock, model }), /not offered/))?.notOffered, "without research: true, refused before anything is sent");
  ok((await rejects(flashXsyd(io, { soul, stock, model, wire: { ...XSYD_WIRE, ops: { ...XSYD_WIRE.ops, write: null } }, research: true }), /not complete/))?.wireUnknown, "an incomplete wire: refused before anything is sent");
  ok(xsydModel(0x1ca2, 0x1902)?.id === "aula-win-he" && !xsydModel(0x1ca6, 0x3002), "models by app USB ID: AULA WIN HE only");
  ok(isXsydBoot({ vendorId: 0x1c4f, productId: 0xee88 }) && !isXsydBoot({ vendorId: 0x1c4f, productId: 0xee89 }), "loader ID 1C4F:EE88");
}

// 2. Frames, signature, CRC
{
  // OpenAula's documented "ping" 5C 02 0A 9C FF FF is exactly BL_REBOOT
  const ping = frame(0x0a, [0xff, 0xff]);
  ok(ping.length === 1 && same(ping[0].subarray(0, 6), [0x5c, 0x02, 0x0a, 0x9c, 0xff, 0xff]) && ping[0].subarray(6).every((x) => !x), "OpenAula's ping 5C 02 0A 9C FF FF is rebuilt exactly: it is BL_REBOOT");
  ok(checksum(1, 0x00, [0x26]) === ((0x5c + 1 + 0 + 0x35 + 0x26) & 255) && checksum(0, 0x01, []) === ((0x5c + 0x01 + 0x35) & 255), "checksum adds the last payload byte (none for an empty payload)");
  const w = frame(0x0c, writePayload(0, new Array(244).fill(7)));
  ok(w.length === 4 && w[0][1] === 250, "a 244-byte write is a 250-byte payload in 4 reports");
  const a = assembler();
  let got = null;
  for (const r of w) got = a.push(r) || got;
  ok(got && got.op === 0x0c && got.payload.length === 250 && got.ckOk, "multi-report frames are put back together and pass their checksum");
  ok(same(signPayload(2, new Array(16).fill(0x41)).slice(0, 2), [2, 0x10]) && signPayload(2, new Array(16).fill(0x41)).length === 39, "BL_SIGN payload: unlock, 0x10, 16 signature bytes, 0x10, 16 data bytes, FF x4 (39 bytes)");
  ok(same(erasePayload(0x12345), [0, 0, 0, 0, 0x45, 0x23, 1, 0, 0xff]) && same(syncPayload(), [1, 2, 3, 4, 0xff, 0xff]), "ERASE and SYNC payloads");
  // signature vectors from an independent Python port of the same reading
  const vec = [["ABCDEFGHIJKLMNOP", 2, "6be0f68c34c8739465368d07c265769e"], [[...Array(16).keys()], 3, "e3a92b52b6e6cf4023dc812c10acce50"], [new Array(16).fill(255), 6, "9bd0a92662094c1fb2e79d5906d635e9"], ["0123456789abcdef", 5, "0eb2adff474f563a9e151d32b3646e14"]];
  ok(vec.every(([d, u, h]) => hex(signature(typeof d === "string" ? [...d].map((c) => c.charCodeAt(0)) : d, u)) === h), "BL_SIGN signature: four vectors match an independent Python port");
  ok(hex(signature(new Array(16).fill(0), 2)) !== hex(signature(new Array(16).fill(0), 3)), "the unlock code changes the signature");
  ok(tea16([0, 0], [0, 0, 0, 0]).every((x) => Number.isInteger(x) && x >= 0 && x < 2 ** 32), "16-round TEA stays in 32 bits");
  const check = new TextEncoder().encode("123456789");
  ok(crc16(check, "kermit") === 0x2189 && crc16(check, "x25") === 0x906e, "CRC-16 poly 0x8408: KERMIT 2189 (the loader's), X-25 906E");
  ok(padImage(new Uint8Array(513)).length === 1024 && padImage(new Uint8Array(513))[600] === 0xff && padImage(new Uint8Array(512)).length === 512, "images are padded with FF to 512 bytes");
  const s = new Uint8Array(40); s.set([0, 1, 2, 0x19, 0, 0x00, 0x04, 255], 0); s.set([..."SPK0123456789ABC"].map((c) => c.charCodeAt(0)), 9);
  const i = parseSync(s);
  ok(i.board === 0x00190201 && i.inLoader && i.snText === "SPK0123456789ABC" && i.space === 262144, "SYNC answer: board LE, run mode 255, SN of 16 characters, 1024 x 256 bytes of space");
}

// 3. Images and the guard
{
  ok(checkImage(soul, model).ok, "a Soul image linked at 0x4000 passes");
  ok(checkImage(stockImg, model, { kind: "stock" }).ok, "a stock-like image linked at 0x4000 passes as stock");
  ok(/not behind the SparkLink bootloader/.test(checkImage(makeRiscvImage({ soul: true }), model).errors.join()), "an image linked at 0 is refused");
  ok(/settings/.test(checkImage(makeRiscvImage({ size: 0x1c400, soul: true, linkAt: 0x4000 }), model).errors.join()), "an image reaching the settings pages is refused");
  ok(/not a Soul build/.test(checkImage(stockImg, model).errors.join()), "the stock file is not taken as Soul");
  const g = guard();
  ok(refuses(() => g.check(0x0d, [0, 0, 0, 0, 16, 0]), /BL_READ/), "BL_READ (0x0D) is never sent");
  ok(refuses(() => g.check(0x77, []), /not one of the loader's steps/), "an unknown opcode is never sent");
  ok(refuses(() => g.check(0x01, [1, 2, 3, 4, 0xff, 0xfe]), /SYNC/), "a SYNC with other bytes is refused");
  ok(refuses(() => g.check(0x08, [9, ...signPayload(2, new Array(16).fill(1)).slice(1)]), /SIGN/), "a SIGN with an unknown unlock code is refused");
  ok(refuses(() => g.check(0x0c, writePayload(0, [1, 2])), /write at 0/), "no write before the erase");
  g.begin(1024);
  ok(refuses(() => g.check(0x09, erasePayload(4096)), /erase of 4096/), "an erase of another size than the image is refused");
  ok(g.check(0x09, erasePayload(1024)) === "erase" && g.check(0x0c, writePayload(0, new Array(244).fill(1))) === "write", "erase of the image size, then the first write, pass");
  ok(refuses(() => g.check(0x0c, writePayload(488, [1])), /next one must be at 244/), "a write out of order is refused");
  ok(refuses(() => g.check(0x0e, [0, 0, 0, 0, 0, 4, 0, 0, 0xff, 0xff]), /CRC request before/), "a CRC request before the whole image is refused");
}

// 4. A whole write, from the running firmware (research mode)
{
  const r = rig({ flash: (() => { const m = new Uint8Array(256 * 1024).fill(0xff); m.set(stockImg, 0x4000); return m; })() });
  const app = await r.waitFor("app");
  const res = await flashXsyd(hidIo(app), { soul, stock, ...R, reconnect: r.reconnect });
  await sleep(20);
  const img = padImage(soul);
  ok(same(r.kb.mem.subarray(0x4000, 0x4000 + img.length), img), "the program area holds the Soul image, padded with FF to 512");
  ok(r.kb.untouched() && r.kb.bad.length === 0, "loader and settings untouched; nothing it should never be asked");
  const steps = r.kb.log.join(",");
  ok(steps.startsWith("sign2,unlock3,app-erase0,sign2,unlock4,reboot,sign2,unlock3,erase,sign2,unlock6,rcrc,sign2,unlock5,toapp"), "the maker's order: toBoot (sign, erase 0, sign, reboot), sign+erase, sign+write, CRC, sign+TOAPP");
  ok(res.crc === crc16(img, "kermit") && res.board === 0x00190201 && r.kb.mode === "app", "CRC-16 KERMIT compared; the keyboard runs again");
}

// 5. Refusals and failures
{
  const io = { request: async () => { throw new Error("must not be called"); } };
  ok((await rejects(flashXsyd(io, { soul, ...R }), /stock firmware file .* first/))?.needStock, "no stock file: refused before anything is sent");
  ok((await rejects(flashXsyd(io, { soul, stock: { name: "s.bin", bytes: soul }, ...R }), /can't be the way back/))?.needStock, "a Soul file as the stock file: refused");
  ok(await rejects(flashXsyd(io, { soul: stockImg, stock, ...R }), /not a Soul build/), "a non-Soul file as Soul: refused");
  ok(await rejects(flashXsyd(io, { soul, stock, ...R, research: false }), /not offered/), "unconfirmed chip outside research: refused");
  let r = rig({ mode: "loader", refuseSign: true });
  const e1 = await rejects(flashXsyd(hidIo(await r.waitFor("loader")), { soul, stock, ...R }), /refused command 0x08/);
  ok(e1 && !r.kb.log.includes("erase"), "the loader refuses the signature: stops before erasing");
  r = rig({ mode: "loader", corruptAt: 0x4000 + 0x2345 });
  const c = await rejects(flashXsyd(hidIo(await r.waitFor("loader")), { soul, stock, ...R }), /check number/);
  ok(c && c.crcFailed && !r.kb.log.includes("toapp"), "a byte that comes out wrong: the CRC check catches it, no jump to a bad program");
  r = rig({ mode: "loader", unplugAfter: 20 });
  const u = await rejects(flashXsyd(hidIo(await r.waitFor("loader")), { soul, stock, ...R }), /went away/);
  ok(u && u.unplugged && u.needsStock && r.kb.untouched(), "unplugged mid-write: plain error, way back needed; loader and settings untouched");
  const silent = { request: () => new Promise((_, rej) => setTimeout(() => rej(new Error("no answer")), 5)) };
  ok(await rejects(flashXsyd(silent, { soul, stock, ...R }), /stopped answering/), "a loader that never answers: timeout error");
}

// 6. A recording of a SparkLink V1 update lists its 0x5C frames (app/usbcap.mjs xsydFrames)
{
  const { CapWriter } = await import("./make_usbcap.mjs");
  const { readCapture, xsydFrames } = await import("../usbcap.mjs");
  const w = new CapWriter();
  w.enumerate(1, 6, 0x1c4f, 0xee88);
  const r = rig({ mode: "loader" });
  const io = hidIo(await r.waitFor("loader"));
  const rec = {
    request: async (reports, ms) => {
      reports.forEach((x) => w.intOut(1, 6, 0x01, x));
      const got = await io.request(reports, ms);
      frame(got.op, got.payload).forEach((x) => w.intIn(1, 6, 0x81, x));
      return got;
    },
    send: async (reports) => { reports.forEach((x) => w.intOut(1, 6, 0x01, x)); return io.send(reports); },
  };
  await flashXsyd(rec, { soul, stock, ...R });
  const list = xsydFrames(readCapture(w.bytes()), 0x1c4f, 0xee88, 100000);
  const outs = list.filter((x) => x.dir === "out"), ins = list.filter((x) => x.dir === "in");
  const writes = Math.ceil(padImage(soul).length / CHUNK);
  ok(outs.length === 1 + 3 + 2 + writes + 1 + 3 && outs[0].op === 0x01 && outs[1].op === 0x08 && outs.at(-1).op === 0x0b, `xsydFrames lists every frame sent (${outs.length}), opcodes in order`);
  ok(ins.length === outs.length - 1 && ins.every((x) => x.op & 0x80), `xsydFrames lists the replies (${ins.length}, opcode | 0x80)`);
  ok(outs.some((x) => x.len === 250), "multi-report frames (244-byte writes) are put back together");
}

console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} SparkLink V1 checks passed`);
process.exitCode = fails ? 1 : 0;
