"""The Nations N32G43x for any_emu.py. Used by the tests of keyboards/soul-any-n32g43x."""
from __future__ import annotations

import any_emu as E

RCC, FMC, BKP, GPIOA, ADC1, DP = 0x40021000, 0x40022000, 0x40002850 + 60, 0x40010800, 0x40020800, 0x40001824
CFG, CSR = RCC + 4, RCC + 0x24
TOP = 0x20008000 - 4


class N32(E.Emu):
    FLASH_KB = 128
    RAM = [(0x20000000, 0x8000)]
    EXTRA = [(0x1FFFF7F0, bytes(range(12)))]
    hse = 0.0
    adc = staticmethod(lambda ch, e: 2048)

    def pll(self):
        c = self.shadow.get(CFG, 0)
        m = (c >> 18 & 15) | (c >> 27 & 1) << 4
        m = 16 if m == 15 else m + 1 if m > 15 else m + 2
        f = self.hse / (2 if c >> 17 & 1 else 1) if c >> 16 & 1 else 8e6 if self.shadow.get(RCC + 0x40, 0) & 1 else 16e6
        return f * m

    def usb(self):
        return self.pll() / [1.5, 1, 2, 3][self.shadow.get(CFG, 0) >> 22 & 3]

    def follows(self):
        return self.shadow.get(RCC + 0x30, 0) & 0x180 == 0x180

    def flash_open(self):
        return self.shadow.get(FMC + 0x10, 0x80) & 0x81 == 1

    def rd(self, a, v):
        if a == RCC:
            return v & ~0x02020002 | (v & 1) << 1 | (1 << 17 if v >> 16 & 1 and self.hse else 0) | (v >> 24 & 1) << 25
        if a == CFG:
            return v & ~0xC | (v & 3) << 2
        if a == 0xE0042000:
            return 0x30040000
        if a == FMC + 0xC:
            return v & ~1
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF == 0x10:
            g, r = a & ~0x3FF, 0
            mode, pull, odr = (self.shadow.get(g + x, 0) for x in (0, 0xC, 0x14))
            for p in range(16):
                r |= (odr >> p & 1 if mode >> 2 * p & 3 == 1 else int(pull >> 2 * p & 3 == 1)) << p
            return r
        if a == ADC1:
            return v | 0x20
        if a == ADC1 + 8:
            return v & ~4
        if a == ADC1 + 0x4C:
            return self.adc((self.shadow.get(ADC1 + 0x34, 0) & 31) - 1, self)
        if a == ADC1 + 0x58:
            return v | 0x20
        return v

    def wr(self, a, new, old):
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
        if a == CSR and new >> 24 & 1:
            new = 0
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF in (0x18, 0x28):
            g = a & ~0x3FF
            o = self.shadow.get(g + 0x14, 0)
            self.shadow[g + 0x14] = o & ~(new >> 16) | new & 0xFFFF if a & 0x3FF == 0x18 else o & ~new
            new = 0
        return new

    def keep(self):
        return [self.shadow.get(BKP + 4 * i, 0) for i in range(5)]
