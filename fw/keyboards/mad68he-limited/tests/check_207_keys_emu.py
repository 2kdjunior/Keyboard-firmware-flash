"""Soul 68 HE in Unicorn, on the real build: the key handling fixes of 2.07.

usage: python check_207_keys_emu.py firmware.elf   (raw.bin next to it)

Boots the firmware and sets up the key simulation exactly like
check_soul_emu.py (its code up to test 3 is run first), then reads the
keyboard report the PC would get (kb_report in RAM) after every scan:
- SOCD "deeper key wins": both keys all the way down (a counter-strafe) goes
  to the key pressed last, whichever order
- a profile switch while a SOCD key, a Dynamic Keystroke key and a plain key
  are held lets go of all of them, Rapid Trigger back on, nothing fires later
- Dynamic Keystroke: a quick tap leaves nothing stuck, a slam to the bottom in
  one scan sends the press action and then the bottom-out one
- Quick Stop and Multi-tap send what the key sends with the WASD swap on, also
  next to a SOCD; no Multi-tap on a SOCD key; changing the Key Print pairs
  forgets the keys Quick Stop saw down
- duplicating / resetting a profile copies / resets its Soul tables
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger")], str(_here / "check_soul_emu.py"), "exec"))

KC_E, KC_LSHIFT = 0x06, 0x7C
KC_RIGHT, KC_LEFT, KC_DOWN, KC_UP = 0x4D, 0x4E, 0x4F, 0x50
E, PF_KEY = 18, 64
GET_PROFILE, GET_OPTIONS, SET_OPTIONS, RESET_PROFILE, DUPLICATE_PROFILE = 8, 9, 10, 11, 12
SET_KEYMAP, SET_AK = 129, 133
PF0 = 0xC8


def report():
    """Keycodes (libhmk numbering) in the keyboard report right now."""
    raw = bytes(b.uc.mem_read(S["kb_report"], 28))
    keys = {hid - 2 for hid in range(4, 160) if raw[8 + hid // 8] >> (hid & 7) & 1}
    keys |= {0x7B + m for m in range(8) if raw[0] >> m & 1}
    return keys


timeline = []


def scan(travel, n=1):
    """n scans with these key travels; the report after each goes in `timeline`."""
    for _ in range(n):
        step(travel)
        timeline.append(report())


def presses(kc):
    """How many times kc went from up to down in `timeline`."""
    n, was = 0, False
    for r in timeline:
        if kc in r and not was:
            n += 1
        was = kc in r
    return n


def socd_set(a, bk, mode):
    assert command(SOCD_SET, 0, a, bk, mode, 1)[1] == 0


def set_ak(slot, ak):
    assert len(ak) == 12
    command(SET_AK, 0, slot * 12, 0, 12, *ak)


def rt_disabled():
    return bytes(b.uc.mem_read(S["rapid_trigger_disabled"], 12))


def profile():
    return command(GET_PROFILE)[1]


def wasd_swap(on):
    raw = struct.unpack("<H", command(GET_OPTIONS)[1:3])[0]
    raw = raw | 8 if on else raw & ~8
    command(SET_OPTIONS, raw & 255, raw >> 8)


# Sprint: W from the first press, Shift from 3 mm (as check_206_emu.py)
DKS_W = bytes([0, W, 2]) + bytes([KC_W, KC_LSHIFT, 0, 0]) + bytes([0x81, 0xA4, 0, 0]) + bytes([191])

# 17. SOCD "deeper key wins": all the way down on both = the last pressed key
b.restore(snap)
T_US[0] = 10_000_000
socd_set(A, D, S_DEEPER)
scan({}, 40)
for first, second, kc1, kc2 in ((A, D, KC_A, KC_D), (D, A, KC_D, KC_A)):
    timeline.clear()
    for j in range(1, 41):
        scan({first: j / 40})
    scan({first: 1.0}, 40)
    assert timeline[-1] == {kc1}, timeline[-1]
    timeline.clear()
    for j in range(1, 41):
        scan({first: 1.0, second: j / 40})
    during = timeline[:-1]
    assert all(kc2 not in r for r in during[:-5]), "the shallower key never wins"
    timeline.clear()
    scan({first: 1.0, second: 1.0}, 200)
    assert distance(A) == distance(D) == 255, (distance(A), distance(D))
    assert all(r == {kc2} for r in timeline), f"tie: {[sorted(r) for r in timeline[:3]]}"
    timeline.clear()
    for j in range(1, 41):
        scan({first: 1.0, second: 1.0 - j / 40})
    assert timeline[-1] == {kc1}, timeline[-1]
    scan({}, 40)
    assert report() == set()
command(SOCD_SET, 0, A, D, S_OFF, 0)
print("17 SOCD deeper key wins: both all the way down -> the last pressed key, A then D -> D, "
      "D then A -> A, steady for 50 ms; lifting it gives the other one back")

# 18. profile switch while a SOCD key (A of A/D), a Dynamic Keystroke key
# (W, W + Shift at the bottom) and a plain key (E) are held
b.restore(snap)
T_US[0] = 10_000_000
command(SET_KEYMAP, 0, 0, PF_KEY, 1, PF0 + 1)
command(SET_KEYMAP, 1, 0, PF_KEY, 1, PF0 + 0)
set_ak(0, DKS_W)
socd_set(A, D, S_LAST)
scan({}, 40)
held = {A: 0.8, W: 1.0, E: 0.8}
scan(held, 80)
assert {KC_A, KC_W, KC_LSHIFT, KC_E} <= report(), sorted(report())
assert rt_disabled()[W // 8] >> (W % 8) & 1, "Dynamic Keystroke turns Rapid Trigger off on W"
timeline.clear()
scan({**held, PF_KEY: 0.8}, 2)
assert profile() == 1
after = report()
assert after == set(), f"held keys stuck after the profile switch: {sorted(after)}"
assert rt_disabled() == bytes(12), rt_disabled().hex()
assert bytes(b.uc.mem_read(S["active_advanced_keys"], N_KEYS)) == bytes(N_KEYS)
assert b.r32(S["queue_size"]) == 0
scan({**held, PF_KEY: 0.8}, 200)                     # still held: nothing fires later
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
scan({}, 40)
assert report() == set()
scan({A: 0.8}, 20)                                   # profile 1: A is a plain key
assert report() == {KC_A}, report()
scan({}, 20)
scan({PF_KEY: 0.8}, 4)
scan({}, 20)
assert profile() == 0
timeline.clear()
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 40)                           # SOCD works again
assert report() == {KC_D}, report()
scan({}, 40)
assert report() == set()
print("18 profile switch with A (SOCD), W (Dynamic Keystroke, W + Shift) and E held: all let go, "
      "Rapid Trigger back on, no advanced key slot left active, nothing fires in the next 50 ms; "
      "the new profile and the way back work")

# 19. Dynamic Keystroke: a quick tap leaves nothing stuck; a slam to the
# bottom in one scan sends W and then Shift; bottom out point 0
b.restore(snap)
T_US[0] = 10_000_000
set_ak(0, DKS_W)
scan({}, 40)
for _ in range(3):
    timeline.clear()
    scan({W: 0.8})                                   # one scan down
    scan({}, 120)                                    # 30 ms: the tick rate is 30 scans
    assert report() == set() and b.r32(S["queue_size"]) == 0, f"quick tap: {sorted(report())} stuck"
assert rt_disabled() == bytes(12)
events.clear()
timeline.clear()
scan({W: 1.0}, 80)
down = [kc for _, sg, kc in events if sg == "+"]
assert down == [KC_W, KC_LSHIFT] and report() == {KC_W, KC_LSHIFT}, (down, sorted(report()))
scan({}, 80)
assert report() == set(), sorted(report())
dks0 = bytes([0, W, 2]) + bytes([KC_W, 0, 0, 0]) + bytes([0x81, 0, 0, 0]) + bytes([0])
set_ak(0, dks0)
timeline.clear()
for _ in range(3):
    scan({W: 0.8}, 60)
    scan({}, 60)
assert presses(KC_W) == 3 and report() == set(), (presses(KC_W), sorted(report()))
print("19 Dynamic Keystroke: 3 one-scan taps leave nothing stuck (queued press cancelled); "
      "a slam to the bottom in one scan sends W, then Shift, both let go after; with "
      "bottom out point 0 every press and release still works (3 presses)")

# 20. Quick Stop and Multi-tap with the WASD swap on (A = Left, D = Right,
# W = Up): they send what the key sends
b.restore(snap)
T_US[0] = 10_000_000
wasd_swap(True)
command(QSTOP, 0, 1, 0b01, 40)
scan({}, 40)
for socd in (False, True):
    if socd:
        socd_set(A, D, S_LAST)
        scan({}, 40)
    timeline.clear()
    scan({A: 0.8}, 600)                              # 150 ms
    assert report() == {KC_LEFT}, sorted(report())
    scan({}, 400)
    assert presses(KC_RIGHT) == 1 and presses(KC_D) == 0, (presses(KC_RIGHT), presses(KC_D))
    tap = sum(1 for r in timeline if KC_RIGHT in r) / 4
    assert 39 <= tap <= 42, tap
    assert report() == set()
command(QSTOP, 0, 1, 0, 40)
socd_set(A, D, S_OFF)
command(MULTI, 0, 1, W, 3, 15, *([255, 0, 0] * 3))
scan({}, 40)
timeline.clear()
scan({W: 0.8}, 20)
scan({}, 400)
assert presses(KC_UP) == 3 and presses(KC_W) == 0 and report() == set(), (presses(KC_UP), sorted(report()))
timeline.clear()
scan({W: 0.8}, 800)                                  # held past the end: stays down
assert presses(KC_UP) == 3 and report() == {KC_UP}, (presses(KC_UP), sorted(report()))
scan({}, 40)
assert report() == set()
# no Multi-tap on a SOCD key: W of W/S presses once
socd_set(W, S_KEY, S_LAST)
scan({}, 40)
timeline.clear()
scan({W: 0.8}, 20)
scan({}, 400)
assert presses(KC_UP) == 1 and report() == set(), presses(KC_UP)
command(MULTI, 0, 1, *([255, 0, 0] * 4))
wasd_swap(False)
print(f"20 WASD swap on: Quick Stop on A/D taps Right (not D) for {tap:.1f} ms, also with A/D as a "
      f"SOCD; Multi-tap on W sends Up 3 times, held past the end Up stays down; a SOCD key gets "
      f"no Multi-tap")

# 21. Quick Stop forgets the keys it saw down when the Key Print pairs change
b.restore(snap)
T_US[0] = 10_000_000
command(QSTOP, 0, 1, 0b01, 40)
scan({}, 40)
timeline.clear()
scan({A: 0.8}, 600)
command(PAIRS, 1, W, S_KEY, 255, 255, 255, 255, 255, 255)
scan({A: 0.8}, 4)
scan({}, 400)
assert presses(KC_S) == 0 and presses(KC_W) == 0 and presses(KC_D) == 0, \
    "Quick Stop fired for the new pair with the old pair's key"
command(PAIRS, 1, A, D, W, S_KEY, 255, 255, 255, 255)
command(QSTOP, 0, 1, 0, 40)
print("21 Key Print pairs changed while A was held: Quick Stop starts over, nothing tapped")

# 22. duplicate / reset profile take the Soul tables along
b.restore(snap)
set_keys(0, 5, [[F_ULTRA | F_PRINT, 3, 2, 9, 12, 10]])
command(QSTOP, 0, 1, 0b11, 55)
command(MULTI, 0, 1, E, 3, 20, *([255, 0, 0] * 3))
command(LP_SET, 0, 1)
command(DUPLICATE_PROFILE, 2, 0)
assert soul_key(2, 5) == [F_ULTRA | F_PRINT, 3, 2, 9, 12, 10], soul_key(2, 5)
assert all(soul_key(2, k) == soul_key(0, k) for k in range(N_KEYS))
assert list(command(QSTOP, 2, 0)[1:3]) == [0b11, 55]
assert list(command(MULTI, 2, 0)[1:4]) == [E, 3, 20]
assert command(LP_GET, 0)[1] & 0b101 == 0b101
command(RESET_PROFILE, 2)
assert all(soul_key(2, k) == DEFAULT_SOUL for k in range(N_KEYS))
assert list(command(QSTOP, 2, 0)[1:3]) == [0, 40]
assert [command(MULTI, 2, 0)[1 + 3 * i] for i in range(4)] == [255] * 4
assert command(LP_GET, 0)[1] & 0b101 == 0b001
assert soul_key(0, 5) == [F_ULTRA | F_PRINT, 3, 2, 9, 12, 10] and list(command(QSTOP, 0, 0)[1:3]) == [0b11, 55]
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print("22 duplicate profile 0 -> 2 copies the Soul key settings, Quick Stop, Multi-tap and Lowest "
      "point mode; reset profile 2 puts them back to the defaults; profile 0 untouched")
print("all ok")
