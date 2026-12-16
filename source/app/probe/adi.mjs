// ARM Debug Interface v5 over SWD through a CMSIS-DAP probe: the DP and AP
// registers, power-up, sticky-error clearing, and 32-bit memory access
// through the AHB-AP (MEM-AP) with block transfers split at the 1 KB
// auto-increment boundary. Follows ARM IHI 0031 (ADIv5) and the same layering
// as DAPjs src/dap/adi.ts (Arm Limited, MIT licence).
//
// Every memory WRITE goes through guard.check() first (probe/guard.mjs), and
// there is no other way to write memory from this class: writing DRW or a
// banked data register directly is refused.
import { Dap, DapError, ACK } from "./dap.mjs";

export const DP = { IDR: 0x0, ABORT: 0x0, CTRL_STAT: 0x4, SELECT: 0x8, RDBUFF: 0xc };
export const AP = { CSW: 0x00, TAR: 0x04, DRW: 0x0c, BD0: 0x10, BASE: 0xf8, IDR: 0xfc };
const CSW_32_INC = 0x23000052;   // 32-bit, single auto-increment, DeviceEn, HPROT privileged data
const STICKY = 0x1e;             // ABORT: clear STKCMP, STKERR, WDERR, ORUNERR

export class NoAnswer extends Error {}
export class BusFault extends Error {
  constructor(addr) { super(`The chip refused access at 0x${(addr >>> 0).toString(16).toUpperCase()}.`); this.addr = addr; }
}

export class Adi {
  constructor(dap, { guard = null } = {}) {
    this.dap = dap instanceof Dap ? dap : new Dap(dap);
    this.guard = guard;
    this.select = -1; this.csw = -1; this.ap = 0;
  }

  // Probe on, SWD selected, line reset, JTAG-to-SWD, DPIDR, debug power up
  async connect({ hz = 1000000 } = {}) {
    const d = this.dap;
    await d.connectSwd();
    await d.clock(hz);
    await d.transferConfigure(0, 100, 0);
    await d.swdConfigure(0);
    const ones = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    await d.sequence(56, ones);              // line reset (>= 50 clocks SWDIO high)
    await d.sequence(16, [0x9e, 0xe7]);      // JTAG-to-SWD 0xE79E
    await d.sequence(56, ones);              // line reset again
    await d.sequence(8, [0x00]);             // idle
    let idr;
    try { [idr] = await d.transfer([{ read: true, reg: DP.IDR }]); } catch (e) {
      if (e instanceof DapError) throw new NoAnswer("The chip did not answer on SWD.");
      throw e;
    }
    this.dpidr = idr;
    await d.writeAbort(STICKY);
    this.select = -1;
    await this.writeDP(DP.SELECT, 0); this.select = 0;
    await this.writeDP(DP.CTRL_STAT, 0x50000000);    // CSYSPWRUPREQ | CDBGPWRUPREQ
    for (let i = 0; ; i++) {
      const cs = await this.readDP(DP.CTRL_STAT);
      if (((cs & 0xa0000000) >>> 0) === 0xa0000000) break;
      if (i > 50) throw new NoAnswer("The chip's debug port did not power up.");
    }
    return idr;
  }

  async readDP(reg) { return (await this.dap.transfer([{ read: true, reg }]))[0]; }
  async writeDP(reg, value) { await this.dap.transfer([{ reg, value }]); }

  async selectAp(ap, reg) {
    const sel = ((ap & 255) << 24) | (reg & 0xf0);
    if (sel !== this.select) { await this.writeDP(DP.SELECT, sel); this.select = sel; }
  }
  async readAP(ap, reg) {
    await this.selectAp(ap, reg);
    return (await this.dap.transfer([{ ap: true, read: true, reg: reg & 0xc }]))[0];
  }
  async writeAP(ap, reg, value) {
    if (reg === AP.DRW || (reg >= AP.BD0 && reg < AP.BD0 + 16)) throw new Error("Memory is written only through write32/writeBlock (the guard checks those).");
    await this.selectAp(ap, reg);
    await this.dap.transfer([{ ap: true, reg: reg & 0xc, value }]);
    if (reg === AP.CSW) this.csw = value;
  }

  // AP IDRs, from AP 0 up to the first empty one
  async scanAps(max = 8) {
    const out = [];
    for (let ap = 0; ap < max; ap++) {
      let idr;
      try { idr = await this.readAP(ap, AP.IDR); } catch { await this.clearErrors(); break; }
      if (!idr) break;
      out.push({ ap, idr, mem: ((idr >>> 13) & 15) === 8 || (idr & 0xf) !== 0, base: 0 });
    }
    for (const a of out) try { a.base = await this.readAP(a.ap, AP.BASE); } catch { await this.clearErrors(); }
    return out;
  }

  async clearErrors() {
    try { await this.dap.writeAbort(STICKY); } catch { /* probe gone */ }
    this.select = -1;
  }
  async setup() {
    if (this.csw !== CSW_32_INC) await this.writeAP(this.ap, AP.CSW, CSW_32_INC);
  }
  async faulted(addr, e) {
    await this.clearErrors();
    if (e instanceof DapError && e.ack === ACK.FAULT) return new BusFault(addr);
    if (e instanceof DapError && e.ack === ACK.NONE) return new NoAnswer("The chip stopped answering on SWD (a loose wire, or it was unplugged).");
    return e;
  }

  async read32(addr) {
    try {
      await this.setup();
      await this.writeAP(this.ap, AP.TAR, addr);
      await this.selectAp(this.ap, AP.DRW);
      return (await this.dap.transfer([{ ap: true, read: true, reg: AP.DRW }]))[0];
    } catch (e) { throw await this.faulted(addr, e); }
  }
  // null when the address does not answer (no such register / locked)
  async tryRead32(addr) {
    try { return await this.read32(addr); } catch (e) { if (e instanceof BusFault) return null; throw e; }
  }
  async read16(addr) { const w = await this.read32(addr & ~3); return (addr & 2 ? w >>> 16 : w) & 0xffff; }

  // words 32-bit words from addr (4-byte aligned), as a Uint8Array
  async readBytes(addr, len, progress = () => {}) {
    const out = new Uint8Array(len);
    await this.setup();
    for (let off = 0; off < len;) {
      const a = addr + off;
      const n = Math.min(len - off, 0x400 - (a & 0x3ff));          // stay inside one 1 KB TAR page
      let words;
      try {
        await this.writeAP(this.ap, AP.TAR, a);
        await this.selectAp(this.ap, AP.DRW);
        words = await this.dap.transferBlock(true, AP.DRW, { read: n / 4 });
        // a fault on the last posted read only shows in CTRL/STAT
        const cs = await this.readDP(DP.CTRL_STAT);
        if (cs & 0x20) throw new DapError("sticky", ACK.FAULT);
      } catch (e) { throw await this.faulted(a, e); }
      for (let k = 0; k < words.length; k++) { const w = words[k]; out[off + 4 * k] = w & 255; out[off + 4 * k + 1] = (w >>> 8) & 255; out[off + 4 * k + 2] = (w >>> 16) & 255; out[off + 4 * k + 3] = w >>> 24; }
      off += n;
      progress(off / len);
    }
    return out;
  }

  async write32(addr, value) {
    this.guard?.check(addr, [value >>> 0]);
    try {
      await this.setup();
      await this.writeAP(this.ap, AP.TAR, addr);
      await this.selectAp(this.ap, AP.DRW);
      await this.dap.transfer([{ ap: true, reg: AP.DRW, value: value >>> 0 }]);
    } catch (e) { throw await this.faulted(addr, e); }
  }
  // bytes (length a multiple of 4) at addr, split at 1 KB
  async writeBytes(addr, bytes) {
    const words = [];
    for (let i = 0; i < bytes.length; i += 4) words.push((bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0);
    this.guard?.check(addr, words);
    await this.setup();
    for (let k = 0; k < words.length;) {
      const a = addr + 4 * k;
      const n = Math.min(words.length - k, (0x400 - (a & 0x3ff)) / 4);
      try {
        await this.writeAP(this.ap, AP.TAR, a);
        await this.selectAp(this.ap, AP.DRW);
        await this.dap.transferBlock(true, AP.DRW, { write: words.slice(k, k + n) });
      } catch (e) { throw await this.faulted(a, e); }
      k += n;
    }
  }
}
