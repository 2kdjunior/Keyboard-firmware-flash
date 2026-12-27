#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The scan that runs by itself on the HPM5300 (machine timer, ADC0's sequence
mode with its own DMA, soul_hpm_hw.c), in Unicorn with the keyboard modelled
(fw/tests/chain/board_model.py). The chip is check_hpm_emu.py's; added here:
time at 480 MHz and an instruction a cycle (four
in the checks, which only makes the CPU slower than it is), the machine timer's compare
interrupt, the interrupt controller for ADC0, sequences and single readings
that take their time (31 clocks of 40 MHz each).

    python3 check_hpm_chain_emu.py build/soul-hpm/firmware.elf [boards=mux] [speed=1] [learnt=us]
                                   [live=mux]
"""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parents[2] / "tests" / "chain")]
import board_model as bm                    # noqa: E402
import core                                 # noqa: E402
from unicorn import riscv_const as R        # noqa: E402

OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
sys.argv = [sys.argv[0]] + [a for a in sys.argv[1:] if "=" not in a]
ELF = sys.argv[1]
PLAIN = [8, 9, 10, 11, 12, 15] + list(range(18, 29))          # AT32 ids ...
PADS = [0, 1] + list(range(9, 24))                            # ... and their pads
PAD = dict(zip(PLAIN, PADS))
PAD.update({p: (40 + c if c < 8 else 24 + c) for c, p in enumerate([*range(8), 16, 17, *range(32, 38)])})
PB = bm.PB
# The same wirings on pins this chip has
bm.BOARDS.update({
    "mux16": ([bm.stage(bm.BINARY, 16, [PB(3), PB(8), 8, 15])], [0, 1, 4, 10, 12, 15], 82, 1.2),
    "counter": ([bm.stage(bm.COUNTER, 14, clock=PB(10), reset=PB(11), flush=16),
                 bm.stage(bm.BINARY, 8, [PB(3), PB(4), PB(5)])], [2], 61, 1.2),
    "enables": ([bm.stage(bm.ONE_HOT, 4, [PB(6), PB(12), PB(7), 9], flags=bm.LOW),
                 bm.stage(bm.BINARY, 8, [PB(3), PB(4), 8])], [3, 9], 60, 1.2),
    "shift": ([bm.stage(bm.SHIFT, 16, clock=PB(10), data=PB(12), latch=PB(11), skip=1, flush=18)], [0, 1, 2, 3, 4], 75, 1.2),
})
del bm.BOARDS["power"]          # (row power switches: the plain scan)
SRC = (HERE / "check_hpm_emu.py").read_text()
SRC = SRC[:SRC.index("# Andes custom CSRs")]
IMAGES = {}
US = 480


def csr_sites():
    """csrr rd, <counter> and the CSRs Unicorn does not know"""
    out = subprocess.run(["riscv-none-elf-objdump", "-d", "--no-show-raw-insn", ELF], capture_output=True, text=True, check=True).stdout
    return {int(a, 16): d for a, d in re.findall(r"^\s*([0-9a-f]+):\s+(?:csrr|rdcycle)\s+(\w+)(?:,\s*(?:mcycle|cycle))\b", out, re.M)}


SITES = csr_sites()


class Kb(core.Core):
    PC = R.UC_RISCV_REG_PC
    used = None

    def __init__(self, name, *, noise=0.0, learnt=0, ms=5, slow=4):
        self.slow = slow
        g = {"__name__": "x"}
        exec(compile(SRC, "check_hpm_emu", "exec"), g)
        self.g, self.regs, self.uc = g, g["regs"], g["uc"]
        self.board = b = bm.Board(name, US, noise=noise)
        b.level = lambda p: self.regs.get(g["GPIO0"] + 0x100 + PAD[p] // 32 * 16, 0) >> PAD[p] % 32 & 1
        b.pull = lambda p: None
        A = g["ADC0"]
        self.adc = A
        uc = self.uc
        if Kb.used:
            uc.mem_write(g["FLASH"], Kb.used)
        self.begin(uc, g["S"], US, g["S"]["_start"])
        if not Kb.used:         # a first start: the settings are written
            self.catch(uc)
            self.loop(3)
            used = bytearray(uc.mem_read(g["FLASH"], g["FLASH_SIZE"]))
            Kb.used = bytes(used)
            self.__init__(name, noise=noise, learnt=learnt, ms=ms, slow=slow)
            return
        at32, wire = b.blocks()
        uc.mem_write(g["S"]["_sa_page"], at32)
        uc.mem_write(g["S"]["_sw_page"], wire)
        self.poke = (0 if learnt else 1, learnt)
        self.catch(uc)
        self.wait_scan()
        self.run_us(ms * 1000)

    def catch(self, uc):
        if getattr(self, "caught", None) is uc:
            return
        self.caught = uc
        g = self.g
        U = __import__("unicorn")
        uc.hook_add(U.UC_HOOK_CODE, g["on_stub"], begin=g["ROM"], end=g["ROM"] + 0x2000)
        uc.hook_add(U.UC_HOOK_INTR, self.on_intr)
        for a in SITES:
            uc.hook_add(U.UC_HOOK_CODE, self.on_cycle, begin=a, end=a)
        # The registers this test gives a meaning
        for base, size in ((g["PLIC"], 0x400000), (g["MCHTMR"], 0x1000), (0xF0000000, 0x100000), (0xF3000000, 0x100000)):
            uc.mem_unmap(base, size)
            uc.mmio_map(base, size, self.rd(base, g["reg_read"](base)), None, self.wr(base, g["reg_write"](base)), None)
        self.cmp = (1 << 64) - 1
        self.irq = self.claimed = False
        self.sts = 0

    def on_cycle(self, uc, a, size, _):
        uc.reg_write(getattr(R, "UC_RISCV_REG_" + SITES[a].upper()), self.cycles & 0xFFFFFFFF)
        self.cycles += 1
        uc.reg_write(self.PC, a + 4)

    def on_intr(self, uc, no, _):
        pc = uc.reg_read(self.PC)
        for at in (pc, pc - 4):
            i = int.from_bytes(uc.mem_read(at, 4), "little")
            if no == 2 and i & 0x7F == 0x73 and i >> 12 & 7:
                if i >> 7 & 31:
                    uc.reg_write(R.UC_RISCV_REG_X0 + (i >> 7 & 31), 0)
                uc.reg_write(self.PC, at + 4)
                return
        raise SystemExit(f"trap {no} at {pc:#x}")

    # --- interrupts -----------------------------------------------------------
    def may_stop(self, pc): return self.g["ROM"] <= pc < self.g["ROM"] + 0x2000

    def mtime(self): return self.cycles // 20

    def enabled(self, n): return self.regs.get(self.g["PLIC"] + 0x2000 + n // 32 * 4, 0) >> n % 32 & 1

    def cause(self):
        mie = self.uc.reg_read(R.UC_RISCV_REG_MIE)
        if self.irq and not self.claimed and mie & 0x800 and self.enabled(58):
            return 11
        if mie & 0x80 and self.mtime() >= self.cmp:
            return 7
        return 0

    def irq_ready(self):
        # (Asking Unicorn for a register is slow: only when something is up)
        if not (self.irq or self.mtime() >= self.cmp):
            return False
        return bool(self.uc.reg_read(R.UC_RISCV_REG_MSTATUS) & 8 and self.cause())

    def enter_irq(self):
        uc, why = self.uc, self.cause()
        uc.reg_write(R.UC_RISCV_REG_MCAUSE, 0x80000000 | why)
        uc.reg_write(R.UC_RISCV_REG_MEPC, self.pc)
        m = uc.reg_read(R.UC_RISCV_REG_MSTATUS)
        uc.reg_write(R.UC_RISCV_REG_MSTATUS, (m & ~0x88) | (m & 8) << 4 | 0x1800)
        self.pc = self.S["hpm_trap"]
        self.isrs += why == 11
        self.cycles += 12

    # --- registers -------------------------------------------------------------
    def rd(self, base, old):
        g, A = self.g, self.adc

        def f(uc, off, size, u):
            a = base + off
            if a == g["MCHTMR"]:
                return self.mtime() & 0xFFFFFFFF
            if a == g["MCHTMR"] + 4:
                return self.mtime() >> 32
            if a == g["PLIC"] + 0x200004:
                n = 58 if self.irq and self.enabled(58) else 0
                self.claimed = bool(n)
                return n
            if a == A + 0x1110:
                return self.sts
            if g["GPIO0"] <= a < g["GPIO0"] + 0x20 and not a & 12:
                port = (a - g["GPIO0"]) // 16
                oe, do = self.regs.get(a + 0x200, 0), self.regs.get(a + 0x100, 0)
                up = 0
                for i in range(24 if port == 0 else 16):
                    if not oe >> i & 1 and self.regs.get(g["IOC"] + 8 * (32 * port + i) + 4, 0) & 0x60000 == 0x60000:
                        up |= 1 << i
                return oe & do | up
            if A + 0x400 <= a < A + 0x440:
                ch = (a - A - 0x400) // 4
                self.cycles += 31 * 12
                self.board.live = False
                return 1 << 16 | self.board.read(ch, self.cycles - 21 * 12) << 4
            return old(uc, off, size, u)
        return f

    def wr(self, base, old):
        g, A = self.g, self.adc
        G = g["GPIO0"] + 0x100

        def f(uc, off, size, v, u):
            a = base + off
            if a in (g["MCHTMR"] + 8, g["MCHTMR"] + 12):
                hi = a & 4
                self.cmp = self.cmp & (0xFFFFFFFF if hi else ~0xFFFFFFFF) | v << (32 if hi else 0)
            elif a == g["PLIC"] + 0x200004:
                self.claimed = False
            elif a == A + 0x1110:
                self.sts &= ~v
                self.irq = bool(self.sts & self.regs.get(A + 0x1114, 0))
            elif a == A + 0x800 and v & 4:
                self.start(v)
                v &= ~4
            elif (G <= a < G + 0x20 or G + 0x100 <= a < G + 0x120) and a & 12:
                o = self.regs.get(a & ~15, 0)
                self.regs[a & ~15] = o | v if a & 12 == 4 else o & ~v
                self.board.moved(self.cycles)
                return
            old(uc, off, size, v, u)
        return f

    def start(self, cfg):
        A, get = self.adc, self.regs.get
        assert cfg & 0xA == 0xA and get(A + 0x1108, 0) & 1 << 29, "sequence mode"
        dma = get(A + 0x80C, 0)
        n = (cfg >> 8 & 15) + 1
        assert not dma & 0x2000 and dma & 0xFFF == n - 1, "its DMA is on and takes the sequence"
        if self.fault == "dead":
            return
        t = self.cycles
        self.settles.append((t - self.board.at) / US)
        self.board.sequence([[get(A + 0x810 + 4 * i, 0) & 31 for i in range(n)]], t)
        words = b""
        for i in range(n):
            ch = get(A + 0x810 + 4 * i, 0) & 31
            v = self.board.read(ch, t + 10 * 12) << 4
            words += (v | i << 16 | ch << 20 | 1 << 31).to_bytes(4, "little")
            t += 31 * 12
        to = get(A + 0x804, 0)
        self.after(t, self.done, to - 0xF0000000 if to >= 0xF0000000 else to, words)

    def done(self, t, to, words):
        self.sts |= 1 << 24
        self.irq = bool(self.sts & self.regs.get(self.adc + 0x1114, 0))
        self.memory(to, words)


def main():
    names = OPT.get("boards", ",".join(bm.BOARDS)).split(",")
    if "speed" in OPT:
        for n in names:
            kb = Kb(n, learnt=int(OPT.get("learnt", 0)), slow=1)
            us, seen = bm.scan_us(kb, 4000)
            print(f"{n:8} {'by itself' if kb.chain_on() else 'plain'}: {us:.0f} us, {kb.board.nk * 1e6 / us:,.0f} readings/s, "
                  f"the matrix takes one every {seen:.0f} us", flush=True)
        return
    if "live" in OPT:
        for n in OPT["live"].split(","):
            bm.live_checks(Kb, n, ms=0.3)
        print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
        sys.exit(1 if bm.FAILS else 0)
    bm.checks(Kb, names, ms=0.3)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
