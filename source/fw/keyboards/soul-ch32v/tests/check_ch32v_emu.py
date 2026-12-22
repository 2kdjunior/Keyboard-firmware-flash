#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Run Soul CH32V builds in Unicorn (RISC-V 32) from reset to the main loop.

    python3 fw/keyboards/soul-ch32v/tests/check_ch32v_emu.py [build/...]

With no argument it checks build/soul-ch32v, build/soul-ch32v-96k,
build/soul-ch32v-xsyd and build/soul-ch32v-mchose (build them first:
python3 build.py -k soul-ch32v ...). Reads firmware.elf (symbols) and
firmware.bin from each folder.

The chip is modelled only as far as start-up uses it: RCC ready bits, the
clock switch status, timer 5 capturing the 40 kHz LSI (so the crystal
measurement sees a real ratio), the flash controller (4 KB page erase to
0xE339, half-word programming only while PG is set), GPIO input with pulls,
the 64-bit SysTick counting with the code run, PFIC, the chip ID, flash
size, unique ID and option bytes (read only: any write there fails the
check). USB and ADC registers are plain memory. No interrupt is raised.

Checks:
  1. reset: entry 0 jumps to the reset code; the RAM check reads the option
     bytes and stops in ch32_ram_too_small when the chip's RAM split is
     smaller than the build's (32 KB mode, mode 110, or 64 KB for the 96 KB
     build),
     before touching RAM; runs on otherwise
  2. clocks: back to HSI, crystal measured against the LSI (12, 8 and 25 MHz,
     none), PLL from HSI undivided x 12 = 96 MHz,
     USBFS 48 MHz = PLL / 2, APB1 / 2, ADC / 8
  3. USB: high speed when the chip has USBHS (V305 / V307), a crystal it can
     divide and the PC's pull-downs are not on PA11 / PA12; full speed when
     they are, or on a V303 / unknown chip, or with no crystal. PHY reference
     (CFGR2) and controller clocks set to match; only the chosen controller
     is written
  4. the main loop runs (board_task, tud_task, analog_task) and the watchdog
     is fed; with no wiring block on the chip (erased flash reads 0xE339) the
     Soul AT32 state is "none"
  5. flash: the first boot writes its settings only in its own pages
     (_ch32_own_flash .. FLASH_SIZE), never below; the second boot finds them
     and writes nothing; the option-byte key register is never written
  6. no PC on the bus for 2 s: a reset onto the other USB port, remembered in
     .noinit across the reset; then the original port again after a power cut
  7. builds behind a maker's bootloader start at their own address with a
     stack pointer and registers that are not ours

Untested on hardware: this only shows the code does what it was written to
do on this model of the chip.
"""

from __future__ import annotations

import ctypes
import subprocess
import sys
from pathlib import Path

from unicorn import (UC_ARCH_RISCV, UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_RISCV32,
                     UC_PROT_ALL, UC_PROT_READ, Uc, UcError)
from unicorn.riscv_const import UC_RISCV_REG_PC, UC_RISCV_REG_RA, UC_RISCV_REG_SP

ROOT = Path(__file__).resolve().parents[4]
NM = "riscv-none-elf-nm"

FLASH_BASE, FLASH_KB = 0x08000000, 256
SYS_BASE, SYS_SIZE = 0x1FFF8000, 0x8000
RAM_BASE = 0x20000000
RCC, FLASH_R, GPIOA, TIM5 = 0x40021000, 0x40022000, 0x40010800, 0x40000C00
USBHS, USBFS, EXTEN = 0x40023400, 0x50000000, 0x40023800
PFIC, SYSTICK = 0xE000E000, 0xE000F000
HSI_HZ, LSI_HZ = 8_000_000, 40_000

FAILS: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILS.append(what)


def symbols(elf: Path) -> dict[str, int]:
    env_path = Path("/home/claude/toolchains/xpack-riscv-none-elf-gcc-14.2.0-3/bin") / NM
    nm = str(env_path) if env_path.exists() else NM
    out = subprocess.run([nm, str(elf)], check=True, capture_output=True, text=True).stdout
    syms = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 3:
            syms[p[2]] = int(p[0], 16)
    return syms


class Chip:
    """One CH32V30x: flash and RAM outlive a reset; registers do not."""

    def __init__(self, image: bytes, origin: int, chip_id: int, user: int, hse_hz: int,
                 fs_wired: bool, ram_kb: int):
        self.flash = (ctypes.c_ubyte * (FLASH_KB * 1024))()
        # Erased flash reads 0xE339 per half-word; the maker's bootloader (if
        # any) is stood in for by a pattern the build must never overwrite
        ctypes.memmove(self.flash, b"\x39\xe3" * (FLASH_KB * 512), FLASH_KB * 1024)
        ctypes.memmove(self.flash, b"\x5a" * origin, origin)
        ctypes.memmove(ctypes.addressof(self.flash) + origin, image, len(image))
        self.ram = bytes(ram_kb * 1024)
        self.chip_id, self.user, self.hse_hz, self.fs_wired, self.ram_kb = chip_id, user, hse_hz, fs_wired, ram_kb
        self.origin = origin

    def flash_bytes(self, addr: int, n: int) -> bytes:
        return bytes(self.flash[addr:addr + n])


class Run:
    def __init__(self, chip: Chip, syms: dict[str, int], loops: int = 60, time_scale: int = 1,
                 junk_entry: bool = False):
        self.chip, self.syms = chip, syms
        self.uc = uc = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
        size = FLASH_KB * 1024
        uc.mem_map_ptr(0, size, UC_PROT_ALL, ctypes.addressof(chip.flash))
        uc.mem_map_ptr(FLASH_BASE, size, UC_PROT_ALL, ctypes.addressof(chip.flash))
        uc.mem_map(RAM_BASE, chip.ram_kb * 1024, UC_PROT_ALL)
        uc.mem_write(RAM_BASE, chip.ram)
        sysmem = bytearray(SYS_SIZE)
        put = lambda a, b: sysmem.__setitem__(slice(a - SYS_BASE, a - SYS_BASE + len(b)), b)
        put(0x1FFFF704, chip.chip_id.to_bytes(4, "little"))
        put(0x1FFFF7E0, FLASH_KB.to_bytes(2, "little"))
        put(0x1FFFF7E8, bytes(range(0x30, 0x3C)))
        ob = bytearray(b"\xff" * 16)
        ob[0], ob[1], ob[2], ob[3] = 0xA5, 0x5A, chip.user, (~chip.user) & 0xFF
        put(0x1FFFF800, bytes(ob))
        uc.mem_map(SYS_BASE, SYS_SIZE, UC_PROT_READ)
        uc.mem_write(SYS_BASE, bytes(sysmem))

        self.regs: dict[int, int] = {}
        self.cycles = 0
        self.time_scale = time_scale
        self.flash_writes: list[tuple[int, int]] = []
        self.erases: list[int] = []
        self.bad: list[str] = []
        self.written_ranges: set[str] = set()
        self.loops = 0
        self.loops_wanted = loops
        self.stop = None
        self.wdt_feeds = 0
        self.tim5_cap = 0
        uc.mmio_map(0x40000000, 0x30000, self.rd, None, self.wr, None)
        uc.mmio_map(USBFS, 0x1000, self.rd, None, self.wr, None)
        uc.mmio_map(PFIC, 0x2000, self.rd_core, None, self.wr_core, None)
        uc.hook_add(UC_HOOK_BLOCK, self.on_block)
        uc.hook_add(UC_HOOK_MEM_WRITE, self.on_flash_write, begin=0, end=size - 1)
        uc.hook_add(UC_HOOK_MEM_WRITE, self.on_flash_write, begin=FLASH_BASE, end=FLASH_BASE + size - 1)
        for name, fn in (("board_task", self.on_loop), ("ch32_core_setup", self.on_skip),
                         ("ch32_ram_too_small", self.on_ram_small), ("ch32_fault", self.on_fault),
                         ("board_error_handler", self.on_fault)):
            a = syms.get(name)
            if a is not None:
                uc.hook_add(UC_HOOK_CODE, fn, begin=a, end=a)
        self.junk_entry = junk_entry

    # --- registers -------------------------------------------------------

    def sysclk(self) -> int:
        sws = self.regs.get(RCC + 4, 0) & 3  # SWS follows SW at once here
        return {0: HSI_HZ, 1: self.chip.hse_hz or HSI_HZ, 2: 96_000_000}.get(sws, HSI_HZ)

    def rd(self, uc, off, size, _):
        a = 0x40000000 + off
        a4 = a & ~3
        v = self.regs.get(a4, 0)
        if a4 == RCC + 0x00:  # CTLR: ready follows on
            if v & 1:
                v |= 2
            if v & (1 << 16) and self.chip.hse_hz:
                v |= 1 << 17
            if v & (1 << 24):
                v |= 1 << 25
        elif a4 == RCC + 0x04:  # CFGR0: SWS follows SW
            v = (v & ~0xC) | ((v & 3) << 2)
        elif a4 == RCC + 0x24 and v & 1:  # RSTSCKR: LSIRDY
            v |= 2
        elif a4 == TIM5 + 0x10:  # INTFR: a capture is always ready
            v |= 1 << 4
        elif a4 == TIM5 + 0x40:  # CH4CVR: 8 LSI periods at the timer clock
            self.tim5_cap = (self.tim5_cap + self.sysclk() * 8 // LSI_HZ) & 0xFFFF
            v = self.tim5_cap
        elif a4 == FLASH_R + 0x0C:  # STATR: never busy
            v &= ~1
        elif GPIOA <= a4 < GPIOA + 5 * 0x400 and (a4 - GPIOA) % 0x400 == 0x08:
            v = self.indr((a4 - GPIOA) // 0x400)
        elif a4 == 0x40012400:  # ADC STATR: conversion done
            v |= 2
        elif a4 == 0x40012408:  # ADC CTLR2: calibration done at once
            v &= ~0xC
        return (v >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)

    def indr(self, port: int) -> int:
        base = GPIOA + port * 0x400
        cfg = self.regs.get(base, 0x44444444) | (self.regs.get(base + 4, 0x44444444) << 32)
        out = self.regs.get(base + 0x0C, 0)
        v = 0
        for pin in range(16):
            nib = (cfg >> (pin * 4)) & 0xF
            if nib & 3:  # output
                v |= out & (1 << pin)
            elif nib == 0x8:  # input with pull: up or down by OUTDR
                v |= out & (1 << pin)
        if port == 0 and self.chip.fs_wired:
            v &= ~((1 << 11) | (1 << 12))  # the PC's 15 kOhm pull-downs win
        return v

    def wr(self, uc, off, size, value, _):
        a = 0x40000000 + off
        a4 = a & ~3
        if a >= USBFS:
            a = USBFS + (off & 0xFFF)
            a4 = a & ~3
        shift = (a & 3) * 8
        mask = ((1 << (size * 8)) - 1) << shift
        old = self.regs.get(a4, 0x44444444 if self.is_gpio_cfg(a4) else 0)
        new = (old & ~mask) | ((value << shift) & mask)
        if USBHS <= a4 < USBHS + 0x400:
            self.written_ranges.add("usbhs")
        if a4 == FLASH_R + 0x08:
            self.bad.append("option byte key register written")
        if a4 == FLASH_R + 0x04:  # KEYR: second key unlocks
            if value == 0xCDEF89AB:
                self.regs[FLASH_R + 0x10] = self.regs.get(FLASH_R + 0x10, 0x80) & ~0x80
            return
        if a4 == FLASH_R + 0x0C:  # STATR: flags clear by writing 1
            self.regs[a4] = old & ~value
            return
        if a4 == FLASH_R + 0x10:  # CTLR
            if new & 0x40 and new & 0x2:  # STRT with PER: erase the page at ADDR
                page = (self.regs.get(FLASH_R + 0x14, 0) - FLASH_BASE) & ~0xFFF
                self.erases.append(page)
                own = self.syms["_ch32_own_flash"] - FLASH_BASE
                if page < own:
                    self.bad.append(f"erase of page {page:#x} below the own pages {own:#x}")
                ctypes.memmove(ctypes.addressof(self.chip.flash) + page, b"\x39\xe3" * 2048, 4096)
                new &= ~0x40
        if a4 == 0x40003000 and (value & 0xFFFF) == 0xAAAA:
            self.wdt_feeds += 1
        if self.is_gpio(a4) and (a4 - GPIOA) % 0x400 in (0x10, 0x14):  # BSHR / BCR
            od = a4 - ((a4 - GPIOA) % 0x400) + 0x0C
            o = self.regs.get(od, 0)
            if (a4 - GPIOA) % 0x400 == 0x10:
                o = (o | (value & 0xFFFF)) & ~(value >> 16)
            else:
                o &= ~(value & 0xFFFF)
            self.regs[od] = o
            return
        self.regs[a4] = new

    def is_gpio(self, a4):
        return GPIOA <= a4 < GPIOA + 5 * 0x400

    def is_gpio_cfg(self, a4):
        return self.is_gpio(a4) and (a4 - GPIOA) % 0x400 in (0, 4)

    def rd_core(self, uc, off, size, _):
        a = PFIC + off
        if SYSTICK + 8 <= a < SYSTICK + 0x10:  # CNTL / CNTH
            c = self.cycles if self.regs.get(SYSTICK, 0) & 1 else 0
            word = c & 0xFFFFFFFF if a < SYSTICK + 0xC else c >> 32
            return (word >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)
        return (self.regs.get(a & ~3, 0) >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)

    def wr_core(self, uc, off, size, value, _):
        a = PFIC + off
        if a == PFIC + 0x48 and value == 0xBEEF0080:
            self.stop = "reset"
            uc.emu_stop()
            return
        if a == SYSTICK + 8:
            self.cycles = (self.cycles & ~0xFFFFFFFF) | value
        elif a == SYSTICK + 0xC:
            self.cycles = (self.cycles & 0xFFFFFFFF) | (value << 32)
        self.regs[a & ~3] = value

    # --- hooks -----------------------------------------------------------

    def on_block(self, uc, addr, size, _):
        self.cycles += max(1, size // 3) * self.time_scale

    def on_flash_write(self, uc, access, addr, size, value, _):
        a = addr - FLASH_BASE if addr >= FLASH_BASE else addr
        ctlr = self.regs.get(FLASH_R + 0x10, 0x80)
        own = self.syms["_ch32_own_flash"] - FLASH_BASE
        if not ctlr & 1 or ctlr & 0x80:
            self.bad.append(f"flash write at {a:#x} without PG / while locked")
        if size != 2:
            self.bad.append(f"flash write of {size} bytes at {a:#x} (half-words only)")
        if a < own:
            self.bad.append(f"flash write at {a:#x} below the own pages {own:#x}")
        self.flash_writes.append((a, value))

    def on_loop(self, uc, addr, size, _):
        self.loops += 1
        if self.loops >= self.loops_wanted:
            self.stop = "loop"
            uc.emu_stop()

    def on_skip(self, uc, addr, size, _):
        # QingKe-only CSRs (0xBC0, 0x804): not in Unicorn's RISC-V model
        uc.reg_write(UC_RISCV_REG_PC, uc.reg_read(UC_RISCV_REG_RA))

    def on_ram_small(self, uc, addr, size, _):
        self.stop = "ram_too_small"
        uc.emu_stop()

    def on_fault(self, uc, addr, size, _):
        self.stop = "fault"
        uc.emu_stop()

    def go(self, max_insns: int = 400_000_000) -> str:
        entry = self.chip.origin
        if self.junk_entry:
            # A maker's bootloader jumps in with its own stack and registers
            self.uc.reg_write(UC_RISCV_REG_SP, RAM_BASE + 0x1F00)
            self.uc.reg_write(UC_RISCV_REG_RA, 0x1234)
        try:
            self.uc.emu_start(entry, 0xFFFFFFFF, count=max_insns)
        except UcError as e:
            pc = self.uc.reg_read(UC_RISCV_REG_PC)
            self.stop = f"error {e} at pc {pc:#x}"
        self.chip.ram = bytes(self.uc.mem_read(RAM_BASE, self.chip.ram_kb * 1024))
        return self.stop or "ran out of instructions"

    def u32(self, addr: int) -> int:
        return int.from_bytes(self.uc.mem_read(addr, 4), "little")

    def u8(self, addr: int) -> int:
        return self.uc.mem_read(addr, 1)[0]


V307, V305, V303 = 0x30700518, 0x30500518, 0x30300514
USER_64K, USER_96K, USER_128K, USER_32K, USER_110 = 0x9F, 0x5F, 0x1F, 0xFF, 0xDF


def check_build(folder: Path) -> None:
    elf, binf = folder / "firmware.elf", folder / "firmware.bin"
    if not elf.exists():
        check(False, f"{folder} not built")
        return
    syms = symbols(elf)
    image = binf.read_bytes()
    origin = syms["_ch32_vectors"]
    ram_kb = syms["_ch32_ram_kb"]
    vendor = origin != 0
    print(f"== {folder.name}: image {len(image)} bytes at {FLASH_BASE + origin:#x}, RAM {ram_kb} KB")

    # 1. entry 0 jumps to the reset code
    ins = int.from_bytes(image[:4], "little")
    check(ins & 0x7F == 0x6F, "entry 0 is a jump")

    # 1. RAM check
    # USER 0xDF (mode 110): 32 KB in WCH's SDK reading, 192 KB in newer
    # notes; the smaller is taken
    for small in ((USER_32K, USER_110) if ram_kb <= 64 else (USER_64K, USER_110)):
        r = Run(Chip(image, origin, V307, small, 12_000_000, False, 128), syms, loops=5)
        stop = r.go(5_000_000)
        check(stop == "ram_too_small",
              f"option bytes USER {small:#04x} (less than {ram_kb} KB RAM): stops at start-up ({stop})")
        check(r.chip.ram == bytes(128 * 1024), "  ... before writing any RAM")
        check(not r.written_ranges and not r.flash_writes, "  ... before touching USB or flash")

    user = USER_64K if ram_kb <= 64 else USER_128K
    ram_size = 64 if ram_kb <= 64 else 128
    cases = [
        # name, chip, crystal, PC on PA11/12, expect HS, expect CFGR2 div/ref
        ("V307, 12 MHz crystal, socket on the HS pins", V307, 12_000_000, False, True, (2, 1)),
        ("V307, 12 MHz crystal, socket on PA11/12", V307, 12_000_000, True, False, (2, 1)),
        ("V305, 8 MHz crystal, socket on the HS pins", V305, 8_000_000, False, True, (1, 1)),
        ("V307, 25 MHz crystal (5 MHz PHY reference)", V307, 25_000_000, False, True, (4, 3)),
        ("V307, no crystal", V307, 0, False, False, None),
        ("V303, 8 MHz crystal (no USBHS)", V303, 8_000_000, False, False, None),
        ("unknown chip ID, 12 MHz crystal", 0x12345678, 12_000_000, False, False, None),
    ]
    if vendor:
        cases = cases[:2] + cases[4:5]
    first = None
    for name, cid, hse, fs, want_hs, ref in cases:
        chip = Chip(image, origin, cid, user, hse, fs, ram_size)
        r = Run(chip, syms, junk_entry=vendor)
        stop = r.go()
        print(f" -- {name}: {stop}, {r.loops} main loop passes, {len(r.flash_writes)} flash half-words")
        check(stop == "loop", "  reaches the main loop")
        if stop != "loop":
            continue
        cfgr0 = r.regs.get(RCC + 4, 0)
        check((cfgr0 >> 18) & 0xF == 10 and cfgr0 & 3 == 2 and not cfgr0 & (1 << 16),
              "  SYSCLK = PLL from HSI x 12 (96 MHz)")
        check(r.regs.get(EXTEN, 0) & 0x10, "  HSI undivided into the PLL (EXTEN_PLL_HSI_PRE)")
        check((cfgr0 >> 22) & 3 == 1 and (cfgr0 >> 8) & 7 == 4 and (cfgr0 >> 11) & 7 == 0 and
              (cfgr0 >> 14) & 3 == 3, "  USB / 2, APB1 / 2, APB2 / 1, ADC / 8")
        hse_meas = r.u32(syms["board_hse_hz"])
        check(hse_meas == hse, f"  crystal measured {hse_meas} Hz" if hse in (8_000_000, 12_000_000, 25_000_000)
              else f"  no crystal reported ({hse_meas})")
        hs = r.u8(syms["board_rhport"]) == 1
        check(hs == want_hs, f"  USB port {'HS' if hs else 'FS'}")
        ahb = r.regs.get(RCC + 0x14, 0)
        check(bool(ahb & (1 << 11)) == hs and bool(ahb & (1 << 12)) == (not hs), "  only that controller clocked")
        check(("usbhs" in r.written_ranges) == hs, "  only that controller set up")
        cfgr2 = r.regs.get(RCC + 0x2C, 0)
        if ref:
            check((cfgr2 >> 24) & 7 == ref[0] and (cfgr2 >> 28) & 3 == ref[1] and cfgr2 & (1 << 30)
                  and not cfgr2 & (1 << 27), f"  PHY reference from the crystal (CFGR2 {cfgr2:#010x})")
        else:
            check(cfgr2 == 0, "  PHY PLL left off, USBFS 48 MHz from PLL / 2")
        if ref and not hs:
            check(cfgr2 & (1 << 31), "  USBFS 48 MHz from the PHY PLL")
        check(r.wdt_feeds > 0, f"  watchdog fed ({r.wdt_feeds})")
        check(r.u8(syms["sa_state"]) == 0, "  erased flash: no wiring block (Soul AT32 state none)")
        check(not r.bad, "  flash / option bytes: " + ("; ".join(sorted(set(r.bad))[:3]) or "only own pages, half-words, unlocked"))
        own = syms["_ch32_own_flash"] - FLASH_BASE
        check(r.flash_writes and min(a for a, _ in r.flash_writes) >= own + 8192,
              "  first boot: settings written past the wiring pages")
        check(chip.flash_bytes(0, origin) == b"\x5a" * origin and
              chip.flash_bytes(origin, len(image)) == image, "  code and the maker's area untouched")
        # 5. second boot: the settings are found. Since 2.10 the store tidies
        # its write log once it is past half full (wear_leveling.c,
        # WL_CONSOLIDATE_SOON_BYTES): a first boot that wrote a lot is folded
        # into one fresh copy at the second boot's first idle moment. That
        # copy must hold what the first boot left (not the defaults again),
        # and a third boot then writes nothing.
        wl = syms["wl_cache"]
        size = 8192  # eeconfig and the start of Soul's settings
        cache1 = bytes(r.uc.mem_read(wl, size))
        r2 = Run(chip, syms, junk_entry=vendor)
        stop2 = r2.go()
        cache2 = bytes(r2.uc.mem_read(wl, size))
        r3 = Run(chip, syms, junk_entry=vendor)
        stop3 = r3.go()
        check(stop2 == "loop" and stop3 == "loop" and cache2 == cache1 and
              not r3.flash_writes and not r3.erases,
              f"  second boot finds the settings ({len(r2.flash_writes)} half-words, {len(r2.erases)} erases; "
              f"third boot {len(r3.flash_writes)} / {len(r3.erases)})")
        if first is None and hs:
            first = chip

    # 6. the PC never talks: reset onto the other port, kept across the reset
    if first is not None:
        chip = Chip(image, origin, V307, user, 12_000_000, False, ram_size)
        r = Run(chip, syms, loops=10**9, time_scale=400, junk_entry=vendor)
        stop = r.go(600_000_000)
        check(stop == "reset" and r.u8(syms["board_rhport"]) == 1,
              f"no PC for 2 s on HS: reset ({stop}, after {r.cycles // 96_000} ms)")
        r = Run(chip, syms, junk_entry=vendor)
        stop = r.go()
        check(stop == "loop" and r.u8(syms["board_rhport"]) == 0, "  after the reset: FS")
        chip.ram = bytes(len(chip.ram))  # power cut: RAM lost
        r = Run(chip, syms, junk_entry=vendor)
        stop = r.go()
        check(stop == "loop" and r.u8(syms["board_rhport"]) == 1, "  after a power cut: HS again")


def main() -> None:
    args = sys.argv[1:] or [f"build/soul-ch32v{s}" for s in ("", "-96k", "-xsyd", "-mchose")]
    for a in args:
        p = Path(a)
        check_build(p if p.is_absolute() else ROOT / p)
    print(f"\n{len(FAILS)} failed" if FAILS else "\nall checks passed")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
