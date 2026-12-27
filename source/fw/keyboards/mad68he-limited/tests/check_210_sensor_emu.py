"""Soul 68 HE 2.10 sensor reading in Unicorn, on the real build.

usage: python check_210_sensor_emu.py firmware.elf   (raw.bin next to it)

Boots and drives the real matrix_recalibrate() / matrix_scan() exactly like
check_207_matrix_emu.py (its code up to test 1 is run first): sensor levels go
into the ADC values and through the firmware's own filter, one ADC frame per
650 us. Each key can have its own sensor noise (counts per frame, the 3-sample
average the ADC delivers) and a finger tremor.

1 noise gate + common-shift removal (research/swarm-2026-12-19/sensors.md #1):
  every key drifting up 60 counts together in 1 s (supply, LED current) fires
  nothing, with every key at 0.1 mm
2 rest at the idle mean, gate at mean + 5.5 sigma (sensors.md #2): a quiet key
  (noise 0.4) and a noisy one (1.2) both read 0 at rest, and a 0.1 mm point
  fires at the same depth on both; until a key's noise is measured (the
  first second) the old rest and gate
3 Rapid Trigger noise guard (sensors.md #3): a key let go by Rapid Trigger 0.06
  mm and held at 0.3 mm with sensor noise and a finger tremor never flips; a
  real let-go and re-press still work
4 release-rebound guard (features-new.md #3): after a fast let-go the stem
  bounces 0.11-0.30 mm off the top for 1.5-3 ms: no second press, with plain
  Rapid Trigger 0.1 mm Continuous, Intent Trigger + Rapid Trigger, Ultra Click
  and a plain 0.1 mm key; a real re-tap 10 ms after the top-out still fires
  (by 0.3 mm), one 15 ms after where the same press from rest does
5 "Check my keys" (sensors.md #7): after the key stats reset (0xD6 op 1) each
  key's bottom is its deepest settled press, lower than before too; a press
  short of 60 % changes nothing; saved after 30 s idle once the program has
  read the result (r9, check_r9_capture_emu.py); outside the check the travel
  still only grows
6 a key whose rest was taken some other way (well over its boot value plus
  the 10-count tracking limit) keeps it: the mean never pulls it down to the
  limit (the limit only stops a rise)

Each part is checked on a build that has it, by its own symbol (3.1.1 asked
one symbol, gate16, for all of them: the MAD68 builds have no mean rest since
2.10.2, so none of parts 1 to 5 was ever checked there). The MAD68 has to have
3 to 6; a build with none of them fails.
"""
import math
import re
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_matrix_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. filter")], str(_here / "check_207_matrix_emu.py"), "exec"))

KEY_STATS = 0xD6
COMMON = "cm16" in S                      # 1 (MATRIX_COMMON_MODE)
MEAN = "gate16" in S                      # 2 (MATRIX_MEAN_REST)
GUARD = "rt_ext_adc" in S                 # 3 (MATRIX_RT_GUARD)
REBOUND = "rebound" in S                  # 4 (SOUL_REBOUND)
CAPTURE = "capture_on" in S               # 5 (MATRIX_BOTTOM_CAPTURE_MS)
checked = []
_lut_src = (_here.parents[3] / "core" / "bench" / "distance_lut.h").read_text()
LUT = [int(x) for x in re.findall(r"\d+", _lut_src[_lut_src.index("distance_lut[] = {"):].split("}")[0])]
assert len(LUT) == 1024, len(LUT)


def units(counts, span=INIT):
    """Travel units of a reading `counts` past rest (libhmk's table)."""
    if counts <= 0:
        return 0
    if counts >= span:
        return 255
    return LUT[int(counts * 1023 // span)]


def counts_for(u, span=INIT):
    """Least counts past rest that read at least u units."""
    c = 0
    while units(c, span) < u:
        c += 1
    return c


SIG = {}                                  # per-key noise (counts), others noise[0]
TREMOR = {}                               # per-key (amplitude counts, Hz)
POS = {}                                  # per-key extra travel in counts (float)


def write_adc():
    vals = []
    t = T_US[0] / 1e6
    for k in range(N_KEYS):
        v = level[k] + POS.get(k, 0.0)
        s = SIG.get(k, noise[0])
        if s:
            v += rng.gauss(0, s)
        if k in TREMOR:
            a, hz = TREMOR[k]
            v += a * math.sin(2 * math.pi * hz * t)
        vals.append(4095 - max(0, min(4095, round(v))))
    b.uc.mem_write(S["adc_values"], struct.pack(f"<{N_KEYS}H", *vals))


def u16(sym, k):
    return struct.unpack("<H", bytes(b.uc.mem_read(S[sym] + 2 * k, 2)))[0]


def plain(k, ap, rt=0, cont=0, flags=F_PRINT):
    command(SET_ACT, 0, k, 1, ap, rt, rt, cont)
    set_keys(0, k, [[flags, 0, 0, 6, 8, 8]])


def start(sig=None, others=0.3, tremor=None, settle=True):
    """Fresh settings, recalibrate; with settle, 2.4 s at rest in 10 ms
    frames (every key measured, its rest at the mean)"""
    b.restore(fresh)
    level[:] = LEVEL
    SIG.clear()
    SIG.update(sig or {})
    TREMOR.clear()
    TREMOR.update(tremor or {})
    POS.clear()
    noise[0] = others
    set_time(20_000_000)
    recalibrate()
    if settle:
        frames(240, 10_000)


P01 = 6                                   # 0.10 mm on a 4.0 mm switch (Ultra Click point)
C01 = counts_for(P01)
print(f"(0.10 mm = {P01} units = {C01} counts past rest at the initial travel {INIT}; "
      f"checked here: {[n for n, on in enumerate((COMMON, MEAN, GUARD, REBOUND, CAPTURE, True), 1) if on]})")
if "mad68" in str(ELF):
    assert GUARD and REBOUND and CAPTURE, "the MAD68 build has lost a guard (or its symbol a name)"

# 1. common shift: every key 60 counts up over 1 s, every key at 0.1 mm
start(others=0.0)
frames(20)
for off in range(0, N_KEYS, 15):
    n = min(15, N_KEYS - off)
    command(SET_ACT, 0, off, n, *([P01, 0, 0, 0] * n))
for off in range(0, N_KEYS, 9):
    n = min(9, N_KEYS - off)
    set_keys(0, off, [[F_PRINT, 0, 0, 6, 8, 8]] * n)
fired = set()
steps = 100                                            # 10 ms frames
for i in range(1, steps + 1):
    for k in range(N_KEYS):
        POS[k] = 60.0 * i / steps
    fired |= frames(1, 10_000, watch=range(N_KEYS))
fired |= frames(100, watch=range(N_KEYS))
worst = max(ks(k)[3] for k in range(N_KEYS))
print(f"1 every key 60 counts up together over 1 s, every point at 0.1 mm: {len(fired)} keys fired, "
      f"deepest reading after {worst}")
if COMMON:
    assert not fired, sorted(fired)
    checked.append(1)

# 2. mean rest: a quiet and a noisy key
Q, N = 20, 22
start({Q: 0.4, N: 1.2}, settle=False)
plain(Q, P01)
plain(N, P01)
early = {Q: 0, N: 0}
for _ in range(int(400_000 / FRAME_US)):              # the first 0.4 s: the old rest and gate
    frame()
    for k in (Q, N):
        early[k] = max(early[k], ks(k)[3])
if MEAN:
    assert u16("gate16", Q) == 0 and u16("gate16", N) == 0, "ready too soon"
frames(200, 10_000)
if MEAN:
    gq, gn = u16("gate16", Q), u16("gate16", N)
    assert gq and gn, "not ready after 2.4 s"
    assert all(abs(ks(k)[1] - LEVEL[k]) <= 1 for k in (Q, N)), [ks(k)[1] - LEVEL[k] for k in (Q, N)]
    assert gq < gn and gq >= 32, (gq, gn)
at_rest = {Q: 0, N: 0}
deep_rest = {Q: 0, N: 0}
for _ in range(int(2_000_000 / FRAME_US)):
    frame()
    for k in (Q, N):
        d = ks(k)[3]
        at_rest[k] += d > 0
        deep_rest[k] = max(deep_rest[k], d)
        assert not ks(k)[4], f"key {k} fired at rest"
fire = {Q: [], N: []}
for k in (Q, N):
    for _ in range(6):
        lv = 0.0
        while not ks(k)[4]:
            lv += 0.25
            POS[k] = lv
            frame()
            assert lv < 40, "never fired"
        fire[k].append(lv)
        POS[k] = 0.0
        frames(60)
avg = {k: sum(v) / len(v) for k, v in fire.items()}
# The same with the noise stopped (each key keeps the rest and gate it
# measured): where each key's 0.1 mm point really is
SIG[Q] = SIG[N] = 0.0
frames(20)
exact = {}
for k in (Q, N):
    lv = 0
    while not ks(k)[4]:
        lv += 1
        level[k] = LEVEL[k] + lv
        frames(3)
        assert lv < 40, "never fired"
    exact[k] = lv
    level[k] = LEVEL[k]
    frames(40)
rest_off = {k: ks(k)[1] - LEVEL[k] for k in (Q, N)}
print(f"2 quiet key (noise 0.4) / noisy key (1.2): rest {rest_off[Q]:+d} / {rest_off[N]:+d} from the true mean"
      + (f", gate {u16('gate16', Q) / 16:.1f} / {u16('gate16', N) / 16:.1f} counts" if MEAN else "")
      + f"; 2 s at rest: {at_rest[Q]} / {at_rest[N]} frames read above 0 (deepest {deep_rest[Q]} / "
      f"{deep_rest[N]}); first 0.4 s deepest {early[Q]} / {early[N]}; the 0.1 mm point is {exact[Q]} / "
      f"{exact[N]} counts past the true rest ({C01} expected); with the noise, 6 slow presses fired "
      f"{avg[Q]:.2f} / {avg[N]:.2f} counts past it on average")
assert at_rest[Q] == 0 and at_rest[N] == 0, at_rest
# (Without the mean the rest is the low edge of the noise: 2 counts under)
assert all(abs(exact[k] - C01) <= 2 for k in (Q, N)), (exact, C01)
if MEAN:
    checked.append(2)
    assert exact[Q] == exact[N] and abs(exact[Q] - C01) <= 1, (exact, C01)
    assert abs(avg[Q] - avg[N]) <= 1.5, avg

# 3. Rapid Trigger 0.06 mm (4 units), held at 0.3 mm after a let-go, with
# noise 0.7 and a 0.01 mm tremor (0.5 counts, 9 Hz), 10 s
R = 20
start({R: 0.7}, tremor={R: (0.5, 9.0)})
plain(R, P01, rt=4, cont=0)
c03, c05 = counts_for(19), counts_for(32)
for i in range(1, 21):                                 # down to 0.5 mm in 13 ms
    POS[R] = c05 * i / 20
    frame()
assert ks(R)[4], "not pressed"
frames(40)
for i in range(1, 6):                                  # let go to 0.3 mm, quickly
    POS[R] = c05 - (c05 - c03) * i / 5
    frame()
frames(10)
assert not ks(R)[4], "Rapid Trigger did not let go"
flips, was = 0, False
for _ in range(int(3_000_000 / FRAME_US)):
    frame()
    p = bool(ks(R)[4])
    flips += p != was
    was = p
held_d = ks(R)[3]
# A real re-press and let-go from there, 12 counts (0.15 mm) as in 2.10 and 4
# more than the noise takes: a change inside the key's noise floor is none (10
# counts at this noise), so 12 is where it only just counts. How many frames
# after the end of the way there (and back) it comes
def there_and_back(push):
    b.restore(snap3)
    set_time(T3)
    late = []
    for way in (1, 0):
        for i in range(1, 41):
            x = min(i, 10) / 10
            POS[R] = c03 + push * (x if way else 1 - x)
            frame()
            if bool(ks(R)[4]) == bool(way):
                late.append(i - 10)
                break
        else:
            late.append(None)
        # (Held a moment: turned round while the reading still goes down, 14
        # counts of finger are 8 of reading, less than the noise takes)
        frames(20)
    return late


snap3, T3 = b.snapshot(), T_US[0]
FLOOR = b.uc.mem_read(S["noise_floor"] + R, 1)[0] if "noise_floor" in S else 0
real = max(12, FLOOR + 4)
# (6 counts are more than the 0.06 mm asked for, but less than the noise takes:
# only the guard says no)
six, twelve, more = there_and_back(6), there_and_back(12), [there_and_back(real) for _ in range(3)]
print(f"3 Rapid Trigger 0.06 mm, let go to 0.3 mm ({c03} counts, reads {held_d}) and held 3 s with noise "
      f"0.7 and a 0.01 mm tremor: {flips} flips; noise floor {FLOOR}; [press, let-go] in frames after the "
      f"end of the way: 6 counts {six}, 12 counts {twelve}, {real} counts {more}")
if GUARD:
    checked.append(3)
    assert flips == 0, flips
    assert six[0] is None, six
    assert all(x is not None and x <= 3 for run in more for x in run), more

# 4. release rebound after a fast let-go
SPAN = INIT


def mm_counts(mm):
    return counts_for(round(mm * 255 / 4.0))


def bounce_run(k, amp_mm, per_ms, retap_ms=None):
    """Press k fully, hold 30 ms, let go at 0.6 mm/ms, bounce; returns
    (presses, deepest distance during the bounce, distance at the re-tap press)."""
    presses, was = 0, bool(ks(k)[4])
    deep, retap_at = 0, None
    full = SPAN + 20
    t0 = T_US[0]
    rel_ms = 4.0 / 0.6
    amp = mm_counts(amp_mm)
    end = 10 + 30 + rel_ms + (25 if retap_ms is not None else 14)
    while (T_US[0] - t0) / 1000 < end:
        ms = (T_US[0] - t0) / 1000
        if ms < 10:
            x = full * ms / 10
        elif ms < 40:
            x = full
        elif ms < 40 + rel_ms:
            x = full * (1 - (ms - 40) / rel_ms)
        else:
            tb = ms - 40 - rel_ms
            x = 0.0
            if tb < per_ms:
                x = amp * math.sin(math.pi * tb / per_ms)
            elif 2 * per_ms <= tb < 3 * per_ms:
                x = 0.4 * amp * math.sin(math.pi * (tb - 2 * per_ms) / per_ms)
            if retap_ms is not None and tb >= retap_ms:
                x = mm_counts((tb - retap_ms) * 0.1)          # 0.1 mm/ms
        POS[k] = x
        frame()
        tb = ms - 40 - rel_ms
        p = bool(ks(k)[4])
        if 0 <= tb and (retap_ms is None or tb < retap_ms):
            deep = max(deep, ks(k)[3])
        if p and not was:
            presses += 1
            if presses == 2:
                retap_at = ks(k)[3]
        was = p
    POS[k] = 0.0
    frames(20)
    return presses, deep, retap_at


B = 20
modes = [("plain Rapid Trigger 0.1 mm Continuous", dict(ap=P01, rt=6, cont=1)),
         ("Intent Trigger + Rapid Trigger 0.1 mm", dict(ap=P01, rt=6, cont=1, flags=F_INTENT | F_PRINT)),
         ("Ultra Click + Rapid Trigger", dict(ap=P01, rt=6, cont=1, flags=F_ULTRA | F_PRINT)),
         ("plain key at 0.1 mm", dict(ap=P01))]
ghosts, crossed, runs = [], 0, 0
start({B: 0.4})
snap4 = b.snapshot()
T4 = T_US[0]
for name, cfg in modes:
    for amp in (0.11, 0.20, 0.30):
        for per in ((1.5,) if amp == 0.11 else (1.5, 3.0)):
            b.restore(snap4)
            set_time(T4)
            plain(B, **cfg)
            n, deep, _ = bounce_run(B, amp, per)
            runs += 1
            crossed += deep >= P01
            if n != 1:
                ghosts.append((name, amp, per, n, deep))
retaps = []
for name, cfg in modes:
    b.restore(snap4)
    set_time(T4)
    plain(B, **cfg)
    n, deep, at = bounce_run(B, 0.25, 1.5, retap_ms=10)
    b.restore(snap4)
    set_time(T4)
    plain(B, **cfg)
    n15, _, at15 = bounce_run(B, 0.25, 1.5, retap_ms=15)
    # The same 0.1 mm/ms press from rest, with no let-go before it
    b.restore(snap4)
    set_time(T4)
    plain(B, **cfg)
    t0, first = T_US[0], None
    while first is None:
        POS[B] = mm_counts((T_US[0] - t0) / 1000 * 0.1)
        frame()
        if ks(B)[4]:
            first = ks(B)[3]
    POS[B] = 0.0
    retaps.append((name, n, at, n15, at15, first))
print(f"4 rebound after a fast let-go (0.11-0.30 mm, 1.5-3 ms, then a 40 % second bounce): "
      f"{len(ghosts)} of {runs} gave a second press {ghosts}; {crossed} of {runs} read past 0.1 mm "
      f"after the top-out (filter lag included); a re-tap 10 / 15 ms after the top-out fired at: "
      + ", ".join(f"{nm} {at if n == 2 else f'({n} presses)'} / {at15 if n15 == 2 else f'({n15} presses)'} "
                  f"(from rest {first})" for nm, n, at, n15, at15, first in retaps))
if REBOUND:
    checked.append(4)
    assert not ghosts, ghosts
    # 10 ms: fires, at worst at the guard's 0.3 mm (the filtered reading came
    # back to rest only after the bounce, and the 8 ms count from there)
    assert all(n == 2 and at is not None and at <= 20 + 4 for _, n, at, _, _, _ in retaps), retaps
    # 15 ms: as from rest, or a scan later (0.65 ms at 0.1 mm/ms: 5 units)
    assert all(n15 == 2 and at15 is not None and at15 <= first + 2 + 5 for _, _, _, n15, at15, first in retaps), retaps

# 5. "Check my keys": a key whose real travel (600) is shorter than the
# initial 740
C = 20


def full_press(k, to, hold_ms=150):
    move(k, LEVEL[k] + to, 30)
    frames(int(hold_ms * 1000 / FRAME_US))
    d = ks(k)[3]
    move(k, LEVEL[k], 20)
    frames(60)
    return d, ks(k)[2] - ks(k)[1]


start(others=0.0)
plain(C, 116)
d_before, span_before = full_press(C, 600)
d_before2, span_before2 = full_press(C, 600)
assert span_before2 == INIT, span_before2               # outside the check: only grows
CAPTURE = "capture_span" in S                            # (r9: kept once the program has read it)
command(KEY_STATS, 1)                                    # "Check my keys" starts
command(KEY_STATS, 0, 0)                                 # ... and reads the idle numbers
short_d, short_span = full_press(C, 300)                 # under 60 % of 740: nothing
d1, span1 = full_press(C, 600)
d2, span2 = full_press(C, 560)                           # stops short after a full one: stays
command(KEY_STATS, 0, 0)                                 # the program reads the result
b.flash_writes.clear()
t_rel = T_US[0]
while T_US[0] - t_rel < 31_000_000:
    frame(100_000)
thr = saved_thresholds()[C]
# 3 minutes after the start the check is over: a short press changes nothing
while T_US[0] - t_rel < 200_000_000:
    frame(500_000)
d3, span3 = full_press(C, 500)
print(f"5 a key with 600 counts of travel: outside the check it reads {d_before}/255 at the bottom and keeps "
      f"{span_before2}; in the check a 300 press changes nothing ({short_span}), a full press sets {span1} "
      f"(reads {d1} at the bottom), a shorter press after it keeps {span2}; saved {thr} after 30 s idle; "
      f"after the check a 500 press keeps {span3}")
if CAPTURE:
    checked.append(5)
    assert short_span == INIT and abs(span1 - 600) <= 3 and d1 == 255 and span2 == span1, \
        (short_span, span1, d1, span2)
    assert thr == span1 and span3 == span1, (thr, span3)
    assert b.flash_writes and all(a >= 0x080E0000 for a in b.flash_writes)

# 6. a rest above the boot value + 10, taken some other way, is kept
X = 30
start(others=0.3)
rest0 = ks(X)[1]
b.uc.mem_write(S["boot_rest"] + 2 * X, struct.pack("<H", rest0 - 100))
fired = frames(200, 10_000, watch=[X])
rest1 = ks(X)[1]
print(f"6 boot value 100 under the rest: after 2 s at rest the rest is {rest1 - rest0:+d} from where it was, "
      f"{'pressed' if fired else 'nothing pressed'}")
assert abs(rest1 - rest0) <= 1 and not fired, (rest0, rest1, fired)
checked.append(6)
print("checked:", *checked)
# (Part 6 is every build's: on its own it is not a check of a guard)
assert len(checked) > 1, "nothing of this build was checked"
print("all ok")
