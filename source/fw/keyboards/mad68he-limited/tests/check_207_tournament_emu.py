"""Soul 68 HE in Unicorn, on the real build: Tournament mode (2.07).

usage: python check_207_tournament_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (its tests 17-22 run first) and
then checks, reading the keyboard report the PC would get:
- command 0xD5 turns Tournament mode on / off, INFO byte 23 shows it, the
  switch is saved (one byte after the 2.06 settings)
- with it on, every key sends only its own press: a SOCD pair sends both keys,
  a Full press (Dynamic Keystroke) key sends no second key, Quick Stop taps
  nothing, Multi-tap presses once
- turning it on while a SOCD pair is held lets go of both keys; nothing
  fires later; the keys work again once pressed again
- with it off everything is back as it was
- the Tournament mode key (0xF8) on the keymap switches it
- settings from 2.06 (version 2) are kept, Tournament mode is added off; a
  broken switch byte is repaired to off
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
exec(compile((_here / "check_207_keys_emu.py").read_text(), str(_here / "check_207_keys_emu.py"), "exec"))

TOURNAMENT, SP_TOURNAMENT = 0xD5, 0xF8


def tournament(on=None):
    out = command(TOURNAMENT, 0) if on is None else command(TOURNAMENT, 1, int(on))
    return out[1]


def tourn_byte():
    return b.uc.mem_read(WL + TOURN_AT, 1)[0]


# 23. the switch
b.restore(snap)
T_US[0] = 10_000_000
assert tournament() == 0 and command(INFO)[23] == 0
assert tournament(True) == 1 and tournament() == 1 and command(INFO)[23] == 1 and tourn_byte() == 1
assert tournament(True) == 1
command(TOURNAMENT, 4, expect=False)               # 2.10: 2 and 3 are the profile bits
command(TOURNAMENT, 1, 4, expect=False)              # 2.08: 2 is the keep-SOCD flag
assert tournament() == 1
assert tournament(False) == 0 and tourn_byte() == 0 and command(INFO)[23] == 0
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("23 Tournament mode switch: command 0xD5 reads / sets it, INFO byte 23 shows it, saved in "
      "one byte after the 2.06 settings, bad values refused")

# 24. Tournament mode on: every key sends only its own press
b.restore(snap)
T_US[0] = 10_000_000
socd_set(A, D, S_LAST)
set_ak(1, DKS_W)
command(QSTOP, 0, 1, 0b01, 40)
command(MULTI, 0, 1, E, 3, 15, *([255, 0, 0] * 3))
scan({}, 40)
# first with it off: SOCD, Full press, Quick Stop and Multi-tap all work
timeline.clear()
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 40)
assert report() == {KC_D}, sorted(report())
scan({}, 400)
scan({W: 1.0}, 80)
assert report() == {KC_W, KC_LSHIFT}, sorted(report())
scan({}, 80)
timeline.clear()
scan({E: 0.8}, 20)
scan({}, 400)
assert presses(KC_E) == 3, presses(KC_E)
timeline.clear()
scan({A: 0.8}, 600)
scan({}, 400)
assert presses(KC_D) == 1, "Quick Stop off before Tournament mode?"

assert tournament(True) == 1
scan({}, 40)
timeline.clear()
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 200)
assert all(r == {KC_A, KC_D} for r in timeline[-160:]), [sorted(r) for r in timeline[-160:-157]]
scan({}, 400)
assert report() == set()
timeline.clear()
scan({W: 1.0}, 200)
assert all(KC_LSHIFT not in r for r in timeline) and report() == {KC_W}, sorted(report())
assert rt_disabled() == bytes(12), "Full press turned Rapid Trigger off in Tournament mode"
scan({}, 80)
assert report() == set()
timeline.clear()
scan({E: 0.8}, 20)
scan({}, 400)
assert presses(KC_E) == 1 and report() == set(), presses(KC_E)
timeline.clear()
scan({A: 0.8}, 600)
scan({}, 400)
assert presses(KC_D) == 0 and report() == set(), "Quick Stop tapped D in Tournament mode"
print("24 Tournament mode on: A/D (SOCD) both held sends A and D, W (Full press, Shift at 3 mm) "
      "sends only W with Rapid Trigger on, E (Multi-tap x3) presses once, letting go of A "
      "(Quick Stop) taps nothing; all four worked just before with it off")

# 25. turning it on while a SOCD pair is held lets go of both; off brings
# everything back
b.restore(snap)
T_US[0] = 10_000_000
socd_set(A, D, S_LAST)
scan({}, 40)
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 40)
assert report() == {KC_D}
assert tournament(True) == 1
timeline.clear()
scan({A: 0.8, D: 0.8}, 400)
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
assert bytes(b.uc.mem_read(S["active_advanced_keys"], N_KEYS)) == bytes(N_KEYS)
scan({}, 40)
scan({A: 0.8, D: 0.8}, 40)
assert report() == {KC_A, KC_D}, sorted(report())
assert tournament(False) == 0
timeline.clear()
scan({A: 0.8, D: 0.8}, 400)
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
scan({}, 40)
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 40)
assert report() == {KC_D}, sorted(report())
scan({}, 40)
print("25 switching while A and D are held lets go of both, nothing fires in the next 100 ms; "
      "pressed again they follow the new rules (on: A and D, off: SOCD gives D)")

# 26. the Tournament mode key on the keymap
b.restore(snap)
T_US[0] = 10_000_000
command(SET_KEYMAP, 0, 0, PF_KEY, 1, SP_TOURNAMENT)
scan({}, 40)
scan({PF_KEY: 0.8}, 40)
assert tournament() == 1 and report() == set()
scan({PF_KEY: 0.8}, 400)                              # held: switches once
assert tournament() == 1
scan({}, 40)
scan({PF_KEY: 0.8}, 40)
scan({}, 40)
assert tournament() == 0
print("26 the Tournament mode key switches it on, once per press, and off again; it sends nothing")

# 27. settings from 2.06 (version 2) are kept, Tournament mode added off;
# a broken switch byte is repaired
b.restore(snap)
set_keys(1, 7, [[F_ULTRA, 3, 2, 9, 12, 10]])
command(QSTOP, 2, 1, 0b11, 55)
b.uc.mem_write(WL + SOUL_OFFSET + 4, struct.pack("<HH", 2, V2_SIZE))
b.uc.mem_write(WL + TOURN_AT, b"\x5a")              # whatever was there before
b.run(S["soul_init"], count=5_000_000)
magic, version, size = struct.unpack("<IHH", bytes(b.uc.mem_read(WL + SOUL_OFFSET, 8)))
# (2.08: version 4, the neighbour shadow switches added on)
assert magic == 0x4C554F53 and version == 5 and size == V5_SIZE, (version, size)
assert list(b.uc.mem_read(WL + SHADOW_AT, N_PROFILES)) == [1] * N_PROFILES
assert tourn_byte() == 0
assert soul_key(1, 7) == [F_ULTRA, 3, 2, 9, 12, 10], soul_key(1, 7)
assert list(command(QSTOP, 2, 0)[1:3]) == [0b11, 55]
b.uc.mem_write(WL + TOURN_AT, b"\x07")
b.run(S["soul_init"], count=5_000_000)
# 2.08: the byte holds flags, unknown bits are cleared (7 -> on + SOCD kept)
assert tourn_byte() == 3 and soul_key(1, 7) == [F_ULTRA, 3, 2, 9, 12, 10]
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("27 2.06 settings (version 2) kept on update, Tournament mode added off; a broken switch "
      "byte (7) has its unknown bits cleared at start (3)")
print("all ok")
