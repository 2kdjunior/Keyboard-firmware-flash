#!/usr/bin/env python3
"""The routine app/probe/flash/n32h.mjs puts into an N32H48x's RAM, run for real
in the unicorn emulator against a model of the flash controller: 8 bytes per
store with PG on, waits for BUSY, stops at the first error, ends at its bkpt.

    python3 app/tests/n32h_stub_check.py"""
import os, re, struct, sys
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_THUMB, UC_MODE_MCLASS, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ, UcError
from unicorn.arm_const import *

src = open(os.path.join(os.path.dirname(__file__), "..", "probe", "flash", "n32h.mjs")).read()
STUB = [int(x, 16) for x in re.search(r"STUB = \[(.*?)\]", src).group(1).split(",")]
num = lambda n: int(re.search(n + r" = (0x[0-9a-f]+)", src).group(1), 16)
AT, DATA, REGS = num("STUB_AT"), num("DATA_AT"), num("FLASH_REGS")
FLASH = 0x0800A000
bad = 0


def ok(x, what):
    global bad
    bad += not x
    print("ok  " if x else "FAIL", what)


def run(n, fail_at=None):
    u = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
    u.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
    u.mem_map(0x20000000, 0x10000)
    u.mem_map(0x08000000, 0x80000)
    u.mem_map(REGS, 0x1000)
    data = bytes((i * 37 + 5) & 0xFF for i in range(8 * n))
    u.mem_write(AT, struct.pack("<%dI" % len(STUB), *STUB))
    u.mem_write(DATA, data)
    st = dict(busy=0, words=[], errs=[], sts=0)

    def write(u, _t, a, size, v, _d):
        if 0x08000000 <= a < 0x08080000:
            if not struct.unpack("<I", u.mem_read(REGS + 4, 4))[0] & 2:
                st["errs"].append("store without PG")
            if st["busy"] and len(st["words"]) % 2 == 0:
                st["errs"].append("store while busy")
            st["words"].append(a)
            if len(st["words"]) % 2 == 0:
                st["busy"] = 3
                if fail_at is not None and len(st["words"]) // 2 == fail_at:
                    st["sts"] = 4
        elif a == REGS + 4 and not v & 2 and st["busy"]:
            st["errs"].append("PG off while busy")
        elif a >= REGS and a < REGS + 0x1000 and a != REGS + 4:
            st["errs"].append("register 0x%x written" % a)

    def read(u, _t, a, size, _v, _d):
        if a == REGS + 8:
            u.mem_write(REGS + 8, struct.pack("<I", (2 if st["busy"] else 0) | st["sts"]))
            st["busy"] = max(0, st["busy"] - 1)

    u.hook_add(UC_HOOK_MEM_WRITE, write)
    u.hook_add(UC_HOOK_MEM_READ, read)
    for r, v in ((UC_ARM_REG_R0, FLASH), (UC_ARM_REG_R1, DATA), (UC_ARM_REG_R2, n), (UC_ARM_REG_R3, REGS)):
        u.reg_write(r, v)
    end = AT + 4 * (len(STUB) - 2)   # the bkpt
    try:
        u.emu_start(AT | 1, end, count=200000)
    except UcError as e:
        st["errs"].append(str(e))
    return u, st, data, u.reg_read(UC_ARM_REG_PC) == end


u, st, data, ended = run(512)
ok(struct.pack("<I", STUB[-2])[:2] == b"\x00\xbe", "it ends in bkpt")
ok(ended and not st["errs"], "4 KB: runs to its end, only allowed stores " + str(st["errs"][:2]))
ok(bytes(u.mem_read(FLASH, len(data))) == data and len(st["words"]) == 1024, "every byte is where it belongs")
ok(bytes(u.mem_read(FLASH + len(data), 64)) == bytes(64), "nothing after it")
ok(not struct.unpack("<I", u.mem_read(REGS + 4, 4))[0] & 2, "PG is off again")
u, st, data, ended = run(1)
ok(ended and st["words"] == [FLASH, FLASH + 4], "8 bytes: exactly one round")
u, st, data, ended = run(100, fail_at=7)
ok(ended and len(st["words"]) == 14, "stops at the first flash error")
sys.exit(1 if bad else 0)
