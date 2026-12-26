#!/usr/bin/env python3
"""How wrong is the firmware's travel curve for a real switch? (round 7, W4)

The firmware knows two readings per key (rest and bottom) and one fixed shape
in between: 255 log(1 + a x) / log(1 + 1023 a), fitted to GEON Raw HE switches
(distance_lut.h, k = 8.488 in fw/include/distance.h). Here: the field of a round magnet on its axis (the
textbook formula) for the magnet sizes and gaps HE switches use, and
Keychron's own travel polynomial (made for their switches), each read through
that shape. A MODEL: no switch of the owner's board has been measured.

    python3 travel_curve.py
"""
import os
import re
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, "distance_lut.h"), encoding="utf-8").read()
LUT = np.array([int(v) for v in re.findall(r"\d+", re.search(r"distance_lut\[\] = \{(.*?)\};", SRC, re.S)[1])], float)
X = np.arange(1024) / 1023.0
T = np.linspace(0, 4, 401)  # mm pressed
POINTS = (0.1, 0.4, 1.0, 1.8, 2.5, 3.5)


def log_curve(x, a):
    return 4 * np.log1p(a * 1023 * x) / np.log1p(a * 1023)


A = min(np.arange(0.002, 0.04, 0.00002), key=lambda a: np.sum((log_curve(X, a) - LUT * 4 / 255) ** 2))


def magnet(z, d, h):
    r = d / 2
    return (h + z) / np.hypot(r, h + z) - z / np.hypot(r, z)


def norm(b):
    return (b - b[0]) / (b[-1] - b[0])


def report(name, x):
    e = np.interp(x, X, LUT * 4 / 255) - T
    at = [e[int(round(p * 100))] for p in POINTS]
    best = min(np.arange(0.0005, 0.08, 0.0001), key=lambda a: np.max(np.abs(log_curve(x, a) - T)))
    e2 = log_curve(x, best) - T
    print(f"{name:34s} " + " ".join(f"{v:+.2f}" for v in at) + f" | {np.max(np.abs(e)):.2f} | a={best:.4f} {np.max(np.abs(e2)):.3f}")
    return e, best


print(f"table: a = {A:.5f}. Error of the travel shown, mm (+ = shown deeper than it is)")
print(f"{'switch':34s} " + " ".join(f"{p:5.1f}" for p in POINTS) + " | max  | best a for this switch, max error left")
cases = []
for d, h in ((2.5, 2.5), (3.0, 3.0), (3.0, 1.5), (4.0, 2.0)):
    for gap in (0.8, 1.3, 2.0):
        b = magnet(gap + 4 - T, d, h)
        e, best = report(f"magnet {d}x{h} mm, gap {gap} mm", norm(b))
        cases.append((d, h, gap, b, e, best))
P = lambda x: 426.88962 - 0.48358 * x + 2.04637e-4 * x**2 - 2.99368e-8 * x**3
for span in (700, 900):
    raw = 3121 - np.linspace(0, span, 4001)
    trav = (P(raw) - P(3121)) / (P(3121 - span) - P(3121)) * 4
    report(f"Keychron polynomial, span {span}", np.interp(T, trav, np.linspace(0, 1, 4001)))

print("\nWrong bottom value (a key that is never pressed to the end, or a saved span off by p %):")
for p in (-10, -5, 5, 10):
    x = (np.expm1(T / 4 * np.log1p(A * 1023)) / (A * 1023)) * (1 + p / 100)
    e = log_curve(np.clip(x, 0, 1), A) - T
    print(f"  span {p:+d} %: " + " ".join(f"{e[int(round(q * 100))]:+.3f}" for q in POINTS))
print("Rest value off by c counts (span 700):")
for c in (-8, -3, 3, 8):
    x = np.expm1(T / 4 * np.log1p(A * 1023)) / (A * 1023)
    e = log_curve(np.clip((x * 700 + c) / (700 + c), 0, 1), A) - T
    print(f"  reads {c:+d}: " + " ".join(f"{e[int(round(q * 100))]:+.3f}" for q in POINTS))

print("\nThird point from the sensor's own zero (no magnet = half supply): ratio k = (bottom - zero) / (rest - zero)")
print("a fitted from k over all magnets above; error left when the zero is off by 0 / 30 / 60 / 100 counts (span 700)")
ks = np.array([b[-1] / b[0] for *_, b, _, _ in cases]); bests = np.array([c[5] for c in cases])
co = np.polyfit(np.log(ks), np.log(bests), 1)
print(f"  a = {np.exp(co[1]):.5f} * k^{co[0]:.2f}  (k from {ks.min():.1f} to {ks.max():.1f})")
for off in (0, 30, 60, 100):
    worst = []
    for (*_, b, e, best), k in zip(cases, ks):
        s = 700 / (b[-1] - b[0])
        for sg in (-1, 1):
            r0, b0 = b[0] * s + sg * off, b[-1] * s + sg * off
            kk = np.clip(b0 / max(r0, 5), 1.3, 60)
            a = np.exp(co[1]) * kk ** co[0]
            worst.append(np.max(np.abs(log_curve(norm(b), a) - T)))
    print(f"  zero off {off:3d} counts: error max {np.max(worst):.2f} mm, middle case {np.median(worst):.2f} mm"
          f"   (fixed table: max {max(np.max(np.abs(c[4])) for c in cases):.2f}, middle {np.median([np.max(np.abs(c[4])) for c in cases]):.2f})")
