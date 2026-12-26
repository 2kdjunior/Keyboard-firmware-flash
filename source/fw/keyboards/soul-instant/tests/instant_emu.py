"""The real Soul Instant 68 talker image, from reset to key reports on USB.

    python3 instant_emu.py build/soul-instant/firmware.elf [cpi=1.25] [--quick]
                          [--timing [n=150]]     only part 3

Runs the .bin that goes on the chip in Unicorn, starting at 0x08000000 like
the chip does. Around it:
  - three readers: the readers' own C code (instant/reader/reader_pick.h) turns
    pretend sensor levels (with noise) into frames, each on its own clock a
    little fast or slow; their bits go into the SPI models, which count bits
    and never look at the select line, and from there by the DMA models into
    the firmware's rings. They stream only with S_EN high and RRST let up;
  - interrupts taken in the middle of the code, at their own moment;
  - the USB core's registers and a PC that sets the keyboard up and polls it
    every 125 us.
Time runs with the instructions, cpi= cycles each (1.25 is this repository's
figure for these chips; the talker has never been timed on a real one).
The loader (instant/loader) is not run here, only what it is asked for: its
own tests run it against a model of the readers' chip.
(instant/tests/whole_board.py runs all of it together, and takes this file's
model of the talker's chip: everything above "1. Power-up".)
GPL-3.0-or-later.
"""
import binascii
import ctypes
import heapq
import random
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_PRIMASK, UC_ARM_REG_R0, UC_ARM_REG_SP

ELF = Path(sys.argv[1]).resolve()
OPT = dict(a.split("=", 1) for a in sys.argv[2:] if "=" in a)
CRC_UNIT = "--no-crc-unit" not in sys.argv    # the unit's CRC-16 is not what the driver expects
QUICK = "--quick" in sys.argv
TIMING = "--timing" in sys.argv
CPI = float(OPT.get("cpi", 1.25))
IMAGE = ELF.with_name("soul-instant.bin").read_bytes()
SRC = Path(__file__).resolve().parents[4]
MHZ = 216
FLASH, RAM = 0x08000000, 0x20000000
CRM, CTRLSTS = 0x40023800, 0x40023874
FL_UNLOCK, FL_STS, FL_CTRL, FL_ADDR = 0x40023C04, 0x40023C0C, 0x40023C10, 0x40023C14
CRC, EXINT = 0x40023000, 0x40013C00
GPIOA, GPIOB, GPIOC = 0x40020000, 0x40020400, 0x40020800
SPI = [0x40013000, 0x40003800, 0x40003C00]
RST = [(CRM + 0x24, 12), (CRM + 0x20, 14), (CRM + 0x20, 15)]
CS = [(GPIOA, 4), (GPIOB, 12), (GPIOA, 15)]
DMA = [0x40026008 + 0x14 * i for i in range(3)]
DMAMUX = [0x40026104 + 4 * i for i in range(3)]
VTOR, AIRCR, CYCCNT = 0xE000ED08, 0xE000ED0C, 0xE0001004
ROM_ENTRY = 0x1FFFA500
FLAG = 0x20017FFC
USB = 0x40040000
GINTSTS, DAINT, DIEPEMPMSK, DCTL = USB + 0x14, USB + 0x818, USB + 0x834, USB + 0x804
PCGCCTL, RWUSIG = USB + 0xE00, 1
SOF, USBSUSP, USBRST, ENUMDNE, IEPINT, WKUINT = 1 << 3, 1 << 11, 1 << 12, 1 << 13, 1 << 18, 1 << 31
XFRC, TXFE = 1, 1 << 7
RING = 32 * 16
RETURN = 0x1FFFB000
LAP = 1200 / 170 * MHZ

fails = checks = 0


def ok(c, m):
    global fails, checks
    checks += 1
    fails += not c
    print(("ok   " if c else "FAIL ") + m, flush=True)


SYMS = {}
for line in subprocess.run(["arm-none-eabi-nm", str(ELF)], capture_output=True, text=True, check=True).stdout.splitlines():
    p = line.split()
    if len(p) == 3:
        SYMS[p[2]] = int(p[0], 16)

# --- the readers' own code ---------------------------------------------------
_t = tempfile.mkdtemp()
Path(_t, "r.c").write_text('''#include "%s/instant/reader/reader_pick.h"
static reader_state_t s[3];
void init(int r) { reader_state_init(&s[r]); }
void lap(int r, const uint16_t *in, uint8_t *b) {
  uint32_t l[READER_STEPS], w[4];
#define PUT(n, c1, i1, c2, i2) l[n] = in[i1] | (uint32_t)((i2) == NO_INPUT ? 77 : in[(i2) %% 23]) << 16;
  READER_SCAN(PUT)
  reader_lap(&s[r], r + 1, l);
  reader_fill(&s[r], r + 1, w);
  for (int i = 0; i < 14; i++) b[i] = (uint8_t)(w[i / 4] >> (24 - 8 * (i %% 4)));
  uint16_t c = instant_crc16(b, 14);
  b[14] = (uint8_t)(c >> 8); b[15] = (uint8_t)c;
}
int build(void) { return INSTANT_READER_BUILD; }
''' % SRC)
subprocess.run(["gcc", "-O2", "-w", "-shared", "-fPIC", str(Path(_t, "r.c")), "-o", str(Path(_t, "r.so"))], check=True)
LIB = ctypes.CDLL(str(Path(_t, "r.so")))
BUILD = LIB.build()

# (reader, input) -> key, from the board drawing itself
LEGS = [5, 6, 8, 9, 10, 11, 12, 13, 14, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 33, 34, 36, 37]
import csv  # noqa: E402

KEYS = list(csv.DictReader((Path(__file__).parent.parent / "keys.csv").read_text().splitlines()))
WHERE = [(int(r["reader"]) - 1, LEGS.index(int(r["chip leg"]))) for r in KEYS]
NAME = {r["legend"] + r["reader"]: i for i, r in enumerate(KEYS)}
AT = {(r, i): k for k, (r, i) in enumerate(WHERE)}
HID_OF = {"A": 4, "D": 7, "S": 22, "W": 26, "P": 19, "5": 34, "Esc": 41, "Space": 44}


def key(legend):
    return next(i for i, r in enumerate(KEYS) if r["legend"] == legend)


CRC_T = []
for _b in range(256):
    _c = _b << 24
    for _ in range(8):
        _c = (_c << 1 ^ 0x04C11DB7) & 0xFFFFFFFF if _c & 0x80000000 else _c << 1
    CRC_T.append(_c)


class Reset(Exception):
    pass


class Board:
    def __init__(self, image=IMAGE, falls=(), seed=1, missing=(), wrong_build=(), flash=None, role_b=False):
        self.rnd = random.Random(seed)
        self.falls = set(range(68)) if falls == "all" else set(falls)
        self.rest = [2048 + self.rnd.randint(-120, 120) for _ in range(68)]
        self.level = [0.0] * 68          # counts of travel
        self.moves = []                  # (cycle, key, cycles it takes, from, to)
        self.missing, self.wrong_build = set(missing), set(wrong_build)
        self.role_b = role_b
        self.cyc, self.ev, self.seq = 0.0, [], 0
        self.irqs, self.in_irq = [], False
        self.spi_bits = [[], [], []]
        self.spi_on = [None] * 3
        self.dma_pos = [0] * 3
        self.cs_low = [None] * 3
        self.lands = [[], [], []]        # (cycle a frame was in the ring, sensor time)
        self.loads = []
        self.stream = [False] * 3
        self.epoch = [0] * 3
        self.lap_len = [LAP * f for f in (1.0, 1.004, 0.995)]
        self.shadow = {CTRLSTS: 1 << 27, FL_CTRL: 0x80}
        self.log = []
        self.crc = 0xFFFFFFFF
        self.ms, self.ms_len = 0, MHZ * 1000
        self.bus, self.intr, self.fifo = 0, {}, {}
        self.got, self.armed_at = [], {}
        self.polling = False
        self.isr_worst = {}
        self.phy_stopped, self.wakes = False, []
        self.pulses, self.dead_after = [], set()
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(FLASH, 0x40000)
        f = bytearray(b"\xff" * 0x40000) if flash is None else bytearray(flash)
        if flash is None:
            f[:len(image)] = image
        uc.mem_write(FLASH, bytes(f))
        uc.mem_map(RAM, 0x20000)
        uc.mem_write(RAM, bytes(range(256)) * 0x200)
        uc.mem_map(0x1FFF0000, 0x10000)
        uc.mem_write(0x1FFFA400, struct.pack("<II", 0x20001000, ROM_ENTRY | 1))
        uc.mem_write(0x1FFFF7E0, struct.pack("<H", 256))
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(b + o, s), None,
                        lambda u, o, s, v, d, b=b: self._wr(b + o, s, v), None)
        self.hook = uc.hook_add(UC_HOOK_CODE, self._code)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._flash_wr, begin=FLASH, end=FLASH + 0x3FFFF)
        self.stops, self.skips, self.stopped, self.marks = {}, {}, None, {}
        self.skips[SYMS["instant_loader_run"] & ~1] = self._loader
        self.pc_next = None
        self.at(self.ms_len, self._tick)

    # time --------------------------------------------------------------------
    def at(self, t, f):
        self.seq += 1
        heapq.heappush(self.ev, (t, self.seq, f))

    def us(self, x):
        return self.cyc + x * MHZ

    def _tick(self):
        self.ms += 1
        self.uc.mem_write(SYMS["counter"], struct.pack("<I", self.ms))
        self.at(self.cyc + self.ms_len, self._tick)

    def _code(self, uc, a, s, d):
        self.cyc += CPI
        while self.ev and self.ev[0][0] <= self.cyc:
            heapq.heappop(self.ev)[2]()
        if a in self.marks:
            self.marks[a](self.cyc)
        if a in self.stops:
            self.stopped = self.stops[a]
            uc.emu_stop()
        elif a in self.skips:
            r = self.skips[a]()
            uc.reg_write(UC_ARM_REG_R0, r or 0)
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))
        elif self.irqs and not self.in_irq and not uc.reg_read(UC_ARM_REG_PRIMASK):
            uc.emu_stop()

    def run(self, until, ms=400):
        """until: symbol(s) to stop at, or None = for `ms`"""
        uc = self.uc
        stops = {} if until is None else {(SYMS.get(u, u) if isinstance(u, str) else u) & ~1: u
                                          for u in (until if isinstance(until, tuple) else (until,))}
        if self.pc_next is None:
            sp, pc = struct.unpack("<II", bytes(uc.mem_read(FLASH, 8)))
            uc.reg_write(UC_ARM_REG_SP, sp)
            self.pc_next = pc
        end = self.cyc + ms * MHZ * 1000
        self.stopped, first = None, True
        while self.stopped is None and self.cyc < end:
            self.stops = {} if first else stops
            uc.emu_start(self.pc_next | 1, 0xFFFFFFFF, count=2 if first else 20000)
            first = False
            self.pc_next = uc.reg_read(UC_ARM_REG_PC)
            if self.reset:
                raise Reset
            if self.stopped is None:
                self._take_irqs()
        return self.stopped

    reset = False

    def _take_irqs(self):
        while self.irqs and not self.in_irq and not self.uc.reg_read(UC_ARM_REG_PRIMASK):
            name, before, after = self.irqs.pop(0)
            if before:
                before()
            self.cyc += 12
            t = self.cyc
            self.call(name)
            self.cyc += 10
            self.isr_worst[name] = max(self.isr_worst.get(name, 0), self.cyc - t + 12)
            if after:
                after()

    def call(self, name, *args):
        uc = self.uc
        keep, stops, skips = uc.context_save(), self.stops, self.stopped
        self.in_irq, was = True, self.in_irq
        uc.reg_write(UC_ARM_REG_SP, (uc.reg_read(UC_ARM_REG_SP) - 128) & ~7)
        for i, v in enumerate(args):
            uc.reg_write(UC_ARM_REG_R0 + i, v)
        uc.reg_write(UC_ARM_REG_LR, RETURN | 1)
        self.stops = {RETURN: "return"}
        self.stopped = None
        pc = SYMS[name] | 1
        while self.stopped is None:
            uc.emu_start(pc, 0xFFFFFFFF, count=200000)
            pc = uc.reg_read(UC_ARM_REG_PC) | 1
            if self.reset:
                raise Reset
        r = uc.reg_read(UC_ARM_REG_R0)
        uc.context_restore(keep)
        self.stops, self.stopped, self.in_irq = stops, skips, was
        return r

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    # registers ---------------------------------------------------------------
    def _flash_wr(self, u, acc, a, sz, v, d):
        self.log.append(("program" if self.shadow.get(FL_CTRL, 0) & 1 else "bad-write", a))

    def pin(self, port, n):
        s = self.shadow
        mode = s.get(port, 0) >> 2 * n & 3
        pull = s.get(port + 0xC, 0) >> 2 * n & 3
        if mode == 1:
            return s.get(port + 0x14, 0) >> n & 1
        for r in range(3):
            if (port, n) == CS[r] and self.stream[r]:
                return int(self.cs_low[r] is None)
        if (port, n) == (GPIOC, 0):
            return int(self.role_b)
        if (port, n) == (GPIOB, 10):
            return 1                          # this socket's 5 V
        return int(pull == 1)                 # nothing there: its own pull

    def _rd(self, a, sz):
        w = a & ~3
        v = self.shadow.get(w, 0)
        if w == CYCCNT:
            v = int(self.cyc) & 0xFFFFFFFF
        elif w in (GPIOA + 0x10, GPIOB + 0x10, GPIOC + 0x10):
            v = sum(self.pin(w - 0x10, n) << n for n in range(16))
        elif w in [d + 4 for d in DMA]:
            v = RING - self.dma_pos[[d + 4 for d in DMA].index(w)]
        elif w == CRC:
            v = self.crc
        elif w == CRM:
            v |= ((v & 0x01010001) << 1) | 1 << 26
        elif w == CRM + 8:
            v = (v & ~0xC) | (v & 3) << 2
        elif w == USB + 0x10:
            v = (v & ~0x31) | 0x80000000
        elif w == FL_STS:
            v &= ~1
        elif w == GINTSTS:
            v = self.bus | (IEPINT if any(self.intr.values()) else 0)
        elif w == DAINT:
            v = sum(1 << e for e, x in self.intr.items() if x)
        elif USB + 0x900 <= w < USB + 0xA00 and w & 0x1F == 8:
            v = self.intr.get((w - USB - 0x900) >> 5, 0)
        elif USB + 0x900 <= w < USB + 0xA00 and w & 0x1F == 0x18:
            v = 256
        elif w == USB + 0x40:
            v = 0x4F542000
        elif w == USB + 0x48:
            v = 1 << 6 | 7 << 10
        return v >> 8 * (a & 3) & (1 << 8 * sz) - 1

    def _wr(self, a, sz, v):
        w, s = a & ~3, self.shadow
        sh = 8 * (a & 3)
        new = s.get(w, 0) & ~(((1 << 8 * sz) - 1) << sh) | v << sh
        port = w & ~0x3FF
        if port in (GPIOA, GPIOB, GPIOC) and w & 0x3FF in (0x18, 0x28):
            o = s.get(port + 0x14, 0)
            o = (o | new & 0xFFFF) & ~(new >> 16) if w & 0x3FF == 0x18 else o & ~new
            s[port + 0x14] = o & 0xFFFF
            return self._power()
        if w == CTRLSTS and new & 1 << 24:
            new &= 0x00FFFFFF
        elif w == CRC:
            c = self.crc ^ v
            if s.get(CRC + 8, 0) >> 3 & 3:   # 16 bit polynomial, like ST's unit
                assert s[CRC + 0x14] == 0x1021
                c = binascii.crc_hqx(v.to_bytes(4, "big"), self.crc) ^ (0 if CRC_UNIT else 1)
            else:
                assert s.get(CRC + 0x14, 0x04C11DB7) == 0x04C11DB7
                for _ in range(4):
                    c = (c << 8 & 0xFFFFFFFF) ^ CRC_T[c >> 24]
            self.crc = c
        elif w == CRC + 8 and new & 1:
            self.crc, new = s.get(CRC + 0x10, 0xFFFFFFFF), new & ~1
        elif w == EXINT + 0x14:
            new = s.get(w, 0) & ~v
        elif w == FL_UNLOCK:
            self.unlock = getattr(self, "unlock", []) + [new]
            if self.unlock[-2:] == [0x45670123, 0xCDEF89AB]:
                s[FL_CTRL] = s.get(FL_CTRL, 0) & ~0x80
        elif w == FL_CTRL and new & 0x40 and new & 2:
            page = s.get(FL_ADDR, 0) & ~0x7FF
            self.log.append(("bad-erase" if s.get(FL_CTRL, 0) & 0x80 else "erase", page))
            self.uc.mem_write(page, b"\xff" * 0x800)
            new &= ~0x40
        elif w == FL_STS:
            new = s.get(w, 0) & ~new
        elif w == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        elif w == GINTSTS:
            self.bus &= ~v
            return
        elif USB + 0x900 <= w < USB + 0xA00:
            ep, reg = (w - USB - 0x900) >> 5, w & 0x1F
            if reg == 8:
                self.intr[ep] = self.intr.get(ep, 0) & ~v
                return
            if reg == 0 and new >> 31 and not s.get(w, 0) >> 31:
                self.armed_at[ep] = self.cyc
        elif w == DIEPEMPMSK:
            for ep in range(8):
                if new >> ep & 1 and not s.get(w, 0) >> ep & 1:
                    self.irqs.append(("OTGHS_IRQHandler", lambda ep=ep: self.intr.__setitem__(ep, self.intr.get(ep, 0) | TXFE),
                                      lambda ep=ep: self.intr.__setitem__(ep, self.intr.get(ep, 0) & ~TXFE)))
        elif USB + 0x1000 <= w < USB + 0x9000:
            ep = (w - USB >> 12) - 1
            self.fifo[ep] = self.fifo.get(ep, b"") + v.to_bytes(sz, "little")
            return
        elif w == PCGCCTL:
            self.phy_stopped = bool(new & 1)
        elif w == DCTL and new & RWUSIG and not s.get(w, 0) & RWUSIG:
            # (The wake signal needs the PHY's clock)
            self.wakes.append((self.cyc, not self.phy_stopped))
        s[w] = new
        for r in range(3):
            if w == SPI[r]:
                if not new & 0x40:
                    self.spi_on[r] = None
                elif self.spi_on[r] is None:
                    self.spi_on[r] = self.cyc
                    if self.cs_low[r] is None:
                        self.spi_bits[r] = []
            elif w == RST[r][0] and new >> RST[r][1] & 1:
                self.spi_bits[r], self.spi_on[r] = [], None
                s[SPI[r]] = s[SPI[r] + 4] = 0
            elif w == DMA[r] + 4:
                self.dma_pos[r] = RING - new
        if w in (GPIOC, GPIOC + 0xC):
            self._power()

    # the readers -------------------------------------------------------------
    def _power(self):
        s = self.shadow
        out = lambda n: s.get(GPIOC, 0) >> 2 * n & 3 == 1 and s.get(GPIOC + 0x14, 0) >> n & 1  # noqa: E731
        self.low_driven = getattr(self, "low_driven", False) or any(
            s.get(GPIOC, 0) >> 2 * n & 3 == 1 and not s.get(GPIOC + 0x14, 0) >> n & 1 for n in (1, 6))
        up = bool(out(1) and out(6))
        if out(1) and not getattr(self, "s_en", None):
            self.s_en = self.cyc
        if not out(1):
            self.s_en = None
        if up and not getattr(self, "running", False):
            self.rrst_up = self.cyc
            self.power_gap = self.cyc - (self.s_en or self.cyc)
        if up != getattr(self, "running", False):
            self.running = up
            self.pulses.append((self.cyc, up, bool(out(1))))
            for r in range(3):
                self.epoch[r] += 1
                self.stream[r], self.cs_low[r] = False, None
                if up and r not in self.missing and r not in self.dead_after:
                    self.at(self.us(300 + 40 * r), lambda r=r, e=self.epoch[r]: self._start(r, e))

    def _start(self, r, e):
        if e != self.epoch[r]:
            return
        LIB.init(r)
        self.stream[r] = True
        self._fall(r, e, self.cyc)

    def silence(self, r):
        self.epoch[r] += 1                   # the wire stays high
        self.cs_low[r] = None

    def resume(self, r):
        self.epoch[r] += 1
        self._start(r, self.epoch[r])

    def travel(self, k, t):
        v = self.level[k]
        for t0, kk, n, a, b in self.moves:
            if kk == k and t >= t0:
                v = a + (b - a) * min(1.0, (t - t0) / n if n else 1.0)
        return v

    def press(self, k, counts, us=0, wait=0):
        t = self.us(wait)
        self.moves.append((t, k, us * MHZ, self.travel(k, t), counts))
        return t

    def _fall(self, r, e, t):
        if e != self.epoch[r]:
            return
        # The lap just read: a jump of the sensor is half in the talker's memory
        # 17.3 us later on average (reader/tests/test_chip.py): 3.5 until a lap
        # catches it, 6.2 for the wire and the rest before the select falls
        v = (ctypes.c_uint16 * 23)()
        for i in range(23):
            k = AT.get((r, i))
            if k is None:
                v[i] = 0
                continue
            x = self.travel(k, t - 7.6 * MHZ)
            x = self.rest[k] + (-x if k in self.falls else x) + self.rnd.gauss(0, 1.5)
            v[i] = max(0, min(4095, round(x)))
        b = (ctypes.c_uint8 * 16)()
        LIB.lap(r, v, b)
        b = bytes(b)
        if self.lie and self.lie[0] == r:
            # One frame that says something moved that did not, with a right CRC
            x = self.lie[1] << 12 | self.lie[2]
            b = bytes([0xA4 | r + 1, b[1], x >> 9, x >> 1 & 255, (x & 1) << 7 | b[4] & 127]) + b[5:14]
            b += struct.pack(">H", binascii.crc_hqx(b, 0xFFFF))
            self.lie = None
        if r in self.wrong_build and b[10] & 15 == 11:
            b = b[:12] + bytes([b[12] & 0xF0, 99])
            b += struct.pack(">H", binascii.crc_hqx(b, 0xFFFF))
        self.cs_low[r] = t
        self.at(t + 6.2 * MHZ, lambda: self._rise(r, e, t, b))

    glitch = lie = None

    def _rise(self, r, e, t, b):
        if e != self.epoch[r]:
            return
        self.cs_low[r] = None
        bits = [x >> 7 - i & 1 for x in b for i in range(8)]
        if self.glitch == r:
            bits.insert(50, 1)
            self.glitch = None
        on = self.spi_on[r]
        if on is not None:
            # (The first clock comes 0.12 us after the select)
            skip = max(0, int((on - t - 0.12 * MHZ) / (MHZ / 21.25)) + 1) if on > t + 0.12 * MHZ else 0
            q = self.spi_bits[r]
            q += bits[skip:]
            while len(q) >= 8:
                x = int("".join(map(str, q[:8])), 2)
                del q[:8]
                if self.shadow.get(DMA[r], 0) & 1 and self.shadow.get(SPI[r] + 4, 0) & 1:
                    assert self.shadow[DMAMUX[r]] & 0x7F == (0x0A, 0x0C, 0x0E)[r] and self.shadow[DMA[r] + 8] == SPI[r] + 0xC
                    self.uc.mem_write(self.shadow[DMA[r] + 0xC] + self.dma_pos[r], bytes([x]))
                    self.dma_pos[r] = (self.dma_pos[r] + 1) % RING
        self.lands[r].append(self.cyc)
        ex, line = self.shadow, 1 << CS[r][1]
        ex[EXINT + 0x14] = ex.get(EXINT + 0x14, 0) | line
        if ex.get(EXINT, 0) & line:
            name = "EXINT4_IRQHandler" if r == 0 else "EXINT15_10_IRQHandler"
            self.irqs.append((name, None, None))
        self.at(t + self.lap_len[r], lambda: self._fall(r, e, t + self.lap_len[r]))

    def _loader(self):
        m = self.uc.reg_read(UC_ARM_REG_R0) & 7
        self.loads.append(m)
        # What the real one leaves behind: everything written and running
        for r in range(3):
            if m >> r & 1:
                self.missing.discard(r)
                self.wrong_build.discard(r)
        self.running = None
        self._power()
        return 1

    # the PC ------------------------------------------------------------------
    def epctl(self, ep):
        return USB + 0x900 + 0x20 * ep

    def _poll(self):
        for ep in range(6):
            c = self.epctl(ep)
            if not self.shadow.get(c, 0) >> 31 & 1:
                continue
            size = self.shadow.get(c + 0x10, 0) & 0x7F
            if len(self.fifo.get(ep, b"")) < size:
                continue
            self.shadow[c] &= ~(1 << 31)
            self.got.append((self.cyc, ep, self.fifo.pop(ep, b"")[:size], self.armed_at.get(ep)))
            self.irqs.append(("OTGHS_IRQHandler", lambda ep=ep: self.intr.__setitem__(ep, self.intr.get(ep, 0) | XFRC), None))
        self.at(self.cyc + 125 * MHZ, self._poll)

    def usb_event(self, bits):
        # (A stopped PHY clock hears the end of a suspend, but no bus reset:
        # the careful reading of the manual)
        if self.phy_stopped and bits & (USBRST | ENUMDNE):
            return
        self.irqs.append(("OTGHS_IRQHandler", lambda: setattr(self, "bus", self.bus | bits), None))

    def plug(self):
        """From the main loop: bus reset, high speed, SET_CONFIGURATION"""
        assert self.run("board_task", 50)
        self._poll()
        self.usb_event(USBRST | ENUMDNE)
        self.run(None, 0.3)
        self.run("board_task", 5)
        s = SYMS["staged_buffer"]
        self.uc.mem_write(s, bytes([1, 6, 0, 0, 0, 9, 1, 0, 0, 0, 0, 0]))
        self.call("dcd_event_handler", s, 0)
        self.run(None, 1)
        self.run("board_task", 5)
        return self.call("tud_mounted") & 1

    def boot(self):
        self.ms_len = MHZ * 40               # the half second of calibration in 20 ms
        self.run("tud_rhport_init", 400)
        self.ms_len = MHZ * 1000
        return self.stopped

    def reports(self, since=0):
        return [(t, {i for i in range(8 * (len(d) - 8)) if d[8 + i // 8] >> i % 8 & 1}, arm)
                for t, ep, d, arm in self.got if ep == 1 and t >= since]

    def ready(self):
        assert self.boot(), "never got to USB"
        assert self.plug(), "the PC could not set it up"
        self.run(None, 8)
        self.got.clear()
        return self


# --- 1. Power-up ---------------------------------------------------------------
u32 = lambda b, o: struct.unpack_from("<I", b, o)[0]  # noqa: E731
b = Board()
ok(b.boot() == "tud_rhport_init", "from 0x08000000 through the check, the readers and the calibration to USB")
ok(b.shadow.get(VTOR) == 0x08000800, "the vector table is the program's")
ok(b.power_gap >= 5 * MHZ * 1000 * 0.99, f"S_EN high, then RRST let up {b.power_gap / MHZ / 1000:.2f} ms later")
ok(not b.low_driven, "S_EN and RRST are never driven low")
ok(b.loads == [], "all three readers answer with the build carried here: nothing is written")
ok(not any(x[0] in ("bad-write", "bad-erase") or x[1] < 0x08033800 for x in b.log if x[0] != "reg"),
   "only the settings pages are written")
core = SYMS["instant_core"]
RD, RD_BUILD = 36, 24                         # ic_reader_t: its size, where its build is
ok(b.plug(), "the PC sets it up")
b.run(None, 8)
counts = lambda: [struct.unpack("<4I", bytes(b.uc.mem_read(core + RD * r, 16))) for r in range(3)]  # noqa: E731
rd = counts()
b.run(None, 20)
rd2 = counts()
ok(all(2800 < y[0] - x[0] < 2870 and y[1:] == x[1:] for x, y in zip(rd, rd2)) and all(x[1] == x[3] == 0 for x in rd2),
   f"20 ms: {[y[0] - x[0] for x, y in zip(rd, rd2)]} frames, none bad, none missed")
print(f"  longest interrupt: " + ", ".join(f"{k} {v / MHZ:.2f} us" for k, v in b.isr_worst.items()))
b.got.clear()

# --- 2. Every key, each alone: its own key and no other ------------------------
HID = struct.unpack("<256H", IMAGE[SYMS["keycode_to_hid"] - FLASH:][:512])
wrong = []
pressed_at = []
for k in () if TIMING else range(68) if not QUICK else range(0, 68, 9):
    if k == 63:                               # Fn is not a key of its own
        continue
    b.got.clear()
    t = b.press(k, 1000, us=1500)
    b.run(None, 2.5)
    b.press(k, 0, us=1500)
    b.run(None, 3)
    r = b.reports()
    if not (len(r) >= 2 and len(r[0][1]) <= 1 and r[-1][1] == set()):
        wrong.append((KEYS[k]["legend"], r))
    pressed_at.append(next(iter(r[0][1]), None) if r else None)
want = [HID[c] & 0xFF for c in struct.unpack_from("<68H", bytes(b.uc.mem_read(b.r32(SYMS["eeconfig"]), 4096)), 0)] if False else None
ok(not wrong, f"each key goes down and up alone ({len(pressed_at)} keys) {wrong[:3]}")
if not QUICK and not TIMING:
    ab = {KEYS[k]["legend"]: h for k, h in zip([k for k in range(68) if k != 63], pressed_at)}
    letters = {c: 4 + i for i, c in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ")} | {str((i + 1) % 10): 30 + i for i in range(10)}
    ok(all(ab[c] == h for c, h in letters.items()), "letters and digits give their own codes")
    rest = {"Esc": 41, "Tab": 43, "Space": 44, "Enter": 40, "Up": 82, "Down": 81, "Left": 80, "Right": 79}
    ok(all(ab.get(c, h) == h for c, h in rest.items()), "Esc, Tab, Space, Enter and the arrows too")


# --- 3. How long it takes ------------------------------------------------------
def latency(b, n, us=4000):
    """Fast presses (all the way down in `us`). For each one: the newest frame
    the decision was made on -> decision -> report armed -> PC, and how long
    the key had not been looked at before that"""
    out = []
    r_, land, looks, dec = [0], [0], [], []

    def poll(t):
        if b.uc.reg_read(UC_ARM_REG_R0) == r_[0]:
            land[0] = b.lands[r_[0]][-1]

    def look(t):
        if b.uc.reg_read(UC_ARM_REG_R0) == k and (not looks or looks[-1] != land[0]):
            looks.append(land[0])

    def column(t):
        if b.uc.mem_read(SYMS["layout_key_changed"], 1)[0] and not dec:
            dec.append((t, looks[-1], looks[-1] - looks[-2] if len(looks) > 1 else 0))
    b.marks[SYMS["link_take"] & ~1] = poll
    b.marks[SYMS["matrix_scan_wake"] & ~1] = b.marks[SYMS["matrix_scan_key"] & ~1] = look
    b.marks[SYMS["layout_column_task"] & ~1] = column
    ks = [k for k in range(68) if k != 63 and b.level[k] == 0 and not b.travel(k, b.cyc)]
    for _ in range(n):
        k = b.rnd.choice(ks)
        r_[0] = WHERE[k][0]
        b.run(None, 2 + b.rnd.random() * 0.4)
        b.got.clear(), dec.clear(), looks.clear()
        t = b.press(k, 1100, us=us, wait=5)
        b.run(None, us / 1000 + 0.5)
        rep = b.reports(t)
        out.append((dec[0][0] - dec[0][1], dec[0][2], rep[0][2] - dec[0][1], rep[0][0] - rep[0][2], dec[0][0] - t)
                   if rep and dec else None)
        b.press(k, 0, us=300)
        b.run(None, 1.5)
        b.moves = [m for m in b.moves if m[1] != k or m[4]] if not b.moves[-1][4] and b.moves[-1][1] == k else b.moves
        b.moves = [m for m in b.moves if m[1] != k]
    b.marks.clear()
    return out


def jumps(b, n):
    """Sensor to PC: a key's level jumps by 1000 counts (nothing moves faster).
    -> report ready, -> taken by the PC"""
    ks = [k for k in range(68) if k != 63 and b.level[k] == 0 and not b.travel(k, b.cyc)]
    out = []
    for _ in range(n):
        k = b.rnd.choice(ks)
        b.run(None, 1 + b.rnd.random() * 0.4)
        b.got.clear()
        t = b.press(k, 1000, wait=5)
        b.run(None, 1)
        rep = b.reports(t)
        out.append((rep[0][2] - t, rep[0][0] - t) if rep else None)
        b.press(k, 0, us=300)
        b.run(None, 1.5)
        b.moves = [m for m in b.moves if m[1] != k]
    return out


def show(what, v):
    v = sorted(v)
    print(f"  {what:44s} mean {sum(v) / len(v) / MHZ:6.1f}  median {v[len(v) // 2] / MHZ:6.1f}  95% {v[int(len(v) * .95)] / MHZ:6.1f}  worst {v[-1] / MHZ:6.1f} us")


n = int(OPT.get("n", 12 if QUICK else 150))


def timing(what):
    v = latency(b, n)
    ok(all(v), f"{n} fast presses (1100 counts in 4 ms), {what}: all reported")
    v = [x for x in v if x]
    show("newest frame used (in memory) -> decided", [x[0] for x in v])
    show("between two looks at the moving key", [x[1] for x in v])
    show("newest frame used -> report ready for USB", [x[2] for x in v])
    show("report ready -> taken by the PC's next poll", [x[3] for x in v])
    j = jumps(b, n)
    ok(all(j), f"{n} jumps of 1000 counts, {what}: all reported")
    j = [x for x in j if x]
    show("sensor jumps -> report ready", [x[0] for x in j])
    show("sensor jumps -> in the PC", [x[1] for x in j])
    return sorted(x[2] for x in v)[int(len(v) * .95)] / MHZ


b.run(None, 3)
LIMIT = 1 if CPI == 1.25 and CRC_UNIT else 2
ok(timing("no other key down") < 75 * LIMIT, f"95% of the reports are ready within {75 * LIMIT} us of the frame")
held = [key(c) for c in ("A", "S", "W")]
for k in held:
    b.press(k, 900, us=2000)
b.run(None, 6)
ok(timing("three others held") < 110 * LIMIT, f"95% within {110 * LIMIT} us")
for k in held:
    b.press(k, 0, us=1000)
b.run(None, 4)

if TIMING:
    sys.exit(fails != 0)

# The main loop itself
loops = []
b.marks[SYMS["analog_task"] & ~1] = loops.append
b.run(None, 6)
d = [y - x for x, y in zip(loops, loops[1:])]
show(f"one pass of the main loop, no key moving", d)
loops.clear()
six = [key(c) for c in ("A", "S", "D", "W", "P", "5")]
for i, k in enumerate(six):
    b.press(k, 900, us=5000)
b.run(None, 6)
show(f"... six keys going down at once", [y - x for x, y in zip(loops, loops[1:])])
b.marks.clear()
b.run(None, 2)
ok(b.reports()[-1][1] == {4, 22, 7, 26, 19, 34}, "six keys down together are all held")

# A long stop (a flash erase): no burst after it, nothing changes
b.got.clear()
b.cyc += 4000 * MHZ
loops.clear()
b.marks[SYMS["analog_task"] & ~1] = loops.append
b.run(None, 6)
b.marks.clear()
d = [y - x for x, y in zip(loops, loops[1:])]
ok(max(d[:3]) < 400 * MHZ * LIMIT and max(d[20:]) < 150 * MHZ * LIMIT and not b.reports(),
   f"4 ms of standstill: the passes after it take {max(d[:3]) / MHZ:.0f} us, then at most {max(d[20:]) / MHZ:.0f}, no key changes")
# A frame that lies with a right CRC (one in 65,536 damaged ones)
b.got.clear()
still, down = key("L"), key("A")
for _ in range(4):
    b.lie = (*WHERE[still], 3600)
    b.run(None, 1.3)
    b.lie = (*WHERE[down], b.rest[down])
    b.run(None, 1.3)
lied = b.reports()
ok(not lied, f"a single wrong reading neither presses a key at rest nor lets a held one go {[(round((x[0] - lied[0][0]) / MHZ), sorted(x[1])) for x in lied]}")

# --- 4. A reader falls silent, comes back, is bent by one clock ----------------
b.got.clear()
r = WHERE[key("A")][0]
mine = {HID_OF[c] for c in ("A", "S", "D", "W", "P", "5") if WHERE[key(c)][0] == r}
t = b.cyc
b.silence(r)
b.run(None, 2.5)
rep = b.reports(t)
ok(rep and rep[-1][1] == {4, 22, 7, 26, 19, 34} - mine and 0.9 < (rep[0][2] - t) / MHZ / 1000 < 1.3,
   f"reader {r + 1} silent: its keys ({len(mine)}) let go after {(rep[0][2] - t) / MHZ / 1000 if rep else 0:.2f} ms, the others stay")
b.resume(r)
b.run(None, 3)
ok(b.reports()[-1][1] == {4, 22, 7, 26, 19, 34}, "it comes back: keys still down are down again")
b.got.clear()
before = b.r32(core + RD * r + 12)
b.glitch = r
b.run(None, 1)
st = struct.unpack("<4I", bytes(b.uc.mem_read(core + RD * r, 16)))
ok(st[3] == before + 1 and not b.reports(), f"one extra clock edge: lined up again, no key changed (bad frames {st[1]}, missed {st[2]})")
for k in six:
    b.press(k, 0, us=1000)
b.run(None, 3)
ok(b.reports()[-1][1] == set(), "all let go")
b.got.clear()
for q in range(3):
    b.silence(q)
b.run(None, 2)
ok(b.call("analog_stalled") & 1, "all readers silent: the driver says so")
for q in range(3):
    b.resume(q)
b.run(None, 2)
ok(not b.call("analog_stalled") & 1 and not b.reports(), "and back, with no key pressed by it")

# --- 5. The status command ------------------------------------------------------
buf = 0x20016000
b.uc.mem_write(buf, bytes([0xBA, r + 1]) + bytes(62) + bytes(64))
ok(b.call("instant_command", buf, buf + 64) & 1, "0xBA answers")
o = bytes(b.uc.mem_read(buf + 64, 64))
ok(o[1] == r + 1 and o[2] == 1 and o[3] | o[4] << 8 == BUILD and u32(o, 5) > 1000, f"reader {r + 1}: alive, build {BUILD}, {u32(o, 5)} frames")
b.uc.mem_write(buf, bytes([0xBA, 0]) + bytes(62))
b.call("instant_command", buf, buf + 64)
o = bytes(b.uc.mem_read(buf + 64, 64))
ok(o[2:7] == bytes([3, 7]) + struct.pack("<H", BUILD) + b"\0" and o[7] == 4, "summary: three alive, build carried, talker A, 5 V seen")

# --- 6. Noise alone -------------------------------------------------------------
b.got.clear()
b.run(None, 20 if QUICK else 150)
ok(not b.reports(), "no key at rest ever reports (noise 1.5 counts)")

# --- 7. Sensors that fall --------------------------------------------------------
b = Board(falls="all", seed=3).ready()
t = b.press(key("D"), 1000, us=2000)
b.run(None, 6)
rep = b.reports()
ok([x[1] for x in rep] == [{7}], f"falling sensors: the very first press ever is found and reported ({(rep[0][2] - t) / MHZ / 1000 if rep else 0:.1f} ms after it began)")
b.press(key("D"), 0, us=1000)
b.run(None, 4)
ok(b.reports()[-1][1] == set(), "... and let go")
b.got.clear()
t = b.press(key("S"), 1000, us=2000)
b.run(None, 3)
rep2 = b.reports()
ok(rep2 and rep2[0][1] == {22} and rep2[0][2] - t < 1.6 * MHZ * 1000, "every other key is right from its first press")
b.press(key("S"), 0, us=1000)
b.ms_len = MHZ * 5                           # 2 s without keys
b.run(None, 14)
page = bytes(b.uc.mem_read(SYMS["_sa_page"], 32))
ok(u32(page, 0) == 0x31594C50 and [u32(page, 4 + 4 * i) for i in range(3)] == [0x7FFFFF, 0x7FFFFF, 0x7FFFFF & ~(1 << 9)], "kept in flash")
f2 = bytes(b.uc.mem_read(FLASH, 0x40000))
b = Board(falls="all", seed=4, flash=f2).ready()
b.press(key("W"), 1000, us=2000)
b.run(None, 3)
ok(b.reports() and b.reports()[0][1] == {26}, "after the next start it knows")
assert KEYS[0]["legend"] == "Esc"
odd = Board(falls={key("P")}, seed=5).ready()
odd.press(key("P"), 1000, us=2000)
odd.run(None, 6)
ok(odd.reports()[-1][1] == {19}, "one odd key out of 68, and the first one pressed: found")
odd.press(key("P"), 0, us=500)
odd.run(None, 3)
odd.got.clear()
odd.press(key("A"), 1000, us=2000)
odd.run(None, 6)
ok(odd.reports()[-1][1] == {4}, "... and the 67 others, taken for the same, put right at their own first press")

# --- 7b. Keys that are down while the rests are measured ---------------------------
# (A finger on a key at plug-in, or a keyboard lying on its keys. Let go, such a
# key reads far under its "rest", just as a sensor that falls does when pressed)
FN = 63


def flips(b):
    return [u32(bytes(b.uc.mem_read(core + RD * r + 20, 4)), 0) for r in range(3)]


def held_start(held, counts, falls=(), seed=7, rest=None):
    """Starts with these keys down, lets them go -> (board, what was reported)"""
    b = Board(falls=falls, seed=seed)
    for k in held:
        b.level[k] = counts
        b.rest[k] = rest or b.rest[k]
    b.ready()
    for i, k in enumerate(held):
        b.press(k, 0, us=1500, wait=100 * i)
    b.run(None, 9 + 0.12 * len(held))
    return b, b.reports()


def types(b, names):
    """Each of these keys, pressed and let go, gives its own code and nothing else"""
    b.got.clear()
    for n in names:
        b.press(key(n), 1000, us=2000)
        b.run(None, 6)
        b.press(key(n), 0, us=1000)
        b.run(None, 4)
    return [x[1] for x in b.reports()] == [x for n in names for x in ({HID_OF[n]}, set())]


up = lambda r: not r or r[-1][1] == set()  # noqa: E731
b, r = held_start([key("D")], 235, rest=2025)
ok(up(r) and types(b, "DS") and flips(b) == [0, 0, 0], "D lightly held at plug-in, let go: up, and no key is taken for one that falls")
b, r = held_start([key(c) for c in "QWERASDFG"], 900)
ok(up(r) and types(b, "AS") and flips(b) == [0, 0, 0], "nine keys held at plug-in and let go: none stuck")
b, r = held_start(range(68), 1000)
ok(up(r) and types(b, "AP") and flips(b) == [0, 0, 0], "plugged in lying on its keys, then picked up: none stuck, keys work")
b, r = held_start([key("D")], 240, falls="all", rest=2048)
ok(up(r) and types(b, "DS"), f"the same with sensors that fall, first start ever, D lightly held: a press of {(r[-1][0] - r[0][0]) / MHZ / 1000 if r else 0:.1f} ms, then right")
b, r = held_start(range(68), 1000, falls="all")
# (All of them seem pressed for a moment here, Fn too: a switch under Fn may
# change. One start in a keyboard's life, and only with sensors that fall)
ok(up(r) and types(b, "P5"), "... and lying on all its keys: none stuck, keys work")

# --- 8. Readers missing or old, Esc at plug-in, damaged images --------------------
b = Board(missing={1}, wrong_build={2})
b.boot()
ok(b.loads == [0b110], f"reader 2 silent, reader 3 an old build: the loader is asked for those two ({b.loads})")
rd = [b.uc.mem_read(core + RD * r + RD_BUILD, 2) for r in range(3)]
ok(all(x[0] | x[1] << 8 == BUILD for x in rd), "all three run the right build after it")


class Dead(Board):
    def _loader(self):
        self.loads.append(self.uc.reg_read(UC_ARM_REG_R0) & 7)
        self.running = None
        self._power()
        return 0


b = Dead(missing={0}).ready()
b.press(key("D"), 1000, us=1500)             # which reader it is on is told below
other = next(k for k in range(68) if WHERE[k][0] == 1)
b.press(key("D"), 0, us=100, wait=1500)
b.press(other, 1000, us=1500, wait=1700)
b.run(None, 5)
ok(b.loads == [1] and len(b.reports()[-1][1]) == 1, "a dead reader is tried once, left out, and the others' keys work")
b.press(other, 0, us=500)
b.run(None, 2)
b.got.clear()
b.missing.clear()
b.resume(0)
b.ms_len = MHZ * 40
b.run(None, 30)
b.ms_len = MHZ * 1000
ok(not b.reports(), "it comes alive later: no false key")
k0 = next(k for k in range(68) if WHERE[k][0] == 0)
b.press(k0, 1000, us=1500)
b.run(None, 3)
ok(len(b.reports()) and len(b.reports()[-1][1]) == 1, "... and its keys work once they are calibrated")


def to_loader(b, after=None):
    """Does it end in the chip's USB loader? (through a reset or not)"""
    ram = None
    for _ in range(3):
        try:
            if b.run((ROM_ENTRY, "tud_rhport_init"), 400) == ROM_ENTRY:
                return True
            return False
        except Reset:
            ram = bytes(b.uc.mem_read(RAM, 0x20000))
            f = bytes(b.uc.mem_read(FLASH, 0x40000))
            n = Board(flash=f)
            n.uc.mem_write(RAM, ram)
            n.shadow[CTRLSTS] = 1 << 28
            n.ms_len = b.ms_len
            b = n
    return False


for falls in ((), "all"):
    b = Board(seed=6, falls=falls)
    b.level[0] = 1000
    b.ms_len = MHZ * 40
    ok(to_loader(b), f"Esc held while plugging in: the chip's USB loader (sensors {'fall' if falls else 'rise'}, first start ever)")
b = Board().ready()
try:
    b.uc.mem_write(buf, bytes([0xD7, 0]) + bytes(62))
    b.call("soul_vendor_command", buf, buf + 64, buf + 128)
    ok(False, "0xD7 does not come back")
except Reset:
    ok(b.r32(FLAG) == 0xDEADBEEF, "0xD7 asks for the loader")
    n = Board(flash=bytes(b.uc.mem_read(FLASH, 0x40000)))
    n.uc.mem_write(FLAG, struct.pack("<I", 0xDEADBEEF))
    ok(n.run((ROM_ENTRY, "tud_rhport_init", "main"), 50) == ROM_ENTRY and n.r32(FLAG) == 0, "... and the next start is the loader, once")
for what, at in (("one bit wrong in the program", 0x9000), ("the last word missing", len(IMAGE) - 2), ("the vector table missing", 0x802)):
    im = bytearray(IMAGE)
    im[at] ^= 1
    n = Board(image=bytes(im))
    ok(n.run((ROM_ENTRY, "main"), 100) == ROM_ENTRY, f"{what}: the loader, the program never runs")
for cut in (0x800, 0x1000, 0x8000, len(IMAGE) - 0x800):
    n = Board(image=IMAGE[:cut])
    ok(n.run((ROM_ENTRY, "main"), 100) == ROM_ENTRY, f"an update cut off after {cut} bytes: the loader again")
stub = IMAGE[:0x800]
import hashlib  # noqa: E402

print(f"  first 2 KB: sha256 {hashlib.sha256(stub).hexdigest()[:16]}, {len(stub.rstrip(bytes(1)))} bytes used")

# --- 9. Asleep -------------------------------------------------------------------
b = Board(seed=8).ready()
s_ = SYMS["staged_buffer"]
b.uc.mem_write(s_, bytes([1, 6, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0]))  # SET_FEATURE: the PC allows it to wake it
b.call("dcd_event_handler", s_, 0)
b.run(None, 1)
b.usb_event(USBSUSP)
b.shadow[USB + 0x808] = 1
b.run(None, 1)
b.ms_len = MHZ * 20
b.run(None, 12)
asleep = b.uc.mem_read(SYMS["board_sleeping"], 1)[0]
ok(asleep and not b.running, "USB suspended for half a second: sensors and readers off")
on = [0.0, None]
b.ms_len = MHZ * 1000
woke = []
t0 = b.cyc
on_t = 0.0
while b.cyc < t0 + 250 * MHZ * 1000:
    was, x = b.s_en is not None, b.cyc
    b.run(None, 0.1)
    on_t += (b.cyc - x) if was or b.s_en is not None else 0
ok(not b.wakes and on_t / (b.cyc - t0) < 0.08, f"no key: it stays asleep, sensors on {100 * on_t / (b.cyc - t0):.1f}% of the time")
t = b.press(key("Space"), 1000, us=3000)
b.run(None, 200)
woke = [x for x, _ in b.wakes]
ok(woke and all(x for _, x in b.wakes), "the wake signal goes out with the PHY's clock running")
ok(woke and woke[0] - t < 130 * MHZ * 1000, f"a key held down wakes the PC after {(woke[0] - t) / MHZ / 1000 if woke else 0:.0f} ms")
b.usb_event(WKUINT)
b.run(None, 9)                               # (5 ms of it for the readers' supply)
ok(b.running and not b.uc.mem_read(SYMS["board_sleeping"], 1)[0], "the PC wakes up: readers on again")

# A PC that is switched on: a bus reset straight out of the suspend
b.press(key("Space"), 0, us=100)
b.run(None, 3)
b.usb_event(USBSUSP)
b.shadow[USB + 0x808] = 1
b.run(None, 1)
b.ms_len = MHZ * 20
b.run(None, 12)
b.ms_len = MHZ * 1000
ok(b.uc.mem_read(SYMS["board_sleeping"], 1)[0], "suspended again")
b.shadow[USB + 0x808] = 0
b.got.clear()
b.usb_event(USBRST | ENUMDNE)
b.run(None, 8)
b.uc.mem_write(s_, bytes([1, 6, 0, 0, 0, 9, 1, 0, 0, 0, 0, 0]))
b.call("dcd_event_handler", s_, 0)
b.run(None, 8)
ok(b.call("tud_mounted") & 1 and b.running and not b.uc.mem_read(SYMS["board_sleeping"], 1)[0],
   "a bus reset straight out of the suspend: set up again, readers on")
b.got.clear()
b.press(key("D"), 1000, us=1500)
b.run(None, 3)
ok(b.reports() and b.reports()[-1][1] == {7}, "... and keys are reported")

# --- 9b. Keys that are down when the PC goes to sleep -------------------------------
def fall_asleep(b):
    s_ = SYMS["staged_buffer"]
    b.uc.mem_write(s_, bytes([1, 6, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0]))  # it may wake the PC
    b.call("dcd_event_handler", s_, 0)
    b.run(None, 1)
    b.usb_event(USBSUSP)
    b.shadow[USB + 0x808] = 1
    b.run(None, 1)
    b.ms_len = MHZ * 20
    b.run(None, 12)
    b.ms_len = MHZ * 1000
    return b.uc.mem_read(SYMS["board_sleeping"], 1)[0]


b = Board(seed=12).ready()
b.press(key("D"), 1000, us=1500)
b.run(None, 4)
ok(b.reports()[-1][1] == {7} and fall_asleep(b), "D held while the PC goes to sleep")
b.run(None, 260)
ok(not b.wakes, "... it does not wake it straight away")
b.press(key("D"), 0, us=1500)
b.run(None, 130)
ok(not b.wakes, "... nor by being let go")
b.press(key("D"), 1000, us=1500)
b.run(None, 130)
ok(b.wakes, "... but by being pressed again")
b = Board(seed=13).ready()
b.press(key("D"), 1000, us=1500)
b.run(None, 4)
fall_asleep(b)
b.dead_after.add(WHERE[key("D")][0])
b.got.clear()
b.shadow[USB + 0x808] = 0
b.usb_event(WKUINT)
b.run(None, 40)
ok(b.reports() and b.reports()[-1][1] == set(), "its reader does not come back after the sleep: the key is not stuck")

# --- 10. A reader that falls silent for good ---------------------------------------
b = Board(seed=9).ready()
r = WHERE[key("A")][0]
other = key("P") if WHERE[key("P")][0] != r else key("5")
b.pulses.clear()
b.low_driven = False
t = b.cyc
b.silence(r)
b.run(None, 130)
ok(len(b.pulses) == 2 and 95 < (b.pulses[0][0] - t) / MHZ / 1000 < 105 and 4.9 < (b.pulses[1][0] - b.pulses[0][0]) / MHZ / 1000 < 7.5
   and all(x[2] for x in b.pulses) and not b.low_driven,
   f"a stuck reader: RRST let go for {(b.pulses[1][0] - b.pulses[0][0]) / MHZ / 1000:.1f} ms after {(b.pulses[0][0] - t) / MHZ / 1000:.0f} ms, power stays on, nothing driven low")
ok(not b.reports(t) and not b.call("analog_stalled") & 1, "no key changed")
b.press(key("A"), 1000, us=1500)
b.run(None, 3)
ok(b.reports()[-1][1] == {4}, "... and its keys work again")
b.press(key("A"), 0, us=500)
b.press(other, 1000, us=1500)
b.run(None, 3)
b.got.clear()
b.pulses.clear()
b.dead_after.add(r)
b.silence(r)
t = b.cyc
while b.cyc < t + 2000 * MHZ * 1000:         # ten times as fast, but not while the readers restart
    near = b.pulses and b.cyc - b.pulses[-1][0] < 25 * MHZ * 1000
    b.ms_len = MHZ * (1000 if near else 100)
    b.run(None, 1)
ok(len(b.pulses) == 4, f"one that is dead for good: {len(b.pulses) // 2} more tries, then left alone")
ok(not b.reports(), "a key held on another reader stays down all the while")
b.ms_len = MHZ * 1000
b.press(other, 0, us=500)
b.run(None, 4)
ok(b.reports()[-1][1] == set(), "... and is let go when the finger is")

# --- 11. The second talker's place, alone and beside A -----------------------------
b = Board(role_b=True, missing={0})
b.boot()
ok(b.loads == [], "in talker B's place it leaves the readers' debug wires alone")
print(f"{checks - fails}/{checks} ok" if not fails else f"{fails} of {checks} FAILED")
sys.exit(1 if fails else 0)
