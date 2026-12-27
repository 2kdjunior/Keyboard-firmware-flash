"""From a moving key's reading to the PC with the scan that runs by itself and
the real USB code (Unicorn): when does the host fetch, what is ready then?

    python usb_chain_emu.py build/soul-at32-ml2/firmware.elf [phase=6] [ppm=50]
        [jitter=0.5] [seconds=0.1] [keys=1] [hold=0] [lights=1] [asks=2] [khz=8] [cpi=1.25] [seed=1]
        [--json out]
    python usb_chain_emu.py ELF --phases [seconds=]   # over four phases, drift both ways
    python usb_chain_emu.py ELF --check [hold=1]      # fails when it is clearly slower than in round 9 (1 minute)

usb_latency_emu.py plays the blocking walk, one scan a pass, and TinyUSB's
part. Here the chain runs (chain_emu.py: timer, ADC, DMA and its interrupt)
and so do TinyUSB, its interrupt (below the chain's) and the USB core's
registers (as in lanes_emu.py). The host starts a microframe every 125 us (ppm
off the keyboard's clock) and asks the keyboard's endpoint `phase` us after it,
give or take `jitter` (evenly). An endpoint with nothing in its FIFO answers
NAK and is asked again a microframe later. The firmware is told nothing.

lights=1: the board's 65 lights with an effect and their chip. asks=2: the
program is open and asks something every 2 ms (its status and list commands in
turn). A key goes up and down steadily, so it is read live. Measured:
  reading -> armed   the last conversion of the reading that changed the key,
                     to its report being in the FIFO
  armed -> fetched   to the host's question that took it
  last usable reading
                     the last reading that could still make a fetch: how old it
                     is by then. (Every live reading counts, changed or not: when
                     the main loop had worked on it, plus what a report takes from
                     there)
  a change -> PC     a change of the (filtered) key at ANY moment, evenly
                     spread: how long until the host has it. The one number
                     that counts: readings that only come at a better moment do
                     not make "armed -> fetched" shorter for free, a change
                     then waits for them instead.
"""
import sys
from pathlib import Path

_uh = Path(__file__).resolve().parent
_us = (_uh / "chain_emu.py").read_text()
exec(compile(_us[: _us.rindex("\ndef main():")], str(_uh / "chain_emu.py"), "exec"))

B = 0x40040000                      # OTGHS
GINTSTS, GINTMSK, DSTS = B + 0x14, B + 0x18, B + 0x808
DAINT, DIEPEMPMSK = B + 0x818, B + 0x834
KB_EP = 1
SOF, USBRST, ENUMDNE, IEPINT = 1 << 3, 1 << 12, 1 << 13, 1 << 18
XFRC, TXFE, NEEDS = 1, 1 << 7, 40   # (NEEDS: only a guess until a report is seen)
USB_ISER, USB_ICER, USB_BIT = 0xE000E108, 0xE000E188, 13
TAKE = 1.6                          # us from the host's question to "transfer complete"
RING = "sa_live_tail" in S


def epin(ep, reg):
    return B + 0x900 + 0x20 * ep + reg


class UsbChain(Chain):
    """The chain's board with a USB host on it"""

    def __init__(self, *a, phase=6.0, ppm=0.0, jitter=0.0, seed=1, khz=8, **kw):
        self.slower = {8: 0, 4: 1, 2: 2, 1: 3}[khz]
        self.phase, self.uf, self.jit = phase * US, 125 * US * (1 + ppm * 1e-6), jitter * US
        self.hrng = random.Random(seed)
        self.usb_on = self.usb_pend = False
        self.stack = []
        self.intr, self.fifo, self.bus, self.sof = {}, {}, 0, False
        self.uframe, self.host = 0, False
        self.fetches, self.arms, self.got = [], [], []
        self.live_in = []           # when each live visit's last conversion was in
        self.live_at = []           # ... and its address
        self.usb_isrs = self.usb_cyc = 0
        self.asked = []             # (cycle, endpoint) of the program's own reports
        super().__init__(*a, **kw)

    # ---- interrupts: the chain's (12) over USB's (77) ----------------------
    def _count(self, uc, a, s, d):
        self.hot[a] = self.hot.get(a, 0) + 1
        self.cyc_f += RUN_CPI
        n = int(self.cyc_f)
        self.cyc += n
        self.cyc_f -= n
        if self.in_isr == 1:
            self.isr_cyc += n
        elif self.in_isr == 2:
            self.usb_cyc += n
        if self.events and self.events[0][0] <= self.cyc:
            self._events()
        chain = self.irq_pend and self.irq_on and self.in_isr != 1
        if (chain or (self.usb_pend and self.usb_on and not self.in_isr)) and a not in NO_IRQ and a not in self.quiet \
                and not uc.reg_read(UC_ARM_REG_PRIMASK) & 1:
            self._enter(a, 1 if chain else 2)

    def _enter(self, a, which):
        uc = self.uc
        sp = uc.reg_read(UC_ARM_REG_SP)
        self.stack.append(([uc.reg_read(r) for r in REGS], sp, uc.reg_read(UC_ARM_REG_XPSR), a, self.in_isr))
        self.in_isr = which
        self.cyc += 12
        if which == 1:
            self.irq_pend = False
            self.isrs += 1
            self.isr_cyc += 24
        else:
            self.usb_pend = False
            self.usb_isrs += 1
        uc.reg_write(UC_ARM_REG_SP, (sp - 0x40) & ~7)
        uc.reg_write(UC_ARM_REG_LR, self.magic | 1)
        uc.reg_write(UC_ARM_REG_PC, S["DMA1_Channel2_IRQHandler" if which == 1 else "OTGHS_IRQHandler"] | 1)

    def _isr_end(self, uc, a, s, d):
        was = self.in_isr
        regs, sp, xpsr, pc, self.in_isr = self.stack.pop()
        for r, v in zip(REGS, regs):
            uc.reg_write(r, v)
        uc.reg_write(UC_ARM_REG_SP, sp)
        uc.reg_write(UC_ARM_REG_XPSR, xpsr)
        uc.reg_write(UC_ARM_REG_PC, pc | 1)
        self.cyc += 12
        if was == 1 and self.sts & 0x20:
            self.irq_pend = True
        self._usb_line()

    def _spin(self, uc, a, s, d):
        # Nothing new: on to a little before the next thing (the loop is
        # somewhere in its pass when it comes, not always at the same place)
        if self.taken_at == (self.isrs, self.usb_isrs) and self.events and not self.irq_pend and not self.usb_pend \
                and not self.in_isr:
            self.cyc = max(self.cyc, self.events[0][0] - self.hrng.randrange(0, 7 * US))
        self.taken_at = (self.isrs, self.usb_isrs)

    real = False

    def _skip(self, uc, a, s, d):
        if not self.real or a == S["sa_hw_delay_us"] & ~1:
            super()._skip(uc, a, s, d)

    # ---- the USB core ------------------------------------------------------
    def _usb_line(self):
        if self.gintsts() & self.shadow.get(GINTMSK, 0):
            self.usb_pend = True

    def gintsts(self):
        return self.bus | (SOF if self.sof else 0) | (IEPINT if self.daint() else 0)

    def diepint(self, e):
        v = self.intr.get(e, 0)
        return v | TXFE if self.shadow.get(DIEPEMPMSK, 0) >> e & 1 else v

    def daint(self):
        return sum(1 << e for e in range(8) if self.diepint(e))

    def _rd(self, off, sz, base):
        a = base + off & ~3
        v = None
        if a == DMA1 and self.irq_on:
            v = self.sts            # (the lights ask; nobody waits for the chain)
        elif a == 0x40003C08:
            v = 2                   # SPI3: all sent
        elif B <= a < B + 0x1000:
            if a == GINTSTS:
                v = self.gintsts()
            elif a == DAINT:
                v = self.daint()
            elif a == DSTS:
                v = (self.uframe & 0x3FFF) << 8
            elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 8:
                v = self.diepint((a - B - 0x900) >> 5)
            elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 0x18:
                v = 256             # DTXFSTS: room for everything
            elif a == B + 0x40:
                v = 0x4F542000
            elif a == B + 0x48:
                v = 1 << 6 | 7 << 10
        if v is None:
            return super()._rd(off, sz, base)
        return (v >> (8 * (off & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, off, sz, v, base):
        a = base + off & ~3
        if not B <= a < B + 0x9000:
            if a == USB_ISER and v >> USB_BIT & 1:
                self.usb_on = True
                self._usb_line()
                return
            if a == USB_ICER and v >> USB_BIT & 1:
                self.usb_on = False
                return
            super()._wr(off, sz, v, base)
            if a == DMA1 + 8 and self.shadow[a] & 1 and self.real:
                # The lights' message: a byte takes 1.2 us (SPI3 at 6.75 MHz)
                self.at(self.cyc + (self.shadow.get(DMA1 + 0xC, 0) & 0xFFFF) * 1.2 * US, "led")
            return
        if a == GINTSTS:
            self.bus &= ~v
            if v & SOF:
                self.sof = False
        elif B + 0x900 <= a < B + 0xA00 and a & 0x1F == 8:
            e = (a - B - 0x900) >> 5
            self.intr[e] = self.intr.get(e, 0) & ~v
        elif B + 0x1000 <= a < B + 0x9000:
            e = (a - B >> 12) - 1
            self.fifo[e] = self.fifo.get(e, b"") + v.to_bytes(sz, "little")
            if self.armed(e) and len(self.fifo[e]) >= self.shadow.get(epin(e, 0x10), 0) & 0x7FFFF:
                self.full(e)
        else:
            Keyboard._wr(self, off, sz, v, base)
            if a in (GINTMSK, DIEPEMPMSK):
                self._usb_line()

    def armed(self, ep):
        return bool(self.shadow.get(epin(ep, 0), 0) >> 31 & 1)

    def full(self, ep):
        """The whole report is in the FIFO: the next question gets it"""
        if ep == KB_EP and self.host:
            t = self.r32(S["sa_live_tail"]) - self.tail0 - 1 if RING else -1
            self.arms.append((self.cyc, self.live_in[t] if 0 <= t < len(self.live_in) else None,
                              self.worked[-1] if self.worked and self.worked[-1][0] == t else None))

    def loaded(self, ep):
        return self.armed(ep) and len(self.fifo.get(ep, b"")) >= self.shadow.get(epin(ep, 0x10), 0) & 0x7FFFF

    def _events(self):
        # (chain_emu's own kinds, and the host's)
        while self.events and self.events[0][0] <= self.cyc:
            t, kind, data = self.events[0]
            if kind == "led":
                self.events.pop(0)
                self.sts |= 3
                continue
            if kind not in ("sof", "ask", "done"):
                now, self.cyc = self.cyc, t
                rest, self.events = self.events[1:], self.events[:1]
                super()._events()
                self.cyc = now
                self.events += rest
                self.events.sort(key=lambda e: e[0])
                continue
            self.events.pop(0)
            if kind == "sof":
                self.uframe += 1
                self.sof = True
                self.usof = self.usof + self.uf
                self.at(self.usof + self.uf, "sof")
                if not self.uframe & ((1 << self.slower) - 1):
                    self.at(self.usof + self.phase + self.hrng.uniform(-self.jit, self.jit), "ask")
            elif kind == "ask":
                self.fetches.append(t)
                for e in (KB_EP, 3, *([5] if self.lanes else ())):
                    if self.loaded(e):
                        self.got.append((t, e, self.fifo.pop(e)))
                        self.at(t + TAKE * US, "done", e)
            elif kind == "done":
                self.shadow[epin(data, 0)] &= ~(1 << 31)
                self.intr[data] = self.intr.get(data, 0) | XFRC
            self._usb_line()

    lanes = False

    def _dma(self, paddr):
        n0 = self.sts & 0x20
        super()._dma(paddr)
        if self.sts & 0x20 and not n0 and not self._own_place():
            self.live_in.append(self.cyc)
            self.live_at.append(self.addr())

    def _own_place(self):
        a, n = S["sa_order_val"], 220
        return a <= self.shadow.get(D_MA, 0) < a + n

    def plug(self):
        """tud_init, a bus reset at high speed, SET_CONFIGURATION, then the
        host asks every microframe"""
        uc = self.uc
        # (the saved options: high_polling_rate_enabled and poll_slower)
        uc.mem_write(self.r32(S["eeconfig"]) + 230, struct.pack("<H", 4 | self.slower << 12))
        self.real = True            # (TinyUSB answers for itself from here on)
        # (A build that finds its port at start-up, soul-at32-ry: it found the
        # high-speed one)
        if "board_rhport" in S:
            uc.mem_write(S["otg_global"], struct.pack("<I", B))
            uc.mem_write(S["board_rhport"], b"\1")
        scratch = S["staged_buffer"]
        uc.mem_write(scratch, bytes([1, 2, 0, 0]))
        self.call("tud_rhport_init", 1, scratch)
        self.bus = USBRST | ENUMDNE
        self.call("OTGHS_IRQHandler")
        self.call("tud_task_ext", 0, 0)
        uc.mem_write(scratch, bytes([1, 6, 0, 0, 0, 9, 1, 0, 0, 0, 0, 0]))
        self.call("dcd_event_handler", scratch, 0)
        self.call("tud_task_ext", 0, 0)
        for e in range(8):          # (the status stage, the first empty reports)
            if self.armed(e):
                self.shadow[epin(e, 0)] &= ~(1 << 31)
                self.fifo.pop(e, None)
                self.intr[e] = XFRC
        self.call("OTGHS_IRQHandler")
        self.call("tud_task_ext", 0, 0)
        assert self.call("tud_mounted") & 1
        self.tail0 = self.tail = self.r32(S["sa_live_tail"]) if RING else 0
        self.worked = []            # (live reading, when the matrix was through with it)
        uc.hook_add(UC_HOOK_CODE, self._worked, begin=S["layout_column_task"] & ~1, end=S["layout_column_task"] & ~1)
        self.live_in.clear(), self.live_at.clear()
        self.usof, self.host = float(self.cyc), True
        self.at(self.usof + self.uf, "sof")

    def _worked(self, uc, a, s, d):
        t = self.r32(S["sa_live_tail"])
        if t != self.tail:
            self.tail = t
            self.worked.append((t - self.tail0 - 1, self.cyc))

    def one(self):
        self._ms()
        if self.host:
            for name in ("board_task", "tud_task_ext"):
                self.call(name)
            for name in ("hid_task", "command_task", "analog_task", "matrix_scan", "layout_task", "xinput_task",
                         "main_settings_task"):
                if name in S or name != "xinput_task":
                    self.call(name)
        else:
            super().one()


def light_page():
    """The MAD Light 60 HE's lights (app/at32maps.mjs): 65 behind an AW20216S"""
    b = bytearray(b"SLIT" + bytes([1, 44, 41, 5, 4, 65, 210]) + bytes(range(61)) + bytes([255] * 49)
                  + b"".join(bytes([i % 14 * 16, i // 14 * 14]) for i in range(65)) + bytes(2 * 63) + bytes(128))
    b += struct.pack("<I", fnv1a(b))
    c = b"SLCH" + bytes([1, 40, 42, 255, 80, 200, 0, 0])
    c += b"".join(bytes([3 * i + 2, 3 * i + 1, 3 * i]) for i in range(65)) + bytes(3 * 63)
    return bytes(b) + c + struct.pack("<I", fnv1a(c))


def usb_board(lights=False, effect=None, **kw):
    board()                         # (makes _flash)
    flash, bpr = _flash
    if lights:
        flash = bytearray(flash)
        page = light_page()
        flash[S["_sl_page"] - FLASH:S["_sl_page"] - FLASH + len(page)] = page
    return UsbChain(flash, bpr, **kw)


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(len(v) * p))]


def show_us(name, v):
    print(f"  {name:22s} mean {sum(v) / len(v):6.1f}   median {pct(v, .5):6.1f}   95 % {pct(v, .95):6.1f}   "
          f"worst {max(v):6.1f} us   ({len(v)})")
    return dict(mean=sum(v) / len(v), median=pct(v, .5), p95=pct(v, .95), worst=max(v), n=len(v))


def change_to_pc(ins, due, fetches, step=1.0):
    """A change at any moment (every `step` us) to the fetch that brings it:
    the first reading after it, that reading's work, the first fetch then"""
    out, i, j, t = [], 0, 0, ins[0]
    end = fetches[-1] - 300
    while t < end:
        while i < len(ins) and ins[i] < t:
            i += 1
        if i == len(ins) or due[i] > end:
            break
        while fetches[j] < due[i]:
            j += 1
        out.append(fetches[j] - t)
        t += step
    return out


# What the program asks while it is open (B3 status, C0 travel, D8 how it is
# doing, DE wiring, ...), none of them writes
ASKS = [bytes(x) for x in ([0xB3], [0xD8], [0xC0], [0xCA, 0], [0xD6, 0, 0], [0xDE, 22, 0], [0xC4, 0], [0xD8, 13], [0xB5])]


def asker(every_ms):
    at = [0, 0]

    def during(kb):
        if kb.cyc >= at[0]:
            at[0] = kb.cyc + every_ms * 1000 * US
            kb.uc.mem_write(S["staged_buffer"], ASKS[at[1] % len(ASKS)].ljust(64, b"\0"))
            kb.call("command_enqueue", S["staged_buffer"], 64)
            at[1] += 1
    return during


def measure(seconds, keys=1, hold=0, quiet=False, setup=None, during=None, **kw):
    """`keys` move (the numbers are those of the first), `hold` more are down"""
    move, held = [D, W, A, S_][:keys], [W, S_, A][:hold]
    mine = KEYS[move[0]][2] >> 4
    t0 = [0.0]
    per = 11.7                      # ms down and up

    def travel(k, us):
        if k not in move:
            return 0.8 if k in held else 0.0
        ph = ((us - t0[0]) / 1000 / per + 0.37 * move.index(k)) % 1
        return 0.12 + 0.5 * (2 * ph if ph < 0.5 else 2 - 2 * ph)
    kb = usb_board(play=travel, noise=0.8, **kw)
    learnt_off(kb)
    if setup:
        setup(kb)
    kb.plug()
    kb.run_us(70_000 if kw.get("lights") else 30_000)   # (the lights' chip is set up once, 50 ms in)
    kb.arms.clear(), kb.fetches.clear(), kb.got.clear()
    n0, c0, f0, u0 = len(kb.worked), kb.cyc, kb.r32(S["sa_frames"]), kb.usb_cyc
    end = kb.cyc + seconds * 1e6 * US
    while kb.cyc < end:
        kb.one()
        if during:
            during(kb)
    us = lambda c: c / US  # noqa: E731
    fetches = [us(x) for x in kb.fetches]
    took = [us(t) for t, e, _d in kb.got if e == KB_EP]
    work, wait, tail = [], [], []
    for a, r, w in kb.arms:
        if r is None:
            continue
        t = [x for x in took if x >= us(a)]
        if t and us(a) - us(r) < 400:
            work.append(us(a) - us(r))
            wait.append(t[0] - us(a))
            if w:
                tail.append(us(a) - us(w[1]))
    rest = pct(tail, .5)            # the matrix through -> the report in the endpoint
    seen = [(us(kb.live_in[i]), us(t) + rest) for i, t in kb.worked[n0:]
            if i < len(kb.live_in) and kb.live_at[i] == mine]
    ins, due = [x for x, _d in seen], [d for _x, d in seen]
    span = (kb.cyc - c0) / US
    r = dict(scan=span / max(1, kb.r32(S["sa_frames"]) - f0), live=len(ins) * 1e6 / span,
             usb_irq=(kb.usb_cyc - u0) / US / (span / 1000))
    age, j = [], 0
    for f in fetches[2:]:
        while j + 1 < len(due) and due[j + 1] <= f:
            j += 1
        if due[j] <= f:
            age.append(f - ins[j])
    r["change"] = change_to_pc(ins, due, fetches)
    r["work"], r["wait"], r["age"] = work, wait, age
    r["kb"] = kb
    if not quiet:
        print(f"phase {kw.get('phase', 6)} us, {kw.get('ppm', 0)} ppm, jitter {kw.get('jitter', 0)} us, {keys} key(s) moving, {hold} held: "
              f"a scan {r['scan']:.0f} us, live visits {r['live']:.0f} a second")
        summary(r)
    return r


def summary(r):
    return {k: show_us(n, r[k]) for k, n in (("work", "reading -> armed"), ("wait", "armed -> fetched"),
                                             ("age", "last usable reading"), ("change", "a change -> PC"))}


# --check: one key at 340 mm/s, alone (or with another held: hold=1), 50 ms, us:
# (what, how, round 9, at most). Before round 9 a change took 108 (132) to the
# PC on average, and the last usable reading was 46 (70) old
CHECK = (("change", "mean", (90, 92), (99, 101)), ("change", "95 %", (147, 148), (162, 163)),
         ("age", "mean", (28, 29), (36, 40)), ("work", "mean", (18, 18), (26, 26)))


def check():
    held = int(_opts.get("hold", 0))
    r = measure(0.05, 1, hold=held, phase=6.0, ppm=50.0, jitter=0.5, seed=1)
    bad = 0
    for k, how, was, most in CHECK:
        v = r[k]
        got = sum(v) / len(v) if how == "mean" else pct(v, .95)
        fine = len(v) > 5 and got <= most[held]
        bad += not fine
        name = {"change": "a change -> PC", "age": "last usable reading", "work": "reading -> armed"}[k]
        print(f"{'ok  ' if fine else 'FAIL'} {name}, {how}: {got:.1f} us (round 9: {was[held]}, at most {most[held]})")
    fine = r["scan"] < 560
    print(f"{'ok  ' if fine else 'FAIL'} a scan meanwhile: {r['scan']:.0f} us (at most 560)")
    sys.exit(1 if bad or not fine else 0)


def usb_main():
    if "--check" in _argv:
        check()
    o = lambda k, d: type(d)(_opts.get(k, d))  # noqa: E731
    seconds, keys = o("seconds", 0.1), o("keys", 1)
    kw = dict(lights="lights" in _opts, hold=o("hold", 0), khz=o("khz", 8))
    if "asks" in _opts:
        kw["during"] = asker(o("asks", 2.0))
    if "--phases" in _argv:
        both = {}
        for i, ph in enumerate((3, 40, 75, 110)):
            r = measure(seconds, keys, quiet=True, phase=ph, ppm=(-60, 60)[i % 2], jitter=o("jitter", 0.5), seed=i, **kw)
            c = r["change"]
            print(f"  phase {ph:3d} us: a change -> PC mean {sum(c) / len(c):6.1f}, 95 % {pct(c, .95):6.1f}, "
                  f"last usable reading {sum(r['age']) / len(r['age']):5.1f} us old, "
                  f"a scan {r['scan']:.0f} us, {r['live']:.0f} live visits a second", flush=True)
            for k in ("work", "wait", "age", "change"):
                both.setdefault(k, []).extend(r[k])
        print("all phases:")
        out = summary(both)
    else:
        r = measure(seconds, keys, phase=o("phase", 6.0), ppm=o("ppm", 50.0), jitter=o("jitter", 0.5), seed=o("seed", 1), **kw)
        out = None
    if "--json" in _argv and out:
        Path(_argv[_argv.index("--json") + 1]).write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    usb_main()
