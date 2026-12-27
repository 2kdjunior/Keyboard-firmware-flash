#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The playing scan of the CH58x builds on whole keyboards in the emulator, and
the readings between its columns ("always reading", fw/include/soul_walk_live.h):

    python3 -I fw/keyboards/soul-ch58x/tests/check_ch58x_walk_emu.py [build/soul-ch58x] [boards=mux,wire,..] [adc=4.5]

The boards are the other chips' (fw/tests/chain/board_model.py), without the ones
that need more analog inputs than this chip has. "wire" is "mux" as the universal
key finder saves it, "mux" as the first key finder did. adc=: us a conversion
takes (WCH gives no exact figure for the 4 MHz setting Soul uses; not measured).
CPU time is counted a basic block at a time, so the times here are close, not
exact.
"""
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[2] / "tests" / "chain"), str(HERE.parents[1] / "soul-ch58x-hs" / "tests")]
import board_model as bm                    # noqa: E402
import check_ch58x_emu as base              # noqa: E402
import check_ch58x_hs_emu as hs             # noqa: E402
from unicorn import UC_HOOK_CODE            # noqa: E402
from unicorn.riscv_const import UC_RISCV_REG_PC, UC_RISCV_REG_RA, UC_RISCV_REG_SP     # noqa: E402

OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
ARGS = [a for a in sys.argv[1:] if "=" not in a] or ["build/soul-ch58x"]
FOLDER = Path(ARGS[0]) if Path(ARGS[0]).is_absolute() else base.ROOT / ARGS[0]
S = base.symbols(FOLDER / "firmware.elf")
IMAGE = (FOLDER / "firmware.bin").read_bytes()
SITES = base.qingke_csr_sites(FOLDER / "firmware.elf")
US = base.F_CPU / 1e6
SPIN = S["sa_hw_delay_us"]
ADC_US = float(OPT.get("adc", 4.5))
GPIO = base.SYS + 0xA0
PA, PB = (lambda n: n), (lambda n: 16 + n)
# The key finder's pins on this chip (ch58x_pin_pairs, soul_ch58x_hw.c)
PIN = {8: PA(10), 19: PB(3), 20: PB(4), 21: PB(5), 28: PB(14), 29: PB(15), 38: PB(16), 39: PB(17), 40: PB(18),
       41: PB(19), 42: PB(20), 43: PB(21), 44: PB(23)}
bm.BOARDS["wire"] = bm.BOARDS["mux"]
bm.BOARDS["power"] = (bm.BOARDS["power"][0], list(range(14)), 66, 12.0)
Base = hs.Run if "-hs" in FOLDER.name else base.Run


class Kb(Base):
    us, S = US, S
    used = {}

    def __init__(self, name, *, noise=0.0, ms=60):
        self.board = b = bm.Board(name, US, noise=noise)
        b.level = lambda p: self.pin(PIN[p], 8)
        b.pull = lambda p: None if self.pin(PIN[p], 0) else self.pin(PIN[p], 0x10)
        self.done, self.raw, self.group, self.until = 0, 0, None, None
        chip = base.Chip(IMAGE)
        if name in Kb.used:                              # its settings page is made already
            chip.flash[:] = Kb.used[name]
        at32, wire = b.blocks()
        if name == "mux":
            at32 = self.first_finder(at32)
            wire = b""
        for sym, data in (("_sa_page", at32), ("_sw_page", wire)):
            for i, x in enumerate(data):
                chip.flash[S[sym] + i] = x
        super().__init__(chip, S, SITES, loops=10**9)
        if "swl_visit" in S:
            self.uc.hook_add(UC_HOOK_CODE, self.on_visit, begin=S["swl_visit"], end=S["swl_visit"])
        self.back = None
        self.uc.reg_write(UC_RISCV_REG_SP, base.RAM_BASE + 0x3F00)
        self.at_pc = base.RY_APP
        while not self.loops:                            # (its first start writes the settings)
            self.run_us(20_000)
            assert self.now() < 3e6 * US, "the main loop runs"
        Kb.used.setdefault(name, bytes(chip.flash))
        self.run_us(ms * 1000)
        assert self.u8("sa_state") == 1, "the board's wiring was taken"

    def first_finder(self, block):
        """The same board, but the scan in the SOULAT32 block itself"""
        b = bytearray(block)
        st, n = self.board.stages[0], len(self.board.ch)
        b[26:34] = bytes([len(st["pins"]), 0, n, 1, 1, st["settle"], 20, 0])
        b[34:34 + len(st["pins"])] = bytes(st["pins"])
        b[58:74] = bytes(self.board.ch).ljust(16, b"\xff")
        for k, s in enumerate(self.board.sites):
            struct.pack_into("<H", b, 74 + 2 * k, s // n * 16 + s % n)
        struct.pack_into("<I", b, 876, bm.fnv1a(b[:876]))
        return bytes(b)

    # --- what the harness asks ---------------------------------------------
    def now(self): return self.cycles
    def frames(self): return self.loops
    def chain_on(self): return True             # (this scan can not stop)
    def u8(self, sym): return self.uc.mem_read(S[sym], 1)[0]

    def values(self):
        d = self.uc.mem_read(S["sa_values"], 2 * self.board.nk)
        return [int.from_bytes(d[2 * i:2 * i + 2], "little") for i in range(self.board.nk)]

    def run_us(self, us):
        self.loops_wanted = 1 << 60
        self.until = self.cycles + us * US
        self.stop = None
        self.uc.emu_start(self.at_pc, 0xFFFFFFFF)
        self.at_pc = self.uc.reg_read(UC_RISCV_REG_PC)
        if self.stop != "time":
            raise SystemExit(f"{self.stop} at {self.at_pc:#x}")

    def on_block(self, uc, addr, size, _):
        super().on_block(uc, addr, size, _)
        if SPIN <= addr < SPIN + 34:                     # (a wait: in bigger steps)
            self.cycles += 14
        if addr == self.back:
            self.board.live, self.back = False, None
        if self.until is not None and self.cycles >= self.until and self.stop is None:
            self.stop = "time"
            uc.reg_write(UC_RISCV_REG_PC, addr)
            uc.emu_stop()

    def on_visit(self, uc, addr, size, _):
        self.board.live, self.back = True, uc.reg_read(UC_RISCV_REG_RA)

    # --- the chip -----------------------------------------------------------
    def pin(self, p, reg):
        port, n = (0, p) if p < 16 else (1, p - 16)
        return self.get(GPIO + port * 0x20 + reg + n // 8) >> n % 8 & 1

    def rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if a == base.SYS + 0x5A and self.cycles < self.done:
            self.cycles = int(self.done)                 # (the code waits for it)
        if a == base.SYS + 0x5C and size >= 2 and not self.get(base.SYS + 0x59) & 0x08:
            return self.raw
        if a in (GPIO + 4, GPIO + 0x24) and size == 4:   # PIN, all 32 of them
            d, o, pu = (hs.u32(self, a - 4 + r) for r in (0, 8, 0x10))
            return (o & d) | (pu & ~d) & 0xFFFFFFFF
        return super().rd(uc, off, size, _)

    def wr(self, uc, off, size, value, _):
        a = 0x40000000 + off
        gpio = GPIO <= a < GPIO + 0x40
        super().wr(uc, off, size, value, _)
        if gpio and a & 0x1F in (0xC, 0x18):             # CLR, SET: the output latch
            for i in range(4):
                at, bits = (a & ~0x1F) + 8 + i, value >> 8 * i & 0xFF
                self.regs[at] = self.get(at) & ~bits if a & 0x1F == 0xC else self.get(at) | bits
        if a == base.SYS + 0x5A and value & 1:
            self.convert(self.get(base.SYS + 0x58))
        if gpio and self.until is not None:
            self.board.moved(self.cycles)

    def convert(self, ch):
        b, t = self.board, self.cycles + 4 / 4 * US      # (sampled in the first four clocks)
        self.done = self.cycles + ADC_US * US
        group = b.at, b.live
        if group != self.group:                          # another address, or a live reading
            self.group, self.seen = group, set()
            b.scans += not b.live
            b.lives += b.live
        k = b.key_of.get(b.sel * len(b.ch) + b.ch.index(ch)) if b.sel is not None and ch in b.ch else None
        if ch not in self.seen:
            self.seen.add(ch)
            b.reads.setdefault(k, []).append(self.cycles)
        self.raw = 1024 + round(b.read(ch, t) * 3071 / 4095)


def scan(name):
    """Every key at its own depth: read right, and how long a scan takes"""
    kb = Kb(name)
    b = kb.board
    b.press = {k: (k * 7 % 11) / 11 for k in range(b.nk)}
    kb.run_us(12_000)
    off = max(abs(x - y) for x, y in zip(kb.values(), b.want()))
    us, live, gaps = bm._scan(kb, 10_000)
    bm.ok(off <= 4, f"{name}: keys at every depth read right (within {off} counts), {us:.0f} us a scan")


def main():
    for name in OPT.get("boards", "mux,wire,counter,power,enables").split(","):
        scan(name)
        if "live" in OPT or "swl_visit" in S:
            bm.live_checks(Kb, name)
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
