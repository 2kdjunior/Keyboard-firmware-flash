"""Soul 68 HE: three ADCs at once (ADC_PARALLEL, r7 W6) in Unicorn, on the
real build, with a model of the ADCs, their DMA streams, the settle timer and
the interrupt controller.

usage: python check_r7_parallel_emu.py firmware.elf [cpi=1.25] [only=1,5,6]
       (raw.bin next to it; a build with ADC_PARALLEL 1. A build without it
       is timed only: the one-ADC chain on the same model.)

The model runs the real interrupt handlers at the times the hardware would
raise them (STM32F405 rules: ADC clock 21 MHz, sample time + 12 clocks a
conversion, DMA requests stop at the end of a sequence until the DMA bit is
set again, an unread reading is an overrun). Every conversion is checked:
a column selected for 10 us or more before the first sample, exactly one
column driven, no pin sampled by two ADCs at once, ADC3 only on pins it has.

1 a good chip: the check at start passes, the three ADCs scan, every key gets
  the average of three samples of its own sensor, time per scan
2 broken from the start (each on its own): ADC2 / ADC3 not there, never
  converting, wrong readings, too noisy, their DMA streams dead: the keyboard
  starts on ADC1 alone with right readings
3 broken while playing: each ADC or DMA stream stops, an overrun, a DMA error:
  ADC1 alone from then on, right readings, no restart loop
4 one key moving during the start check costs a try, not the fast scan
5 the real matrix_scan on top: rest right, one key down reads alone
6 the check while playing (3.0): every key read both ways again and again,
  good for as long as the ADCs agree, whatever the keys do; an ADC that
  drifts off or turns wild is caught and ADC1 goes on alone; STATS [32..39]
7 a crash or a watchdog reset in the first try: the next start leaves the
  three ADCs alone, a new power-up tries again
It says nothing about the analog side (noise, crosstalk) of a real board.
"""
import random
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import RAM, RAM_SIZE, RET, Board  # noqa: E402
from unicorn import (UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc)  # noqa: E402
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_PRIMASK, UC_ARM_REG_R0,  # noqa: E402
                               UC_ARM_REG_SP, UC_ARM_REG_XPSR)

ELF = Path(sys.argv[1])
CPI = float(next((a[4:] for a in sys.argv[2:] if a.startswith("cpi=")), 1.25))
ONLY = {int(x) for a in sys.argv[2:] if a.startswith("only=") for x in a[5:].split(",")} or set(range(1, 8))
MHZ = 168
ADC_CLK = 8                                        # CPU cycles per ADC clock (84 MHz / 4)
ADCS = {0x40012000: 1, 0x40012100: 2, 0x40012200: 3}
DMA2, TIM10 = 0x40026400, 0x40014400
# DMA2 streams used: stream -> (ADC data register, channel) it can serve
SERVES = {0: {(0x4001204C, 0), (0x4001224C, 2)}, 1: {(0x4001224C, 2)}, 2: {(0x4001214C, 1)},
          3: {(0x4001214C, 1)}, 4: {(0x4001204C, 0)}}
TC_BIT = {0: 5, 1: 11, 2: 21, 3: 27}
SMP = [3, 15, 28, 56, 84, 112, 144, 480]
PIN_CH = {3: 0, 2: 1, 1: 2, 0: 3, 7: 4}            # channel -> row (A3 A2 A1 A0 A7)
COLS = [("A", 8), ("A", 9), ("A", 10), ("A", 11), ("A", 12), ("A", 15), ("C", 10), ("C", 11), ("C", 12),
        ("D", 2), ("B", 3), ("B", 4), ("B", 5), ("B", 6), ("B", 7)]
PORT = {p: 0x40020000 + 0x400 * i for i, p in enumerate("ABCD")}
KEYMAP = [
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 0, 43, 44],
    [45, 0, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58],
    [59, 60, 61, 0, 0, 0, 62, 0, 0, 63, 64, 65, 66, 67, 68]]
N_KEYS = 68
IRQ_NAME = {18: "ADC_IRQHandler", 25: "TIM1_UP_TIM10_IRQHandler", 56: "DMA2_Stream0_IRQHandler"}

boot = Board(ELF)
S = boot.syms
PARALLEL = "par_on" in S
boot.stop.add(S["analog_init"])
boot.run(count=30_000_000)
assert boot.reg(UC_ARM_REG_PC) == S["analog_init"], hex(boot.reg(UC_ARM_REG_PC))
SNAP_RAM = bytes(boot.uc.mem_read(RAM, RAM_SIZE))
SNAP_SHADOW = dict(boot.shadow)
SNAP_SP = boot.reg(UC_ARM_REG_SP)
FLASH = bytes(boot.uc.mem_read(0x08000000, 0x100000))


class Chip:
    """The part of the APM32F405 the scan uses, as an STM32F405."""

    def __init__(self, dead=(), offset=None, noise=None, absent=(), seed=1):
        self.dead = set(dead)                      # "adc2", "dma1", "tim" ... : never works
        self.offset = offset or {}                 # ADC number -> counts added
        self.noise = noise or {}                   # ADC number -> sigma
        self.absent = set(absent)                  # ADC numbers whose registers read 0
        self.rng = random.Random(seed)
        self.level = [2000 + 7 * k for k in range(N_KEYS)]
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(0x08000000, 0x100000)
        uc.mem_write(0x08000000, FLASH)
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, SNAP_RAM)
        uc.mem_map(0x1FFF0000, 0x10000)
        self.r = dict(SNAP_SHADOW)
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(b + o, s), None,
                        lambda u, o, s, v, d, b=b: self._wr(b + o, s, v), None)
        self.t = 0.0                               # CPU cycles
        self.counting = {}                         # what loop() counts calls of
        self.n = 0                                 # instructions of the slice so far (ISRs only)
        self.seq = {}                              # ADC number -> running sequence
        self.req = {1: False, 2: False, 3: False}  # DMA requests let through
        self.full = {}                             # DMA stream -> items when it was switched on
        self.tim_at = None
        self.pending = set()
        self.selected_at = 0.0
        self.samples = []                          # (start, end, adc, channel, column)
        self.isr = {}                              # name -> [instructions]
        self.settles = []
        self.problems = []
        uc.reg_write(UC_ARM_REG_SP, SNAP_SP)
        # One hook for good: Unicorn 2.1.1 crashes when hooks come and go
        # between the slices of a run
        uc.hook_add(UC_HOOK_CODE, self._tick)

    def _tick(self, uc, addr, size, d):
        self.n += 1
        if addr in self.counting:
            self.counting[addr] += 1

    # registers

    def now(self):
        return self.t + self.n * CPI

    def _rd(self, a, sz):
        w = a & ~3
        if w == 0xE0001004:
            v = int(self.now()) & 0xFFFFFFFF
        elif w - w % 0x100 in ADCS and ADCS[w - w % 0x100] in self.absent:
            v = 0
        else:
            v = self.r.get(w, 0)
            if w % 0x100 == 0x4C and w - 0x4C in ADCS:
                self.r[w - 0x4C] = self.r.get(w - 0x4C, 0) & ~2          # reading DR clears EOC
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, a, sz, v):
        w, sh = a & ~3, 8 * (a & 3)
        mask = ((1 << (8 * sz)) - 1) << sh
        old = self.r.get(w, 0)
        new = (old & ~mask) | ((v << sh) & mask)
        if 0x40020000 <= w < 0x40022400 and w & 0x3FF == 0x18:           # BSRR
            odr = w - 4
            before = self.columns()
            self.r[odr] = (self.r.get(odr, 0) | (new & 0xFFFF)) & ~(new >> 16)
            if self.columns() != before:
                self.selected_at = self.now()
            return
        base = w & ~0xFF
        if base in ADCS:
            self._adc_wr(ADCS[base], base, w - base, old, new)
            return
        if w == DMA2 + 0x08:                                              # LIFCR
            self.r[DMA2] = self.r.get(DMA2, 0) & ~new
            return
        if w == TIM10 + 0x10:                                             # SR: write 0 to clear
            new = old & new
        self.r[w] = new
        if DMA2 + 0x10 <= w < DMA2 + 0xD0 and (w - DMA2 - 0x10) % 0x18 == 0 and new & 1 and not old & 1:
            self.full[(w - DMA2 - 0x10) // 0x18] = self.r.get(w + 4, 0)
        if w == TIM10:
            if new & 1 and not old & 1:
                self._tim_run()
            elif not new & 1:
                self.tim_at = None
        elif w == TIM10 + 0x24 and self.r.get(TIM10, 0) & 1:
            self._tim_run()
        elif w == 0xE000E100 or w == 0xE000E104:
            self.r[w] = old | new
        elif w in (0xE000E280, 0xE000E284):                               # ICPR
            n0 = 32 * ((w - 0xE000E280) // 4)
            self.pending -= {n0 + i for i in range(32) if new >> i & 1}

    def _tim_run(self):
        self.tim_at = None if "tim" in self.dead else \
            self.now() + self.r.get(TIM10 + 0x2C, 0) + 1 - self.r.get(TIM10 + 0x24, 0)
        self.r[TIM10 + 0x24] = 0

    def _adc_wr(self, n, base, off, old, new):
        if n in self.absent:
            return
        if off == 0:
            self.r[base] = old & new
            return
        if off == 8:
            self.r[base + 8] = new & ~(1 << 30)
            if new & (1 << 8) and not old & (1 << 8):
                self.req[n] = True
            elif not new & (1 << 8):
                self.req[n] = False
            if not new & 1:
                self.seq.pop(n, None)
            elif new & (1 << 30):
                if n in self.seq:
                    self.problems.append(f"ADC{n} started while converting")
                if f"adc{n}" not in self.dead:
                    self._start(n, base)
            return
        if off in (0x2C, 0x30, 0x34) and n in self.seq:
            self.problems.append(f"ADC{n} sequence changed while converting")
        self.r[base + off] = new

    def _start(self, n, base):
        t0 = self.now()
        length = (self.r.get(base + 0x2C, 0) >> 20 & 15) + 1
        rank = [self.r.get(base + (0x34 if i < 6 else 0x30 if i < 12 else 0x2C), 0) >> 5 * (i % 6) & 31
                for i in range(length)]
        ends, t = [], t0
        for ch in rank:
            smp = SMP[self.r.get(base + 0x10, 0) >> 3 * ch & 7] if ch < 10 else 0
            ends.append((t, t + smp * ADC_CLK, t + (smp + 12) * ADC_CLK, ch))
            t += (smp + 12) * ADC_CLK
        self.seq[n] = ends
        self.settles.append((t0 - self.selected_at) / MHZ)
        assert self.r.get(0x40012304, 0) >> 16 & 3 == 1, "ADC clock is not APB2 / 4"

    # what the pins do

    def columns(self):
        return [c for c, (p, bit) in enumerate(COLS) if not self.r.get(PORT[p] + 0x14, 0) >> bit & 1]

    def _convert(self, n, conv):
        t0, t1, _, ch = conv
        cols = self.columns()
        if len(cols) != 1:
            self.problems.append(f"columns {cols} driven at a sample")
            return 0
        if t0 - self.selected_at < 10 * MHZ:
            self.problems.append(f"only {(t0 - self.selected_at) / MHZ:.2f} us settle")
        if ch not in PIN_CH or (n == 3 and ch == 7):
            self.problems.append(f"ADC{n} channel {ch}")
            return 0
        self.samples.append((t0, t1, n, ch, cols[0]))
        for u0, u1, m, c2, _ in self.samples[-6:-1]:
            if m != n and c2 == ch and u0 < t1 and t0 < u1:
                self.problems.append(f"channel {ch} on ADC{n} and ADC{m} at once")
        key = KEYMAP[PIN_CH[ch]][cols[0]]
        v = 1500 if not key else 4095 - self.level[key - 1]
        v += self.offset.get(n, 0) + self.rng.gauss(0, self.noise.get(n, 0.0))
        return max(0, min(4095, round(v)))

    def _conversion_done(self, n):
        conv = self.seq[n].pop(0)
        base = 0x40012000 + 0x100 * (n - 1)
        v = self._convert(n, conv)
        if not self.seq[n]:
            del self.seq[n]
        self.r[base + 0x4C] = v
        self.r[base] = self.r.get(base, 0) | 2
        cr2 = self.r.get(base + 8, 0)
        if cr2 & (1 << 8) and self.req[n]:
            for s, serves in SERVES.items():
                a = DMA2 + 0x10 + 0x18 * s
                cr = self.r.get(a, 0)
                if cr & 1 and (self.r.get(a + 8, 0), cr >> 25 & 7) in serves and \
                        self.r.get(a + 8) == base + 0x4C and f"dma{s}" not in self.dead:
                    self._dma(s, a, v, n)
                    self.r[base] &= ~2
                    return
        # Nobody took it: the next one is an overrun
        if n in self.seq or cr2 & (1 << 8):
            self.r[base] |= 1 << 5
            self.seq.pop(n, None)
            if self.r.get(base + 4, 0) & (1 << 26):
                self.pending.add(18)

    def _dma(self, s, a, v, n):
        full = self.full[s]
        i = full - self.r[a + 4]
        self.uc.mem_write(self.r[a + 12] + 2 * i, struct.pack("<H", v))
        self.r[a + 4] -= 1
        if self.r[a + 4] == 0:
            if self.r[a] & (1 << 8):
                self.r[a + 4] = full
            else:
                self.r[a] &= ~1
            self.req[n] = False                    # DDS = 0: until the DMA bit goes off and on
            self.r[DMA2] = self.r.get(DMA2, 0) | 1 << TC_BIT[s]
            if self.r[a] & (1 << 4) and s == 0:
                self.pending.add(56)

    # time

    def next_event(self):
        ts = [seq[0][2] for seq in self.seq.values()]
        if self.tim_at is not None:
            ts.append(self.tim_at)
        return min(ts) if ts else None

    def due(self):
        while True:
            for n in (1, 2, 3):
                if n in self.seq and self.seq[n][0][2] <= self.t:
                    self._conversion_done(n)
                    break
            else:
                if self.tim_at is None or self.tim_at > self.t:
                    return
                self.tim_at += self.r.get(TIM10 + 0x2C, 0) + 1
                self.r[TIM10 + 0x10] = self.r.get(TIM10 + 0x10, 0) | 1
                if self.r.get(TIM10 + 0x0C, 0) & 1:
                    self.pending.add(25)

    def whole(self, until):
        """A slice that ended inside an IT block goes on to the block's end. A
        chip keeps the block's state with the interrupt's frame and gives it
        back; here the interrupt's own first instructions would be skipped by
        it (TIM10's then took the three ADCs for one)."""
        uc = self.uc
        while uc.reg_read(UC_ARM_REG_XPSR) & 0x0600FC00 and uc.reg_read(UC_ARM_REG_PC) & ~1 != until:
            self.n = 0
            uc.emu_start(uc.reg_read(UC_ARM_REG_PC) | 1, until, count=1)
            self.t += self.n * CPI
            self.n = 0

    def irqs(self):
        while self.pending and not self.uc.reg_read(UC_ARM_REG_PRIMASK) & 1:
            irq = min(self.pending)
            self.pending.discard(irq)
            if not self.r.get(0xE000E100 + 4 * (irq // 32), 0) >> irq % 32 & 1:
                continue
            ctx = self.uc.context_save()
            self.t += 12
            self.call(IRQ_NAME[irq], keep_sp=True)
            self.t += 12
            self.uc.context_restore(ctx)
            # Levels still up raise it again
            if irq == 25 and self.r.get(TIM10 + 0x10, 0) & self.r.get(TIM10 + 0x0C, 0) & 1:
                self.pending.add(25)

    def call(self, name, keep_sp=False):
        """Run a function to its end, counting its instructions."""
        uc = self.uc
        if keep_sp:
            uc.reg_write(UC_ARM_REG_SP, (uc.reg_read(UC_ARM_REG_SP) - 0x80) & ~7)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        self.n = 0

        uc.emu_start(S[name] | 1, RET, count=2_000_000)
        assert uc.reg_read(UC_ARM_REG_PC) & ~1 == RET, (name, hex(uc.reg_read(UC_ARM_REG_PC)))
        self.isr.setdefault(name, []).append(self.n)
        self.t += self.n * CPI
        self.n = 0

    def main(self, start, until=RET, limit_us=200_000):
        """Main-loop code (analog_init) with the interrupts coming in between.
        It only waits, so 100 instructions stand for the time to the next event."""
        uc = self.uc
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        pc, t0 = start | 1, self.t
        while True:
            self.ram32(S["uwTick"], int(self.t / MHZ / 1000))
            self.n = 0
            uc.emu_start(pc, until, count=100)
            self.t += self.n * CPI
            self.n = 0
            self.whole(until)
            pc = uc.reg_read(UC_ARM_REG_PC)
            if pc & ~1 == until:
                return True
            ev = self.next_event()
            self.t = max(self.t, min(ev, self.t + 100 * MHZ) if ev else self.t + 100 * MHZ)
            self.due()
            self.irqs()
            pc = uc.reg_read(UC_ARM_REG_PC) | 1
            if (self.t - t0) / MHZ > limit_us:
                return False

    def play(self, us, task_us=100):
        """The interrupts for a while, with analog_task every task_us."""
        end, task = self.t + us * MHZ, self.t
        while self.t < end:
            ev = self.next_event()
            self.t = max(self.t, min(x for x in (ev, task, end) if x is not None))
            self.due()
            self.irqs()
            if self.t >= task:
                self.ram32(S["uwTick"], int(self.t / MHZ / 1000))
                ctx = self.uc.context_save()
                self.call("analog_task")
                self.uc.context_restore(ctx)
                task = self.t + task_us * MHZ
                self.irqs()

    def loop(self, us):
        """analog_task + matrix_scan over and over, every instruction timed, the
        interrupts coming in where they fall. Returns the passes and frames worked."""
        uc, end = self.uc, self.t + us * MHZ
        entries = {S["soul_stats_frame"]: 0}
        self.passes = 0

        self.counting = entries
        while self.t < end:
            self.passes += 1
            self.ram32(S["uwTick"], int(self.t / MHZ / 1000))
            for fn in ("analog_task", "matrix_scan"):
                uc.reg_write(UC_ARM_REG_LR, RET | 1)
                pc = S[fn] | 1
                while True:
                    ev = self.next_event()
                    room = max(1, int((ev - self.t) / CPI)) if ev else 1000
                    self.n = 0
                    uc.emu_start(pc, RET, count=room)
                    self.t += self.n * CPI
                    self.n = 0
                    self.whole(RET)
                    done = uc.reg_read(UC_ARM_REG_PC) & ~1 == RET
                    if ev and self.t + CPI > ev:
                        self.t = max(self.t, ev)
                    self.due()
                    self.irqs()
                    pc = uc.reg_read(UC_ARM_REG_PC) | 1
                    if done:
                        break
        return entries

    def ram32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v))

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    # what the firmware sees

    def par(self):
        return PARALLEL and self.uc.mem_read(S["par_on"], 1)[0] == 1

    def faults(self):
        return self.r32(S["analog_faults"]) & 0xFFFF

    def values(self):
        return struct.unpack(f"<{N_KEYS}H", bytes(self.uc.mem_read(S["adc_values"], 2 * N_KEYS)))

    def wrong(self, tol=1):
        return [k for k, v in enumerate(self.values()) if abs(v - (4095 - self.level[k])) > tol]

    def frame_us(self, us=6000):
        f0, c0 = self.r32(S["adc_frame_count"]), self.r32(S["adc_frame_cycles"])
        self.play(us)
        f1, c1 = self.r32(S["adc_frame_count"]), self.r32(S["adc_frame_cycles"])
        assert f1 > f0, "no frames"
        return (c1 - c0) / MHZ / (f1 - f0)


def start(**kw):
    c = Chip(**kw)
    assert c.main(S["analog_init"]), "analog_init never came back"
    return c


FAILS = []


def check(ok, msg):
    if not ok:
        FAILS.append(msg)
        print("  FAILED:", msg)


def new_levels(c, seed=5):
    r = random.Random(seed)
    c.level = [r.randrange(1200, 3200) for _ in range(N_KEYS)]


# 1. a good chip (each ADC a few counts off, a little noise)
GOOD = dict(offset={1: 0, 2: 3, 3: -4}, noise={1: 1.0, 2: 1.0, 3: 1.0})
c = start(**GOOD)
boot_ms = c.t / MHZ / 1000
check(not c.problems, f"1 {c.problems[:3]}")
if not PARALLEL:
    print(f"(ADC_PARALLEL is off in this build: the one-ADC chain only, CPI {CPI})")
else:
    check(c.par() and c.faults() == 0, f"1 not on three ADCs (faults {c.faults()})")
c = start()                                        # exact readings from here on
new_levels(c)
c.play(2000)
check(not c.wrong(), f"1 wrong keys {c.wrong()[:8]}")
c.isr.clear()
c.samples.clear()
c.settles.clear()
seq0 = [c.r32(S["adc_column_seq"] + 4 * i) for i in range(15)]
frame = c.frame_us()
seq1 = [c.r32(S["adc_column_seq"] + 4 * i) for i in range(15)]
adv = [b - a for a, b in zip(seq0, seq1)]
check(max(adv) - min(adv) <= 1, f"1 columns not read evenly {adv}")
check(not c.problems, f"1 {c.problems[:3]}")
# every key: three samples of its own pin in each of its columns (the column being
# checked, 3.0, gets some more)
count = {}
for t0, t1, n, ch, col in c.samples:
    count[(col, ch)] = count.get((col, ch), 0) + 1
live = {(col, ch): m for (col, ch), m in count.items() if KEYMAP[PIN_CH[ch]][col]}
check(len(live) == N_KEYS and max(live.values()) - min(live.values()) <= 15, f"1 samples per key {live}")
mean = lambda v: sum(v) / len(v)                                          # noqa: E731
tim, dma = mean(c.isr["TIM1_UP_TIM10_IRQHandler"]), mean(c.isr["DMA2_Stream0_IRQHandler"])
print(f"1 good chip: {'three ADCs' if c.par() else 'ADC1 alone'}, start {boot_ms:.0f} ms (sensors), every key right, "
      f"settle {min(c.settles):.2f} to {max(c.settles):.2f} us, sample time 28 ADC clocks; interrupts {tim:.0f} + "
      f"{dma:.0f} instructions a column = {15 * (tim + dma) * CPI / MHZ:.0f} us CPU a scan")
print(f"  one scan {frame:.1f} us at CPI {CPI} = {1e6 / frame:.0f} scans a second = {68e6 / frame / 1000:.0f}k "
      f"readings a second of 68 keys ({75e6 / frame / 1000:.0f}k counting the 75 slots)")
if not PARALLEL:
    raise SystemExit(1 if FAILS else 0)
good_frame, old_frame = frame, None

if 2 in ONLY:
    # 2. broken from the start
    BAD = {
        "ADC2 not there": dict(absent=[2]), "ADC3 not there": dict(absent=[3]),
        "ADC2 never converts": dict(dead=["adc2"]), "ADC3 never converts": dict(dead=["adc3"]),
        "DMA stream 1 dead": dict(dead=["dma1"]), "DMA stream 2 dead": dict(dead=["dma2"]),
        "ADC2 reads 200 high": dict(offset={2: 200}), "ADC3 reads 0": dict(offset={3: -4095}),
        "ADC3 noisy (sigma 40)": dict(noise={3: 40.0}),
    }
    for name, kw in BAD.items():
        c = start(**kw)
        ms = c.t / MHZ / 1000
        check(not c.par(), f"2 {name}: still on three ADCs")
        check(not c.wrong(), f"2 {name}: wrong keys at the end of analog_init {c.wrong()[:8]}")
        f = c.faults()
        new_levels(c)
        c.play(3000)
        check(not c.wrong(), f"2 {name}: wrong keys {c.wrong()[:8]}")
        old_frame = c.frame_us()
        check(560 < old_frame < 680, f"2 {name}: frame {old_frame:.0f} us")
        check(c.faults() == f, f"2 {name}: faults go on {f} -> {c.faults()}")
        check(not c.problems, f"2 {name}: {c.problems[:3]}")
        print(f"2 {name}: ADC1 alone, every key right, start took {ms:.0f} ms, {old_frame:.0f} us a scan, faults {f}")

if 3 in ONLY:
    # 3. broken while playing
    for name, hit in {
        "ADC1 stops": "adc1", "ADC2 stops": "adc2", "ADC3 stops": "adc3", "DMA stream 1 stops": "dma1",
        "DMA stream 2 stops": "dma2", "a DMA error": "err", "an overrun": "ovr", "the timer misses once": "tim",
        "DMA stream 0 misses once": "dma0",
    }.items():
        c = start()
        c.play(1500 + 137)
        check(c.par(), f"3 {name}: not on three ADCs before")
        if hit == "err":
            c.r[DMA2] = c.r.get(DMA2, 0) | 1 << 9      # TEIF1
            c.pending.add(56)
        elif hit == "ovr":
            c.r[0x40012200] |= 1 << 5
            c.pending.add(18)
        else:
            c.dead.add(hit)
        t0 = c.t
        if hit in ("adc1", "tim", "dma0"):
            # Once: the old chain needs these too
            for _ in range(20):
                c.play(5)
                if not c.par():
                    break
            c.dead.discard(hit)
        fr = c.r32(S["adc_frame_count"])
        while c.r32(S["adc_frame_count"]) < fr + 2 and c.t - t0 < 100_000 * MHZ:
            c.play(200)
        gap = (c.t - t0) / MHZ / 1000
        new_levels(c)
        c.play(3000)
        check(not c.par(), f"3 {name}: still on three ADCs")
        check(not c.wrong(), f"3 {name}: wrong keys {c.wrong()[:8]}")
        check(560 < c.frame_us() < 680, f"3 {name}: frame time")
        check(c.faults() == 1, f"3 {name}: faults {c.faults()}")
        check(gap < 50, f"3 {name}: {gap:.0f} ms without a frame")
        check(not c.problems, f"3 {name}: {c.problems[:3]}")
        print(f"3 {name}: ADC1 alone, every key right, fresh frames after {gap:.1f} ms, faults {c.faults()}")


if 4 in ONLY:
    # 4. a key pressed during the start check
    class Moving(Chip):
        def due(self):
            ms = self.t / MHZ / 1000
            self.level[20] = 2140 + int(min(800, max(0, (ms - 11) * 160)))
            super().due()


    c = Moving()
    assert c.main(S["analog_init"])
    check(c.par() and c.faults() == 0, "4 a key pressed at the start: not on three ADCs")
    print(f"4 a key pressed (5 ms, 800 counts) during the check: three ADCs {c.par()}, start {c.t / MHZ / 1000:.0f} ms, "
          f"faults {c.faults()}")

if 5 in ONLY:
    # 5. the real matrix on top (main loop: analog_task + matrix_scan, nothing else)
    c = start(noise={1: 1.0, 2: 1.0, 3: 1.0})
    assert c.main(S["matrix_init"], limit_us=2_000_000), "matrix_init never came back"
    c.main(S["matrix_scan"])


    def key(k, off, fmt):
        return struct.unpack_from(fmt, bytes(c.uc.mem_read(S["key_matrix"] + 10 * k, 10)), off)[0]


    rests = [key(k, 2, "<H") - c.level[k] for k in range(N_KEYS)]
    check(all(-8 <= r <= 2 for r in rests), f"5 rest values off {min(rests)} .. {max(rests)}")
    c.loop(20_000)                                 # (the keys' speed windows fill up: then they are quiet)
    t0, rest17 = c.t, c.level[17]
    c.busy = 0
    worked = c.loop(12_000)
    n_work = sum(worked.values())
    us = (c.t - t0) / MHZ
    check(not any(key(k, 6, "<B") for k in range(N_KEYS)), "5 a key moved at rest")
    c.level[17] = rest17 + 790                         # W to the bottom at once
    c.loop(3_000)
    deep = [k for k in range(N_KEYS) if key(k, 6, "<B") > 40]
    check(deep == [17], f"5 W down: keys {deep} read deep")
    check(c.par() and not c.problems, f"5 {c.problems[:3]}")
    print(f"5 with the real matrix_scan: rest right on every key, W down reads W alone ({key(17, 6, '<B')} of 255); "
          f"{n_work} frames worked in {us / 1000:.1f} ms = one every {us / max(1, n_work):.0f} us (keys read every "
          f"{good_frame:.0f} us)")


def state(c):
    """STATS [32..39] as the program gets them."""
    ctx = c.uc.context_save()
    c.uc.reg_write(UC_ARM_REG_R0, RAM + 0x18000)
    c.call("analog_scan_state")
    c.uc.context_restore(ctx)
    return list(c.uc.mem_read(RAM + 0x18000, 8))


if 6 in ONLY:
    WHY = {0: "ok", 1: "refused at the start", 2: "stopped", 3: "differs", 4: "crashed", 5: "wiring"}
    r = random.Random(9)

    def hammer(c, ms):
        """Keys going up and down (250 mm/s is 45 counts a scan) while it plays."""
        for _ in range(int(ms / 2)):
            for k in range(N_KEYS):
                c.level[k] = max(1200, min(3200, c.level[k] + r.randrange(-300, 301)))
            c.play(2000, task_us=300)

    c = start(offset={1: 0, 2: 6, 3: -7}, noise={1: 2.0, 2: 2.0, 3: 2.0})
    t0 = c.t
    hammer(c, 2000)
    st = state(c)
    print(f"6 two seconds of keys moving, ADCs 13 counts apart: {st}")
    check(c.par() and c.faults() == 0 and not c.problems, f"6 good ADCs: {c.par()} {c.faults()} {c.problems[:3]}")
    check(st[0] == st[1] == 2 and st[2] == 0 and st[3] >= 2 and st[4] <= 16 * 4 and st[5] == 10 and st[6] == 3,
          f"6 state {st}")
    for name, off, noise, most in (("ADC2 60 off", {2: 60}, {}, 1000), ("ADC3 400 off", {3: -400}, {}, 200),
                                   ("ADC2 wild (sigma 250)", {}, {2: 250.0}, 1000)):
        c = start(noise={1: 2.0, 2: 2.0, 3: 2.0})
        c.play(200_000, task_us=300)
        check(c.par(), f"6 {name}: not on three ADCs before")
        c.offset.update(off)
        c.noise.update(noise)
        t0 = c.t
        while c.par() and (c.t - t0) / MHZ / 1000 < most:
            c.play(20_000, task_us=300)
        ms = (c.t - t0) / MHZ / 1000
        st = state(c)
        check(not c.par() and st[0] == 1 and st[2] == 3 and st[6] == 1, f"6 {name}: {c.par()} {st}")
        c.noise.clear()
        new_levels(c)
        c.play(3000)
        check(not c.wrong(), f"6 {name}: wrong keys {c.wrong()[:8]}")
        check(not c.problems, f"6 {name}: {c.problems[:3]}")
        print(f"6 {name}: one ADC after {ms:.0f} ms ({WHY[st[2]]}, worst {st[4] / 4:g} counts), every key right")

if 7 in ONLY:
    TRY, CRASHED = 0x50415254, 0x50415243
    GUARD = 0x2001FFE8
    word = lambda c, v: (c.ram32(GUARD, v), c.ram32(GUARD + 4, ~v & 0xFFFFFFFF))   # noqa: E731
    c = start()
    check(c.r32(GUARD) == 0, "7 the guard word is left set after a good try")
    for name, v in (("a watchdog reset in the try", TRY), ("a crash in the try", CRASHED)):
        c = Chip()
        word(c, v)
        assert c.main(S["analog_init"])
        c.play(3000)
        st = state(c)
        check(not c.par() and st[2] == 4 and c.r32(GUARD) == CRASHED and not c.wrong(), f"7 {name}: {st}")
        print(f"7 {name}: the next start is on one ADC ({st})")
    # the fault handler: in the try a plain restart, else the updater as ever
    for v, flag in ((TRY, False), (0, True)):
        c = Chip()
        word(c, v)
        c.ram32(0x2001FFFC, 0)
        resets = []
        old_wr = c._wr
        c._wr = lambda a, sz, val: (resets.append(val), c.uc.emu_stop()) if a == 0xE000ED0C else old_wr(a, sz, val)
        c.uc.emu_start(S["HardFault_Handler"] | 1, RET, count=2000)
        check(bool(resets), "7 the fault handler does not reset")
        check((c.r32(0x2001FFFC) != 0) == flag, f"7 fault with guard {v:#x}: updater {c.r32(0x2001FFFC):#x}")
    print("7 a fault in the try restarts the keyboard, any other one opens the updater as before")

if FAILS:
    print(f"FAILED: {len(FAILS)}")
    raise SystemExit(1)
print(f"all ok: {old_frame or 0:.0f} -> {good_frame:.0f} us a scan")
