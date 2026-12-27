// Flash driver for chips with ST's F1-type flash controller at 0x40022000 and
// 2 KB pages: GigaDevice GD32F303 (first 512 KB) and Nations N32G43x.
// Register-level over SWD, no code in the chip's RAM. Registers from the
// makers' device headers (GD32F30x firmware library, N32G43x SDK, both
// BSD-style; only the numbers are used): KEY 0x04, STAT 0x0C, CTL 0x10, ADDR
// 0x14. Never the option bytes, never a mass erase: the guard refuses both
// anyway. Not tried on a chip.
const R = { KEY: 0x40022004, STAT: 0x4002200c, CTL: 0x40022010, ADDR: 0x40022014 };
const KEY1 = 0x45670123, KEY2 = 0xcdef89ab;
const PG = 1, PER = 2, START = 0x40, LOCK = 0x80, BUSY = 1, DONE = 0x20, ERR = 0x5c;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class F1Flash {
  constructor(adi, sectors) { this.adi = adi; this.sectors = sectors; }

  async wait(ms = 2000) {
    const t0 = Date.now();
    for (;;) {
      const s = await this.adi.read32(R.STAT);
      if (!(s & BUSY)) {
        if (s & ERR) { await this.adi.write32(R.STAT, s & (ERR | DONE)); throw new Error(s & 0x10 ? "That part of the flash is write-protected. Nothing more was written." : `The flash reported an error (0x${s.toString(16)}).`); }
        return;
      }
      if (Date.now() - t0 > ms) throw new Error("The flash stayed busy too long.");
      await sleep(2);
    }
  }
  async unlock() {
    const c = await this.adi.read32(R.CTL);
    if (c & LOCK) {
      // the reset value must be exactly LOCK: anything else is not this map
      if (c !== LOCK) throw new Error(`The flash control register reads 0x${c.toString(16)}, not the value it has after a reset. Nothing was written.`);
      await this.adi.write32(R.KEY, KEY1);
      await this.adi.write32(R.KEY, KEY2);
      if ((await this.adi.read32(R.CTL)) & LOCK) throw new Error("The flash did not unlock. Nothing was written.");
    }
    await this.adi.write32(R.STAT, ERR | DONE);
  }
  async lock() { try { await this.adi.write32(R.CTL, LOCK); } catch { /* reported by the caller */ } }
  span(addr, len) { return span(this.sectors, addr, len); }
  async erase(list, progress = () => {}) {
    await this.wait();
    for (let i = 0; i < list.length; i++) {
      await this.adi.write32(R.CTL, PER);
      await this.adi.write32(R.ADDR, list[i].addr);
      await this.adi.write32(R.CTL, PER | START);
      await this.wait(500);
      progress((i + 1) / list.length);
    }
    await this.adi.write32(R.CTL, 0);
  }
  async program(addr, bytes, progress = () => {}) {
    await this.wait();
    await this.adi.write32(R.CTL, PG);
    const CH = 256;
    for (let off = 0; off < bytes.length; off += CH) {
      const part = bytes.subarray(off, Math.min(bytes.length, off + CH));
      if (!part.every((b) => b === 0xff)) { await this.adi.writeBytes(addr + off, part); await this.wait(); }
      progress((off + part.length) / bytes.length);
    }
    await this.adi.write32(R.CTL, 0);
  }
}

// the pages [addr, addr + len) covers; it must start and end on page boundaries
export function span(sectors, addr, len) {
  const list = sectors.filter((s) => s.addr < addr + len && s.addr + s.size > addr);
  if (!list.length || list[0].addr !== addr || list.at(-1).addr + list.at(-1).size !== addr + len) throw new Error("Writes must start and end on a flash page boundary.");
  return list;
}
