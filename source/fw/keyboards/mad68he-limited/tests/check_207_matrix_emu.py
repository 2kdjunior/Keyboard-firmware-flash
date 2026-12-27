"""Soul 68 HE 2.07 key matrix in Unicorn, on the real build: the filter, the
rest calibration and tracking, and the bottom-out calibration and its save.

usage: python check_207_matrix_emu.py firmware.elf   (raw.bin next to it)

Boots the firmware like check_soul_emu.py (its code up to test 3 is run
first, for the boot and the command helpers), then drives the real
matrix_recalibrate() and matrix_scan() with sensor levels written into the
ADC values, one ADC frame per scan. Unlike the other checks it never touches
the filtered values: everything goes through the firmware's own filter.
In matrix_recalibrate() every call of analog_task() is one ADC frame of
650 us (about the MAD68's frame time).

1 the filter settles exactly on a slowly reached level, from below and from
  above (the old integer filter stopped up to 15 counts short from below);
  noise at rest; a fast step is past half way after one frame; no new frame,
  no work
2 a rest drift of +6 counts over two minutes is followed, no key fires
3 a key held at plug-in starts from the median rest of the keys (pressed
  while held, full travel once let go); a key that really rests high takes
  its own level after 3 s; with many high keys nothing changes
4 bottom-out learned from a held full press; one slam with an overshoot
  does not compress the travel
5 the learned threshold is saved once no key has been pressed for 30 s,
  not before; the next save waits 5 minutes
6 recalibrate (the 500 ms command and a plain reboot calibration) leaves a
  consistent matrix: saved thresholds used, the command resets them
"""
import random
import statistics
from pathlib import Path

from unicorn.arm_const import UC_ARM_REG_R0  # noqa: E402

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger")], str(_here / "check_soul_emu.py"), "exec"))

FRAME_US = 650
INIT = 740                  # keyboard.json initial_bottom_out_threshold (650 before 2.08)
RECALIBRATE, SAVE_THRESHOLD = 4, 15
LEVEL = [2000 + (k * 7) % 21 - 10 for k in range(N_KEYS)]     # rest levels, 1990..2010
level = list(LEVEL)
rng = random.Random(207)
noise = [0.0]


def write_adc():
    vals = []
    for k in range(N_KEYS):
        v = level[k] + (round(rng.gauss(0, noise[0])) if noise[0] else 0)
        vals.append(4095 - max(0, min(4095, v)))               # MATRIX_INVERT_ADC_VALUES
    b.uc.mem_write(S["adc_values"], struct.pack(f"<{N_KEYS}H", *vals))


def set_time(us):
    T_US[0] = us
    now[0] = us
    b.shadow[0xE0001004] = (us * (F_CPU // 1_000_000)) & 0xFFFFFFFF
    b.w32(S["uwTick"], us // 1000)


def cal_tick(bd):
    """analog_task() inside matrix_recalibrate: 650 us pass, one new frame."""
    set_time(T_US[0] + FRAME_US)
    write_adc()
    bd.next_frame()


def recalibrate(reset=False):
    b.calls[S["analog_task"]] = cal_tick
    b.run(S["matrix_recalibrate"], count=100_000_000, args=(int(reset),), reset_sp=False)
    del b.calls[S["analog_task"]]


def frame(dt_us=FRAME_US):
    """One new ADC frame dt_us after the last; returns matrix_scan's answer."""
    set_time(T_US[0] + dt_us)
    write_adc()
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    return b.reg(UC_ARM_REG_R0) & 0xFF


def ks(k):
    """filtered, rest, bottom, distance, pressed"""
    f, r, bo, d, _e, _dir, p = struct.unpack("<HHHBBBB", bytes(b.uc.mem_read(S["key_matrix"] + k * KS, 10)))
    return f, r, bo, d, p


def frames(n, dt_us=FRAME_US, watch=()):
    """n frames; returns the keys of `watch` that were pressed at any point."""
    fired = set()
    for _ in range(n):
        frame(dt_us)
        for k in watch:
            if ks(k)[4]:
                fired.add(k)
    return fired


def move(k, to, ms, dt_us=FRAME_US, watch=()):
    """Move key k's sensor level linearly to `to` over ms."""
    frm = level[k]
    n = max(1, int(ms * 1000 / dt_us))
    fired = set()
    for i in range(1, n + 1):
        level[k] = round(frm + (to - frm) * i / n)
        fired |= frames(1, dt_us, watch)
    return fired


# Where the bottom-out thresholds are in the settings: the firmware's own save
# command (0x0F) with made-up values, found in the settings cache
EE = b.r32(S["eeconfig"])
probe = b.snapshot()
for k in range(N_KEYS):
    b.uc.mem_write(S["key_matrix"] + k * KS + 2, struct.pack("<HH", 1000, 1300 + k))
command(SAVE_THRESHOLD)
pattern = struct.pack(f"<{N_KEYS}H", *range(300, 300 + N_KEYS))
THR = bytes(b.uc.mem_read(EE, 0x4000)).index(pattern)
b.restore(probe)


def saved_thresholds():
    return list(struct.unpack(f"<{N_KEYS}H", bytes(b.uc.mem_read(EE + THR, 2 * N_KEYS))))


assert saved_thresholds() == [0] * N_KEYS
fresh = b.snapshot()                               # default Soul settings (Intent Trigger + RT on)
K = 20

# 1. filter
b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
recalibrate()
assert [ks(k)[1] for k in range(N_KEYS)] == LEVEL, [ks(k)[1] for k in range(N_KEYS)]
assert [ks(k)[2] - ks(k)[1] for k in range(N_KEYS)] == [INIT] * N_KEYS
frames(20)
L = LEVEL[K]
move(K, L + 40, 2000)                              # slow approach from below
frames(30)
up = ks(K)[0]
move(K, L + 20, 2000)                              # and from above
frames(30)
down = ks(K)[0]
assert up == L + 40 and down == L + 20, (up - L, down - L)
move(K, L, 500)
frames(30)
assert ks(K)[0] == L
noise[0] = 2.0
fs = []
for _ in range(400):
    frame()
    fs.append(ks(K)[0])
noise[0] = 0.0
mean_err, sd = statistics.mean(fs) - L, statistics.pstdev(fs)
assert abs(mean_err) <= 1 and sd < 2.0, (mean_err, sd)
frames(30)
level[K] = L + 400                                 # a fast press: a step of 400 counts
frame()
one = ks(K)[0] - L
frame()
two = ks(K)[0] - L
level[K] = L
frames(40)
# 2.08: the spike gate holds a jump from still back for one frame (it could
# be a single wild reading), then lets it through
assert one == 0 and two >= 200, (one, two)
del b.calls[S["matrix_scan"]]                      # no new frame: no work
before = bytes(b.uc.mem_read(S["key_matrix"], KS * N_KEYS))
level[K] = L + 300
write_adc()
b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
idle_ret = b.reg(UC_ARM_REG_R0) & 0xFF
assert idle_ret == 0 and bytes(b.uc.mem_read(S["key_matrix"], KS * N_KEYS)) == before
b.calls[S["matrix_scan"]] = b.next_frame
assert frame() == 1 and frame() == 1 and ks(K)[0] > L
level[K] = L
frames(40)
print(f"1 filter: a slow approach settles at +{up - L} (target +40) from below and +{down - L} (target +20) "
      f"from above (the old filter stopped up to 15 short from below); noise sd 2.0 raw -> "
      f"{sd:.2f} filtered, mean off by {mean_err:+.2f}; a 400-count step is at {one} after one frame "
      f"(spike gate) and {two} after two; "
      "no new frame -> matrix_scan returns false and changes nothing")

# 2. rest drift: +6 counts over 2 minutes on 8 keys, noise 1 count, every key
# on the default Intent Trigger + Rapid Trigger settings; one frame per 50 ms
b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
noise[0] = 1.0
recalibrate()
boot = [ks(k)[1] for k in range(N_KEYS)]
DRIFT = list(range(16, 24))
fired = set()
worst = 0
STEPS = 2400
for i in range(1, STEPS + 1):
    for k in DRIFT:
        level[k] = LEVEL[k] + round(6 * i / STEPS)
    frame(50_000)
    for k in DRIFT:
        f, r, bo, d, p = ks(k)
        worst = max(worst, d)
        if p:
            fired.add(k)
frames(100, 50_000)
noise[0] = 0.0
rests = [ks(k)[1] - boot[k] for k in DRIFT]
others = [ks(k)[1] - boot[k] for k in range(N_KEYS) if k not in DRIFT]
assert not fired, f"drift fired {fired}"
assert all(3 <= r <= 8 for r in rests), rests
assert all(-3 <= r <= 3 for r in others), others
print(f"2 rest drift: +6 counts over 2 minutes on {len(DRIFT)} keys -> rest moved {rests} "
      f"(other keys {min(others)}..{max(others)}), deepest distance {worst}/255, no key fired")

# 3. held at plug-in
b.restore(fresh)
level[:] = LEVEL
med = sorted(LEVEL)[N_KEYS // 2]
H = next(k for k in range(N_KEYS) if LEVEL[k] < med - 3)
level[H] = LEVEL[H] + 500
set_time(20_000_000)
recalibrate()
assert ks(H)[1] == med and ks(H)[2] == med + INIT, ks(H)
held = frames(80, watch=[H])
assert H in held, "the held key is not pressed"
move(H, LEVEL[H], 10)
frames(int(1_500_000 / FRAME_US), watch=[H])
assert not ks(H)[4] and abs(ks(H)[1] - LEVEL[H]) <= 2, ks(H)
print(f"3a held at plug-in: key {H} at +500 -> rest {med} (median) instead of {LEVEL[H] + 500}, "
      f"pressed while held, let go -> rest {ks(H)[1]} (level {LEVEL[H]}) within 1.5 s, not pressed")

b.restore(fresh)
level[:] = LEVEL
level[H] = LEVEL[H] + 100                          # a sensor that really rests high
set_time(20_000_000)
recalibrate()
assert ks(H)[1] == med
t0 = T_US[0]
# (3.0: with quiet keys a key's windows end when its turn comes, once in 68
# scans: 20 ms on the board, 68 ms here)
while ks(H)[1] != LEVEL[H] + 100 and T_US[0] - t0 < 5_000_000:
    frame(1_000)
took = (T_US[0] - t0) / 1e6
frames(5, 10_000)
assert ks(H)[1] == LEVEL[H] + 100 and not ks(H)[4] and 2.9 <= took <= 4.6, (ks(H), took)
print(f"3b a key resting 100 above the others: median at first, its own level after {took:.1f} s still, not pressed")

b.restore(fresh)
level[:] = LEVEL
HIGH = list(range(30, 40))
for k in HIGH:
    level[k] = LEVEL[k] + 100
set_time(20_000_000)
recalibrate()
assert all(ks(k)[1] == LEVEL[k] + 100 for k in HIGH), [ks(k)[1] for k in HIGH]
print(f"3c {len(HIGH)} keys 100 above the rest (more than 8): every key keeps its own rest")

# 4. bottom-out: the switch bottoms out 900 counts past rest; nothing saved
# yet, so the travel starts at the initial threshold. 2.08: one press alone
# teaches nothing; from the second press on each grows it by half the smaller
# excess of the last two
BOTTOM = 900
b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
recalibrate()
frames(20)
R = ks(K)[1]


def full_press(k, to, hold_ms=150):
    rest = ks(k)[1]
    move(k, rest + to, 30)
    frames(int(hold_ms * 1000 / FRAME_US))
    move(k, rest, 20)
    frames(60)
    return ks(k)[2] - ks(k)[1]


first = full_press(K, BOTTOM)
assert first == INIT, first
spans = [full_press(K, BOTTOM) for _ in range(8)]
learned = spans[-1]
assert spans[0] == INIT + (BOTTOM - INIT) // 2 and BOTTOM - 8 <= learned <= BOTTOM, spans
move(K, R + BOTTOM, 5)                             # slam: 100 counts of overshoot for 2 ms
level[K] = R + BOTTOM + 100
frames(3)
level[K] = R + BOTTOM
frames(int(30_000 / FRAME_US))
full = ks(K)[3]
move(K, R, 5)
frames(60)
after = ks(K)[2] - R
assert after - learned <= 2 and full == 255, (learned, after, full)
t_release = T_US[0]
print(f"4 bottom-out: one full press ({BOTTOM} counts) leaves the initial {INIT}; the presses after "
      f"it learn {spans} (half way each); a slam with 100 counts of overshoot for 2 ms -> {after}; "
      f"full press reads {full}")

# 5. automatic save once idle for 30 s (no key pressed), one frame per 100 ms
b.flash_writes.clear()
while T_US[0] - t_release < 29_000_000:
    frame(100_000)
assert saved_thresholds()[K] == 0, "saved before 30 s idle"
while T_US[0] - t_release < 31_000_000:
    frame(100_000)
thr = saved_thresholds()
assert thr[K] == learned and all(t == 0 for i, t in enumerate(thr) if i != K), (thr[K], learned)
assert b.flash_writes and all(a >= 0x080E0000 for a in b.flash_writes), "flash write outside sector 11"
K2 = 21
R2 = ks(K2)[1]
full_press(K2, 860)
learned2 = full_press(K2, 860)
assert learned2 == INIT + 60, learned2
t2 = T_US[0]
while T_US[0] - t2 < 40_000_000:
    frame(500_000)
assert saved_thresholds()[K2] == 0, "second save within 5 minutes"
while T_US[0] - t_release < 332_000_000:
    frame(500_000)
assert saved_thresholds()[K2] == learned2 and saved_thresholds()[K] == learned
print(f"5 save: threshold {learned} of key {K} saved after 30 s with no key pressed (not at 29 s), "
      f"only that key, in sector 11; a second key ({learned2}) waited for the 5-minute spacing")

# 6. recalibrate: reboot calibration uses the saved thresholds, the command
# (0x04, 500 ms) resets them; nothing pressed afterwards
recalibrate()
assert ks(K)[1] == LEVEL[K] and ks(K)[2] == LEVEL[K] + learned, ks(K)
assert ks(K2)[2] == ks(K2)[1] + learned2 and ks(0)[2] == ks(0)[1] + INIT
frames(30)
b.calls[S["analog_task"]] = cal_tick
b.uc.mem_write(CMD_BUF, bytes([RECALIBRATE]).ljust(64, b"\0"))
b.run(S["command_enqueue"], count=100_000, args=(CMD_BUF, 64))
b.run(S["command_task"], count=100_000_000)
b.uc.mem_write(S["command_response_pending"], b"\0")
del b.calls[S["analog_task"]]
assert saved_thresholds() == [0] * N_KEYS
assert all(ks(k)[1] == LEVEL[k] and ks(k)[2] == LEVEL[k] + INIT and not ks(k)[4] and ks(k)[3] == 0
           for k in range(N_KEYS)), [ks(k) for k in range(3)]
fired = move(K, LEVEL[K] + 600, 20, watch=[K])
assert K in fired
move(K, LEVEL[K], 20)
frames(60)
assert not ks(K)[4]
print(f"6 recalibrate: a reboot calibration keeps the saved thresholds ({learned}, {learned2}; others {INIT}); "
      "the 0x04 command clears them, every key at its rest, nothing pressed, keys press again")
print("all ok")
