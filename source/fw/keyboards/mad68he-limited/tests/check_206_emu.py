"""Soul 68 HE 2.06 in Unicorn, on the real build: Lowest point mode, Quick
Stop, Multi-tap, Sprint on full press (libhmk Dynamic Keystroke) and Key
Print's count of strokes that never fired.

usage: python check_lowest_emu.py firmware.elf   (raw.bin next to it)

Boots the firmware and sets up the key simulation exactly like
check_soul_emu.py (its code up to test 3 is run first), then plays one key
with Lowest point mode on: fast and slow presses, finger brushes that fire and
get caught, the save once the keys are still, switching it off, Reset, and a
2.05 settings table being kept on update; then the game keys.
"""
from pathlib import Path

from unicorn.arm_const import UC_ARM_REG_R0  # noqa: E402

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger")], str(_here / "check_soul_emu.py"), "exec"))
# 12. Lowest point mode: one switch, every key fires at the lowest point when
# pressed fast, a slow sink fires at the learned firm point, brushes that fire
# are caught and the key learns; saved once the keys are still
def lp_get(key):
    out = command(LP_GET, key // 8 * 8)
    o = 4 + (key % 8) * 7
    speed, firm, rest, presses, misclicks = struct.unpack("<BBBHH", bytes(out[o:o + 7]))
    return out[1], (speed, firm, rest), presses, misclicks


b.restore(snap)
K = 20                                               # a letter key in no pair
command(LP_SET, 4, 1, expect=False)
command(LP_SET, 0, 2, expect=False)
assert command(LP_SET, 0, 1)[1] == 1
# 2.08: K is a reach key (not WASD / Shift / Ctrl / Space): it starts two
# ladder steps stricter (step 4, speed limit 8 units/ms); the saved byte is
# the ladder step, LP_GET answers the limit
LP_LIMITS = [4, 5, 6, 7, 8, 8, 10, 10, 12]
assert lp_get(K) == (1, (8, 38, 0), 0, 0), lp_get(K)
for _ in range(20):
    step({})
# (travel 0.7 in 60 ms: the same press Ultra Click fires on at 0.10 mm in
# check_soul_emu.py; W is a plain key with its actuation point at 116)
fast = ramp([K, W], 0.7, 60)
# (2.08: time-based speed and confirmation: at these 250 us steps this ~9
# units/ms press fires at 14-17, 2.07 at 6-9; at the real ~650 us scan the
# same press fires at the same travel in both. K, a reach key, also starts
# two ladder steps stricter than W)
# (r9: no live readings come in here, as with always reading switched off, and
# in this mode a key then has to stay fast for twice as long: 0.5 ms or 4 to 5
# units more at this speed, and at 24 units, 0.38 mm, it waits no longer. On a
# keyboard the new key filter makes up for that, it is that much closer to the
# finger; here the filter is put where the finger is, so only the wait shows.
# In the finger model, sa_delay_test.c ON=0, a press is as early as in 3.1.1 or
# earlier at every speed, with fewer accidental touches)
assert 6 <= fast[K] <= 24 and 6 <= fast[W] <= 20, f"lowest point: fast press fired at {fast[K]} / {fast[W]}"
ramp([K, W], 0.0, 30, frm=0.7)
for _ in range(40):
    step({})
slow = ramp([K], 0.5, 600)
assert 38 <= slow[K] <= 40, f"slow sink fired at {slow[K]} (firm point 38, actuation 116)"
ramp([K], 0.0, 600, frm=0.5)
for _ in range(40):
    step({})
for _ in range(6):                                   # the usual depth
    ramp([K], 0.8, 8)
    ramp([K], 0.0, 8, hold_ms=10, frm=0.8)
_, learned0, presses0, _ = lp_get(K)
brush_fires = []
# (r9: this part at the scan's real 300 us: speeds are taken from readings 290 us
# or more apart now, at 250 us steps every second one would be left out. ramp
# counts four steps a ms: 2.5 = 3 ms)
step.__defaults__ = (300,)
for _ in range(16):                                  # a finger brushing the key
    hit = ramp([K], 0.03, 2.5)                       # to about 0.4 mm
    ramp([K], 0.0, 5, hold_ms=25, frm=0.03)
    brush_fires.append(K in hit)
bits, learned, presses, misclicks = lp_get(K)
# (the key tightens one step per two misclicks, so a few more brushes fire
# before it has learned than with the old one-misclick steps)
assert 2 <= sum(brush_fires) <= 10 and not any(brush_fires[-4:]), brush_fires
assert misclicks == sum(brush_fires) and presses == presses0 + misclicks, (presses, misclicks)
assert learned[0] > learned0[0], (learned0, learned)
step.__defaults__ = (250,)
real = ramp([K], 0.8, 60)
# (2.08: a key that learned brushes sits on a stricter ladder step, which
# also confirms for longer (up to 1.5 ms), so this slow-ish real press (60 ms
# to the bottom) fires at about 27 (0.4 mm); 2.07 fired it at 12)
assert real.get(K, 255) <= 30, f"a real press still fires low: {real} (learned {learned})"
ramp([K], 0.0, 8, hold_ms=10, frm=0.8)
# nothing saved while playing; saved after 3 s of stillness
at = WL + LEARNED_AT + 3 * K
assert list(b.uc.mem_read(at, 3)) == [4, 38, 0]
b.flash_writes.clear()
step({}, dt_us=2_000_000)
step({}, dt_us=2_000_000)
saved = list(b.uc.mem_read(at, 3))
assert LP_LIMITS[saved[0]] == learned[0] and tuple(saved[1:]) == learned[1:], (saved, learned)
assert b.flash_writes and all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
# Lowest point off: the key's own settings again (actuation 116, plain)
assert command(LP_SET, 0, 0)[1] == 0
for _ in range(20):
    step({})
plain = ramp([K], 0.7, 6)
assert plain[K] >= 116, f"lowest point off: fired at {plain[K]}"
ramp([K], 0.0, 30, frm=0.7)
# Reset forgets what was learned (and saves)
command(LP_RESET, 99, expect=False)
command(LP_RESET, 255)
assert lp_get(K)[1:] == ((8, 38, 0), 0, 0) and list(b.uc.mem_read(at, 3)) == [4, 38, 0]

# Settings from 2.05 (version 1) are kept: Lowest point mode is added, off
set_keys(1, 7, [[F_ULTRA, 3, 2, 9, 12, 10]])
b.uc.mem_write(WL + SOUL_OFFSET + 4, struct.pack("<HH", 1, V1_SIZE))
b.uc.mem_write(WL + LOWEST_AT, bytes(i & 255 for i in range(V4_SIZE - V1_SIZE)))  # leftovers
b.run(S["soul_init"], count=5_000_000)
magic, version, size = struct.unpack("<IHH", bytes(b.uc.mem_read(WL + SOUL_OFFSET, 8)))
assert version == 5 and size == V5_SIZE, (version, size)
assert list(b.uc.mem_read(WL + SHADOW_AT, N_PROFILES)) == [1] * N_PROFILES
assert b.uc.mem_read(WL + TOURN_AT, 1)[0] == 0, "the unused version 3 byte is not cleared"
assert soul_key(1, 7) == [F_ULTRA, 3, 2, 9, 12, 10], soul_key(1, 7)
assert list(b.uc.mem_read(WL + LOWEST_AT, N_PROFILES)) == [0] * N_PROFILES
assert list(b.uc.mem_read(WL + LEARNED_AT, 3 * N_KEYS)) == LEARNED_DEFAULT
assert list(b.uc.mem_read(WL + QSTOP_AT, 2 * N_PROFILES)) == [0] * N_PROFILES + [40] * N_PROFILES
assert list(b.uc.mem_read(WL + MULTI_AT, 12 * N_PROFILES)) == [255] * 12 * N_PROFILES
print(f"12 Lowest point mode: fast presses fired at {fast[K]} / {fast[W]} (0.10 mm = 6, actuation 116), "
      f"slow sink at {slow[K]} (firm 38); brushes fired {brush_fires} -> {misclicks} misclicks caught, "
      f"speed limit {learned0[0]} -> {learned[0]}, a real press still fired at {real[K]}; saved only "
      f"after 3 s still; off = key's own point ({plain[K]}); reset; 2.05 settings kept on update")

# The keyboard report as the PC gets it: every keycode added / taken away
hid = []
b.calls[S["hid_keycode_add"]] = lambda bd: hid.append((now[0], "+", bd.reg(UC_ARM_REG_R0)))
b.calls[S["hid_keycode_remove"]] = lambda bd: hid.append((now[0], "-", bd.reg(UC_ARM_REG_R0)))


def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


# 13. Quick Stop on A/D: hold A, let go -> D is tapped for 40 ms; a short tap
# of A does nothing, nor does letting go of A while D is held
b.restore(snap)
command(QSTOP, 0, 1, 1 << 5, 40, expect=False)      # no pair slot 5
command(QSTOP, 0, 1, 1, 0, expect=False)            # 0 ms
command(QSTOP, 0, 1, 1, 151, expect=False)
out = command(QSTOP, 0, 1, 0b01, 40)
assert list(out[1:3]) == [1, 40], list(out[1:5])
idle(10)
hid.clear()
ramp([A], 0.8, 8, hold_ms=150)
t_up = T_US[0]
ramp([A], 0.0, 4, frm=0.8)
idle(80)
d_on = [t for t, sg, kc in hid if kc == KC_D and sg == "+"]
d_off = [t for t, sg, kc in hid if kc == KC_D and sg == "-"]
assert len(d_on) == 1 and len(d_off) == 1, hid
tap_ms = (d_off[0] - d_on[0]) / 1000
assert 39 <= tap_ms <= 42 and d_on[0] - t_up <= 5000, (tap_ms, d_on[0] - t_up)
hid.clear()
ramp([A], 0.8, 8, hold_ms=20)                        # a short tap
ramp([A], 0.0, 4, frm=0.8)
idle(80)
assert not any(kc == KC_D for _, _, kc in hid), hid
hid.clear()
ramp([A, D], 0.8, 8, hold_ms=150)                    # D still held
step({D: 0.8})
for _ in range(16):
    step({D: 0.8})
for _ in range(200):
    step({D: 0.8})
assert not any(kc == KC_D and sg == "-" for _, sg, kc in hid), "D held: never taken away"
ramp([D], 0.0, 4, frm=0.8)
idle(80)
stops = struct.unpack("<H", command(QSTOP, 0, 0)[3:5])[0]
command(QSTOP, 0, 1, 0, 40)
print(f"13 Quick Stop A/D: let go of A after 150 ms -> D tapped for {tap_ms:.1f} ms, "
      f"{(d_on[0] - t_up) / 1000:.2f} ms after A went up; short tap and D-held cases send nothing "
      f"extra; stops counted {stops}")

# 14. Multi-tap on E: one quick press sends E 4 times, 15 ms apart
E = 18
KC_E = 0x06
command(MULTI, 0, 1, E, 9, 15, *([255, 0, 0] * 3), expect=False)   # 9 presses
command(MULTI, 0, 1, E, 4, 2, *([255, 0, 0] * 3), expect=False)    # 2 ms
command(MULTI, 0, 1, E, 4, 15, E, 3, 15, *([255, 0, 0] * 2), expect=False)  # twice
out = command(MULTI, 0, 1, E, 4, 15, *([255, 0, 0] * 3))
assert list(out[1:4]) == [E, 4, 15], list(out[1:13])
idle(10)
hid.clear()
ramp([E], 0.8, 8, hold_ms=10)                        # released well before the 4th
ramp([E], 0.0, 4, frm=0.8)
idle(200)
e_downs = [t for t, sg, kc in hid if kc == KC_E and sg == "+"]
e_ups = [t for t, sg, kc in hid if kc == KC_E and sg == "-"]
assert len(e_downs) >= 4 and len(e_ups) >= 4, hid
# the PC sees 4 separate presses: count the up -> down changes of the report
state, presses = False, 0
for _, sg, kc in hid:
    if kc != KC_E:
        continue
    if sg == "+" and not state:
        presses += 1
    state = sg == "+"
assert presses == 4 and not state, (presses, state, hid)
command(MULTI, 0, 1, *([255, 0, 0] * 4))
print(f"14 Multi-tap on E: one 20 ms press -> {presses} presses reach the PC, ends up")

# 15. Sprint on full press = libhmk Dynamic Keystroke on W, written with the
# libhmk command the program uses: W from the first press, Shift from 3 mm
SET_AK = 133
dks = bytes([0, W, 2]) + bytes([KC_W, 0x7C, 0, 0]) + bytes([0x81, 0xA4, 0, 0]) + bytes([191])
assert len(dks) == 12
command(SET_AK, 0, 0, 0, 12, *dks)
idle(10)
events.clear()
ramp([W], 0.4, 20, hold_ms=30)
half = [kc for _, sg, kc in events if sg == "+"]
ramp([W], 0.95, 20, frm=0.4, hold_ms=30)
full = [kc for _, sg, kc in events if sg == "+"]
ramp([W], 0.4, 20, frm=0.95, hold_ms=30)
back = [kc for _, sg, kc in events if sg == "-"]
ramp([W], 0.0, 20, frm=0.4)
idle(30)
gone = [kc for _, sg, kc in events if sg == "-"]
assert half == [KC_W] and full == [KC_W, 0x7C] and back == [0x7C] and sorted(gone) == sorted([0x7C, KC_W]), (half, full, back, gone)
command(SET_AK, 0, 0, 0, 12, *bytes(12))
print(f"15 Sprint on full press (Dynamic Keystroke on W): half press -> W, full press -> W + Shift, "
      f"back up to half -> Shift lets go, all the way up -> W lets go")

# 16. Key Print counts the strokes that never fired (brushes, short taps)
command(KEY_PRINT, 1)
for _ in range(5):
    ramp([K], 0.8, 8, hold_ms=20)
    ramp([K], 0.0, 8, frm=0.8)
    idle(20)
for _ in range(3):
    ramp([K], 0.05, 30)                              # about 0.6 mm, slow: no press
    ramp([K], 0.0, 30, frm=0.05)
    idle(20)
out = command(UNFIRED, K // 15 * 15)
o = 1 + (K % 15) * 4
cnt, deepest, avg = struct.unpack("<HBB", bytes(out[o:o + 4]))
assert cnt == 3 and 36 <= deepest <= 44 and 34 <= avg <= 44, (cnt, deepest, avg)
command(KEY_PRINT, 0)
print(f"16 Key Print: {cnt} strokes that never fired, deepest {deepest}, average {avg} (0.6 mm = 38)")
print("all ok")
