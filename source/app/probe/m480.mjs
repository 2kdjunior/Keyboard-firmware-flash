// Nuvoton M480 (Witmod "M484" keyboards) through a debug probe on the chip's
// ICE pads (ICE_DAT / ICE_CLK = SWD): identify the chip (read only), save the
// whole program memory (APROM) twice, install Soul M480, put the saved copy
// back. Round 5, "open the case once" (app/opencaseui.mjs, docs/NUVOTON.md).
//
// The M480 has no memory-mapped flash writes: every erase and write goes
// through its flash controller's ISP commands (FMC at 0x4000C000: ISPCTL,
// ISPADDR, ISPDAT, ISPCMD, ISPTRG), with the protected registers opened by
// the documented 0x59 / 0x16 / 0x88 sequence to SYS_REGLCTL. Register
// offsets, command numbers and bits from OpenNuvoton M480BSP (Apache-2.0):
// Library/Device/Nuvoton/M480/Include/fmc_reg.h, sys_reg.h, M480.h and
// Library/StdDriver/inc/fmc.h. Nothing was copied from it but these numbers.
//
// What this file never does (its own guard, createM480Guard below, checks
// every single memory write before it goes out, so a bug elsewhere cannot do
// it either):
//  - change the CONFIG words (CONFIG0 lock, boot select, data flash) or
//    write the LDROM or the SPROM: ISPCTL's CFGUEN, LDUEN and SPUEN bits are
//    never set, and an erase or a write at or above 0x00100000 is refused;
//  - a bank or chip erase (ISP commands 0x23, 0x25, 0x26), XOM or KPROM
//    commands, the vector remap: only READ (0x00), READ_UID (0x04), READ_CID
//    (0x0B), READ_DID (0x0C), PROGRAM (0x21) and PAGE_ERASE (0x22) go out;
//  - erase or write anything before a whole-APROM copy of THIS chip (by its
//    unique ID) was read twice and matched in this session, or outside the
//    range of the operation in progress;
//  - touch a locked chip (CONFIG0 LOCK = 0), a chip with execute-only (XOM)
//    regions, or a chip whose maker set the KPROM write lock.
//
// Untested on a real chip: checked against the pretend chip in
// app/fake_m480swd.mjs only (app/tests/opencase_m480_check.mjs).
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { UsbTransport, HidTransport } from "./transport.mjs";
import { Dap } from "./dap.mjs";
import { Adi, NoAnswer, BusFault } from "./adi.mjs";
import { CortexM } from "./cortexm.mjs";
import { decodeCpuid, hex8 } from "./chips.mjs";
import { same, sha256 } from "./backup.mjs";
import { partInfo, decodeConfig, checkSoul } from "../nuvoton.mjs";

export const SYS = { PDID: 0x40000000, REGLCTL: 0x40000100 };
export const CLK = { AHBCLK: 0x40000204, STATUS: 0x40000250 };
export const FMC = { ISPCTL: 0x4000c000, ISPADDR: 0x4000c004, ISPDAT: 0x4000c008, ISPCMD: 0x4000c00c, ISPTRG: 0x4000c010, DFBA: 0x4000c014, ISPSTS: 0x4000c040, KPKEYSTS: 0x4000c060, XOMSTS: 0x4000c0e0 };
export const ISPCMD = { READ: 0x00, READ_UID: 0x04, READ_CID: 0x0b, READ_DID: 0x0c, PROGRAM: 0x21, PAGE_ERASE: 0x22 };
export const ISPCTL = { ISPEN: 1 << 0, BS: 1 << 1, SPUEN: 1 << 2, APUEN: 1 << 3, CFGUEN: 1 << 4, LDUEN: 1 << 5, ISPFF: 1 << 6 };
export const LDROM_BASE = 0x00100000, CONFIG_BASE = 0x00300000, PAGE = 0x1000;
export const SOUL_END = 0x40000;   // Soul M480: image from 0, its own pages 0x34000..0x40000 (docs/NUVOTON.md)
const UNLOCK = [0x59, 0x16, 0x88];
const DEBUG = { DHCSR: 0xe000edf0, DEMCR: 0xe000edfc, AIRCR: 0xe000ed0c };
const READ_CMDS = new Set([ISPCMD.READ, ISPCMD.READ_UID, ISPCMD.READ_CID, ISPCMD.READ_DID]);
const WRITE_CMDS = new Set([ISPCMD.PROGRAM, ISPCMD.PAGE_ERASE]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const h = (v, n = 8) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(n, "0");

export class GuardError extends Error { constructor(m) { super(m); this.guard = true; } }

// The one place that decides whether a probe write may go to an M480
export function createM480Guard() {
  let chip = null;            // { uid, apromKB, bs, locked, writeLock }
  const copies = new Set();
  let op = null;              // { start, end, what }
  let cmd = null, addr = null;
  const log = [];
  const refuse = (t) => { log.push(["refused", t]); throw new GuardError(t); };

  function checkDebug(a, v) {
    if (a === DEBUG.DHCSR) return ((v & 0xffff0000) >>> 0) === 0xa05f0000 && (v & 0xfff0) === 0 || refuse("Only halt and resume go to the debug control register.");
    if (a === DEBUG.DEMCR) return (v & ~(1 | (1 << 24))) === 0 || refuse("Only the reset catch goes to DEMCR.");
    if (a === DEBUG.AIRCR) return v === 0x05fa0004 || refuse("Only a system reset goes to AIRCR.");
    return false;
  }
  function check(a, words) {
    a >>>= 0;
    if (words.length !== 1) refuse("Registers are written one at a time; the M480's flash is never written directly.");
    const v = words[0] >>> 0;
    if (chip?.locked) refuse("This chip is locked: nothing is written to it.");
    if (checkDebug(a, v)) return;
    switch (a) {
      case SYS.REGLCTL:
        if (UNLOCK.includes(v) || v === 0) return;
        return refuse("Only the documented unlock sequence goes to SYS_REGLCTL.");
      case FMC.ISPCTL: {
        if (v & (ISPCTL.CFGUEN | ISPCTL.LDUEN | ISPCTL.SPUEN)) refuse("Refused: CONFIG, LDROM and SPROM updates are never turned on.");
        if (v & ~(ISPCTL.ISPEN | ISPCTL.BS | ISPCTL.APUEN | ISPCTL.ISPFF)) refuse("A flash control bit this program never uses.");
        if (chip && (v & ISPCTL.BS) !== chip.bs) refuse("Refused: the boot select bit is never changed.");
        if ((v & ISPCTL.APUEN) && !op) refuse("Program memory updates are only turned on inside an operation.");
        return;
      }
      case FMC.ISPADDR: addr = v; return;
      case FMC.ISPDAT: return;
      case FMC.ISPCMD:
        if (!READ_CMDS.has(v) && !WRITE_CMDS.has(v)) refuse(`Refused: ISP command ${h(v, 2)}, which this program never sends (bank / chip erase, CONFIG, XOM and KPROM commands among them).`);
        cmd = v; return;
      case FMC.ISPTRG: {
        if (v !== 1) refuse("Only the start bit goes to ISPTRG.");
        if (cmd === null || addr === null) refuse("An ISP command with no command or address set.");
        if (READ_CMDS.has(cmd)) return;
        if (!chip) refuse("Nothing is written before the chip has been identified.");
        if (chip.writeLock) refuse("The maker set this chip's write lock (KPROM): nothing is written.");
        if (!copies.has(chip.uid)) refuse("Nothing is erased or written before a whole copy of this chip is saved.");
        if (addr >= LDROM_BASE) refuse(`Refused: ${cmd === ISPCMD.PAGE_ERASE ? "erasing" : "writing"} at ${h(addr)} (LDROM, SPROM or CONFIG: never).`);
        if (addr >= chip.apromKB * 1024) refuse(`Refused: ${h(addr)} is past this chip's program memory.`);
        if (cmd === ISPCMD.PAGE_ERASE && addr % PAGE) refuse("A page erase that is not on a page boundary.");
        if (!op || addr < op.start || addr + (cmd === ISPCMD.PAGE_ERASE ? PAGE : 4) > op.end) refuse(`Refused: ${h(addr)} is outside ${op ? op.what : "any operation"}.`);
        return;
      }
    }
    refuse(`Refused: a write to ${h(a)}, which no part of this program needs.`);
  }
  return {
    check, log,
    setChip(c) { chip = c ? { uid: c.uid, apromKB: c.apromKB, bs: c.bs, locked: !!c.locked, writeLock: !!c.writeLock } : null; op = null; cmd = null; addr = null; },
    addCopy(uid) { if (uid) copies.add(uid); },
    hasCopy(uid) { return copies.has(uid); },
    begin(start, end, what) {
      if (!chip) refuse("No chip.");
      if (!copies.has(chip.uid)) refuse("Nothing is written before a whole copy of this chip is saved.");
      if (start < 0 || end > chip.apromKB * 1024 || start >= end || start % PAGE || end % PAGE) refuse("That range is outside the chip's program memory.");
      op = { start, end, what };
    },
    end() { op = null; },
    get op() { return op; },
  };
}

// m480-<UID>-<KB>KB-<date>.bin: the UID is how a copy is matched to its chip
export function m480CopyName(card, when = new Date()) {
  return `m480-${card.uid}-${card.apromKB}KB-${when.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.bin`;
}
export function parseM480CopyName(name) {
  const m = /^m480-([0-9A-F]{24})-(\d+)KB-/.exec(String(name || ""));
  return m ? { uid: m[1], kb: +m[2] } : null;
}

export class M480ProbeSession {
  constructor(device) {
    this.device = device;
    this.transport = typeof device.sendReport === "function" ? new HidTransport(device) : new UsbTransport(device);
    this.guard = createM480Guard();
    this.card = null;
    this.copy = null;
  }
  async open() {
    await this.transport.open();
    this.dap = new Dap(this.transport);
    this.probe = { ...(await this.dap.hello()), kind: this.transport.kind };
    this.adi = new Adi(this.dap, { guard: this.guard });
    this.core = new CortexM(this.adi);
    return this.probe;
  }
  async close() { try { await this.dap?.disconnect(); } catch { /* gone */ } await this.transport.close(); }

  // --- the flash controller -------------------------------------------------
  async unlockRegs() {
    for (let i = 0; i < 3; i++) {
      if ((await this.adi.read32(SYS.REGLCTL)) & 1) return;
      for (const v of UNLOCK) await this.adi.write32(SYS.REGLCTL, v);
    }
    throw new Error("The chip's protected registers did not open. Nothing was written.");
  }
  async lockRegs() { try { await this.adi.write32(SYS.REGLCTL, 0); } catch { /* reported elsewhere */ } }
  async ispOn(apUpdate = false) {
    const c = await this.adi.read32(FMC.ISPCTL);
    this.bs = c & ISPCTL.BS;
    await this.adi.write32(FMC.ISPCTL, ISPCTL.ISPEN | this.bs | ISPCTL.ISPFF | (apUpdate ? ISPCTL.APUEN : 0));
  }
  async ispOff() { try { await this.adi.write32(FMC.ISPCTL, (this.bs ?? 0) | ISPCTL.ISPFF); } catch { /* reported elsewhere */ } }
  async isp(cmd, addr, data = 0, ms = 200) {
    await this.adi.write32(FMC.ISPCMD, cmd);
    await this.adi.write32(FMC.ISPADDR, addr);
    if (cmd === ISPCMD.PROGRAM) await this.adi.write32(FMC.ISPDAT, data);
    await this.adi.write32(FMC.ISPTRG, 1);
    const t0 = Date.now();
    while ((await this.adi.read32(FMC.ISPTRG)) & 1) {
      if (Date.now() - t0 > ms) throw new Error("The chip's flash controller stayed busy too long.");
      await sleep(1);
    }
    if ((await this.adi.read32(FMC.ISPCTL)) & ISPCTL.ISPFF) {
      try { await this.adi.write32(FMC.ISPCTL, ISPCTL.ISPEN | (this.bs ?? 0) | ISPCTL.ISPFF); } catch { /* the refusal below says it */ }
      throw new Error(`The chip's flash controller refused command ${h(cmd, 2)} at ${h(addr)} (ISPFF).`);
    }
    return this.adi.read32(FMC.ISPDAT);
  }
  // The first 512 bytes through ISP READ (address 0 may be remapped to the
  // LDROM by VECMAP), the rest straight off the bus
  async readFlash(start, len, progress = () => {}) {
    const out = new Uint8Array(len);
    let at = start;
    while (at < Math.min(start + len, 0x200)) {
      const w = await this.isp(ISPCMD.READ, at);
      const o = at - start;
      out[o] = w & 255; out[o + 1] = (w >>> 8) & 255; out[o + 2] = (w >>> 16) & 255; out[o + 3] = w >>> 24;
      at += 4;
    }
    if (at < start + len) out.set(await this.adi.readBytes(at, start + len - at, (f) => progress(f)), at - start);
    progress(1);
    return out;
  }

  // --- who is it (read only: register reads and ISP READ commands) ----------
  async identify() {
    this.guard.setChip(null);
    this.copy = null;
    const card = { at: new Date().toISOString(), probe: this.probe, notes: [] };
    this.card = card;
    try { card.dpidr = await this.adi.connect(); } catch (e) {
      if (!(e instanceof NoAnswer)) throw e;
      card.verdict = "silent";
      card.verdictText = "The chip did not answer. Check the wires: GND, ICE_DAT to SWDIO, ICE_CLK to SWCLK (swapped is the most common mistake), and that the keyboard is plugged in. A locked Nuvoton chip still answers, so silence is a wiring problem.";
      return card;
    }
    const aps = await this.adi.scanAps();
    const mem = aps.find((a) => a.mem) || aps[0];
    if (!mem) { card.verdict = "unknown"; card.verdictText = "The chip answered but shows no memory access port."; return card; }
    this.adi.ap = mem.ap;
    const cpuid = await this.adi.tryRead32(0xe000ed00);
    card.core = cpuid != null ? decodeCpuid(cpuid) : null;
    card.pdid = await this.adi.tryRead32(SYS.PDID);
    const part = card.pdid != null ? partInfo(card.pdid) : null;
    if (!part || card.core?.part !== 0xc24) {
      card.verdict = "other";
      card.verdictText = `This is not a Nuvoton M480 (part number ${card.pdid == null ? "unreadable" : h(card.pdid)}, ${card.core ? card.core.name : "core unknown"}). Use the general debug probe box for other ARM chips. Nothing was written.`;
      return card;
    }
    Object.assign(card, { part: part.name, apromKB: part.apromKB });
    const ahb = await this.adi.tryRead32(CLK.AHBCLK), st = await this.adi.tryRead32(CLK.STATUS);
    if (ahb == null || !(ahb & 4) || st == null || !(st & 0x10)) {
      card.verdict = "clock";
      card.verdictText = "The chip's flash controller clock or internal oscillator is off. Unplug the keyboard, plug it back in and press Identify again. Nothing was written.";
      return card;
    }
    await this.core.halt();
    try {
      await this.unlockRegs();
      await this.ispOn(false);
      card.bs = this.bs;
      card.config0 = await this.isp(ISPCMD.READ, CONFIG_BASE);
      card.config1 = await this.isp(ISPCMD.READ, CONFIG_BASE + 4);
      const u = [];
      for (let i = 0; i < 3; i++) u.push(await this.isp(ISPCMD.READ_UID, i * 4));
      card.uid = u.map((w) => (w >>> 0).toString(16).toUpperCase().padStart(8, "0")).join("");
      card.isp = { w200: await this.isp(ISPCMD.READ, 0x200) };
      card.ispsts = await this.adi.read32(FMC.ISPSTS);
      card.xom = (await this.adi.read32(FMC.XOMSTS)) & 0xf;
      card.kpkeysts = await this.adi.read32(FMC.KPKEYSTS);
    } catch (e) {
      card.verdict = "locked";
      card.verdictText = `The chip's settings words could not be read through its flash controller (${e.message}). Soul treats it as locked and stops. Nothing was written.`;
      return card;
    } finally { await this.ispOff(); await this.lockRegs(); await this.core.resume().catch(() => {}); }
    const cfg = decodeConfig(card.config0, card.config1);
    Object.assign(card, { locked: cfg.locked, dataFlash: cfg.dataFlash, dataFlashBase: cfg.dataFlashBase, writeLock: !!(card.kpkeysts & 2), vecmap: (card.ispsts >>> 9) & 0x1fffff });
    card.lockText = cfg.locked ? "Locked (CONFIG0 LOCK = 0)" : "Not locked";
    if (!cfg.locked) {
      const bus = await this.adi.tryRead32(0x200);
      if (bus == null || bus !== card.isp.w200) { card.locked = true; card.notes.push(`Reading the program memory straight off the bus (${bus == null ? "refused" : h(bus)}) does not match the flash controller (${h(card.isp.w200)}).`); }
    }
    this.guard.setChip(card);
    const verdict = (v, t) => { card.verdict = v; card.verdictText = t; return card; };
    if (card.locked) return verdict("locked", "The chip is locked. Its program cannot be read, so the stock firmware cannot be saved, and unlocking it erases everything (its settings words too). Soul HE stops here. Nothing was written.");
    if (card.xom) return verdict("locked", "Parts of the chip's program are execute-only (XOM): they can run but not be read, so a full copy is impossible. Soul HE stops here. Nothing was written.");
    if (card.writeLock) return verdict("backup", "The maker set the chip's write lock (KPROM key). The whole chip can be saved, but nothing can be written to it, so Soul cannot go on. Nothing was written.");
    if (card.apromKB * 1024 < SOUL_END) return verdict("backup", "This M480 has too little program memory for Soul M480. The whole chip can be saved.");
    if (cfg.dataFlash && cfg.dataFlashBase != null && cfg.dataFlashBase < SOUL_END) return verdict("backup", `The chip keeps the maker's data area at ${h(cfg.dataFlashBase, 5)}, inside the space Soul M480 needs. The whole chip can be saved, but Soul does not go on this one.`);
    return verdict("soul", `${part.name}, not locked. Soul M480 can go on once the whole chip is saved.`);
  }

  async recheck() {
    const c = this.card;
    if (!c?.uid) throw new Error("Identify the chip first.");
    await this.unlockRegs();
    await this.ispOn(false);
    try {
      const u = [];
      for (let i = 0; i < 3; i++) u.push(((await this.isp(ISPCMD.READ_UID, i * 4)) >>> 0).toString(16).toUpperCase().padStart(8, "0"));
      if (u.join("") !== c.uid) throw new Error("A different chip is connected now. Press Identify again. Nothing was written.");
    } finally { await this.ispOff(); }
  }

  canSave() { return this.card?.verdict === "soul" || this.card?.verdict === "backup"; }

  // The whole program memory, read twice with the chip stopped, plus the
  // LDROM and the CONFIG words for the record. The keyboard restarts after.
  async save(progress = () => {}) {
    if (!this.canSave()) throw new Error(this.card?.verdictText || "Identify the chip first.");
    const c = this.card, len = c.apromKB * 1024;
    await this.core.resetHalt();
    let a, b, ld;
    try {
      await this.recheck();
      await this.ispOn(false);
      a = await this.readFlash(0, len, (f) => progress(f * 0.45, "Reading the chip (1 of 2)"));
      b = await this.readFlash(0, len, (f) => progress(0.45 + f * 0.45, "Reading the chip (2 of 2)"));
      ld = new Uint8Array(0x1000);
      for (let o = 0; o < 0x1000; o += 4) { const w = await this.isp(ISPCMD.READ, LDROM_BASE + o); ld[o] = w & 255; ld[o + 1] = (w >>> 8) & 255; ld[o + 2] = (w >>> 16) & 255; ld[o + 3] = w >>> 24; }
      progress(1, "Read");
    } finally { await this.ispOff(); await this.lockRegs(); await this.core.reset().catch(() => {}); }
    if (!same(a, b)) throw new Error("Two reads of the chip came back different. Nothing was saved. Check the wires (short ones work best) and try again.");
    if (a.every((x) => x === 0xff)) throw new Error("The chip's program memory reads as empty. Nothing was saved: there is no stock firmware to keep.");
    if (a.every((x) => x === 0)) throw new Error("The chip sent only zeros: its memory is locked. Nothing was saved.");
    this.copy = { kind: "m480", uid: c.uid, pdid: c.pdid, part: c.part, apromKB: c.apromKB, config0: c.config0, config1: c.config1, bytes: a, ldrom: ld, sha: await sha256(a), ldromSha: await sha256(ld), name: m480CopyName(c) };
    this.guard.addCopy(c.uid);
    return this.copy;
  }

  checkCopy(copy) {
    const c = this.card;
    if (!copy?.uid) throw new Error("That copy does not say which chip it came from. Only copies this program saved through a probe can go back.");
    if (copy.uid !== c.uid) throw new Error(`That copy is from another chip (ID ${copy.uid}, this one is ${c.uid}). Nothing was written.`);
    if (copy.bytes.length !== c.apromKB * 1024) throw new Error(`That copy is ${copy.bytes.length >> 10} KB but this chip holds ${c.apromKB} KB. Nothing was written.`);
  }

  // Erase whole pages from start, write image (0xFF words skipped: the
  // erase leaves them so), read everything back
  async write(start, end, image, what, progress) {
    await this.core.resetHalt();
    try {
      await this.recheck();
      await this.unlockRegs();
      this.guard.begin(start, end, what);
      await this.ispOn(true);
      for (let a = start; a < end; a += PAGE) { await this.isp(ISPCMD.PAGE_ERASE, a, 0, 2000); progress(0.3 * (a - start + PAGE) / (end - start), "Erasing"); }
      for (let o = 0; o < image.length; o += 4) {
        const w = (image[o] | (image[o + 1] << 8) | (image[o + 2] << 16) | (image[o + 3] << 24)) >>> 0;
        if (w !== 0xffffffff) await this.isp(ISPCMD.PROGRAM, start + o, w);
        if ((o & 0x3ffc) === 0) progress(0.3 + 0.5 * o / image.length, "Writing");
      }
      this.guard.end();
      await this.ispOn(false);
      const back = await this.readFlash(start, end - start, (f) => progress(0.8 + f * 0.2, "Checking"));
      const want = new Uint8Array(end - start).fill(0xff);
      want.set(image.subarray(0, end - start));
      if (!same(back, want)) throw new Error("The chip does not hold what was written. Put the saved copy back.");
    } finally { this.guard.end(); await this.ispOff(); await this.lockRegs(); }
    await this.core.reset();
  }

  planInstall(soul) {
    const c = this.card;
    if (c?.verdict !== "soul") throw new Error(c?.verdictText || "Identify the chip first.");
    if (!this.copy || this.copy.uid !== c.uid) throw new Error("Save the whole chip first (in this session). Soul only goes on after that.");
    const s = checkSoul(soul, { apromBytes: SOUL_END });
    if (!s.ok) throw new Error(`The Soul M480 file did not pass its checks: ${s.errors[0]} Nothing was written.`);
    return { start: 0, end: SOUL_END, image: s.bytes, what: `installing Soul M480 (0x00000-0x3FFFF: the program and Soul's own pages; the LDROM and the CONFIG words are not touched)` };
  }
  async install(soul, progress = () => {}) {
    const p = this.planInstall(soul);
    await this.write(p.start, p.end, p.image, p.what, progress);
    return p;
  }
  async restore(copy, progress = () => {}) {
    if (!this.canSave()) throw new Error(this.card?.verdictText || "Identify the chip first.");
    if (this.card.writeLock) throw new Error("The maker set this chip's write lock: nothing can be written to it.");
    this.checkCopy(copy);
    this.guard.addCopy(copy.uid);   // the copy of this very chip is the one going back
    await this.write(0, this.card.apromKB * 1024, copy.bytes, "putting the saved copy back", progress);
  }
}

export { BusFault, hex8 };
