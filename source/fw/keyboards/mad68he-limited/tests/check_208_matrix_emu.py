"""Soul 68 HE 2.08 key matrix in Unicorn, on the real build: the review fixes
of 2.07 and the work by ADC column.

usage: python check_208_matrix_emu.py firmware.elf   (raw.bin next to it)

Boots and drives the real matrix_recalibrate() / matrix_scan() exactly like
check_207_matrix_emu.py (its code up to test 1 is run first): sensor levels go
into the ADC values and through the firmware's own filter.

28 a key that stands still 140 counts up at plug-in for 4 s, then let go, gets
   its rest back and presses at 200 counts (2.07 left the rest 600 counts high
   until replug); a key held far down all that time stays pressed (round 9;
   it was let go after 3 s); 10 keys held at plug-in (a palm)
29 single wild ADC frames (24-200 counts, 5 each) never fire a Lowest point,
   Ultra Click or Intent Trigger key; a one-frame dip never lets go of a held
   Rapid Trigger key; a real press still fires
30 one deep press (stem flex, 80 counts past the bottom) does not stretch the
   key's travel; two presses that agree do
31 work by column: with the ADC interrupt counting columns, each column is
   worked on as soon as it is in (a key in column 2 is pressed 12 columns
   before the frame ends), once per conversion; after a stall every column is
   worked on once with its newest readings; the bump guard, the Lowest point
   save and rest tracking still run once per frame (the bump guard from
   column 0 to column 14)
"""
import struct
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_207_matrix_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. filter")], str(_here / "check_207_matrix_emu.py"), "exec"))

LP_SET = 0xD0


def probe(k, depths=(200, 400, 600)):
    """Whether key k presses at each depth (counts past its true rest)."""
    out = []
    for d in depths:
        level[k] = LEVEL[k] + d
        frames(40)
        out.append(bool(ks(k)[4]))
        level[k] = LEVEL[k]
        frames(40)
    return out


# 28. held at plug-in, kept still past the 3 s confirmation, then let go
b.restore(fresh)
level[:] = LEVEL
med = sorted(LEVEL)[N_KEYS // 2]
H = next(k for k in range(N_KEYS) if LEVEL[k] < med - 3)
level[H] = LEVEL[H] + 140
set_time(20_000_000)
recalibrate()
# (With quiet keys, 3.0, a key's windows end when its turn comes, once in 68
# scans: 20 ms on the board, 680 ms with this check's 10 ms scans. So 12 s here)
frames(1200, 10_000)                                # held still
held_rest = ks(H)[1]
level[H] = LEVEL[H]
frames(1000, 10_000)                                # 10 s let go
rest_a = ks(H)[1]
assert held_rest >= LEVEL[H] + 130, held_rest       # it took the held level as its rest
assert abs(rest_a - LEVEL[H]) <= 3, (rest_a, LEVEL[H])
assert probe(H) == [True, True, True]

b.restore(fresh)
level[:] = LEVEL
level[H] = LEVEL[H] + 800                           # Del while the PC starts
set_time(20_000_000)
recalibrate()
frames(1200, 10_000)
assert ks(H)[4] and ks(H)[1] < LEVEL[H] + 60, ks(H)
level[H] = LEVEL[H]
frames(400, 10_000)
assert not ks(H)[4] and abs(ks(H)[1] - LEVEL[H]) <= 3, (ks(H), LEVEL[H])

b.restore(fresh)
level[:] = LEVEL
HIGH = list(range(30, 40))
for k in HIGH:
    level[k] = LEVEL[k] + 600
set_time(20_000_000)
recalibrate()
frames(100, 10_000)
for k in HIGH:
    level[k] = LEVEL[k]
frames(1000, 10_000)
assert all(abs(ks(k)[1] - LEVEL[k]) <= 3 for k in HIGH), [ks(k)[1] - LEVEL[k] for k in HIGH]
assert probe(HIGH[0]) == [True, True, True]
print(f"28 standing at +140 at plug-in (rest taken as {held_rest - LEVEL[H]:+d}), let go: rest back "
      f"to {rest_a - LEVEL[H]:+d} within 10 s, presses at 200/400/600 counts; held at +800: pressed "
      "all the time, let go, rest right; 10 keys held "
      "(+600): all back to their rest, press at 200")

# 29. single wild frames
spikes = (24, 32, 48, 64, 100, 200)


def spike_run(setup):
    b.restore(fresh)
    level[:] = LEVEL
    setup()
    set_time(20_000_000)
    recalibrate()
    frames(300)
    fired = set()
    for amp in spikes:
        for _ in range(5):
            level[K] = LEVEL[K] + amp
            fired |= frames(1, watch=[K])
            level[K] = LEVEL[K]
            fired |= frames(60, watch=[K])
    real = move(K, LEVEL[K] + 300, 3, watch=[K])  # a real fast press still fires
    move(K, LEVEL[K], 5)
    frames(60)
    return K in fired, K in real


modes = {
    "Lowest point": lambda: command(LP_SET, 0, 1),
    "Ultra Click": lambda: set_keys(0, K, [[F_ULTRA | F_PRINT, 0, 0, 6, 8, 8]]),
    "Intent Trigger": lambda: None,                 # the default keys
}
for name, setup in modes.items():
    fired, real = spike_run(setup)
    assert not fired and real, (name, fired, real)

# a held Rapid Trigger key (plain RT, 0.17 mm) and one frame dipping 150 counts
b.restore(fresh)
level[:] = LEVEL
command(SET_ACT, 0, K, 1, 40, 11, 11, 0)
set_keys(0, K, [[F_PRINT, 0, 0, 6, 8, 8]])
set_time(20_000_000)
recalibrate()
frames(100)
move(K, LEVEL[K] + 450, 10)
frames(40)
assert ks(K)[4]
let_go = False
for dip in (60, 100, 150):
    level[K] = LEVEL[K] + 450 - dip
    frame()
    let_go |= not ks(K)[4]
    level[K] = LEVEL[K] + 450
    for _ in range(40):
        frame()
        let_go |= not ks(K)[4]
assert not let_go, "a one-frame dip let go of the held key"
move(K, LEVEL[K] + 300, 3)                          # a real lift still lets go
frames(5)
assert not ks(K)[4]
print(f"29 single wild frames of {spikes} counts (5 each): Lowest point, Ultra Click and Intent "
      "Trigger never fire, a real fast press still does; one-frame dips of 60-150 counts never "
      "let go of a held Rapid Trigger key, a real lift does")

# 30. one deep press does not stretch the travel
b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
recalibrate()
frames(20)
R = ks(K)[1]


def press(to, hold_ms=150):
    move(K, R + to, 30)
    frames(int(hold_ms * 1000 / FRAME_US))
    move(K, R, 20)
    frames(60)
    return ks(K)[2] - R


normal = [press(INIT) for _ in range(3)]
flexed = press(INIT + 80)
after = [press(INIT) for _ in range(3)]
assert normal == [INIT] * 3 and flexed == INIT and after == [INIT] * 3, (normal, flexed, after)
two = [press(INIT + 80) for _ in range(2)]
assert two[0] == INIT and two[1] == INIT + 40, two
print(f"30 bottom-out: a single press 80 counts deeper (stem flex) between normal ones leaves the "
      f"travel at {INIT}; two deep presses that agree learn {two[1]} (half way)")

# 31. work by column
assert "adc_column_seq" in S and "adc_column_cycles" in S
BUF = 0x20018100
COLS = 15
col_keys = []
for c in range(COLS):
    b.run(S["analog_column_keys"], count=100_000, args=(c, BUF), reset_sp=False)
    n = b.reg(UC_ARM_REG_R0)
    col_keys.append(list(b.uc.mem_read(BUF, n)))
assert sorted(k for ck in col_keys for k in ck) == list(range(N_KEYS)), col_keys
col_of = {k: c for c, ck in enumerate(col_keys) for k in ck}
SEQ, CYC, FRAMES = S["adc_column_seq"], S["adc_column_cycles"], S["adc_frame_count"]
COL_US = FRAME_US / COLS
cur = [0]                                          # next column the "ADC" converts
t_col = [0.0]                                      # exact time (us)
lp_calls = [0]


def isr_column():
    """The ADC interrupt: one column converted, its readings in, counted."""
    c = cur[0]
    t_col[0] += COL_US
    set_time(round(t_col[0]))
    for k in col_keys[c]:
        v = level[k]
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - max(0, min(4095, v))))
    b.w32(SEQ + 4 * c, (b.r32(SEQ + 4 * c) + 1) & 0xFFFFFFFF)
    b.w32(CYC + 4 * c, (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF)
    if c == COLS - 1:
        b.w32(FRAMES, (b.r32(FRAMES) + 1) & 0xFFFFFFFF)
    cur[0] = (c + 1) % COLS
    return c


def col_seen_of(c):
    return b.r32(S["col_seen"] + 4 * c)


def scan_now():
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    return b.reg(UC_ARM_REG_R0) & 0xFF


b.restore(fresh)
level[:] = LEVEL
set_time(20_000_000)
recalibrate()
t_col[0] = T_US[0]
del b.calls[S["matrix_scan"]]                      # no frame count per call: the ISR counts
b.calls[S["soul_lp_task"]] = lambda bd: lp_calls.__setitem__(0, lp_calls[0] + 1)
assert scan_now() == 0                             # nothing converted yet
for _ in range(3 * COLS):                          # three frames, one scan per column
    isr_column()
    assert scan_now() == 1
assert scan_now() == 0, "a column worked on twice"
assert lp_calls[0] in (2, 3), lp_calls             # frame end once per frame

# a key in column 2 pressed: seen right after its column, not at the frame end
KW = col_keys[2][0]
while cur[0] != 0:
    isr_column()
    scan_now()
frames_seen = []
for f in range(12):
    for _ in range(COLS):
        level[KW] = LEVEL[KW] + min(400, 20 * (f * COLS + _) // 4)
        c = isr_column()
        scan_now()
        if ks(KW)[4] and not frames_seen:
            frames_seen.append((f, c))
assert frames_seen and frames_seen[0][1] == 2, frames_seen
level[KW] = LEVEL[KW]
for _ in range(10 * COLS):
    isr_column()
    scan_now()
assert not ks(KW)[4]

# a stall of 20 columns (lighting, flash): each column worked on once, in
# the order they were read (from the one after the newest), then in step
lp_calls[0] = 0
order = []
b.calls[S["analog_column_seq"]] = lambda bd: order.append(bd.reg(UC_ARM_REG_R0))
for _ in range(20):
    isr_column()
assert scan_now() == 1 and scan_now() == 0
newest = (cur[0] - 1) % COLS
walked = order[1:1 + COLS]                   # (order[0]: the lag check)
assert walked == [(newest + 1 + j) % COLS for j in range(COLS)], (order, newest)
del b.calls[S["analog_column_seq"]]
assert lp_calls[0] <= 1, lp_calls
for _ in range(COLS):
    c = isr_column()
    before = col_seen_of(c)
    assert scan_now() == 1 and col_seen_of(c) != before, c

# the bump guard counts the fast keys of one whole frame: it starts at
# column 0 and ends after column 14, once per frame
marks = []
b.calls[S["soul_bump_begin"]] = lambda bd: marks.append(("begin", cur[0]))
b.calls[S["soul_bump_end"]] = lambda bd: marks.append(("end", cur[0]))
while cur[0] != 0:
    isr_column()
    scan_now()
marks.clear()
for _ in range(3 * COLS):
    isr_column()
    scan_now()
# (cur is the column after the one just converted)
assert marks == [("begin", 1), ("end", 0)] * 3, marks
print(f"31 by column: each column worked on right after its conversion (one scan per column, "
      f"never twice), frame-end work once per frame; a key in column 2 pressed at column "
      f"{frames_seen[0][1]} of its frame, not after column 14 ({12 * COL_US:.0f} us sooner); after a "
      f"20-column stall each column once; the bump guard still counts whole frames (begins at "
      "column 0, ends after column 14)")
print("all ok")
