// Flash driver for Artery AT32F402/F405 (RongYuan, MadLions V2 boards).
// A port of the register sequence of OpenOCD src/flash/nor/artery.c
// (Copyright (C) 2023 Marc Schink, GPL-2.0-or-later; this file is GPL-3.0):
// unlock with KEY1/KEY2 to FLASH_UNLOCK, sector erase = ADDR then
// SECERS|ERSTR, program = FPRGM then 32-bit writes, wait on STS.OBF, lock with
// OPLK. Register offsets for the F402/F405 from Artery's own device header
// (flash registers at 0x40023C00, page 2 KB). The USD (user system data,
// Artery's option bytes) unlock and the bank erase are never used.
const R = { UNLOCK: 0x40023c04, STS: 0x40023c0c, CTRL: 0x40023c10, ADDR: 0x40023c14, CRM_CTRL: 0x40023800 };
const KEY1 = 0x45670123, KEY2 = 0xcdef89ab;
const CTRL_FPRGM = 1 << 0, CTRL_SECERS = 1 << 1, CTRL_ERSTR = 1 << 6, CTRL_OPLK = 1 << 7;
const STS_OBF = 1 << 0, STS_PRGMERR = 1 << 2, STS_EPPERR = 1 << 4, STS_ODF = 1 << 5;
const CRM_HICKSTBL = 1 << 1;   // AT32F402/405 CRM_CTRL: HICKEN bit 0, HICKSTBL bit 1
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ArteryFlash {
  constructor(adi, sectors) { this.adi = adi; this.sectors = sectors; }

  async wait(ms = 2000) {
    const t0 = Date.now();
    for (;;) {
      const sts = await this.adi.read32(R.STS);
      if (!(sts & STS_OBF)) {
        if (sts & (STS_PRGMERR | STS_EPPERR)) {
          await this.adi.write32(R.STS, sts & (STS_PRGMERR | STS_EPPERR | STS_ODF));
          throw new Error(sts & STS_EPPERR ? "That part of the flash is write-protected (EPP). Nothing more was written." : "The flash reported a programming error.");
        }
        return;
      }
      if (Date.now() - t0 > ms) throw new Error("The flash stayed busy too long.");
      await sleep(2);
    }
  }
  async unlock() {
    // the internal clock must run for any flash operation (artery.c
    // artery_init_flash); after a reset it does. Not switched on from here.
    const crm = await this.adi.read32(R.CRM_CTRL);
    if (!(crm & CRM_HICKSTBL)) throw new Error("The chip's internal clock is off. Restart the keyboard and try again. Nothing was written.");
    let ctrl = await this.adi.read32(R.CTRL);
    if (ctrl & CTRL_OPLK) {
      if (ctrl !== CTRL_OPLK) throw new Error(`FLASH_CTRL reads 0x${ctrl.toString(16)}, not the value an Artery flash has after reset. Nothing was written.`);
      await this.adi.write32(R.UNLOCK, KEY1);
      await this.adi.write32(R.UNLOCK, KEY2);
      ctrl = await this.adi.read32(R.CTRL);
      if (ctrl & CTRL_OPLK) throw new Error("The flash did not unlock. Nothing was written.");
    }
    await this.adi.write32(R.STS, STS_EPPERR | STS_PRGMERR | STS_ODF);
  }
  async lock() { try { await this.adi.write32(R.CTRL, CTRL_OPLK); } catch { /* reported by the caller */ } }

  span(addr, len) {
    const list = this.sectors.filter((s) => s.addr < addr + len && s.addr + s.size > addr);
    if (!list.length || list[0].addr !== addr || list.at(-1).addr + list.at(-1).size !== addr + len) throw new Error("Writes must start and end on a flash page boundary.");
    return list;
  }
  async erase(list, progress = () => {}) {
    await this.wait();
    for (let i = 0; i < list.length; i++) {
      await this.adi.write32(R.ADDR, list[i].addr);
      await this.adi.write32(R.CTRL, CTRL_SECERS | CTRL_ERSTR);
      await this.wait(500);
      progress((i + 1) / list.length);
    }
    await this.adi.write32(R.CTRL, 0);
  }
  async program(addr, bytes, progress = () => {}) {
    await this.wait();
    await this.adi.write32(R.CTRL, CTRL_FPRGM);
    const CH = 256;
    for (let off = 0; off < bytes.length; off += CH) {
      const part = bytes.subarray(off, Math.min(bytes.length, off + CH));
      if (!part.every((b) => b === 0xff)) {
        await this.adi.writeBytes(addr + off, part);
        await this.wait();
      }
      progress((off + part.length) / bytes.length);
    }
    await this.adi.write32(R.CTRL, 0);
  }
}
