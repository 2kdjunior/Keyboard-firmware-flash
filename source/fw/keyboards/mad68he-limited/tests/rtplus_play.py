"""Rapid Trigger + (4.0, 4.1) played into a compiled firmware image: a finger's
taps as sensor readings, and what the firmware must answer.

Not a test by itself: check_40_rtplus_emu.py here (MAD68 HE Limited) and in
soul-at32/tests (the AT32 builds) boot their image, wrap it in a driver and
call run(driver). The firmware is a black box: readings go in where its ADC
driver leaves them, keys and settings are read and written with the
program's own commands (0xC0 INFO, 0xC1 / 0xC2 per-key settings with flag
bit 3, 130 / 131 actuation, 0xBF Rapid Trigger +), and a key is "pressed"
when the matrix says so.

The finger (readings in counts over the key's rest, deeper = more):

    S+Q        ___________________
    S         /                   `--.__          S  seat: full travel, the spring alone
             /       hold        drain  \\         Q  squash: the floor gives under the push
    0  _____/                            \\_____   D  drain: the push goes, the stem stays
        8 ms  2 ms     150 ms      D     10 ms  60 ms up

about one count of noise on every key's every reading. The usual rules let go
a millisecond or two after the rise starts; Rapid Trigger + should, once the
key has learned its floor, let go during the drain.

4.1, a floor that gives too little for that (Q 2, Q 0): the pressure part goes
by the smallest change the key's noise allows, and what it can see there is
the stem as it starts to come up. So those taps (k to n below) lift the way
a finger does: the stem comes up from rest, slowly at first (the whole travel
in LIFT ms, the way going with the square of the time). The rise above is at
full speed from its first instant: there the stiff way gains too little to
count, and (d) keeps that case as it was in 4.0.

Every comparison "with the flag" against "without" is the same readings
played twice from the same saved state of the emulator (same noise, same
clock), so a difference of one scan shows and "the same" means equal to the
scan. Times are those of the scan that showed the change.

A driver has: name, dt_us (time from one reading of a key to its next),
nkeys, seat (S for this board), slots (what INFO [31] should say),
frame(over) with over[k] = counts over rest for every key, pressed(k),
cmd(bytes) -> the 64 answer bytes, snap() / back(snap), rest(k) = the key's rest
reading as the firmware has it, K / KI / KP / nine = the keys to play with,
count_scans(over, n) -> the instructions of one scan of the keys, the mean
of n (or None: not measured here), insn_us and scan_us to put that in time.
"""
import os
import random
import statistics
import struct
import threading
import time

INFO, GET_KEYS, SET_KEYS, RTP = 0xC0, 0xC1, 0xC2, 0xBF
GET_ACT, SET_ACT = 130, 131
F_INTENT, F_PRINT, F_RTP = 1, 2, 8
READ, FORGET, SET = 0, 1, 2
RT_01MM = 6                          # 0.1 mm of a 4 mm travel in units of 1/255
DOWN, PUSH, HOLD, RISE, UP = 8.0, 2.0, 150.0, 10.0, 60.0
LIFT = 30.0                          # a finger lets the stem up: the whole travel, from rest
HAS_STIFF = 0x80                     # 0xBF options, bit 7 (read only): the pressure part on a stiff floor too (4.1)
B_FIRED, B_OUT, B_STIFF = 8, 16, 32  # a row's bits
SHIFT = 4                            # counts a reading moves with no change of the push (k to n)


class Track:
    """What one key does: straight lines between (ms, counts over rest)."""

    def __init__(self):
        self.pts = [(0.0, 0.0)]
        self.i = 0

    @property
    def end(self):
        return self.pts[-1][0]

    def to(self, counts, ms):
        self.pts.append((self.end + ms, float(counts)))
        return self

    def stay(self, ms):
        return self.to(self.pts[-1][1], ms)

    def lift(self, counts, ms, piece=0.25):
        """Up to `counts` in `ms` from rest: slowly at first, as a stem does
        that a finger lets up (the way goes with the square of the time), in
        straight pieces of a quarter millisecond"""
        a, n = self.pts[-1][1], max(1, round(ms / piece))
        for i in range(1, n + 1):
            self.to(a + (counts - a) * (i / n) ** 2, ms / n)
        return self

    def at(self, t):
        p = self.pts
        if t <= p[0][0]:
            return p[0][1]
        while self.i + 2 < len(p) and p[self.i + 1][0] < t:
            self.i += 1
        (t0, a), (t1, b) = p[self.i], p[self.i + 1]
        return b if t >= t1 else a + (b - a) * (t - t0) / (t1 - t0)


def tap(seat, q, d, hold=HOLD, lead=0.0, lift=0.0):
    """One tap; .drain and .rise: when the push starts to go, when the stem
    starts to rise. lift: the stem comes up from rest and takes this many ms
    for the whole travel (0: at full speed from the first instant, RISE ms)"""
    t = Track().stay(lead).to(seat, DOWN).to(seat + q, PUSH).stay(hold)
    t.start, t.drain = lead, t.end
    t.to(seat, d)
    t.rise = t.end
    return (t.lift(0, lift) if lift else t.to(0, RISE)).stay(UP)


class Player:
    """Plays tracks into the driver, a reading a key every dt_us, and writes
    down when a key's answer changes"""

    def __init__(self, drv, sigma=1.0, seed=40):
        self.drv, self.sigma = drv, sigma
        self.rng = random.Random(seed)
        # (a table of the noise: one draw a scan, not one a key)
        self.table = [round(self.rng.gauss(0, sigma)) for _ in range(4096 + drv.nkeys)] if sigma else None
        self.was = [False] * drv.nkeys
        self.frames = 0

    def snap(self):
        return self.drv.snap(), self.rng.getstate(), list(self.was), self.frames

    def back(self, s):
        self.drv.back(s[0])
        self.rng.setstate(s[1])
        self.was = list(s[2])
        self.frames = s[3]

    def wait(self, ms):
        """Nothing moves (always in the same pieces, so two plays stay scan for scan)"""
        for _ in range(round(ms / 50)):
            self.play(ms=50)

    def play(self, tracks=None, ms=None, each=None):
        """-> {key: [(ms from the start of this piece, True = went down)]}.
        each(ms): called after every reading (a command takes no time here)"""
        tracks = tracks or {}
        for t in tracks.values():
            t.i = 0
        ms = max([ms or 0.0] + [t.end for t in tracks.values()])
        dt = self.drv.dt_us / 1000
        ev = {k: [] for k in tracks}
        nk, rng, drv, was = self.drv.nkeys, self.rng, self.drv, self.was
        for i in range(1, round(ms / dt) + 1):
            t = i * dt
            if self.table:
                o = rng.randrange(4096)
                over = self.table[o:o + nk]
            else:
                over = [0] * nk
            for k, tr in tracks.items():
                over[k] = round(tr.at(t) + (rng.gauss(0, self.sigma) if self.sigma else 0))
            drv.frame(over)
            self.frames += 1
            for k in tracks:
                p = drv.pressed(k)
                if p != was[k]:
                    was[k] = p
                    ev[k].append((round(t, 3), p))
            if each:
                each(t)
        return ev


def watchdog(progress, seconds=120):
    """Ends the test when progress() (the scans done) stands still: the
    emulator runs without an instruction limit, a firmware that hangs would
    hang the test"""
    def watch():
        last = None
        while True:
            time.sleep(seconds)
            if progress() == last:
                print(f"FAIL the firmware hangs: no scan finished in {seconds} s", flush=True)
                os._exit(2)
            last = progress()
    threading.Thread(target=watch, daemon=True).start()


def read(tr, ev):
    """A tap's answer: press = ms from the finger's start to "down", letgo =
    ms from the start of the rise to "up" (under 0: during the drain), n =
    changes in all (2: down once, up once)"""
    downs = [t for t, p in ev if p]
    ups = [t for t, p in ev if not p]
    return dict(press=round(downs[0] - tr.start, 3) if downs else None,
                letgo=round(ups[0] - tr.rise, 3) if ups else None, n=len(ev), ev=ev)


def three(xs):
    return f"{statistics.mean(xs):+.2f} ms ({min(xs):+.2f} to {max(xs):+.2f})" if xs else "none"


class Rows:
    """0xBF READ: every slot's row"""

    # (sway: byte 15, always 0 in 4.0)
    FIELDS = ("seat spread squash noise lead score step seats flags clean odd wrongs trim key1 sway state bits").split()

    def __init__(self, drv, first=None):
        self.rows = []
        at = 0
        while True:
            r = first if first is not None and at == 0 else drv.cmd([RTP, READ, at])
            assert r[0] == RTP, "0xBF READ refused"
            self.slots, self.opts, n = r[1], r[2], r[3]
            assert n == 18, f"row length {n}"
            for j in range(3):
                if at + j < self.slots:
                    v = struct.unpack("<HBBBBBBBBBBBbBBBB", bytes(r[4 + j * n:4 + (j + 1) * n]))
                    self.rows.append(dict(zip(self.FIELDS, v)))
            at += 3
            if at >= self.slots:
                break

    def key(self, k):
        return next((r for r in self.rows if r["key1"] == k + 1), None)

    def keys(self):
        return sorted(r["key1"] - 1 for r in self.rows if r["key1"])


def stiff(r):
    """The brief's "floor too stiff for the pressure part" (rtp_stiff)"""
    q = max(8, min(32, r["noise"]))
    return r["seats"] >= 16 and r["squash"] * 16 < 6 * q + r["spread"] * 16


def run(drv, quick=False):
    """Everything; -> the number of checks that failed"""
    fails = []
    count = [0]

    def ok(c, what, text):
        count[0] += 1
        print(("ok   " if c else "FAIL ") + f"({what}) {text}", flush=True)
        if not c:
            fails.append(what)
        return c

    S, dt = drv.seat, drv.dt_us / 1000
    N_LEARN, N_GAIN, N_OPT, N_BASE = 14, (8 if quick else 20), (4 if quick else 6), 3
    p = Player(drv)

    def keys_get(k):
        r = drv.cmd([GET_KEYS, 0, k])
        assert r[0] == GET_KEYS
        return list(r[1:7])

    def flag(keys, on):
        """The Rapid Trigger + flag of some keys, the program's way: read the
        key's six bytes, change bit 3, write them back"""
        for k in keys:
            b = keys_get(k)
            b[0] = (b[0] | F_RTP) if on else (b[0] & ~F_RTP)
            assert drv.cmd([SET_KEYS, 0, k, 1, *b])[0] == SET_KEYS
            assert bool(keys_get(k)[0] & F_RTP) == on, "the flag did not stick"

    def act_get(k):
        r = drv.cmd([GET_ACT, 0, k])
        assert r[0] == GET_ACT
        return list(r[1:5])

    def act_set(k, point, down, up, cont=0):
        assert drv.cmd([SET_ACT, 0, k, 1, point, down, up, cont])[0] == SET_ACT
        assert act_get(k) == [point, down, up, cont]

    # --- The firmware says it has it ------------------------------------
    info = drv.cmd([INFO])
    first = Rows(drv)
    # (4.1: options bit 7 says the image has the pressure part on a stiff
    # floor; a build may leave it out, SOUL_RTP_STIFF 0 in its keyboard.json)
    has_stiff = getattr(drv, "stiff", True)
    ok(info[0] == INFO and info[30] == 1 and info[31] == drv.slots and first.slots == drv.slots
       and first.opts == (HAS_STIFF if has_stiff else 0) and not first.keys(),
       "0", f"INFO [30] = {info[30]}, [31] = {info[31]} slots; 0xBF READ: {first.slots} slots, "
            f"options {first.opts:#x} (bit 7, the pressure part on a stiff floor too: "
            f"{'set' if has_stiff else 'clear'} as this build says), rows of 18, every slot free")

    # --- The keys: K plain Rapid Trigger 0.1 mm, KI as the firmware comes
    # (Intent Trigger and its own Rapid Trigger), KP no Rapid Trigger; eight
    # more, lower than K, for the ninth-key check -------------------------
    K, KI, KP = drv.K, drv.KI, drv.KP
    was_k, was_act = keys_get(KI), act_get(KI)
    point = act_get(K)[0]
    act_set(K, point, RT_01MM, RT_01MM)
    assert drv.cmd([SET_KEYS, 0, K, 1, F_PRINT, *keys_get(K)[1:]])[0] == SET_KEYS
    act_set(KP, point, 0, 0)
    assert drv.cmd([SET_KEYS, 0, KP, 1, F_PRINT, *keys_get(KP)[1:]])[0] == SET_KEYS
    print(f"     {drv.name}: a reading of a key every {drv.dt_us} us, seat {S} counts over rest, "
          f"noise 1 count. Key {K}: Rapid Trigger 0.1 mm ({RT_01MM}/{RT_01MM} units), point {point}; "
          f"key {KI}: as it comes (flags {was_k[0]:#x}, actuation {was_act}); key {KP}: no Rapid Trigger")

    def teach_bottom(q):
        """The keys have been played before: the bottom of their travel is
        learned (the usual calibration, nothing to do with this feature)"""
        for _ in range(10):
            p.play({K: tap(S, q, 15), KI: tap(S, q, 15, lead=30), KP: tap(S, q, 15, lead=60)})
        p.wait(100)

    start = p.snap()
    teach_bottom(16)
    P0 = p.snap()

    # --- The long play: once without the flag, once with ------------------
    def long_play(flagged):
        """-> lists of taps by part, saved states, what 0xBF said"""
        out = dict(rows=[], snap={}, notes={})
        p.back(P0)
        if flagged:
            flag([K], True)
        # (the keys are looked up four times a second)
        took = None
        for i in range(8):
            p.play(ms=50)
            if flagged and took is None and Rows(drv).key(K):
                took = 50 * (i + 1)
        out["took"] = took

        def taps(n, q, d, name, hold=HOLD):
            res = []
            for _ in range(n):
                tr = tap(S, q, d, hold)
                res.append(read(tr, p.play({K: tr})[K]))
                if flagged:
                    out["rows"].append((name, Rows(drv).key(K)))
                    r = out["rows"][-1][1]
                    if r and r["score"] == 16 and "s16" not in out["snap"]:
                        out["snap"]["s16"] = p.snap()
            out[name] = res
            return res

        taps(N_LEARN, 16, 15, "learn")
        out["snap"]["learned"] = p.snap()
        taps(N_GAIN, 16, 15, "d15")
        taps(N_GAIN, 16, 8, "d8")
        out["snap"]["full"] = p.snap()
        # (f) rule 2 off in the options, and on again
        if flagged:
            r = drv.cmd([RTP, SET, 1])
            out["notes"]["set1"] = (r[0], r[2])
            out["notes"]["bad"] = (drv.cmd([RTP, SET, 2])[0], drv.cmd([RTP, 3, 0])[0],
                                   drv.cmd([RTP, SET, 1 | HAS_STIFF])[0])
        p.wait(300)
        taps(N_OPT, 16, 15, "floor_only")
        if flagged:
            r = drv.cmd([RTP, SET, 0])
            out["notes"]["set0"] = (r[0], r[2])
            out["notes"]["after_bad"] = (drv.cmd([RTP, SET, HAS_STIFF])[0] == RTP) * 0x100 | Rows(drv).opts
        p.wait(300)
        taps(N_OPT, 16, 15, "both_again")
        # (h) the key at work: a tap that never reaches the floor, a hold in
        # mid-air, a held key that comes up 40 % of the way and goes down
        # again (Rapid Trigger lets go and presses again), a short tap on
        # the floor whose push goes quickly, and the taps after that one
        work = []
        tr = Track().to(S * 0.5, 5).stay(30).to(0, 6).stay(60)
        tr.start, tr.rise = 0, 35
        work.append(("a tap half way down", "same", read(tr, p.play({K: tr})[K]), tr))
        tr = Track().to(S * 0.6, 6).stay(250).to(0, 7).stay(60)
        tr.start, tr.rise = 0, 256
        work.append(("held 0.25 s at 60 % of the travel", "same", read(tr, p.play({K: tr})[K]), tr))
        tr = Track().to(S, DOWN).to(S + 16, PUSH).stay(200)
        tr.start, tr.drain = 0, tr.end
        tr.to(S, 15)
        tr.rise = tr.end
        tr.to(S * 0.6, 4).stay(40)
        tr.again = tr.end
        tr.to(S, 4).to(S + 16, PUSH).stay(200)
        tr.drain2 = tr.end
        tr.to(S, 15)
        tr.rise2 = tr.end
        tr.to(0, RISE).stay(UP)
        work.append(("held, up 40 % of the way, down again, held, let go", "again", read(tr, p.play({K: tr})[K]), tr))
        tr = tap(S, 16, 6, hold=60)
        work.append(("a short tap on the floor (60 ms, the push gone in 6 ms)", "sooner",
                     read(tr, p.play({K: tr})[K]), tr))
        taps(3, 16, 15, "after_quick")
        # Not in the list of checks, said for what they are: the stem comes
        # off the floor a little and quickly, stays there, goes back; and
        # check_209_hold_emu.py's "easing off at the bottom" (40 counts up
        # and down again, a millisecond each way, 20 times)
        tr = Track().to(S, DOWN).to(S + 16, PUSH).stay(200).to(S - 40, 4).stay(150).to(S, 3).to(S + 16, 2).stay(100)
        tr.to(S, 15).to(0, RISE).stay(UP)
        tr.start, tr.rise = 0, 210
        work.append(("hover", "note", read(tr, p.play({K: tr})[K]), tr))
        tr = Track().to(S, DOWN).to(S + 16, PUSH).stay(200)
        for _ in range(20):
            tr.to(S - 24, 1).to(S + 16, 1)
        tr.stay(100).to(S, 15).to(0, RISE).stay(UP)
        tr.start, tr.rise = 0, 210
        work.append(("wobble", "note", read(tr, p.play({K: tr})[K]), tr))
        if flagged:
            out["notes"]["after_work"] = Rows(drv).key(K)
        out["work"] = work
        # (g) forget this key: it learns again
        if flagged:
            before = Rows(drv).key(K)
            r = Rows(drv, drv.cmd([RTP, FORGET, K]))
            out["notes"]["forget"] = (before, r.key(K))
        taps(N_LEARN, 16, 15, "again")
        # ... and every key
        if flagged:
            before = Rows(drv).key(K)
            r = Rows(drv, drv.cmd([RTP, FORGET, 255]))
            out["notes"]["forget_all"] = (before, r.key(K))
        taps(2, 16, 15, "after_all")
        # (h) the flag taken off again
        if flagged:
            flag([K], False)
        p.wait(400)
        if flagged:
            out["notes"]["unflagged"] = Rows(drv).keys()
        taps(N_BASE, 16, 15, "off_again")
        return out

    base = long_play(False)
    with_ = long_play(True)
    names = ("learn", "d15", "d8", "floor_only", "both_again", "after_quick", "again", "after_all", "off_again")

    def pairs(name):
        return list(zip(base[name], with_[name]))

    def gains(name, frm=0):
        return [round(b["letgo"] - w["letgo"], 3) for b, w in pairs(name)[frm:]]

    # (a) no flag: the same as before any flag was set
    b_all = [t for n in names for t in base[n]]
    ok(all(t["n"] == 2 for t in b_all), "a",
       f"flag off, {len(b_all)} taps: down once, up once each; down {three([t['press'] for t in base['learn']])} "
       f"after the finger starts, up {three([t['letgo'] for t in base['d15']])} after the key starts to rise "
       f"(drain 15 ms; {three([t['letgo'] for t in base['d8']])} with 8 ms)")
    # a flag set and taken off again before the taps, and a flag on another
    # key: this key's answers are the same to the scan
    p.back(P0)
    flag([K], True)
    p.wait(300)
    had = Rows(drv).keys()
    flag([K], False)
    flag([KI], True)
    p.wait(100)
    other = []
    for _ in range(8):
        tr = tap(S, 16, 15)
        other.append(read(tr, p.play({K: tr})[K]))
    same = [(a["ev"], b["ev"]) for a, b in zip(base["learn"], other) if a["ev"] != b["ev"]]
    ok(not same and had == [K] and Rows(drv).keys() == [KI], "a",
       f"flag set on key {K} and taken off again, and a flag on another key ({KI}): {len(other)} taps of "
       f"key {K} change at the same scans as with no flag ever set ({len(same)} differ)")
    ok(not [1 for b, w in pairs("off_again") if b["ev"] != w["ev"]] and with_["notes"]["unflagged"] == [], "a",
       f"after all of the play below (learned, forgotten, options changed), flag off again: "
       f"{len(base['off_again'])} taps change at the same scans as with no flag ever set; its slot is free again")

    # (b) the first taps with the flag: never later, nothing taken back
    rows = with_["rows"]
    learned_at = next((i + 1 for i, (n, r) in enumerate(rows) if r and r["flags"] & 1), None)
    firsts = pairs("learn")[:learned_at or N_LEARN]
    late = [(b["letgo"], w["letgo"]) for n in names for b, w in pairs(n) if w["letgo"] is None or w["letgo"] > b["letgo"]]
    moved = [(b["press"], w["press"]) for n in names for b, w in pairs(n) if w["press"] != b["press"]]
    ok(with_["took"] is not None and with_["took"] <= 300, "b",
       f"the flagged key has its slot {with_['took']} ms after the flag was written")
    ok(not late and not moved, "b",
       f"flag on, all {sum(len(with_[n]) for n in names)} taps of the play: no let-go later than without the "
       f"flag ({len(late)} later), every press at the same scan ({len(moved)} moved)")
    back = [w["n"] for n in names for w in with_[n] if w["n"] != 2]
    wrongs = max((r["wrongs"] for n, r in rows if r), default=0)
    ok(not back and wrongs == 0, "b",
       f"nothing taken back: every tap down once and up once ({len(back)} not), 0xBF wrongs {wrongs}; "
       f"the first {len(firsts)} taps (still learning) let go {three(gains('learn')[:len(firsts)])} "
       f"before the usual rules")

    # (c) learned: the pressure let-go comes during the drain
    r_learn = rows[N_LEARN - 1][1]
    ok(learned_at is not None and learned_at <= N_LEARN and r_learn["score"] >= 12 and r_learn["flags"] & 1, "c",
       f"Q 16: 0xBF says rule 2 is on after {learned_at} taps (after {N_LEARN}: score {r_learn['score']}, "
       f"flags {r_learn['flags']:#x}, seats {r_learn['seats']}, step {r_learn['step']})")
    rest = drv.rest(K)
    for name, d in (("d15", 15), ("d8", 8)):
        g = gains(name)
        at = [100 * (d + w["letgo"]) / d for w in with_[name]]
        inside = [w for w in with_[name] if -d < w["letgo"] < 0]
        # Drain 15 ms: earlier than without the flag every time, "during the
        # drain" for most (said how many), and by a good part of the drain on
        # average. Drain 8 ms is 2 counts a ms, the rule's own limit for
        # "quiet" (RTP_SLOW): it leaves some of those to rule 1 or to the
        # usual rules, so there: none later, half of them in the drain
        strict = d >= 15
        ok(all(x > 0 if strict else x >= 0 for x in g) and len(inside) >= (0.75 if strict else 0.5) * len(g)
           and statistics.mean(g) >= 0.25 * d, "c",
           f"drain {d} ms, {len(g)} taps: {statistics.mean(g):.2f} ms earlier than the usual rules (least "
           f"{min(g):.2f}, most {max(g):.2f}); {len(inside)} of {len(g)} let go during the drain, "
           f"{statistics.mean(at):.0f} % of the way through it ({min(at):.0f} to {max(at):.0f} %), "
           f"{three([w['letgo'] for w in with_[name]])} from the start of the rise")
        r = [r for n_, r in rows if n_ == name][-1]
        # (what it learned is said, with wide limits: see the note on the seat
        # in the report of this check)
        ok(abs(r["seat"] / 16 - rest - S) <= 6 and 16 - 6 <= r["squash"] <= 16 + 2, "c",
           f"what the key has learned after the taps with drain {d}: seat {r['seat'] / 16 - rest:.1f} counts over "
           f"rest (played {S}), squash {r['squash']} (played 16), noise {r['noise'] / 16:.2f} counts, spread "
           f"{r['spread'] / 2} counts, lead {r['lead'] / 4} ms, score {r['score']}, step {r['step']}")

    # (f) options bit 0: off the floor only
    n = with_["notes"]
    g1, g2 = gains("floor_only"), gains("both_again")
    ok(n["set1"] == (RTP, 1 | first.opts) and n["set0"] == (RTP, first.opts) and n["bad"][0] != RTP
       and n["bad"][1] != RTP and n["bad"][2] != RTP and n["after_bad"] == first.opts, "f",
       f"0xBF SET 1 and SET 0 are taken and answered with the option (bit 7 stays as it is: {n['set1'][1]:#x}, "
       f"{n['set0'][1]:#x}); SET 2 (a bit that is not there), SET 0x80 and SET 0x81 (bit 7 is not to be set) and "
       f"op 3 are refused and change nothing")
    ok(all(w["letgo"] >= 0 for w in with_["floor_only"]) and all(x >= 0 for x in g1), "f",
       f"options bit 0 set: no let-go during the drain in {len(g1)} taps; rule 1 alone lets go "
       f"{three(g1)} before the usual rules")
    ok(all(w["letgo"] < 0 for w in with_["both_again"]), "f",
       f"options bit 0 cleared: let-go during the drain again, {statistics.mean(g2):.2f} ms earlier "
       f"(least {min(g2):.2f}) in {len(g2)} taps")

    # (g) forget
    b4, after = n["forget"]
    relearn = [r for nm, r in rows if nm == "again"]
    again_at = next((i + 1 for i, r in enumerate(relearn) if r["flags"] & 1), None)
    ok(b4["seat"] and b4["flags"] & 1 and after and after["seat"] == 0 and after["score"] == 0 and after["flags"] == 0
       and after["seats"] == 0 and after["squash"] == 0 and after["wrongs"] == 0 and after["step"] == 2, "g",
       f"FORGET key {K}: score {b4['score']} / seat {b4['seat'] / 16:.0f} / seats {b4['seats']} -> "
       f"score {after['score']} / seat {after['seat']} / seats {after['seats']}, step {after['step']}, "
       f"the slot stays the key's")
    g = gains("again")
    ok(again_at is not None and again_at <= N_LEARN and all(x >= 0 for x in g)
       and all(w["letgo"] < 0 for w in with_["again"][again_at:]), "g",
       f"it learns again: rule 2 on after {again_at} taps; before that the let-go is "
       f"{three(g[:again_at or 0])} before the usual rules, after it {three(g[again_at or 0:])}")
    b4, after = n["forget_all"]
    ok(b4["flags"] & 1 and after["seat"] == 0 and after["score"] == 0 and after["flags"] == 0, "g",
       f"FORGET 255 (every key): score {b4['score']} -> {after['score']}, seat {after['seat']}; the "
       f"2 taps after it let go {three(gains('after_all'))} before the usual rules")

    # (h) the key at work
    def show(ev):
        return " ".join(f"{'+' if x else '-'}{t:.2f}" for t, x in ev)

    for (what, kind, b, tr), (_, _, w, _) in zip(base["work"], with_["work"]):
        be, we = b["ev"], w["ev"]
        if kind == "same":
            ok(be == we and b["n"] == 2, "h",
               f"{what}: down and up at the same scans as without the flag ({show(we)})")
        elif kind == "sooner":
            ok(b["n"] == w["n"] == 2 and b["press"] == w["press"] and w["letgo"] <= b["letgo"], "h",
               f"{what}: down at the same scan, up {b['letgo'] - w['letgo']:.2f} ms earlier "
               f"(without the flag {show(be)}, with {show(we)})")
            g = gains("after_quick")
            r = [r for n_, r in rows if n_ == "after_quick"]
            print(f"     (h) the 3 taps after that one (drain 15 ms again) let go {', '.join(f'{x:.2f}' for x in g)} ms "
                  f"before the usual rules; the key's seat then reads "
                  f"{', '.join(f'{x['seat'] / 16 - rest - S:+.1f}' for x in r)} counts off the played one, spread "
                  f"{', '.join(str(x['spread'] / 2) for x in r)}, squash {', '.join(str(x['squash']) for x in r)}")
        elif kind == "again":
            good = len(be) == len(we) == 4 and [x[1] for x in we] == [True, False, True, False] \
                and we[0] == be[0] and we[2] == be[2] and we[1][0] < be[1][0] and we[3][0] < be[3][0]
            ok(good, "h",
               f"{what} (rise at {tr.rise:.0f} ms, down again from {tr.again:.0f}, second rise at {tr.rise2:.0f}): "
               f"without the flag {show(be)}; with it {show(we)}" +
               (f": both presses at the same scan, both let-gos earlier ({be[1][0] - we[1][0]:.2f} and "
                f"{be[3][0] - we[3][0]:.2f} ms)" if good else ""))
        elif what == "hover":
            up = sum(b_[0] - a_[0] for a_, b_ in zip(we[1::2], we[2::2]))
            ok(we and we[-1][1] is False and len(we) % 2 == 0 and we[-1][0] <= be[-1][0], "h",
               f"note, not one of the checks: held on the floor, then the stem comes up 40 counts in 4 ms "
               f"(at {tr.rise:.0f} ms), stays there 150 ms and goes back down. Without the flag {show(be)} "
               f"(the hold guard keeps it down); with it {show(we)}: up for {up:.1f} ms of the hover")
        else:
            up = sum(b_[0] - a_[0] for a_, b_ in zip(we[1::2], we[2::2]))
            r = n.get("after_work") if (n := with_["notes"]) else None
            ok(we and we[-1][1] is False and len(we) % 2 == 0 and we[-1][0] <= be[-1][0], "h",
               f"note, not one of the checks: check_209_hold_emu.py's easing off at the bottom (40 counts up "
               f"and down again in 2 ms, 20 times in 40 ms from {tr.rise:.0f} ms). Without the flag {show(be)}; "
               f"with it {len(we)} changes ({(len(we) - 2) // 2} let-gos taken back, up {up:.1f} ms in all): "
               f"{show(we)}; 0xBF after it: wrongs {r['wrongs']}, score {r['score']}, step {r['step']}")

    # (d) a stiff floor: Q 2
    p.back(start)
    teach_bottom(2)
    Ps = p.snap()

    def stiff_play(flagged, q=2, n_=20):
        p.back(Ps)
        if flagged:
            flag([K], True)
        p.wait(400)
        res, rr = [], []
        for _ in range(n_):
            tr = tap(S, q, 15)
            res.append(read(tr, p.play({K: tr})[K]))
            if flagged:
                rr.append(Rows(drv).key(K))
        return res, rr

    sb, _ = stiff_play(False)
    sw, sr = stiff_play(True)
    g = [round(b["letgo"] - w["letgo"], 3) for b, w in zip(sb, sw)]
    on = [i for i, r in enumerate(sr) if r["flags"] & 1 or r["score"] >= 12]
    fired = [i for i, w in enumerate(sw) if w["letgo"] is None or w["letgo"] < 0]
    last = sr[-1]
    # (4.1 looks at this floor too, the stiff way. A stem that is at full
    # speed in its first instant leaves it little: where a held key is read
    # all the time, under 1 ms, too little to count, and the pressure part
    # stays in shadow as in 4.0. Where it is read once a scan the calls can
    # lead by 1 ms and it comes on. Either way: one press and one let-go a
    # tap, none later, nothing taken back. The finger's lift: (k) below)
    ok(all(x >= 0 for x in g) and all(w["n"] == 2 for w in sw) and last["wrongs"] == 0
       and [w["press"] for w in sw] == [b["press"] for b in sb], "d",
       f"Q 2, the stem at full speed from the first instant, {len(sw)} taps: one press and one let-go each, none "
       f"later than without the flag, nothing taken back; rule 2 "
       f"{'on from tap ' + str(on[0] + 1) if on else 'never on'} (score at most {max(r['score'] for r in sr)}), "
       f"{len(fired)} let go during the drain; "
       f"learned squash {last['squash']}, noise {last['noise'] / 16:.2f}, seats {last['seats']}, "
       f"spread {last['spread'] / 2}")
    ok(stiff(last), "d", f"after {last['seats']} let-gos the row reads as \"floor too stiff\" by the brief's rule "
                         f"(squash {last['squash']} * 16 < 6 * {max(8, min(32, last['noise']))} + {last['spread']} * 16)")
    print(f"     (d) what rule 1 gains there: let-go {three(g[4:])} before the usual rules from the 5th tap on "
          f"(usual rules: {three([b['letgo'] for b in sb])} after the rise starts; with the flag "
          f"{three([w['letgo'] for w in sw[4:]])})")

    # --- 4.1: a floor that gives too little, and a finger's lift ----------
    def row_of(k):
        """Key k's row, one command when it has the first slots"""
        r = drv.cmd([RTP, READ, 0])
        for j in range(3):
            v = struct.unpack("<HBBBBBBBBBBBbBBBB", bytes(r[4 + j * 18:22 + j * 18]))
            if v[13] == k + 1:
                return dict(zip(Rows.FIELDS, v))
        return Rows(drv).key(k)

    def lifted(q, most, n_on=16, n_most=60):
        """The same taps three times from one state: no flag, the flag, the
        flag with "off the floor only". Until the pressure part is on, and
        n_on taps more (never more than n_most) -> what each showed"""
        p.back(start)
        teach_bottom(q)
        P1 = p.snap()

        def play(flagged, opt, n_):
            p.back(P1)
            if flagged:
                flag([K], True)
                if opt:
                    assert drv.cmd([RTP, SET, opt])[0] == RTP
            p.wait(400)
            res, rr, snaps = [], [], {}
            for i in range(n_ or n_most):
                tr = tap(S, q, 15, lift=LIFT)
                res.append(read(tr, p.play({K: tr})[K]))
                if flagged:
                    rr.append(row_of(K))
                    on_ = [j for j, r in enumerate(rr) if r["flags"] & 1]
                    if not n_ and on_ and i + 1 >= on_[0] + 1 + n_on:
                        break
            return res, rr, p.snap()

        w, rr, full = play(True, 0, 0)
        b, _, plain = play(False, 0, len(w))
        f, fr, _ = play(True, 1, len(w))
        return dict(q=q, base=b, with_=w, rows=rr, floor=f, full=full, plain=plain, most=most,
                    on=next((i + 1 for i, r in enumerate(rr) if r["flags"] & 1), None))

    def gain_of(a, b_):
        return [round(x["letgo"] - y["letgo"], 3) for x, y in zip(a, b_)]

    def lifted_checks(L, what, letter, must_on):
        b, w, f, rr, on = L["base"], L["with_"], L["floor"], L["rows"], L["on"]
        last = rr[-1]
        if must_on:
            ok(on is not None and on <= L["most"], letter,
               f"{what}, the stem up from rest in {LIFT:.0f} ms: 0xBF says the pressure part is on after {on} taps "
               f"(at most {L['most']}); after {len(w)}: score {last['score']}, flags {last['flags']:#x}, seats "
               f"{last['seats']}, squash {last['squash']}, noise {last['noise'] / 16:.2f}, sway "
               f"{last['sway'] / 64:.2f}, spread {last['spread'] / 2}, lead {last['lead'] / 4} ms, step {last['step']}")
        g, gf = gain_of(b, w), gain_of(b, f)
        late = [(x["letgo"], y["letgo"]) for x, y in zip(b, w) if y["letgo"] is None or y["letgo"] > x["letgo"]]
        moved = [1 for x, y in zip(b, w) if x["press"] != y["press"]]
        back = [y["n"] for y in w if y["n"] != 2]
        ok(not late and not moved and not back and max(r["wrongs"] for r in rr) == 0
           and all(x["n"] == 2 for x in b), letter,
           f"{what}, all {len(w)} taps: no let-go later than without the flag ({len(late)} later), every press at "
           f"the same scan ({len(moved)} moved), nothing taken back ({len(back)} taps not down once and up once, "
           f"0xBF wrongs {max(r['wrongs'] for r in rr)})")
        usual = three([x["letgo"] for x in b])
        if on is None:
            print(f"     ({letter}) {what}: the pressure part is not on after {len(w)} taps (score "
                  f"{last['score']}); the let-go is {three(g[4:])} before the usual rules from the 5th tap on, "
                  f"with \"off the floor only\" {three(gf[4:])} (the usual rules: {usual} after the rise starts)")
            return
        more = [round(x - y, 3) for x, y in zip(g[on:], gf[on:])]
        text = (f"{what}, the {len(g) - on} taps once it is on: let go {statistics.mean(g[on:]):.2f} ms before the "
                f"usual rules (least {min(g[on:]):.2f}, most {max(g[on:]):.2f}; the usual rules: {usual} after the "
                f"rise starts); with \"off the floor only\" the same taps let go {statistics.mean(gf[on:]):.2f} ms "
                f"before them: the pressure part adds {statistics.mean(more):.2f} ms (least {min(more):.2f}, "
                f"most {max(more):.2f})")
        if must_on:
            # (what 4.0 did here is the "off the floor only" column: the
            # pressure part must add to it, and never take from it)
            ok(min(g[on:]) > 0 and statistics.mean(more) >= 1.0 and min(more) >= 0, letter, text)
        else:
            print(f"     ({letter}) {what}: the pressure part is on after {on} taps. " + text)
            ok(min(g[on:]) >= 0 and min(more) >= 0, letter,
               f"{what}, once it is on: never later than \"off the floor only\" either (least {min(more):+.2f} ms)")
        ok(stiff(last), letter,
           f"{what}: the row still reads as a floor that gives little (squash {last['squash']} * 16 < 6 * "
           f"{max(8, min(32, last['noise']))} + {last['spread']} * 16, seats {last['seats']})")

    def hold_still(L, what, letter, secs):
        """Held on the floor for `secs` with only the noise: no call at all
        (a call that is taken back costs 4 of the score and a step, a
        let-go shows as a change)"""
        p.back(L["full"])
        tr = Track().to(S, DOWN).to(S + L["q"], PUSH).stay(HOLD)
        ev = list(p.play({K: tr})[K])
        r0 = row_of(K)
        tr = Track()
        tr.pts = [(0.0, S + float(L["q"]))]
        tr.stay(secs * 1000.0)
        seen = set()
        ev2 = p.play({K: tr}, each=(lambda t: seen.add(row_of(K)["state"])) if secs <= 1 else None)[K]
        r1 = row_of(K)
        ok(len(ev) == 1 and not ev2 and drv.pressed(K) and (r1["wrongs"], r1["score"], r1["step"], r1["flags"])
           == (r0["wrongs"], r0["score"], r0["step"], r0["flags"]) and r1["state"] == 2, letter,
           f"{what}, held still for {secs} s (noise 1 count): {len(ev2)} changes, 0xBF wrongs {r0['wrongs']} -> "
           f"{r1['wrongs']}, score {r0['score']} -> {r1['score']}, step {r0['step']} -> {r1['step']}, flags "
           f"{r1['flags']:#x}: {'no' if (r1['score'], r1['step']) == (r0['score'], r0['step']) else 'A'} call in "
           f"the whole hold; sway {r1['sway'] / 64:.2f} counts")
        return r1

    def shifts(L, what, letter, n_):
        """Held; every 300 ms the reading falls by SHIFT counts for 120 ms
        with no change of the push. (A shift that this key's sway and step let
        pass is the best answer: then the same with a shift twice as big, until
        one is answered, so that what follows a call is seen)"""
        for by in (SHIFT, 2 * SHIFT, 4 * SHIFT):
            good, went, text = shifts_by(L, what, letter, n_, by)
            if went or by == 4 * SHIFT:
                break
            ok(good, letter, text + "; no call follows a shift this small here: the same, twice as big")
        ok(good and went >= 1, letter, text)

    def shifts_by(L, what, letter, n_, by):
        """-> (as it should be, how many let go, what to say)"""
        def play(snap, flagged):
            p.back(snap)
            tr = Track().to(S, DOWN).to(S + L["q"], PUSH).stay(HOLD)
            ev, res = list(p.play({K: tr})[K]), []
            r_ = row_of(K) if flagged else None
            for _ in range(n_):
                tr = Track()
                tr.pts = [(0.0, S + float(L["q"]))]
                tr.to(S + L["q"] - by, 0.2).stay(120).to(S + L["q"], 0.2).stay(180)
                e = p.play({K: tr})[K]
                r1_ = row_of(K) if flagged else None
                ups = [t for t, x in e if not x]
                downs = [t for t, x in e if x]
                res.append((ups[0] if ups else None, downs[0] - ups[0] if ups and downs else None, len(e), r_, r1_,
                            drv.pressed(K)))
                r_ = r1_
                ev += e
            tr = Track()
            tr.pts = [(0.0, S + float(L["q"]))]
            tr.to(S, 15).lift(0, LIFT).stay(UP)
            ev += p.play({K: tr})[K]
            return res, ev
        res, ev = play(L["full"], True)
        line, good, off_after, went = [], True, None, 0
        for i, (at, up, n_ev, r0, r1, down) in enumerate(res):
            if n_ev:
                # Let go: taken back within the check time (RTP_CHECK_MAX_MS 40, and a level or two),
                # counted, and the key is down again by itself. Only while the pressure part is on
                went += 1
                good &= (bool(r0["flags"] & 1) and up is not None and n_ev == 2 and 0 < up <= 42 and down
                         and (r1["wrongs"], r1["score"], r1["step"]) ==
                         (r0["wrongs"] + 1, max(0, r0["score"] - 4), min(5, r0["step"] + 1)))
                line.append(f"{i + 1}: up {at if at is None else round(at, 2)} ms into it, down again after "
                            f"{up if up is None else round(up, 2)} ms, score {r0['score']} -> {r1['score']}, wrongs "
                            f"{r1['wrongs']}, step {r1['step']}")
            else:
                # (too small a change for this key's noise and step; in shadow it may still be
                # counted against the key. The key stays down)
                good &= down and r1["wrongs"] == r0["wrongs"]
                line.append(f"{i + 1}: stays down, score {r1['score']}")
            if not r1["flags"] & 1 and off_after is None:
                off_after = i + 1
        # (from the most, 24: five let-gos taken back and it is off)
        good &= (went < 5 or off_after is not None) and ev[-1][1] is False and len(ev) == 2 + 2 * went
        text = (f"{what}, held, the reading falls by {by} counts for 120 ms every 300 ms with no change of the push: "
                + "; ".join(line) + f" -> {went} of {n_} let go, each taken back and counted; the pressure part is "
                + (f"off after {off_after} shifts" if off_after else f"still on (score {res[-1][4]['score']}, sway "
                   f"{res[-1][4]['sway'] / 64:.2f} counts)") + "; the key ends up")
        res0, ev0 = play(L["plain"], False)
        ok(len(ev0) == 2, letter, f"{what}, the same shifts of {by} counts without the flag: the key stays down "
                                 f"through all of them ({len(ev0)} changes in the whole press)")
        return good, went, text

    def calls(L, what, letter):
        """The row while a call is being checked: bits bit 5 = the stiff way"""
        p.back(L["full"])
        got = []
        for _ in range(3):
            tr = tap(S, L["q"], 15, lift=LIFT)
            seen = []
            p.play({K: tr}, each=lambda t: seen.append((t, row_of(K))) if tr.drain - 1 <= t <= tr.rise + LIFT else None)
            fired = [(t, r) for t, r in seen if r["bits"] & B_FIRED]
            got.append(fired)
        first_ = [(f[0][0], f[0][1]) for f in got if f]
        ok(len(first_) == 3 and all(r["bits"] & B_STIFF and r["bits"] & B_OUT and r["state"] in (3, 4) for _, r in first_)
           and all(r["bits"] & B_STIFF for f in got for _, r in f), letter,
           f"{what}, 3 taps with the row read after every reading from the drain on: the call shows as state "
           f"{[r['state'] for _, r in first_]}, bits {[hex(r['bits']) for _, r in first_]} (bit 5: the stiff way, bit 4: "
           f"let go by Rapid Trigger +), and bit 5 stays set for all {sum(len(f) for f in got)} rows of the calls")

    if has_stiff:
        # (k) a floor that gives 2 counts
        L2 = lifted(2, most=24)
        lifted_checks(L2, "Q 2", "k", True)
        if L2["on"]:
            r = hold_still(L2, "Q 2", "m", 20)
            # (o) the row: how far the patient mean wanders in a hold. One count of noise a reading and a
            # level of 1.024 ms / dt readings: 64 * 0.36 / sqrt(readings), in 1/64 of a count
            want = 64 * 0.36 / max(1.0, 1.024 / dt) ** 0.5
            ok(r["sway"] and want / 2.5 <= r["sway"] <= max(2.5 * want, 16), "o",
               f"the row's byte 15 (sway) reads {r['sway']} = {r['sway'] / 64:.2f} counts after that hold; noise of "
               f"1 count a reading, a reading every {drv.dt_us} us: about {want:.0f} (taken as within "
               f"{want / 2.5:.0f} .. {max(2.5 * want, 16):.0f}); the short mean (noise) reads {r['noise']}")
            calls(L2, "Q 2", "o")
            shifts(L2, "Q 2", "n", 8)
        # (l) a floor that gives nothing
        L0 = lifted(0, most=None)
        lifted_checks(L0, "Q 0", "l", False)
        hold_still(L0, "Q 0", "m", 20)
        if L0["on"]:
            shifts(L0, "Q 0", "n", 8)
        # (o) a floor that gives enough is not called the stiff way
        p.back(with_["snap"]["full"])
        tr, seen = tap(S, 16, 15), []
        p.play({K: tr}, each=lambda t: seen.append(row_of(K)) if tr.drain <= t <= tr.rise + RISE else None)
        fired = [r for r in seen if r["bits"] & B_FIRED]
        ok(fired and not any(r["bits"] & B_STIFF for r in fired) and fired[0]["bits"] & B_OUT, "o",
           f"Q 16 (a floor that gives enough): the call shows with bits {fired[0]['bits'] if fired else 0:#x}, bit 5 "
           f"clear in all {len(fired)} rows of it")
    else:
        print("     (k) to (o): NOT RUN, this build leaves the pressure part on a stiff floor out (options bit 7 clear)")

    # (e) dips: the push goes and comes straight back, the key never rises
    def dips(snap, n_dips, flagged):
        """-> [(ms up, row after)] per dip, the events of the whole press"""
        p.back(snap)
        res = []
        tr = Track().to(S, DOWN).to(S + 16, PUSH).stay(HOLD)
        ev = list(p.play({K: tr})[K])
        t_at = tr.end
        for _ in range(n_dips):
            tr = Track()
            tr.pts = [(0.0, S + 16.0)]
            tr.to(S, 15).to(S + 16, 5).stay(HOLD)
            e = p.play({K: tr})[K]
            r = Rows(drv).key(K) if flagged else None
            ups = [t for t, x in e if not x]
            downs = [t for t, x in e if x]
            res.append((ups[0] if ups else None, downs[0] - ups[0] if ups and downs else None, len(e), r))
            ev += [(t + t_at, x) for t, x in e]
            t_at += tr.end
        tr = Track()
        tr.pts = [(0.0, S + 16.0)]
        tr.to(S, 15).to(0, RISE).stay(UP)
        ev += [(t + t_at, x) for t, x in p.play({K: tr})[K]]
        return res, ev, (Rows(drv).key(K) if flagged else None)

    for name, snap_w, snap_b, n_dips in (("16", with_["snap"].get("s16"), None, 4),
                                         ("the most", with_["snap"]["full"], base["snap"].get("full"), 6)):
        if snap_w is None:
            ok(False, "e", "the score never read 16 while it learned: no state to dip from")
            continue
        p.back(snap_w)
        r0 = Rows(drv).key(K)
        res, ev, end = dips(snap_w, n_dips, True)
        line, good = [], True
        score, wr, step, on = r0["score"], r0["wrongs"], r0["step"], True
        off_after = None
        for i, (at, up, n_ev, r) in enumerate(res):
            if on:
                score, wr, step = max(0, score - 4), wr + 1, min(5, step + 1)
                good &= up is not None and n_ev == 2 and (r["score"], r["wrongs"], r["step"]) == (score, wr, step)
                on = score > 4
                good &= bool(r["flags"] & 1) == on
                if not on:
                    off_after = i + 1
                line.append(f"dip {i + 1}: up {at:.2f} ms into the dip, down again after "
                            f"{up if up is None else round(up, 2)} ms, score {r['score']} wrongs {r['wrongs']} "
                            f"step {r['step']} flags {r['flags']:#x}")
            else:
                # (shadow: it may still count the dip against the key, but the key stays down)
                good &= n_ev == 0 and r["wrongs"] == wr and not r["flags"] & 1
                line.append(f"dip {i + 1}: stays down, score {r['score']} wrongs {r['wrongs']}")
        good &= off_after is not None and ev[-1][1] is False and len(ev) == 2 + 2 * off_after
        ok(good, "e", f"from score {r0['score']} (step {r0['step']}): " + "; ".join(line)
           + f" -> the pressure part is off after {off_after} dips; the key ends up")
    if base["snap"].get("full"):
        res, ev, _ = dips(base["snap"]["full"], 3, False)
        ok(len(ev) == 2, "e", f"the same dips without the flag: the key stays down through all of them "
                              f"({len(ev)} changes in the whole press)")

    # (h) a second key with the flag, both played in turn like A and D; KI is
    # as the firmware comes (Intent Trigger with its own Rapid Trigger). And a
    # key with no Rapid Trigger that has the flag
    def two(flagged, n_=N_LEARN + 4):
        p.back(P0)
        if flagged:
            flag([K, KI, KP], True)
        p.wait(400)
        res = {K: [], KI: [], KP: []}
        for i in range(n_):
            # KI goes down while K's push drains (a change of direction);
            # KP is tapped while K is held
            a, b_, c = tap(S, 16, 15), tap(S, 16, 15, lead=HOLD + 5), tap(S, 16, 15, lead=40, hold=60)
            ev = p.play({K: a, KI: b_, KP: c})
            for k, tr in ((K, a), (KI, b_), (KP, c)):
                res[k].append(read(tr, ev[k]))
        return res, (Rows(drv) if flagged else None)

    tb, _ = two(False)
    tw, rr = two(True)
    for k, what in ((K, "plain Rapid Trigger 0.1 mm"), (KI, "as the firmware comes")):
        g = [round(b["letgo"] - w["letgo"], 3) for b, w in zip(tb[k], tw[k])]
        r = rr.key(k)
        ok(r is not None and r["flags"] & 1 and all(x >= 0 for x in g) and all(x > 0 for x in g[N_LEARN:])
           and all(w["n"] == 2 for w in tw[k]) and [w["press"] for w in tw[k]] == [b["press"] for b in tb[k]], "h",
           f"two flagged keys played in turn, key {k} ({what}): score {r and r['score']}, flags "
           f"{r and r['flags']:#x}; presses at the same scans, no let-go later, the last {len(g) - N_LEARN} "
           f"let go {three(g[N_LEARN:])} before the usual rules (usual: "
           f"{three([b['letgo'] for b in tb[k]])} after the rise starts)")
    r = rr.key(KP)
    ok([b["ev"] for b in tb[KP]] == [w["ev"] for w in tw[KP]] and all(b["n"] == 2 for b in tb[KP])
       and (r is None or (r["seats"] == 0 and r["score"] == 0)), "h",
       f"key {KP}, no Rapid Trigger (rt_down 0), flagged: {len(tw[KP])} taps change at the same scans as "
       f"without the flag" + (f"; its slot has learned nothing (seats {r['seats']})" if r else "; it has no slot"))

    # (i) nine keys flagged: eight slots, the ninth as without the flag
    nine = drv.nine + [K]
    p.back(P0)
    flag(nine, True)
    p.wait(400)
    got = Rows(drv)
    res = []
    for _ in range(N_LEARN):
        tr = tap(S, 16, 15)
        res.append(read(tr, p.play({K: tr})[K]))
    same = [1 for b, w in zip(base["learn"], res) if b["ev"] != w["ev"]]
    want = sorted(nine)[:drv.slots]
    ok(got.keys() == want and Rows(drv).key(K) is None and not same, "i",
       f"{len(nine)} keys flagged ({sorted(nine)}): slots for {got.keys()} (INFO [31] = {info[31]}); "
       f"key {K} has none and its {len(res)} taps change at the same scans as with no flag ({len(same)} differ)")
    if len(nine) > drv.slots:
        flag([want[0]], False)
        p.wait(400)
        got2 = Rows(drv)
        ok(got2.keys() == sorted(nine)[1:drv.slots + 1], "i",
           f"the flag of key {want[0]} taken off: within 0.4 s the slots are {got2.keys()}")

    # (j) the work of a scan: the instructions of matrix_scan for one reading
    # of every key, from the same state with the flag and with it taken off
    def cost(unflag, held, n=40, snap=None, q=16):
        p.back(snap or with_["snap"]["full"])
        if unflag:
            flag([K], False)
        p.wait(400)
        over = [0] * drv.nkeys
        if held:
            p.play({K: Track().to(S, DOWN).to(S + q, PUSH).stay(100)})
            over[K] = S + q
        return drv.count_scans(over, n), drv.pressed(K), bool(Rows(drv).key(K))

    if drv.count_scans([0] * drv.nkeys, 1) is not None:
        idle0, _, s0 = cost(True, False)
        idle1, _, s1 = cost(False, False)
        held0, p0, _ = cost(True, True)
        held1, p1, _ = cost(False, True)
        us = drv.insn_us
        more = held1 - held0
        ok(p0 and p1 and s1 and not s0 and more < 0.02 * held0 + 150 and abs(idle1 - idle0) < 0.01 * idle0 + 40, "j",
           f"instructions of one scan of every key (mean of 40): nothing pressed {idle0:.0f} with no flag, "
           f"{idle1:.0f} with key {K} flagged and learned ({idle1 - idle0:+.0f}); key {K} held on the floor "
           f"{held0:.0f} with no flag, {held1:.0f} with ({more:+.0f} = {more * us:+.2f} us of the processor's "
           f"time, {100 * more * us / drv.scan_us:+.2f} % of a {drv.scan_us} us scan)")
        if has_stiff and L2["on"]:
            # 4.1: the same with the key of the stiff floor (Q 2), its pressure part on
            held0, p0, _ = cost(True, True, snap=L2["full"], q=2)
            held1, p1, s1 = cost(False, True, snap=L2["full"], q=2)
            more = held1 - held0
            ok(p0 and p1 and s1 and more < 0.02 * held0 + 150, "j",
               f"the same with the key of the stiff floor (Q 2, learned): held on the floor {held0:.0f} "
               f"instructions a scan with no flag, {held1:.0f} with ({more:+.0f} = {more * us:+.2f} us, "
               f"{100 * more * us / drv.scan_us:+.2f} % of a {drv.scan_us} us scan)")

    print(f"{count[0] - len(fails)} of {count[0]} checks passed" + (f"; FAILED: {sorted(set(fails))}" if fails else ""))
    return len(fails)
