"""On-keyboard rest-trust on the MAD68 HE Limited build, in Unicorn.

usage: python check_rest_emu.py firmware.elf   (raw.bin next to it)

Host and emulator only. The rest readings here are the emulator's ADC,
a simulation, not a real-keyboard result.

1  after plug-in, a key held off rest is shown red and Lowest point stays off
2  every key back at rest: after the settle, rest is trusted and the lights stop
3  Lowest point can turn on only after rest is trusted
"""
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_210_live_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. the default Fn layer")], str(_here / "check_210_live_emu.py"), "exec"))


def rest_trusted():
    b.run(S["soul_rest_trusted"], count=20_000)
    return b.reg(UC_ARM_REG_R0) & 0xFF


def lowest_on():
    b.run(S["soul_lowest_on"], count=20_000)
    return b.reg(UC_ARM_REG_R0) & 0xFF


def rest_task(ms):
    for _ in range(int(ms * 4)):
        step({})
        b.run(S["soul_rest_task"], count=40_000)


b.restore(snap)
b.run(S["soul_rest_restart"], count=20_000)
assert not rest_trusted(), "rest started trusted"
print("1 plug-in starts with rest untrusted (simulation)")

# One key held off rest: that key does not rest at 0
move([T_KEY], 0.0, 0.5, 8)
hold([T_KEY], 0.5, 40)
shown, colour = paint(T_KEY)
assert shown and colour == [180, 0, 0], ("held key was not shown", shown, colour)
shown_a, colour_a = paint(Y_KEY)
assert shown_a and colour_a == [8, 8, 8], ("key at rest was not dim", shown_a, colour_a)
assert not rest_trusted()
assert not lowest_on(), "Lowest point played before rest was trusted"
print("2 held key shown red, Lowest point off (simulation)")

move([T_KEY], 0.5, 0.0, 8)
idle(80)
rest_task(500)
assert rest_trusted(), "rest stayed untrusted after every key was at rest"
shown, colour = paint(T_KEY)
assert not shown, ("rest lights stayed on after trust", shown, colour)
print("3 keys at rest: trusted, lights stopped (simulation)")

# The saved switch can turn on; play follows soul_lowest_on only after trust
fn_press(L_KEY, 40)
assert lowest0() == 1, lowest0()
assert lowest_on(), "Lowest point stayed off after rest was trusted"
print("4 Lowest point on after trusted rest (simulation)")

print("check_rest_emu: all ok")
