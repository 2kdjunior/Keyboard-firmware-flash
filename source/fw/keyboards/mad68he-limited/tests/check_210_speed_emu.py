"""Soul 68 HE 2.10 speed in Unicorn, on the real build: less work per main-loop
pass, a leaner ADC interrupt and the STATS command (0xB3).

usage: python check_210_speed_emu.py firmware.elf   (raw.bin next to it)

Runs check_soul_emu.py's harness (its code up to test 3) and then:

1 instructions per main-loop pass with the defaults (Intent Trigger, Rapid
  Trigger and Key Print on every key), nothing moving: layout_task only looks
  at keys that have something to do (2.09: 6,770 instructions every pass,
  now about 1,000); the same with W held; matrix_scan per frame
2 per key: no 64-bit division while keys move (2.09 did one per key and
  frame in the Intent Trigger speed); the idle noise statistics are sampled
  on about a quarter of the keys each frame (2.09: every key, every frame)
3 the ADC interrupt: the next column is selected and its settle timer
  started before the averaging (2.09 averaged first); the DMA half-transfer
  interrupt is off after every start (2.09 left it on, an interrupt per
  column for nothing); the averages are still right
4 STATS (0xB3) over 1 s windows, with USB and the host's polls played by
  the check: passes and full scans per second, columns per pass, the host
  wait (average, most, polls missed) and scan to report, for a healthy
  1000 Hz host, a host that is sometimes late, and a busy endpoint; the
  counters cost a few instructions per pass
"""
import bisect
import struct
from pathlib import Path

from unicorn import UC_HOOK_MEM_WRITE
from unicorn.arm_const import UC_ARM_REG_R0

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger on A")], str(_here / "check_soul_emu.py"), "exec"))

STATS = 0xB3
SORTED = sorted((v & ~1, k) for k, v in S.items())


def fn_of(addr):
    i = bisect.bisect_right(SORTED, (addr, "\xff")) - 1
    return SORTED[i][1]


def icount():
    return sum(b.hot.values())


def by_fn(run):
    """Instructions per function while run() runs."""
    b.hot.clear()
    run()
    out = {}
    for a, n in b.hot.items():
        f = fn_of(a & ~1)
        out[f] = out.get(f, 0) + n
    return out


def scan_and_layout(travel, dt_us=250):
    """step(), counting matrix_scan and layout_task apart."""
    T_US[0] += dt_us
    now[0] = T_US[0]
    for k in range(N_KEYS):
        adc = REST + int(800 * travel.get(k, 0.0))
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<H", adc))
        for gate in GATE:
            b.uc.mem_write(gate + 2 * k, struct.pack("<H", adc))
    b.shadow[0xE0001004] = (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF
    b.w32(S["uwTick"], T_US[0] // 1000)
    a = icount()
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    m = icount() - a
    a = icount()
    b.run(S["layout_task"], count=600_000, reset_sp=False)
    return m, icount() - a


def mean(v):
    return sum(v) / len(v)


# 1. instructions per pass, defaults on every key
b.restore(snap_defaults)
for k in range(N_KEYS):
    b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
for _ in range(40):
    step({})
idle = [scan_and_layout({}) for _ in range(200)]
scan_idle, layout_idle = mean([m for m, _ in idle]), mean([lt for _, lt in idle])
held = [scan_and_layout({W: min(1.0, i / 20)}) for i in range(200)]
layout_held = mean([lt for _, lt in held[40:]])
assert pressed(W)
assert layout_idle < 2000, f"layout_task {layout_idle:.0f} instructions per pass (2.09: 6,770)"
assert layout_held < 2000, f"layout_task with W held {layout_held:.0f}"
print(f"1 instructions per main-loop pass, defaults, nothing moving: layout_task {layout_idle:.0f} "
      f"(2.09: 6,770), with W held {layout_held:.0f}; matrix_scan {scan_idle:.0f} per frame "
      f"({scan_idle / N_KEYS:.0f} per key, 2.09: 679); scan + layout "
      f"{scan_idle + layout_idle:.0f} (2.09: 52,924)")

# 2. per key: no 64-bit division while keys move, noise sampled on a quarter
DIV64 = {"__aeabi_ldivmod", "__aeabi_uldivmod", "__udivmoddi4", "__divmoddi4"}
noise_fns = {"soul_noise_feed", "soul_noise_feed_ex"}
div64 = 0
noise_ins = []
for i in range(120):                                  # 8 keys pressed and let go, 30 ms each way
    t = i / 60 if i < 60 else (120 - i) / 60
    f = by_fn(lambda: scan_and_layout({k: t for k in (A, D, W, S_KEY, 45, 46, 47, 48)}))
    div64 += sum(n for fn, n in f.items() if fn in DIV64)
    noise_ins.append(sum(n for fn, n in f.items() if fn in noise_fns))
assert div64 == 0, f"{div64} instructions of 64-bit division while keys moved"
moving_noise = mean(noise_ins)
f = by_fn(lambda: scan_and_layout({}))
still_noise = sum(n for fn, n in f.items() if fn in noise_fns)
assert still_noise < 3300, f"noise statistics {still_noise} instructions per frame (2.09: 3,932)"
print(f"2 per key: {div64} instructions of 64-bit division while 8 keys moved for 30 ms "
      f"(2.09: 459,684, 56 per key and frame); noise statistics {still_noise} instructions "
      f"per frame at rest (2.09: 3,932), {moving_noise:.0f} with 8 keys moving")

# 3. the ADC interrupt chain, from analog_init on
b.restore(snap_defaults)
b.calls.pop(S["matrix_scan"], None)
b.skip.discard(S["analog_init"])
b.run(S["analog_init"], count=400_000, reset_sp=False)     # spins on the first frame at the end
TIM10, DMA2 = 0x40014400, 0x40026400
DMA_S0CR = DMA2 + 0x10
KEYS_BUF = CMD_BUF + 0x100
b.run(S["analog_column_keys"], count=100_000, args=(0, KEYS_BUF))
col_keys = list(b.uc.mem_read(KEYS_BUF, b.reg(UC_ARM_REG_R0) & 0xFF))
assert len(col_keys) >= 4, col_keys
b.run(S["analog_num_columns"], count=100_000)
n_cols = b.reg(UC_ARM_REG_R0)
INPUTS, OVERSAMPLE = 5, 3
chain = {}
for rnd in range(3):
    # the settle timer runs out: the next conversion starts
    b.shadow[TIM10 + 0x10] = 1                       # UIF
    b.shadow[TIM10 + 0x0C] = b.shadow.get(TIM10 + 0x0C, 0) | 1
    a = icount()
    b.run(S["TIM1_UP_TIM10_IRQHandler"], count=500_000, reset_sp=False)
    chain.setdefault("timer", []).append(icount() - a)
    b.shadow[TIM10 + 0x10] = 0
    cr = b.shadow.get(DMA_S0CR, 0)
    assert cr & (1 << 4) and not cr & (1 << 3), f"DMA stream CR {cr:#x}: half-transfer interrupt on"
    if rnd == 0:
        # column 0's readings in the buffer: input i reads 1000 + 100 i + (0, 1, 3)
        buf = [1000 + 100 * i + (0, 1, 3)[s] for s in range(OVERSAMPLE) for i in range(INPUTS)]
        b.uc.mem_write(S["adc_buffer"], struct.pack(f"<{len(buf)}H", *buf))
        writes = []
        lo, hi = S["adc_values"], S["adc_values"] + 2 * N_KEYS - 1
        h = b.uc.hook_add(UC_HOOK_MEM_WRITE,
                          lambda u, acc, addr, size, v, d: writes.append((addr, v, len(b.log))),
                          begin=lo, end=hi)
    log0 = len(b.log)
    b.shadow[DMA2 + 0x00] = 1 << 5                   # TCIF0
    a = icount()
    b.run(S["DMA2_Stream0_IRQHandler"], count=500_000, reset_sp=False)
    chain.setdefault("conversion done", []).append(icount() - a)
    b.shadow[DMA2 + 0x00] = 0
    if rnd == 0:
        b.uc.hook_del(h)
        got = {(addr - lo) // 2: v for addr, v, _ in writes}
        assert sorted(got) == sorted(col_keys), (sorted(got), col_keys)
        assert len(set(got.values())) == len(col_keys) and \
            set(got.values()) <= {1001 + 100 * i for i in range(INPUTS)}, got
        first = writes[0][2]
        before = b.log[log0:first]
        tim_on = [v for a_, v in before if a_ == TIM10 and v & 1]
        gpio = [a_ for a_, v in before if 0x40020000 <= a_ < 0x40022400 and a_ & 0x3FF == 0x18]
        assert tim_on, "settle timer started after the averaging"
        assert gpio, "next column selected after the averaging"
print(f"3 ADC interrupt: column 1 selected ({len(gpio)} pin writes) and its settle timer started "
      f"before column 0 ({len(col_keys)} keys) is averaged; averages right; DMA half-transfer "
      f"interrupt off after every start; instructions per column: timer "
      f"{chain['timer'][-1]}, conversion done {chain['conversion done'][-1]} (2.09: 143, 60 for "
      "the half-transfer interrupt, ~400)")

# 4. STATS
b.restore(snap)
b.calls[S["matrix_scan"]] = b.next_frame              # one new ADC frame per scan again
b.skip.discard(S["hid_send_reports"])
# The cycle counter moves only when the check sets it (one cycle per read, so
# the times read are exact)
_rd = b._rd


def rd(off, sz, base):
    a = base + off
    if a == 0xE0001004:
        v = b.shadow.get(a, 0)
        b.shadow[a] = (v + 1) & 0xFFFFFFFF
        return v
    return _rd(off, sz, base)


b._rd = rd
usb = {"busy": False, "loads": 0}


def ret(v):
    def f(bd):
        bd.uc.reg_write(UC_ARM_REG_R0, v)
    return f


def ready(bd):
    bd.uc.reg_write(UC_ARM_REG_R0, 0 if bd.reg(UC_ARM_REG_R0) == 0 and usb["busy"] else 1)


def report(bd):
    if bd.reg(UC_ARM_REG_R0) == 0:
        usb["busy"] = True
        usb["loads"] += 1
    bd.uc.reg_write(UC_ARM_REG_R0, 1)


for name, fn in (("tud_mounted", ret(1)), ("tud_suspended", ret(0)), ("tud_hid_n_ready", ready),
                 ("tud_hid_n_report", report), ("tud_remote_wakeup", ret(0))):
    b.calls[S[name]] = fn
    b.skip.add(S[name])


def at(us):
    T_US[0] = us
    now[0] = us
    b.shadow[0xE0001004] = (us * (F_CPU // 1_000_000)) & 0xFFFFFFFF
    b.w32(S["uwTick"], us // 1000)


def scan(travel, t):
    """One main-loop pass (matrix_scan + layout_task) at time t."""
    at(t)
    for k in range(N_KEYS):
        adc = REST + int(800 * travel.get(k, 0.0))
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<H", adc))
        for gate in GATE:
            b.uc.mem_write(gate + 2 * k, struct.pack("<H", adc))
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    b.run(S["layout_task"], count=600_000, reset_sp=False)


def poll(t):
    """The host takes the keyboard report at time t (if one waits)."""
    if not usb["busy"]:
        return
    at(t)
    usb["busy"] = False
    b.run(S["tud_hid_report_complete_cb"], count=200_000, args=(0, CMD_BUF, 29))


def stats():
    out = command(STATS)
    p, f = struct.unpack_from("<II", out, 1)
    c10, wavg, wmax, missed, s2r = struct.unpack_from("<5H", out, 9)
    return dict(passes=p, frames=f, cols10=c10, wait=wavg, wait_max=wmax, missed=missed,
                s2r=s2r, hs=out[19])


PERIOD = 10_000                                       # us between pass groups
T0 = [20_000_000]


def run(seconds, plan):
    """plan(i, t) plays one period; 2.3 s so that a whole window lies inside."""
    for i in range(int(seconds * 1_000_000 / PERIOD)):
        plan(i, T0[0])
        T0[0] += PERIOD
    return stats()


ins = []
_run = b.run


def counting_run(start=None, **kw):
    f = by_fn(lambda: _run(start, **kw))
    ins.append(sum(n for fn, n in f.items() if fn.startswith("soul_stats_")))


at(T0[0])
assert stats() == dict(passes=0, frames=0, cols10=0, wait=0, wait_max=0, missed=0, s2r=0, hs=0)
# a: nothing pressed: 100 passes and 100 full scans a second, no reports
b.run = counting_run
st = run(2.3, lambda i, t: scan({}, t))
b.run = _run
quiet = sum(ins) / 230
ins.clear()
assert quiet < 40, quiet
assert st == dict(passes=100, frames=100, cols10=10 * n_cols, wait=0, wait_max=0, missed=0, s2r=0,
                  hs=0), st
assert usb["loads"] == 0
print(f"4a STATS, nothing pressed, a pass every 10 ms: {st['passes']} passes and {st['frames']} "
      f"full scans a second, {st['cols10'] / 10:.1f} columns a pass (whole frames, {n_cols} "
      f"columns), no reports, no waits; the counters cost {quiet:.0f} instructions per pass")


# b: A pressed and let go every pass, a 1000 Hz host takes each report 700 us later
def healthy(i, t):
    scan({A: 1.0} if i % 2 == 0 else {}, t)
    poll(t + 700)


loads = usb["loads"]
b.run = counting_run
st = run(2.3, healthy)
b.run = _run
# (3.0: a key that comes out of a long rest with one jump over its whole travel
# from one scan to the next is taken for a spike once: two reports less)
assert 228 <= usb["loads"] - loads <= 230, usb["loads"] - loads
assert st["passes"] == 100 and st["missed"] == 0 and st["hs"] == 0, st
assert 699 <= st["wait"] <= 701 and 699 <= st["wait_max"] <= 702, st
assert st["s2r"] <= 5, st
per_pass = sum(ins) / 230                             # scan, layout, the host's poll
assert per_pass < 150 and max(ins) < 150, (per_pass, max(ins))
print(f"4b a key every pass, the host takes each report 700 us later: wait {st['wait']} us "
      f"(most {st['wait_max']}), missed {st['missed']}, scan to report {st['s2r']} us; the "
      f"counters cost {per_pass:.0f} instructions per pass with a report each time")


# c: the same, but every 4th report waits 2.5 ms (a host that skips polls)
def late(i, t):
    scan({A: 1.0} if i % 2 == 0 else {}, t)
    poll(t + (2500 if i % 4 == 3 else 700))


st = run(2.3, late)
assert st["missed"] == 25 and 2499 <= st["wait_max"] <= 2502, st
assert abs(st["wait"] - (3 * 700 + 2500) / 4) <= 2, st
print(f"4c every 4th report taken 2.5 ms late: wait {st['wait']} us on average, most "
      f"{st['wait_max']}, {st['missed']} polls missed a second (reports over 1.5 ms)")


# d: two changes per poll: the second waits in the firmware for the endpoint
def busy(i, t):
    down = i % 2 == 0
    scan({A: 1.0} if down else {D: 1.0}, t)           # A changes (and D in odd periods)
    scan({A: 1.0, D: 1.0} if down else {}, t + 300)   # D changes, endpoint busy
    poll(t + 1000)                                     # takes the first, the second goes in
    poll(t + 2000)


st = run(2.3, busy)
assert st["passes"] == 200 and st["frames"] == 200 and st["missed"] == 0, st
assert 349 <= st["s2r"] <= 351 and 999 <= st["wait"] <= 1001, st
print(f"4d two key changes 0.3 ms apart, one poll a ms: the second waits 0.7 ms for the "
      f"endpoint: scan to report {st['s2r']} us on average, host wait {st['wait']} us, "
      f"{st['passes']} passes a second")
print("all ok")
