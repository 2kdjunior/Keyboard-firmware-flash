#!/usr/bin/env python3
"""The travel curve's k (fw/include/distance.h) from a switch's published
magnet strength at the top and at the bottom, for app/switchpick.mjs.

Model: the field of a round magnet on its axis. For every magnet size that is
plausible (2 to 5 mm across, 1.5 to 4 mm long) the gap at the bottom that
gives the published ratio is found; k is then the log curve nearest to that
magnet's own. Prints the span of k over all sizes, and how far the log curve
is from the magnet's at worst. Calculated, not measured on a switch. The
values are the makers' or shops' (app/switchpick.mjs names them).

  python3 core/bench/switch_curves.py
"""
import math

SWITCHES = [  # name, gauss at rest, gauss at the bottom, travel mm
    ("GEON Raw HE", 160, 720, 3.4),
    ("Gateron Jade 3.5", 120, 700, 3.5),
    ("Gateron Jade 3.2", 125, 700, 3.2),
    ("Gateron KS-20 White", 102, 905, 4.1),
    ("Akko AstroAim, 1.2 mm PCB", 110, 720, 3.5),
    ("Akko AstroAim, 1.6 mm PCB", 95, 580, 3.5),
    ("AEBoards Raed", 100, 900, 3.9),
]


def field(z, d, h):
    r = d / 2
    return (h + z) / math.hypot(r, h + z) - z / math.hypot(r, z)


def gap(d, h, travel, ratio):
    f = lambda g: field(g, d, h) / field(g + travel, d, h) - ratio
    lo, hi = 0.05, 12.0
    if f(lo) * f(hi) > 0:
        return None
    for _ in range(50):
        mid = (lo + hi) / 2
        if f(lo) * f(mid) <= 0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


def nearest(xs, ts):
    """k of the log curve nearest to depths ts at readings xs (both 0..1)"""
    err = lambda k: max(abs(math.log1p(k * x) / math.log1p(k) - t)
                        for x, t in zip(xs, ts))
    ks = [math.exp(math.log(1.0) + i * math.log(80) / 160) for i in range(161)]
    k = min(ks, key=err)
    k = min((k * (1 + j / 400) for j in range(-12, 13)), key=err)
    return k, err(k)


for name, top, bottom, travel in SWITCHES:
    out = []
    for d in (2, 2.5, 3, 3.5, 4, 5):
        for h in (1.5, 2, 2.5, 3, 3.5, 4):
            g = gap(d, h, travel, bottom / top)
            if g is None:
                continue
            ts = [i / 60 for i in range(61)]
            b = [field(g + travel * (1 - t), d, h) for t in ts]
            xs = [(v - b[0]) / (b[-1] - b[0]) for v in b]
            out.append(nearest(xs, ts))
    ks = sorted(k for k, _ in out)
    print(f"{name:27s} k {ks[0]:5.1f} .. {ks[-1]:5.1f}, middle {ks[len(ks) // 2]:5.1f} "
          f"(k8 {round(8 * ks[len(ks) // 2])}), log curve off by at most "
          f"{max(e for _, e in out) * travel:.2f} mm")
