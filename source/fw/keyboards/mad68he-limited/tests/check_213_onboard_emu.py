"""Soul 68 HE in Unicorn, on the real build: actuation and Rapid Trigger from
the keyboard alone (2.23, src/soul_live.c, keys 0xE2-0xE5).

usage: python check_213_onboard_emu.py firmware.elf   (raw.bin next to it)

Uses the helpers of check_210_live_emu.py (check_207_keys_emu.py's harness:
plain keys in profile 0, Rapid Trigger off, the keyboard report after every
scan) and checks:
50 0xB5 byte 7 = 1 (this build has the keys); the default Fn layer has Fn+,
   higher, Fn+. deeper, Fn+; Rapid Trigger more, Fn+' less
51 Fn+. three times: nothing sent to the PC, nothing written yet, the number
   row shows W's point with the steps waiting (2.1 mm: 2 white, 1 blue);
   2 s later with no key down, one write: every key 3 steps (18 units)
   deeper, each keeping its difference, the one near the end stopped at 250,
   Rapid Trigger untouched; no second write after
52 the save waits while a key is held, and goes once it is let go
53 Fn+; twice: only keys with Rapid Trigger on, both distances 2 steps finer
   (rt_up 0 stays 0), the number row shows W's distance in hundredths
54 Fn+. held: a step every 0.1 s after 0.4 s, up to 250 and no further; Fn+'
   held: Rapid Trigger up to 60; the values survive a power cycle
55 refused while learning is locked and in Tournament mode (the key red,
   nothing changes); steps waiting for profile 1 are saved at once when a
   press comes in profile 2
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_210_live_emu.py").read_text()
exec(compile(_src[: _src.index("\nb.restore(snap)\n# 1. the default Fn layer")],
             str(_here / "check_210_live_emu.py"), "exec"))

DEEPER, HIGHER, RT_LESS, RT_MORE = 0xE2, 0xE3, 0xE4, 0xE5
COMMA, DOT, SEMI, QUOTE = 52, 53, 40, 41
NEAR_END, NEAR_TOP, ZERO_KEY = 5, 6, 10
WHITE, BLUE, DARK, RED = [140, 140, 140], [0, 60, 220], [0, 0, 0], [200, 0, 0]


def acts(profile=0):
    return actuations(profile)


def set_act(profile, key, a):
    command(SET_ACT, profile, key, 1, *a)


def writes():
    return len(b.flash_writes)


def coarse_idle(ms, dt_ms=100):
    """No key down for ms, in coarse scans; returns the flash write count
    after each one."""
    counts = []
    for _ in range(int(ms // dt_ms)):
        step({}, dt_us=dt_ms * 1000)
        counts.append(writes())
    return counts


def fn_hold(key, ms):
    """Fn held, `key` held all the way down for ms (coarse 20 ms scans), let go."""
    move([FN], 0.0, 1.0, 5)
    move([key], 0.0, 1.0, 5, extra={FN: 1.0})
    for _ in range(int(ms // 20)):
        step({FN: 1.0, key: 1.0}, dt_us=20_000)
        timeline.append(report())
    move([key], 1.0, 0.0, 5, extra={FN: 1.0})
    move([FN], 1.0, 0.0, 5)
    scan({}, 20)


b.restore(snap)
# 50. capability and the default Fn layer
assert command(LEARN_CMD, 0)[7] == 1
fn = keymap(0, 1)
assert (fn[COMMA], fn[DOT], fn[SEMI], fn[QUOTE]) == (HIGHER, DEEPER, RT_MORE, RT_LESS), \
    [hex(fn[k]) for k in (COMMA, DOT, SEMI, QUOTE)]
print("50 0xB5 byte 7 = 1; default Fn layer: Fn+, higher, Fn+. deeper, Fn+; RT more, Fn+' RT less")

# 51. three steps deeper, one write after 2 s
set_act(0, W, [116, 11, 20, 0])       # Rapid Trigger on, its own let-go
set_act(0, A, [100, 8, 0, 0])         # Rapid Trigger on, let-go = press
set_act(0, NEAR_END, [247, 0, 0, 0])
set_act(0, NEAR_TOP, [6, 0, 0, 0])
idle(5)
before = acts()
w0 = writes()
timeline.clear()
for _ in range(3):
    fn_press(DOT)
assert all(not r for r in timeline), "an actuation key sent something"
assert acts() == before and writes() == w0, "written before the pause"
assert lit(), "nothing on the lights"
on2, c2 = paint(DIGIT[2])
on1, c1 = paint(DIGIT[1])
assert (on2, c2, on1, c1) == (1, WHITE, 1, BLUE), (on2, c2, on1, c1)
assert paint(ZERO_KEY) == (1, DARK) and paint(DIGIT[5]) == (1, DARK), (paint(ZERO_KEY), paint(DIGIT[5]))
assert paint(DOT)[0] == 0 and paint(T_KEY)[0] == 0, "the readout paints more than the number row"
counts = coarse_idle(1500)
assert counts[-1] == w0 and acts() == before, "saved before 2 s"
counts += coarse_idle(1500)
after = acts()
seq = [w0] + counts
grew = [i for i in range(1, len(seq)) if seq[i] != seq[i - 1]]
assert len(grew) == 1 and 18 <= grew[0] <= 22, ("not one write about 2 s after the last press", w0, counts)
want = [[min(250, a[0] + 18) if a[0] <= 250 else a[0]] + a[1:] for a in before]
assert after == want, [(k, before[k], after[k]) for k in range(N_KEYS) if after[k] != want[k]][:5]
assert after[W] == [134, 11, 20, 0] and after[A] == [118, 8, 0, 0] and after[NEAR_END] == [250, 0, 0, 0] \
    and after[NEAR_TOP] == [24, 0, 0, 0], (after[W], after[A], after[NEAR_END], after[NEAR_TOP])
assert coarse_idle(3000)[-1] == counts[-1], "written again"
assert all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
print(f"51 Fn+. x3: nothing sent, nothing written for 2 s, number row 2 white 1 blue (2.1 mm); then one "
      f"write ({counts[-1] - w0} flash words, {grew[0] / 10:.1f} s after): every key +18 (W 116 -> 134, A 100 -> 118, 247 -> 250, "
      f"6 -> 24), Rapid Trigger untouched; nothing written after")

# 52. the save waits for no key down
w0 = writes()
fn_press(COMMA)
hold([Y_KEY], 1.0, 3000)
assert writes() == w0 and acts()[W][0] == 134, "saved with a key down"
move([Y_KEY], 1.0, 0.0, 5)
coarse_idle(200)
assert writes() > w0 and acts()[W][0] == 128, acts()[W]
print("52 Fn+, then Y held 3 s: not saved while it is down, saved once it is let go (W 134 -> 128)")

# 53. Rapid Trigger: only keys that have it, both distances
before = acts()
fn_press(SEMI)
fn_press(SEMI)
on0, c0 = paint(ZERO_KEY)
on8, c8 = paint(8)                                  # the 8 key
assert (on0, c0, on8, c8) == (1, WHITE, 1, BLUE), (on0, c0, on8, c8)   # W 11 - 6 = 5 units = 0.08 mm
coarse_idle(2200)
after = acts()
assert after[W] == [128, 5, 14, 0] and after[A] == [112, 2, 0, 0], (after[W], after[A])
assert all(after[k] == before[k] for k in range(N_KEYS) if k not in (W, A)), "a key without Rapid Trigger moved"
print("53 Fn+; x2: number row 0 white 8 blue (W 0.08 mm); W RT 11/20 -> 5/14, A 8/0 -> 2/0, "
      "keys without Rapid Trigger untouched")

# 54. held: repeats, stops at the ends, kept over a power cycle
fn_hold(DOT, 5500)
coarse_idle(2200)
after = acts()
assert all(a[0] == 250 for a in after), sorted({a[0] for a in after})
fn_hold(QUOTE, 3000)
coarse_idle(2200)
after = acts()
assert after[W][1:3] == [60, 60] and after[A][1:3] == [60, 0], (after[W], after[A])
nb = reboot()
_b = b
b = nb.b
try:
    again = acts()
finally:
    b = _b
assert again == after, [(k, after[k], again[k]) for k in range(N_KEYS) if again[k] != after[k]][:4]
print("54 Fn+. held 5.5 s: every key to 250 and no further; Fn+' held: RT to 60 (rt_up 0 stays 0); "
      "the same after a power cycle")

# 55. refusals; a profile change saves at once
set_act(0, W, [116, 11, 20, 0])
idle(5)
before = acts()
command(LEARN_CMD, 1, 0, 1, 0)                      # profile 1 locked
fn_press(COMMA)
assert paint(COMMA) == (1, RED), paint(COMMA)
coarse_idle(2200)
assert acts() == before, "changed while learning is locked"
command(LEARN_CMD, 1, 0, 0, 0)
command(TOURNAMENT_CMD, 1, 1)
fn_press(COMMA)
assert paint(COMMA) == (1, RED), paint(COMMA)
coarse_idle(2200)
assert acts() == before, "changed in Tournament mode"
command(TOURNAMENT_CMD, 1, 0)
assert not command(TOURNAMENT_CMD, 0)[2]
p1 = acts(1)
fn_press(COMMA)                                     # profile 1, waiting
command(SET_PROFILE_CMD, 1)
idle(5)
fn_press(DOT)                                       # profile 2: profile 1 saved now
assert acts(0)[W][0] == 110 and acts(1) == p1, (acts(0)[W], acts(1)[0])
coarse_idle(2200)
assert acts(1)[0][0] == p1[0][0] + 6 and acts(0)[W][0] == 110, (acts(1)[0], acts(0)[W])
command(SET_PROFILE_CMD, 0)
print("55 refused (key red, nothing changes) while learning is locked and in Tournament mode; a press "
      "in profile 2 saves the steps waiting for profile 1 at once")
print("ONBOARD ok: actuation and Rapid Trigger from the keyboard (steps, limits, one write after "
      "2 s idle, refusals, lights, power cycle)")
