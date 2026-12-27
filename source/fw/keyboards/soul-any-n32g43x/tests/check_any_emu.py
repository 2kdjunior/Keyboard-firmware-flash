"""The movable Soul for Nations N32G43x in the emulator, at two start addresses
it was not linked for. python check_any_emu.py (after build.py -k
soul-any-n32g43x)

The clock tree, flash pages, pins, the backup registers and the ADC are
modelled; USB is not (tests/check_n32g_emu.py of soul-n32g plays a PC against
the same USB code). Emulator only."""
import json
import struct
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))
import any_emu as E  # noqa: E402
from any_emu import RESCUE_MAGIC, VTOR, ok  # noqa: E402
from any_emu_n32 import RCC, FMC, BKP, GPIOA, ADC1, DP, CFG, CSR, TOP, N32  # noqa: E402


info = json.loads((E.ROOT / "app/firmware/any" / E.names("n32g43x")[1]).read_text())
link, syms = int(info["app"], 16), E.symbols(E.ROOT / "build" / E.names("n32g43x")[0] / "firmware.elf")
tmp = Path(tempfile.mkdtemp())


def make(app, **o):
    a, img = E.build_at(tmp / "img.bin", chip="n32g43x", appOrigin=app, flashKB=128, ramKB=32, **o)
    if not a["ok"]:
        raise SystemExit(a["why"])
    return a, img


def start(app, img, regs=None, stop=("board_task",), ms=4000, **chip):
    e = N32(img, app, syms, link, len(img), regs={CSR: 1 << 27, FMC + 0x10: 0x80, **(regs or {})})
    for k, v in chip.items():
        setattr(e, k, v)
    e.stop_at(*stop)
    e.boot(ms)
    return e


def again(failed=0, request=0, csr=0, tries=0):
    return {CSR: csr, **{BKP + 4 * i: v for i, v in enumerate((RESCUE_MAGIC, failed, 5, request, 0x54525900 | tries if tries else 0))}}


good_usb = lambda e: abs(e.usb() / 48e6 - 1) <= 0.0025 and abs(e.pll() / 96e6 - 1) < 0.01  # noqa: E731
ramway = [{"kind": "ram", "addr": TOP, "value": 0x96969696}]
for app in (0x08004000, 0x08002000):
    print(f"n32g43x, start address {app:#x}")
    ans, img = make(app, entry=ramway)
    pages, end = ans["pages"]["start"], ans["pages"]["end"]
    e = start(app, img)
    ok(e.stopped_at == "board_task", f"power-on reaches the main loop ({e.stopped_at} {e.error})")
    ok(e.shadow.get(VTOR) == app and e.boot_kept(), "own vector table; the maker's bootloader as it was")
    wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
    ok(wrote and all(pages <= x < end for x in wrote), "writes only its own pages")
    ok(not any(x[0] in ("bad-write", "over") for x in e.log), "every write into erased, unlocked flash")
    ok(e.keep()[:2] == [RESCUE_MAGIC, 1], "failed-start counter runs")
    ok(good_usb(e) and e.follows(), "no crystal: the internal oscillator, USB follows the PC's frames")

    f = E.Finder(e, TOP + 4 - 0x400)
    r, out, h = f.ask(0xD8)
    ok(h and r and out[2] == 0 and out[21] == 0x41 and out[3] == 1, f"finder: no wiring yet, port {out[3]}, finder v{out[22]}")
    ok(struct.unpack_from("<H", out, 7)[0] == 128, "finder: 128 KB of flash")
    r, out, h = f.ask(0xD9, 3, 0, 1, 13)
    ok(E.SMALL and not r or h and r and out[1] == 3 and out[4] == 0x80, "finder: looks at pins, leaves the debug pads alone")
    e.adc = lambda ch, _: 1000 + ch * 10
    r, out, h = f.ask(0xDB, 2, 4, 0, 15)
    ok(E.SMALL and not r or h and r and struct.unpack_from("<H", out, 1)[0] == 1000 and struct.unpack_from("<H", out, 5)[0] == 1150, "finder: reads the ADC")
    good, a = True, TOP + 4 - 0x900
    e.uc.reg_write(E.UC_ARM_REG_SP, a - 16)
    for i in range(0 if E.SMALL else 4):
        e.uc.mem_write(a, bytes([i + 1]) * 880)
        good &= e.call("sa_hw_page_write" if i % 2 else "sa_hw_wire_write", a, 880) & 1 == 1
        good &= e.mem(e.call("sa_hw_page" if i % 2 else "sa_hw_wire_page"), 880) == bytes([i + 1]) * 880
    good &= E.SMALL or e.mem(e.call("sa_hw_wire_page"), 4) == b"\3\3\3\3"
    wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
    ok(good and all(pages <= x < end for x in wrote) and not any(x[0] == "over" for x in e.log), "wiring blocks saved and read back")

    # The crystal, from the bootloader's clock settings
    for mhz, c in ((8, 1 << 16 | (12 - 2) << 18 | 2 << 22), (12, 1 << 16 | (6 - 2) << 18), (16, 1 << 16 | 1 << 17 | (9 - 2) << 18),
                   (8, 1 << 16 | (18 - 17) << 18 | 1 << 27 | 3 << 22), (24, 1 << 16 | (4 - 2) << 18 | 2 << 22)):
        x = start(app, img, {CFG: c | 3}, hse=mhz * 1e6)
        ok(x.stopped_at == "board_task" and good_usb(x) and not x.follows() and x.shadow[CFG] >> 16 & 1, f"{mhz} MHz crystal: from the maker's bootloader's own clock setting")
    x = start(app, img, {CFG: 1 << 16 | 10 << 18 | 2 << 22 | 3})
    ok(x.stopped_at == "board_task" and good_usb(x) and x.follows(), "the crystal does not start: the internal oscillator")
    seen = [(x := start(app, img, again(tries=t), hse=8e6)) and good_usb(x) and not x.follows() for t in range(3)]
    ok(any(seen), "an 8 MHz crystal nobody told us about: used within three starts")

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
    a2, i2 = make(app, entry=[{"kind": "backup", "addr": 0x40002854, "value": 0x504}])
    x = start(app, i2, again(failed=3), stop=stop)
    ok(x.reset and x.shadow.get(0x40002854) == 0x504, "way back: backup register")
    a2, i2 = make(app, selfErase=True)
    x = start(app, i2, again(failed=3), stop=stop)
    ok(x.reset and x.r32(app) == 0xFFFFFFFF and x.boot_kept(), "last resort: only Soul's own first page is gone")
E.done()
