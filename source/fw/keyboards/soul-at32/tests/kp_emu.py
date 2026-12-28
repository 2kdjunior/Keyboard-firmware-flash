"""The real Soul AT32 firmware (the RongYuan or generic build) in Unicorn, with
key travel played in: Key Print and the program's settings pages end to end.

    python kp_emu.py build/soul-at32-ry/firmware.elf            # the checks
    python kp_emu.py build/soul-at32-ry/firmware.elf --bridge   # for the UI test

The build boots as on the board (as check_vendor_emu.py does: the maker's
stack, the rescue counters, the watchdog) up to where it starts reading keys.
From there the main loop is played by hand, one frame per millisecond: the key
readings go straight into sa_values (what analog_task hands the matrix after
the wiring's sw_value: the X68 rests ~1700 and reads higher as a key goes
down, up to SWING counts at the bottom), the clocks move 1 ms and matrix_scan
runs; commands go through command_process as the program sends them. The
wiring scan itself (GPIO, ADC, the SOULWIRE page) is not modelled: a valid
wiring block written is taken as proven (sa_state 1), as the board's own
start-up does once its pins check out. The settings flash carries over a power
cycle. NOISE=<counts> adds sensor noise to every reading (the checks run a
recording clean and noisy either way).

Bridge lines (stdin -> stdout), for app/tests/at32_keyprint_ui.cjs:
  C <128 hex>      one command -> R <128 hex>; one frame runs after it
  K <key> <pct>    key <key> moves to pct % of its travel (about 30 ms for the
                   whole travel) -> OK
  F <ms>           run ms frames -> OK
  W <hex>          the key finder commits this wiring block (880 bytes), then
                   a power cycle -> OK <sa_state>
  B                power cycle -> OK <sa_state>
A REBOOT command (or any reset the firmware asks for) power cycles too.
"""
import os
import random
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_R0, UC_ARM_REG_SP

ELF = Path(sys.argv[1]).resolve()
RAW = ELF.with_name("firmware.bin")
FLASH, FLASH_SIZE = 0x08000000, 0x40000
RAM, RAM_SIZE = 0x20000000, 0x20000
CRM, CTRLSTS = 0x40023800, 0x40023874
FL_STS, FL_CTRL, FL_UNLOCK, FL_ADDR = 0x40023C0C, 0x40023C10, 0x40023C04, 0x40023C14
DWT_CYC, AIRCR = 0xE0001004, 0xE000ED0C
BPR17 = 0x40002850 + 16 * 4
F_CPU = 216_000_000
NK_MAX = 110
SWING = int(os.environ.get("SWING", 800))
# Sensor noise: each reading off by up to NOISE counts (the X68's sensors
# are powered a row at a time and read with one conversion each)
NOISE = int(os.environ.get("NOISE", 0))


def symbols(elf):
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    s = {p[2]: int(p[0], 16) for p in (l.split() for l in out.splitlines()) if len(p) == 3}
    # A build seen as a whole (keyboard.json "lto") names a function it trimmed
    # name.isra.0 or name.constprop.0: an unused result or a fixed argument less
    for n in [n for n in s if ".isra." in n or ".constprop." in n]:
        s.setdefault(n.split(".")[0], s[n])
    return s


S = symbols(ELF)
APP = S["g_pfnVectors"]
IMAGE = RAW.read_bytes()
ORIGIN = APP - (0x200 if APP == 0x08005200 else 0)


class Reset(Exception):
    pass


class Keyboard:
    """One power-on of the firmware; flash (and the battery-domain registers)
    carried over from the last one"""

    def __init__(self, flash=None, bpr=None, noise=None, silent=False):
        """silent: the noise starts only after the calibration (the lights)"""
        self.noise = NOISE if noise is None else noise
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(FLASH, FLASH_SIZE)
        if flash is None:
            flash = bytearray(b"\xff" * FLASH_SIZE)
            if APP == 0x08005200:
                flash[0x4000:0x4800] = b"\x00" * 0x800   # RongYuan's bootloader tail
            flash[ORIGIN - FLASH:ORIGIN - FLASH + len(IMAGE)] = IMAGE
        uc.mem_write(FLASH, bytes(flash))
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_write(RAM, bytes(range(256)) * (RAM_SIZE // 256))   # not zero
        uc.mem_map(0x1FFF0000, 0x10000)
        uc.mem_write(0x1FFFF7E0, struct.pack("<H", 256))
        self.shadow = {CTRLSTS: 1 << 27, FL_CTRL: 0x80, **(bpr or {})}
        self.cyc = 0
        self.reset = False
        self.stopped_at = None
        for b, n in ((0x40000000, 0x80000), (0x50000000, 0x60000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(o, s, b), None,
                        lambda u, o, s, v, d, b=b: self._wr(o, s, v, b), None)
        # SysTick does not run: in the calibration every timer_read is one
        # more millisecond; the scan loop sets the counter itself
        self.tick = True
        self.silent, self.calibrating = silent, False
        uc.hook_add(UC_HOOK_CODE, self._timer, begin=S["timer_read"] & ~1, end=S["timer_read"] & ~1)
        self.travel = [0.0] * NK_MAX
        self.target = [0.0] * NK_MAX
        self.rest = [1695 + ((k * 7) % 40) * 3 - 60 for k in range(NK_MAX)]
        self.nkeys = NK_MAX
        self.rng = random.Random(len(bpr or {}) + (0 if flash is None else 1))
        self._boot()

    # peripherals: as far as start-up polls them
    def _timer(self, uc, a, s, d):
        if self.tick:
            self.w32(S["counter"], self.r32(S["counter"]) + 1)
            if self.calibrating:
                self._values()

    def _rd(self, off, sz, base):
        a = base + off
        v = self.shadow.get(a & ~3, 0)
        if a & ~3 == CRM:
            v |= ((v & 0x01010001) << 1) | (1 << 26)
        elif a & ~3 == CRM + 8:
            v = (v & ~0xC) | ((v & 3) << 2)
        elif a & ~3 in (0x40040010, 0x50000010):
            v = (v & ~0x31) | 0x80000000
        elif a & ~3 == DWT_CYC:
            self.cyc = (self.cyc + 64) & 0xFFFFFFFF   # a little time per read
            v = self.cyc
        elif a & ~3 == FL_STS:
            v &= ~1
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, off, sz, v, base):
        a = base + off
        sh, mask = 8 * (a & 3), ((1 << (8 * sz)) - 1) << (8 * (a & 3))
        word = a & ~3
        new = (self.shadow.get(word, 0) & ~mask) | ((v << sh) & mask)
        if word == CTRLSTS and new & (1 << 24):
            new &= 0x00FFFFFF                          # rstfc clears the flags
        if word == AIRCR and new >> 16 == 0x05FA and new & 4:
            self.reset = True
            self.uc.emu_stop()
        if word == FL_UNLOCK:
            self.unlock = getattr(self, "unlock", []) + [new]
            if self.unlock[-2:] == [0x45670123, 0xCDEF89AB]:
                self.shadow[FL_CTRL] = self.shadow.get(FL_CTRL, 0) & ~0x80
        if word == FL_CTRL and new & 0x40 and new & 2:
            self.uc.mem_write(self.shadow.get(FL_ADDR, 0) & ~0x7FF, b"\xff" * 0x800)
            new &= ~0x40
        if word == FL_STS:
            new = self.shadow.get(word, 0) & ~new
        if word == DWT_CYC:
            self.cyc = new
        self.shadow[word] = new

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

    def w32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v & 0xFFFFFFFF))

    def u8(self, a):
        return self.uc.mem_read(a, 1)[0]

    def _stop_at(self, addr):
        def hit(u, a, s, d):
            self.stopped_at = addr & ~1
            u.emu_stop()
        return self.uc.hook_add(UC_HOOK_CODE, hit, begin=addr & ~1, end=addr & ~1)

    def _boot(self):
        sp, reset = struct.unpack_from("<II", IMAGE, APP - ORIGIN)
        # The maker's stack, not ours; at 0x08000000 the chip loads ours itself
        self.uc.reg_write(UC_ARM_REG_SP, sp if ORIGIN == FLASH else 0x20000400)
        h = self._stop_at(S["analog_init"])
        self.uc.emu_start(reset | 1, 0xFFFFFFFF, count=200_000_000)
        if self.reset or self.stopped_at != S["analog_init"] & ~1:
            raise RuntimeError("the firmware did not get to reading keys")
        self.uc.hook_del(h)
        self.uc.reg_write(UC_ARM_REG_SP, self.uc.reg_read(UC_ARM_REG_SP) - 64)
        self.ret = FLASH + FLASH_SIZE - 0x10           # erased flash, never run
        self._stop_at(self.ret)
        self.call("analog_init")
        if self.u8(S["sa_state"]) in (2, 3) and self.call("sa_block_written"):
            # A wiring block whose scan this model cannot prove (no SOULWIRE
            # page, no pins): taken as the board's own start-up takes a block
            # that checks out
            self.uc.mem_write(S["sa_state"], b"\x01")
        if self.u8(S["sa_state"]) == 1:
            self.nkeys = self.u8(self.r32(S["sa_active"]) + 11)
        # (A scan a millisecond while it calibrates too, as when it plays. With
        # one reading for all of it, a sensor that is off by up to 12 counts was
        # taken for a silent one that rests where that reading happened to be)
        self._values()
        self.calibrating = bool(self.noise) and not self.silent
        self.call("matrix_init")
        self.calibrating = False
        self.tick = False
        self.ms = self.r32(S["counter"])
        for _ in range(20):
            self.frame()

    def call(self, name, *args, count=50_000_000):
        for i, v in enumerate(args):
            self.uc.reg_write(UC_ARM_REG_R0 + i, v)
        self.uc.reg_write(UC_ARM_REG_LR, self.ret | 1)
        self.stopped_at = None
        self.uc.emu_start(S[name] | 1, 0xFFFFFFFF, count=count)
        if self.reset:
            raise Reset()
        if self.stopped_at != self.ret:
            raise RuntimeError(f"{name} did not return")
        return self.uc.reg_read(UC_ARM_REG_R0)

    def _values(self):
        # Keys the wiring does not have read a flat 0, as on the board
        vals = [int(self.rest[k] + self.travel[k] * SWING + (self.rng.randint(-self.noise, self.noise) if self.noise else 0))
                if k < self.nkeys else 0 for k in range(NK_MAX)]
        self.uc.mem_write(S["sa_values"], struct.pack(f"<{NK_MAX}H", *vals))
        if "sa_frames" in S:                 # SA_CHAIN: the matrix waits for a new frame
            self.w32(S["sa_frames"], self.r32(S["sa_frames"]) + 1)

    def frame(self):
        for k in range(NK_MAX):
            d = self.target[k] - self.travel[k]
            self.travel[k] += max(-1 / 30, min(1 / 30, d))
        self.ms += 1
        self.w32(S["counter"], self.ms)
        self.cyc = (self.cyc + F_CPU // 1000) & 0xFFFFFFFF
        self._values()
        self.call("matrix_scan")

    def cmd(self, data):
        self.uc.mem_write(S["in_buf"], bytes(data).ljust(64, b"\0")[:64])
        self.call("command_process")
        out = bytes(self.uc.mem_read(S["out_buf"], 64))
        self.frame()
        return out

    def flash(self):
        return bytearray(self.uc.mem_read(FLASH, FLASH_SIZE))

    def bpr(self):
        return {BPR17 + 4 * i: self.shadow.get(BPR17 + 4 * i, 0) for i in range(4)}

    def commit(self, block):
        """The key finder's commit: the wiring block written, then what the
        firmware does after a commit (sa_hw_after_commit: settings back to
        defaults, from the new block)"""
        self.uc.mem_write(S["_sa_page"], b"\xff" * 0x800)
        self.uc.mem_write(S["_sa_page"], bytes(block))
        self.call("sa_hw_after_commit", S["_sa_page"])

    def power_cycle(self, noise=None):
        return Keyboard(self.flash(), self.bpr(), self.noise if noise is None else noise)

    def state(self):
        return self.u8(S["sa_state"])


def bridge():
    kb = Keyboard()
    print("ready", kb.state(), flush=True)
    for line in sys.stdin:
        p = line.split()
        if not p:
            continue
        try:
            if p[0] == "C":
                try:
                    r = kb.cmd(bytes.fromhex(p[1]))
                except Reset:
                    kb = kb.power_cycle()
                    r = bytes(64)
                print("R " + r.hex(), flush=True)
            elif p[0] == "K":
                kb.target[int(p[1])] = int(p[2]) / 100
                print("OK", flush=True)
            elif p[0] == "F":
                for _ in range(int(p[1])):
                    kb.frame()
                print("OK", flush=True)
            elif p[0] == "W":
                kb.commit(bytes.fromhex(p[1]))
                kb = kb.power_cycle()
                print("OK", kb.state(), flush=True)
            elif p[0] == "B":
                kb = kb.power_cycle()
                print("OK", kb.state(), flush=True)
            else:
                print("ERR", flush=True)
        except Reset:
            kb = kb.power_cycle()
            print("OK reset", flush=True)


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------
fails = checks = 0


def ok(c, m):
    global fails, checks
    checks += 1
    print(("ok   " if c else "FAIL ") + m, flush=True)
    if not c:
        fails += 1


def fnv1a(d):
    h = 2166136261
    for x in d:
        h = ((h ^ x) * 16777619) & 0xFFFFFFFF
    return h


def x68_block(nkeys=68, a=30, d=32, w=16, s=31):
    """A wiring block as the key finder leaves it (app/at32block.mjs): only
    what the firmware reads here matters (keys, movement keys, positions)"""
    b = bytearray(880)
    b[0:8] = b"SOULAT32"
    struct.pack_into("<H", b, 8, 880)
    b[10], b[11], b[12] = 1, nkeys, 0
    b[13:19] = bytes([0, 29, a, d, w, s])
    struct.pack_into("<H", b, 20, SWING)            # the travel the finder measured
    b[26:26 + 48] = b"\xff" * 48
    b[26 + 4] = 0x80                                  # SA_FLAG_WIRE
    for k in range(110):
        struct.pack_into("<H", b, 74 + 2 * k, k if k < nkeys else 0xFFFF)
    k = 0
    for r, n in enumerate([15, 15, 15, 14, 9]):
        for c in range(n):
            if k < nkeys:
                b[514 + 3 * k:517 + 3 * k] = bytes([c * 4, 4, r])
            k += 1
    b[844:847] = b"X68"
    struct.pack_into("<I", b, 876, fnv1a(b[:876]))
    return bytes(b)


def pairs(kb):
    r = kb.cmd([0xC7, 0])
    return [(r[1 + p * 11], r[2 + p * 11], r[11 + p * 11]) for p in range(4)]


def stats(kb, n):
    out = []
    for off in range(0, n, 6):
        r = kb.cmd([0xC4, off])
        assert r[0] == 0xC4
        for i in range(min(6, n - off)):
            b = r[1 + i * 10:11 + i * 10]
            out.append({"strokes": b[0] | b[1] << 8, "depth": b[2], "down": b[4], "wobble": b[6]})
    return out


def press(kb, keys, pct=60, hold=60, rest=80):
    for k in keys:
        kb.target[k] = pct / 100
    for _ in range(30 + hold):
        kb.frame()
    for k in keys:
        kb.target[k] = 0
    for _ in range(30 + rest):
        kb.frame()


def record(kb, noise, silent=False):
    tag = f"[noise {noise}{' after a silent start' if silent else ''}]"
    r = kb.cmd([0xC3, 1])
    ok(r[0] == 0xC3 and r[1] == 1, f"{tag} Key Print starts")
    PRESSED = [0, 5, 16, 17, 22, 47, 60, 67]
    for i in range(12):
        for k in PRESSED:
            press(kb, [k], pct=55 + 3 * (i % 4))
    for i in range(10):
        # A held, D pressed in before A lets go: direction changes with overlap
        kb.target[30] = 0.6
        for _ in range(60):
            kb.frame()
        kb.target[32] = 0.6
        for _ in range(50):
            kb.frame()
        kb.target[30] = 0
        for _ in range(60):
            kb.frame()
        kb.target[32] = 0
        for _ in range(150):
            kb.frame()
    r = kb.cmd([0xC3, 0])
    ok(r[0] == 0xC3 and r[1] == 0, f"{tag} Key Print stops")
    st = stats(kb, 68)
    ok(all(st[k]["strokes"] == 12 for k in PRESSED), f"{tag} every pressed key has its 12 strokes ({[st[k]['strokes'] for k in PRESSED]})")
    ok(st[30]["strokes"] == 10 and st[32]["strokes"] == 10, f"{tag} A and D 10 each ({st[30]['strokes']}, {st[32]['strokes']})")
    junk = {k: st[k]["strokes"] for k in range(68) if k not in PRESSED + [30, 32] and st[k]["strokes"]}
    ok(not junk, f"{tag} keys left alone have none ({junk})")
    sug = []
    for off in range(0, 68, 6):
        r = kb.cmd([0xC5, off])
        sug += [r[1 + i * 10] for i in range(min(6, 68 - off))]
    ok(all(sug[k] == 1 for k in PRESSED + [30, 32]), f"{tag} suggestions ready for the pressed keys")
    ok(not any(sug[k] for k in junk), f"{tag} and none for keys left alone")
    pr = pairs(kb)
    ok(pr[0][2] in (1, 2), f"{tag} A/D: Key Print has SOCD advice ({pr[0][2]})")
    bm = bytearray(9)
    for k in PRESSED + [30, 32]:
        bm[k >> 3] |= 1 << (k & 7)
    r = kb.cmd([0xC6, 0, *bm, 3])
    ok(r[0] == 0xC6 and r[1] == 10, f"{tag} the suggestions (Intent Trigger, dead zones) go on the 10 keys ({r[1]})")
    # With them on, the keyboard left alone for 3 s presses nothing
    kb.cmd([0xC3, 1])
    for _ in range(3000):
        kb.frame()
    kb.cmd([0xC3, 0])
    idle = {k: s["strokes"] for k, s in enumerate(stats(kb, 68)) if s["strokes"]}
    ok(not idle, f"{tag} and left alone with them, no key moves ({idle})")


def checks_main():
    # 1. Out of the box: Soul AT32 just installed, no wiring yet
    kb = Keyboard()
    info = kb.cmd([0xC0])
    ok(info[1:5] == b"SOUL" and info[20] == 2, f"Soul AT32 answers INFO (kind {info[20]})")
    ok(kb.state() == 0, "no wiring block yet")
    ok(all(a == 255 for a, b, _ in pairs(kb)), "no movement keys before the key finder")

    # 2. The key finder writes the wiring (A = 30, D = 32, W = 16, S = 31) and
    # the keyboard starts again
    kb.commit(x68_block())
    kb = kb.power_cycle()
    ok(kb.state() == 1 and kb.nkeys == 68, f"wiring block in use (state {kb.state()}, {kb.nkeys} keys)")
    pr = pairs(kb)
    ok(pr[0][:2] == (30, 32) and pr[1][:2] == (16, 31),
       f"Key Print's pairs are the finder's A/D and W/S after the restart ({pr[:2]})")

    # 3. A recording: keys pressed 12 times each, A/D changing direction;
    # clean, then with the noise of an X68's sensors (some keys then read a
    # little pressed at rest for good, as the matrix takes their rest for one
    # held at plug-in: Key Print must still count every press, and nothing on
    # the keys left alone). Off by up to 8 counts, evenly, is a noise (SD) of
    # 4.6, 12 one of 6.9: two to four times that of a noisy board
    flash, bpr = kb.flash(), kb.bpr()
    for noise, silent in ((0, False), (8, False), (12, False), (8, True)):
        record(Keyboard(flash, bpr, noise, silent), noise, silent)
    print(f"{checks - fails}/{checks} checks passed")
    return fails


if __name__ == "__main__":
    if "--bridge" in sys.argv:
        bridge()
    else:
        sys.exit(1 if checks_main() else 0)
