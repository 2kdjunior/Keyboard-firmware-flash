"""The movable Soul for AT32F402 / AT32F405, in the emulator, at two start
addresses it was not linked for.

usage: python check_any_emu.py [build/soul-any-at32f405/firmware.elf]

Every file it starts is made by app/anyfw.mjs, as the program would. Checks:
the main loop is reached with no wiring known, the finder's commands answer,
the unknown USB port (first one, then the other), every maker's way back, the
damaged image, and that nothing below the start address is ever written.
Emulator only: not tried on a real keyboard.
"""
import json
import struct
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve()
sys.path.insert(0, str(HERE.parents[3] / "scripts"))
import any_emu as E  # noqa: E402
from any_emu import RESCUE_MAGIC, REQ_ROM, VTOR, ok  # noqa: E402

ELF = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parents[3] / "build" / E.names("at32f405")[0] / "firmware.elf"
if not ELF.exists():
    ELF = E.ROOT / "build" / E.names("at32f405")[0] / "firmware.elf"
INFO = json.loads((E.ROOT / "app/firmware/any" / E.names("at32f405")[1]).read_text())
LINK = int(INFO["app"], 16)
SYMS = E.symbols(ELF)
TMP = Path(tempfile.mkdtemp())
CRM, CTRLSTS, FLC, BPR17 = 0x40023800, 0x40023874, 0x40023C00, 0x40002850 + 16 * 4
WDT_CMD = 0x40003000
ROM = 0x1FFFA500


class At32(E.Emu):
    EXTRA = [(0x1FFFF7E0, struct.pack("<H", 256)), (0x1FFFA400, struct.pack("<II", 0x20001000, ROM | 1))]
    crystal = True
    low = {}          # GPIO base -> pins the PC's pull-downs hold low

    def rd(self, a, v):
        if a == CRM:
            v &= 0x01010001 | ~0x02020002 & 0xFFFFFFFF
            on = v & 0x01010001
            if not self.crystal:
                on &= ~0x10000
            return v | on << 1 | 1 << 26
        if a == CRM + 8:
            return v & ~0xC | (v & 3) << 2
        if a in (0x40040010, 0x50000010):
            return v & ~0x31 | 0x80000000
        if a == FLC + 0xC:
            return v & ~1
        if 0x40020000 <= a < 0x40021800 and a & 0x3FF == 0x10:   # idt
            g = a & ~0x3FF
            pull, mode, odt = (self.shadow.get(g + x, 0) for x in (0xC, 0, 0x14))
            r = 0
            for p in range(16):
                m = mode >> 2 * p & 3
                lv = odt >> p & 1 if m == 1 else int(pull >> 2 * p & 3 == 1)
                if m != 1 and self.low.get(g, 0) >> p & 1:
                    lv = 0
                r |= lv << p
            return r
        if 0x40012000 <= a < 0x40012400:
            return self.adc(a, v)
        return v

    def adc(self, a, v):
        if a == 0x40012000:                        # sts: conversion ready
            return v | 2
        if a == 0x40012008:                        # calibration over
            return v & ~0xC
        if a == 0x4001204C:
            return 2048
        return v

    def wr(self, a, new, old):
        if a == FLC + 4:
            self.keys = (getattr(self, "keys", []) + [new])[-2:]
            if self.keys == [0x45670123, 0xCDEF89AB]:
                self.shadow[FLC + 0x10] = self.shadow.get(FLC + 0x10, 0x80) & ~0x80
        if a == FLC + 0x10 and new & 0x42 == 0x42:
            if old & 0x80:
                self.log.append(("bad-write", self.shadow.get(FLC + 0x14, 0)))
            else:
                self.erase(self.shadow.get(FLC + 0x14, 0) & ~0x7FF, 0x800)
            new &= ~0x40
        if a == FLC + 0xC:
            new = old & ~new
        if a == CTRLSTS and new & 1 << 24:
            new &= 0x00FFFFFF
        if 0x40020000 <= a < 0x40021800 and a & 0x3FF in (0x18, 0x28):
            g = a & ~0x3FF
            o = self.shadow.get(g + 0x14, 0)
            self.shadow[g + 0x14] = (o | new & 0xFFFF) & ~(new >> 16) if a & 0x3FF == 0x18 else o & ~new
            new = 0
        if 0x40026000 <= a < 0x40026400 and new & 1 and not old & 1 and (a - 0x40026008) % 0x14 == 0:
            # A DMA channel started: the readings are there at once
            n, to = self.shadow.get(a + 4, 0), self.shadow.get(a + 12, 0)
            if n and 0x20000000 <= to < 0x20020000:
                self.uc.mem_write(to, struct.pack("<H", 2048) * n)
            self.shadow[0x40026000] = self.shadow.get(0x40026000, 0) | 0x3 << 4 * ((a - 0x40026008) // 0x14)
        return new

    def flash_open(self):
        return self.shadow.get(FLC + 0x10, 0x80) & 0x81 == 1

    def rescue(self):
        return [self.shadow.get(BPR17 + 4 * i, 0) for i in range(4)]


def regs(failed=0, boots=5, request=0, sts=0):
    return {CTRLSTS: sts, BPR17: RESCUE_MAGIC, BPR17 + 4: failed, BPR17 + 8: boots, BPR17 + 12: request}


def make(app, **o):
    a, img = E.build_at(TMP / "img.bin", chip="at32f405", appOrigin=app, flashKB=256, ramKB=96, **o)
    if not a["ok"]:
        raise SystemExit(a["why"])
    return a, img


def chip(app, img, first=None, **kw):
    e = At32(img, app, SYMS, LINK, len(img), regs={CTRLSTS: 1 << 27, FLC + 0x10: 0x80, **(first or {})}, **kw)
    return e


RAMWAY = [{"kind": "ram", "addr": 0x20017FFC, "value": 0x96969696}]
for app in (0x08005200, 0x08010000):
    print(f"start address {app:#x}")
    ans, img = make(app, entry=RAMWAY)
    pages = ans["pages"]["start"]
    e = chip(app, img, {})
    e.low = {0x40020400: 0xC000}                       # USB-C on PB14 / PB15
    e.stop_at("soul_leave_now")
    e.stop_at("board_task")
    e.boot()
    ok(e.stopped_at == "board_task", f"power-on reaches the main loop ({e.stopped_at} {e.error})")
    ok(e.shadow.get(VTOR) == app, "runs from its own vector table")
    ok(e.boot_kept(), "the maker's bootloader is as it was")
    wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "bad-write", "over")]
    ok(all(pages <= x < ans["pages"]["end"] for x in wrote) and wrote, f"writes only its own settings pages ({len(wrote)})")
    ok(not any(x[0] in ("bad-write", "over") for x in e.log), "every write into erased, unlocked flash")
    ok(e.shadow.get(CRM + 0x30, 0) & 1 << 29, "the high-speed port, where the PC pulls down")
    ok(e.rescue()[:2] == [RESCUE_MAGIC, 1], f"failed-start counter runs {e.rescue()}")

    f = E.Finder(e, 0x20000000 + 0x17000)
    r, out, handled = f.ask(0xD8)
    ok(handled and r and out[2] == 0 and out[21] == 0x41 and out[22] >= 1, f"finder: what are you (state {out[2]}, maker byte {out[21]:#x}, finder v{out[22]})")
    ok(struct.unpack_from("<H", out, 7)[0] == 256 and out[3] == 2, "finder: 256 KB, answering on the high-speed port")
    usable = int.from_bytes(out[9:19], "little")
    ok(usable and not usable >> 13 & 1 and not usable >> 30 & 3, "finder: SWD and the USB pair are off limits")
    r, out, handled = f.ask(0xD9, 3, 0, 1, 13)
    ok(E.SMALL and not r or handled and r and out[1] == 3 and out[4] == 0x80, "finder: looks at pins, leaves SWD alone")
    r, out, handled = f.ask(0xDB, 2, 4, 0, 1)
    ok(E.SMALL and not r or handled and r and struct.unpack_from("<H", out, 1)[0] == 2048, "finder: reads the ADC")
    r, out, handled = f.ask(0xDE, 6)
    ok(handled, "finder: tells how far it is")
    ok(f.left() == (0x3F if E.SMALL else 0), "INFO: what this image leaves out")

    # Silent port: the other one after 2 s, kept over the reset
    e.uc.mem_write(e.syms["_usbd_dev"], b"\0\0")
    for ms in (10, 1500, 2100):
        e.ms = ms - 1
        e.tick()
        if e.reset:
            break
        e.call("board_task", ms=3)
        ok(e.reset == (ms > 2000), f"silent for {ms - 10} ms: {'the other port' if e.reset else 'waits'}")
    n = chip(app, img, {CTRLSTS: 0, **{BPR17 + 4 * i: v for i, v in enumerate(e.rescue())}})
    n.low = {}                                          # nobody pulls: the try decides
    n.stop_at("soul_leave_now", "board_task")
    n.boot()
    ok(n.stopped_at == "board_task" and E.port(n) == 1, "next start: the full-speed port")

    # Back to the updater: the way that was put in
    e = chip(app, img); e.stop_at("board_task"); e.boot()
    e.uc.reg_write(E.UC_ARM_REG_SP, 0x20017000)
    e.log.clear()
    E.leave(e, 0)
    ok(e.reset and e.r32(0x20017FFC) == 0x96969696, "asked for the updater: magic word in RAM, restart")
    ok(e.boot_kept() and not any(x[0] in ("erase", "program") and x[1] < pages for x in e.log), "and nothing else touched")

    bad = bytearray(img)
    bad[len(bad) // 2] ^= 4
    e = chip(app, bytes(bad)); e.stop_at("analog_init"); e.boot()
    ok(e.stopped_at is None and e.reset and e.r32(0x20017FFC) == 0x96969696, "a damaged image never runs: back to the updater")
    e = chip(app, img, regs(failed=3)); e.stop_at("analog_init"); e.boot()
    ok(e.stopped_at is None and e.reset and e.r32(0x20017FFC) == 0x96969696, "three starts nobody answered: back to the updater")
    e = chip(app, img, regs(sts=1 << 29)); e.stop_at("analog_init"); e.boot()
    ok(e.stopped_at is None and e.reset and e.r32(0x20017FFC) == 0x96969696, "hung last time: back to the updater")

    # The other makers' ways
    a2, i2 = make(app, entry=[{"kind": "backup", "addr": 0x40002850, "value": 0x504}])
    e = chip(app, i2, regs(failed=3)); e.stop_at("analog_init"); e.boot()
    ok(e.reset and e.shadow.get(0x40002850) == 0x504, "way back: backup register")
    a2, i2 = make(app, entry=[{"kind": "flash", "addr": 0x0803F800, "value": 0x55AA55AA}])
    e = chip(app, i2, regs(failed=3)); e.stop_at("analog_init"); e.boot()
    ok(e.reset and e.r32(0x0803F800) == 0x55AA55AA and e.boot_kept(), "way back: flag in flash")
    e = chip(app, i2, regs(failed=3), flash={0x0803F800: struct.pack("<II", 1, 2)}); e.stop_at("analog_init"); e.boot()
    ok(e.reset and e.r32(0x0803F804) == 2, "a flag page with something else in it is not erased")
    a2, i2 = make(app, entry=[{"kind": "erase", "addr": 0x0803F000, "value": 0}])
    e = chip(app, i2, regs(failed=3), flash={0x0803F000: b"\x12" * 16}); e.stop_at("analog_init"); e.boot()
    ok(e.reset and e.r32(0x0803F000) == 0xFFFFFFFF and e.boot_kept(), "way back: erased page")
    a2, i2 = make(app, entry=[{"kind": "jump", "addr": 0x1FFFA400, "value": 0}])
    e = chip(app, i2, regs(request=REQ_ROM)); e.stop_at("analog_init", ROM); e.boot()
    ok(e.stopped_at == ROM, "way back: the chip's own recovery mode")
    if app & 0x7FF:
        # The page starts below Soul, with something of the maker's in it
        a2, _ = E.build_at(TMP / "img.bin", chip="at32f405", appOrigin=app, flashKB=256, ramKB=96, selfErase=True)
        ok(not a2["ok"] and "same page" in a2["why"], "last resort: refused where the maker's bytes share Soul's first page")
    else:
        a2, i2 = make(app, selfErase=True)
        e = chip(app, i2, regs(failed=3)); e.stop_at("analog_init"); e.boot()
        ok(e.reset and e.r32(app) == 0xFFFFFFFF and e.boot_kept(), "last resort: only Soul's own first page is gone")
E.done()
