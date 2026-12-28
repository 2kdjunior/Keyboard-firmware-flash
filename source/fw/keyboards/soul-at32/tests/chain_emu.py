"""The scan that runs by itself (r7, SA_CHAIN: src/soul_at32.c "The chain") on
the MAD Light 60 HE build, in Unicorn, with its hardware modelled.

    python chain_emu.py build/soul-at32-ml2/firmware.elf             # the checks
    python chain_emu.py ELF --play out.json     # a fixed play in time: every report
    python chain_emu.py ELF --speed [cpi=1.4]   # scans a second, CPU left over
    python chain_emu.py ELF --only faults,learn  # some of the checks

Everything runs on one clock (the cycle counter: instructions x cpi=, 1.25),
which the 1 ms counter follows too. Modelled from the reference headers
(at32f402_405_{adc,dma,tmr,gpio}.h), as far as the firmware uses them:
  TMR2      cval counts to pr at 216 MHz, overflow, one-cycle mode, TRGOUT
  ADC1      ordinary sequence (sqen, oclen, osn1..12), its trigger (octesel 2 =
            TMR2 TRGOUT, 7 = software), sample times, DMA requests
  DMA1      channel 2 with DMAMUX request 5, 16 bit, memory increment, all-in
            flag and interrupt
  NVIC      enable / pending of DMA1 channel 2; the handler is really run
            between two instructions of whatever the CPU was doing
  the board select PB3..PB5 -> 9 multiplexers, whose outputs move to the next
            key's level as exp(-t / TAU) (TAU in us, 1.2 unless a check says)
A fault can be put into each part. What is right about the real chip is not
proved here: W3-adc.md lists what only the keyboard can tell.
"""
import json
import math
import sys
from pathlib import Path

from unicorn.arm_const import (UC_ARM_REG_PRIMASK, UC_ARM_REG_R4, UC_ARM_REG_R12, UC_ARM_REG_SP, UC_ARM_REG_XPSR)

_h = Path(__file__).resolve().parent
_s = (_h / "speed_emu.py").read_text()
exec(compile(_s[: _s.index("def main():")], str(_h / "speed_emu.py"), "exec"))

TMR2, DMA1, NVIC_ISER, NVIC_ICER, NVIC_ICPR = 0x40000000, 0x40026000, 0xE000E100, 0xE000E180, 0xE000E280
D_CTRL, D_CNT, D_PA, D_MA = DMA1 + 0x1C, DMA1 + 0x20, DMA1 + 0x24, DMA1 + 0x28
MUXSEL, MUX2 = DMA1 + 0x100, DMA1 + 0x108
GPIOB_ODT = GPIO0 + 0x400 + 0x14
SAMPLE = [1.5, 7.5, 13.5, 28.5, 41.5, 55.5, 71.5, 239.5]
US = 216
IRQ = 12
fails = checks = 0


def ok(c, m):
    global fails, checks
    checks += 1
    print(("ok   " if c else "FAIL ") + m, flush=True)
    if not c:
        fails += 1


HAS_LIVE = "analog_live_take" in S or "sa_live_set" in S   # (a build seen as a whole folds the first one in)
# The plain soul-at32 (recovery mode) keeps 20 us a settle here, and reads held
# keys less often than the MadLions build, for the others' sake (SA_LIVE_GAP_HELD)
PLAIN = ELF.name == "firmware.elf" and ELF.parent.name == "soul-at32"
HAS_CHAIN = "DMA1_Channel2_IRQHandler" in S and "sa_chain_fails" in S
REGS = [UC_ARM_REG_R0 + i for i in range(4)] + [UC_ARM_REG_R4 + i for i in range(8)] + [UC_ARM_REG_R12, UC_ARM_REG_LR]


def it_blocks(elf):
    """Addresses inside an IT block: an interrupt is not put in there (the
    model restores the flags, not the IT state)"""
    out = subprocess.run(["arm-none-eabi-objdump", "-d", "--no-show-raw-insn", str(elf)],
                         capture_output=True, text=True, check=True).stdout
    bad, left = set(), 0
    for line in out.splitlines():
        p = line.split("\t")
        if len(p) < 2 or not p[0].strip().endswith(":"):
            continue
        a = int(p[0].strip()[:-1], 16)
        if left:
            bad.add(a)
            left -= 1
        op = p[1].strip()
        if op.startswith("it") and set(op) <= set("ite"):
            left = len(op) - 1
    return bad


NO_IRQ = it_blocks(ELF)


class Chain(Prof):
    SELECT_REGS = (0x18, 0x28)      # set / clear, clear

    def _moved(self, reg):          # (boards with a counter)
        pass

    def __init__(self, flash=None, bpr=None, *, fault="", tau=1.2, noise=0, fault_at=None, play=None, boot_ms=None):
        self.fault, self.fault_at, self.tau = fault, fault_at, tau * US
        self.snoise = noise
        self.play = play
        self.events = []            # (cycle, kind, data) in order
        self.irq_on = self.irq_pend = self.in_isr = False
        self.saved = None
        self.isrs = 0
        self.isr_cyc = 0
        self.sts = 0                # DMA1 flags
        self.cce = False
        self.sel_at, self.sel_from = 0, {}
        self.busy_until = 0
        self.settles = []           # (address, us from select change to the first sample)
        self.scan_lo = 1e9          # the shortest of the scan's own
        self.ms_base = None
        self.fast = 1               # ms counter speed (the calibration: faster)
        self.noise_rng = random.Random(3)
        self.reports_t = []
        self.stall = 0
        self.div = 0                # TMR2's divider in use
        self.seqs = []
        self.reads = None           # {key: [us of each reading]} while it is a dict
        super().__init__(flash, bpr, noise=0)

    # ---- the clock ---------------------------------------------------------
    def _boot(self):
        self.install()
        self.counting = True
        self.tick = False
        self.fast = 10
        self.magic = FLASH + FLASH_SIZE - 0x20
        self.uc.hook_add(UC_HOOK_CODE, self._isr_end, begin=self.magic, end=self.magic)
        if HAS_CHAIN:
            self.uc.hook_add(UC_HOOK_CODE, self._spin, begin=S["analog_task"] & ~1, end=S["analog_task"] & ~1)
        self.taken_at = -1
        self.quiet = set(self.skip) | {self.magic, FLASH + FLASH_SIZE - 0x10, S["analog_init"] & ~1,
                                       S["analog_task"] & ~1, S["timer_read"] & ~1}
        super_boot(self)
        self.fast = 1
        self.ms_base = None

    def frame(self):
        pass                        # (kp_emu's poked readings: not here)

    def _values(self):
        pass

    def _ms(self):
        c = self.cyc_total() * self.fast // (US * 1000)
        if self.ms_base is None:
            self.ms_base = self.r32(S["counter"]) - c
        self.w32(S["counter"], self.ms_base + c)

    def cyc_total(self):
        return self.cyc

    def _timer(self, uc, a, s, d):
        self._ms()

    def _count(self, uc, a, s, d):
        self.hot[a] = self.hot.get(a, 0) + 1
        self.cyc_f += RUN_CPI
        n = int(self.cyc_f)
        self.cyc += n
        self.cyc_f -= n
        if self.in_isr:
            self.isr_cyc += n
        if self.events and self.events[0][0] <= self.cyc:
            self._events()
        if self.irq_pend and self.irq_on and not self.in_isr and a not in NO_IRQ and a not in self.quiet \
                and not uc.reg_read(UC_ARM_REG_PRIMASK) & 1:
            self._interrupt(a)

    def _interrupt(self, a):
        uc = self.uc
        self.saved = ([uc.reg_read(r) for r in REGS], uc.reg_read(UC_ARM_REG_SP), uc.reg_read(UC_ARM_REG_XPSR), a)
        self.in_isr, self.irq_pend = True, False
        self.isrs += 1
        self.cyc += 12              # stacking
        self.isr_cyc += 24
        uc.reg_write(UC_ARM_REG_SP, (self.saved[1] - 0x40) & ~7)
        uc.reg_write(UC_ARM_REG_LR, self.magic | 1)
        uc.reg_write(UC_ARM_REG_PC, S["DMA1_Channel2_IRQHandler"] | 1)

    def _isr_end(self, uc, a, s, d):
        regs, sp, xpsr, pc = self.saved
        for r, v in zip(REGS, regs):
            uc.reg_write(r, v)
        uc.reg_write(UC_ARM_REG_SP, sp)
        uc.reg_write(UC_ARM_REG_XPSR, xpsr)
        uc.reg_write(UC_ARM_REG_PC, pc | 1)
        self.in_isr = False
        self.cyc += 12
        # The interrupt line is the flag itself: still set = again
        if self.sts & 0x20:
            self.irq_pend = True

    def _spin(self, uc, a, s, d):
        """analog_task with nothing new since the last one: on to the next event"""
        if self.taken_at == self.isrs and self.events and not self.irq_pend and not self.in_isr:
            self.cyc = max(self.cyc, self.events[0][0])
        self.taken_at = self.isrs

    def _delay(self):
        end = self.cyc + self.uc.reg_read(UC_ARM_REG_R0) * US
        self.wait_us += self.uc.reg_read(UC_ARM_REG_R0)
        while self.events and self.events[0][0] <= end:
            self.cyc = max(self.cyc, self.events[0][0])
            self._events()
        self.cyc = max(self.cyc, end)

    def _cycles(self):
        return self.cyc & 0xFFFFFFFF

    def _adc(self, uc, a, s, d):
        self.convs += 1

    def _report(self):
        uc = self.uc
        r1, r2, r3 = (uc.reg_read(UC_ARM_REG_R0 + i) for i in (1, 2, 3))
        self.reports_t.append((self.cyc / US, r1, bytes(uc.mem_read(r2, r3)).hex()))
        return 1

    # ---- the parts ---------------------------------------------------------
    def broken(self, what):
        return self.fault == what and (self.fault_at is None or self.cyc / US >= self.fault_at)

    def at(self, cyc, kind, data=None):
        self.events.append((math.ceil(cyc), kind, data))
        self.events.sort(key=lambda e: e[0])

    def _events(self):
        while self.events and self.events[0][0] <= self.cyc:
            t, kind, data = self.events.pop(0)
            if kind == "ovf":
                if self.shadow.get(TMR2 + 4, 0) >> 4 & 7 == 2 and not self.broken("trigger"):
                    self._start(t, 2)
                if not self.shadow.get(TMR2, 0) & 8:
                    self.at(t + (self.shadow.get(TMR2 + 0x2C, 0) + 1) * (self.div + 1), "ovf")
                else:
                    self.div = self.shadow.get(TMR2 + 0x28, 0)
                    self.shadow[TMR2] &= ~1
            elif kind == "conv":
                ch, sampled, again = data
                self.shadow[ADC1 + 0x4C] = self._level(ch, sampled) + (20 if again and self.broken("again") else 0)
                self.cce = True
                if self.shadow.get(ADC1 + 8, 0) >> 8 & 1:
                    self._dma(ADC1 + 0x4C)

    def _start(self, t, trigger):
        c1, c2 = self.shadow.get(ADC1 + 4, 0), self.shadow.get(ADC1 + 8, 0)
        if not (c2 & 1 and c2 >> 20 & 1 and c2 >> 17 & 7 == trigger) or t < self.busy_until:
            return
        n = (self.shadow.get(ADC1 + 0x2C, 0) >> 20 & 15) + 1 if c1 >> 8 & 1 else 1
        q = [self.shadow.get(ADC1 + r, 0) >> 5 * i & 31 for r in (0x34, 0x30, 0x2C) for i in range(6)][:n]
        if self.broken("sequence") and c1 >> 8 & 1:
            q = q[:1]               # (only the first place is ever converted)
        if self.broken("order") and c1 >> 8 & 1:
            q = q[::-1]
        if trigger == 2:
            self.settles.append((self.addr(), (t - self.sel_at) / US))
            if len(set(q)) == len(q):   # (a live reading converts a key several times)
                self.scan_lo = min(self.scan_lo, (t - self.sel_at) / US)
        div = (self.shadow.get(ADC1 + 0x304, 0) >> 16 & 15) + 2
        if self.reads is not None:
            for ch in dict.fromkeys(q):
                self.reads.setdefault(self.key_at(self.addr(), ch), []).append(t / US)
        for i, ch in enumerate(q):
            spt = self.shadow.get(ADC1 + (0x10 if ch < 10 else 0xC), 0) >> 3 * (ch % 10) & 7
            sampled = t + SAMPLE[spt] * div
            t = t + (SAMPLE[spt] + 12.5) * div
            self.at(t, "conv", (ch, sampled, i and q[i - 1] == ch))
        self.busy_until = t

    def _dma(self, paddr):
        g = self.shadow.get
        n = g(D_CNT, 0) & 0xFFFF
        if self.broken("dma") or not g(D_CTRL, 0) & 1 or not n or g(MUX2, 0) & 0x7F != 5 or not g(MUXSEL, 0) & 1 \
                or g(D_PA, 0) != paddr or g(D_CTRL, 0) >> 8 & 15 != 5:
            return
        i = self.dma_n - n
        self.cce = False            # (DMA has read the data register)
        self.uc.mem_write(g(D_MA, 0) + 2 * i, struct.pack("<H", g(paddr, 0) & 0xFFFF))
        self.shadow[D_CNT] = n - 1
        if n == 1:
            self.sts |= 0x30
            if g(D_CTRL, 0) & 2:
                self.irq_pend = True

    # The board (chain_wiring_emu.py has others): what its pins select, the
    # key an ADC channel then sees, and the level its sensor gives
    def addr(self):
        return self.shadow.get(GPIOB_ODT, 0) >> 3 & 7

    def inputs(self):
        return INPUTS

    def key_at(self, addr, ch):
        return SITE_KEY.get(addr * 16 + INPUTS.index(ch))

    def _target(self, addr, ch, t):
        if ch not in self.inputs():
            return 3000.0
        k = self.key_at(addr, ch)
        if k is None:
            return 2820.0
        p = self.play(k, t / US) if self.play else self.press.get(k, 0.0)
        return 2700 + (k * 37) % 97 - 700 * p

    def _level(self, ch, t):
        v = self._target(self.addr(), ch, t)
        old = self.sel_from.get(ch, v)
        v += (old - v) * math.exp(-max(0, t - self.sel_at) / self.tau)
        if self.snoise:
            v += self.noise_rng.gauss(0, self.snoise)
        return max(0, min(4095, round(v)))

    def _rd(self, off, sz, base):
        a = base + off
        w = a & ~3
        cut = lambda v: v >> 8 * (a & 3) & (1 << 8 * sz) - 1  # noqa: E731
        if w == 0xE0001004:
            return cut(self.cyc & 0xFFFFFFFF)
        if w == ADC1:
            if not self.cce and self.events:
                self.cyc = max(self.cyc, math.ceil(self.events[0][0]))
                self._events()
            return cut(0x12 if self.cce else 0)
        if w == ADC1 + 0x4C:
            self.cce = False
            return cut(self.shadow.get(w, 0))
        if w == DMA1:
            if not self.sts & 0x20 and not self.in_isr:
                if self.events:
                    self.cyc = max(self.cyc, math.ceil(self.events[0][0]))
                    self._events()
                else:
                    self.cyc += 2 * US
            return cut(self.sts)
        return super()._rd(off, sz, base)

    def _wr(self, off, sz, v, base):
        if base + off == 0x40023824 and sz == 4 and v >> 8 & 1:
            # The ADC's reset takes its clock divider (ADCCOM cctrl) with it
            for x in [x for x in self.shadow if ADC1 <= x < ADC1 + 0x400]:
                self.shadow[x] = 0
        a = base + off
        w = a & ~3
        if GPIO0 <= w < GPIO0 + 0x1800 and w & 0x3FF in self.SELECT_REGS:
            old = self.addr()
            now = {ch: self._level(ch, self.cyc) for ch in self.inputs()}
            super()._wr(off, sz, v, base)
            self._moved(w)
            if self.addr() != old:
                self.sel_at, self.sel_from = self.cyc, now
            return
        if w == TMR2 + 0x14 and v & 1:
            # An overflow by software: the divider is taken over
            self.div = self.shadow.get(TMR2 + 0x28, 0)
            return
        if w == NVIC_ISER:
            if v >> IRQ & 1:
                self.irq_on = True
                self.irq_pend |= bool(self.sts & 0x20)
            return
        if w == NVIC_ICER:
            if v >> IRQ & 1:
                self.irq_on = False
            return
        if w == NVIC_ICPR:
            if v >> IRQ & 1:
                self.irq_pend = False
            return
        if w == DMA1 + 4:
            if not self.broken("flag"):
                self.sts &= ~v
            return
        super()._wr(off, sz, v, base)
        new = self.shadow.get(w, 0)
        if w == TMR2:
            self.events = [e for e in self.events if e[1] != "ovf"]
            if new & 1:
                left = self.shadow.get(TMR2 + 0x2C, 0) - self.shadow.get(TMR2 + 0x24, 0) + 1
                if left < 1:
                    left += 0x10000
                self.at(self.cyc + left * (self.div + 1), "ovf")
        elif w == D_CNT:
            assert not self.shadow.get(D_CTRL, 0) & 1, "DMA count written while the channel is on"
            self.dma_n = new & 0xFFFF
        elif w == ADC1 + 8 and new >> 22 & 1:
            self.shadow[w] = new & ~(1 << 22)
            self._start(self.cyc, 7)
        elif w == CRM + 0x24 and new >> 8 & 1:       # ADC reset (APB2)
            self._adc_reset()
        elif w == FL_CTRL and v & 0x40:
            self.cyc += self.stall * US

    def _adc_reset(self):
        self.events = [e for e in self.events if e[1] != "conv"]
        self.busy_until = 0
        self.cce = False

    def one(self):
        """One main-loop pass (what main.c calls, TinyUSB's own task left out)"""
        self._ms()
        for name in ("board_task", "hid_task", "command_task", "analog_task", "matrix_scan",
                     "layout_task", "xinput_task", "main_settings_task"):
            if name in S or name != "xinput_task":   # (a small image has no gamepad)
                self.call(name)

    def run_us(self, us):
        end = self.cyc + us * US
        while self.cyc < end:
            self.one()

    def ask(self, *data):
        """A command, as the program sends it"""
        self.uc.mem_write(S["in_buf"], bytes(data).ljust(64, b"\0")[:64])
        self._ms()
        self.call("command_process")
        return bytes(self.uc.mem_read(S["out_buf"], 64))

    def values(self):
        return struct.unpack(f"<{NK}H", bytes(self.uc.mem_read(S["sa_values"], 2 * NK)))

    def chain_on(self):
        return HAS_CHAIN and self.u8(S["sa_chain_started"]) == 1


def super_boot(kb):
    # kp_emu's start-up, without its own clock and its poked readings
    Keyboard._boot(kb)





def install(self):
    if self.installed:
        return
    self.installed = True
    uc = self.uc
    uc.hook_add(UC_HOOK_CODE, self._count, begin=0x08000000, end=0x0803FFFF)
    stubs = {"sa_hw_delay_us": self._delay, "tud_mounted": 1, "tud_suspended": 0, "tud_hid_n_ready": 1,
             "tud_hid_n_report": self._report, "tud_remote_wakeup": 0}
    self.skip = {S[n] & ~1: v for n, v in stubs.items() if n in S}
    for a in list(self.skip):
        uc.hook_add(UC_HOOK_CODE, self._skip, begin=a, end=a)


Chain.install = install

_flash = None


def board(**kw):
    global _flash
    if _flash is None:
        k = Keyboard()
        k.commit(ml60_block())
        _flash = k.flash(), k.bpr()
    return Chain(*_flash, **kw)


def expect(kb):
    return [4095 - (2700 + (k * 37) % 97 - round(700 * kb.press.get(k, 0.0))) for k in range(NK)]


def near(kb, by=2):
    return max(abs(a - b) for a, b in zip(kb.values(), expect(kb))) <= by


# ---------------------------------------------------------------------------
# The fixed play: the same finger movements in time on any build
# ---------------------------------------------------------------------------
def fingers(seed=5, ms=1500):
    """Presses one after the other, no two edges closer than 4 ms: the order
    of the reports is then the same however fast a build reads"""
    r = random.Random(seed)
    plan, t = [], 80.0
    while t < ms - 120:
        k = r.choice([W, A, S_, D] * 6 + list(range(NK)))
        length = r.choice([35, 45, 60, 90])
        if not any(p[1] == k and p[0] + p[2] + 20 > t for p in plan):
            plan.append((t, k, length, r.uniform(0.5, 1.0)))
        t += r.choice([22, 31, 47])
    return plan


def play_fn(plan, t0_us):
    by = {}
    for t, k, n, d in plan:
        by.setdefault(k, []).append((t, n, d))

    def travel(k, t_us):
        m = t_us / 1000 - t0_us[0] / 1000
        for t, n, d in by.get(k, ()):
            if t <= m <= t + n:
                return d * min(1.0, (m - t) / 9, (t + n - m) / 9)     # 9 ms down, 9 ms up
        return 0.0
    return travel


def played(ms=1000, **kw):
    t0 = [1e12]
    kb = board(play=play_fn(fingers(ms=ms), t0), **kw)
    t0[0] = kb.cyc / US
    kb.reports_t.clear()
    kb.run_us(ms * 1000)
    return kb, [(round(t - t0[0]), i, h) for t, i, h in kb.reports_t]


def finger(seed, n=2, mm_s=150, make=None, keys=None):
    """From the finger to the PC on any build (the real image, settings as
    they come): n strokes of one key at a time, 3.6 mm down and up (minimum
    jerk, top speed mm_s), sensor noise 1.5 counts, at random moments. Returns
    [ms from the start of the movement to the report], presses then let-gos:
    the same strokes on two builds, so the difference is the firmware's"""
    rng = random.Random(seed)
    span = 1.875 * 3.6 / mm_s * 1000                # ms, minimum jerk
    log = lambda mm: math.log1p(2.1 * mm / 4) / math.log1p(2.1)  # noqa: E731  (the sensor's curve, distance.h)
    t0 = [1e12]
    plan, t = [], 8.0
    for i in range(n):
        plan.append((t + rng.uniform(0, 1), rng.choice(keys or [W, A, S_, D] + list(range(NK)))))
        t += 2 * span + 20

    def travel(k, t_us):
        m = (t_us - t0[0]) / 1000
        for a, key in plan:
            if key == k and a <= m <= a + 2 * span + 8:
                x = min(1.0, (m - a) / span) if m < a + span + 8 else 1 - (m - a - span - 8) / span
                return log(3.6 * x ** 3 * (10 - 15 * x + 6 * x * x)) if x > 0 else 0.0
        return 0.0
    kb = (make or board)(play=travel, noise=1.5)
    if "own" in _opts:
        use_settle(kb)
    t0[0] = kb.cyc / US
    kb.reports_t.clear()
    kb.run_us(int(t * 1000))
    rep = [(a / 1000 - t0[0] / 1000, h) for a, _i, h in kb.reports_t]
    down, up = [], []
    for a, _k in plan:
        mine = [x for x, _h in rep if a <= x < a + 2 * span + 20]
        down.append(round(mine[0] - a, 3) if len(mine) == 2 else None)
        up.append(round(mine[1] - a - span - 8, 3) if len(mine) == 2 else None)
    return down, up


def gaps(times):
    return [b - a for a, b in zip(times, times[1:])]


def presses(kb, key=None, ms=30):
    """Press and let go of a key: did the PC get both?"""
    key = W if key is None else key
    kb.reports_t.clear()
    kb.press = {key: 0.9}
    kb.run_us(ms * 1000)
    down = len(kb.reports_t)
    held = down > 0 and set(kb.reports_t[-1][2]) != {"0"}
    kb.press = {}
    kb.run_us(ms * 1000)
    return down >= 1 and held and len(kb.reports_t) > down


def check_faults():
    for f, what in (("dma", "DMA never moves a reading"), ("trigger", "the timer never starts the ADC"),
                    ("sequence", "the ADC converts one channel, not the sequence"),
                    ("order", "the sequence comes back in the wrong order"),
                    ("flag", "the all-in flag will not clear")):
        kb = board(fault=f)
        ok(kb.state() == 1 and not kb.chain_on() and kb.u8(S["sa_chain_fails"]) == 3,
           f"{what}: three tries, then the old walk")
        n = kb.isrs
        ok(presses(kb) and near(kb) and presses(kb, D), f"{what}: keys work")
        ok(kb.isrs == n and not kb.irq_on, f"{what}: no interrupt left")
    # Dies while playing, and comes back / stays dead
    for f in ("dma", "trigger", "sequence", "flag"):
        kb = board()
        ok(kb.chain_on(), "the chain runs")
        kb.fault, t0 = f, kb.cyc
        while kb.chain_on() and kb.cyc - t0 < 200_000 * US:
            kb.one()
        gone = (kb.cyc - t0) / US / 1000
        kb.press = {A: 0.9}
        kb.run_us(3000 if f == "dma" else 100_000)
        ok(gone < 23 and near(kb), f"{f} dies while playing: noticed after {gone:.1f} ms, keys read again")
        if f == "dma":
            kb.fault = ""
            kb.run_us(30_000)
            ok(kb.chain_on() and near(kb), "and the chain goes on once the fault is gone")
        else:
            ok(kb.u8(S["sa_chain_fails"]) == 3 and presses(kb, W), "stays dead: the old walk for good, keys work")


def settings_byte(kb):
    """Where soul_settings->scan_settle is: 21 bytes from the end"""
    r = kb.ask(0xDE, 21, 1, 33, 0)
    assert r[1] == 0 and r[8] == 33, r[:12].hex()
    base = kb.r32(S["soul_settings"])
    mem = bytes(kb.uc.mem_read(base, 6000))
    kb.ask(0xDE, 21, 1, 0, 0)
    mem2 = bytes(kb.uc.mem_read(base, 6000))
    diff = [i for i in range(len(mem)) if mem[i] == 33 and mem2[i] == 0]
    assert len(diff) == 1, diff
    return base + diff[0]


def use_settle(kb):
    """own= on the command line: the settle a board would have learnt, put in
    as the owner's (without asking whether it is proved)"""
    learnt_off(kb)
    kb.uc.mem_write(settings_byte(kb), bytes([int(_opts["own"])]))
    restart(kb)
    kb.run_us(3000)
    r = kb.ask(0xDE, 20, 0)
    assert kb.chain_on() and r[4] == int(_opts["own"]), r.hex()


def restart(kb):
    kb.call("sa_hw_chain_stop")
    kb.uc.mem_write(S["sa_chain_started"], b"\0")


CONV = [28.5]


def check_timing():
    kb = board(tau=0.3)
    at = settings_byte(kb)
    if HAS_LIVE:                # (live read: check_live)
        assert kb.ask(0xDE, 22, 1, 0)[1] == 0
    for us in (6, 8, 10, 12, 16, 20, 25, 30):
        for code in (0,):
            kb.uc.mem_write(at, bytes([us]))
            restart(kb)
            kb.run_us(1500)
            kb.settles.clear()
            n, t = kb.isrs, kb.cyc
            kb.press = {k: (k * 7 % 11) / 11 for k in range(NK)}
            kb.run_us(16_000)
            scan = (kb.cyc - t) / US / (kb.isrs - n) * 8
            lo, hi = min(s for _a, s in kb.settles), max(s for _a, s in kb.settles)
            model = 8 * us + NK * (CONV[code] + 12.5) / 27
            ok(kb.chain_on() and near(kb, 3) and us <= lo and hi < us + 0.5 and model < scan < model + 6,
               f"settle {us} us, {CONV[code]} cycles: {lo:.2f}..{hi:.2f} us, {scan:.1f} us a scan "
               f"(settle and conversions alone {model:.1f}), {NK * 1e6 / scan:,.0f} readings a second")


def check_live():
    """Live read (r8): moving and held keys read between the scan's addresses"""
    if not HAS_LIVE:
        return ok(False, "the build has live read")
    size = DATA["key_matrix"][1] // 110
    filtered = lambda kb, k: struct.unpack("<H", bytes(kb.uc.mem_read(S["key_matrix"] + size * k, 2)))[0]  # noqa: E731
    kb = board(tau=0.3)
    addr = {k: a // 16 for a, k in SITE_KEY.items()}

    def rate(keys, moving, us=20_000):
        """The keys' live gaps, and the scan's period"""
        kb.play = (lambda k, t: 0.5 + 0.4 * math.sin(t / 2500 + k) if k in keys else 0.0) if moving else None
        kb.press = {} if moving else {k: 0.8 for k in keys}

        def to_frame():             # (from the end of a scan to the end of one: counted over
            n = kb.r32(S["sa_frames"])          # 20 ms, 369 us came out as 364 or 370.4)
            while kb.r32(S["sa_frames"]) == n:
                kb.run_us(2)
        kb.run_us(60_000)
        to_frame()
        kb.settles.clear()
        n, t, kb.reads = kb.r32(S["sa_frames"]), kb.cyc, {}
        kb.run_us(us)
        to_frame()
        out = {k: gaps(kb.reads.get(k, [])) for k in keys}
        scan = (kb.cyc - t) / US / (kb.r32(S["sa_frames"]) - n)
        kb.reads = kb.play = None
        kb.press = {}
        return {k: sum(g) / len(g) for k, g in out.items()}, scan, min(s for _a, s in kb.settles)
    one = [a for a, k in SITE_KEY.items() if k == W]
    ok(len(one) == 1 and kb.u8(S["sa_live_set"] + 6) in (0, 0xFF), "at rest the chain is the plain scan")
    limits = ((54, 420), (60, 460), (125, 440), (90, 330), (185, 340))
    if PLAIN:                   # (258 us at rest: with keys held no other waits more than 15 % longer)
        limits = ((85, 360), (88, 385), (180, 370), (155, 297), (230, 297))
    for (keys, moving), (most, slow) in zip((((W,), True), ((A, D), True), ((W, A, S_, D), True),
                                             ((W,), False), ((W, A, S_, D), False)), limits):
        g, scan, settle = rate(keys, moving)
        ok(max(g.values()) <= most and scan <= slow and settle >= 16,
           f"{len(keys)} key(s) {'moving' if moving else 'held'}: each read every {min(g.values()):.0f}..{max(g.values()):.0f} us, "
           f"the others every {scan:.0f}, no settle under {settle:.1f}")
    kb.play = None
    for keys in ((W,), (A, D), (W, A, S_, D), (W, A, S_, D, 0, 40, 41, 42)):
        kb.press = {k: 0.3 + 0.07 * i for i, k in enumerate(keys)}
        kb.run_us(40_000)
        want = expect(kb)
        ok(near(kb) and all(abs(filtered(kb, k) - want[k]) <= 2 for k in keys),
           f"{len(keys)} keys on {len({addr[k] for k in keys})} addresses: every live reading is its own key's")
    kb.press = {}
    kb.run_us(100_000)
    ok(kb.u8(S["sa_live_set"] + 6) == 0, "all let go: the plain scan again")
    # The switch, kept over a power cycle
    r = kb.ask(0xDE, 22, 0)
    ok(r[1] == 0 and r[2] == 1 and r[3] == 1, "op 22: on")
    ok(kb.ask(0xDE, 22, 2)[0] == 0xFF and kb.ask(0xDE, 22, 1, 2)[0] == 0xFF, "op 22: nonsense is refused")
    r = kb.ask(0xDE, 22, 1, 0)
    ok(r[1] == 0 and r[2] == 0, "op 22: turned off")
    g, scan, _ = rate((W,), True)
    ok((240 < g[W] < 280 and scan < 280) if PLAIN else (200 < g[W] < 240 and scan < 240), f"off: the key is read once a scan ({g[W]:.0f} us)")
    again = Chain(kb.flash(), kb.bpr())
    ok(again.ask(0xDE, 22, 0)[2] == 0, "and off after a power cycle")
    kb.ask(0xDE, 22, 1, 1)
    rate((W,), True)
    kb.run_us(50_000)           # (the finger leaves first)
    ok(presses(kb, W) and presses(kb, A) and kb.u8(S["sa_chain_fails"]) == 0, "keys work with it on again")
    # The chain dies and comes back with live keys on
    kb.press = {W: 0.8}
    kb.run_us(20_000)
    kb.fault = "dma"
    t = kb.cyc
    while kb.chain_on() and kb.cyc - t < 200_000 * US:
        kb.one()
    kb.fault = ""
    kb.run_us(40_000)
    kb.reads = {}
    kb.run_us(20_000)
    g = gaps(kb.reads[W])
    kb.reads = None
    ok(kb.chain_on() and sum(g) / len(g) < (160 if PLAIN else 90) and near(kb), "a chain that died with a live key starts again with it")
    # The main loop away while a key is live
    for _ in range(3):
        kb.call("crc32_compute", 0x08010000, 60000, 0)
    kb.run_us(3000)
    ok(near(kb) and abs(filtered(kb, W) - expect(kb)[W]) <= 2, "the main loop away for some scans: the newest live reading counts")


def check_behind():
    kb = board()
    # The main loop away for several scans, over and over, a key going down
    kb.press = {W: 0.9}
    # (Two columns: the one being read at that moment waits for the next pass)
    seq = [kb.r32(S["sa_col_seq"] + i) for i in (0, 4)]
    for _ in range(9 if PLAIN else 3):
        kb.call("crc32_compute", 0x08010000, 60000, 0)
    kb.one()
    d = max(kb.r32(S["sa_col_seq"] + i) - q for i, q in zip((0, 4), seq))
    ok(d >= 3 and near(kb), f"main loop {d} scans behind: it gets the newest readings")
    kb.run_us(2000)
    kb.reports_t.clear()
    for i in range(12):
        kb.press = {A: 0.9 if i % 6 < 3 else 0.0}
        kb.call("crc32_compute", 0x08010000, 60000, 0)
        kb.run_us(2500)
    ok(len(kb.reports_t) >= 4 and kb.u8(S["sa_chain_fails"]) == 0, f"and keys still come through ({len(kb.reports_t)} reports)")
    # A flash page erase: the CPU stands still for 40 ms
    kb.stall = 40_000
    kb.settles.clear()
    t = kb.cyc
    r = kb.ask(0xDE, 21, 1, 25, 0)
    kb.call("flash_erase", (S["WL_BASE_ADDRESS"] & 0xFFFFFF if PLAIN else 0x3B000) // 2048)
    ok((kb.cyc - t) / US > 40_000, "a flash page erase holds the CPU for 40 ms")
    kb.stall = 0
    kb.run_us(10_000)
    kb.press = {D: 0.9}
    kb.run_us(3_000)
    ok(r[1] == 0 and kb.chain_on() and kb.u8(S["sa_chain_fails"]) == 0 and near(kb),
       "the chain goes on after it, no failure counted")
    ok(min(s for _a, s in kb.settles) >= 16, "no settle was cut short")
    ok(presses(kb, W), "keys work")
    # Interrupts off for a while (soul's own critical sections)
    kb.settles.clear()
    for _ in range(20):
        kb.uc.reg_write(UC_ARM_REG_PRIMASK, 1)
        kb.call("crc32_compute", 0x08010000, 300, 0)
        kb.uc.reg_write(UC_ARM_REG_PRIMASK, 0)
        kb.one()
    ok(min(s for _a, s in kb.settles) >= 25 and near(kb), "interrupts off now and then: settles only get longer")


def check_calibration():
    kb = board()
    kb.press = {}
    kb.fast, kb.ms_base = 10, None
    f0 = kb.r32(S["sa_frames"])
    kb.call("matrix_recalibrate", 0)
    f = kb.r32(S["sa_frames"]) - f0
    kb.fast, kb.ms_base = 1, None
    size = DATA["key_matrix"][1] // 110
    rest = [struct.unpack("<H", bytes(kb.uc.mem_read(S["key_matrix"] + size * k + 2, 2)))[0] for k in range(NK)]
    ok(f > 150 and kb.chain_on(), f"a recalibration sees only new scans ({f} in its 50 ms here, 500 ms on the board)")
    ok(all(abs(a - b) <= 2 for a, b in zip(rest, expect(kb))), "and finds every key's rest")
    ok(presses(kb, S_), "keys work after it")
    r = kb.ask(0xD8)
    rate = r[42] | r[43] << 8
    ok((3800 < rate < 3950 if PLAIN else 4300 < rate < 4600) and r[29] == 2, f"INFO tells the real scan rate ({rate} a second)")


def check_forget():
    kb = board()
    kb.run_us(700)
    r = kb.ask(0xDF, 3)
    n = kb.isrs
    ram, size = DATA["sa_ram"]
    kb.uc.mem_write(ram, b"\xA5" * size)
    vals = S["sa_order_val"]
    before = bytes(kb.uc.mem_read(vals, 2 * NK))
    kb.run_us(3000)
    ok(r[1] == 0 and kb.state() == 0 and not kb.irq_on and kb.isrs == n, "the wiring forgotten: the chain has stopped")
    ok(bytes(kb.uc.mem_read(ram, size)) == b"\xA5" * size and bytes(kb.uc.mem_read(vals, 2 * NK)) == before,
       "nothing writes into the finder's memory any more")
    kb.uc.mem_write(ram, bytes(size))
    r = kb.ask(0xDB, 2, 4, 9, 0)
    ok(r[0] == 0xDB and near_adc(kb, r), "the finder's own ADC readings work after it")
    r = kb.ask(0xDE, 20, 0)
    ok(r[1] == 1, "nothing to learn without a wiring")


def near_adc(kb, r):
    addr = kb.shadow.get(GPIOB_ODT, 0) >> 3 & 7
    want = [kb._target(addr, ch, kb.cyc) for ch in (9, 0)]
    got = [r[1 + 4 * i] | r[2 + 4 * i] << 8 for i in range(2)]
    return all(abs(a - b) <= 2 for a, b in zip(want, got))


LEARN = ("off", "learns", "checks", "used", "unclear")


def learn(kb, ms=8000, still=False):
    """Runs on until the settle is learnt (op 20). The 500 ms a key must be
    still for are cut short, and so are the scans between two tests (the
    count of scans jumps: a test every pass)"""
    lim = kb.cyc + ms * 1000 * US
    shots, r = 0, kb.ask(0xDE, 20, 0)
    # (Faster, and the firmware takes a slow board's scan for stuck)
    still_for = 30 if r[6] | r[7] << 8 > 100 else 100
    while kb.cyc < lim:
        kb.fast, kb.ms_base = 1 if shots > 1 else still_for, None
        end = kb.cyc + (20_000 if shots > 1 else 6000) * US
        while kb.cyc < end:
            kb.one()
            kb.w32(S["sa_frames"], kb.r32(S["sa_frames"]) + 3)
        kb.fast, kb.ms_base = 1, None
        r = kb.ask(0xDE, 20, 0)
        shots = r[18] | r[19] << 8
        if "progress" in _opts:
            print(f"  {kb.cyc / US / 1e6:.2f} s", dict(state=LEARN[r[2]], proved=r[10] | r[11] << 8,
                  testing=r[16] | r[17] << 8, shots=shots), flush=True)
        if LEARN[r[2]] not in ("learns", "checks"):
            break
    return dict(state=LEARN[r[2]], settle=r[4] | r[5] << 8, own=r[6] | r[7] << 8, proved=r[10] | r[11] << 8,
                worst=r[12] / 100, info=r[14], testing=r[16] | r[17] << 8, on=r[13])


def learnt_off(kb):
    """No measuring between the scans (op 20; it was something else before)"""
    if "matrix_still" in S:
        assert kb.ask(0xDE, 20, 1, 0)[2] == 0


def least(tau, share=0.006):
    """The model: time until this share of a step is left"""
    return -tau * math.log(share)


def check_learn():
    for tau, noise in ((1.2, 0.4), (1.8, 0.3)):
        kb = board(tau=tau, noise=noise)
        t = kb.cyc
        r = learn(kb, ms=20_000)
        took = (kb.cyc - t) / US / 1e6
        want = max(8, r["proved"] + r["proved"] // 4 + 1)
        ok(r["state"] == "used" and least(tau) - 1.2 <= r["proved"] < 16 and r["settle"] == min(want, 16),
           f"tau {tau} us: proved {r['proved']} us ({least(tau):.1f} in the model), plays {r['settle']} instead of "
           f"{r['own']}, {r['worst']} % of a step left at most, {took:.1f} s of the board's time")
        kb.settles.clear()
        n, t = kb.r32(S["sa_frames"]), kb.cyc
        kb.press = {k: (k * 7 % 11) / 11 for k in range(NK)}
        kb.run_us(4000)
        lo = min(s for _a, s in kb.settles)
        off = max(abs(a - b) for a, b in zip(kb.values(), expect(kb)))
        ok(r["settle"] <= lo < r["settle"] + 0.5 and off <= 3 + 3 * noise,
           f"  and it is what it plays with: {lo:.2f} us, keys at every depth read within {off} counts")
        kb.press = {}
        if tau == 1.2:
            again = Chain(kb.flash(), kb.bpr(), tau=tau, noise=noise)
            r2 = again.ask(0xDE, 20, 0)
            ok(LEARN[r2[2]] == "checks" and r2[4] == r["settle"], "  kept over a power cycle, checked again")
            r2 = learn(again)
            ok(r2["state"] == "used" and r2["settle"] == r["settle"], "  and passes")
            # Another keyboard's settings (or a board that got slower): found out
            again = Chain(kb.flash(), kb.bpr(), tau=3.0, noise=noise)
            r2 = learn(again, ms=1200)
            ok(r2["info"] >= 1 and (r2["settle"] == 16), f"  a board that is slower than its saved settle: back to {r2['settle']} us")
            # Turned off and on, forgotten
            r3 = kb.ask(0xDE, 20, 1, 0)
            ok(LEARN[r3[2]] == "off" and r3[4] == 16 and r3[13] == 0, "op 20: turned off, the default again")
            r3 = kb.ask(0xDE, 20, 1, 1)
            ok(LEARN[r3[2]] == "checks" and r3[4] == r["settle"], "op 20: on, the learnt one again")
            r3 = kb.ask(0xDE, 20, 2)
            ok(LEARN[r3[2]] == "learns" and r3[4] == 16, "op 20: forget")
            ok(kb.ask(0xDE, 20, 3)[0] == 0xFF and kb.ask(0xDE, 20, 1, 2)[0] == 0xFF, "op 20: nonsense is refused")
    kb = board()
    kb.ask(0xDE, 20, 1, 0)
    for v, want in ((5, 2), (61, 2), (12, 3), (15, 3), (16, 0), (20, 0), (30, 0), (0, 0)):
        r = kb.ask(0xDE, 21, 1, v, 0)
        kb.run_us(800)
        ok(r[1] == want, f"settle {v} with nothing proved: answer {r[1]}")
    # Fingers moving all the time: nothing is measured
    kb.ask(0xDE, 20, 1, 1)
    kb.play = lambda k, t: 0.5 + 0.5 * math.sin(t / 900 + k)
    kb.run_us(700_000)
    r = kb.ask(0xDE, 20, 0)
    ok(LEARN[r[2]] == "learns" and r[18] | r[19] << 8 == 0, "every key moving: no test in the way")
    kb.play = None
    ok(kb.shadow.get(ADC1 + 0x304, 0) >> 16 & 15 == 6, "the ADC runs at 216 / 8 = 27 MHz (its reset clears that, limit 28)")
    kb.press = {}
    kb.run_us(1500)
    ok(near(kb) and presses(kb, W), "keys work after it")


def main():
    only = _argv[_argv.index("--only") + 1].split(",") if "--only" in _argv else None
    if "--finger" in _argv:
        down, up = finger(int(_opts.get("seed", 1)), int(_opts.get("n", 2)), mm_s=float(_opts.get("mm", 150)))
        print(json.dumps(dict(down=down, up=up)))
        return
    if "--play" in _argv:
        kb, rep = played(noise=0)
        Path(_argv[_argv.index("--play") + 1]).write_text(json.dumps(dict(chain=kb.chain_on(), reports=rep)))
        print(f"chain {kb.chain_on()}, {len(rep)} reports")
        return
    if "--speed" in _argv:
        for tag, moving in (("idle", False), ("wasd", True)):
            kb = board()
            kb.play = None
            learnt_off(kb)
            if "own" in _opts:
                use_settle(kb)
            if moving:
                kb.play = lambda k, t: (lambda ph: ph / 30 if ph < 30 else (60 - ph) / 30)(
                    (t / 1000 + 15 * (W, A, S_, D).index(k)) % 60) if k in (W, A, S_, D) else 0.0
            kb.run_us(20_000)
            n, t, i0, passes, longest = kb.r32(S["sa_frames"]), kb.cyc, kb.isr_cyc, 0, 0
            i1, kb.reads = kb.isrs, {}
            while kb.cyc - t < 100_000 * US:
                t1 = kb.cyc
                kb.one()
                passes += 1
                longest = max(longest, kb.cyc - t1)
            us = (kb.cyc - t) / US
            scans = kb.r32(S["sa_frames"]) - n
            print(f"{tag}: {us / scans:.1f} us a scan, {1e6 * scans / us:,.0f} scans a second, "
                  f"{NK * 1e6 * scans / us:,.0f} key readings a second; interrupt {(kb.isr_cyc - i0) / US / (kb.isrs - i1):.2f} us "
                  f"an address; main loop {us / passes:.1f} us a pass, longest {longest / US:.0f} us (CPI {RUN_CPI})")
            for k in (W, A, S_, D) if moving else ():
                g = gaps(kb.reads[k])
                print(f"  key {k}: read every {sum(g) / len(g):.0f} us on average, half the time within "
                      f"{sorted(g)[len(g) // 2]:.0f}, 95% {sorted(g)[len(g) * 95 // 100]:.0f}, longest {max(g):.0f}")
        return
    ok(HAS_CHAIN, "the build has the chain")
    for name, fn in (("faults", check_faults), ("timing", check_timing), ("live", check_live), ("behind", check_behind),
                     ("calibration", check_calibration), ("forget", check_forget), ("learn", check_learn)):
        if only is None or name in only:
            fn()
    print(f"\n{checks - fails} of {checks} checks passed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
