# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The scan that runs by itself on the movable images (fw/include/
soul_chain_dma.h: SysTick, the ADC's own sequence, one DMA channel), in Unicorn
with the keyboard modelled (fw/tests/chain/board_model.py), and "always
reading" on it. The image is made by app/anyfw.mjs, for a start address it was
not linked for, as the program would.

    python3 any_chain_emu.py stm32f405|stm32f401|gd32f303|n32g43x [--small]
        [boards=mux,power] [speed=1] [live=0]

It is a model (one or two cycles an instruction): a real chip differs in detail.
"""
import json
import struct
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "tests" / "chain")]
import any_emu as E                         # noqa: E402
import board_model as bm                    # noqa: E402
import core                                 # noqa: E402
from any_emu_f4 import ADC1, F4, FLC, GPIOA, RCC  # noqa: E402
from any_emu_gd import ADC0, FMC, GD, GPIOA as GPIOA_GD  # noqa: E402
from any_emu_n32 import ADC1 as N32_ADC, N32  # noqa: E402

E.Uc = core.QuickUc
OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
ok = bm.ok


class Common(core.CortexM):
    """What the chips here have in common. A chip gives: chip, app, flash_kb,
    ram_kb, us, irqs, first_regs, places(), start_adc(), and its registers"""
    used = {}
    max_keys = 110
    image = None

    def __init__(self, name, *, noise=0.0, learnt=0, ms=5, slow=2, seed=1):
        cls = type(self)
        if cls.image is None:
            ans, img = E.build_at(Path(tempfile.mkdtemp()) / "img.bin", chip=self.chip, appOrigin=self.app,
                                  flashKB=self.flash_kb, ramKB=self.ram_kb,
                                  entry=[{"kind": "ram", "addr": 0x20000000 + self.ram_kb * 1024 - 4, "value": 0x96969696}])
            if not ans["ok"]:
                raise SystemExit(ans["why"])
            kb, js = E.names(self.chip)
            info = json.loads((E.ROOT / "app/firmware/any" / js).read_text())
            cls.image = img, ans["pages"]["start"], int(info["app"], 16), E.symbols(E.ROOT / "build" / kb / "firmware.elf")
        img, self.pages, link, syms = cls.image
        self.slow = slow
        b = self.board = bm.Board(name, self.us, noise=noise, seed=seed, most=self.max_keys)
        b.level, b.pull = self.level, self.pull
        self.sys, self.lines, self.nvic = {}, set(), set()
        self.cycles, self.adc_done, self.adc_val = 0, 0, 0
        super(core.CortexM, self).__init__(img, self.app, syms, link, len(img), regs=dict(self.first_regs))
        uc = self.uc
        self.vectors = self.app
        for a, n in self.RAM:               # (chain_on() is asked before the start has cleared it)
            uc.mem_write(a, bytes(n))
        self.begin_arm(uc, self.syms, self.us)
        key = cls.__name__
        if key not in Common.used:          # a first start: the settings are written
            Common.used[key] = bytes(uc.mem_read(self.FLASH, self.FLASH_KB * 1024))
            self.loop(3)
            Common.used[key] = bytes(uc.mem_read(self.FLASH, self.FLASH_KB * 1024))
            self.__init__(name, noise=noise, learnt=learnt, ms=ms, slow=slow, seed=seed)
            return
        uc.mem_write(self.FLASH, Common.used[key])
        for at, data in self.places(*b.blocks()):
            uc.mem_write(at, data)
        self.poke = (0 if learnt else 1, learnt)
        self.wait_scan()
        self.run_us(ms * 1000)

    def may_stop(self, pc): return True     # (flash written: Unicorn stops by itself)

    def _flash_write(self, *a):
        E.Emu._flash_write(self, *a)
        self.__dict__.pop("after", None)    # (any_emu.py keeps its last write under this name)

    def ppb(self, a): return 0xE0000000 <= a < 0xE0100000

    def _rd(self, a, sz):
        w = a & ~3
        if self.ppb(a):
            v = self.ppb_rd(w - 0xE0000000)
            return v >> 8 * (a & 3) & (1 << 8 * sz) - 1
        return E.Emu._rd(self, a, sz)

    def _wr(self, a, sz, v):
        if self.ppb(a):
            if a & ~3 == E.AIRCR and v & 4:
                raise SystemExit("reset")
            if sz == 4:
                self.ppb_wr(a - 0xE0000000, v)
            return
        E.Emu._wr(self, a, sz, v)
        if GPIOS[self.chip] <= a < GPIOS[self.chip] + 0x1400:
            self.board.moved(self.cycles)

    def ask(self, irq, on):
        (self.lines.add if on else self.lines.discard)(irq)

    def sequence(self, chans, times, clk):
        """Conversions one after the other: each input as it was when its
        sampling ended -> the readings, when the last one is there"""
        t, v = self.cycles, []
        for ch, s in zip(chans, times):
            v.append(self.board.read(ch, t + int(s * clk)))
            t += int((s + self.HOLD) * clk)
        return v, t


GPIOS = {"stm32f405": 0x40020000, "stm32f401": 0x40020000, "gd32f303": 0x40010800, "n32g43x": 0x40010800}
DMA2, DMA1 = 0x40026400, 0x40020000


class F405(Common, F4):
    chip, app, flash_kb, ram_kb, us = "stm32f405", 0x08010000, 512, 128, 168
    RAM = [(0x20000000, 0x20000)]
    irqs = {56: "DMA2_Stream0_IRQHandler"}
    first_regs = {RCC + 0x74: 1 << 27, FLC + 0x10: 1 << 31}
    HOLD = 12                               # cycles of the ADC's clock a conversion takes after its sampling

    def places(self, at32, wire):
        a = self.pages + self.sector_of(self.pages)
        return [(a, at32), (a + 2048, wire), (a + 4096, b"MARK")]

    @staticmethod
    def sector_of(a):
        o = a - 0x08000000
        return 0x4000 if o < 0x10000 else 0x10000 if o < 0x20000 else 0x20000

    def reg(self, a): return self.shadow.get(a, 0)
    def level(self, p): return self.reg(GPIOA + p // 16 * 0x400 + 0x14) >> p % 16 & 1

    def pull(self, p):
        g, n = GPIOA + p // 16 * 0x400, p % 16
        assert self.reg(g) >> 2 * n & 3 != 1 or not self.chain_on(), "a row power pin is driven"
        return {1: 1, 2: 0}.get(self.reg(g + 0xC) >> 2 * n & 3)

    def rd(self, a, v):
        if a == ADC1:
            return v & ~2 | (2 if self.cycles >= self.adc_done else 0)
        if a == ADC1 + 0x4C:
            return self.adc_val
        return F4.rd(self, a, v)

    def wr(self, a, new, old):
        if a == ADC1 + 8 and new >> 30 & 1:
            self.start(new)
            new &= ~(1 << 30)
        if a == DMA2 + 8:                   # LIFCR
            self.shadow[DMA2] = self.reg(DMA2) & ~new
            self.ask(56, self.reg(DMA2) >> 5 & 1)
        return F4.wr(self, a, new, old)

    def start(self, cr2):
        dma = cr2 >> 8 & 1
        n = (self.reg(ADC1 + 0x2C) >> 20 & 15) + 1 if dma else 1
        ch = [self.reg(ADC1 + 0x34 - 4 * (i // 6)) >> 5 * (i % 6) & 31 for i in range(n)]
        smp = [(self.reg(ADC1 + 0x10) if c < 10 else self.reg(ADC1 + 0xC)) >> 3 * (c % 10) & 7 for c in ch]
        clk = self.us / 84 * 2 * ((self.reg(0x40012304) >> 16 & 3) + 1)
        v, t = self.sequence(ch, [(3, 15, 28, 56, 84, 112, 144, 480)[s] for s in smp], clk)
        if not dma:
            self.adc_val, self.adc_done = v[0], t
            return
        if self.fault == "dead":
            return
        assert self.reg(DMA2 + 0x10) & 1 and self.reg(DMA2 + 0x14) == n, "the DMA is ready for them"
        assert not self.reg(DMA2) & 0x20
        self.settles.append((self.cycles - self.board.at) / self.us)
        if self.fault == "wild" and n % 4 == 0 and all(len(set(ch[i:i + 4])) == 1 for i in range(0, n, 4)):
            v = [x ^ 0x155 for x in v]
        self.after(t, self.done, struct.pack(f"<{n}H", *v))

    def done(self, t, data):
        self.shadow[DMA2 + 0x10] &= ~1      # (it stops by itself)
        self.shadow[DMA2] = self.reg(DMA2) | 0x20
        self.ask(56, True)
        self.memory(self.reg(DMA2 + 0x1C), data)


class F401(F405):
    chip, us, ram_kb, max_core = "stm32f401", 84, 96, 84e6
    RAM = [(0x20000000, 0x18000)]


class F1(Common):
    """Sequence and DMA laid out as on the STM32F1: channel 1 of the DMA"""
    irqs = {11: "?"}
    HOLD = 12.5
    TIMES = (1.5, 7.5, 13.5, 28.5, 41.5, 55.5, 71.5, 239.5)

    def places(self, at32, wire):
        return [(self.pages, at32), (self.pages + 2048, wire)]

    def reg(self, a): return self.shadow.get(a, 0)

    def rd_chain(self, a, v):
        if a == self.ADC + 0x4C:
            return self.adc_val
        if a == self.ADC and self.cycles < self.adc_done:
            return v & ~self.DONE
        return None

    def wr_chain(self, a, new):
        if a == self.ADC + 8 and new >> 22 & 1:
            self.start(new)
            new &= ~(1 << 22)
        if a == DMA1 + 4:
            self.shadow[DMA1] = self.reg(DMA1) & ~new
            self.ask(11, self.reg(DMA1) >> 1 & 1)
        return new

    def start(self, cr2):
        dma, A = cr2 >> 8 & 1, self.ADC
        n = (self.reg(A + 0x2C) >> 20 & 15) + 1 if dma else 1
        ch = [(self.reg(A + 0x34 - 4 * (i // 6)) >> 5 * (i % 6) & 31) - self.FIRST for i in range(n)]
        smp = [(self.reg(A + 0x10) if c + self.FIRST < 10 else self.reg(A + 0xC)) >> 3 * ((c + self.FIRST) % 10) & 7 for c in ch]
        v, t = self.sequence(ch, [self.TIMES[s] for s in smp], self.us / self.ADC_MHZ)
        if not dma:
            self.adc_val, self.adc_done = v[0], t
            return
        if self.fault == "dead":
            return
        assert self.reg(DMA1 + 8) & 1 and self.reg(DMA1 + 0xC) == n, "the DMA is ready for them"
        assert not self.reg(DMA1) & 2
        self.settles.append((self.cycles - self.board.at) / self.us)
        if self.fault == "wild" and n % 4 == 0 and all(len(set(ch[i:i + 4])) == 1 for i in range(0, n, 4)):
            v = [x ^ 0x155 for x in v]
        self.after(t, self.done, struct.pack(f"<{n}H", *v))

    def done(self, t, data):
        self.shadow[DMA1] = self.reg(DMA1) | 2
        self.ask(11, True)
        self.memory(self.reg(DMA1 + 0x14), data)


class GD303(F1, GD):
    chip, app, flash_kb, ram_kb, us = "gd32f303", 0x08008000, 256, 48, 120
    ADC, ADC_MHZ, FIRST, DONE = ADC0, 30, 0, 2
    irqs = {11: "DMA0_Channel0_IRQHandler"}
    first_regs = {FMC + 0x10: 0x80}

    def level(self, p, pin=None):
        if pin is not None:
            return GD.level(self, p, pin)
        return self.reg(GPIOA_GD + p // 16 * 0x400 + 0xC) >> p % 16 & 1

    def pull(self, p):
        v = GD.level(self, GPIOA_GD + p // 16 * 0x400, p % 16)
        assert v not in (0, 1) or not self.chain_on(), "a row power pin is driven"
        return {0.6: 1, 0.4: 0}.get(v)

    def rd(self, a, v):
        x = self.rd_chain(a, v)
        return GD.rd(self, a, v) if x is None else x

    def wr(self, a, new, old): return GD.wr(self, a, self.wr_chain(a, new), old)


class N32G43(F1, N32):
    chip, app, flash_kb, ram_kb, us = "n32g43x", 0x08005000, 128, 32, 96
    ADC, ADC_MHZ, FIRST, DONE = N32_ADC, 12, 1, 0x20
    irqs = {11: "DMA_Channel1_IRQHandler"}
    first_regs = {FMC + 0x10: 0x80}
    max_keys = 61

    def level(self, p): return self.reg(GPIOA_GD + p // 16 * 0x400 + 0x14) >> p % 16 & 1

    def pull(self, p):
        g, n = GPIOA_GD + p // 16 * 0x400, p % 16
        assert self.reg(g) >> 2 * n & 3 != 1 or not self.chain_on(), "a row power pin is driven"
        return {1: 1, 2: 0}.get(self.reg(g + 0xC) >> 2 * n & 3)

    def rd(self, a, v):
        x = self.rd_chain(a, v)
        return N32.rd(self, a, v) if x is None else x

    def wr(self, a, new, old): return N32.wr(self, a, self.wr_chain(a, new), old)


CHIPS = {"stm32f405": F405, "stm32f401": F401, "gd32f303": GD303, "n32g43x": N32G43}


def times_read(kb, us):
    """How often each key is read (us between its turns), seen at the ADC"""
    b, was, at, last = kb.board, kb.board.read, {}, {}

    def read(ch, t, adc=0):
        k = b.key_of.get(b.sel * len(b.ch) + b.ch.index(ch)) if b.sel is not None and ch in b.ch else None
        if k is not None:
            if t - last.get(k, -9999) > 5 * kb.us:  # (four conversions are one turn)
                at.setdefault(k, []).append(t)
            last[k] = t
        return was(ch, t, adc)

    b.read = read
    kb.run_us(us)
    b.read = was
    return {k: (t[-1] - t[0]) / kb.us / (len(t) - 1) for k, t in at.items() if len(t) > 1}


def skip_ms(kb, ms):
    """Time goes by for the firmware (calibration, a key that has to be still)"""
    for _ in range(ms // 15 + 1):           # (by more at once the scan would seem to stand still)
        kb.uc.mem_write(kb.S["sa_ms"], struct.pack("<I", kb.r32(kb.S["sa_ms"]) + 15 & 0xFFFFFFFF))
        kb.run_us(300)


def live(Kb, names, every=1):
    for name in names:
        if name == "direct":                # (every sensor on an input of its own: nothing to come back to)
            continue
        kb = Kb(name, ms=25)
        b, live_n = kb.board, lambda: kb.u8(kb.S["sa_live_set"] + 6)
        us = max(300, bm.scan_us(kb, 4000)[0])
        kb.run_us(35 * us)                  # (calibration: the filters settle for so many scans)
        skip_ms(kb, 700)
        kb.run_us(25 * us)
        rest = times_read(kb, 8 * us)
        plain = sum(rest.values()) / len(rest)
        k, far = b.nk // 2, b.nk - 1
        ok(live_n() in (0, 0xFF), f"{name}: nobody plays, the plain scan ({plain:.0f} us)")
        b.press = {k: 0.6}                  # held
        kb.run_us(12 * us)
        n, t = live_n(), times_read(kb, 12 * us)
        other = sum(v for i, v in t.items() if i != k) / (len(t) - 1)
        ok(n == 1 and t[k] < 0.8 * plain and other <= 1.16 * plain,
           f"  a held key is read every {t[k]:.0f} us, the others every {other:.0f} ({100 * other / plain - 100:+.0f} %)")
        step = max(250, plain / 2)
        for i in range(24):                 # one more moves
            b.press = {k: 0.6, far: 0.1 + i * 0.02}
            kb.run_us(step)
        t = {}
        for i in range(12):
            b.press = {k: 0.6, far: 0.58 - i * 0.04}
            for q, v in times_read(kb, 3 * step).items():
                t.setdefault(q, []).append(v)
        t = {q: sum(v) / len(v) for q, v in t.items()}
        other = [v for i, v in t.items() if i not in (k, far)]
        ok(t[far] < 0.75 * plain, f"  one that moves meanwhile every {t[far]:.0f} us, the held one every {t.get(k, 0):.0f}"
           + (f", the others every {sum(other) / len(other):.0f}" if other else ""))
        off = max(abs(x - y) for x, y in zip(kb.values(), b.want()))
        kb.run_us(4 * us)
        off = max(abs(x - y) for x, y in zip(kb.values(), b.want()))
        ok(off <= 3 and kb.chain_on() and not kb.fails(), f"  every key right meanwhile (within {off} counts)")
        # Live readings that are wrong: none any more, and the scan goes on
        kb.fault = "wild"
        kb.run_us(200 * us)
        off = max(abs(x - y) for x, y in zip(kb.values(), b.want()))
        ok(kb.u8(kb.S["sa_live_bad"]) == 2 and not live_n() and off <= 3 and kb.chain_on(),
           "  live readings that never agree with the scan's: no more of them, the scan goes on")


def main():
    chip = [a for a in sys.argv[1:] if "=" not in a][0]
    Kb = CHIPS[chip]
    names = OPT.get("boards", ",".join(bm.BOARDS)).split(",")
    if "speed" in OPT:
        for n in names:
            kb = Kb(n, learnt=int(OPT.get("learnt", 0)), slow=int(OPT.get("slow", 1)))
            us, seen = bm.scan_us(kb, 6000)
            print(f"{n:8} {'by itself' if kb.chain_on() else 'plain'}: {us:.0f} us, {kb.board.nk * 1e6 / us:,.0f} readings/s, "
                  f"the matrix takes one every {seen:.0f} us", flush=True)
        return
    if OPT.get("live") != "only":
        bm.checks(lambda n: Kb(n, ms=25), names, ms=0.4)
    if OPT.get("live") != "0":
        live(Kb, names)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
