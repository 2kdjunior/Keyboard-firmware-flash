#!/usr/bin/env python3
"""Unicorn smoke test of the Wooting 80HE build (GD32F425 behind the Wooting
bootloader). Not a model of the chip: peripherals are a flat shadow memory
with the ready bits the start-up code polls, and no interrupts run (the
millisecond counter steps on each timer_read() instead of on SysTick).

    python3 build.py -k wooting-80he --deps <deps>
    python3 fw/keyboards/wooting-80he/tests/check_80he_emu.py [build/wooting-80he]

Checks:
  1. Start from the reset vector at 0x08008000 up to the main loop: vector
     table base, the 200 MHz PLL word, high-drive mode, TinyUSB's DWC2 set
     up for high speed over ULPI, LED driver enable PB8
     low, ULPI pins on AF10 and the PHY line PC10 high, watchdog armed, no
     flash write outside the settings sector, no option-byte register touched.
  2. The multiplexer scan: each DMA-complete interrupt stores the 6 readings
     of one address in the right keys (folded around 2048) and moves the
     address lines on.
  3. flash_erase / flash_write refuse everything below the settings sector.
  4. board_enter_bootloader writes 0x504 to RTC_BKP0, 0 to RTC_BKP2 and resets.
  5. Wooting's TinyUSB fixes (fw/hardware/gd32f4xx/tinyusb_wooting.py), by
     calling TinyUSB's interrupt handler with the USBHS status bits set by
     hand: DCFG.NZLSOHSK left clear (058624043, wrong STALL); a bus reset is
     reported when it starts (3bf09cc8c) and lays out the FIFOs as Wooting
     does (GRXFSIZ 284 words, EP0 IN 16 words at 1008, the four HID/XInput
     IN FIFOs 16 words each below it); an EP0 OUT completion and a SETUP in
     one interrupt are reported in that order (7c2565e42); a wake-up
     interrupt leaves the stack suspended and turns on SOF, and the first SOF
     ends the suspend and turns SOF off again (db2002e4b, a7c8b8c91); a mode
     mismatch is cleared at once (9e908e651); endpoint flags the driver does
     not act on are still cleared (173b3f87d, already in TinyUSB 0.20.0); a
     failed HID OUT transfer re-arms the endpoint (106d433ac, in 0.20.0).
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_SP

ROOT = Path(__file__).resolve().parents[4]
BASE = 0x08008000
RET = 0x08000000  # bootloader area, used as a return address that ends a run
RAM, RAM_SIZE = 0x20000000, 0x30000
WL_START, WL_END = 0x080C0000, 0x080E0000

RCU_CTL, RCU_CFG0, RCU_PLL = 0x40023800, 0x40023808, 0x40023804
PMU_CTL, PMU_CS = 0x40007000, 0x40007004
FWDGT_CTL, FWDGT_RLD = 0x40003000, 0x40003008
FMC = 0x40023C00
RTC_BKP0, RTC_BKP2 = 0x40002850, 0x40002858
ADC0_CTL1 = 0x40012008
DMA1_INTF0 = 0x40026400
TIMER9_CTL0 = 0x40014400
GPIOA, GPIOB, GPIOC = 0x40020000, 0x40020400, 0x40020800
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08
USBHS = 0x40040000
GINTSTS, GINTMSK, GRXFSIZ, DIEPTXF0 = USBHS + 0x14, USBHS + 0x18, USBHS + 0x24, USBHS + 0x28
DCFG, DAINT, DOEPINT0 = USBHS + 0x800, USBHS + 0x818, USBHS + 0xB08
EV_BUS_RESET, EV_SOF, EV_RESUME, EV_SETUP, EV_XFER = 1, 3, 5, 6, 7  # TinyUSB dcd_eventid_t


def symbols(elf: Path) -> dict[str, int]:
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    syms = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 3:
            syms[p[2]] = int(p[0], 16)
    return syms


class Board:
    def __init__(self, out: Path):
        self.syms = symbols(out / "firmware.elf")
        self.img = (out / "firmware.bin").read_bytes()
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(0x08000000, 0x100000)
        uc.mem_write(0x08000000, b"\xff" * 0x100000)
        uc.mem_write(BASE, self.img)
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_map(0x1FFF0000, 0x10000)
        uc.mem_write(0x1FFF7A10, bytes(range(0x10, 0x1C)))  # unique ID
        self.shadow = {FMC + 0x10: 0x80000000}  # FMC_CTL locked
        self.log: list[tuple[int, int]] = []
        self.flash_writes: list[int] = []
        self.stop = {RET}
        for b, n in ((0x40000000, 0x80000), (0xE0000000, 0x100000)):
            uc.mmio_map(b, n, lambda u, o, s, d, b=b: self._rd(b + o, s), None,
                        lambda u, o, s, v, d, b=b: self._wr(b + o, s, v), None)
        uc.hook_add(UC_HOOK_MEM_WRITE, lambda u, acc, a, s, v, d: self.flash_writes.append(a),
                    begin=0x08000000, end=0x080FFFFF)
        uc.hook_add(UC_HOOK_CODE, self._on_code)

    def _rd(self, a, sz):
        v = self.shadow.get(a & ~3, 0)
        if a == RCU_CTL:
            v = (v & ~0x0A020002) | ((v & 0x05010001) << 1)  # ready = enable
        elif a == RCU_CFG0:
            v = (v & ~0xC) | ((v & 3) << 2)                  # SCSS = SCS
        elif a == PMU_CS:
            v |= (1 << 14) | (1 << 16) | (1 << 17)           # LDOVSRF, HDRF, HDSRF
        elif a == ADC0_CTL1:
            v &= ~0xC                                        # RSTCLB, CLB done
        elif a == 0x40040010:
            v = (v & ~0x31) | 0x80000000                     # USBHS GRSTCTL idle
        elif a == FMC + 0x0C:
            v = 0                                            # FMC_STAT: idle, no error
        elif a == 0xE0001004:
            self.shadow[a] = (v + 0x1000) & 0xFFFFFFFF       # DWT_CYCCNT
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, a, sz, v):
        sh, mask = 8 * (a & 3), ((1 << (8 * sz)) - 1) << (8 * (a & 3))
        w = a & ~3
        self.log.append((a, v))
        if 0x40020000 <= a < 0x40022400 and a & 0x3FC in (0x18, 0x28):
            odr = (a & ~0x3FF) + 0x14
            o = self.shadow.get(odr, 0)
            if a & 0x3FC == 0x18:   # BOP: set low half, clear high half
                o = (o | (v & 0xFFFF)) & ~(v >> 16)
            else:                   # BC: clear
                o &= ~(v & 0xFFFF)
            self.shadow[odr] = o
            return
        if w == FMC + 0x04 and v == 0xCDEF89AB:
            self.shadow[FMC + 0x10] = self.shadow.get(FMC + 0x10, 0) & ~0x80000000
        self.shadow[w] = (self.shadow.get(w, 0) & ~mask) | ((v << sh) & mask)

    def _on_code(self, u, addr, size, d):
        if addr in self.stop:
            u.emu_stop()

    def run(self, start=None, count=5_000_000, args=()):
        uc = self.uc
        sp, reset = struct.unpack_from("<II", self.img, 0)
        if start is None:
            uc.reg_write(UC_ARM_REG_SP, sp)
        else:
            for reg, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2), args):
                uc.reg_write(reg, v)
            uc.reg_write(UC_ARM_REG_LR, RET | 1)
        try:
            uc.emu_start((start if start is not None else reset) | 1, 0xFFFFFFFF, count=count)
        except Exception as e:  # noqa: BLE001
            print("  stopped:", e)
        return uc.reg_read(UC_ARM_REG_R0)

    def r16(self, a):
        return struct.unpack("<H", bytes(self.uc.mem_read(a, 2)))[0]

    def r8(self, a):
        return self.uc.mem_read(a, 1)[0]

    def w8(self, a, v):
        self.uc.mem_write(a, bytes([v]))

    def w16(self, a, v):
        self.uc.mem_write(a, struct.pack("<H", v))

    def writes(self, addr):
        return [v for a, v in self.log if a == addr]


failures = 0


def check(cond, msg):
    global failures
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        failures += 1


def gpio_mode(b, port, pin):
    return (b.shadow.get(port, 0) >> (2 * pin)) & 3


def gpio_af(b, port, pin):
    reg = port + (0x20 if pin < 8 else 0x24)
    return (b.shadow.get(reg, 0) >> (4 * (pin % 8))) & 0xF


def usb_checks(b):
    """5. Wooting's TinyUSB fixes, on the state start-up left (dcd_init done)."""
    s = b.syms
    events = []
    b.uc.hook_add(UC_HOOK_CODE, lambda u, a, sz, d: events.append(
        u.mem_read(u.reg_read(UC_ARM_REG_R0) + 1, 1)[0]),
                  begin=s["dcd_event_handler"], end=s["dcd_event_handler"])

    def irq(bits, **regs):
        events.clear()
        b.shadow[GINTSTS] = bits
        for a, v in regs.items():
            b.shadow[int(a[1:], 16)] = v
        b.run(start=s["dcd_int_handler"], args=(0,), count=200000)
        return list(events)

    dcfg = b.shadow.get(DCFG, 0)
    check(not dcfg & (1 << 2), f"DCFG {dcfg:#x}: NZLSOHSK clear (Wooting 058624043, no wrong STALL)")

    ev = irq(1 << 12)  # USBRST
    check(ev == [EV_BUS_RESET], f"bus reset reported at its start, USBRST (events {ev})")
    check(b.shadow.get(GRXFSIZ) == 284, f"GRXFSIZ {b.shadow.get(GRXFSIZ)} words (Wooting: room for 512-byte packets)")
    check(b.shadow.get(DIEPTXF0) == 16 << 16 | 1008, f"DIEPTXF0 {b.shadow.get(DIEPTXF0, 0):#010x}: 16 words at 1008")
    # SET_CONFIGURATION opens the endpoints: 4 IN (64 bytes), 2 OUT
    desc = RAM + 0x20000
    for i, ep in enumerate((0x81, 0x82, 0x83, 0x84, 0x01, 0x02)):
        b.uc.mem_write(desc, bytes([7, 5, ep, 3, 64, 0, 1]))
        b.run(start=s["dcd_edpt_open"], args=(0, desc), count=200000)
    tx = [b.shadow.get(USBHS + 0x104 + 4 * n, 0) for n in range(4)]
    check(tx == [16 << 16 | (1008 - 16 * (n + 1)) for n in range(4)] and b.shadow.get(GRXFSIZ) == 284,
          f"IN FIFOs 1-4: 16 words each from 992 down, RX FIFO unchanged ({[hex(v) for v in tx]})")
    check(1008 - 16 * 4 >= 284, "TX FIFOs and RX FIFO fit the 4 KB FIFO RAM without overlap")

    ev = irq(1 << 19, x40040818=1 << 16, x40040B08=0x9)  # OEPINT; EP0 OUT: XFRC + STUP
    check(ev == [EV_XFER, EV_SETUP], f"EP0 OUT completion before the SETUP (Wooting 7c2565e42, events {ev})")

    dev = s["_usbd_dev"]
    b.w8(dev, b.r8(dev) | 0x05)  # connected, suspended
    ev = irq(1 << 31)  # WKUINT
    msk = b.shadow.get(GINTMSK, 0)
    check(EV_RESUME not in ev and b.r8(dev) & 0x04 and msk & (1 << 3),
          f"wake-up: still suspended, SOF interrupt on (events {ev}, GINTMSK {msk:#x})")
    ev = irq(1 << 3)  # SOF
    msk = b.shadow.get(GINTMSK, 0)
    check(ev == [EV_SOF] and not b.r8(dev) & 0x04 and not msk & (1 << 3),
          f"first SOF ends the suspend, SOF interrupt off again (events {ev}, GINTMSK {msk:#x})")
    b.shadow[GINTSTS] = 0

    # Mode mismatch (9e908e651): cleared at once, even though it is masked
    b.log.clear()
    ev = irq(1 << 1)  # MMIS only
    check((GINTSTS, 1 << 1) in b.log and not ev, "mode mismatch (MMIS) cleared at once, nothing reported (Wooting 9e908e651)")

    # IN/OUT livelock (173b3f87d): every pending endpoint flag is written
    # back (cleared), also the error flags the driver does not act on
    b.log.clear()
    out_flags = (1 << 13) | (1 << 12) | (1 << 8) | (1 << 4)   # NAK, BERR, OUTPKTERR, OTEPDIS
    in_flags = (1 << 13) | (1 << 11) | (1 << 8) | (1 << 3)     # NAK, PKTDRPSTS, TXFIFOUDRN, TOC
    irq(1 << 19, x40040818=1 << 17, x40040B28=out_flags)       # OEPINT, EP1 OUT
    irq(1 << 18, x40040818=1 << 1, x40040928=in_flags)         # IEPINT, EP1 IN
    check((USBHS + 0xB28, out_flags) in b.log and (USBHS + 0x928, in_flags) in b.log,
          "unhandled endpoint error flags written back, no endless interrupt (Wooting 173b3f87d, in 0.20.0)")
    b.shadow[GINTSTS] = 0
    b.shadow[DAINT] = 0

    # HID OUT re-arm (106d433ac): a failed OUT transfer on the raw HID
    # endpoint arms it again
    if "_hidd_itf" in s and "hidd_xfer_cb" in s:
        itf = s["_hidd_itf"]
        armed = []

        def on_xfer(u, a, sz, d):
            armed.append(u.reg_read(UC_ARM_REG_R1))
            u.reg_write(UC_ARM_REG_R0, 1)
            u.reg_write(UC_ARM_REG_PC, u.reg_read(UC_ARM_REG_LR))
        h = b.uc.hook_add(UC_HOOK_CODE, on_xfer, begin=s["usbd_edpt_xfer"], end=s["usbd_edpt_xfer"])
        for i in range(3):
            b.uc.mem_write(itf + 12 * i, bytes([i, 0x81 + i, 0x01 if i == 2 else 0, 0]))
        b.run(start=s["hidd_xfer_cb"], args=(0, 0x01, 1), count=200000)  # XFER_RESULT_FAILED
        b.uc.hook_del(h)
        check(armed == [0x01], f"raw HID OUT endpoint armed again after a failed transfer (Wooting 106d433ac, in 0.20.0; {armed})")
    else:
        check(False, "hidd_xfer_cb / _hidd_itf not found for the HID OUT re-arm check")


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "wooting-80he"
    kb = json.loads((ROOT / "fw" / "keyboards" / "wooting-80he" / "keyboard.json").read_text())
    b = Board(out)
    s = b.syms

    # 1. Start-up. No interrupts run here, so the scan never finishes on its
    # own: adc_initialized is set when analog_init starts waiting for it.
    b.stop.add(s["hid_task"])
    b.uc.hook_add(UC_HOOK_CODE, lambda u, a, sz, d: b.w8(s["adc_initialized"], 1),
                  begin=s["analog_init"], end=s["analog_init"] + 0x400)
    # SysTick does not run either: each timer_read() is one millisecond later
    tm = s["timer_ms"]
    b.uc.hook_add(UC_HOOK_CODE, lambda u, a, sz, d: u.mem_write(
        tm, struct.pack("<I", (struct.unpack("<I", bytes(u.mem_read(tm, 4)))[0] + 1) & 0xFFFFFFFF)),
                  begin=s["timer_read"], end=s["timer_read"])
    b.run()
    pc = b.uc.reg_read(UC_ARM_REG_PC)
    check(pc & ~1 == s["hid_task"], f"reached the main loop (pc {pc:#x})")
    check(b.writes(VTOR) and b.writes(VTOR)[0] == BASE, "VTOR = 0x08008000")
    pll = b.shadow.get(RCU_PLL, 0)
    check(pll == 25 | 400 << 6 | 1 << 22 | 9 << 24, f"RCU_PLL {pll:#010x} = HXTAL/25*400/2, Q 9")
    check(b.shadow.get(RCU_CFG0, 0) & 3 == 2, "system clock = PLL")
    check(b.shadow.get(PMU_CTL, 0) & (3 << 16) == 3 << 16, "high-drive mode on")
    check(not (b.shadow.get(GPIOB + 0x14, 0) >> 8) & 1 and gpio_mode(b, GPIOB, 8) == 1,
          "PB8 (LED driver enable) output low")
    check((b.shadow.get(GPIOC + 0x14, 0) >> 10) & 1 == 1 and gpio_mode(b, GPIOC, 10) == 1,
          "PC10 (ULPI PHY line) output high")
    ulpi = [(GPIOA, 3), (GPIOA, 5), (GPIOB, 0), (GPIOB, 1), (GPIOB, 5), (GPIOB, 10), (GPIOB, 11),
            (GPIOB, 12), (GPIOB, 13), (GPIOC, 0), (GPIOC, 2), (GPIOC, 3)]
    check(all(gpio_mode(b, p, n) == 2 and gpio_af(b, p, n) == 10 for p, n in ulpi), "ULPI pins on AF10")
    check(0xCCCC in b.writes(FWDGT_CTL) and b.shadow.get(FWDGT_RLD) == 2000, "watchdog armed, 2000 counts")
    bad = [a for a in b.flash_writes if not WL_START <= a < WL_END]
    check(not bad, f"flash written only in the settings sector ({len(b.flash_writes)} writes)")
    ob = [a for a, _ in b.log if a in (FMC + 0x08, FMC + 0x14, FMC + 0x18)]
    check(not ob, "option-byte registers never touched")
    dcfg, gccfg = b.shadow.get(0x40040800, 0), b.shadow.get(0x40040038, 0)
    check(dcfg & 3 == 0 and dcfg & (1 << 14), f"USBHS DCFG {dcfg:#x}: high speed, XCVRDLY (ULPI)")
    check(gccfg & (1 << 21) and not gccfg & (1 << 16), f"USBHS GCCFG {gccfg:#x}: VBUS ignored, internal PHY off")
    enables = [(GPIOB, 14), (GPIOB, 15), (GPIOC, 6), (GPIOC, 7), (GPIOC, 8), (GPIOC, 9)]
    check(all(gpio_mode(b, p, n) == 1 and not (b.shadow.get(p + 0x14, 0) >> n) & 1 for p, n in enables),
          "all six multiplexer enables on (low)")

    usb_checks(b)

    # 2. Multiplexer scan
    matrix = kb["analog"]["mux"]["matrix"]  # [input][address] -> key + 1
    adc_buf, adc_vals, cur = s["adc_buffer"], s["adc_values"], s["current_mux_channel"]
    ok = True
    for addr in range(16):
        b.w8(cur, addr)
        raw = [2048 + (-1) ** i * (100 * i + addr) for i in range(6)]
        for n in range(2):  # 2x oversampling
            for i in range(6):
                b.w16(adc_buf + 2 * (n * 6 + i), raw[i])
        b.shadow[DMA1_INTF0] = 1 << 5
        b.run(start=s["DMA1_Channel0_IRQHandler"], count=20000)
        for i in range(6):
            k = matrix[i][addr]
            if k and b.r16(adc_vals + 2 * (k - 1)) != 2048 + abs(raw[i] - 2048):
                ok = False
        nxt = (addr + 1) % 16
        lines = (b.shadow.get(GPIOA + 0x14, 0) >> 8) & 0xF
        if lines != nxt or b.r8(cur) != nxt:
            ok = False
    check(ok, "each address: 6 readings folded into the right keys, address lines advance")
    check(b.shadow.get(TIMER9_CTL0, 0) & 1, "settle timer started after each column")

    # 3. Flash rules
    b.log.clear()
    b.flash_writes.clear()
    erase, write = s["flash_erase"], s["flash_write"]
    refused = all(b.run(start=erase, args=(n,), count=200000) == 0 for n in range(10))
    refused &= b.run(start=erase, args=(11,), count=200000) == 0
    check(refused and not [v for a, v in b.log if a == FMC + 0x10 and v & (1 << 16)],
          "flash_erase refuses sectors 0-9 and 11, never starts")
    check(b.run(start=write, args=(0x8000, RAM, 1), count=200000) == 0
          and b.run(start=write, args=(0xBFFFC, RAM, 1), count=200000) == 0
          and not b.flash_writes, "flash_write refuses addresses below 0x080C0000")
    check(b.run(start=erase, args=(10,), count=2_000_000) == 1, "flash_erase(10) accepted")
    ctl = [v for a, v in b.log if a == FMC + 0x10 and v & 2]
    check(ctl and (ctl[-1] >> 3) & 0x1F == 10, "sector erase issued for sector 10")

    # 4. Update mode
    b.log.clear()
    b.run(start=s["board_enter_bootloader"], count=5000)
    check(b.writes(RTC_BKP0) == [0x504], "RTC_BKP0 = 0x504")
    check(b.writes(RTC_BKP2) == [0], "RTC_BKP2 = 0 (recovery key combination stays on)")
    check(any(v & 0xFFFF0004 == 0x05FA0004 for v in b.writes(AIRCR)), "system reset requested")

    print(f"{failures} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
