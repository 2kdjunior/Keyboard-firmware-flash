"""Soul AT32 4.0 and 4.1, Rapid Trigger + in Unicorn, on the real build: a
held key lets go when the finger eases off, before the key rises.

usage: python check_40_rtplus_emu.py build/soul-at32-ry/firmware.elf [dt=326] [--quick]
       (any Soul AT32 build: soul-at32-ry, soul-at32-ml2, soul-at32, w669-at32;
       dt = us from one reading of a key to its next)

The board is kp_emu.py's: the build boots as on the keyboard up to where it
reads keys, a build with no wiring of its own gets the key finder's X68
block, and from there the main loop is played by hand. The readings go
straight into sa_values (what analog_task hands the matrix), the clocks move
dt and the real matrix_scan runs; settings and what a key has learned go
through command_process, as the program sends them. Here every call runs
without an instruction limit (kp_emu's own call counts them, five times
slower) and a frame is dt us, not kp_emu's millisecond.

dt: the scan itself is not here (the chain, row power, "always reading"),
so how often a key is read is given. On the X68 a scan is 1200 us and a key
that moves or is held is read live in between, every 326 us
(chain_wiring_emu.py --speed): 326 unless said. dt=1200 is the scan alone,
what a key gets with "Always reading" turned off in the program: one reading
a level of the rule (1.024 ms). There a key learns slowly or not at all:
the rule is handed adc_filtered + err, and the filter's spike gate holds the
first reading of the rise back, so the rule sees no fast rise before the
usual rules let go (checks c, d, g and h fail with dt=1200 as of 4.0). The
other builds: 300 until measured here.

rtplus_play.py (beside the MAD68's checks) has the finger and the list of
what is checked, a to j, and k to o for 4.1's floors that give too little;
the lines here carry its letters.

"""
import json
import struct
import sys
from pathlib import Path

from unicorn import UC_HOOK_CODE
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_R0

_here = Path(__file__).resolve().parent
sys.path.insert(0, str(_here))
sys.path.insert(0, str(_here.parents[1] / "mad68he-limited" / "tests"))
import kp_emu  # noqa: E402  (reads the build from sys.argv[1])
import rtplus_play  # noqa: E402

S = kp_emu.S
BUILD = kp_emu.ELF.parent.name
# (us between two readings of a held key, and of one scan)
LIVE_US = {"soul-at32-ry": 326}
SCAN_US = {"soul-at32-ry": 1200}
DT = int(next((a[3:] for a in sys.argv[2:] if a.startswith("dt=")), LIVE_US.get(BUILD, 300)))
KS = 10                                   # sizeof(key_state_t)
NK = kp_emu.NK_MAX


class At32:
    slots = 8
    scan_us, insn_us = SCAN_US.get(BUILD, DT), 1.25 / 216     # CPI 1.25 at 216 MHz (speed_emu.py)
    # 4.1's pressure part on a stiff floor: in the build unless its keyboard.json leaves it out
    _json = _here.parents[1] / BUILD / "keyboard.json"
    stiff = not _json.exists() or str(json.loads(_json.read_text()).get("_soul", {}).get("defines", {})
                                      .get("SOUL_RTP_STIFF", 1)) != "0"

    def __init__(self, dt_us):
        self.name, self.dt_us = BUILD, dt_us
        kb = kp_emu.Keyboard(noise=0)
        if kb.state() != 1:
            # No wiring in the build: the key finder's X68 block, a restart
            kb.commit(kp_emu.x68_block())
            kb = kb.power_cycle(noise=0)
        assert kb.state() == 1, f"no wiring in use (state {kb.state()})"
        self.kb, self.uc, self.nkeys = kb, kb.uc, kb.nkeys
        info = self.cmd([0xC7, 0])
        # The movement keys the wiring names (Key Print's pairs), else two
        # in the home row
        a, d = (info[1], info[2]) if info[0] == 0xC7 and info[1] < self.nkeys and info[2] < self.nkeys else (30, 32)
        self.K, self.KI, self.KP = d, a, 20 if 20 not in (a, d) else 21
        self.nine = [k for k in range(self.nkeys) if k not in (a, d, self.KP)][:8]
        assert max(self.nine) < self.K, "the ninth key must be the highest"
        self.seat = kp_emu.SWING            # the travel the wiring block says the finder measured
        self.frames = kb.r32(S["sa_frames"]) if "sa_frames" in S else 0
        self.us = kb.ms * 1000
        self.scans = 0
        self.n = [0]
        self.base = list(kb.rest)
        self.fmt = f"<{NK}H"
        self.zero = [0] * (NK - self.nkeys)
        for _ in range(50):
            self.frame([0] * self.nkeys)

    def call(self, name):
        self.uc.reg_write(UC_ARM_REG_LR, self.kb.ret | 1)
        self.kb.stopped_at = None
        self.uc.emu_start(S[name] | 1, 0xFFFFFFFF)
        if self.kb.reset or self.kb.stopped_at != self.kb.ret:
            raise RuntimeError(f"{name} did not return")
        return self.uc.reg_read(UC_ARM_REG_R0)

    def frame(self, over):
        kb, uc = self.kb, self.uc
        self.us += self.dt_us
        self.scans += 1
        kb.ms = self.us // 1000
        kb.cyc = (kb.cyc + kp_emu.F_CPU // 1_000_000 * self.dt_us) & 0xFFFFFFFF
        uc.mem_write(S["counter"], struct.pack("<I", kb.ms & 0xFFFFFFFF))
        # (keys the wiring does not have read a flat 0, as on the board)
        uc.mem_write(S["sa_values"], struct.pack(self.fmt, *map(int.__add__, self.base, over), *self.zero))
        if "sa_frames" in S:                 # SA_CHAIN: the matrix waits for a new frame
            self.frames = (self.frames + 1) & 0xFFFFFFFF
            uc.mem_write(S["sa_frames"], struct.pack("<I", self.frames))
        self.call("matrix_scan")

    def pressed(self, k):
        return self.uc.mem_read(S["key_matrix"] + k * KS + 9, 1)[0] == 1

    def rest(self, k):
        return struct.unpack("<H", bytes(self.uc.mem_read(S["key_matrix"] + k * KS + 2, 2)))[0]

    def cmd(self, data):
        self.uc.mem_write(S["in_buf"], bytes(data).ljust(64, b"\0")[:64])
        self.call("command_process")
        return bytes(self.uc.mem_read(S["out_buf"], 64))

    def snap(self):
        kb = self.kb
        return (bytes(self.uc.mem_read(kp_emu.RAM, kp_emu.RAM_SIZE)), bytes(self.uc.mem_read(kp_emu.FLASH, kp_emu.FLASH_SIZE)),
                dict(kb.shadow), kb.ms, kb.cyc, self.us, getattr(kb, "unlock", [])[:])

    def back(self, s):
        kb = self.kb
        self.uc.mem_write(kp_emu.RAM, s[0])
        self.uc.mem_write(kp_emu.FLASH, s[1])
        kb.shadow.clear()
        kb.shadow.update(s[2])
        kb.ms, kb.cyc, self.us, kb.unlock = s[3], s[4], s[5], s[6][:]
        if "sa_frames" in S:
            self.frames = kb.r32(S["sa_frames"])

    def count_scans(self, over, n):
        def tick(u, a, s, d):
            self.n[0] += 1
        # (code translated before the hook was there does not call it)
        h = self.uc.hook_add(UC_HOOK_CODE, tick)
        self.uc.ctl_remove_cache(kp_emu.FLASH, kp_emu.FLASH + kp_emu.FLASH_SIZE)
        self.frame(over)
        self.n[0] = 0
        for _ in range(n):
            self.frame(over)
        self.uc.hook_del(h)
        self.uc.ctl_remove_cache(kp_emu.FLASH, kp_emu.FLASH + kp_emu.FLASH_SIZE)
        return self.n[0] / n


if __name__ == "__main__":
    drv = At32(DT)
    rtplus_play.watchdog(lambda: drv.scans)
    fails = rtplus_play.run(drv, quick="--quick" in sys.argv)
    print("all ok" if not fails else f"FAILED: {fails}")
    sys.exit(1 if fails else 0)
