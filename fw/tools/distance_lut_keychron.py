# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
# FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
# details.
#
# You should have received a copy of the GNU General Public License along with
# this program. If not, see <https://www.gnu.org/licenses/>.

"""Distance table for the Keychron / Lemokey HE boards.

Keychron's firmware (keyboards/keychron/common/analog_matrix/analog_matrix.c,
GPL) turns a raw reading into travel with a cubic polynomial in the raw value,
shifted so each key's rest value lands on REF_ZERO_TRAVEL and scaled so its
bottom-out value is full travel:

    travel(v) = (P(v - off) - P(3121)) / (P(full - off) - P(3121)) * 4.0 mm
    P(x) = 426.88962 - 0.48358 x + 2.04637e-4 x^2 - 2.99368e-8 x^3

Readings fall as a key goes down; Soul inverts them (invert_adc), so here
x = REF_ZERO - n / (N - 1) * RANGE for n = 0 .. N - 1, where RANGE is the
typical rest-to-bottom span (Keychron's DEFAULT_FULL_RANGE, 900 counts). P is
monotonic over the whole range (P' < 0 everywhere: its discriminant is
negative), so the table only rises.

    python3 fw/tools/distance_lut_keychron.py > fw/include/distance_lut_keychron.h
"""

import argparse

A, B, C, D = 426.88962, -0.48358, 2.04637e-4, -2.99368e-8
REF_ZERO = 3121


def p(x: float) -> float:
    return A + B * x + C * x * x + D * x * x * x


def table(n: int, span: int) -> list[int]:
    full = p(REF_ZERO - span) - p(REF_ZERO)
    out = []
    for i in range(n):
        x = REF_ZERO - i / (n - 1) * span
        out.append(max(0, min(255, round(255 * (p(x) - p(REF_ZERO)) / full))))
    assert all(a <= b for a, b in zip(out, out[1:])), "table must rise"
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-n", type=int, default=1024, help="entries (DISTANCE_LUT_SIZE)")
    ap.add_argument("--span", type=int, default=900, help="rest to bottom-out, ADC counts")
    args = ap.parse_args()
    lut = table(args.n, args.span)
    rows = [", ".join(str(v) for v in lut[i:i + 16]) for i in range(0, len(lut), 16)]
    body = ",\n    ".join(rows)
    print(f"""/*
 * Distance table for the Keychron / Lemokey HE boards, from Keychron's travel
 * polynomial (see fw/tools/distance_lut_keychron.py, which wrote this file:
 * -n {args.n} --span {args.span}). Included by distance.h when a keyboard's
 * config.h sets DISTANCE_LUT_HEADER.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#pragma once

static const uint8_t distance_lut[] = {{
    {body},
}};""")


if __name__ == "__main__":
    main()
