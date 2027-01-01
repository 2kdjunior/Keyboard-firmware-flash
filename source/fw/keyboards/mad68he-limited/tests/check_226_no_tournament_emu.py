"""Soul 68 HE in Unicorn, on the real build: Tournament mode is gone, and a
keyboard that had it on works normally after the update.

usage: python check_226_no_tournament_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (its code up to test 17 is run
first) and checks:
1 settings saved with Tournament mode on (the whole keyboard and every
  profile): the next start clears those two bytes, changes nothing else, and
  SOCD, Full press, Quick Stop and Multi-tap work
2 command 0xD5 (older programs): every sub-op it knew answers "off" (0) and
  changes nothing, an unknown one is refused; INFO byte 22 = 1, byte 23 = 0
3 the old Tournament mode key (0xF8), still on a saved keymap, sends nothing
  and changes nothing; Fn+T is Rapid Trigger +, not the old Tournament key
"""
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17. SOCD")], str(_here / "check_207_keys_emu.py"), "exec"))

WAS_TOURNAMENT, GET_KEYMAP, OLD_KEY, FN_T = 0xD5, 128, 0xF8, 20
TOURN_PROFILES_AT = LEARN_AT + N_PROFILES


def soul_bytes():
    return bytes(b.uc.mem_read(WL + SOUL_OFFSET, V5_SIZE))


def all_works():
    """SOCD, Full press, Multi-tap and Quick Stop, each as with no Tournament mode."""
    scan({}, 40)
    scan({A: 0.8}, 40)
    scan({A: 0.8, D: 0.8}, 40)
    assert report() == {KC_D}, ("SOCD", sorted(report()))
    scan({}, 400)
    scan({W: 1.0}, 80)
    assert report() == {KC_W, KC_LSHIFT}, ("Full press", sorted(report()))
    scan({}, 80)
    timeline.clear()
    scan({E: 0.8}, 20)
    scan({}, 400)
    assert presses(KC_E) == 3, ("Multi-tap", presses(KC_E))
    timeline.clear()
    scan({A: 0.8}, 600)
    scan({}, 400)
    assert presses(KC_D) == 1 and report() == set(), ("Quick Stop", presses(KC_D))


b.restore(snap)
T_US[0] = 10_000_000
assert b.uc.mem_read(WL + TOURN_AT, 1)[0] == 0 and b.uc.mem_read(WL + TOURN_PROFILES_AT, 1)[0] == 0
socd_set(A, D, S_LAST)
set_ak(1, DKS_W)
command(QSTOP, 0, 1, 0b01, 40)
command(MULTI, 0, 1, E, 3, 15, *([255, 0, 0] * 3))
set_keys(1, 7, [[F_ULTRA, 3, 2, 9, 12, 10]])
want = soul_bytes()
keymap0 = bytes(command(GET_KEYMAP, 0, 0, 0))

# 1. Tournament mode saved as on
for flags in (1, 3, 0xFF):
    b.uc.mem_write(WL + TOURN_AT, bytes([flags]))
    b.uc.mem_write(WL + TOURN_PROFILES_AT, b"\x0f")
    b.run(S["soul_init"], count=5_000_000)
    assert soul_bytes() == want, [i for i, (x, y) in enumerate(zip(soul_bytes(), want)) if x != y]
assert bytes(command(GET_KEYMAP, 0, 0, 0)) == keymap0
all_works()
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("1 Tournament mode saved as on (switch 1, 3 and 0xFF, every profile marked): cleared at the next "
      "start, every other setting kept; SOCD, Full press, Multi-tap and Quick Stop all work")

# 2. the command
for args in ((0,), (1, 1), (1, 3), (1, 0), (2,), (3, 0b1111), (3, 0)):
    # (a full answer just before: the answer buffer keeps old bytes)
    command(GET_KEYMAP, 0, 0, 0)
    assert command(WAS_TOURNAMENT, *args)[1:4] == bytes(3), args
command(WAS_TOURNAMENT, 4, expect=False)
info = command(INFO)
assert info[22] == 1 and info[23] == 0
command(WAS_TOURNAMENT, 1, 1)
assert soul_bytes() == want
all_works()
print("2 0xD5 0-3 answer 0 (off) and change nothing, 4 refused; INFO [22] = 1, [23] = 0")

# 3. the old key
assert command(GET_KEYMAP, 0, 1, 0)[1 + FN_T] == 0xE6, "Fn+T is not Rapid Trigger +"
command(SET_KEYMAP, 0, 0, PF_KEY, 1, OLD_KEY)
scan({}, 40)
timeline.clear()
for _ in range(2):
    scan({PF_KEY: 0.8}, 400)
    scan({}, 40)
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
assert soul_bytes() == want and command(INFO)[23] == 0
scan({PF_KEY: 0.8}, 40)
scan({PF_KEY: 0.8, A: 0.8}, 40)
assert report() == {KC_A}
scan({}, 400)
all_works()
print("3 the old Tournament mode key (0xF8) sends nothing and changes nothing; Fn+T is Rapid Trigger +")
print("check_226_no_tournament_emu: all ok")
