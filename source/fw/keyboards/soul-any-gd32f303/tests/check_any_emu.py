"""The movable Soul for GD32F303 in the emulator, at two start addresses it was
not linked for. python check_any_emu.py (after build.py -k soul-any-gd32f303)

The clock tree, the internal oscillators with their error and trim, a PC's
frames, the D+ line with its pull-up behind any pin, flash pages, pins and the
ADC are modelled; USB itself is not. Emulator only."""
import json
import struct
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))
import any_emu as E  # noqa: E402
from any_emu import REQ_ROM, RESCUE_MAGIC, VTOR, ok  # noqa: E402

RCU, FMC, BKP, FWD, GPIOA, ADC0, CTC, USBD = 0x40021000, 0x40022000, 0x40006C00, 0x40003000, 0x40010800, 0x40012400, 0x4000C800, 0x40005C00
CFG0, CFG1, RSTSCK, ADDCTL = RCU + 4, RCU + 0x2C, RCU + 0x24, RCU + 0xC0
TOP = 0x2000C000 - 4


class GD(E.Emu):
    FLASH_KB = 256
    RAM = [(0x20000000, 0xC000)]
    EXTRA = [(0x1FFFF7E0, struct.pack("<HH", 256, 0xFFFF) + b"\xff" * 4 + bytes(range(12))),
             (0x1FFFE000, struct.pack("<II", 0x20001000, 0x1FFFE101))]
    hx, irc48, irc8 = 0.0, 1.02, 1.005     # crystal Hz (0: none), oscillator errors
    pull, dm_host = (15, 1), True          # the pin that lifts D+ and its level, None: always up
    adc = staticmethod(lambda ch, e: 2048)

    def __init__(self, *a, **k):
        self.t = self.cyc = self.top = 0.0
        super().__init__(*a, **k)

    def f48(self):
        return 48e6 * self.irc48 * (1 + 0.0012 * ((self.shadow.get(CTC, 0x2000) >> 8 & 63) - 32))

    def pll(self):
        c = self.shadow.get(CFG0, 0)
        m = (c >> 18 & 15) | (c >> 27 & 1) << 4 | (c >> 30 & 1) << 5
        m += 2 if m <= 14 else 1
        if not c >> 16 & 1:
            f = 4e6 * self.irc8
        else:
            f = (self.f48() if self.shadow.get(CFG1, 0) >> 30 & 1 else self.hx) / (2 if c >> 17 & 1 else 1)
        return f * m

    def sysclk(self):
        return self.pll() if self.shadow.get(CFG0, 0) & 3 == 2 else 8e6 * self.irc8

    def usb(self):
        c = self.shadow.get(CFG0, 0)
        return self.pll() / [1.5, 1, 2.5, 2, 3, 3.5, 4, 4][(c >> 22 & 3) | (c >> 31) << 2]

    def spend(self, n):
        f = self.sysclk()
        self.top = max(self.top, f)
        self.cyc += n
        self.t += n / f

    def cycles(self):
        self.spend(30)
        return int(self.cyc) & 0xFFFFFFFF

    def flash_open(self):
        return self.shadow.get(FMC + 0x10, 0x80) & 0x81 == 1

    def level(self, g, p):
        """-> what the pin's own cell drives (1, 0) or pulls (0.6, 0.4), None: floating"""
        c = self.shadow.get(g + 4 * (p // 8), 0x44444444) >> 4 * (p % 8) & 15
        odr = self.shadow.get(g + 0xC, 0) >> p & 1
        if c & 3:
            return odr
        return (0.6 if odr else 0.4) if c == 8 else None

    def rd(self, a, v):
        self.spend(12)
        if a == RCU:
            return v & ~0x02020002 | (v & 1) << 1 | (1 << 17 if v >> 16 & 1 and self.hx else 0) | (v >> 24 & 1) << 25
        if a == CFG0:
            return v & ~0xC | (v & 3) << 2
        if a == ADDCTL:
            return v & ~(1 << 17) | (v >> 16 & 1) << 17
        if a == 0x40007004:
            return 0x34000
        if a == FMC + 0xC:
            return v & ~1
        if a == USBD + 0x48:
            return int(self.t * 1000) & 0x7FF
        if a in (USBD + 0x40,):
            return v
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF == 8:
            g, r = a & ~0x3FF, 0
            for p in range(16):
                lv = self.level(g, p)
                if g == GPIOA and p == 12 and lv not in (0, 1):
                    lv = 0
                    if self.pull is None:
                        lv = 1
                    elif isinstance(self.pull, tuple) and self.level(GPIOA + 0x400 * (self.pull[0] // 16), self.pull[0] % 16) == self.pull[1]:
                        lv = 1
                r |= (lv is not None and lv > 0.5) << p
            return r
        if a == ADC0:
            return v | 2
        if a == ADC0 + 0x4C:
            return self.adc(self.shadow.get(ADC0 + 0x34, 0) & 31, self)
        if a == ADC0 + 8:
            return v & ~0xC
        return v

    def wr(self, a, new, old):
        self.spend(12)
        if BKP <= a < BKP + 0x100:
            return new & 0xFFFF
        if a == FMC + 4:
            self.keys = (getattr(self, "keys", []) + [new])[-2:]
            if self.keys == [0x45670123, 0xCDEF89AB]:
                self.shadow[FMC + 0x10] = self.shadow.get(FMC + 0x10, 0x80) & ~0x80
        if a == FMC + 0x10 and new >> 6 & 1 and new & 2:
            if old & 0x80:
                self.log.append(("bad-write", 0))
            else:
                self.erase(self.shadow.get(FMC + 0x14, 0) & ~2047, 2048)
            new &= ~0x40
        if a == FMC + 0xC:
            new = old & ~new
        if a == RSTSCK and new >> 24 & 1:
            new = 0
        if GPIOA <= a < GPIOA + 0x1000 and a & 0x3FF in (0x10, 0x14):
            g = a & ~0x3FF
            o = self.shadow.get(g + 0xC, 0)
            self.shadow[g + 0xC] = (o | new & 0xFFFF) & ~(new >> 16 & ~new & 0xFFFF) if a & 0x3FF == 0x10 else o & ~new
            new = 0
        return new

    def keep(self):
        r = [self.shadow.get(BKP + 0x40 + 22 * 4 + 4 * i, 0) for i in range(10)]
        return [r[2 * i] | r[2 * i + 1] << 16 for i in range(5)]


info = json.loads((E.ROOT / "app/firmware/any" / E.names("gd32f303")[1]).read_text())
link, syms = int(info["app"], 16), E.symbols(E.ROOT / "build" / E.names("gd32f303")[0] / "firmware.elf")
tmp = Path(tempfile.mkdtemp())


def make(app, **o):
    a, img = E.build_at(tmp / "img.bin", chip="gd32f303", appOrigin=app, flashKB=256, ramKB=48, **o)
    if not a["ok"]:
        raise SystemExit(a["why"])
    return a, img


def start(app, img, regs=None, stop=("board_task",), ms=4000, **chip):
    e = GD(img, app, syms, link, len(img), regs={RSTSCK: 1 << 27, FMC + 0x10: 0x80, **(regs or {})})
    for k, v in chip.items():
        setattr(e, k, v)
    e.stop_at(*stop)
    e.boot(ms)
    return e


def again(failed=0, request=0, csr=0, tries=0):
    r = {RSTSCK: csr}
    for i, v in enumerate((RESCUE_MAGIC, failed, 5, request, 0x54525900 | tries if tries else 0)):
        r[BKP + 0x40 + 22 * 4 + 8 * i], r[BKP + 0x40 + 22 * 4 + 8 * i + 4] = v & 0xFFFF, v >> 16
    return r


good_usb = lambda e, by=0.0025: abs(e.usb() / 48e6 - 1) <= by and e.top <= 126e6  # noqa: E731
ramway = [{"kind": "ram", "addr": TOP, "value": 0x96969696}]
for app in (0x08004000, 0x0800A000):
    print(f"gd32f303, start address {app:#x}")
    ans, img = make(app, entry=ramway)
    pages, end = ans["pages"]["start"], ans["pages"]["end"]
    e = start(app, img)
    ok(e.stopped_at == "board_task", f"power-on reaches the main loop ({e.stopped_at} {e.error})")
    ok(e.shadow.get(VTOR) == app and e.boot_kept(), "own vector table; the maker's bootloader as it was")
    wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
    ok(wrote and all(pages <= x < end for x in wrote), "writes only its own pages")
    ok(not any(x[0] in ("bad-write", "over") for x in e.log), "every write into erased, unlocked flash")
    ok(e.keep()[:2] == [RESCUE_MAGIC, 1], "failed-start counter runs")
    ok(good_usb(e, 0.03), f"no crystal: IRC48M, USB clock {e.usb() / 1e6:.2f} MHz before the PC is there")

    f = E.Finder(e, TOP + 4 - 0x400)
    r, out, h = f.ask(0xD8)
    ok(h and r and out[2] == 0 and out[21] == 0x41 and out[3] == 1, f"finder: no wiring yet, port {out[3]}, finder v{out[22]}")
    ok(struct.unpack_from("<H", out, 7)[0] == 256, "finder: 256 KB of flash")
    r, out, h = f.ask(0xD9, 3, 0, 1, 13)
    ok(E.SMALL and not r or h and r and out[1] == 3 and out[4] == 0x80, "finder: looks at pins, leaves the debug pads alone")
    e.adc = lambda ch, _: 1000 + ch * 10
    r, out, h = f.ask(0xDB, 2, 4, 0, 15)
    ok(E.SMALL and not r or h and r and struct.unpack_from("<H", out, 1)[0] == 1000 and struct.unpack_from("<H", out, 5)[0] == 1150, "finder: reads the ADC")
    good, a = True, TOP + 4 - 0xC00
    e.uc.reg_write(E.UC_ARM_REG_SP, a - 16)
    for i in range(0 if E.SMALL else 4):
        e.uc.mem_write(a, bytes([i + 1]) * 880)
        good &= e.call("sa_hw_page_write" if i % 2 else "sa_hw_wire_write", a, 880) & 1 == 1
        good &= e.mem(e.call("sa_hw_page" if i % 2 else "sa_hw_wire_page"), 880) == bytes([i + 1]) * 880
    good &= E.SMALL or e.mem(e.call("sa_hw_wire_page"), 4) == b"\3\3\3\3"
    wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
    ok(good and all(pages <= x < end for x in wrote) and not any(x[0] == "over" for x in e.log), "wiring blocks saved and read back")

    # The PC's frames trim the oscillator
    for err in (1.03, 0.975):
        x = start(app, img, irc48=err)
        x.uc.mem_write(x.syms["_usbd_dev"], b"\1\0")
        x.uc.reg_write(E.UC_ARM_REG_SP, a - 16)
        n = 0
        while abs(x.usb() / 48e6 - 1) > 0.0015 and n < 400:
            x.call("gd_trim", ms=30) if "gd_trim" in x.syms else x.call("board_task", ms=30)
            x.t += 0.0005 + 0.0002 * (n % 3)
            x.cyc += (0.0005 + 0.0002 * (n % 3)) * x.sysclk()
            if n % 2:
                x.tick()
            n += 1
        t0 = x.t
        ok(good_usb(x, 0.0015) and n < 400, f"oscillator {100 * err - 100:+.1f} %: {x.usb() / 48e4 - 100:+.2f} % after {t0 * 1000:.0f} ms, {n} rounds")
    # The crystal, from the bootloader's clock settings
    for mhz, c, c1 in ((8, 1 << 16 | (15 - 2) << 18 | 2 << 22, 0), (12, 1 << 16 | (10 - 2) << 18 | 2 << 22, 0),
                       (16, 1 << 16 | 1 << 17 | (9 - 2) << 18, 0), (24, 1 << 16 | 1 << 17 | (10 - 2) << 18 | 2 << 22, 0)):
        x = start(app, img, {CFG0: c | 2, CFG1: c1}, hx=mhz * 1e6)
        ok(x.stopped_at == "board_task" and good_usb(x), f"{mhz} MHz crystal: from the maker's bootloader's own clock setting")
    x = start(app, img, again(tries=1), hx=8e6)
    ok(good_usb(x, 0.03), "second start with no PC: another clock source")
    seen = [good_usb(start(app, img, again(tries=t), hx=8e6)) for t in range(4)]
    ok(any(seen), "an 8 MHz crystal nobody told us about: used within four starts")

    # The D+ pull-up
    for pull in ((15, 1), (24, 0), (45, 1), None, False):
        x = start(app, img, pull=pull)
        got = x.mem(x.syms["gd_pull"], 1)[0], x.mem(x.syms["gd_pull_low"], 1)[0]
        want = (pull[0], 1 - pull[1]) if pull else (0xFF, 0)
        ok(got == want, f"USB pull-up {('behind pin %d, on when %s' % (pull[0], 'high' if pull[1] else 'low')) if pull else 'always on' if pull is None else 'nowhere'}: found")
        if pull:
            up = lambda: x.level(GPIOA + 0x400 * (pull[0] // 16), pull[0] % 16) == pull[1]  # noqa: E731
            ok(up(), "... and USB is held up with it")
            x.uc.reg_write(E.UC_ARM_REG_SP, a - 16)
            if E.SMALL and "sa_hw_drive_test" not in x.syms:
                continue
            r1, r2 = x.call("sa_hw_drive_test", pull[0], 1) & 1, up()
            ok(not r1 and r2, "... and the key finder leaves that pin alone")

    e = start(app, img)
    e.uc.mem_write(e.syms["_usbd_dev"], b"\0\0")
    e.uc.reg_write(E.UC_ARM_REG_SP, a - 16)
    for ms in (10, 1500, 2100):
        e.ms = ms - 1
        e.tick()
        if not e.reset:
            e.call("board_task", ms=3)
            ok(e.reset == (ms > 2000), f"no PC for {ms - 10} ms: {'next clock source' if e.reset else 'waits'}")
    ok(e.keep()[4] == 0x54525901 and e.keep()[1] == 1, "... at no cost to the failed-start counter")

    # Ways back
    stop = ("analog_init",)
    e = start(app, img)
    e.uc.reg_write(E.UC_ARM_REG_SP, a)
    e.log.clear()
    E.leave(e, 0)
    ok(e.reset and e.r32(TOP) == 0x96969696 and not any(x[0] == "erase" for x in e.log), "asked for the updater: magic word in RAM, restart")
    e = start(app, img)
    e.uc.reg_write(E.UC_ARM_REG_SP, a)
    E.leave(e, 1)
    ok(e.reset and e.mem(pages, end - pages) == b"\xff" * (end - pages) and e.boot_kept() and e.mem(app, len(img)) == img, "back to stock: only Soul's settings are gone")
    bad = bytearray(img)
    bad[len(bad) // 2] ^= 4
    for what, x in (("a damaged image never runs", start(app, bytes(bad), stop=stop)),
                    ("three starts nobody answered", start(app, img, again(failed=3), stop=stop)),
                    ("hung last time", start(app, img, again(csr=1 << 29), stop=stop))):
        ok(x.stopped_at is None and x.reset and x.r32(TOP) == 0x96969696, what + ": back to the updater")
    a2, i2 = make(app, entry=[{"kind": "backup", "addr": BKP + 4, "value": 0x504, "width": 2}])
    x = start(app, i2, again(failed=3), stop=stop)
    ok(x.reset and x.shadow.get(BKP + 4) == 0x504, "way back: backup register (as Wooting's)")
    a2, i2 = make(app, selfErase=True)
    x = start(app, i2, again(failed=3), stop=stop)
    ok(x.reset and x.r32(app) == 0xFFFFFFFF and x.boot_kept(), "last resort: only Soul's own first page is gone")
E.done()
