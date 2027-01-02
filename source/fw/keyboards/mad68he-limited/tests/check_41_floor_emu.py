"""On-keyboard Rapid Trigger + on the MAD68 HE Limited build, in Unicorn.

usage: python check_41_floor_emu.py firmware.elf   (raw.bin next to it)

Host and emulator only. The floor verdict here is a simulation of the
emulator's ADC, not a real-keyboard result.

1  default Fn+T is Rapid Trigger +
2  tap it, press T, and hold T through the light, normal and hard holds
3  T's light shows a floor verdict
4  tap the control again: Rapid Trigger + turns on for T
5  tap, Esc: cancelled, T's flag unchanged
"""
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_210_live_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. the default Fn layer")], str(_here / "check_210_live_emu.py"), "exec"))

SP_RTP_PLUS = 0xE6
F_RTP = 8
GET_ACT, SET_ACT = 130, 131


def act_of(k):
    # GET_ACT: profile, offset; four bytes a key
    out = command(GET_ACT, 0, k)
    return list(out[1:5])


def ensure_rt(k):
    a = act_of(k)
    if a[1]:
        return
    command(SET_ACT, 0, k, 1, a[0], 10, 10, a[3])


def flags(k):
    return soul_key(0, k)[0]


b.restore(snap)
assert keymap(0, 1)[T_KEY] == SP_RTP_PLUS, hex(keymap(0, 1)[T_KEY])
print("1 default Fn+T is Rapid Trigger +")

ensure_rt(T_KEY)
assert not (flags(T_KEY) & F_RTP)

fn_press(T_KEY, 40)
assert lit()
# Pick T, let it go so rest can be read, then hold through the three holds.
move([T_KEY], 0.0, 1.0, 8)
move([T_KEY], 1.0, 0.0, 8)
idle(400)
move([T_KEY], 0.0, 1.0, 8)
hold([T_KEY], 1.0, 3 * (700 + 3000) + 800)
shown, colour = paint(T_KEY)
assert shown, "the floor check left no light on T"
assert colour != [0, 0, 0], colour
assert colour != [160, 160, 160], ("floor check said again", colour)
move([T_KEY], 1.0, 0.0, 8)
scan({}, 40)
print(f"2-3 floor check on T showed {colour} (simulation, not a real keyboard)")

fn_press(T_KEY, 40)
assert flags(T_KEY) & F_RTP, flags(T_KEY)
shown, colour = paint(T_KEY)
assert shown and colour == [0, 160, 0], ("toggle on left no light", shown, colour)
print("4 a second tap turned Rapid Trigger + on for T")

fn_press(T_KEY, 40)
move([ESC_KEY], 0.0, 1.0, 8)
move([ESC_KEY], 1.0, 0.0, 8)
scan({}, 40)
assert flags(T_KEY) & F_RTP, "Esc changed the flag"
# The cancelled check must not leave a toggle armed: the next tap starts a check.
fn_press(T_KEY, 40)
assert flags(T_KEY) & F_RTP, "a tap after Esc toggled Rapid Trigger + off"
move([ESC_KEY], 0.0, 1.0, 8)
move([ESC_KEY], 1.0, 0.0, 8)
scan({}, 40)
print("5 Esc cancelled the next check; Rapid Trigger + stayed on")

# Profile switch during a check cancels it and does not write the other profile.
assert soul_key(1, T_KEY)[0] & F_RTP == 0
fn_press(T_KEY, 40)
move([T_KEY], 0.0, 1.0, 8)
move([T_KEY], 1.0, 0.0, 8)
idle(40)
command(SET_PROFILE_CMD, 1)
idle(40)
assert command(8)[1] == 1
fn_press(T_KEY, 40)
assert soul_key(1, T_KEY)[0] & F_RTP == 0, "the toggle wrote profile 1"
assert flags(T_KEY) & F_RTP, "the cancelled check cleared profile 0"
command(SET_PROFILE_CMD, 0)
idle(20)
print("6 a profile switch cancelled the check and wrote neither profile")

# A pending learn reset is cleared when the floor check starts, and a reset
# started during the check is not swallowed by the floor key pick.
command(SET_KEYMAP, 0, 0, MENU, 1, SP_LEARN_RESET)
set_learned(Y_KEY, [7, 44, 3])
menu_press(80)
fn_press(T_KEY, 40)
move([Y_KEY], 0.0, 0.6, 8)
move([Y_KEY], 0.6, 0.0, 8)
scan({}, 40)
assert learned(Y_KEY) == [7, 44, 3], ("starting the check left the reset pending", learned(Y_KEY))
move([ESC_KEY], 0.0, 1.0, 8)
move([ESC_KEY], 1.0, 0.0, 8)
scan({}, 20)
set_learned(Y_KEY, [7, 44, 3])
fn_press(T_KEY, 40)
fn_press(38, 80)
move([Y_KEY], 0.0, 0.6, 8)
move([Y_KEY], 0.6, 0.0, 8)
scan({}, 40)
assert learned(Y_KEY) == [4, 38, 0], ("the floor check swallowed the learn reset", learned(Y_KEY))
print("7 the floor check cleared a pending reset and did not swallow a later one")

# After the result window ends, a profile switch must not treat the old key
# as a check that is still running. The reset in step 7 left the floor check
# waiting for a key, so cancel that first.
move([ESC_KEY], 0.0, 1.0, 8)
move([ESC_KEY], 1.0, 0.0, 8)
scan({}, 40)
fn_press(T_KEY, 40)
move([T_KEY], 0.0, 1.0, 8)
move([T_KEY], 1.0, 0.0, 8)
idle(400)
move([T_KEY], 0.0, 1.0, 8)
hold([T_KEY], 1.0, 3 * (700 + 3000) + 800)
shown, colour = paint(T_KEY)
assert shown and colour != [0, 0, 0], colour
move([T_KEY], 1.0, 0.0, 8)
scan({}, 40)
idle(8100)
command(SET_PROFILE_CMD, 1)
idle(40)
shown, colour = paint(T_KEY)
assert colour != [180, 0, 0], ("an ended check flashed red after a profile switch", shown, colour)
assert soul_key(1, T_KEY)[0] & F_RTP == 0
assert flags(T_KEY) & F_RTP
command(SET_PROFILE_CMD, 0)
idle(20)
print("8 an expired result stayed ended across a profile switch (simulation, not a real keyboard)")
print("check_41_floor_emu: all ok")
