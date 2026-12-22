"""Soul 68 HE scan-to-report profile in Unicorn, on the real build.

usage: python speed_emu.py firmware.elf [--json out.json]   (raw.bin next to it)
       --lines matrix_scan_key,soul_scan_key   instructions by source line
       --crit   functions on the conversion-done interrupt's serial path

Runs check_soul_emu.py's harness (its code up to test 3) and then counts
every instruction against its function:

1 one frame of matrix_scan + layout_task with the defaults (Intent Trigger,
  Rapid Trigger and Key Print on every key), every key at rest, and with
  W A S D moving (30 ms down, 30 ms up, overlapping), 300 frames each;
2 the ADC interrupt chain of one column, split where the hardware waits:
  conversion done (DMA interrupt) -> the settle timer started (the CPU time
  in it before the timer runs is added to the settle), and the settle timer's
  interrupt -> the ADC started (added before the conversions). The rest of
  the conversion-done interrupt runs during the settle wait.

Frame time = 15 columns x (settle 10 us + 15 conversions x 40 ADC clocks at
21 MHz + the serial interrupt work at 168 MHz). CPI is not modelled: 1.25 is
used as the estimate.
"""
import json
import struct
import sys
from pathlib import Path

from unicorn import UC_HOOK_MEM_WRITE

_here = Path(__file__).resolve().parent
_src = (_here / "check_soul_emu.py").read_text()
exec(compile(_src[: _src.index("# 3. Intent Trigger on A")], str(_here / "check_soul_emu.py"), "exec"))

import bisect  # noqa: E402
import subprocess  # noqa: E402

CPI = 1.25
MHZ = 168


def text_symbols(elf):
    out = subprocess.run(["arm-none-eabi-nm", "-S", "--defined-only", str(elf)], capture_output=True,
                         text=True, check=True).stdout
    fns = []
    for line in out.splitlines():
        p = line.split()
        if len(p) == 4 and p[2] in "tTW":
            fns.append((int(p[0], 16) & ~1, int(p[1], 16), p[3]))
    fns.sort()
    return fns


FNS = text_symbols(ELF)
FN_ADDR = [f[0] for f in FNS]


def fn_of(addr):
    i = bisect.bisect_right(FN_ADDR, addr) - 1
    if i >= 0 and addr < FNS[i][0] + max(FNS[i][1], 2):
        return FNS[i][2]
    return "?"


def icount():
    return sum(b.hot.values())


def scan_and_layout(travel, dt_us=250):
    T_US[0] += dt_us
    now[0] = T_US[0]
    for k in range(N_KEYS):
        adc = REST + int(800 * travel.get(k, 0.0))
        b.uc.mem_write(S["adc_values"] + 2 * k, struct.pack("<H", 4095 - adc))
    b.shadow[0xE0001004] = (T_US[0] * (F_CPU // 1_000_000)) & 0xFFFFFFFF
    b.w32(S["uwTick"], T_US[0] // 1000)
    a = icount()
    b.run(S["matrix_scan"], count=2_000_000, reset_sp=False)
    m = icount() - a
    a = icount()
    b.run(S["layout_task"], count=600_000, reset_sp=False)
    return m, icount() - a


def profile(moving, frames=300, warm=200):
    def travel(i):
        if not moving:
            return {}
        t = {}
        for j, k in enumerate((W, A, S_KEY, D)):
            ph = (i * 0.25 + 15 * j) % 60
            t[k] = ph / 30 if ph < 30 else (60 - ph) / 30
        return t
    b.restore(snap_defaults)
    for k in range(N_KEYS):
        b.uc.mem_write(S["key_matrix"] + k * KS, struct.pack("<HHH", REST, REST, BOTTOM))
    for i in range(warm):
        scan_and_layout(travel(i))
    b.hot.clear()
    ms = lt = 0
    for i in range(frames):
        m, l_ = scan_and_layout(travel(warm + i))
        ms += m
        lt += l_
    fns = {}
    for a, n in b.hot.items():
        f = fn_of(a & ~1)
        fns[f] = fns.get(f, 0) + n
    return dict(matrix_scan=ms / frames, layout_task=lt / frames,
                fns=sorted(((f, n / frames) for f, n in fns.items()), key=lambda x: -x[1]))


def lines(names, frames=300):
    addrs = sorted(a for a in b.hot if fn_of(a & ~1) in names)
    res_ = subprocess.run(["arm-none-eabi-addr2line", "-e", str(ELF)] + [hex(a) for a in addrs],
                          capture_output=True, text=True).stdout.splitlines()
    by = {}
    for a, ln in zip(addrs, res_):
        ln = ln.split("/")[-1]
        by[ln] = by.get(ln, 0) + b.hot[a] / frames
    print("   by line:")
    for ln, n in sorted(by.items(), key=lambda x: -x[1])[:45]:
        print(f"     {ln:40s} {n:8.0f}")


res = {}
for tag, moving in (("idle", False), ("wasd", True)):
    r = profile(moving)
    if "--lines" in sys.argv and tag == "idle":
        lines(set(sys.argv[sys.argv.index("--lines") + 1].split(",")))
    res[tag] = r
    tot = r["matrix_scan"] + r["layout_task"]
    print(f"\n== {tag}: matrix_scan {r['matrix_scan']:.0f} + layout_task {r['layout_task']:.0f} = {tot:.0f} "
          f"instructions a frame = {tot * CPI / MHZ:.1f} us CPU at CPI {CPI}")
    for f, n in r["fns"][:25]:
        print(f"     {f:32s} {n:8.0f}")

# 2. the interrupt chain, split where the hardware waits
b.restore(snap_defaults)
b.calls.pop(S["matrix_scan"], None)
b.skip.discard(S["analog_init"])
b.run(S["analog_init"], count=400_000, reset_sp=False)
TIM10, DMA2, ADC1 = 0x40014400, 0x40026400, 0x40012000
marks = {}


def mark_writes(u, acc, addr, size, v, d):
    if addr == TIM10 and v & 1 and "tim_on" not in marks:
        marks["tim_on"] = icount()
    if addr == ADC1 + 0x08 and v & (1 << 30) and "adc_on" not in marks:
        marks["adc_on"] = icount()


hw = b.uc.hook_add(UC_HOOK_MEM_WRITE, mark_writes, begin=0x40000000, end=0x4002FFFF)
chain = []
for rnd in range(4):
    b.shadow[TIM10 + 0x10] = 1
    b.shadow[TIM10 + 0x0C] = b.shadow.get(TIM10 + 0x0C, 0) | 1
    b.shadow[ADC1 + 0x08] = b.shadow.get(ADC1 + 0x08, 0) & ~(1 << 30)   # SWSTART clears itself
    b.shadow[TIM10] = b.shadow.get(TIM10, 0) & ~1                          # CEN off (stopped)
    marks.clear()
    a = icount()
    b.run(S["TIM1_UP_TIM10_IRQHandler"], count=500_000, reset_sp=False)
    t_all, t_crit = icount() - a, marks.get("adc_on", icount()) - a
    b.shadow[TIM10 + 0x10] = 0
    b.shadow[DMA2 + 0x00] = 1 << 5
    b.shadow[TIM10] = b.shadow.get(TIM10, 0) & ~1
    marks.clear()
    a = icount()
    b.run(S["DMA2_Stream0_IRQHandler"], count=500_000, reset_sp=False)
    d_all, d_crit = icount() - a, marks.get("tim_on", icount()) - a
    b.shadow[DMA2 + 0x00] = 0
    chain.append((t_all, t_crit, d_all, d_crit))
b.uc.hook_del(hw)
t_all, t_crit, d_all, d_crit = chain[-1]
serial = t_crit + d_crit
conv_us = 15 * 40 / 21
col_us = 10 + conv_us + serial * CPI / MHZ
print(f"\n== ADC chain per column: timer interrupt {t_all} instructions ({t_crit} before the ADC "
      f"starts), conversion-done interrupt {d_all} ({d_crit} before the settle timer starts)")
print(f"   column = settle 10 us + conversions {conv_us:.2f} us + serial interrupt work "
      f"{serial} instructions ({serial * CPI / MHZ:.2f} us) = {col_us:.2f} us; frame (15 columns) "
      f"{15 * col_us:.1f} us = {1e6 / (15 * col_us):.0f} frames a second")
res["chain"] = dict(timer=t_all, timer_crit=t_crit, done=d_all, done_crit=d_crit, column_us=col_us,
                    frame_us=15 * col_us)
if "--json" in sys.argv:
    Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(res, indent=1))

if "--crit" in sys.argv:
    # functions run before the settle timer starts, conversion-done interrupt
    seq = []
    hk = b.uc.hook_add(UC_HOOK_MEM_WRITE, mark_writes, begin=0x40000000, end=0x4002FFFF)
    from unicorn import UC_HOOK_CODE as _HC
    hc = b.uc.hook_add(_HC, lambda u, a, s_, d: seq.append(a) if "tim_on" not in marks else None)
    b.shadow[DMA2 + 0x00] = 1 << 5
    b.shadow[TIM10] = b.shadow.get(TIM10, 0) & ~1
    marks.clear()
    b.run(S["DMA2_Stream0_IRQHandler"], count=500_000, reset_sp=False)
    by = {}
    for a in seq:
        f = fn_of(a & ~1)
        by[f] = by.get(f, 0) + 1
    print("before the settle timer:", by)
