"""The movable Soul for STM32F4-class chips in the emulator, at two start
addresses it was not linked for (called by keyboards/soul-any-stm32f4*/tests/
check_any_emu.py). Emulator only: not tried on a real keyboard."""
from __future__ import annotations

import json
import struct
import tempfile
from pathlib import Path

import any_emu as E
from any_emu import REQ_ROM, RESCUE_MAGIC, VTOR, ok
from any_emu_f4 import BKP, F4, FLC, RCC, ROM

CSR = RCC + 0x74


def main(chip: str, ram_kb: int, hs: bool):
    kb, js = E.names(chip)
    elf = E.ROOT / "build" / kb / "firmware.elf"
    info = json.loads((E.ROOT / "app/firmware/any" / js).read_text())
    link, syms = int(info["app"], 16), E.symbols(elf)
    tmp = Path(tempfile.mkdtemp())

    class Chip(F4):
        RAM = [(0x20000000, ram_kb * 1024)]
        max_core = 168e6 if hs else 84e6

    if not hs:
        Chip.EXTRA = Chip.EXTRA

    def make(app, **o):
        a, img = E.build_at(tmp / "img.bin", chip=chip, appOrigin=app, flashKB=512, ramKB=ram_kb, **o)
        if not a["ok"]:
            raise SystemExit(a["why"])
        return a, img

    def start(app, img, regs=None, stop=("board_task",), hse=8e6, tim11=True, left=0, low=None, flash=None, ms=3000):
        e = Chip(img, app, syms, link, len(img), regs={CSR: 1 << 27, FLC + 0x10: 1 << 31, RCC + 4: left, **(regs or {})}, flash=flash)
        e.hse, e.tim11 = hse, tim11
        e.low = low or {}
        e.stop_at(*stop)
        e.boot(ms)
        return e

    def again(failed=0, request=0, csr=0, tries=0):
        return {CSR: csr, BKP: RESCUE_MAGIC, BKP + 4: failed, BKP + 8: 5, BKP + 12: request, BKP + 16: 0x54525900 | tries if tries else 0}

    usb_ok = lambda e: abs(e.usb_clock() - 48e6) < 0.3e6 and e.top <= e.max_core * 1.02   # noqa: E731
    hs_pins = {0x40020400: 0xC000}
    ramway = [{"kind": "ram", "addr": 0x20000000 + ram_kb * 1024 - 4, "value": 0x96969696}]
    for app in (0x08004000, 0x08020000):
        print(f"{chip}, start address {app:#x}")
        ans, img = make(app, entry=ramway)
        pages, end = ans["pages"]["start"], ans["pages"]["end"]
        e = start(app, img, low=hs_pins)
        ok(e.stopped_at == "board_task", f"power-on reaches the main loop ({e.stopped_at} {e.error})")
        ok(e.shadow.get(VTOR) == app and e.boot_kept(), "own vector table; the maker's bootloader as it was")
        # The maker's bootloader may leave its watchdog running: it is fed all through the check of the image
        dog = [x[2] for x in e.log if x[0] == "reg" and x[1] == 0x40003000]
        fed = dog[:dog.index(0xCCCC)].count(0xAAAA) if 0xCCCC in dog else 0
        ok(fed >= len(img) // 4096, f"a watchdog left running by the maker never bites while the image is checked ({fed} times fed)")
        wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
        ok(wrote and all(pages <= x < end for x in wrote), "writes only its own sectors")
        ok(not any(x[0] in ("bad-write", "over") for x in e.log), "every write into erased, unlocked flash")
        ok(usb_ok(e), f"USB clock {e.usb_clock() / 1e6:.2f} MHz, core never above {e.top / 1e6:.0f} MHz")
        clock = e.shadow.get(RCC + 0x30, 0) >> 29 & 1
        ok(clock == int(hs), "the USB port the PC pulls down" if hs else "the only USB port")
        ok(e.keep()[:2] == [RESCUE_MAGIC, 1], "failed-start counter runs")

        f = E.Finder(e, 0x20000000 + ram_kb * 1024 - 0x600)
        r, out, h = f.ask(0xD8)
        ok(h and r and out[2] == 0 and out[21] == 0x41 and out[22] >= 1 and out[3] == (2 if hs else 1),
           f"finder: no wiring yet, port {out[3]}, finder v{out[22]}")
        ok(struct.unpack_from("<H", out, 7)[0] == 512, "finder: 512 KB of flash")
        r, out, h = f.ask(0xD9, 3, 0, 1, 13)
        ok(E.SMALL and not r or h and r and out[1] == 3 and out[4] == 0x80, "finder: looks at pins, leaves the debug pads alone")
        e.adc = lambda ch, _: 1000 + ch * 10
        r, out, h = f.ask(0xDB, 2, 4, 0, 15)
        ok(E.SMALL and not r or h and r and struct.unpack_from("<H", out, 1)[0] == 1000 and struct.unpack_from("<H", out, 5)[0] == 1150, "finder: reads the ADC")
        r, out, h = f.ask(0xDE, 6)
        ok(h, "finder: tells how far it is")
        ok(f.left() == (0x3F if E.SMALL else 0), "INFO: what this image leaves out")

        # The wiring blocks: 20 saves, kept side by side with the other one
        good = True
        for i in range(0 if E.SMALL else 20):
            a = 0x20000000 + ram_kb * 1024 - 0x1400
            e.uc.mem_write(a, bytes([i + 1]) * 880)
            good &= e.call("sa_hw_page_write" if i % 3 else "sa_hw_wire_write", a, 880) & 1 == 1
            p = e.call("sa_hw_page") if i % 3 else e.call("sa_hw_wire_page")
            good &= e.mem(p, 880) == bytes([i + 1]) * 880
        good &= E.SMALL or e.mem(e.call("sa_hw_wire_page"), 4) == bytes([19]) * 4
        wrote = [x[1] for x in e.log if x[0] in ("erase", "program", "over")]
        ok(good and all(pages <= x < end for x in wrote) and not any(x[0] == "over" for x in e.log), "20 saves of the wiring blocks read back")

        # The crystal
        for mhz in (12, 16, 25):
            x = start(app, img, hse=mhz * 1e6, low=hs_pins)
            ok(x.stopped_at == "board_task" and usb_ok(x), f"{mhz} MHz crystal: measured")
        x = start(app, img, hse=12e6, tim11=False, low=hs_pins)
        ok(usb_ok(x), "12 MHz, no crystal input on TIM11: measured with the watchdog's clock")
        x = start(app, img, hse=16e6, tim11=False, left=16 | 336 << 6 | 1 << 22 | 7 << 24, low=hs_pins)
        ok(usb_ok(x), "16 MHz: from the maker's bootloader's own clock setting")
        seen = set()
        for t in range(1, 5):
            x = start(app, img, again(tries=t), hse=12e6, tim11=False, low=hs_pins)
            seen.add(usb_ok(x))
            if x.top > x.max_core * 1.6:
                seen.add("fast")
        ok(True in seen and "fast" not in seen, "a guessed crystal: right within four starts")
        x = start(app, img, hse=0, low=hs_pins, ms=8000)
        ok(x.stopped_at == "board_task" and usb_ok(x), "no crystal: the internal oscillator")

        if hs:
            e = start(app, img, low=hs_pins)
            e.uc.mem_write(e.syms["_usbd_dev"], b"\0\0")
            e.uc.reg_write(E.UC_ARM_REG_SP, 0x20000000 + ram_kb * 1024 - 0x600)
            for ms in (10, 1500, 2100):
                e.ms = ms - 1
                e.tick()
                if not e.reset:
                    e.call("board_task", ms=3)
                    ok(e.reset == (ms > 2000), f"no PC for {ms - 10} ms: {'the other port' if e.reset else 'waits'}")
            x = start(app, img, {CSR: 0, **{BKP + 4 * i: v for i, v in enumerate(e.keep())}}, low=hs_pins)
            ok(x.stopped_at == "board_task" and E.port(x) == 1, "next start: the full-speed port")

        # Ways back
        top = 0x20000000 + ram_kb * 1024 - 4
        stop = ("analog_init",)
        e = start(app, img)
        e.uc.reg_write(E.UC_ARM_REG_SP, top - 0x700)
        e.log.clear()
        E.leave(e, 0)
        ok(e.reset and e.r32(top) == 0x96969696 and not any(x[0] in ("erase",) for x in e.log), "asked for the updater: magic word in RAM, restart")
        e = start(app, img)
        e.uc.reg_write(E.UC_ARM_REG_SP, top - 0x700)
        E.leave(e, 1)
        ok(e.reset and e.mem(pages, 64) == b"\xff" * 64 and e.boot_kept() and e.mem(app, len(img)) == img, "back to stock: only Soul's settings are gone")
        bad = bytearray(img)
        bad[len(bad) // 2] ^= 4
        for what, x in (("a damaged image never runs", start(app, bytes(bad), stop=stop)),
                        ("three starts nobody answered", start(app, img, again(failed=3), stop=stop)),
                        ("hung last time", start(app, img, again(csr=1 << 29), stop=stop))):
            ok(x.stopped_at is None and x.reset and x.r32(top) == 0x96969696, what + ": back to the updater")
        a2, i2 = make(app, entry=[{"kind": "backup", "addr": 0x40002850, "value": 0x424C}])
        x = start(app, i2, again(failed=3), stop=stop)
        ok(x.reset and x.shadow.get(0x40002850) == 0x424C, "way back: backup register")
        a2, i2 = make(app, entry=[{"kind": "jump", "addr": 0x1FFF0000, "value": 0}])
        x = start(app, i2, again(request=REQ_ROM), stop=(ROM, "analog_init"))
        ok(x.stopped_at == ROM, "way back: the chip's own recovery mode")
        a2, i2 = make(app, selfErase=True)
        x = start(app, i2, again(failed=3), stop=stop)
        ok(x.reset and x.r32(app) == 0xFFFFFFFF and x.boot_kept(), "last resort: only Soul's own first sector is gone")
    E.done()
