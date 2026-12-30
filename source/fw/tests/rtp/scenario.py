# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""Rapid Trigger + on a build's real image: one scenario for every chip.

A finger taps keys of an emulated keyboard (rigs.py gives the keyboard: `Rig`).
The readings are the test's: counts above the key's rest, deeper = higher, as
the firmware sees them. A tap, with seat S (the reading at full travel) and
squash Q (what the hold's extra push adds on a floor that gives):

    rest -> S in 8 ms, on to S + Q in 2 ms, held 120 ms,
    S + Q -> S in 15 ms with the stem still on the floor (the "drain"),
    S -> rest in 10 ms, up for 60 ms

Rapid Trigger lets go 1 to 2 ms after the rise starts. Rapid Trigger +, once
the key has learned its floor, lets go in the drain.

What is checked is lettered as in the task: a flag off, b first taps, c
learned, d stiff floor, e a push that comes back, f the option and FORGET,
g no Rapid Trigger / flag removed, h one key more than there are slots, i
INFO, j scan speed.

4.1: the pressure part on a floor that gives too little for a share of the
squash ("stiff": Q 2, Q 0). What it can see there is the stem as it starts to
come up, so these taps lift as a finger does: from rest, slowly at first

    S -> rest in 30 ms, the way going with the square of the time

(the rise above is at full speed from its first instant; there the stiff way
gains too little to count, and d keeps that case as it was in 4.0). Lettered
k a floor that gives 2 counts (the pressure part comes on, lets go sooner than
the usual rules and than "off the floor only", never later, nothing taken
back), l a floor that gives nothing (never later, nothing taken back; on or
not is said), m such keys held still (no call), n the reading shifts by 4
counts with no change of the push (a let-go is taken back within the check
time and counted, five of them and the pressure part is off), o the row of
0xBF (sway, bits bit 5; options bit 7 is with i), and j again with the key
of the stiff floor held.
"""
import json
import struct

DOWN, SQUASH, HOLD, DRAIN, RISE, UP = 8000, 2000, 120000, 15000, 10000, 60000
PERIOD = DOWN + SQUASH + HOLD + DRAIN + RISE + UP       # 215 ms
DRAIN_AT = DOWN + SQUASH + HOLD
RISE_AT = DRAIN_AT + DRAIN
F_RTP = 0x08
RT = 6                                                  # 0.1 mm
Q_SOFT, Q_STIFF = 16, 2
LIFT = 30000                                            # a finger lets the stem up: the whole travel, from rest
SHIFT = 4                                               # counts a reading moves with no change of the push
HAS_STIFF = 0x80                                        # 0xBF options bit 7 (read only): 4.1's stiff floors
B_FIRED, B_OUT, B_STIFF = 8, 16, 32                     # a row's bits
# (sway: byte 15, always 0 in 4.0)
ROW = ("seat", "spread", "squash", "noise", "lead", "score", "step", "seats", "flags", "clean", "odd", "wrongs",
       "trim", "key1", "sway", "state", "bits")


def tap(t, S, Q, lift=0):
    """Counts above rest, t us after the tap began. lift: the stem comes up
    from rest and takes this long for the whole travel (0: at full speed
    from the first instant, RISE)"""
    if t < 0:
        return 0.0
    if t < DOWN:
        return S * t / DOWN
    t -= DOWN
    if t < SQUASH:
        return S + Q * t / SQUASH
    t -= SQUASH
    if t < HOLD:
        return S + Q
    t -= HOLD
    if t < DRAIN:
        return S + Q * (1 - t / DRAIN)
    t -= DRAIN
    if lift:
        return S * (1 - (t / lift) ** 2) if t < lift else 0.0
    if t < RISE:
        return S * (1 - t / RISE)
    return 0.0


class Rig:
    """A keyboard in an emulator. A chip's rig gives: now(), run(us),
    set(key, counts), read(addr, n), write(addr, data), S (symbols)"""
    name = ""
    kind = "timed"          # or "stepped": the scan is called by the test, with a fixed time
    slots = 8
    stiff = True            # the build has 4.1's pressure part on a stiff floor (options bit 7)
    step = 100              # us between two looks at the keys
    confirm = 40            # us after which a change is looked at again (twice)
    keys = (5, 12, 13, 20, 24, 25, 26, 27, 28, 40)   # K, M, G (= M + 1), six more, X (the highest)
    note = ""
    profile = 0

    def key(self, k):
        """adc_filtered, rest, bottom_out, distance, extremum, key_dir, is_pressed"""
        return struct.unpack("<HHHBBBB", self.read(self.S["key_matrix"] + 10 * k, 10))

    def pressed(self, k):
        return bool(self.read(self.S["key_matrix"] + 10 * k + 9, 1)[0])

    def rule(self, k, intent=True):
        """What the usual rules say of key k: Intent Trigger's own state, or for
        a key without it the direction Rapid Trigger keeps. Rapid Trigger +
        leaves them running and may only let go before them, so this is what
        the key would report without the flag, in the same run. None: this
        image does not show it"""
        if not intent:
            return self.read(self.S["key_matrix"] + 10 * k + 8, 1)[0] == 1
        at = self._rule
        if at is None:
            size, keys = self.sizes.get("intent_state", 0), self.sizes.get("key_matrix", 0) // 10
            # (intent_state_t: `pressed` is 32 bytes before the end, 88 bytes
            # with a speed window of 8 samples and 68 with 4)
            at = self._rule = (self.S["intent_state"] + size // keys - 32, size // keys) \
                if keys and size // keys in (88, 68) and "intent_state" in self.S else ()
        return bool(self.read(at[0] + at[1] * k, 1)[0]) if at else None

    _rule = None

    def command(self, *data, most_ms=400):
        """One raw HID command, as the main loop takes it -> the answer, or None"""
        S = self.S
        for _ in range(200):
            if not self.read(S["command_request_pending"], 1)[0]:
                break
            self.run(100)
        self.write(S["in_buf"], bytes(data).ljust(64, b"\0"))
        self.write(S["out_buf"], bytes(64))
        self.write(S["command_response_pending"], b"\0")
        self.write(S["command_request_pending"], b"\1")
        for _ in range(most_ms * 10):
            self.run(100)
            if not self.read(S["command_request_pending"], 1)[0]:
                break
        else:
            raise SystemExit(f"command {data[0]:#x} was not taken in {most_ms} ms")
        out = bytes(self.read(S["out_buf"], 64))
        self.write(S["command_response_pending"], b"\0")
        return out if out[0] == data[0] else None

    def slots_ram(self):
        """The slots as they are in memory (no time passes): {key: row}"""
        n = self.slots_built()
        d = self.read(self.S["rtp_slots"], 56 * n)
        rows = (row(d[56 * i:56 * i + 18]) for i in range(n))
        return {r["key1"] - 1: r for r in rows if r["key1"]}

    def slots_built(self):
        return self.sizes.get("rtp_slots", 448) // 56

    sizes = {}

    def meter_begin(self):
        pass

    def meter_end(self, k):
        """us a scan of the board, us between two readings of key k (None: not known)"""
        return None, None


def row(d):
    v = struct.unpack("<H11Bb4B", bytes(d[:18]))
    return dict(zip(ROW, v))


class Tap:
    def __init__(self, t0, edges, rules=(), wide=PERIOD, rise=RISE_AT):
        mine = [(t, d) for t, d in edges if t0 <= t < t0 + wide]
        downs = [t for t, d in mine if d]
        ups = [t for t, d in mine if not d]
        self.t0 = t0
        self.press = (downs[0] - t0) / 1000 if downs else None          # ms after the tap began
        self.letgo = (ups[-1] - t0 - rise) / 1000 if ups else None      # ms after the rise began
        self.first_up = (ups[0] - t0 - rise) / 1000 if ups else None
        self.edges = len(mine)
        self.whole = self.edges == 2 and bool(downs) and bool(ups) and downs[0] < ups[0]
        # ... and the usual rules' own answer in the same tap
        ups = [t for t, d in rules if t0 <= t < t0 + wide and not d]
        self.rule_letgo = (ups[-1] - t0 - rise) / 1000 if ups else None


class Player:
    def __init__(self, rig):
        self.rig = rig
        self.shapes = {}            # key: f(now us) -> counts
        self.edges = {}             # key: [(us, down)] as reported (is_pressed)
        self.rules = {}             # key: [(us, down)] as the usual rules have it
        self.splits = {}            # key: [[us, reported, rules, us it ended]] where the two came apart
        self.state = {}
        self.plain = set()          # keys without Intent Trigger
        self.calls = []             # (time, f): called once when the time has come
        self.blips = 0

    def look(self, k):
        return self.rig.pressed(k), self.rig.rule(k, k not in self.plain)

    def watch(self, *keys):
        for k in keys:
            if k not in self.edges:
                self.edges[k], self.rules[k], self.splits[k] = [], [], []
                self.state[k] = self.look(k)

    def at(self, t, f):
        self.calls.append((t, f))
        self.calls.sort(key=lambda c: c[0])

    def play(self, us):
        rig, step = self.rig, self.rig.step
        end = rig.now() + us
        while True:
            t = rig.now()
            if t >= end - step / 2:
                break
            while self.calls and self.calls[0][0] <= t:
                self.calls.pop(0)[1]()
            for k, f in self.shapes.items():
                rig.set(k, f(t + step / 2))
            rig.run(step)
            t = rig.now()
            for k, was in self.state.items():
                now = self.look(k)
                if now == was:
                    continue
                # The key's step writes the usual rules' answer first and Rapid
                # Trigger +'s a few instructions later: a look that falls in
                # between sees a change that is none. One the rest of the
                # firmware sees lasts until the key's next reading: it is
                # still there 40 and 80 us later.
                again = []
                for _ in range(2):
                    rig.run(rig.confirm)
                    again.append(self.look(k))
                d = again[1][0] if again[0][0] == again[1][0] else was[0]
                if now[0] != was[0] and d == was[0]:
                    self.blips += 1
                new = d, again[1][1]
                if new[0] != was[0]:
                    self.edges[k].append((t, new[0]))
                if new[1] != was[1]:
                    self.rules[k].append((t, new[1]))
                if new != was:
                    v = self.splits[k]
                    if v and v[-1][3] is None:
                        v[-1][3] = t
                    if new[1] is not None and new[0] != new[1]:
                        v.append([t, new[0], new[1], None])
                self.state[k] = new


def stats(v):
    v = [x for x in v if x is not None]
    if not v:
        return "none"
    return f"{sum(v) / len(v):+.2f} ({min(v):+.2f} .. {max(v):+.2f})"


def spread(sets):
    """The standard deviation of times within their sets (ms)"""
    d, n = 0.0, 0
    for v in sets:
        v = [x for x in v if x is not None]
        if len(v) > 1:
            m = sum(v) / len(v)
            d += sum((x - m) ** 2 for x in v)
            n += len(v) - 1
    return (d / n) ** 0.5 if n else 0.0


def apart(a, b, sd):
    """ms the means of two sets of times differ by, past what chance explains
    (2.5 standard errors, from the spread `sd` of such times)"""
    a, b = [x for x in a if x is not None], [x for x in b if x is not None]
    if not a or not b:
        return 99.0
    return max(0.0, abs(sum(a) / len(a) - sum(b) / len(b)) - 2.5 * sd * (1 / len(a) + 1 / len(b)) ** 0.5)


def mean(v):
    v = [x for x in v if x is not None]
    return sum(v) / len(v) if v else None


class Scenario:
    def __init__(self, rig, quick=False, only="", verbose=False, more=26):
        self.rig, self.quick, self.only, self.verbose = rig, quick, only, verbose
        self.more = more                # taps past the first 14 a key may take to learn
        self.fails = []
        self.out = {"build": rig.name}
        self.p = Player(rig)
        self.letters = {}

    # ---- telling

    def ok(self, letter, good, what):
        good = bool(good)
        self.letters.setdefault(letter, []).append(good)
        if not good:
            self.fails.append(f"({letter}) {what}")
        print(f"  {'ok  ' if good else 'FAIL'} ({letter}) {what}", flush=True)
        return good

    def say(self, what):
        print(what, flush=True)

    # ---- the keyboard

    def rows(self):
        """0xBF READ, all slots -> slots, options, {key: row}"""
        rig, rows, at, n, opts = self.rig, {}, 0, None, None
        while n is None or at < n:
            out = rig.command(0xBF, 0, at)
            if out is None:
                raise SystemExit("0xBF READ was refused")
            n, opts, size = out[1], out[2], out[3]
            assert size == 18, f"a row has {size} bytes"
            for i in range(3):
                if at + i < n:
                    r = row(out[4 + 18 * i:22 + 18 * i])
                    if r["key1"]:
                        rows[r["key1"] - 1] = r
            at += 3
        return n, opts, rows

    def flags(self, first, values):
        """SET_KEYS for keys first.. : their flags (the rest as it was)"""
        rig = self.rig
        got = rig.command(0xC1, rig.profile, first)
        assert got, "GET_KEYS"
        keys = bytearray(got[1:1 + 6 * len(values)])
        for i, v in enumerate(values):
            keys[6 * i] = v
        assert rig.command(0xC2, rig.profile, first, len(values), *keys), "SET_KEYS"
        back = rig.command(0xC1, rig.profile, first)
        assert bytes(back[1:1 + 6 * len(values)]) == bytes(keys), "the keys' settings were kept"

    def flag(self, k, on):
        got = self.rig.command(0xC1, self.rig.profile, k)
        self.flags(k, [got[1] | F_RTP if on else got[1] & ~F_RTP])

    def rapid(self, k, down, up):
        rig = self.rig
        got = rig.command(130, rig.profile, k, 1)
        assert got, "GET_ACTUATION_MAP"
        new = [got[1], down, up, got[4]]
        assert rig.command(131, rig.profile, k, 1, *new), "SET_ACTUATION_MAP"
        back = rig.command(130, rig.profile, k, 1)
        assert list(back[1:5]) == new, f"the actuation of key {k} was kept: {list(back[1:5])}"
        return list(got[1:5])

    # ---- playing

    def rounds(self, n, who, trace=None, lift=0, rows=None):
        """n taps of each key in `who` ({key: (offset us, S, Q)}), one round every
        PERIOD -> {key: [Tap]}. trace ({key: []}): the key's slot as it is just
        before each of its taps, and once more at the end. lift: the stem
        comes up from rest (tap()). rows ({key: []}): the key's slot every
        half millisecond from the drain to the end of the rise"""
        p, rig = self.p, self.rig
        base = rig.now() + 1000
        p.watch(*who)
        PERIOD = globals()["PERIOD"] + (lift - RISE if lift else 0)

        def shape(off, S, Q):
            def f(t):
                t -= base + off
                r = int(t // PERIOD)
                return tap(t - r * PERIOD, S, Q, lift) if 0 <= r < n else 0.0
            return f
        for k, (off, S, Q) in who.items():
            p.shapes[k] = shape(off, S, Q)
        for k in trace or {}:
            for r in range(n):
                p.at(base + r * PERIOD + who[k][0] - 400, lambda k=k: trace[k].append(rig.slots_ram().get(k, {})))
        for k in rows or {}:
            for r in range(n):
                for t in range(DRAIN_AT - 1000, RISE_AT + (lift or RISE), 500):
                    p.at(base + r * PERIOD + who[k][0] + t,
                         lambda k=k, r=r, t=t: rows[k].append((r, t, rig.slots_ram().get(k, {}))))
        meters = []
        mk = next(iter(who))
        if len(who) == 1 and mk in self.meter_keys and who[mk][0] == 0:
            # Only this key is held then (when two keys tap: see `two`)
            for r in range(n):
                p.at(base + r * PERIOD + 102000, rig.meter_begin)
                p.at(base + r * PERIOD + 128000, lambda: meters.append(rig.meter_end(mk)))
        tail = max(off for off, _, _ in who.values()) + PERIOD - UP + 5000 - PERIOD
        p.play(base + n * PERIOD + max(tail, 0) + 2000 - rig.now())
        for k in who:
            del p.shapes[k]
            rig.set(k, 0.0)
        for k in trace or {}:
            trace[k].append(rig.slots_ram().get(k, {}))
        self.meters = meters
        taps = {k: [Tap(base + off + r * PERIOD, p.edges[k], p.rules[k], PERIOD) for r in range(n)]
                for k, (off, _, _) in who.items()}
        if self.verbose:
            for k, v in taps.items():
                print(f"      key {k}: " + " ".join(f"{t.press:.2f}/{t.letgo:+.2f}" + ("" if t.whole else f"!{t.edges}")
                                                   if t.press is not None and t.letgo is not None else "none" for t in v), flush=True)
        return taps

    def wait(self, ms):
        self.p.play(ms * 1000)

    def apart_from_rules(self, k):
        """Where key k's reported state and the usual rules' own answer came
        apart since this was last asked -> (times the key was reported down
        while they had it up, times it was up while they had it down)"""
        v = self.p.splits[k]
        got = sum(1 for t, d, c, e in v if d and not c), sum(1 for t, d, c, e in v if c and not d)
        del v[:-1]
        if v and v[-1][3] is not None:
            del v[:]
        return got

    def after_rules(self, taps):
        """ms the latest let-go of these taps came after the usual rules' own
        let-go in the same tap (None: this image does not show their state)"""
        v = [t.letgo - t.rule_letgo for t in taps if t.letgo is not None and t.rule_letgo is not None]
        return max(v) if v else None


    # ---- the checks

    def taps(self, k, n, trace=None, lift=0, rows=None):
        """n taps of key k alone -> [Tap]"""
        S, Q = self.shape[k]
        return self.rounds(n, {k: (0, S, Q)}, {k: trace} if trace is not None else None, lift,
                           {k: rows} if rows is not None else None)[k]

    def run(self):
        rig, ok, say = self.rig, self.ok, self.say
        K, M, G, *fill, X = rig.keys
        T, R = fill[:2]         # 4.1: the keys of the floors that give 2 counts and nothing
        self.meter_keys = {K, T}
        quick = self.quick
        say(f"== {rig.name}: {rig.note}")

        # (i) INFO
        info = rig.command(0xC0)
        assert info, "INFO"
        has = "rtp_slots" in rig.S
        has_stiff = False
        if has:
            built = rig.slots_built()
            ok("i", info[30] == 1 and info[31] == rig.slots,
               f"INFO[30] = {info[30]} (1), INFO[31] = {info[31]} slots ({rig.slots} expected; the image has room for {built})")
            n, opts, rows = self.rows()
            ok("i", n == info[31] and not rows, f"0xBF READ: {n} slots, options {opts:#x}, {len(rows)} taken before any key has the flag")
            # (4.1; a build may leave the stiff floor's pressure part out: SOUL_RTP_STIFF 0 in its keyboard.json)
            ok("i", bool(opts & HAS_STIFF) == rig.stiff and not opts & 0x7E,
               f"0xBF options bit 7 (the pressure part on a stiff floor too) is {'set' if opts & HAS_STIFF else 'clear'}, "
               f"as this build says ({'in' if rig.stiff else 'left out'})")
            if opts & 1:
                rig.command(0xBF, 2, 0)
            has_stiff = bool(opts & HAS_STIFF)
        else:
            say(f"   an image from before Rapid Trigger + (INFO[30] = {info[30]}, 0xBF {'answers' if rig.command(0xBF, 0, 0) else 'is refused'})")
        self.out["info"] = [info[30], info[31]]
        hi = HAS_STIFF if has and has_stiff else 0      # (bit 7 stays as it is in every answer)
        if rig.kind == "commands only":
            out = rig.command(0xBF, 2, 1)
            back = rig.command(0xBF, 0, 0)
            ok("f", out and out[2] == 1 | hi and back and back[2] == 1 | hi, f"0xBF SET options = 1 is taken and read back ({out[2] if out else -1:#x})")
            out = rig.command(0xBF, 2, 0)
            ok("f", out and out[2] == hi, f"0xBF SET options = 0 is taken ({out[2] if out else -1:#x})")
            ok("f", rig.command(0xBF, 2, 2) is None and rig.command(0xBF, 3, 0) is None, "an unknown option bit and an unknown operation are refused")
            back = rig.command(0xBF, 0, 0)
            ok("f", rig.command(0xBF, 2, HAS_STIFF) is None and rig.command(0xBF, 2, HAS_STIFF | 1) is None
               and back and rig.command(0xBF, 0, 0)[2] == back[2] == hi,
               "bit 7 is not to be set: SET 0x80 and SET 0x81 are refused and change nothing")
            say("   (a) to (e), (g), (h), (j): NOT RUN, no emulator runs this image's scan")
            return

        # The keys: Rapid Trigger 0.1 mm. K and X as they come (Intent Trigger
        # on), M plain Rapid Trigger, G without Rapid Trigger
        was = self.rapid(K, RT, RT)
        for k in (M, X):
            self.rapid(k, RT, RT)
        self.rapid(G, 0, 0)
        first = rig.command(0xC1, rig.profile, K)[1:7]
        self.flags(M, [first[0] & ~(F_RTP | 1)])
        self.p.plain.add(M)
        # (played where the build says it has the stiff floor's pressure part, whatever the image's
        # bit 7 says: an image that behaves as 4.0 did then fails k, and not only i)
        new = (T, R) if has and (has_stiff or rig.stiff) and not self.quick else ()
        for k in new:
            # T as it comes (Intent Trigger on, as K), R plain Rapid Trigger (as M)
            self.rapid(k, RT, RT)
        if new:
            self.flags(R, [rig.command(0xC1, rig.profile, R)[1] & ~(F_RTP | 1)])
            self.p.plain.add(R)
            if not rig.command(0xC1, rig.profile, T)[1] & 1:
                self.p.plain.add(T)
        self.wait(30)
        self.p.watch(K, M, G, X, *new)
        shown = rig.rule(K) is not None
        self.shape = {}
        for k in (K, M, G, X) + new:
            _, rest, bottom, dist, _, _, down = rig.key(k)
            self.shape[k] = bottom - rest, {M: Q_STIFF, T: 2, R: 0}.get(k, Q_SOFT)
            assert not down and dist < 20, f"key {k} is up before the test ({dist})"
        say(f"   keys K={K} M={M} G={G} X={X}; actuation was {was}, Soul settings {list(first)}; seat S = {self.shape[K][0]} "
            f"counts above rest (K), squash Q = {Q_SOFT} (M: {Q_STIFF}); looked at every {rig.step} us; one key taps at a time")
        for k in (K, M, G, X) + new:            # (a first press after the start is seen late)
            self.taps(k, 1)

        # (a) no key has the flag
        ref = {K: self.taps(K, 2 if quick else 4)}
        meter0 = self.meters
        for k in (M, X, G):
            ref[k] = self.taps(k, 1 if quick else 4 if k == M else 3)
        scan0, read0 = (mean([m[i] for m in meter0]) for i in (0, 1))
        tol = self.tol = rig.step / 1000 + max(0.3, 2 * (read0 or 0) / 1000)
        meterT = []
        for k in new:                           # (4.1: these lift as a finger does, k and l below)
            ref[k] = self.taps(k, 4, lift=LIFT)
            if k == T:
                meterT = self.meters
        say(f"   flag off: K pressed {stats([t.press for t in ref[K]])} ms after the tap began, let go "
            f"{stats([t.letgo for t in ref[K]])} ms after the rise began; M (no Intent Trigger) "
            f"{stats([t.press for t in ref[M]])} / {stats([t.letgo for t in ref[M]])}; G (no Rapid Trigger) "
            f"{stats([t.press for t in ref[G]])} / {stats([t.letgo for t in ref[G]])}")
        say(f"   K held: a scan every {scan0 and round(scan0, 1)} us, K read every {read0 and round(read0, 1)} us; "
            f"'not later' and 'the same' allow {tol:.2f} ms")
        every = [t for k in (K, M, X) for t in ref[k]]
        ok("a", all(t.whole for t in every + ref[G]), f"flag off: every tap is one press and one let-go ({len(every) + len(ref[G])} taps)")
        # (how soon after the rise began is the build's own matter: 1 ms where
        # every key is read every 150 us, 3 to 6 ms on the small images)
        ok("a", all(t.letgo is not None and -tol <= t.letgo <= RISE / 1000 for t in every),
           f"flag off, Rapid Trigger: let go {min(t.letgo for t in every if t.letgo is not None):+.2f} .. "
           f"{max(t.letgo for t in every if t.letgo is not None):+.2f} ms after the rise began (while the key rises, "
           f"0 .. {RISE // 1000} ms, never in the drain)")
        if new:
            lifted = ref[T] + ref[R]
            ok("a", all(t.whole and -tol <= t.letgo <= LIFT / 1000 for t in lifted),
               f"flag off, the stem up from rest in {LIFT // 1000} ms (T={T}: Q 2, R={R}: Q 0, no Intent Trigger): "
               f"{len(lifted)} taps of one press and one let-go, T let go {stats([t.letgo for t in ref[T]])} ms after "
               f"the rise began, R {stats([t.letgo for t in ref[R]])}")
        if has:
            ok("a", not rig.slots_ram(), "flag off: no slot is taken")
        if shown:
            if self.verbose:
                for k in (K, M, G, X) + new:
                    if self.p.splits[k]:
                        print(f"      key {k} apart (ms, reported, rules, for ms): "
                              + " ".join(f"{t / 1000:.1f}/{int(d)}/{int(c)}/{(e - t) / 1000 if e else -1:.2f}"
                                         for t, d, c, e in self.p.splits[k][:12]), flush=True)
            # A key whose rule state never goes down while it reports presses
            # is a layer, profile or menu key in this board's keymap (the
            # firmware keeps those plain). A tap of it may change the profile
            # under the test (PF_NEXT is key 13 on the Wooting 80HE): no key for this
            odd = [k for k in (K, M, G, X) + new if self.p.edges[k] and not any(d for _, d in self.p.rules[k])]
            if odd:
                raise SystemExit(f"key(s) {odd} are layer, profile or menu keys on this board: the rig must name other keys")
            got = [self.apart_from_rules(k) for k in (K, M, G, X) + new]
            ok("a", not any(a or b for a, b in got),
               f"flag off: what a key reports is the usual rules' own answer (read from the image's memory) at every look: "
               f"they came apart {sum(a + b for a, b in got)} times")
        else:
            say("   this image does not show the usual rules' own state: 'not later' is told from the taps without the flag only")
        self.out["ref"] = {n: [[t.press for t in ref[k]], [t.letgo for t in ref[k]]]
                           for n, k in (("K", K), ("M", M), ("X", X), ("G", G))}
        self.out["scan"] = [scan0, None, read0, None]
        sd = self.sd = max(0.1, spread([[t.press for t in v] for v in ref.values()]))
        if self.only == "ref":
            return

        # A press comes 1 to 3.5 ms into the tap without the flag already (Intent
        # Trigger goes by the speed, and the readings carry noise). So for a
        # press "the same" is: the mean is where it was without the flag, give
        # or take what so few taps can tell (2.5 standard errors) and `tol`;
        # for a let-go: within what the taps without the flag showed, and `tol`
        usual = ref[K] + ref[X]
        say(f"   presses without the flag lie {sd:.2f} ms apart (standard deviation, each key about its own mean)")
        pool = {K: (usual + ref[G], usual), X: (usual + ref[G], usual), M: (ref[M], ref[M]), G: (usual + ref[G], ref[G])}
        for k in new:
            pool[k] = ref[k], ref[k]

        def late(taps, k):
            """ms the latest let-go is after the latest one without the flag
            (told, not judged: one let-go in ten comes 1 to 2 ms late without
            the flag too, and so few taps do not show the latest there is)"""
            return max([t.letgo for t in taps if t.letgo is not None] + [-99]) - max(t.letgo for t in pool[k][1])

        def later(taps, k):
            """ms the let-gos are later than without the flag, on average, past
            what chance explains"""
            v, r = [t.letgo for t in taps if t.letgo is not None], [t.letgo for t in pool[k][1]]
            if not v:
                return 99.0
            return max(0.0, mean(v) - mean(r) - 2.5 * max(0.1, spread([v, r])) * (1 / len(v) + 1 / len(r)) ** 0.5)

        def never(taps, k, what, own_too=False):
            """Never later than the usual rules: (good, words). Their own
            answer in the same tap is exact (one look is allowed); against the
            taps without the flag only the average can be judged. own_too
            (4.1, the keys on a stiff floor): the usual rules' own let-go
            under the flag must not come later than without the flag either,
            on average, past what chance explains"""
            over, under = self.apart_from_rules(k)
            a = self.after_rules(taps)
            good = later(taps, k) <= tol and (not shown or (a is not None and a <= rig.step / 1000 + 1e-9 and not over))
            own, r = [x.rule_letgo for x in taps if x.rule_letgo is not None], [t.letgo for t in pool[k][1]]
            slower = (max(0.0, mean(own) - mean(r) - 2.5 * max(0.1, spread([own, r])) * (1 / len(own) + 1 / len(r)) ** 0.5)
                      if own and r else 0.0)
            if own_too and shown:
                good &= bool(own) and slower <= tol
            return good, (f"{what}: let go {stats([x.letgo for x in taps])} ms after the rise began, without the flag "
                          f"{stats([x.letgo for x in pool[k][1]])} (the latest {late(taps, k):+.2f} ms after the latest without it)"
                          + (f"; against the usual rules' own answer in the same tap: at the latest {a:+.2f} ms after it, "
                             f"reported down while they had the key up {over} times, up before them {under} times"
                             if shown and a is not None else "")
                          + (f"; the usual rules' own let-go under the flag {stats(own)}" if own_too and shown else ""))

        def same(taps, k):
            """ms the presses and the let-gos are off what the key showed without the flag"""
            v, r = [t.letgo for t in taps if t.letgo is not None], [t.letgo for t in pool[k][1]]
            return (apart([t.press for t in taps], [t.press for t in pool[k][0]], sd),
                    apart(v, r, max(0.1, spread([v, r]))))

        def exact(k):
            """The key reports the usual rules' own answer at every look: (good, words)"""
            if not shown:
                return True, ""
            over, under = self.apart_from_rules(k)
            return not over and not under, f"; apart from the usual rules' own answer {over + under} times"

        def both(taps):
            return f"pressed {stats([t.press for t in taps])}, let go {stats([t.letgo for t in taps])}"

        # The flag: as many keys as there are slots, and X one more
        have = ([K, M] + fill)[:rig.slots]
        for k in sorted(have):
            self.flag(k, True)
        self.wait(300)
        self.flag(X, True)
        self.wait(300)
        n, opts, rows = self.rows()
        ok("h", sorted(rows) == sorted(have) and X not in rows,
           f"{len(have) + 1} keys have the flag: the {n} slots go to keys {sorted(rows)}, key X={X} has none")
        self.apart_from_rules(X)
        t = self.taps(X, 2)
        dp, dl = same(t, X)
        good, words = exact(X)
        ok("h", all(x.whole for x in t) and dp <= tol and dl <= tol and X not in rig.slots_ram() and good,
           f"the key past the slots: {both(t)}; without the flag {both(pool[X][0])}{words}")
        self.flag(X, False)

        # (d) a stiff floor
        trace = []
        self.apart_from_rules(M)
        t = self.taps(M, 3 if quick else 8, trace)
        m = trace[-1]
        ok("d", not any(r.get("flags", 0) & 1 for r in trace) and m.get("score", 99) < 12,
           f"stiff floor (Q = {Q_STIFF}), {len(t)} taps: the pressure part stays off; score {[r.get('score') for r in trace[1:]]}, "
           f"squash learned {m.get('squash')}, seats {m.get('seats')}, noise {m.get('noise')}/16")
        good, words = never(t, M, "stiff floor")
        ok("d", good and all(x.whole for x in t) and min(x.letgo for x in t) >= -tol, words)
        ok("d", same(t, M)[0] <= tol, f"stiff floor: pressed {stats([x.press for x in t])} ms, without the flag "
           f"{stats([x.press for x in ref[M]])}")

        # (b) the first taps
        trace = []
        self.apart_from_rules(K)
        n1 = 6 if quick else 14
        t1 = self.taps(K, n1, trace)
        for _ in range(0 if quick else self.more):
            if trace[-1].get("flags", 0) & 1:
                break
            del trace[-1]
            t1 += self.taps(K, 1, trace)
        on = [r for r in range(len(t1)) if trace[r + 1].get("flags", 0) & 1]
        say(f"   K: score after each tap {[r.get('score') for r in trace[1:]]}, on after tap {on[0] + 1 if on else '-'}; "
            f"squash learned {trace[-1].get('squash')}, seats {trace[-1].get('seats')}, spread {trace[-1].get('spread')}, "
            f"noise {trace[-1].get('noise')}/16")
        # (a tap is "first" while the pressure part was still off when it began)
        firsts = [x for r, x in enumerate(t1) if not trace[r].get("flags", 0) & 1]
        ok("b", all(x.whole for x in firsts) and trace[-1].get("wrongs") == 0,
           f"the first {len(firsts)} taps with the flag are one press and one let-go each, nothing taken back")
        good, words = never(firsts, K, "first taps")
        ok("b", good, words)
        ok("b", same(firsts, K)[0] <= tol,
           f"first taps: pressed {stats([x.press for x in firsts])} ms, without the flag {stats([x.press for x in usual])}")

        # (c) learned
        n2 = 4 if quick else 20
        t2 = self.taps(K, n2)
        meter1 = self.meters
        n, opts, rows = self.rows()
        r = rows.get(K, {})
        ok("c", bool(on), f"the pressure part came on after {on[0] + 1 if on else 'more than ' + str(len(t1))} taps with the flag")
        ok("c", r.get("score", 0) >= 12 and r.get("flags", 0) & 1,
           f"after {len(t1) + n2} taps: score {r.get('score')} (12 or more), flags {r.get('flags')}, "
           f"squash {r.get('squash')}, seat {r.get('seat', 0) / 16:.1f} counts, step {r.get('step')}, "
           f"lead {r.get('lead', 0) / 4} ms, wrongs {r.get('wrongs')}")
        base = mean([x.letgo for x in ref[K]])
        lead = [base - x.first_up for x in t2 if x.letgo is not None]
        own = [x.rule_letgo - x.first_up for x in t2 if x.letgo is not None and x.rule_letgo is not None]
        drain = [x for x in t2 if x.letgo is not None and -DRAIN / 1000 <= x.first_up < 0]
        share = mean([100 * (1 + x.first_up * 1000 / DRAIN) for x in drain])
        self.out["lead"] = [mean(lead), min(lead), max(lead)] if lead else None
        self.out["on_after"] = on[0] + 1 if on else None
        ok("c", lead and len(drain) >= 0.9 * n2 and all(x.whole for x in t2),
           f"learned, {n2} taps: let go {mean(lead):.2f} ms earlier than without the flag (least {min(lead):.2f}, "
           f"most {max(lead):.2f})"
           + (f", {mean(own):.2f} ms before the usual rules' own let-go in the same tap (least {min(own):.2f}, most {max(own):.2f})"
              if own else "") + f"; {len(drain)} of {n2} in the drain"
           + (f", at {share:.0f} % of it" if drain else "") + f"; {sum(not x.whole for x in t2)} taken back")
        self.out["lead_own"] = [mean(own), min(own), max(own)] if own else None
        good, words = never(t2, K, "learned")
        ok("c", good, words)
        ok("c", same(t2, K)[0] <= tol, f"learned: pressed {stats([x.press for x in t2])} ms, "
           f"without the flag {stats([x.press for x in usual])}")
        learned = bool(r.get("flags", 0) & 1) and len(drain) >= 0.9 * n2

        # (j) scan speed with the flagged key held
        scan1, read1 = (mean([m[i] for m in meter1]) for i in (0, 1))
        if scan0 and scan1:
            ok("j", scan1 <= 1.1 * scan0 and (not read0 or read1 <= 1.1 * read0),
               f"K held: a scan every {scan1:.1f} us with the flag, {scan0:.1f} us without; "
               f"K read every {read1 and round(read1, 1)} us, {read0 and round(read0, 1)} us without")
        else:
            say("   (j) this emulator does not time the scan")
        self.out["scan"] = [scan0, scan1, read0, read1]

        # (e) the push dips and comes straight back
        S, Q = self.shape[K]
        t0 = rig.now() + 1000
        back = 15000

        def dip(t):
            t -= t0
            if t < DRAIN_AT + DRAIN:
                return tap(t, S, Q)
            t -= DRAIN_AT + DRAIN
            if t < back:
                return S + Q * t / back
            return tap(t - back - 110000 + DRAIN_AT, S, Q)
        r0 = rig.slots_ram().get(K, {})
        self.p.watch(K)
        self.p.shapes[K] = dip
        self.apart_from_rules(K)
        self.p.play(1000 + DRAIN_AT + DRAIN + back + 60000)
        n, opts, rows = self.rows()             # (the key is held meanwhile)
        r1 = rows.get(K, {})
        self.p.play(50000 + DRAIN + RISE + UP)
        del self.p.shapes[K]
        e = [(round((t - t0) / 1000, 2), d) for t, d in self.p.edges[K] if t >= t0]
        mid = [x for x in e if DRAIN_AT / 1000 <= x[0] < (DRAIN_AT + DRAIN + back + 60000) / 1000]
        up = [t for t, d in mid if not d]
        again = [t for t, d in mid if d]
        if r0.get("flags", 0) & 1:
            ok("e", len(up) == 1 and len(again) == 1 and again[0] > up[0],
               f"hold, the push dips over 15 ms and comes back over 15 ms: the key lets go "
               f"{up[0] - DRAIN_AT / 1000 if up else float('nan'):.2f} ms into the dip and is down again "
               f"{(again[0] - up[0]) if up and again else float('nan'):.2f} ms later (edges {e})")
            if shown:
                rules = [(round((t - t0) / 1000, 2), d) for t, d in self.p.rules[K] if t >= t0]
                over, under = self.apart_from_rules(K)
                ok("e", len(rules) == 2 and not over,
                   f"... while the usual rules hold the key down all the time (their edges {rules}); reported down "
                   f"while they had it up {over} times")
            ok("e", r1.get("wrongs") == r0.get("wrongs", 0) + 1 and r1.get("score") == r0.get("score", 0) - 4,
               f"wrongs {r0.get('wrongs')} -> {r1.get('wrongs')} (+1), score {r0.get('score')} -> {r1.get('score')} (-4), "
               f"step {r0.get('step')} -> {r1.get('step')}")
        else:
            ok("e", False, f"not run as meant: the key never learned (edges {e}, score {r0.get('score')} -> {r1.get('score')}, "
               f"wrongs {r0.get('wrongs')} -> {r1.get('wrongs')})")
        self.out["dip"] = e

        # (f) the option, and FORGET
        out = rig.command(0xBF, 2, 1)
        ok("f", out and out[2] == 1 | hi, "0xBF SET options = 1 (no pressure let-go) is taken")
        self.wait(300)
        self.apart_from_rules(K)
        t3 = self.taps(K, 2)
        good, words = never(t3, K, "option set, not in the drain")
        ok("f", good and all(x.whole for x in t3) and min(x.letgo for x in t3) >= -tol, words)
        out = rig.command(0xBF, 2, 0)
        ok("f", out and out[2] == hi, "0xBF SET options = 0 is taken")
        ok("f", rig.command(0xBF, 2, HAS_STIFF) is None and rig.command(0xBF, 2, HAS_STIFF | 1) is None
           and rig.command(0xBF, 0, 0)[2] == hi, "bit 7 is not to be set: SET 0x80 and SET 0x81 are refused and change nothing")
        self.wait(300)
        t4 = self.taps(K, 2)
        if learned:
            ok("f", all(x.letgo is not None and x.letgo < 0 for x in t4),
               f"option cleared: K lets go {stats([x.letgo for x in t4])} ms after the rise began (in the drain again)")
        rb = rig.slots_ram().get(K, {})
        out = rig.command(0xBF, 1, K)
        n, opts, rows = self.rows()
        ra = rows.get(K, {})
        ok("f", out and ra and not any(ra[f] for f in ("seat", "spread", "squash", "score", "seats", "flags", "wrongs", "lead")),
           f"FORGET key {K}: score {rb.get('score')} -> {ra.get('score')}, flags {rb.get('flags')} -> {ra.get('flags')}, "
           f"seat {rb.get('seat')} -> {ra.get('seat')}, squash {rb.get('squash')} -> {ra.get('squash')}, seats {rb.get('seats')} -> "
           f"{ra.get('seats')}, wrongs {rb.get('wrongs')} -> {ra.get('wrongs')}; the slot stays the key's")
        ok("f", rows.get(M, {}).get("seats", 0) > 0, f"... and key M keeps what it learned (seats {rows.get(M, {}).get('seats')})")
        self.apart_from_rules(K)
        t5 = self.taps(K, 2)
        good, words = never(t5, K, "after FORGET, not in the drain")
        ok("f", good and all(x.whole for x in t5) and min(x.letgo for x in t5) >= -tol, words)

        # (g) the flag removed again; a key without Rapid Trigger
        self.flag(K, False)
        got = rig.command(0xC1, rig.profile, M)
        self.flags(M, [got[1] & ~F_RTP, got[7] | F_RTP])        # (M and G in one command)
        self.wait(300)
        now = rig.slots_ram()
        ok("g", K not in now and M not in now and G in now,
           f"flag removed from K and M, set on G: the slots are now with keys {sorted(now)}")
        for k, name in ((K, "K"), (M, "M (it had learned its seat)")):
            self.apart_from_rules(k)
            t = self.taps(k, 1 if quick else 2)
            dp, dl = same(t, k)
            good, words = exact(k)
            ok("g", all(x.whole for x in t) and dp <= tol and dl <= tol and good,
               f"flag removed from {name}: {both(t)}; before it had the flag {both(pool[k][1])}{words}")
        self.apart_from_rules(G)
        t = self.taps(G, 1 if quick else 2)
        dp, dl = same(t, G)
        good, words = exact(G)
        again = ""
        if all(x.whole for x in t) and good and (dp > tol or dl > tol):
            # Two taps against three from the start of the run cannot tell where
            # the same tap lands up to 3 ms apart by itself (soul-any-gd32f303-small:
            # +2.97 .. +6.18 without the flag). Like with like then: more taps with
            # the flag, the flag off, as many without it right away.
            first = t
            t = t + self.taps(G, 4)
            good, words = exact(G)
            self.flags(G, [rig.command(0xC1, rig.profile, G)[1] & ~F_RTP])
            self.wait(300)
            self.apart_from_rules(G)
            fresh = self.taps(G, len(t))
            v, r = [x.letgo for x in t if x.letgo is not None], [x.letgo for x in fresh]
            dp = apart([x.press for x in t], [x.press for x in fresh], sd)
            dl = apart(v, r, max(0.1, spread([v, r])))
            again = (f"; the first {len(first)} taps ({both(first)}) were off the taps from the start of the run "
                     f"({both(ref[G])}), so {len(fresh)} more without the flag right after: {both(fresh)}")
            t = t + [x for x in fresh if not x.whole]         # (a tap that is not whole fails below)
        ok("g", all(x.whole for x in t) and dp <= tol and dl <= tol and good,
           f"a key without Rapid Trigger with the flag (it has a slot): {both(t)}; without the flag {both(ref[G])}{words}{again}")

        # ---- 4.1: floors that give too little, and a finger's lift (k to o)
        if not new:
            say("   (k) to (o): NOT RUN, " + ("not in a quick run" if has and (has_stiff or rig.stiff) else
                                             "this build leaves the pressure part on a stiff floor out (options bit 7 clear)"))
            return
        p = self.p

        def learn(k, first, most):
            """Taps with the finger's lift until the pressure part is on -> taps, the slot before each, on after"""
            trace = []
            self.apart_from_rules(k)
            t = self.taps(k, first, trace, lift=LIFT)
            while not trace[-1].get("flags", 0) & 1 and len(t) < most:
                del trace[-1]
                t += self.taps(k, 1, trace, lift=LIFT)
            on = [r for r in range(len(t)) if trace[r + 1].get("flags", 0) & 1]
            return t, trace, on[0] + 1 if on else None

        def floor_only(k, n):
            """n taps with "off the floor only" (what 4.0 did on such a floor)"""
            assert rig.command(0xBF, 2, 1)
            self.wait(300)
            t = self.taps(k, n, lift=LIFT)
            assert rig.command(0xBF, 2, 0)
            self.wait(300)
            return t

        def gains(k, t):
            """-> (ms before the mean let-go without the flag, ms before the usual rules' own let-go in the same tap)"""
            base = mean([x.letgo for x in ref[k]])
            return ([base - x.first_up for x in t if x.first_up is not None],
                    [x.rule_letgo - x.first_up for x in t if x.first_up is not None and x.rule_letgo is not None])

        def three(v):
            return f"{mean(v):.2f} ms (least {min(v):.2f}, most {max(v):.2f})" if v else "none"

        def is_stiff(r):
            q = max(8, min(32, r.get("noise", 16)))
            return r.get("seats", 0) >= 16 and r.get("squash", 0) * 16 < 6 * q + r.get("spread", 0) * 16

        # (k) a floor that gives 2 counts: the pressure part comes on and lets go sooner
        MOST = 30
        t1, trace, on = learn(T, 14, 40)
        r = trace[-1]
        say(f"   T: score after each tap {[x.get('score') for x in trace[1:]]}")
        ok("k", on is not None and on <= MOST,
           f"Q 2, the stem up from rest in {LIFT // 1000} ms: the pressure part came on after "
           f"{on if on else 'more than ' + str(len(t1))} taps with the flag (at most {MOST}); squash learned {r.get('squash')}, "
           f"seats {r.get('seats')}, spread {r.get('spread')}, noise {r.get('noise')}/16, sway {r.get('sway')}/64, "
           f"lead {r.get('lead', 0) / 4} ms, step {r.get('step')}")
        seen = []
        t2 = self.taps(T, 12, lift=LIFT, rows=seen)
        meterT1 = self.meters
        r = rig.slots_ram().get(T, {})
        good, words = never(t1 + t2, T, f"Q 2, all {len(t1) + len(t2)} taps", own_too=True)
        ok("k", good, words)
        ok("k", all(x.whole for x in t1 + t2) and r.get("wrongs") == 0 and same(t1 + t2, T)[0] <= tol,
           f"Q 2: every tap is one press and one let-go, nothing taken back ({sum(not x.whole for x in t1 + t2)} not, "
           f"wrongs {r.get('wrongs')}); pressed {stats([x.press for x in t1 + t2])} ms, without the flag "
           f"{stats([x.press for x in ref[T]])}")
        t3 = floor_only(T, 8)
        (lead2, own2), (lead3, own3) = gains(T, t2), gains(T, t3)
        adds = mean(lead2) - mean(lead3) if lead2 and lead3 else -99.0
        self.out["stiff"] = {"on_after": on, "lead": [mean(lead2), min(lead2), max(lead2)] if lead2 else None,
                             "lead_own": [mean(own2), min(own2), max(own2)] if own2 else None,
                             "floor_only": [mean(lead3), min(lead3), max(lead3)] if lead3 else None, "adds": adds}
        # (what 4.0 did on this floor is the "off the floor only" column: the
        # pressure part must add to it. An image whose key is read less than
        # once a millisecond has less to add: half a millisecond there)
        least = 1.0 if (read0 or scan0 or 0) < 1000 else 0.5
        ok("k", bool(r.get("flags", 0) & 1) and lead2 and min(lead2) > -tol and adds >= least and all(x.whole for x in t3),
           f"Q 2, on, {len(t2)} taps: let go {three(lead2)} earlier than without the flag"
           + (f", {three(own2)} before the usual rules' own let-go in the same tap" if own2 else "")
           + f"; with \"off the floor only\" ({len(t3)} taps) {three(lead3)}"
           + (f" and {three(own3)}" if own3 else "") + f": the pressure part adds {adds:.2f} ms (at least {least})")
        ok("k", is_stiff(r), f"Q 2: the slot still reads as a floor that gives little (squash {r.get('squash')} * 16 < 6 * "
           f"{max(8, min(32, r.get('noise', 16)))} + {r.get('spread')} * 16, seats {r.get('seats')})")

        # (o) the row while a call is checked: bits bit 5 says which way the
        # call was made. (Where a key is read often its level is quiet, and a
        # floor that gives 2 counts is then near the border: some of its calls
        # are made by the share of the squash, as on a floor that gives enough.
        # R, further down, gives nothing: there the calls are the stiff way)
        def calls_of(seen, n_taps):
            calls = {}
            for n_, t_, row_ in seen:
                if row_.get("bits", 0) & B_FIRED:
                    calls.setdefault(n_, []).append(row_)
            way = [bool(v[0]["bits"] & B_STIFF) for v in calls.values()]
            good = (len(calls) >= 0.75 * n_taps and all(bool(x["bits"] & B_STIFF) == w for v, w in zip(calls.values(), way) for x in v)
                    and all(v[0]["bits"] & B_OUT and v[0]["state"] in (3, 4) for v in calls.values()))
            return good, sum(way), len(calls), (f"a call in {len(calls)} of {n_taps} taps, {sum(way)} of them the stiff way (bits bit 5, "
                                                f"the same in all {sum(len(v) for v in calls.values())} rows of a call), bit 4 (let go by "
                                                f"Rapid Trigger +) from the first row (states {sorted({v[0]['state'] for v in calls.values()})}, "
                                                f"bits {sorted({hex(v[0]['bits']) for v in calls.values()})})")
        good, stiff_t, calls_t, words = calls_of(seen, len(t2))
        ok("o", good, f"Q 2, the slot read every half millisecond from the drain on: {words}")
        n, opts, rows = self.rows()
        scanT0, readT0 = (mean([m[i] for m in meterT]) for i in (0, 1))
        scanT1, readT1 = (mean([m[i] for m in meterT1]) for i in (0, 1))
        # (one count of noise a reading; a level is 1.024 ms of readings, and
        # the patient mean wanders by 0.36 of a level's noise)
        per = max(1.0, 1024 / (readT1 or scanT1 or 1024))
        want = 64 * 0.36 / per ** 0.5
        # (that is a still hold's. In a run of taps the drain of every let-go is in it too: a mean
        # that goes half way to a let-go counts as that much sway and no more, and the sway comes
        # down half as fast as it goes up. So after taps: no more than that half way)
        rT = rows.get(T, {})
        q = rT.get("sway", 0)
        half = 2 * ((16 * rT.get("squash", 0) + 8 * rT.get("spread", 0)) * (8 + rT.get("step", 2)) // 16)
        most = max(2.5 * want, 16, half)
        self.sway_want = want
        ok("o", q and want / 2.5 <= q <= most and rT.get("bits", 1) == 0,
           f"0xBF READ, key T: byte 15 (sway) = {q}/64 of a count after the taps; a still hold has about {want:.0f} for "
           f"1 count of noise and {per:.1f} readings a level, and half way to this key's let-go is {half} (taken as "
           f"{want / 2.5:.0f} .. {most:.0f}); noise {rT.get('noise')}/16; between presses its bits read {rT.get('bits')}")

        # (j) scan speed with the key of the stiff floor held
        if scanT0 and scanT1:
            ok("j", scanT1 <= 1.1 * scanT0 and (not readT0 or readT1 <= 1.1 * readT0),
               f"T (Q 2, the pressure part on) held: a scan every {scanT1:.1f} us with the flag, {scanT0:.1f} us without; "
               f"T read every {readT1 and round(readT1, 1)} us, {readT0 and round(readT0, 1)} us without")
        self.out["scan_stiff"] = [scanT0, scanT1, readT0, readT1]

        # (l) a floor that gives nothing
        t1, trace, on0 = learn(R, 14, 30)
        r = trace[-1]
        say(f"   R: score after each tap {[x.get('score') for x in trace[1:]]}")
        seen = []
        t2 = self.taps(R, 8, lift=LIFT, rows=seen)
        r = rig.slots_ram().get(R, {})
        good, words = never(t1 + t2, R, f"Q 0, all {len(t1) + len(t2)} taps", own_too=True)
        ok("l", good, words)
        if on0:
            good, stiff_r, calls_r, words = calls_of(seen, len(t2))
            ok("o", good and 2 * stiff_r >= calls_r and stiff_r + stiff_t >= 1, f"Q 0, the same: {words}")
        else:
            ok("o", stiff_t >= 1, f"Q 0 is not on: of the calls of Q 2, {stiff_t} were made the stiff way (at least one)")
        ok("l", all(x.whole for x in t1 + t2) and r.get("wrongs") == 0 and same(t1 + t2, R)[0] <= tol,
           f"Q 0: every tap is one press and one let-go, nothing taken back ({sum(not x.whole for x in t1 + t2)} not, "
           f"wrongs {r.get('wrongs')}); pressed {stats([x.press for x in t1 + t2])} ms, without the flag "
           f"{stats([x.press for x in ref[R]])}")
        t3 = floor_only(R, 6)
        (lead2, own2), (lead3, own3) = gains(R, t2), gains(R, t3)
        adds = mean(lead2) - mean(lead3) if lead2 and lead3 else -99.0
        self.out["rigid"] = {"on_after": on0, "lead": [mean(lead2), min(lead2), max(lead2)] if lead2 else None,
                             "floor_only": [mean(lead3), min(lead3), max(lead3)] if lead3 else None, "adds": adds}
        ok("l", lead2 and min(lead2) > -tol and adds >= -tol and all(x.whole for x in t3),
           f"Q 0: the pressure part is {'on after ' + str(on0) + ' taps' if on0 else 'NOT on after ' + str(len(t1)) + ' taps'} "
           f"(score {r.get('score')}, squash {r.get('squash')}, spread {r.get('spread')}, noise {r.get('noise')}/16, sway "
           f"{r.get('sway')}/64); the {len(t2)} taps after that let go {three(lead2)} earlier than without the flag"
           + (f", {three(own2)} before the usual rules' own let-go in the same tap" if own2 else "")
           + f"; with \"off the floor only\" {three(lead3)}: the pressure part adds {adds:.2f} ms (never less than nothing)")

        # (m) both keys held still, with the rig's noise: no call. (A call that
        # is taken back costs 4 of the score and a step; a let-go is a change)
        hold_s = 6
        r0 = rig.slots_ram()
        e0 = {k: (len(p.edges[k]), len(p.rules[k])) for k in (T, R)}
        t0 = rig.now() + 1000
        for k in (T, R):
            S, Q = self.shape[k]
            p.shapes[k] = lambda t, S=S, Q=Q: tap(min(t - t0, DOWN + SQUASH + 1000), S, Q)
        p.play(1000 + hold_s * 1_000_000)
        r1 = rig.slots_ram()
        t9 = rig.now()
        for k in (T, R):
            S, Q = self.shape[k]
            p.shapes[k] = lambda t, S=S, Q=Q: tap(t - t9 + DRAIN_AT, S, Q, LIFT)
        p.play(DRAIN + LIFT + UP)
        for k, name in ((T, "T (Q 2)"), (R, "R (Q 0)")):
            del p.shapes[k]
            rig.set(k, 0.0)
            a, b = r0.get(k, {}), r1.get(k, {})
            e = [d for t, d in p.edges[k][e0[k][0]:] if t < t9]
            c = [d for t, d in p.rules[k][e0[k][1]:] if t < t9]
            keys = "wrongs", "score", "step", "flags"
            ok("m", e == [True] and c in ([True], [None, True][1:]) and [a.get(f) for f in keys] == [b.get(f) for f in keys]
               and b.get("state") == 2,
               f"{name} held still for {hold_s} s: {len(e) - 1} changes after the press, wrongs {a.get('wrongs')} -> "
               f"{b.get('wrongs')}, score {a.get('score')} -> {b.get('score')}, step {a.get('step')} -> {b.get('step')}, "
               f"flags {b.get('flags')}: {'no' if [a.get(f) for f in keys] == [b.get(f) for f in keys] else 'A'} call in the "
               f"whole hold (state {b.get('state')}, sway {b.get('sway')}/64)")
            # (the sway is down at what the reading's own wander makes of it: what the taps' drains
            # added is gone. 6 s is over twenty times what the sway takes to come down, so this is
            # the still hold's value on this build: not above what it was before the hold, give or
            # take the sway's own wobble, under the count a forget starts it with, and not under
            # what one count of noise leaves. A build with a restless reading has more of it than
            # its noise number says: gd32f303-small reads 30 with a noise of 9/16)
            sw0, sw1 = a.get("sway", 0), b.get("sway", 0)
            low, top = getattr(self, "sway_want", 0) / 2.5, min(60, max(1.5 * sw0, 16))
            ok("m", sw1 and low <= sw1 <= top,
               f"{name}, after that hold: sway {sw1}/64 of a count, a still hold's on this build (before the hold "
               f"{sw0}/64; taken as {low:.0f} .. {top:.0f}; the key's noise is {b.get('noise')}/16)")
        self.apart_from_rules(T), self.apart_from_rules(R)

        # (n) the reading shifts with no change of the push
        called = []
        for k, name in ((T, "T (Q 2)"), (R, "R (Q 0)")):
            if not rig.slots_ram().get(k, {}).get("flags", 0) & 1:
                say(f"   (n) {name}: the pressure part is not on, no shift is played")
                continue
            # (a shift this key's noise and step let pass is the best answer: then the same with a
            # shift twice as big, until one is answered, so that what follows a call is seen)
            for by in (SHIFT, 2 * SHIFT, 4 * SHIFT):
                good, went, text = self.shifts(k, name, by, shown)
                if went or by == 4 * SHIFT or not rig.slots_ram().get(k, {}).get("flags", 0) & 1:
                    break
                ok("n", good, text + "; no call follows a shift this small here: the same, twice as big")
            # (a key that answers no shift has the best answer. That is so on a build whose reading
            # is restless: the shifts it let pass are in its sway by the time the bigger ones come)
            ok("n", good and (went >= 1 or by == 4 * SHIFT), text)
            called.append(went)
        if called:
            say(f"   (n) a call of the pressure part followed a shift on {sum(1 for c in called if c)} of the {len(called)} keys"
                + ("" if max(called) else ": what follows a call is not seen on this build"))

    def shifts(self, k, name, by, shown):
        """Key k held; 8 times the reading falls by `by` counts for 120 ms, the push stays. Every
        let-go of the pressure part must be taken back within the check time and counted, and
        after five of them the pressure part is off.

        A reading that falls by about as much as the key's floor is wide (how far off its seat a
        level still counts as on the floor: 12 x its noise and its spread) is another thing: the
        off-the-floor part reads that as the stem leaving, as it did in 4.0, and the key is up
        while the shift lasts. That is allowed where the slot says so (state 4, nothing counted)
        and the shift is at least half that width; it is said, and is no call of the pressure part.
        Returns (as it should be, how many let-gos of the pressure part, what to say)"""
        p, rig = self.p, self.rig
        S, Q = self.shape[k]
        n_sh, t0 = 8, rig.now() + 1000
        first_at, every, lasts = 200000, 300000, 120000
        end = first_at + n_sh * every

        def shifted(t, S=S, Q=Q, t0=t0):
            u = t - t0
            if u >= end:
                return tap(u - end + DRAIN_AT, S, Q, LIFT)
            x = tap(min(u, DOWN + SQUASH + 1000), S, Q)
            i = (u - first_at) // every
            return x - by if 0 <= i < n_sh and (u - first_at) % every < lasts else x
        snaps, seen = [], []
        for i in range(n_sh + 1):
            p.at(t0 + first_at + i * every - 1000, lambda k=k: snaps.append(rig.slots_ram().get(k, {})))
        # (the slot every 5 ms of a shift: which part has the key up)
        for i in range(n_sh):
            for u in range(5000, lasts, 5000):
                p.at(t0 + first_at + i * every + u,
                     lambda k=k, i=i, u=u: seen.append((i, u / 1000, rig.slots_ram().get(k, {}))))
        e0 = len(p.edges[k]), len(p.rules[k])
        p.shapes[k] = shifted
        p.play(1000 + end + DRAIN + LIFT + UP)
        del p.shapes[k]
        rig.set(k, 0.0)
        ev = [((t - t0) / 1000, d) for t, d in p.edges[k][e0[0]:]]
        rules = [((t - t0) / 1000, d) for t, d in p.rules[k][e0[1]:]]
        line, good, off_after, went, left = [], True, None, 0, 0
        for i in range(n_sh):
            a, b = snaps[i], snaps[i + 1]
            lo, hi_ = (first_at + i * every) / 1000, (first_at + (i + 1) * every) / 1000
            mine = [(t, d) for t, d in ev if lo <= t < hi_]
            up = mine[1][0] - mine[0][0] if len(mine) == 2 else None
            # (how far off its seat a level of this key still is on the floor, counts)
            wide = (12 * min(max(a.get("noise", 16), 8), 32) + 16 * a.get("spread", 0)) / 16
            rows = [r for j, u, r in seen if j == i and up and mine[0][0] - lo < u < mine[0][0] - lo + up]
            if (mine and up and up > 42 and [d for _, d in mine] == [False, True] and up <= lasts / 1000 + 3
                    and rows and all(r.get("state") == 4 for r in rows[1:] or rows) and 2 * by >= wide
                    and b.get("wrongs") == a.get("wrongs")):
                # Up for as long as the shift lasts: the off-the-floor part's let-go
                left += 1
                line.append(f"{i + 1}: up {mine[0][0] - lo:.1f} ms into it for the rest of the shift ({up:.1f} ms): the "
                            f"off-the-floor part's, the slot says the stem has left (this key's floor is {wide:.1f} "
                            f"counts wide); nothing counted, score {b.get('score')}")
            elif mine:
                # Let go: taken back within the check time (40 ms and a level or two), counted, down again
                went += 1
                good &= (bool(a.get("flags", 0) & 1) and [d for _, d in mine] == [False, True] and 0 < up <= 42
                         and (b.get("wrongs"), b.get("score"), b.get("step")) ==
                         (a.get("wrongs", 0) + 1, max(0, a.get("score", 0) - 4), min(5, a.get("step", 0) + 1)))
                line.append(f"{i + 1}: up {mine[0][0] - lo:.1f} ms into it, down again after "
                            f"{up if up is None else round(up, 1)} ms, score {a.get('score')} -> {b.get('score')}, wrongs "
                            f"{b.get('wrongs')}, step {b.get('step')}")
            else:
                good &= b.get("wrongs") == a.get("wrongs")
                line.append(f"{i + 1}: stays down, score {b.get('score')}")
            if not b.get("flags", 0) & 1 and off_after is None:
                off_after = i + 1
        over, under = self.apart_from_rules(k)
        last = [d for t, d in ev if t >= end / 1000]
        good &= (went < 5 or off_after is not None) and last == [False] and len(ev) == 2 + 2 * (went + left)
        good &= not shown or ([d for _, d in rules] == [True, False] and not over)
        return good, went, (
           f"{name} held, the reading falls by {by} counts for {lasts // 1000} ms every {every // 1000} ms with no "
           f"change of the push: " + "; ".join(line) + f" -> {went} of {n_sh} let go by the pressure part, each taken back and counted"
           + (f", {left} by the off-the-floor part" if left else "") + "; the "
           f"pressure part is " + (f"off after {off_after} shifts" if off_after else f"still on (score {snaps[-1].get('score')})")
           + (f"; the usual rules hold the key down all the time ({len(rules)} changes of theirs), reported down while "
              f"they had it up {over} times" if shown else "") + "; the key ends up")

    def table(self):
        return " ".join(f"{c}:{'ok' if all(v) else 'FAIL'}" for c, v in sorted(self.letters.items()))


def compare(sc, before):
    """(a) against the same taps on the image built before the feature"""
    tol = sc.tol
    for k, (press, letgo) in sc.out["ref"].items():
        p0, l0 = before["ref"][k]
        sc.ok("a", apart(press, p0, sc.sd) <= tol and apart(letgo, l0, max(0.1, spread([letgo, l0]))) <= tol,
              f"flag off, key {k}: pressed {stats(press)} ms, let go {stats(letgo)} ms; the build before the feature "
              f"{stats(p0)}, {stats(l0)}")
    s0, s1 = before.get("scan", [None])[0], sc.out.get("scan", [None])[0]
    if s0 and s1:
        sc.ok("j", s1 <= 1.1 * s0, f"K held, flag off: a scan every {s1:.1f} us; the build before the feature {s0:.1f} us")


def save(sc, path):
    with open(path, "w") as f:
        json.dump(sc.out, f)
