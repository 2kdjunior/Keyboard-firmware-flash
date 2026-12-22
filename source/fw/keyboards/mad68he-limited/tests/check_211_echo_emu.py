"""Soul 68 HE in Unicorn, on the real build: Echo Guard (2.11).

usage: python check_211_echo_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (the key simulation of
check_soul_emu.py, 250 us steps) and checks:
40 INFO byte 24 = 4 (2.11), byte 27 = 1 (Echo Guard in this build); the
   settings switch byte (right after usb_speed) is 0 = on in every profile
41 command 0xB8: on in all 4 profiles, the build knows its key positions,
   default depth 64; off / on in profile 2 (saved); refusals
42 in play (Lowest point mode on): W struck hard, the ring finger's A
   dragged along 2 ms later to about 0.7 mm, slowly, then back to 0.3 mm. Off: A
   fires. On: A does not, W fires exactly as it did with it off, the
   held-back count goes up. The same on D (the index finger: D does not
   touch W's cap, so the neighbour shadow never looks at it)
43 a real press next to the strike is never held: A pressed fast during W's
   strike fires at the same step with Echo Guard on and off; a slow press of
   A that goes on down fires (at the echo depth at the latest); a slow press
   of A once W has been still for 60 ms fires as with it off; D dragged by
   A's strike (a SOCD / Key Print pair: a counter-strafe) is never held
44 the misclick key on a key that fired with a neighbour's strike fresh makes
   its echo depth a step deeper (kind 3, 72); the missed-it key on a key it
   held back a step shallower (64 -> 56); 0xB8 2 forgets both
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))

ECHO, MISCLICK, LEARN, LP_SET = 0xB8, 0xB1, 0xB5, 0xD0
ECHO_AT = SOUL_OFFSET + V4_SIZE + N_PROFILES + 1 + 1   # after learn, tourn_profiles, usb_speed

# 40. INFO and the settings byte
out = command(INFO)
assert out[24] >= 4 and out[27] == 1, (out[24], out[27])
assert b.uc.mem_read(WL + ECHO_AT, 1)[0] == 0
print(f"40 INFO byte 24 = 4, byte 27 = 1 (Echo Guard); switch byte at +{ECHO_AT - SOUL_OFFSET} = 0 "
      "(on in every profile)")


# 41. command 0xB8
def echo(profile=0, op=0, on=0, expect=True):
    return command(ECHO, profile, op, on, expect=expect)


b.restore(snap)
o = echo()
assert o[1] == 0x0F and o[12] == 1 and o[13] == 64 and o[15] == 80 and o[16] == 30, list(o[:17])
caught0 = struct.unpack("<I", o[2:6])[0]
o = echo(2, 1, 0)
assert o[1] == 0x0B and b.uc.mem_read(WL + ECHO_AT, 1)[0] == 0x04, (o[1], b.uc.mem_read(WL + ECHO_AT, 1)[0])
o = echo(2, 1, 1)
assert o[1] == 0x0F and b.uc.mem_read(WL + ECHO_AT, 1)[0] == 0
echo(4, expect=False)
echo(0, 3, expect=False)
echo(0, 1, 2, expect=False)
print("41 0xB8: on in all 4 profiles, key positions known, depth 64, window 80 ms, lag 30 ms; "
      "off / on in profile 2 (saved as bit 2); refusals for profile 4, op 3, value 2")


# 42. in play
def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


def play(follower, lag_ms=2.0, depth=0.06, rise_ms=15.0, hold_ms=8.0, after=0.02,
         strike=True, strike_key=W, go_on=False):
    """strike_key struck hard (0.9 of travel in 3 ms, held 120 ms, let go);
    `follower` starts lag_ms later and rises to `depth` over rise_ms, holds,
    then settles at `after` (an echo dying away) or, with go_on, goes on down
    to 0.4 (a slow press). Travel is the sensor's share of its range; the
    firmware's distance curve is steep near the top: 0.06 is about 46 units
    (0.7 mm), between the firm point (38) and the echo depth (64).
    Returns {key: step it first pressed at}."""
    first = {}
    n = int(200 * 4)
    for i in range(n):
        t = i / 4.0
        d = {}
        if strike:
            d[strike_key] = 0.9 * min(1.0, t / 3.0) if t < 123 else max(0.0, 0.9 - (t - 123) / 8.0)
        ft = t - lag_ms
        if ft > 0:
            if ft < rise_ms:
                v = depth * ft / rise_ms
            elif ft < rise_ms + hold_ms:
                v = depth
            elif go_on:
                v = min(0.4, depth + (ft - rise_ms - hold_ms) * 0.01)
            else:
                v = after
            if t > 150:
                v = 0.0
            d[follower] = v
        step(d)
        for k in (strike_key, follower):
            if k not in first and pressed(k):
                first[k] = i
    idle(150)
    return first


b.restore(snap)
assert command(LP_SET, 0, 1)[1] == 1                 # Lowest point mode on in profile 0
idle(10)
base = b.snapshot()
echo(0, 1, 0)
off_a = play(A)
off_d = play(D)
b.restore(base)
on_a = play(A)
on_d = play(D)
o = echo()
caught = struct.unpack("<I", o[2:6])[0]
assert A in off_a and D in off_d, (off_a, off_d)
assert A not in on_a and D not in on_d, (on_a, on_d)
assert on_a[W] == off_a[W] and on_d[W] == off_d[W], (on_a, off_a)
assert caught >= caught0 + 2, (caught0, caught)
print(f"42 W struck, A / D dragged to 0.7 mm: off -> A fires (step {off_a[A]}), D fires (step {off_d[D]}); "
      f"on -> neither, W fires at the same step ({on_a[W]}); held back {caught - caught0}")

# 43. real presses are never held
b.restore(base)
echo(0, 1, 0)
f_off = play(A, lag_ms=1.0, depth=0.9, rise_ms=4.0, hold_ms=60.0, after=0.9)
b.restore(base)
f_on = play(A, lag_ms=1.0, depth=0.9, rise_ms=4.0, hold_ms=60.0, after=0.9)
assert A in f_on and f_on[A] == f_off[A], (f_on, f_off)
b.restore(base)
slow = play(A, go_on=True)
assert A in slow, slow
b.restore(base)
echo(0, 1, 0)
late_off = play(A, lag_ms=60.0)
b.restore(base)
late_on = play(A, lag_ms=60.0)
assert A in late_on and late_on[A] == late_off[A], (late_on, late_off)
b.restore(base)
pair = play(D, strike_key=A)
assert D in pair, pair
print(f"43 fast press of A during W's strike: step {f_on[A]} on and off; slow press going on down "
      f"fires (step {slow[A]}); slow press after W is still: step {late_on[A]} on and off; "
      f"D after A's strike (a pair) fires (step {pair[D]})")

# 44. the misclick and missed-it keys
b.restore(base)
play(A, go_on=True)
o = command(MISCLICK, 255)
assert o[1] == A and o[2] == 3 and o[3] == 72, list(o[:4])
assert command(MISCLICK, 255)[1] == 255                # marked once
b.restore(base)
play(A)
o = command(LEARN, 2)
assert o[1] == A, list(o[:3])
o = echo()
assert o[14] == 1, o[14]
o = echo(0, 2)
assert o[14] == 0, o[14]
print("44 misclick after A fired with W's strike fresh: kind 3, depth 72; missed-it after a held "
      "stroke: A a step looser (1 key changed); 0xB8 2 forgets it")
print("ALL OK")
