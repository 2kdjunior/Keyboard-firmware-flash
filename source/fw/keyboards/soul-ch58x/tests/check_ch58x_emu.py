#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Run the Soul CH58x build in Unicorn (RISC-V 32) as RongYuan's boot would
start it, to the main loop, and through the way back into the boot.

    python3 -I fw/keyboards/soul-ch58x/tests/check_ch58x_emu.py [build/soul-ch58x] [stock.bin]

Reads firmware.elf (symbols) and firmware.bin. The optional second file is
a RongYuan RY6602 program image as the boot keeps it (from 0x5000, e.g. the
CK75SE 3720_v107.bin from github.com/tapir/epomaker-th80-v2-patches); it is
read as data only, to compare its chip label and first jump with Soul's.

The chip is modelled only as far as Soul uses it: code flash 0..0x6FFFF
(memory-mapped, written only through the flash controller), the flash
controller's command interface (write enable, 256-byte page erase 0x81,
page program 0x02, status 0x05, fast read 0x0B of the information area
with the MAC), safe access, the clock registers, SysTick counting with the
code run, GPIO with pulls, the ADC (conversion done at once), the USB
controller as plain registers. No interrupt is raised and USB never sees a
PC. The RongYuan boot is stood in for by a fixed pattern at 0x0000-0x3FFF
and a model of its start rule (re/FINDINGS.md of the patches project):
0x55AA55AA at 0x4000 = stay in the boot; else the 16-byte label at 0x5300
must read "CH584M 1KKB 1M  " to start the program at 0x5000.

Checks:
  1. image: a jump to the reset code at 0x5000, the vector table at 0x5004
     with WCH's word at 0x5014 (as WCH's start-up and the stock program), Soul's
     info block at +0x1A0, the chip label at +0x300, the image ends before
     Soul's own pages; the boot model would start it
  2. reset with the boot's registers and stack: clocks to the 62.4 MHz PLL
     setting from the 32 MHz crystal, USB pins on (PB10/PB11 with the D+
     pull-up), the USB controller in device mode with every endpoint
     buffer in RAM, the main loop runs, the watchdog is fed, no wiring
     block (Soul AT32 state none)
  3. flash: the first boot writes settings only in its own pages (below
     0x60000), with write enable on, programming only erased flash; the
     boot, the flag page, Soul's code and the stock firmware's area
     (0x60000-0x6FFFF) untouched; the second boot writes nothing
  4. the chip's MAC read through the flash controller gives the serial
     number; read-memory refuses the boot and accepts Soul's pages;
     a PC enumerating the keyboard through Soul's CH58x USB driver (the
     interrupt flags set by hand, dcd_int_handler and TinyUSB's task run):
     bus reset, device descriptor, SET_ADDRESS taking effect after its
     status stage, the configuration descriptor in 64-byte packets,
     SET_CONFIGURATION, OUT packets with the right / wrong toggle
  5. "update mode" (board_enter_bootloader): USB pull-up off first, then
     the flag page gets 0x55AA55AA at 0x4000 with the board id at 0x4004
     kept, then a software reset; the boot model now stays in the boot;
     nothing but the flag page is erased
  6. "leave to stock" (sa_hw_leave 1): the wiring page erased as well
  7. safety net: the watchdog reset is on; the SysTick interrupt is set up
     and feeds it only while the main loop ran in the last 4 s; never 4 s
     without a main-loop pass at start-up; a start counts as failed (R8_GLOB_RESET_KEEP) until a PC sets the
     keyboard up; after 3 failed starts the keyboard goes to RongYuan's boot
     by itself; a PC that resets the bus but never sets it up gets a plain
     restart after 5 s; with no PC at all (a charger) Soul just keeps
     running; a fault or Soul's error handler goes to the boot at once

Untested on hardware: this only shows the code does what it was written to
do on this model of the chip.
"""

from __future__ import annotations

import ctypes
import os
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import (UC_ARCH_RISCV, UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_RISCV32,
                     UC_PROT_ALL, Uc, UcError)
from unicorn.riscv_const import UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_MSTATUS, \
    UC_RISCV_REG_PC, UC_RISCV_REG_RA, UC_RISCV_REG_SP, UC_RISCV_REG_A3

ROOT = Path(__file__).resolve().parents[4]
TOOLS = Path("/home/claude/toolchains/xpack-riscv-none-elf-gcc-14.2.0-3/bin")

CODE_FLASH = 0x70000
RY_FLAG, RY_APP, RY_END, RY_LABEL = 0x4000, 0x5000, 0x60000, 0x5300
LABEL = b"CH584M 1KKB 1M  "
RAM_BASE = 0x20000000
SYS = 0x40001000
FLASH_DATA32, FLASH_DATA8, FLASH_CTRL = 0x40001800, 0x40001804, 0x40001806
USB = 0x40008000
PFIC, SYSTICK = 0xE000E000, 0xE000F000
RET = 0x10000000  # where called functions return to (a stop)
MAC = bytes([0x11, 0x22, 0x33, 0x44, 0x55, 0x66])
DEV_ID = struct.pack("<I", 3720)  # the board id the stock firmware leaves at 0x4004
F_CPU = 62_400_000

FAILS: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        FAILS.append(what)


def tool(name: str) -> str:
    p = TOOLS / f"riscv-none-elf-{name}"
    return str(p) if p.exists() else f"riscv-none-elf-{name}"


def symbols(elf: Path) -> dict[str, int]:
    out = subprocess.run([tool("nm"), str(elf)], check=True, capture_output=True, text=True).stdout
    syms = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 3:
            syms[p[2]] = int(p[0], 16)
    return syms


def qingke_csr_sites(elf: Path) -> list[int]:
    """Addresses of QingKe-only CSR writes (0xBC0): not in Unicorn's model."""
    out = subprocess.run([tool("objdump"), "-d", str(elf)], check=True, capture_output=True, text=True).stdout
    sites = []
    for line in out.splitlines():
        if "csrw\t0xbc0" in line or "csrw 0xbc0" in line:
            sites.append(int(line.split(":")[0].strip(), 16))
    return sites


def boot_model(flash) -> str:
    """RongYuan boot's start rule (the patches project's reading of it)."""
    if struct.unpack_from("<I", bytes(flash[RY_FLAG:RY_FLAG + 4]))[0] == 0x55AA55AA:
        return "boot"
    if bytes(flash[RY_LABEL:RY_LABEL + 16]) == LABEL:
        return "app"
    return "boot"


class Chip:
    """One CH584: flash and RAM outlive a reset; registers do not."""

    def __init__(self, image: bytes):
        self.flash = (ctypes.c_ubyte * CODE_FLASH)()
        ctypes.memset(self.flash, 0xFF, CODE_FLASH)
        ctypes.memmove(self.flash, b"\x5a" * RY_FLAG, RY_FLAG)          # the boot
        ctypes.memmove(ctypes.addressof(self.flash) + RY_FLAG + 4, DEV_ID, 4)
        ctypes.memmove(ctypes.addressof(self.flash) + RY_APP, image, len(image))
        ctypes.memmove(ctypes.addressof(self.flash) + RY_END, b"\xa5" * (CODE_FLASH - RY_END), CODE_FLASH - RY_END)
        self.ram = bytes(96 * 1024)
        self.keep = 0  # R8_GLOB_RESET_KEEP: 0 after a power-on, kept through other resets

    def snap(self, a: int, n: int) -> bytes:
        return bytes(self.flash[a:a + n])


class Run:
    def __init__(self, chip: Chip, syms: dict[str, int], csr_sites: list[int], loops: int = 40,
                 bus_reset_at: int = -1):
        self.chip, self.syms = chip, syms
        self.uc = uc = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
        uc.mem_map_ptr(0, CODE_FLASH, UC_PROT_ALL, ctypes.addressof(chip.flash))
        uc.mem_map(RAM_BASE, 96 * 1024, UC_PROT_ALL)
        uc.mem_write(RAM_BASE, chip.ram)
        uc.mem_map(RET, 0x1000, UC_PROT_ALL)
        uc.mem_write(RET, b"\x01\x00" * 0x800)  # c.nop
        self.regs: dict[int, int] = {}
        self.cycles = 0
        self.time_scale = 1
        self.loops, self.loops_wanted = 0, loops
        self.stop: str | None = None
        self.bad: list[str] = []
        self.erases: list[int] = []
        self.programs: list[tuple[int, int]] = []
        self.wdt_feeds = 0
        self.safe = 0          # safe-access window open (writes left)
        self.rom_we = False    # RB_ROM_CODE_WE
        self.fc = {"cmd": None, "bytes": [], "wel": False, "rd": 0}
        self.events: list[str] = []
        self.wdog_on = False
        self.last_feed = 0
        self.max_gap = 0
        self.bus_reset_at = bus_reset_at
        uc.mmio_map(0x40000000, 0x10000, self.rd, None, self.wr, None)
        uc.mmio_map(PFIC, 0x2000, self.rd_core, None, self.wr_core, None)
        uc.hook_add(UC_HOOK_BLOCK, self.on_block)
        uc.hook_add(UC_HOOK_MEM_WRITE, self.on_bus_flash_write, begin=0, end=CODE_FLASH - 1)
        self.fault_hooks = []
        for name, fn in (("board_task", self.on_loop), ("ch58x_fault", self.on_fault),
                         ("board_error_handler", self.on_fault)):
            h = uc.hook_add(UC_HOOK_CODE, fn, begin=syms[name], end=syms[name])
            if fn == self.on_fault:
                self.fault_hooks.append(h)
        for a in csr_sites:
            uc.hook_add(UC_HOOK_CODE, self.on_skip4, begin=a, end=a)
        uc.hook_add(UC_HOOK_CODE, self.on_ret, begin=RET, end=RET)

    # --- registers -------------------------------------------------------

    def get(self, a: int, default: int = 0) -> int:
        return self.regs.get(a, default)

    def rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if a == FLASH_CTRL:
            return 0  # never busy
        if a == FLASH_DATA8:
            return self.fc_read()
        if a == FLASH_DATA32:
            return self.fc["rd"] & 0xFFFFFFFF
        if a == SYS + 0x41:
            return 0x84  # CH584
        if a == SYS + 0x47:
            return self.chip.keep
        if a == SYS + 0x0A:  # HFCK_PWR_CTRL: crystal and PLL running
            return self.get(a, 0x14) | 0x14
        if a == SYS + 0x5A:  # ADC_CONVERT: done at once
            return self.get(a) & ~0x81
        if a == SYS + 0x5C and size >= 2:
            raw = 2048 if self.get(SYS + 0x59) & 0x08 else 2600
            return (~raw & 0xFFF) if self.get(SYS + 0x59) & 0x08 else raw
        if SYS + 0xA0 <= a < SYS + 0xE0:  # GPIO PA / PB
            base = SYS + 0xA0 if a < SYS + 0xC0 else SYS + 0xC0
            reg = (a - base) & ~3
            if reg == 4:  # PIN: outputs read back, inputs follow the pulls
                d, o, pu = self.get(base), self.get(base + 8), self.get(base + 0x10)
                v = (o & d) | (pu & ~d)
                return (v >> ((a - base - 4) * 8)) & ((1 << (size * 8)) - 1)
        v = 0
        for i in range(size):
            v |= self.get(a + i) << (8 * i)
        return v

    def wr(self, uc, off, size, value, _):
        a = 0x40000000 + off
        if a == SYS + 0x40:  # SAFE_ACCESS_SIG
            if value == 0x57:
                self.safe = -1
            elif value == 0xA8 and self.safe == -1:
                self.safe = 1
            else:
                self.safe = 0
            return
        if a == SYS + 0x44:  # GLOB_ROM_CFG (safe access)
            if self.safe != 1:
                self.bad.append("GLOB_ROM_CFG written outside safe access")
            self.rom_we = (value & 0xC0) == 0xC0  # RB_ROM_CODE_WE
        if a == SYS + 0x47:
            self.chip.keep = value & 0xFF
            return
        if a == SYS + 0x46 and not value & 0x01:  # RST_WDOG_CTRL: watchdog reset enable
            if self.safe != 1:
                self.bad.append("RST_WDOG_CTRL written outside safe access")
            self.wdog_on = bool(value & 0x02)
            self.last_feed = self.cycles
        if a == SYS + 0x46 and value & 0x01:  # RST_WDOG_CTRL software reset
            if value & 0x02:
                self.bad.append("software reset with the watchdog reset still on")
            if self.safe != 1:
                self.bad.append("software reset outside safe access")
            self.stop = "reset"
            self.events.append("reset")
            uc.emu_stop()
            return
        if a == SYS + 0x43 or (a == SYS and value == 0xAAAA):
            self.wdt_feeds += 1
            if a == SYS + 0x43:
                if self.wdog_on and self.time_scale == 1 and self.cycles - self.last_feed > self.max_gap:
                    self.max_gap = self.cycles - self.last_feed
                    self.max_gap_at = (self.uc.reg_read(UC_RISCV_REG_PC), self.uc.reg_read(UC_RISCV_REG_RA), self.loops)
                self.last_feed = self.cycles
        if a == SYS + 0x1A and size >= 2:  # PIN_CONFIG
            old = self.get(a) | (self.get(a + 1) << 8)
            if old & 0x40 and not value & 0x40:
                self.events.append("pullup-off")
        if a == USB and self.get(USB) & 0x20 and not value & 0x20:
            self.events.append("pullup-off")
        if a == USB + 6:  # INT_FG: a 1 clears the flag
            self.regs[a] = self.get(a) & ~value & 0xFF
            return
        if a == FLASH_CTRL:
            self.fc_ctrl(value & 0xFF)
        elif a == FLASH_DATA8:
            self.fc_out(value & 0xFF)
        elif a == FLASH_DATA32:
            self.fc["wd"] = value
        for i in range(size):
            self.regs[a + i] = (value >> (8 * i)) & 0xFF

    # --- flash controller ------------------------------------------------

    def fc_ctrl(self, v: int) -> None:
        fc = self.fc
        if v == 0x05:  # chip select: next data byte is a command
            fc["cmd"], fc["bytes"] = None, []
        elif v == 0x15:  # shift one byte of the 32-bit data word out
            if fc["cmd"] == 0x02 and len(fc["bytes"]) >= 3:
                w = fc.get("wd", 0xFFFFFFFF)
                k = fc.setdefault("k", 0)
                fc["bytes"].append((w >> (8 * (k % 4))) & 0xFF)
                fc["k"] = k + 1
        elif v in (0, 0x04):
            self.fc_finish()

    def fc_out(self, b: int) -> None:
        fc = self.fc
        if fc["cmd"] is None:
            fc["cmd"], fc["bytes"], fc["k"] = b, [], 0
            if b == 0x06:
                fc["wel"] = True
            return
        fc["bytes"].append(b)

    def fc_read(self) -> int:
        fc = self.fc
        if fc["cmd"] == 0x0B and len(fc["bytes"]) >= 5:
            addr = (fc["bytes"][0] << 16) | (fc["bytes"][1] << 8) | fc["bytes"][2]
            n = fc.setdefault("n", 0)
            a = addr + n
            fc["n"] = n + 1
            if 0x7F018 <= a < 0x7F018 + 6:
                b = MAC[a - 0x7F018]
            elif a < CODE_FLASH:
                b = self.chip.flash[a]
            else:
                b = 0xFF
            fc["rd"] = ((fc["rd"] >> 8) | (b << 24)) & 0xFFFFFFFF
            return b
        return 0  # status: never busy

    def fc_finish(self) -> None:
        fc = self.fc
        cmd, by = fc["cmd"], fc["bytes"]
        if cmd in (0x81, 0x02, 0x20, 0xD8, 0x01, 0x52, 0xC7, 0x60) and len(by) >= 1:
            if not self.rom_we:
                self.bad.append(f"flash command {cmd:#x} without RB_ROM_CODE_WE")
            if not fc["wel"]:
                self.bad.append(f"flash command {cmd:#x} without write enable")
            fc["wel"] = False
            if cmd not in (0x81, 0x02):
                self.bad.append(f"flash command {cmd:#x} (only page erase and page program expected)")
            elif len(by) >= 3:
                addr = (by[0] << 16) | (by[1] << 8) | by[2]
                if cmd == 0x81:
                    self.erases.append(addr)
                    self.allowed(addr, 256, "erase")
                    ctypes.memset(ctypes.addressof(self.chip.flash) + addr, 0xFF, 256)
                else:
                    data = by[3:]
                    if (addr & 0xFF) + len(data) > 256:
                        self.bad.append(f"page program across a 256-byte page at {addr:#x}")
                    self.allowed(addr, len(data), "program")
                    for i, b in enumerate(data):
                        if self.chip.flash[addr + i] != 0xFF:
                            self.bad.append(f"program over unerased flash at {addr + i:#x}")
                        self.chip.flash[addr + i] &= b
                    self.programs.append((addr, len(data)))
        fc["cmd"], fc["bytes"], fc["n"], fc["k"] = None, [], 0, 0

    def allowed(self, addr: int, n: int, what: str) -> None:
        own = self.syms["_ch58x_own_flash"]
        ok = (own <= addr and addr + n <= RY_END) or (RY_FLAG <= addr and addr + n <= RY_APP)
        if not ok:
            self.bad.append(f"{what} at {addr:#x} outside Soul's pages and the flag page")

    # --- core ------------------------------------------------------------

    def rd_core(self, uc, off, size, _):
        a = PFIC + off
        if SYSTICK + 8 <= a < SYSTICK + 0xC:
            c = self.cycles & 0xFFFFFFFF if self.regs.get(SYSTICK, 0) & 1 else 0
            return (c >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)
        return (self.regs.get(a & ~3, 0) >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)

    def wr_core(self, uc, off, size, value, _):
        a = PFIC + off
        if a == SYSTICK + 8:
            self.cycles = value
        if PFIC + 0x100 <= a < PFIC + 0x120:  # IENR: a 1 enables (kept until IRER)
            self.regs[a & ~3] = self.regs.get(a & ~3, 0) | value
            return
        if PFIC + 0x180 <= a < PFIC + 0x1A0:  # IRER: a 1 disables
            self.regs[(a & ~3) - 0x80] = self.regs.get((a & ~3) - 0x80, 0) & ~value
            return
        self.regs[a & ~3] = value

    # --- hooks -----------------------------------------------------------

    def on_block(self, uc, addr, size, _):
        self.cycles += max(1, size // 3) * self.time_scale

    def on_bus_flash_write(self, uc, access, addr, size, value, _):
        self.bad.append(f"bus write to code flash at {addr:#x}")

    def on_loop(self, uc, addr, size, _):
        self.loops += 1
        if self.wdog_on and self.time_scale == 1:  # a main-loop pass: the tick feeds for 4 s more
            self.max_gap = max(self.max_gap, self.cycles - self.last_feed)
            self.last_feed = self.cycles
        if self.loops == self.bus_reset_at:  # a PC resets the bus (and never sets the keyboard up)
            self.bus_reset_cycles = self.cycles
            uc.mem_write(self.syms["ch58x_usb_bus_resets"], (1).to_bytes(4, "little"))
        if self.loops >= self.loops_wanted:
            self.stop = "loop"
            uc.emu_stop()

    def let_faults_run(self) -> None:
        """Run the fault handlers themselves (the safety-net checks)."""
        for h in self.fault_hooks:
            self.uc.hook_del(h)
        self.fault_hooks = []

    def on_fault(self, uc, addr, size, _):
        self.stop = "fault"
        uc.emu_stop()

    def on_skip4(self, uc, addr, size, _):
        uc.reg_write(UC_RISCV_REG_PC, addr + 4)

    def on_ret(self, uc, addr, size, _):
        self.stop = "returned"
        uc.emu_stop()

    def go(self, entry: int, max_insns: int = 300_000_000) -> str:
        self.stop = None
        try:
            self.uc.emu_start(entry, 0xFFFFFFFF, count=max_insns)
        except UcError as e:
            self.stop = f"error {e} at pc {self.uc.reg_read(UC_RISCV_REG_PC):#x}"
        self.chip.ram = bytes(self.uc.mem_read(RAM_BASE, 96 * 1024))
        return self.stop or "ran out of instructions"

    def call(self, fn: str, *args: int, max_insns: int = 200_000_000) -> tuple[str, int]:
        # The stack pointer is put back afterwards: without that each call
        # took 256 bytes for good and long runs ran into .bss
        sp = self.uc.reg_read(UC_RISCV_REG_SP)
        self.uc.reg_write(UC_RISCV_REG_SP, (sp - 256) & ~15)
        for r, v in zip((UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_A3), args):
            self.uc.reg_write(r, v)
        self.uc.reg_write(UC_RISCV_REG_RA, RET)
        stop = self.go(self.syms[fn], max_insns)
        out = self.uc.reg_read(UC_RISCV_REG_A0)
        self.uc.reg_write(UC_RISCV_REG_SP, sp)
        return stop, out


class Host:
    """A PC on the USB port, as far as the controller's registers show it:
    the interrupt flags and status are set, dcd_int_handler runs (as the
    USB interrupt would), then TinyUSB's task."""

    def __init__(self, r: Run):
        self.r = r
        self.ep0 = self.dma(0)

    def dma(self, ep: int) -> int:
        a = USB + 0x10 + 4 * ep if ep < 4 else USB + 0x54 + 4 * (ep - 5)
        return sum(self.r.get(a + i) << (8 * i) for i in range(4))

    def ctrl(self, ep: int) -> int:
        return self.r.get(USB + 0x22 + 4 * ep if ep < 5 else USB + 0x66 + 4 * (ep - 5))

    def tlen(self, ep: int) -> int:
        return self.r.get(USB + 0x20 + 4 * ep if ep < 5 else USB + 0x64 + 4 * (ep - 5))

    def irq(self, fg: int, st: int = 0, rx_len: int = 0) -> bool:
        r = self.r
        r.regs[USB + 6], r.regs[USB + 7], r.regs[USB + 8] = fg, st, rx_len
        stop, _ = r.call("dcd_int_handler", 0)
        cleared = r.get(USB + 6) & fg == 0
        stop2, _ = r.call("tud_task_ext", 0, 0)
        return stop == "returned" and stop2 == "returned" and cleared

    def setup(self, pkt: bytes) -> bool:
        self.r.uc.mem_write(self.ep0, pkt)
        return self.irq(0x02, 0x80 | 0x30)

    def in_data(self, limit: int = 32) -> bytes | None:
        """IN packets on EP0 until a short one (the controller sends
        T_LEN bytes from the buffer while T_RES is ACK)."""
        out = b""
        for _ in range(limit):
            c = self.ctrl(0)
            if c & 0x03 != 0x00:
                return None
            n = self.tlen(0)
            out += bytes(self.r.uc.mem_read(self.ep0, n))
            if not self.irq(0x02, 0x40 | 0x20):
                return None
            if n < 64:
                return out
        return None

    def status_out(self) -> bool:
        return self.ctrl(0) & 0x0C == 0x00 and self.irq(0x02, 0x40 | 0x00, 0)

    def status_in(self) -> bool:
        return self.ctrl(0) & 0x03 == 0x00 and self.tlen(0) == 0 and self.irq(0x02, 0x40 | 0x20)


def usb_host(r: Run, quiet: bool = False) -> None:
    global check
    if quiet:
        real, fails_before = check, len(FAILS)

        def check(ok: bool, what: str) -> None:  # noqa: F811 (only failures are shown)
            if not ok:
                real(ok, what)
    h = Host(r)
    check(h.irq(0x01), "USB bus reset handled (flag cleared)")
    check(r.get(USB + 3) == 0, "  address 0")
    # GET_DESCRIPTOR(device, 64)
    ok = h.setup(bytes([0x80, 6, 0, 1, 0, 0, 64, 0]))
    c = h.ctrl(0)
    check(ok and c & 0x40 and c & 0x80, f"SETUP taken, data and status stages start at DATA1 (CTRL {c:#04x})")
    dev = h.in_data()
    check(dev is not None and len(dev) == 18 and dev[1] == 1, f"device descriptor sent ({len(dev or b'')} bytes)")
    if dev:
        vid, pid = struct.unpack_from("<HH", dev, 8)
        check((vid, pid) == (0x1209, 0x0001), f"  VID:PID {vid:04x}:{pid:04x}")
        check(not h.ctrl(0) & 0x40, "  IN toggle moved on after the packet")
    check(h.status_out(), "  status stage (OUT, zero length) accepted")
    # SET_ADDRESS 7: the address only after the status stage
    ok = h.setup(bytes([0x00, 5, 7, 0, 0, 0, 0, 0]))
    check(ok and r.get(USB + 3) == 0, "SET_ADDRESS: still address 0 before the status stage")
    check(h.status_in() and r.get(USB + 3) == 7, f"  address {r.get(USB + 3)} after the status stage")
    # GET_DESCRIPTOR(configuration, 255): several 64-byte packets
    h.setup(bytes([0x80, 6, 0, 2, 0, 0, 255, 0]))
    cfg = h.in_data()
    total = struct.unpack_from("<H", cfg, 2)[0] if cfg and len(cfg) >= 4 else -1
    check(cfg is not None and len(cfg) == min(total, 255) and cfg[1] == 2,
          f"configuration descriptor sent in 64-byte packets ({len(cfg or b'')} of {total} bytes)")
    check(h.status_out(), "  status stage accepted")
    eps = []
    i = 0
    while cfg and i + 1 < len(cfg) and cfg[i]:
        if cfg[i + 1] == 5:
            eps.append((cfg[i + 2], cfg[i + 3] & 3, struct.unpack_from("<H", cfg, i + 4)[0]))
        i += cfg[i]
    check(eps and all((a & 0x7F) < 8 and mps <= 64 and t != 1 for a, t, mps in eps),
          f"endpoints fit the controller: {[hex(a) for a, _, _ in eps]}")
    # SET_CONFIGURATION 1: endpoints opened, OUT endpoints ready to receive
    h.setup(bytes([0x00, 9, 1, 0, 0, 0, 0, 0]))
    check(h.status_in(), "SET_CONFIGURATION: status stage")
    stop, mounted = r.call("tud_mounted")
    check(stop == "returned" and mounted == 1, "TinyUSB: mounted")
    outs = [a for a, _, _ in eps if not a & 0x80]
    ins = [a & 0x7F for a, _, _ in eps if a & 0x80]
    check(all(h.ctrl(a) & 0x0C == 0x00 for a in outs), "OUT endpoints answer ACK (a transfer is waiting)")
    check(all(h.ctrl(a) & 0x03 in (0x00, 0x02) for a in ins), "IN endpoints NAK or loaded")
    # A packet on the first OUT endpoint (raw HID) with the right toggle is
    # taken; the same packet again (wrong toggle) is dropped
    if outs:
        ep = outs[0]
        before = h.ctrl(ep) & 0x80
        h.r.uc.mem_write(h.dma(ep), bytes(64))
        h.irq(0x02, 0x40 | ep, 64)
        check((h.ctrl(ep) & 0x80) != before, f"OUT on EP{ep}: toggle moved on")
        before = h.ctrl(ep) & 0x80
        h.irq(0x02, 0x00 | ep, 64)
        check((h.ctrl(ep) & 0x80) == before, f"  a repeat (toggle mismatch) dropped")
    if quiet:
        check = real


def safety_net(image: bytes, syms: dict[str, int], sites: list[int], first: Run) -> None:
    print(" -- safety net")
    WDT = 256 * 131072  # the 8-bit watchdog at 62.4 MHz: 0.54 s
    check(first.wdog_on, "watchdog reset on after the start")
    check(first.max_gap < 4 * F_CPU, f"first start: never 4 s without a main-loop pass or a feed "
          f"(longest {first.max_gap / F_CPU * 1000:.0f} ms; flash erase time not modelled)")
    st = first.regs.get(SYSTICK, 0)
    ienr = first.regs.get(PFIC + 0x100, 0)
    mstatus = first.uc.reg_read(UC_RISCV_REG_MSTATUS)
    check(st & 0x7 == 0x7 and ienr & (1 << 12) and mstatus & 0x8,
          f"SysTick interrupt on (CTLR {st:#x}), its source and interrupts enabled")
    # The tick feeds while the main loop ran in the last 4 s, not after
    feeds = first.wdt_feeds
    stop, _ = first.call("ch58x_rescue_tick")
    fed = first.wdt_feeds - feeds
    first.cycles += 5 * F_CPU
    feeds = first.wdt_feeds
    stop2, _ = first.call("ch58x_rescue_tick")
    check(stop == stop2 == "returned" and fed == 1 and first.wdt_feeds == feeds,
          "tick: feeds the watchdog after a main-loop pass, stops 4 s after the last one")
    check(WDT // F_CPU == 0, "  (then the 0.54 s watchdog resets the chip)")
    chip = Chip(image)
    r = Run(chip, syms, sites)
    stop = r.go(RY_APP)
    check(stop == "loop" and chip.keep == 0xA1, f"power-on: first start counted (keep {chip.keep:#04x})")
    for want in (0xA2, 0xA3):
        r = Run(chip, syms, sites)
        stop = r.go(RY_APP)
        check(stop == "loop" and chip.keep == want and boot_model(chip.flash) == "app",
              f"another start without a PC setting it up: keep {chip.keep:#04x}, still Soul")
    r = Run(chip, syms, sites)
    stop = r.go(RY_APP)
    check(stop == "reset" and chip.keep == 0xA0 and boot_model(chip.flash) == "boot" and not r.bad,
          f"after {chip.keep and 3} failed starts: RongYuan's boot by itself, count cleared ({stop})")
    check(chip.snap(RY_FLAG, 8) == struct.pack("<I", 0x55AA55AA) + DEV_ID, "  flag written, board id kept")
    # A PC is there (bus reset) but never sets the keyboard up: restart after 5 s
    chip = Chip(image)
    r = Run(chip, syms, sites, loops=10**9, bus_reset_at=50)
    r.time_scale = 200
    stop = r.go(RY_APP, 900_000_000)
    ms = (r.cycles - getattr(r, "bus_reset_cycles", 0)) * 1000 // F_CPU
    check(stop == "reset" and boot_model(chip.flash) == "app" and chip.keep == 0xA1,
          f"PC there, not set up: a plain restart after {ms} ms (one failed start, Soul stays)")
    check(4900 <= ms <= 7000, "  about 5 s after the bus reset")
    # No PC at all: keeps running, never erases itself
    chip = Chip(image)
    r = Run(chip, syms, sites, loops=6000)
    r.time_scale = 200
    stop = r.go(RY_APP, 900_000_000)
    ms = r.cycles * 1000 // F_CPU
    check(stop == "loop" and ms > 30_000 and boot_model(chip.flash) == "app",
          f"no PC (a charger): still running after {ms // 1000} s, no restart")
    # Set up by a PC: the count is cleared
    chip = Chip(image)
    chip.keep = 0xA2
    r = Run(chip, syms, sites)
    r.go(RY_APP)
    usb_host(r, quiet=True)
    stop, _ = r.call("ch58x_rescue_task")
    check(stop == "returned" and chip.keep == 0xA0, f"set up by a PC: count cleared (keep {chip.keep:#04x})")
    # A fault: the boot at once
    chip = Chip(image)
    r = Run(chip, syms, sites)
    r.go(RY_APP)
    r.let_faults_run()
    stop, _ = r.call("ch58x_fault")
    check(stop == "reset" and boot_model(chip.flash) == "boot" and not r.bad, "a fault: RongYuan's boot at once")
    chip = Chip(image)
    r = Run(chip, syms, sites)
    r.go(RY_APP)
    r.let_faults_run()
    stop, _ = r.call("board_error_handler")
    check(stop == "reset" and boot_model(chip.flash) == "boot", "Soul's error handler: RongYuan's boot")


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "soul-ch58x"
    if not folder.is_absolute():
        folder = ROOT / folder
    stock = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    elf, binf = folder / "firmware.elf", folder / "firmware.bin"
    if not elf.exists():
        print(f"{folder} not built (python3 build.py -k soul-ch58x)")
        sys.exit(1)
    syms = symbols(elf)
    image = binf.read_bytes()
    sites = qingke_csr_sites(elf)
    own = syms["_ch58x_own_flash"]
    print(f"== {folder.name}: image {len(image)} bytes at {RY_APP:#x}, own pages {own:#x}..{RY_END:#x}")

    # 1. image layout
    ins = struct.unpack_from("<I", image, 0)[0]
    check(ins & 0x7F == 0x6F and syms["_ch58x_vectors"] == RY_APP, "entry 0 at 0x5000 is a jump")
    check(struct.unpack_from("<I", image, 0x14)[0] == 0xF3F9BDA9 and syms["_ch58x_vector_base"] == RY_APP + 4,
          "vector table at 0x5004 with WCH's word 0xF3F9BDA9 at 0x5014 (as WCH's start-up)")
    check(image[0x1A0:0x1A8] == b"SOULCH58", "Soul's info block at 0x51A0")
    check(image[0x300:0x310] == LABEL, f"chip label at 0x5300: {image[0x300:0x310]!r}")
    check(RY_APP + len(image) <= own, f"image ends at {RY_APP + len(image):#x}, before Soul's pages")
    size = struct.unpack_from("<I", image, 0x1A0 + 16)[0]
    check(size == len(image), "info block size matches the image")
    if stock and stock.exists():
        s = stock.read_bytes()
        if len(s) > RY_APP and s[RY_APP + 0x300:RY_APP + 0x310] == LABEL:
            s = s[RY_APP:]  # a whole-flash image (boot included): the program part
        check(s[0x300:0x310] == LABEL, f"stock image {stock.name}: same label at 0x5300 ({s[0x300:0x310]!r})")
        check(struct.unpack_from("<I", s, 0)[0] & 0x7F == 0x6F and struct.unpack_from("<I", s, 0x14)[0] == 0xF3F9BDA9,
              "stock image: also a jump at 0x5000 and WCH's word at 0x5014")

    chip = Chip(image)
    check(boot_model(chip.flash) == "app", "boot model: starts the program at 0x5000")

    # 2. reset as the boot leaves it: its stack, junk in the registers
    r = Run(chip, syms, sites)
    r.uc.reg_write(UC_RISCV_REG_SP, RAM_BASE + 0x3F00)
    r.uc.reg_write(UC_RISCV_REG_RA, 0x1234)
    stop = r.go(RY_APP)
    print(f" -- first boot: {stop}, {r.loops} main loop passes, {len(r.programs)} page programs, "
          f"{len(r.erases)} page erases")
    check(stop == "loop", "reaches the main loop")
    if stop != "loop":
        print(f"\n{len(FAILS)} failed")
        sys.exit(1)
    clk = r.get(SYS + 0x08) | (r.get(SYS + 0x09) << 8)
    check(clk & 0x1F == 5 and clk & 0x40 and clk & 0x300 == 0x300,
          f"system clock: PLL from the 32 MHz crystal / 5 = 62.4 MHz (CLK_SYS_CFG {clk:#06x})")
    check(r.get(SYS + 0x0A) & 0x10, "PLL powered")
    pin = r.get(SYS + 0x1A) | (r.get(SYS + 0x1B) << 8)
    check(pin & 0x80 and pin & 0x40, f"PB10/PB11 to USB with the D+ pull-up (PIN_CONFIG {pin:#06x})")
    check(not r.get(SYS + 0x0D) & 0x10, "USB clock on")
    ctrl = r.get(USB)
    check(ctrl & 0x20 and ctrl & 0x01 and ctrl & 0x08 and not ctrl & 0x80,
          f"USB controller: device, DMA, pull-up, NAK while busy (CTRL {ctrl:#04x})")
    check(r.get(USB + 1) & 0x01, "USB port enabled")
    check(r.get(USB + 2) == 0x07, "USB interrupts: bus reset, transfer, suspend")
    dmas = []
    for n in (0, 1, 2, 3, 5, 6, 7):
        a = USB + 0x10 + 4 * n if n < 4 else USB + 0x54 + 4 * (n - 5)
        dmas.append(sum(r.get(a + i) << (8 * i) for i in range(4)))
    check(all(RAM_BASE <= d < RAM_BASE + 96 * 1024 - 192 and d % 4 == 0 for d in dmas),
          "every endpoint buffer in RAM, 4-byte aligned")
    check(r.get(USB + 0x0C) == 0xCC and r.get(USB + 0x0D) == 0xCC and r.get(USB + 0x0E) == 0x3F,
          "endpoints 1-7 both directions on")
    check(r.get(USB + 0x22) & 0x0F == 0x0A, "EP0 answers NAK until a SETUP")
    check(r.wdt_feeds > 0, f"watchdog fed ({r.wdt_feeds})")
    check(r.uc.mem_read(syms["sa_state"], 1)[0] == 0, "erased flash: no wiring block (Soul AT32 state none)")

    # 3. flash
    check(not r.bad, "flash: " + ("; ".join(sorted(set(r.bad))[:4]) or "only Soul's pages, write enable on, erased first"))
    check(r.programs and min(a for a, _ in r.programs) >= own + 8192,
          "first boot: settings written past the wiring pages")
    check(chip.snap(0, RY_FLAG) == b"\x5a" * RY_FLAG, "the boot (0x0000-0x3FFF) untouched")
    check(chip.snap(RY_FLAG, 8) == b"\xff" * 4 + DEV_ID, "the flag page untouched")
    check(chip.snap(RY_APP, len(image)) == image, "Soul's code untouched")
    check(chip.snap(RY_END, CODE_FLASH - RY_END) == b"\xa5" * (CODE_FLASH - RY_END),
          "the stock firmware's area (0x60000-0x6FFFF) untouched")
    # Second boot: the settings are found. Since 2.10 the store tidies its
    # write log once it is past half full (wear_leveling.c): a busy first
    # boot is folded into one fresh copy at the second boot's first idle
    # moment. It must hold what the first boot left, and a third boot then
    # writes nothing.
    wl, size = syms["wl_cache"], 8192
    cache1 = bytes(r.uc.mem_read(wl, size))
    r2 = Run(chip, syms, sites)
    stop2 = r2.go(RY_APP)
    cache2 = bytes(r2.uc.mem_read(wl, size))
    # (the third boot would count as one more failed start, which the safety
    # net checks below must not see)
    keep = chip.keep
    rb3 = Run(chip, syms, sites)
    stop3 = rb3.go(RY_APP)
    chip.keep = keep
    check(stop2 == "loop" and stop3 == "loop" and cache2 == cache1 and not rb3.programs and not rb3.erases,
          f"second boot finds the settings ({len(r2.programs)} programs, {len(r2.erases)} erases; "
          f"third boot {len(rb3.programs)} / {len(rb3.erases)})")

    # 4. serial number, read-memory
    buf = RAM_BASE + 96 * 1024 - 0x400
    stop, n = r2.call("board_serial", buf)
    ser = bytes(r2.uc.mem_read(buf, 12)).decode(errors="replace")
    check(stop == "returned" and n == 12 and ser == "665544332211", f"serial number from the MAC: {ser}")
    stop, ok = r2.call("board_read_memory", 0, 16, buf)
    check(stop == "returned" and ok == 0, "read-memory refuses the boot (0x0000)")
    stop, ok = r2.call("board_read_memory", own, 64, buf)
    check(stop == "returned" and ok == 1 and bytes(r2.uc.mem_read(buf, 64)) == chip.snap(own, 64),
          "read-memory gives Soul's pages")
    stop, ok = r2.call("board_read_memory", CODE_FLASH, 16, buf)
    check(stop == "returned" and ok == 0, "read-memory refuses past the code flash")

    # 4b. USB: a PC enumerating the keyboard, through dcd_ch58x.c
    usb_host(r2)

    # 5. update mode: the RongYuan boot
    before = chip.snap(0, CODE_FLASH)
    r3 = Run(chip, syms, sites)
    r3.go(RY_APP)
    r3.events.clear()
    r3.erases.clear()
    r3.programs.clear()
    r3.time_scale = 50
    stop, _ = r3.call("board_enter_bootloader")
    check(stop == "reset", f"board_enter_bootloader ends in a software reset ({stop})")
    check(r3.events[:1] == ["pullup-off"] and r3.events[-1:] == ["reset"], f"USB pull-up off first ({r3.events})")
    check(chip.snap(RY_FLAG, 8) == struct.pack("<I", 0x55AA55AA) + DEV_ID,
          "flag page: 0x55AA55AA at 0x4000, the board id at 0x4004 kept")
    check(all(RY_FLAG <= a < RY_APP for a in r3.erases) and len(r3.erases) == 16, "only the flag page erased")
    after = chip.snap(0, CODE_FLASH)
    check(after[:RY_FLAG] == before[:RY_FLAG] and after[RY_APP:] == before[RY_APP:],
          "everything but the flag page as it was (Soul's pages kept for the PC to read)")
    check(not r3.bad, "flash: " + ("; ".join(sorted(set(r3.bad))[:4]) or "flag page only, write enable on"))
    check(boot_model(chip.flash) == "boot", "boot model: now stays in the boot (USB 3151:5057)")

    # 7. the safety net
    safety_net(image, syms, sites, r)

    # 6. leave to stock: the wiring page goes too
    chip2 = Chip(image)
    r4 = Run(chip2, syms, sites)
    r4.go(RY_APP)
    ctypes.memmove(ctypes.addressof(chip2.flash) + own, b"\x00" * 16, 16)  # a stand-in wiring block
    r4.erases.clear()
    r4.time_scale = 50
    stop, _ = r4.call("sa_hw_leave", 1)
    check(stop == "reset", f"sa_hw_leave(1) ends in a reset ({stop})")
    check(chip2.snap(own, 4096) == b"\xff" * 4096, "  the wiring page erased")
    check(boot_model(chip2.flash) == "boot", "  and the boot keeps the board")
    check(not r4.bad, "  flash: " + ("; ".join(sorted(set(r4.bad))[:4]) or "own pages and the flag page only"))

    print(f"\n{len(FAILS)} failed" if FAILS else "\nall checks passed")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    main()
