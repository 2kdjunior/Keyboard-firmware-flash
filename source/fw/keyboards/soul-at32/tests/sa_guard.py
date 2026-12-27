"""Guards for what round 9 won: the delay, and touches that were not meant, on
the PC's finger model (sa_delay_test.c, sa_brush_test.c, sa_live_test.c). They
fail when a later change makes it clearly worse; the limits are wide, so a
change that only moves the numbers about does not.

    python3 sa_guard.py delay [ml2 | x68l | mad68 | keychron-q1he-ansi]
    python3 sa_guard.py brush [x68l | mad68]
    python3 sa_guard.py live mad68      # no wrong press at rest, held or typing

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

# us after the finger is really there, mean of 60 strokes, seed 1, noise 1.5,
# at 50 / 150 / 350 mm/s: (press, let-go, press again;
# a plain key has no press again)
DELAY = {
    "ml2": {
        "plain 1.0 mm": ((414, 121), (78, 39), (45, 31)),
        "RT 0.05 mm": ((678, -57, 591), (108, 13, 110), (64, 34, 73)),
        "RT 0.1 mm": ((319, -41, 118), (73, 0, 31), (54, 9, 34)),
        "defaults": ((235, -17, -77), (769, 9, 27), (916, 12, 22)),
        "keen": ((2096, -45, 202), (1997, -3, 15), (1015, 11, 31)),
        "keen, lowest": ((371, -95, 243), (336, -13, -1), (347, 11, 30)),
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
BRUSH = {"defaults": (60, 80, 60, 70, 110), "keen": (30, 30, 30, 30, 30), "keen, lowest": (25, 25, 25, 25, 30)}
# ... of those that never were at the point, or never fast enough there
NEVER, SLOW = 4, 24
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
    got, name = {}, ""
    for line in run("sa_delay_test", 60, 1, JSON="1", **env).splitlines():
        if line.startswith("{"):
            got.setdefault(name.rsplit(", ", 1)[0], []).append(json.loads(line))
        else:
            name = line
    if "--print" in sys.argv:
        print(f'    "{board}": {{')
        for kind, rows in got.items():
            v, n = [round(x["mean"]) for x in rows], len(rows) // 3
            print(f'        "{kind}": ({", ".join(str(tuple(v[i * n:i * n + n])) for i in range(3))}),')
        print("    },")
        return
    for kind, by_speed in want.items():
        rows, a = got.get(kind, []), len(by_speed[0])
        ok(len(rows) == 3 * a and all(x["n"] == 60 for x in rows), f"{board}, {kind}: every stroke is there")
        ok(not sum(x["wrong"] for x in rows), f"{board}, {kind}: none missing, none too many")
        for i, x in enumerate(rows):
            was = by_speed[i // a][i % a]
            most = max(was, 0) * MORE + PLUS
            ok(x["mean"] <= most, f"{board}, {kind}, {(50, 150, 350)[i // a]} mm/s: {x['what']} after {x['mean']:.0f} us "
                                  f"(was {was}, at most {most:.0f})")


def brush():
    n = 500
    seen = 0
    for line in run("sa_brush_test", n, 1).splitlines():
        m = re.match(r"(.+?)  +(brush|dead stop|drag|shift|knock) +\|(.*)\| all +([\d.]+) per 1,000(.*)", line)
        if not m:
            continue
        seen += 1
        kind, way, cols, all_, other = m.groups()
        never, slow = (int(x.split(" of ")[0]) * 1000 / n for x in cols.split("|")[:2])
        most = BRUSH[kind][WAYS.index(way)]
        ok(float(all_) <= most and never <= NEVER and slow <= SLOW and not other,
           f"{kind}, {way}: {all_} of 1,000 press (at most {most}), {never:.0f} never at the point, {slow:.0f} too slow{other}")
    ok(seen == 15, f"all 15 lines are there ({seen})")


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
    elif what == "live":
        live(sys.argv[2])
    else:
        sys.exit(__doc__)
    print(f"{bad} failed")
    sys.exit(1 if bad else 0)
