"""Soul 68 HE in Unicorn, on the real build: every key adjusts itself (Soul HE
4.0, firmware 2.18: settings learn[p] bit 1, 0xB5 operation 3, 0xBB).

usage: python check_218_adjust_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_210_live_emu.py (check_207_keys_emu.py's harness:
plain keys in profile 0, Rapid Trigger off, the keyboard report after every
scan). Lowest point mode stays off in the profile all the way. The keys: T
plain with its own point at 2.0 mm, O plain at 20 units, I plain at 6 units
(0.1 mm), U plain at 2.0 mm and set to 20 units only once the switch is on,
P plain with Rapid Trigger 5 / 5, C with Intent Trigger, D with Ultra Click,
3 and 8 for the lock, Fn and a menu key.
1  0xB5 says the build can (byte 7 bit 1); operation 3 sets the switch per
   profile (byte 20, 0xBB byte 2, learn[p] bit 1); a profile or value that
   does not exist is refused; lock and trim leave the bit alone
2  switch off: T fires at its own point only and 0xBB reports nothing for it;
   on: a slow press fires at 0.6 mm (38), 0xBB says point 38, plain learner
3  T's 32nd clean press takes the point to 35, a slow press fires there; every
   32 more a step of 3 down to 13 (0.2 mm), and no further
4  O (own point 20) starts at 20, not at 38. I (own point 6) fires at 13, and
   U (set to 20 with the switch already on) at 38: see DIFFERS there
5  locked: 40 clean presses change no learned value and no point in use (0xBB,
   0xCF); the "on trial" bit of 0xBB does change: see DIFFERS there
6  C (Intent Trigger) plays the same strokes exactly as with Lowest point mode
   on (a quick 0.5 mm tap fires early, a slow press at 38, not at its own
   point), is no plain learner in 0xBB, and learns as one: its 32nd press
   takes the let-go distance a step lower, its 32nd clean one the speed step
   and the firm point; D (Ultra Click) reports the same way
7  Fn and a menu key: 0xBB reports nothing, they fire at their own point, 33
   presses of Fn teach nothing (0xCF counts no press of them)
8  kept: 3 s still and 2 minutes after the save before, everything is written
   (the block 0x4D 0x34 at the end of the settings space, 7 bytes a key);
   after a power cycle 0xBB and 0xCF report the same and the keys play it
9  switch off: every key fires at its own point again, 0xBB reports point 0;
   what was learned stays (0xCF)
10 Rapid Trigger on P: the distance in use is its own 5, then 4 and 3 after 32
   and 64 clean presses, and never under 3; a rise of that much lets go

Where the firmware does something else than docs/PROTOCOL.md and
docs/CHANGES-4.0.md say, the assertion holds what it does, under "DIFFERS".
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_210_live_emu.py").read_text()
exec(compile(_src[: _src.index("\nb.restore(snap)\n# 1. the default Fn layer")],
             str(_here / "check_210_live_emu.py"), "exec"))

LP_MORE, ADJUST = 0xBB, 3                     # 0xB5 operation 3
CAN_ADJUST, LEARN_ALL = 2, 2                  # 0xB5 byte 7, learn[p]
TRIAL, TRIAL_FIRM, PLAIN_LEARNER, LIFT, FIRM_OVER = 7, 2, 8, 16, 64   # 0xBB flags
FIRM_START, FIRM_MIN, FIRM_STEP, LOWER_AFTER, RT_MIN = 38, 13, 3, 32, 3
DEEP = 128                                    # 2.0 mm
PLAIN, LOW, TINY, LATER, RT, EARLY, FRESH, CONTROL = T_KEY, 24, 23, 22, 25, 47, 3, 8
MORE_KEY = 7
MORE_AT = (16384 - (2 + N_KEYS * MORE_KEY)) & ~3   # fw/src/soul.c SOUL_MORE_OFFSET
NOT_EARLY = [F_PRINT, 0, 0, 6, 8, 8]          # neither Intent Trigger nor Ultra Click


def adjust(profile, on, expect=True):
    return command(LEARN_CMD, ADJUST, profile, on, expect=expect)


def more(k):
    """0xBB for one key: its 9 bytes"""
    return list(command(LP_MORE, k)[4:13])


def lp_get(k):
    """0xCF for one key: speed limit, firm point, rest, presses, misclicks"""
    return struct.unpack("<BBBHH", command(LP_GET, k)[4:11])


def set_act(profile, key, a):
    command(SET_ACT, profile, key, 1, *a)


def writes():
    return len(b.flash_writes)


def saved_more(k):
    return list(b.uc.mem_read(WL + MORE_AT + 2 + MORE_KEY * k, MORE_KEY))


def turn():
    """Every key has had its turn in the scan (a key at rest: one in 68)"""
    idle(18)


# A full, ordinary press: 4 mm down in 8 ms, 24 ms at the bottom, up in 6 ms,
# 14 ms until the next one
DOWN = [tr(255 * i / 6) for i in range(1, 7)]
UP = [tr(255 * i / 4) for i in range(3, -1, -1)]


def press(keys, n=1):
    for _ in range(n):
        for t in DOWN:
            step({k: t for k in keys}, dt_us=1333)
        step({k: 1.0 for k in keys}, dt_us=24_000)
        for t in UP:
            step({k: t for k in keys}, dt_us=1500)
        step({}, dt_us=14_000)


def fires_at(k, top, start=0, coarse=8):
    """A slow press: key k sinks a unit a scan (2 units/ms) from `start` to
    `top` units (`coarse` units a scan before that), then goes all the way down
    and back like any press, so it is a clean one. Returns the travel the key
    first pressed at (None: not by `top`)."""
    at = None
    for u in list(range(coarse, start, coarse)) + list(range(start + 1, top + 1)):
        step({k: tr(u)}, dt_us=500)
        if at is None and pressed(k):
            at = distance(k)
    for i in (1, 2, 3):
        step({k: tr(top + (255 - top) * i / 3)}, dt_us=1000)
    step({k: 1.0}, dt_us=24_000)
    for t in UP:
        step({k: t}, dt_us=1500)
    step({}, dt_us=14_000)
    return at


def near(at, point):
    """(a unit of travel is about one count of the readings near the top)"""
    return at is not None and point <= at <= point + 1


def quick_tap(k):
    """0.5 mm in 3 ms, 50 ms there, back: the travel it fired at (None: not)"""
    first = move([k], 0.0, tr(32), 3)
    first.update(move([k], tr(32), tr(32), 5))
    step({k: tr(32)}, dt_us=45_000)
    move([k], tr(32), 0.0, 3)
    step({}, dt_us=14_000)
    return first.get(k)


def shallow(k, to=46):
    """A slow press that goes barely past the point and straight back up (to
    the learner: a misclick). Returns the travel it fired at."""
    at = None
    for u in list(range(2, to + 1, 2)) + list(range(to - 4, -1, -4)) + [0]:
        step({k: tr(u)}, dt_us=1000)
        if at is None and pressed(k):
            at = distance(k)
    step({}, dt_us=14_000)
    return at


def rt_rise(k):
    """Down to 200 units in 6 ms, then up a unit a scan: the rise that let the
    key go (then all the way up: a clean press)"""
    for i in range(1, 7):
        step({k: tr(200 * i / 6)}, dt_us=1000)
    assert pressed(k)
    top, rise = distance(k), None
    for u in range(1, 11):
        step({k: tr(200 - u)}, dt_us=500)
        if rise is None and not pressed(k):
            rise = top - distance(k)
    for u in (150, 100, 50, 0):
        step({k: tr(u)}, dt_us=1500)
    step({}, dt_us=14_000)
    return rise


b.restore(snap)
T_US[0] = 10_000_000
for k in (PLAIN, LATER, FRESH, CONTROL):
    set_act(0, k, [DEEP, 0, 0, 0])
set_act(0, LOW, [20, 0, 0, 0])
set_act(0, TINY, [6, 0, 0, 0])
set_act(0, RT, [116, 5, 5, 0])
for k in (PLAIN, LOW, TINY, LATER, RT, FRESH, CONTROL):
    set_keys(0, k, [NOT_EARLY])
set_keys(0, EARLY, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
assert soul_key(0, D)[0] & F_ULTRA and soul_key(0, A)[0] & F_INTENT     # (the harness left them so)
command(SET_KEYMAP, 0, 0, MENU, 1, SP_MISSED)
assert keymap(0, 0)[FN] == MO1 and MO1 >= 0xA0 and SP_MISSED >= 0xA0
turn()

# 1. capability and the switch
out = command(LEARN_CMD, 0)
assert out[7] & CAN_ADJUST and out[20] == 0 and out[1] == 0, list(out[:21])
# DIFFERS: the documents call this firmware 2.18 (INFO byte 24 = 18 - 7 = 11); this build answers 10 and its
# updater file is named v2.17 (tools/fwversions.py SOUL = "2.17"). The program goes by 0xB5 byte 7, not by this.
rev = command(INFO)[24]
assert rev >= 10, rev
bb = command(LP_MORE, 0)
assert (bb[1], bb[2], bb[3], bb[58], bb[59]) == (1, 0, 6, 0, 1), (list(bb[:4]), bb[58], bb[59])
assert command(LP_MORE, N_KEYS - 2)[3] == 2
command(LP_MORE, N_KEYS, expect=False)            # past the last key
out = adjust(0, 1)
assert out[20] == 1 and out[7] & CAN_ADJUST and learn_byte(0) == LEARN_ALL, (out[20], learn_byte(0))
assert command(LEARN_CMD, 0)[20] == 1 and command(LP_MORE, 0)[2] == 1
assert adjust(2, 1)[20] == 0b101 and command(LP_MORE, 0)[2] == 0b101 and learn_byte(2) == LEARN_ALL
assert adjust(2, 0)[20] == 1 and learn_byte(2) == 0
adjust(N_PROFILES, 1, expect=False)               # no profile 4
adjust(0, 2, expect=False)                        # on or off, nothing else
adjust(0, 255, expect=False)
assert command(LEARN_CMD, 0)[20] == 1 and learn_byte(0) == LEARN_ALL, "a refused set changed the switch"
out = command(LEARN_CMD, 1, 0, 1, 0xFD)           # locked, trim -3
assert out[20] == 1 and out[2] == 1 and learn_byte(0) == 0xD0 | 1 | LEARN_ALL, (list(out[:21]), hex(learn_byte(0)))
out = command(LEARN_CMD, 1, 0, 0, 0)
assert out[20] == 1 and out[2] == 0 and learn_byte(0) == LEARN_ALL, hex(learn_byte(0))
w0 = writes()
assert adjust(0, 1)[20] == 1 and writes() == w0, "set to what it is: written again"
out = adjust(0, 0)
assert out[20] == 0 and learn_byte(0) == 0 and command(LP_MORE, 0)[2] == 0
assert out[1] == 0 and lowest0() == 0, "the switch turned Lowest point mode on"
print(f"1 switch: 0xB5 byte 7 bit 1, operation 3 per profile; profile 4, values 2/255 refused; lock, trim leave "
      f"it; INFO revision {rev}")

# 2. a plain key, switch off, then on
off = {PLAIN: fires_at(PLAIN, DEEP + 8, start=DEEP - 16), LOW: fires_at(LOW, 28), TINY: fires_at(TINY, 14)}
rise_off = rt_rise(RT)
early_off = fires_at(EARLY, 124, start=104, coarse=2)
assert near(off[PLAIN], DEEP) and near(off[LOW], 20) and near(off[TINY], 6) and near(early_off, 116), (off, early_off)
assert rise_off == 5, rise_off
for k in (PLAIN, LOW, TINY, RT, EARLY, D, FN):
    assert more(k) == [0] * 9 and lp_get(k)[3] == 0, (k, more(k), lp_get(k))     # nothing learns
# (For step 6, from here: the same two strokes of C with Lowest point mode on, and with the switch on. The
# snapshot does not hold the flash, so the settings sector is put back by hand.)
base, base_flash, base_trend, base_us = b.snapshot(), bytes(b.uc.mem_read(SECTOR11, SECTOR_SIZE)), dict(TREND), T_US[0]
command(LP_SET, 0, 1)
turn()
as_lowest = (quick_tap(EARLY), fires_at(EARLY, 48), more(EARLY), lp_get(EARLY))
b.restore(base)
b.uc.mem_write(SECTOR11, base_flash)
TREND.clear()
TREND.update(base_trend)
T_US[0] = base_us
assert lowest0() == 0 and learn_byte(0) == 0
adjust(0, 1)
on_us = T_US[0]
turn()
assert more(PLAIN) == [0, 0, FIRM_START, 0, 0, 0, 0, 0, PLAIN_LEARNER], more(PLAIN)
as_adjust = (quick_tap(EARLY), fires_at(EARLY, 48), more(EARLY), lp_get(EARLY))
on_at = fires_at(PLAIN, 48)                       # T's clean press 1
assert near(on_at, FIRM_START), on_at
assert lp_get(PLAIN)[1:] == (FIRM_START, 0, 1, 0), lp_get(PLAIN)
print(f"2 T (own {DEEP}): off fires at {off[PLAIN]}, 0xBB empty; on fires at {on_at}, 0xBB {FIRM_START}, plain "
      "learner")

# 3. 32 clean presses: a step lower, down to 0.2 mm and no further (P's Rapid Trigger with it, for step 10)
rise = [rt_rise(RT)]                              # P's clean press 1
press([PLAIN, RT], LOWER_AFTER - 2)
assert more(PLAIN)[2] == FIRM_START and lp_get(PLAIN)[3] == LOWER_AFTER - 1, (more(PLAIN), lp_get(PLAIN))
assert more(RT)[:3] == [0, 5, FIRM_START], more(RT)
press([PLAIN, RT])
assert more(PLAIN) == [0, 0, 35, 255, 0, 0, 0, 0, PLAIN_LEARNER | TRIAL_FIRM], more(PLAIN)
assert lp_get(PLAIN) == (8, 35, 0, LOWER_AFTER, 0), lp_get(PLAIN)
at35 = fires_at(PLAIN, 48)                        # press 33
rise.append(rt_rise(RT))
assert near(at35, 35), at35
ladder, rt_ladder = [35], [more(RT)[:2]]
for n in range(2, 11):
    press([PLAIN, RT], LOWER_AFTER - (n == 2))
    assert lp_get(PLAIN)[3:] == (LOWER_AFTER * n, 0) and lp_get(RT)[3:] == (LOWER_AFTER * n, 0), (n, lp_get(PLAIN))
    ladder.append(more(PLAIN)[2])
    rt_ladder.append(more(RT)[:2])
    assert lp_get(PLAIN)[1] == ladder[-1] and more(RT)[2] == ladder[-1], (n, lp_get(PLAIN), more(RT))
assert ladder == [max(FIRM_MIN, FIRM_START - FIRM_STEP * n) for n in range(1, 11)], ladder
assert ladder[-3:] == [14, FIRM_MIN, FIRM_MIN], ladder
at13 = fires_at(PLAIN, 24)                        # press 321
rise.append(rt_rise(RT))
assert near(at13, FIRM_MIN), at13
assert more(PLAIN) == [0, 0, FIRM_MIN, 255, 0, 0, 0, 0, PLAIN_LEARNER], more(PLAIN)
print(f"3 T: {FIRM_START} after 31 clean presses, 35 after 32 (fires {at35}), then "
      f"{'/'.join(map(str, ladder[1:]))} to press 320 (fires {at13})")

# 4. a plain key set lower than 0.6 mm starts at its own point
assert more(LOW) == [0, 0, 20, 0, 0, 0, 0, 0, PLAIN_LEARNER] and lp_get(LOW) == (8, 20, 0, 0, 0), (more(LOW), lp_get(LOW))
low_at = fires_at(LOW, 28)                        # O's clean press 1
assert near(low_at, 20), low_at
# DIFFERS: "It starts at 0.6 mm, or at your own point if that is lower" (CHANGES-4.0.md; PROTOCOL.md: "from 0.6 mm,
# or its own if lower"), and a key set deeper than 0.6 mm is "the one thing the switch changes before it has
# learned anything". A key set under 0.2 mm (I: 6 units, 0.1 mm, where it fires with the switch off) fires at
# 13 units as soon as the switch is on: lp_plain's point goes through lp_firm (core/soul_core.c: CLAMP to
# LP_FIRM_MIN), and lp_clamp in lp_scan writes 13 into what it learned.
assert more(TINY) == [0, 0, FIRM_MIN, 0, 0, 0, 0, 0, PLAIN_LEARNER] and lp_get(TINY)[1] == FIRM_MIN, \
    (more(TINY), lp_get(TINY))
tiny_at = fires_at(TINY, 24)
assert near(tiny_at, FIRM_MIN), tiny_at
# DIFFERS: the key's own point is looked at once, the first time the key comes round in the scan with the switch
# on (lp_feed_plain sets LP_STARTED on its first call, core/soul_core.c; lp_plain takes `own` only while that is
# clear; core/soul_core.h says "until its first stroke"). U has had no stroke at all (0xCF: 0 presses), yet set
# to 20 units now it goes on firing at 38, later than its own point. LP_STARTED is kept with the learned values.
assert more(LATER)[2] == FIRM_START and lp_get(LATER)[3] == 0, (more(LATER), lp_get(LATER))
set_act(0, LATER, [20, 0, 0, 0])
turn()
assert actuations(0)[LATER] == [20, 0, 0, 0] and more(LATER)[2] == FIRM_START, more(LATER)
later_at = fires_at(LATER, 48)
assert near(later_at, FIRM_START), later_at
print(f"4 O (own 20): fires {low_at}. DIFFERS: I (own 6) fires {tiny_at}; U, set to 20 with the switch on, "
      f"fires {later_at}")

# 5. locked: nothing changes
LOCKED = (PLAIN, LOW, RT, FRESH)
before = {k: (more(k), lp_get(k)) for k in LOCKED}
assert all(not before[k][0][8] & TRIAL for k in LOCKED), before         # nothing on trial
out = command(LEARN_CMD, 1, 0, 1, 0)
assert out[2] == 1 and out[4] == 1 and out[20] == 1, list(out[:21])
press(LOCKED, LOWER_AFTER - 2)
assert all(more(k) == before[k][0] for k in LOCKED), {k: more(k) for k in LOCKED}
press(LOCKED)                                     # O's 32nd clean press
# DIFFERS: "A locked profile (B5 bit 0) changes nothing." The step lower that a key's 32nd clean press earns is
# taken and put back (matrix_lp_changed, fw/src/matrix.c: the learned values and lp_key_t.more), but lp_good
# (core/soul_core.c) has by then started the key's run again and its trial (lp_key_t.probe = 32), which 0xBB
# reports: bit 1 of the flags comes on for a step that was never taken.
assert more(LOW) == before[LOW][0][:8] + [PLAIN_LEARNER | TRIAL_FIRM], more(LOW)
assert more(FRESH) == before[FRESH][0], more(FRESH)
press(LOCKED)                                     # the 3 key's 32nd
assert more(FRESH) == before[FRESH][0][:8] + [PLAIN_LEARNER | TRIAL_FIRM], more(FRESH)
press(LOCKED, 8)
locked_at = fires_at(LOW, 28)                     # (press 41)
assert near(locked_at, 20), locked_at
for k in LOCKED:
    bb, cf = more(k), lp_get(k)
    assert bb[:8] == before[k][0][:8], (k, bb, before[k][0])
    assert cf[:3] == before[k][1][:3] and cf[4] == 0 and cf[3] == before[k][1][3] + 40 + (k == LOW), (k, cf)
    assert bb[8] == before[k][0][8] | (TRIAL_FIRM if k in (LOW, FRESH) else 0), (k, bb)
assert command(LEARN_CMD, 1, 0, 0, 0)[2] == 0
turn()
# DIFFERS: and it is not only shown. Unlocked, one shallow slow press (a misclick: under 0.8 mm deep, not held)
# takes the 3 key, which was never a step lower, from where it starts to 41 and makes it four times as careful
# ("how careful" 1 for the firm point), as "within 32 presses of a step lower" says. The 8 key, not played while
# locked, only remembers the same press: "over the start it takes two within 20 presses".
assert more(FRESH)[2] == FIRM_START and more(CONTROL) == [0, 0, FIRM_START, 0, 0, 0, 0, 0, PLAIN_LEARNER]
sh = shallow(FRESH), shallow(CONTROL)
assert all(a is not None and FIRM_START <= a <= FIRM_START + 2 for a in sh), sh
assert more(FRESH) == [0, 0, 41, 0, 1 << 2, 0, 46, 0, PLAIN_LEARNER | FIRM_OVER], more(FRESH)
assert lp_get(FRESH)[1:] == (41, 0, 41, 1), lp_get(FRESH)
assert more(CONTROL) == [0, 0, FIRM_START, 0, 0, 0, 46, 0, PLAIN_LEARNER], more(CONTROL)
assert lp_get(CONTROL)[1:] == (FIRM_START, 0, 1, 1), lp_get(CONTROL)
print(f"5 locked, 40 presses: T {before[PLAIN][0][2]}, O {locked_at}, P {before[RT][0][2]}/{before[RT][0][1]} "
      f"unchanged. DIFFERS: 0xBB flags {PLAIN_LEARNER}->{PLAIN_LEARNER | TRIAL_FIRM} at O's and 3's 32nd; then one "
      f"shallow press: 3 goes {FIRM_START}->{more(FRESH)[2]}, 8 stays {more(CONTROL)[2]}")

# 6. a key with Intent Trigger plays and learns as a Lowest point key
assert as_adjust == as_lowest, (as_adjust, as_lowest)
tap_at, slow_at, bb, cf = as_adjust
assert tap_at is not None and tap_at < FIRM_START and near(slow_at, FIRM_START), (tap_at, slow_at)
assert bb == [0, 8, FIRM_START, 0, 0, 0, 0, 0, LIFT] and cf[:2] == (8, FIRM_START), (bb, cf)
assert more(EARLY) == bb and lp_get(EARLY) == cf, "learned while other keys were played"
for k in (D, A):                                  # Ultra Click, Intent Trigger (home keys: speed limit 6)
    assert more(k) == [0, 8, FIRM_START, 0, 0, 0, 0, 0, LIFT] and lp_get(k)[:2] == (6, FIRM_START), \
        (k, more(k), lp_get(k))
# So far it fired twice: the quick tap (shallow and held: meant, no clean press, but no bounce either) and the
# slow press (clean). The let-go distance steps at the 32nd press without a bounce, the other two at the 32nd
# clean one.
assert cf[3:] == (2, 0), cf
press([EARLY], LOWER_AFTER - 3)
assert more(EARLY) == [0, 8, FIRM_START, 255, 0, 0, 0, 0, LIFT] and lp_get(EARLY)[:2] == (8, FIRM_START), \
    (more(EARLY), lp_get(EARLY))
press([EARLY])
assert more(EARLY) == [255, 7, FIRM_START, 255, 0, 0, 0, 0, LIFT | 4] and lp_get(EARLY)[:2] == (8, FIRM_START), \
    (more(EARLY), lp_get(EARLY))
press([EARLY])
stepped = more(EARLY)
assert stepped == [255, 7, 35, 255, 0, 0, 0, 0, LIFT | TRIAL], stepped
assert lp_get(EARLY) == (7, 35, 0, LOWER_AFTER + 1, 0), lp_get(EARLY)
early_at = fires_at(EARLY, 48)
assert near(early_at, 35), early_at
print(f"6 C (Intent Trigger): as Lowest point mode (tap fires {tap_at}, slow press {slow_at}; off {early_off}); "
      f"32nd press: lift 8->{stepped[1]}; 32nd clean: limit 8->{lp_get(EARLY)[0]}, firm {FIRM_START}->{stepped[2]} "
      f"(fires {early_at})")

# 7. layer and menu keys never learn
for k in (FN, MENU):
    assert more(k) == [0] * 9, (k, more(k))
fn_at = fires_at(FN, 124, start=104)
menu_at = fires_at(MENU, 124, start=104)
assert near(fn_at, 116) and near(menu_at, 116), (fn_at, menu_at)
press([FN], LOWER_AFTER + 1)
press([MENU], 2)
for k in (FN, MENU):
    assert more(k) == [0] * 9 and lp_get(k) == (8, FIRM_START, 0, 0, 0) and learned(k) == [4, FIRM_START, 0], \
        (k, more(k), lp_get(k))
print(f"7 Fn, menu key: 0xBB empty, fire {fn_at}/{menu_at}; {LOWER_AFTER + 2} Fn presses teach nothing")

# 8. kept over a power cycle
KEPT = (PLAIN, LOW, TINY, LATER, RT, EARLY, FRESH, CONTROL)
want = {k: (more(k), lp_get(k)[:3]) for k in KEPT}
assert saved_more(PLAIN)[:3] != [0, 255, 0x40] and b.uc.mem_read(WL + LEARNED_AT + 3 * PLAIN + 1, 1)[0] != FIRM_MIN, \
    "saved while the keys were played"
w0, idle_us, first, quiet = writes(), T_US[0], None, 0
while quiet < 3:
    assert T_US[0] - idle_us < 200_000_000, "never saved"
    step({}, dt_us=1_000_000)
    if writes() != w0:
        first = first or T_US[0]
        quiet = 0
    elif first:
        quiet += 1
    w0 = writes()
since_on, since_key = (first - on_us) / 1e6, (first - idle_us) / 1e6
assert 120 <= since_on <= 121 and since_key >= 3, (since_on, since_key)
assert all(a >= SECTOR11 for a in b.flash_writes), "flash write outside sector 11"
assert bytes(b.uc.mem_read(WL + MORE_AT, 2)) == b"\x4d\x34"
for k in KEPT:
    bb, rec = want[k][0], saved_more(k)
    # (let-go, depth, how careful with LP_STARTED 0x40 on a plain learner, 3 x seen; then always reading's byte)
    assert rec[:2] == [bb[0], bb[3]] and rec[2] & 0x3F == bb[4] and rec[3:6] == bb[5:8], (k, rec, bb)
    assert bool(rec[2] & 0x40) == bool(bb[8] & PLAIN_LEARNER), (k, rec, bb)
    assert list(b.uc.mem_read(WL + LEARNED_AT + 3 * k, 3)) == learned(k), k
nb = reboot()
_b = b
b = nb.b
try:
    bb = command(LP_MORE, 0)
    assert (bb[1], bb[2], bb[58], bb[59]) == (1, 1, 0, 1), (list(bb[:4]), bb[58], bb[59])
    for k in KEPT:
        # DIFFERS: PROTOCOL.md, 0xBB byte 59 = 1: "all of this is kept when the keyboard is unplugged". The "on
        # trial" bits (flags bits 0-2, lp_key_t.probe) are not: a step lower taken before the power cycle is no
        # longer on trial after it.
        assert more(k) == want[k][0][:8] + [want[k][0][8] & ~TRIAL], (k, more(k), want[k][0])
        assert lp_get(k) == want[k][1] + (0, 0), (k, lp_get(k), want[k][1])
    # ... and the keys play it (as the harness sets a board up: the travel curve, every key at rest)
    if "matrix_curve_load" in S:
        b.run(S["matrix_curve_load"], count=200_000)
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    turn()
    again = fires_at(PLAIN, 24), fires_at(LOW, 28), fires_at(EARLY, 48), rt_rise(RT)
    assert near(again[0], FIRM_MIN) and near(again[1], 20) and near(again[2], 35) and again[3] == RT_MIN, again
    assert more(FN) == [0] * 9 and more(PLAIN)[2] == FIRM_MIN
finally:
    b = _b
del nb
print(f"8 kept: saved {since_on:.0f} s after the last save; power cycle: 0xBB, 0xCF same for {len(KEPT)} keys "
      f"(DIFFERS: trial bits gone); T fires {again[0]}, O {again[1]}, C {again[2]}, P lets go after {again[3]}")

# 9. switch off again
out = adjust(0, 0)
assert out[20] == 0 and learn_byte(0) == 0
turn()
for k in (PLAIN, LOW, TINY, LATER, RT, EARLY):
    bb = more(k)
    assert bb[1] == 0 and bb[2] == 0 and not bb[8] & (PLAIN_LEARNER | LIFT), (k, bb)
    assert bb[0] == want[k][0][0] and bb[3:8] == want[k][0][3:8] and lp_get(k)[:3] == want[k][1], (k, bb, lp_get(k))
back = {PLAIN: fires_at(PLAIN, DEEP + 8, start=DEEP - 16), LOW: fires_at(LOW, 28), TINY: fires_at(TINY, 14),
        LATER: fires_at(LATER, 28)}
rise_back = rt_rise(RT)
early_back = fires_at(EARLY, 124, start=104, coarse=2)
assert near(back[PLAIN], DEEP) and near(back[LOW], 20) and near(back[TINY], 6) and near(back[LATER], 20), back
assert rise_back == 5 and near(early_back, 116), (rise_back, early_back)
assert lp_get(PLAIN)[:4] == (8, FIRM_MIN, 0, 321 + 40) and more(PLAIN)[2] == 0, (lp_get(PLAIN), more(PLAIN))
print(f"9 off: T fires {back[PLAIN]}, O {back[LOW]}, I {back[TINY]}, U {back[LATER]}, C {early_back}, P lets go "
      f"after {rise_back}; 0xBB point 0; 0xCF keeps T {lp_get(PLAIN)[1]}")

# 10. Rapid Trigger: the key's own distances plus what it learned, never under 3
signed = [struct.unpack("<b", bytes([r[0]]))[0] for r in rt_ladder]
assert signed == [-1] + [-2] * 9 and [r[1] for r in rt_ladder] == [4] + [RT_MIN] * 9, rt_ladder
assert rise == [5, 4, RT_MIN], rise
assert actuations(0)[RT] == [116, 5, 5, 0], "the key's own distances were changed"
print(f"10 P (Rapid Trigger 5/5): lets go after {rise[0]}; after 32 presses {rise[1]}, after 64: "
      f"{rt_ladder[1][1]}, after 320: {rise[2]}")
print("ADJUST ok")
