"""Run Soul AT32 for the NuPhy Air75 HE (keyboards/soul-at32-nuphy) in Unicorn.

usage: python check_nuphy_emu.py build/soul-at32-nuphy/firmware.elf [--speed]
  --speed: only how often the keys are read (also of an older build)

Checks, without NuPhy's bootloader and without a keyboard:
  - the image layout NuPhy's bootloader needs (identity block, flag byte),
  - the armed boot (dead-man switch) and every way back to NuPhy's updater,
  - that nothing outside Soul's own pages and the flag sector is ever written,
  - the SPI ADC scan (src/hardware/at32f405xx/spi_adc_scan.c) against a model
    of two ADS795x ADCs behind 8:1 multiplexers, with their 2-frame latency,
    wired as open-air75he's keymap.json says.

The image is placed at 0x08005000 as NuPhy's bootloader leaves it and started
at its reset vector with a stack pointer that is not ours. The chip is
modelled only as far as the firmware polls it (CRM ready bits, flash
erase/program, WDT, battery-domain registers, OTG reset, DWT, GPIO set/clear,
SPI1/SPI3, I2C2). No interrupts run: a boot stops where the firmware starts
reading keys (analog_init); the scan and the USB timers are driven by calling
the firmware's own functions.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_SP

ELF = Path(sys.argv[1]).resolve()
IMAGE = ELF.with_name("soul-at32-nuphy.bin").read_bytes()
KEYMAP = json.loads((Path(__file__).resolve().parent.parent / "open-air75he" / "keymap.json").read_text())

FLASH, FLASH_SIZE = 0x08000000, 0x40000
RAM, RAM_SIZE = 0x20000000, 0x20000
APP = 0x08005000
ID_ADDR, FLAG_ADDR, MARKER_SECTOR = 0x08020000, 0x08020800, 0x0803F800
IDENTITY = bytes.fromhex("f519206110 01f508".replace(" ", ""))
SOUL_PAGES = (0x08037000, 0x0803F800)
CRM, CTRLSTS = 0x40023800, 0x40023874
FL_UNLOCK, FL_STS, FL_CTRL, FL_ADDR = 0x40023C04, 0x40023C0C, 0x40023C10, 0x40023C14
WDT_CMD = 0x40003000
BPR17 = 0x40002850 + 16 * 4
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08
GPIOA, GPIOB, GPIOC = 0x40020000, 0x40020400, 0x40020800
SPI = {0x40013000: 0, 0x40003C00: 1}          # SPI1 -> ADC 0, SPI3 -> ADC 1
I2C2 = 0x40005800
RESCUE_MAGIC = 0x52534355

fails = checks = 0


def ok(cond, msg):
    global fails, checks
    checks += 1
    if not cond:
        fails += 1
        print("FAIL", msg)


def symbols(elf):
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    return {p[2]: int(p[0], 16) for p in (l.split() for l in out.splitlines()) if len(p) == 3}


SYMS = symbols(ELF)


def sym(prefix):
    """A function that the compiler may have renamed (.isra, .constprop)."""
    return next(v for k, v in SYMS.items() if k == prefix or k.startswith(prefix + "."))


class Adcs:
    """Two ADS795x in manual mode behind 8:1 muxes: a frame programs the
    channel to convert next; that conversion is sampled at the start of the
    following frame (with the mux as it is then) and comes out one frame
    later, with the channel number in bits 15..12."""

    def __init__(self, level):
        self.level = level                  # (adc, pos, ch) -> 12-bit value
        self.cmd = [[None, None], [None, None]]   # last two programmed channels
        self.sampled = [None, None]
        self.frames = 0
        self.cs_high_frames = 0
        self.bad_cmd = 0
        self.first_after_mux = []           # cycles from a mux change to the next frame

    def frame(self, adc, word, mux, cs_low):
        if adc == 0:
            self.frames += 1
            if not cs_low:
                self.cs_high_frames += 1
        if word & 0xF87F != 0x1800:
            self.bad_cmd += 1
        out = self.sampled[adc]
        prev = self.cmd[adc][1]
        self.sampled[adc] = None if prev is None else (prev << 12) | (self.level(adc, mux, prev) & 0xFFF)
        self.cmd[adc] = [self.cmd[adc][1], (word >> 7) & 0xF]
        return 0xFFFF if out is None else out


class Chip:
    def __init__(self, image=IMAGE, regs=None, adcs=None, spi_dead=False):
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.flash = bytearray(b"\xff" * FLASH_SIZE)
        self.flash[:APP - FLASH] = bytes(range(256)) * ((APP - FLASH) // 256)   # NuPhy's bootloader
        self.flash[APP - FLASH:APP - FLASH + len(image)] = image
        self.flash[MARKER_SECTOR - FLASH + 2:MARKER_SECTOR - FLASH + 4] = b"\xbc\xfa"
        self.before = bytes(self.flash)
        uc.mem_map(FLASH, FLASH_SIZE)
        uc.mem_write(FLASH, bytes(self.flash))
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, bytes(range(256)) * (RAM_SIZE // 256))      # not zero
        uc.mem_map(0x1FFF0000, 0x10000)
        uc.mem_write(0x1FFFA400, struct.pack("<II", 0x20001000, 0x1FFFA501))
        uc.mem_write(0x1FFFF7E0, struct.pack("<H", 256))
        self.shadow = {CTRLSTS: 1 << 27, FL_CTRL: 0x80, **(regs or {})}
        self.log = []
        self.i2c = []
        self.reset = False
        self.stopped_at = None
        self.adcs = adcs
        self.spi_dead = spi_dead
        self.mux_changed_at = None
        self.cyc = 0
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(o, s, b), None,
                        lambda u, o, s, v, d, b=b: self._wr(o, s, v, b), None)

        def wr(u, acc, a, sz, v, d):
            if not self.shadow.get(FL_CTRL, 0) & 1:
                self.log.append(("bad-write", a))
            else:
                self.log.append(("program", a, v, sz))
        uc.hook_add(UC_HOOK_MEM_WRITE, wr, begin=FLASH, end=FLASH + FLASH_SIZE - 1)

    def mem(self, a, n):
        return bytes(self.uc.mem_read(a, n))

    def r32(self, a):
        return struct.unpack("<I", self.mem(a, 4))[0]

    def _erase(self, a):
        page = a & ~0x7FF
        self.log.append(("erase", page))
        self.uc.mem_write(page, b"\xff" * 0x800)

    def _rd(self, off, sz, base):
        a = base + off
        w = a & ~3
        v = self.shadow.get(w, 0)
        if w == CRM:
            v |= ((v & 0x01010001) << 1) | (1 << 26)       # stable = enabled
        elif w == CRM + 8:
            v = (v & ~0xC) | ((v & 3) << 2)                 # sclksts = sclksel
        elif w in (0x40040010, 0x50000010):
            v = (v & ~0x31) | 0x80000000                    # OTG GRSTCTL idle
        elif w == 0xE0001004:
            self.cyc = (v + 0x40) & 0xFFFFFFFF              # DWT_CYCCNT
            self.shadow[w] = self.cyc
        elif w == FL_STS:
            v &= ~1                                          # never busy
        elif w - 8 in SPI:
            v = 0 if self.spi_dead else 1                    # RDBF
        elif w - 0xC in SPI:
            v = self.shadow.get(("rx", w), 0xFFFF)
        elif w == I2C2 + 0x18:
            v = (1 << 1) | (1 << 5)                          # TDIS, STOPF; no ACKFAIL, not busy
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, off, sz, v, base):
        a = base + off
        sh, mask = 8 * (a & 3), ((1 << (8 * sz)) - 1) << (8 * (a & 3))
        word = a & ~3
        new = (self.shadow.get(word, 0) & ~mask) | ((v << sh) & mask)
        self.log.append(("reg", word, new))
        if word == CTRLSTS and new & (1 << 24):
            new &= 0x00FFFFFF                                # rstfc clears the flags
        if word == FL_UNLOCK:
            self.unlock = getattr(self, "unlock", []) + [new]
            if self.unlock[-2:] == [0x45670123, 0xCDEF89AB]:
                self.shadow[FL_CTRL] = self.shadow.get(FL_CTRL, 0) & ~0x80
        if word == FL_CTRL:
            if new & 0x40 and new & 2:
                self._erase(self.shadow.get(FL_ADDR, 0))
                new &= ~0x40
        if word == FL_STS:
            new = self.shadow.get(word, 0) & ~new            # write 1 to clear
        if word == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        # GPIO set/clear registers act on the output data register
        if word in (GPIOA + 0x18, GPIOB + 0x18, GPIOC + 0x18):
            odt = self.shadow.get(word - 4, 0)
            odt = (odt | (new & 0xFFFF)) & ~(new >> 16)
            self._odt(word - 0x18, odt)
            return
        if word in (GPIOA + 0x28, GPIOB + 0x28, GPIOC + 0x28):
            self._odt(word - 0x28, self.shadow.get(word - 0x28 + 0x14, 0) & ~(new & 0xFFFF))
            return
        if word - 0xC in SPI and self.adcs:
            adc = SPI[word - 0xC]
            odt = self.shadow.get(GPIOA + 0x14, 0)
            mux = (odt & 1) | (odt & 2) | ((odt >> 1) & 4)
            cs_low = not self.shadow.get(GPIOC + 0x14, 0) & (1 << 4)
            if adc == 0 and self.mux_changed_at is not None:
                self.adcs.first_after_mux.append(self.cyc - self.mux_changed_at)
                self.mux_changed_at = None
            self.shadow[("rx", word)] = self.adcs.frame(adc, new & 0xFFFF, mux, cs_low)
        if word == I2C2 + 0x04:
            self.i2c.append([(new >> 1) & 0x7F])
        if word == I2C2 + 0x28 and self.i2c:
            self.i2c[-1].append(new & 0xFF)
        self.shadow[word] = new

    def _odt(self, port, odt):
        if port == GPIOA and (odt ^ self.shadow.get(GPIOA + 0x14, 0)) & 0x0B:
            self.mux_changed_at = self.cyc
        self.shadow[port + 0x14] = odt

    def stop_at(self, *names_or_addrs):
        self.stops = getattr(self, "stops", [])
        for x in names_or_addrs:
            addr = SYMS[x] if isinstance(x, str) else x
            self.stops.append(self.uc.hook_add(
                UC_HOOK_CODE, lambda u, a, s, d, x=x: (setattr(self, "stopped_at", x), u.emu_stop()),
                begin=addr & ~1, end=addr & ~1))

    def clear_stops(self):
        for h in getattr(self, "stops", []):
            self.uc.hook_del(h)
        self.stops = []

    def fake(self, name, fn):
        """Replace a firmware function: fn() gives its return value."""
        addr = SYMS[name] & ~1

        def hook(u, a, s, d):
            u.reg_write(UC_ARM_REG_R0, fn())
            u.reg_write(UC_ARM_REG_PC, u.reg_read(UC_ARM_REG_LR) | 1)
        self.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)

    def boot(self, count=80_000_000):
        sp, reset = struct.unpack_from("<II", IMAGE, 0)
        self.uc.reg_write(UC_ARM_REG_SP, 0x20000400)        # NuPhy's stack, not ours
        try:
            self.uc.emu_start(reset | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e, hex(self.uc.reg_read(UC_ARM_REG_PC)))

    def call(self, addr, *args, count=60_000_000):
        uc = self.uc
        if isinstance(addr, str):
            addr = SYMS[addr]
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R0 + 1, UC_ARM_REG_R0 + 2), args):
            uc.reg_write(r, v)
        ret = FLASH + FLASH_SIZE - 0x10                     # erased flash, never run
        uc.reg_write(UC_ARM_REG_LR, ret | 1)
        if not getattr(self, "_ret_hook", False):
            self.uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: (setattr(self, "stopped_at", ret), u.emu_stop()),
                             begin=ret, end=ret)
            self._ret_hook = True
        self.stopped_at = None
        try:
            uc.emu_start(addr | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e, hex(uc.reg_read(UC_ARM_REG_PC)))
        return uc.reg_read(UC_ARM_REG_R0)

    def rescue(self):
        return [self.shadow.get(BPR17 + 4 * i, 0) for i in range(4)]

    def wdt_on(self):
        return any(e[0] == "reg" and e[1] == WDT_CMD and e[2] & 0xFFFF == 0xCCCC for e in self.log)

    def armed(self):
        return self.mem(FLAG_ADDR, 1)[0] & 1 == 1

    def to_updater(self):
        """Reset with the flag sector erased: NuPhy's bootloader stays."""
        return self.reset and self.armed()

    def touched(self):
        """Flash pages erased or programmed."""
        return {e[1] & ~0x7FF for e in self.log if e[0] in ("erase", "program", "bad-write")}

    def outside_allowed(self):
        """Anything written outside Soul's pages and the flag sector?"""
        return sorted(hex(p) for p in self.touched()
                      if p != FLAG_ADDR and not SOUL_PAGES[0] <= p < SOUL_PAGES[1])

    def erases(self):
        return {e[1] for e in self.log if e[0] == "erase"}

    def nuphy_blocks_intact(self):
        f = self.mem(FLASH, FLASH_SIZE)
        return (f[:APP - FLASH] == self.before[:APP - FLASH]
                and f[ID_ADDR - FLASH:ID_ADDR - FLASH + 0x800] == self.before[ID_ADDR - FLASH:ID_ADDR - FLASH + 0x800]
                and f[MARKER_SECTOR - FLASH:] == self.before[MARKER_SECTOR - FLASH:])


def bpr(failed=0, boots=5, request=0, magic=RESCUE_MAGIC):
    return {BPR17: magic, BPR17 + 4: failed, BPR17 + 8: boots, BPR17 + 12: request}


RUNNING = "analog_init"

# --- 0. The image NuPhy's bootloader gets -------------------------------------
sp, reset = struct.unpack_from("<II", IMAGE, 0)
code_end = SYMS["_soul_app_end"]
ok(len(IMAGE) == 0x1B840, f"image is 0x1B840 bytes ({len(IMAGE):#x})")
ok(IMAGE[0x1B000:0x1B008] == IDENTITY, "identity block f5 19 20 61 10 01 f5 08 at 0x08020000")
ok(IMAGE[0x1B800] == 0x50 and IMAGE[0x1B801:] == b"\xff" * 63, "flag byte 0x50 then 63 x FF at 0x08020800")
ok(code_end <= ID_ADDR and IMAGE[code_end - APP:0x1B000] == b"\xff" * (0x1B000 - (code_end - APP)),
   f"code ends before 0x08020000 ({code_end:#x}), the gap is erased flash")
ok(0x20000000 < sp <= 0x20018000 and reset & 1 and APP <= reset & ~1 < code_end, "SP in RAM, Thumb reset vector in the code")
ok(SYMS["g_pfnVectors"] == APP, "vector table at 0x08005000")
ok(SYMS["_sa_page"] == SOUL_PAGES[0] and SYMS["WL_BASE_ADDRESS"] + FLASH == 0x08037800
   and SYMS["FLASH_SIZE"] + FLASH == MARKER_SECTOR, "Soul's pages 0x08037000-0x0803F7FF (open-air75he's settings area)")
print(f"NuPhy Air75 HE: image {len(IMAGE)} B at {APP:#x}, code ends {code_end:#x}")

# --- 1. Power-on --------------------------------------------------------------
c = Chip()
c.stop_at(RUNNING)
c.boot()
ok(c.stopped_at == RUNNING, f"power-on gets to reading keys (stopped at {c.stopped_at})")
ok(c.shadow.get(VTOR) == APP, f"VTOR {c.shadow.get(VTOR, 0):#x}")
ok(c.wdt_on(), "watchdog started")
ok(c.armed() and ("erase", FLAG_ADDR) in c.log, "armed at start: flag sector erased (a reset now lands in the updater)")
ok(c.log.index(("erase", FLAG_ADDR)) < next(i for i, e in enumerate(c.log) if e[0] == "reg" and e[1] == WDT_CMD
                                            and e[2] & 0xFFFF == 0xCCCC), "armed before anything else starts")
ok(not c.outside_allowed(), f"only the flag sector and Soul's pages written at start ({c.outside_allowed()})")
ok(c.nuphy_blocks_intact(), "bootloader, identity block and marker untouched")
r = c.rescue()
ok(r[0] == RESCUE_MAGIC and r[1] == 1 and r[2] == 1, f"start counters {r}")
ok(not c.reset, "no reset on a good start")
leds = [m for m in c.i2c if len(m) == 3]
ok(leds == [[0x50, 0xFE, 0xC5], [0x50, 0xFD, 0x03], [0x50, 0x00, 0x00],
            [0x53, 0xFE, 0xC5], [0x53, 0xFD, 0x03], [0x53, 0x00, 0x00]], f"both LED drivers put in shutdown ({leds})")
# PA13/PA14 (SWD) and PB14/PB15 (USB) never reconfigured by the scan set-up
c.clear_stops()
c.call("analog_init")
cfga, cfgb = c.shadow.get(GPIOA, 0), c.shadow.get(GPIOB, 0)
ok((cfga >> 26) & 0xF == 0 and (cfgb >> 28) & 0xF == 0, "SWD and USB pins left alone")
ok((cfga & 0xFF) == 0x55 and (cfga >> 22) & 0xF == 0x5 and (cfga >> 10) & 0x3F == 0b101010,
   f"PA0-3, PA11/12 outputs, PA5-7 SPI1 ({cfga:#x})")
ok((cfgb >> 6) & 0x3F == 0b101010 and (c.shadow.get(GPIOC, 0) >> 8) & 3 == 1, "PB3-5 SPI3, PC4 output")
ok(c.shadow.get(GPIOA + 0x14, 0) & 0x180F == 0x1800, "PA0-3 low, PA11/PA12 high")
ok(c.shadow.get(GPIOC + 0x14, 0) & 0x10, "chip-select idle high")
ok(c.shadow.get(0x40013000) == 0x0B5C and c.shadow.get(0x40003C00) == 0x0B54,
   "SPI1 /16, SPI3 /8: 16-bit, mode 0, master, as open-air75he")

# --- 2. A damaged image never runs -------------------------------------------
bad = bytearray(IMAGE)
bad[0x4000] ^= 0x01
c = Chip(bytes(bad))
c.stop_at("main", RUNNING)
c.boot()
ok(c.stopped_at is None and c.to_updater(), "damaged image: reset without running main, flag erased")
ok(not c.wdt_on(), "no watchdog left running for the updater")
ok(c.nuphy_blocks_intact() and c.touched() == {FLAG_ADDR}, "damaged image: only the flag sector touched")

# --- 3. Failed starts and the watchdog ----------------------------------------
c = Chip(regs={CTRLSTS: 0, **bpr(failed=3)})
c.stop_at(RUNNING)
c.boot()
ok(c.to_updater() and c.stopped_at is None, "3 failed starts -> NuPhy's updater")
c = Chip(regs={CTRLSTS: 1 << 29, **bpr(failed=0)})
c.stop_at(RUNNING)
c.boot()
ok(c.to_updater(), "watchdog reset -> NuPhy's updater")
c = Chip(regs={CTRLSTS: 0, **bpr(request=0x524F4D21)})     # a ROM request can't be made here
c.stop_at(RUNNING, 0x1FFFA500)
c.boot()
ok(c.stopped_at != 0x1FFFA500, "never jumps to the chip's ROM mode (not wired on this board)")


# --- 4. From a running keyboard ------------------------------------------------
def running(**kw):
    n = Chip(**kw)
    n.stop_at(RUNNING)
    n.boot()
    assert n.stopped_at == RUNNING, n.stopped_at
    n.clear_stops()
    if kw.get("adcs"):
        n.call(RUNNING)
    n.log.clear()
    n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
    return n


def disarmed(n):
    """As after 3 s of USB: the flag byte back."""
    n.uc.mem_write(FLAG_ADDR, b"\x50")
    return n


settings = bytes(range(64))
for fn, args in (("HardFault_Handler", ()), ("BusFault_Handler", ()), ("UsageFault_Handler", ()),
                 ("MemManage_Handler", ()), ("NMI_Handler", ()), ("board_error_handler", ()),
                 ("board_enter_bootloader", ())):
    n = disarmed(running())
    n.uc.mem_write(0x08037800, settings)
    n.call(fn, *args)
    ok(n.to_updater(), f"{fn} -> NuPhy's updater (flag erased, reset)")
    ok(n.erases() == {FLAG_ADDR} and not n.outside_allowed() and n.mem(0x08037800, 64) == settings
       and n.nuphy_blocks_intact(),
       f"{fn}: settings kept, only the flag sector erased")

# Raw HID: LEAVE 0xD7 and NuPhy's own packet
BUF_IN, BUF_OUT = 0x20016000, 0x20016100


def command(n, data):
    n.uc.mem_write(BUF_IN, bytes(data) + bytes(64 - len(data)))
    n.uc.mem_write(BUF_OUT, bytes(64))
    n.uc.mem_write(BUF_OUT + 0x80, b"\x00")
    return n.call("soul_command", BUF_IN, BUF_OUT, BUF_OUT + 0x80)


n = disarmed(running())
n.uc.mem_write(0x08037800, settings)
command(n, [0xD7, 0])
ok(n.to_updater() and n.mem(0x08037800, 64) == settings and n.erases() == {FLAG_ADDR},
   "LEAVE 0 -> NuPhy's updater, settings kept")
n = disarmed(running())
n.uc.mem_write(0x08037800, settings)
command(n, [0xD7, 1])
erased = sorted({e[1] for e in n.log if e[0] == "erase"} - {FLAG_ADDR})
ok(n.to_updater(), "LEAVE 1 -> NuPhy's updater")
ok(erased == list(range(SOUL_PAGES[0], SOUL_PAGES[1], 0x800)),
   f"LEAVE 1 erases exactly 0x08037000-0x0803F7FF ({hex(erased[0])}..{hex(erased[-1])}, {len(erased)} pages)")
ok(n.nuphy_blocks_intact() and n.mem(0x08037800, 64) == b"\xff" * 64, "LEAVE 1: marker, identity, bootloader kept")
n = disarmed(running())
r = command(n, [0xD7, 2])
ok(r == 0 and not n.reset and not n.armed(), "LEAVE 2 (chip's ROM mode) refused on this board")
n = disarmed(running())
command(n, [0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01])
ok(n.to_updater(), "NuPhy's update-mode packet 55 06 00 02 01 00 00 00 01 -> NuPhy's updater")
n = disarmed(running())
r = command(n, [0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x02])
ok(r == 0 and not n.reset, "a different 0x55 packet is ignored")
n = disarmed(running())
r = command(n, [0xC0])
info = n.mem(BUF_OUT, 32)
ok(r == 1 and info[1:5] == b"SOUL" and info[25] == 3 and info[26] == 0 and info[6] == 84,
   f"INFO: 84 keys, [25] vendor 3 = NuPhy, [26] disarmed ({info[25]}, {info[26]})")

# The flash guard
n = running()
ok(n.call("flash_erase", 0) == 0, "sector 0 (NuPhy bootloader) refused")
ok(n.call("flash_erase", (ID_ADDR - FLASH) // 0x800) == 0, "identity block sector refused")
ok(n.call("flash_erase", (FLAG_ADDR - FLASH) // 0x800) == 0, "flag sector refused through flash_erase")
ok(n.call("flash_erase", (MARKER_SECTOR - FLASH) // 0x800) == 0, "marker sector refused")
ok(n.call("flash_erase", (SOUL_PAGES[0] - FLASH) // 0x800 - 1) == 0, "the page below Soul's refused")
ok(n.call("flash_write", MARKER_SECTOR - FLASH, BUF_IN, 1) == 0, "writing the marker sector refused")
ok(n.call("flash_write", 0x5000, BUF_IN, 1) == 0, "writing the program refused")
ok(not n.touched(), "nothing reached the flash")
ok(n.call("flash_erase", (SOUL_PAGES[0] - FLASH) // 0x800) == 1, "Soul's own first page can be erased")

# --- 5. USB: disarm after 3 s, back to the updater after 10 s without USB -----
TASK = "board_task"


def usb_run(steps):
    """steps: (ms, mounted) in order; returns the chip after each board_task."""
    n = running()
    state = {"ms": 0, "mounted": False}
    n.fake("timer_read", lambda: state["ms"])
    n.fake("tud_mounted", lambda: int(state["mounted"]))
    out = []
    for ms, mounted in steps:
        state["ms"], state["mounted"] = ms, mounted
        n.call(TASK)
        out.append((n.armed(), n.reset))
        if n.reset:
            break
    return n, out


n, out = usb_run([(500, True), (3400, True), (3600, True)])
ok(out[0] == (True, False) and out[1] == (True, False), "still armed before 3 s of USB")
ok(out[2] == (False, False) and n.mem(FLAG_ADDR, 4) == b"\x50\xff\xff\xff", "disarmed after 3 s of USB: flag byte 0x50")
ok(not n.outside_allowed() and n.nuphy_blocks_intact(), "disarm writes only the flag byte")
n, out = usb_run([(500, True), (2000, False), (4000, True), (6900, True), (7100, True)])
ok(out[3] == (True, False) and out[4] == (False, False), "a USB drop restarts the 3 s")
n, out = usb_run([(5000, False), (9990, False), (10000, False)])
ok(out[1] == (True, False) and out[2] == (True, True), "no USB for 10 s -> NuPhy's updater")
n, out = usb_run([(1000, True), (2000, False), (30000, False)])
ok(out[-1] == (True, False), "after USB was up once there is no 10 s limit (driver installs, bus resets)")
n, out = usb_run([(500, True), (3600, True), (60000, False)])
ok(out[-1] == (False, False), "once disarmed, nothing more happens")

# --- 6. The SPI ADC scan --------------------------------------------------------
SITES = {(k["adc"], k["pos"], k["ch"]): i for i, k in enumerate(KEYMAP)}


def level(adc, pos, ch):
    k = SITES.get((adc, pos, ch))
    return 4000 if k is None else 500 + 37 * k       # every key its own value


adcs = Adcs(level)
n = running(adcs=adcs)
frames0 = n.call("analog_frame_count")
n.call("analog_task")
vals = [n.call("analog_read", k) for k in range(84)]
wrong = [(KEYMAP[k]["key"], vals[k], 500 + 37 * k) for k in range(84) if vals[k] != 500 + 37 * k]
ok(not wrong, f"every key reads its own sensor ({len(wrong)} wrong, e.g. {wrong[:3]})")
ok(n.call("analog_frame_count") == frames0 + 1, "one frame per analog_task")
ok(adcs.cs_high_frames == 0, "chip-select low for every SPI frame")
ok(adcs.bad_cmd == 0, "every command word is 0x1800 | ch << 7")
ok(n.r32(SYMS["spi_adc_bad_replies"]) == 0 and n.r32(SYMS["spi_adc_timeouts"]) == 0, "no stray replies, no timeouts")
settle = (216 * 3)
ok(adcs.first_after_mux and min(adcs.first_after_mux) >= settle,
   f"at least 3 us after every mux change before the next frame ({min(adcs.first_after_mux)} cycles)")
# Only channels with a key are read (per ADC, both at once) + 2 for the latency
expect = sum(max(sum(1 for (a, p, _) in SITES if a == 0 and p == pos),
                 sum(1 for (a, p, _) in SITES if a == 1 and p == pos)) + 2 for pos in range(4))
ok(adcs.frames == expect * 3, f"SPI frames for analog_init (2 scans) + 1 scan: {adcs.frames}, expected {expect * 3}")
ok(n.shadow.get(GPIOA + 0x14, 0) & 0x0B == 0 and n.shadow.get(GPIOC + 0x14, 0) & 0x10,
   "mux back at 0, chip-select high after a scan")

# A pressed key: its sensor drops, only it changes
press = 33                                                   # W
adcs.level = lambda a, p, ch: (level(a, p, ch) - 400) if SITES.get((a, p, ch)) == press else level(a, p, ch)
n.call("analog_task")
vals2 = [n.call("analog_read", k) for k in range(84)]
ok(vals2[press] == vals[press] - 400 and all(vals2[k] == vals[k] for k in range(84) if k != press),
   "pressing W changes W only")
ok(KEYMAP[press]["key"] == "W", "key 33 is W in open-air75he's order")

# Dead SPI: the scan still ends (bounded waits) and says so
n2 = running(adcs=Adcs(level), spi_dead=True)
n2.call("analog_task", count=200_000_000)
ok(n2.stopped_at is not None and n2.r32(SYMS["spi_adc_timeouts"]) > 0, "a dead SPI bus: the scan ends, timeouts counted")

# --- 7. The main loop in time: the scan by position, "always reading" ----------
US, CPI, BUS, SPI_BITS = 216, 1.25, 6, 256   # cycles: 1 us, an instruction, a register, 16 bits at 13.5 MHz
FULL = 1300                                  # counts from rest to the bottom
LOOP = ("board_task", "hid_task", "command_task", "analog_task", "matrix_scan", "layout_task", "xinput_task",
        "main_settings_task")
HAS_LIVE = "spi_adc_live_reads" in SYMS


class Play(Chip):
    """The main loop, with the time that instructions, registers and the SPI
    take. A key's sensor follows `travel` (key -> function of the time, 0..1)"""

    def __init__(self):
        self.timed = False
        self.t = 0.0
        self.travel, self.reads, self.reports, self.bad_live = {}, {}, [], None
        super().__init__(adcs=Adcs(self.sensor))
        self.adcs.frame, self._frame = self.framed, self.adcs.frame
        self.spi_end = [0, 0]

    def sensor(self, adc, pos, ch):
        k = SITES.get((adc, pos, ch))
        if k is None:
            return 4000
        us = self.t / US
        if self.timed:
            self.reads.setdefault(k, []).append(us)
        x = self.travel[k](us) if k in self.travel else 0.0
        return 2700 + (k * 37) % 97 - round(FULL * x)      # (a press lowers it)

    def framed(self, adc, word, mux, cs_low):
        self.spi_end[adc] = self.t + SPI_BITS
        r = self._frame(adc, word, mux, cs_low)
        # A live visit asks the same channel over and over
        self.same = getattr(self, "same", [[0, 0], [0, 0]])
        n = self.same[adc] = [word, self.same[adc][1] + 1 if self.same[adc][0] == word else 1]
        if self.bad_live and self.timed and n[1] >= 4:
            r = self.bad_live(r)
        return r

    def _rd(self, off, sz, base):
        a = base + off
        if self.timed:
            self.t += BUS
            if a & ~3 == 0xE0001004:
                return int(self.t) & 0xFFFFFFFF
            if (a & ~3) - 8 in SPI:
                return int(self.t >= self.spi_end[SPI[(a & ~3) - 8]])
        return super()._rd(off, sz, base)

    def _wr(self, off, sz, v, base):
        if self.timed:
            self.t += BUS
        self.cyc = int(self.t) if self.timed else self.cyc
        super()._wr(off, sz, v, base)
        self.log.clear()

    def start(self):
        self.stop_at(RUNNING)
        self.boot()
        self.clear_stops()
        self.uc.reg_write(UC_ARM_REG_SP, self.uc.reg_read(UC_ARM_REG_SP) - 64)
        self.call(RUNNING)
        ms = self.uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d: self.w32("counter", self.r32(SYMS["counter"]) + 1),
                              begin=SYMS["timer_read"] & ~1, end=SYMS["timer_read"] & ~1)
        self.call("matrix_init", count=400_000_000)
        self.uc.hook_del(ms)
        self.call("hid_init")
        self.call("layout_init")
        for name, v in (("tud_mounted", 1), ("tud_suspended", 0), ("tud_hid_n_ready", 1)):
            self.fake(name, lambda v=v: v)
        self.fake("tud_hid_n_report", self.report)
        self.ms0 = self.r32(SYMS["counter"])
        self.uc.hook_add(UC_HOOK_CODE, self._tick, begin=APP, end=ID_ADDR - 1)
        self.adcs.first_after_mux.clear()
        self.mux_changed_at = None
        self.timed = True
        return self

    def w32(self, name, v):
        self.uc.mem_write(SYMS[name], struct.pack("<I", v & 0xFFFFFFFF))

    def _tick(self, u, a, s, d):
        self.t += CPI

    def report(self):
        u = self.uc
        p, n = u.reg_read(UC_ARM_REG_R0 + 2), u.reg_read(UC_ARM_REG_R0 + 3)
        self.reports.append((self.t / US, self.mem(p, n)))
        return 1

    def play(self, us):
        end, passes = self.t + us * US, 0
        while self.t < end:
            self.w32("counter", self.ms0 + int(self.t / US / 1000))
            for f in LOOP:
                self.call(f)
            passes += 1
        return passes

    def every(self, k, since):
        r = [x for x in self.reads.get(k, ()) if x >= since]
        g = [b - a for a, b in zip(r, r[1:]) if b - a > 5]    # (the readings of one visit are 1.2 us apart)
        return (sum(g) / len(g), max(g)) if g else (0, 0)

    def pressed(self, k):
        return self.r32(SYMS["matrix_pressed"] + k // 32 * 4) >> (k % 32) & 1


W_, A_, FAR = 33, 46, 70
MS = 1000


def rates(moving, held):
    b = Play().start()
    b.play(8 * MS)
    for i, k in enumerate(held):
        b.travel[k] = lambda us, t0=b.t / US: min(1.0, (us - t0) / 5000)
    b.play(12 * MS)
    for i, k in enumerate(moving):
        b.travel[k] = lambda us, i=i: abs(((us / 40000 + i / 4) % 1) * 2 - 1)
    b.play(4 * MS)
    t0, n0 = b.t / US, b.r32(SYMS["spi_adc_frames"])
    b.play(20 * MS)
    b.scan = (b.t / US - t0) / (b.r32(SYMS["spi_adc_frames"]) - n0)
    b.since = t0
    return b


idle = rates((), ())
held = rates((), (W_,))
moves = rates((W_, A_), ())
print(f"every key once in {idle.scan:.0f} us at rest; W held: W every {held.every(W_, held.since)[0]:.0f}, the others "
      f"{held.scan:.0f}; W and A moving: W every {moves.every(W_, moves.since)[0]:.0f} (longest "
      f"{moves.every(W_, moves.since)[1]:.0f}), the others {moves.scan:.0f}")

if HAS_LIVE and "--speed" not in sys.argv:
    ok(idle.r32(SYMS["spi_adc_live_reads"]) == 0, "nobody types: no live reading")
    ok(held.every(W_, held.since)[0] < 0.7 * held.scan, "W held: read more often than the scan does")
    ok(held.scan < 1.2 * idle.scan, "W held: the others wait at most a fifth longer")
    ok(moves.every(W_, moves.since)[1] < 1.6 * idle.scan, "W and A moving: never much longer than a scan at rest")
    ok(held.pressed(W_) and not held.pressed(A_), "W is down, A is not")
    ok(held.adcs.cs_high_frames == 0 and held.adcs.bad_cmd == 0 and held.r32(SYMS["spi_adc_bad_replies"]) == 0,
       "live visits: every frame framed, every reply of the channel asked for")
    ok(min(held.adcs.first_after_mux) >= settle, "live visits: at least 3 us after every mux change")
    ok(held.mem(SYMS["live_bad"], 1)[0] == 0, "live and scan agree")
    n = len(held.reports)
    held.travel = {}
    held.play(4 * MS)
    ok(not held.pressed(W_) and len(held.reports) == n + 1, "W let go: one report")
    held.play(250 * MS)
    ok(held.r32(SYMS["visits"]) & 0xFF == 0 and len(held.reports) == n + 1, "a quarter of a second later nothing is read live")
    # The program's switch (SCAN 22), kept in the settings
    r, out = command(held, bytes([0xDE, 22, 0])), held.mem(BUF_OUT, 64)
    ok(r == 1 and out[1:4] == bytes([0, 1, 1]), f"SCAN 22: on, and it runs ({out[:4].hex()})")
    r, out = command(held, bytes([0xDE, 22, 1, 0])), held.mem(BUF_OUT, 64)
    ok(r == 1 and out[1:3] == bytes([0, 0]), "SCAN 22: turned off")
    held.travel[W_] = lambda us, t0=held.t / US: min(1.0, (us - t0) / 5000)
    held.play(8 * MS)
    n0, t0, f0 = held.r32(SYMS["spi_adc_live_reads"]), held.t / US, held.r32(SYMS["spi_adc_frames"])
    held.play(8 * MS)
    ok(held.pressed(W_) and held.r32(SYMS["spi_adc_live_reads"]) == n0, "off: W goes down, nothing is read live")
    ok(command(held, bytes([0xDE, 22, 2])) == 0, "SCAN 22: nonsense is refused")
    r, out = command(held, bytes([0xB3])), held.mem(BUF_OUT, 64)
    ok(r == 1 and out[23] & 4 and out[23] & 8 and out[39] == 0, "STATS says that the build has it, and that it was not at fault")
    # Live readings that lie: found out, and the scan alone reads the keys
    for what, bad in (("200 counts off", lambda r: (r & 0xF000) | max(0, (r & 0xFFF) - 200)),
                      ("of another channel", lambda r: r ^ 0x1000)):
        b = Play().start()
        b.bad_live = bad
        b.play(5 * MS)
        b.travel[W_] = lambda us, t0=b.t / US: min(1.0, (us - t0) / 5000)
        b.play(45 * MS)
        ok(b.mem(SYMS["live_bad"], 1)[0] == 3, f"live readings {what}: no more of them")
        t0 = b.t / US
        b.play(8 * MS)
        ok(b.pressed(W_) and abs(b.every(W_, t0)[0] - b.every(FAR, t0)[0]) < 5, f"live readings {what}: the scan reads on")
        ok(len(b.reports) == 1, f"live readings {what}: one press, no more ({len(b.reports)})")

print(f"NuPhy Air75 HE: {checks} checks, {fails} failed")
sys.exit(1 if fails else 0)
