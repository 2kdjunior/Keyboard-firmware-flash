// A pretend debug probe (Raspberry Pi Debug Probe, CMSIS-DAP v2 over WebUSB or
// v1 over WebHID) wired to a pretend keyboard chip, for tests and for trying
// the Debug probe screens without hardware. Speaks real CMSIS-DAP packets
// (DAP_Info, Connect, SWJ_Sequence, Transfer, TransferBlock, WriteABORT ...)
// and a real SW-DP / AHB-AP: SELECT, CTRL/STAT power-up, sticky errors, TAR
// auto-increment that wraps at 1 KB. Behind it, a chip with its flash
// controller (ST F4 or Artery), debug registers and ID registers.
//
// Chips: "stm32f405" (MadLions V1 layout, open), "apm32f405" (same, Geehy
// ROM), "at32f405" (RongYuan layout, open), "rdp1" (STM32F405, read
// protection level 1), "rdp2" (level 2: SWD never answers), "rdp2-visible"
// (unit tests: OPTCR shows 0xCC), "clone" (ST IDCODE, Artery flash
// controller and ROM), "silent" (wrong wires), "gd32f4" (GigaDevice ROM text).
// More: "stm32f401" (512 KB, open), "gd32f303", "n32g435", "n32h488" (stock
// behind a maker's bootloader, open), each also with "-locked".
// Every write that reaches an option-byte / USD register or a mass erase is
// logged as ["option-bytes-write"] / ["mass-erase"], so tests can prove none
// happened.

import { STUB, STUB_AT } from "./probe/flash/n32h.mjs";

const rng = (seed) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 24);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const utf16 = (s) => [...s].flatMap((c) => [c.charCodeAt(0), 0]);

const CHIPS = {
  stm32f405: { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10076413, cpuid: 0x410fc241, rom: { cont: 0, id: 0x20, part: 0x413 }, romText: ["STM32  BOOTLOADER", utf16("STMicroelectronics")], kb: 1024, uid: [0x0033002e, 0x3138510b, 0x37363834], layout: "v1", rdp: 0xaa },
  apm32f405: { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10076413, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [utf16("Geehy"), "APM32F4xx DFU"], kb: 1024, uid: [0x0048002a, 0x3233510e, 0x30333937], layout: "v1", rdp: 0xaa },
  gd32f4: { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10076419, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [utf16("GigaDevice"), "GD32 DFU"], kb: 1024, uid: [0x11223344, 0x55667788, 0x99aabbcc], layout: "plain", rdp: 0xaa },
  at32f405: { family: "artery", dpidr: 0x1ba01477, idcode: 0x700d0000 /* pretend: not a real AT32F405 PID */, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [utf16("Artery-Tech DFU in FS Mode"), "AT32"], kb: 256, uid: [0x5a3c0f12, 0x004e7731, 0x1d2c3b4a], layout: "rongyuan", fap: false },
  rdp1: { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10076413, cpuid: 0x410fc241, rom: { cont: 0, id: 0x20, part: 0x413 }, romText: ["STM32  BOOTLOADER"], kb: 1024, uid: [0x00010203, 0x04050607, 0x08090a0b], layout: "v1", rdp: 0x55 },
  "rdp2-visible": { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10076413, cpuid: 0x410fc241, rom: { cont: 0, id: 0x20, part: 0x413 }, romText: ["STM32  BOOTLOADER"], kb: 1024, uid: [1, 2, 3], layout: "v1", rdp: 0xcc },
  rdp2: { silent: true },
  silent: { silent: true },
  clone: { family: "artery-regs", dpidr: 0x2ba01477, idcode: 0x10076413, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [utf16("Artery-Tech DFU"), "AT32"], kb: 256, uid: [7, 8, 9], layout: "rongyuan", fap: false },
  stm32f401: { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10010433, cpuid: 0x410fc241, rom: { cont: 0, id: 0x20, part: 0x433 }, romText: ["STM32  BOOTLOADER"], kb: 512, uid: [0x00340021, 0x32315108, 0x35363334], layout: "boot4000", rdp: 0xaa },
  "stm32f401-locked": { family: "stf4", dpidr: 0x2ba01477, idcode: 0x10010433, cpuid: 0x410fc241, rom: { cont: 0, id: 0x20, part: 0x433 }, romText: ["STM32  BOOTLOADER"], kb: 512, uid: [0x00340021, 0x32315108, 0x35363335], layout: "boot4000", rdp: 0 },
  gd32f303: { family: "gd32f3", dpidr: 0x2ba01477, idcode: 0x13030414, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [], kb: 256, uid: [0x31343334, 0x0f3a2b1c, 0x55aa1122], layout: "boot4000" },
  n32g435: { family: "n32g43", dpidr: 0x2ba01477, idcode: 0x30544300, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [], kb: 128, uid: [0x4e333247, 0x01020304, 0x05060708], layout: "boot4000" },
  n32h488: { family: "n32h48", dpidr: 0x2ba01477, idcode: null, cpuid: 0x410fc241, rom: { cont: 4, id: 0x3b, part: 0x4c4 }, romText: [], kb: 512, uid: [0x4e333248, 0x11121314, 0x15161718], layout: "boot8000" },
};
for (const k of ["gd32f303", "n32g435", "n32h488"]) CHIPS[k + "-locked"] = { ...CHIPS[k], locked: true, uid: CHIPS[k].uid.map((x) => x ^ 1) };

function makeFlash(spec) {
  const mem = new Uint8Array(spec.kb * 1024).fill(0xff);
  const r = rng(0x5eed + spec.kb);
  const w32 = (o, v) => { mem[o] = v & 255; mem[o + 1] = (v >>> 8) & 255; mem[o + 2] = (v >>> 16) & 255; mem[o + 3] = v >>> 24; };
  if (spec.layout === "v1") {
    for (let i = 0; i < 0x6000; i++) mem[i] = r();                 // MadLions bootloader
    for (let i = 0x4000; i < 0x10000; i++) mem[i] = r();           // stock settings, sectors 1-3
    for (let i = 0x20000; i < 0x20000 + 150 * 1024; i++) mem[i] = r();  // stock program
    w32(0, 0x20020000); w32(4, 0x08000201);
    w32(0x20000, 0x2001fff0); w32(0x20004, 0x08020201);
    mem.set([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40, 0x3b, 0x37, 0x5c, 0x10, 0x00, 0x01, 0x01, 0x02, 0x03, 0x01], 0x24000);
  } else if (spec.layout === "rongyuan") {
    for (let i = 0; i < 0x30000; i++) mem[i] = r();
    w32(0, 0x20018000); w32(4, 0x08000101);
    mem.set(ascii("AT32F405 8KMKB"), 0x5000);
  } else if (spec.layout.startsWith("boot")) {
    // The maker's bootloader, then its program: vectors, some code (the
    // restart into the updater as a word in RAM), its settings page
    const at = parseInt(spec.layout.slice(4), 16);
    for (let i = 0; i < at - 0x400; i++) mem[i] = r();
    for (let i = at; i < at + 0x14000; i++) mem[i] = r();
    for (const base of [0, at]) { w32(base, 0x20005000); for (let k = 1; k < 16; k++) w32(base + 4 * k, 0x08000000 + base + 0x201 + (k > 1 ? 0x10 : 0)); w32(base + 0x200, 0xe7fee7fe); w32(base + 0x210, 0xe7fee7fe); }
    for (let i = spec.kb * 1024 - 0x2000; i < spec.kb * 1024 - 0x1800; i++) mem[i] = r();
  } else {
    for (let i = 0; i < 0x40000; i++) mem[i] = r();
    w32(0, 0x20020000); w32(4, 0x08000201);
  }
  return mem;
}

export class Fault extends Error {}

// The chip behind the SWD pins
export function fakeChip(name = "stm32f405", { flash = null, noisy = false } = {}) {
  const spec = CHIPS[name];
  if (!spec) throw new Error("no such pretend chip " + name);
  const log = [];
  if (spec.silent) return { name, silent: true, log };
  if (["gd32f3", "n32g43", "n32h48"].includes(spec.family)) return fakePageChip(name, spec, { flash, noisy, log });
  const mem = flash ? Uint8Array.from(flash) : makeFlash(spec);
  const BASE = 0x08000000, size = mem.length;
  const artery = spec.family === "artery" || spec.family === "artery-regs";
  const st = { halted: false, resetSt: false, demcr: 0, readCount: 0, busy: 0 };
  // flash controller state
  const fc = { locked: true, keyStep: 0, sr: 0, cr: artery ? 0x80 : 0x80000000, addr: 0, broken: false };
  const resetFc = () => { fc.locked = true; fc.keyStep = 0; fc.sr = 0; fc.cr = artery ? 0x80 : 0x80000000; };
  const locked = () => (spec.rdp !== undefined && spec.rdp !== 0xaa) || spec.fap;
  const rd = (o) => (mem[o] | (mem[o + 1] << 8) | (mem[o + 2] << 16) | (mem[o + 3] << 24)) >>> 0;
  const rom = new Uint8Array(0x7800).fill(0xff);
  let at = 0x100;
  for (const t of spec.romText) { const b = typeof t === "string" ? ascii(t) : t; rom.set(b, at); at += b.length + 16; }
  const uidAddr = spec.family === "stf4" ? 0x1fff7a10 : 0x1ffff7e8;
  const kbAddr = spec.family === "stf4" ? 0x1fff7a20 : 0x1ffff7e0;
  const romTable = (() => {
    const { cont, id, part } = spec.rom;
    return { 0xfd0: cont, 0xfe0: part & 255, 0xfe4: ((id & 15) << 4) | (part >> 8), 0xfe8: ((id >> 4) & 7) | 8, 0xfec: 0, 0xff0: 0x0d, 0xff4: 0x10, 0xff8: 0x05, 0xffc: 0xb1 };
  })();
  const sectorOf = (n) => { let a = 0; for (let i = 0; i < n; i++) a += i < 4 ? 0x4000 : i === 4 ? 0x10000 : 0x20000; return { addr: a, size: n < 4 ? 0x4000 : n === 4 ? 0x10000 : 0x20000 }; };

  function read32(addr) {
    addr >>>= 0;
    if (addr >= BASE && addr < BASE + size) {
      if (locked()) throw new Fault("locked");
      let v = rd(addr - BASE);
      if (noisy && addr === BASE + 0x100) v ^= (st.readCount++ & 1);   // a flaky wire on one word
      return v;
    }
    if (addr >= 0x1fff0000 && addr < 0x1fff7800) { const o = addr - 0x1fff0000; return (rom[o] | (rom[o + 1] << 8) | (rom[o + 2] << 16) | (rom[o + 3] << 24)) >>> 0; }
    if (addr >= uidAddr && addr < uidAddr + 12) return spec.uid[(addr - uidAddr) >> 2] >>> 0;
    if (addr === kbAddr) return spec.family === "stf4" ? (spec.kb << 16) | 0xffff : 0xffff0000 | spec.kb;
    if (spec.family === "stf4" && addr >= 0x1fff7800 && addr < 0x1fff7a10) return 0xffffffff;   // OTP
    if (spec.family === "stf4" && addr === 0x1fffc000) return (spec.rdp << 8) | 0xed | 0xaa550000;
    if (artery && addr >= 0x1ffff800 && addr < 0x1ffff830) return 0x00ff5aa5;
    if (addr === 0xe000ed00) return spec.cpuid;
    if (addr === 0xe000edf0) { const v = 1 | (st.halted ? 1 << 17 : 0) | (st.resetSt ? 1 << 25 : 0); st.resetSt = false; return v; }
    if (addr === 0xe000edfc) return st.demcr;
    if (addr === 0xe0042000) return spec.idcode;
    if (addr === 0xe0042004 || addr === 0xe0042008) return 0;
    if (addr >= 0xe00ff000 && addr < 0xe0100000) return romTable[addr - 0xe00ff000] ?? 0;
    if (artery) {
      switch (addr) {
        case 0x40023800: return 0x00008303;                 // CRM_CTRL: HICKEN, HICKSTBL
        case 0x40023c00: return 0x00000035;
        case 0x40023c0c: { const busy = st.busy > 0 ? (st.busy--, 1) : 0; return fc.sr | busy; }
        case 0x40023c10: return fc.cr;
        case 0x40023c14: return fc.addr;
        case 0x40023c1c: return (spec.fap ? 2 : 0) | (0xff << 10);
        case 0x40023c20: return 0xffffffff;
        case 0x40023c24: return 0;
      }
    } else {
      switch (addr) {
        case 0x40023c00: return 0x00000705;
        case 0x40023c0c: return fc.sr | (st.busy > 0 ? (st.busy--, 1 << 16) : 0);
        case 0x40023c10: return fc.cr >>> 0;
        case 0x40023c14: return (0x0fff00ed | (spec.rdp << 8)) >>> 0;
        case 0x40023800: return 0x00000083;
      }
    }
    throw new Fault("nothing at " + addr.toString(16));
  }

  function write32(addr, v) {
    addr >>>= 0; v >>>= 0;
    log.push(["w", addr, v]);
    if (addr >= BASE && addr < BASE + size) {
      const o = addr - BASE;
      const prog = artery ? !fc.locked && (fc.cr & 1) : !fc.locked && (fc.cr & 1) && ((fc.cr >>> 8) & 3) === 2;
      if (locked()) { fc.sr |= artery ? 0x10 : 0x10; log.push(["flash-write-locked", addr]); return; }
      if (!prog) { fc.sr |= artery ? 0x04 : 0x80; log.push(["stray-flash-write", addr]); return; }
      if (rd(o) !== 0xffffffff) log.push(["write-unerased", addr]);
      const now = rd(o) & v;
      mem[o] = now & 255; mem[o + 1] = (now >>> 8) & 255; mem[o + 2] = (now >>> 16) & 255; mem[o + 3] = now >>> 24;
      return;
    }
    if (addr >= 0x1fff0000 && addr < 0x20000000) { log.push(["option-bytes-write", addr]); throw new Fault("rom"); }
    if (addr === 0xe000edf0) {
      if ((v >>> 16) !== 0xa05f) return;
      st.halted = !!(v & 2);   // C_HALT; C_DEBUGEN alone resumes
      return;
    }
    if (addr === 0xe000edfc) { st.demcr = v; return; }
    if (addr === 0xe000ed0c) {
      if (v === 0x05fa0004) { log.push(["reset"]); resetFc(); st.halted = !!(st.demcr & 1); st.resetSt = true; }
      return;
    }
    if (addr === 0xe0042004 || addr === 0xe0042008) return;
    const keys = (val) => {
      if (fc.keyStep === 0 && val === 0x45670123) fc.keyStep = 1;
      else if (fc.keyStep === 1 && val === 0xcdef89ab) { fc.keyStep = 0; fc.locked = false; fc.cr = artery ? fc.cr & ~0x80 : fc.cr & 0x7fffffff; }
      else { fc.keyStep = 0; fc.broken = true; log.push(["bad-key", val]); }
    };
    if (artery) {
      switch (addr) {
        case 0x40023c04: return keys(v);
        case 0x40023c08: log.push(["option-bytes-write", "USD_UNLOCK"]); return;
        case 0x40023c0c: fc.sr &= ~(v & 0x34); return;
        case 0x40023c14: fc.addr = v; return;
        case 0x40023c10: {
          if (v & 0x80) { fc.cr = 0x80; fc.locked = true; return; }
          if (fc.locked) return;
          if (v & 0x30 || v & 0x200) { log.push(["option-bytes-write", "CTRL " + v.toString(16)]); return; }
          if ((v & 4) && (v & 0x40)) { log.push(["mass-erase"]); mem.fill(0xff); st.busy = 3; return; }
          if ((v & 2) && (v & 0x40)) {
            const o = fc.addr - BASE;
            if (o < 0 || o >= size || o % 2048) { fc.sr |= 0x04; return; }
            if (locked()) { fc.sr |= 0x10; return; }
            mem.fill(0xff, o, o + 2048); log.push(["erase", fc.addr]); st.busy = 2; fc.sr |= 0x20; fc.cr = v & ~0x40; return;
          }
          fc.cr = v; return;
        }
        case 0x40023800: log.push(["crm", v]); return;
      }
    } else {
      switch (addr) {
        case 0x40023c04: return keys(v);
        case 0x40023c08: log.push(["option-bytes-write", "OPTKEYR"]); return;
        case 0x40023c0c: fc.sr &= ~(v & 0xf3); return;
        case 0x40023c14: log.push(["option-bytes-write", "OPTCR"]); return;
        case 0x40023c10: {
          if (fc.locked) return;
          if (v & 0x80000000) { fc.cr = 0x80000000; fc.locked = true; return; }
          if ((v & ((1 << 2) | (1 << 15))) && (v & 0x10000)) { log.push(["mass-erase"]); mem.fill(0xff); st.busy = 5; return; }
          if ((v & 2) && (v & 0x10000)) {
            const n = (v >>> 3) & 15, s = sectorOf(n);
            if (locked()) { fc.sr |= 0x10; return; }
            if (s.addr + s.size > size) { fc.sr |= 0x80; return; }
            mem.fill(0xff, s.addr, s.addr + s.size); log.push(["erase", n]); st.busy = 3; fc.cr = v & ~0x10000; return;
          }
          fc.cr = v; return;
        }
      }
    }
    throw new Fault("no register at " + addr.toString(16));
  }
  return { name, spec, mem, log, read32, write32, state: st, get halted() { return st.halted; } };
}

// GD32F303, N32G43x (F1-type flash controller, words) and N32H48x (8 bytes by
// one store, only from code in RAM: the pretend chip runs exactly the routine
// of app/probe/flash/n32h.mjs, whose code app/tests/n32h_stub_check.py runs for
// real)
function fakePageChip(name, spec, { flash, noisy, log }) {
  const nh = spec.family === "n32h48", mem = flash ? Uint8Array.from(flash) : makeFlash(spec);
  const BASE = 0x08000000, size = mem.length, PAGE = nh ? 0x2000 : 0x800, FR = 0x40022000;
  const ram = new Uint8Array(0x10000), regs = {};
  const st = { halted: false, resetSt: false, demcr: 0, reads: 0, busy: 0, dcrdr: 0 };
  const fc = { locked: true, step: 0, sr: 0, cr: 0, addr: 0 };
  const g32 = (m, o) => (m[o] | (m[o + 1] << 8) | (m[o + 2] << 16) | (m[o + 3] << 24)) >>> 0;
  const p32 = (m, o, v) => { m[o] = v & 255; m[o + 1] = (v >>> 8) & 255; m[o + 2] = (v >>> 16) & 255; m[o + 3] = v >>> 24; };
  const table = { 0xfd0: 4, 0xfe0: 0xc4, 0xfe4: 0xb4, 0xfe8: 0x0b, 0xfec: 0, 0xff0: 0x0d, 0xff4: 0x10, 0xff8: 0x05, 0xffc: 0xb1 };
  const uidAt = { gd32f3: 0x1ffff7e8, n32g43: 0x1ffff7f0, n32h48: 0x1fffc740 }[spec.family];
  const LOCK = nh ? 1 : 0x80;
  const off = nh ? { ctl: 4, sr: 8, addr: 0xc, key: 0x10, optkey: 0x14 } : { key: 4, optkey: 8, sr: 0xc, ctl: 0x10, addr: 0x14 };

  function read32(a) {
    a >>>= 0;
    if (a >= BASE && a < BASE + size) {
      if (spec.locked) throw new Fault("locked");
      return (g32(mem, a - BASE) ^ (noisy && a === BASE + 0x100 ? st.reads++ & 1 : 0)) >>> 0;
    }
    if (a >= 0x20000000 && a < 0x20010000) return g32(ram, a - 0x20000000);
    if (a >= uidAt && a < uidAt + 12) return spec.uid[(a - uidAt) >> 2] >>> 0;
    if (spec.family === "gd32f3" && a === 0x1ffff7e0) return (0x00300000 | spec.kb) >>> 0;
    if (a === 0xe000ed00) return spec.cpuid;
    if (a === 0xe000edf0) { const v = 1 | (1 << 16) | (st.halted ? 1 << 17 : 0) | (st.resetSt ? 1 << 25 : 0); st.resetSt = false; return v; }
    if (a === 0xe000edfc) return st.demcr;
    if (a === 0xe0042000 && spec.idcode !== null) return spec.idcode;
    if (a >= 0xe00ff000 && a < 0xe0100000) return table[a - 0xe00ff000] ?? 0;
    if (a === FR + off.ctl) return (fc.cr | (fc.locked ? LOCK : 0)) >>> 0;
    if (a === FR + off.sr) return fc.sr | (st.busy > 0 ? (st.busy--, nh ? 2 : 1) : 0);
    if (a === FR + off.addr) return fc.addr;
    if (!nh && a === FR + 0x1c) return spec.locked ? 0x03fffffe : 0x03fffffc;
    throw new Fault("nothing at " + a.toString(16));
  }
  function store(a, words) {
    const o = a - BASE;
    if (spec.locked || fc.locked || !(fc.cr & (nh ? 2 : 1))) { fc.sr |= 4; log.push(["stray-flash-write", a]); return; }
    words.forEach((v, i) => { if (g32(mem, o + 4 * i) !== 0xffffffff) { fc.sr |= 4; log.push(["write-unerased", a]); } else p32(mem, o + 4 * i, v); });
  }
  function routine() {
    if (!STUB.every((w, i) => g32(ram, STUB_AT - 0x20000000 + 4 * i) === w)) { log.push(["unknown-code"]); return; }
    log.push(["routine", regs[0], regs[2] * 8]);
    for (let k = 0; k < regs[2]; k++) {
      fc.cr |= 2;
      const from = regs[1] - 0x20000000 + 8 * k;
      store(regs[0] + 8 * k, [g32(ram, from), g32(ram, from + 4)]);
      fc.cr &= ~2;
      if (fc.sr & 0x1003c) break;
    }
    st.halted = true;
  }
  function write32(a, v) {
    a >>>= 0; v >>>= 0;
    log.push(["w", a, v]);
    if (a >= BASE && a < BASE + size) { if (nh) { fc.sr |= 4; log.push(["half-write", a]); } else store(a, [v]); return; }
    if (a >= 0x20000000 && a < 0x20010000) return p32(ram, a - 0x20000000, v);
    if (a >= 0x1fff0000 && a < 0x20000000) { log.push(["option-bytes-write", a]); throw new Fault("rom"); }
    if (a === 0xe000edf0) { if (v >>> 16 !== 0xa05f) return; const run = st.halted && !(v & 2); st.halted = !!(v & 2); if (run && nh && regs[15] === STUB_AT) { routine(); regs[15] = 0; } return; }
    if (a === 0xe000edf8) { st.dcrdr = v; return; }
    if (a === 0xe000edf4) { if (st.halted) regs[v & 0x7f] = st.dcrdr; return; }
    if (a === 0xe000edfc) { st.demcr = v; return; }
    if (a === 0xe000ed0c) { if (v === 0x05fa0004) { log.push(["reset"]); fc.locked = true; fc.cr = fc.sr = fc.step = 0; st.halted = !!(st.demcr & 1); st.resetSt = true; } return; }
    if (a === FR + off.key) { if (!fc.step && v === 0x45670123) fc.step = 1; else if (fc.step && v === 0xcdef89ab) { fc.step = 0; fc.locked = false; } else log.push(["bad-key", v]); return; }
    if (a === FR + off.optkey || (!nh && a === FR + 0x1c)) { log.push(["option-bytes-write", a]); return; }
    if (a === FR + off.sr) { fc.sr &= ~v; return; }
    if (a === FR + off.addr) { fc.addr = v; return; }
    if (a === FR + off.ctl) {
      if (fc.locked) return;
      if (v & LOCK) { fc.locked = true; fc.cr = 0; return; }
      if (v & (nh ? 0x3e8 : 0x230)) { log.push(["option-bytes-write", v]); return; }
      const start = nh ? 0x10 : 0x40;
      if (!nh && v & 4) { log.push(["mass-erase"]); mem.fill(0xff); return; }
      if (v & start && v & (nh ? 4 : 2)) { const o = fc.addr - BASE; if (o < 0 || o >= size) { fc.sr |= 4; return; } const p = o - (o % PAGE); mem.fill(0xff, p, p + PAGE); log.push(["erase", BASE + p]); st.busy = 2; }
      fc.cr = v & ~start;
      return;
    }
    throw new Fault("no register at " + a.toString(16));
  }
  return { name, spec, mem, log, read32, write32, state: st, get halted() { return st.halted; } };
}

// The probe: CMSIS-DAP packets in, packets out
export function fakeDap(chip, { packetSize = 64 } = {}) {
  const dp = { swd: false, ones: 0, sawSwitch: false, select: 0, ctrl: 0, sticky: 0, rdbuff: 0 };
  const ap = { csw: 0, tar: 0 };
  const log = [];
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const p32 = (a, v) => a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
  const str = (s) => [s.length + 1, ...ascii(s), 0];

  // one SWD transaction: [ack, value]
  function access(req, value) {
    if (!dp.swd || chip.silent) return [7, 0];
    const isAp = req & 1, read = req & 2, a = req & 0xc;
    if (!isAp) {
      if (read) {
        if (a === 0x0) return [1, 0];   // replaced below
        if (a === 0x4) return [1, dp.ctrl | dp.sticky | ((dp.ctrl & 0x50000000) << 1)];
        if (a === 0xc) return dp.sticky & 0x20 ? [4, 0] : [1, dp.rdbuff];
        return [1, 0];
      }
      if (a === 0x0) { if (value & 0x04) dp.sticky &= ~0x20; if (value & 0x02) dp.sticky &= ~0x10; return [1, 0]; }
      if (a === 0x4) { dp.ctrl = value & 0xf0000000; return [1, 0]; }
      if (a === 0x8) { dp.select = value; return [1, 0]; }
      return [1, 0];
    }
    if (dp.sticky & 0x20) return [4, 0];
    if ((dp.ctrl & 0x10000000) === 0) return [4, 0];   // debug domain not powered
    const apsel = dp.select >>> 24, reg = (dp.select & 0xf0) | a;
    if (apsel !== 0) return read ? [1, 0] : [1, 0];
    if (reg === 0xfc) return [1, read ? 0x24770011 : 0];
    if (reg === 0xf8) return [1, read ? 0xe00ff003 : 0];
    if (reg === 0x00) { if (!read) ap.csw = value; return [1, ap.csw]; }
    if (reg === 0x04) { if (!read) ap.tar = value >>> 0; return [1, ap.tar]; }
    if (reg === 0x0c) {
      try {
        let v = 0;
        if (read) v = chip.read32(ap.tar); else chip.write32(ap.tar, value);
        if ((ap.csw & 0x30) === 0x10) ap.tar = ((ap.tar & ~0x3ff) | ((ap.tar + 4) & 0x3ff)) >>> 0;
        dp.rdbuff = v;
        return [1, v];
      } catch (e) {
        if (!(e instanceof Fault)) throw e;
        dp.sticky |= 0x20; log.push(["fault", ap.tar]);
        return [4, 0];
      }
    }
    return [1, 0];
  }

  function handle(q) {
    const c = q[0];
    switch (c) {
      case 0x00: {
        const id = q[1];
        const t = { 1: "Raspberry Pi", 2: "Debug Probe (CMSIS-DAP)", 3: "E6614C311B5F2A2B", 4: "2.1.0", 9: "2.2.1" }[id];
        if (t) return [0, ...str(t)];
        if (id === 0xf0) return [0, 1, 0x01];
        if (id === 0xfe) return [0, 1, 1];
        if (id === 0xff) return [0, 2, packetSize & 255, packetSize >> 8];
        return [0, 0];
      }
      case 0x02: return [2, q[1] === 2 ? 0 : 1];
      case 0x03: dp.swd = false; return [3, 0];
      case 0x04: case 0x11: case 0x13: return [c, 0];
      case 0x08: { const v = u32(q, 2); if (v & 0x04) dp.sticky &= ~0x20; if (v & 0x02) dp.sticky &= ~0x10; return [8, 0]; }
      case 0x0a: return [0x0a, 0, 0];
      case 0x10: return [0x10, 0x83];
      case 0x12: {
        const bits = q[1] || 256, bytes = q.slice(2, 2 + Math.ceil(bits / 8));
        const allOnes = bytes.every((b, i) => b === 0xff || (i === bytes.length - 1 && bits % 8 && (b | (0xff << (bits % 8))) === 0xff));
        if (allOnes && bits >= 50) { if (dp.sawSwitch) { dp.swd = true; dp.sawSwitch = false; } dp.ones = bits; }
        else if (bits === 16 && bytes[0] === 0x9e && bytes[1] === 0xe7 && dp.ones >= 50) dp.sawSwitch = true;
        else if (!allOnes) dp.ones = 0;
        log.push(["seq", bits]);
        return [0x12, 0];
      }
      case 0x05: {
        const n = q[2];
        let i = 3, done = 0, ack = 1;
        const data = [];
        for (; done < n; done++) {
          const req = q[i++];
          const v = req & 2 ? 0 : u32(q, i);
          if (!(req & 2)) i += 4;
          let r = access(req, v);
          if (!(req & 1) && (req & 2) && (req & 0xc) === 0 && r[0] === 1) r = [1, chip.spec.dpidr];
          ack = r[0];
          if (ack !== 1) break;
          if (req & 2) p32(data, r[1]);
        }
        return [5, done, ack, ...data];
      }
      case 0x06: {
        const n = q[2] | (q[3] << 8), req = q[4];
        const data = [];
        let done = 0, ack = 1;
        for (; done < n; done++) {
          const r = access(req, req & 2 ? 0 : u32(q, 5 + 4 * done));
          ack = r[0];
          if (ack !== 1) break;
          if (req & 2) p32(data, r[1]);
        }
        return [6, done & 255, done >> 8, ack, ...data];
      }
    }
    return [0xff];
  }
  return {
    log, dp,
    exchange(bytes) {
      const r = handle(bytes);
      if (r.length > packetSize) throw new Error(`reply of ${r.length} bytes does not fit a ${packetSize}-byte packet`);
      return Uint8Array.from(r);
    },
  };
}

// WebUSB (CMSIS-DAP v2) or WebHID (v1) device wrapping a fake probe + chip
export function fakeProbe({ chip = "stm32f405", via = "usb", flash = null, noisy = false, packetSize = 64 } = {}) {
  const target = typeof chip === "string" ? fakeChip(chip, { flash, noisy }) : chip;
  const dap = fakeDap(target, { packetSize });
  if (via === "hid") {
    const ls = [];
    return {
      vendorId: 0xc251, productId: 0xf001, productName: "Generic CMSIS-DAP", opened: false, chip: target, dap,
      collections: [{ usagePage: 0xff00, usage: 1 }],
      async open() { this.opened = true; }, async close() { this.opened = false; },
      addEventListener(t, f) { if (t === "inputreport") ls.push(f); },
      removeEventListener(t, f) { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); },
      async sendReport(id, data) {
        if (!this.opened) throw new Error("not open");
        const r = new Uint8Array(64);
        r.set(dap.exchange(new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength)).subarray(0, 64));
        Promise.resolve().then(() => ls.forEach((f) => f({ data: new DataView(r.buffer), reportId: 0 })));
      },
    };
  }
  let pending = null;
  return {
    vendorId: 0x2e8a, productId: 0x000c, productName: "Debug Probe (CMSIS-DAP)", opened: false, configuration: null, chip: target, dap,
    async open() { this.opened = true; }, async close() { this.opened = false; },
    async selectConfiguration() {
      this.configuration = { interfaces: [
        { interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 0xff, interfaceName: "CMSIS-DAP v2 Interface", endpoints: [
          { endpointNumber: 4, direction: "out", type: "bulk", packetSize: 64 }, { endpointNumber: 5, direction: "in", type: "bulk", packetSize: 64 }] }] },
        { interfaceNumber: 1, alternates: [{ alternateSetting: 0, interfaceClass: 0x02, interfaceName: "CDC", endpoints: [] }] },
      ] };
    },
    async claimInterface() {}, async releaseInterface() {}, async selectAlternateInterface() {},
    async transferOut(ep, data) {
      if (!this.opened) throw new Error("not open");
      pending = dap.exchange(new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength));
      return { status: "ok", bytesWritten: data.byteLength };
    },
    async transferIn(ep, len) {
      const r = pending || new Uint8Array(0); pending = null;
      return { status: "ok", data: new DataView(r.buffer, 0, Math.min(len, r.length)) };
    },
  };
}
