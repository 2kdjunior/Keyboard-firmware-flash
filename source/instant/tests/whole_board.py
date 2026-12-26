"""The whole Soul Instant 68 at once: the files that go on the board, run together.

    python3 whole_board.py [build/soul-instant/firmware.elf] [--quick] [--keys keys.csv]

  - the talker's real soul-instant.bin in Unicorn (the chip model of
    fw/keyboards/soul-instant/tests/instant_emu.py), with its real loader;
  - its debug wires, RRST and S_EN on the strict model of three STM32G431
    (instant/loader/test/model.c), blank at first;
  - for every reader that starts, the bytes found in ITS modelled flash, run in
    the readers' chip model (instant/reader/tests/chip.py). reader.bin itself
    is never run;
  - a pretend sensor on every ADC leg, wired by the board's own list of keys;
  - the frames that come out of the readers' SPI, bit by bit, into the talker's
    SPI and DMA, and the USB reports a PC takes every 125 us.

The readers run a slice ahead of the talker (nothing goes from the talker to a
running reader but reset and power, and both stop it at once here).
GPL-3.0-or-later.
"""
import csv
import ctypes
import random
import struct
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE.parents[1]
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
QUICK = "--quick" in sys.argv
BOARD_KEYS = Path("/home/user/kb/hw/fw-map/keys.csv")
if "--keys" in sys.argv:
    BOARD_KEYS = Path(sys.argv[sys.argv.index("--keys") + 1])
    ARGS.remove(str(BOARD_KEYS))
elif not BOARD_KEYS.exists():
    BOARD_KEYS = SRC / "fw/keyboards/soul-instant/keys.csv"
ELF = Path(ARGS[0] if ARGS else SRC / "build/soul-instant/firmware.elf").resolve()

# the talker's chip: the part of instant_emu.py before its own tests
_emu = SRC / "fw/keyboards/soul-instant/tests/instant_emu.py"
_model, _mark, _ = _emu.read_text().partition("# --- 1. Power-up")
assert _mark
_argv, sys.argv = sys.argv, [str(_emu), str(ELF)]
T = {"__file__": str(_emu), "__name__": "talker_chip"}
exec(compile(_model, str(_emu), "exec"), T)
sys.argv = _argv
Board, SYMS, MHZ, IMAGE = T["Board"], T["SYMS"], T["MHZ"], T["IMAGE"]
GPIOB, GPIOC, CYCCNT, FLASH = T["GPIOB"], T["GPIOC"], T["CYCCNT"], T["FLASH"]
UC_ARM_REG_LR, UC_HOOK_CODE = T["UC_ARM_REG_LR"], T["UC_HOOK_CODE"]
WDT = 0x40003000

# the readers' chips
sys.path.insert(0, str(SRC / "instant/reader/tests"))
import chip  # noqa: E402

subprocess.run(["make", "-s", "-C", str(SRC / "instant/loader/test"), "model.so"], check=True)
M = ctypes.CDLL(str(SRC / "instant/loader/test/model.so"))
M.board_flash.restype = ctypes.POINTER(ctypes.c_uint8)
M.board_power_cut_at.argtypes = [ctypes.c_uint64]
M.board_time.argtypes = [ctypes.c_uint32]
VAR = {n: t.in_dll(M, "board_" + n) for n, t in dict(
    cut=ctypes.c_int, violations=ctypes.c_uint32, erases=ctypes.c_uint32, writes=ctypes.c_uint32, pushes=ctypes.c_uint32,
    clocks=ctypes.c_uint64).items()}


def reader_flash(r, n=128 * 1024):
    return ctypes.string_at(M.board_flash(r), n)


# the board's list: (reader, ADC, channel) -> key; the names -> what a PC gets
KEYS = list(csv.DictReader(BOARD_KEYS.read_text().splitlines()))
WIRE = {}
for _k, _r in enumerate(KEYS):
    _a, _c = _r["ADC input (STM32G431)"][3:].split("_IN")
    for _x in _a:
        WIRE[int(_r["reader"]), int(_x), int(_c)] = _k
READER = [int(r["reader"]) for r in KEYS]
USB = dict({c: 4 + i for i, c in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ")}, **{str((i + 1) % 10): 30 + i for i in range(10)}, **{
    "ENT": 40, "ESC": 41, "BSPC": 42, "TAB": 43, "SPC": 44, "MINS": 45, "EQL": 46, "LBRC": 47, "RBRC": 48, "BSLS": 49, "SCLN": 51, "QUOT": 52,
    "GRV": 53, "COMM": 54, "DOT": 55, "SLSH": 56, "CAPS": 57, "PSCR": 70, "INS": 73, "HOME": 74, "PGUP": 75, "DEL": 76, "END": 77, "PGDN": 78,
    "RGHT": 79, "LEFT": 80, "DOWN": 81, "UP": 82, "LCTL": 224, "LSFT": 225, "LALT": 226, "LGUI": 227, "RCTL": 228, "RSFT": 229, "RALT": 230, "RGUI": 231})
WANT = [USB.get(r["default keycode"].removeprefix("KC_")) for r in KEYS]
FN = next(k for k, r in enumerate(KEYS) if r["default keycode"] == "MO(1)")
assert len(KEYS) == 68 and [k for k, w in enumerate(WANT) if w is None] == [FN] and len(set(WANT)) == 68
LEGEND = [r["legend"] + ("" if [q["legend"] for q in KEYS].count(r["legend"]) == 1 else "@%s" % r["x mm"]) for r in KEYS]

fails = checks = 0


def ok(c, m):
    global fails, checks
    checks += 1
    fails += not c
    print(("ok   " if c else "FAIL ") + m, flush=True)


SLICE = 100                                  # us the readers run ahead


class Whole(Board):
    """The talker's chip with the real wires to the readers' chips"""

    def __init__(self, flash=None, seed=1):
        self.native, self.ctl, self.watching, self.watch_until = False, (0, 0), False, 0
        self.chips, self.chip_t0, self.seen = [None] * 3, [0.0] * 3, [[0, 0] for _ in range(3)]
        self.lines, self.feed_gap, self.rrst_rise, self.chip_resets = None, 0, 0, []
        self.loads_real, self.load_s, self.elapsed = [], 0.0, 0
        self.noise = random.Random(seed + 100)
        super().__init__(flash=flash, seed=seed)
        self.skips.clear()                   # the loader is the real one

    # wires -------------------------------------------------------------------
    def _lines(self):
        s = self.shadow
        c, co, b, bo = s.get(GPIOC, 0), s.get(GPIOC + 0x14, 0), s.get(GPIOB, 0), s.get(GPIOB + 0x14, 0)
        new = (c >> 14 & 3 == 1, co >> 7 & 1, c >> 16 & 3 == 1 and co >> 8 & 1, c >> 18 & 3 == 1 and co >> 9 & 1, b >> 10 & 3 == 1 and bo >> 5 & 1)
        old = self.lines
        if new == old:
            return
        self.lines = new
        if not old or new[0] != old[0]:
            M.board_host_enable(int(new[0]))
        if not old or new[1] != old[1]:
            M.board_host_level(new[1])
        for r in (1, 2, 3):
            if not old or new[1 + r] != old[1 + r]:
                M.board_clk(r, int(new[1 + r]))

    def _power(self):
        s = self.shadow
        mode = lambda n: s.get(GPIOC, 0) >> 2 * n & 3 == 1  # noqa: E731
        high = lambda n: s.get(GPIOC + 0x14, 0) >> n & 1  # noqa: E731
        self.low_driven = getattr(self, "low_driven", False) or any(mode(n) and not high(n) for n in (1, 6))
        new = (int(mode(1)), int(mode(6)))
        if new != self.ctl:
            if new[0] != self.ctl[0]:
                M.board_s_en(new[0])
            if new[1] != self.ctl[1]:
                M.board_rrst(new[1])
                if new[1]:
                    self.rrst_rise = self.elapsed
            self.ctl = new
            if not self.native:
                self._sync(self.cyc)
                self.watch_until = self.cyc + 4000 * MHZ
                if not self.watching:
                    self.watching = True
                    self.at(self.us(10), self._watch)
        self._lines()

    def _watch(self):
        if self.native:
            self.watching = False
            return
        M.board_time(10000)
        self._sync(self.cyc)
        self.watching = self.cyc < self.watch_until
        if self.watching:
            self.at(self.us(10), self._watch)

    # the readers: whatever is in their flash ------------------------------------
    def _sync(self, t):
        for r in range(3):
            if bool(M.board_running(r + 1)) == (self.chips[r] is not None):
                continue
            self.epoch[r] += 1
            self.cs_low[r] = None
            self.stream[r] = self.chips[r] is None
            if self.chips[r] is not None:
                self.chips[r] = None
                continue
            image = reader_flash(r + 1, 16384).rstrip(b"\xff")
            image += b"\xff" * (-len(image) % 8)
            self.chips[r] = chip.Chip(r + 1, lambda a, ch, ns, r=r: self._sensor(r, a, ch, ns), image=image)
            self.chip_t0[r], self.seen[r] = t, [0, 0]
            self._feed(r, self.epoch[r])

    def _sensor(self, r, adc, ch, ns):
        k = WIRE.get((r + 1, adc, ch))
        if k is None:
            return self.noise.randrange(4096)  # a leg with nothing on it
        t = self.chip_t0[r] + ns * MHZ / 1000
        volts = 3.3 / 4095 * (self.rest[k] + self.travel(k, t) + self.noise.gauss(0, 1.5))
        return max(0, min(4095, round(volts / 3.3 * 4095)))

    def _feed(self, r, e):
        if e != self.epoch[r]:
            return
        c, t0 = self.chips[r], self.chip_t0[r]
        c.run((self.cyc - t0) / MHZ + SLICE)
        if c.reset:
            self.chip_resets.append((r + 1, *c.reset))
            return
        at = lambda ns: t0 + ns * MHZ / 1000  # noqa: E731
        falls, frames = self.seen[r]
        for ns, _ in c.starts[falls:]:
            if at(ns) > self.cyc:
                self.at(at(ns), lambda t=at(ns): e == self.epoch[r] and self.cs_low.__setitem__(r, t))
        for (_, end, data), (ns, _) in zip(c.frames[frames:], c.starts[frames:]):
            if at(end) > self.cyc:
                self.at(at(end), lambda t=at(ns), d=data: self._rise(r, e, t, d))
        self.seen[r] = [len(c.starts), len(c.frames)]
        self.at(self.us(SLICE), lambda: self._feed(r, e))

    def _fall(self, r, e, t):                # (the next frame comes from _feed)
        pass

    # the loader ------------------------------------------------------------------
    def _rd(self, a, sz):
        if self.native:
            if a == CYCCNT:                  # one pass of the waiting loop; 45 cycles instead of 12 saves an hour
                self.elapsed += 45
                M.board_time(int(self.elapsed / 0.216) - int((self.elapsed - 45) / 0.216))
                if VAR["cut"].value:
                    self.uc.emu_stop()
                return self.elapsed & 0xFFFFFFFF
            if a & ~3 == GPIOC + 0x10:
                return M.board_line() << 7
        return super()._rd(a, sz)

    def _wr(self, a, sz, v):
        if self.native:
            port, o = a & ~0x3FF, a & 0x3FF
            if port in (GPIOB, GPIOC) and o in (0x18, 0x28):
                old = self.shadow.get(port + 0x14, 0)
                self.shadow[port + 0x14] = (old & ~(v >> 16) | v & 0xFFFF) & 0xFFFF if o == 0x18 else old & ~v & 0xFFFF
                return self._lines()
            if a == WDT:
                self.feed_gap, self.fed = max(self.feed_gap, self.elapsed - self.fed), self.elapsed
        super()._wr(a, sz, v)
        if a & ~0x3FF == GPIOB:
            self._lines()

    def load(self):
        """instant_loader_run, for real. False: the power went"""
        uc = self.uc
        self.loads_real.append(uc.reg_read(T["UC_ARM_REG_R0"]) & 7)
        back = uc.reg_read(UC_ARM_REG_LR) & ~1
        uc.hook_del(self.hook)
        uc.ctl_flush_tb()
        self.native, self.elapsed, self.fed, w = True, 0, 0, self.pc_next
        uc.emu_start(w | 1, back)
        self.native = False
        if VAR["cut"].value:
            return False
        assert uc.reg_read(T["UC_ARM_REG_PC"]) & ~1 == back
        self.loader_said = uc.reg_read(T["UC_ARM_REG_R0"]) & 1
        self.load_s = self.elapsed / MHZ / 1e6
        self.hook = uc.hook_add(UC_HOOK_CODE, self._code)
        uc.ctl_flush_tb()
        self.pc_next = back
        # All three were in reset meanwhile, and started when it was let up
        rose = self.cyc + self.rrst_rise + 125 * MHZ
        self.cyc += self.elapsed
        self.ms += int(self.elapsed / MHZ / 1000)
        for r in range(3):
            if self.chips[r]:
                self.chips[r], self.stream[r] = None, False
                self.epoch[r] += 1
        self._sync(min(rose, self.cyc))
        return True

    def boot(self):
        self.ms_len = MHZ * 40               # the half second of calibration in 20 ms
        while True:
            w = self.run(("instant_loader_run", "tud_rhport_init"), 400)
            if w != "instant_loader_run":
                break
            if not self.load():
                return None
        self.ms_len = MHZ * 1000
        return w

    # the PC ------------------------------------------------------------------------
    def taken(self, since=0):
        """[(keys down, as USB codes)] of the keyboard's reports, changes only"""
        out = []
        for t, ep, d, _ in self.got:
            if ep == 1 and t >= since:
                down = {224 + i for i in range(8) if d[0] >> i & 1} | {i for i in range(8 * (len(d) - 8)) if d[8 + i // 8] >> i % 8 & 1}
                boot = {x for x in d[2:8] if x > 3}
                assert boot <= down, (boot, down)
                if not out or out[-1] != down:
                    out.append(down)
        return out

    def tap(self, k):
        """One key down and up; what the PC got"""
        self.got.clear()
        self.press(k, 1000, us=1200, wait=150)
        self.run(None, 1.9)
        self.press(k, 0, us=700, wait=150)
        self.run(None, 1.6)
        r = self.taken()
        self.moves = [m for m in self.moves if m[1] != k]
        return r

    def status(self, r):
        buf = 0x20016000
        self.uc.mem_write(buf, bytes([0xBA, r]) + bytes(126))
        assert self.call("instant_command", buf, buf + 64) & 1
        o = bytes(self.uc.mem_read(buf + 64, 64))
        return dict(alive=o[2] & 1, build=o[3] | o[4] << 8, frames=struct.unpack_from("<I", o, 5)[0], bad=struct.unpack_from("<I", o, 9)[0],
                    missed=struct.unpack_from("<I", o, 13)[0], loader=o[23], error=o[24], attempts=o[25])

    def flash_now(self):
        return bytes(self.uc.mem_read(FLASH, 0x40000))


def again(b, seed=2):
    """The cable out and in: the same chips, everything else gone"""
    f = b.flash_now()
    M.board_power_cycle()
    return Whole(flash=f, seed=seed)


def carried():
    at, n = SYMS["instant_reader_image"], struct.unpack_from("<I", IMAGE, SYMS["instant_reader_image_size"] - FLASH)[0]
    return IMAGE[at - FLASH:][:n]


CARRIED = carried()
BUILD_AT = CARRIED.index(b"SIR1") + 4
BUILD = struct.unpack_from("<I", CARRIED, BUILD_AT)[0]
holds = lambda r: reader_flash(r, len(CARRIED)) == CARRIED and set(reader_flash(r)[len(CARRIED):]) == {0xFF}  # noqa: E731
clean = lambda: VAR["violations"].value == VAR["pushes"].value == 0  # noqa: E731
LAP = time.time()


def took():
    global LAP
    t, LAP = time.time() - LAP, time.time()
    return f"[{t:.0f} s]"


SOME = [0, 15, 30, 44, 61, 67] if QUICK else [0, 6, 12, 14, 15, 28, 33, 38, 44, 56, 58, 61, 67]

# --- 1. A new board: three blank readers ------------------------------------------
M.board_new(1)
print(f"talker {len(IMAGE)} bytes, readers' program inside it: {len(CARRIED)} bytes, build {BUILD}; keys from {BOARD_KEYS}")
b = Whole()
ok(b.boot() == "tud_rhport_init" and b.loads_real == [7] and b.loader_said, f"blank readers: the talker loads all three and goes on to USB ({b.load_s:.2f} s on the board) {took()}")
ok(all(holds(r) for r in (1, 2, 3)), "each reader's flash holds the carried program, the rest is blank")
ok(clean() and not b.low_driven, "no rule of the debug wires or the flash broken, no wire fought over, S_EN and RRST never driven low")
ok(b.feed_gap / MHZ / 1000 < 50, f"the talker's watchdog is fed at least every {b.feed_gap / MHZ / 1000:.1f} ms while loading")
ok(b.plug(), "the PC sets the keyboard up")
b.run(None, 8)
st = first = [b.status(r) for r in (1, 2, 3)]
ok(all(s["alive"] and s["build"] == BUILD and s["bad"] == 0 and s["loader"] == 3 and not s["error"] and s["attempts"] == 1 for s in st) or print(st),
   f"the readers run what was written into them: build {BUILD}, {[s['frames'] for s in st]} frames, none bad {took()}")
WRITTEN = (VAR["erases"].value, VAR["writes"].value)

# --- 2. Every key ------------------------------------------------------------------
wrong = []
for k in range(68):
    r = b.tap(k)
    if r != ([{WANT[k]}, set()] if k != FN else []):
        wrong.append((LEGEND[k], WANT[k], r))
ok(not wrong, f"68 keys, each pressed alone: 67 give their own code down and up and nothing else, Fn gives nothing {wrong[:4]} {took()}")
LAYER1 = {"Esc": 53, **{str((i + 1) % 10): 58 + i for i in range(10)}, "-": 68, "=": 69}
b.got.clear()
b.press(FN, 1000, us=1200, wait=150)
b.run(None, 2)
wrong = []
for k in range(68):
    if LEGEND[k] in LAYER1:
        r = b.tap(k)
        if r != [{LAYER1[LEGEND[k]]}, set()]:
            wrong.append((LEGEND[k], r))
b.press(FN, 0, us=700, wait=150)
b.run(None, 2)
ok(not wrong, f"with Fn held: ` and F1 to F12 {wrong[:4]}")
k = LEGEND.index("1")
ok(b.tap(k) == [{30}, set()], "Fn let go: 1 is 1 again")
chord = [LEGEND.index(c) for c in ("A", "W", "P", "Up")]
b.got.clear()
for i, k in enumerate(chord):
    b.press(k, 1000, us=1200, wait=150 + 40 * i)
b.run(None, 2.5)
ok(b.taken()[-1:] == [{WANT[k] for k in chord}], "four keys on all three readers held together")
for k in chord:
    b.press(k, 0, us=700, wait=150)
b.run(None, 2.5)
ok(b.taken()[-1:] == [set()], "... and let go")
st = [b.status(r) for r in (1, 2, 3)]
# (The talker's own start, in which it looks at no frames, counts as missed ones)
ok(all(s["bad"] == 0 and s["missed"] == f["missed"] for s, f in zip(st, first)) and not b.chip_resets, f"{sum(s['frames'] for s in st)} frames in all this, none bad, none missed, no reader restarted {took()}")

# --- 3. Plugged in again --------------------------------------------------------------
b = again(b)
ok(b.boot() == "tud_rhport_init" and b.loads_real == [] and (VAR["erases"].value, VAR["writes"].value) == WRITTEN,
   f"plugged in again: the loader is not even called, nothing written {took()}")


def works(b, readers=(1, 2, 3), what=""):
    if not b.plug():
        return ok(False, "the PC cannot set it up")
    b.run(None, 8)
    bad = [(LEGEND[k], r) for k in SOME for r in [b.tap(k)] if r != ([{WANT[k]}, set()] if READER[k] in readers and k != FN else [])]
    ok(not bad, f"{what}{len(SOME)} keys tried {bad[:3]} {took()}")


works(b, what="it types: ")

# --- 4. A reader with an older program --------------------------------------------------
assert BUILD > 2
for r, n in ((2, 1), (3, 2)):                  # build 1: the first one ever made, with other frames than now
    f = (HERE / f"reader-build-{n}.bin").read_bytes().ljust(128 * 1024, b"\xff")
    ctypes.memmove(M.board_flash(r), f, len(f))
b = again(b)
w = b.boot()
ok(w and b.loads_real == [6] and b.loader_said and all(holds(r) for r in (1, 2, 3)) and clean(), f"reader 2 has build 1, reader 3 build 2: only those two are written ({b.load_s:.2f} s) {took()}")
b.run(None, 2)
works(b, what="and ")

# --- 5. The power goes in the middle of it ------------------------------------------------
M.board_new(3)
start = Whole()
clean_flash = start.flash_now()
cuts = [0.11, 0.62] if QUICK else [0.04, 0.17, 0.33, 0.52, 0.71, 0.96]
TOTAL = None
b = start
assert b.boot() and all(holds(r) for r in (1, 2, 3))
TOTAL = VAR["clocks"].value
for part in cuts:
    M.board_new(int(part * 1000))
    b = Whole(flash=clean_flash)
    M.board_power_cut_at(int(TOTAL * part))
    first = b.boot()
    half = [holds(r) for r in (1, 2, 3)]
    b = again(b)
    b.ms_len = MHZ * 40                      # as in boot()
    b.run(("instant_loader_run", "tud_rhport_init"), 400)
    started = [r + 1 for r in range(3) if b.chips[r]]
    if b.stopped == "instant_loader_run":
        b.load()
        b.boot()
    else:
        b.ms_len = MHZ * 1000
    ok(first is None and all(holds(r) for r in (1, 2, 3)) and b.stopped == "tud_rhport_init" and clean() and all(half[r - 1] for r in started),
       f"power cut after {100 * part:.0f}% of loading (whole programs then: {sum(half)}, readers that start: {started}): the next start loads {b.loads_real} and is right {took()}")
works(b, what="after the last of them: ")

# --- 6. A dead reader ------------------------------------------------------------------------
for dead in (2,) if QUICK else (1, 2, 3):
    M.board_new(5 + dead)
    M.board_dead(dead, 1)
    b = Whole(seed=dead)
    w = b.boot()
    rest = tuple(r for r in (1, 2, 3) if r != dead)
    b.run(None, 1)
    s = b.status(dead)
    ok(w and not b.loader_said and all(holds(r) for r in rest) and not s["alive"] and s["error"] == 1,
       f"reader {dead} dead: the other two are loaded, USB comes up, the status says 'no answer on the debug wires' ({b.load_s:.2f} s) {took()}")
    works(b, rest, f"its third is quiet, the others type: ")

print(f"{checks - fails}/{checks} ok" if not fails else f"{fails} of {checks} FAILED")
sys.exit(1 if fails else 0)
