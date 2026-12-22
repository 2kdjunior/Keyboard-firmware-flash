"""Soul 68 HE 2.08 key handling in Unicorn, on the real build.

usage: python check_208_keys_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_207_keys_emu.py (its code up to test 17 is run
first) and reads the keyboard report the PC would get after every scan:

32 a press made by Intent Trigger ends with the key when Intent Trigger is
   turned off under it (app), or the key's profile has it off (profile key);
   the next press of the key in the new profile works
33 a profile key and a plain key pressed by the same Full press action: the
   profile switch drops the other press (2.07 left W stuck)
34 Full press sends its press action in the scan the key is pressed (2.07:
   about 30 main loop passes later); a tap holds its key for the tick rate in
   ms (the same at any loop speed)
35 Tap-Hold LT(1) (hold on other key press) and J pressed within one scan:
   J of layer 1 (2.07: J of layer 0)
36 Tournament mode flags (0xD5): bit 1 keeps SOCD on (Valorant) while Full
   press, Quick Stop and Multi-tap stay off; INFO byte 23 = flags; other bits
   refused; the Tournament key keeps the SOCD choice; the old value 1 is on
   with SOCD off
37 0xB0 SET_PROFILE switches the profile like the profile key; with keys held it
   waits until they are up, at most 2 s (2.10), then lets them go; answers the profile,
   refuses one past the last or not in use
38 reports: the scan never waits for USB; a key pressed and let go while the
   endpoint is busy still reaches the PC (press, then release); A, D and
   Space 0.3 / 0.2 ms apart all reach the PC within 2 polls; remote wakeup
   only for a deliberate press, at most every 500 ms
39 gamepad buttons past RT refused; an advanced key of an unknown type in
   the settings is left out
40 boot protocol (the BIOS, its boot menu, UEFI programs): the keyboard
   report is the 8-byte boot report, A and D in the six-key list; back in
   report protocol the full 28-byte NKRO report
41 Windows key lock (option bit 4, the app's switch and Switch by game,
   2.25): a locked Win key sends nothing; unlocked it does; the lock turned
   on while Win is held does not leave Win stuck after it is let go
"""
import struct
from pathlib import Path

from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R2, UC_ARM_REG_R3  # noqa: E402

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17. SOCD")], str(_here / "check_207_keys_emu.py"), "exec"))

TOURNAMENT, SET_PROFILE, SP_TOURNAMENT = 0xD5, 0xB0, 0xF8
SET_GP_BUTTONS, SET_IN_USE = 137, 0xEE
KC_J, KC_1 = 0x0B, 0x1C
J_KEY = 37
MO1 = 0xC1
AK_TAP_HOLD = 3


def tourn_byte():
    return b.uc.mem_read(WL + TOURN_AT, 1)[0]


def tournament(flags=None):
    out = command(TOURNAMENT, 0) if flags is None else command(TOURNAMENT, 1, flags)
    return out[1]


# 32. Intent Trigger turned off under a key it pressed (review 207 #2)
b.restore(snap)
T_US[0] = 10_000_000
command(SET_ACT, 0, E, 1, 116, 11, 11, 0)            # Rapid Trigger 11/11 on E
set_keys(0, E, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
scan({}, 40)
ramp([E], 0.12, 1, hold_ms=20)                       # fast and shallow: Intent Trigger fires
assert pressed(E) and KC_E in report()
set_keys(0, E, [[F_PRINT, 0, 0, 6, 8, 8]])           # Intent Trigger off (app)
scan({E: 0.12}, 4)
scan({}, 400)
assert not pressed(E) and report() == set(), (pressed(E), sorted(report()))

b.restore(snap)
T_US[0] = 10_000_000
for p in (0, 1):
    command(SET_ACT, p, E, 1, 116, 11, 11, 0)
set_keys(0, E, [[F_INTENT | F_PRINT, 0, 0, 6, 8, 8]])
set_keys(1, E, [[F_PRINT, 0, 0, 6, 8, 8]])
command(SET_KEYMAP, 0, 0, E, 1, PF0 + 1)             # E = profile 1 in profile 0
command(SET_KEYMAP, 1, 0, E, 1, KC_E)
scan({}, 40)
# 2.10: a profile key never fires early (Intent Trigger, Lowest point): it
# needs a plain press past its actuation point (and 1.0 mm)
ramp([E], 0.12, 1, hold_ms=20)
assert profile() == 0
scan({}, 400)
ramp([E], 0.5, 2, hold_ms=20)
assert profile() == 1
scan({}, 400)
assert not pressed(E)
timeline.clear()
for j in range(1, 41):
    scan({E: 0.8 * j / 40})
scan({E: 0.8}, 80)
scan({}, 200)
assert presses(KC_E) == 1, presses(KC_E)
print("32 Intent Trigger off under a key it pressed: the key lets go with the finger (app), and "
      "after a profile key the next press of it in the new profile works")

# 33. a Full press action that presses the profile key and W: W must not run
# after the switch (review 207 #6)
b.restore(snap)
T_US[0] = 10_000_000
command(SET_KEYMAP, 1, 0, E, 1, KC_E)
DKS_PF = bytes([0, E, 2]) + bytes([PF0 + 1, KC_W, 0, 0]) + bytes([0x01, 0x01, 0, 0]) + bytes([191])
set_ak(0, DKS_PF)
scan({}, 40)
timeline.clear()
scan({E: 0.8}, 200)
assert profile() == 1
assert all(KC_W not in r for r in timeline), "W pressed after the profile switch"
assert b.r32(S["queue_size"]) == 0
scan({}, 200)
assert report() == set(), sorted(report())
print("33 a Full press action with the profile key and W: the switch happens, W never goes in, "
      "nothing stuck")

# 34. Full press without the wait; taps in ms
b.restore(snap)
T_US[0] = 10_000_000
set_ak(1, DKS_W)
scan({}, 40)
timeline.clear()
for j in range(1, 41):
    scan({W: j / 40 * 0.5})
first_w = next(i for i, r in enumerate(timeline) if KC_W in r)
scan({}, 80)
# the same press as a plain key, for comparison
set_ak(1, bytes(12))
scan({}, 40)
timeline.clear()
for j in range(1, 41):
    scan({W: j / 40 * 0.5})
plain_w = next(i for i, r in enumerate(timeline) if KC_W in r)
assert first_w == plain_w, (first_w, plain_w)
scan({}, 80)
# a tap action (W taps E at the press): E held for the tick rate (30 ms)
DKS_TAP = bytes([0, W, 2]) + bytes([KC_E, 0, 0, 0]) + bytes([0x03, 0, 0, 0]) + bytes([191])
set_ak(1, DKS_TAP)
scan({}, 40)
timeline.clear()
scan({W: 0.5}, 400)                                  # 100 ms
held = [i for i, r in enumerate(timeline) if KC_E in r]
assert held and held[0] <= 2 and 29 <= len(held) * 0.25 <= 31, (held[:3], len(held))
scan({}, 80)
print(f"34 Full press: W goes in the same scan as with a plain key (scan {first_w} of the ramp, "
      f"2.07 waited about 30 main loop passes); a tap action holds its key {len(held) * 0.25:.1f} ms "
      "(tick rate 30, in ms)")

# 35. Tap-Hold LT(1) + J in one scan -> layer 1 J (upstream two-pass)
b.restore(snap)
T_US[0] = 10_000_000
LT = bytes([0, A, AK_TAP_HOLD, KC_A, MO1]) + struct.pack("<H", 200) + bytes([1]) + bytes(4)
set_ak(2, LT)
command(SET_KEYMAP, 0, 1, J_KEY, 1, KC_1)
scan({}, 40)
timeline.clear()
scan({A: 0.8}, 2)                                    # LT pressed, still deciding
scan({A: 0.8, J_KEY: 0.8}, 20)
assert KC_1 in report() and KC_J not in report(), sorted(report())
assert all(KC_J not in r for r in timeline)
scan({A: 0.8}, 4)
scan({}, 40)
assert report() == set(), sorted(report())
timeline.clear()
scan({A: 0.8}, 4)                                    # a tap still taps A
scan({}, 200)
assert presses(KC_A) == 1 and report() == set()
print("35 Tap-Hold LT(1) (hold on other key press) + J within one scan: J of layer 1 (1), not J; a "
      "tap still sends A")

# 36. Tournament mode flags
b.restore(snap)
T_US[0] = 10_000_000
socd_set(A, D, S_LAST)
set_ak(1, DKS_W)
command(QSTOP, 0, 1, 0b01, 40)
scan({}, 40)
assert tournament(3) == 3 and command(INFO)[23] == 3 and tourn_byte() == 3
command(TOURNAMENT, 1, 4, expect=False)
command(TOURNAMENT, 1, 0x81, expect=False)
assert tournament() == 3
timeline.clear()
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 200)
assert report() == {KC_D}, sorted(report())          # SOCD kept
scan({}, 400)
assert presses(KC_D) == 1, "Quick Stop tapped D with SOCD kept"
timeline.clear()
scan({W: 1.0}, 200)
assert all(KC_LSHIFT not in r for r in timeline) and report() == {KC_W}
scan({}, 80)
command(SET_KEYMAP, 0, 0, PF_KEY, 1, SP_TOURNAMENT)
scan({}, 40)
scan({PF_KEY: 0.8}, 40)
scan({}, 40)
assert tournament() == 2                             # off, SOCD choice kept
scan({PF_KEY: 0.8}, 40)
scan({}, 40)
assert tournament() == 3
assert tournament(1) == 1                            # the 2.07 value: on, SOCD off
timeline.clear()
scan({A: 0.8}, 40)
scan({A: 0.8, D: 0.8}, 200)
assert report() == {KC_A, KC_D}, sorted(report())
scan({}, 40)
assert tournament(0) == 0 and command(INFO)[23] == 0
print("36 Tournament flags: 3 (on + keep SOCD, Valorant) keeps the A/D SOCD (D only) with Full "
      "press and Quick Stop off; INFO byte 23 = 3; 4 and 0x81 refused; the key goes 3 -> 2 -> 3; "
      "1 = on with SOCD off (A and D)")

# 37. SET_PROFILE (0xB0)
b.restore(snap)
T_US[0] = 10_000_000
set_ak(0, DKS_W)
socd_set(A, D, S_LAST)
scan({}, 40)
held = {A: 0.8, W: 1.0, E: 0.8}
scan(held, 80)
assert {KC_A, KC_W, KC_LSHIFT, KC_E} <= report()
o = command(SET_PROFILE, 1)                          # 2.10: waits while a key is down
assert o[1] == 0 and o[2] == 1 and profile() == 0, list(o[:3])
scan(held, 7600)                                     # 1.9 s: still waiting, keys still in
assert profile() == 0 and {KC_A, KC_E} <= report()
scan(held, 800)                                      # past 2 s: switched anyway
assert profile() == 1
timeline.clear()
scan(held, 200)
assert all(r == set() for r in timeline), [sorted(r) for r in timeline if r][:3]
assert rt_disabled() == bytes(12)
scan({}, 40)
assert command(SET_PROFILE, 1)[1] == 1               # already there
command(SET_PROFILE, 4, expect=False)
command(SET_PROFILE, 255, expect=False)
assert command(SET_PROFILE, 0)[1] == 0 and profile() == 0
command(SET_IN_USE, 2, 4)
command(SET_PROFILE, 3, expect=False)                # not in use
assert profile() == 0
print("37 0xB0 SET_PROFILE: with A, W and E held it waits (2.10), after 2 s switches to profile 1 "
      "anyway, all let go and nothing fires; answers the profile; 4, 255 and a profile not in use "
      "refused")

# 38. reports never wait for USB
b.restore(snap)
T_US[0] = 10_000_000
usb = {"ready": True, "mounted": 1, "suspended": 0}
sent, wakes = [], []
R0 = UC_ARM_REG_R0


def ret(v):
    return lambda bd: bd.uc.reg_write(R0, v)


def on_report(bd):
    inst = bd.reg(R0)
    if inst == 0:
        if not usb["ready"]:
            bd.uc.reg_write(R0, 0)
            return
        raw = bytes(bd.uc.mem_read(bd.reg(UC_ARM_REG_R2), bd.reg(UC_ARM_REG_R3)))
        keys = {hid - 2 for hid in range(4, 160) if raw[8 + hid // 8] >> (hid & 7) & 1}
        keys |= {0x7B + m for m in range(8) if raw[0] >> m & 1}
        sent.append((T_US[0], keys))
        usb["ready"] = False                         # until the host polls
    bd.uc.reg_write(R0, 1)


b.skip.discard(S["hid_send_reports"])
for name, fn in (("tud_hid_n_ready", lambda bd: bd.uc.reg_write(R0, int(usb["ready"] or bd.reg(R0) != 0))),
                 ("tud_mounted", lambda bd: bd.uc.reg_write(R0, usb["mounted"])),
                 ("tud_suspended", lambda bd: bd.uc.reg_write(R0, usb["suspended"])),
                 ("tud_remote_wakeup", lambda bd: (wakes.append(T_US[0]), bd.uc.reg_write(R0, 1))),
                 ("tud_hid_n_get_protocol", lambda bd: bd.uc.reg_write(R0, 1)),   # report protocol
                 ("tud_hid_n_report", on_report)):
    b.calls[S[name]] = fn
    b.skip.add(S[name])


def poll():
    """The host takes the report in the endpoint; TinyUSB calls back."""
    if not usb["ready"]:
        usb["ready"] = True
        b.run(S["tud_hid_report_complete_cb"], count=200_000, args=(0, 0, 28), reset_sp=False)


def run_ms(travels, ms):
    """250 us scans (+ the main loop's hid_task), the host polling every 1 ms."""
    for i in range(int(ms * 4)):
        step(travels(i) if callable(travels) else travels)
        b.run(S["hid_task"], count=200_000, reset_sp=False)
        if T_US[0] % 1000 == 0:
            poll()


set_keys(0, E, [[F_PRINT, 0, 0, 6, 8, 8]])
command(SET_ACT, 0, E, 1, 40, 0, 0, 0)
run_ms({}, 10)
sent.clear()
# E pressed and let go within 0.5 ms while the endpoint holds an older report
usb["ready"] = False
for tr in ({E: 0.8}, {E: 0.8}, {}, {}):
    step(tr)
    b.run(S["hid_task"], count=200_000, reset_sp=False)
assert not sent
poll()
run_ms({}, 5)
assert [k for _, k in sent[:2]] == [{KC_E}, set()], sent
# A, D, W 0.3 / 0.2 ms apart
run_ms({}, 5)
sent.clear()
t0 = T_US[0]
seq = [{}, {A: 0.8}, {A: 0.8}, {A: 0.8, D: 0.8}, {A: 0.8, D: 0.8, W: 0.8}]
for tr in seq:
    step(tr)
    b.run(S["hid_task"], count=200_000, reset_sp=False)
    if T_US[0] % 1000 == 0:
        poll()
run_ms({A: 0.8, D: 0.8, W: 0.8}, 3)
got = {}
for t, keys in sent:
    for k in keys:
        got.setdefault(k, t)
assert {KC_A, KC_D, KC_W} <= set(got), sent
polls = max(got[k] for k in (KC_A, KC_D, KC_W)) - t0
assert polls <= 2000, sent
# the scan never waits: hid_send_reports with a busy endpoint is short
usb["ready"] = False
a0 = sum(b.hot.values())
b.run(S["hid_send_reports"], count=200_000, reset_sp=False)
cost = sum(b.hot.values()) - a0
assert cost < 1500, cost
usb["ready"] = True
run_ms({}, 5)
# remote wakeup
usb["suspended"] = 1
wakes.clear()
run_ms({}, 5)
run_ms({E: 0.06}, 5)                                 # brushed just past its actuation point
brush = distance(E)
assert pressed(E) and brush < 64 and not wakes, (pressed(E), brush, wakes)
run_ms({}, 5)
run_ms({E: 0.5}, 5)                                  # a real press
assert len(wakes) == 1, wakes
run_ms({}, 50)
run_ms({E: 0.5}, 5)                                  # again 60 ms later: not yet
assert len(wakes) == 1, wakes
run_ms({}, 500)
run_ms({E: 0.5}, 5)
assert len(wakes) == 2, wakes
usb["suspended"] = 0
for name in ("tud_hid_n_ready", "tud_mounted", "tud_suspended", "tud_remote_wakeup", "tud_hid_n_get_protocol",
             "tud_hid_n_report"):
    del b.calls[S[name]]
    b.skip.discard(S[name])
b.skip.add(S["hid_send_reports"])
print(f"38 reports: E pressed and let go while the endpoint was busy reaches the PC as press then "
      f"release; A, D and W 0.3 / 0.2 ms apart all in within {polls / 1000:.0f} polls; "
      f"hid_send_reports with a busy endpoint {cost} instructions (no wait); remote wakeup not for "
      f"a brush (pressed, travel {brush}/255), yes for a press, not again within 500 ms")

# 39. hardening
b.restore(snap)
command(SET_GP_BUTTONS, 0, 0, 2, 1, 2)
command(SET_GP_BUTTONS, 0, 0, 2, 1, 99, expect=False)
EE = b.r32(S["eeconfig"])
set_ak(3, bytes([0, E, AK_TAP_HOLD, KC_A, MO1]) + struct.pack("<H", 200) + bytes([1]) + bytes(4))
raw = bytes(b.uc.mem_read(EE, 0x4000))
needle = bytes([0, E, AK_TAP_HOLD, KC_A, MO1])
at = raw.index(needle)
b.uc.mem_write(EE + at + 2, bytes([99]))             # a type this firmware does not know
b.run(S["layout_load_advanced_keys"], count=2_000_000)
indices = S["advanced_key_indices"]
assert b.uc.mem_read(indices + E, 1)[0] == 0
print("39 gamepad button 99 refused (1, 2 taken); an advanced key of type 99 in the settings is "
      "left out at load")

# 40. boot protocol: the 8-byte boot report
b.restore(snap)
T_US[0] = 10_000_000
usb = {"ready": True, "mounted": 1, "suspended": 0}
proto = {"v": 0}                                     # HID_PROTOCOL_BOOT
raws = []
# 2.10 sends the short report only after the host's own SET_PROTOCOL(boot)
# (tud_hid_set_protocol_cb; TinyUSB's protocol byte alone reads boot before
# the interface is opened): what that call sets
b.uc.mem_write(S["kb_boot_protocol"], b"\x01")


def on_report_raw(bd):
    if bd.reg(R0) == 0:
        if not usb["ready"]:
            bd.uc.reg_write(R0, 0)
            return
        raws.append((proto["v"], bytes(bd.uc.mem_read(bd.reg(UC_ARM_REG_R2), bd.reg(UC_ARM_REG_R3)))))
        usb["ready"] = False
    bd.uc.reg_write(R0, 1)


stubs40 = (("tud_hid_n_ready", lambda bd: bd.uc.reg_write(R0, int(usb["ready"] or bd.reg(R0) != 0))),
           ("tud_mounted", lambda bd: bd.uc.reg_write(R0, usb["mounted"])),
           ("tud_suspended", lambda bd: bd.uc.reg_write(R0, usb["suspended"])),
           ("tud_remote_wakeup", lambda bd: bd.uc.reg_write(R0, 1)),
           ("tud_hid_n_get_protocol", lambda bd: bd.uc.reg_write(R0, proto["v"])),
           ("tud_hid_n_report", on_report_raw))
b.skip.discard(S["hid_send_reports"])
for name, fn in stubs40:
    b.calls[S[name]] = fn
    b.skip.add(S[name])
run_ms({}, 5)
raws.clear()
run_ms({A: 0.8, D: 0.8}, 5)
boot = [r for v, r in raws if v == 0]
assert boot and all(len(r) == 8 for r in boot), [len(r) for r in boot]
assert {0x04, 0x07} <= set(boot[-1][2:8]) and boot[-1][1] == 0, boot[-1].hex()
run_ms({}, 5)
assert raws[-1][1] == bytes(8), raws[-1][1].hex()     # all keys up
proto["v"] = 1                                       # HID_PROTOCOL_REPORT
b.uc.mem_write(S["kb_boot_protocol"], b"\x00")
raws.clear()
run_ms({A: 0.8}, 5)
assert raws and all(len(r) == 28 for _, r in raws), [len(r) for _, r in raws]
assert raws[-1][1][8 + 0x04 // 8] >> (0x04 & 7) & 1, raws[-1][1].hex()
for name, _ in stubs40:
    del b.calls[S[name]]
    b.skip.discard(S[name])
b.skip.add(S["hid_send_reports"])
print(f"40 boot protocol: {len(boot)} boot reports of 8 bytes, A and D in the key list "
      f"({boot[-1].hex()}); report protocol: 28 bytes with the NKRO bitmap")

# 41. Windows key lock: option bit 4 (gui_lock_enabled), as app/winlock.mjs sets it
b.restore(snap)
T_US[0] = 10_000_000
WIN_KEY, KC_LGUI = 59, 0x7E


def win_lock(on):
    raw = struct.unpack("<H", command(GET_OPTIONS)[1:3])[0]
    raw = raw | 16 if on else raw & ~16
    command(SET_OPTIONS, raw & 255, raw >> 8)
    assert struct.unpack("<H", command(GET_OPTIONS)[1:3])[0] == raw


command(SET_KEYMAP, 0, 0, WIN_KEY, 1, KC_LGUI)
scan({}, 40)
win_lock(True)
scan({WIN_KEY: 1.0}, 40)
assert KC_LGUI not in report(), sorted(report())
scan({}, 40)
win_lock(False)
scan({WIN_KEY: 1.0}, 40)
assert KC_LGUI in report(), sorted(report())
win_lock(True)                                        # turned on while Win is held
scan({WIN_KEY: 1.0}, 20)
scan({}, 40)
assert report() == set(), sorted(report())            # let go: nothing stuck
scan({WIN_KEY: 1.0}, 40)
assert KC_LGUI not in report(), sorted(report())
scan({}, 40)
win_lock(False)
print("41 Windows key lock: locked Win sends nothing, unlocked it does, locking while held leaves nothing stuck")
print("all ok")
