#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The scan that runs by itself on the N32H48x (SysTick, a reading on each of
the four ADCs at the same time, soul_n32h_hw.c), in Unicorn with the keyboard
modelled (fw/tests/chain/board_model.py). The chip is check_n32h_emu.py's; added
here: time at 240 MHz with an instruction a cycle, SysTick, and conversions that
take 1.5 us (a guess: the maker's sample time setting is not documented).

    python3 check_n32h_chain_emu.py build/soul-n32h [boards=mux] [speed=1] [learnt=us]
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[2] / "tests" / "chain")]
import board_model as bm                    # noqa: E402
import check_n32h_emu as base               # noqa: E402
import core                                 # noqa: E402

base.Uc = core.QuickUc
OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
OUT = Path([a for a in sys.argv[1:] if "=" not in a][0]).resolve()
PINS, LOCKED, ADC, _COMP = base.c_tables(HERE.parents[2] / "src" / "hardware" / "n32h48x" / "soul_n32h_hw.c")
CHANNEL = {tuple(a): c for c, a in enumerate(ADC)}
US, CONV = 240, 360
GPIO, A0 = base.GPIO0, base.ADC0


class Kb(core.CortexM, base.Board):
    count_ticks = True          # (the readings are taken in SysTick's interrupt)
    vectors = base.APP
    used = None

    def __init__(self, name, *, noise=0.0, learnt=0, ms=5, slow=2):
        self.slow, self.saved = slow, None
        base.Board.__init__(self, OUT, app_id=0x12345678)
        b = self.board = bm.Board(name, US, noise=noise)
        reg = lambda p, r: self.sh.get(GPIO + PINS[p] // 16 * 0x400 + r, 0)  # noqa: E731
        b.level = lambda p: reg(p, 0x30) >> PINS[p] % 16 & 1
        b.pull = lambda p: {1: 1, 2: 0}.get(reg(p, 4) >> 2 * (PINS[p] % 16) & 3)
        self.end, self.dat = {}, {}
        uc = self.uc
        if Kb.used:
            uc.mem_write(base.FLASH, Kb.used)
        self.begin_arm(uc, self.syms, US)
        if not Kb.used:                     # a first start: the settings are written
            self.loop(3)
            Kb.used = bytes(uc.mem_read(base.FLASH, base.FLASH_SIZE))
            self.__init__(name, noise=noise, learnt=learnt, ms=ms, slow=slow)
            return
        at32, wire = b.blocks()
        uc.mem_write(self.S["_sa_page"], at32)
        uc.mem_write(self.S["_sw_page"], wire)
        self.poke = (0 if learnt else 1, learnt)
        self.wait_scan()
        self.run_us(ms * 1000)

    def _on_code(self, u, addr, size, d):
        pass

    def may_stop(self, pc): return True     # (flash erased by the model)

    def _ppb_rd(self, a, sz): return self.ppb_rd(a - 0xE0000000)

    def _ppb_wr(self, a, sz, v):
        if a == base.AIRCR and v & 4:
            raise SystemExit("reset")
        self.ppb_wr(a - 0xE0000000, v)

    def tick(self, t, no):
        if self.fault == "dead" and self.chain_on() and self.u8(self.S["sa_tick_armed"]):
            return
        super().tick(t, no)

    def _rd(self, a, sz):
        w = a & ~3
        if A0 <= w < A0 + 0x1000:
            n, off = (w - A0) // 0x400 + 1, (w - A0) % 0x400
            if off == 0:
                self.cycles += 2
                return 0x40 | (self.cycles >= self.end.get(n, 0))
            if off == 0x84:
                return self.dat.get(n, 0)
        v = base.Board._rd(self, a, sz)
        if GPIO <= w < GPIO + 0x2000 and (w - GPIO) % 0x400 == 0x2C:
            port = w - 0x2C
            for i in range(16):
                if self.sh.get(port, 0) >> 2 * i & 3 != 1 and self.sh.get(port + 4, 0) >> 2 * i & 3 == 1:
                    v |= 1 << i
        return v

    def _wr(self, a, sz, v):
        w = a & ~3
        if A0 <= w < A0 + 0x1000 and (w - A0) % 0x400 == 8 and v & 1 << 28:
            n = (w - A0) // 0x400 + 1
            assert self.cycles >= self.end.get(n, 0), "an ADC is started again before it is done"
            ch = CHANNEL.get((n, self.sh.get(w - 8 + 0x64, 0) & 31))
            self.end[n] = self.cycles + CONV
            self.dat[n] = 0 if ch is None else self.board.read(ch, self.cycles + 100)
            self.settles.append((self.cycles - self.board.at) / US)
            v &= ~(1 << 28)
        base.Board._wr(self, a, sz, v)
        self.log.clear()
        if GPIO <= w < GPIO + 0x2000:
            assert not any(self.sh.get(GPIO + p // 16 * 0x400, 0) >> 2 * (p % 16) & 3 == 1 for p in LOCKED), "an analog pin is driven"
            self.board.moved(self.cycles)


def main():
    names = OPT.get("boards", ",".join(bm.BOARDS)).split(",")
    if "speed" in OPT:
        for n in names:
            kb = Kb(n, learnt=int(OPT.get("learnt", 0)), slow=1)
            us, seen = bm.scan_us(kb, 6000)
            print(f"{n:8} {'by itself' if kb.chain_on() else 'plain'}: {us:.0f} us, {kb.board.nk * 1e6 / us:,.0f} readings/s, "
                  f"the matrix takes one every {seen:.0f} us", flush=True)
        return
    if "live" not in OPT:                   # (live=1: only the live readings)
        bm.checks(Kb, names, ms=0.4)
    if "mux" in names:
        bm.live_checks(Kb)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
