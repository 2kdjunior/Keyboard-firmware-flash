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
ROW = ("seat", "spread", "squash", "noise", "lead", "score", "step", "seats", "flags", "clean", "odd", "wrongs",
       "trim", "key1", "zero", "state", "bits")


def tap(t, S, Q):
    """Counts above rest, t us after the tap began"""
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
    if t < RISE:
        return S * (1 - t / RISE)
    return 0.0


class Rig:
    """A keyboard in an emulator. A chip's rig gives: now(), run(us),
    set(key, counts), read(addr, n), write(addr, data), S (symbols)"""
    name = ""
    kind = "timed"          # or "stepped": the scan is called by the test, with a fixed time
    slots = 8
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
    def __init__(self, t0, edges, wide=PERIOD, rise=RISE_AT):
        mine = [(t, d) for t, d in edges if t0 <= t < t0 + wide]
        downs = [t for t, d in mine if d]
        ups = [t for t, d in mine if not d]
        self.t0 = t0
        self.press = (downs[0] - t0) / 1000 if downs else None          # ms after the tap began
        self.letgo = (ups[-1] - t0 - rise) / 1000 if ups else None      # ms after the rise began
        self.first_up = (ups[0] - t0 - rise) / 1000 if ups else None
        self.edges = len(mine)
        self.whole = self.edges == 2 and bool(downs) and bool(ups) and downs[0] < ups[0]


class Player:
    def __init__(self, rig):
        self.rig = rig
        self.shapes = {}            # key: f(now us) -> counts
        self.edges = {}
        self.down = {}
        self.calls = []             # (time, f): called once when the time has come
        self.blips = 0

    def watch(self, *keys):
        for k in keys:
            if k not in self.edges:
                self.edges[k] = []
                self.down[k] = self.rig.pressed(k)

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
            for k, was in self.down.items():
                d = rig.pressed(k)
                if d != was:
                    # The key's step writes the usual rules' answer first and
                    # Rapid Trigger +'s a few instructions later: a look that
                    # falls in between sees a change that is none. One the rest
                    # of the firmware sees lasts until the key's next reading.
                    for _ in range(2):
                        rig.run(rig.confirm)
                        if rig.pressed(k) == was:
                            self.blips += 1
                            break
                    else:
                        self.down[k] = d
                        self.edges[k].append((t, d))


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
    def __init__(self, rig, quick=False, only="", verbose=False, more=6):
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

    def rounds(self, n, who, trace=None):
        """n taps of each key in `who` ({key: (offset us, S, Q)}), one round every
        PERIOD -> {key: [Tap]}. trace ({key: []}): the key's slot as it is just
        before each of its taps, and once more at the end"""
        p, rig = self.p, self.rig
        base = rig.now() + 1000
        p.watch(*who)

        def shape(off, S, Q):
            def f(t):
                t -= base + off
                r = int(t // PERIOD)
                return tap(t - r * PERIOD, S, Q) if 0 <= r < n else 0.0
            return f
        for k, (off, S, Q) in who.items():
            p.shapes[k] = shape(off, S, Q)
        for k in trace or {}:
            for r in range(n):
                p.at(base + r * PERIOD + who[k][0] - 400, lambda k=k: trace[k].append(rig.slots_ram().get(k, {})))
        meters = []
        if self.meter_key in who and who[self.meter_key][0] == 0:
            # Only this key is held then (when two keys tap: see `two`)
            for r in range(n):
                p.at(base + r * PERIOD + 102000, rig.meter_begin)
                p.at(base + r * PERIOD + 128000, lambda: meters.append(rig.meter_end(self.meter_key)))
        tail = max(off for off, _, _ in who.values()) + PERIOD - UP + 5000 - PERIOD
        p.play(base + n * PERIOD + max(tail, 0) + 2000 - rig.now())
        for k in who:
            del p.shapes[k]
            rig.set(k, 0.0)
        for k in trace or {}:
            trace[k].append(rig.slots_ram().get(k, {}))
        self.meters = meters
        taps = {k: [Tap(base + off + r * PERIOD, p.edges[k]) for r in range(n)] for k, (off, _, _) in who.items()}
        if self.verbose:
            for k, v in taps.items():
                print(f"      key {k}: " + " ".join(f"{t.press:.2f}/{t.letgo:+.2f}" + ("" if t.whole else f"!{t.edges}")
                                                   if t.press is not None and t.letgo is not None else "none" for t in v), flush=True)
        return taps

    def wait(self, ms):
        self.p.play(ms * 1000)

    # ---- the checks

    def taps(self, k, n, trace=None):
        """n taps of key k alone -> [Tap]"""
        S, Q = self.shape[k]
        return self.rounds(n, {k: (0, S, Q)}, {k: trace} if trace is not None else None)[k]

    def run(self):
        rig, ok, say = self.rig, self.ok, self.say
        K, M, G, *fill, X = rig.keys
        self.meter_key = K
        quick = self.quick
        say(f"== {rig.name}: {rig.note}")

        # (i) INFO
        info = rig.command(0xC0)
        assert info, "INFO"
        built = rig.slots_built()
        ok("i", info[30] == 1 and info[31] == rig.slots,
           f"INFO[30] = {info[30]} (1), INFO[31] = {info[31]} slots ({rig.slots} expected; the image has room for {built})")
        n, opts, rows = self.rows()
        ok("i", n == info[31] and not rows, f"0xBF READ: {n} slots, options {opts}, {len(rows)} taken before any key has the flag")
        if opts:
            rig.command(0xBF, 2, 0)
        self.out["info"] = [info[30], info[31]]
        if rig.kind == "commands only":
            out = rig.command(0xBF, 2, 1)
            back = rig.command(0xBF, 0, 0)
            ok("f", out and out[2] == 1 and back and back[2] == 1, "0xBF SET options = 1 is taken and read back")
            out = rig.command(0xBF, 2, 0)
            ok("f", out and out[2] == 0, "0xBF SET options = 0 is taken")
            ok("f", rig.command(0xBF, 2, 2) is None and rig.command(0xBF, 3, 0) is None, "an unknown option bit and an unknown operation are refused")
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
        self.wait(30)
        self.shape = {}
        for k in (K, M, G, X):
            _, rest, bottom, dist, _, _, down = rig.key(k)
            self.shape[k] = bottom - rest, Q_STIFF if k == M else Q_SOFT
            assert not down and dist < 20, f"key {k} is up before the test ({dist})"
        say(f"   keys K={K} M={M} G={G} X={X}; actuation was {was}, Soul settings {list(first)}; seat S = {self.shape[K][0]} "
            f"counts above rest (K), squash Q = {Q_SOFT} (M: {Q_STIFF}); looked at every {rig.step} us; one key taps at a time")
        for k in (K, M, G, X):                  # (a first press after the start is seen late)
            self.taps(k, 1)

        # (a) no key has the flag
        ref = {K: self.taps(K, 2 if quick else 4)}
        meter0 = self.meters
        for k in (M, X, G):
            ref[k] = self.taps(k, 1 if quick else 4 if k == M else 3)
        scan0, read0 = (mean([m[i] for m in meter0]) for i in (0, 1))
        tol = self.tol = rig.step / 1000 + max(0.3, 2 * (read0 or 0) / 1000)
        say(f"   flag off: K pressed {stats([t.press for t in ref[K]])} ms after the tap began, let go "
            f"{stats([t.letgo for t in ref[K]])} ms after the rise began; M (no Intent Trigger) "
            f"{stats([t.press for t in ref[M]])} / {stats([t.letgo for t in ref[M]])}; G (no Rapid Trigger) "
            f"{stats([t.press for t in ref[G]])} / {stats([t.letgo for t in ref[G]])}")
        say(f"   K held: a scan every {scan0 and round(scan0, 1)} us, K read every {read0 and round(read0, 1)} us; "
            f"'not later' and 'the same' allow {tol:.2f} ms")
        every = [t for k in (K, M, X) for t in ref[k]]
        ok("a", all(t.whole for t in every + ref[G]), f"flag off: every tap is one press and one let-go ({len(every) + len(ref[G])} taps)")
        ok("a", all(t.letgo is not None and -tol <= t.letgo <= 4 for t in every),
           f"flag off, Rapid Trigger: let go {min(t.letgo for t in every if t.letgo is not None):+.2f} .. "
           f"{max(t.letgo for t in every if t.letgo is not None):+.2f} ms after the rise began (0 .. 4)")
        ok("a", not rig.slots_ram(), "flag off: no slot is taken")
        self.out["ref"] = {n: [[t.press for t in ref[k]], [t.letgo for t in ref[k]]]
                           for n, k in (("K", K), ("M", M), ("X", X), ("G", G))}
        self.out["scan"] = [scan0, None, read0, None]
        if self.only == "ref":
            return

        # A press comes 1 to 3.5 ms into the tap without the flag already (Intent
        # Trigger goes by the speed, and the readings carry noise). So for a
        # press "the same" is: the mean is where it was without the flag, give
        # or take what so few taps can tell (2.5 standard errors) and `tol`;
        # for a let-go: within what the taps without the flag showed, and `tol`
        usual = ref[K] + ref[X]
        sd = self.sd = max(0.1, spread([[t.press for t in v] for v in ref.values()]))
        say(f"   presses without the flag lie {sd:.2f} ms apart (standard deviation, each key about its own mean)")
        pool = {K: (usual + ref[G], usual), X: (usual + ref[G], usual), M: (ref[M], ref[M]), G: (usual + ref[G], ref[G])}

        def late(taps, k):
            """ms the latest let-go is after the latest one without the flag"""
            return max([t.letgo for t in taps if t.letgo is not None] + [-99]) - max(t.letgo for t in pool[k][1])

        def same(taps, k):
            """ms the presses and the let-gos are off what the key showed without the flag"""
            v, r = [t.letgo for t in taps if t.letgo is not None], [t.letgo for t in pool[k][1]]
            return (apart([t.press for t in taps], [t.press for t in pool[k][0]], sd),
                    max([0] + [min(r) - x for x in v] + [x - max(r) for x in v]))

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
        t = self.taps(X, 2)
        dp, dl = same(t, X)
        ok("h", all(x.whole for x in t) and dp <= tol and dl <= tol and X not in rig.slots_ram(),
           f"the key past the slots: {both(t)}; without the flag {both(pool[X][0])}")
        self.flag(X, False)

        # (d) a stiff floor
        trace = []
        t = self.taps(M, 3 if quick else 8, trace)
        m = trace[-1]
        ok("d", not any(r.get("flags", 0) & 1 for r in trace) and m.get("score", 99) < 12,
           f"stiff floor (Q = {Q_STIFF}), {len(t)} taps: the pressure part stays off; score {[r.get('score') for r in trace[1:]]}, "
           f"squash learned {m.get('squash')}, seats {m.get('seats')}, noise {m.get('noise')}/16")
        ok("d", all(x.whole for x in t) and late(t, M) <= tol and min(x.letgo for x in t) >= -tol
           and same(t, M)[0] <= tol,
           f"stiff floor: {both(t)}; without the flag {both(ref[M])}")

        # (b) the first taps
        trace = []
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
        ok("b", late(firsts, K) <= tol,
           f"first taps: let go {stats([x.letgo for x in firsts])} ms after the rise began, without the flag "
           f"{stats([x.letgo for x in usual])}: the latest is {late(firsts, K):+.2f} ms later")
        ok("b", same(firsts, K)[0] <= tol,
           f"first taps: pressed {stats([x.press for x in firsts])} ms, without the flag {stats([x.press for x in usual])}")

        # (c) learned
        n2 = 4 if quick else 20
        t2 = self.taps(K, n2)
        meter1 = self.meters
        n, opts, rows = self.rows()
        r = rows.get(K, {})
        ok("c", r.get("score", 0) >= 12 and r.get("flags", 0) & 1,
           f"after {len(t1) + n2} taps: score {r.get('score')} (12 or more), flags {r.get('flags')}, "
           f"squash {r.get('squash')}, seat {r.get('seat', 0) / 16:.1f} counts, step {r.get('step')}, "
           f"lead {r.get('lead', 0) / 4} ms, wrongs {r.get('wrongs')}")
        base = mean([x.letgo for x in ref[K]])
        lead = [base - x.first_up for x in t2 if x.letgo is not None]
        drain = [x for x in t2 if x.letgo is not None and -DRAIN / 1000 <= x.first_up < 0]
        share = mean([100 * (1 + x.first_up * 1000 / DRAIN) for x in drain])
        self.out["lead"] = [mean(lead), min(lead), max(lead)] if lead else None
        ok("c", lead and len(drain) >= 0.9 * n2 and all(x.whole for x in t2),
           f"learned, {n2} taps: let go {mean(lead):.2f} ms earlier than without the flag (least {min(lead):.2f}, "
           f"most {max(lead):.2f}); {len(drain)} of {n2} in the drain"
           + (f", at {share:.0f} % of it" if drain else "") + f"; {sum(not x.whole for x in t2)} taken back")
        ok("c", lead and min(lead) >= -tol, f"learned: never later than without the flag (least lead {min(lead):+.2f} ms)")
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
        self.p.play(1000 + DRAIN_AT + DRAIN + back + 60000)
        n, opts, rows = self.rows()             # (the key is held meanwhile)
        r1 = rows.get(K, {})
        self.p.play(50000 + DRAIN + RISE + UP)
        del self.p.shapes[K]
        e = [(round((t - t0) / 1000, 2), d) for t, d in self.p.edges[K] if t >= t0]
        mid = [x for x in e if DRAIN_AT / 1000 <= x[0] < (DRAIN_AT + DRAIN + back + 60000) / 1000]
        up = [t for t, d in mid if not d]
        again = [t for t, d in mid if d]
        if learned:
            ok("e", len(up) == 1 and len(again) == 1 and again[0] > up[0],
               f"hold, the push dips over 15 ms and comes back over 15 ms: the key lets go "
               f"{up[0] - DRAIN_AT / 1000 if up else float('nan'):.2f} ms into the dip and is down again "
               f"{(again[0] - up[0]) if up and again else float('nan'):.2f} ms later (edges {e})")
            ok("e", r1.get("wrongs") == r0.get("wrongs", 0) + 1 and r1.get("score") == r0.get("score", 0) - 4,
               f"wrongs {r0.get('wrongs')} -> {r1.get('wrongs')} (+1), score {r0.get('score')} -> {r1.get('score')} (-4), "
               f"step {r0.get('step')} -> {r1.get('step')}")
        else:
            ok("e", False, f"not run as meant: the key never learned (edges {e}, score {r0.get('score')} -> {r1.get('score')}, "
               f"wrongs {r0.get('wrongs')} -> {r1.get('wrongs')})")
        self.out["dip"] = e

        # (f) the option, and FORGET
        out = rig.command(0xBF, 2, 1)
        ok("f", out and out[2] == 1, "0xBF SET options = 1 (no pressure let-go) is taken")
        self.wait(300)
        t3 = self.taps(K, 2)
        ok("f", all(x.whole for x in t3) and min(x.letgo for x in t3) >= -tol and late(t3, K) <= tol,
           f"option set: K lets go {stats([x.letgo for x in t3])} ms after the rise began (not in the drain)")
        out = rig.command(0xBF, 2, 0)
        ok("f", out and out[2] == 0, "0xBF SET options = 0 is taken")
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
        t5 = self.taps(K, 2)
        ok("f", all(x.whole for x in t5) and min(x.letgo for x in t5) >= -tol and late(t5, K) <= tol,
           f"after FORGET: K lets go {stats([x.letgo for x in t5])} ms after the rise began (not in the drain)")

        # (g) the flag removed again; a key without Rapid Trigger
        self.flag(K, False)
        got = rig.command(0xC1, rig.profile, M)
        self.flags(M, [got[1] & ~F_RTP, got[7] | F_RTP])        # (M and G in one command)
        self.wait(300)
        now = rig.slots_ram()
        ok("g", K not in now and M not in now and G in now,
           f"flag removed from K and M, set on G: the slots are now with keys {sorted(now)}")
        for k, name in ((K, "K"), (M, "M (it had learned its seat)")):
            t = self.taps(k, 1 if quick else 2)
            dp, dl = same(t, k)
            ok("g", all(x.whole for x in t) and dp <= tol and dl <= tol,
               f"flag removed from {name}: {both(t)}; before it had the flag {both(pool[k][1])}")
        t = self.taps(G, 1 if quick else 2)
        dp, dl = same(t, G)
        ok("g", all(x.whole for x in t) and dp <= tol and dl <= tol,
           f"a key without Rapid Trigger with the flag (it has a slot): {both(t)}; without the flag {both(ref[G])}")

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
