"""Soul 68 HE 2.09 hold guard in Unicorn, on the real build: holding W.

usage: python check_209_hold_emu.py firmware.elf   (raw.bin next to it)

Runs check_soul_emu.py's harness (its code up to test 3) and then:

1 plain Rapid Trigger 0.06 mm (the least Auto optimise writes) on W: W held
  for 0.3 s stays held while the finger floats up slowly and wobbles; a real
  let-go still lets go within about 1 ms
2 the same at the bottom: easing off the pressure of a bottomed-out W is no
  lift
3 Intent Trigger + Rapid Trigger 0.06 mm: the same two cases
4 Lowest point mode with the default Rapid Trigger (not Continuous): a slow,
  gentle press fires at the learned firm point; held gently a little above
  that point it stays held (2.08 let it go there); a real let-go lets go
5 a quick tap (not a hold) still lets go after rt_up, as before
"""
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger on A")], str(_here / "check_soul_emu.py"), "exec"))

snap_plain = b.snapshot()


def fresh(rt, intent=False, lowest=False):
    """Profile 0 from plain keys: W with Rapid Trigger rt/rt (not Continuous)
    and a 1.0 mm-ish actuation point, Intent Trigger as asked."""
    b.restore(snap_plain)
    T_US[0] = 10_000_000
    command(SET_ACT, 0, W, 1, 64, rt, rt, 0)
    set_keys(0, W, [[(F_INTENT if intent else 0) | F_PRINT, 0, 0, 6, 8, 8]])
    if lowest:
        assert command(LP_SET, 0, 1)[1] == 1
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    for _ in range(20):
        step({})


def hold(t, ms):
    for _ in range(int(ms * 4)):
        step({W: t})


def move(frm, to, ms):
    """Move W linearly; returns (distance, us after the start) of the first
    let-go, or None."""
    t0 = T_US[0]
    steps = max(1, int(ms * 4))
    for i in range(1, steps + 1):
        step({W: frm + (to - frm) * i / steps})
        if not pressed(W):
            return distance(W), T_US[0] - t0
    return None


def wobble(lo, hi, ms_each, n):
    for _ in range(n):
        if move(hi, lo, ms_each) or move(lo, hi, ms_each):
            return False
    return True


results = {}
for name, intent in (("plain Rapid Trigger", False), ("Intent + Rapid Trigger", True)):
    # 1. held mid-travel, slow float and wobble
    fresh(4, intent)
    ramp([W], 0.8, 10)
    hold(0.8, 300)
    assert pressed(W), name
    deep = distance(W)
    assert move(0.8, 0.75, 250) is None, f"{name}: slow float let go"
    floated = distance(W)
    assert deep - floated > 4, (deep, floated)        # 2.08 let go after 5 units
    assert wobble(0.74, 0.76, 20, 10), f"{name}: wobble let go"
    assert pressed(W)
    out = move(0.75, 0.0, 12)
    assert out is not None and out[1] <= 1250, (name, out)
    results[name] = (deep, floated, out[1])
    # 2. bottomed out and held: easing off the pressure
    fresh(4, intent)
    ramp([W], 1.0, 10)
    hold(1.0, 300)
    bottom = distance(W)
    assert wobble(0.95, 1.0, 1, 20), f"{name}: easing off at the bottom let go"
    hold(0.95, 1)
    assert pressed(W)
    eased = bottom - distance(W)
    assert eased > 4, eased                           # 2.08 let go after 5 units
    out2 = move(0.95, 0.0, 12)
    assert out2 is not None and out2[1] <= 1500, (name, out2)
    results[name + " bottom"] = (bottom, eased, out2[1])
    print(f"{'1' if not intent else '3'} {name} 0.06 mm on W, held 0.3 s: a slow float from {deep} to "
          f"{floated} and a wobble kept it held; a real let-go went in {out[1] / 1000:.2f} ms. "
          f"Bottomed out ({bottom}): easing off by {eased} kept it held, let-go in {out2[1] / 1000:.2f} ms")

# 4. Lowest point mode, default Rapid Trigger 11/11 not Continuous
fresh(11, False, lowest=True)
firm = None
for i in range(1, 1601):                              # a slow, gentle press (400 ms)
    step({W: 0.2 * i / 1600})
    if pressed(W):
        firm = distance(W)
        t_firm = 0.2 * i / 1600
        break
assert firm is not None, "slow press never fired"
hold(t_firm + 0.003, 200)
assert pressed(W)
# Ease off a count at a time until W reads just above the firm point
t = t_firm + 0.003
while distance(W) >= firm:
    t -= 1 / 800
    hold(t, 5)
    assert pressed(W), ("gentle hold let go at", distance(W), "firm", firm)
above = distance(W)
hold(t, 300)
assert pressed(W) and above < firm, (above, firm)
out = move(t, 0.0, 6)
assert out is not None, "real let-go missed"
print(f"4 Lowest point mode, Rapid Trigger 11 (not Continuous): a slow press fired at the firm point "
      f"{firm}; held gently at {above}, above it, for 0.45 s it stayed held; let-go at {out[0]}")

# 5. a quick tap: unchanged
fresh(4, False)
ramp([W], 0.8, 10)
hold(0.8, 40)
deep = distance(W)
out = move(0.8, 0.7, 40)
assert out is not None and deep - 6 <= out[0] <= deep - 4, (deep, out)
print(f"5 a quick tap (down 0.05 s) still lets go after rt_up: from {deep} at {out[0]}")
print("all ok")
