# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""The keyboards the Rapid Trigger + scenario (scenario.py) runs on: each
build's own emulator test, with its clock counted in C (fast.py) and a finger
on its keys. make(build, root) -> a scenario.Rig."""
import ctypes
import importlib.util
import math
import subprocess
import sys
from pathlib import Path

import fast
from scenario import Rig

from unicorn import UC_HOOK_BLOCK, UcError


def sizes(elf, *names):
    """Bytes of these symbols in the image"""
    for nm in ("arm-none-eabi-nm", "riscv-none-elf-nm", "riscv32-unknown-elf-nm", "nm"):
        try:
            out = subprocess.run([nm, "-S", str(elf)], capture_output=True, text=True)
        except OSError:
            continue
        if out.returncode == 0:
            got = {}
            for l in out.stdout.splitlines():
                p = l.split()
                if len(p) == 4 and p[3].split(".")[0] in names:
                    got[p[3].split(".")[0]] = int(p[1], 16)
            return got
    return {}


class FastCore:
    """In front of a fw/tests/chain/core.py emulator: its clock in C. The
    order of things is that of core.Core.on_block; only the Python function
    that was called for every block of code is gone."""
    _st = None
    RETURN = 0

    def begin(self, uc, syms, us, pc, thumb=0):
        st = fast.native(uc, self.PC, thumb, self.slow)
        if st is None:
            return super().begin(uc, syms, us, pc, thumb)
        add = uc.hook_add
        uc.hook_add = lambda kind, fn, *a, **k: 0 if kind == UC_HOOK_BLOCK else add(kind, fn, *a, **k)
        super().begin(uc, syms, us, pc, thumb)
        uc.hook_add = add
        st.cycles = int(self.__dict__.pop("_cycles", 0))
        self._st = st
        self._retry = self._at = False

    @property
    def cycles(self):
        st = self._st
        return st.cycles if st is not None else self.__dict__.get("_cycles", 0)

    @cycles.setter
    def cycles(self, v):
        if self._st is not None:
            self._st.cycles = int(v)
        else:
            self.__dict__["_cycles"] = v

    @property
    def slow(self):
        return self.__dict__.get("_slow", type(self).slow_first)

    @slow.setter
    def slow(self, v):
        self.__dict__["_slow"] = v
        if self._st is not None:
            self._st.slow = v

    slow_first = 1

    def after(self, t, what, *data):
        super().after(t, what, *data)
        st = self._st
        if st is not None and t < st.deadline:
            st.deadline = max(0, math.ceil(t))

    def hint(self):
        """An interrupt may be waiting (whether it can be taken: irq_ready)"""
        return True

    def due(self):
        """When an interrupt comes by the clock alone (the cycle)"""
        return fast.NEVER

    def io(self):
        """Something changed: an interrupt may wait now"""
        st = self._st
        if st is not None and self.hint():
            st.ask = 1

    def go(self):
        st = self._st
        if st is None:
            return super().go()
        uc, never = self.uc, 1 << 60
        while True:
            if self._at and self._look():
                return
            st.watch[0] = self.at_scan if self.want_passes < never and self.at_scan > 0 else 0
            st.watch[1] = self.at_start if self.poke and self.at_start > 0 else 0
            st.watch[2] = self.RETURN if getattr(self, "saved", None) is not None else 0
            d = min(self.events[0][0] if self.events else fast.NEVER, self.due())
            if self.until is not None and self.until < d:
                d = self.until
            st.deadline = min(fast.NEVER, max(0, math.ceil(d)))
            st.ask = 1 if self._retry or self.hint() else 0
            st.skip = 1 if self._at and self.pc == st.block else 0
            st.hit = 0
            self._at = self._retry = False
            try:
                uc.emu_start(self.pc | self.thumb, 0xFFFFFFFE)
            except UcError as e:
                raise SystemExit(f"{e} at {uc.reg_read(self.PC):#x}")
            self.pc = uc.reg_read(self.PC)
            hit = st.hit
            if not hit:
                why, self.stop = self.stop, None
                if why is None and self.may_stop(self.pc):
                    continue
                raise SystemExit(f"stopped ({why}) at {self.pc:#x}")
            # At the start of a block, which is counted: as core.Core.on_block
            self.block = st.block
            self._at = True
            if hit & 4:
                self.passes += 1
                if self.passes >= self.want_passes:
                    self.want_passes = never
                    return
            if hit & 8 and self.poke:
                at = self.r32(self.S["soul_settings"])
                size = int.from_bytes(uc.mem_read(at + 6, 2), "little")
                assert 500 < size < 8000, "Soul's settings are there before the first scan"
                uc.mem_write(at + size - 5, bytes(self.poke))
                self.poke = None

    def _look(self):
        """What on_block does at the start of a block -> the time is up"""
        st, uc = self._st, self.uc
        while True:
            now = st.cycles
            if not (self.events and self.events[0][0] <= now or self.until is not None and now >= self.until
                    or self.irq_ready()):
                return False
            if self.mid():
                self._retry = True          # (at the next block)
                return False
            while self.events and self.events[0][0] <= now:
                t, what, data = self.events.pop(0)
                what(t, *data)
                if self.stop:
                    break
            if self.stop == "data":
                self.stop = None
                uc.mem_write(*self.write)
                continue
            if self.stop:
                raise SystemExit(f"stopped ({self.stop}) at {self.pc:#x}")
            if self.until is not None and now >= self.until:
                return True
            if self.irq_ready():
                self.isrs_in()
                self.enter_irq()
                self._at = False
            return False


class _Set(set):
    owner = None

    def add(self, x):
        set.add(self, x)
        if self.owner is not None:
            self.owner.io()


class ArmFast(FastCore):
    """... for core.CortexM. The registers a handler must give back are read
    and written in one call each (25 calls each way took a third of the time)"""
    RETURN = 0x60000000

    def hint(self):
        return getattr(self, "saved", None) is None and (self.tick_pend or bool(self.lines & self.nvic))

    # (An interrupt asked for or let in, from a register write or an event:
    # the clock in C is told to stop at the next block)
    def _watched(name):
        def get(self):
            return self.__dict__["_" + name]

        def put(self, v):
            if isinstance(v, set):
                v = _Set(v)
                v.owner = self
            self.__dict__["_" + name] = v
            if v:
                self.io()
        return property(get, put)
    lines, nvic, tick_pend = _watched("lines"), _watched("nvic"), _watched("tick_pend")
    del _watched

    def enter_irq(self):
        import core
        from unicorn import arm_const as A
        from unicorn.unicorn_py3.unicorn import uclib
        uc, n = self.uc, len(core.SAVED)
        if "_ids" not in self.__dict__:
            self._ids = (ctypes.c_int * n)(*core.SAVED)
            self._vals = (ctypes.c_uint32 * n)()
            self._ptrs = (ctypes.c_void_p * n)(*[ctypes.addressof(self._vals) + 4 * i for i in range(n)])
        if self.saved is not None:              # the handler is done
            regs, self.pc = self.saved
            ctypes.memmove(self._vals, regs, 4 * n)
            assert not uclib.uc_reg_write_batch(uc._uch, self._ids, self._ptrs, n)
            self.saved = None
            self.cycles += 10
            return
        if self.tick_pend:
            self.tick_pend, name = False, "SysTick_Handler"
        else:
            name = self.irqs[min(self.lines & self.nvic)]
        assert not uclib.uc_reg_read_batch(uc._uch, self._ids, self._ptrs, n)
        self.saved = bytes(self._vals), self.pc
        uc.reg_write(A.UC_ARM_REG_SP, (self._vals[6] - 0x68) & ~7)
        uc.reg_write(A.UC_ARM_REG_LR, self.RETURN | 1)
        self.pc = self.S[name] & ~1
        self.isrs += name != "SysTick_Handler" or self.count_ticks
        self.cycles += 12


class ChainRig(Rig):
    """A keyboard of fw/tests/chain/board_model.py: 700 counts for the whole
    travel there, so a reading is set exactly (its noise is the model's)"""

    def __init__(self, kb, name, note, elf=None, slots=8):
        self.kb, self.name, self.note, self.slots = kb, name, note, slots
        self.S = kb.S
        self.sizes = sizes(elf, "rtp_slots") if elf else {}
        if "_usbd_dev" in self.S:           # (a PC talks: else it restarts on the other USB port)
            kb.uc.mem_write(self.S["_usbd_dev"], b"\1")
        self.keys = tuple(k for k in Rig.keys if k < kb.board.nk)
        assert len(self.keys) == len(Rig.keys), f"the board has {kb.board.nk} keys"

    def now(self): return self.kb.now() / self.kb.us

    def run(self, us):
        self.kb.run_us(us)
        log = getattr(self.kb, "log", None)
        if log:
            del log[:]                      # (any_emu.py keeps every register write)

    full = 700.0            # counts of the model's whole travel
    frames_a_scan = 1

    def set(self, k, counts): self.kb.board.press[k] = counts / self.full
    def read(self, a, n): return self.kb.uc.mem_read(a, n)
    def write(self, a, d): self.kb.uc.mem_write(a, bytes(d))

    def meter_begin(self):
        kb = self.kb
        kb.board.seen = {}
        self._m = kb.frames(), kb.now()

    def meter_end(self, k):
        kb, b = self.kb, self.kb.board
        n, t = self._m
        frames = (kb.frames() - n) / self.frames_a_scan
        gap = b.every(k)[0] if len(b.seen.get(k, [])) > 2 else None
        b.seen = None
        return (kb.now() - t) / kb.us / frames if frames > 0 else None, gap


class At32Info(Rig):
    """soul-any-at32f405[-small]: no emulator runs this image's scan (its own
    test, check_any_emu.py, starts it and asks the key finder). Started the
    same way here; commands are handed to command_process, nothing is timed
    and no key can be pressed: INFO and the 0xBF answer only."""
    kind = "commands only"

    def __init__(self, root, build, small):
        self.name = build
        sys.path[:0] = [str(root / "fw/scripts")]
        elf = root / "build" / build / "firmware.elf"
        path = root / "fw/keyboards/soul-any-at32f405/tests/check_any_emu.py"
        sys.argv = [str(path), str(elf)] + (["--small"] if small else [])
        src = path.read_text()
        g = {"__name__": "check_any_emu", "__file__": str(path)}
        exec(compile(src[:src.index("RAMWAY = ")], str(path), "exec"), g)
        app = 0x08005200
        ans, img = g["make"](app, entry=[{"kind": "ram", "addr": 0x20017FFC, "value": 0x96969696}])
        e = self.e = g["chip"](app, img, {})
        e.low = {0x40020400: 0xC000}
        e.stop_at("soul_leave_now")
        e.stop_at("board_task")
        e.boot()
        assert e.stopped_at == "board_task", f"power-on reaches the main loop ({e.stopped_at} {e.error})"
        self.S = e.syms
        self.sizes = sizes(elf, "rtp_slots")
        self.note = "check_any_emu.py's start of the image; commands only (no emulator runs this chip's scan)"

    def command(self, *data, most_ms=0):
        e = self.e
        e.uc.mem_write(self.S["in_buf"], bytes(data).ljust(64, b"\0"))
        e.uc.mem_write(self.S["out_buf"], bytes(64))
        e.call("command_process")
        out = e.mem(self.S["out_buf"], 64)
        return out if out[0] == data[0] else None

    def read(self, a, n): return self.e.mem(a, n)
    def now(self): return 0.0


def any_chip(root, build, slow=None):
    """soul-any-<chip>[-small]: fw/scripts/any_chain_emu.py"""
    chip = build[len("soul-any-"):]
    small = chip.endswith("-small")
    chip = chip[:-6] if small else chip
    sys.path[:0] = [str(root / "fw/scripts"), str(root / "fw/tests/chain")]
    if small:
        sys.argv.append("--small")          # (any_emu.py looks for it when it is loaded)
    if chip == "at32f405":
        return At32Info(root, build, small)
    import any_chain_emu as A
    Kb = A.CHIPS[chip]

    class Fast(ArmFast, Kb):
        pass
    slow = slow or 2
    if small and chip.startswith("stm32f4"):    # (no scan by itself in these: nothing to hurry along)
        kb = settled(Fast("mux", ms=25, noise=1.0, slow=slow))
    else:
        kb = A.calibrated(Fast, "mux", noise=1.0, slow=slow)
    how = "scan by itself (DMA)" if kb.chain_on() else "plain scan in the main loop"
    return ChainRig(kb, build, f"any_chain_emu.py, board 'mux' ({kb.board.nk} keys), {how}, {kb.us} cycles a us, "
                    f"{slow} cycles an instruction, noise 1 count", root / "build" / build / "firmware.elf",
                    slots=2 if chip == "n32g43x" and not small else 8)


class HpmFast(FastCore):
    """... for soul-hpm's own core (RISC-V: the machine timer's compare, one
    interrupt of the ADC)"""

    def hint(self):
        d = self.__dict__
        return bool(d.get("_irq")) or ("_cmp" in d and self.mtime() >= d["_cmp"])

    def due(self):
        c = self.__dict__.get("_cmp")
        return c * 20 if c is not None and c < 1 << 56 else fast.NEVER

    @property
    def irq(self): return self.__dict__.get("_irq", False)

    @irq.setter
    def irq(self, v):
        self.__dict__["_irq"] = v
        if v:
            self.io()

    @property
    def cmp(self): return self.__dict__["_cmp"]

    @cmp.setter
    def cmp(self, v):
        self.__dict__["_cmp"] = v
        st = self._st
        if st is not None:
            st.deadline = min(st.deadline, self.due())
            self.io()


def load(root, rel, *argv):
    """A chip's own emulator test as a module (it reads its build from the command line)"""
    path = root / rel
    sys.argv = [str(path), *map(str, argv)]
    spec = importlib.util.spec_from_file_location(path.stem, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[path.stem] = mod
    spec.loader.exec_module(mod)
    return mod


def settled(kb):
    """The start's half second, in which the matrix learns the rests"""
    at = kb.S["key_matrix"] + 4
    for _ in range(400):
        if int.from_bytes(kb.uc.mem_read(at, 2), "little") != 4095:
            break
        kb.run_us(5000)
    else:
        raise SystemExit("the matrix never finished its start")
    kb.run_us(30000)
    return kb


CHAINS = {  # build: its chain test, what that takes, the clock's class, cycles an instruction (the test's own)
    "soul-hpm": ("fw/keyboards/soul-hpm/tests/check_hpm_chain_emu.py", "firmware.elf", HpmFast, 4),
    "soul-m480": ("fw/keyboards/soul-m480/tests/check_m480_chain_emu.py", "firmware.elf", ArmFast, 2),
    "soul-n32h": ("fw/keyboards/soul-n32h/tests/check_n32h_chain_emu.py", "", ArmFast, 2),
}


def chain_chip(root, build, slow=None):
    rel, arg, Clock, first = CHAINS[build]
    out = root / "build" / build
    mod = load(root, rel, out / arg if arg else out)
    slow = slow or first

    class Fast(Clock, mod.Kb):
        pass
    kb = settled(Fast("mux", noise=1.0, slow=slow))
    how = "scan by itself" if kb.chain_on() else "plain scan"
    return ChainRig(kb, build, f"{Path(rel).name}, board 'mux' ({kb.board.nk} keys), {how}, {kb.us} cycles a us, "
                    f"{slow} cycles an instruction, noise 1 count", out / "firmware.elf")


def block_hooks():
    """While a chip's test makes its emulator: the handle of its Python
    function for every block of code -> the list, and what ends the watch"""
    from unicorn.unicorn_py3 import unicorn as U
    seen, first = [], U.Uc.hook_add

    def spy(self, kind, fn, *a, **k):
        h = first(self, kind, fn, *a, **k)
        if kind == UC_HOOK_BLOCK:
            seen.append((self, h))
        return h
    U.Uc.hook_add = spy
    return seen, lambda: setattr(U.Uc, "hook_add", first)


def native_after(kb, make, pc_reg):
    """kb = make() with the Python block function, then the clock in C"""
    seen, undo = block_hooks()
    try:
        kb = make()
    finally:
        undo()
    st = fast.native(kb.uc, pc_reg, 0, 1)
    if st is not None:
        for uc, h in seen:
            if uc is kb.uc:
                uc.hook_del(h)
        st.cycles = int(kb.__dict__.pop("_cycles", 0))
        kb._st, kb._at = st, False
    return kb


class _Cycles:
    _st = None

    @property
    def cycles(self):
        st = self._st
        return st.cycles if st is not None else self.__dict__.get("_cycles", 0)

    @cycles.setter
    def cycles(self, v):
        if self._st is not None:
            self._st.cycles = int(v)
        else:
            self.__dict__["_cycles"] = v


def ch32v(root, build, slow=None):
    """soul-ch32v, soul-ch32v-96k: check_ch32v_chain_emu.py (its own loop: the
    scan's one interrupt, DMA1 channel 1)"""
    mod = load(root, "fw/keyboards/soul-ch32v/tests/check_ch32v_chain_emu.py", root / "build" / build)
    R, S = mod.R, mod.S
    PC, MSTATUS = R.UC_RISCV_REG_PC, R.UC_RISCV_REG_MSTATUS

    def flag(name):
        def get(self): return self.__dict__.get("_" + name, False)

        def put(self, v):
            self.__dict__["_" + name] = v
            if v and self._st is not None:
                self._st.ask = 1
        return property(get, put)

    class Fast(_Cycles, mod.Kb):
        pend, irq_en = flag("pend"), flag("irq_en")

        def after(self, t, what, *data):
            super().after(t, what, *data)
            st = self._st
            if st is not None and t < st.deadline:
                st.deadline = max(0, math.ceil(t))

        def go_on(self):
            st, uc = self._st, self.uc
            if st is None:
                return super().go_on()
            self.stop = None
            while True:
                if self._at and self._look():
                    return
                st.watch[0] = self.back if self.in_isr else 0
                st.watch[1] = S.get("sa_chain_start", 0) if self.poke else 0
                d = self.events[0][0] if self.events else fast.NEVER
                if self.until is not None and self.until < d:
                    d = self.until
                st.deadline = min(fast.NEVER, max(0, math.ceil(d)))
                st.ask = 1 if self.pend and self.irq_en and not self.in_isr else 0
                st.skip = 1 if self._at and self.pc == st.block else 0
                st.hit = 0
                self._at = False
                try:
                    uc.emu_start(self.pc, 0xFFFFFFFF)
                except UcError as e:
                    raise SystemExit(f"{e} at {uc.reg_read(PC):#x}")
                self.pc = uc.reg_read(PC)
                hit = st.hit
                if not hit:
                    if self.stop == "loop":
                        return
                    raise SystemExit(f"stopped ({self.stop}) at {self.pc:#x}")
                self.block = st.block
                self._at = True
                if hit & 8 and self.poke:
                    at = self.u32(S["soul_settings"])
                    size = int.from_bytes(uc.mem_read(at + 6, 2), "little")
                    assert 1000 < size < 8000, "Soul's settings are there before the first scan"
                    uc.mem_write(at + size - 5, bytes(self.poke))
                    self.poke = None

        def _look(self):
            """What on_block does at the start of a block -> the time is up"""
            uc = self.uc
            if self.in_isr and self._st.block == self.back and uc.reg_read(MSTATUS) & 8:
                self.in_isr = False
            while self.events and self.events[0][0] <= self.cycles:
                t, what, data = self.events.pop(0)
                what(t, *data)
                if self.stop == "data":
                    self.stop = None
                    uc.mem_write(*self.write)
            if self.pend and self.irq_en and not self.in_isr and uc.reg_read(MSTATUS) & 8:
                self.stop = None
                self.interrupt()
                self._at = False
                return False
            return self.until is not None and self.cycles >= self.until

    kb = settled(native_after(None, lambda: Fast("mux", noise=1.0), PC))
    return ChainRig(kb, build, f"check_ch32v_chain_emu.py, board 'mux' ({kb.board.nk} keys), "
                    f"{'scan by itself' if kb.chain_on() else 'plain scan'}, {kb.us} cycles a us, noise 1 count",
                    root / "build" / build / "firmware.elf")


def ch58x(root, build, slow=None):
    """soul-ch58x: check_ch58x_walk_emu.py (no interrupt: the scan walks in the main loop)"""
    mod = load(root, "fw/keyboards/soul-ch58x/tests/check_ch58x_walk_emu.py", root / "build" / build)
    PC = mod.UC_RISCV_REG_PC

    class Fast(_Cycles, mod.Kb):
        @property
        def back(self): return self.__dict__.get("_back")

        @back.setter
        def back(self, v):
            self.__dict__["_back"] = v
            if self._st is not None:
                self._st.watch[0] = v or 0

        def run_us(self, us):
            st = self._st
            if st is None:
                return super().run_us(us)
            self.loops_wanted = 1 << 60
            until = self.cycles + us * mod.US
            self.stop = None
            st.deadline = math.ceil(until)
            st.lo, st.hi, st.add = mod.SPIN, mod.SPIN + 34, 14     # (a wait: in bigger steps)
            while True:
                st.watch[0] = self.back or 0
                st.skip = 1 if self._at and self.at_pc == st.block else 0
                st.hit = 0
                self._at = False
                self.uc.emu_start(self.at_pc, 0xFFFFFFFF)
                self.at_pc = self.uc.reg_read(PC)
                hit = st.hit
                if not hit:
                    raise SystemExit(f"{self.stop} at {self.at_pc:#x}")
                self._at = True
                if hit & 4 and self.back is not None:
                    self.board.live, self.back = False, None
                if st.cycles >= until:
                    return

    kb = settled(native_after(None, lambda: Fast("mux", noise=1.0), PC))
    return ChainRig(kb, build, f"check_ch58x_walk_emu.py, board 'mux' ({kb.board.nk} keys), the scan walks in the main loop, "
                    f"{kb.us:g} cycles a us, noise 1 count (this ADC gives 3 steps for 4 counts)",
                    root / "build" / build / "firmware.elf")


def make(build, root, slow=None):
    if build in ("soul-ch32v", "soul-ch32v-96k"):
        return ch32v(root, build, slow)
    if build == "soul-ch58x":
        return ch58x(root, build, slow)
    if build.startswith("soul-any-"):
        return any_chip(root, build, slow)
    if build in CHAINS:
        return chain_chip(root, build, slow)
    return None
