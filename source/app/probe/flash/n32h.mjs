// Flash driver for Nations N32H48x: 8 KB sectors, programmed 8 bytes at a time
// by ONE store of two words, which a debug probe cannot do from outside. So a
// small routine of our own (STUB, source below) goes into the chip's RAM and
// does the stores; the guard only lets this exact routine run, on addresses
// inside the operation. Registers: src/hardware/n32h48x/flash.c (facts from
// open-magger60, Apache-2.0). Never the option bytes. Not tried on a chip.
//
//   loop: ldrd r6,r7,[r1],#8     @ r1 the data in RAM
//         ldr r4,[r3,#4] / orr r4,#2 / str r4,[r3,#4]    @ PG on
//         strd r6,r7,[r0],#8     @ r0 the flash
//   wait: ldr r5,[r3,#8] / lsls r4,r5,#30 / bmi wait     @ BUSY
//         ldr r4,[r3,#4] / bic r4,#2 / str r4,[r3,#4]    @ PG off
//         tst r5,#0x1003C / bne out / subs r2,#1 / bne loop
//   out:  bkpt
import { span } from "./f1.mjs";

export const STUB = [0x6702e8f1, 0xf044685c, 0x605c0402, 0x6702e8e0, 0x07ac689d, 0x685cd4fc, 0x0402f024, 0x4c03605c, 0xd1014225, 0xd1eb3a01, 0x0000be00, 0x0001003c];
export const STUB_AT = 0x20001000, DATA_AT = 0x20001100, DATA_MAX = 0x1000, FLASH_REGS = 0x40022000;
const R = { CTRL: 0x40022004, STS: 0x40022008, ADD: 0x4002200c, KEY: 0x40022010 };
const KEY1 = 0x45670123, KEY2 = 0xcdef89ab;
const LOCK = 1, PER = 4, START = 0x10, BUSY = 2, CLEAR = 0x1003d, ERR = 0x1003c;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class N32hFlash {
  constructor(adi, sectors, core) { this.adi = adi; this.sectors = sectors; this.core = core; }
  async wait(ms = 2000) {
    const t0 = Date.now();
    for (;;) {
      const s = await this.adi.read32(R.STS);
      if (!(s & BUSY)) { if (s & ERR) { await this.adi.write32(R.STS, CLEAR); throw new Error(`The flash reported an error (0x${s.toString(16)}).`); } return; }
      if (Date.now() - t0 > ms) throw new Error("The flash stayed busy too long.");
      await sleep(2);
    }
  }
  async unlock() {
    const c = await this.adi.read32(R.CTRL);
    if (c & LOCK) {
      if (c !== LOCK) throw new Error(`The flash control register reads 0x${c.toString(16)}, not the value it has after a reset. Nothing was written.`);
      await this.adi.write32(R.KEY, KEY1);
      await this.adi.write32(R.KEY, KEY2);
      if ((await this.adi.read32(R.CTRL)) & LOCK) throw new Error("The flash did not unlock. Nothing was written.");
    }
    await this.adi.write32(R.STS, CLEAR);
  }
  async lock() { try { await this.adi.write32(R.CTRL, LOCK); } catch { /* reported by the caller */ } }
  span(addr, len) { return span(this.sectors, addr, len); }
  async erase(list, progress = () => {}) {
    await this.wait();
    for (let i = 0; i < list.length; i++) {
      await this.adi.write32(R.CTRL, PER);
      await this.adi.write32(R.ADD, list[i].addr);
      await this.adi.write32(R.CTRL, PER | START);
      await this.wait(1000);
      progress((i + 1) / list.length);
    }
    await this.adi.write32(R.CTRL, 0);
  }
  async program(addr, bytes, progress = () => {}) {
    const code = new Uint8Array(new Uint32Array(STUB).buffer);
    await this.adi.writeBytes(STUB_AT, code);
    for (let off = 0; off < bytes.length; off += DATA_MAX) {
      const part = bytes.subarray(off, Math.min(bytes.length, off + DATA_MAX));
      if (!part.every((b) => b === 0xff)) {
        await this.adi.write32(R.STS, CLEAR);
        await this.adi.writeBytes(DATA_AT, part);
        for (const [n, v] of [[0, addr + off], [1, DATA_AT], [2, part.length / 8], [3, FLASH_REGS], [16, 0x01000000], [15, STUB_AT]]) await this.core.writeReg(n, v);
        await this.core.run();
        await this.wait();
      }
      progress((off + part.length) / bytes.length);
    }
  }
}
