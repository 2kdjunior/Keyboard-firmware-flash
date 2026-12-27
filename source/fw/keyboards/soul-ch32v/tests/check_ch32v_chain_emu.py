#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The scan that runs by itself on the CH32V30x (TIM3, ADC1 + ADC2 together,
DMA1, soul_ch32v_hw.c), in Unicorn with the keyboard modelled
(fw/tests/chain/board_model.py).

    python3 check_ch32v_chain_emu.py build/soul-ch32v [boards=mux,power] [speed=1] [live=mux] [reset=1]

What the model has: TIM3 once to its overflow, both ADCs' sequences at 12 MHz
with their sample times, the two results in one word, DMA1 channel 1 with its
interrupt, an ADC conversion started by software that takes its time, and one
instruction a cycle. It is a model: a real chip will differ in detail.

Checks: every wiring reads right with the scan running by itself, two ADCs that
disagree or a chip without the second one falls back to ADC1 alone, a scan that
stops is replaced by the plain one, forgotten wiring stops it, the learnt
settle is used and right. live=: the readings between the addresses ("always
reading") on these boards. reset=1: a profile, then all settings, put back to
the defaults while a key is held (the defaults are made in the memory of the
measured noise, EECONFIG_SCRATCH_NOISE): the settings are what they were at the
first start, no key goes down or up, the noise is measured again.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[2] / "tests" / "chain")]
import board_model as bm                    # noqa: E402
import check_ch32v_emu as base              # noqa: E402
from unicorn import UcError                 # noqa: E402
from unicorn import riscv_const as R        # noqa: E402

OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
ARGS = [a for a in sys.argv[1:] if "=" not in a] or ["build/soul-ch32v"]
FOLDER = Path(ARGS[0]) if Path(ARGS[0]).is_absolute() else base.ROOT / ARGS[0]
S = base.symbols(FOLDER / "firmware.elf")
IMAGE = (FOLDER / "firmware.bin").read_bytes()
US = 96
ADC, TIM3, DMA = 0x40012400, 0x40000400, 0x40020000
GPIOA = base.GPIOA
SAMPLE = [1.5, 7.5, 13.5, 28.5, 41.5, 55.5, 71.5, 239.5]
REGS = [getattr(R, f"UC_RISCV_REG_X{i}") for i in range(1, 32)]
ok = bm.ok


class Kb(base.Run):
    us = US
    S = S
    used = None

    def __init__(self, name, *, gains=None, no_adc2=False, noise=0.0, tau=None, chip=None, settle=None, learn=False, learnt=0, ms=60):
        self.board = b = bm.Board(name, US, noise=noise, tau=tau)
        b.gains = gains or {}
        b.level = lambda p: self.regs.get(GPIOA + p // 16 * 0x400 + 0xC, 0) >> p % 16 & 1
        b.pull = self.pull
        self.no_adc2 = no_adc2
        # Settings the keyboard starts its scan with: the default settle and no
        # learning, unless asked (what it learns is the same on every chip,
        # keyboards/soul-at32/tests/chain_emu.py)
        self.poke = None if learn else (0 if learnt else 1, learnt)
        self.fault = ""
        self.settles = []
        self.events = []        # [cycle, what, data]
        self.pend = self.irq_en = self.in_isr = False
        self.isrs = self.swdone = 0
        self.dma = None
        self.until = None
        self.stack = 1 << 32
        if chip is None:
            origin = S["_ch32_vectors"]
            user = base.USER_64K if S["_ch32_ram_kb"] <= 64 else base.USER_128K
            chip = base.Chip(IMAGE, origin, base.V307, user, 12_000_000, True, 64 if S["_ch32_ram_kb"] <= 64 else 128)
            if Kb.used:                     # its settings page is made already
                chip.flash[:] = Kb.used
            at32, wire = b.blocks(settle)
            for sym, data in (("_sa_page", at32), ("_sw_page", wire)):
                at = S[sym] - base.FLASH_BASE
                chip.flash[at:at + len(data)] = data
        super().__init__(chip, S, loops=10**9)
        self.loop()
        if not Kb.used:
            Kb.used = self.first_start()
        self.run_us(ms * 1000)

    def first_start(self):
        wiped = bytearray(self.chip.flash)
        for sym in ("_sa_page", "_sw_page"):
            at = S[sym] - base.FLASH_BASE
            wiped[at:at + 4096] = b"\x39\xe3" * 2048
        return bytes(wiped)

    # --- what the harness asks ---------------------------------------------
    def now(self): return self.cycles
    def frames(self): return self.u32(S["sa_frames"]) if "sa_frames" in S else self.loops   # (older builds: a walk a pass)
    def chain_on(self): return "sa_ch_on" in S and bool(self.u8(S["sa_ch_on"]))
    def fails(self): return self.u8(S["sa_chain_fails"])
    def dual(self): return bool(self.u8(S["ch_dual"]))

    def values(self):
        d = self.uc.mem_read(S["sa_values"], 2 * self.board.nk)
        return [int.from_bytes(d[2 * i:2 * i + 2], "little") for i in range(self.board.nk)]

    def forget(self):
        self.uc.mem_write(S["sa_chain_fails"], b"\0")

    # --- running ------------------------------------------------------------
    def loop(self, n=1):
        self.loops_wanted = self.loops + n
        self.until = None
        self.go_on()

    def run_us(self, us):
        self.loops_wanted = 1 << 60
        self.until = self.cycles + us * US
        self.go_on()

    def go_on(self):
        uc = self.uc
        if not hasattr(self, "pc"):
            self.pc = self.chip.origin
        self.stop = None
        while True:
            try:
                uc.emu_start(self.pc, 0xFFFFFFFF)
            except UcError as e:
                raise SystemExit(f"{e} at {uc.reg_read(R.UC_RISCV_REG_PC):#x}")
            self.pc = uc.reg_read(R.UC_RISCV_REG_PC)
            if self.stop == "data":
                self.stop = None
                uc.mem_write(*self.write)
                continue
            if self.stop == "poke":
                self.stop = None
                at = self.u32(S["soul_settings"])
                size = int.from_bytes(uc.mem_read(at + 6, 2), "little")
                assert 1000 < size < 8000, "Soul's settings are there before the first scan"
                uc.mem_write(at + size - 5, bytes(self.poke))
                self.poke = None
                continue
            if self.stop == "irq":
                self.stop = None
                self.interrupt()
                continue
            if self.stop is None:
                raise SystemExit(f"stopped at {self.pc:#x}")
            if self.stop not in ("loop", "time"):
                raise SystemExit(f"{self.stop} at {self.pc:#x}")
            return

    def interrupt(self):
        """Enter DMA1_Channel1_IRQHandler, as the core does; mret comes back"""
        uc = self.uc
        uc.reg_write(R.UC_RISCV_REG_MEPC, self.pc)
        m = uc.reg_read(R.UC_RISCV_REG_MSTATUS)
        uc.reg_write(R.UC_RISCV_REG_MSTATUS, (m & ~0x88) | (m & 8) << 4 | 0x1800)
        self.pend = False
        self.in_isr = True
        self.isrs += 1
        self.pc = S["DMA1_Channel1_IRQHandler"]
        self.back = uc.reg_read(R.UC_RISCV_REG_MEPC)
        self.cycles += 12

    def leave(self, why, addr):
        # (The counter written as well: a stop alone may leave a stale one)
        self.stop = why
        self.uc.reg_write(R.UC_RISCV_REG_PC, addr)
        self.uc.emu_stop()

    def on_block(self, uc, addr, size, _):
        self.block = addr
        self.cycles += max(1, size // 3)
        sp = uc.reg_read(R.UC_RISCV_REG_SP)
        if base.RAM_BASE < sp < self.stack:
            self.stack = sp
        if self.in_isr and addr == self.back and uc.reg_read(R.UC_RISCV_REG_MSTATUS) & 8:
            self.in_isr = False
        if self.poke and addr == S.get("sa_chain_start") and self.stop is None:
            self.leave("poke", addr)
            return
        while self.events and self.events[0][0] <= self.cycles:
            t, what, data = self.events.pop(0)
            what(t, *data)
        if self.pend and self.irq_en and not self.in_isr and self.stop is None and uc.reg_read(R.UC_RISCV_REG_MSTATUS) & 8:
            self.leave("irq", addr)
        elif self.until is not None and self.cycles >= self.until and self.stop is None:
            self.leave("time", addr)

    def after(self, t, what, *data):
        self.events.append((t, what, data))
        self.events.sort(key=lambda e: e[0])

    # --- the chip -----------------------------------------------------------
    def pull(self, p):
        cfg = self.regs.get(GPIOA + p // 16 * 0x400 + (4 if p % 16 > 7 else 0), 0x44444444) >> p % 8 * 4 & 15
        assert not cfg & 3 or not self.chain_on(), "a row power pin is driven"
        return self.regs.get(GPIOA + p // 16 * 0x400 + 0xC, 0) >> p % 16 & 1 if cfg == 8 else None

    def seq(self, adc):
        a = adc
        n = (self.regs.get(a + 0x2C, 0) >> 20 & 15) + 1
        out = []
        for p in range(n):
            reg, sh = (0x34, p) if p < 6 else (0x30, p - 6) if p < 12 else (0x2C, p - 12)
            ch = self.regs.get(a + reg, 0) >> 5 * sh & 31
            smp = self.regs.get(a + (0x10 if ch < 10 else 0xC), 0) >> ch % 10 * 3 & 7
            out.append((ch, SAMPLE[smp]))
        return out

    def overflow(self, t, start):
        if start != self.tim_start or self.fault == "dead":
            return
        self.regs[TIM3] &= ~1
        assert self.regs.get(TIM3 + 4, 0) == 0x20, "TIM3 gives its update out"
        c2 = self.regs.get(ADC + 8, 0)
        if not c2 & 1 or not c2 & 1 << 20 or c2 >> 17 & 7 != 4:
            return
        two = self.regs.get(ADC + 4, 0) >> 16 & 15 == 6
        a = self.seq(ADC)
        b = self.seq(ADC + 0x400) if two and not self.no_adc2 else None
        if b:
            assert len(a) == len(b), "both sequences have the same length"
            c = self.regs.get(ADC + 0x408, 0)
            assert c & 1 and c & 1 << 20 and c >> 17 & 7 == 7, "ADC2 waits for ADC1"
        assert self.dma and self.dma[1] == len(a), "DMA takes the whole sequence"
        self.settles.append((t - self.board.at) / US)
        self.board.sequence([[c for c, _ in q] for q in (a, b or [])], t)
        words = b""
        for i, (ch, smp) in enumerate(a):
            end = t + smp * 8
            v = self.board.read(ch, end, 1)
            if b:
                assert b[i][0] != ch, "one input on both ADCs at once"
                assert b[i][1] == smp, "both sample as long"
                v |= self.board.read(b[i][0], end, 2) << 16
            t = end + 12.5 * 8
            words += v.to_bytes(4, "little")
        self.after(t, self.all_in, words, self.dma)

    def all_in(self, t, words, dma):
        if dma is not self.dma:
            return
        self.dma = None
        self.regs[DMA] = self.regs.get(DMA, 0) | 3
        self.pend = self.fault != "noirq"
        # (Unicorn does not take a memory write from inside this hook: stop)
        self.write = dma[0], words
        self.leave("data", self.block)

    def rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if a & ~3 in (ADC, ADC + 0x400):
            return 2 if self.cycles >= self.swdone else 0
        if a & ~3 in (ADC + 8, ADC + 0x408):
            return self.regs.get(a & ~3, 0) & ~0xC
        if a & ~3 == ADC + 0x4C:
            return self.swval
        return super().rd(uc, off, size, _)

    def wr(self, uc, off, size, value, _):
        a = 0x40000000 + off
        gpio = GPIOA <= a < GPIOA + 5 * 0x400
        if a == ADC + 8 and value & 1 << 22 and value >> 17 & 7 == 7:
            ch, smp = self.seq(ADC)[0]
            self.board.live = False
            self.swval = self.board.read(ch, self.cycles + smp * 8, 1)
            self.swdone = self.cycles + (smp + 12.5) * 8
        elif a == TIM3 and not value & 1:
            self.tim_start = None
        elif a == TIM3:
            assert value & 8, "one overflow"
            self.tim_start = self.cycles
            # (its divider counts from the update sa_port_setup makes)
            self.after(self.cycles + (self.regs.get(TIM3 + 0x2C, 0) + 1 - self.regs.get(TIM3 + 0x24, 0)) *
                       (self.regs.get(TIM3 + 0x28, 0) + 1), self.overflow, self.cycles)
        elif a == DMA + 4:
            self.regs[DMA] = self.regs.get(DMA, 0) & ~value
            if value & 2:
                self.pend = False
            return
        elif a == DMA + 8:
            self.dma = None
            if value & 1:
                assert value & 0x3FFF == 0x3A83 | (value & 0x3000), f"DMA settings {value:#x}"
                assert self.regs[DMA + 0x10] == ADC + 0x4C
                self.dma = (self.regs[DMA + 0x14], self.regs[DMA + 0xC])
        super().wr(uc, off, size, value, _)
        if gpio:
            self.board.moved(self.cycles)

    def wr_core(self, uc, off, size, value, _):
        super().wr_core(uc, off, size, value, _)
        if off == 0x100 and value & 1 << 27:
            self.irq_en = True
        elif off == 0x180 and value & 1 << 27:
            self.irq_en = False


FACTORY_RESET, RESET_PROFILE, SET_ACTUATION = 3, 11, 131


def resets(start):
    """COMMAND_RESET_PROFILE and COMMAND_FACTORY_RESET on a keyboard in use"""
    kb = start("mux", noise=1.5)
    b, uc = kb.board, kb.uc
    uc.mem_write(S["_usbd_dev"], b"\1")      # (a PC talks: else it restarts on the other USB port)
    flips = [0]                             # keys that changed by themselves
    held = b.nk // 2

    def settings():
        return bytes(uc.mem_read(S["wl_cache"], 8192))

    def counted():
        """How many idle readings are in each key's noise, and is it one"""
        z = S["soul_noise"]
        rows = [bytes(uc.mem_read(z + 40 * k, 40)) for k in range(b.nk)]
        n = [int.from_bytes(r[6:8], "little") for r in rows]
        wide = [int.from_bytes(r[4:6], "little") - int.from_bytes(r[2:4], "little") for r in rows]
        return n, wide

    def down():
        return {k for k in range(b.nk) if bm._pressed(kb, k)}

    def run(ms):
        for _ in range(ms):
            kb.run_us(1000)
            flips[0] += down() != {held}

    def command(*data):
        assert not kb.u8(S["command_request_pending"])
        uc.mem_write(S["in_buf"], bytes(data).ljust(64, b"\0"))
        uc.mem_write(S["command_request_pending"], b"\1")
        uc.mem_write(S["command_response_pending"], b"\0")
        for _ in range(4000):
            kb.run_us(100)
            flips[0] += down() != {held}
            if not kb.u8(S["command_request_pending"]):
                break
        return kb.u8(S["out_buf"]) == data[0]

    def change(profile):                    # (0.3 mm, no Rapid Trigger, on keys 3 and 4)
        return command(SET_ACTUATION, profile, 3, 2, *(20, 0, 0, 0) * 2)

    while int.from_bytes(uc.mem_read(S["key_matrix"] + 4, 2), "little") == 4095:
        kb.run_us(5000)
    new = settings()
    b.press = {held: 0.7}
    kb.run_us(30_000)
    run(2500)
    n, wide = counted()
    ok(sum(x > 100 for x in n) >= b.nk - 1 and not flips[0], f"reset: one key held, the noise of the others measured ({min(n)} to {max(n)} readings)")
    ok(change(1), "  a change in profile 2")
    one = settings()
    ok(change(0), "  ... and in the profile in use")
    both = settings()
    ok(new != one != both, "  both are in the settings")
    fine = command(RESET_PROFILE, 1)
    now = settings()
    n, wide = counted()
    ok(fine and [i for i in range(8192) if now[i] != both[i]] == [i for i in range(8192) if new[i] != one[i]]
       and all(now[i] == new[i] for i in range(8192) if new[i] != one[i]),
       "  profile 2 reset: its settings as at the first start, nothing else changed")
    ok(max(n) < 60 and max(wide) < 40, f"  the noise starts again ({max(n)} readings, none that are not)")
    ok(command(RESET_PROFILE, 0) and settings() == new, "  the profile in use reset: all as at the first start")
    run(300)
    ok(kb.chain_on() and kb.fails() == 0 and not flips[0], "  the key stays down, no other one moves, the scan runs on")
    # (This test keeps the settle from being learnt, Kb.poke: a reset ends that)
    at = kb.u32(S["soul_settings"]) - S["wl_cache"]
    at += int.from_bytes(new[at + 6:at + 8], "little") - 5
    ok(change(1) and change(0) and settings() != new and command(FACTORY_RESET)
       and settings() == new[:at] + bytes(2) + new[at + 2:],
       "  all settings reset: as at the first start")
    run(2500)
    n, wide = counted()
    ok(sum(x > 100 for x in n) >= b.nk - 1 and max(wide) < 40 and not flips[0] and kb.chain_on(),
       f"  2.5 s later: the noise is known again ({min(n)} to {max(n)} readings), still only the held key is down")
    b.press = {}
    kb.run_us(30_000)
    ok(not down(), "  let go: up")
    again = start("mux", chip=kb.chip)
    ok(bytes(again.uc.mem_read(S["wl_cache"], 8192)) == new, "  plugged in again: the same settings")


def main():
    names = OPT.get("boards", ",".join(bm.BOARDS)).split(",")
    start = Kb
    if "speed" in OPT:
        for n in names:
            kb = start(n, learnt=int(OPT.get("learnt", 0)))
            us, seen = bm.scan_us(kb)
            print(f"{n:8} {'by itself' if kb.chain_on() else 'plain'}: {us:.0f} us, {kb.board.nk * 1e6 / us:,.0f} readings/s, "
                  f"the matrix takes one every {seen:.0f} us, "
                  f"stack used {S['_estack'] - kb.stack}", flush=True)
        return
    if "live" in OPT:
        for n in OPT["live"].split(","):
            bm.live_checks(start, n)
        print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
        sys.exit(1 if bm.FAILS else 0)
    if "reset" in OPT:
        resets(start)
        print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
        sys.exit(1 if bm.FAILS else 0)
    bm.checks(start, names)
    print("  stack: at most", S["_estack"] - start(names[0]).stack, "bytes")
    kb = start("mux")
    ok(kb.dual(), "two ADCs together")
    kb = start("mux", gains={2: 0.97})
    ok(kb.chain_on() and max(abs(a - b) for a, b in zip(kb.values(), kb.board.want())) <= 3,
       f"an ADC2 that reads 3 % less: right all the same ({'both' if kb.dual() else 'ADC1 alone'})")
    kb = start("mux", no_adc2=True)
    ok(kb.chain_on() and not kb.dual() and max(abs(a - b) for a, b in zip(kb.values(), kb.board.want())) <= 3,
       "no answer from ADC2: ADC1 alone")
    print(f"\n{len(bm.FAILS)} failed" if bm.FAILS else "\nall checks passed")
    sys.exit(1 if bm.FAILS else 0)


if __name__ == "__main__":
    main()
