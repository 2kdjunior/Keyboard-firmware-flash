#!/usr/bin/env python3
"""What a shorter wait after a select change, and a shorter ADC sample, cost
in mm (round 7, W4). Arithmetic, not a measurement: the board's own time
constants are unknown until somebody measures them.

What is left of the address read before: (its reading - this one) *
exp(-time / tau). Worst case: the key before is fully down (SPAN counts away)
and this key is near the top, where a count is the most travel. The first
input of an address gets wait + sample; every later one a conversion more.

    python3 settle_cost.py
"""
from math import exp, log

SPAN = 700
A = 0.00828  # the travel table's curve, travel_curve.py
CONV = 1.52  # us a conversion today (28.5 + 12.5 cycles at 27 MHz)
MHZ = 27.0


def mm(counts, at=0.0):
    x0 = (exp(at / 4 * log(1 + 1023 * A)) - 1) / A * SPAN / 1023
    return 4 * (log(1 + A * (x0 + counts) * 1023 / SPAN) / log(1 + 1023 * A)) - at


print(f"Select lines (wait, sample 28.5 cycles). Error of a key at the top / at 1.0 mm / at 3.0 mm, um; counts")
print(f"{'wait':>6s} " + " ".join(f"| tau {t:3.1f} us: {'top':>6s} {'1.0':>5s} {'3.0':>5s} {'counts':>6s} {'5th input':>9s}" for t in (0.5, 1, 2)))
for wait in (20, 16, 12, 10, 8, 6):
    row = []
    for tau in (0.5, 1, 2):
        c = SPAN * exp(-(wait + 28.5 / MHZ) / tau)
        c5 = SPAN * exp(-(wait + 28.5 / MHZ + 4 * CONV) / tau)
        row.append(f"|             {1000 * mm(c):7.1f} {1000 * mm(c, 1):5.1f} {1000 * mm(c, 3):5.1f} {c:6.2f} {1000 * mm(c5):9.2f}")
    print(f"{wait:4d} us " + " ".join(row))
print("Shortest wait that keeps the worst case under 0.5 count (0.01 mm at the top): " +
      ", ".join(f"tau {t} us -> {t * log(SPAN / 0.5) - 28.5 / MHZ:.1f} us" for t in (0.5, 1, 2, 2.5)))

print("\nADC sample time: what is left of the input converted before (700 counts away), um at the top (counts)")
print("time constant of the sampling capacitor through the switch and the source, ns:")
print(f"{'cycles':>7s} {'us':>5s} " + " ".join(f"{t:>14d}" for t in (50, 80, 120, 160, 200)))
for cyc in (28.5, 13.5, 7.5, 1.5):
    ts = cyc / MHZ
    print(f"{cyc:7.1f} {ts:5.2f} " + " ".join(f"{1000 * mm(SPAN * exp(-ts / (t / 1000))):7.1f} ({SPAN * exp(-ts / (t / 1000)):4.1f})" for t in (50, 80, 120, 160, 200)))
print("us saved over 61 conversions: 28.5 -> 13.5 cycles: %.1f, -> 7.5: %.1f" % (61 * 15 / MHZ, 61 * 21 / MHZ))
