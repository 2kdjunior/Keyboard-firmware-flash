#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The scan that runs by itself on the M480 (SysTick, EADC0's sample modules
0..15 started together, soul_m480_hw.c), in Unicorn with the keyboard modelled
(fw/tests/chain/board_model.py). The chip is check_m480_emu.py's; added here:
time at 192 MHz with an instruction a cycle, SysTick, interrupts, and
conversions that take their time.

    python3 check_m480_chain_emu.py build/soul-m480/firmware.elf [boards=mux] [speed=1] [learnt=us]
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[2] / "tests" / "chain")]
import board_model as bm                    # noqa: E402
import check_m480_emu as base               # noqa: E402
import core                                 # noqa: E402

base.Uc = core.QuickUc
OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
ELF = Path([a for a in sys.argv[1:] if "=" not in a][0]).resolve()
PINS = base.c_pin_map(HERE.parents[2] / "src" / "hardware" / "m480" / "soul_m480_hw.c")
US = 192
E, G = base.EADCB, 0x40004000


class Kb(core.CortexM, base.Chip):
    irqs = {42: "EADC00_IRQHandler"}
    vectors = 0
    used = None

    def __init__(self, name, *, noise=0.0, learnt=0, ms=5, slow=2):
        self.slow = slow
        self.saved = None
        base.Chip.__init__(self, ELF)
        self.calls = {}
        b = self.board = bm.Board(name, US, noise=noise)
        b.level = lambda p: self.sh.get(G + 8 + PINS[p] // 16 * 0x40, 0) >> PINS[p] % 16 & 1
        b.pull = self.pull
        self.dat, self.valid, self.conv = [0] * 19, [0] * 19, 0
        uc = self.uc
        if Kb.used:
            uc.mem_write(0, Kb.used)
        self.begin_arm(uc, self.syms, US)
        if not Kb.used:                     # a first start: the settings are written
            self.loop(3)
            Kb.used = bytes(uc.mem_read(0, base.APROM))
            self.__init__(name, noise=noise, learnt=learnt, ms=ms, slow=slow)
            return
        at32, wire = b.blocks()
        uc.mem_write(self.S["_sa_page"], at32)
        uc.mem_write(self.S["_sw_page"], wire)
        self.poke = (0 if learnt else 1, learnt)
        self.wait_scan()
        self.run_us(ms * 1000)

    def _on_code(self, uc, addr, size, _):
        pass

    def may_stop(self, pc): return True     # (flash written by the ISP model)

    def pull(self, p):
        q = PINS[p]
        assert self.sh.get(G + q // 16 * 0x40, 0) >> 2 * (q % 16) & 3 == 0 or not self.chain_on(), "a row power pin is driven"
        return {1: 1, 2: 0}.get(self.sh.get(G + q // 16 * 0x40 + 0x30, 0) >> 2 * (q % 16) & 3)

    def _ppb_rd(self, uc, off, size, _): return self.ppb_rd(off)

    def _ppb_wr(self, uc, off, size, v, _):
        if off == 0xED0C and v & 4:
            raise SystemExit("reset")
        self.ppb_wr(off, v)

    def _rd(self, uc, off, size, u):
        a = 0x40000000 + off
        if E <= a < E + 0x4C:
            i = (a - E) // 4
            if self.cycles < self.valid[i]:
                return self.dat[i] & 0xFFF
            v, self.dat[i] = self.dat[i], self.dat[i] & ~(1 << 17)
            return v
        if base.PDIO <= a < base.PDIO + 0x200:
            p = (a - base.PDIO) // 4
            port = G + p // 16 * 0x40
            if self.sh.get(port, 0) >> 2 * (p % 16) & 3 == 1:
                return self.sh.get(port + 8, 0) >> p % 16 & 1
            return int(self.sh.get(port + 0x30, 0) >> 2 * (p % 16) & 3 == 1)
        return base.Chip._rd(self, uc, off, size, u)

    def _wr(self, uc, off, size, v, u):
        a = 0x40000000 + off
        if base.PDIO <= a < base.PDIO + 0x200:
            p = (a - base.PDIO) // 4
            d = G + p // 16 * 0x40 + 8
            self.sh[d] = self.sh.get(d, 0) & ~(1 << p % 16) | (v & 1) << p % 16
        elif a == E + 0x54:
            self.convert(v)
        elif a == E + 0xF8:
            self.sh[a] = self.sh.get(a, 0) & ~v
            self.ask()
        else:
            base.Chip._wr(self, uc, off, size, v, u)
        if G <= a < G + 0x200 or base.PDIO <= a < base.PDIO + 0x200:
            self.board.moved(self.cycles)

    def ask(self):
        on = self.sh.get(E + 0xF8, 0) & 1 and self.sh.get(E + 0x50, 0) & 4
        (self.lines.add if on else self.lines.discard)(42)

    def convert(self, mask):
        assert self.sh.get(E + 0x50, 0) & 1
        if self.fault == "dead" and self.chain_on():
            return
        clk = 2 * ((self.sh.get(base.CLKB + 0x20, 0) >> 16 & 0xFF) + 1)   # HCLK cycles an EADC clock
        t, last = self.cycles, self.sh.get(E + 0xD0, 0)
        if mask != 1 or last:
            self.settles.append((t - self.board.at) / US)
        for i in range(19):
            if mask >> i & 1:
                s = self.sh.get(E + 0x80 + 4 * i, 0)
                ch, ext = s & 15, s >> 24 & 255
                self.dat[i] = self.board.read(ch, t + (ext + 2) * clk) | 1 << 17
                t += (ext + 14) * clk
                self.valid[i] = t
                if last >> i & 1:
                    self.after(t, self.done)

    def done(self, t):
        self.sh[E + 0xF8] = self.sh.get(E + 0xF8, 0) | 1
        self.ask()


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
        bm.held_checks(Kb)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
