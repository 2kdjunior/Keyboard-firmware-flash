# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""Keyboards for the emulator tests of the scan that runs by itself on the chips
other than the AT32F405 (fw/include/soul_chain_port.h): the wirings the key
finder can save, what the select pins choose, and each ADC input moving to the
next key's level as exp(-t / tau) from the moment the selection changed. A
chip's own test (keyboards/<build>/tests/check_*_chain_emu.py) gives the pins,
the clock and the ADC, and runs checks() below.

The AT32F405's is keyboards/soul-at32/tests/chain_wiring_emu.py; the wirings and
blocks are the same.
"""
import math
import random
import struct

BINARY, ONE_HOT, SHIFT, COUNTER = 1, 2, 3, 4
LOW, FALLING, RESET_LOW, SYNC, POWER = 1, 2, 4, 8, 0x10
NONE = 0xFF


def PA(n): return n
def PB(n): return 16 + n
def PC(n): return 32 + n


PD2 = 50


def stage(kind, states, pins=(), flags=0, settle=20, skip=0, flush=0, clock=NONE, data=NONE, reset=NONE, latch=NONE):
    return dict(kind=kind, states=states, pins=list(pins), flags=flags, settle=settle, skip=skip, flush=flush,
                clock=clock, data=data, reset=reset, latch=latch)


def some(states, n):
    return sorted(random.Random(states * 131 + n).sample(range(states), n))


# name: (stages, ADC channels, keys, tau us)
BOARDS = {
    # Eight-way multiplexers on nine inputs (most 60 % boards)
    "mux": ([stage(BINARY, 8, [PB(3), PB(4), PB(5)])], [0, 1, 2, 3, 4, 5, 6, 7, 8], 64, 1.2),
    # Sixteen-way ones on six inputs, selects on three ports
    "mux16": ([stage(BINARY, 16, [PB(3), PC(12), PD2, PC(8)])], [0, 1, 4, 10, 12, 15], 82, 1.2),
    # A counter through 14 columns with an 8:1 multiplexer behind it, one input
    "counter": ([stage(COUNTER, 14, clock=PC(10), reset=PC(11), flush=16), stage(BINARY, 8, [PB(3), PB(4), PB(5)])],
                [2], 61, 1.2),
    # Five power rows, 15 inputs
    "power": ([stage(ONE_HOT, 5, [PA(8), PC(6), PC(7), PC(8), PC(9)], flags=POWER)],
              [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15], 68, 12.0),
    # Four multiplexers, one enabled at a time (active low), two inputs
    "enables": ([stage(ONE_HOT, 4, [PC(6), PB(12), PC(7), PB(13)], flags=LOW), stage(BINARY, 8, [PB(3), PB(4), PC(8)])],
                [3, 9], 60, 1.2),
    # A shift register walking a one through 16 columns, five inputs
    "shift": ([stage(SHIFT, 16, clock=PC(10), data=PC(12), latch=PC(11), skip=1, flush=18)], [0, 1, 2, 3, 4], 75, 1.2),
    # A sensor straight on every ADC input
    "direct": ([], list(range(16)), 16, 1.2),
}


def fnv1a(b):
    h = 0x811C9DC5
    for x in b:
        h = ((h ^ x) * 0x01000193) & 0xFFFFFFFF
    return h


def wiring(stages, ch, sites, rest, settle=None):
    """A SOULWIRE page (include/soul_wiring.h)"""
    b = bytearray(2048)
    b[0:8] = b"SOULWIRE"
    nk = len(sites)
    b[10], b[11], b[12], b[13], b[14], b[15] = 1, 1, len(stages), 0, 1, nk
    struct.pack_into("<HH", b, 16, 0, 700)
    p = 20
    for i in range(3):
        if i < len(stages):
            s = stages[i]
            us = s["settle"] if settle is None or s["flags"] & POWER else settle
            b[p:p + 11] = bytes([s["kind"], s["flags"], s["states"], len(s["pins"]), us, s["skip"], s["flush"],
                                 s["clock"], s["data"], s["reset"], s["latch"]])
            b[p + 11:p + 27] = bytes(s["pins"]).ljust(16, b"\xff")
        p += 27
    b[p:p + 10] = b"\xff" * 8 + bytes(2)
    p += 10
    b[p:p + 44] = bytes([1, len(ch), 0, 0xFF]) + bytes(ch).ljust(32, b"\xff") + b"\xff" * 7 + b"\0"
    p += 44
    for k in range(128):
        struct.pack_into("<H", b, p + 2 * k, sites[k] if k < nk else 0xFFFF)
        struct.pack_into("<H", b, p + 256 + 2 * k, rest[k] if k < nk else 0)
    p += 512
    b[p:p + 5] = b"model"
    p += 32
    struct.pack_into("<H", b, 8, p + 4)
    struct.pack_into("<I", b, p, fnv1a(b[:p]))
    return bytes(b[: p + 4])


def at32_block(nk, sites):
    """The SOULAT32 block next to it: keymap, geometry"""
    b = bytearray(880)
    b[0:8] = b"SOULAT32"
    struct.pack_into("<H", b, 8, 880)
    b[10], b[11], b[12] = 1, nk, 1
    b[13:19] = bytes([0, 1, 2, 3, 4, 5])
    struct.pack_into("<H", b, 20, 700)
    b[26:74] = b"\xff" * 48
    b[30] = 0x80
    for k in range(110):
        struct.pack_into("<H", b, 74 + 2 * k, sites[k] if k < nk else 0xFFFF)
    for k in range(nk):
        b[294 + k] = 0x02 + k % 36
        b[514 + 3 * k:517 + 3 * k] = bytes([k % 15 * 4, 4, k // 15])
    b[844:849] = b"model"
    struct.pack_into("<I", b, 876, fnv1a(b[:876]))
    return bytes(b)


class Board:
    """The keyboard's electronics. `level(pin)`: the output level, `pull(pin)`:
    1 up, 0 down, None driven or none; both are set by the chip's test."""

    def __init__(self, name, us, seed=1, noise=0.0, tau=None, most=110):
        self.stages, self.ch, n, t = BOARDS[name]
        states = 1
        for s in self.stages:
            states *= s["states"]
        self.sites = some(states * len(self.ch), min(n, most))   # (`most`: keys this build has room for)
        self.nk = len(self.sites)
        self.key_of = {s: k for k, s in enumerate(self.sites)}
        self.us = us                     # cycles a us
        self.tau = (t if tau is None else tau) * us
        self.noise = noise
        self.rand = random.Random(seed)
        self.pos, self.clk = 5, 0        # the counter: wherever it was at power-on
        self.bits = [0] * 40
        self.press = {}
        self.v0 = {}                     # input: its level when the selection changed
        self.at = -1e12                  # ... that moment
        self.sel = None
        self.both = 0
        self.gains = {}                  # ADC number: a gain error
        self.lie, self.last = 0, (None, 0)   # counts a live reading is off (one channel, over and over)
        self.seen = None                 # {key: [cycle of each reading]} while it is a dict
        self.read_from = []              # (time, us since the change, site address)
        # The sequences told apart (sequence()): the scan's and the live readings
        self.scans = self.lives = 0
        self.live = False
        self.live_off = lambda t: 0      # what a fault adds to a live reading
        self.reads = {}                  # key: the times it was read

    def blocks(self, settle=None):
        rest = [round(self.rest(k)) for k in range(self.nk)]
        return at32_block(self.nk, self.sites), wiring(self.stages, self.ch, self.sites, rest, settle)

    def rest(self, k):
        return 2700 + (k * 37) % 97

    def true(self, k):
        return self.rest(k) - 700 * self.press.get(k, 0.0)

    def want(self):
        return [4095 - round(self.true(k)) for k in range(self.nk)]

    def moved(self, t):
        """A pin changed at cycle t"""
        for s in self.stages:
            if s["kind"] not in (COUNTER, SHIFT):
                continue
            clk = self.level(s["clock"]) ^ (1 if s["flags"] & FALLING else 0)
            if s["reset"] != NONE and self.level(s["reset"]) ^ (1 if s["flags"] & RESET_LOW else 0):
                self.pos = 0
                self.bits = [0] * 40
            if clk and not self.clk:
                if s["kind"] == COUNTER:
                    self.pos = (self.pos + 1) % s["flush"]
                else:
                    self.bits = [self.level(s["data"]) ^ (1 if s["flags"] & LOW else 0)] + self.bits[:-1]
            self.clk = clk
        sel = self.addr()
        if sel != self.sel:
            self.v0 = {c: self._at(c, t) for c in self.ch}
            self.sel, self.at = sel, t

    def addr(self):
        a = 0
        for s in self.stages:
            if s["kind"] == COUNTER:
                st = self.pos
            elif s["kind"] == SHIFT:
                on = [i for i, b in enumerate(self.bits[:s["skip"] + s["states"] + 1]) if b]
                st = on[0] - s["skip"] if len(on) == 1 else -1
            elif s["kind"] == BINARY:
                st = sum(self.level(p) << i for i, p in enumerate(s["pins"]))
            else:
                if s["flags"] & POWER:
                    on = [i for i, p in enumerate(s["pins"]) if self.pull(p) == 1]
                else:
                    want = 0 if s["flags"] & LOW else 1
                    on = [i for i, p in enumerate(s["pins"]) if self.level(p) == want]
                self.both += len(on) > 1
                st = on[0] if len(on) == 1 else -1
            if not 0 <= st < s["states"]:
                return None
            a = a * s["states"] + st
        return a

    def _target(self, ch):
        if self.sel is None:
            return 1200.0
        k = self.key_of.get(self.sel * len(self.ch) + self.ch.index(ch))
        return 2820.0 if k is None else self.true(k)

    def _at(self, ch, t):
        to = self._target(ch)
        return to + (self.v0.get(ch, to) - to) * math.exp(-max(0.0, t - self.at) / max(1e-9, self.tau))

    def sequence(self, lists, t):
        """One sequence starts: the inputs of each ADC. A key is converted four
        times for a live reading"""
        self.live = any(c.count(x) >= 4 for c in lists for x in c)
        self.scans += not self.live
        self.lives += self.live
        if self.sel is not None:
            for ch in {c for c in sum(map(list, lists), []) if c in self.ch}:
                k = self.key_of.get(self.sel * len(self.ch) + self.ch.index(ch))
                self.reads.setdefault(k, []).append(t)

    def read(self, ch, t, adc=0):
        """What an ADC gives for input ch whose sample ends at t"""
        if ch not in self.ch:
            return 3000
        if self.seen is not None and self.sel is not None:
            self.seen.setdefault(self.key_of.get(self.sel * len(self.ch) + self.ch.index(ch)), []).append(t)
        v = self._at(ch, t)
        if self.lie:
            if self.last[0] == (self.sel, ch) and t - self.last[1] < 8 * self.us:
                v += self.lie
            self.last = (self.sel, ch), t
        if self.noise:
            v += self.rand.gauss(0, self.noise)
        v *= self.gains.get(adc, 1.0)
        if self.live:
            v += self.live_off(t)
        return max(0, min(4095, round(v)))


    def every(self, k, apart=8):
        """us between two readings of key k since seen was emptied (conversions
        right after each other are one reading): mean and longest"""
        t = self.seen.get(k, [])
        g = [(b - a) / self.us for a, b in zip(t, t[1:]) if b - a > apart * self.us]
        return (sum(g) / len(g), max(g)) if g else (1e9, 1e9)


FAILS = []


def ok(c, what):
    print(("  ok   " if c else "  FAIL ") + what, flush=True)
    if not c:
        FAILS.append(what)
    return c


def scan_us(kb, us=20_000):
    """Mean time of a scan of the whole board, and of what the matrix sees"""
    b = kb.board
    visits = len({s // len(b.ch) for s in b.sites})
    n, i, t = kb.frames(), kb.isrs, kb.now()
    kb.run_us(us)
    us = (kb.now() - t) / kb.us
    seen = us / max(1, kb.frames() - n)
    return (us * visits / (kb.isrs - i) if kb.chain_on() else seen), seen


def held_checks(start, name="mux", slower=1.17):
    """Keys that are held are read again between the addresses (matrix.c "Live
    read"): each its own, more often than once a scan, the others at most `slower`
    times as rarely. (Presses of 3 times the usual travel: these keyboards have
    not learned theirs)"""
    kb = start(name, slow=3)
    b = kb.board
    kb.run_us(560_000)                      # the start's half second of rest readings
    kb.slow = 1

    def to_frame():             # (from the end of a scan to the end of one: counted
        n = kb.frames()         # over 15 ms alone, 254 us came out as 250)
        while kb.frames() == n:
            kb.run_us(2)

    def scan(us=15_000):
        to_frame()
        n, t, b.seen = kb.frames(), kb.now(), {}
        kb.run_us(us)
        to_frame()
        return (kb.now() - t) / kb.us / max(1, kb.frames() - n)

    def filtered(k, size=0):
        return int.from_bytes(kb.uc.mem_read(kb.S["key_matrix"] + (size or stride) * k, 2), "little")
    rest = scan()
    # (key_state_t: 10 or 12 bytes, as the build has it)
    stride = min((10, 12), key=lambda z: sum(abs(filtered(k, z) - b.want()[k]) for k in range(b.nk)))
    ok(kb.u8(kb.S["live_n"]) == 0, f"{name}: nobody types: every key once in {rest:.0f} us, none read live")
    for keys in ((5,), (5, 17, 30, 44)):
        b.press = {k: 3 + 0.1 * i for i, k in enumerate(keys)}
        kb.run_us(20_000)
        us = scan()
        every = [b.every(k)[0] for k in keys]
        off = max(abs(filtered(k) - b.want()[k]) for k in keys)
        ok(kb.u8(kb.S["live_n"]) == len(keys) and off <= 3 and us < slower * rest
           and max(every) < (0.62 * rest if len(keys) == 1 else us + 2),   # (of four, none more seldom than the others)
           f"  {len(keys)} held: each read every {min(every):.0f} to {max(every):.0f} us (within {off} counts), the others every {us:.0f}")
        b.press = {}
        kb.run_us(20_000)
    # (Round 9: a list of live keys replaced while one was being read sent the
    # interrupt through the RAM behind it, up to 0.2 s later)
    kb.slow = 2
    kb.run_us(200_000)
    kb.slow = 1
    us = scan()
    ok(kb.chain_on() and kb.fails() == 0 and us < 1.05 * rest and kb.u8(kb.S["live_n"]) == 0
       and max(abs(x - y) for x, y in zip(kb.values(), b.want())) <= 3, f"  all let go, 0.2 s later: every key once in {us:.0f} us, none live")
    b.lie = 60                              # live readings that are not the key's
    b.press = {5: 3}
    kb.run_us(60_000)
    b.seen = {}
    kb.run_us(15_000)
    ok(kb.u8(kb.S["sa_live_bad"]) == 2 and abs(b.every(5)[0] - b.every(40)[0]) < 5 and kb.chain_on()
       and abs(filtered(5) - b.want()[5]) <= 3, f"  live readings that are off: found out, the scan alone reads the keys ({filtered(5)}, {b.want()[5]:.0f})")
    b.lie, b.seen = 0, None


def checks(start, names, most=3, ms=1.0):
    """start(name, **options) gives a running keyboard with: now() cycles, us
    (cycles a us), board, frames(), isrs, run_us(us), values() (sa_values), chain_on(),
    fails(), fault (""/"dead"/"noirq" ..), forget(), settles (a list: us from the
    select change to the first sample of a sequence)"""
    for name in names:
        kb = start(name)
        b = kb.board
        off = lambda: max(abs(x - y) for x, y in zip(kb.values(), b.want()))  # noqa: E731
        ok(kb.chain_on() and kb.fails() == 0, f"{name}: the scan runs by itself at the first try")
        kb.run_us(3000 * ms)
        b.both = 0
        b.press = {k: (k * 7 % 11) / 11 for k in range(b.nk)}
        kb.run_us(12_000 * ms)
        kb.settles.clear()
        us, seen = scan_us(kb, 20_000 * ms)
        ok(off() <= most, f"  keys at every depth read right (within {off()} counts), {us:.0f} us a scan (the matrix takes one every {seen:.0f}), "
           f"{b.nk * 1e6 / us:,.0f} key readings a second, shortest wait {min(kb.settles or [0]):.1f} us")
        kb.fault = "dead"
        b.press = {0: 0.9, b.nk // 2: 0.6}
        t = kb.now()
        # (or its first try counted: a small board's plain scan is over, and the next
        # try on, before we look. Still dead for all three, it rightly gives up)
        while kb.chain_on() and not kb.fails() and kb.now() - t < 200_000 * kb.us:
            kb.run_us(500)
        walk = 9999                         # (one plain scan, then it tries itself again)
        t = kb.now()
        while walk > most and kb.now() - t < 15_000 * kb.us:
            kb.run_us(250)
            walk = off()
        kb.fault = ""
        kb.run_us(30_000 + 50_000 * ms)
        ok(walk <= most and kb.chain_on() and off() <= most, "  no more readings: the plain scan reads the keys, then this one does again")
        ok(b.both == 0, "  never two lines on at once")


def _pressed(kb, k):
    at = kb.S["key_matrix"] + k * 10
    return bool(kb.uc.mem_read(at + 9, 1)[0])


def _scan(kb, us):
    """us a scan, live readings a scan, and how often each key was read"""
    b = kb.board
    visits = len({s // len(b.ch) for s in b.sites})
    b.reads.clear()
    n, live, t = b.scans, b.lives, kb.now()
    kb.run_us(us)
    us = (kb.now() - t) / kb.us
    scans = (b.scans - n) / visits
    gaps = {k: (max(v) - min(v)) / kb.us / (len(v) - 1) for k, v in b.reads.items() if len(v) > 1}
    return us / scans, (b.lives - live) / scans, gaps


def live_checks(start, name, ms=1.0, slower=0.15, noise=1.5):
    """"Always reading" (src/soul_at32.c "Live read", SA_LIVE_EVEN): a held and a
    moving key are read more often, the others hardly less, and a live reading
    that is wrong ends them, never the scan"""
    def bad(kb): return kb.uc.mem_read(kb.S["sa_live_bad"], 1)[0]

    def hold(kb, keys, far=0.7):
        kb.board.press.update({k: far for k in keys})
        kb.run_us(6000)

    kb = start(name, noise=noise)
    b = kb.board
    # (Its calibration at the start comes first)
    while int.from_bytes(kb.uc.mem_read(kb.S["key_matrix"] + 4, 2), "little") == 4095:
        kb.run_us(5000)
    kb.run_us(4000 * ms)
    # What noise and chance decide is measured over many scans, not over so many
    # ms: 12 ms are 10 scans on a slow board, and the same image then gave 0.4
    # to 1.2 live readings a scan at rest, by the seed (0.7 +- 0.1 over 150)
    still, live, gaps = _scan(kb, 12_000 * ms)
    still, live, gaps = _scan(kb, 150 * still)
    # (a wild reading of a key at rest may be the start of a stroke: a look)
    visits = len({s // len(b.ch) for s in b.sites})
    few = max(1, 0.7 + 0.03 * visits)
    rare = visits < 7                       # (slow addresses: one live reading in two scans, sa_order_even)
    ok(live < few, f"{name}, always reading: {live:.2f} live readings a scan while no key is down, {still:.0f} us a scan")
    k = b.nk // 2
    hold(kb, [k])
    us, live, gaps = _scan(kb, 40 * still)
    ok(_pressed(kb, k) and live > (0.4 if rare else 0.8), f"  one key held: {live:.1f} live readings a scan, it is read every {gaps[k]:.0f} us")
    ok(us <= still * (1 + slower), f"  the others' scan {us:.0f} us (+{(us / still - 1) * 100:.0f} %)")
    # Up and down for a while: the readings a moving key gets
    n, r, t0 = 0, 0, kb.now()
    b.reads.clear()
    for i in range(max(3, math.ceil(40 * still / 4800))):
        for j in range(12):
            b.press[k] = 0.7 - 0.05 * (j if i % 2 == 0 else 11 - j)
            kb.run_us(400)
    took = (kb.now() - t0) / kb.us
    ok(len(b.reads[k]) * still > (1.3 if rare else 1.8) * took and not bad(kb),
       f"  moving: read every {took / len(b.reads[k]):.0f} us")
    # Six keys, on as many addresses as they come
    hold(kb, [2 + 7 * i for i in range(6)])
    us, live, gaps = _scan(kb, 12_000 * ms)
    ok(all(_pressed(kb, 2 + 7 * i) for i in range(6)) and not bad(kb),
       f"  seven keys held: {us:.0f} us a scan, {live:.1f} live readings, still trusted")
    b.press = {}
    kb.run_us(25_000)
    us, live, gaps = _scan(kb, 150 * still)
    ok(live < few and not any(_pressed(kb, i) for i in range(b.nk)), f"  all up: {live:.2f} live readings a scan again")
    # Live readings that are wrong: by a few counts nothing happens. (Wild ones
    # were -900 and +300, by the time: one and three of those are 0 on average,
    # so for up to 30 scans at a time nothing was wrong with them)
    for what, f, wrong in (("3 counts off", lambda t: 3, False), ("20 counts off", lambda t: 20, True),
                           ("wild", lambda t: -900 if b.rand.random() < 0.4 else 500, True)):
        hold(kb, [k])
        b.live_off = f
        t = kb.now()
        while not bad(kb) and kb.now() - t < max(60_000 * ms, (150 if rare else 70) * still) * kb.us:
            kb.run_us(500)
        took = (kb.now() - t) / kb.us / 1000
        ok(bool(bad(kb)) == wrong and kb.chain_on(),
           f"  live readings {what}: " + (f"no more of them after {took:.0f} ms, the scan goes on" if wrong else "let through"))
        if wrong:
            kb.run_us(20_000)
            us, live, gaps = _scan(kb, 8000 * ms)
            ok(live == 0 and _pressed(kb, k) and us < 1.05 * still,
               f"    the key is held by the scan alone, {us:.0f} us")
        b.live_off = lambda t: 0
        kb.uc.mem_write(kb.S["sa_live_bad"], b"\0")     # (as a new power-up)
        b.press = {}
        kb.run_us(20_000)
    # The switch in the program (soul_settings_t.live_off)
    at = int.from_bytes(kb.uc.mem_read(kb.S["soul_settings"], 4), "little")
    size = int.from_bytes(kb.uc.mem_read(at + 6, 2), "little")
    kb.uc.mem_write(at + size - 2, b"\1")
    hold(kb, [k])
    us, live, gaps = _scan(kb, 8000 * ms)
    ok(live == 0 and _pressed(kb, k), "  switched off in the program: the scan alone")
