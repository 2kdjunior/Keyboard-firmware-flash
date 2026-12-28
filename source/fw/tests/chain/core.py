# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The running part of the chain tests (board_model.py) for a chip whose own
test has set up Unicorn: time (one instruction a cycle), events at a time,
interrupts taken between two blocks of code. A chip gives enter_irq(),
irq_ready() and its registers."""
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, Uc, UcError


def QuickUc(*what):
    """Leaves out the chip tests' look at every single instruction (slow)"""
    uc = Uc(*what)
    add = uc.hook_add

    def hook_add(kind, fn, *a, **k):
        return 0 if kind == UC_HOOK_CODE and not a and not k else add(kind, fn, *a, **k)
    uc.hook_add = hook_add
    return uc


class Core:
    PC = None                   # register number
    slow = 1                    # cycles an instruction takes (more: a slower
                                # CPU than the real one, and a faster test)

    def begin(self, uc, syms, us, pc, thumb=0):
        self.uc, self.S, self.us, self.pc = uc, syms, us, pc
        self.cycles, self.events = 0, []
        self.until, self.passes, self.want_passes = None, 0, 1 << 60
        self.stop = None
        self.isrs = 0
        self.fault = ""
        self.settles = []
        self.poke = None
        self.stack = 1 << 32
        self.thumb = thumb
        self.block = 0
        # (the small images have it inside main)
        self.at_scan = syms.get("matrix_scan", syms.get("board_task", 0)) & ~1
        self.at_start = syms.get("sa_chain_start", -2) & ~1
        uc.hook_add(UC_HOOK_BLOCK, self.on_block)

    def r32(self, a): return int.from_bytes(self.uc.mem_read(a, 4), "little")
    def u8(self, a): return self.uc.mem_read(a, 1)[0]
    def now(self): return self.cycles
    def frames(self): return self.r32(self.S["sa_frames"]) if "sa_frames" in self.S else self.passes
    def chain_on(self): return "sa_ch_on" in self.S and bool(self.u8(self.S["sa_ch_on"]))
    def fails(self): return self.u8(self.S["sa_chain_fails"])

    def values(self):
        d = self.uc.mem_read(self.S["sa_values"], 2 * self.board.nk)
        return [int.from_bytes(d[2 * i:2 * i + 2], "little") for i in range(self.board.nk)]

    def loop(self, n=1):
        self.want_passes = self.passes + n
        self.until = None
        self.go()

    def run_us(self, us):
        self.want_passes = 1 << 60
        self.until = self.cycles + us * self.us
        self.go()

    def wait_scan(self, most_ms=400):
        """Until the first scan of the board (whichever way)"""
        end = self.cycles + most_ms * 1000 * self.us
        while not self.chain_on() and self.cycles < end and self.passes < 40:
            self.run_us(1000)

    def after(self, t, what, *data):
        self.events.append((t, what, data))
        self.events.sort(key=lambda e: e[0])

    def leave(self, why):
        """Stop before the block at hand. (The program counter is written as
        well: a stop alone may leave a stale one in Unicorn)"""
        self.stop = why
        self.uc.reg_write(self.PC, self.block | self.thumb)
        self.uc.emu_stop()

    def memory(self, addr, data):
        """What a DMA writes (from an event)"""
        self.write = addr, data
        self.leave("data")

    def go(self):
        while True:
            try:
                self.uc.emu_start(self.pc | self.thumb, 0xFFFFFFFE)
            except UcError as e:
                raise SystemExit(f"{e} at {self.uc.reg_read(self.PC):#x}")
            self.pc = self.uc.reg_read(self.PC)
            why, self.stop = self.stop, None
            if why == "data":
                self.uc.mem_write(*self.write)
            elif why == "poke":
                # Settings the keyboard starts its scan with (include/soul.h:
                # learn_off, learn_settle, 5 and 4 bytes from the end)
                at = self.r32(self.S["soul_settings"])
                size = int.from_bytes(self.uc.mem_read(at + 6, 2), "little")
                assert 500 < size < 8000, "Soul's settings are there before the first scan"
                self.uc.mem_write(at + size - 5, bytes(self.poke))
                self.poke = None
            elif why == "irq":
                self.isrs_in()
                self.enter_irq()
            elif why == "time":
                return
            elif why is None and self.may_stop(self.pc):
                continue
            else:
                raise SystemExit(f"stopped ({why}) at {self.pc:#x}")

    def may_stop(self, pc):
        """Unicorn stops by itself after flash was written from a hook"""
        return False

    def mid(self):
        """In the middle of something that can't be left here"""
        return False

    def isrs_in(self):
        pass

    def on_block(self, uc, addr, size, _):
        self.block = addr
        now = self.cycles = self.cycles + (size // 3 or 1) * self.slow
        if self.stop:
            return
        if addr == self.at_scan:
            self.passes += 1
            if self.passes >= self.want_passes:
                self.want_passes = 1 << 60
                return self.leave("time")
        if self.poke and addr == self.at_start:
            return self.leave("poke")
        if not (self.events and self.events[0][0] <= now or self.until is not None and now >= self.until
                or self.irq_ready()) or self.mid():
            return
        while self.events and self.events[0][0] <= now:
            t, what, data = self.events.pop(0)
            what(t, *data)
            if self.stop:
                return
        if self.until is not None and now >= self.until:
            return self.leave("time")
        if self.irq_ready():
            self.leave("irq")


from unicorn import arm_const as A          # noqa: E402

RETURN = 0x60000000                         # a page for the end of a handler
SAVED = [getattr(A, f"UC_ARM_REG_{n}") for n in
         ["R0", "R1", "R2", "R3", "R12", "LR", "SP", "XPSR", "FPSCR"] + [f"S{i}" for i in range(16)]]


class CortexM(Core):
    """SysTick, the cycle counter and interrupts of a Cortex-M4. The chip gives
    `irqs` (number: handler name) and `lines` (numbers now asked for)."""
    PC = A.UC_ARM_REG_PC
    irqs = {}

    def begin_arm(self, uc, syms, us):
        uc.mem_map(RETURN & ~0xFFF, 0x1000)
        uc.mem_write(RETURN, b"\x00\xbf" * 8)
        sp, pc = (int.from_bytes(uc.mem_read(self.vectors + 4 * i, 4), "little") for i in range(2))
        uc.reg_write(A.UC_ARM_REG_SP, sp)
        self.begin(uc, syms, us, pc & ~1, 1)
        self.sys = {}
        self.t0, self.tick_pend, self.round = 0, False, False
        self.tick_no = 0
        self.nvic = set()
        self.lines = set()
        self.saved = None

    def mid(self):
        """In an IT block (Unicorn may start one of its own there): a handler put in
        would skip its first instructions"""
        return bool(self.uc.reg_read(A.UC_ARM_REG_XPSR) & 0x0600FC00)

    def tick(self, t, no):
        if no != self.tick_no:
            return
        self.round = True
        if self.sys.get(0xE010, 0) & 2:
            self.tick_pend = True
        self.after(t + self.sys.get(0xE014, 0) + 1, self.tick, no)

    def ppb_rd(self, off):
        if off == 0x1004:
            self.cycles += 2
            return self.cycles & 0xFFFFFFFF
        if off == 0xE010:
            v = self.sys.get(off, 0) & 7 | self.round << 16
            self.round = False
            return v
        return self.sys.get(off & ~3, 0)

    def ppb_wr(self, off, v):
        if off == 0xE010:
            was = self.sys.get(off, 0)
            self.sys[off] = v & 7
            if v & 1 and not was & 1:
                self.tick_no += 1
                self.after(self.cycles + self.sys.get(0xE014, 0) + 1, self.tick, self.tick_no)
            elif not v & 1:
                self.tick_no += 1
            return
        if off == 0xE018:
            self.round = False
            if self.sys.get(0xE010, 0) & 1:
                self.tick_no += 1
                self.after(self.cycles + self.sys.get(0xE014, 0) + 1, self.tick, self.tick_no)
            return
        if off == 0xED04:
            if v & 1 << 26:
                self.tick_pend = True
            if v & 1 << 25:
                self.tick_pend = False
            return
        for base, on in ((0xE100, True), (0xE180, False)):
            if base <= off < base + 0x20:
                for i in range(32):
                    if v >> i & 1:
                        n = (off - base) * 8 + i
                        (self.nvic.add if on else self.nvic.discard)(n)
                return
        self.sys[off & ~3] = v

    def irq_ready(self):
        if self.saved is not None:
            if self.block == RETURN:
                return True
            return False
        return (self.tick_pend or bool(self.lines & self.nvic)) and not self.uc.reg_read(A.UC_ARM_REG_PRIMASK) & 1

    def enter_irq(self):
        uc = self.uc
        if self.saved is not None:              # the handler is done
            regs, self.pc = self.saved
            for r, v in zip(SAVED, regs):
                uc.reg_write(r, v)
            self.saved = None
            self.cycles += 10
            return
        if self.tick_pend:
            self.tick_pend, name = False, "SysTick_Handler"
        else:
            name = self.irqs[min(self.lines & self.nvic)]
        self.saved = [uc.reg_read(r) for r in SAVED], self.pc
        uc.reg_write(A.UC_ARM_REG_SP, (self.saved[0][6] - 0x68) & ~7)
        uc.reg_write(A.UC_ARM_REG_LR, RETURN | 1)
        self.pc = self.S[name] & ~1
        self.isrs += name != "SysTick_Handler" or self.count_ticks
        self.cycles += 12

    count_ticks = False
