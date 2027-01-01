"""Soul 68 HE in Unicorn, on the real build: every key adjusts itself (Soul HE
4.0, firmware 2.18: settings learn[p] bit 1, 0xB5 operation 3, 0xBB).

usage: python check_218_adjust_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_210_live_emu.py (check_207_keys_emu.py's harness:
plain keys in profile 0, Rapid Trigger off, the keyboard report after every
scan). Lowest point mode stays off in the profile all the way. The keys: T
plain with its own point at 2.0 mm, O plain at 20 units, I plain at 6 units
(0.1 mm), U plain at 2.0 mm and set lower only once the switch is on, P plain
with Rapid Trigger 5 / 5, [ plain at 20 and ] plain at 40 for the misclicks,
C with Intent Trigger, D with Ultra Click, 3, 4 and 8 for the lock, Fn, a
menu key and the misclick key.
1  0xB5 says the build can (byte 7 bit 1); operation 3 sets the switch per
   profile (byte 20, 0xBB byte 2, learn[p] bit 1); a profile or value that
   does not exist is refused; lock and trim leave the bit alone
2  switch off: T fires at its own point only and 0xBB reports nothing for it;
   on: a slow press fires at 0.6 mm (38), 0xBB says point 38, plain learner
3  never deeper than the key's own point: O (own 20) fires at 20 and I (own
   6, under the learner's least of 0.2 mm) at 6, and 0xBB says so; what the
   learner keeps for them (0xCF) stays 38, a first press does not overwrite it
4  a key set lower after the switch came on follows at once: U, never pressed,
   set to 20: 0xBB 20, fires at 20; set higher again: the lower of its own
   point and what it learned (0xBB here, played in step 5)
5  the 32nd clean press, and not the 31st, takes a step lower: T 38 to 35; O
   from the point it plays at, 20, to 17 (0xCF 38 to 17); I learns 13 and goes
   on firing at 6; U the same way, and what it learned shows when it is set
   higher
6  locked: 34 clean presses, a shallow press, a brush and 0xB1 change nothing
   in 0xBB, byte for byte (values, how careful, what the key saw, the trial
   bits), and no learned value in 0xCF, which counts the presses. Nothing is
   carried out of the lock: one shallow press after it takes no step back
   (as on a key that was not played), a run of clean presses goes on where it
   was before the lock (T, O, P: 1 before, 31 after), and a key played only
   while locked steps lower at its 32nd clean press after it
7  T: every 32 more a step of 3 down to 13 (0.2 mm), and no further
8  misclicks on a plain key never take it deeper than its own point, they
   make it more careful: [ (own 20) after a shallow press and after 0xB1
   with the key; ] (own 40) goes from 38 to 40, not 41. 0xB1 with 255 (what
   the Fn menu's misclick key sends) after a real press of a plain key
   teaches that key as 0xB1 naming it does: [ at its own point gets more
   careful and stays there; O and U, which learned lower than their own
   point, step back up, to their own point and not past it
9  C (Intent Trigger) plays the same strokes exactly as with Lowest point mode
   on (a quick 0.5 mm tap fires early, a slow press at 38, not at its own
   point), is no plain learner in 0xBB, and learns as one: its 32nd press
   takes the let-go distance a step lower, its 32nd clean one the speed step
   and the firm point; the misclick key after an early tap takes the speed
   step back up; D (Ultra Click) reports the same way
10 Fn, a menu key and the misclick key: 0xBB reports nothing, they fire at
   their own point, 33 presses of Fn teach nothing (0xCF counts no press)
11 kept: 3 s after the last key everything is written (the block 0x4D 0x34
   at the end of the settings space, 7 bytes a key), a change after that 2
   minutes after the save before; after a power cycle 0xBB and 0xCF report
   the same and the keys play it. The trial bits are never kept: they read 0
   after power-up
12 switch off: every key fires at its own point again, 0xBB reports point 0;
   what was learned stays (0xCF); 0xB1 with 255 after a plain key's press
   only notes it in the event log (what 4), nothing moves
13 Rapid Trigger on P: the distance in use is its own 5, then 4 and 3 after 32
   and 64 clean presses, and never under 3; a rise of that much lets go
14 the misclick key itself (0xF9), pressed within 2 s of a plain key's press,
   teaches that key as 0xB1 with 255 does: on a key of its own on the base
   layer, and where the Fn menu has it (Fn + Backspace). I at its own point
   gets a step more careful each time and stays at its point
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_210_live_emu.py").read_text()
exec(compile(_src[: _src.index("\nb.restore(snap)\n# 1. the default Fn layer")],
             str(_here / "check_210_live_emu.py"), "exec"))

LP_MORE, ADJUST = 0xBB, 3                     # 0xB5 operation 3
CAN_ADJUST, LEARN_ALL = 2, 2                  # 0xB5 byte 7, learn[p]
TRIAL, TRIAL_FIRM, PLAIN_LEARNER, LIFT = 7, 2, 8, 16             # 0xBB flags
CAREFUL_FIRM = 4                              # 0xBB "how careful": the firm point's two bits
FIRM_START, FIRM_MIN, FIRM_STEP, LOWER_AFTER, RT_MIN = 38, 13, 3, 32, 3
DEEP = 128                                    # 2.0 mm
PLAIN, LOW, TINY, LATER, RT, EARLY = T_KEY, 24, 23, 22, 25, 47
FRESH, RUN, CONTROL, MIS, CAP, MARK = 3, 4, 8, 26, 27, 66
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
# 14 ms until the next one (10 scans; the strokes that are measured come up in
# 4 scans)
DOWN = [tr(255 * i / 6) for i in range(1, 7)]
UP = [tr(255 * i / 4) for i in range(3, -1, -1)]


def press(keys, n=1):
    for _ in range(n):
        for t in DOWN:
            step({k: t for k in keys}, dt_us=1333)
        step({k: 1.0 for k in keys}, dt_us=24_000)
        for t in (0.5, 0.0):
            step({k: t for k in keys}, dt_us=3000)
        step({}, dt_us=14_000)


def press_on_fn(k):
    """Fn held, key k pressed the same way and let go, Fn let go"""
    for t in DOWN:
        step({FN: t}, dt_us=1333)
    step({FN: 1.0}, dt_us=10_000)
    for t in DOWN:
        step({FN: 1.0, k: t}, dt_us=1333)
    step({FN: 1.0, k: 1.0}, dt_us=24_000)
    for t in (0.5, 0.0):
        step({FN: 1.0, k: t}, dt_us=3000)
    for t in (0.5, 0.0):
        step({FN: t}, dt_us=3000)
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


def brush(k, to=30):
    """Down to `to` units and back up without firing: how deep it went"""
    deepest = 0
    for u in (to // 3, 2 * to // 3, to, 2 * to // 3, to // 3, 0):
        step({k: tr(u)}, dt_us=1000)
        assert not pressed(k), (k, u)
        deepest = max(deepest, distance(k))
    step({}, dt_us=14_000)
    return deepest


def still_until_saved(most_s):
    """The keys at rest, a scan a second, until the settings flash is written
    and then until 3 s pass without a write (the save takes 4 keys a scan):
    when the first write came"""
    w, at, quiet, t0 = writes(), None, 0, T_US[0]
    while quiet < 3:
        assert at or T_US[0] - t0 < most_s * 1_000_000, f"not saved within {most_s} s"
        step({}, dt_us=1_000_000)
        if writes() != w:
            at = at or T_US[0]
            quiet = 0
        elif at:
            quiet += 1
        w = writes()
    return at


def learner(point, depth=0, careful=0, seen=0, flags=PLAIN_LEARNER):
    """0xBB of a plain key that learns: the point in use, the usual depth, how
    careful the firm point is, the deepest it saw that was no press, flags"""
    return [0, 0, point, depth, careful * CAREFUL_FIRM, 0, seen, 0, flags]


b.restore(snap)
T_US[0] = 10_000_000
PLAIN_KEYS = {PLAIN: DEEP, LATER: DEEP, FRESH: DEEP, RUN: DEEP, CONTROL: DEEP, LOW: 20, TINY: 6, MIS: 20, CAP: 40}
for k, own in PLAIN_KEYS.items():
    set_act(0, k, [own, 0, 0, 0])
set_act(0, RT, [116, 5, 5, 0])
for k in list(PLAIN_KEYS) + [RT]:
    set_keys(0, k, [NOT_EARLY])
set_keys(0, EARLY, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
assert soul_key(0, D)[0] & F_ULTRA and soul_key(0, A)[0] & F_INTENT     # (the harness left them so)
command(SET_KEYMAP, 0, 0, MENU, 1, SP_MISSED)
command(SET_KEYMAP, 0, 0, MARK, 1, SP_MISCLICK)
assert keymap(0, 0)[FN] == MO1 and MO1 >= 0xA0 and SP_MISSED >= 0xA0 and SP_MISCLICK >= 0xA0
turn()

# 1. capability and the switch
out = command(LEARN_CMD, 0)
assert out[7] & CAN_ADJUST and out[20] == 0 and out[1] == 0, list(out[:21])
# (INFO byte 24 is the firmware's revision, 2.18 = 11, 2.19 = 12: the program goes by 0xB5 byte 7, not
# by this)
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
# (For step 9, from here: the same two strokes of C with Lowest point mode on, and with the switch on. The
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
turn()
assert more(PLAIN) == learner(FIRM_START), more(PLAIN)
as_adjust = (quick_tap(EARLY), fires_at(EARLY, 48), more(EARLY), lp_get(EARLY))
on_at = fires_at(PLAIN, 48)                       # T's clean press 1
assert near(on_at, FIRM_START), on_at
assert lp_get(PLAIN)[1:] == (FIRM_START, 0, 1, 0), lp_get(PLAIN)
print(f"2 T (own {DEEP}): off fires at {off[PLAIN]}, 0xBB empty; on fires at {on_at}, 0xBB {FIRM_START}, plain "
      "learner")

# 3. a plain key never fires deeper than its own point: the point in use is the lower of that and what the
# learner would use, also under the learner's least (0.2 mm). What the learner keeps is its own business.
for k in (LOW, TINY):
    assert more(k) == learner(PLAIN_KEYS[k]) and lp_get(k) == (8, FIRM_START, 0, 0, 0), (k, more(k), lp_get(k))
low_at, tiny_at = fires_at(LOW, 28), fires_at(TINY, 14)           # the clean press 1 of each
assert near(low_at, 20) and near(tiny_at, 6), (low_at, tiny_at)
for k in (LOW, TINY):                             # (the first press does not write the own point over it)
    assert more(k) == learner(PLAIN_KEYS[k]) and lp_get(k) == (8, FIRM_START, 0, 1, 0), (k, more(k), lp_get(k))
print(f"3 own point under 0.6 mm: O (own 20) fires {low_at}, I (own 6) fires {tiny_at}; 0xBB 20 / 6; learned "
      f"(0xCF) stays {lp_get(LOW)[1]} / {lp_get(TINY)[1]}")

# 4. a plain key set lower after the switch came on follows at once, pressed before or not
assert more(LATER) == learner(FIRM_START) and lp_get(LATER) == (8, FIRM_START, 0, 0, 0), (more(LATER), lp_get(LATER))
set_act(0, LATER, [20, 0, 0, 0])
assert actuations(0)[LATER] == [20, 0, 0, 0] and more(LATER) == learner(20), more(LATER)
turn()
later_at = fires_at(LATER, 48)                    # U's clean press 1
assert near(later_at, 20), later_at
assert more(LATER) == learner(20) and lp_get(LATER) == (8, FIRM_START, 0, 1, 0), (more(LATER), lp_get(LATER))
shown = []                                        # higher again: the lower of its own point and what it learned
for own in (DEEP, 30, 20):
    set_act(0, LATER, [own, 0, 0, 0])
    shown.append(more(LATER)[2])
assert shown == [FIRM_START, 30, 20], shown
print(f"4 U (own {DEEP}, never pressed), set to 20 with the switch on: 0xBB 20 at once, fires {later_at}; set to "
      f"{DEEP} / 30 / 20: 0xBB {' / '.join(map(str, shown))}")

# 5. the 32nd clean press takes a step lower: from the point the key plays at (P's Rapid Trigger with it, for
# step 13)
rise = [rt_rise(RT)]                              # P's clean press 1
TOGETHER = (PLAIN, RT, LOW, TINY, LATER)
press(TOGETHER, LOWER_AFTER - 2)
for k, point in ((PLAIN, FIRM_START), (LOW, 20), (TINY, 6), (LATER, 20)):     # 31: what the learner keeps is still 38
    assert more(k) == learner(point, 255) and lp_get(k) == (8, FIRM_START, 0, LOWER_AFTER - 1, 0), \
        (k, more(k), lp_get(k))
assert more(RT)[:3] == [0, 5, FIRM_START], more(RT)
press(TOGETHER)
for k, point, firm in ((PLAIN, 35, 35), (LOW, 17, 17), (TINY, 6, FIRM_MIN), (LATER, 17, 17)):
    assert more(k) == learner(point, 255, flags=PLAIN_LEARNER | TRIAL_FIRM), (k, more(k))
    assert lp_get(k) == (8, firm, 0, LOWER_AFTER, 0), (k, lp_get(k))
at35, low17, tiny6 = fires_at(PLAIN, 48), fires_at(LOW, 28), fires_at(TINY, 14)   # press 33 of each
rise.append(rt_rise(RT))
assert near(at35, 35) and near(low17, 17) and near(tiny6, 6), (at35, low17, tiny6)
set_act(0, LATER, [DEEP, 0, 0, 0])                # U set higher: what it learned; set lower: its own point
turn()
assert more(LATER)[2] == 17, more(LATER)
later17 = fires_at(LATER, 28)
set_act(0, LATER, [10, 0, 0, 0])
turn()
assert more(LATER)[2] == 10, more(LATER)
later10 = fires_at(LATER, 20)
assert near(later17, 17) and near(later10, 10), (later17, later10)
set_act(0, LATER, [20, 0, 0, 0])
assert more(LATER)[2] == 17 and lp_get(LATER)[:3] == (8, 17, 0), (more(LATER), lp_get(LATER))
print(f"5 32nd clean press, not the 31st: T {FIRM_START}->35 (fires {at35}); O learned {FIRM_START}->17 from its "
      f"own 20 (fires {low17}); I learned {FIRM_MIN}, fires {tiny6}; U 17 (set to {DEEP}: fires {later17}, to 10: "
      f"{later10})")

# 6. locked: the presses are counted, nothing else changes, and nothing is carried out of the lock
LOCKED = (PLAIN, LOW, RT, FRESH, RUN)
IN_LOCK = LOWER_AFTER + 2
before = {k: (more(k), lp_get(k)) for k in LOCKED + (CONTROL,)}
# (T, O and P took a step lower one clean press ago: on trial, 1 press into their next run. 3, 4, 8: never pressed.)
assert before[PLAIN][0] == learner(35, 255, flags=PLAIN_LEARNER | TRIAL_FIRM), before[PLAIN]
assert before[LOW][0] == learner(17, 255, flags=PLAIN_LEARNER | TRIAL_FIRM), before[LOW]
assert before[RT][0][:3] == [255, 4, 35] and before[RT][0][8] == PLAIN_LEARNER | TRIAL_FIRM | 4, before[RT]
assert all(before[k][1][3:] == (LOWER_AFTER + 1, 0) for k in (PLAIN, LOW, RT)), before
assert before[FRESH] == before[RUN] == before[CONTROL] == (learner(FIRM_START), (8, FIRM_START, 0, 0, 0)), before
out = command(LEARN_CMD, 1, 0, 1, 0)
assert out[2] == 1 and out[4] == 1 and out[20] == 1, list(out[:21])
press(LOCKED, IN_LOCK)
locked_sh = shallow(RUN)                          # a misclick: counted, not learned from
locked_brush = brush(RUN)                         # no press: not noted
assert locked_sh is not None and FIRM_START <= locked_sh <= FIRM_START + 2 and locked_brush >= 29, \
    (locked_sh, locked_brush)
assert command(MISCLICK_CMD, RUN)[1] == 255, "0xB1 marked a key of a locked profile"
locked_at = fires_at(LOW, 28)
assert near(locked_at, 17), locked_at
assert command(MISCLICK_CMD, 255)[1] == 255, "0xB1 with 255 marked the last key that fired in a locked profile"
for k in LOCKED:
    bb, cf = more(k), lp_get(k)
    assert bb == before[k][0], (k, bb, before[k][0])                  # values, how careful, seen, trial bits
    assert cf[:3] == before[k][1][:3], (k, cf, before[k][1])
    assert cf[3:] == (before[k][1][3] + IN_LOCK + (k in (LOW, RUN)), int(k == RUN)), (k, cf, before[k][1])
assert command(LEARN_CMD, 1, 0, 0, 0)[2] == 0
# One shallow slow press (a misclick: under 0.8 mm deep, not held) on 3, played only while locked, and on 8, not
# played at all: both only remember it ("over the start it takes two within 20 presses"). No step back, as there
# was no step lower.
assert more(FRESH) == more(CONTROL) == learner(FIRM_START), (more(FRESH), more(CONTROL))
sh = shallow(FRESH), shallow(CONTROL)
assert all(a is not None and FIRM_START <= a <= FIRM_START + 2 for a in sh), sh
assert more(FRESH) == more(CONTROL) == learner(FIRM_START, seen=46), (more(FRESH), more(CONTROL))
assert lp_get(FRESH) == (8, FIRM_START, 0, IN_LOCK + 1, 1) and lp_get(CONTROL) == (8, FIRM_START, 0, 1, 1), \
    (lp_get(FRESH), lp_get(CONTROL))
# The runs: T's, O's and P's go on where they were (1 clean press before the lock, 31 after it), 4 has a run of
# its own
RUNS = (PLAIN, RT, LOW, RUN)
press(RUNS, LOWER_AFTER - 2)
for k in (PLAIN, LOW, RT):
    assert more(k) == before[k][0] and lp_get(k)[:3] == before[k][1][:3], (k, more(k), lp_get(k))
assert more(RUN) == learner(FIRM_START, 255), more(RUN)
press(RUNS)
for k, firm in ((PLAIN, 32), (LOW, 14)):
    assert more(k) == learner(firm, 255, flags=PLAIN_LEARNER | TRIAL_FIRM) and lp_get(k)[:3] == (8, firm, 0), \
        (k, more(k), lp_get(k))
assert more(RT)[:3] == [254, RT_MIN, 32], more(RT)
assert more(RUN) == learner(FIRM_START, 255) and lp_get(RUN)[:3] == (8, FIRM_START, 0), (more(RUN), lp_get(RUN))
press(RUNS)
assert more(RUN) == learner(35, 255, flags=PLAIN_LEARNER | TRIAL_FIRM), more(RUN)
assert lp_get(RUN) == (8, 35, 0, IN_LOCK + 1 + LOWER_AFTER, 1), lp_get(RUN)
assert more(PLAIN)[2] == 32 and more(LOW)[2] == 14, (more(PLAIN), more(LOW))
run_at = fires_at(RUN, 48)
assert near(run_at, 35), run_at
ladder, rt_ladder = [35, more(PLAIN)[2]], [before[RT][0][:2], more(RT)[:2]]
print(f"6 locked, {IN_LOCK} presses, a shallow one, a brush, 0xB1: 0xBB of T, O, P, 3, 4 as before (O fires "
      f"{locked_at}; T, O, P still on trial), 0xCF counts; after it one shallow press: 3 stays {more(FRESH)[2]}, "
      f"careful {more(FRESH)[4]}, as 8; 32nd of the run begun before it: T 35->{ladder[1]}, O 17->{more(LOW)[2]}; "
      f"4: {FIRM_START}->{more(RUN)[2]} at its 32nd after it (fires {run_at})")

# 7. every 32 more a step lower, down to 0.2 mm and no further
for n in range(3, 11):
    press([PLAIN, RT], LOWER_AFTER - (n == 3))
    count = (LOWER_AFTER * n + IN_LOCK, 0)
    assert lp_get(PLAIN)[3:] == count and lp_get(RT)[3:] == count, (n, lp_get(PLAIN), lp_get(RT))
    ladder.append(more(PLAIN)[2])
    rt_ladder.append(more(RT)[:2])
    assert lp_get(PLAIN)[1] == ladder[-1] and more(RT)[2] == ladder[-1], (n, lp_get(PLAIN), more(RT))
assert ladder == [max(FIRM_MIN, FIRM_START - FIRM_STEP * n) for n in range(1, 11)], ladder
assert ladder[-3:] == [14, FIRM_MIN, FIRM_MIN], ladder
at13 = fires_at(PLAIN, 24)                        # clean press 321
rise.append(rt_rise(RT))
assert near(at13, FIRM_MIN), at13
assert more(PLAIN) == learner(FIRM_MIN, 255), more(PLAIN)
print(f"7 T: then {'/'.join(map(str, ladder[2:]))} to clean press 320 (fires {at13})")

# 8. misclicks on a plain key: never deeper than its own point, more careful instead
for k in (MIS, CAP):
    assert more(k) == learner(min(PLAIN_KEYS[k], FIRM_START)) and lp_get(k) == (8, FIRM_START, 0, 0, 0), (k, more(k))
mis_at = shallow(MIS)                             # [, own 20, under where the learner starts: a step back at once
assert mis_at is not None and 20 <= mis_at <= 22, mis_at
assert more(MIS) == learner(20, careful=1, seen=46) and lp_get(MIS) == (8, FIRM_START, 0, 1, 1), \
    (more(MIS), lp_get(MIS))
out = command(MISCLICK_CMD, MIS)                  # the misclick mark, the key named
assert tuple(out[1:3]) == (MIS, 1), list(out[:4])
assert more(MIS) == learner(20, careful=2, seen=46) and lp_get(MIS) == (8, FIRM_START, 0, 1, 2), \
    (more(MIS), lp_get(MIS))
# 0xB1 with 255, as the Fn menu's misclick key sends it: the last key that fired in the last 2 s, where that key
# learns its one point (no Intent Trigger, no Ultra Click, no layer or menu key), is taught as when it is named
mis_after = fires_at(MIS, 28)                     # a real press of [, at its own point
assert near(mis_after, 20), mis_after
out = command(MISCLICK_CMD, 255)
assert tuple(out[1:3]) == (MIS, 1), list(out[:4])
assert more(MIS) == learner(20, careful=3, seen=46) and lp_get(MIS) == (8, FIRM_START, 0, 2, 3), \
    (more(MIS), lp_get(MIS))
assert command(MISCLICK_CMD, 255)[1] == 255 and more(MIS) == learner(20, careful=3, seen=46), "marked twice"
# A key that has learned lower than its own point steps back up: O (own 20, learned 14) a step, U (own 20,
# learned 17) to its own point and not past it
o_at = fires_at(LOW, 28)
out = command(MISCLICK_CMD, 255)
assert near(o_at, 14) and tuple(out[1:3]) == (LOW, 1), (o_at, list(out[:4]))
assert more(LOW) == learner(17, 255, careful=1) and lp_get(LOW)[:3] == (8, 17, 0), (more(LOW), lp_get(LOW))
u_at, u_to = [], []
for careful in (1, 2):
    assert more(LATER)[2] == (17, 20)[careful - 1] and actuations(0)[LATER] == [20, 0, 0, 0], more(LATER)
    u_at.append(fires_at(LATER, 28))
    out = command(MISCLICK_CMD, 255)
    assert tuple(out[1:3]) == (LATER, 1), list(out[:4])
    assert more(LATER) == learner(20, 255, careful=careful) and lp_get(LATER)[:3] == (8, 20, 0), \
        (careful, more(LATER), lp_get(LATER))
    u_to.append(more(LATER)[2])
assert near(u_at[0], 17) and near(u_at[1], 20), u_at
# ], own 40, plays at 38: a brush is noted, the first misclick only remembered, the second takes it deeper: to
# its own point, not to 41
cap_brush = brush(CAP)
assert more(CAP) == learner(FIRM_START, seen=cap_brush) and 29 <= cap_brush <= 31, (more(CAP), cap_brush)
cap_at = fires_at(CAP, 50)
assert near(cap_at, FIRM_START), cap_at
shallow(CAP)
assert more(CAP) == learner(FIRM_START, seen=46) and lp_get(CAP) == (8, FIRM_START, 0, 2, 1), (more(CAP), lp_get(CAP))
shallow(CAP)
assert more(CAP) == learner(40, careful=1, seen=46) and lp_get(CAP) == (8, 40, 0, 3, 2), (more(CAP), lp_get(CAP))
out = command(MISCLICK_CMD, CAP)
assert tuple(out[1:3]) == (CAP, 1), list(out[:4])
assert more(CAP) == learner(40, careful=2, seen=46) and lp_get(CAP) == (8, 40, 0, 3, 3), (more(CAP), lp_get(CAP))
cap_after = fires_at(CAP, 50)
assert near(cap_after, 40), cap_after
print(f"8 misclicks: [ (own 20) shallow press, 0xB1 with the key, 0xB1 with 255 after a press: fires {mis_after}, "
      f"learned {lp_get(MIS)[1]}, careful 1/2/3; 0xB1 with 255 after a press of O (own 20, learned 14): "
      f"{more(LOW)[2]}; of U (learned 17): {u_to[0]}, again: {u_to[1]}, careful 2; ] (own 40) fires "
      f"{cap_at}, 2nd shallow press: 40, careful 1; 0xB1: 40, careful 2 (fires {cap_after})")

# 9. a key with Intent Trigger plays and learns as a Lowest point key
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
# The misclick key after an early press of it: the speed step back up at once, and more careful
tap2 = quick_tap(EARLY)
assert tap2 is not None and tap2 < 35 and lp_get(EARLY)[0] == 7 and lp_get(EARLY)[4] == 0, (tap2, lp_get(EARLY))
press([MARK])
marked = more(EARLY)
assert lp_get(EARLY)[:2] == (8, 35) and lp_get(EARLY)[4] == 1 and marked[4] == 1 and not marked[8] & 1, \
    (lp_get(EARLY), marked)
print(f"9 C (Intent Trigger): as Lowest point mode (tap fires {tap_at}, slow press {slow_at}; off {early_off}); "
      f"32nd press: lift 8->{stepped[1]}; 32nd clean: limit 8->7, firm {FIRM_START}->{stepped[2]} (fires "
      f"{early_at}); misclick key after a tap: limit 7->{lp_get(EARLY)[0]}")

# 10. layer and menu keys never learn (the missed-it key last: over 2 s after the last stroke that came near)
OTHERS = tuple(PLAIN_KEYS) + (RT, EARLY)
others = {k: (more(k), lp_get(k)) for k in OTHERS}
for k in (FN, MENU, MARK):
    assert more(k) == [0] * 9, (k, more(k))
fn_at = fires_at(FN, 124, start=104)
press([FN], LOWER_AFTER + 1)
menu_at = fires_at(MENU, 124, start=104)
mark_at = fires_at(MARK, 124, start=104)
assert near(fn_at, 116) and near(menu_at, 116) and near(mark_at, 116), (fn_at, menu_at, mark_at)
press([MENU], 2)
for k in (FN, MENU, MARK):
    assert more(k) == [0] * 9 and lp_get(k) == (8, FIRM_START, 0, 0, 0) and learned(k) == [4, FIRM_START, 0], \
        (k, more(k), lp_get(k))
assert others == {k: (more(k), lp_get(k)) for k in OTHERS}, "a menu key changed what another key learned"
print(f"10 Fn, menu key, misclick key: 0xBB empty, fire {fn_at}/{menu_at}/{mark_at}; {LOWER_AFTER + 2} Fn presses "
      "teach nothing")

# 11. kept over a power cycle
KEPT = OTHERS
assert b.uc.mem_read(WL + LEARNED_AT + 3 * PLAIN + 1, 1)[0] == FIRM_START and saved_more(PLAIN)[:6] == [0] * 6, \
    "saved while the keys were played"
press([CONTROL])                                  # (a key that learns: the 3 s count from its press)
idle_us = T_US[0]
first = still_until_saved(10)
command(MISCLICK_CMD, CAP)                        # one more change: not before 2 minutes after that save
again_us = still_until_saved(130)
since_key, since_save = (first - idle_us) / 1e6, (again_us - first) / 1e6
assert 3 <= since_key <= 4 and 120 <= since_save <= 121, (since_key, since_save)
assert all(a >= SECTOR11 for a in b.flash_writes), "flash write outside sector 11"
assert bytes(b.uc.mem_read(WL + MORE_AT, 2)) == b"\x4d\x34"
want = {k: (more(k), lp_get(k)[:3]) for k in KEPT}
assert want[CAP][0] == learner(40, careful=3, seen=46), want[CAP]
on_trial = [k for k in KEPT if want[k][0][8] & TRIAL]
assert RUN in on_trial and TINY in on_trial, on_trial
for k in KEPT:
    bb, rec = want[k][0], saved_more(k)
    # (let-go, depth, how careful, 3 x seen; then always reading's byte)
    assert rec[:6] == [bb[0], bb[3], bb[4]] + bb[5:8], (k, rec, bb)
    assert list(b.uc.mem_read(WL + LEARNED_AT + 3 * k, 3)) == learned(k), k
nb = reboot()
_b = b
b = nb.b
try:
    bb = command(LP_MORE, 0)
    assert (bb[1], bb[2], bb[58], bb[59]) == (1, 1, 0, 1), (list(bb[:4]), bb[58], bb[59])
    for k in KEPT:
        # (PROTOCOL.md, 0xBB: "the trial bits never are: a key is off trial after power-up")
        assert more(k) == want[k][0][:8] + [want[k][0][8] & ~TRIAL], (k, more(k), want[k][0])
        assert lp_get(k) == want[k][1] + (0, 0), (k, lp_get(k), want[k][1])
    # ... and the keys play it (as the harness sets a board up: the travel curve, every key at rest)
    if "matrix_curve_load" in S:
        b.run(S["matrix_curve_load"], count=200_000)
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    turn()
    again = fires_at(PLAIN, 24), fires_at(LOW, 28), fires_at(TINY, 14), fires_at(CAP, 50), fires_at(EARLY, 48), \
        rt_rise(RT)
    assert near(again[0], FIRM_MIN) and near(again[1], 17) and near(again[2], 6) and near(again[3], 40) and \
        near(again[4], 35) and again[5] == RT_MIN, again
    assert more(FN) == [0] * 9 and more(PLAIN)[2] == FIRM_MIN
finally:
    b = _b
del nb
print(f"11 kept: saved {since_key:.0f} s after the last key, the next change {since_save:.0f} s after that save; "
      f"power cycle: 0xBB, 0xCF same for {len(KEPT)} keys, trial bits 0 (were set on {len(on_trial)}); T fires "
      f"{again[0]}, O {again[1]}, I {again[2]}, ] {again[3]}, C {again[4]}, P lets go after {again[5]}")

# 12. switch off again
out = adjust(0, 0)
assert out[20] == 0 and learn_byte(0) == 0
turn()
for k in KEPT:
    bb = more(k)
    assert bb[1] == 0 and bb[2] == 0 and not bb[8] & (PLAIN_LEARNER | LIFT), (k, bb)
    assert bb[0] == want[k][0][0] and bb[3:8] == want[k][0][3:8] and lp_get(k)[:3] == want[k][1], (k, bb, lp_get(k))
back = {PLAIN: fires_at(PLAIN, DEEP + 8, start=DEEP - 16), LOW: fires_at(LOW, 28), TINY: fires_at(TINY, 14),
        LATER: fires_at(LATER, 28), CAP: fires_at(CAP, 50)}
rise_back = rt_rise(RT)
early_back = fires_at(EARLY, 124, start=104, coarse=2)
assert near(back[PLAIN], DEEP) and near(back[LOW], 20) and near(back[TINY], 6) and near(back[LATER], 20) and \
    near(back[CAP], 40), back
assert rise_back == 5 and near(early_back, 116), (rise_back, early_back)
assert lp_get(PLAIN)[:4] == (8, FIRM_MIN, 0, 321 + IN_LOCK) and more(PLAIN)[2] == 0, (lp_get(PLAIN), more(PLAIN))
# 0xB1 with 255 after a press of [ is as it was before 4.0 here: a note in the event log (what 4), nothing learns
mis_was = more(MIS), lp_get(MIS), actuations(0)[MIS], soul_key(0, MIS)
mis_off = fires_at(MIS, 28)
out = command(MISCLICK_CMD, 255)
assert near(mis_off, 20) and tuple(out[1:4]) == (MIS, 4, 0), (mis_off, list(out[:4]))
assert (more(MIS), lp_get(MIS), actuations(0)[MIS], soul_key(0, MIS)) == mis_was, "the mark changed [, switch off"
print(f"12 off: T fires {back[PLAIN]}, O {back[LOW]}, I {back[TINY]}, U {back[LATER]}, ] {back[CAP]}, C "
      f"{early_back}, P lets go after {rise_back}; 0xBB point 0; 0xCF keeps T {lp_get(PLAIN)[1]}; 0xB1 with 255 "
      f"after a press of [: what {out[2]}, nothing moves")

# 13. Rapid Trigger: the key's own distances plus what it learned, never under 3
signed = [struct.unpack("<b", bytes([r[0]]))[0] for r in rt_ladder]
assert signed == [-1] + [-2] * 9 and [r[1] for r in rt_ladder] == [4] + [RT_MIN] * 9, rt_ladder
assert rise == [5, 4, RT_MIN], rise
assert actuations(0)[RT] == [116, 5, 5, 0], "the key's own distances were changed"
print(f"13 P (Rapid Trigger 5/5): lets go after {rise[0]}; after 32 presses {rise[1]}, after 64: "
      f"{rt_ladder[1][1]}, after 320: {rise[2]}")

# 14. the misclick key itself, pressed within 2 s of a plain key's press, teaches that key as 0xB1 with 255 does:
# on a key of its own (0xF9 on the base layer) and where the Fn menu has it (Fn + Backspace)
assert keymap(0, 1).count(SP_MISCLICK) == 1 and keymap(0, 0)[MARK] == SP_MISCLICK
FN_MARK = keymap(0, 1).index(SP_MISCLICK)
adjust(0, 1)
turn()
start = more(TINY), lp_get(TINY)
assert start[0][:5] == [0, 0, 6, 255, 0] and start[1][:3] == (8, FIRM_MIN, 0), start
by_key = []                                       # after each: how careful, the point in use, the point learned
for on_fn in (False, True):
    tiny_at = fires_at(TINY, 14)                  # a real press of I, at its own point
    assert near(tiny_at, 6), tiny_at
    if on_fn:
        press_on_fn(FN_MARK)
    else:
        press([MARK])
    by_key.append((more(TINY)[4] // CAREFUL_FIRM, more(TINY)[2], lp_get(TINY)[1]))
assert by_key == [(1, 6, FIRM_MIN), (2, 6, FIRM_MIN)], \
    f"the misclick key after a press of I: careful, point in use, point learned {by_key} (before: {start})"
print(f"14 the misclick key after a press of I (own 6): on a key of its own careful 0->{by_key[0][0]}, on Fn + "
      f"Backspace ->{by_key[1][0]}; I still fires at {by_key[1][1]}")
print("ADJUST ok")
