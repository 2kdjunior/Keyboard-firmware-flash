"""The scan that runs by itself on every kind of wiring the key finder can save
(3.0: counters, shift registers, one-hot lines, row power switches, selects on
scattered ports, inputs with nothing in front), in Unicorn with the board
modelled. The same parts as chain_emu.py, which has the MAD Light 60 HE.

    python chain_wiring_emu.py build/soul-at32-ry/firmware.elf           # the checks
    python chain_wiring_emu.py ELF --boards fun60,x68                    # some boards
    python chain_wiring_emu.py ELF --speed [--boards ..] [tau=] [settle=] # time a scan
    python chain_wiring_emu.py ELF --learn [--boards ..]                 # learnt settle
    python chain_wiring_emu.py ELF --early                               # live readings of the X68's rows
    python chain_wiring_emu.py ELF --finger [--boards ..] [own=10]        # ms from a finger's start to the PC

--speed runs on older builds too (their blocking walk): the numbers before.
What is modelled: every select line, the counter and shift register from their
edges, row power as the pull a pin has, and each ADC input moving to the next
key's level as exp(-t / tau) from the moment the selection changed.
"""
import sys
from pathlib import Path

_wh = Path(__file__).resolve().parent
_ws = (_wh / "chain_emu.py").read_text()
exec(compile(_ws[: _ws.rindex("\ndef main():")], str(_wh / "chain_emu.py"), "exec"))

BINARY, ONE_HOT, SHIFT, COUNTER = 1, 2, 3, 4
LOW, FALLING, RESET_LOW, SYNC, POWER = 1, 2, 4, 8, 0x10
PA = lambda n: n  # noqa: E731
PC = lambda n: 32 + n  # noqa: E731
PD2 = 50
NONE = 0xFF
ADC_PIN = [0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 32, 33, 34, 35, 36, 37]


def stage(kind, states, pins=(), flags=0, settle=20, skip=0, flush=0, clock=NONE, data=NONE, reset=NONE, latch=NONE):
    return dict(kind=kind, states=states, pins=list(pins), flags=flags, settle=settle, skip=skip, flush=flush,
                clock=clock, data=data, reset=reset, latch=latch)


def some(states, n):
    """n keys spread over the sites of a wiring (not all of them are used)"""
    r = random.Random(states * 131 + n)
    return sorted(r.sample(range(states), n))


# name: (stages, ADC channels, keys, tau us)
BOARDS = {
    # RongYuan FUN60 kind: a counter through 14 columns, an 8:1 multiplexer
    # behind it, one ADC input: an address for every key
    "fun60": ([stage(COUNTER, 14, clock=PC(10), reset=PC(11), flush=16), stage(BINARY, 8, [PB(3), PB(4), PB(5)])],
              [2], 61, 1.2),
    # the same without a reset line (the phase is found from the rests)
    "fun60-sync": ([stage(COUNTER, 14, clock=PC(10), flags=SYNC, flush=16), stage(BINARY, 8, [PB(3), PB(4), PB(5)])],
                   [2], 61, 1.2),
    # MonsGeek M1 V5 kind: selects on three ports, 15 inputs
    "m1v5": ([stage(BINARY, 8, [PB(3), PC(12), PD2])], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 82, 1.2),
    # Attack Shark X68 HE: five power rows, 15 inputs
    "x68": ([stage(ONE_HOT, 5, [PA(8), PC(6), PC(7), PC(8), PC(9)], flags=POWER)],
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15], 68, 22.0),
    # Four multiplexers, one enabled at a time (active low), two inputs
    "enables": ([stage(ONE_HOT, 4, [PC(6), PB(12), PC(7), PB(13)], flags=LOW), stage(BINARY, 8, [PB(3), PB(4), PC(8)])],
                [3, 9], 60, 1.2),
    # 64 keys on one input, six selects over three ports
    "six": ([stage(BINARY, 64, [PB(3), PC(12), PB(4), PD2, PB(5), PC(8)])], [5], 64, 1.2),
    # A shift register walking a one through 16 columns, five inputs
    "shift": ([stage(SHIFT, 16, clock=PC(10), data=PC(12), latch=PC(11), skip=1, flush=18)], [0, 1, 2, 3, 4], 75, 1.2),
    # A sensor straight on every ADC input
    "direct": ([], list(range(16)), 16, 1.2),
}


def wiring(stages, ch, sites, rest, settle=None):
    b = bytearray(2048)
    b[0:8] = b"SOULWIRE"
    nk = len(sites)
    b[10], b[11], b[12], b[13], b[14], b[15] = 1, 1, len(stages), 0, 1, nk      # INVERT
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
    src = bytes([1, len(ch), 0, 0xFF]) + bytes(ch).ljust(32, b"\xff") + b"\xff" * 7 + b"\0"
    b[p:p + 44] = src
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


def at32_block(sites, scan=None):
    nk = len(sites)
    b = bytearray(880)
    b[0:8] = b"SOULAT32"
    struct.pack_into("<H", b, 8, 880)
    b[10], b[11], b[12] = 1, nk, 1
    b[13:19] = bytes([0, 1, 2, 3, 4, 5])
    struct.pack_into("<H", b, 20, 700)
    if scan:
        b[26:74] = scan
    else:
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


class Board(Chain):
    SELECT_REGS = (0x18, 0x28, 0x0C)
    BUILT = {}

    def __init__(self, name, flash=None, bpr=None, *, settle=None, **kw):
        self.name = name
        self.stages, self.ch, n, tau = BOARDS[name.split("/")[0]]
        states = 1
        for s in self.stages:
            states *= s["states"]
        self.sites = some(states * len(self.ch), n)
        self.nk = len(self.sites)
        self.key_of = {s: k for k, s in enumerate(self.sites)}
        self.pos = 5                # the counter: wherever it was at power-on
        self.clk = self.rst = 0
        self.bits = [0] * 40
        kw.setdefault("tau", tau)
        if flash is None:
            old = Board.BUILT.get((name, settle))
            if old is None:
                k = Keyboard()
                rest = [round(self.rest_of(i)) for i in range(self.nk)]
                k.commit(self.block(rest, settle, k))
                old = Board.BUILT[(name, settle)] = k.flash(), k.bpr()
            flash, bpr = old
        super().__init__(flash, bpr, **kw)

    def block(self, rest, settle, k):
        if not self.name.endswith("/block"):
            k.uc.mem_write(S["_sw_page"], b"\xff" * 0x800)
            k.uc.mem_write(S["_sw_page"], wiring(self.stages, self.ch, self.sites, rest, settle))
            return at32_block(self.sites)
        # The older wiring block's own scan (app/at32block.mjs)
        scan = bytearray(b"\xff" * 48)
        flags, addr, steps, clock, reset, data, latch, states = 0x01, [], 1, NONE, NONE, NONE, NONE, 1
        for s in self.stages:
            if s["kind"] in (COUNTER, SHIFT):
                steps, clock, reset, data, latch = s["states"], s["clock"], s["reset"], s["data"], s["latch"]
                assert not s["skip"]
            else:
                addr, states = s["pins"], s["states"]
                flags |= (2 | (4 if s["flags"] & LOW else 0)) if s["kind"] == ONE_HOT else 0
        scan[0:8] = bytes([len(addr), 0, len(self.ch), steps, flags, settle or 20, 5, 0])
        scan[8:8 + len(addr)] = bytes(addr)
        scan[28:32] = bytes([clock, reset, data, latch])
        scan[32:32 + len(self.ch)] = bytes(self.ch)
        n = len(self.ch)
        return at32_block([((s // n // states) * 64 + s // n % states) * 16 + s % n for s in self.sites], bytes(scan))

    def rest_of(self, k):
        return 2700 + (k * 89) % 151

    # ---- what the pins select ----------------------------------------------
    def _pin(self, pin):
        g = GPIO0 + pin // 16 * 0x400
        return self.shadow.get(g + 0x14, 0) >> pin % 16 & 1

    def _moved(self, reg):
        for s in self.stages:
            if s["kind"] not in (COUNTER, SHIFT):
                continue
            clk = self._pin(s["clock"]) ^ (1 if s["flags"] & FALLING else 0)
            if s["reset"] != NONE:
                rst = self._pin(s["reset"]) ^ (1 if s["flags"] & RESET_LOW else 0)
                if rst:
                    self.pos = 0
                    self.bits = [0] * 40
            if clk and not self.clk:
                if s["kind"] == COUNTER:
                    self.pos = (self.pos + 1) % s["flush"]
                else:
                    self.bits = [self._pin(s["data"]) ^ (1 if s["flags"] & LOW else 0)] + self.bits[:-1]
            self.clk = clk

    def addr(self):
        """The site of the selection's first input, None = none or several"""
        a = 0
        for s in self.stages:
            if s["kind"] == COUNTER:
                st = self.pos
            elif s["kind"] == SHIFT:
                on = [i for i, b in enumerate(self.bits[:s["skip"] + s["states"] + 1]) if b]
                st = on[0] - s["skip"] if len(on) == 1 else -1
            elif s["kind"] == BINARY:
                st = sum(self._pin(p) << i for i, p in enumerate(s["pins"]))
            else:
                if s["flags"] & POWER:
                    on = [i for i, p in enumerate(s["pins"])
                          if self.shadow.get(GPIO0 + p // 16 * 0x400 + 0xC, 0) >> 2 * (p % 16) & 3 == 1]
                    # Never driven, whatever happens
                    for p in s["pins"]:
                        assert self.shadow.get(GPIO0 + p // 16 * 0x400, 0) >> 2 * (p % 16) & 3 != 1, "row power pin driven"
                else:
                    want = 0 if s["flags"] & LOW else 1
                    on = [i for i, p in enumerate(s["pins"]) if self._pin(p) == want]
                if len(on) > 1 and self.booted():
                    self.both = getattr(self, "both", 0) + 1
                st = on[0] if len(on) == 1 else -1
            if not 0 <= st < s["states"]:
                return None
            a = a * s["states"] + st
        return a

    def booted(self):
        return getattr(self, "up", False)

    def inputs(self):
        return self.ch

    def key_at(self, addr, ch):
        return None if addr is None else self.key_of.get(addr * len(self.ch) + self.ch.index(ch))

    def _target(self, addr, ch, t):
        if ch not in self.ch:
            return 3000.0
        k = self.key_at(addr, ch)
        if k is None:
            return 2820.0 if addr is not None else 1200.0
        p = self.play(k, t / US) if self.play else self.press.get(k, 0.0)
        return self.rest_of(k) - 700 * p

    # Every pin follows its own pull, so the start-up proof passes
    def values(self):
        return struct.unpack(f"<{self.nk}H", bytes(self.uc.mem_read(S["sa_values"], 2 * self.nk)))

    def want(self):
        return [4095 - round(self.rest_of(k) - 700 * self.press.get(k, 0.0)) for k in range(self.nk)]

    def off(self):
        return max(abs(a - b) for a, b in zip(self.values(), self.want()))


def start(name, **kw):
    kb = Board(name, **kw)
    kb.up = True
    return kb


def scan_us(kb, us=30_000):
    if HAS_CHAIN and "sa_frames" in S:
        n, t = kb.r32(S["sa_frames"]), kb.cyc
        kb.run_us(us)
        return (kb.cyc - t) / US / max(1, kb.r32(S["sa_frames"]) - n)
    n, t = 0, kb.cyc            # one walk a pass
    while kb.cyc - t < us * US:
        kb.one()
        n += 1
    return (kb.cyc - t) / US / n


def speed(names):
    for name in names:
        try:
            kb = start(name, settle=int(_opts["settle"]) if "settle" in _opts else None)
        except KeyError:
            continue
        learnt_off(kb)
        if "own" in _opts:
            use_settle(kb)
        idle = scan_us(kb)
        chain = kb.chain_on() if HAS_CHAIN else False
        k = 7 % kb.nk
        kb.play = lambda q, t: 0.5 + 0.4 * math.sin(t / 2500) if q == k else 0.0
        kb.run_us(40_000)
        kb.reads = {}
        busy = scan_us(kb)
        g = gaps(sorted(kb.reads.get(k, [])))
        # (a walk converts a key twice in a row: one reading)
        g = [x for x in g if x > 8]
        kb.play = None
        kb.reads = None
        print(f"{name:11} {'chain' if chain else 'walk '} state {kb.state()}: {idle:7.1f} us a scan, {1e6 / idle:6,.0f} scans, "
              f"{kb.nk * 1e6 / idle:9,.0f} key readings a second; one key moving: it every "
              f"{sum(g) / max(1, len(g)):6.1f} us, the others every {busy:.0f}", flush=True)


def fingers_on(name):
    """chain_emu.py's finger(): the same strokes on any build"""
    keys = list(range(BOARDS[name.split("/")[0]][2]))
    down, up = [], []
    for seed in range(1, int(_opts.get("seeds", 3)) + 1):
        d, u = finger(seed, int(_opts.get("n", 4)), make=lambda **kw: start(name, **kw), keys=keys)
        down += d
        up += u
    print(json.dumps(dict(board=name, down=down, up=up)), flush=True)


def check(name):
    print(f"-- {name}")
    kb = start(name, tau=0.3 if not BOARDS[name.split('/')[0]][0] or not BOARDS[name.split('/')[0]][0][0]["flags"] & POWER else 12.0)
    ok(kb.state() == 1 and kb.chain_on() and kb.u8(S["sa_chain_fails"]) == 0, f"{name}: the scan runs by itself at the first try")
    power = any(s["flags"] & POWER for s in kb.stages)
    r = kb.ask(0xDE, 20, 0)
    own, bank = r[6] | r[7] << 8, r[22] | r[23] << 8
    kb.press = {k: (k * 7 % 11) / 11 for k in range(kb.nk)}
    kb.run_us(12_000)
    kb.settles.clear()
    us = scan_us(kb, 12_000)
    lo = min(s for _a, s in kb.settles)
    ok(kb.off() <= 3 and (lo >= own - 0.01 or not kb.stages), f"  keys at every depth read right, the shortest wait {lo:.1f} us (its own {own}, "
       f"another bank {bank}), {us:.0f} us a scan")
    ok(None not in {a for a, _s in kb.settles}, "  one address at a time is read")
    kb.press = {}
    kb.run_us(20_000)
    # Live reads: a key, then five spread over the board, belong to their keys
    size = DATA["key_matrix"][1] // 110
    filtered = lambda k: struct.unpack("<H", bytes(kb.uc.mem_read(S["key_matrix"] + size * k, 2)))[0]  # noqa: E731
    if HAS_LIVE:
        for keys in ((3,), tuple(range(1, kb.nk, max(1, kb.nk // 5)))[:5]):
            kb.press = {k: 0.3 + 0.1 * i for i, k in enumerate(keys)}
            kb.run_us(60_000)
            kb.reads = {}
            busy = scan_us(kb, 20_000)
            g = [x for k in keys for x in gaps(kb.reads.get(k, [])) if x > 0]
            seen = all(kb.reads.get(k) for k in range(kb.nk))
            kb.reads = None
            want = kb.want()
            ok(kb.off() <= 3 and all(abs(filtered(k) - want[k]) <= 3 for k in keys) and seen,
               f"  {len(keys)} held: each reading is its own key's, every {sum(g) / len(g):.0f} us (longest {max(g):.0f}), "
               f"the whole board every {busy:.0f}")
        kb.press = {}
        kb.run_us(100_000)
    ok(presses(kb, 2, ms=60) and presses(kb, kb.nk - 1, ms=60), "  keys press and let go")
    # It dies, the walk takes over where the counter is, and it comes back
    kb.fault = "dma"
    t = kb.cyc
    while kb.chain_on() and kb.cyc - t < 200_000 * US:
        kb.one()
    kb.press = {0: 0.9, kb.nk // 2: 0.6}
    kb.call("analog_task")          # (tries the chain again, then walks)
    walk = kb.off()
    kb.fault = ""
    kb.run_us(60_000)
    ok(walk <= 3 and kb.chain_on() and kb.off() <= 3, f"  DMA stops: the walk reads the keys ({walk} off), then the chain does again ({kb.off()} off)")
    kb.press = {}
    kb.run_us(3000)
    r = kb.ask(0xDF, 3)
    n = kb.isrs                 # (one may still come while it is asked)
    kb.run_us(3000)
    ok(r[1] == 0 and kb.state() == 0 and kb.isrs == n and not kb.irq_on, "  wiring forgotten: it stops")
    ok(getattr(kb, "both", 0) == 0, "  never two lines on at once")


def check_learnt(name):
    kb = start(name, noise=0.4)
    tau = kb.tau / US
    before = scan_us(kb)
    t = kb.cyc
    r = learn(kb, ms=float(_opts.get("ms", 20_000)))
    kb.settles.clear()
    kb.press = {k: (k * 7 % 11) / 11 for k in range(kb.nk)}
    after = scan_us(kb)
    off = kb.off()
    if not BOARDS[name.split("/")[0]][0]:
        ok(r["state"] == "off" and r["settle"] == r["own"] and off <= 4,
           f"{name}: no select lines, so nothing to settle and nothing to learn, keys at every depth within {off} counts")
        return
    ok(r["state"] == "used" and r["proved"] >= least(tau) - 3 and off <= 4,
       f"{name}: tau {tau:.1f} us, proved {r['proved']} us (model {least(tau):.1f}), plays {r['settle']} instead of {r['own']}: "
       f"{before:.0f} -> {after:.0f} us a scan, keys at every depth within {off} counts "
       f"({(kb.cyc - t) / US / 1e6:.1f} s of the board's time)")


def early_learn(kb, ms=8000):
    """The settle learnt, then what an early live reading has left of the row
    before. Returns op 20's words and (wait in use, being measured, disagreed)"""
    r = learn(kb, ms=ms)
    lim = kb.cyc + ms * 1000 * US
    while kb.cyc < lim and r["state"] == "used":
        # (the half second a key must be still for goes by faster)
        kb.fast, kb.ms_base = 30, None
        for _ in range(3):
            kb.one()
        kb.fast, kb.ms_base = 1, None
        end = kb.cyc + 20_000 * US
        while kb.cyc < end:
            kb.one()
            kb.w32(S["sa_frames"], kb.r32(S["sa_frames"]) + 3)
        if not kb.ask(0xDE, 22, 0)[5]:
            break
    q = kb.ask(0xDE, 22, 0)
    return r, (q[4], q[5], q[6])


def check_early(name="x68"):
    """Rows with switched power (the X68 HE): live readings that don't wait
    until the row has settled, on the built image"""
    size = DATA["key_matrix"][1] // 110
    filtered = lambda k: struct.unpack("<H", bytes(kb.uc.mem_read(S["key_matrix"] + size * k, 2)))[0]  # noqa: E731
    kb = start(name, noise=0.4)

    def rate(keys, moving=False):
        """Each key's gaps, a scan, the shortest wait, the most a key is off"""
        kb.play = (lambda k, t: 0.5 + 0.4 * math.sin(t / 2500 + k) if k in keys else 0.0) if moving else None
        kb.press = {} if moving else {k: 0.5 + 0.1 * i for i, k in enumerate(keys)}
        kb.run_us(40_000)
        kb.reads, n, c = {}, kb.r32(S["sa_col_seq"]), kb.r32(S["sa_col_cyc"])
        kb.settles.clear()
        kb.run_us(40_000)
        scan = (kb.r32(S["sa_col_cyc"]) - c & 0xFFFFFFFF) / US / (kb.r32(S["sa_col_seq"]) - n)
        g = [x for k in keys for x in gaps(kb.reads.get(k, [])) if x > 0]
        off = 0 if moving else max(abs(filtered(k) - kb.want()[k]) for k in keys)
        kb.reads = kb.play = None
        kb.press = {}
        kb.run_us(80_000)
        return sum(g) / len(g), scan, off
    # A key with one over and under it in every row and the next of its row,
    # one two rows up; and one that has gaps in its column
    n = len(kb.ch)
    column = lambda s: sum(s % n + n * r in kb.sites for r in range(5))  # noqa: E731
    a = next(s for s in kb.sites if s >= 2 * n and column(s) == 5 and column(s + 1) == 5 and s % n < n - 1)
    sets = {"1": (a,), "3 on 2 rows": (a, a + 1, a - 2 * n), "gaps": (next(s for s in kb.sites if column(s) < 5),)}
    sets = {t: tuple(kb.key_of[s] for s in v) for t, v in sets.items()}
    was = {t: rate(v) for t, v in sets.items()}
    was["1 moving"] = rate(sets["1"], True)
    r, (us, _t, bad) = early_learn(kb, ms=20_000)
    rows = r["settle"]
    ok(r["state"] == "used" and 0 < us < rows // 2 and not bad,
       f"{name}: a row settles in {rows} us, a live reading is taken after {us} us")
    kb.scan_lo = 1e9
    for t, (g0, s0, _o) in was.items():
        g, s, off = rate(sets[t.split(" m")[0]], "moving" in t)
        ok(off <= 2 and s <= 1.05 * s0 and g < g0,
           f"  {t}: read every {g0:.0f} -> {g:.0f} us, the whole board every {s0:.0f} -> {s:.0f}, off by {off} at most")
    kb.settles.clear()
    kb.press = {k: (k * 7 % 11) / 11 for k in range(kb.nk)}
    kb.run_us(60_000)
    ok(kb.off() <= 4 and min(s for _a, s in kb.settles) >= us and kb.scan_lo >= rows and kb.ask(0xDE, 22, 0)[6] == 0,
       f"  every key somewhere, six of them live: within {kb.off()} counts; "
       f"no wait of the scan under {kb.scan_lo:.1f} us")
    kb.press = {}
    kb.run_us(100_000)
    ok(all(presses(kb, k, ms=60) for k in sets["3 on 2 rows"]), "  keys press and let go")
    # The rows get slower than they were measured (another tau): a held key
    # shows it, and live readings wait as long as any from then on
    kb.tau = 32 * US
    k = sets["1"][0]
    kb.press = {k: 0.9}
    kb.run_us(120_000)
    r = kb.ask(0xDE, 22, 0)
    ok(r[6] == 1 and r[4] == 0 and abs(filtered(k) - kb.want()[k]) <= 6,
       f"  slower rows (32 us): early readings no longer agree with the scan's and stop ({filtered(k)} of {kb.want()[k]})")
    kb.settles.clear()
    kb.run_us(20_000)
    ok(min(s for _a, s in kb.settles) >= rows, f"  no wait under {rows} us from then on")
    kb.press = {}
    kb.run_us(60_000)
    ok(presses(kb, k, ms=60), "  the key works on")
    # Those go wrong too: an ADC that reads a key otherwise the second time
    kb.fault = "again"
    kb.press = {k: 0.9}
    kb.run_us(150_000)
    r = kb.ask(0xDE, 22, 0)
    kb.reads = {}
    s = scan_us(kb, 40_000)
    g = gaps(kb.reads[k])
    kb.reads = None
    ok(r[6] == 2 and sum(g) / len(g) > 0.9 * s and abs(filtered(k) - kb.want()[k]) <= 6,
       f"  live readings that never agree: none at all, the key is read once a scan ({sum(g) / len(g):.0f} us)")
    kb.press = {}
    kb.run_us(60_000)
    ok(presses(kb, k, ms=60) and presses(kb, 3, ms=60) and kb.u8(S["sa_chain_fails"]) == 0, "  keys work with the scan alone")


def main():
    names = _argv[_argv.index("--boards") + 1].split(",") if "--boards" in _argv else \
        list(BOARDS) + ["fun60/block", "m1v5/block"]
    if "--speed" in _argv:
        return speed(names)
    if "--finger" in _argv:
        for name in names:
            fingers_on(name)
        return
    if "--early" in _argv:
        check_early()
        names = []
    for name in names:
        (check_learnt if "--learn" in _argv else check)(name)
    print(f"\n{checks - fails} of {checks} checks passed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
