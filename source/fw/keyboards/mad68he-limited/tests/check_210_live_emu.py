"""Soul 68 HE 2.10 live learning from the keyboard alone, in Unicorn, on the
real build.

usage: python check_210_live_emu.py firmware.elf   (raw.bin next to it)

Runs check_207_keys_emu.py's harness (check_soul_emu.py up to test 3, plain
keys in profile 0, the keyboard report after every scan), then:

1  the default Fn layer has the keyboard-only controls (Fn+L Learn, Fn+K
   reset, Fn+J noise check, Fn+[ looser, Fn+] stricter, Fn+Bksp misclick,
   Fn+Enter missed it, Fn+T Tournament) and keeps the stock Fn keys
   (Fn+\\ WASD swap, Fn+M Mac, Fn+N NKRO); W A S D stay transparent
2  Learn tap = Lowest point mode on in this profile, nothing sent
3  menu and layer keys never fire early: a light 0.15 brush presses Y (Lowest
   point mode) but not the menu key nor Fn, and with Fn held not Fn+L; a
   full press of Fn then L turns live learning off and on again
4  Learn held: the strictness map on the lights; 1 s: locked (learn[p] bit
   0, Lowest point mode stays on and LP_GET shows it on); locked, a misclick
   mark and brushes change nothing; 0xB5 reads it; the lock survives a
   power cycle (a fresh boot from the flash sector)
5  unlocked: a misclick mark tightens T one step and T flashes red < 200 ms;
   with the lights idle nothing is painted
6  reset key: tap, then T: T back to its start and not sent; tap, then Esc:
   cancelled, Esc not sent, T kept; hold 3 s: every key, saved at once
7  stricter / looser: the profile trim (learn[p] bits 4-7) +2, then down to
   -4 and no further; the digits show it; it survives a power cycle; trim +4
   makes the strictest key fire only at its firm point
8  missed it: a slow 0.5 mm press that did not fire, then the missed-it key:
   that key one step looser and flashing green; again does nothing; 0xB5
   op 2 does the same
9  noise check held: every key painted (fresh measurement)
10 Tournament mode: learning frozen (brushes and marks change nothing), the
   menu keys do nothing (the key flashes red), Tournament key still works
11 profile switch: the profile's digit lights for 1 s
12 0xB5 set: lock / trim per profile, bad values refused
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_keys_emu.py").read_text()
exec(compile(_src[: _src.index("# 17.")], str(_here / "check_207_keys_emu.py"), "exec"))
from unicorn.arm_const import UC_ARM_REG_R0  # noqa: E402

MISCLICK_CMD, TOURNAMENT_CMD, SET_PROFILE_CMD, LEARN_CMD = 0xB1, 0xD5, 0xB0, 0xB5
SP_MISSED, SP_MISCLICK, SP_TOURNAMENT = 0xE1, 0xF9, 0xF8
SP_LEARN, SP_LEARN_RESET, SP_STRICTER, SP_LOOSER, SP_NOISE_CHECK = range(0xFA, 0xFF)
SP_WASD_SWAP, SP_NKRO_TOGGLE, SP_MAC_MODE, MO1 = 0xF0, 0xF2, 0xF5, 0xC1
GET_KEYMAP = 128
KC_ESC, KC_T, KC_Y, KC_L = 0x27, 0x15, 0x18, 0x0D
T_KEY, Y_KEY, ESC_KEY, MENU, FN, L_KEY = 20, 21, 0, 64, 63, 39
DIGIT = {1: 1, 2: 2, 5: 5, 6: 6, 7: 7, 4: 4}     # key index of digit n
PAINT_BUF = CMD_BUF + 128
SECTOR11, SECTOR_SIZE = 0x080E0000, 0x20000
FIRM_ONLY = 9


# Travel (0-1 of the ADC span the harness drives) -> distance units, as
# measured on this build (the analog curve is not linear)
_CURVE = [(0, 0.0), (9, 0.01), (17, 0.02), (25, 0.03), (40, 0.05), (58, 0.08), (69, 0.1),
          (82, 0.125), (89, 0.14), (93, 0.15), (112, 0.2), (143, 0.3), (188, 0.5), (255, 1.0)]


def tr(units):
    """The travel that reads about `units` (255 = 4 mm)."""
    for (u0, t0), (u1, t1) in zip(_CURVE, _CURVE[1:]):
        if units <= u1:
            return t0 + (t1 - t0) * (units - u0) / (u1 - u0)
    return 1.0


def idle(ms):
    for _ in range(int(ms * 4)):
        step({})


def learned(k, board=None):
    return list((board or b).uc.mem_read((board or b).syms["soul_lp_learned"] + 3 * k, 3))


def set_learned(k, v):
    b.uc.mem_write(S["soul_lp_learned"] + 3 * k, bytes(v))


def lowest0():
    return b.uc.mem_read(WL + LOWEST_AT, 1)[0]


def learn_byte(p=0):
    return b.uc.mem_read(WL + LEARN_AT + p, 1)[0]


def move(keys, frm, to, ms, extra=None):
    """Keys moved linearly over ms, the report recorded after every scan;
    returns the distance each key first pressed at."""
    first = {}
    n = max(1, int(ms * 4))
    for i in range(1, n + 1):
        scan({**(extra or {}), **{k: frm + (to - frm) * i / n for k in keys}})
        for k in keys:
            if pressed(k) and k not in first:
                first[k] = distance(k)
    return first


def tap(k, hold_ms=60, depth=0.3, down_ms=10):
    """A press of one key; True if it fired."""
    first = move([k], 0.0, depth, down_ms)
    first.update(move([k], depth, depth, hold_ms))
    move([k], depth, 0.0, 8)
    scan({}, 80)
    return k in first


def hold(keys, to, ms):
    """Keys held still at `to` for ms, in coarse 20 ms scans (fast to run)."""
    for _ in range(int(ms // 20)):
        step({k: to for k in keys}, dt_us=20_000)
        timeline.append(report())


def menu_press(hold_ms, key=MENU):
    """A menu key all the way down (a deliberate press), held, let go."""
    move([key], 0.0, 1.0, 5)
    hold([key], 1.0, hold_ms)
    move([key], 1.0, 0.0, 5)
    scan({}, 20)


def fn_press(key, hold_ms=60):
    """Fn held, `key` pressed all the way and let go, Fn let go."""
    move([FN], 0.0, 1.0, 5)
    move([key], 0.0, 1.0, 5, extra={FN: 1.0})
    move([key], 1.0, 1.0, hold_ms, extra={FN: 1.0})
    move([key], 1.0, 0.0, 5, extra={FN: 1.0})
    move([FN], 1.0, 0.0, 5)
    scan({}, 20)


def lit():
    b.run(S["soul_live_lit"], count=200_000)
    return b.reg(UC_ARM_REG_R0) & 0xFF


def paint(k):
    b.uc.mem_write(PAINT_BUF, b"\0\0\0")
    b.run(S["soul_live_paint"], count=200_000, args=(k, PAINT_BUF))
    return b.reg(UC_ARM_REG_R0) & 0xFF, list(b.uc.mem_read(PAINT_BUF, 3))


def learn_get():
    out = command(LEARN_CMD, 0)
    return {"on": out[1], "locked": out[2], "profile": out[3], "frozen": out[4], "menu": out[5],
            "profiles": out[6], "trim": list(struct.unpack("<4b", bytes(out[8:12])))}


class Rebooted:
    """Power cycle: a new board booted from this board's settings sector (the
    same flash model, so the write log replays as the chip would)."""

    def __init__(self):
        nb = Board(ELF)
        nb.uc.mem_write(SECTOR11, bytes(b.uc.mem_read(SECTOR11, SECTOR_SIZE)))
        nb.skip |= {nb.syms["analog_init"], nb.syms["matrix_init"], nb.syms["hid_send_reports"]}
        nb.stop |= {nb.syms["tud_rhport_init"]}
        nb.run(count=60_000_000)
        assert nb.reg(UC_ARM_REG_PC) == nb.syms["tud_rhport_init"], "the fresh boot did not reach USB start"
        self.b = nb

    def cache(self):
        return bytes(self.b.uc.mem_read(self.b.syms["wl_cache"], 16384))

    def learned(self, k):
        return list(self.b.uc.mem_read(self.b.syms["soul_lp_learned"] + 3 * k, 3))


def reboot():
    return Rebooted()


def keymap(profile, layer):
    out = command(GET_KEYMAP, profile, layer, 0)
    km = list(out[1:64])
    out = command(GET_KEYMAP, profile, layer, 63)
    return km + list(out[1:1 + N_KEYS - 63])


b.restore(snap)
# 1. the default Fn layer
fn = keymap(0, 1)
want = {39: SP_LEARN, 38: SP_LEARN_RESET, 37: SP_NOISE_CHECK, 26: SP_LOOSER, 27: SP_STRICTER,
        13: SP_MISCLICK, 42: SP_MISSED, 20: SP_TOURNAMENT, 28: SP_WASD_SWAP, 51: SP_MAC_MODE,
        50: SP_NKRO_TOGGLE}
assert all(fn[k] == v for k, v in want.items()), {k: hex(fn[k]) for k in want}
assert all(fn[k] == 1 for k in (17, 31, 32, 33)), "W A S D transparent on Fn"
assert keymap(0, 0)[FN] == MO1
assert learn_get() == {"on": 0, "locked": 0, "profile": 0, "frozen": 0, "menu": 1, "profiles": 4,
                       "trim": [0, 0, 0, 0]}, learn_get()
print("1 default Fn layer: Fn+L learn, Fn+K reset, Fn+J noise, Fn+[ / Fn+] looser / stricter, Fn+Bksp "
      "misclick, Fn+Enter missed it, Fn+T Tournament; stock Fn+\\ / Fn+M / Fn+N kept, WASD transparent")

# 2. Learn tap (on a base-layer key) = live learning on; nothing sent
command(SET_KEYMAP, 0, 0, MENU, 1, SP_LEARN)
assert lowest0() == 0
timeline.clear()
menu_press(80)
assert lowest0() == 1, lowest0()
assert all(not r for r in timeline), "the menu key sent something"
assert lit() and paint(MENU) == (1, [140, 140, 140]), paint(MENU)   # "on" shows for 0.7 s
print("2 Learn tap: Lowest point mode on in profile 1, nothing sent to the PC")

# 3. menu and layer keys never fire early (Lowest point mode is on: Y fires
# at 0.10 mm)
def brush(k, depth=None, extra=None):
    """A light brush: 0.5 mm in 2 ms, 60 ms there, back. True if it fired."""
    depth = tr(32) if depth is None else depth
    first = move([k], 0.0, depth, 2, extra)
    first.update(move([k], depth, depth, 60, extra))
    move([k], depth, 0.0, 5, extra)
    scan(extra or {}, 80)
    return k in first


assert brush(Y_KEY), "a normal key fires early in Lowest point mode"
assert not brush(MENU), "the menu key fired on a light brush"
timeline.clear()
assert not brush(FN), "Fn fired on a light brush"
assert all(not r for r in timeline)
move([FN], 0.0, 1.0, 5)
scan({FN: 1.0}, 4)
assert not brush(L_KEY, extra={FN: 1.0}), "Fn+L fired on a light brush"
move([FN], 1.0, 0.0, 5)
scan({}, 20)
assert lowest0() == 1
fn_press(L_KEY)
assert lowest0() == 0, "Fn+L did not turn live learning off"
fn_press(L_KEY)
assert lowest0() == 1
print("3 a light brush (0.5 mm in 2 ms) fires Y (Lowest point) but not the menu key, Fn, nor Fn+L; a real Fn+L "
      "turns live learning off and on")

# 4. Learn held: map, then locked at 1 s
set_learned(T_KEY, [8, 38, 0])
set_learned(Y_KEY, [1, 38, 0])
ramp([MENU], 1.0, 5)
hold([MENU], 1.0, 500)
on, rgb_t = paint(T_KEY)
on_y, rgb_y = paint(Y_KEY)
assert on == 1 and rgb_t[0] > rgb_t[1], ("T strict = red", rgb_t)
assert on_y == 1 and rgb_y[1] > rgb_y[0], ("Y loose = green", rgb_y)
hold([MENU], 1.0, 700)
assert learn_byte() & 1 and lowest0() == 1, (learn_byte(), lowest0())
assert paint(MENU)[1] == [160, 120, 0], paint(MENU)   # yellow: locked
ramp([MENU], 0.0, 5, frm=1.0)
idle(5)
assert command(LP_GET, 0)[1] & 1, "LP_GET shows a locked profile as on"
g = learn_get()
assert g["locked"] == 1 and g["frozen"] == 1 and g["on"] == 1, g
# locked: the misclick mark and brushes change nothing; Lowest point still plays
step_t = learned(T_KEY)
set_learned(T_KEY, [4, 38, 0])
assert tap(T_KEY) and command(MISCLICK_CMD, 255)[1] == 255 and learned(T_KEY) == [4, 38, 0]
set_learned(Y_KEY, [2, 38, 0])
fired = sum(tap(Y_KEY, hold_ms=3, depth=tr(25), down_ms=2.5) for _ in range(8))
assert fired and learned(Y_KEY) == [2, 38, 0], (fired, learned(Y_KEY))
# the lock survives a power cycle
nb = reboot()
assert nb.cache()[LEARN_AT] & 1, "lock lost at power-up"
assert nb.cache()[LOWEST_AT] == 1
del nb
print(f"4 Learn held: map (T strict {rgb_t}, Y loose {rgb_y}); 1 s: locked, Lowest point mode stays "
      "on (LP_GET, 0xB5 frozen); locked: misclick mark and brushes change nothing; lock kept over a "
      "power cycle")

# 5. unlock (hold again): a misclick mark tightens T, T flashes red
menu_press(1200)
assert not learn_byte() & 1
set_learned(T_KEY, [4, 38, 0])
tap(T_KEY)
assert command(MISCLICK_CMD, 255)[1] == T_KEY and learned(T_KEY)[0] == 5
idle(20)
on, flash = paint(T_KEY)
assert on == 1 and flash == [200, 0, 0], flash
step({}, dt_us=200_000)
assert paint(T_KEY)[0] == 0
step({}, dt_us=700_000)                    # the "unlocked" note is over too
idle(5)
assert not lit(), "lights busy with nothing to show"
print(f"5 unlocked: misclick mark T step 4 -> 5, T red {flash} for < 200 ms; idle: nothing painted")

# 6. reset one key; Esc cancels; hold 3 s resets every key, saved at once
command(SET_KEYMAP, 0, 0, MENU, 1, SP_LEARN_RESET)
set_learned(T_KEY, [7, 44, 3])
menu_press(80)
assert paint(T_KEY) == (1, [30, 30, 30])           # waiting for the key
timeline.clear()
tap(T_KEY, depth=0.6)
assert learned(T_KEY) == [4, 38, 0], learned(T_KEY)
assert all(not r for r in timeline), "the picked key was sent"
set_learned(T_KEY, [7, 44, 3])
menu_press(80)
timeline.clear()
tap(ESC_KEY, depth=0.8)
assert all(not r for r in timeline), "Esc was sent while cancelling"
timeline.clear()
tap(T_KEY, depth=0.6)
assert learned(T_KEY) == [7, 44, 3] and presses(KC_T) == 1, (learned(T_KEY), presses(KC_T))
set_learned(5, [8, 38, 0])
before = len(b.flash_writes)
menu_press(3200)
assert learned(5) == [4, 38, 0] and learned(T_KEY) == [4, 38, 0], (learned(5), learned(T_KEY))
assert len(b.flash_writes) > before, "reset all not saved at once"
assert list(b.uc.mem_read(WL + LEARNED_AT + 3 * 5, 3)) == [4, 38, 0]
print("6 reset key: tap + T -> T back to [4, 38, 0], T not sent; tap + Esc -> cancelled, Esc not "
      "sent, T kept; hold 3 s -> every key, saved at once")

# 7. stricter / looser: the profile trim
command(SET_KEYMAP, 0, 0, MENU, 1, SP_STRICTER)
menu_press(60)
menu_press(60)
assert learn_byte() == 0x20, hex(learn_byte())
assert paint(DIGIT[6])[1] == [200, 0, 0] and paint(DIGIT[7])[1] == [200, 0, 0] and \
    paint(DIGIT[5])[1] == [120, 120, 120], (paint(DIGIT[6]), paint(DIGIT[5]))
command(SET_KEYMAP, 0, 0, MENU, 1, SP_LOOSER)
for _ in range(7):
    menu_press(60)
assert learn_byte() == 0xC0 and learn_get()["trim"][0] == -4, hex(learn_byte())
assert paint(DIGIT[1])[1] == [0, 200, 0]
nb = reboot()
assert nb.cache()[LEARN_AT] == 0xC0, "trim lost at power-up"
del nb
# The trim is played: the same fast 0.55 mm stroke does not fire T on step 8,
# and fires it with trim -4 (step 4); trim +4 keeps a firm only key firm only
assert command(LEARN_CMD, 1, 0, 0, 0)[1] & 1
set_learned(T_KEY, [8, 38, 0])
assert not tap(T_KEY, depth=tr(35), down_ms=2.5, hold_ms=20), "step 8 fired a fast 0.55 mm stroke"
assert command(LEARN_CMD, 1, 0, 0, 0xFC)[1] & 1                 # trim -4
set_learned(T_KEY, [8, 38, 0])
assert tap(T_KEY, depth=tr(35), down_ms=2.5, hold_ms=20), "trim -4 not played"
assert command(LEARN_CMD, 1, 0, 0, 4)[1] & 1                    # trim +4
set_learned(T_KEY, [FIRM_ONLY, 38, 0])
first = move([T_KEY], 0.0, tr(35), 2.5)          # 35 units in 2.5 ms: fast, under the firm point
first.update(move([T_KEY], tr(35), tr(35), 20))
assert not first, f"firm only fired before the firm point {first}"
first = move([T_KEY], tr(35), tr(60), 3)
assert 38 <= first.get(T_KEY, 0) <= 46, first
move([T_KEY], tr(60), 0.0, 8)
scan({}, 80)
assert command(LEARN_CMD, 1, 0, 0, 0)[1] & 1
print("7 stricter x2 -> trim +2 (digits 6, 7 red), looser down to -4 and no further (digit 1 green), "
      "kept over a power cycle; played: a fast 0.55 mm stroke fires T on step 8 only with trim -4; "
      "firm only (kept by trim +4) fires only past the firm point")

# 8. missed it
command(SET_KEYMAP, 0, 0, MENU, 1, SP_MISSED)
set_learned(T_KEY, [8, 38, 0])
assert not tap(T_KEY, hold_ms=40, depth=tr(32), down_ms=60)   # 0.5 mm, slow: did not fire
menu_press(60)
assert learned(T_KEY)[0] == 7, learned(T_KEY)
on, green = paint(T_KEY)
assert on == 1 and green == [0, 200, 0], green
menu_press(60)
assert learned(T_KEY)[0] == 7, "marked twice"
assert not tap(T_KEY, hold_ms=40, depth=tr(32), down_ms=60)
out = command(LEARN_CMD, 2)
assert out[1] == T_KEY and out[2] == 6 and learned(T_KEY)[0] == 6, list(out[:3])
print("8 missed it: a slow 0.5 mm press that did not fire, then the key: T step 8 -> 7, T green; "
      "once only; 0xB5 op 2: 7 -> 6")

# 9. noise check held: a fresh measurement on every key
command(SET_KEYMAP, 0, 0, MENU, 1, SP_NOISE_CHECK)
ramp([MENU], 1.0, 5)
hold([MENU], 1.0, 200)
painted = sum(paint(k)[0] for k in range(N_KEYS))
assert painted == N_KEYS, painted
ramp([MENU], 0.0, 5, frm=1.0)
idle(5)
print(f"9 noise check held: {painted} keys painted")

# 10. Tournament mode: frozen and the menu does nothing
command(SET_KEYMAP, 0, 0, MENU, 1, SP_LEARN)
command(TOURNAMENT_CMD, 1, 1)
assert learn_get()["frozen"] == 1
menu_press(80)
assert lowest0() == 1
assert paint(MENU)[1] == [200, 0, 0], paint(MENU)
menu_press(1200)
assert not learn_byte() & 1
set_learned(Y_KEY, [2, 38, 0])
fired = sum(tap(Y_KEY, hold_ms=3, depth=tr(25), down_ms=2.5) for _ in range(8))
assert tap(T_KEY)
# a mark teaches nothing: no key, or (2.11, kind 4) a note in the event log only
mark = command(MISCLICK_CMD, 255)
assert fired and learned(Y_KEY) == [2, 38, 0] and (mark[1] == 255 or mark[2] == 4), \
    (fired, learned(Y_KEY), list(mark[:4]))
command(SET_KEYMAP, 0, 0, MENU, 1, SP_TOURNAMENT)
menu_press(60)
assert command(TOURNAMENT_CMD, 0)[1] == 0, "the Tournament key no longer works"
print("10 Tournament mode: learning frozen (brushes, misclick mark), Learn tap / hold do nothing "
      "(key red); the Tournament key still turns it off")

# 11. profile switch: the profile's digit for 1 s
idle(1100)
command(SET_PROFILE_CMD, 1)
idle(5)
on2, c2 = paint(DIGIT[2])
assert on2 == 1 and paint(DIGIT[1])[0] == 0, (on2, c2)
step({}, dt_us=1_100_000)
idle(5)
assert paint(DIGIT[2])[0] == 0 and not lit()
command(SET_PROFILE_CMD, 0)
print(f"11 profile switch: digit 2 lit {c2} for 1 s, then nothing")

# 12. 0xB5 set: per profile, refusals
out = command(LEARN_CMD, 1, 2, 1, 0xFD)            # profile 3: locked, trim -3
assert out[2] == 0b100 and struct.unpack("<b", bytes([out[10]]))[0] == -3, list(out[:12])
command(LEARN_CMD, 1, 4, 0, 0, expect=False)       # no profile 4
command(LEARN_CMD, 1, 0, 0, 5, expect=False)       # trim past 4
command(LEARN_CMD, 1, 0, 2, 0, expect=False)       # unknown flag
command(LEARN_CMD, 3, expect=False)                # unknown operation
print("12 0xB5: lock / trim per profile; profile 4, trim 5, unknown flags / operation refused")
print("LIVE ok: keyboard-only live learning (learn, lock, reset, trim, missed it, noise check, "
      "Tournament freeze, plain menu / Fn keys, lights)")
