"""Run Soul AT32 behind Witmod's W669 bootloader (build/w669-at32) in Unicorn.

usage: python3 fw/keyboards/w669-at32/tests/check_w669_emu.py build/w669-at32/firmware.elf
(reads w669-at32.bin from the same folder; needs `pip install unicorn`)

No Witmod bootloader runs here (there is none to run): the pretend chip holds
random bytes where it sits (0x08000000-0x08003FFF) and a pretend identity
record in 0x08021800-0x08021FFF, and two small models stand in for it, both
written from levifrsn63/win68he-re docs/NOTES.md (its disassembly of the
bootloader):
  - the writer: packets `01 0C 00 SH SL LL data` (seq, data XOR 0xFF), seq 0
    erases 0x08004000 up except 0x08021800-0x08021FFF and restarts the
    address at 0x08000000; words go only to 0x08004000.. minus that sector;
  - the start decision: the app runs if 0x08010000 holds 0x5AA57733 and the
    info block it points to has 0x5AA5FFFF at +0x50, and the boot keys are
    not held; else the board stays in update mode (2E3C:2F00).
The Soul image is first given a pretend stock file's info block (as the Soul
HE program does, tools/w669_extract.py personalize), then written through the
writer model, then started at its reset vector with a stack that is not ours.

Checks the start-up, the safety net (bad image, interrupted update, failed
starts, watchdog, faults) and every way back to Witmod's update mode: each
must erase the header sector at 0x08010000 and nothing else of the program,
never the bootloader, never Witmod's identity record.

The chip is modelled only as far as start-up polls it (as
fw/keyboards/soul-at32/tests/check_vendor_emu.py, which this follows). No
interrupts run, so a run stops where the firmware starts reading keys.
"""
import importlib.util
import random
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_SP

ELF = Path(sys.argv[1]).resolve()
RAW = ELF.with_name(ELF.parent.name + ".bin")
ROOT = Path(__file__).resolve().parents[4]
spec = importlib.util.spec_from_file_location("w669_extract", ROOT / "tools" / "w669_extract.py")
wx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wx)

FLASH, FLASH_SIZE = 0x08000000, 0x40000
RAM, RAM_SIZE = 0x20000000, 0x20000
APP = 0x08004000
HDR = 0x08010000
KEEP0, KEEP1 = 0x08021800, 0x08022000
ROM_ENTRY = 0x1FFFA500
CRM, CTRLSTS = 0x40023800, 0x40023874
FL_UNLOCK, FL_STS, FL_CTRL, FL_ADDR = 0x40023C04, 0x40023C0C, 0x40023C10, 0x40023C14
WDT_CMD = 0x40003000
BPR17 = 0x40002850 + 16 * 4
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08
RESCUE_MAGIC = 0x52534355
REQ_ROM, REQ_UPDATER = 0x524F4D21, 0x55504454
RUNNING = "analog_init"

fails = checks = 0


def ok(cond, msg):
    global fails, checks
    checks += 1
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        fails += 1


def symbols(elf):
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    return {p[2]: int(p[0], 16) for p in (l.split() for l in out.splitlines()) if len(p) == 3}


SYMS = symbols(ELF)
SOUL = RAW.read_bytes()
SA_PAGE, SW_PAGE, SL_PAGE = SYMS["_sa_page"], SYMS["_sw_page"], SYMS.get("_sl_page", 0)


# --- a pretend stock program (WIN 60 HE KZ-like id, its own boot keys) ------
def make_stock(model=b"SI2825KZHEARGB", boot=bytes([0, 0x04, 0, 0x20] + [0] * 12)):
    rnd = random.Random(7)
    b = bytearray(rnd.randbytes(0x22ED4))
    struct.pack_into("<II", b, 0, 0x20018000, 0x08004201)
    info = 0x0801FE00
    struct.pack_into("<II", b, wx.HEADER_OFF, wx.HEADER_MAGIC, info)
    io = info - APP
    sid = b"W669,01,KB,SI," + model + b",V3.17.07"
    b[io:io + 0x50] = sid + bytes(0x50 - len(sid))
    struct.pack_into("<IIII", b, io + 0x50, wx.INFO_MAGIC, 0x4A080006, 230, 0)
    b[io + 0x60:io + 0x70] = bytes([0xC1] * 16)
    b[io + 0x70:io + 0x80] = boot
    return bytes(b)


STOCK = make_stock()
IMAGE = wx.personalize(SOUL, STOCK)


# --- Witmod's bootloader, as levifrsn63/win68he-re describes it ------------
def iap_packets(image, cut=None):
    stream = b"\xff" * (APP - FLASH) + image
    stream += b"\xff" * (-len(stream) % 4)
    pk = []
    for seq in range((len(stream) + 55) // 56):
        d = stream[seq * 56:(seq + 1) * 56]
        pk.append(bytes([1, 0x0C, 0, seq >> 8, seq & 255, len(d) + 2]) + bytes(x ^ 0xFF for x in d))
    pk = pk[:cut] if cut is not None else pk + [bytes([1, 0x0C, 0, 0xFF, 0xFF, 2])]
    return [p + bytes(64 - len(p)) for p in pk]


def iap_write(flash, packets):
    addr, last = None, None
    for p in packets:
        seq, n = p[3] << 8 | p[4], p[5] - 2
        if seq == 0xFFFF:
            return
        if seq == 0:
            for a in range(APP, FLASH + FLASH_SIZE):
                if not KEEP0 <= a < KEEP1:
                    flash[a - FLASH] = 0xFF
            addr = FLASH
        else:
            assert seq == last + 1
        data = bytes(x ^ 0xFF for x in p[6:6 + n])
        for i in range(0, n, 4):
            if APP <= addr < FLASH + FLASH_SIZE and not KEEP0 <= addr < KEEP1:
                flash[addr - FLASH:addr - FLASH + 4] = data[i:i + 4]
            addr += 4
        last = seq


def boot_decision(flash, keys_held=False):
    u = lambda a: struct.unpack_from("<I", flash, a - FLASH)[0]  # noqa: E731
    if u(HDR) != 0x5AA57733:
        return "update"
    info = u(HDR + 4)
    if not APP <= info < FLASH + FLASH_SIZE - 0x80 or u(info + 0x50) != 0x5AA5FFFF:
        return "update"
    return "update" if keys_held else "app"


def blank_chip():
    rnd = random.Random(669)
    f = bytearray(b"\xff" * FLASH_SIZE)
    f[0:0x4000] = rnd.randbytes(0x4000)                         # Witmod's bootloader
    f[KEEP0 - FLASH:KEEP1 - FLASH] = b"WIT-INF\0" * 0x100        # Witmod's identity record
    return f


def installed(image=IMAGE, cut=None):
    f = blank_chip()
    iap_write(f, iap_packets(image, cut))
    return f


class Chip:
    def __init__(self, flash=None, regs=None):
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        self.flash0 = bytes(flash if flash is not None else installed())
        uc.mem_map(FLASH, FLASH_SIZE)
        uc.mem_write(FLASH, self.flash0)
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, bytes(range(256)) * (RAM_SIZE // 256))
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

        def wr(u, acc, a, sz, v, d):
            self.log.append(("program" if self.shadow.get(FL_CTRL, 0) & 1 else "bad-write", a))
        uc.hook_add(UC_HOOK_MEM_WRITE, wr, begin=FLASH, end=FLASH + FLASH_SIZE - 1)

    def flash(self):
        return bytes(self.uc.mem_read(FLASH, FLASH_SIZE))

    def _rd(self, off, sz, base):
        a = base + off
        v = self.shadow.get(a & ~3, 0)
        if a & ~3 == CRM:
            v |= ((v & 0x01010001) << 1) | (1 << 26)
        elif a & ~3 == CRM + 8:
            v = (v & ~0xC) | ((v & 3) << 2)
        elif a & ~3 in (0x40040010, 0x50000010):
            v = (v & ~0x31) | 0x80000000
        elif a & ~3 == 0xE0001004:
            self.shadow[a & ~3] = (v + 0x1000) & 0xFFFFFFFF
        elif a & ~3 == FL_STS:
            v &= ~1
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, off, sz, v, base):
        a = base + off
        sh, mask = 8 * (a & 3), ((1 << (8 * sz)) - 1) << (8 * (a & 3))
        word = a & ~3
        new = (self.shadow.get(word, 0) & ~mask) | ((v << sh) & mask)
        if word == CTRLSTS and new & (1 << 24):
            new &= 0x00FFFFFF
        if word == FL_UNLOCK:
            self.unlock = getattr(self, "unlock", []) + [new]
            if self.unlock[-2:] == [0x45670123, 0xCDEF89AB]:
                self.shadow[FL_CTRL] = self.shadow.get(FL_CTRL, 0) & ~0x80
        if word == FL_CTRL and new & 0x40 and new & 2:
            page = self.shadow.get(FL_ADDR, 0) & ~0x7FF
            if self.shadow.get(FL_CTRL, 0) & 0x80:
                self.log.append(("bad-erase", page))
            else:
                self.log.append(("erase", page))
                self.uc.mem_write(page, b"\xff" * 0x800)
            new &= ~0x40
        if word == FL_STS:
            new = self.shadow.get(word, 0) & ~new
        if word == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        self.log.append(("reg", word, new))
        self.shadow[word] = new

    def stop_at(self, *xs):
        for x in xs:
            addr = SYMS[x] if isinstance(x, str) else x
            self.uc.hook_add(UC_HOOK_CODE, lambda u, a, s, d, x=x: (setattr(self, "stopped_at", x), u.emu_stop()),
                             begin=addr & ~1, end=addr & ~1)

    def boot(self, count=60_000_000):
        _sp, reset = struct.unpack_from("<II", self.flash0, APP - FLASH)
        self.uc.reg_write(UC_ARM_REG_SP, 0x20000400)            # the bootloader's stack, not ours
        try:
            self.uc.emu_start(reset | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e, hex(self.uc.reg_read(UC_ARM_REG_PC)))

    def call(self, name, *args, count=30_000_000):
        uc = self.uc
        for i, v in enumerate(args):
            uc.reg_write(UC_ARM_REG_R0 + i, v)
        ret = FLASH + FLASH_SIZE - 0x10
        uc.reg_write(UC_ARM_REG_LR, ret | 1)
        self.stop_at(ret)
        self.stopped_at = None
        try:
            uc.emu_start(SYMS[name] | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e, hex(uc.reg_read(UC_ARM_REG_PC)))
        return uc.reg_read(UC_ARM_REG_R0)

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    def rescue(self):
        return [self.shadow.get(BPR17 + 4 * i, 0) for i in range(4)]

    def wdt_on(self):
        return any(e[0] == "reg" and e[1] == WDT_CMD and e[2] & 0xFFFF == 0xCCCC for e in self.log)

    def erased(self):
        return sorted({e[1] for e in self.log if e[0] == "erase"})

    def to_update_mode(self):
        """The bootloader's decision at the next start, and only the header sector erased"""
        f = self.flash()
        return boot_decision(f) == "update" and self.reset

    def untouched(self):
        f = self.flash()
        return f[0:0x4000] == self.flash0[0:0x4000] and f[KEEP0 - FLASH:KEEP1 - FLASH] == self.flash0[KEEP0 - FLASH:KEEP1 - FLASH]


def bpr(failed=0, boots=5, request=0):
    return {BPR17: RESCUE_MAGIC, BPR17 + 4: failed, BPR17 + 8: boots, BPR17 + 12: request}


print(f"W669: Soul image {len(SOUL)} B at {APP:#x}, ends {APP + len(SOUL):#x}")

# 0. Layout and the info block from the stock file
u = lambda b, o: struct.unpack_from("<I", b, o)[0]  # noqa: E731
ok(u(SOUL, 0xC000) == 0x5AA57733 and u(SOUL, 0xC004) == 0x08010040, "header at 0x08010000 points to the info block at 0x08010040")
ok(all(x == 0 for x in SOUL[0xC0C0:0xC800]), "nothing else in the header sector")
ok(APP + len(SOUL) <= KEEP0 and SA_PAGE >= KEEP1, f"program ends {APP + len(SOUL):#x} < 0x08021800; Soul's pages from {SA_PAGE:#x}")
ok(all(SYMS[n] < HDR for n in ("Reset_Handler", "soul_reset_c", "soul_image_crc_sw", "HardFault_Handler", "flash_sector_erase")),
   "start-up, image check and safety net come before the header sector (whole before the header is written)")
ok(SW_PAGE == SA_PAGE + 0x800 and (not SL_PAGE or SL_PAGE + 0x800 <= FLASH + FLASH_SIZE), "SOULWIRE and light pages inside the chip")
io = 0xC040
ok(IMAGE[io:io + 0x50].startswith(b"SOUL,W669,01,KB,SI,SI2825KZHEARGB,V3.17.07\0"), f"info id from the stock file ({IMAGE[io:io + 40].split(b'\\0')[0]})")
sio = 0x0801FE00 - APP
ok(IMAGE[io + 0x50:io + 0x80] == STOCK[sio + 0x50:sio + 0x80], "magic, flags, threshold, sensor mask and boot keys copied from the stock file")
ok(SOUL[io + 0x70:io + 0x80] == wx.WIN68_BOOT_KEYS, "the build's own info block: the WIN 68 HE's S + G + C")
crc_at = SYMS["soul_image"] - APP + 8
diff = [i for i in range(len(SOUL)) if SOUL[i] != IMAGE[i]]
ok(len(IMAGE) == len(SOUL) and all(io <= i < io + 0x80 or crc_at <= i < crc_at + 4 for i in diff),
   "nothing else changed but the image CRC")

# 1. Witmod's writer: what it leaves on the chip
f = installed()
ok(f[APP - FLASH:APP - FLASH + len(IMAGE)] == IMAGE, "the writer model puts the image at 0x08004000 exactly")
b0 = blank_chip()
ok(f[:0x4000] == b0[:0x4000] and f[KEEP0 - FLASH:KEEP1 - FLASH] == b0[KEEP0 - FLASH:KEEP1 - FLASH], "bootloader and identity record untouched by the write")
ok(boot_decision(f) == "app" and boot_decision(f, keys_held=True) == "update", "the bootloader would start it (and stay in update mode with the boot keys held)")
ok(boot_decision(installed(SOUL)) == "app", "the build without the stock info block is startable too")

# 2. Power-on: runs with our vectors and stack, watchdog on
c = Chip()
c.stop_at(RUNNING)
c.boot()
ok(c.stopped_at == RUNNING, f"power-on gets to reading keys (stopped at {c.stopped_at})")
ok(c.shadow.get(VTOR) == APP, f"VTOR {c.shadow.get(VTOR, 0):#x}")
ok(c.wdt_on(), "watchdog started")
r = c.rescue()
ok(r[0] == RESCUE_MAGIC and r[1] == 1 and r[2] == 1, f"counters after power-on {r}")
ok(not c.reset and boot_decision(c.flash()) == "app", "a good start leaves the header alone")
ok(not any(e[0] in ("erase", "program", "bad-write", "bad-erase") and e[1] < SA_PAGE for e in c.log), "nothing below Soul's own pages written at start")

# 3. One bit wrong in the program (after the header sector): never runs, update mode
bad = bytearray(IMAGE)
bad[0x10000] ^= 1
c = Chip(installed(bytes(bad)))
c.stop_at("main", RUNNING)
c.boot()
ok(c.stopped_at is None and c.to_update_mode(), "damaged image -> header erased -> Witmod's update mode")
ok(c.erased() == [HDR] and c.untouched(), f"only the header sector erased ({[hex(p) for p in c.erased()]})")
ok(not c.wdt_on(), "no watchdog left running for the updater")

# 4. An update cut off after the header sector went in (the bootloader would start it)
cut = (HDR + 0x800 - FLASH) // 56 + 1   # the header sector, then nothing
fc = installed(IMAGE, cut=cut)
ok(boot_decision(fc) == "app", "half-written image with its header: Witmod's bootloader would start it")
c = Chip(fc)
c.stop_at("main", RUNNING)
c.boot()
ok(c.stopped_at is None and c.to_update_mode() and c.erased() == [HDR], "Soul's image check catches it -> update mode")
# ... and cut off before the header: the bootloader stays in update mode by itself
ok(boot_decision(installed(IMAGE, cut=(HDR - FLASH) // 56 - 1)) == "update", "cut off before the header: stays in update mode")

# 5. Failed starts and the watchdog
c = Chip(regs={CTRLSTS: 0, **bpr(failed=3)})
c.stop_at(RUNNING)
c.boot()
ok(c.to_update_mode() and c.stopped_at is None and c.rescue()[1] == 0, "3 failed starts -> update mode, count starts again")
c = Chip(regs={CTRLSTS: 1 << 29, **bpr(failed=0)})
c.stop_at(RUNNING)
c.boot()
ok(c.to_update_mode(), "watchdog reset -> update mode")
c = Chip(regs={CTRLSTS: 0, **bpr(failed=2)})
c.stop_at(RUNNING)
c.boot()
ok(c.stopped_at == RUNNING and c.rescue()[1] == 3, "2 failed starts still run")

# 6. A ROM request: not wired on the W669 (USB-C on PB14/PB15): update mode instead
c = Chip(regs={CTRLSTS: 0, **bpr(request=REQ_ROM)})
c.stop_at(ROM_ENTRY, RUNNING)
c.boot()
ok(c.stopped_at != ROM_ENTRY and c.to_update_mode(), f"ROM request -> Witmod's update mode, not the chip's ROM ({c.stopped_at})")


# 7. From a running keyboard: faults, error handler, update button, LEAVE
def running():
    n = Chip()
    n.stop_at(RUNNING)
    n.boot()
    assert n.stopped_at == RUNNING
    n.log.clear()
    n.uc.reg_write(UC_ARM_REG_SP, n.uc.reg_read(UC_ARM_REG_SP) - 64)
    return n


for fn, args in (("HardFault_Handler", ()), ("BusFault_Handler", ()), ("UsageFault_Handler", ()),
                 ("board_error_handler", ()), ("board_enter_bootloader", ()), ("sa_hw_leave", (0,)), ("sa_hw_leave", (2,))):
    n = running()
    n.call(fn, *args)
    ok(n.to_update_mode() and n.erased() == [HDR] and n.untouched(),
       f"{fn}{args} -> only the header sector erased -> update mode")

n = running()
n.call("sa_hw_leave", 1)
er = n.erased()
ok(n.to_update_mode() and HDR in er and n.untouched(), "LEAVE 1 (back to stock) -> update mode")
ok(all(p == HDR or p >= SA_PAGE for p in er) and SA_PAGE in er and SW_PAGE in er and (not SL_PAGE or SL_PAGE in er),
   f"LEAVE 1 erases Soul's own pages and the header sector only ({len(er)} sectors)")
fl = n.flash()
ok(fl[APP - FLASH:HDR - FLASH] == IMAGE[:HDR - APP], "the program below the header is still there (a power cut now: the boot keys still work)")

# 8. The flash guard
n = running()
ok(n.call("flash_erase", (HDR - FLASH) // 0x800) == 0, "the header sector refused to the settings code")
ok(n.call("flash_erase", (KEEP0 - FLASH) // 0x800) == 0, "Witmod's identity sector refused")
ok(n.call("flash_erase", 0) == 0 and n.call("flash_erase", 8) == 0, "bootloader and program sectors refused")
ok(not n.erased(), "nothing reached the flash")
ok(n.call("flash_erase", (SA_PAGE - FLASH) // 0x800) == 1, "the wiring block page can be erased")

# 9. Back to stock through the same writer: the stock program, settings sector kept
f = installed()
iap_write(f, iap_packets(STOCK))
skip = lambda b: b[:KEEP0 - APP] + b[KEEP1 - APP:]  # noqa: E731  (the bootloader never writes that sector)
ok(skip(f[APP - FLASH:APP - FLASH + len(STOCK)]) == skip(STOCK) and boot_decision(f) == "app", "the stock program goes back the same way")
ok(f[KEEP0 - FLASH:KEEP1 - FLASH] == blank_chip()[KEEP0 - FLASH:KEEP1 - FLASH], "Witmod's identity record kept through both writes")

print(f"{checks - fails}/{checks} ok" if not fails else f"{fails} of {checks} FAILED")
sys.exit(1 if fails else 0)
