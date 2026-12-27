"""Soul HE 3.1.1 (or another version) and this one side by side: the same
time-stamped finger movements through both (sa_tails_test.c), and what came of
them: changes that are missing or too many, and how late the press and the
let-go come after the finger is truly there: half, 95 and 99 of 100, the worst.

    git worktree add --no-checkout --detach /tmp/v311 826a7bf   # (once; the
    cd /tmp/v311; git sparse-checkout set --cone source         #  whole tree
    git checkout                                                #  is 5 GB)
    python3 sa_tails.py --old /tmp/v311/source ml2 [x68 x68l mad68 keychron-q1he-ansi]
    ... --kinds 3       one kind of settings (sa_live_test.c: kinds)
    ... --share 300     three times as many strokes; --sd 3 noise; --seed 2
    ... --new DIR       another tree than this one
    ... --all           every line, not only the sums and what is worse
    ... --slow          how many strokes of 60 to 150 mm/s press later, by how much

About a minute a board, two at a time. The numbers behind +- are half of the 95 %
range of 1,000 drawings of the same strokes again (whole strokes; the old and
the new version of a stroke stay together). A line is marked WORSE when 99 of 100
drawings have the new version later (`worst`: a drawing cannot be later than the
worst stroke there was, so that column only says what was seen), or when it
misses changes or has too many more often than chance (1 in 100) allows.
Each table is some hundred comparisons: a few marks are chance; --seed tells.

It is all a model on a PC: fingers, sensors, noise and the scan's times.
"""
import argparse
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from math import comb
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
KINDS = 6
QS = (50, 95, 99, 100)
# How the scan was in 3.1.1 where the driver has changed since (sa_live_test.c)
OLD_ENV = {"ml2": {"LOCK": "0"}, "x68": {"OLD": "1"}, "x68l": {"OLD": "1"},
           "fun60": {"OLD": "1"}, "fun60l": {"OLD": "1"}}
OLD_KEYCHRON = "-DB_IRQ=4.3"


def build(board, src, old, out, live):
    env = dict(os.environ, TEST="sa_tails_test", WIRING=board, OUT=str(out), BUILD_ONLY="1")
    if src:
        env["SRC"] = str(src)
    if old:
        env.update(OLD_ENV.get(board, {}))
        if board.startswith("keychron"):
            env["CFLAGS"] = OLD_KEYCHRON
    subprocess.run(["sh", str(HERE / "sa_live_run.sh")], check=True, env=env,
                   stdout=subprocess.DEVNULL)
    run = {"WIRING": board}
    if board.startswith("keychron"):
        # The magnets its table is for (distance_lut_keychron.h: 1 unit off at
        # most down to 0.5 mm, 10 deeper)
        run["SENSOR"] = os.environ.get("SENSOR", "3.5")
    if not live:
        run["ON"] = "0"
    if old:
        run.update({k: v for k, v in OLD_ENV.get(board, {}).items() if k == "OLD"})
    return out / "sa_tails_test", run


class Run:
    """One run: per scene and stroke, each expected change with its delay"""

    def __init__(self, text):
        self.scenes, self.ms, self.want, self.win, self.speed = {}, {}, {}, [], {}
        came, self.stuck, self.name = {}, 0, "?"
        for line in text.splitlines():
            w = line.split(" ", 2)
            if w[0] == "K":
                self.name = line[2:]
            elif w[0] == "S":
                self.scenes[int(w[1])] = w[2]
            elif w[0] == "T":
                self.ms[int(w[1])] = float(w[2])
            elif w[0] == "STUCK":
                self.stuck += 1
            else:
                f = line.split()
                if w[0] == "E":
                    self.want.setdefault((int(f[1]), int(f[2]), int(f[3])), []).append(
                        (float(f[5]), int(f[4])))
                elif w[0] == "W":
                    self.win.append((int(f[1]), int(f[2]), int(f[3]), float(f[4]), float(f[5])))
                elif w[0] == "A":
                    came.setdefault(int(f[1]), []).append((float(f[3]), int(f[2])))
                elif w[0] == "V":
                    self.speed[(int(f[1]), int(f[2]), int(f[3]))] = float(f[4])
                elif w[0] == "Z":
                    self.t0 = float(f[1])
        # (scene, stroke, key, number of the change, down) -> delay or None
        self.delay, self.extra, self.ghost = {}, {}, []
        for k in came:
            came[k].sort()
        at = dict.fromkeys(came, 0)
        self.win.sort(key=lambda x: x[3])
        used = {k: [False] * len(v) for k, v in came.items()}
        for s, n, k, a, b in self.win:
            want = sorted(self.want.get((s, n, k), []))
            got = []
            c = came.get(k, [])
            i = at.get(k, 0)
            while i < len(c) and c[i][0] <= b:
                if c[i][0] >= a:
                    got.append(c[i])
                    used[k][i] = True
                i += 1
            at[k] = i
            for j, d in enumerate(self.pair(want, got, (s, n, k))):
                self.delay[(s, n, k, j, want[j][1])] = d
        for k, v in came.items():
            self.ghost += [(t, k) for (t, _), u in zip(v, used[k]) if not u]

    def pair(self, want, got, where):
        if len(want) == 2 and [w[1] for w in want] == [g[1] for g in got]:
            return [g[0] - w[0] for w, g in zip(want, got)]
        # The pairs with the least delay in all; a change without a partner counts
        # as 10 ms (a let-go that came a little early belongs to its own reversal,
        # not 20 ms late to the one before)
        lost, n, m = 10e3, len(want), len(got)
        cost = [[(i + j) * lost if not i or not j else 0 for j in range(m + 1)] for i in range(n + 1)]
        for i in range(1, n + 1):
            for j in range(1, m + 1):
                cost[i][j] = min(cost[i - 1][j], cost[i][j - 1]) + lost
                if want[i - 1][1] == got[j - 1][1]:
                    cost[i][j] = min(cost[i][j], cost[i - 1][j - 1] + abs(got[j - 1][0] - want[i - 1][0]))
        out, i, j, extra = [None] * n, n, m, 0
        while i and j:
            if (want[i - 1][1] == got[j - 1][1] and
                    cost[i][j] == cost[i - 1][j - 1] + abs(got[j - 1][0] - want[i - 1][0])):
                i, j = i - 1, j - 1
                out[i] = got[j][0] - want[i][0]
            elif cost[i][j] == cost[i - 1][j] + lost:
                i -= 1
            else:
                j -= 1
                extra += 1
        self.count(where, extra + j)
        return out

    def count(self, where, n):
        if n:
            self.extra[where] = self.extra.get(where, 0) + n


def chance(a, b):
    """How likely it is that b of a + b land on this side, or more of them"""
    n = a + b
    return sum(comb(n, i) for i in range(b, n + 1)) / 2 ** n if n else 1


class Cell:
    """A scene's presses or let-gos, old and new"""

    def __init__(self, old, new, scene, down, dice):
        keys = [k for k in old.delay if k[0] == scene and k[4] == down]
        self.n = len(keys)
        self.missed = [sum(r.delay[k] is None for k in keys) for r in (old, new)]
        both = [k for k in keys if old.delay[k] is not None and new.delay[k] is not None]
        self.a = np.array([old.delay[k] for k in both])
        self.b = np.array([new.delay[k] for k in both])
        self.ok = len(both) > 1
        if not self.ok:
            return
        self.q = [np.percentile(x, QS, method="higher") for x in (self.a, self.b)]
        # Whole strokes are drawn: the changes of one are not independent
        ids = {}
        for i, k in enumerate(both):
            ids.setdefault(k[1:3], []).append(i)
        groups = list(ids.values())
        most = max(map(len, groups))
        table = np.array([g + [-1] * (most - len(g)) for g in groups])
        qa, qb = [], []
        for _ in range(1000):
            i = table[dice.integers(0, len(groups), len(groups))].ravel()
            i = i[i >= 0]
            qa.append(np.percentile(self.a[i], QS, method="higher"))
            qb.append(np.percentile(self.b[i], QS, method="higher"))
        qa, qb = np.array(qa), np.array(qb)
        self.pm = [(np.percentile(x, 97.5, axis=0) - np.percentile(x, 2.5, axis=0)) / 2
                   for x in (qa, qb)]
        self.surely = np.percentile(qb - qa, 1, axis=0) > 0

    def text(self):
        if not self.ok:
            return "-"
        return "  ".join(
            f"{'worst' if q == 100 else 'p%d' % q} {self.q[0][i]:5.0f}+-{self.pm[0][i]:<4.0f}->"
            f"{self.q[1][i]:5.0f}+-{self.pm[1][i]:<4.0f}" for i, q in enumerate(QS))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("boards", nargs="+")
    ap.add_argument("--old", required=True)
    ap.add_argument("--new")
    ap.add_argument("--kinds", default="0,1,2,3,4,5")
    ap.add_argument("--share", default="100")
    ap.add_argument("--seed", default="1")
    ap.add_argument("--sd", default="1.5")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--slow", action="store_true")
    ap.add_argument("--no-live", action="store_true", help="always reading off, both")
    ap.add_argument("--jobs", type=int, default=2)
    a = ap.parse_args()
    tmp = Path(tempfile.mkdtemp(prefix="sa_tails_"))
    pool = ThreadPoolExecutor(a.jobs)
    for board in a.boards:
        made = list(pool.map(lambda x: build(board, x[0], x[1], tmp / f"{board}-{x[1]}", not a.no_live),
                             [(a.old, True), (a.new, False)]))

        def one(job):
            (exe, run), kind = job
            env = dict(os.environ, KIND=str(kind), SD=a.sd, **run)
            r = subprocess.run([str(exe), a.share, a.seed], env=env, text=True,
                               capture_output=True, check=True)
            return Run(r.stdout)
        kinds = [int(k) for k in a.kinds.split(",")]
        runs = list(pool.map(one, [(m, k) for k in kinds for m in made]))
        report(board, list(zip(runs[::2], runs[1::2])), a)


def report(board, pairs, a):
    dice = np.random.default_rng(1)
    print(f"\n== {board}: old -> new, us after the true crossing; noise {a.sd}, seed {a.seed}")
    total = [0, 0, 0, 0, 0, 0, 0, 0.0]
    marks = []
    for old, new in pairs:
        if [k for k in old.delay] != [k for k in new.delay]:
            sys.exit("the two versions did not get the same strokes")
        for scene, name in old.scenes.items():
            if scene not in old.ms:
                continue
            extra = [sum(v for k, v in r.extra.items() if k[0] == scene) for r in (old, new)]
            spans = [r.t0 for r in (old, new)]
            head = f"{old.name:<13} {name:<12}"
            total[7] += old.ms[scene] / 1000
            missed = [0, 0]
            for down in (1, 0):
                c = Cell(old, new, scene, down, dice)
                if not c.n:
                    continue
                total[0] += c.n if down else 0
                missed = [x + y for x, y in zip(missed, c.missed)]
                what = "press " if down else "let-go"
                line = f"{head} {what} {c.n:4d} | {c.text()}"
                if a.all:
                    print(line)
                if c.ok:
                    late = [f"p{q}" for q, s, x, y in zip(QS[:3], c.surely, *c.q) if s and y > x]
                    if late:
                        marks.append(f"WORSE {','.join(late)}: {line}")
            total[1] += missed[0]
            total[2] += missed[1]
            total[3] += extra[0]
            total[4] += extra[1]
            for what, (x, y) in (("missed", missed), ("too many", extra)):
                if y > x and chance(x, y) < 0.01:
                    marks.append(f"WORSE {what}: {head} {x} -> {y}")
            if a.all and (sum(missed) or sum(extra)):
                print(f"{head} missed {missed[0]} -> {missed[1]}, too many {extra[0]} -> {extra[1]}")
        total[5] += len(old.ghost) + old.stuck
        total[6] += len(new.ghost) + new.stuck
        if new.ghost:
            marks.append(f"KEYS NOBODY TOUCHED: {old.name} {len(old.ghost)} -> {len(new.ghost)} changes, "
                         f"first {(new.ghost[0][0] - new.t0) / 1e6:.3f} s key {new.ghost[0][1]}")
        if a.slow:
            slow(old, new)
    print(f"{total[0]} presses in {total[7]:.0f} s of play; missed changes {total[1]} -> {total[2]}, "
          f"too many {total[3]} -> {total[4]}, of keys nobody touched or stuck {total[5]} -> {total[6]}")
    print("\n".join(marks) or "nothing worse")
    sys.stdout.flush()


def slow(old, new):
    """The strokes of 60 to 150 mm/s: how many press later than before, by speed
    (the default settings press early from 94 mm/s on, soul_core.h)"""
    k = [k for k in old.delay if k[0] == 1 and k[4] and None not in (old.delay[k], new.delay[k])]
    for a, b in ((60, 80), (80, 94), (94, 110), (110, 150)):
        d = np.array([new.delay[x] - old.delay[x] for x in k if a <= old.speed[x[:3]] < b])
        if not len(d):
            continue
        late, soon = d[d > 1000], d[d < -1000]
        print(f"{old.name:<13} {a} to {b} mm/s, {len(d)} strokes: on average {d.mean():+.0f} us "
              f"(+-{1.96 * d.std() / len(d) ** 0.5:.0f}); over 1 ms later {100 * len(late) / len(d):.1f} % "
              f"(by {late.mean() if len(late) else 0:.0f}), sooner {100 * len(soon) / len(d):.1f} % "
              f"(by {-soon.mean() if len(soon) else 0:.0f})")


if __name__ == "__main__":
    main()
