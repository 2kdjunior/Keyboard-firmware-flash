"""Soul 68 HE: "always reading" (3.1, MATRIX_LIVE) on the real image, on the
chip model of check_r7_parallel_emu.py (three ADCs, their DMA, the settle timer,
the interrupts where they fall) with the real analog_task and matrix_scan.

usage: python check_31_live_emu.py firmware.elf [cpi=1.25] [--full | --short]
       (raw.bin next to it; --full: every fault and 700 ms of strokes, 9 minutes;
       --short: 1, 2, 6 and one fault of 4 on one power-up, 1 minute)

Every conversion is checked as there: 10 us of settle or more before the first
sample, one column driven, no pin on two ADCs at once, ADC3 only on its pins.

1 nobody plays: no live readings, the scan as fast as without them
2 keys held / one moving / six in five columns: how often they are read, how
  long a scan takes then, every live reading right (its own sensor, 1/16 count)
3 fast strokes for a while, the ADCs a few counts apart and noisy: the check of
  the live readings has nothing to say
4 live readings that are wrong (40 off, 15 off, wild) and only those: off
  within a moment, the scan and every key go on, STATS [39] says so; the
  same with a column's own readings wrong; 6 off is let through
5 an ADC or a DMA stream that stops during a live reading: one ADC, no live
  readings, every key right
6 SCAN 22: off and on again from the program
"""
import sys
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_r7_parallel_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. a good chip")], str(_here / "check_r7_parallel_emu.py"), "exec"))
if "adc_live_n" not in S:
    print("(no live readings in this build)")
    raise SystemExit(0)

FULL, SHORT = "--full" in sys.argv, "--short" in sys.argv
COL = {KEYMAP[r][c] - 1: c for r in range(5) for c in range(15) if KEYMAP[r][c]}


class Live(Chip):
    """... that can be wrong in live readings only (or in all but those)."""

    def __init__(self, **kw):
        self.live_off, self.own_off, self.live_wild = {}, {}, 0
        self.kill = None                           # what stops at the next live reading
        self.hits = {}                             # column -> live conversions
        super().__init__(**kw)

    def flag(self, name):
        return self.uc.mem_read(S[name], 1)[0]

    def _convert(self, n, conv):
        live = self.flag("adc_live_now")
        if live and self.kill:
            self.dead.add(self.kill)
            self.kill = None
        cols, ch = self.columns(), conv[3]
        v = super()._convert(n, conv)
        if len(cols) == 1 and ch in PIN_CH:
            k = KEYMAP[PIN_CH[ch]][cols[0]] - 1
            if live:
                self.hits[cols[0]] = self.hits.get(cols[0], 0) + 1
                v += self.live_off.get(k, 0) + (self.rng.randrange(-self.live_wild, self.live_wild + 1)
                                                if self.live_wild else 0)
            else:
                v += self.own_off.get(k, 0)
        return max(0, min(4095, v))

    def ring(self):
        """The live readings there are: (cycles, {key: raw16})."""
        out = []
        for i in range(4):
            cyc, n, *k = struct.unpack("<IB3B3H2x", bytes(self.uc.mem_read(S["adc_live_ring"] + 16 * i, 16)))
            out.append((cyc, dict(zip(k[:n], k[3:]))))
        return out

    def down(self, k, on=True, mm=1.0):
        self.level[k] = self.rest[k] + int(760 * mm * on)

    def isp(self, k):
        return bool(self.r32(S["matrix_pressed"] + 4 * (k // 32)) >> (k % 32) & 1)


def play(**kw):
    c = Live(**kw)
    assert c.main(S["analog_init"]), "analog_init"
    # (the settings: every key as it comes, Rapid Trigger and Intent Trigger)
    assert c.main(S["matrix_init"], limit_us=2_000_000), "matrix_init"
    c.rest = list(c.level)
    c.loop(8_000)
    return c


def scan_us(c, us=6000):
    f0, c0 = c.r32(S["adc_frame_count"]), c.r32(S["adc_frame_cycles"])
    c.loop(us)
    f1, c1 = c.r32(S["adc_frame_count"]), c.r32(S["adc_frame_cycles"])
    return (c1 - c0) / MHZ / max(1, f1 - f0)


def state(c):
    ctx = c.uc.context_save()
    c.uc.reg_write(UC_ARM_REG_R0, RAM + 0x18000)
    c.call("analog_scan_state")
    c.uc.context_restore(ctx)
    return list(c.uc.mem_read(RAM + 0x18000, 8))


def visits(c, us=6000):
    """Live readings a second of each column, and the scan's time."""
    h0 = c.r32(S["adc_live_head"])
    c.hits = {}
    t = c.t
    s = scan_us(c, us)
    h = c.r32(S["adc_live_head"]) - h0
    return h, (c.t - t) / MHZ, s


# 1
c = play()
h, us, idle = visits(c)
check(h == 0 and not c.hits, f"1 live readings with nobody there {h}")
check(idle < 299, f"1 a scan {idle:.1f} us")
print(f"1 nobody plays: no live readings, a scan {idle:.1f} us")

# 2
sets = {"W held": [17], "W and S held (one column)": [17, 32], "A S D W held": [17, 31, 32, 33],
        "six keys, six columns": [17, 19, 35, 52, 24, 12]}
for name, keys in sets.items():
    for k in keys:
        c.down(k)
    c.loop(8_000)
    h, us, s = visits(c)
    bad = [(k, v, c.level[k]) for _, r in c.ring() for k, v in r.items() if abs(v - 16 * c.level[k]) > 8]
    check(not bad, f"2 {name}: wrong live readings {bad[:4]}")
    check(all(c.isp(k) for k in keys) and sum(c.isp(k) for k in range(N_KEYS)) == len(keys), f"2 {name}: pressed")
    check(set(c.hits) <= {COL[k] for k in keys} and h > 0, f"2 {name}: columns {c.hits}")
    check(s < 1.16 * idle, f"2 {name}: a scan {s:.0f} us")
    n = len(set(c.hits))
    print(f"2 {name}: a live reading every {us / h:.0f} us, a held key read every "
          f"{us / (h / n + us / s):.0f} us, a scan {s:.0f} us ({100 * (s / idle - 1):+.0f} %)")
    for k in keys:
        c.down(k, False)
    c.loop(8_000)
    check(not any(c.isp(k) for k in range(N_KEYS)), f"2 {name}: not let go")
# one that moves: 20 to 60 % of its way and back, 100 mm/s
import math
for name, held in (("one key moves", []), ("one key moves, W held", [17])):
    for k in held:
        c.down(k)
    c.loop(8_000)
    h0, t0, f0 = c.r32(S["adc_live_head"]), c.t, c.r32(S["adc_frame_count"])
    c.hits = {}
    while c.t < t0 + 10_000 * MHZ:
        c.level[36] = c.rest[36] + int(760 * (.4 - .2 * math.cos((c.t - t0) / MHZ / 5000 * 3.14)))
        c.loop(20)
    us, h = (c.t - t0) / MHZ, c.r32(S["adc_live_head"]) - h0
    s = us / (c.r32(S["adc_frame_count"]) - f0)
    m = c.hits.get(COL[36], 0) / 9                 # (3 ADCs x 3)
    print(f"2 {name}: it is read every {us / (m + us / s):.0f} us, a scan {s:.0f} us")
    check(us / (m + us / s) < 110, f"2 {name}: too seldom")
    c.level[36] = c.rest[36]
    for k in held:
        c.down(k, False)
    c.loop(8_000)
check(c.par() and c.faults() == 0 and not c.problems, f"2 {c.faults()} {c.problems[:3]}")
check(not c.flag("adc_live_bad"), "2 the check said no")

# 6 (called below)
def scan22(c, put, on):
    a = RAM + 0x18000
    c.uc.mem_write(a, bytes([0xDE, 22, put, on]) + bytes(60) + bytes(64))
    ctx = c.uc.context_save()
    c.uc.reg_write(UC_ARM_REG_R0, a)
    c.uc.reg_write(UC_ARM_REG_R0 + 1, a + 64)
    c.uc.reg_write(UC_ARM_REG_R0 + 2, a + 128)
    c.call("soul_command")
    ok = c.uc.reg_read(UC_ARM_REG_R0) & 0xFF
    c.uc.context_restore(ctx)
    return ok, list(c.uc.mem_read(a + 64, 4))


def six(c):
    c.down(17)
    c.loop(8_000)
    got = [scan22(c, 0, 0)]
    for on in (0, 1):
        got.append(scan22(c, 1, on))
        c.loop(2_000)
        got.append((visits(c)[0] > 0, c.isp(17)))
    check(got == [(1, [0, 0, 1, 1]), (1, [0, 0, 0, 1]), (False, True), (1, [0, 0, 1, 1]), (True, True)], f"6 {got}")
    check(scan22(c, 0, 2)[0] == 0 and not c.problems, "6 a bad request")
    print("6 SCAN 22: on, off (no live readings, W still down), on again")
    c.down(17, False)
    c.loop(8_000)


if SHORT:
    six(c)

# 3
c = c if SHORT else play(offset={1: 0, 2: 6, 3: -7}, noise={1: 2.0, 2: 2.0, 3: 2.0})
r = random.Random(4)
moves, t0 = {}, c.t
while not SHORT and c.t < t0 + (700_000 if FULL else 60_000) * MHZ:
    for k in r.sample(range(N_KEYS), 2):           # up or down again, 350 to 800 mm/s
        if k not in moves or c.t > moves[k][2] + moves[k][3]:
            a = moves[k][1] if k in moves else 0
            moves[k] = (a, 0 if a else 1, c.t, r.uniform(6000, 14000) * MHZ)
    end = c.t + 3000 * MHZ
    while c.t < end:
        for k, (a, b, t1, d) in moves.items():
            x = max(0, min(1, (c.t - t1) / d))
            x = a + (b - a) * x * x * x * (10 - 15 * x + 6 * x * x)
            c.level[k] = c.rest[k] + int(760 * x * (.4 + .6 * x))
        c.loop(40)
n = c.r32(S["adc_live_head"])
check(not c.flag("adc_live_bad") and c.par() and not c.problems and state(c)[7] == 0, f"3 {state(c)} {c.problems[:3]}")
if not SHORT:
    print(f"3 {(c.t - t0) / MHZ / 1000:.0f} ms of fast strokes, ADCs 13 counts apart: {n} live readings, nothing wrong with them")

# 4
for name, kw, caught in (("40 off", dict(live_off={17: 40}), True), ("40 the other way", dict(live_off={17: -40}), True),
                         ("20 off", dict(live_off={17: 20}), True), ("wild (+-250)", dict(live_wild=250), True),
                         ("its column's own readings 60 off", dict(own_off={17: 60}), True),
                         ("6 off", dict(live_off={17: 6}), False)):
    if not FULL and name not in ("20 off", "wild (+-250)", "6 off") or SHORT and name != "20 off":
        continue
    c = c if SHORT else play(noise={1: 1.0, 2: 1.0, 3: 1.0})
    c.down(17)
    c.loop(8_000)
    check(c.isp(17), f"4 {name}: W not down")
    for a, b in kw.items():
        setattr(c, a, b)
    t0 = c.t
    while not c.flag("adc_live_bad") and c.t < t0 + (100_000 if caught else 30_000) * MHZ:
        c.loop(1000)
    ms = (c.t - t0) / MHZ / 1000
    check(bool(c.flag("adc_live_bad")) == caught, f"4 {name}: caught {bool(c.flag('adc_live_bad'))}")
    if caught:
        c.loop(5000)
        c.own_off = {}
        h, us, s = visits(c)
        check(h == 0 and s < 299 and c.par() and state(c)[7] == 3, f"4 {name}: {h} {s} {state(c)}")
        c.down(33)                                 # D, then all up
        c.loop(8_000)
        check(c.isp(17) and c.isp(33), f"4 {name}: keys down {c.isp(17)} {c.isp(33)}")
        c.down(33, False), c.down(17, False)
        c.loop(8_000)
        check(not any(c.isp(k) for k in range(N_KEYS)), f"4 {name}: not let go")
        print(f"4 live readings {name}: none any more after {ms:.0f} ms, the scan and every key go on")
    else:
        print(f"4 live readings {name}: let through (30 ms)")
    check(not c.problems, f"4 {name}: {c.problems[:3]}")

# 5
for name, what in (("ADC2 stops", "adc2"), ("ADC3 stops", "adc3"), ("ADC1 stops", "adc1"),
                   ("DMA stream 1 stops", "dma1"), ("the timer misses once", "tim")):
    if not FULL and what not in ("adc3", "tim") or SHORT:
        continue
    c = play()
    c.down(17)
    c.loop(8_000)
    c.kill = what
    t0 = c.t
    while c.kill or c.par():
        c.loop(200)
        assert c.t < t0 + 60_000 * MHZ, name
        if what in ("adc1", "tim") and not c.kill and not c.next_event():
            c.dead.discard(what)
    c.dead.discard(what) if what in ("adc1", "tim") else None
    c.loop(10_000)
    check(not c.par() and not c.wrong() and c.flag("adc_live_n") == 0, f"5 {name}: {c.par()} {c.wrong()[:5]}")
    check(c.isp(17), f"5 {name}: W let go")
    c.down(17, False)
    c.loop(8_000)
    check(not c.isp(17) and not c.problems, f"5 {name}: {c.problems[:3]}")
    print(f"5 {name} in a live reading: ADC1 alone, no live readings, every key right")

if not SHORT:
    six(play())
if FAILS:
    print(f"FAILED: {len(FAILS)}")
    raise SystemExit(1)
print("all ok")
