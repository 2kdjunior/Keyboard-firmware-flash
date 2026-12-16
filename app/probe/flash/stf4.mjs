// Flash driver for the ST F4 map: STM32F405/407 (and the rest of STM32F2/F4),
// Geehy APM32F405 (MadLions V1) and GigaDevice GD32F4 up to 1 MB.
// Register-level over SWD, no code in the chip's RAM. Registers and sequence
// from ST RM0090 section 3 (and the same steps as OpenOCD stm32f2x.c,
// GPL-2.0-or-later): KEYR keys, SR BSY/errors, CR PG/SER/SNB/PSIZE/STRT/LOCK.
// Never the option bytes, never MER: the guard refuses both anyway.
const R = { KEYR: 0x40023c04, SR: 0x40023c0c, CR: 0x40023c10 };
const KEY1 = 0x45670123, KEY2 = 0xcdef89ab;
const CR_PG = 1 << 0, CR_SER = 1 << 1, CR_PSIZE32 = 2 << 8, CR_STRT = 1 << 16, CR_LOCK = 0x80000000;
const SR_BSY = 1 << 16, SR_ERR = 0xf2;   // OPERR, WRPERR, PGAERR, PGPERR, PGSERR
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Stf4Flash {
  constructor(adi, sectors) { this.adi = adi; this.sectors = sectors; }

  async wait(ms = 4000) {
    const t0 = Date.now();
    for (;;) {
      const sr = await this.adi.read32(R.SR);
      if (!(sr & SR_BSY)) {
        if (sr & SR_ERR) { await this.adi.write32(R.SR, sr & SR_ERR); throw new Error(`The flash reported an error (FLASH_SR 0x${sr.toString(16)}).`); }
        return;
      }
      if (Date.now() - t0 > ms) throw new Error("The flash stayed busy too long.");
      await sleep(2);
    }
  }
  async unlock() {
    let cr = await this.adi.read32(R.CR);
    if (cr & CR_LOCK) {
      // the reset value must be exactly LOCK: anything else is not this map
      if (cr !== CR_LOCK) throw new Error(`FLASH_CR reads 0x${cr.toString(16)}, not the value an ST-type flash has after reset. Nothing was written.`);
      await this.adi.write32(R.KEYR, KEY1);
      await this.adi.write32(R.KEYR, KEY2);
      cr = await this.adi.read32(R.CR);
      if (cr & CR_LOCK) throw new Error("The flash did not unlock. Nothing was written.");
    }
    const sr = await this.adi.read32(R.SR);
    if (sr & SR_ERR) await this.adi.write32(R.SR, sr & SR_ERR);
  }
  async lock() { try { await this.adi.write32(R.CR, CR_LOCK); } catch { /* reported by the caller */ } }

  // the sectors [addr, addr + len) covers; refuses a range that does not start and end on sector boundaries
  span(addr, len) {
    const list = this.sectors.filter((s) => s.addr < addr + len && s.addr + s.size > addr);
    if (!list.length || list[0].addr !== addr || list.at(-1).addr + list.at(-1).size !== addr + len) throw new Error("Writes must start and end on a flash sector boundary.");
    return list;
  }
  async erase(list, progress = () => {}) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      await this.wait();
      await this.adi.write32(R.CR, CR_SER | CR_PSIZE32 | (s.n << 3));
      await this.adi.write32(R.CR, CR_SER | CR_PSIZE32 | (s.n << 3) | CR_STRT);
      await this.wait(s.size >= 0x20000 ? 8000 : 4000);
      progress((i + 1) / list.length);
    }
    await this.adi.write32(R.CR, CR_PSIZE32);
  }
  async program(addr, bytes, progress = () => {}) {
    await this.wait();
    await this.adi.write32(R.CR, CR_PG | CR_PSIZE32);
    const CH = 1024;
    for (let off = 0; off < bytes.length; off += CH) {
      const part = bytes.subarray(off, Math.min(bytes.length, off + CH));
      if (part.every((b) => b === 0xff)) { progress((off + part.length) / bytes.length); continue; }   // erased already
      await this.adi.writeBytes(addr + off, part);
      await this.wait();
      progress((off + part.length) / bytes.length);
    }
    await this.adi.write32(R.CR, CR_PSIZE32);
  }
}
