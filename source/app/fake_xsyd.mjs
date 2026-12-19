// A pretend SparkLink / XSYD bootloader (USB 1C4F:EE88) as a WebHID device,
// for host tests of app/xsyd.mjs.
//
// IMPORTANT: TEST_WIRE below is INVENTED. The real bootloader's opcodes and
// field layouts are not public (see xsyd.mjs). This fake only lets the flow,
// the guards, the CRC check and the failure paths be tested; it says nothing
// about how a real SparkLink board behaves.
//
// Flash model: 256 KB, XSYD bootloader 0x0000-0x3FFF (never to be touched),
// program 0x4000-0x1FFFF, settings 0x20000-0x37FFF. Options: wire, unplugAfter
// (writes), corruptAt (flash offset that comes out wrong), badSign (the
// handshake answer is wrong), flash (initial contents).
import { FakeHid } from "./fake_nuphy.mjs";
import { frame, assembler, teaKey, teaBlock, TEA_KEYS, crc16 } from "./xsyd.mjs";

export const TEST_WIRE = Object.freeze({
  source: "INVENTED for host tests only",
  enterBoot: null,
  ops: Object.freeze({ sign: 0x0b, erase: 0x0c, write: 0x0d, rcrc: 0x0e, toapp: 0x0f }),
  signKey: "KEY1", keyOrder: "be", crc: "x25", bigFrameAddend: 0,
});

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export function fakeXsydBoot({ wire = TEST_WIRE, unplugAfter = -1, corruptAt = -1, badSign = false, flash = null, onApp = () => {} } = {}) {
  const mem = new Uint8Array(256 * 1024).fill(0xff);
  for (let i = 0; i < 0x4000; i++) mem[i] = (i * 7 + 1) & 255;           // the XSYD bootloader
  for (let i = 0x20000; i < 0x38000; i++) mem[i] = (i * 3) & 255;       // settings
  if (flash) mem.set(flash.subarray(0, mem.length));
  const bootCopy = mem.slice(0, 0x4000), setCopy = mem.slice(0x20000, 0x38000);
  const log = [], bad = [];
  const asm = assembler();
  let signed = false, writes = 0, erasedTo = 0;
  const key = teaKey(TEA_KEYS[wire.signKey], wire.keyOrder);
  const dev = new FakeHid(0x1c4f, 0xee88, "SparkLink BOOT", [[0xffa0, 0x01]], (d, rep) => {
    const f = asm.push(rep);
    if (!f) return;
    const p = f.payload, op = f.op;
    const answer = (payload) => frame(op | 0x80, payload, wire.bigFrameAddend).forEach((r) => d.reply(r));
    const ops = wire.ops;
    if (op === ops.sign) {
      signed = true; log.push("sign");
      const r = teaBlock(p.subarray(0, 8), key);
      if (badSign) r[0] ^= 1;
      return answer([0, ...r]);
    }
    if (!signed) { bad.push(`before-sign:${op.toString(16)}`); return answer([1]); }
    if (op === ops.erase) {
      const a = le32(p, 0), n = le32(p, 4);
      if (a < 0x4000 || a + n > 0x20000) { bad.push(`erase-outside:${a.toString(16)}+${n}`); return answer([1]); }
      mem.fill(0xff, 0x4000, 0x20000); erasedTo = 0x20000; log.push("erase");
      return answer([0]);
    }
    if (op === ops.write) {
      const a = le32(p, 0), data = p.subarray(4);
      if (++writes === unplugAfter) { dev.gone = true; log.push(`unplugged@${a.toString(16)}`); throw new Error("device gone"); }
      if (a < 0x4000 || a + data.length > erasedTo) { bad.push(`write-outside:${a.toString(16)}`); return answer([1]); }
      for (let i = 0; i < data.length; i++) { mem[a + i] = data[i]; if (a + i === corruptAt) mem[a + i] ^= 0x20; }
      return answer([0]);
    }
    if (op === ops.rcrc) {
      const a = le32(p, 0), n = le32(p, 4);
      const c = crc16(mem.subarray(a, a + n), wire.crc);
      log.push("rcrc");
      return answer([0, c & 255, c >> 8]);
    }
    if (op === ops.toapp) { log.push("toapp"); setTimeout(() => { dev.gone = true; onApp(mem); }, 1); return; }
    bad.push(`unknown:${op.toString(16)}`);
    return answer([1]);
  });
  const untouched = () => mem.subarray(0, 0x4000).every((v, i) => v === bootCopy[i]) && mem.subarray(0x20000, 0x38000).every((v, i) => v === setCopy[i]);
  return { dev, mem, log, bad, untouched };
}
