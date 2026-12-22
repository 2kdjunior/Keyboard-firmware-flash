"""Soul AT32 scan-to-report speed on the MAD Light 60 HE build, in Unicorn.

    python speed_emu.py build/soul-at32-ml2/firmware.elf [--json out.json]
    python speed_emu.py ELF --lines matrix_scan,soul_scan_key   # by source line
    python speed_emu.py ELF --trace out.json    # behaviour trace (see below)
    python speed_emu.py ELF --trace-live out.json   # the same, clock running
    python speed_emu.py ELF cpi=1.4             # the cycle counter at CPI 1.4

Boots the real image as kp_emu.py does, with the MAD Light 60 HE's
ready-made key map (app/at32maps.mjs "ml-60": select PB3 PB4 PB5, nine ADC
inputs, 61 keys, a pressed key reads lower) committed as an ordinary wiring
block, so the playing scan (src/soul_at32.c sa_walk) really walks the select
pins and the ADC. Modelled: GPIO levels (pulls, outputs through scr / clr),
the ADC's ordinary channel and data register (each key's sensor from the
select pins and the channel), the 1 ms counter and the cycle counter.

Every main-loop pass is played by hand (board_task, hid_task, command_task,
analog_task, matrix_scan, layout_task, xinput_task, main_settings_task;
TinyUSB's own tud_task is left out, its "ready" / "report" calls answer as a
host that takes every report). Each instruction is counted against the
function it is in. Waiting is kept apart from CPU work: a call of
sa_hw_delay_us is not run but its microseconds are added up, and every ADC
conversion adds its conversion time (ADC_SAMPLETIME_28_5: 28.5 + 12.5 ADC
clocks at 216 / 8 = 27 MHz = 1.52 us) instead of the poll loop.

Time per pass = waits + instructions x CPI / 216 MHz. CPI is not modelled:
the report gives 1.0 (best case) and 1.4 (flash wait states, branches, loads)
and uses 1.25 as the estimate.

With the settle work (r6 C2, SA_SETTLE_WORK) the walk waits only what is
left of each settle after the matrix's work, timed with the cycle counter,
so the waits depend on the CPI: cpi= sets the CPI the counter runs at, and
"at CPI x" is that run's own time.

No interrupts run here. A build with the scan that runs by itself (r7,
SA_CHAIN: soul-at32-ml2) therefore falls back to this blocking walk, and that
walk is what is timed and traced; chain_emu.py has the chain itself.

Two loads: every key at rest, and W A S D moving (30 ms down, 30 ms up,
overlapping), each over 400 passes after 200 to settle.

--trace: the same fixed play on any build (6000 passes, presses of random
keys and W A S D strafes with sensor noise, Key Print switched on half way),
with the clocks set by the play only (never by how long the code took), so
two builds can be compared: every keyboard report (pass, interface, bytes)
and a RAM snapshot every 500 passes (every variable; per-key arrays for the
keys the board has). r6 compared the speed build against main with it:
the same 316 reports, the same RAM except pointers and the Key Print slots
of the 49 key slots the MAD Light 60 HE does not have.

r7 (quiet keys, MATRIX_QUIET_KEYS): loads= picks the loads to time (idle,
idle3, idle8, wasd, wasd3, rest8, all61; the number is the sensor noise in
counts, either way), and scen= picks what --trace plays:
  play   the r6 play above, its last report count the same as before
  rest   eight keys resting under a trembling hand while W A S D play
  slow   presses of 0.05 to 0.4 mm/ms on every key, some only half way
  edge   keys hovering round 0.1, 0.2, 0.4 mm and their actuation point, some
         then pressed fast from there
  noise3, noise8  the r6 play with 3 / 8 counts of noise on every key
  light  the r6 play while the lights pull every sensor up to 60 counts
lp=1 turns Lowest point mode on first, dt= the time from pass to pass (us).

    python speed_emu.py --compare a.json b.json   # two traces side by side
"""
import bisect
import json
import math
import random
import struct
import sys
from pathlib import Path

from unicorn import UC_HOOK_CODE
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0

if "--compare" in sys.argv:
    # Reports and per-key states of two --trace files
    _a, _b = (json.loads(Path(p).read_text()) for p in sys.argv[sys.argv.index("--compare") + 1:][:2])
    _ra, _rb = _a["reports"], _b["reports"]
    _n = sum(x == y for x, y in zip(_ra, _rb))
    print(f"reports {len(_ra)} / {len(_rb)}, the same in the same pass: {_n}")
    if _ra != _rb:
        # The same reports in the same order, at another time?
        print("same bytes in the same order:", [r[1:] for r in _ra] == [r[1:] for r in _rb])
        _late = [(x[0], y[0] - x[0]) for x, y in zip(_ra, _rb) if x[1:] == y[1:] and x[0] != y[0]]
        print("moved (pass, by):", _late[:40])
        _sa, _sb = {tuple(r) for r in _ra}, {tuple(r) for r in _rb}
        for r in sorted(_sa ^ _sb)[:20]:
            print("  only in", "a" if r in _sa else "b", r)
    for _name in _b["states"][0]:
        _d = [i for i, (x, y) in enumerate(zip(_a["states"], _b["states"])) if x.get(_name) != y.get(_name)]
        if _d and "-v" in sys.argv and _name in _a["states"][0]:
            _x, _y = (bytes.fromhex(q["states"][_d[-1]][_name]) for q in (_a, _b))
            print(f"  {_name}: differs in {len(_d)} of {len(_b['states'])} snapshots, last by "
                  f"{sum(p != q for p, q in zip(_x, _y))} of {len(_y)} bytes")
    sys.exit(0 if _ra == _rb else 1)

_here = Path(__file__).resolve().parent
_src = (_here / "kp_emu.py").read_text()
_argv = sys.argv
exec(compile(_src[: _src.index("# ---------------------------------------------------------------------------\n# Checks")],
             str(_here / "kp_emu.py"), "exec"))

ADC1 = 0x40012000
GPIO0 = 0x40020000
CONV_US = 41 / 27.0          # 28.5 + 12.5 ADC clocks at 27 MHz
CPI = (1.0, 1.25, 1.4)

PB = lambda n: 16 + n  # noqa: E731
_ = None
# app/at32maps.mjs ml-60: one line per select address, one [row, column] per input
ML60 = [
    [_, [2, 1], [2, 3], [2, 5], _, [2, 8], [2, 10], [3, 12], [4, 11]],
    [[0, 0], [1, 1], [1, 3], [1, 5], [0, 7], [1, 8], [1, 10], _, [4, 12]],
    [[1, 0], [0, 1], [0, 3], [0, 5], [1, 7], [0, 8], [0, 10], _, _],
    [[2, 0], [4, 2], [3, 4], [3, 6], [4, 6], [3, 9], [3, 11], [4, 10], [3, 13]],
    [[3, 1], [1, 2], [1, 4], [1, 6], _, [1, 9], [1, 11], [1, 12], _],
    [_, [2, 2], [2, 4], [2, 6], [3, 8], [2, 9], [4, 9], _, [2, 13]],
    [[4, 0], [0, 2], [0, 4], [0, 6], _, [0, 9], [0, 11], [0, 12], [1, 13]],
    [[4, 1], [3, 3], [3, 5], [3, 7], [2, 7], [3, 10], [2, 11], _, [0, 13]],
]
INPUTS = [9, 15, 0, 1, 2, 3, 5, 6, 7]
_opts = dict(a.split("=") for a in _argv[2:] if "=" in a and not a.startswith("-"))
SETTLE = int(_opts.get("settle", 20))
# cpi=1.0 / 1.25 / 1.4: the CPI the modelled cycle counter runs at. With the
# settle work (r6 C2) the waits depend on it: the walk waits only what is
# left of the settle after the matrix's work, so time each CPI in its own run
RUN_CPI = float(_opts.get("cpi", 1.25))

places = sorted((rc[0], rc[1], a, i) for a, line in enumerate(ML60) for i, rc in enumerate(line) if rc)
KEYS = [(r, c, a * 16 + i) for r, c, a, i in places]           # key index -> row, col, site
SITE_KEY = {site: k for k, (_r, _c, site) in enumerate(KEYS)}
KEY_AT = {(r, c): k for k, (r, c, _s) in enumerate(KEYS)}
ESC, CAPS = KEY_AT[(0, 0)], KEY_AT[(2, 0)]
W, A, S_, D = KEY_AT[(1, 2)], KEY_AT[(2, 1)], KEY_AT[(2, 2)], KEY_AT[(2, 3)]
NK = len(KEYS)


def ml60_block():
    b = bytearray(880)
    b[0:8] = b"SOULAT32"
    struct.pack_into("<H", b, 8, 880)
    b[10], b[11], b[12] = 1, NK, 1
    b[13:19] = bytes([ESC, CAPS, A, D, W, S_])
    struct.pack_into("<H", b, 20, 700)
    scan = bytearray(b"\xff" * 48)
    scan[0:8] = bytes([3, 0, 9, 1, 0x01, SETTLE, 1, 0])        # INVERT, settle, step 1
    scan[8:11] = bytes([PB(3), PB(4), PB(5)])
    scan[32:41] = bytes(INPUTS)
    b[26:74] = scan
    for k in range(110):
        struct.pack_into("<H", b, 74 + 2 * k, KEYS[k][2] if k < NK else 0xFFFF)
    for k in range(NK):                       # layer 0: letters and digits
        b[294 + k] = 0x02 + k % 36
    for k, (r, c, _s) in enumerate(KEYS):
        b[514 + 3 * k:517 + 3 * k] = bytes([c * 4, 4, r])
    b[844:851] = b"ML60-HE"
    struct.pack_into("<I", b, 876, fnv1a(b[:876]))
    return bytes(b)


def fnv1a(d):
    h = 2166136261
    for x in d:
        h = ((h ^ x) * 16777619) & 0xFFFFFFFF
    return h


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


class Prof(Keyboard):
    """Keyboard with GPIO / ADC behaviour and per-instruction counting"""

    def __init__(self, *a, freeze=False, **kw):
        self.counting = False
        self.freeze = freeze
        self.installed = False
        self.trace = None
        self.cyc_f = 0.0
        self.hot = {}
        self.wait_us = 0.0
        self.convs = 0
        self.press = {}               # key -> 0..1
        self.reports = 0
        self.noise = 0                # counts, either way
        self.shift = 0                # counts, every sensor
        self.rng = random.Random(11)
        super().__init__(*a, **kw)

    def _boot(self):
        if self.freeze:
            # The trace: hooks on from power-on, so both builds see the same
            # cycle counter all the way (only time the play sets moves it)
            self.install()
        super()._boot()

    def install(self):
        if self.installed:
            return
        self.installed = True
        uc = self.uc
        uc.hook_add(UC_HOOK_CODE, self._count, begin=0x08000000, end=0x0803FFFF)
        stubs = {"sa_hw_delay_us": self._delay, "sa_hw_cycles": self._cycles, "tud_mounted": 1, "tud_suspended": 0,
                 "tud_hid_n_ready": 1, "tud_hid_n_report": self._report, "tud_remote_wakeup": 0}
        self.skip = {S[n] & ~1: v for n, v in stubs.items() if n in S}
        missing = [n for n in stubs if n not in S]
        if missing:
            print("not stubbed (not in the image):", missing)
        for a in list(self.skip):
            uc.hook_add(UC_HOOK_CODE, self._skip, begin=a, end=a)
        uc.hook_add(UC_HOOK_CODE, self._adc, begin=S["sa_hw_adc"] & ~1, end=S["sa_hw_adc"] & ~1)

    def _count(self, uc, a, s, d):
        if self.counting:
            self.hot[a] = self.hot.get(a, 0) + 1
            # The cycle counter follows the CPU (CPI 1.25, or cpi=), so a
            # wait timed across the main loop sees the time the loop took
            self.cyc_f += RUN_CPI
            if self.cyc_f >= 1:
                n = int(self.cyc_f)
                self.cyc = (self.cyc + n) & 0xFFFFFFFF
                self.cyc_f -= n

    def _delay(self):
        self.wait_us += self.uc.reg_read(UC_ARM_REG_R0)
        if self.freeze:
            return None
        self.cyc = (self.cyc + self.uc.reg_read(UC_ARM_REG_R0) * (F_CPU // 1_000_000)) & 0xFFFFFFFF
        return None

    def _cycles(self):
        return self.cyc

    def _report(self):
        self.reports += 1
        if self.trace is not None:
            uc = self.uc
            r1, r2, r3 = (uc.reg_read(x) for x in (UC_ARM_REG_R0 + 1, UC_ARM_REG_R0 + 2, UC_ARM_REG_R0 + 3))
            self.trace.append((self.npass, r1, bytes(uc.mem_read(r2, r3)).hex()))
        return 1

    def _skip(self, uc, a, s, d):
        f = self.skip[a]
        v = f() if callable(f) else f
        if v is not None:
            uc.reg_write(UC_ARM_REG_R0, v)
        uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))

    def _adc(self, uc, a, s, d):
        self.convs += 1
        self.wait_us += CONV_US
        if not self.freeze:
            self.cyc = (self.cyc + int(CONV_US * 216)) & 0xFFFFFFFF

    # GPIO: idt from the outputs and pulls; ADC: CCE always set, data from the sensors
    def _rd(self, off, sz, base):
        a = base + off
        w = a & ~3
        if GPIO0 <= w < GPIO0 + 0x1800 and w & 0x3FF == 0x10:
            g = w & ~0x3FF
            cfgr, pull, odt = (self.shadow.get(g + o, 0) for o in (0, 0xC, 0x14))
            v = 0
            for n in range(16):
                mode, pl = (cfgr >> 2 * n) & 3, (pull >> 2 * n) & 3
                if (mode == 1 and odt >> n & 1) or (mode == 0 and pl == 1):
                    v |= 1 << n
            return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)
        if w == 0xE0001004 and self.counting:
            return (self.cyc >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)
        if w == ADC1:
            return 0x02 | 0x10
        if w == ADC1 + 0x08:                       # calibration done at once
            return (self.shadow.get(w, 0) & ~0xC) >> (8 * (a & 3)) & ((1 << (8 * sz)) - 1)
        if w == ADC1 + 0x4C:
            return self._sensor()
        return super()._rd(off, sz, base)

    def _wr(self, off, sz, v, base):
        a = base + off
        w = a & ~3
        if GPIO0 <= w < GPIO0 + 0x1800 and w & 0x3FF in (0x18, 0x28):
            g = w & ~0x3FF
            odt = self.shadow.get(g + 0x14, 0)
            v <<= 8 * (a & 3)
            if w & 0x3FF == 0x18:
                odt = (odt | (v & 0xFFFF)) & ~(v >> 16)
            else:
                odt &= ~(v & 0xFFFF)
            self.shadow[g + 0x14] = odt
            return
        super()._wr(off, sz, v, base)

    def _values(self):
        # The real walk (sa_walk) reads the modelled sensors into sa_values
        self.call("analog_task")

    def _sensor(self):
        ch = self.shadow.get(ADC1 + 0x34, 0) & 0x1F
        odt_b = self.shadow.get(GPIO0 + 0x400 + 0x14, 0)
        addr = (odt_b >> 3) & 7
        if ch in INPUTS:
            site = addr * 16 + INPUTS.index(ch)
            k = SITE_KEY.get(site)
            if k is not None:
                v = 2700 + (k * 37) % 97 - int(700 * self.press.get(k, 0.0)) + self.shift
                return v + self.rng.randint(-self.noise, self.noise) if self.noise else v
            return 2820
        return 3000

    def pass_(self, dt_us):
        """One main-loop pass; returns {phase: instructions}, waits counted"""
        self.ms_f = getattr(self, "ms_f", float(self.ms)) + dt_us / 1000
        self.w32(S["counter"], int(self.ms_f))
        out = {}
        for name in ("board_task", "hid_task", "command_task", "analog_task", "matrix_scan",
                     "layout_task", "xinput_task", "main_settings_task"):
            before = sum(self.hot.values())
            self.call(name)
            out[name] = sum(self.hot.values()) - before
        return out


LOADS = {"idle": ("", 0), "idle3": ("", 3), "idle8": ("", 8), "wasd": ("wasd", 0), "wasd3": ("wasd", 3),
         "rest8": ("rest", 3), "all61": ("all", 3)}
# Under a resting left and right hand: A S D F J K L and Space
REST8 = [KEY_AT[k] for k in ((2, 1), (2, 2), (2, 3), (2, 4), (2, 7), (2, 8), (2, 9), (4, 6))]


def tremble(j, ms):
    """A resting finger: 0.15 to 0.5 mm deep, a slow drift and a 9 Hz tremor"""
    return (0.04 + 0.012 * j + 0.004 * math.sin(ms / 700 + j) + 0.0025 * math.sin(ms * 0.0565 + 2 * j))


def profile(kb, load, passes=400, warm=200, dt_us=280):
    kind, kb.noise = LOADS[load]

    def travel(i):
        t = {}
        if kind == "rest":
            return {k: tremble(j, i * dt_us / 1000) for j, k in enumerate(REST8)}
        for j, k in enumerate({"wasd": (W, A, S_, D), "all": range(NK), "": ()}[kind]):
            ph = (i * dt_us / 1000 + 15 * j) % 60          # 30 ms down, 30 ms up
            t[k] = ph / 30 if ph < 30 else (60 - ph) / 30
        return t
    for i in range(warm):
        kb.press = travel(i)
        kb.pass_(dt_us)
    kb.hot.clear()
    kb.wait_us, kb.convs, kb.reports = 0.0, 0, 0
    kb.counting = True
    phases = {}
    for i in range(passes):
        kb.press = travel(warm + i)
        for p, n in kb.pass_(dt_us).items():
            phases[p] = phases.get(p, 0) + n
    kb.counting = False
    fns = {}
    for a, n in kb.hot.items():
        f = fn_of(a)
        fns[f] = fns.get(f, 0) + n
    per = lambda n: n / passes  # noqa: E731
    total = sum(phases.values()) / passes
    return dict(passes=passes, wait_us=kb.wait_us / passes, convs=kb.convs / passes,
                reports=kb.reports / passes, instr=total,
                phases={p: per(n) for p, n in phases.items()},
                fns=sorted(((f, per(n)) for f, n in fns.items()), key=lambda x: -x[1]))


def show(tag, r):
    t = {c: r["wait_us"] + r["instr"] * c / 216 for c in CPI}
    t[RUN_CPI] = r["wait_us"] + r["instr"] * RUN_CPI / 216
    print(f"\n== {tag}: {r['instr']:.0f} instructions, waits {r['wait_us']:.1f} us at CPI {RUN_CPI} "
          f"({r['convs']:.0f} conversions), reports {r['reports']:.2f} a pass")
    print(f"   pass time {t[1.0]:.1f} / {t[1.25]:.1f} / {t[1.4]:.1f} us at CPI 1.0 / 1.25 / 1.4 "
          f"(waits as at CPI {RUN_CPI})")
    print(f"   at CPI {RUN_CPI}: {t[RUN_CPI]:.1f} us = {1e6 / t[RUN_CPI]:.0f} scans a second = "
          f"{NK * 1e6 / t[RUN_CPI]:,.0f} key readings a second ({NK} keys)")
    for p, n in r["phases"].items():
        print(f"   {p:20s} {n:8.0f}")
    print("   top functions (self instructions per pass):")
    for f, n in r["fns"][:25]:
        print(f"     {f:32s} {n:8.0f}")
    return t


def lines(kb, names):
    """Self instructions per pass by source line, for the named functions"""
    want = {n for n in names}
    addrs = sorted(a for a in kb.hot if fn_of(a) in want)
    if not addrs:
        return
    out = subprocess.run(["arm-none-eabi-addr2line", "-e", str(ELF), "-i"] + [hex(a) for a in addrs],
                         capture_output=True, text=True).stdout.splitlines()
    # -i prints inlined frames too: take the first line per address
    res = subprocess.run(["arm-none-eabi-addr2line", "-e", str(ELF)] + [hex(a) for a in addrs],
                         capture_output=True, text=True).stdout.splitlines()
    by = {}
    for a, ln in zip(addrs, res):
        ln = ln.split("/")[-1]
        by[ln] = by.get(ln, 0) + kb.hot[a] / 400
    print("   by line:")
    for ln, n in sorted(by.items(), key=lambda x: -x[1])[:60]:
        print(f"     {ln:40s} {n:8.0f}")


PER_KEY = ["key_matrix", "intent_state", "soul_noise", "soul_lp_keys", "soul_lp_learned", "rebound",
           "rt_ext_adc", "rt_down_us", "raw_prev", "raw_prev2", "ema_frac", "noise_floor", "still_windows",
           "windows_since_press", "boot_rest", "capture_deep", "capture_hi", "capture_lo", "deep_last",
           "deep_now", "soul_ev_busy", "ev_keys", "soul_ev_pre", "bottom_settle", "capture_settle",
           "active_keycodes", "active_advanced_keys", "window_min", "window_max", "sa_values"]
SKIP = {"sa_ahead", "sa_pin_epoch", "sa_ram", "__malloc_av_", "impure_data"}


def ram_state(kb):
    """Every RAM variable: the per-key ones for the keys in use only"""
    out = {}
    for name, (addr, size) in DATA.items():
        if name in SKIP or size == 0 or size > 16384:
            continue
        if name in PER_KEY and size % 110 == 0:
            size = size // 110 * NK
        out[name] = bytes(kb.uc.mem_read(addr, size)).hex()
    return out


def trace(kb, passes=6000, dt_us=300, live=False, scen="play"):
    """A fixed play: W A S D strafes, neighbours rolled, noise; time set per
    pass (never from the code's own speed), every report and the RAM noted.
    live (--trace-live): inside a pass the clock runs with the code (CPI
    1.25, the waits and conversions), as on the board, so each address is
    read at its own time; every pass still starts at a fixed time (600 us
    apart, longer than any build's pass)"""
    rng = random.Random(7)
    kb.freeze = not live
    kb.counting = live
    kb.trace = []
    keys = list(range(NK))
    cur = {}
    plan = []
    kb.noise = {"noise3": 3, "noise8": 8, "rest": 2, "slow": 2, "edge": 1, "light": 2}.get(scen, 0)
    if scen in ("play", "rest", "noise3", "noise8", "light"):
        for i in range(passes):
            if i % 37 == 0:
                k = rng.choice([W, A, S_, D, W, A, D] + ([] if scen == "rest" else keys))
                plan.append((i, k, rng.uniform(0.3, 1.0), rng.randint(20, 160)))
    # slow / edge: (start, key, [(passes, depth to reach)...])
    paths = []
    if scen == "slow":
        # 0.05 to 0.4 mm/ms on a 4 mm switch: depth per pass
        for i in range(0, passes - 200, 45):
            v = rng.uniform(0.05, 0.4) / 4 * dt_us / 1000
            top = rng.choice([0.08, 0.15, 0.3, 0.6, 1.0])
            paths.append((i, rng.choice(keys), [(max(1, int(top / v)), top), (rng.randint(5, 80), top),
                                                (max(1, int(top / v / 2)), 0.0)]))
    if scen == "edge":
        for i in range(0, passes - 500, 60):
            at = rng.choice([0.012, 0.025, 0.05, 0.1, 0.155]) + rng.uniform(-0.006, 0.006)
            tap = rng.random() < 0.6
            paths.append((i, rng.choice(keys), [(30, at), (rng.randint(100, 300), at)] +
                          ([(rng.randint(8, 40), 0.7), (20, at), (60, at)] if tap else []) + [(20, 0.0)]))
    busy = {}
    states = []
    base_cyc = 0x40000000
    if kb.lp:
        kb.uc.mem_write(S["in_buf"], bytes([0xD0, 0, 1]).ljust(64, b"\0"))
        kb.call("command_process")
    for i in range(passes):
        kb.npass = i
        for (s0, k, depth, length) in plan:
            if s0 <= i < s0 + length:
                ph = (i - s0) / length
                cur[k] = depth * min(1.0, 3 * ph, 3 * (1 - ph))
            elif i == s0 + length:
                cur[k] = 0.0
        if paths and i % (45 if scen == "slow" else 60) == 0:
            for (s0, k, steps) in paths:
                if s0 == i and k not in busy:
                    busy[k] = [i, 0.0, list(steps)]
        for k, (t0, d0, steps) in list(busy.items()):
            n, d1 = steps[0]
            wob = 0.0015 * math.sin(i * dt_us / 1000 * 0.06 + k) if d1 else 0.0
            cur[k] = max(0.0, d0 + (d1 - d0) * (i - t0) / n + wob)
            if i - t0 >= n:
                busy[k] = [i, d1, steps[1:]]
                if not steps[1:]:
                    del busy[k]
                    cur[k] = 0.0
        kb.press = {k: v + (rng.uniform(-0.004, 0.004) if plan else 0.0) for k, v in cur.items() if v > 0}
        if scen == "rest":
            for j, k in enumerate(REST8):
                if k not in (W, A, S_, D) or cur.get(k, 0) <= 0:
                    kb.press[k] = tremble(j, i * dt_us / 1000)
        if scen == "light":
            # The LED current: a slow sweep, and steps every 60 ms
            kb.shift = -int(25 + 20 * math.sin(i * dt_us / 1000 / 160) + 15 * (i * dt_us // 60000 % 2))
        kb.cyc = (base_cyc + int(i * dt_us * 216)) & 0xFFFFFFFF
        if i == passes // 2:
            kb.uc.mem_write(S["in_buf"], bytes([0xC3, 1]).ljust(64, b"\0"))
            kb.call("command_process")
        kb.pass_(dt_us)
        if i % 500 == 499:
            states.append(ram_state(kb))
    return dict(reports=kb.trace, states=states)


def data_symbols(elf):
    out = subprocess.run(["arm-none-eabi-nm", "-S", "--defined-only", str(elf)], capture_output=True,
                         text=True, check=True).stdout
    d = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 4 and p[2] in "bBdD" and int(p[0], 16) >= 0x20000000:
            d[p[3]] = (int(p[0], 16), int(p[1], 16))
    return d


DATA = data_symbols(ELF)


def main():
    kb0 = Prof()
    kb0.commit(ml60_block())
    flash, bpr = kb0.flash(), kb0.bpr()
    if "--trace" in _argv or "--trace-live" in _argv:
        live = "--trace-live" in _argv
        kb = Prof(flash, bpr, freeze=True)
        kb.install()
        kb.lp = "lp" in _opts
        r = trace(kb, dt_us=int(_opts.get("dt", 600 if live else 300)), live=live,
                  scen=_opts.get("scen", "play"), passes=int(_opts.get("n", 6000)))
        Path(_argv[_argv.index("--trace-live" if live else "--trace") + 1]).write_text(json.dumps(r))
        print(f"trace: {len(r['reports'])} reports, {len(r['states'])} RAM snapshots")
        return
    res = {}
    for tag in _opts.get("loads", "idle,wasd").split(","):
        kb = Prof(flash, bpr)
        assert kb.state() == 1, f"wiring block state {kb.state()}"
        n = kb.u8(S["sa_order_n"])
        assert n == NK, n
        kb.install()
        r = profile(kb, tag)
        r["time_us"] = show(tag, r)
        res[tag] = r
        if "--lines" in _argv and tag == "idle":
            lines(kb, _argv[_argv.index("--lines") + 1].split(","))
    if "--json" in _argv:
        Path(_argv[_argv.index("--json") + 1]).write_text(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
