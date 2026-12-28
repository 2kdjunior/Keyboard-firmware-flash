# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""Always reading of the two Wooting builds (fw/src/hardware/gd32f30x/
analog_live_gd.h), for their emulator tests: the scan's interrupt is run by
hand, one address after the other, with the readings the address that is out
would give."""
import struct

DWT = 0xE0001004


def live_checks(b, check, matrix, lines, fill, isr, scratch):
    """matrix[input][address]: key + 1. lines(): the address the pins say.
    fill(values): these readings of its inputs are in, the interrupt's flag set.
    scratch: free RAM"""
    s, uc = b.syms, b.uc
    b.step = 200
    at = {matrix[i][a] - 1: (a, i) for i in range(len(matrix)) for a in range(16) if matrix[i][a]}
    depth, wrong, order = {}, [0], []

    def value(a, i, live):
        k = matrix[i][a] - 1
        return 2048 + (k * 37 % 97 + depth.get(k, 0) + (wrong[0] if live else 0) if k >= 0 else 0)

    def go(n):
        order.clear()
        for _ in range(n):
            a, live = lines(), b.r8(s["adc_live_now"])
            order.append((a, live))
            fill([value(a, i, live) for i in range(len(matrix))])
            b.run(start=s[isr], count=20000)
            b.shadow[DWT] = b.shadow.get(DWT, 0) + 2400 & 0xFFFFFFFF   # (an address takes that long)

    def keys(ks, fast=0, every=7):
        uc.mem_write(scratch, bytes(ks))
        b.run(start=s["analog_live_fast"], args=(fast,), count=1000)
        b.run(start=s["analog_live_set"], args=(scratch, len(ks), every), count=20000)

    def take():
        got = {}
        while b.run(start=s["analog_live_take"], args=(scratch + 64,), count=2000) & 1:
            d = bytes(uc.mem_read(scratch + 64, 16))
            for j in range(d[4]):
                got[d[5 + j]] = struct.unpack_from("<H", d, 8 + 2 * j)[0]
        return got

    def scan_ok():
        own = [a for a, live in order if not live]
        return all((x + 1) % 16 == y for x, y in zip(own, own[1:])) and \
            all(b.r16(s["adc_values"] + 2 * k) == value(*at[k], 0) for k in at)

    b.w8(s["current_mux_channel"], lines())
    keys([])
    go(32)
    check(not any(live for _, live in order) and scan_ok(), "live: no key down, the plain scan")
    k, m = sorted(at)[len(at) // 2], sorted(at)[3]
    depth[k] = 400
    keys([k])
    go(160)
    n = sum(live for _, live in order)
    got = take()
    check(all(a == at[k][0] for a, live in order if live) and got == {k: value(*at[k], 1) * 16},
          "live: a held key's address between the others, its reading handed over")
    check(16 <= n <= 24 and scan_ok(), f"live: {n} such readings in {160 - n} addresses (the others wait {100 * n / (160 - n):.0f} % longer), every key right")
    depth[m] = 200
    keys([m, k], fast=1, every=2)
    go(200)
    got = take()
    own = [sum(live and a == at[x][0] for a, live in order) for x in (m, k)]
    check(got and set(got) <= {m, k} and own[0] > 1.2 * own[1] > 0 and scan_ok(), f"live: one that moves {own[0]} times, the held one {own[1]} times in 200 addresses")
    check(not b.r8(s["adc_live_bad"]), "live: checked against the scan's own readings all the while, no complaint")
    # The interrupt of a live reading never came: the scan is started again as it is
    keys([k])
    while not b.r8(s["adc_live_now"]):
        go(1)
    b.run(start=s["analog_task"], count=20000)
    go(64)
    check(scan_ok(), "live: the scan goes on where it was after a reading that was late")
    # Live readings that say something else
    wrong[0] = 90
    for _ in range(12):
        keys([k])
        go(64)
    bad = b.r8(s["adc_live_bad"])
    keys([k])
    go(64)
    check(bad and not any(live for _, live in order) and scan_ok(), "live: readings that are off by 90 counts: no more of them, the plain scan goes on")
    b.w8(s["adc_live_bad"], 0)
    b.step = 0x1000
