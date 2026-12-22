"""From a key's reading to the PC, on the real MAD Light 60 HE image (Unicorn).

    python usb_latency_emu.py build/soul-at32-ml2/firmware.elf [cpi=1.25] [khz=8]
                              [--pairs] [--json out.json]

speed_emu.py's keyboard (the real sa_walk over the ml-60 map, the clock
running with the code at cpi=, conversions and settle waits added) with a USB
host: the keyboard endpoint takes one report and stays full until the host's
next poll (every 125 us at khz=8), and TinyUSB's callback runs in the next
tud_task, as on the board. tud_task itself is played (its own instructions
are not counted), so is the USB interrupt that times the pick-up.

Every key is pressed and let go once, alone, at a random moment of the scan.
Per change:
  reading -> armed   the key's own ADC conversion that made it change, to its
                     report going into the endpoint
  armed -> PC        from there to the host's poll that took it
  reading -> PC      both
(A sensor here jumps in one step, which the spike gate holds back for one
scan, so "sensor moved -> PC" would not be a real key's time: --pairs only.)
--pairs: two keys change 150 us apart (a slow poll: khz=1): every change must
reach the host, in order, as its own report or together, and none is lost.
"""
import json
import random
import sys
from pathlib import Path

from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0

_dir = Path(__file__).resolve().parent
_s = (_dir / "speed_emu.py").read_text()
exec(compile(_s[: _s.index("def main():")], str(_dir / "speed_emu.py"), "exec"))
KHZ = int(_opts.get("khz", 8))
POLL = 216000 // KHZ          # cycles between two polls
FILL = 216                    # ~1 us: enable, FIFO interrupt, 40 bytes copied
LOOP = ("board_task", "tud_task_ext", "hid_task", "command_task", "analog_task", "matrix_scan",
        "layout_task", "xinput_task", "main_settings_task")


class Host(Prof):
    def __init__(self, *a, **kw):
        self.armed = None             # (cycle armed, cycle taken, bytes)
        self.log = []                 # (armed, taken, bytes)
        self.conv = {}                # key -> cycle of its last conversion
        self.events = []              # (cycle, key, travel), in time order
        super().__init__(*a, **kw)

    def install(self):
        super().install()
        for name, f in (("tud_hid_n_ready", self._ready), ("tud_hid_n_report", self._arm)):
            self.skip[S[name] & ~1] = f
        a = S["tud_task_ext"] & ~1
        self.uc.hook_add(UC_HOOK_CODE, self._tud_task, begin=a, end=a)
        self.phase = 0

    def _ready(self):
        return 1 if self.uc.reg_read(UC_ARM_REG_R0) else int(self.armed is None)

    def _arm(self):
        uc = self.uc
        if uc.reg_read(UC_ARM_REG_R0):
            return 1
        if self.armed:
            return 0
        d = bytes(uc.mem_read(uc.reg_read(UC_ARM_REG_R0 + 2), uc.reg_read(UC_ARM_REG_R0 + 3)))
        t = self.cyc
        self.armed = (t, ((t + FILL - self.phase) // POLL + 1) * POLL + self.phase, d)
        self.log.append(self.armed + (dict(self.conv),))
        return 1

    def _tud_task(self, uc, a, s, d):
        if self.armed and self.cyc >= self.armed[1]:
            taken = self.armed[1]
            self.armed = None
            self.w32(S["st_irq_cyc"], taken)
            uc.mem_write(S["st_irq_taken"], b"\1")
            uc.reg_write(UC_ARM_REG_R0, 0)
            uc.reg_write(UC_ARM_REG_R0 + 2, 0)
            uc.reg_write(UC_ARM_REG_PC, S["tud_hid_report_complete_cb"] | 1)
        else:
            uc.reg_write(UC_ARM_REG_PC, uc.reg_read(UC_ARM_REG_LR))

    def _sensor(self):
        while self.events and self.events[0][0] <= self.cyc:
            _t, k, v = self.events.pop(0)
            self.press[k] = v
        ch = self.shadow.get(ADC1 + 0x34, 0) & 0x1F
        addr = (self.shadow.get(GPIO0 + 0x400 + 0x14, 0) >> 3) & 7
        k = SITE_KEY.get(addr * 16 + INPUTS.index(ch)) if ch in INPUTS else None
        if k is not None:
            self.conv[k] = self.cyc
        return super()._sensor()

    def loop(self):
        for name in LOOP:
            self.w32(S["counter"], self.base_ms + (self.cyc - self.base_cyc) // 216000)
            self.call(name)

    def go(self):
        self.install()
        self.cyc = 1000
        self.base_cyc, self.base_ms = self.cyc, self.ms + 1
        self.counting = True
        for _ in range(100):
            self.loop()
        self.log.clear()


def stats(v):
    v = sorted(v)
    return dict(n=len(v), mean=sum(v) / len(v), median=v[len(v) // 2], p95=v[int(len(v) * .95)], worst=v[-1])


def fmt(s):
    return f"mean {s['mean']:6.1f}   median {s['median']:6.1f}   95 % {s['p95']:6.1f}   worst {s['worst']:6.1f} us   ({s['n']})"


def bits(d):
    return {i for i in range(8 * (len(d) - 8)) if d[8 + i // 8] >> (i % 8) & 1}


def singles(kb):
    rng = random.Random(5)
    order = [k for k in range(NK)] * 2
    rng.shuffle(order)
    rows = []
    for k in order:
        for v in (1.0, 0.0):
            # A free endpoint, then the change at a random moment
            t = kb.cyc + rng.randrange(216 * 450)
            kb.events = [(t, k, v)]
            n = len(kb.log)
            for _ in range(12):
                kb.loop()
                if len(kb.log) > n and not kb.armed:
                    break
            assert len(kb.log) == n + 1, (k, v, len(kb.log) - n)
            arm, taken, _d, conv = kb.log[-1]
            rows.append(dict(key=k, addr=KEYS[k][2] >> 4, down=v > 0, read_arm=(arm - conv[k]) / 216,
                             read_pc=(taken - conv[k]) / 216, arm_pc=(taken - arm) / 216))
            for _ in range(3):
                kb.loop()
    return rows


def pairs(kb):
    """Two keys, press then press, release then release, 150 us apart, and a
    tap as short as two scans; what the host saw against what was played"""
    rng = random.Random(9)
    lost = wrong = 0
    lag = []
    code = {k: 0 for k in range(NK)}
    for k in range(NK):                      # each key's bit, learned
        kb.events = [(kb.cyc, k, 1.0)]
        for _ in range(12):
            kb.loop()
        b = bits(kb.log[-1][2])
        assert len(b) == 1, (k, b)
        code[k] = b.pop()
        kb.events = [(kb.cyc, k, 0.0)]
        for _ in range(12):
            kb.loop()
        assert not bits(kb.log[-1][2])
    for n in range(80):
        a, b = rng.sample(range(NK), 2)
        if code[a] == code[b]:
            continue
        t = kb.cyc + rng.randrange(216 * 450)
        seq = [(t, a, 1.0), (t + 150 * 216, b, 1.0), (t + 900 * 216, a, 0.0), (t + 1050 * 216, b, 0.0)]
        kb.events = list(seq)
        i = len(kb.log)
        while kb.cyc < t + 7000 * 216:
            kb.loop()
        edges, prev = [], set()
        for arm, taken, d, _c in kb.log[i:]:
            cur = bits(d)
            for x in sorted(cur ^ prev):
                edges.append((x, x in cur, taken))
            prev = cur
        want = [(code[k], v > 0) for _t, k, v in seq]
        got = [(x, dn) for x, dn, _t in edges]
        lost += len(set(want) - set(got))
        for side in (True, False):           # per key: down, then up
            if [x for x in got if x[1] == side].__len__() != 2:
                wrong += 1
        for (t0, k, v), in zip(seq):
            for x, dn, tk in edges:
                if x == code[k] and dn == (v > 0):
                    lag.append((tk - t0) / 216)
    return lost, wrong, lag


def latency_main():
    kb0 = Prof()
    kb0.commit(ml60_block())
    kb = Host(kb0.flash(), kb0.bpr())
    kb.go()
    t0, n0 = kb.cyc, 400
    for _ in range(n0):
        kb.loop()
    pass_us = (kb.cyc - t0) / 216 / n0
    print(f"one main-loop pass (every key read once): {pass_us:.1f} us at CPI {RUN_CPI}, polls every {POLL / 216:.0f} us")
    out = dict(pass_us=pass_us, cpi=RUN_CPI, khz=KHZ)
    if "--pairs" in _argv:
        lost, wrong, lag = pairs(kb)
        print(f"two keys 150 us apart: {lost} changes lost, {wrong} with extra changes")
        print("  change -> PC       " + fmt(stats(lag)))
        out["pairs"] = dict(lost=lost, wrong=wrong, lag=stats(lag))
        assert not lost and not wrong
    else:
        rows = singles(kb)
        print("all keys:")
        for f, name in (("read_arm", "reading -> armed"), ("arm_pc", "armed -> PC"), ("read_pc", "reading -> PC")):
            s = stats([r[f] for r in rows])
            out[f] = s
            print(f"  {name:18s} " + fmt(s))
        print("reading -> armed by select address (0 is read first):")
        for a in range(8):
            s = stats([r["read_arm"] for r in rows if r["addr"] == a])
            out[f"addr{a}"] = s
            print(f"  {a}: " + fmt(s))
    if "--json" in _argv:
        Path(_argv[_argv.index("--json") + 1]).write_text(json.dumps(out, indent=1))


latency_main()
