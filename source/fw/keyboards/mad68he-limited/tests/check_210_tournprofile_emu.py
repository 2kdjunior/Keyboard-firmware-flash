"""Soul 68 HE in Unicorn, on the real build: Tournament mode per profile and
the profile switch that waits for the keys (2.10).

usage: python check_210_tournprofile_emu.py firmware.elf   (raw.bin next to it)

Uses the key simulation of check_207_keys_emu.py, reading the keyboard report
the PC would get, and checks:
50 command 0xD5 sub-ops 2 (read) / 3 (set) the profiles that turn Tournament
   mode on, saved in tourn_profiles (settings v5); bits past the last profile
   and unknown sub-ops refused; every sub-op says whether it is on now
51 switching to a marked profile from the program (0xB0) turns Tournament
   mode on (A/D, a SOCD pair there, sends both), switching back to an
   unmarked one gives the switch back its say (SOCD again)
52 the same with the profile keys on the keymap
53 the switch on: every profile is in Tournament mode, marked or not
54 marking the profile you are in while A and D are held lets go of both
55 0xB0 while W is held: answered "waiting", the profile does not change and
   W stays held; once every key is up the switch happens; held for 2 s it
   happens anyway; a newer switch replaces the waiting one; a profile not in
   use is refused
56 duplicating / resetting a profile copies / clears its Tournament mark
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))

TOURNAMENT, SET_PROFILE = 0xD5, 0xB0
TOURN_PROFILES_AT = LEARN_AT + N_PROFILES


def tp(bits=None, expect=True):
    """The Tournament profile bits (set them first if given): (bits, on now, flags)."""
    o = command(TOURNAMENT, 2) if bits is None else command(TOURNAMENT, 3, bits, expect=expect)
    return o[1], o[2], o[3]


def tflags(flags=None):
    o = command(TOURNAMENT, 0) if flags is None else command(TOURNAMENT, 1, flags)
    return o[1], o[2], o[3]


def socd_both(profile):
    assert command(SOCD_SET, profile, A, D, S_LAST, 1)[1] == 0


def ad_report():
    """Press A, then D as well: what the PC gets with both held; let go."""
    scan({A: 0.8}, 40)
    scan({A: 0.8, D: 0.8}, 40)
    r = report()
    scan({}, 400)
    return r


# 50. the sub-ops
b.restore(snap)
T_US[0] = 10_000_000
assert tp() == (0, 0, 0)
assert tp(0b0010) == (2, 0, 0) and b.uc.mem_read(WL + TOURN_PROFILES_AT, 1)[0] == 2
assert tflags() == (0, 0, 2) and command(INFO)[23] == 0
tp(0x10, expect=False)
command(TOURNAMENT, 4, expect=False)
assert tp() == (2, 0, 0)
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print(f"50 0xD5 sub-ops 2/3: profile bits read / set (saved at +{TOURN_PROFILES_AT - SOUL_OFFSET}), "
      "bit 4 and sub-op 4 refused, every answer says whether it is on now")

# 51. switching by the program
socd_both(0)
socd_both(1)
scan({}, 40)
assert ad_report() == {KC_D}
o = command(SET_PROFILE, 1)
assert o[1] == 1 and o[2] == 0 and profile() == 1
assert tp() == (2, 1, 0) and tflags() == (0, 1, 2)
assert ad_report() == {KC_A, KC_D}, "profile 1 is not in Tournament mode"
assert command(SET_PROFILE, 0)[1] == 0 and tp()[1] == 0
assert ad_report() == {KC_D}
print("51 0xB0 to marked profile 1: Tournament mode on (A+D sends both), back to profile 0: "
      "off (SOCD gives D), the switch itself stays off")

# 52. the profile keys
command(SET_KEYMAP, 0, 0, PF_KEY, 1, PF0 + 1)
command(SET_KEYMAP, 1, 0, PF_KEY, 1, PF0 + 0)
scan({PF_KEY: 0.8}, 4)
scan({}, 40)
assert profile() == 1 and tp()[1] == 1 and ad_report() == {KC_A, KC_D}
scan({PF_KEY: 0.8}, 4)
scan({}, 40)
assert profile() == 0 and tp()[1] == 0 and ad_report() == {KC_D}
print("52 the profile key: to profile 1 -> on, back -> off")

# 53. the switch on: on everywhere
assert tflags(1) == (1, 1, 2)
assert ad_report() == {KC_A, KC_D}
scan({PF_KEY: 0.8}, 4)
scan({}, 40)
assert profile() == 1 and ad_report() == {KC_A, KC_D}
scan({PF_KEY: 0.8}, 4)
scan({}, 40)
assert profile() == 0 and tp()[1] == 1 and ad_report() == {KC_A, KC_D}
assert tflags(0) == (0, 0, 2)
print("53 the switch on: Tournament mode in profile 0 and 1 alike; off: back to the marks")

# 54. marking the profile you are in while A and D are held
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 40)
assert report() == {KC_D}
assert tp(0b0011) == (3, 1, 0)
timeline.clear()
scan({A: 0.8, D: 0.8}, 200)
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
scan({}, 40)
assert ad_report() == {KC_A, KC_D}
assert tp(0b0010) == (2, 0, 0)
scan({}, 40)
print("54 marking profile 0 while A and D are held lets go of both; pressed again: both sent")

# 55. 0xB0 while a key is held
b.restore(snap)
T_US[0] = 10_000_000
scan({}, 40)
scan({W: 0.8}, 40)
assert report() == {KC_W}
o = command(SET_PROFILE, 1)
assert o[1] == 0 and o[2] == 1, list(o[:3])
timeline.clear()
scan({W: 0.8}, 400)
assert profile() == 0 and all(r == {KC_W} for r in timeline), "W dropped while the switch waited"
scan({}, 1)
assert profile() == 1, "the switch did not happen once the keys were up"
scan({}, 40)
# held for over 2 s: it happens anyway (and lets go of W, as a switch does)
scan({W: 0.8}, 40)
assert command(SET_PROFILE, 0)[2] == 1
for _ in range(3):
    step({W: 0.8}, dt_us=500_000)
step({W: 0.8}, dt_us=400_000)                        # 1.9 s
assert profile() == 1 and report() == {KC_W}, (profile(), report())
step({W: 0.8}, dt_us=200_000)                        # 2.1 s
step({W: 0.8})
assert profile() == 0 and report() == set(), (profile(), report())
scan({}, 40)
# a newer switch replaces the waiting one
scan({W: 0.8}, 40)
assert command(SET_PROFILE, 2)[2] == 1
assert command(SET_PROFILE, 0)[1:3] == bytes([0, 0])
scan({W: 0.8}, 40)
scan({}, 40)
assert profile() == 0
o = command(SET_PROFILE, 1)
assert o[1:3] == bytes([1, 0])                       # nothing held: at once
command(SET_PROFILE, 4, expect=False)
print("55 0xB0 with W held: 'waiting', W stays held 100 ms, the switch happens on the first scan "
      "with every key up; held 2.2 s it happens after 2 s; a newer switch replaces it; profile 4 refused")

# 56. duplicating / resetting a profile
assert tp(0b0010) == (2, 1, 0)
command(DUPLICATE_PROFILE, 2, 1)
assert tp()[0] == 0b0110
command(RESET_PROFILE, 1)
assert tp() == (0b0100, 0, 0)
print("56 duplicating profile 1 to 2 copies its Tournament mark, resetting profile 1 clears it")
print("all ok")
