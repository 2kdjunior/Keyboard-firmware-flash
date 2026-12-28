"""Guards for what round 9 won: the delay, and touches that were not meant, on
the PC's finger model (sa_delay_test.c, sa_brush_test.c, sa_live_test.c). They
fail when a later change makes it clearly worse; the limits are wide, so a
change that only moves the numbers about does not.

    python3 sa_guard.py delay [ml2 | x68l | mad68 | keychron-q1he-ansi]
    python3 sa_guard.py brush [x68l | mad68]
    python3 sa_guard.py live mad68      # no wrong press at rest, held or typing
    python3 sa_guard.py off mad68       # always reading switched off (or ml2)
    python3 sa_guard.py two x68l        # two keys at once, default settings
    python3 sa_guard.py slow x68l       # strokes well under the speed limit
    python3 sa_guard.py noise mad68     # the noise doubles, nobody touches a key
    python3 sa_guard.py fuzz x68l       # random fingers, settings and faults
    python3 sa_guard.py trust mad68     # the wait of a key that is pressed surely
    python3 sa_guard.py sure mad68      # slow, two and noise with every key like that

A change that is meant to give up some delay changes the numbers here and says
why. Better numbers: write them down here too, or the guard is too wide.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = os.environ.get("OUT", "/tmp/sa_guard")

# us after the finger is really there, mean of 60 strokes or more, seed 1, noise 1.5,
# at 50 / 150 / 350 mm/s: (press, let-go, press again;
# a plain key has no press again)
DELAY = {
    "ml2": {
        # (Up to 4.0 these were the means of 60 strokes, a lucky lot: 319 for RT 0.1 mm at
        # 50 mm/s. These are 3.3.0's own over 4,200; 4.0 has the same but for "keen,
        # lowest" at 150 mm/s, 320 in 3.3.0)
        "plain 1.0 mm": ((502, -18), (120, 45), (58, 35)),
        "RT 0.05 mm": ((882, 58, 849), (226, 5, 158), (87, 43, 105)),
        "RT 0.1 mm": ((517, 10, 226), (115, 10, 62), (57, 19, 46)),
        "defaults": ((175, 11, -39), (-9, 15, 40), (795, 22, 37)),
        "keen": ((2310, -15, 228), (1932, 8, 56), (1004, 18, 43)),
        "keen, lowest": ((503, 11, 258), (133, 16, 67), (219, 18, 50)),
    },
    "x68l": {
        "RT 0.1 mm": ((510, 128, 323), (188, 121, 200), (185, 308, 490)),
    },
    "mad68": {
        "RT 0.1 mm": ((-159, -103, 33), (-58, -8, 15), (-6, 24, 21)),
    },
    "keychron-q1he-ansi": {
        "RT 0.1 mm": ((-212, 12, 70), (-26, 50, 47), (48, 115, 117)),
    },
}
# A mean may be this much worse: 30 %, and 80 us (60 strokes, another way of
# rounding: up to 60 us at 50 mm/s)
MORE, PLUS = 1.3, 80

# Pressed of 1,000 touches with the noise of a usual board: brush, dead stop,
# drag, shift, knock. (3.1.1 in this test: 130 158 118 160 for the first four
# with the defaults, 92 104 50 70 with the keen settings' lowest point)
# (Dead stop and shift with the defaults and the lowest point: set anew when the
# branches of round 9 were joined, from 6,000 to 12,000 touches each: 82, 65, 41
# and 29, and in 3.1.1 159, 150, 95 and 82, and about twice what 500 touches differ
# by. The 80, 70, 25 and 25 up to then were measured on the early press alone. The
# joined code never had them, and nobody saw it: this guard read no line for a while)
BRUSH = {"defaults": (60, 110, 60, 90, 110), "keen": (30, 30, 30, 30, 30), "keen, lowest": (25, 60, 25, 45, 30)}
# So many knocks on six keys with the keen settings, and no other key presses.
# (Lights that changed as a finger let go took the key's rest down with it, and it
# pressed by itself: 26 of 10,000 on the X68, 9 on the ML2. 3.1.1: none)
KNOCKS = 5000
# ... of those that never were at the point, or never fast enough there
NEVER, SLOW = 4, 24
# Two keys at once with the default settings (sa_tails_test.c: diagonals, one down
# as the other comes up), us from the true crossing to 95 of 100 presses. (3.1.1:
# 4060 and 4210 on the X68, 2160 and 2360 on the MAD68. Before MT_DEEP, matrix_track.h:
# 5140 and 5500, 6260 and 2250)
TWO = {"x68l": {"diagonals": 2690, "strafe": 3130}, "mad68": {"diagonals": 1930, "strafe": 1790},
       "ml2": {"diagonals": 1340, "strafe": 1360}}
# Always reading switched off (ON=0): us from the true crossing, mean of 500
# presses at 150 / 200 / 350 mm/s, and pressed of 1,000 touches, all five ways
# together. These are 3.1.1's own numbers: not later, not more. (Before MT_ALONE
# and MT_DEEP in Lowest point mode, matrix_track.h, it was up to 0.35 ms later)
OFF = {"mad68": {"3": ((972, 1197, 1629), 68), "5": ((674, 1174, 1633), 30)},
       "ml2": {"3": ((749, 1166, 1605), 83), "5": ((536, 1290, 1054), 31)}}
WAYS = ("brush", "dead stop", "drag", "shift", "knock")
# The keen settings on other boards, all five ways together, of 1,000 those that
# never were at the point, or never fast enough there: round 9 before a very
# shallow point asked for a count more 21 and 66, after that 4 and 29 (3.1.1: 7
# and 56)
KEEN = {"x68l": 12, "mad68": 48}

bad = 0


def ok(c, what):
    global bad
    bad += not c
    print(("ok   " if c else "FAIL ") + what, flush=True)


def run(test, *args, **env):
    env = {**os.environ, "TEST": test, "OUT": f"{OUT}/{test}", **env}
    r = subprocess.run(["sh", str(HERE / "sa_live_run.sh"), *map(str, args)], env=env, capture_output=True, text=True)
    if r.returncode and test != "sa_live_test":
        sys.exit(r.stdout[-2000:] + r.stderr[-2000:] + f"\nFAIL {test} ended with {r.returncode}")
    return r.stdout


def delay(board):
    want = DELAY[board]
    env = {"SPEEDS": "50,150,350"} | ({} if len(want) > 1 else {"KIND": "2"})
    if board != "ml2":
        env["WIRING"] = board
    # (240 strokes where it is quick: a stroke that falls into a change of the lights
    # waits for it, up to 6 ms on the X68, and two of those in 60 are 150 us more)
    n = 240
    got, name = {}, ""
    for line in run("sa_delay_test", n, 1, JSON="1", **env).splitlines():
        if line.startswith("{"):
            got.setdefault(name.rsplit(", ", 1)[0], []).append(json.loads(line))
        else:
            name = line
    if "--print" in sys.argv:
        print(f'    "{board}": {{')
        for kind, rows in got.items():
            v, m = [round(x["mean"]) for x in rows], len(rows) // 3
            print(f'        "{kind}": ({", ".join(str(tuple(v[i * m:i * m + m])) for i in range(3))}),')
        print("    },")
        return
    for kind, by_speed in want.items():
        rows, a = got.get(kind, []), len(by_speed[0])
        ok(len(rows) == 3 * a and all(x["n"] == n for x in rows), f"{board}, {kind}: every stroke is there")
        ok(not sum(x["wrong"] for x in rows), f"{board}, {kind}: none missing, none too many")
        for i, x in enumerate(rows):
            was = by_speed[i // a][i % a]
            most = max(was, 0) * MORE + PLUS
            ok(x["mean"] <= most, f"{board}, {kind}, {(50, 150, 350)[i // a]} mm/s: {x['what']} after {x['mean']:.0f} us "
                                  f"(was {was}, at most {most:.0f})")


def brush():
    n = 2000  # (500 up to 4.0: one more touch in 1,000 than the limit, and none over 16,000)
    seen = 0
    for line in run("sa_brush_test", n, 1).splitlines():
        m = re.match(r"(.+?)  +(brush|dead stop|drag|shift|knock) +\|(.*)\| all +([\d.]+), wrong +[\d.]+ per 1,000(.*)", line)
        if not m:
            continue
        seen += 1
        kind, way, cols, all_, other = m.groups()
        never, slow = (int(x.split(" of ")[0]) * 1000 / n for x in cols.split("|")[:2])
        most = BRUSH[kind][WAYS.index(way)]
        ok(float(all_) <= most and never <= NEVER and slow <= SLOW and not other,
           f"{kind}, {way}: {all_} of 1,000 press (at most {most}), {never:.0f} never at the point, {slow:.0f} too slow{other}")
    ok(seen == 15, f"all 15 lines are there ({seen})")
    knocks("ml2")


def knocks(board):
    env = {"WIRING": board} if board != "ml2" else {}
    line = run("sa_brush_test", KNOCKS, 11, KIND="4", WAY="4", **env)
    ok("keen" in line and "OTHER" not in line, f"{board}, keen: {KNOCKS} knocks, no other key pressed")


def keen(board):
    n, rows, bad_ones, other = 500, 0, 0, 0
    for line in run("sa_brush_test", n, 1, WIRING=board, KIND="4").splitlines():
        m = re.match(r"keen +(?:brush|dead stop|drag|shift|knock) +\|(.*)\| all", line)
        if m:
            rows += 1
            bad_ones += sum(int(x.split(" of ")[0]) for x in m[1].split("|")[:2])
            other += "OTHER" in line
    ok(rows == 5 and not other, f"{board}: all 5 lines are there ({rows}), no other key pressed")
    of_1000 = bad_ones * 1000 / (n * max(rows, 1))
    ok(of_1000 <= KEEN[board], f"{board}, keen: {of_1000:.1f} of 1,000 that stop short of the point, or are too slow for "
                               f"the early one, press (at most {KEEN[board]})")
    knocks(board)


def two(board):
    from sa_tails import Run
    r = Run(run("sa_tails_test", 100, 1, WIRING=board, KIND="3"))
    for scene, was in TWO[board].items():
        n = next(k for k, v in r.scenes.items() if v == scene)
        d = sorted(v for k, v in r.delay.items() if k[0] == n and k[4] and v is not None)
        most = was * MORE
        ok(len(d) > 100 and d[len(d) * 95 // 100] <= most,
           f"{board}, {scene}: 95 of 100 presses within {d[len(d) * 95 // 100]:.0f} us (was {was}, at most {most:.0f})")
        ok(not any(v is None for k, v in r.delay.items() if k[0] == n), f"{board}, {scene}: none missing of {len(d)}")
    ok(not r.ghost and not r.stuck, f"{board}: no key that nobody touched, none left down")


def slow(board):
    # (The default settings: strokes at 50 and 60 mm/s, their limit is 94. Keys that
    # have been in use a while, too: the X68's settle time is learnt by then)
    rows = [json.loads(x) for x in run("sa_delay_test", 150, 7, JSON="1", SPEEDS="50,60,150", WIRING=board, KIND="3").splitlines()
            if x.startswith("{") and '"press"' in x]
    ok(len(rows) == 3 and not sum(x["wrong"] for x in rows), f"{board}: every press is there")
    for x, v in zip(rows[:2], (50, 60)):
        ok(x["soon"] <= 9, f"{board}, {v} mm/s: {x['soon']} of 150 slow presses go by the early point (3.1.1: 0 or 1, at most 9)")


def off(board):
    for kind, (late, touches) in OFF[board].items():
        env = {"WIRING": board, "KIND": kind, "ON": "0"}
        rows = [json.loads(x) for x in run("sa_delay_test", 500, 9, JSON="1", SPEEDS="150,200,350", **env).splitlines()
                if x.startswith("{") and '"press"' in x]
        ok(len(rows) == 3 and not sum(x["wrong"] for x in rows), f"{board}, kind {kind}: every press is there")
        for x, most, v in zip(rows, late, (150, 200, 350)):
            ok(x["mean"] <= most + PLUS, f"{board}, kind {kind}, not always reading, {v} mm/s: press after "
                                         f"{x['mean']:.0f} us (3.1.1: {most})")
        n = [float(m[1]) for m in re.finditer(r"\| all +([\d.]+), wrong", run("sa_brush_test", 1000, 9, **env))]
        ok(len(n) == 5 and sum(n) / 5 <= touches,
           f"{board}, kind {kind}, not always reading: {sum(n) / 5:.1f} of 1,000 touches press (3.1.1: {touches})")


def noise(board):
    # (the first scene of sa_tails_test.c, settings with a point of 0.1 mm)
    from sa_tails import Run
    pressed, ms = 0, 0
    for seed in range(1, 5):
        r = Run(run("sa_tails_test", 60, seed, WIRING=board, KIND="4"))
        pressed += sum(t - r.t0 < 1000 * r.ms[0] for t, _ in r.ghost) // 2
        ms += r.ms[0]
    ok(not pressed, f"{board}: {pressed} presses in {ms / 1000:.0f} s of twice the noise")


# How surely a key is pressed (matrix.c TRUST_*, sa_trust_test.c), default
# settings: over the last quarter of 2,400 strokes without a brush a press comes
# this many us sooner than without it (it was 590, 270 and 180), and of the
# brushes of a hand that brushes a key every third stroke this many in 100 press
# it at most (without it: 8, 9 and 1)
TRUST = {"mad68": (300, 12), "ml2": (140, 13), "x68l": (90, 4)}


def trust(board):
    def one(rate, **env):
        m = re.search(r"at the end +(-?\d+) \| +(\d+) of +(\d+) brushes pressed \| wrong (\d+)",
                      run("sa_trust_test", 2400 if rate == "0" else 1200, 1, WIRING=board, KIND="3", RATE=rate, **env))
        return map(int, m.groups())
    sooner, brushes = TRUST[board]
    was, *_ = one("0", CFLAGS="-DMATRIX_NO_TRUST")
    now, _, _, wrong = one("0")
    ok(not wrong, f"{board}: every press is there")
    ok(was - now >= sooner, f"{board}: a press {now} us after, {was} without it ({sooner} sooner at least)")
    _, pressed, of, wrong = one("3")
    ok(not wrong, f"{board}, a brush in 3 strokes: every press is there")
    ok(of > 300 and pressed * 100 <= brushes * of, f"{board}: {pressed} of {of} brushes press (at most {brushes} in 100)")


def sure(board):
    os.environ["CFLAGS"] = "-DTRUST_HALF=0" + (" -DTRUST_QUARTER=0" if board != "x68l" else "")
    slow(board)
    two(board)
    noise(board)


def fuzz(board):
    # (seeds that hold: with `20 200 80` on the ml2, seeds 209 and 249 press a key
    # nobody touches, as the lights go off at once; 3.1.1 did not in those)
    n = 5
    lines = run("sa_fuzz_test", 4, 1, n, WIRING=board).splitlines()
    seeds = [x for x in lines if x.startswith("seed ")]
    for x in seeds:
        ok("FAULT" not in x, f"{board}, {x}")
    ok(len(seeds) == n, f"{board}: all {n} are there")
    print("\n".join(x for x in lines if x.startswith("  ") and "held:" not in x))


def live(board):
    seen = 0
    for line in run("sa_live_test", 10, 1, WIRING=board, ON="1").splitlines():
        m = re.match(r"(.+?)  +on +\| +(\d+) \| +([\d.]+) \| +(\d+) +(\d+) ", line)
        if m:
            seen += 1
            kind, rest, letgo, n, wrong = m.groups()
            ok(rest == "0" and float(letgo) == 0 and wrong == "0" and int(n) > 30,
               f"{board}, {kind}: {rest} presses at rest, {letgo} let-gos an hour held, {wrong} of {n} strokes wrong")
    ok(seen == 6, f"all 6 kinds of settings are there ({seen})")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "delay":
        delay(sys.argv[2] if len(sys.argv) > 2 else "ml2")
    elif what == "brush":
        keen(sys.argv[2]) if len(sys.argv) > 2 else brush()
    elif what == "two":
        two(sys.argv[2])
    elif what == "slow":
        slow(sys.argv[2])
    elif what == "off":
        off(sys.argv[2])
    elif what == "noise":
        noise(sys.argv[2])
    elif what == "fuzz":
        fuzz(sys.argv[2])
    elif what == "trust":
        trust(sys.argv[2])
    elif what == "sure":
        sure(sys.argv[2])
    elif what == "live":
        live(sys.argv[2])
    else:
        sys.exit(__doc__)
    print(f"{bad} failed")
    sys.exit(1 if bad else 0)
