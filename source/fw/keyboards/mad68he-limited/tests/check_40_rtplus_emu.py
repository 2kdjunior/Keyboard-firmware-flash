"""Soul 68 HE 4.0 and 4.1, Rapid Trigger + in Unicorn, on the real build: a
held key lets go when the finger eases off, before the key rises.

usage: python check_40_rtplus_emu.py firmware.elf [dt=300] [--quick]
       (raw.bin next to it; dt = us from one reading of a key to its next:
       the board's scan takes about 296 us)

Boots like check_207_matrix_emu.py (its code up to its own checks is run
first: the boot, the commands, the calibration with one ADC frame per call),
then moves the booted board to a second Unicorn that has no hook on every
instruction (hmk_emu's Board counts them in Python: 30 scans a second; here
a few thousand), and plays rtplus_play.py into it: readings into adc_values,
one real matrix_scan() per frame, every setting and every look at what the
key has learned through the firmware's own commands.

What is checked, and the letters the lines carry (rtplus_play.py has the
finger and the whole list):
 a flag off: the taps change at the same scans as before any flag was set
 b flag on, first taps: never later, nothing taken back
 c learned (squash 16): rule 2 on in 0xBF, the let-go during the drain
 d a stiff floor (squash 2), the stem at full speed at once: never later,
   nothing taken back (rule 2 stays off where a held key is read all the time)
 e the push dips and comes back: let go, down again, counted, switched off
 f options bit 0: off the floor only, and back
 g FORGET a key and every key
 h the key at work, a second flagged key, a flagged key with no Rapid Trigger
 i nine flagged keys: eight slots
 j the instructions of a scan with a flagged key held
4.1, a floor that gives too little and a finger that lifts as a finger does:
 k squash 2: the pressure part comes on within 24 taps, lets go sooner than
   the usual rules and than "off the floor only", never later, nothing taken
   back
 l squash 0: never later, nothing taken back; on or not is said
 m such a key held still for 20 s: no call
 n the reading shifts by 4 counts with no change of the push: a let-go is
   taken back within the check time and counted; five of them and it is off
 o the row of 0xBF: sway (byte 15), bits bit 5 during a stiff call; options
   bit 7 is checked first of all

Not here: the three ADCs, their interrupts and "always reading" (a held key
is read again between scans on the board). check_31_live_emu.py has that
chip model; `--chip` below plays a short version of c on it.
"""
import json
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2,
                               UC_ARM_REG_SP)

_here = Path(__file__).resolve().parent
sys.path.insert(0, str(_here))
_src = (_here / "check_207_matrix_emu.py").read_text()
exec(compile(_src[: _src.index("# Where the bottom-out thresholds")], str(_here / "check_207_matrix_emu.py"), "exec"))

import rtplus_play  # noqa: E402

DT = int(next((a[3:] for a in sys.argv[2:] if a.startswith("dt=")), 300))
RAM, RAM_SIZE, RET = 0x20000000, 0x20000, 0x08000000
SETTINGS, SETTINGS_SIZE = 0x080E0000, 0x20000          # sector 11: all the firmware ever writes


def go_fast(b):
    """The booted board on a Unicorn of its own, with hooks only where
    hmk_emu's Board needs them (functions it skips, calls it listens for)"""
    old = b.uc
    uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
    for base, size in ((0x08000000, 0x100000), (RAM, RAM_SIZE), (0x1FFF0000, 0x10000)):
        uc.mem_map(base, size)
        uc.mem_write(base, bytes(old.mem_read(base, size)))
    for base, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
        uc.mmio_map(base, n, lambda u, o, s, d, base=base: b._rd(o, s, base), None,
                    lambda u, o, s, v, d, base=base: b._wr(o, s, v, base), None)
    uc.mmio_map(0x42000000, 0x2000000, b._bb_rd, None, b._bb_wr, None)
    uc.reg_write(UC_ARM_REG_SP, old.reg_read(UC_ARM_REG_SP))

    def skip(u, a, s, d):
        u.reg_write(UC_ARM_REG_PC, u.reg_read(UC_ARM_REG_LR))

    def call(u, a, s, d):
        if a in b.calls:
            b.calls[a](b)

    for a in b.skip:
        uc.hook_add(UC_HOOK_CODE, skip, begin=a & ~1, end=a & ~1)
    for a in (S["matrix_scan"], S["analog_task"]):
        uc.hook_add(UC_HOOK_CODE, call, begin=a & ~1, end=a & ~1)

    def run(start=None, count=0, args=(), reset_sp=False):
        for reg, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2), args):
            uc.reg_write(reg, v)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        # (no instruction count and no timeout: with a count Unicorn calls a
        # hook on every instruction, five times slower; a timeout starts a
        # thread each time. The watchdog below ends a run that hangs)
        uc.emu_start(start | 1, RET)

    b.uc, b.run = uc, run


class Mad68:
    name = "mad68he-limited"
    nkeys, slots = N_KEYS, 8
    seat = 900                           # as check_207_matrix_emu.py's bottom: 900 counts past rest
    K, KI, KP, nine = D, A, 20, list(range(8))
    scan_us, insn_us = 296, 1.25 / 168   # a scan on the board; CPI 1.25 at 168 MHz (speed_emu.py)
    # 4.1's pressure part on a stiff floor: in the build unless its keyboard.json leaves it out
    stiff = str(json.loads((_here.parent / "keyboard.json").read_text()).get("_soul", {}).get("defines", {})
                .get("SOUL_RTP_STIFF", 1)) != "0"

    def __init__(self, dt_us):
        self.dt_us = dt_us
        # Every key as the firmware comes: Intent Trigger and Rapid Trigger
        # 11/11 (check_soul_emu.py makes them plain after its snapshot)
        b.restore(snap_defaults)
        go_fast(b)
        level[:] = LEVEL
        set_time(20_000_000)
        recalibrate()
        # (the frame counter is counted here from now on, not in a hook)
        del b.calls[S["matrix_scan"]]
        self.frames = b.r32(S["adc_frame_count"])
        self.fmt = f"<{N_KEYS}H"
        self.base = [4095 - v for v in LEVEL]            # MATRIX_INVERT_ADC_VALUES
        self.n = [0]
        self.scans = 0                                   # in all (the watchdog looks at it)

    def frame(self, over):
        """One ADC frame dt_us after the last, one matrix_scan (as
        check_207_matrix_emu.py's frame(), with less Python in it)"""
        t = T_US[0] = now[0] = T_US[0] + self.dt_us
        b.shadow[0xE0001004] = (t * (F_CPU // 1_000_000)) & 0xFFFFFFFF
        self.frames = (self.frames + 1) & 0xFFFFFFFF
        self.scans += 1
        uc = b.uc
        uc.mem_write(S["uwTick"], struct.pack("<I", t // 1000))
        uc.mem_write(S["adc_values"], struct.pack(self.fmt, *map(int.__sub__, self.base, over)))
        uc.mem_write(S["adc_frame_count"], struct.pack("<I", self.frames))
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        uc.emu_start(S["matrix_scan"] | 1, RET)

    def pressed(self, k):
        return b.uc.mem_read(S["key_matrix"] + k * KS + 9, 1)[0] == 1

    def rest(self, k):
        return ks(k)[1]

    def cmd(self, data):
        b.uc.mem_write(CMD_BUF, bytes(data).ljust(64, b"\0"))
        b.run(S["command_enqueue"], args=(CMD_BUF, 64))
        b.run(S["command_task"])
        out = bytes(b.uc.mem_read(S["out_buf"], 64))
        b.uc.mem_write(S["command_response_pending"], b"\0")
        return out

    def snap(self):
        return (bytes(b.uc.mem_read(RAM, RAM_SIZE)), dict(b.shadow), bytes(b.uc.mem_read(SETTINGS, SETTINGS_SIZE)),
                T_US[0])

    def back(self, s):
        b.uc.mem_write(RAM, s[0])
        b.shadow.clear()
        b.shadow.update(s[1])
        b.uc.mem_write(SETTINGS, s[2])
        T_US[0] = now[0] = s[3]
        self.frames = b.r32(S["adc_frame_count"])

    def count_scans(self, over, n):
        def tick(u, a, s, d):
            self.n[0] += 1
        # (code translated before the hook was there does not call it)
        h = b.uc.hook_add(UC_HOOK_CODE, tick)
        b.uc.ctl_remove_cache(0x08000000, 0x08100000)
        self.frame(over)
        self.n[0] = 0
        for _ in range(n):
            self.frame(over)
        b.uc.hook_del(h)
        b.uc.ctl_remove_cache(0x08000000, 0x08100000)
        return self.n[0] / n


if __name__ == "__main__":
    drv = Mad68(DT)
    rtplus_play.watchdog(lambda: drv.scans)
    fails = rtplus_play.run(drv, quick="--quick" in sys.argv)
    print("all ok" if not fails else f"FAILED: {fails}")
    sys.exit(1 if fails else 0)
