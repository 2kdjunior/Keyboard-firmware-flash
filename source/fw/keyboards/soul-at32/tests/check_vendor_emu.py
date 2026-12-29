"""Run Soul AT32's vendor builds (MadLions V2 / RongYuan updater) in Unicorn.

usage: python check_vendor_emu.py build/soul-at32-ml2/firmware.elf
       python check_vendor_emu.py build/soul-at32-ry/firmware.elf
(reads firmware.bin from the same folder)

Checks the start-up and every way back to the maker's updater
(include/soul_vendor.h), without the maker's bootloader: the image is placed
where that bootloader puts it and started at its reset vector with a stack
pointer that is not ours.

The USB port: RongYuan picks it at run time (board.c) and swaps after 2 s
without bus activity, through the failed-start registers (soul_usb_next):
FS-wired, HS-wired and dead-on-both-ports boards are played out start by
start, the main loop's board_task called by hand with the millisecond counter
set and TinyUSB's "connected" / "mounted" bytes poked. A board the key finder
has set up (its wiring block names the port it answered on) takes that port
and never swaps, however long the PC stays silent (BIOS / boot menu at
power-on). MadLions V2 keeps its fixed high-speed port.

The chip is modelled only as far as start-up polls it (AT32F405 CRM ready
bits, flash erase/program, WDT, battery-domain registers, OTG reset, DWT).
No interrupts run, so a run stops where the firmware starts reading keys
(analog_init): clocks, USB, the watchdog and the settings are set up by then.

Lighting (src/soul_light.c, SCAN ops 13..19): PA10's input register follows
its mode as a pin with nothing on it would (output: its level; pull-up /
pull-down: that level), and DMA1 channel 1 hands each frame over the moment
it is started (the bytes as SPI2 would shift them out, the SPI2 / DMA /
DMAMUX / PA10 settings at that moment), then reports it done. SPI2's timing
itself is not modelled (only its settings are read). The bit-bang sender's
edges on PA10 are logged with the cycle counter (which then steps by 8 a
read instead of 0x1000, so its high times can be measured) and PRIMASK.
The MadLions build's LED driver chip (AW20216S on SPI3, PC8..PC12): those
pins read back like PA10, each DMA frame notes SPI3's settings and the select
pin's level, and a read without DMA is answered from the registers written.
"""
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_PRIMASK, UC_ARM_REG_R0,
                                UC_ARM_REG_SP)

ELF = Path(sys.argv[1]).resolve()
RAW = ELF.with_name("firmware.bin")
FLASH, FLASH_SIZE = 0x08000000, 0x40000
RAM, RAM_SIZE = 0x20000000, 0x20000
ROM_ENTRY = 0x1FFFA500
CRM, CTRLSTS = 0x40023800, 0x40023874
FL_UNLOCK, FL_STS, FL_CTRL, FL_ADDR = 0x40023C04, 0x40023C0C, 0x40023C10, 0x40023C14
WDT_CMD = 0x40003000
BPR17 = 0x40002850 + 16 * 4
AIRCR = 0xE000ED0C
VTOR = 0xE000ED08
ML2_FLAG, ML2_MAGIC = 0x20017FFC, 0x96969696
RY_BOX, RY_MAGIC, RY_HDR = 0x08004800, 0x55AA55AA, 0x08005000
RESCUE_MAGIC = 0x52534355
REQ_ROM, REQ_UPDATER = 0x524F4D21, 0x55504454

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
APP = SYMS["g_pfnVectors"]
IMAGE = RAW.read_bytes()
ORIGIN = APP - (0x200 if APP == 0x08005200 else 0)
RY = APP == 0x08005200
SA_PAGE = SYMS["_sa_page"]
SW_PAGE = SYMS["_sw_page"]           # the universal finder's SOULWIRE page
SL_PAGE = SYMS.get("_sl_page", 0)    # the light page (0: none in this build)
GPIOA, SPI2, DMA1 = 0x40020000, 0x40003800, 0x40026000
GPIOC, SPI3 = 0x40020800, 0x40003C00
DMA1_CH1, DMAMUX_CH1, DMA1_MUXSEL = DMA1 + 8, DMA1 + 0x104, DMA1 + 0x100


class Chip:
    def __init__(self, image=IMAGE, regs=None, protect_box=False, pa10=False, flash_extra=None, hext_after=0):
        self.hext_after = hext_after  # the crystal is ready after this many looks at it
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.flash = bytearray(b"\xff" * FLASH_SIZE)
        self.flash[ORIGIN - FLASH:ORIGIN - FLASH + len(image)] = image
        for a, data in (flash_extra or {}).items():
            self.flash[a - FLASH:a - FLASH + len(data)] = data
        self.pa10 = pa10
        self.frames = []
        self.aw = {}                # the LED driver chip: (page, register) -> value
        self.aw_ask = []            # bytes sent to it without DMA since its select went low
        self.cyc_step = 0x1000      # DWT_CYCCNT advance per read
        self.edges = []             # PA10 set / clear: (cycle counter, level, PRIMASK, cfgr, mux)
        if RY:
            self.flash[RY_BOX - FLASH - 0x800:RY_BOX - FLASH] = b"\x00" * 0x800  # bootloader tail
        self.protect_box = protect_box
        # Flash below 0x08005000 is mmio (2 KB pages, a protected page possible);
        # the rest is plain memory, written by the CPU only through the model
        uc.mmio_map(FLASH, 0x5000, self._fl_rd, None, self._fl_wr, None)
        uc.mem_map(FLASH + 0x5000, FLASH_SIZE - 0x5000)
        uc.mem_write(FLASH + 0x5000, bytes(self.flash[0x5000:]))
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, bytes(range(256)) * (RAM_SIZE // 256))      # not zero
        uc.mem_map(0x1FFF0000, 0x10000)
        uc.mem_write(0x1FFFA400, struct.pack("<II", 0x20001000, ROM_ENTRY | 1))
        uc.mem_write(0x1FFFF7E0, struct.pack("<H", 256))
        self.shadow = {CTRLSTS: 1 << 27, FL_CTRL: 0x80, **(regs or {})}
        self.log = []
        self.reset = False
        self.stopped_at = None
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(o, s, b), None,
                        lambda u, o, s, v, d, b=b: self._wr(o, s, v, b), None)

    # flash below 0x08005000 (RongYuan's bootloader + mailbox page)
    def _fl_rd(self, u, off, sz, d):
        return int.from_bytes(self.flash[off:off + sz], "little")

    def _fl_wr(self, u, off, sz, v, d):
        a = FLASH + off
        if not self.shadow.get(FL_CTRL, 0) & 1:
            self.log.append(("bad-write", a))
            return
        if self.protect_box and RY_BOX <= a < RY_BOX + 0x800:
            self.shadow[FL_STS] = self.shadow.get(FL_STS, 0) | 0x10   # EPPERR
            return
        old = int.from_bytes(self.flash[off:off + sz], "little")
        self.flash[off:off + sz] = (old & v).to_bytes(sz, "little")
        self.log.append(("program", a))

    def _erase(self, a):
        page = a & ~0x7FF
        if self.protect_box and page == RY_BOX:
            self.shadow[FL_STS] = self.shadow.get(FL_STS, 0) | 0x10
            return
        self.log.append(("erase", page))
        off = page - FLASH
        self.flash[off:off + 0x800] = b"\xff" * 0x800
        if page >= FLASH + 0x5000:
            self.uc.mem_write(page, b"\xff" * 0x800)

    def _rd(self, off, sz, base):
        a = base + off
        v = self.shadow.get(a & ~3, 0)
        if a & ~3 == CRM:
            on = v & 0x01010001
            if on & 0x10000 and self.hext_after:
                self.hext_after -= 1
                on &= ~0x10000                              # still starting
            v |= (on << 1) | (1 << 26)                      # stable = enabled
        elif a & ~3 == CRM + 8:
            v = (v & ~0xC) | ((v & 3) << 2)                 # sclksts = sclksel
        elif a & ~3 in (0x40040010, 0x50000010):
            v = (v & ~0x31) | 0x80000000                    # OTG GRSTCTL idle
        elif a & ~3 == 0xE0001004:
            self.shadow[a & ~3] = (v + self.cyc_step) & 0xFFFFFFFF  # DWT_CYCCNT
        elif a & ~3 == FL_STS:
            v &= ~1                                          # never busy
        elif self.pa10 and a & ~3 == GPIOA + 0x10:
            # PA10 with nothing on it: an output reads its level, an input its
            # pull (floating reads 0), SPI2's line rests low
            mode = (self.shadow.get(GPIOA, 0) >> 20) & 3
            pull = (self.shadow.get(GPIOA + 0xC, 0) >> 20) & 3
            lv = (self.shadow.get(GPIOA + 0x14, 0) >> 10) & 1 if mode == 1 else int(mode == 0 and pull == 1)
            v = (v & ~(1 << 10)) | (lv << 10)
        elif self.pa10 and a & ~3 == GPIOC + 0x10:
            for p in range(8, 13):                           # the same for PC8..PC12
                mode = (self.shadow.get(GPIOC, 0) >> (2 * p)) & 3
                pull = (self.shadow.get(GPIOC + 0xC, 0) >> (2 * p)) & 3
                lv = (self.shadow.get(GPIOC + 0x14, 0) >> p) & 1 if mode == 1 else int(mode == 0 and pull == 1)
                v = (v & ~(1 << p)) | (lv << p)
        elif a & ~3 == SPI3 + 8:
            v = 3                                            # both buffers ready, not busy
        elif a & ~3 == SPI3 + 0xC:
            q = self.aw_ask
            v = self.aw.get((q[0] >> 1 & 7, q[1]), 0) if len(q) == 3 and q[0] & 0xF1 == 0xA1 else 0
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
        if self.pa10 and word in (GPIOA + 0x18, GPIOA + 0x28) and new & (1 << 10):
            self.edges.append((self.shadow.get(0xE0001004, 0), int(word == GPIOA + 0x18),
                               self.uc.reg_read(UC_ARM_REG_PRIMASK),
                               (self.shadow.get(GPIOA, 0) >> 20) & 3,
                               (self.shadow.get(GPIOA + 0x24, 0) >> 8) & 0xF))
        if self.pa10 and word in (GPIOA + 0x18, GPIOA + 0x28):
            odt = self.shadow.get(GPIOA + 0x14, 0)
            if word == GPIOA + 0x18:                         # scr: set low half, clear high half
                odt = (odt | (new & 0xFFFF)) & ~(new >> 16)
            else:                                            # clr
                odt &= ~(new & 0xFFFF)
            self.shadow[GPIOA + 0x14] = odt
            new = 0
        if self.pa10 and word in (GPIOC + 0x18, GPIOC + 0x28):
            odt = self.shadow.get(GPIOC + 0x14, 0)
            was = odt >> 8 & 1
            odt = (odt | (new & 0xFFFF)) & ~(new >> 16) if word == GPIOC + 0x18 else odt & ~(new & 0xFFFF)
            self.shadow[GPIOC + 0x14] = odt
            if was and not odt >> 8 & 1:
                self.aw_ask = []
            new = 0
        if word == SPI3 + 0xC:
            self.aw_ask.append(new & 0xFF)
        if word == DMA1 + 4:                                 # DMA1 clr: write 1 to clear sts
            self.shadow[DMA1] = self.shadow.get(DMA1, 0) & ~new
        if word == DMA1_CH1 and new & 1 and not self.shadow.get(word, 0) & 1:
            sh = self.shadow
            n = sh.get(DMA1_CH1 + 4, 0)
            self.frames.append({
                "bytes": bytes(self.uc.mem_read(sh.get(DMA1_CH1 + 0xC, 0), n)) if n else b"",
                "ctrl": new, "paddr": sh.get(DMA1_CH1 + 8, 0),
                "reqsel": sh.get(DMAMUX_CH1, 0) & 0x7F, "muxsel": sh.get(DMA1_MUXSEL, 0),
                "spi1": sh.get(SPI2, 0), "spi2": sh.get(SPI2 + 4, 0),
                "cfgr": (sh.get(GPIOA, 0) >> 20) & 3, "mux": (sh.get(GPIOA + 0x24, 0) >> 8) & 0xF,
                "spi3": (sh.get(SPI3, 0), sh.get(SPI3 + 4, 0)), "pc_cfgr": sh.get(GPIOC, 0),
                "pc_mux": sh.get(GPIOC + 0x24, 0), "cs": sh.get(GPIOC + 0x14, 0) >> 8 & 1,
                "en": sh.get(GPIOC + 0x14, 0) >> 9 & 1})
            m = self.frames[-1]["bytes"]
            if self.frames[-1]["reqsel"] == 0x0F and len(m) > 2 and m[0] & 0xF1 == 0xA0:
                if m[0] == 0xA0 and m[1] == 0x2F and m[2] == 0xAE:
                    self.aw = {}
                self.aw.update({(m[0] >> 1 & 7, m[1] + i): x for i, x in enumerate(m[2:])})
            sh[DMA1] = sh.get(DMA1, 0) | 3                   # done at once (gf1, fdtf1)
        if word == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        self.shadow[word] = new

    # plain flash writes from the CPU (programming above 0x08005000)
    def hook_flash(self):
        from unicorn import UC_HOOK_MEM_WRITE

        def wr(u, acc, a, sz, v, d):
            if not self.shadow.get(FL_CTRL, 0) & 1:
                self.log.append(("bad-write", a))
            else:
                self.log.append(("program", a))
        self.uc.hook_add(UC_HOOK_MEM_WRITE, wr, begin=FLASH + 0x5000, end=FLASH + FLASH_SIZE - 1)

    def stop_at(self, *names_or_addrs):
        for x in names_or_addrs:
            addr = SYMS[x] if isinstance(x, str) else x
            self.uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d, x=x: (setattr(self, "stopped_at", x), u.emu_stop()),
                             begin=addr & ~1, end=addr & ~1)

    def boot(self, count=60_000_000):
        sp, reset = struct.unpack_from("<II", IMAGE, APP - ORIGIN)
        self.uc.reg_write(UC_ARM_REG_SP, 0x20000400)        # the maker's stack, not ours
        self.hook_flash()
        try:
            self.uc.emu_start(reset | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            self.error = str(e)
            print("  stopped:", e, hex(self.uc.reg_read(UC_ARM_REG_PC)))

    def call(self, name, *args, count=30_000_000):
        uc = self.uc
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R0 + 1, UC_ARM_REG_R0 + 2, UC_ARM_REG_R0 + 3), args):
            uc.reg_write(r, v)
        ret = FLASH + FLASH_SIZE - 0x10                     # erased flash, never run
        uc.reg_write(UC_ARM_REG_LR, ret | 1)
        self.stop_at(ret)
        self.stopped_at = None
        try:
            uc.emu_start(SYMS[name] | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e, hex(uc.reg_read(UC_ARM_REG_PC)))
        return uc.reg_read(UC_ARM_REG_R0)

    def rd(self, a, n):
        return bytes(self.uc.mem_read(a, n))

    def r32(self, a):
        if a < FLASH + 0x5000 and a >= FLASH:
            return int.from_bytes(self.flash[a - FLASH:a - FLASH + 4], "little")
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    def rescue(self):
        return [self.shadow.get(BPR17 + 4 * i, 0) for i in range(4)]

    def wdt_on(self):
        return any(e[0] == "reg" and e[1] == WDT_CMD and e[2] & 0xFFFF == 0xCCCC for e in self.log)

    def updater_requested(self):
        if RY:
            return self.r32(RY_BOX) == RY_MAGIC or self.r32(RY_HDR) == 0xFFFFFFFF
        return self.r32(ML2_FLAG) == ML2_MAGIC


def bpr(failed=0, boots=5, request=0, magic=RESCUE_MAGIC):
    return {BPR17: magic, BPR17 + 4: failed, BPR17 + 8: boots, BPR17 + 12: request}


name = "RongYuan" if RY else "MadLions V2"
print(f"{name}: image {len(IMAGE)} B at {ORIGIN:#x}, vectors {APP:#x}")

RUNNING = "analog_init"

# 1. Power-on: runs with our vectors and stack, watchdog on
c = Chip()
c.stop_at(RUNNING, "soul_leave_now")
c.boot()
ok(c.stopped_at == RUNNING, f"power-on gets to reading keys (stopped at {c.stopped_at})")
ok(c.shadow.get(VTOR) == APP, f"VTOR {c.shadow.get(VTOR, 0):#x}")
ok(c.wdt_on(), "watchdog started")
r = c.rescue()
ok(r[0] == RESCUE_MAGIC and r[1] == 1 and r[2] == 1, f"counters after power-on {r}")
ok(not c.reset and not c.updater_requested(), "no updater request on a good start")
ok(not any(e[0] in ("erase", "program", "bad-write") and e[1] < SA_PAGE for e in c.log),
   "nothing below Soul's own pages written at start")
ok(not any(e[0] == "bad-write" for e in c.log), "no write to locked flash")
ok(c.shadow.get(CTRLSTS, 0) >> 24 == 0, "reset flags cleared")

# 1b. A slow crystal (MAD Light 60 HE): 50,000 looks is just past where the
# old limit (4 x 0x3000 looks, ~2 ms) gave up. The USB core's reset needs its
# 12 MHz, so on a board with only the high-speed port it must be waited for;
# if it never comes, back to the updater instead of hanging in TinyUSB.
c = Chip(hext_after=4_000 if RY else 50_000)   # (RongYuan can fall back to full speed: 100 ms)
c.stop_at(RUNNING, "soul_leave_now")
c.boot()
ok(c.stopped_at == RUNNING and c.shadow.get(CRM, 0) & 0x10000, "slow crystal: waited for, left running")
if not RY:
    ok(c.shadow.get(CRM + 0x30, 0) & (1 << 29), "slow crystal: the high-speed USB core is on")
    c = Chip(hext_after=1 << 40)
    c.stop_at(RUNNING)
    c.boot(count=200_000_000)
    ok(c.reset and c.updater_requested() and c.stopped_at is None and not c.shadow.get(CRM + 0x30, 0) & (1 << 29),
       "no crystal on a high-speed-only board -> updater, USB never started")

# 2. One bit wrong anywhere in the image: never runs, back to the updater
bad = bytearray(IMAGE)
bad[len(bad) // 2] ^= 0x01
c = Chip(bytes(bad))
c.stop_at("main", RUNNING)
c.boot()
ok(c.stopped_at is None and c.reset, "damaged image resets without running main")
ok(c.updater_requested(), "damaged image -> maker's updater")
ok(not c.wdt_on(), "no watchdog left running for the updater")

# 3. The third start in a row that never got set up over USB -> updater
c = Chip(regs={CTRLSTS: 0, **bpr(failed=3)})
c.stop_at(RUNNING)
c.boot()
ok(c.reset and c.updater_requested() and c.stopped_at is None, "3 failed starts -> updater")
ok(c.rescue()[1] == 0, "count starts again for what gets installed next")
ok(not c.wdt_on(), "decided before the watchdog")

# 4. A watchdog reset (our counters there) -> updater
c = Chip(regs={CTRLSTS: 1 << 29, **bpr(failed=0)})
c.stop_at(RUNNING)
c.boot()
ok(c.reset and c.updater_requested(), "watchdog reset -> updater")

# 5. Two failed starts still run (a slow PC is not a failure yet)
c = Chip(regs={CTRLSTS: 0, **bpr(failed=2)})
c.stop_at(RUNNING)
c.boot()
ok(c.stopped_at == RUNNING and c.rescue()[1] == 3, f"2 failed starts still run ({c.rescue()})")

# 6. The program asked for the chip's recovery mode
c = Chip(regs={CTRLSTS: 0, **bpr(request=REQ_ROM)})
c.stop_at(ROM_ENTRY, RUNNING)
c.boot()
ok(c.stopped_at == ROM_ENTRY, f"ROM request -> chip recovery mode ({c.stopped_at})")
ok(not c.wdt_on(), "no watchdog in recovery mode")
ok(c.rescue()[3] == 0, "request used once")

# 7. From a running keyboard: faults, error handler, update button, LEAVE
def again(protect_box=False):
    n = Chip(protect_box=protect_box)
    n.stop_at(RUNNING)
    n.boot()
    assert n.stopped_at == RUNNING
    n.log.clear()
    n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
    return n


c = again()


for fn, args in (("HardFault_Handler", ()), ("BusFault_Handler", ()), ("UsageFault_Handler", ()),
                 ("board_error_handler", ()), ("board_enter_bootloader", ()), ("sa_hw_leave", (0,))):
    n = again()
    n.call(fn, *args)
    ok(n.reset and n.updater_requested(), f"{fn}{args} -> updater")
    ok(n.r32(SA_PAGE) == c.r32(SA_PAGE) and not any(e[0] == "erase" for e in n.log),
       f"{fn} keeps the wiring and settings")

# The start-up test build (soul-at32-ml2-test): each exit Soul takes by itself
# first waits the time the PC app reads (casefree.mjs ML2_TEST_REASONS), at
# the 8 MHz crm_reset leaves, feeding the watchdog; asked-for exits do not
if "soul_diag_wait" in SYMS:
    def waited(n, since=0):
        feeds = sum(1 for e in n.log if e[0] == "reg" and e[1] == WDT_CMD and e[2] & 0xFFFF == 0xAAAA)
        return ((n.shadow.get(0xE0001004, 0) - since) & 0xFFFFFFFF) / 8e6, feeds

    for what, want, kw in (("damaged image", 4, dict(image=bytes(bad))),
                           ("3 failed starts", 16, dict(regs={CTRLSTS: 0, **bpr(failed=3)})),
                           ("watchdog reset", 20, dict(regs={CTRLSTS: 1 << 29, **bpr(failed=0)}))):
        n = Chip(**kw)
        n.stop_at(RUNNING)
        n.boot(count=200_000_000)
        secs, feeds = waited(n)
        ok(n.reset and n.updater_requested() and want <= secs < want * 1.05 and feeds > want * 10,
           f"test build: {what} waits {want} s first ({secs:.2f} s, watchdog fed {feeds} times)")
    # A hang: where the last start stopped, from the marker it left
    n = Chip()
    n.stop_at(RUNNING)
    n.boot()
    ok(n.shadow.get(BPR17 - 4) == 0x53544704, f"test build: marker says sensors at {RUNNING} ({n.shadow.get(BPR17 - 4, 0):#x})")
    for stage in range(7):
        n = Chip(regs={CTRLSTS: 1 << 29, **bpr(failed=0), BPR17 - 4: 0x53544700 | stage})
        n.stop_at(RUNNING)
        n.boot(count=400_000_000)
        secs, _ = waited(n)
        want = 20 + 5 * stage
        ok(n.reset and n.updater_requested() and want <= secs < want * 1.05, f"test build: hang at stage {stage} waits {want} s ({secs:.2f} s)")
    n = Chip(hext_after=1 << 40)
    n.boot(count=400_000_000)
    secs, _ = waited(n)
    secs -= 216e6 / 8e6                                 # the 1 s it looked for the crystal, at 216 MHz
    ok(n.reset and 22 <= secs < 23.2, f"test build: no crystal waits 22 s ({secs:.2f} s)")
    for fn, want in (("HardFault_Handler", 8), ("board_error_handler", 12), ("board_enter_bootloader", 0)):
        n = again()
        since = n.shadow.get(0xE0001004, 0)
        n.call(fn, count=200_000_000)
        secs, _ = waited(n, since)
        ok(n.reset and n.updater_requested() and want <= secs < want * 1.05 + 1,
           f"test build: {fn} waits {want} s first ({secs:.2f} s)")

# LEAVE 1: back to stock: Soul's own pages wiped, nothing else
n = again()
n.call("sa_hw_leave", 1)
erased = sorted({e[1] for e in n.log if e[0] == "erase"})
wl_end = SYMS.get("_soul_flash_end", 0)
ok(n.reset and n.updater_requested(), "LEAVE 1 -> updater")
ok(erased and erased[0] == SA_PAGE and all(p >= SA_PAGE for p in erased),
   f"LEAVE 1 erases only Soul's pages ({[hex(p) for p in erased[:2]]}..)")
ok(SW_PAGE in erased, f"LEAVE 1 erases the SOULWIRE page too ({SW_PAGE:#x})")
if SL_PAGE:
    ok(SL_PAGE in erased, f"LEAVE 1 erases the light page too ({SL_PAGE:#x})")
if RY:
    ok(all(p < 0x08032000 for p in erased), "RongYuan key calibration (0x08032000) untouched")
else:
    ok(all(p < 0x0803C000 for p in erased), "MadLions stock settings (0x0803C000) untouched")

# LEAVE 2: the chip's own recovery mode at the next start
n = again()
n.call("sa_hw_leave", 2)
ok(n.reset and n.rescue()[3] == REQ_ROM, "LEAVE 2 asks the next start for recovery mode")
ok(not n.updater_requested() or RY and n.r32(RY_BOX) != RY_MAGIC, "LEAVE 2 is not the updater")

# The flash guard: nothing below Soul's pages can be erased or written
n = again()
first_own = (SA_PAGE - FLASH) // 0x800
ok(n.call("flash_erase", 0) == 0, "sector 0 (bootloader) refused")
ok(n.call("flash_erase", first_own - 1) == 0, "the page below the wiring block refused")
ok(n.call("flash_write", 0x5000, SYMS["soul_image"], 1) == 0, "writing the program refused")
ok(not any(e[0] in ("erase", "program") for e in n.log), "nothing reached the flash")
ok(n.call("flash_erase", first_own) == 1, "the wiring block page can be erased")
ok(n.call("flash_erase", first_own + 1) == 1, "the SOULWIRE page can be erased")

# The SOULWIRE page: right after the wiring block, before the settings, clear
# of the stock firmware's own data and of the maker's updater
ok(SW_PAGE == SA_PAGE + 0x800 and ORIGIN + len(IMAGE) <= SA_PAGE, f"SOULWIRE page at {SW_PAGE:#x}, after the program and the wiring block")
if RY:
    ok(0x08028000 <= SW_PAGE and SW_PAGE + 0x800 <= 0x08032000,
       "RongYuan: SOULWIRE page past the updater's erase area, below the key calibration")
else:
    ok(SW_PAGE + 0x800 <= 0x0803C000, "MadLions: SOULWIRE page below the stock settings")

if RY:
    # The mailbox page will not take the word: the header page goes instead
    n = again(protect_box=True)
    n.call("sa_hw_leave", 0)
    ok(n.reset and n.r32(RY_HDR) == 0xFFFFFFFF and n.r32(RY_BOX) != RY_MAGIC,
       "protected mailbox -> header page erased, bootloader stays in updater")
    erased = {e[1] for e in n.log if e[0] == "erase"}
    ok(erased == {RY_HDR}, f"only the header page erased ({[hex(p) for p in erased]})")
    ok(IMAGE[:14] == b"AT32F405 8KMKB", "RongYuan header at the start of the file")
    ok(ORIGIN + len(IMAGE) <= 0x08028000, "fits the area RongYuan's updater erases")
else:
    ok(ORIGIN == 0x08010000 and ORIGIN + len(IMAGE) <= SA_PAGE, "MadLions V2 app slot")

# 7b. Lighting (src/soul_light.c): the light page, the SPI2 / DMA output on
# PA10, and the light block surviving a restart
if SL_PAGE:
    FLASH_END = FLASH + SYMS["FLASH_SIZE"]
    LIN, LOUT = 0x2001F000, 0x2001F100              # past the chip's 96 KB: free in the model
    ok(SL_PAGE == FLASH_END and SL_PAGE > SW_PAGE,
       f"light page {SL_PAGE:#x} right after the settings ({FLASH_END:#x})")
    if RY:
        ok(SL_PAGE >= 0x08028000 and SL_PAGE + 0x800 <= 0x08032000,
           "RongYuan: light page past the updater's erase area, below the key calibration")
    else:
        ok(SL_PAGE + 0x800 <= 0x0803C000, "MadLions: light page below the stock settings")

    def fnv(d):
        h = 2166136261
        for x in d:
            h = ((h ^ x) * 16777619) & 0xFFFFFFFF
        return h

    def lcmd(n, op, payload=b""):
        n.uc.mem_write(LIN, (bytes([0xDE, 13 + op]) + payload).ljust(64, b"\0"))
        n.uc.mem_write(LOUT, bytes(64))
        handled = n.call("sl_command", op, LIN, LOUT)
        return handled & 0xFF, n.rd(LOUT, 64)

    def leds(f):
        """A frame as a GRB chain shows it: [(r, g, b)], bad bytes, tail"""
        b, out, bad, i = f["bytes"], [], 0, 0
        while i + 24 <= len(b) and b[i] != 0:
            c = [0, 0, 0]
            for j in range(24):
                bad += b[i + j] not in (0xC0, 0xF0)
                c[j // 8] = c[j // 8] << 1 | (b[i + j] == 0xF0)
            out.append((c[1], c[0], c[2]))
            i += 24
        tail = b[i:]
        return out, bad + sum(x != 0 for x in tail), len(tail)

    def spi_ok(f):
        s1, s2 = f["spi1"], f["spi2"]
        return (s1 & (1 << 2) and (s1 >> 3) & 7 == 3 and s1 & (1 << 6) and s1 & (1 << 15) and s1 & (1 << 14)
                and not s1 & (1 << 11) and not s1 & (1 << 7) and s2 & 2 and not s2 & (3 << 8))

    def dma_ok(f):
        c = f["ctrl"]
        return (f["paddr"] == SPI2 + 0xC and f["reqsel"] == 0x0D and f["muxsel"] & 1 and c & (1 << 4)
                and c & (1 << 7) and not c & (1 << 6) and not c & (0xF << 8))

    def at_ms(n, ms):
        """the millisecond counter (timer.c, SysTick: no interrupts here)"""
        n.uc.mem_write(SYMS["counter"], struct.pack("<I", ms))

    def lit_chip(**kw):
        n = Chip(pa10=True, **kw)
        n.stop_at(RUNNING)
        n.boot()
        assert n.stopped_at == RUNNING
        n.log.clear()
        n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
        return n

    n = lit_chip()
    h, o = lcmd(n, 0)
    ok(h and o[1] == 1 and o[2] == 128 and o[3] == 0 and o[10] == 0 and o[12] | o[13] << 8 == (509 if RY else 909),
       f"light info: page, 128 LEDs, no block ({list(o[:14])})")
    ok(o[4:10] == bytes([255, 255, 0, 0, 0, 0]), f"light info, no block: data/power 255, the rest 0 ({list(o[4:10])})")
    # A test frame: 3 LEDs asked for 200, 0, 0 -> capped at 64
    h, o = lcmd(n, 1, bytes([10, 255, 0, 3, 0, 3, 200, 0, 0, 0]))
    ok(o[2] == 1 and o[3] == 1, f"test: PA10's pull-up read before and after (nothing on it: 1 1) ({o[3]} {o[2]})")
    f = n.frames[-1] if n.frames else None
    got = leds(f) if f else ([], 0, 0)
    ok(h and o[1] == 0 and len(n.frames) == 1 and got[0] == [(64, 0, 0)] * 3 and got[1] == 0 and got[2] == 256,
       f"test frame: 3 LEDs red 64 (the cap), 256-byte latch ({o[1]}, {got})")
    ok(f and spi_ok(f), f"SPI2: master, sending only, /16, 8 bits MSB first, DMA ({f and hex(f['spi1'])} {f and hex(f['spi2'])})")
    ok(f and dma_ok(f), f"DMA1 ch1: bytes memory -> SPI2 data, DMAMUX SPI2_TX ({f and hex(f['ctrl'])} {f and hex(f['paddr'])})")
    ok(f and f["cfgr"] == 2 and f["mux"] == 5, "PA10 on SPI2 (mux 5) while it sends")
    ok(not any(e[0] in ("erase", "program") for e in n.log), "a test frame writes no flash")
    h, o = lcmd(n, 2)
    got = leds(n.frames[-1])
    ok(h and o[1] == 0 and got[0] == [(0, 0, 0)] * 3, "off: the test LEDs go dark")
    ok((n.shadow.get(GPIOA, 0) >> 20) & 3 == 0 and (n.shadow.get(GPIOA + 0xC, 0) >> 20) & 3 == 2,
       "then PA10 rests as an input with the weak pull-down")
    # The bit-bang sender: PA10 a plain output, each bit's high time from the
    # cycle counter (216 MHz: 0 = 76 cycles, 1 = 173, 270 a bit), interrupts
    # off while the bits go; no DMA. LED 0 RGB (64, 1, 0), LED 1 (64, 1, 0).
    nf = len(n.frames)
    n.cyc_step = 8
    n.edges.clear()
    h, o = lcmd(n, 1, bytes([10, 255, 0, 2, 0, 2, 200, 1, 0, 0, 1, 1]))
    n.cyc_step = 0x1000
    e = n.edges
    # (the drive check's pulses before it are a microsecond, >= 216 cycles)
    rise = [i for i in range(len(e) - 1) if e[i][1] == 1 and e[i + 1][1] == 0 and e[i + 1][0] - e[i][0] < 200]
    pulses = [(e[i + 1][0] - e[i][0], e[i][0]) for i in rise]
    bits = [int(w > 125) for w, _ in pulses]
    want = [int(c) for c in "".join(f"{x:08b}" for x in (1, 64, 0) * 2)]
    gaps = [pulses[i + 1][1] - pulses[i][1] for i in range(len(pulses) - 1)]
    highs0 = {w for w, _ in pulses if w <= 125}
    highs1 = {w for w, _ in pulses if w > 125}
    ok(h and o[1] == 0 and len(n.frames) == nf, f"bit-bang test: ok, no DMA frame ({o[1]})")
    ok(bits == want, f"bit-bang: 48 bits, GRB (green 1, red 64) ({len(bits)} bits)")
    # (the model's counter steps by 8: each time within a step of the asked one)
    ok(highs0 and highs1 and all(68 <= w <= 84 for w in highs0) and all(165 <= w <= 181 for w in highs1)
       and gaps and all(262 <= g <= 278 for g in gaps) and abs(sum(gaps) / len(gaps) - 270) < 1,
       f"bit-bang times: 0 high {highs0}, 1 high {highs1}, bit {set(gaps)} cycles (76 / 173 / 270 asked)")
    ok(all(e[i][2] == 1 for i in rise) and all(e[i][3] == 1 and e[i][4] == 0 for i in rise),
       "bit-bang: interrupts off for the bits, PA10 a plain output (mux 0)")
    h, o = lcmd(n, 1, bytes([10, 255, 0, 3, 0, 3, 200, 0, 0, 0]))
    f = n.frames[-1] if len(n.frames) > nf else None
    ok(f and f["cfgr"] == 2 and f["mux"] == 5 and spi_ok(f) and dma_ok(f) and leds(f)[0] == [(64, 0, 0)] * 3,
       "back to SPI2: PA10 on mux 5 again, SPI2 and DMA set up again")
    h, o = lcmd(n, 2)
    # Commit a light block: 4 LEDs, keys 0..3, ceiling 100
    blk = b"SLIT" + bytes([1, 10, 255, 0, 0, 4, 100]) + bytes([0, 1, 2, 3] + [255] * 106)
    blk += b"".join(bytes([i * 60, 32]) for i in range(4)) + bytes(2 * 124) + bytes(128)
    blk += struct.pack("<I", fnv(blk))
    ok(len(blk) == 509, "light block 509 bytes")
    for off in range(0, len(blk), 56):
        part = blk[off:off + 56]
        h, o = lcmd(n, 3, struct.pack("<H", off) + bytes([len(part)]) + part)
        assert h, off
    n.log.clear()
    h, o = lcmd(n, 4)
    erased = {e[1] for e in n.log if e[0] == "erase"}
    progs = [e[1] for e in n.log if e[0] in ("program", "bad-write")]
    ok(h and o[1] == 0, f"light commit ({o[1]})")
    ok(erased == {SL_PAGE} and progs and all(SL_PAGE <= a < SL_PAGE + 0x800 for a in progs)
       and not any(e[0] == "bad-write" for e in n.log),
       f"commit erases and writes only the light page ({[hex(p) for p in erased]})")
    ok(n.rd(SL_PAGE, len(blk)) == blk, "the light page holds the block")
    h, o = lcmd(n, 0)
    ok(o[3] == 1 and o[4:10] == bytes([10, 255, 0, 4, 0, 100]) and o[10] == 1, f"info: lit from the block ({list(o[:12])})")
    # The first frame once the LED supply settled (50 ms, the main loop)
    nf = len(n.frames)
    n.call("rgb_driver_flush")
    t = n.r32(SYMS["counter"])
    at_ms(n, t + 49)
    n.call("rgb_driver_flush")
    ok(len(n.frames) == nf, "commit: no frame before the 50 ms settle")
    at_ms(n, t + 50)
    n.call("rgb_driver_flush")
    ok(len(n.frames) == nf + 1 and leds(n.frames[-1])[0] == [(0, 0, 0)] * 4, "then the dark frame")
    nf = len(n.frames)
    n.call("rgb_driver_set", 1, 255, 0, 0)
    n.call("rgb_driver_flush")
    got = leds(n.frames[-1]) if len(n.frames) > nf else ([], 1, 0)
    ok(len(n.frames) == nf + 1 and got[0] == [(0, 0, 0), (100, 0, 0), (0, 0, 0), (0, 0, 0)] and got[1] == 0,
       f"the effects' colour, capped at the block's 100, GRB on the wire ({got[0]})")
    wire = n.frames[-1]["bytes"][24:48]
    ok(wire[:8] == b"\xc0" * 8 and wire[8:10] == b"\xc0\xf0" and wire[16:] == b"\xc0" * 8,
       "LED 1 on the wire: green 0, red 100 (0b01100100), blue 0")
    n.call("rgb_driver_flush")
    ok(len(n.frames) == nf + 1, "nothing changed: no frame")
    # The block survives a restart (it sits past what the updater erases):
    # PA10 free -> lit at the first rgb_task, one dark frame of 4 LEDs
    n = lit_chip(flash_extra={SL_PAGE: blk})
    at_ms(n, 1000)
    n.call("rgb_driver_init")
    n.call("rgb_driver_flush")
    ok(not n.frames, "restart: nothing sent at once (the supply settles from the main loop)")
    at_ms(n, 1050)
    n.call("rgb_driver_flush")
    h, o = lcmd(n, 0)
    got = leds(n.frames[-1]) if n.frames else ([], 0, 0)
    ok(o[10] == 1 and len(n.frames) == 1 and got[0] == [(0, 0, 0)] * 4 and n.frames[0]["mux"] == 5,
       f"restart: lit from the saved block, one dark frame after 50 ms ({o[10]}, {len(n.frames)})")
    for ms in range(1051, 3100):
        at_ms(n, ms)
        n.call("rgb_driver_flush")
    ok(len(n.frames) in (100, 101, 102), f"restart: the frame again every 20 ms for 2 s ({len(n.frames)} frames)")
    # ... PA10 held low by something stronger: never used, never driven again
    n = Chip(flash_extra={SL_PAGE: blk})
    n.stop_at(RUNNING)
    n.boot()
    n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
    n.call("rgb_driver_init")
    h, o = lcmd(n, 0)
    ok(o[10] == 3 and o[11] == 9 and not n.frames and (n.shadow.get(GPIOA, 0) >> 20) & 3 == 0,
       f"restart, PA10 held: block not used, PA10 left an input ({o[10]} {o[11]})")
    # An LED driver chip (the MadLions build): AW20216S on SPI3
    chip = bytearray(b"SLIT" + bytes([1, 44, 41, 5, 4, 65, 255]) + bytes(range(65)) + bytes([255] * 45)
                     + b"".join(bytes([i % 15 * 16, i // 15 * 16 if i < 60 else 64]) for i in range(65)) + bytes(2 * 63) + bytes(128))
    chip += struct.pack("<I", fnv(chip))
    part = b"SLCH" + bytes([1, 40, 42, 43, 80, 200, 0, 0])
    part += b"".join(bytes([215 - 3 * i, 214 - 3 * i, 213 - 3 * i]) for i in range(65)) + bytes(3 * 63)
    part += struct.pack("<I", fnv(part))
    chip = bytes(chip + part)
    n = lit_chip()
    refused = False
    for off in range(0, len(chip), 56):
        p = chip[off:off + 56]
        h, o = lcmd(n, 3, struct.pack("<H", off) + bytes([len(p)]) + p)
        refused |= not h
    if RY:
        ok(refused, "RongYuan: no chip lights in this build, its part refused")
    else:
        ok(len(chip) == 909 and not refused, "chip block 909 bytes, staged")
        n.log.clear()
        h, o = lcmd(n, 4)
        ok(h and o[1] == 0 and n.rd(SL_PAGE, len(chip)) == chip and {e[1] for e in n.log if e[0] == "erase"} == {SL_PAGE},
           f"chip block commits, only the light page written ({o[1]})")
        n = lit_chip(flash_extra={SL_PAGE: chip})
        at_ms(n, 1000)
        n.call("rgb_driver_init")
        ok([f["bytes"] for f in n.frames] == [b"\xa0\x2f\xae"], f"restart: only the chip's reset ({[f['bytes'][:4].hex() for f in n.frames]})")
        at_ms(n, 1050)
        n.call("rgb_driver_flush")
        msgs = [f["bytes"] for f in n.frames[1:]]
        ok(msgs == [b"\xa0\x01\x50", b"\xa4\x00" + b"\xc8" * 216, b"\xa0\x00\xb1", b"\xa0\x46\x02", b"\xa2\x00" + bytes(216)],
           f"after 50 ms: current, scalings, on, low power, a dark frame ({[m[:3].hex() for m in msgs]})")
        def spi3_ok(f):
            s1, s2 = f["spi3"]
            return (s1 & (1 << 2) and (s1 >> 3) & 7 == 3 and s1 & (1 << 6) and s1 & (1 << 9)
                    and not s1 & (1 << 15) and not s1 & (1 << 11) and not s1 & (1 << 7) and not s1 & 3 and s2 & 2)
        ok(all(spi3_ok(f) for f in n.frames), f"SPI3: master, /16, 8 bits MSB first, mode 0, DMA ({[hex(x) for x in n.frames[-1]['spi3']]})")
        ok(all(f["paddr"] == SPI3 + 0xC and f["reqsel"] == 0x0F and f["cs"] == 0 and f["en"] == 1 for f in n.frames),
           "each message: DMAMUX SPI3_TX, the select low, the enable high")
        f = n.frames[-1]
        ok(all(f["pc_cfgr"] >> (2 * p) & 3 == 2 and f["pc_mux"] >> (4 * (p - 8)) & 0xF == 6 for p in (10, 11, 12))
           and all(f["pc_cfgr"] >> (2 * p) & 3 == 1 for p in (8, 9)), "PC10 PC11 PC12 on SPI3 (mux 6), PC8 PC9 outputs")
        h, o = lcmd(n, 0)
        ok(o[10] == 1 and o[14] == 1 and o[8] == 4, f"info: lit, the chip read back its current ({list(o[8:15])})")
        nf = len(n.frames)
        n.call("rgb_driver_set", 2, 255, 7, 9)
        n.call("rgb_driver_flush")
        want = bytearray(216)
        want[209], want[208], want[207] = 255, 7, 9
        ok(len(n.frames) == nf + 1 and n.frames[-1]["bytes"] == b"\xa2\x00" + bytes(want), "LED 2 on its own three registers")
        n.call("rgb_driver_flush")
        ok(n.shadow.get(GPIOC + 0x14, 0) >> 8 & 1 == 1, "the select goes high once the frame is out")
        n.log.clear()
        h, o = lcmd(n, 6)
        ok(o[1] == 0 and n.frames[-1]["bytes"] == b"\xa2\x00" + bytes(216) and all(n.shadow.get(GPIOC, 0) >> (2 * p) & 3 == 0 for p in (8, 9, 10, 12)),
           "forget: a dark frame, then the pins let go")
    # Forget: the page erased, dark
    n = lit_chip(flash_extra={SL_PAGE: blk})
    n.call("rgb_driver_init")
    n.log.clear()
    h, o = lcmd(n, 6)
    erased = {e[1] for e in n.log if e[0] == "erase"}
    ok(h and o[1] == 0 and erased == {SL_PAGE} and leds(n.frames[-1])[0] == [(0, 0, 0)] * 4,
       f"forget: dark, only the light page erased ({o[1]})")
    h, o = lcmd(n, 0)
    ok(o[3] == 0 and o[10] == 0, "forget: no block")
    # The flash guard lets the light page through, not the page above it
    n = again()
    sl_index = (SL_PAGE - FLASH) // 0x800
    ok(n.call("flash_erase", sl_index) == 1, "the light page can be erased")
    ok(n.call("flash_erase", sl_index + 1) == 0,
       f"the page above it ({SL_PAGE + 0x800:#x}: {'key calibration' if RY else 'stock settings'}) refused")
    ok({e[1] for e in n.log if e[0] == "erase"} == {SL_PAGE}, "only the light page erased")
    h, o = lcmd(n, 7)
    ok(not h, "op 20 refused")
else:
    ok(True, "no light page in this build")

# 8. The USB port (board.c board_pick_usb / board_usb_watch)
GPIOA_IDT, GPIOB_IDT = 0x40020010, 0x40020410
CRM_AHBEN1, CRM_AHBEN2 = CRM + 0x30, CRM + 0x34
OTGHS_EN, OTGFS_EN = 1 << 29, 1 << 7
SA_USB_FS, SA_USB_HS = 1, 2
REQ_USB, USB_FREE = 0x55534200, 0x08
WAIT_MS = 2000
WDT_LIMIT_MS = 4096 * 64 * 1000 // 40000          # ~6.5 s at the typical 40 kHz
# Pins as the start-up probe reads them with its weak pull-ups: a PC's
# 15 kOhm pull-downs hold the wired pair low, an open pair reads high
PC_ON_FS = {GPIOA_IDT: 0x0000, GPIOB_IDT: 0xC000}
PC_ON_HS = {GPIOA_IDT: 0x1800, GPIOB_IDT: 0x0000}
BOTH_LOW = {GPIOA_IDT: 0x0000, GPIOB_IDT: 0x0000}   # no hint (e.g. PB14/15 held low by the board)
NO_PC = {GPIOA_IDT: 0x1800, GPIOB_IDT: 0xC000}      # a charger, a PC that is off


def wiring_block(usb_port, num_keys=4):
    """A committed wiring block (sa_block_t, include/soul_at32.h) for a board
    the key finder set up on usb_port (SA_USB_*): SOULWIRE scan, keys 0..n"""
    MAX_KEYS, LAYERS = 110, 2
    b = bytearray()
    b += b"SOULAT32"
    b += struct.pack("<HBBB", 880, 1, num_keys, usb_port)   # size, version, keys, port
    b += bytes([0xFF] * 6) + b"\x00"                        # special keys, reserved0
    b += struct.pack("<HHH", 300, 0x3151, 0x502A)            # travel, stock VID/PID
    scan = bytearray(b"\xff" * 48)
    scan[4] = 0x80                                           # SA_FLAG_WIRE
    b += scan
    b += b"".join(struct.pack("<H", k if k < num_keys else 0xFFFF) for k in range(MAX_KEYS))
    b += bytes(LAYERS * MAX_KEYS) + bytes(3 * MAX_KEYS)
    b += b"X68 test".ljust(32, b"\x00")
    h = 2166136261
    for x in b:
        h = ((h ^ x) * 16777619) & 0xFFFFFFFF
    b += struct.pack("<I", h)
    assert len(b) == 880, len(b)
    return bytes(b)


def start(pins, rescue=None, guard=True, block=None):
    """One start up to the main loop. rescue: the four failed-start registers
    the last start left (None: a power-on). guard: stop where it would leave
    for the updater instead of letting it go there. block: a wiring block in
    the wiring page (a board the key finder set up)."""
    regs = dict(pins)
    if rescue is not None:
        regs[CTRLSTS] = 0
        regs.update({BPR17 + 4 * i: v for i, v in enumerate(rescue)})
    n = Chip(regs=regs, flash_extra={SA_PAGE: block} if block else None)
    n.stop_at(RUNNING, *(["soul_leave_now"] if guard else []))
    n.boot()
    return n


def poke_usb(n, connected, mounted):
    a = SYMS["_usbd_dev"]
    n.uc.mem_write(a, bytes([1 if connected else 0, 1 if mounted else 0]))


def loop_at(n, ms):
    """board_task with the millisecond counter at ms (the main loop's first
    call starts the 2 s wait at whatever the counter holds)"""
    n.uc.mem_write(SYMS["counter"], struct.pack("<I", ms))
    n.log.clear()
    n.call("board_task")
    return n.reset


def fed(n):
    return any(e[0] == "reg" and e[1] == WDT_CMD and e[2] & 0xFFFF == 0xAAAA for e in n.log)


def port(n):
    return n.call("sa_hw_usb_port")


def otg(n):
    """The core USB runs on: the FS core's clock is only on when it is used
    (the HS core's is also on, briefly, to power its PHY down)"""
    if n.shadow.get(CRM_AHBEN2, 0) & OTGFS_EN:
        return "FS"
    return "HS" if n.shadow.get(CRM_AHBEN1, 0) & OTGHS_EN else ""


def run_silent(n):
    """Main loop with no bus activity: returns the ms of the swap (or None)"""
    loop_at(n, 0)
    for ms in (500, 1000, 1500, WAIT_MS):
        if loop_at(n, ms):
            return ms
    for ms in (WAIT_MS + 1, WAIT_MS + 100):
        if loop_at(n, ms):
            return ms
    return None


if RY:
    # FS-wired board: the PC's pull-downs on PA11/PA12 -> port 0, mounts, stays
    n = start(PC_ON_FS)
    ok(n.stopped_at == RUNNING, f"FS board starts ({n.stopped_at})")
    ok(port(n) == SA_USB_FS and otg(n) == "FS", f"FS board on the full-speed core ({otg(n)})")
    loop_at(n, 0)
    loop_at(n, 300)
    poke_usb(n, True, True)
    ok(not loop_at(n, 400) and n.rescue()[1] == 0, f"FS board mounted on port 0: strikes cleared {n.rescue()}")
    ok(not loop_at(n, 60_000) and fed(n), "FS board: no swap once the PC talked, watchdog fed")

    # HS-wired board, the pins give it away: straight onto port 1
    n = start(PC_ON_HS)
    ok(port(n) == SA_USB_HS and otg(n) == "HS", f"HS hint -> high-speed core first ({otg(n)})")

    # HS-wired board, no hint: port 0 is silent for 2 s, swap, port 1 mounts
    for failed_before in (None, 2):
        tag = "power-on" if failed_before is None else f"{failed_before} strikes already"
        n = start(BOTH_LOW, None if failed_before is None else [RESCUE_MAGIC, failed_before, 5, 0])
        ok(n.stopped_at == RUNNING and port(n) == SA_USB_FS, f"HS board ({tag}): port 0 first")
        f0 = n.rescue()[1]
        swap_ms = run_silent(n)
        ok(swap_ms is not None and WAIT_MS < swap_ms <= WAIT_MS + 1, f"HS board ({tag}): swap just after 2 s ({swap_ms})")
        ok(swap_ms is not None and swap_ms < WDT_LIMIT_MS // 2, "swap well inside the watchdog")
        r = n.rescue()
        ok(r[3] & 0xFFFFFF00 == REQ_USB and r[3] & 1 == 1 and r[3] & USB_FREE, f"swap asks for port 1, free ({r[3]:#x})")
        ok(not n.updater_requested() and not any(e[0] in ("erase", "program") for e in n.log),
           "swap writes no flash and no updater request")
        n2 = start(BOTH_LOW, r)
        ok(n2.stopped_at == RUNNING, f"HS board ({tag}): the swap start runs ({n2.stopped_at})")
        ok(port(n2) == SA_USB_HS and otg(n2) == "HS", f"HS board ({tag}): second start on the high-speed core ({otg(n2)})")
        ok(n2.rescue()[1] == f0 and n2.rescue()[3] == 0, f"swap start burns no strike ({f0} -> {n2.rescue()})")
        loop_at(n2, 0)
        loop_at(n2, 800)
        poke_usb(n2, True, True)
        ok(not loop_at(n2, 900) and n2.rescue()[1] == 0, f"HS board ({tag}) mounted on port 1: strikes cleared {n2.rescue()}")
        ok(not loop_at(n2, 60_000), "no swap after the PC talked")

    # Neither port ever talks, a PC there: rounds go on, every 16th counts,
    # then the maker's updater as for any failed start
    def play(pins, max_starts):
        r, starts, ms, swaps, strikes = None, 0, 0, 0, []
        while starts < max_starts:
            n = start(pins, r, guard=False)
            starts += 1
            if n.reset:
                return n, starts, ms, strikes
            assert n.stopped_at == RUNNING, n.stopped_at
            strikes.append(n.rescue()[1])
            ms += run_silent(n) or 0
            assert n.reset
            r = n.rescue()
        return None, starts, ms, strikes

    n, starts, ms, strikes = play(BOTH_LOW, 120)
    ok(n is not None and n.updater_requested(), f"dead USB, PC there: maker's updater after {starts} starts")
    ok(starts == 2 * 3 * 16 + 1, f"... after 3 x 16 silent rounds ({starts} starts)")
    ok(strikes[:2] == [1, 1] and max(strikes) == 3 and strikes == sorted(strikes),
       f"strikes only climb, one per 16 rounds ({strikes[0]}..{strikes[-1]})")
    ok(n is not None and n.rescue()[1] == 0, "count starts again for what gets installed next")
    ok(ms / 1000 < 6 * 60, f"about {ms / 1000:.0f} s of 2 s waits (plus start-ups)")
    print(f"  dead USB with a PC there: updater after {starts} starts, {ms / 1000:.0f} s of waits")

    n, starts, ms, strikes = play(NO_PC, 60)
    ok(n is None and set(strikes) == {1}, f"no PC there: keeps trying, no strike ({starts} starts, strikes {set(strikes)})")

    # A set-up board: the wiring block names the port it answered on. That
    # port is wired to the socket: taken whatever the pins say, and kept for
    # as long as the PC stays silent (a PC can take far longer than 2 s to
    # talk at power-on; a swap then was a reset right when the BIOS and its
    # boot menu looked for a keyboard)
    ok(start(BOTH_LOW).call("sa_block_written") == 0, "the plain starts above had no wiring block")
    for blk_port, want, core in ((SA_USB_HS, SA_USB_HS, "HS"), (SA_USB_FS, SA_USB_FS, "FS")):
        for pins, pins_tag in ((BOTH_LOW, "no hint"), (NO_PC, "no PC yet"),
                               (PC_ON_FS if blk_port == SA_USB_HS else PC_ON_HS, "pins say the other port")):
            tag = f"set-up {core} board, {pins_tag}"
            n = start(pins, block=wiring_block(blk_port))
            ok(n.stopped_at == RUNNING and n.call("sa_block_written") == SA_PAGE,
               f"{tag}: runs with its wiring block ({n.stopped_at})")
            ok(port(n) == want and otg(n) == core, f"{tag}: the block's port ({otg(n)})")
            f0 = n.rescue()[1]
            loop_at(n, 0)
            silent = [ms for ms in (1000, WAIT_MS, WAIT_MS + 1, 10_000, 45_000, 120_000, 600_000)
                      if loop_at(n, ms)]
            ok(not silent and fed(n), f"{tag}: no swap through 10 min of silence, watchdog fed ({silent})")
            ok(n.rescue()[1] == f0 and n.rescue()[3] == 0 and not n.updater_requested(),
               f"{tag}: no strike, no request ({n.rescue()})")
            poke_usb(n, True, True)
            ok(not loop_at(n, 600_100) and n.rescue()[1] == 0, f"{tag}: the PC talks at last, mounted {n.rescue()}")

    # A set-up board still running a swap request an older Soul left: the
    # block's port wins (a request is used once, free)
    n = start(BOTH_LOW, [RESCUE_MAGIC, 1, 5, REQ_USB | 0 | 2 | USB_FREE], block=wiring_block(SA_USB_HS))
    ok(n.stopped_at == RUNNING and port(n) == SA_USB_HS and n.rescue()[3] == 0,
       f"old swap request to port 0, set-up HS board: stays on HS ({n.rescue()})")

    # The program's update button from the swapped start still works
    n = start(BOTH_LOW, [RESCUE_MAGIC, 1, 5, REQ_USB | 1 | 2 | USB_FREE], guard=False)
    ok(n.stopped_at == RUNNING and port(n) == SA_USB_HS, "a swapped start runs on port 1")
    n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
    n.call("board_enter_bootloader")
    ok(n.reset and n.updater_requested(), "update button from the high-speed start -> updater")
else:
    # MadLions V2: fixed high-speed port whatever the pins say, never swaps
    n = start(PC_ON_FS)
    ok(port(n) == SA_USB_HS and otg(n) == "HS", f"MadLions V2 stays on the high-speed core ({otg(n)})")
    loop_at(n, 0)
    ok(not loop_at(n, 3000) and not loop_at(n, 19_900), "MadLions V2 never swaps ports")
    ok(n.rescue()[1] == 1, "MadLions V2: strike counting as before")
    # Not set up yet and no PC for 20 s: back to the updater (a running Soul
    # with a dead USB port can't be reached any other way)
    for connected, secs_diag in ((False, 45), (True, 53)):
        n = start(PC_ON_FS, guard=False)
        poke_usb(n, connected, False)
        loop_at(n, 0)
        c0 = n.shadow.get(0xE0001004, 0)
        ok(loop_at(n, 20_000) and n.updater_requested(), f"not set up, USB silent 20 s (bus {connected}) -> updater")
        if "soul_diag_wait" in SYMS:
            secs, _ = waited(n, c0)
            ok(secs_diag <= secs < secs_diag * 1.05, f"test build: bus {connected} waits {secs_diag} s ({secs:.2f} s)")
    n = start(PC_ON_FS)
    poke_usb(n, True, True)
    ok(not loop_at(n, 400), "MadLions V2 mounts")
    poke_usb(n, False, False)
    ok(not loop_at(n, 60_000) and fed(n), "mounted once: no limit after that")
    n = start(PC_ON_FS, block=wiring_block(SA_USB_HS))
    ok(not loop_at(n, 60_000) and fed(n), "set-up board: no limit, however long the PC takes")

# 9. The polling rate (include/usb_poll.h, usb_descriptors.c, commands.c):
# the HID endpoints' bInterval from the saved options and the link speed, the
# INFO bytes [40..43], and a new rate going out through a USB reconnect with
# no reset
NUM_KEYS = 110
OTG2_DCTL, SDIS = 0x40040000 + 0x804, 1 << 1
SPEED_FULL, SPEED_HIGH = 0, 2
n = start(PC_ON_HS)
ok(n.stopped_at == RUNNING and port(n) == SA_USB_HS and otg(n) == "HS", f"polling: on the high-speed core ({otg(n)})")
ee = n.r32(SYMS["eeconfig"])
ok(struct.unpack("<H", n.rd(ee + 4, 2))[0] == 0x010D, "polling: settings found in RAM")
OPT = ee + 4 + 2 + 4 + 2 * NUM_KEYS                     # eeconfig_t.options


def opts(n):
    return struct.unpack("<H", n.rd(OPT, 2))[0]


ok(opts(n) & 0x3004 == 0x0004, f"polling: default 8000 Hz (fast on, none slower: {opts(n):#06x})")


def intervals(n, cb):
    a = n.call(cb, 0)
    d = n.rd(a, 9)
    total = d[2] | d[3] << 8
    d = n.rd(a, total)
    out, i = [], 0
    while i < total and d[i]:
        if d[i + 1] == 5:                               # endpoint descriptor
            out.append(d[i + 6])
        i += d[i]
    return out


def set_speed(n, speed):
    n.uc.mem_write(SYMS["_usbd_dev"] + 2, bytes([speed]))


SCRATCH = SYMS["in_buf"] + 32                           # 4 bytes nobody uses here
base = opts(n) & ~0x3004
for fast, slower, hs_iv, khz in ((1, 0, 1, 8), (1, 1, 2, 4), (1, 2, 3, 2), (1, 3, 4, 1), (0, 0, 4, 1), (0, 3, 4, 1)):
    n.uc.mem_write(OPT, struct.pack("<H", base | fast << 2 | slower << 12))
    set_speed(n, SPEED_HIGH)
    iv = intervals(n, "tud_descriptor_configuration_cb")
    ok(len(iv) >= 4 and set(iv) == {hs_iv}, f"polling: high speed, fast={fast} slower={slower}: bInterval {iv} (want {hs_iv}, {khz * 1000} Hz)")
    ok(set(intervals(n, "tud_descriptor_other_speed_configuration_cb")) == {1}, "polling: its full-speed twin stays at 1 (1000 Hz)")
    n.call("sa_hw_usb_rate", SCRATCH)
    r = n.rd(SCRATCH, 2)
    ok(r[0] == 2 and r[1] == khz, f"polling: INFO says high speed, {khz} kHz ({list(r)})")
    set_speed(n, SPEED_FULL)
    iv = intervals(n, "tud_descriptor_configuration_cb")
    ok(set(iv) == {1}, f"polling: full speed, fast={fast} slower={slower}: bInterval {iv} (1 ms frames: 1000 Hz)")
    n.call("sa_hw_usb_rate", SCRATCH)
    r = n.rd(SCRATCH, 2)
    ok(r[0] == 1 and r[1] == 1, f"polling: INFO says full speed, 1 kHz ({list(r)})")
set_speed(n, SPEED_HIGH)


def set_options(n, raw):
    """COMMAND_SET_OPTIONS (10) through the command handler"""
    n.uc.mem_write(SYMS["in_buf"], bytes([10, raw & 255, raw >> 8]) + bytes(61))
    n.call("command_process")
    return n.rd(SYMS["out_buf"], 1)[0] == 10


def reconnect_at(n, ms):
    n.uc.mem_write(SYMS["command_response_pending"], b"\x00")   # the reply went out
    n.uc.mem_write(SYMS["counter"], struct.pack("<I", ms))
    n.log.clear()
    n.call("command_task")
    return bool(n.shadow.get(OTG2_DCTL, 0) & SDIS)


n.uc.mem_write(OPT, struct.pack("<H", base | 1 << 2))
n.uc.mem_write(SYMS["_usbd_rhport"], b"\x01")             # as tud_init(1) leaves it
n.shadow[OTG2_DCTL] = 0
before = opts(n)
ok(set_options(n, before | 2 << 12) and opts(n) == before | 2 << 12, f"polling: 2000 Hz saved through the command ({opts(n):#06x})")
ok(n.rd(SYMS["command_reconnect"], 1)[0] == 1, "polling: a reconnect is due once the reply is out")
ok(not reconnect_at(n, 5000), "polling: still on the bus as the reply goes out")
ok(not reconnect_at(n, 5010), "polling: ... and 10 ms later (the PC takes the reply)")
ok(reconnect_at(n, 5035), "polling: off the bus 30 ms after the reply")
ok(reconnect_at(n, 5100), "polling: ... still off at 100 ms")
ok(not reconnect_at(n, 5130) and n.rd(SYMS["command_reconnect"], 1)[0] == 0, "polling: back on the bus at 130 ms, done")
ok(not n.reset and not n.updater_requested(), "polling: no reset and no updater request for the reconnect")
ok(not reconnect_at(n, 9000), "polling: stays on the bus after that")
ok(set_options(n, opts(n) | 1 << 3) and n.rd(SYMS["command_reconnect"], 1)[0] == 0, "polling: another option (WASD swap) changes no rate: no reconnect")
ok(set_options(n, opts(n)) and n.rd(SYMS["command_reconnect"], 1)[0] == 0, "polling: the same rate again: no reconnect")
ok(set_options(n, opts(n) & ~0x3004) and n.rd(SYMS["command_reconnect"], 1)[0] == 1, "polling: 1000 Hz (fast off): reconnect")
set_speed(n, SPEED_HIGH)
ok(set(intervals(n, "tud_descriptor_configuration_cb")) == {4}, "polling: ... and the descriptors ask for 1 ms")

# Two files (SOUL_NO_FINDER): the everyday one says that it has no key finder and
# refuses to start it, the setup one starts it, and so does a build with both
n = start(PC_ON_FS)


def soul(*data):
    n.uc.mem_write(SYMS["in_buf"], bytes(data).ljust(64, b"\0"))
    n.call("command_process")
    return n.rd(SYMS["out_buf"], 64)


info = soul(0xC0)
ok(info[58:60] == b"SL", "two files: INFO says what is left out")
began = soul(0xDE, 5)
if "sw_find" in SYMS:
    ok(not info[60] & 0x40 and began[0] == 0xDE and began[1] == 0, f"two files: the key finder is in, and starts ({list(began[:2])})")
    ok(soul(0xDE, 6)[1] == 1, "two files: ... waiting for the main loop")
else:
    ok(info[60] & 0x47 == 0x40, f"two files: no key finder, and all else is in ({info[60]:#04x})")
    ok(began[0] == 0xFF and soul(0xDE, 6)[1] == 0, "two files: the key finder is refused, nothing waits")
if ELF.parent.name.endswith("-setup"):
    ok(info[60] & 0x47 == 0x07, f"two files: the setup file, by what it leaves out ({info[60]:#04x})")

print(f"{name}: {checks} checks, {fails} failed")
sys.exit(1 if fails else 0)
