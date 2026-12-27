"""Round 9 in Unicorn, on the real build: "Check my keys" leaves nothing
behind unless the program has read its result (the outside audit's C1).

usage: python check_r9_capture_emu.py firmware.elf   (raw.bin next to it)

Sensor levels go through the firmware's own filter as in check_207_matrix_emu.py
(its code up to test 1 is run first); commands are the program's (0xD6). A
partial press is 500 counts deep on a key with 740: before the round the check
took it for the whole travel after Cancel, and saved it.

1 Cancel (0xD6 2): the travel is 740 at once, a partial press reads what it
  read before, nothing is saved, also after a power cycle
2 no word from the program: nothing saved while the check runs, and after its
  3 minutes the travel is 740 again
3 USB gone or asleep, a new start, the program's save command, a calibration:
  the same
4 a check read to its end (idle numbers, presses, result) stays and is saved;
  Cancel after that changes nothing; asking for the idle numbers twice neither
5 a key that had learned its travel goes back to that, and may be saved
"""
from pathlib import Path

_here = Path(__file__).resolve().parent
SETTINGS, SETTINGS_SIZE = 0x080E0000, 0x20000              # sector 11
# (snapshots are RAM only: the settings' flash is kept here, before the values
# check_207 makes up to find the thresholds)
_src = (_here / "check_207_matrix_emu.py").read_text().replace(
    "probe = b.snapshot()", "flash0 = bytes(b.uc.mem_read(SETTINGS, SETTINGS_SIZE)); probe = b.snapshot()")
exec(compile(_src[: _src.index("# 1. filter")], str(_here / "check_207_matrix_emu.py"), "exec"))

KEY_STATS = 0xD6
START, STOP = 1, 2
C = 20                                    # the key
OTHER = 21


def span(k=C):
    return ks(k)[2] - ks(k)[1]


def press(k, to, hold_ms=40):
    """Down to `to` counts, held, up again: how deep it read"""
    move(k, LEVEL[k] + to, 30)
    frames(int(hold_ms * 1000 / FRAME_US))
    d = ks(k)[3]
    move(k, LEVEL[k], 20)
    frames(30)
    return d


def read_all():
    """The program's keyStats(): every key's numbers, 7 at a time"""
    bottoms = []
    for off in range(0, N_KEYS, 7):
        out = command(KEY_STATS, 0, off)
        for i in range(out[1]):
            rest, bottom = struct.unpack("<HH", out[2 + 8 * i: 6 + 8 * i])
            bottoms.append(bottom - rest)
    return bottoms


def learned_bit(k=C):
    return b.r32(S["bottom_learned"] + 4 * (k // 32)) >> (k % 32) & 1


ready = []


def begin():
    """Calibrated, the key at 1.8 mm without Rapid Trigger"""
    b.uc.mem_write(SETTINGS, flash0)
    level[:] = LEVEL
    if not ready:
        b.restore(fresh)
        set_time(20_000_000)
        recalibrate()
        ready.extend((b.snapshot(), T_US[0]))
    b.restore(ready[0])
    set_time(ready[1])
    command(SET_ACT, 0, C, 1, 116, 0, 0, 0)
    set_keys(0, C, [[F_PRINT, 0, 0, 6, 8, 8]])
    frames(20)
    b.flash_writes.clear()


def idle(seconds):
    t = T_US[0]
    while T_US[0] - t < seconds * 1_000_000:
        frame(500_000)


def power_cycle():
    """The settings as the flash has them, and a new calibration"""
    b.run(S["wear_leveling_init"], count=60_000_000, reset_sp=False)
    recalibrate()
    frames(20)


def usb(mounted, suspended):
    """The main loop's settings task with USB so"""
    ret = {S["tud_mounted"]: mounted, S["tud_suspended"]: suspended}
    for at, v in ret.items():
        b.calls[at] = lambda bd, v=v: bd.uc.reg_write(UC_ARM_REG_R0, v)
        b.skip.add(at)
    set_time(T_US[0] + 1000)
    b.run(S["main_settings_task"], count=2_000_000, reset_sp=False)
    for at in ret:
        del b.calls[at]
        b.skip.discard(at)


def untouched(what, before, saved=0, power=False):
    assert span() == INIT, f"{what}: the travel is {span()}"
    got = press(C, 500)
    assert got == before and span() == INIT, f"{what}: a partial press reads {got}, before {before} ({span()})"
    idle(33)
    assert saved_thresholds()[C] == saved, f"{what}: {saved_thresholds()[C]} saved"
    assert saved or not b.flash_writes, f"{what}: the flash was written"
    if not power:
        return
    power_cycle()
    assert span() == INIT, f"{what}: {span()} after a power cycle"
    got = press(C, 500)
    assert got == before, f"{what}: {got} after a power cycle, before {before}"


begin()
before = press(C, 500)
assert span() == INIT and before < 255
command(KEY_STATS, STOP)                   # nothing runs: OK, nothing changes
command(KEY_STATS, 3, expect=False)
assert press(C, 500) == before and span() == INIT

# 1. Cancel, in the hands-off step and in the press step
command(KEY_STATS, START)
frames(10, 500_000)
command(KEY_STATS, STOP)
untouched("cancelled at once", before)
begin()
command(KEY_STATS, START)
frames(10, 500_000)
read_all()
assert press(C, 500) == 255 and span() == 500, "the check itself takes the deepest press"
command(KEY_STATS, STOP)
assert not learned_bit()
untouched("cancelled", before, power=True)
print(f"1 Cancel: a 500-count press reads {before}/255 before and after it, the travel stays {INIT}, "
      "nothing saved, also after a power cycle")

# 2. the program is gone (or an older one was cancelled: it says nothing)
begin()
command(KEY_STATS, START)
frames(10, 500_000)
read_all()
press(C, 500)
idle(60)
assert saved_thresholds()[C] == 0, "saved while the check runs"
idle(120)
untouched("nothing more heard", before)
print("2 no word from the program: nothing saved meanwhile, 740 again after 3 minutes")

# 3. everything else that ends it
for what, end in (("USB unplugged", lambda: usb(0, 0)), ("asleep", lambda: usb(1, 1)),
                  ("a new start", lambda: (command(KEY_STATS, START), command(KEY_STATS, STOP))),
                  ("a calibration", recalibrate)):
    begin()
    command(KEY_STATS, START)
    read_all()
    press(C, 500)
    assert span() == 500
    usb(1, 0)
    assert span() == 500, "USB up: the check goes on"
    end()
    frames(10)
    untouched(what, before)
begin()
command(KEY_STATS, START)
read_all()
press(C, 500)
command(SAVE_THRESHOLD)                    # stores every key's travel: not the one on trial
assert saved_thresholds()[C] == INIT, saved_thresholds()[C]
untouched("the save command", before, INIT)
print("3 USB unplugged or asleep, a new start, a calibration, the save command: 740 as well")

# 4. a check to its end
begin()
command(KEY_STATS, START)
frames(10, 500_000)
read_all()
read_all()                                 # (asked again: still the idle numbers)
press(OTHER, 300)                          # under 60 %: nothing
d = press(C, 600)
press(C, 520)                              # shorter after a full one: nothing
after = read_all()
assert d == 255 and after[C] == span() and abs(after[C] - 600) <= 3, (d, after[C], span())
assert all(v == INIT for k, v in enumerate(after) if k != C), after
kept = span()
command(KEY_STATS, STOP)
press(C, 500)
assert span() == kept and learned_bit(), span()
idle(33)
assert saved_thresholds()[C] == kept and saved_thresholds()[OTHER] == 0, saved_thresholds()[C]
power_cycle()
assert span() == kept and span(OTHER) == INIT
print(f"4 read to its end: {kept} kept, saved after 30 s idle and there after a power cycle; "
      "Cancel or a shorter press later changes nothing")

# 5. the same key, its travel learned and saved: a cancelled check gives that back
command(KEY_STATS, START)
read_all()
press(C, 450)
assert abs(span() - 450) <= 3
command(KEY_STATS, STOP)
assert span() == kept, span()
idle(400)
assert saved_thresholds()[C] == kept
for _ in range(6):                         # and the learner goes on as ever
    press(C, 700)
assert kept < span() <= 700 and learned_bit(), span()
print(f"5 a learned travel ({kept}) comes back after Cancel; deeper presses later teach it {span()}")
print("all ok")
