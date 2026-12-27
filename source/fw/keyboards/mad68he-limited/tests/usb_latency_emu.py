"""From a key's reading to the PC, on the real MAD68 HE Limited image (Unicorn).

usage: python usb_latency_emu.py firmware.elf [cpi=1.25] [khz=1] [n=40]
       [--strokes] [--pairs] [--held] [--json out.json]   (raw.bin next to it)

check_r7_parallel_emu.py's chip (three ADCs, their DMA, the settle timer, the
interrupts coming in where they fall) under the whole main loop, every
instruction timed at cpi=, with a USB host: the keyboard's endpoint takes one
report and stays full until the PC's next poll (every 1,000 us at khz=1, 125 us
at khz=8). TinyUSB's own code and the USB interrupt are played, not run.

One key at a time jumps down and up at a random moment. Per change:
  reading -> armed   the end of the reading that made it change, to its report
                     going into the endpoint
  armed -> PC        from there to the poll that took it
  reading -> PC      both
--strokes: a finger that moves (150 mm/s, 0 to 3.4 mm and back) instead of a
           jump: from the start of its movement to the PC, for two builds'
           paired comparison (same seeds, same moments).
--held:    another key is held down all the time.
--pairs:   a second key changes 50 to 900 us after the first: how long after
           its reading the PC knows, and whether anything was lost or out of
           order.
"""
import json
import random
import struct
import sys
from pathlib import Path

_here = Path(__file__).resolve().parent
_src = (_here / "check_r7_parallel_emu.py").read_text()
exec(compile(_src[: _src.index("# 1. a good chip")], str(_here / "check_r7_parallel_emu.py"), "exec"))

OPT = dict(a.split("=", 1) for a in sys.argv[2:] if "=" in a)
KHZ = int(OPT.get("khz", 1))
N = int(OPT.get("n", 40))
SEED = int(OPT.get("seed", 5))
POLL = MHZ * 1000 / KHZ                            # cycles between two polls
FILL = 1.3 * MHZ                                   # endpoint on, FIFO filled
UC_R1, UC_R2, UC_R3 = UC_ARM_REG_R0 + 1, UC_ARM_REG_R0 + 2, UC_ARM_REG_R0 + 3
LOOP = ("board_task", "tud_task_ext", "hid_task", "command_task", "analog_task", "matrix_scan",
        "layout_task", "xinput_task", "main_settings_task")
REST_MM, FULL_MM, SPAN = 0.0, 3.4, 760


def mj(x):
    return 0.0 if x <= 0 else 1.0 if x >= 1 else x * x * x * (10 - 15 * x + 6 * x * x)


class Pc(Chip):
    """The chip with the whole firmware running and a PC asking."""

    def __init__(self, **kw):
        self.move = {}                             # key -> (from, to, start, cycles), 0..1
        self.arm = None                            # (armed, taken)
        self.log = []                              # (armed, taken, keys, used readings)
        self.read_at, self.used = {}, {}
        self.phase = 0.0
        super().__init__(**kw)
        self.rest = list(self.level)
        self.stub = {S["tud_hid_n_ready"]: self._ready, S["tud_hid_n_report"]: self._report,
                     S["tud_task_ext"]: self._tud_task, S["tud_mounted"]: lambda: self._ret(1),
                     S["tud_suspended"]: lambda: self._ret(0)}
        self.entry = S["matrix_scan_key"]
        self.uc.reg_write(UC_ARM_REG_SP, SNAP_SP)

    def _tick(self, uc, addr, size, d):
        self.n += 1
        if addr == self.entry:
            k = uc.reg_read(UC_ARM_REG_R0)
            self.used[k] = self.read_at.get(k, self.now())
        elif addr in self.stub:
            self.stub[addr]()

    def _ret(self, v):
        self.uc.reg_write(UC_ARM_REG_R0, v)
        self.uc.reg_write(UC_ARM_REG_PC, self.uc.reg_read(UC_ARM_REG_LR))

    def _ready(self):
        self._ret(1 if self.uc.reg_read(UC_ARM_REG_R0) else int(self.arm is None))

    def _report(self):
        uc = self.uc
        if uc.reg_read(UC_ARM_REG_R0) == 0:
            if self.arm:
                return self._ret(0)
            d = bytes(uc.mem_read(uc.reg_read(UC_R2), uc.reg_read(UC_R3)))
            t = self.now()
            self.arm = (t, (int((t + FILL - self.phase) // POLL) + 1) * POLL + self.phase)
            self.log.append(self.arm + (keys_in(d), dict(self.used)))
        self._ret(1)

    def _tud_task(self):
        if self.arm and self.now() >= self.arm[1]:
            self.ram32(S["st_irq_cyc"], int(self.arm[1]) & 0xFFFFFFFF)
            self.uc.mem_write(S["st_irq_taken"], b"\1")
            self.arm = None
            self.uc.reg_write(UC_ARM_REG_R0, 0)
            self.uc.reg_write(UC_R2, 0)
            self.uc.reg_write(UC_ARM_REG_PC, S["tud_hid_report_complete_cb"] | 1)
        else:
            self.uc.reg_write(UC_ARM_REG_PC, self.uc.reg_read(UC_ARM_REG_LR))

    def _convert(self, n, conv):
        ch = conv[3]
        cols = self.columns()
        if len(cols) == 1 and ch in PIN_CH:
            k = KEYMAP[PIN_CH[ch]][cols[0]] - 1
            if k in self.move:
                a, b, t0, dur = self.move[k]
                self.level[k] = self.rest[k] + SPAN * self.curve(a + (b - a) * mj((conv[1] - t0) / dur if dur else 1e9))
            if k >= 0:
                self.read_at[k] = conv[2]
        return super()._convert(n, conv)

    @staticmethod
    def curve(d):                                  # the field grows faster near the magnet
        return d * (0.45 + 0.55 * d)

    def _run(self, fn):
        uc = self.uc
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        pc = S[fn] | 1
        while True:
            ev = self.next_event()
            room = max(1, int((ev - self.t) / CPI)) if ev else 1000
            self.n = 0
            uc.emu_start(pc, RET, count=room)
            self.t += self.n * CPI
            self.n = 0
            done = uc.reg_read(UC_ARM_REG_PC) & ~1 == RET
            if ev and self.t + CPI > ev:
                self.t = max(self.t, ev)
            self.due()
            self.irqs()
            pc = uc.reg_read(UC_ARM_REG_PC) | 1
            if done:
                return

    def tick_ms(self):
        self.ram32(S["uwTick"], int(self.t / MHZ / 1000))

    def loop1(self):
        self.tick_ms()
        for fn in LOOP:
            if fn in S:
                self._run(fn)

    def until(self, t):
        while self.t < t:
            self.loop1()

    def boot(self):
        """main() from analog_init to its loop."""
        uc = self.uc
        assert self.main(S["analog_init"]), "analog_init"
        for fn in ("matrix_init", "hid_init", "deferred_action_init", "advanced_key_init", "xinput_init",
                   "layout_init", "command_init"):
            if fn in S:
                assert self.main(S[fn], limit_us=3_000_000), fn
        # (the filter and the speed windows fill, the keys go quiet)
        self.until(self.t + 40_000 * MHZ)
        self.log.clear()


def keys_in(d):
    return frozenset(i for i in range(8 * (len(d) - 8)) if d[8 + i // 8] >> (i % 8) & 1) | \
        frozenset(1000 + i for i in range(8) if d[0] >> i & 1)


def stats(v):
    v = sorted(v)
    if not v:
        return dict(n=0, mean=0, median=0, p95=0, worst=0)
    return dict(n=len(v), mean=sum(v) / len(v), median=v[len(v) // 2], p95=v[int(len(v) * .95)], worst=v[-1])


def show(name, v):
    s = stats(v)
    print(f"  {name:18s} mean {s['mean']:7.1f}   median {s['median']:7.1f}   95 % {s['p95']:7.1f}   "
          f"worst {s['worst']:7.1f} us   ({s['n']})")
    return s


# (keys that send something of their own: not the layer key)
PLAIN = [k for k in range(N_KEYS) if k not in (57 + 6, 63)]
c = Pc(noise={1: 1.0, 2: 1.0, 3: 1.0})
c.boot()
rng = random.Random(SEED)
HELD = 17                                          # W
if "--held" in sys.argv:
    c.move[HELD] = (0, 0.9, c.t, 8000 * MHZ)
    c.until(c.t + 60_000 * MHZ)
    PLAIN.remove(HELD)
p0, f0, t0 = 0, c.r32(S["adc_frame_count"]), c.t
while c.t < t0 + 6000 * MHZ:
    c.loop1()
    p0 += 1
frames = c.r32(S["adc_frame_count"]) - f0
us = (c.t - t0) / MHZ
out = dict(khz=KHZ, cpi=CPI, scan_us=us / max(1, frames), pass_us=us / p0)
print(f"{KHZ},000 Hz, CPI {CPI}: a scan every {out['scan_us']:.0f} us, a main-loop pass {out['pass_us']:.1f} us")
c.log.clear()


def one(k, a, b, dur):
    """A change of key k; returns the report that carried it."""
    n = len(c.log)
    start = c.t + rng.randrange(int(400 * MHZ))
    c.phase = rng.random() * POLL
    c.move[k] = (a, b, start, dur)
    end = start + dur + 6000 * MHZ
    while c.t < end and len(c.log) == n:
        c.loop1()
    assert len(c.log) > n, (k, a, b)
    rec = c.log[n]
    c.until(max(rec[1], start + dur) + 3000 * MHZ)
    return start, rec, len(c.log) - n


if "--pairs" in sys.argv:
    lat1, lat2, bad = [], [], 0
    for _ in range(N):
        k1, k2 = rng.sample(PLAIN, 2)
        for a, b in ((0, 1), (1, 0)):
            c.phase = rng.random() * POLL
            t1 = c.t + rng.randrange(int(400 * MHZ))
            t2 = t1 + rng.uniform(50, 900) * MHZ
            n, before = len(c.log), c.log[-1][2] if c.log else frozenset()
            c.move[k1], c.move[k2] = (a, b, t1, 0), (a, b, t2, 0)
            c.until(t2 + 6000 * MHZ)
            seen, prev = [], before
            for arm, taken, keys, used in c.log[n:]:
                for x in keys ^ prev:
                    seen.append((x, taken, used))
                prev = keys
            if len(seen) != 2:
                bad += 1
                continue
            lat1.append((seen[0][1] - seen[0][2][k1]) / MHZ)
            lat2.append((seen[1][1] - max(seen[1][2][k2], t2)) / MHZ)
    print(f"two keys 50 to 900 us apart, {bad} of {2 * N} pairs with a change lost or too many")
    out["first"], out["second"] = show("first -> PC", lat1), show("second -> PC", lat2)
    if bad:
        raise SystemExit(1)
else:
    rows, stroke = [], "--strokes" in sys.argv
    dur = 1.875 * FULL_MM / 150 * 1e6 * MHZ if stroke else 0
    order = [PLAIN[i % len(PLAIN)] for i in rng.sample(range(len(PLAIN) * 4), N)]
    for k in order:
        for a, b in ((0, 1), (1, 0)):
            start, (arm, taken, keys, used), n = one(k, a, b, dur)
            assert n == 1, f"key {k}: {n} reports"
            rows.append((b, arm - used[k], taken - arm, taken - used[k], taken - start, arm - start))
    rows = [tuple(x if i == 0 else x / MHZ for i, x in enumerate(r)) for r in rows]
    if stroke:
        for b, name in ((1, "press"), (0, "let-go")):
            out[name] = show(f"{name}: moves -> armed", [r[5] for r in rows if r[0] == b])
    for i, name in ((1, "reading -> armed"), (2, "armed -> PC"), (3, "reading -> PC")):
        out[name] = show(name, [r[i] for r in rows])
    if not stroke:
        out["change -> PC"] = show("jump -> PC", [r[4] for r in rows])
check(not c.problems, f"{c.problems[:3]}")
if "--json" in sys.argv:
    Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(out, indent=1))
raise SystemExit(1 if FAILS else 0)
