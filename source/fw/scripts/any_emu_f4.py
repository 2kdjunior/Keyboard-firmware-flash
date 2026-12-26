"""The STM32F4 class for any_emu.py: clocks with a real crystal behind them
(so a wrong guess shows as a wrong USB clock), TIM11's capture, the watchdog's
slow register updates, flash sectors, pins, ADC1. Used by the tests of
keyboards/soul-any-stm32f405 and -stm32f401."""
from __future__ import annotations

import struct

import any_emu as E

RCC, PWR, FLC, IWDG, TIM11, ADC1, GPIOA = 0x40023800, 0x40007000, 0x40023C00, 0x40003000, 0x40014800, 0x40012000, 0x40020000
BKP = 0x40002850 + 15 * 4
ROM = 0x1FFF0100
SECTORS = [16] * 4 + [64] + [128] * 7
LSI = 31_400.0


class F4(E.Emu):
    FLASH_KB = 512
    EXTRA = [(0x1FFF7A10, bytes(range(12)) + b"\0" * 6 + struct.pack("<H", 512)),
             (0x1FFF0000, struct.pack("<II", 0x20001000, ROM | 1))]
    hse = 8e6            # the crystal on the board, 0: none
    tim11 = True         # this chip has the crystal on TIM11's input
    max_core = 168e6
    adc = staticmethod(lambda ch, e: 2048)

    def __init__(self, *a, **k):
        self.t, self.cyc, self.busy, self.low = 0.0, 0.0, 0.0, {}
        self.top = 0.0   # fastest the core ever ran
        super().__init__(*a, **k)

    # --- clocks
    def vco_in(self):
        p = self.shadow.get(RCC + 4, 0)
        return (self.hse if p >> 22 & 1 else 16e6) / max(p & 63, 1), p

    def pll(self):
        f, p = self.vco_in()
        return f * (p >> 6 & 511), p

    def sysclk(self):
        sw = self.shadow.get(RCC + 8, 0) & 3
        if sw == 0:
            return 16e6
        if sw == 1:
            return self.hse
        v, p = self.pll()
        return v / (2 * (p >> 16 & 3) + 2)

    def usb_clock(self):
        v, p = self.pll()
        return v / max(p >> 24 & 15, 1)

    def spend(self, n):
        f = self.sysclk()
        self.top = max(self.top, f)
        self.cyc += n
        self.t += n / f

    def cycles(self):
        self.spend(200)
        return int(self.cyc) & 0xFFFFFFFF

    def flash_open(self):
        return self.shadow.get(FLC + 0x10, 1 << 31) & 0x80000001 == 1

    def sector(self, n):
        a = self.FLASH + sum(SECTORS[:n]) * 1024
        return a, SECTORS[n] * 1024

    def rd(self, a, v):
        self.spend(12)
        if a == RCC:
            v &= ~((1 << 1) | (1 << 17) | (1 << 25))
            f, _ = self.vco_in()
            return v | (v & 1) << 1 | (1 << 17 if v >> 16 & 1 and self.hse else 0) | \
                (1 << 25 if v >> 24 & 1 and 0.95e6 <= f <= 2.1e6 else 0)
        if a == RCC + 8:
            return v & ~0xC | (v & 3) << 2
        if a == IWDG + 0xC:
            return 3 if self.t < self.busy else 0
        if a == TIM11 + 0x10:
            return self.capture()
        if a == TIM11 + 0x34:
            self.shadow[TIM11 + 0x10] = 0
            return self.ccr
        if a in (0x40040010, 0x50000010):
            return v & ~0x31 | 0x80000000
        if a in (0x4004003C, 0x5000003C) or a in (0x40040040, 0x50000040):
            return 0x4F54281A if a & 0xFF == 0x40 else v    # GSNPSID 2.81a
        if a == FLC + 0xC:
            return v & ~(1 << 16)
        if GPIOA <= a < GPIOA + 0x2400 and a & 0x3FF == 0x10:
            g = a & ~0x3FF
            mode, pull, odr = (self.shadow.get(g + x, 0) for x in (0, 0xC, 0x14))
            r = 0
            for p in range(16):
                m = mode >> 2 * p & 3
                lv = odr >> p & 1 if m == 1 else int(pull >> 2 * p & 3 == 1)
                if m != 1 and self.low.get(g, 0) >> p & 1:
                    lv = 0
                r |= lv << p
            return r
        if a == ADC1:
            return v | 2
        if a == ADC1 + 0x4C:
            return self.adc(self.shadow.get(ADC1 + 0x34, 0) & 31, self)
        return v

    def capture(self):
        s = self.shadow
        if not (self.tim11 and self.hse and s.get(TIM11, 0) & 1 and s.get(TIM11 + 0x50, 0) & 3 == 2):
            return 0
        if not s.get(TIM11 + 0x10, 0):
            div = max(s.get(RCC + 8, 0) >> 16 & 31, 1) * (1 << (s.get(TIM11 + 0x18, 0) >> 2 & 3))
            self.edges = getattr(self, "edges", 0) + 1
            self.ccr = int(self.edges * div / self.hse * 16.05e6) & 0xFFFF   # the HSI runs 0.3 % fast
            s[TIM11 + 0x10] = 2
        return 2

    def wr(self, a, new, old):
        self.spend(12)
        if a == IWDG + 8 or a == IWDG + 4:
            tick = 1 / LSI
            self.busy = (int(self.t / tick) + 5) * tick
        if a == FLC + 4:
            self.keys = (getattr(self, "keys", []) + [new])[-2:]
            if self.keys == [0x45670123, 0xCDEF89AB]:
                self.shadow[FLC + 0x10] = self.shadow.get(FLC + 0x10, 1 << 31) & 0x7FFFFFFF
        if a == FLC + 0x10:
            if new >> 16 & 1 and new & 2:
                n = new >> 3 & 15
                if old >> 31:
                    self.log.append(("bad-write", 0))
                else:
                    s, size = self.sector(n)
                    self.erase(s, size)
                new &= ~(1 << 16)
        if a == FLC + 0xC:
            new = old & ~new
        if a == RCC + 0x74 and new >> 24 & 1:
            new = 0
        if a == RCC and not new & 1:
            new |= 1                                           # (never without a clock)
        if GPIOA <= a < GPIOA + 0x2400 and a & 0x3FF == 0x18:
            g = a & ~0x3FF
            o = self.shadow.get(g + 0x14, 0)
            self.shadow[g + 0x14] = (o | new & 0xFFFF) & ~(new >> 16 & ~new & 0xFFFF)
            new = 0
        return new

    def keep(self):
        return [self.shadow.get(BKP + 4 * i, 0) for i in range(5)]
