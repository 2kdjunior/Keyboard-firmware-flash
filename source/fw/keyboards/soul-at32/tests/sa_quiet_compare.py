"""Two sa_quiet_test outputs side by side: presses and let-gos of each key in
order, the scan each came in, and the rest values at the end. --exact: they
have to be the same (exit code 1)."""
import sys
from collections import defaultdict


def load(path):
    ev, rest = defaultdict(list), {}
    for line in open(path):
        p = line.split()
        if p[1] == "rest":
            rest[(p[0], p[2])] = (int(p[3]), int(p[4]))
        elif len(p) == 5 and p[0].isdigit():
            ev[(int(p[0]), int(p[2]))].append((int(p[1]), int(p[3])))
    return ev, rest


exact = "--exact" in sys.argv
(a, ra), (b, rb) = map(load, [x for x in sys.argv[1:] if x != "--exact"])
total = same = 0
odd = []
moved, gone, new = [], 0, 0
for key in sorted(set(a) | set(b)):
    x, y = a[key], b[key]
    total += len(x)
    sx, sy = set(x), set(y)
    same += len(sx & sy)
    if sx != sy:
        odd.append((key, sorted(sx - sy)[:3], sorted(sy - sx)[:3], len(sx - sy), len(sy - sx)))
        left = sorted(sy - sx)
        for t, down in sorted(sx - sy):
            near = [e for e in left if e[1] == down and abs(e[0] - t) < 150]
            if near:
                e = min(near, key=lambda e: abs(e[0] - t))
                left.remove(e)
                moved.append(e[0] - t)
            else:
                gone += 1
        new += len(left)
drift = [abs(ra[k][0] - rb[k][0]) for k in ra]
span = [abs((ra[k][1] - ra[k][0]) - (rb[k][1] - rb[k][0])) for k in ra]
print(f"presses and let-gos without quiet keys {total}, in the same scan with them {same}, "
      f"keys (of all cases) with a difference {len(odd)}")
print(f"rest values: {sum(d == 0 for d in drift)} of {len(drift)} the same, most {max(drift, default=0)} counts apart; "
      f"travel: most {max(span, default=0)} counts apart")
late = [m for m in moved if m > 0]
early = [-m for m in moved if m < 0]
print(f"moved: {len(late)} later, {len(early)} earlier, {sum(abs(m) <= 2 for m in moved)} of them by 1 or 2 scans, "
      f"most {max(late, default=0)} later and {max(early, default=0)} earlier; "
      f"only without quiet keys {gone}, only with them {new}")
for (c, k), x, y, nx, ny in odd[:40]:
    print(f"  case {c} key {k}: only without {nx} {x}, only with {ny} {y}")
if exact:
    bad = not total or odd or any(drift) or any(span)
    print("FAIL not the same" if bad else "ok   every press, let-go and rest the same")
    sys.exit(1 if bad else 0)
