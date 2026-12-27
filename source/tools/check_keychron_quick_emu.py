#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""The Keychron HE builds' shorter scan times (analog_quick.h) in Unicorn.

    python3 tools/check_keychron_quick_emu.py build/keychron-q1he-ansi/firmware.elf [only=1,2]

The real interrupt handlers run at the times the hardware would raise them, on
a model of ADC1, its DMA stream, TIM10, the 74HC164 and of the wires: after a
column change a row's level goes from the old key's to the new one's with a
time constant, and the ADC keeps a part of the conversion before.

1 a board that settles fast: the shortest times, every key right, scan time,
  processor time, the real matrix_scan on top keeps up with every scan
2 boards that settle more slowly: the shortest times that read right, or the
  maker's; sensors that come up from 0 V in every column; a noisy quick scan
3 while it plays: keys moving for 3 s keep the quick scan; a board that goes
  slow with a key held is caught; a lost interrupt or overrun starts it again
  with the maker's times
4 "always reading" (MATRIX_LIVE, analog_live.h): how often a held and a moving
  key are read and how long a scan takes then, every live reading its own key,
  the 1 of the 74HC164 back where the scan goes on; strokes for 1.5 s without a
  fault; live readings that are wrong (and only those) are given up and the
  scan goes on; a lost interrupt or reading during one
5 the pace (analog_quick_pace): with the real matrix_scan, a key held and read
  live, how long a column waits for the main loop, also on a chip that needs
  half as long again for each instruction: it must not fall a scan behind

It says nothing about what a real board needs. That is what the keyboard's
own check is for.
"""
import json
import math
import random
import shutil
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "fw" / "keyboards" / "mad60he" / "tests"))
import hmk_emu  # noqa: E402

hmk_emu.BASE = 0x08000000
from hmk_emu import RAM, RAM_SIZE  # noqa: E402
from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc  # noqa: E402
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_PRIMASK, UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R1,  # noqa: E402
                               UC_ARM_REG_SP)

RET = 0x080FFFF0
ELF = Path(sys.argv[1])
ONLY = {int(x) for a in sys.argv[2:] if a.startswith("only=") for x in a[5:].split(",")} or {1, 2, 3, 4, 5}
CPI, MHZ = 1.25, 72
ADC1, CCR, DMA2, TIM10 = 0x40012000, 0x40012304, 0x40026400, 0x40014400
S0CR = DMA2 + 0x10
SMP = [3, 15, 28, 56, 84, 112, 144, 480]
CH = {f"A{i}": i for i in range(8)} | {"B0": 8, "B1": 9} | {f"C{i}": 10 + i for i in range(6)}
IRQ = {18: "ADC_IRQHandler", 25: "TIM1_UP_TIM10_IRQHandler", 56: "DMA2_Stream0_IRQHandler"}

kj = json.loads((ROOT / "fw" / "keyboards" / ELF.parent.name / "keyboard.json").read_text())
mux = kj["analog"]["mux"]
ROW_OF = {CH[p]: r for r, p in enumerate(mux["input"])}
MATRIX, SR = mux["matrix"], mux["shift_register"]
N_COLS = SR["columns"]
KNOB = [d["key"] for d in (kj["analog"].get("digital") or {}).get("keys", [])]
N_KEYS = kj["keyboard"]["num_keys"]
line = lambda p: (0x40020000 + 0x400 * "ABCDE".index(p[0]), int(p[1:]))
DS, CP, MR = line(SR["ds"]), line(SR["cp"]), line(SR["mr"])
# (the knob's button is not pressed: its pin is pulled up)
KNOB_UP = {}
for d in (kj["analog"].get("digital") or {}).get("keys", []):
    if d.get("active_low", True):
        KNOB_UP[line(d["pin"])[0] + 0x10] = KNOB_UP.get(line(d["pin"])[0] + 0x10, 0) | 1 << line(d["pin"])[1]
KEYS = [k for k in range(N_KEYS) if k not in KNOB]

if not (ELF.parent / "raw.bin").exists():
    shutil.copy(ELF.parent / "firmware.bin", ELF.parent / "raw.bin")
boot = hmk_emu.Board(ELF)
S = boot.syms
boot.stop.add(S["analog_init"])
boot.run(count=30_000_000)
assert boot.reg(UC_ARM_REG_PC) == S["analog_init"]
SNAP = (bytes(boot.uc.mem_read(RAM, RAM_SIZE)), dict(boot.shadow), boot.reg(UC_ARM_REG_SP),
        bytes(boot.uc.mem_read(0x08000000, 0x100000)))


class Chip:
    def __init__(self, tau=1.0, carry=0.0, zero=False, noise=1.0, quick_noise=1.0, seed=1, spread=60):
        self.tau, self.carry, self.zero = tau, carry, zero       # us, part, columns come up from 0 V
        self.noise, self.quick_noise = noise, quick_noise
        self.rng = random.Random(seed)
        self.level = [2100 + self.rng.randrange(-spread, spread + 1) for _ in range(N_KEYS)]
        ram, shadow, sp, flash = SNAP
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(0x08000000, 0x100000)
        uc.mem_write(0x08000000, flash)
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, ram)
        uc.mem_map(0x1FFF0000, 0x10000)
        self.r = dict(shadow)
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(b + o, s), None,
                        lambda u, o, s, v, d, b=b: self._wr(b + o, s, v), None)
        uc.reg_write(UC_ARM_REG_SP, sp)
        self.t, self.n, self.seq, self.req = 0.0, 0, None, False
        self.tim_at, self.pending, self.full = None, set(), 0
        self.q, self.lev = [0] * 32, {DS: 0, CP: 0, MR: 0}
        self.col, self.col_t = None, 0.0
        self.was = [0.0] * len(ROW_OF)                           # each row's level when the column changed
        self.last, self.dead, self.counting = 2100.0, set(), {}
        self.isr, self.problems, self.settles = {}, [], []
        self.passes = 0
        self.live_heads, self.live_now = 0, False
        self.live_wrong, self.live_seen, self.live_dead = 0.0, [], None
        uc.hook_add(UC_HOOK_CODE, self._tick)

    def _tick(self, uc, addr, size, d):
        self.n += 1
        if addr in self.counting:
            self.counting[addr] += 1

    def now(self):
        return self.t + self.n * CPI

    # the wires

    def target(self, row, col):
        if col is None:
            return 0.0
        k = MATRIX[row][col]
        return float(self.level[k - 1]) if k else 2100.0

    def wire(self, row, t):
        past = max(0.0, (t - self.col_t) / MHZ)
        to = self.target(row, self.col)
        return to + (self.was[row] - to) * math.exp(-past / self.tau)

    def _shift(self, ln, val):
        old = self.lev[ln]
        self.lev[ln] = val
        before = self._out()
        if ln == MR and not val:
            self.q = [0] * 32
        if ln == CP and not old and val and self.lev[MR]:
            self.q = [self.lev[DS]] + self.q[:-1]
        if self._out() != before:
            t = self.now()
            self.was = [0.0 if self.zero else self.wire(r, t) for r in range(len(ROW_OF))]
            self.col, self.col_t = self._out(), t

    def _out(self):
        up = [i - SR["start_index"] for i, b in enumerate(self.q) if b]
        if len(up) > 1:
            self.problems.append(f"columns {up} at once")
        return up[0] if up and 0 <= up[0] < N_COLS else None

    # registers

    def _rd(self, a, sz):
        w = a & ~3
        v = int(self.now()) & 0xFFFFFFFF if w == 0xE0001004 else self.r.get(w, 0)
        v |= KNOB_UP.get(w, 0)
        if w == ADC1 + 0x4C:
            self.r[ADC1] = self.r.get(ADC1, 0) & ~2
        return (v >> 8 * (a & 3)) & ((1 << 8 * sz) - 1)

    def _wr(self, a, sz, v):
        w, sh = a & ~3, 8 * (a & 3)
        mask = ((1 << 8 * sz) - 1) << sh
        old = self.r.get(w, 0)
        new = (old & ~mask) | ((v << sh) & mask)
        if 0x40020000 <= w < 0x40022400 and w & 0x3FF == 0x18:
            self.r[w - 4] = (self.r.get(w - 4, 0) | new & 0xFFFF) & ~(new >> 16)
            for ln in (DS, CP, MR):
                if ln[0] == w - 0x18 and new & (0x10001 << ln[1]):
                    self._shift(ln, 1 if new >> ln[1] & 1 else 0)
            return
        if w in (CCR, ADC1 + 0x0C, ADC1 + 0x10, ADC1 + 0x2C, ADC1 + 0x34) and new != old and self.seq:
            self.problems.append(f"{w:#x} changed while converting")
        if w == ADC1:
            new = old & new
        if w == ADC1 + 8:
            self.r[w] = new & ~(1 << 30)
            if not new & 1:
                self.seq = None
            if not new & (1 << 8):
                self.req = False
            elif not old & (1 << 8):
                self.req = True
            if new & (1 << 30):
                if self.seq:
                    self.problems.append("ADC started while converting")
                self._start()
            return
        if w == DMA2 + 8:
            self.r[DMA2] = self.r.get(DMA2, 0) & ~new
            return
        if w == TIM10 + 0x10:
            new = old & new
        self.r[w] = new
        if w == S0CR and new & 1 and not old & 1:
            self.full = self.r.get(w + 4, 0)
        if w == TIM10:
            if new & 1 and not old & 1:
                self._tim_run()
            elif not new & 1:
                self.tim_at = None
        elif w == TIM10 + 0x24 and self.r.get(TIM10, 0) & 1:
            self._tim_run()
        elif w in (0xE000E100, 0xE000E104):
            self.r[w] = old | new

    def _tim_run(self):
        if "tim" in self.dead:
            self.dead.discard("tim")
            self.tim_at = None
        else:
            self.tim_at = self.now() + self.r.get(TIM10 + 0x2C, 0) + 1 - self.r.get(TIM10 + 0x24, 0)
        self.r[TIM10 + 0x24] = 0

    def _start(self):
        div = 2 * (self.r.get(CCR, 0) >> 16 & 3) + 2
        n = (self.r.get(ADC1 + 0x2C, 0) >> 20 & 15) + 1
        t, self.seq = self.now(), []
        self.settles.append((t - self.col_t) / MHZ)
        self.quick_now = div == 4
        self.live_now = "adc_live_now" in S and self.uc.mem_read(S["adc_live_now"], 1)[0] == 1
        if self.live_now and self.live_dead == "dma":
            self.live_dead = None
            self.dead.add("dma")
        for i in range(n):
            ch = self.r.get(ADC1 + (0x34 if i < 6 else 0x30), 0) >> 5 * (i % 6) & 31
            smp = SMP[self.r.get(ADC1 + 0x10, 0) >> 3 * ch & 7] if ch < 10 else \
                SMP[self.r.get(ADC1 + 0x0C, 0) >> 3 * (ch - 10) & 7]
            self.seq.append((t + smp * div, t + (smp + 12) * div, ch))
            t += (smp + 12) * div

    def _converted(self):
        at, _, ch = self.seq.pop(0)
        v = self.wire(ROW_OF[ch], at)
        if self.live_now:
            v += self.live_wrong
        v += (self.last - v) * self.carry * (3.0 if self.quick_now else 0.1)
        self.last = v
        v += self.rng.gauss(0, self.quick_noise if self.quick_now else self.noise)
        v = max(0, min(4095, round(v)))
        if not self.seq:
            self.seq = None
        a = S0CR
        if self.r.get(ADC1 + 8, 0) & (1 << 8) and self.req and self.r.get(a, 0) & 1 and "dma" not in self.dead:
            left = self.r[a + 4]
            self.uc.mem_write(self.r[a + 12] + 2 * (self.full - left), struct.pack("<H", v))
            self.r[a + 4] = left - 1
            if left == 1:
                self.r[a + 4] = self.full
                self.req = False
                self.r[DMA2] = self.r.get(DMA2, 0) | 1 << 5
                self.pending.add(56)
            return
        self.dead.discard("dma")
        self.r[ADC1] = self.r.get(ADC1, 0) | 1 << 5
        self.seq = None
        if self.r.get(ADC1 + 4, 0) & (1 << 26):
            self.pending.add(18)

    # time

    def next_event(self):
        ts = ([self.seq[0][1]] if self.seq else []) + ([self.tim_at] if self.tim_at is not None else [])
        return min(ts) if ts else None

    def due(self):
        while True:
            if self.seq and self.seq[0][1] <= self.t:
                self._converted()
            elif self.tim_at is not None and self.tim_at <= self.t:
                self.tim_at += self.r.get(TIM10 + 0x2C, 0) + 1
                self.r[TIM10 + 0x10] = self.r.get(TIM10 + 0x10, 0) | 1
                if self.r.get(TIM10 + 0x0C, 0) & 1:
                    self.pending.add(25)
            else:
                return

    def irqs(self):
        while self.pending and not self.uc.reg_read(UC_ARM_REG_PRIMASK) & 1:
            irq = min(self.pending)
            self.pending.discard(irq)
            ctx = self.uc.context_save()
            self.t += 12
            self.call(IRQ[irq], keep_sp=True)
            self.t += 12
            self.uc.context_restore(ctx)
            if irq == 56 and "adc_live_head" in S and self.r32(S["adc_live_head"]) != self.live_heads:
                self.live_in()
            if irq == 25 and self.r.get(TIM10 + 0x10, 0) & self.r.get(TIM10 + 0x0C, 0) & 1:
                self.pending.add(25)

    def call(self, name, keep_sp=False):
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

    def ram32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v))

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    def live_in(self):
        """A live reading is out: (when, key, counts from its real level)."""
        at = S["adc_live_ring"] + 16 * (self.live_heads % 4)
        self.live_heads += 1
        n = self.uc.mem_read(at + 4, 1)[0]
        keys = self.uc.mem_read(at + 5, 3)
        raw = struct.unpack("<3H", bytes(self.uc.mem_read(at + 8, 6)))
        for i in range(n):
            self.live_seen.append((self.t / MHZ, keys[i], (65520 - raw[i]) / 16 - self.level[keys[i]]))

    def live(self, keys, fast=0, every=2):
        a = RAM + 0x18000
        self.uc.mem_write(a, bytes(keys) + bytes(8))
        ctx = self.uc.context_save()
        self.uc.reg_write(UC_ARM_REG_R0, fast)
        self.call("analog_live_fast", keep_sp=True)
        self.uc.reg_write(UC_ARM_REG_R0, a)
        self.uc.reg_write(UC_ARM_REG_R1, len(keys))
        self.uc.reg_write(UC_ARM_REG_R2, every)
        self.call("analog_live_set", keep_sp=True)
        self.uc.context_restore(ctx)
        self.live_seen = []

    def tick(self):
        self.ram32(S["uwTick"], int(self.t / MHZ / 1000))

    def main(self, name, limit_ms=2000):
        """Code that waits for the interrupts: 100 instructions, then the next event."""
        uc, pc, t0 = self.uc, S[name] | 1, self.t
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        while (self.t - t0) / MHZ < limit_ms * 1000:
            self.tick()
            self.n = 0
            uc.emu_start(pc, RET, count=100)
            self.t += self.n * CPI
            self.n = 0
            if uc.reg_read(UC_ARM_REG_PC) & ~1 == RET:
                return
            ev = self.next_event()
            self.t = max(self.t, min(ev, self.t + 100 * MHZ) if ev else self.t + 100 * MHZ)
            self.due()
            self.irqs()
            pc = uc.reg_read(UC_ARM_REG_PC) | 1
        raise AssertionError(f"{name} never ended")

    def play(self, ms, step=None):
        """The interrupts, with analog_task every 200 us and step(self) every ms."""
        end, task, beat = self.t + ms * 1000 * MHZ, self.t, self.t
        while self.t < end:
            ev = self.next_event()
            self.t = max(self.t, min(x for x in (ev, task, end) if x is not None))
            self.due()
            self.irqs()
            if step and self.t >= beat:
                step(self)
                beat += 1000 * MHZ
            if self.t >= task:
                self.tick()
                ctx = self.uc.context_save()
                self.call("analog_task")
                self.uc.context_restore(ctx)
                self.irqs()
                task = self.t + 200 * MHZ

    def loop(self, ms):
        """analog_task + matrix_scan, every instruction timed. Frames worked on."""
        uc, end = self.uc, self.t + ms * 1000 * MHZ
        self.counting = {S["soul_stats_frame"]: 0}
        while self.t < end:
            self.passes += 1
            self.tick()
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
                    done = uc.reg_read(UC_ARM_REG_PC) & ~1 == RET
                    if ev and self.t + CPI > ev:
                        self.t = max(self.t, ev)
                    self.due()
                    self.irqs()
                    pc = uc.reg_read(UC_ARM_REG_PC) | 1
                    if done:
                        break
        n = self.counting[S["soul_stats_frame"]]
        self.counting = {}
        return n

    def waits(self, ms):
        """loop(), and how long each column waited for the matrix, us."""
        out, last = [], [None]

        def look(uc, addr, size, d):
            seen = [self.r32(S["col_seen"] + 4 * i) for i in range(N_COLS)]
            for i in range(N_COLS):
                if last[0] and seen[i] != last[0][i]:
                    out.append((int(self.now()) - self.r32(S["adc_column_cycles"] + 4 * i) & 0xFFFFFFFF) / MHZ)
            last[0] = seen

        h = self.uc.hook_add(UC_HOOK_CODE, look, begin=S["matrix_scan_keys"] & ~1, end=S["matrix_scan_keys"] & ~1)
        self.loop(ms)
        self.uc.hook_del(h)
        return sorted(out)

    def state(self):
        a = RAM + 0x18000                                        # past the chip's 64 KB: free
        self.uc.mem_write(a, bytes(8))
        self.uc.reg_write(UC_ARM_REG_R0, a)
        ctx = self.uc.context_save()
        self.call("analog_scan_state", keep_sp=True)
        self.uc.context_restore(ctx)
        return list(self.uc.mem_read(a, 8))

    def off(self):
        """The furthest a key reads from its real level."""
        v = struct.unpack(f"<{N_KEYS}H", bytes(self.uc.mem_read(S["adc_values"], 2 * N_KEYS)))
        return max(abs(v[k] - self.level[k]) for k in KEYS)

    def frames(self):
        return self.r32(S["adc_frame_count"])


def start(**kw):
    c = Chip(**kw)
    c.main("analog_init")
    assert not c.problems, c.problems[:4]
    return c


def scan_us(c, ms=20):
    """From the end of one scan to that of another: whole scans only (over 20
    ms one more or less made 17 us on the Q6)"""
    def end():
        f = c.frames()
        while c.frames() == f:
            c.play(0.005)
        return c.frames(), c.t
    f0, t0 = end()
    c.play(ms)
    f, t = end()
    return (t - t0) / MHZ / (f - f0)


name = ELF.parent.name
if 1 in ONLY:
    c = start(tau=1.0)
    boot_ms = c.t / MHZ / 1000
    st = c.state()
    assert st[0] == 4 and st[5] == 12 and st[2] == 0, st
    c.isr.clear()
    us = scan_us(c)
    busy = sum(sum(v) for v in c.isr.values() if v) * CPI / MHZ / 20000
    assert c.off() <= 6, c.off()
    assert not c.problems, c.problems[:4]
    print(f"1 {name}: settles in {st[5]} us, start check over after {boot_ms:.0f} ms, {us:.0f} us a scan, "
          f"{1e6 / us:.0f} scans/s, {len(KEYS) * 1e6 / us:.0f} key readings/s, interrupts {100 * busy:.0f} % of the "
          f"processor, every key within {c.off()} counts")
    slow = start(tau=60.0)
    st = slow.state()
    assert st[0] == 1 and st[5] == 40 and st[2] == 1, st
    us0 = scan_us(slow)
    print(f"  (the maker's times: {us0:.0f} us a scan, {len(KEYS) * 1e6 / us0:.0f} key readings/s)")
    c.main("matrix_init")
    c.loop(10)
    f0, p0, t0 = c.frames(), c.passes, c.t
    n = c.loop(60)
    f, dt = c.frames() - f0, (c.t - t0) / MHZ
    print(f"  with the real matrix_scan: {n} of {f} scans worked on, one every {dt / n:.0f} us, "
          f"{(c.passes - p0) / dt * 1000:.0f} loops a ms")
    assert n >= f - 1, (n, f)
    assert not c.problems, c.problems[:4]

if 2 in ONLY:
    for what, kw, want in (
            ("wires settle with 4.2 us", dict(tau=4.2), 20),
            ("wires settle with 6.5 us", dict(tau=6.5), 30),
            # (no better and no worse than the maker's own 40 us)
            ("wires settle with 12 us", dict(tau=12.0), 40),
            ("wires settle with 60 us", dict(tau=60.0), 0),
            ("sensors come up from 0 V with 3.2 us", dict(tau=3.2, zero=True), 20),
            ("the ADC keeps 6 % of the key before", dict(carry=0.02), 0),
            ("quick readings much noisier", dict(quick_noise=9.0), 0)):
        c = start(**kw)
        c.play(5)
        st = c.state()
        assert st[5] == (want or 40) and st[0] == (4 if want else 1), (what, st)
        assert c.off() <= (6 if want and kw.get('tau', 1) < 10 else 80 if kw.get('tau', 1) < 60 else 4096), (what, c.off())
        assert not c.problems, (what, c.problems[:4])
        print(f"2 {what}: {st[5]} us ({'quick' if want else "the maker's times"}), keys within {c.off()} counts")

if 3 in ONLY:
    c = start(tau=1.0)
    down = {}

    def fingers(c):
        for k in list(down):
            down[k] -= 1
            c.level[k] = c.level[k] + (25 if down[k] >= 60 and down[k] < 90 else -25 if down[k] < 30 else 0)
            if not down[k]:
                del down[k]
        if len(down) < 4 and c.rng.random() < 0.05:
            down.setdefault(c.rng.choice(KEYS), 90)

    c.play(3000, fingers)
    st = c.state()
    assert st[0] == 4 and st[2] == 0 and st[3] >= 1, st
    print(f"3 keys moving for 3 s: still quick, {st[3]} rounds of the check, worst difference {st[4] / 4} counts")
    # The board gets slow (cold, damp, a worn sensor), a key held next to others
    c.play(150)
    held = next(k for r in range(len(MATRIX)) for k in (MATRIX[r][3],) if k and MATRIX[r][4])
    c.level[held - 1] += 800
    c.tau = 6.0
    t0 = c.t
    for _ in range(400):
        c.play(10)
        if c.state()[0] == 1:
            break
    st = c.state()
    assert st[0] == 1 and st[2] == 3 and st[5] == 40, st
    c.play(20)
    assert c.off() <= 6, c.off()
    print(f"3 it goes slow while a key is held: the maker's times after {(c.t - t0) / MHZ / 1000 - 20:.0f} ms, every key right")
    for what in ("tim", "dma"):
        c = start(tau=1.0)
        c.play(30)
        c.dead.add(what)
        c.play(60)
        st = c.state()
        f0 = c.frames()
        c.play(20)
        assert st[0] == 1 and st[2] == 2 and c.frames() - f0 > 5 and c.off() <= 6, (what, st, c.off())
        print(f"3 {'a settle interrupt' if what == 'tim' else 'a reading'} lost: goes on with the maker's times, every key right")
if 4 in ONLY and "adc_live_n" not in S:
    print("4 (no live readings in this build)")
elif 4 in ONLY:
    at = lambda r, c: MATRIX[r][c] and MATRIX[r][c] - 1
    full = [c for c in range(N_COLS) if all(MATRIX[r][c] and MATRIX[r][c] - 1 not in KNOB for r in (0, 1, 2))]
    first, mid, late = full[0], full[len(full) // 2], full[-1]
    c = start(tau=1.0, zero=True)
    idle = scan_us(c)

    def reads(what, keys, fast, every, ms=30):
        c.live(keys, fast, every)
        c.settles = []
        us = scan_us(c, ms)
        seen = {k: [x for x in c.live_seen if x[1] == k] for k in keys}
        for k in keys:
            assert seen[k], (what, k, "never read")
            assert max(abs(x[2]) for x in seen[k]) <= 5, (what, k, seen[k][:5])
        assert c.off() <= 6 and not c.problems, (what, c.off(), c.problems[:4])
        assert min(c.settles) >= 12, (what, min(c.settles))
        gap = [ms * 1000 / len(seen[k]) for k in keys]
        print(f"4 {what}: read every {min(gap):.0f}{f' to {max(gap):.0f}' if max(gap) > min(gap) + 1 else ''} us, "
              f"a scan {us:.0f} us (nothing live: {idle:.0f}), settled {min(c.settles):.1f} us or more")

    reads("one key held", [at(1, mid)], 0, 8)
    reads("one key moving", [at(1, mid)], 1, 2)
    reads("the first column", [at(1, first)], 1, 2)
    reads("the last full column", [at(1, late)], 1, 2)
    reads("three held in a column", [at(0, mid), at(1, mid), at(2, mid)], 0, 8)
    reads("one moving, two held elsewhere", [at(2, mid), at(1, first), at(2, late)], 1, 2)
    assert c.state()[7] == 0, c.state()
    c.live([])
    assert abs(scan_us(c, 60) - idle) < 6

    # strokes: 0.25 mm/ms at most, a live key read against its own column
    path = {}

    def play_live(c):
        for k in list(path):
            path[k] -= 1
            c.level[k] += 60 if 30 <= path[k] < 45 else -60 if path[k] < 15 else 0
            if not path[k]:
                del path[k]
        if len(path) < 2 and c.rng.random() < 0.2:
            path.setdefault(c.rng.choice([at(1, first), at(2, mid), at(1, late), at(0, mid)]), 45)
        c.live(sorted(path), len(path), 2)

    c = start(tau=1.0, noise=2.0, quick_noise=2.0)
    c.play(1500, play_live)
    st = c.state()
    assert st[0] == 4 and st[7] == 0, st
    print(f"4 strokes of 900 counts in 15 ms for 1.5 s: live readings stay, quick scan stays")
    path.clear()
    for wrong in (20.0, 60.0):
        c = start(tau=1.0)
        c.live([at(1, mid)], 0, 8)
        c.live_wrong = wrong
        t0 = c.t
        while not c.state()[7] and c.t - t0 < 200000 * MHZ:
            c.play(1)
        st, took = c.state(), (c.t - t0) / MHZ / 1000
        c.play(5)
        c.live_seen = []
        c.live([at(1, mid)], 0, 8)
        c.play(10)
        assert st[7] == 3 and st[0] == 4 and not c.live_seen and c.off() <= 6 and not c.problems, (st, c.off())
        print(f"4 live readings {wrong:.0f} counts off: given up after {took:.0f} ms, the scan goes on, every key right")
    for what in ("dma", "tim"):
        c = start(tau=1.0)
        c.live([at(1, late)], 1, 2)
        c.play(10)
        if what == "dma":
            c.live_dead = "dma"
        else:
            while not c.uc.mem_read(S["adc_live_now"], 1)[0]:
                c.play(0.005)
            c.tim_at = None
        c.play(60)
        st = c.state()
        f0 = c.frames()
        c.live([at(1, late)], 1, 2)
        c.play(20)
        assert st[0] == 1 and st[2] == 2 and c.frames() - f0 > 5 and c.off() <= 6 and not c.live_seen, (what, st, c.off())
        print(f"4 {'a reading' if what == 'dma' else 'a settle interrupt'} lost in a live reading: "
              f"the maker's times, no live readings, every key right")
if 5 in ONLY and "analog_column_worked" in S:
    for CPI in (1.25, 1.9):
        c = start(tau=1.0, spread=30)
        c.main("matrix_init")
        c.loop(20)
        c.level[MATRIX[2][N_COLS // 2] - 1] -= 900
        c.loop(10)
        f0, t0 = c.frames(), c.t
        w = c.waits(12)
        us = (c.t - t0) / MHZ / (c.frames() - f0)
        print(f"5 {CPI} cycles an instruction, a key held: a column waits {sum(w) / len(w):.0f} us, 95 % under "
              f"{w[len(w) * 95 // 100]:.0f}, {w[-1]:.0f} at most; a scan {us:.0f} us")
        assert w[len(w) * 95 // 100] < 150 and w[-1] < us / 2 and not c.problems, (w[-5:], us)
print("all ok")
