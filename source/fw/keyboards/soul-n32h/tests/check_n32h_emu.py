#!/usr/bin/env python3
"""Run the Soul N32H build (Nations N32H48x behind the maker's bootloader:
Luminkey Magger60 HE, MCHOSE N32H boards) in Unicorn.

    python3 build.py -k soul-n32h --deps <deps>
    python3 fw/keyboards/soul-n32h/tests/check_n32h_emu.py [build/soul-n32h]

NOT a test on a chip. The N32H48x is modelled only as far as this firmware
uses it (fw/hardware/n32h48x/n32h48x.h): peripherals are a shadow memory
with the ready bits the code polls; the flash controller is modelled (keys,
lock, page erase, 8-byte programming with PG set, logged); the ADC returns a
value per (ADC, input); GPIO set / clear registers move the output data
register and input data follows it. The maker's bootloader is not run: the
flash holds an app-ID block and a settings sector as a Magger60's would.
No interrupts run.

Checks:
  1. Start: vector table at 0x08008000, stack below the rescue block, the
     USB_HS vector; the very first peripheral write feeds the maker's
     watchdog (0xAAAA to 0x40001800); boot reaches the main loop (board_task)
     with VTOR at 0x08008000, JTAG off / SWD on, the Nations USB PHY bits,
     TinyUSB's DWC2 driver in device mode at high speed with TRDT 9, the
     watchdog fed again; no flash written, no option-byte key or bit, no
     reset; the rescue block counts this start as failed (not yet mounted).
  2. The main loop feeds the watchdog (board_task).
  3. Flash: Soul's own pages erase and program in 8-byte units with PG set;
     the settings (wear leveling) words land doubled in their own 8-byte
     units; a unit that is not erased is never programmed again; erase and
     write refuse the bootloader, the app, the app-ID block and the maker's
     settings.
  4. The way to the updater (board_enter_bootloader): only the sector at
     0x0802C000 is erased and written back, byte for byte, with bit 0 of
     byte 0 set; then a system reset.
  5. Safety net: a damaged image (CRC) goes to the updater at the first
     start; three starts in a row that never reach a PC, then the fourth
     goes to the updater; a watchdog reset goes to the updater; a power-on
     starts counting again.
  6. ADC and pins: each finder channel converts its (ADC, input) pair of
     the table; on the Magger60 the four direct inputs are read in mux state
     2 (PB3 low, PB4 high); the 20 analog pins are never driven; PB5 is held
     low on the Magger60 and the finder cannot reach it; the pin table has
     no SWD, VBUS or crystal pin.
  7. USB FIFOs: after a bus reset and the six endpoints Soul opens, the RX
     and TX FIFOs fit 0x100 words (what the maker's bootloader uses).
"""
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc, UcError
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP)

ROOT = Path(__file__).resolve().parents[4]
NM = shutil.which("arm-none-eabi-nm") or "arm-none-eabi-nm"
FLASH, FLASH_SIZE, SECTOR = 0x08000000, 0x80000, 0x2000
APP, APP_END = 0x08008000, 0x08028000
APPID, FLAG_SECTOR = 0x08028000, 0x0802C000
RAM, RAM_SIZE = 0x20000000, 0x28000
RESCUE = 0x20025F00
RET = 0x08000000 | 0x100     # inside the bootloader: a return address that ends a run
IWDG_KEY = 0x40001800
RCC = 0x40021000
FLASH_CTRL, FLASH_STS, FLASH_ADD, FLASH_KEY, FLASH_OPTKEY = (0x40022004, 0x40022008, 0x4002200C,
                                                              0x40022010, 0x40022014)
AFIO_RMP = 0x40010800
GPIO0 = 0x4002C000
ADC0 = 0x4002B000
USB = 0x40040000
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08
CYCCNT = 0xE0001004
MAGGER_ID = 0xFB4919F5
POR, IWDG, SFT = 1 << 27, 1 << 29, 1 << 28

fails = 0
count = 0


def check(cond, msg):
    global fails, count
    count += 1
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        fails += 1


def symbols(elf: Path) -> dict[str, int]:
    out = subprocess.run([NM, str(elf)], capture_output=True, text=True, check=True).stdout
    syms = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 3:
            syms[p[2]] = int(p[0], 16)
    return syms


def pin(port, n):
    return (ord(port) - 65) * 16 + n


def c_tables(src: Path):
    """The finder pin -> N32H pin table, the locked pins and the ADC table of
    soul_n32h_hw.c."""
    text = src.read_text()
    body = text.split("N32H_PIN_MAP begin")[1].split("N32H_PIN_MAP end")[0]
    pins = {int(a) * 16 + int(b): pin(c, int(d)) for a, b, c, d in re.findall(
        r"\{SA_PIN\((\d+),\s*(\d+)\),\s*N32H_PIN\('([A-H])',\s*(\d+)\)\}", body)}
    body = text.split("N32H_LOCKED begin")[1].split("N32H_LOCKED end")[0]
    locked = {pin(c, int(d)) for c, d in re.findall(r"N32H_PIN\('([A-H])',\s*(\d+)\)", body)}
    body = text.split("N32H_ADC_MAP begin")[1].split("N32H_ADC_MAP end")[0]
    adc_body, comp_body = body.split("n32h_composite")
    adc = [(int(a), int(b)) for a, b in re.findall(r"\{(\d+),\s*(\d+)\}", adc_body)]
    comp = [(int(a), int(b), int(c)) for a, b, c in re.findall(r"\{(\d+),\s*(\d+),\s*(\d+)\}", comp_body)]
    return pins, locked, adc, comp


class Board:
    def __init__(self, out: Path, app_id=MAGGER_ID, rst_flags=POR, image: bytes | None = None):
        self.syms = symbols(out / "firmware.elf")
        self.img = image if image is not None else (out / "soul-n32h.bin").read_bytes()
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(FLASH, FLASH_SIZE)
        uc.mem_write(FLASH, b"\xff" * FLASH_SIZE)
        # A stand-in bootloader (never run), the app, the app-ID block, the
        # maker's settings sectors (a pattern; flag bit 0 clear)
        uc.mem_write(FLASH, bytes([0x5A]) * 0x8000)
        uc.mem_write(APP, self.img)
        uc.mem_write(APPID, struct.pack("<I", app_id) + bytes(range(4, 14)))
        for s in range(0x0802A000, 0x08040000, SECTOR):
            uc.mem_write(s, bytes((s >> 8) + i & 0xFE for i in range(SECTOR)))
        uc.mem_write(0x08040000, bytes([0x11]) * 0x128)
        self.stock = bytes(uc.mem_read(FLASH, 0x42000))
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_map(0x1FFFC000, 0x1000)
        uc.mem_write(0x1FFFC740, bytes(range(0xA0, 0xAC)))
        self.sh = {RCC + 0x14: rst_flags}
        self.log: list[tuple[int, int]] = []
        self.flash_writes: list[tuple[int, int, int, int]] = []   # (addr, size, value, ctrl)
        self.erases: list[int] = []
        self.feeds = 0
        self.resets = 0
        self.unlock = 0
        self.adc_values = {(n, ch): 100 + n * 800 + ch * 10 for n in range(1, 5) for ch in range(18)}
        self.conversions: list[tuple[int, int]] = []
        uc.mmio_map(0x40000000, 0x80000, lambda u, o, s, d: self._rd(0x40000000 + o, s), None,
                    lambda u, o, s, v, d: self._wr(0x40000000 + o, s, v), None)
        uc.mmio_map(0xE0000000, 0x100000, lambda u, o, s, d: self._ppb_rd(0xE0000000 + o, s), None,
                    lambda u, o, s, v, d: self._ppb_wr(0xE0000000 + o, s, v), None)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._flash_write, begin=FLASH, end=FLASH + FLASH_SIZE - 1)
        self.stops = set()
        # No SysTick interrupt runs: the millisecond counter steps on every
        # timer_read() instead
        self.tick_at = self.syms["timer_read"] & ~1
        uc.hook_add(UC_HOOK_CODE, self._on_code)

    # memory helpers
    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    def w32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v & 0xFFFFFFFF))

    def _on_code(self, u, addr, size, d):
        if addr == self.tick_at and "counter" not in self.syms:
            # (milliseconds from the cycle counter)
            self.sh[CYCCNT] = (self.sh.get(CYCCNT, 0) + 240_000) & 0xFFFFFFFF
        elif addr == self.tick_at:
            c = self.syms["counter"]
            self.w32(c, self.r32(c) + 1)
        if addr in self.stops:
            u.emu_stop()

    # flash controller
    def _flash_write(self, uc, access, addr, size, value, d):
        ctrl = self.sh.get(FLASH_CTRL, 1)
        self.flash_writes.append((addr, size, value & 0xFFFFFFFF, ctrl))
        old = bytes(uc.mem_read(addr & ~7, 8))
        if old != b"\xff" * 8 and (addr & 7) == 0:
            self.reprogram = getattr(self, "reprogram", []) + [addr]

    def _flash_ctrl(self, v):
        ctrl = self.sh.get(FLASH_CTRL, 1)
        if ctrl & 1 and not (v & 1) and self.unlock < 2:
            v |= 1                      # locked: only the keys open it
        self.sh[FLASH_CTRL] = v
        if v & 0x10 and v & 0x04 and not v & 1:
            a = self.sh.get(FLASH_ADD, 0) & ~(SECTOR - 1)
            self.erases.append(a)
            self.uc.mem_write(a, b"\xff" * SECTOR)
            self.sh[FLASH_CTRL] = v & ~0x10
        if v & 1:
            self.unlock = 0

    # peripherals
    def _rd(self, a, sz):
        w = a & ~3
        v = self.sh.get(w, 0)
        if w == FLASH_CTRL:
            v = self.sh.get(FLASH_CTRL, 1)
        elif w == FLASH_STS:
            v = 0
        elif ADC0 <= w < ADC0 + 0x1000:
            n, off = (w - ADC0) // 0x400 + 1, (w - ADC0) % 0x400
            if off == 0x00:
                v |= 0x41                                   # RDY, EOC
            elif off == 0x08:
                v &= ~0x04                                  # calibration done
            elif off == 0x84:
                ch = self.sh.get(ADC0 + 0x400 * (n - 1) + 0x64, 0) & 0x1F
                v = self.adc_values.get((n, ch), 0)
        elif GPIO0 <= w < GPIO0 + 0x2000 and (w - GPIO0) % 0x400 == 0x2C:
            port = (w - GPIO0) // 0x400
            mode = self.sh.get(GPIO0 + port * 0x400, 0)
            pod = self.sh.get(GPIO0 + port * 0x400 + 0x30, 0)
            v = sum(1 << n for n in range(16) if (mode >> 2 * n) & 3 == 1 and pod >> n & 1)
        elif w == USB + 0x10:
            v = (v & ~0x31) | 0x80000000 | (1 << 29)        # GRSTCTL: idle, reset / flushes done
        elif w == USB + 0x40:
            v = 0                                           # GSNPSID not readable here
        return (v >> 8 * (a & 3)) & ((1 << 8 * sz) - 1)

    def _wr(self, a, sz, v):
        w = a & ~3
        self.log.append((a, v))
        if w == IWDG_KEY and v == 0xAAAA:
            self.feeds += 1
            return
        if w == FLASH_KEY:
            self.unlock = self.unlock + 1 if (self.unlock, v) in ((0, 0x45670123), (1, 0xCDEF89AB)) else 0
            if self.unlock == 2:
                self.sh[FLASH_CTRL] = self.sh.get(FLASH_CTRL, 1) & ~1
            return
        if w == FLASH_CTRL:
            self._flash_ctrl(v)
            return
        if GPIO0 <= w < GPIO0 + 0x2000 and (w - GPIO0) % 0x400 in (0x24, 0x28):
            port = (w - GPIO0) // 0x400
            pod = GPIO0 + port * 0x400 + 0x30
            o = self.sh.get(pod, 0)
            if (w - GPIO0) % 0x400 == 0x24:
                o = (o | (v & 0xFFFF)) & ~(v >> 16)
            else:
                o &= ~(v & 0xFFFF)
            self.sh[pod] = o
            return
        if ADC0 <= w < ADC0 + 0x1000 and (w - ADC0) % 0x400 == 0x08 and v & (1 << 28):
            n = (w - ADC0) // 0x400 + 1
            self.conversions.append((n, self.sh.get(ADC0 + 0x400 * (n - 1) + 0x64, 0) & 0x1F))
        sh, mask = 8 * (a & 3), ((1 << 8 * sz) - 1) << 8 * (a & 3)
        self.sh[w] = (self.sh.get(w, 0) & ~mask) | ((v << sh) & mask)

    def _ppb_rd(self, a, sz):
        if a == CYCCNT:
            self.sh[a] = (self.sh.get(a, 0) + 2000) & 0xFFFFFFFF
        return (self.sh.get(a & ~3, 0) >> 8 * (a & 3)) & ((1 << 8 * sz) - 1)

    def _ppb_wr(self, a, sz, v):
        if a == AIRCR and v >> 16 == 0x05FA and v & 4:
            self.resets += 1
            self.uc.emu_stop()
        self.sh[a & ~3] = v

    # running code
    def boot(self, limit=60_000_000):
        """From the reset vector to the first main loop pass (board_task)."""
        uc = self.uc
        sp, pc = struct.unpack("<II", bytes(uc.mem_read(APP, 8)))
        uc.reg_write(UC_ARM_REG_SP, sp)
        self.stops = {self.syms["board_task"] & ~1}
        self.resets = 0
        try:
            uc.emu_start(pc, 0xFFFFFFFF, count=limit)
        except UcError as e:
            return f"fault {e} at {uc.reg_read(UC_ARM_REG_PC):#x}"
        self.call_sp = (uc.reg_read(UC_ARM_REG_SP) - 0x400) & ~7
        return uc.reg_read(UC_ARM_REG_PC)

    def call(self, name, *args, limit=20_000_000):
        uc = self.uc
        for reg, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(reg, v & 0xFFFFFFFF)
        uc.reg_write(UC_ARM_REG_SP, self.call_sp)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        self.stops = {RET}
        try:
            uc.emu_start(self.syms[name] | 1, 0xFFFFFFFF, count=limit)
        except UcError as e:
            print(f"  {name}: {e} at {uc.reg_read(UC_ARM_REG_PC):#x}")
        return uc.reg_read(UC_ARM_REG_R0)

    def restart(self, rst_flags):
        """A reset that keeps RAM (as through the maker's bootloader)."""
        self.sh = {k: v for k, v in self.sh.items() if k in (FLASH_CTRL,)}
        self.sh[RCC + 0x14] = rst_flags
        self.flash_writes.clear()
        self.erases.clear()
        self.log.clear()
        self.feeds = 0
        return self.boot()

    def rescue(self):
        return struct.unpack("<5I", bytes(self.uc.mem_read(RESCUE, 20)))

    def writes_to(self, addr):
        return [v for a, v in self.log if a & ~3 == addr]


def flag_ok(b: Board):
    """The flag sector holds what it held, with bit 0 of byte 0 set."""
    now = bytes(b.uc.mem_read(FLAG_SECTOR, SECTOR))
    was = b.stock[FLAG_SECTOR - FLASH:FLAG_SECTOR - FLASH + SECTOR]
    return now[0] == was[0] | 1 and now[1:] == was[1:]


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/soul-n32h").resolve()
    src = ROOT / "fw/src/hardware/n32h48x/soul_n32h_hw.c"
    pins, locked, adc, comp = c_tables(src)

    # 0. The tables
    check(len(adc) == 16 and len(set(adc)) == 16, f"16 finder channels on 16 different (ADC, input) pairs ({len(adc)})")
    check(len(locked) == 20, f"20 analog pins locked ({len(locked)})")
    check(len(set(pins.values())) == len(pins), f"pin table: {len(pins)} finder pins on as many N32H pins")
    never = {pin("A", 13), pin("A", 14), pin("B", 13), pin("B", 14), pin("B", 15), pin("D", 0), pin("D", 1),
             pin("F", 0), pin("F", 1), pin("H", 0), pin("H", 1)}
    check(not never & set(pins.values()), "pin table: no SWD, VBUS, PB14/PB15 or crystal pin")
    adc_finder = [p for p in range(16 * 3) if (p < 8 or p in (16, 17) or 32 <= p < 38)]
    check(all(pins.get(p) in locked for p in adc_finder), "the finder's 16 ADC pins point at locked analog pins")
    check(not (set(pins.values()) - set(pins[p] for p in adc_finder)) & locked,
          "no plain finder pin points at a locked analog pin")
    check(sorted(c for c, _, _ in comp) == sorted({2, 8, 5, 13}) and
          sorted((n, ch) for _, n, ch in comp) == [(1, 15), (2, 1), (3, 7), (4, 13)],
          "composite: the 4 direct inputs on channels 2, 5, 8, 13")

    # 1. Start
    b = Board(out)
    s = b.syms
    sp, rv = struct.unpack_from("<II", b.img, 0)
    check(sp == RESCUE and sp % 8 == 0, f"initial stack {sp:#x}: top of Soul's RAM, below the rescue block")
    check(rv & 1 and rv & ~1 == s["Reset_Handler"], "reset vector = Reset_Handler (Thumb)")
    usb_vec = struct.unpack_from("<I", b.img, 4 * (16 + 116))[0]
    check(usb_vec & ~1 == s["USB_HS_IRQHandler"], "vector 16+116 = USB_HS_IRQHandler")
    check(s["g_pfnVectors"] == APP and s["soul_image"] == APP + 134 * 4, "vector table at 0x08008000, soul_image after it")
    check(len(b.img) <= APP_END - APP, f"image {len(b.img)} bytes fits the 128 KB app window")
    pc = b.boot()
    check(pc == s["board_task"] & ~1, f"boot reaches the main loop ({pc})")
    first = b.log[0] if b.log else None
    check(first == (IWDG_KEY, 0xAAAA), f"first peripheral write feeds the watchdog ({first})")
    check(b.feeds >= 3, f"watchdog fed during start-up ({b.feeds} times)")
    check(b.sh.get(VTOR) == APP, f"VTOR = 0x08008000 ({b.sh.get(VTOR, 0):#x})")
    check(b.sh.get(0xE000ED88, 0) >> 20 & 0xF == 0xF, "FPU on (CPACR)")
    check(b.sh.get(AFIO_RMP, 0) & ~0xFFFE3FFF == 0x8000, "AFIO: JTAG off, SWD on")
    c1, c2 = b.sh.get(RCC + 0x84, 0), b.sh.get(RCC + 0x88, 0)
    check(c1 & 0x800300 == 0x800300 and c1 & 0x80000000 and not c1 & 0x800,
          f"USBHSCTRL1 {c1:#x}: open-magger60's PHY bits, bit 31 after the core reset")
    check(c2 & 0x800F0 == 0x80050 and c2 & 0x3F000 == 0x3F000, f"USBHSCTRL2 {c2:#x}: PHY bits, bit 19 after reset")
    check(b.sh.get(RCC + 0x18, 0) & 0x800, "USB_HS clock on")
    check(0x40 in [v & 0x40 for v in b.writes_to(RCC + 0x24)] and not b.sh.get(RCC + 0x24, 0) & 0x40,
          "USB_HS reset pulsed and released")
    gusb = b.sh.get(USB + 0x0C, 0)
    check(gusb & (1 << 30) and not gusb & (1 << 29), f"GUSBCFG {gusb:#x}: forced device mode")
    check((gusb >> 10) & 0xF == 9 and not gusb & (1 << 6) and not gusb & (1 << 4),
          "GUSBCFG: TRDT 9, internal HS PHY (UTMI+, 8-bit)")
    check(b.sh.get(USB + 0x800, 0) & 3 == 0, "DCFG: high speed")
    check(b.sh.get(USB + 0x08, 0) & 1, "GAHBCFG: USB interrupt on")
    check(not b.sh.get(USB + 0x804, 0) & 2, "DCTL: connected (soft disconnect off)")
    own0 = s["_sa_page"]
    check(b.flash_writes and all(own0 + 2 * SECTOR <= a < FLASH + FLASH_SIZE for a, _, _, _ in b.flash_writes) and
          all(own0 + 2 * SECTOR <= e < FLASH + FLASH_SIZE for e in b.erases),
          f"first start sets up the settings: flash written only there ({len(b.flash_writes)} stores, {len(b.erases)} erases)")
    check(bytes(b.uc.mem_read(FLASH, 0x42000)) == b.stock, "start leaves the bootloader, app-ID and maker data alone")
    check(not b.writes_to(FLASH_OPTKEY) and not any(v & 0xE0 for v in b.writes_to(FLASH_CTRL)),
          "no option-byte key or option-byte bit")
    check(b.resets == 0, "no reset on a normal start")
    magic, failed, boots, req, chk = b.rescue()
    check(magic == 0x52534355 and failed == 1 and boots == 1, f"rescue block: magic, 1 start not yet mounted ({failed}, {boots})")
    check(b.sh.get(RCC + 0x14, 0) & 8, "reset flags cleared (RMRSTF)")
    pmode_b = b.sh.get(GPIO0 + 0x400, 0)
    check((pmode_b >> 10) & 3 == 1 and not b.sh.get(GPIO0 + 0x400 + 0x30, 0) & (1 << 5), "Magger60: PB5 output low")

    # 2. Main loop feeds the watchdog
    b.feeds = 0
    b.call("board_task")
    check(b.feeds >= 1, "board_task feeds the watchdog")

    # 3. Flash
    own = s["_sa_page"]
    wl = s["WL_BASE_ADDRESS"]
    phys = FLASH + 0x80000 - 2 * (0x80000 - wl)
    check(own == phys - 2 * SECTOR and own >= 0x08042000, f"Soul's own pages {own:#x}.. past the stock data")
    b.flash_writes.clear()
    b.erases.clear()
    b.reprogram = []
    check(b.call("sa_hw_page_erase") & 0xFF == 1 and b.erases == [own], "the wiring block page erases (one sector)")
    buf = b.call_sp - 0x1000
    b.uc.mem_write(buf, bytes(range(1, 41)))
    check(b.call("sa_hw_page_write", buf, 40) & 0xFF == 1 and bytes(b.uc.mem_read(own, 40)) == bytes(range(1, 41)),
          "the wiring block page programs (40 bytes)")
    check(all(c & 2 and not c & 1 for a, sz, v, c in b.flash_writes), "every flash store with PG set, unlocked")
    check(all(own <= a < own + SECTOR for a, _, _, _ in b.flash_writes), "stores only inside that page")
    check(b.sh.get(FLASH_CTRL, 0) & 1, "flash locked again")
    n = len(b.flash_writes)
    check(n == 10, f"40 bytes = 5 units of 8 bytes = 10 word stores ({n})")
    b.flash_writes.clear()
    b.erases.clear()
    sector = wl // SECTOR
    check(b.call("flash_erase", sector) & 0xFF == 1 and b.erases == [phys, phys + SECTOR],
          f"settings sector {sector} = flash {phys:#x} and the one after it")
    b.w32(buf, 0x12345678)
    b.w32(buf + 4, 0xCAFEF00D)
    check(b.call("flash_write", wl + 8, buf, 2) & 0xFF == 1, "flash_write of two settings words")
    check(b.r32(phys + 16) == 0x12345678 and b.r32(phys + 20) == 0x12345678 and
          b.r32(phys + 24) == 0xCAFEF00D and b.r32(phys + 28) == 0xCAFEF00D,
          "each settings word stored twice in an 8-byte unit of its own")
    b.uc.mem_write(buf + 0x10, b"\0" * 8)
    check(b.call("flash_read", wl + 8, buf + 0x10, 2) & 0xFF == 1 and
          bytes(b.uc.mem_read(buf + 0x10, 8)) == struct.pack("<II", 0x12345678, 0xCAFEF00D),
          "flash_read gives them back")
    b.w32(buf, 0x11111111)
    b.flash_writes.clear()
    check(b.call("flash_write", wl + 8, buf, 1) & 0xFF == 0 and not b.flash_writes,
          "a unit that is not erased is not programmed again")
    check(not b.reprogram, "no store ever went to a unit that was not erased")
    b.erases.clear()
    b.flash_writes.clear()
    for sec in (0, 3, 4, 20, 21, 22, 31, sector - 1):
        check(b.call("flash_erase", sec) & 0xFF == 0, f"flash_erase({sec}) refused (below the settings)")
    for a in (FLASH, APP, APPID, 0x0802A000, FLAG_SECTOR, 0x08040000, own - SECTOR):
        check(b.call("n32h_flash_erase_sector", a) & 0xFF == 0, f"erase of {a:#x} refused")
        check(b.call("n32h_flash_program", a, buf, 8) & 0xFF == 0, f"program at {a:#x} refused")
    check(b.call("flash_write", 0, buf, 1) & 0xFF == 0, "flash_write below the settings refused")
    check(not b.erases and not b.flash_writes, "refused calls touch no flash")
    check(bytes(b.uc.mem_read(FLASH, 0x42000)) == b.stock, "bootloader, app-ID, maker settings and stock tail untouched")

    # 4. The way to the updater
    b.erases.clear()
    b.flash_writes.clear()
    b.call("board_enter_bootloader", limit=40_000_000)
    check(b.resets == 1, "board_enter_bootloader resets")
    check(b.erases == [FLAG_SECTOR], f"only the flag sector erased ({[hex(e) for e in b.erases]})")
    check(all(FLAG_SECTOR <= a < FLAG_SECTOR + SECTOR for a, _, _, _ in b.flash_writes), "stores only in the flag sector")
    check(flag_ok(b), "flag sector written back byte for byte, bit 0 of byte 0 set")
    rest = bytes(b.uc.mem_read(FLASH, 0x42000))
    st = b.stock
    check(rest[:FLAG_SECTOR - FLASH] == st[:FLAG_SECTOR - FLASH] and
          rest[FLAG_SECTOR - FLASH + SECTOR:] == st[FLAG_SECTOR - FLASH + SECTOR:], "nothing else of the maker's changed")
    b.erases.clear()
    b.call("board_enter_bootloader", limit=40_000_000)
    check(b.erases == [], "flag already set: no second erase")

    # 5. Safety net
    img = bytearray(b.img)
    img[0x1000] ^= 0xFF
    bad = Board(out, image=bytes(img))
    pc = bad.boot()
    check(bad.resets == 1 and flag_ok(bad), "damaged image: straight to the updater (flag set, reset)")
    check(bad.feeds >= 1 and bad.log and bad.log[0] == (IWDG_KEY, 0xAAAA), "damaged image: the watchdog still fed first")

    r = Board(out)
    r.boot()
    seq = [r.rescue()[1]]
    for k in range(3):
        r.restart(SFT)
        seq.append(r.rescue()[1])
    check(seq[:3] == [1, 2, 3] and r.resets == 1 and flag_ok(r),
          f"three failed starts, the fourth goes to the updater (counts {seq}, resets {r.resets})")
    r2 = Board(out)
    r2.boot()
    r2.restart(POR)
    check(r2.rescue()[1] == 1 and r2.resets == 0, "a power-on starts counting again")
    r2.restart(IWDG)
    check(r2.resets == 1 and flag_ok(r2), "after a watchdog reset: the updater")
    r3 = Board(out)
    r3.boot()
    r3.uc.mem_write(RESCUE + 16, b"\0\0\0\0")       # check word damaged: as a power-on
    r3.restart(SFT)
    check(r3.rescue()[1] == 1 and r3.resets == 0, "rescue block with a bad check word counts from zero")

    # 6. ADC and pins
    b = Board(out)
    b.boot()
    for c, (n, ch) in enumerate(adc):
        v = b.call("sa_hw_adc", c) & 0xFFFF
        check(v == b.adc_values[(n, ch)] and b.conversions[-1] == (n, ch),
              f"channel {c}: ADC{n} input {ch} ({v})")
    smp = b.sh.get(ADC0 + 0x400 * 1 + 0x18, 0)     # ADC2 SAMPT[2] (input 17)
    check((smp >> 4) & 0xF == 12, "sample time code 12 (as the bootloader)")
    a1 = ADC0
    check(b.sh.get(a1 + 0x08, 0) & 1 and b.sh.get(a1 + 0x0C, 0) & 3 == 3, "ADC1 on, 12 bits")
    pb3 = next(f for f, p in pins.items() if p == pin("B", 3))
    pb4 = next(f for f, p in pins.items() if p == pin("B", 4))
    b.call("sa_hw_pin_mode", pb3, 4)    # LOW
    b.call("sa_hw_pin_mode", pb4, 5)    # HIGH
    for c, n, ch in comp:
        v = b.call("sa_hw_adc", c) & 0xFFFF
        check(v == b.adc_values[(n, ch)], f"mux state 2: channel {c} reads direct input ADC{n}.{ch}")
    other = next(c for c in range(16) if c not in [x for x, _, _ in comp])
    v = b.call("sa_hw_adc", other) & 0xFFFF
    check(v == b.adc_values[adc[other]], f"mux state 2: channel {other} reads its own input")
    b.call("sa_hw_pin_mode", pb3, 5)    # state 3
    v = b.call("sa_hw_adc", comp[0][0]) & 0xFFFF
    check(v == b.adc_values[adc[comp[0][0]]], "mux state 3: no swap")
    nb = Board(out, app_id=0x300D3837)  # MCHOSE Mix 87 III: no Magger60 quirks
    nb.boot()
    nb.call("sa_hw_pin_mode", pb3, 4)
    nb.call("sa_hw_pin_mode", pb4, 5)
    v = nb.call("sa_hw_adc", comp[0][0]) & 0xFFFF
    check(v == nb.adc_values[adc[comp[0][0]]], "another board: no direct-input swap")
    check((nb.sh.get(GPIO0 + 0x400, 0) >> 10) & 3 == 0, "another board: PB5 left alone at start")
    # Locked analog pins
    b.log.clear()
    for f in adc_finder:
        for m in (1, 2, 4, 5):
            b.call("sa_hw_pin_mode", f, m)
        b.call("sa_hw_pin_write", f, 1)
        check(b.call("sa_hw_drive_test", f, 1) & 0xFF == 0, f"finder pin {f}: locked, drive test refused") if f == 0 else None
    driven = set()
    for a, v in b.log:
        w = a & ~3
        if GPIO0 <= w < GPIO0 + 0x2000:
            port, reg = (w - GPIO0) // 0x400, (w - GPIO0) % 0x400
            for n in range(16):
                p = port * 16 + n
                if reg == 0x00 and (v >> 2 * n) & 3 in (1, 2):
                    driven.add(p)
                if reg in (0x24, 0x28) and v >> n & 1:
                    driven.add(p)
                if reg == 0x04 and (v >> 2 * n) & 3:
                    driven.add(p)
    check(not driven & locked, f"locked analog pins never output, pulled or set ({sorted(driven & locked)})")
    pb5 = pin("B", 1) * 0 + 16 + 5
    b.log.clear()
    for m in (0, 1, 2, 3, 4, 5):
        b.call("sa_hw_pin_mode", 16 + 5, m)
    check(not b.log, "Magger60: the finder cannot reach PB5")
    plain = next(f for f, p in sorted(pins.items()) if p not in locked and f not in (pb3, pb4, 16 + 5))
    b.call("sa_hw_pin_mode", plain, 4)
    p = pins[plain]
    pm = b.sh.get(GPIO0 + 0x400 * (p // 16), 0) >> 2 * (p % 16) & 3
    check(pm == 1, f"finder pin {plain} drives N32H pin P{chr(65 + p // 16)}{p % 16} as an output")
    check(b.call("sa_hw_drive_test", plain, 1) & 0xFF == 1, "drive test on a plain pin follows")
    check(b.call("sa_hw_usb_port") & 0xFF == 2 and b.call("sa_hw_flash_kb") & 0xFFFF == 512,
          "reports the high-speed port and 512 KB")
    check(b.call("sa_hw_vendor") & 0xFF == 0x20, "vendor 0x20 (Nations N32H)")
    rm = b.call_sp - 0x800
    check(b.call("board_read_memory", APPID, 4, rm) & 0xFF == 1 and b.r32(rm) == MAGGER_ID, "read-back of the app-ID block")
    check(b.call("board_read_memory", 0x40000000, 4, rm) & 0xFF == 0, "read-back of registers refused")

    # 7. USB FIFOs after a bus reset and Soul's endpoints
    b.sh[USB + 0x14] = 1 << 12          # USBRST
    b.call("dcd_int_handler", 0)
    b.sh[USB + 0x14] = 0
    desc = b.call_sp - 0x1000
    for ep in (0x81, 0x82, 0x83, 0x84, 0x01, 0x02):
        b.uc.mem_write(desc, bytes([7, 5, ep, 3, 64, 0, 1]))
        ok = b.call("dcd_edpt_open", 0, desc) & 0xFF
        check(ok == 1, f"endpoint {ep:#04x} opens")
    rx = b.sh.get(USB + 0x24, 0)
    tx = [b.sh.get(USB + 0x28, 0)] + [b.sh.get(USB + 0x104 + 4 * k, 0) for k in range(4)]
    ends = [(t & 0xFFFF) + (t >> 16) for t in tx]
    starts = sorted(t & 0xFFFF for t in tx)
    check(all(e <= 0x100 for e in ends) and min(starts) >= rx,
          f"FIFOs inside 0x100 words: RX {rx}, TX {[hex(t) for t in tx]}")

    print(f"{count} checks, {fails} failed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
