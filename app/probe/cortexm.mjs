// Cortex-M debug registers (ARMv7-M / ARMv8-M architecture manuals): halt,
// resume, reset into halt, CPUID. Same steps as DAPjs src/processor/cortex-m.ts
// (Arm Limited, MIT licence) and OpenOCD's cortex_m.c.
export const REG = { CPUID: 0xe000ed00, AIRCR: 0xe000ed0c, DHCSR: 0xe000edf0, DEMCR: 0xe000edfc };
const DBGKEY = 0xa05f0000;
const C_DEBUGEN = 1, C_HALT = 2;
const S_HALT = 1 << 17, S_RESET_ST = 1 << 25;
const VC_CORERESET = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CortexM {
  constructor(adi) { this.adi = adi; }
  async cpuid() { return this.adi.read32(REG.CPUID); }
  async halted() { return !!((await this.adi.read32(REG.DHCSR)) & S_HALT); }
  async halt() {
    await this.adi.write32(REG.DHCSR, DBGKEY | C_DEBUGEN | C_HALT);
    for (let i = 0; i < 100; i++) { if (await this.halted()) return; await sleep(5); }
    throw new Error("The chip did not stop when asked.");
  }
  // Reset and stop at the first instruction: clocks and peripherals back to
  // their reset state, the stock firmware not run. Used before any flash write.
  async resetHalt() {
    await this.halt();
    const demcr = await this.adi.read32(REG.DEMCR);
    await this.adi.write32(REG.DEMCR, (demcr | VC_CORERESET) >>> 0);
    await this.adi.read32(REG.DHCSR);   // clears S_RESET_ST
    try { await this.adi.write32(REG.AIRCR, 0x05fa0004); } catch { /* the reset can eat the reply */ }
    for (let i = 0; i < 100; i++) {
      await sleep(5);
      let s;
      try { s = await this.adi.read32(REG.DHCSR); } catch { continue; }
      if (s & S_HALT) { await this.adi.write32(REG.DEMCR, demcr & ~VC_CORERESET); return; }
    }
    throw new Error("The chip did not come back after its reset.");
  }
  // Let it run again (after a write: reset so the new program starts)
  async resume() { await this.adi.write32(REG.DHCSR, DBGKEY | C_DEBUGEN); await this.adi.write32(REG.DHCSR, DBGKEY); }
  async reset() {
    const demcr = await this.adi.read32(REG.DEMCR);
    if (demcr & VC_CORERESET) await this.adi.write32(REG.DEMCR, demcr & ~VC_CORERESET);
    await this.adi.write32(REG.DHCSR, DBGKEY | C_DEBUGEN);
    try { await this.adi.write32(REG.AIRCR, 0x05fa0004); } catch { /* reset */ }
    await sleep(20);
    try { await this.adi.write32(REG.DHCSR, DBGKEY); } catch { /* debug released */ }
  }
}
