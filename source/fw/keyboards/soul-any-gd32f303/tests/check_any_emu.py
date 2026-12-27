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
from any_emu_gd import RCU, FMC, BKP, FWD, GPIOA, ADC0, CTC, USBD, CFG0, CFG1, RSTSCK, ADDCTL, TOP, GD  # noqa: E402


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
