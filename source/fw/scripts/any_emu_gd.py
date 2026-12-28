"""The GD32F303 for any_emu.py. Used by the tests of keyboards/soul-any-gd32f303."""
from __future__ import annotations

import struct

import any_emu as E

RCU, FMC, BKP, FWD, GPIOA, ADC0, CTC, USBD = 0x40021000, 0x40022000, 0x40006C00, 0x40003000, 0x40010800, 0x40012400, 0x4000C800, 0x40005C00
CFG0, CFG1, RSTSCK, ADDCTL = RCU + 4, RCU + 0x2C, RCU + 0x24, RCU + 0xC0
TOP = 0x2000C000 - 4


class GD(E.Emu):
    FLASH_KB = 256
    RAM = [(0x20000000, 0xC000)]
    EXTRA = [(0x1FFFF7E0, struct.pack("<HH", 256, 0xFFFF) + b"\xff" * 4 + bytes(range(12))),
             (0x1FFFE000, struct.pack("<II", 0x20001000, 0x1FFFE101))]
    hx, irc48, irc8 = 0.0, 1.02, 1.005     # crystal Hz (0: none), oscillator errors
    pull, dm_host = (15, 1), True          # the pin that lifts D+ and its level, None: always up
    adc = staticmethod(lambda ch, e: 2048)

    def __init__(self, *a, **k):
        self.t = self.cyc = self.top = 0.0
        super().__init__(*a, **k)

    def f48(self):
        return 48e6 * self.irc48 * (1 + 0.0012 * ((self.shadow.get(CTC, 0x2000) >> 8 & 63) - 32))

    def pll(self):
        c = self.shadow.get(CFG0, 0)
        m = (c >> 18 & 15) | (c >> 27 & 1) << 4 | (c >> 30 & 1) << 5
        m += 2 if m <= 14 else 1
        if not c >> 16 & 1:
            f = 4e6 * self.irc8
        else:
            f = (self.f48() if self.shadow.get(CFG1, 0) >> 30 & 1 else self.hx) / (2 if c >> 17 & 1 else 1)
        return f * m

    def sysclk(self):
        return self.pll() if self.shadow.get(CFG0, 0) & 3 == 2 else 8e6 * self.irc8

    def usb(self):
        c = self.shadow.get(CFG0, 0)
        return self.pll() / [1.5, 1, 2.5, 2, 3, 3.5, 4, 4][(c >> 22 & 3) | (c >> 31) << 2]

    def spend(self, n):
        f = self.sysclk()
        self.top = max(self.top, f)
        self.cyc += n
        self.t += n / f

    def cycles(self):
        self.spend(30)
        return int(self.cyc) & 0xFFFFFFFF

    def flash_open(self):
        return self.shadow.get(FMC + 0x10, 0x80) & 0x81 == 1

    def level(self, g, p):
        """-> what the pin's own cell drives (1, 0) or pulls (0.6, 0.4), None: floating"""
        c = self.shadow.get(g + 4 * (p // 8), 0x44444444) >> 4 * (p % 8) & 15
        odr = self.shadow.get(g + 0xC, 0) >> p & 1
        if c & 3:
            return odr
        return (0.6 if odr else 0.4) if c == 8 else None

    def rd(self, a, v):
        self.spend(12)
        if a == RCU:
            return v & ~0x02020002 | (v & 1) << 1 | (1 << 17 if v >> 16 & 1 and self.hx else 0) | (v >> 24 & 1) << 25
        if a == CFG0:
            return v & ~0xC | (v & 3) << 2
        if a == ADDCTL:
            return v & ~(1 << 17) | (v >> 16 & 1) << 17
        if a == 0x40007004:
            return 0x34000
        if a == FMC + 0xC:
            return v & ~1
        if a == USBD + 0x48:
            return int(self.t * 1000) & 0x7FF
        if a in (USBD + 0x40,):
            return v
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF == 8:
            g, r = a & ~0x3FF, 0
            for p in range(16):
                lv = self.level(g, p)
                if g == GPIOA and p == 12 and lv not in (0, 1):
                    lv = 0
                    if self.pull is None:
                        lv = 1
                    elif isinstance(self.pull, tuple) and self.level(GPIOA + 0x400 * (self.pull[0] // 16), self.pull[0] % 16) == self.pull[1]:
                        lv = 1
                r |= (lv is not None and lv > 0.5) << p
            return r
        if a == ADC0:
            return v | 2
        if a == ADC0 + 0x4C:
            return self.adc(self.shadow.get(ADC0 + 0x34, 0) & 31, self)
        if a == ADC0 + 8:
            return v & ~0xC
        return v

    def wr(self, a, new, old):
        self.spend(12)
        if BKP <= a < BKP + 0x100:
            return new & 0xFFFF
        if a == FMC + 4:
            self.keys = (getattr(self, "keys", []) + [new])[-2:]
            if self.keys == [0x45670123, 0xCDEF89AB]:
                self.shadow[FMC + 0x10] = self.shadow.get(FMC + 0x10, 0x80) & ~0x80
        if a == FMC + 0x10 and new >> 6 & 1 and new & 2:
            if old & 0x80:
                self.log.append(("bad-write", 0))
            else:
                self.erase(self.shadow.get(FMC + 0x14, 0) & ~2047, 2048)
            new &= ~0x40
        if a == FMC + 0xC:
            new = old & ~new
        if a == RSTSCK and new >> 24 & 1:
            new = 0
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF in (0x10, 0x14):
            g = a & ~0x3FF
            o = self.shadow.get(g + 0xC, 0)
            self.shadow[g + 0xC] = (o | new & 0xFFFF) & ~(new >> 16 & ~new & 0xFFFF) if a & 0x3FF == 0x10 else o & ~new
            new = 0
        return new

    def keep(self):
        r = [self.shadow.get(BKP + 0x40 + 22 * 4 + 4 * i, 0) for i in range(10)]
        return [r[2 * i] | r[2 * i + 1] << 16 for i in range(5)]
