"""Run a movable Soul image (docs/ANY-CHIP.md) in Unicorn at any start address.

Used by keyboards/soul-any-*/tests/check_any_emu.py. The image comes out of
app/anyfw.mjs (the same code the program uses), so what runs here is the file
an owner would get. The maker's bootloader is played by starting at the reset
vector with a stack and memory that are not ours. A chip is modelled only as
far as start-up and the finder poll it: a subclass answers its registers
(rd / wr) and its flash controller. No interrupts run; the millisecond counter
moves by hand (run()).
"""
from __future__ import annotations

import json
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import (UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS,
                     UC_MODE_THUMB, Uc)
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_PRIMASK,
                               UC_ARM_REG_R0, UC_ARM_REG_SP)

ROOT = Path(__file__).resolve().parents[2]
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08
RESCUE_MAGIC = 0x52534355
REQ_ROM, REQ_UPDATER = 0x524F4D21, 0x55504454

fails: list[str] = []
checks = 0


def ok(cond, msg):
    global checks
    checks += 1
    print("  ok  " if cond else "  FAIL", msg)
    if not cond:
        fails.append(msg)
    return bool(cond)


def done():
    print(f"{checks - len(fails)} of {checks} checks passed")
    raise SystemExit(1 if fails else 0)


def symbols(elf: Path) -> dict[str, int]:
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    syms = {p[2]: int(p[0], 16) for p in (l.split() for l in out.splitlines()) if len(p) == 3}
    # The small images are compiled as one piece: some functions have a new
    # ending (sa_command.constprop.0), some went into their caller
    for k in list(syms):
        syms.setdefault(k.split(".")[0], syms[k])
    if "board_task" not in syms and "board_usb_watch" in syms:   # (it is called from there, each loop)
        syms["board_task"] = syms["board_usb_watch"]
    if "analog_init" not in syms:   # (a later place does as well: "never gets there")
        syms["analog_init"] = syms.get("sa_load", syms.get("board_task", 0))
    return syms


# check_any_emu.py --small: the small image of that chip instead
SMALL = "--small" in sys.argv
if SMALL:
    sys.argv.remove("--small")


def names(chip: str) -> tuple[str, str]:
    """(the keyboard that is built, its file in app/firmware/any) of a chip"""
    return f"soul-any-{chip}{'-small' if SMALL else ''}", f"{chip}{'-small' if SMALL else ''}.json"


JS = """
import { soulFor } from %s;
import fs from "node:fs";
const o = JSON.parse(process.argv[1]);
if (o.stock) { const s = new Uint8Array(o.stock).fill(0xff), v = new DataView(s.buffer);
  v.setUint32(0, 0x20000800, true); v.setUint32(4, o.appOrigin + 0x101, true); o.stock = s; }
const r = await soulFor(o);
if (r.ok) fs.writeFileSync(o.out, r.image);
const { bytes, image, ...rest } = r;
console.log(JSON.stringify(rest));
"""


def build_at(out: Path, **o):
    """app/anyfw.mjs soulFor with a made-up stock program -> its answer, image"""
    js = JS % json.dumps((ROOT / "app/anyfw.mjs").as_uri())
    o = {"stock": 0x4000, "out": str(out), "small": SMALL, **o}
    r = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(o)], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr)
    a = json.loads(r.stdout.splitlines()[-1])
    return a, out.read_bytes() if a["ok"] else b""


class Emu:
    FLASH, FLASH_KB = 0x08000000, 256
    RAM = [(0x20000000, 0x20000)]
    EXTRA = []                       # more memory: (address, bytes)
    ERASED = 0xFF

    def __init__(self, image: bytes, app: int, syms: dict[str, int], link_app: int, size: int, regs=None, flash=None):
        self.image, self.app, self.size = image, app, size
        d = app - link_app
        self.syms = {k: v + d if link_app <= v < link_app + size else v for k, v in syms.items()}
        self.shadow: dict[int, int] = dict(regs or {})
        self.log: list[tuple] = []
        self.reset, self.stopped_at, self.error = False, None, ""
        self.ms = 0
        self.stops: set = set()
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        n = self.FLASH_KB * 1024
        uc.mem_map(self.FLASH, n)
        uc.mem_write(self.FLASH, bytes([self.ERASED]) * n)
        # The maker's bootloader: something that is not Soul and must stay
        self.boot_code = bytes((i * 37 + 11) & 0xFF for i in range(app - self.FLASH))
        uc.mem_write(self.FLASH, self.boot_code)
        uc.mem_write(app, image)
        for a, b in (flash or {}).items():
            uc.mem_write(a, b)
            if a < app:
                self.boot_code = bytes(uc.mem_read(self.FLASH, app - self.FLASH))
        for a, sz in self.RAM:
            uc.mem_map(a, sz)
            uc.mem_write(a, bytes(range(1, 256)) * (sz // 255) + b"\x01" * (sz % 255))
        for a, b in self.EXTRA:
            uc.mem_map(a & ~0xFFF, 0x1000)
            uc.mem_write(a, b)
        for b, sz in ((0x40000000, 0x10000000), (0x50000000, 0x10000000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, sz, lambda u, o, s, x, b=b: self._rd(b + o, s), None,
                        lambda u, o, s, v, x, b=b: self._wr(b + o, s, v), None)
        uc.hook_add(UC_HOOK_MEM_WRITE, self._flash_write, begin=self.FLASH, end=self.FLASH + n - 1)

    # --- registers
    def cycles(self):
        self.shadow[0xE0001004] = v = (self.shadow.get(0xE0001004, 0) + 0x400) & 0xFFFFFFFF
        return v

    def rd(self, a, v):
        return v

    def wr(self, a, new, old):
        return new

    def _rd(self, a, sz):
        w = a & ~3
        v = self.shadow.get(w, 0)
        if w == 0xE0001004:                                   # DWT_CYCCNT
            v = self.cycles()
        elif w == 0xE000E010:                                 # SysTick: always wrapped
            v |= 0x10000
        else:
            v = self.rd(w, v) & 0xFFFFFFFF
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, a, sz, v):
        w, sh = a & ~3, 8 * (a & 3)
        mask = ((1 << (8 * sz)) - 1) << sh
        old = self.shadow.get(w, 0)
        new = (old & ~mask & 0xFFFFFFFF) | ((v << sh) & mask)
        self.log.append(("reg", w, new))
        if w == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        self.shadow[w] = self.wr(w, new, old)

    # --- flash
    def flash_open(self):
        """The controller is unlocked and set to program"""
        return True

    def _flash_write(self, uc, acc, a, sz, v, d):
        if not self.flash_open():
            self.log.append(("bad-write", a))
            return
        old = int.from_bytes(uc.mem_read(a, sz), "little")
        self.log.append(("program", a))
        self.after = (a, (old & v if self.ERASED else old | v), sz)
        if old & v != v & ((1 << 8 * sz) - 1):
            self.log.append(("over", a))                      # not erased before

    def erase(self, a, n):
        self.log.append(("erase", a, n))
        self.uc.mem_write(a, bytes([self.ERASED]) * n)

    # --- running
    def stop_at(self, *names):
        for x in names:
            self.stops.add(x)
            a = self.syms[x] if isinstance(x, str) else x
            self.uc.hook_add(UC_HOOK_CODE, lambda u, p, s, d, x=x: self._stop(x),
                             begin=a & ~1, end=a & ~1)

    def _stop(self, x):
        if x in self.stops:
            self.stopped_at = x
            self.uc.emu_stop()

    def run(self, pc, ms, per_ms=20_000):
        """Up to `ms` milliseconds, per_ms instructions each"""
        self.stopped_at = None
        for _ in range(ms):
            try:
                self.uc.emu_start(pc | 1, 0xFFFFFFFE, count=per_ms)
            except Exception as e:  # noqa: BLE001
                self.error = f"{e} at {self.uc.reg_read(UC_ARM_REG_PC):#x} lr {self.uc.reg_read(UC_ARM_REG_LR):#x}"
                break
            if self.reset or self.stopped_at is not None:
                break
            pc = self.uc.reg_read(UC_ARM_REG_PC)
            self.tick()
        return self.stopped_at

    def tick(self):
        self.ms += 1
        a = self.syms.get("counter")
        if a:
            self.uc.mem_write(a, struct.pack("<I", self.ms))
        elif a := self.syms.get("sa_ms"):
            # (The scan runs by itself: milliseconds come from the cycle counter,
            # which here only says how often it was read. By hand as well)
            self.uc.mem_write(a, struct.pack("<I", self.ms))
            self.uc.mem_write(self.syms["sa_ms_at"], struct.pack("<I", self.cycles()))

    def boot(self, ms=3000):
        sp, reset = struct.unpack_from("<II", self.image)
        self.uc.reg_write(UC_ARM_REG_SP, self.RAM[0][0] + 0x400)      # the maker's stack
        return self.run(reset & ~1, ms)

    def call(self, name, *args, ms=2000):
        uc = self.uc
        for i, v in enumerate(args):
            uc.reg_write(UC_ARM_REG_R0 + i, v)
        ret = self.FLASH + self.FLASH_KB * 1024 - 0x10
        uc.reg_write(UC_ARM_REG_LR, ret | 1)
        self.stops = set()                                    # (one stop: the return)
        self.stop_at(ret)
        self.run(self.syms[name] & ~1, ms)
        return uc.reg_read(UC_ARM_REG_R0)

    def mem(self, a, n):
        return bytes(self.uc.mem_read(a, n))

    def r32(self, a):
        return struct.unpack("<I", self.mem(a, 4))[0]

    def boot_kept(self):
        return self.mem(self.FLASH, self.app - self.FLASH) == self.boot_code

    def primask(self):
        return self.uc.reg_read(UC_ARM_REG_PRIMASK)


class Finder:
    """The key finder's commands, as raw HID hands them over (sa_command)"""

    def __init__(self, e: Emu, scratch: int):
        self.e, self.a = e, scratch
        e.uc.reg_write(UC_ARM_REG_SP, scratch - 0x40)

    def ask(self, *b):
        e, a = self.e, self.a
        if SMALL:       # (the whole way a raw HID packet goes: the inner functions have no fixed shape)
            i, o = e.syms["in_buf"], e.syms["out_buf"]
            e.uc.mem_write(i, bytes(b).ljust(64, b"\0"))
            e.uc.mem_write(o, bytes(64))
            e.call("command_process")
            out = e.mem(o, 64)
            return int(out[0] == b[0]), out, 1
        e.uc.mem_write(a, bytes(b).ljust(64, b"\0"))
        e.uc.mem_write(a + 64, bytes(80))
        r = e.call("sa_command", a, a + 64, a + 130)
        return r & 0xFF, e.mem(a + 64, 64), e.mem(a + 130, 1)[0]

    def left(self):
        """INFO (0xC0): the bits of include/soul_small.h, None without its two letters"""
        if not SMALL:
            return 0
        out = self.ask(0xC0)[1]
        return out[60] if out[58:60] == b"SL" else None


def leave(e: Emu, how: int):
    """To the maker's updater (0), or back to stock (1)"""
    if SMALL:
        Finder(e, e.uc.reg_read(UC_ARM_REG_SP)).ask(0xD7, how)
    else:
        e.call("sa_hw_leave", how)


def port(e: Emu) -> int:
    """The USB port in use, as INFO says it (1 full speed, 2 high speed)"""
    if SMALL:
        return Finder(e, e.uc.reg_read(UC_ARM_REG_SP)).ask(0xD8)[1][3]
    return e.call("sa_hw_usb_port") & 0xFF
