"""Run the Soul N32G build (Nations N32G43x, MCHOSE Ace 60) in Unicorn.

usage: python3 check_n32g_emu.py build/soul-n32g/firmware.elf
(reads firmware.bin from the same folder)

NOT a test on a chip. The N32G43x is modelled only as far as this firmware
uses it, from the register maps in Nations' N32G43x SDK (n32g43x.h,
BSD-style licence):

  - RCC: ready bits follow the enable bits (the crystal can be left out),
    the clock switch status, the reset flags (power-on / watchdog).
  - FLASH: unlock keys, page erase (PER + ADD + START) and word programming
    (PG + a store) on a model of the 128 KB flash. The maker's bootloader
    (0x08000000-0x08003FFF) is a fixed pattern that must never change. Every
    erase and every programmed word is logged; OPTKEY writes are logged too
    (there must be none).
  - IWDG: the key writes, prescaler and reload.
  - ADC: ready, calibration, a software-started conversion, a value per
    channel.
  - GPIO: mode / pull / output registers, PBSC / PBC; a pin reads back the
    level it drives, or its pull.
  - USB_FS (the STM32F103 FSDEV core): the endpoint registers with their
    toggle / clear-on-0 bits, ISTR, DADDR and the 512-byte packet memory on
    its 32-bit stride; a small host in this file plays bus reset,
    GET_DESCRIPTOR, SET_ADDRESS, SET_CONFIGURATION and one raw HID command
    (INFO 0xD8).
  - Cortex-M: DWT cycle counter, AIRCR system reset (ends a run).

No interrupts run: the USB interrupt handler is called by hand after each
event the host model raises, then TinyUSB's task, as the main loop would.
"""
import struct
import subprocess
import shutil
import sys
from pathlib import Path

from unicorn import (UC_ARCH_ARM, UC_HOOK_MEM_WRITE, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB,
                     Uc, UcError)
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP)

NM = shutil.which("arm-none-eabi-nm") or "arm-none-eabi-nm"
FLASH, FLASH_SIZE, PAGE = 0x08000000, 0x20000, 0x800
APP = 0x08004000
SYSMEM = 0x1FFFF000                  # UCID / UID / DBGMCU_ID / option bytes
UID = 0x1FFFF7F0
RAM, RAM_SIZE = 0x20000000, 0x8000
RET = 0x0801FFF0                     # a return address the code never reaches
IWDGB, USBB, PMA, PWRB = 0x40003000, 0x40005C00, 0x40006000, 0x40007000
AFEC_DP = 0x40001824
GPIOA_ = 0x40010800
ADCB, RCCB, FLASHB = 0x40020800, 0x40021000, 0x40022000
AIRCR, CYCCNT = 0xE000ED0C, 0xE0001004
PORRST, IWDGRST, RMRST = 0x08000000, 0x20000000, 0x01000000
BOOT_PATTERN = b"MCHOSE-BL-STOCK!"
PORT_NAMES = "ABCDEFGH"

fails: list[str] = []
checks = 0


def check(cond, what):
    global checks
    checks += 1
    if not cond:
        fails.append(what)
        print("FAIL", what)


def symbols(elf: Path) -> dict[str, int]:
    syms = {}
    out = subprocess.run([NM, str(elf)], capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 3:
            syms[parts[2]] = int(parts[0], 16)
    return syms


def expected_pin(fp: int, hse: bool):
    """The N32G43x pin behind AT32 finder pin fp (docs/MCHOSE.md table)."""
    port, n = fp // 16, fp % 16
    if port == 0:
        return None if 11 <= n <= 14 else fp
    if port in (1, 2):
        return None if n >= 14 else fp
    if port == 3:
        return fp if n == 2 else None
    if port == 5:
        if n == 4:
            return 16 + 14
        if n == 5:
            return 16 + 15
        if n in (6, 7) and not hse:
            return 48 + n - 6
    return None


def pin_name(p):
    return f"P{PORT_NAMES[p // 16]}{p % 16}"


class Usb:
    """USB_FS (FSDEV) as its driver sees it."""
    TOGGLE, CLR0, RW, SETUP = 0x7070, 0x8080, 0x070F, 0x0800

    def __init__(self):
        self.ep = [0] * 8
        self.cntr = 0x0003
        self.flags = 0                # ISTR bits 8..14
        self.daddr = 0
        self.btable = 0

    def istr(self):
        v = self.flags
        for i, r in enumerate(self.ep):
            if r & 0x8080:
                v |= 0x8000 | i | (0x10 if r & 0x8000 else 0)
                break
        return v

    def read(self, off):
        if off < 0x20:
            return self.ep[off // 4]
        return {0x40: self.cntr, 0x44: self.istr(), 0x48: 0, 0x4C: self.daddr,
                0x50: self.btable}.get(off, 0)

    def write(self, off, v):
        v &= 0xFFFF
        if off < 0x20:
            i = off // 4
            old = self.ep[i]
            self.ep[i] = ((v & self.RW) | ((old ^ v) & self.TOGGLE) | (old & v & self.CLR0) |
                          (old & self.SETUP))
        elif off == 0x40:
            self.cntr = v
        elif off == 0x44:
            self.flags &= v & 0x7F00
        elif off == 0x4C:
            self.daddr = v
        elif off == 0x50:
            self.btable = v

    def set_stat(self, i, rx, stat):
        sh = 12 if rx else 4
        self.ep[i] = (self.ep[i] & ~(3 << sh)) | (stat << sh)

    def stat(self, i, rx):
        return self.ep[i] >> (12 if rx else 4) & 3


class Chip:
    def __init__(self, elf: Path, hse=True, ctrlsts=PORRST, rescue_words=None):
        self.syms = symbols(elf)
        img = (elf.parent / "firmware.bin").read_bytes()
        self.img = img
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(FLASH, FLASH_SIZE)
        boot = (BOOT_PATTERN * (0x4000 // len(BOOT_PATTERN)))
        self.boot_region = boot
        uc.mem_write(FLASH, boot + b"\xff" * (FLASH_SIZE - 0x4000))
        uc.mem_write(APP, img)
        uc.mem_map(SYSMEM, 0x1000)
        uc.mem_write(SYSMEM, b"\xff" * 0x1000)
        uc.mem_write(UID, bytes(range(0x11, 0x11 + 12)))
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, b"\xa5" * RAM_SIZE)
        if rescue_words:
            uc.mem_write(self.syms["_board_rescue"], struct.pack("<3I", *rescue_words))
        uc.mem_map(PMA, 0x1000)
        uc.mmio_map(0x40000000, PMA - 0x40000000, self._rd, None, self._wr, None)
        hi = PMA + 0x1000 - 0x40000000                  # callbacks get offsets from each map's start
        uc.mmio_map(PMA + 0x1000, 0x40030000 - PMA - 0x1000,
                    lambda u, off, size, d: self._rd(u, off + hi, size, d), None,
                    lambda u, off, size, v, d: self._wr(u, off + hi, size, v, d), None)
        uc.mmio_map(0xE0000000, 0x100000, self._ppb_rd, None, self._ppb_wr, None)
        self.hse = hse
        self.sh: dict[int, int] = {RCCB + 0x24: ctrlsts, FLASHB + 0x10: 0x80,
                                   PWRB: 0x0400}   # flash locked, regulator at 1.0 V
        self.writes: list[tuple[int, int]] = []
        self.flash_unlock_step = 0
        self.erases: list[int] = []
        self.programs: list[tuple[int, int, int]] = []   # (addr, old, new)
        self.bad_programs: list[str] = []
        self.optkey_writes = 0
        self.iwdg_keys: list[int] = []
        self.adc_values = {n: 1000 + n * 37 for n in range(19)}
        self.adc_conversions: list[int] = []
        self.ext_level: dict[int, int] = {}
        self.gpio_writes: list[tuple[int, int, int]] = []
        self.resets = 0
        self.cyc = 0
        self.usb = Usb()
        self.calls = {}
        if "timer_read" in self.syms and ("counter" in self.syms or "sa_ms" in self.syms):
            self.calls[self.syms["timer_read"] & ~1] = self._tick
            a = self.syms["timer_read"] & ~1
            uc.hook_add(UC_HOOK_CODE, self._on_code, begin=a, end=a)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._flash_store, begin=FLASH, end=FLASH + FLASH_SIZE - 1)

    # helpers

    def r32(self, a):
        return struct.unpack("<I", self.uc.mem_read(a, 4))[0]

    def w32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v & 0xFFFFFFFF))

    def _tick(self):
        # A millisecond each time it is asked for. (The scan runs by itself:
        # milliseconds come from the cycle counter, soul_chain_port.h)
        a = self.syms.get("counter")
        if a:
            self.w32(a, self.r32(a) + 1)
        else:
            self.cyc = (self.cyc + 96000) & 0xFFFFFFFF

    def _on_code(self, uc, addr, size, _):
        fn = self.calls.get(addr)
        if fn:
            fn()

    def pma16(self, local):
        return struct.unpack("<H", self.uc.mem_read(PMA + 2 * local, 2))[0]

    def pma16w(self, local, v):
        self.uc.mem_write(PMA + 2 * local, struct.pack("<H", v & 0xFFFF))

    def bt(self, i, rx):
        base = self.usb.btable + i * 8 + (4 if rx else 0)
        return self.pma16(base), base + 2

    def pma_read(self, local, n):
        out = bytearray()
        for k in range(0, n, 2):
            out += struct.pack("<H", self.pma16(local + k))
        return bytes(out[:n])

    def pma_write(self, local, data):
        data = bytes(data) + b"\0" * (len(data) & 1)
        for k in range(0, len(data), 2):
            self.pma16w(local + k, data[k] | data[k + 1] << 8)

    # flash stores (the program's own word programming)

    def _flash_store(self, uc, access, addr, size, value, _):
        old = self.r32(addr & ~3)
        ctl = self.sh.get(FLASHB + 0x10, 0)
        self.programs.append((addr, old, value))
        if size != 4 or addr & 3:
            self.bad_programs.append(f"{size}-byte store at {addr:#x}")
        elif not ctl & 1 or ctl & 0x80:
            self.bad_programs.append(f"store at {addr:#x} without PG / unlocked")
        elif old != 0xFFFFFFFF:
            self.bad_programs.append(f"programmed a word that was not erased at {addr:#x}")
        elif addr < APP:
            self.bad_programs.append(f"programmed the maker's bootloader at {addr:#x}")

    # Cortex-M private bus

    def _ppb_rd(self, uc, off, size, _):
        a = 0xE0000000 + off
        if a == CYCCNT:
            self.cyc = (self.cyc + 1000) & 0xFFFFFFFF
            return self.cyc
        return self.sh.get(a & ~3, 0)

    def _ppb_wr(self, uc, off, size, v, _):
        a = 0xE0000000 + off
        if a == AIRCR and (v >> 16) == 0x05FA and v & 4:
            self.resets += 1
            uc.emu_stop()
        self.sh[a & ~3] = v

    # peripherals

    def _rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if USBB <= a < USBB + 0x400:
            return self.usb.read(a - USBB)
        if a == RCCB:                                   # CTRL: ready = enabled
            v = self.sh.get(a, 0x3)
            v |= (v & 1) << 1
            if self.hse and v & 0x10000:
                v |= 0x20000
            if v & 0x1000000:
                v |= 0x2000000
            return v
        if a == RCCB + 4:                               # CFG: SCLKSTS follows SCLKSW
            v = self.sh.get(a, 0)
            return (v & ~0xC) | ((v & 3) << 2)
        if a == FLASHB + 0x0C:                          # STS: never busy
            return self.sh.get(a, 0) & ~1
        if a == IWDGB + 0x0C:
            return 0
        if a == ADCB + 0x58:                            # CTRL3: ready
            return self.sh.get(a, 0) | 0x20
        if a == ADCB + 0x4C:                            # DAT
            return self.sh.get(a, 0)
        if GPIOA_ <= a < GPIOA_ + 0x400 * 7 and (a - GPIOA_) % 0x400 == 0x10:
            return self._pid((a - GPIOA_) // 0x400)
        return self.sh.get(a & ~3, 0)

    def _pid(self, port):
        b = GPIOA_ + 0x400 * port
        mode, pupd, pod = self.sh.get(b, 0), self.sh.get(b + 0xC, 0), self.sh.get(b + 0x14, 0)
        v = 0
        for n in range(16):
            m, pl = mode >> 2 * n & 3, pupd >> 2 * n & 3
            if m == 1:
                lvl = pod >> n & 1
            elif pl == 1:
                lvl = 1
            elif pl == 2:
                lvl = 0
            else:
                lvl = self.ext_level.get(port * 16 + n, 0)
            v |= lvl << n
        return v

    def _wr(self, uc, off, size, v, _):
        a = 0x40000000 + off
        self.writes.append((a, v))
        if USBB <= a < USBB + 0x400:
            self.usb.write(a - USBB, v)
            return
        if a == IWDGB:
            self.iwdg_keys.append(v)
            return
        if a == FLASHB + 0x04:                          # KEYR
            if v == (0x45670123, 0xCDEF89AB)[self.flash_unlock_step]:
                self.flash_unlock_step += 1
                if self.flash_unlock_step == 2:
                    self.sh[FLASHB + 0x10] = self.sh.get(FLASHB + 0x10, 0) & ~0x80
                    self.flash_unlock_step = 0
            else:
                self.flash_unlock_step = 0
            return
        if a == FLASHB + 0x08:
            self.optkey_writes += 1
            return
        if a == FLASHB + 0x0C:                          # STS: write 1 to clear
            self.sh[a] = self.sh.get(a, 0) & ~v
            return
        if a == FLASHB + 0x10:                          # CTRL
            old = self.sh.get(a, 0)
            if old & 0x80:                              # locked: only LOCK sticks
                return
            if v & 0x40 and v & 2:                      # PER + START
                addr = self.sh.get(FLASHB + 0x14, 0) & ~(PAGE - 1)
                self.erases.append(addr)
                if FLASH <= addr < FLASH + FLASH_SIZE:
                    self.uc.mem_write(addr, b"\xff" * PAGE)
                self.sh[FLASHB + 0x0C] = self.sh.get(FLASHB + 0x0C, 0) | 0x20
                v &= ~0x40
            self.sh[a] = v
            return
        if a == RCCB + 0x24:
            cur = self.sh.get(a, 0)
            self.sh[a] = (cur & 0x00FFFFFF) if v & RMRST else v
            return
        if a == ADCB + 0x08:                            # CTRL2
            if v & 0x00400000:                          # software start
                ch = self.sh.get(ADCB + 0x34, 0) & 0x1F
                self.adc_conversions.append(ch)
                self.sh[ADCB + 0x4C] = self.adc_values.get(ch, 0)
                self.sh[ADCB] = self.sh.get(ADCB, 0) | 0x32
                v &= ~0x00400000
            v &= ~4                                     # calibration done at once
            self.sh[a] = v
            return
        if a == ADCB:                                   # STS: write 0 to clear
            self.sh[a] = self.sh.get(a, 0) & v
            return
        if GPIOA_ <= a < GPIOA_ + 0x400 * 7:
            port, reg = (a - GPIOA_) // 0x400, (a - GPIOA_) % 0x400
            b = GPIOA_ + 0x400 * port
            if reg == 0x18:                             # PBSC
                pod = self.sh.get(b + 0x14, 0)
                self.sh[b + 0x14] = (pod | (v & 0xFFFF)) & ~(v >> 16)
                self.gpio_writes.append((port, 0x14, v))
                return
            if reg == 0x28:                             # PBC
                self.sh[b + 0x14] = self.sh.get(b + 0x14, 0) & ~(v & 0xFFFF)
                self.gpio_writes.append((port, 0x14, v))
                return
            self.gpio_writes.append((port, reg, v ^ self.sh.get(a, 0)))
        self.sh[a & ~3] = v

    # running code

    def call(self, name, *args, limit=40_000_000, sp=None):
        uc = self.uc
        for reg, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(reg, v & 0xFFFFFFFF)
        uc.reg_write(UC_ARM_REG_SP, sp or self.call_sp)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        uc.emu_start(self.syms[name] | 1, RET, count=limit)
        return uc.reg_read(UC_ARM_REG_R0)

    def boot(self, limit=60_000_000, first=None):
        """From the reset vector to the first main loop pass (board_task)."""
        uc = self.uc
        sp, pc = struct.unpack("<II", uc.mem_read(APP, 8))
        uc.reg_write(UC_ARM_REG_SP, sp)
        stop = self.syms["board_task"] & ~1
        try:
            if first:
                uc.emu_start(pc, stop, count=first)
                first_writes = list(self.writes)
                pc = uc.reg_read(UC_ARM_REG_PC) | 1
                uc.emu_start(pc, stop, count=limit)
                self.first_writes = first_writes
            else:
                uc.emu_start(pc, stop, count=limit)
        except UcError as e:
            return f"fault {e} at {uc.reg_read(UC_ARM_REG_PC):#x}"
        self.call_sp = (uc.reg_read(UC_ARM_REG_SP) - 0x100) & ~7
        return uc.reg_read(UC_ARM_REG_PC)

    def run_until_reset(self, name, *args):
        self.resets = 0
        try:
            self.call(name, *args, limit=20_000_000)
        except UcError as e:
            return f"fault {e} at {self.uc.reg_read(UC_ARM_REG_PC):#x}"
        return self.resets

    # the USB host

    def irq(self):
        self.call("USB_LP_IRQHandler")

    def task(self):
        self.call("tud_task_ext", 0, 0)

    def bus_reset(self):
        self.usb.flags |= 0x0400
        self.irq()
        self.task()

    def take_in(self, i):
        """The host takes one IN packet from endpoint register i, if armed."""
        u = self.usb
        if u.stat(i, False) != 3:
            return None
        addr, cnt_at = self.bt(i, False)
        n = self.pma16(cnt_at) & 0x3FF
        pkt = self.pma_read(addr, n)
        u.set_stat(i, False, 2)
        u.ep[i] |= 0x0080
        self.irq()
        self.task()
        return pkt

    def give_out(self, i, data: bytes, setup=False):
        u = self.usb
        addr, cnt_at = self.bt(i, True)
        self.pma_write(addr, data)
        self.pma16w(cnt_at, (self.pma16(cnt_at) & 0xFC00) | len(data))
        u.set_stat(i, True, 2)
        u.ep[i] |= 0x8000 | (0x0800 if setup else 0)
        self.irq()
        u.ep[i] &= ~0x0800
        self.task()

    def control_in(self, setup: bytes, want: int) -> bytes:
        self.give_out(0, setup, setup=True)
        got = bytearray()
        for _ in range(64):
            pkt = self.take_in(0)
            if pkt is None:
                break
            got += pkt
            if len(pkt) < 64 or len(got) >= want:
                break
        if self.usb.stat(0, True) == 3:                 # status stage: zero-length OUT
            self.give_out(0, b"")
        return bytes(got)

    def control_nodata(self, setup: bytes):
        self.give_out(0, setup, setup=True)
        pkt = self.take_in(0)                           # status stage: zero-length IN
        return pkt == b""

    def ep_reg(self, addr):
        rx = not addr & 0x80
        for i in range(8):
            r = self.usb.ep[i]
            if r & 0xF == addr & 0xF and self.usb.stat(i, rx) != 0:
                return i
        return None

    def raw_hid(self, out_ep, in_ep, data: bytes) -> bytes | None:
        o, i = self.ep_reg(out_ep), self.ep_reg(in_ep)
        if o is None or i is None:
            return None
        self.give_out(o, data)
        for _ in range(4):
            self.call("command_task")
            self.task()
        for _ in range(6):
            pkt = self.take_in(i)
            if pkt and pkt[0] == data[0]:
                return pkt
            self.call("command_task")
            self.task()
        return None

    # what changed

    def touched_pins(self) -> set[int]:
        pins = set()
        for port, reg, diff in self.gpio_writes:
            for n in range(16):
                if reg in (0x00, 0x0C) and diff >> 2 * n & 3:
                    pins.add(port * 16 + n)
                elif reg in (0x04, 0x14) and diff >> n & 1:
                    pins.add(port * 16 + n)
                elif reg == 0x14 and diff >> (16 + n) & 1:
                    pins.add(port * 16 + n)
        return pins

    def boot_intact(self):
        return bytes(self.uc.mem_read(FLASH, 0x4000)) == self.boot_region


def stack_low(c: Chip) -> int:
    """Lowest stack address ever written (RAM filled with 0xA5 at start)."""
    lo, hi = c.syms["_ebss"], c.syms["_estack"]
    data = bytes(c.uc.mem_read(lo, hi - lo))
    for k in range(len(data)):
        if data[k] != 0xA5:
            return lo + k
    return hi


def main():
    elf = Path(sys.argv[1] if len(sys.argv) > 1 else "build/soul-n32g/firmware.elf").resolve()
    meta_path = elf.parent / "soul-n32g.json"

    # 0. The image as the maker's bootloader will see it
    c = Chip(elf)
    syms = c.syms
    img = c.img
    vec_sp, vec_pc = struct.unpack_from("<II", img, 0)
    check(syms["g_pfnVectors"] == APP, f"vector table at the Ace 60 program address {APP:#x}")
    check(vec_sp % 8 == 0 and RAM < vec_sp <= RAM + RAM_SIZE, f"initial stack {vec_sp:#x} in the 32 KB SRAM")
    check(vec_pc & 1 and (vec_pc & ~1) == syms["Reset_Handler"], "reset vector = Reset_Handler (Thumb)")
    check(APP <= vec_pc < APP + len(img), "reset vector inside the image")
    vec = lambda n: struct.unpack_from("<I", img, 4 * n)[0] & ~1
    check(vec(3) == syms["HardFault_Handler"], "HardFault -> HardFault_Handler (the safety net)")
    check(vec(16 + 20) == syms["USB_HP_IRQHandler"] and vec(16 + 21) == syms["USB_LP_IRQHandler"] and
          vec(16 + 42) == syms["USBWakeUp_IRQHandler"], "USB vectors 16+20 / 16+21 / 16+42")
    check(APP + len(img) <= syms["_n32g_app_end_max"] <= syms["_sa_page"],
          f"image ends {APP + len(img):#x} below Soul's own pages {syms['_sa_page']:#x}")
    if meta_path.exists():
        import json
        meta = json.loads(meta_path.read_text())
        check(meta.get("offer") is False, "image metadata: not offered (research)")
        check(int(str(meta.get("flash_address")), 0) == APP and meta.get("boot_pid") in (0x2102, "0x2102"),
              "image metadata: 0x08004000, update mode 41E4:2102")

    # 1. The first stores of Reset_Handler: the watchdog the maker's
    # bootloader may have started is fed before anything else
    pc = c.boot(first=4)
    check(c.first_writes[:1] == [(IWDGB, 0xAAAA)], f"first store feeds the watchdog ({c.first_writes[:2]})")
    check(pc == syms["board_task"] & ~1, f"boot reaches the main loop (stopped at {pc})")
    check(c.resets == 0, "no reset on a normal start")
    ctrl, cfg = c._rd(None, RCCB - 0x40000000, 4, None), c.sh.get(RCCB + 4, 0)
    check(ctrl & 0x2000000 and cfg & 3 == 3, "system clock from the PLL")
    check(cfg & 0x10000 and (cfg >> 18 & 0xF) == 10, f"PLL from the crystal, x12 (CFG {cfg:#x})")
    check((cfg >> 22 & 3) == 2, "USB clock = PLL / 2 (48 MHz)")
    check(c.sh.get(FLASHB, 0) & 7 == 2, "2 flash wait states for 96 MHz")
    check(c.sh.get(PWRB, 0) & 0x600 == 0x600, "main regulator at 1.1 V before 96 MHz")
    check(c.sh.get(RCCB + 0x1C, 0) & (1 << 23), "USB clock on (APB1PCLKEN USBEN)")
    check(not c.sh.get(RCCB + 0x30, 0) & 0x180, "crystal: USB crystal-less mode left off")
    check(0xCCCC in c.iwdg_keys and 0x5555 in c.iwdg_keys, "watchdog started and configured")
    check(c.sh.get(IWDGB + 4, 0) == 3 and c.sh.get(IWDGB + 8, 0) == 2000, "watchdog /32, reload 2000 (about 2 s)")
    check(c.optkey_writes == 0, "option-byte key never written")
    own = syms["_sa_page"]
    check(all(own <= e < FLASH + FLASH_SIZE for e in c.erases), f"boot erases only Soul's own pages ({[hex(e) for e in c.erases]})")
    check(not c.bad_programs, f"flash programming rules ({c.bad_programs[:3]})")
    check(all(own <= a < FLASH + FLASH_SIZE for a, _, _ in c.programs), "boot writes only Soul's own pages")
    check(c.boot_intact(), "the maker's bootloader is unchanged")
    touched = c.touched_pins()
    check(not touched, f"boot touches no pin ({[pin_name(p) for p in sorted(touched)]})")
    check(c.r32(syms["_board_rescue"]) == 0x4E333247 and c.r32(syms["_board_rescue"] + 4) == 0,
          "safety-net counters set up after a power-on start")

    # 2. USB: enumerate, then one raw HID command
    c.bus_reset()
    check(c.usb.daddr & 0x80, "after bus reset the device answers address 0 (DADDR EF)")
    dev = c.control_in(bytes([0x80, 6, 0, 1, 0, 0, 18, 0]), 18)
    check(len(dev) == 18 and dev[0] == 18 and dev[1] == 1, f"device descriptor over EP0 ({dev.hex()})")
    if len(dev) == 18:
        vid, pid = struct.unpack_from("<HH", dev, 8)
        check(dev[7] == 64, "bMaxPacketSize0 64")
        check((vid, pid) == (0x1209, 0x0001), f"VID:PID 1209:0001 ({vid:04x}:{pid:04x})")
    check(c.sh.get(AFEC_DP, 0) & (1 << 25), "D+ pull-up on (0x40001824 bit 25)")
    check(c.control_nodata(bytes([0x00, 5, 7, 0, 0, 0, 0, 0])), "SET_ADDRESS status stage")
    check(c.usb.daddr == 0x80 | 7, f"SET_ADDRESS 7 lands in DADDR after the status stage ({c.usb.daddr:#x})")
    head = c.control_in(bytes([0x80, 6, 0, 2, 0, 0, 9, 0]), 9)
    total = struct.unpack_from("<H", head, 2)[0] if len(head) >= 4 else 0
    cfgd = c.control_in(bytes([0x80, 6, 0, 2, 0, 0, total & 0xFF, total >> 8]), total)
    check(total > 9 and len(cfgd) == total, f"configuration descriptor, {total} bytes (got {len(cfgd)})")
    eps = []
    k = 0
    while k + 2 <= len(cfgd) and cfgd[k]:
        if cfgd[k + 1] == 5:
            eps.append((cfgd[k + 2], cfgd[k + 3] & 3, struct.unpack_from("<H", cfgd, k + 4)[0]))
        k += cfgd[k]
    c.control_nodata(bytes([0x00, 9, 1, 0, 0, 0, 0, 0]))
    check(c.call("tud_mounted") & 0xFF == 1, "TinyUSB mounted after SET_CONFIGURATION")
    regs = [c.ep_reg(a) for a, _, _ in eps]
    check(eps and None not in regs, f"every endpoint of the descriptor opened ({[hex(a) for a, _, _ in eps]})")
    spans = [(0, 8 * 8)]
    for i in range(8):
        for rx in (False, True):
            if c.usb.stat(i, rx):
                a, cnt_at = c.bt(i, rx)
                size = 64 if not rx else ((c.pma16(cnt_at) >> 10 & 0x1F) + 1) * 32 if c.pma16(cnt_at) & 0x8000 else (c.pma16(cnt_at) >> 10 & 0x1F) * 2
                spans.append((a, a + max(size, 8)))
    spans.sort()
    check(all(spans[j][1] <= spans[j + 1][0] for j in range(len(spans) - 1)) and spans[-1][1] <= 512,
          f"endpoint buffers do not overlap each other or the table, inside 512 bytes ({spans})")
    resp = None
    for cand in [a for a, t, m in eps if a & 0x80 and t == 3 and m == 64]:
        resp = c.raw_hid(0x01, cand, bytes([0xD8]) + bytes(63))
        if resp and resp[0] == 0xD8:
            break
    check(resp is not None and len(resp) == 64 and resp[0] == 0xD8,
          f"raw HID INFO 0xD8 answered over the interrupt endpoints ({resp.hex() if resp else None})")
    if resp and resp[0] == 0xD8:
        check(resp[1] == 1 and resp[3] == 1, "INFO: finder version 1, USB port reported as FS")
        check(resp[4] == 1, "INFO: crystal running")
        check(struct.unpack_from("<H", resp, 7)[0] == 128, "INFO: 128 KB flash")
        check(resp[21] == 0, "INFO: behind the maker's bootloader (vendor 0)")
    check(c.r32(syms["_board_rescue"] + 4) == 0, "watchdog counter clear once mounted")

    # 3. The HAL: pins, ADC, flash guards
    for hse in (True, False):
        cc = c if hse else Chip(elf, hse=False)
        if not hse:
            pc = cc.boot()
            check(pc == syms["board_task"] & ~1, "boot without a crystal reaches the main loop")
            check(cc.call("sa_hw_hext") & 0xFF == 0, "no crystal reported")
            check(cc.sh.get(RCCB + 0x30, 0) & 0x180 == 0x180, "no crystal: USB crystal-less mode on (CFG3)")
            check(cc.sh.get(RCCB + 0x40, 0) & 1 and not cc.sh.get(RCCB + 4, 0) & 0x10000,
                  "no crystal: PLL from HSI / 2")
        wrong = []
        for fp in range(96):
            cc.gpio_writes.clear()
            cc.call("sa_hw_pin_mode", fp, 4)            # SA_MODE_LOW
            got = cc.touched_pins()
            want = expected_pin(fp, hse)
            if got != ({want} if want is not None else set()):
                wrong.append((pin_name(fp) if fp < 112 else fp, [pin_name(p) for p in got], want))
            cc.call("sa_hw_pin_mode", fp, 0)
        check(not wrong, f"pin map ({'crystal' if hse else 'no crystal'}): every finder pin on its N32G43x pin ({wrong[:4]})")
    never = {11, 12, 13, 14, 32 + 14, 32 + 15} | {48, 49}
    c.gpio_writes.clear()
    for fp in range(96):
        for m in (0, 1, 2, 3, 4, 5):
            c.call("sa_hw_pin_mode", fp, m)
        c.call("sa_hw_pin_write", fp, 1)
    check(not c.touched_pins() & never, "USB, SWD, PC14/PC15 and the crystal pins PD0/PD1 never touched")
    c.call("sa_hw_pin_mode", 0, 4)
    check(c.sh.get(GPIOA_, 0) & 3 == 1 and not c.call("sa_hw_pin_read", 0) & 1, "PA0 push-pull, reads back low")
    c.call("sa_hw_pin_mode", 0, 1)                      # pull-up
    check(c.sh.get(GPIOA_, 0) & 3 == 0 and c.sh.get(GPIOA_ + 0xC, 0) & 3 == 1 and c.call("sa_hw_pin_read", 0) & 1,
          "PA0 input with pull-up reads high")
    c.call("sa_hw_pin_mode", 0, 3)
    check(c.sh.get(GPIOA_, 0) & 3 == 3, "PA0 analog")
    c.call("sa_hw_pin_mode", 0, 0)
    for ch in (0, 7, 8, 9, 10, 15):
        v = c.call("sa_hw_adc", ch) & 0xFFFF
        check(v == c.adc_values[ch + 1] and c.adc_conversions[-1] == ch + 1,
              f"sa_hw_adc({ch}) converts N32G43x channel {ch + 1} ({v})")
    check(c.sh.get(ADCB + 8, 0) & 1, "ADC on")
    check(c.sh.get(RCCB + 0x14, 0) & (1 << 12), "ADC clock on (AHBPCLKEN ADCEN)")
    check(c.call("sa_hw_flash_kb") & 0xFFFF == 128, "128 KB flash")

    c.erases.clear()
    c.programs.clear()
    first_own = (own - FLASH) // PAGE
    check(c.call("flash_erase", 0) & 0xFF == 0, "flash_erase(0) refused (the maker's bootloader)")
    check(c.call("flash_erase", 8) & 0xFF == 0, "flash_erase of the program refused")
    check(c.call("flash_erase", first_own - 1) & 0xFF == 0, "flash_erase just below Soul's own pages refused")
    check(c.call("flash_erase", 64) & 0xFF == 0, "flash_erase past the end refused")
    check(not c.erases, "a refused erase starts nothing")
    check(c.call("sa_hw_page_erase") & 0xFF == 1 and c.erases == [own], "the wiring block page erases at _sa_page")
    check(c.sh.get(FLASHB + 0x10, 0) & 0x80, "flash locked again afterwards")
    buf = c.call_sp - 0x100
    c.w32(buf, 0x11223344)
    check(c.call("flash_write", own - FLASH, buf, 1) & 0xFF == 1 and c.r32(own) == 0x11223344,
          "flash_write of one word in the wiring page")
    check(c.call("flash_write", 0x4000, buf, 1) & 0xFF == 0, "flash_write into the program refused")
    check(c.call("flash_write", 0x100, buf, 1) & 0xFF == 0, "flash_write into the bootloader refused")
    check(not c.bad_programs, f"flash programming rules still kept ({c.bad_programs[:3]})")
    rm = c.call_sp - 0x300
    check(c.call("board_read_memory", FLASH, 16, rm) & 0xFF == 1 and
          bytes(c.uc.mem_read(rm, 16)) == BOOT_PATTERN, "read-back of the maker's bootloader start")
    check(c.call("board_read_memory", UID, 12, rm) & 0xFF == 1 and
          bytes(c.uc.mem_read(rm, 12)) == bytes(range(0x11, 0x1D)), "read-back of the unique ID")
    check(c.call("board_read_memory", RAM, 4, rm) & 0xFF == 0, "read-back of RAM refused")
    check(c.call("board_read_memory", FLASH + FLASH_SIZE - 4, 8, rm) & 0xFF == 0, "read-back past the flash refused")
    hi = stack_low(c)
    used = syms["_estack"] - hi
    print(f"stack high-water: {used} bytes (of {syms['_estack'] - syms['_ebss']} between .bss and the top)")
    check(used <= 0x800, f"stack use {used} bytes within the 2 KB the linker keeps")

    # 4. The way back to the maker's update mode
    c.erases.clear()
    r = c.run_until_reset("board_enter_bootloader")
    check(r == 1, f"board_enter_bootloader resets ({r})")
    check(c.erases == [APP], f"... after erasing only the program's first page ({[hex(e) for e in c.erases]})")
    check(c.r32(APP) == 0xFFFFFFFF and c.r32(APP + 4) == 0xFFFFFFFF, "the vector table is blank: no program to start")
    check(c.r32(own) == 0x11223344, "Soul's own pages kept (settings survive a re-install)")
    check(c.boot_intact() and c.optkey_writes == 0, "bootloader unchanged, no option-byte key")

    c2 = Chip(elf)
    c2.boot()
    c2.erases.clear()
    r = c2.run_until_reset("sa_hw_leave", 1)
    want = list(range(APP, FLASH + FLASH_SIZE, PAGE))
    check(r == 1, f"leave to stock resets ({r})")
    check(c2.erases[:1] == [APP] and sorted(set(c2.erases)) == want,
          f"leave to stock erases the program page first, then every page up to the end "
          f"({len(set(c2.erases))} pages, first {c2.erases[0] if c2.erases else None:#x})")
    check(bytes(c2.uc.mem_read(APP, FLASH + FLASH_SIZE - APP)) == b"\xff" * (FLASH + FLASH_SIZE - APP),
          "everything above the bootloader blank (the maker's settings pages too)")
    check(c2.boot_intact() and c2.optkey_writes == 0 and not c2.bad_programs, "bootloader unchanged")

    c3 = Chip(elf)
    c3.boot()
    c3.erases.clear()
    r = c3.run_until_reset("HardFault_Handler")
    check(r == 1 and c3.erases == [APP], "HardFault: program page erased, reset (the safety net)")

    # 5. Watchdog resets in a row
    w = syms["_board_rescue"]
    c4 = Chip(elf, ctrlsts=IWDGRST, rescue_words=(0x4E333247, 0, 5))
    pc = c4.boot()
    check(pc == syms["board_task"] & ~1 and APP not in c4.erases and c4.r32(w + 4) == 1,
          "one watchdog reset: counted, starts normally")
    c5 = Chip(elf, ctrlsts=IWDGRST, rescue_words=(0x4E333247, 1, 5))
    c5.boot()
    check(c5.resets == 1 and c5.erases == [APP] and c5.r32(APP) == 0xFFFFFFFF, "second watchdog reset in a row: back to the maker's update mode")
    check(c5.boot_intact(), "bootloader unchanged after the safety net")
    c6 = Chip(elf, ctrlsts=PORRST | IWDGRST, rescue_words=(0x4E333247, 1, 5))
    c6.boot()
    check(APP not in c6.erases and c6.r32(w + 4) == 0, "a power-on start clears the counters")

    print(f"{checks} checks, {len(fails)} failed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
