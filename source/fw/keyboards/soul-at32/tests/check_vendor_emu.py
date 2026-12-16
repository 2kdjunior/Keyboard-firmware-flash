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
set and TinyUSB's "connected" / "mounted" bytes poked. MadLions V2 keeps its
fixed high-speed port.

The chip is modelled only as far as start-up polls it (AT32F405 CRM ready
bits, flash erase/program, WDT, battery-domain registers, OTG reset, DWT).
No interrupts run, so a run stops where the firmware starts reading keys
(analog_init): clocks, USB, the watchdog and the settings are set up by then.
"""
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_SP)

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


class Chip:
    def __init__(self, image=IMAGE, regs=None, protect_box=False):
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.flash = bytearray(b"\xff" * FLASH_SIZE)
        self.flash[ORIGIN - FLASH:ORIGIN - FLASH + len(image)] = image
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
            v |= ((v & 0x01010001) << 1) | (1 << 26)       # stable = enabled
        elif a & ~3 == CRM + 8:
            v = (v & ~0xC) | ((v & 3) << 2)                 # sclksts = sclksel
        elif a & ~3 in (0x40040010, 0x50000010):
            v = (v & ~0x31) | 0x80000000                    # OTG GRSTCTL idle
        elif a & ~3 == 0xE0001004:
            self.shadow[a & ~3] = (v + 0x1000) & 0xFFFFFFFF  # DWT_CYCCNT
        elif a & ~3 == FL_STS:
            v &= ~1                                          # never busy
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
        for r, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R0 + 1, UC_ARM_REG_R0 + 2), args):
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

# LEAVE 1: back to stock: Soul's own pages wiped, nothing else
n = again()
n.call("sa_hw_leave", 1)
erased = sorted({e[1] for e in n.log if e[0] == "erase"})
wl_end = SYMS.get("_soul_flash_end", 0)
ok(n.reset and n.updater_requested(), "LEAVE 1 -> updater")
ok(erased and erased[0] == SA_PAGE and all(p >= SA_PAGE for p in erased),
   f"LEAVE 1 erases only Soul's pages ({[hex(p) for p in erased[:2]]}..)")
ok(SW_PAGE in erased, f"LEAVE 1 erases the SOULWIRE page too ({SW_PAGE:#x})")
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


def start(pins, rescue=None, guard=True):
    """One start up to the main loop. rescue: the four failed-start registers
    the last start left (None: a power-on). guard: stop where it would leave
    for the updater instead of letting it go there."""
    regs = dict(pins)
    if rescue is not None:
        regs[CTRLSTS] = 0
        regs.update({BPR17 + 4 * i: v for i, v in enumerate(rescue)})
    n = Chip(regs=regs)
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
    ok(not loop_at(n, 3000) and not loop_at(n, 60_000), "MadLions V2 never swaps ports")
    ok(n.rescue()[1] == 1, "MadLions V2: strike counting as before")

print(f"{name}: {checks} checks, {fails} failed")
sys.exit(1 if fails else 0)
