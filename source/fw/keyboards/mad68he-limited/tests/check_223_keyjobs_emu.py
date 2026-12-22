"""Soul 68 HE 2.23 "Two jobs on one key" in Unicorn, on the real build.

usage: python check_223_keyjobs_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (its code up to test 17 is run
first). The advanced keys are the bytes the Soul HE program writes
(app/protocol.mjs encodeTapHold / encodeToggle, app/keyjobs.mjs), with
Tournament mode on, where each press must still send one key:

1 tap-hold on Caps (tap Esc, hold Ctrl, 200 ms): a quick tap sends Esc once
  and never Ctrl; held past 200 ms it is Ctrl, never Esc
2 toggle on E (Shift, 200 ms): a tap keeps Shift down after the key is up,
  the next tap lets it go; held past 200 ms it is a plain Shift that goes
  up with the key
3 neither sends anything else in Tournament mode (only Esc, Ctrl or Shift
  ever shows in the report)
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17. SOCD")], str(_here / "check_207_keys_emu.py"), "exec"))

TOURNAMENT = 0xD5
CAPS = 30
KC_ESC, KC_LCTRL = 0x27, 0x7B
AK_TAP_HOLD, AK_TOGGLE = 3, 4
SCANS_PER_MS = 4  # one scan is 0.25 ms here (check_208_keys_emu.py 34)

TAP_HOLD = bytes([0, CAPS, AK_TAP_HOLD, KC_ESC, KC_LCTRL]) + struct.pack("<H", 200) + bytes([0]) + bytes(4)
TOGGLE = bytes([0, E, AK_TOGGLE, KC_LSHIFT]) + struct.pack("<H", 200) + bytes(6)

b.restore(snap)
T_US[0] = 10_000_000
set_ak(4, TAP_HOLD)
set_ak(5, TOGGLE)
assert command(TOURNAMENT, 1, 1)[1] == 1
scan({}, 40)
allseen = set()

# 1. tap-hold
timeline.clear()
scan({CAPS: 0.8}, 30 * SCANS_PER_MS)                 # a 30 ms tap
scan({}, 40 * SCANS_PER_MS)
assert presses(KC_ESC) == 1 and presses(KC_LCTRL) == 0, (presses(KC_ESC), presses(KC_LCTRL))
assert report() == set(), sorted(report())
allseen |= set().union(*timeline)
timeline.clear()
scan({CAPS: 0.8}, 400 * SCANS_PER_MS)                # held 400 ms
assert KC_LCTRL in report() and presses(KC_ESC) == 0, sorted(report())
scan({}, 40 * SCANS_PER_MS)
assert report() == set() and presses(KC_LCTRL) == 1, sorted(report())
allseen |= set().union(*timeline)
print("1 tap-hold on Caps in Tournament mode: a 30 ms tap sends Esc once, no Ctrl; held 400 ms it "
      "is Ctrl until let go, no Esc")

# 2. toggle
timeline.clear()
scan({E: 0.8}, 30 * SCANS_PER_MS)                    # tap: Shift stays down
scan({}, 100 * SCANS_PER_MS)
assert KC_LSHIFT in report(), sorted(report())
scan({E: 0.8}, 30 * SCANS_PER_MS)                    # tap again: Shift up
scan({}, 100 * SCANS_PER_MS)
assert report() == set() and presses(KC_LSHIFT) == 1, sorted(report())
allseen |= set().union(*timeline)
timeline.clear()
scan({E: 0.8}, 400 * SCANS_PER_MS)                   # held past 200 ms: a plain Shift
assert KC_LSHIFT in report()
scan({}, 40 * SCANS_PER_MS)
assert report() == set(), sorted(report())
print("2 toggle on E in Tournament mode: a tap keeps Shift down until the next tap; held 400 ms "
      "it is a plain Shift that goes up with the key")

# 3. nothing else went out
allseen |= set().union(*timeline)
assert allseen <= {KC_ESC, KC_LCTRL, KC_LSHIFT}, sorted(allseen)
assert command(TOURNAMENT, 1, 0)[1] == 0
print("3 nothing but the one key per press went out")
print("check_223_keyjobs_emu: all ok")
