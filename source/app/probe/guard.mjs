// The one place that decides whether the probe route may write anything.
// Every memory write (adi.write32 / adi.writeBytes) is checked here first, so a
// bug in a flash driver cannot reach the option bytes, the OTP area, the
// maker's bootloader or anything outside the operation in progress.
//
// Rules (docs: research/any-keyboard-2026-12-16/universal-route.md section 4):
// - Option bytes / Artery user system data (USD) and their unlock keys, and
//   any mass erase: refused unless this chip's unique ID matches a verified
//   whole-chip copy, or the user typed the exact sentence LOST_SENTENCE, AND
//   the operation in progress was opened for exactly that (begin(..., {
//   optionBytes / massErase })). Even then an option-byte write may only OPEN
//   a chip (read protection off, no write protection), never lock it. No
//   screen in this version opens such an operation, so today they are always
//   refused; a flash driver bug during an install or restore cannot reach them.
// - Read-locked chips (RDP level 1, FAP low): nothing, unless the sentence
//   was typed.
// - OTP and system memory: never.
// - Permanently locked chips (RDP level 2, FAP high) and chips whose IDs
//   disagree: nothing at all, not even a halt.
// - Main flash: only inside the range of the operation in progress
//   (allowFlash), and only once a whole-chip copy of THIS chip exists.
// - Debug registers: halt / resume / reset values only.
import { STUB, STUB_AT, DATA_AT, DATA_MAX, FLASH_REGS } from "./flash/n32h.mjs";

export const LOST_SENTENCE = "the stock firmware is lost forever";

export class GuardError extends Error {
  constructor(message) { super(message); this.guard = true; }
}

const ST = { KEYR: 0x40023c04, OPTKEYR: 0x40023c08, SR: 0x40023c0c, CR: 0x40023c10, OPTCR: 0x40023c14, OPTCR1: 0x40023c18 };
const AR = { UNLOCK: 0x40023c04, USD_UNLOCK: 0x40023c08, STS: 0x40023c0c, CTRL: 0x40023c10, ADDR: 0x40023c14, USD: 0x40023c1c, EPPS: 0x40023c20 };
const KEY1 = 0x45670123, KEY2 = 0xcdef89ab, OPTKEY1 = 0x08192a3b, OPTKEY2 = 0x4c5d6e7f;
// ST F1-type controller (GD32F303, N32G43x) and Nations N32H48x, both at 0x40022000
const F1 = { KEY: 0x40022004, OPTKEY: 0x40022008, STAT: 0x4002200c, CTL: 0x40022010, ADDR: 0x40022014, OB: 0x4002201c };
const NH = { CTRL: 0x40022004, STS: 0x40022008, ADD: 0x4002200c, KEY: 0x40022010, OPTKEY: 0x40022014 };
const DEBUG = { DHCSR: 0xe000edf0, DEMCR: 0xe000edfc, AIRCR: 0xe000ed0c, DBG_CR: 0xe0042004, DBG_APB1: 0xe0042008 };

export function createGuard() {
  let chip = null;           // { family, uid, flashKB, sectors, permanent, conflict }
  const copies = new Set();  // unique IDs with a verified whole-chip copy
  let sentence = false;
  let op = null;             // { start, end, what }
  let lastAddr = null;       // Artery FLASH_ADDR as last written
  let regs = {};             // core registers set for the N32H48x write routine
  let dcrdr = null;
  const log = [];

  const refuse = (text) => { log.push(["refused", text]); throw new GuardError(text); };
  const proof = () => !!chip && (copies.has(chip.uid) || sentence);
  const inOp = (a, n = 4) => op && a >= op.start && a + n <= op.end;
  const flashEnd = () => 0x08000000 + chip.flashKB * 1024;

  function checkDebug(addr, v) {
    if (addr === DEBUG.DHCSR) return ((v & 0xffff0000) >>> 0) === 0xa05f0000 && (v & 0xfff0) === 0 || refuse("Only halt and resume go to the debug control register.");
    if (addr === DEBUG.DEMCR) return (v & ~(1 | (1 << 24))) === 0 || refuse("Only the reset catch goes to DEMCR.");
    if (addr === DEBUG.AIRCR) return v === 0x05fa0004 || refuse("Only a system reset goes to AIRCR.");
    if (addr === DEBUG.DBG_CR || addr === DEBUG.DBG_APB1) return true;   // debug freeze bits
    return false;
  }

  function optionBytes(what, ok) {
    if (!proof()) refuse(`Refused: ${what}. That needs a saved whole-chip copy of this chip, or the typed sentence "${LOST_SENTENCE}".`);
    if (!op?.optionBytes) refuse(`Refused: ${what} is not part of ${op ? op.what : "any operation"}.`);
    if (!ok) refuse(`Refused: ${what} would lock the chip or protect its flash. This program only ever opens a chip.`);
    log.push(["option-bytes", what]);
    return true;
  }
  function massErase(what) {
    if (!proof()) refuse(`Refused: ${what} (erases the whole chip). That needs a saved whole-chip copy of this chip, or the typed sentence "${LOST_SENTENCE}".`);
    if (!op?.massErase || op.start !== 0x08000000 || op.end !== flashEnd()) refuse(`Refused: ${what} outside a whole-chip erase operation.`);
    log.push(["mass-erase", what]);
    return true;
  }

  function checkStf4(addr, v) {
    switch (addr) {
      case ST.KEYR: return v === KEY1 || v === KEY2 || refuse("Only the flash unlock keys go to FLASH_KEYR.");
      case ST.OPTKEYR: return optionBytes("unlocking the option bytes", v === OPTKEY1 || v === OPTKEY2);
      case ST.SR: return (v & ~0x1f3) === 0 || refuse("Only error flags are cleared in FLASH_SR.");
      case ST.OPTCR: return optionBytes("writing the option bytes", ((v >>> 8) & 0xff) === 0xaa && ((v >>> 16) & 0xfff) === 0xfff);
      case ST.OPTCR1: return optionBytes("writing the option bytes (bank 2)", ((v >>> 16) & 0xfff) === 0xfff);
      case ST.CR: {
        if (v & ((1 << 2) | (1 << 15))) return massErase("a mass erase (MER)");
        if (v & ~(0x80000000 | 0x03000000 | 0x10000 | 0x300 | 0x78 | 0x3)) refuse("A flash control bit this program never uses.");
        if ((v & 2) && (v & 0x10000)) {   // SER + STRT: erase sector SNB
          const s = chip.sectors.find((x) => x.n === ((v >>> 3) & 15));
          if (!s || !inOp(s.addr, s.size)) refuse(`Refused: erasing flash sector ${(v >>> 3) & 15}, outside ${op ? op.what : "any operation"}.`);
        }
        return true;
      }
    }
    return false;
  }
  function checkArtery(addr, v) {
    switch (addr) {
      case AR.UNLOCK: return v === KEY1 || v === KEY2 || refuse("Only the flash unlock keys go to FLASH_UNLOCK.");
      case AR.USD_UNLOCK: return optionBytes("unlocking the user system data", v === KEY1 || v === KEY2);
      case AR.STS: return (v & ~0x35) === 0 || refuse("Only status flags are cleared in FLASH_STS.");
      case AR.ADDR: {
        const s = chip.sectors.find((x) => x.addr === v);
        if (!s || !inOp(s.addr, s.size)) refuse(`Refused: erasing at 0x${(v >>> 0).toString(16)}, outside ${op ? op.what : "any operation"}.`);
        lastAddr = v; return true;
      }
      case AR.CTRL: {
        if (v & (1 << 2)) return massErase("a bank erase (BANKERS)");
        if (v & ((1 << 4) | (1 << 5) | (1 << 9))) return optionBytes("erasing or writing the user system data", !(v & (1 << 4)));
        if (v & ~(0x1 | 0x2 | 0x40 | 0x80 | 0x400 | 0x1000)) refuse("A flash control bit this program never uses.");
        if ((v & 2) && (v & 0x40) && (lastAddr === null || !inOp(lastAddr, (chip.sectors.find((x) => x.addr === lastAddr) || { size: 1 << 30 }).size))) refuse("Refused: a sector erase with no checked address.");
        return true;
      }
      case AR.USD: case AR.EPPS: refuse("Those flash registers are never written.");
    }
    return false;
  }

  // a page or sector erase: its address is checked when it is given and again at START
  const eraseAt = (v) => {
    const s = chip.sectors.find((x) => x.addr === v);
    if (!s || !inOp(s.addr, s.size)) refuse(`Refused: erasing at 0x${(v >>> 0).toString(16)}, outside ${op ? op.what : "any operation"}.`);
    lastAddr = v; return true;
  };
  const eraseGo = () => (lastAddr !== null && inOp(lastAddr, chip.sectors.find((x) => x.addr === lastAddr)?.size ?? 1 << 30)) || refuse("Refused: a page erase with no checked address.");
  function checkF1(addr, v) {
    switch (addr) {
      case F1.KEY: return v === KEY1 || v === KEY2 || refuse("Only the flash unlock keys go to the key register.");
      case F1.OPTKEY: return optionBytes("unlocking the option bytes", false);
      case F1.OB: refuse("That flash register is never written.");
      case F1.STAT: return (v & ~0x7c) === 0 || refuse("Only status flags are cleared.");
      case F1.ADDR: return eraseAt(v);
      case F1.CTL:
        if (v & 4) return massErase("a mass erase (MER)");
        if (v & 0x230) return optionBytes("erasing or writing the option bytes", false);
        if (v & ~0xc3) refuse("A flash control bit this program never uses.");
        if (v & 0x43 && !op) refuse("Refused: a flash write or erase outside any operation.");
        return !((v & 2) && (v & 0x40)) || eraseGo();
    }
    return false;
  }
  function checkN32h(addr, v) {
    switch (addr) {
      case NH.KEY: return v === KEY1 || v === KEY2 || refuse("Only the flash unlock keys go to the key register.");
      case NH.OPTKEY: return optionBytes("unlocking the option bytes", false);
      case NH.STS: return (v & ~0x1003d) === 0 || refuse("Only status flags are cleared.");
      case NH.ADD: return eraseAt(v);
      case NH.CTRL:
        if (v & ~0x17) refuse("A flash control bit this program never uses (mass erase and the option bytes are among them).");
        if (v & 0x16 && !op) refuse("Refused: a flash write or erase outside any operation.");
        return !((v & 4) && (v & 0x10)) || eraseGo();
      // the write routine's registers
      case 0xe000edf8: if (!op) refuse("Core registers are only set during a write."); dcrdr = v; return true;
      case 0xe000edf4: {
        const n = v & 0x7f, x = dcrdr;
        if (!op || v >>> 16 !== 1 || x === null) refuse("Core registers are only set during a write.");
        const ok = { 0: x % 8 === 0 && inOp(x, 8), 1: x === DATA_AT, 2: x > 0 && x * 8 <= DATA_MAX && regs[0] !== undefined && inOp(regs[0], x * 8), 3: x === FLASH_REGS, 15: x === STUB_AT && [0, 1, 2, 3].every((k) => regs[k] !== undefined), 16: x === 0x01000000 }[n];
        if (!ok) refuse(`Refused: core register ${n} = 0x${x.toString(16)}, outside ${op.what}.`);
        if (n === 0) regs = {};   // a new round: the length is checked against this address
        regs[n] = x; dcrdr = null;
        return true;
      }
    }
    return false;
  }

  function check(addr, words) {
    addr >>>= 0;
    if (!chip) refuse("Nothing is written before the chip has been identified.");
    if (chip.permanent) refuse("This chip is permanently locked: nothing can be written to it.");
    if (chip.conflict) refuse("This chip's ID numbers disagree (a clone?): this program writes nothing to it.");
    if (chip.locked && !sentence) refuse(`This chip's memory is locked: nothing is written to it unless "${LOST_SENTENCE}" is typed.`);
    if (words.length === 1 && checkDebug(addr, words[0])) return;
    const end = addr + 4 * words.length;
    // flash memory itself
    if (addr >= 0x08000000 && addr < 0x08000000 + 0x400000) {
      if (chip.family === "n32h48") refuse("This chip's flash is only written by the routine in its RAM.");
      if (!copies.has(chip.uid)) refuse("Nothing is written to flash before a whole-chip copy of this chip is saved.");
      if (end > flashEnd() || !inOp(addr, end - addr)) refuse(`Refused: writing 0x${addr.toString(16)}-0x${(end - 1).toString(16)}, outside ${op ? op.what : "any operation"}.`);
      return;
    }
    // N32H48x: the write routine and its data, nothing else in RAM
    if (chip.family === "n32h48" && addr >= 0x20000000 && addr < 0x20028000) {
      if (!op) refuse("RAM is only written during a write.");
      if (addr === STUB_AT && words.length === STUB.length && words.every((w, i) => w >>> 0 === STUB[i])) return;
      if (addr >= DATA_AT && end <= DATA_AT + DATA_MAX) return;
      refuse("Only this program's own write routine and its data go into the chip's RAM.");
    }
    // OTP, system memory, option bytes, USD: never through plain writes
    if (addr >= 0x1fff0000 && addr < 0x20000000) {
      if (chip.family === "artery" && addr >= 0x1ffff800 && addr < 0x1ffffc00) return optionBytes("writing the user system data area", false);
      if (chip.family === "stf4" && addr >= 0x1fffc000 && addr < 0x1fffc010) return optionBytes("writing the option bytes area", false);
      refuse("The chip's ROM, OTP and option areas are never written.");
    }
    if (words.length !== 1) refuse("Registers are written one at a time.");
    const v = words[0] >>> 0;
    if (chip.family === "stf4" && checkStf4(addr, v)) return;
    if (chip.family === "artery" && checkArtery(addr, v)) return;
    if ((chip.family === "gd32f3" || chip.family === "n32g43") && checkF1(addr, v)) return;
    if (chip.family === "n32h48" && checkN32h(addr, v)) return;
    refuse(`Refused: a write to 0x${addr.toString(16).toUpperCase()}, which no part of this program needs.`);
  }

  return {
    check,
    log,
    // the identified chip (from identify.mjs)
    setChip(card) {
      chip = card ? { family: card.family, uid: card.uid, flashKB: card.flashKB, sectors: card.sectors || [], permanent: !!card.permanent, conflict: !!card.conflict, locked: card.protection?.level === "locked" } : null;
      op = null; lastAddr = null; sentence = false;
    },
    // a whole-chip copy, read twice and matched (or loaded from a file whose ID was checked)
    addCopy(uid) { if (uid) copies.add(uid); },
    hasCopy(uid) { return copies.has(uid); },
    typed(text) { sentence = String(text).trim() === LOST_SENTENCE; return sentence; },
    // open / close the flash range one operation may touch
    begin(start, end, what, { optionBytes = false, massErase = false } = {}) {
      if (!chip) refuse("No chip.");
      if (!copies.has(chip.uid) && !((optionBytes || massErase) && sentence)) refuse("Nothing is written before a whole-chip copy of this chip is saved.");
      if (start < 0x08000000 || end > flashEnd() || start >= end) refuse("That range is outside the chip's flash.");
      op = { start, end, what, optionBytes, massErase }; lastAddr = null; regs = {}; dcrdr = null;
    },
    end() { op = null; lastAddr = null; regs = {}; dcrdr = null; },
    get op() { return op; },
  };
}
