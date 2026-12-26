#!/usr/bin/env python3
# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.

"""Run the Soul CH58x HS build in Unicorn (RISC-V 32) on a model of a WCH
CH585, and show a PC enumerating it on the chip's high-speed USB device
controller at 480 Mbit/s with the 125 us (8000 Hz) report endpoints.

    python3 -I fw/keyboards/soul-ch58x-hs/tests/check_ch58x_hs_emu.py [build/soul-ch58x-hs]

The chip model (flash controller, safe access, clocks, SysTick, GPIO, ADC,
the full-speed controller, the RongYuan boot's start rule) is the one of
fw/keyboards/soul-ch58x/tests/check_ch58x_emu.py, loaded from there. This
file adds the CH585: chip id 0x85 and the high-speed controller at
0x40009000 as the CH585/CH584 datasheet (V1.6, chapter 18) describes it:

  - per endpoint and direction a control byte whose DONE / NAK_ACT bits
    (7, 6) are RW0 (a 0 written clears them, a 1 written keeps them) and
    whose receive "toggle matched" (bit 4) and endpoint-0 "SETUP" (bit 3)
    bits are read-only;
  - the transfer flag (R8_USB2_INT_FG bit 4) is read-only and set while any
    DONE bit is; the other flags clear by writing 1;
  - R8_USB2_MIS_ST bit 7: the link is at high speed.

The PC model plays the controller's side of each transaction: it puts a
SETUP into endpoint 0's DMA buffer and sets RX DONE + SETUP, takes IN data
from the transmit DMA buffer only while the answer is ACK and checks the
data toggle the firmware set against the one USB expects, sets "toggle
matched" on OUT packets as the hardware compares them, then runs the
driver's interrupt handler and TinyUSB's task.

Checks:
  1. image: Soul's info block says "high-speed driver in" (flag 0x08), the
     rest of the layout as soul-ch58x
  2. CH585, the PC on the high-speed pins (PB12 / PB13 held low by its
     pull-downs): the high-speed controller set up (PLL, PB12 / PB13 to
     USB, link out of reset, device + DMA on, high speed asked for, its
     interrupt 37 enabled, manual toggles, endpoint 0's buffer in RAM), the
     full-speed controller held in reset with PB10 / PB11 not given to USB
  3. enumeration at high speed: bus reset (speed read at the first SETUP),
     device descriptor (USB 2.0, 64-byte endpoint 0), SET_ADDRESS taking
     effect after its status stage, device qualifier, configuration
     descriptor in 64-byte packets with every report endpoint at bInterval
     1 = 125 us = 8000 Hz, the other-speed configuration (full speed:
     bInterval 1 = 1 ms), SET_CONFIGURATION, mounted, TinyUSB speed HIGH,
     Soul's rate report "high speed, 8 kHz"; a keyboard report sent twice
     on its IN endpoint (DATA0 then DATA1); OUT packets with the right and a
     wrong toggle; a second bus reset clears the address
  4. CH585, the PC on the full-speed pins (PB10 / PB11 low): the full-speed
     controller chosen, the high-speed one held in reset; enumeration through
     the full-speed driver (soul-ch58x's PC model), 1000 Hz reported
  5. CH585, no PC heard: after 2 s Soul moves to the other port, after 2 s
     more back, with no reset (the safety net's count unchanged); a bus reset
     on the port in use then keeps it there
  6. CH584 (no high-speed block): the full-speed path only, the high-speed
     registers never touched, enumeration through the full-speed driver
  7. update mode on the high-speed port: off the bus first (device enable
     off), the RongYuan flag written, a software reset

Untested on hardware: this only shows the code does what it was written to
do on this model of the chip.
"""

from __future__ import annotations

import importlib.util
import os
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve()
ROOT = HERE.parents[4]
FS_CHECK = ROOT / "fw" / "keyboards" / "soul-ch58x" / "tests" / "check_ch58x_emu.py"

spec = importlib.util.spec_from_file_location("check_ch58x_emu", FS_CHECK)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

RAM_BASE, SYS, USB, PFIC = base.RAM_BASE, base.SYS, base.USB, base.PFIC
RY_APP, F_CPU = base.RY_APP, base.F_CPU
HS = 0x40009000
HS_END = 0x40009300
TXC = lambda n: HS + 0x9E + 4 * n  # noqa: E731
RXC = lambda n: HS + 0x9F + 4 * n  # noqa: E731
TLEN = lambda n: HS + 0x9C + 4 * n  # noqa: E731
RXLEN = lambda n: HS + 0x7C + 4 * n  # noqa: E731
RXDMA = lambda n: HS + 0x20 + 4 * n  # noqa: E731  (n = 0: endpoint 0's buffer)
TXDMA = lambda n: HS + 0x3C + 4 * n  # noqa: E731
PB = SYS + 0xC0

check = base.check
FAILS = base.FAILS


class Run(base.Run):
    """The CH584 model plus chip id, the high-speed controller and a PC's
    pull-downs on one USB pair."""

    def __init__(self, chip, syms, sites, chip_id=0x85, pc="hs", **kw):
        self.chip_id, self.pc = chip_id, pc
        self.hs_touched = 0
        super().__init__(chip, syms, sites, **kw)

    def hs_done(self) -> bool:
        return any(self.get(TXC(n)) & 0x80 or self.get(RXC(n)) & 0x80 for n in range(8))

    def rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if a == SYS + 0x41:
            return self.chip_id
        if HS <= a < HS_END:
            if self.chip_id != 0x85:
                self.hs_touched += 1
            if a == HS + 8 and size == 1:
                return (self.get(a) & ~0x10) | (0x10 if self.hs_done() else 0)
        if a == PB + 4 and size == 4:  # GPIOB input levels: all 32 bits, a PC's pull-downs
            d, o, pu = u32(self, PB), u32(self, PB + 8), u32(self, PB + 0x10)
            v = (o & d) | (pu & ~d)
            if self.pc == "fs":
                v &= ~((1 << 10) | (1 << 11))
            elif self.pc == "hs":
                v &= ~((1 << 12) | (1 << 13))
            return v & 0xFFFFFFFF
        return super().rd(uc, off, size, _)

    def wr(self, uc, off, size, value, _):
        a = 0x40000000 + off
        if HS <= a < HS_END:
            if self.chip_id != 0x85:
                self.hs_touched += 1
            if a == HS and self.get(HS) & 0x20 and not value & 0x20:
                self.events.append("pullup-off")
            if a == HS + 8 and size == 1:  # INT_FG: write 1 to clear (bit 4 read-only)
                self.regs[a] = self.get(a) & ~(value & 0xEF) & 0xFF
                return
            if size == 1 and HS + 0x9E <= a < HS + 0xBC and (a - HS - 0x9E) % 4 in (0, 1):
                old = self.get(a)
                rx = (a - HS - 0x9E) % 4 == 1
                ro = (0x38 if a == RXC(0) else 0x30) if rx else 0x00
                self.regs[a] = (old & ro) | (value & ~ro & 0x3F) | (old & value & 0xC0)
                return
        super().wr(uc, off, size, value, _)


def u16(r, a):
    return r.get(a) | (r.get(a + 1) << 8)


def u32(r, a):
    return sum(r.get(a + i) << (8 * i) for i in range(4))


class HostHS:
    """A PC on the high-speed port (see the module text)."""

    def __init__(self, r: Run):
        self.r = r
        self.in_tog = {}   # endpoint -> the toggle USB expects next
        self.out_tog = {}

    def run(self, st: int) -> bool:
        r = self.r
        r.regs[HS + 9] = st
        stop, _ = r.call("dcd_int_handler", 0)
        stop2, _ = r.call("tud_task_ext", 0, 0)
        return stop == "returned" and stop2 == "returned" and not r.hs_done()

    def bus_reset(self, high=True) -> bool:
        r = self.r
        r.regs[HS + 10] = 0x80 if high else 0x00  # MIS_ST: high speed after the chirp
        r.regs[HS + 8] = r.get(HS + 8) | 0x01
        stop, _ = r.call("dcd_int_handler", 0)
        stop2, _ = r.call("tud_task_ext", 0, 0)
        return stop == stop2 == "returned" and not r.get(HS + 8) & 0x01

    def setup(self, pkt: bytes) -> bool:
        r = self.r
        r.uc.mem_write(u32(r, RXDMA(0)), pkt)
        r.regs[RXC(0)] = (r.get(RXC(0)) & 0x07) | 0x80 | 0x08 | 0x10
        r.regs[RXLEN(0)], r.regs[RXLEN(0) + 1] = 8, 0
        self.in_tog[0] = self.out_tog[0] = 1
        return self.run(0x00)

    def in_packet(self, ep: int) -> bytes | None:
        """One IN token: the data if the endpoint answers ACK with the
        right toggle, else None."""
        r = self.r
        c = r.get(TXC(ep))
        if c & 0x03 != 0x02:
            return None
        tog = (c >> 2) & 1
        if tog != self.in_tog.get(ep, 0):
            check(False, f"IN EP{ep}: DATA{tog} sent, DATA{self.in_tog.get(ep, 0)} expected")
            return None
        n = u16(r, TLEN(ep))
        buf = u32(r, RXDMA(0) if ep == 0 else TXDMA(ep))
        data = bytes(r.uc.mem_read(buf, n))
        self.in_tog[ep] = tog ^ 1
        r.regs[TXC(ep)] = c | 0x80
        if not self.run(0x10 | ep):
            return None
        return data

    def in_data(self, limit: int = 32) -> bytes | None:
        out = b""
        for _ in range(limit):
            d = self.in_packet(0)
            if d is None:
                return None
            out += d
            if len(d) < 64:
                return out
        return None

    def out_packet(self, ep: int, data: bytes, tog: int | None = None) -> bool:
        r = self.r
        c = r.get(RXC(ep))
        if c & 0x03 != 0x02:
            return False
        if tog is None:
            tog = self.out_tog.get(ep, 0)
        match = ((c >> 2) & 1) == tog
        if data:
            r.uc.mem_write(u32(r, RXDMA(ep)), data)
        r.regs[RXLEN(ep)], r.regs[RXLEN(ep) + 1] = len(data) & 0xFF, len(data) >> 8
        r.regs[RXC(ep)] = (c & ~0x18 & 0xFF) | 0x80 | (0x10 if match else 0)
        if match:
            self.out_tog[ep] = tog ^ 1
        return self.run(ep)

    def status_out(self) -> bool:
        return self.out_packet(0, b"")

    def status_in(self) -> bool:
        return self.in_packet(0) == b""


def endpoints(cfg: bytes) -> list[tuple[int, int, int, int]]:
    eps, i = [], 0
    while cfg and i + 1 < len(cfg) and cfg[i]:
        if cfg[i + 1] == 5:
            eps.append((cfg[i + 2], cfg[i + 3] & 3, struct.unpack_from("<H", cfg, i + 4)[0], cfg[i + 6]))
        i += cfg[i]
    return eps


def get_config(h: HostHS, kind: int) -> bytes | None:
    h.setup(bytes([0x80, 6, 0, kind, 0, 0, 255, 0]))
    cfg = h.in_data()
    h.status_out()
    return cfg


def hs_enumerate(r: Run, syms: dict[str, int]) -> None:
    print(" -- a PC enumerates the keyboard at high speed (dcd_ch58x_hs.c)")
    h = HostHS(r)
    check(h.bus_reset(), "bus reset handled (flag cleared)")
    check(r.get(HS + 3) == 0, "  address 0")
    ok = h.setup(bytes([0x80, 6, 0, 1, 0, 0, 64, 0]))
    check(ok, "SETUP taken (RX DONE cleared, transfer flag down)")
    c0, r0 = r.get(TXC(0)), r.get(RXC(0))
    check(c0 & 0x04 and c0 & 0x03 == 0x02 and r0 & 0x04,
          f"  data stage loaded with DATA1, status stage expects DATA1 (TX {c0:#04x}, RX {r0:#04x})")
    dev = h.in_data()
    check(dev is not None and len(dev) == 18 and dev[1] == 1, f"device descriptor sent ({len(dev or b'')} bytes)")
    if dev:
        bcd, mps0 = struct.unpack_from("<H", dev, 2)[0], dev[7]
        vid, pid = struct.unpack_from("<HH", dev, 8)
        check(bcd >= 0x0200 and mps0 == 64, f"  USB {bcd >> 8}.{(bcd >> 4) & 0xF}{bcd & 0xF}, endpoint 0 {mps0} bytes")
        check((vid, pid) == (0x1209, 0x0001), f"  VID:PID {vid:04x}:{pid:04x}")
    check(h.status_out(), "  status stage (OUT, zero length, DATA1) accepted")
    stop, speed = r.call("tud_speed_get")
    check(stop == "returned" and speed == 2, f"TinyUSB: high speed (speed {speed}, read at the first SETUP)")
    ok = h.setup(bytes([0x00, 5, 9, 0, 0, 0, 0, 0]))
    check(ok and r.get(HS + 3) == 0, "SET_ADDRESS: still address 0 before the status stage")
    check(h.status_in() and r.get(HS + 3) == 9, f"  address {r.get(HS + 3)} after the status stage")
    h.setup(bytes([0x80, 6, 0, 6, 0, 0, 10, 0]))
    q = h.in_data()
    h.status_out()
    check(q is not None and len(q) == 10 and q[1] == 6, f"device qualifier descriptor ({len(q or b'')} bytes)")
    cfg = get_config(h, 2)
    total = struct.unpack_from("<H", cfg, 2)[0] if cfg and len(cfg) >= 4 else -1
    check(cfg is not None and len(cfg) == min(total, 255) and cfg[1] == 2,
          f"configuration descriptor in 64-byte packets ({len(cfg or b'')} of {total} bytes)")
    eps = endpoints(cfg or b"")
    check(eps and all((a & 0x7F) < 8 and t == 3 and mps <= 64 for a, t, mps, _ in eps),
          f"endpoints fit the controller (interrupt, at most 64 bytes, 1..7): {[hex(a) for a, _, _, _ in eps]}")
    check(eps and all(iv == 1 for _, _, _, iv in eps),
          f"every report endpoint bInterval 1 at high speed = 125 us = 8000 Hz ({[iv for *_, iv in eps]})")
    osc = get_config(h, 7)
    oeps = endpoints(osc or b"")
    check(osc is not None and osc[1] == 7 and oeps and all(iv == 1 for *_, iv in oeps),
          "other-speed configuration (full speed): bInterval 1 = 1 ms")
    h.setup(bytes([0x00, 9, 1, 0, 0, 0, 0, 0]))
    check(h.status_in(), "SET_CONFIGURATION: status stage")
    stop, mounted = r.call("tud_mounted")
    check(stop == "returned" and mounted == 1, "TinyUSB: mounted")
    tx_en, rx_en = u16(r, HS + 0x10), u16(r, HS + 0x12)
    ins = [a & 0x7F for a, *_ in eps if a & 0x80]
    outs = [a for a, *_ in eps if not a & 0x80]
    check(all(tx_en >> n & 1 for n in ins) and all(rx_en >> n & 1 for n in outs),
          f"endpoints enabled (TX_EN {tx_en:#06x}, RX_EN {rx_en:#06x})")
    check(all(RAM_BASE <= u32(r, TXDMA(n)) < RAM_BASE + 96 * 1024 and u32(r, TXDMA(n)) % 4 == 0 for n in ins) and
          all(RAM_BASE <= u32(r, RXDMA(n)) < RAM_BASE + 96 * 1024 and u32(r, RXDMA(n)) % 4 == 0 for n in outs),
          "endpoint DMA buffers in RAM, 4-byte aligned")
    check(all(u32(r, HS + 0x5C + 4 * n) == 64 for n in outs), "OUT endpoints: receive limit 64 bytes")
    check(all(r.get(RXC(n)) & 0x03 == 0x02 for n in outs), "OUT endpoints answer ACK (a transfer is waiting)")
    buf = RAM_BASE + 96 * 1024 - 0x400
    out = bytes(64)
    stop, rate = r.call("sa_hw_usb_rate", buf)
    rate = bytes(r.uc.mem_read(buf, 2))
    check(stop == "returned" and rate[0] == 2 and rate[1] == 8,
          f"Soul's rate report: link {'high' if rate[0] == 2 else 'full'} speed, {rate[1]} kHz")
    # A keyboard report: 125 us later the PC's IN token takes it
    kb = ins[0] if ins else 1
    for k, tog in ((4, 0), (5, 1)):
        r.uc.mem_write(buf, bytes([0, 0, k, 0, 0, 0, 0, 0]))
        stop, ok = r.call("tud_hid_n_report", 0, 0, buf, 8)
        c = r.get(TXC(kb))
        check(stop == "returned" and ok == 1 and c & 0x03 == 0x02 and (c >> 2) & 1 == tog,
              f"keyboard report on EP{kb} IN loaded: ACK, DATA{(c >> 2) & 1} (TX {c:#04x})")
        d = h.in_packet(kb)
        check(d is not None and len(d) == 8 and d[2] == k, f"  the PC's IN token takes it ({(d or b'').hex()})")
    # OUT on the raw HID endpoint: right toggle taken, a repeat dropped
    if outs:
        ep = outs[0]
        before = r.get(RXC(ep)) & 0x04
        check(h.out_packet(ep, out), f"OUT on EP{ep}: taken")
        check((r.get(RXC(ep)) & 0x04) != before, "  expected toggle moved on")
        after = r.get(RXC(ep)) & 0x04
        h.r.regs[RXC(ep)] = (h.r.get(RXC(ep)) & ~0x03) | 0x02  # (ACK again for the repeat)
        h.out_packet(ep, out, tog=before >> 2)
        check((r.get(RXC(ep)) & 0x04) == after, "  a repeat (toggle mismatch) dropped, toggle kept")
    check(h.bus_reset() and r.get(HS + 3) == 0 and u16(r, HS + 0x10) == 1,
          "a second bus reset: address 0, only endpoint 0 on")
    check(not r.bad, "flash: " + ("; ".join(sorted(set(r.bad))[:4]) or "nothing outside Soul's pages"))


def hs_setup_state(r: Run, syms: dict[str, int]) -> None:
    pin = u16(r, SYS + 0x1A)
    check(r.get(HS + 0x200) == 0x04, f"high-speed PHY PLL on (PLL_CTRL {r.get(HS + 0x200):#04x})")
    check(pin & 0x20 and not pin & 0x80, f"PB12 / PB13 to the high-speed USB, PB10 / PB11 not (PIN_CONFIG {pin:#06x})")
    check(r.get(HS) == 0x38, f"controller: device + DMA on, PHY on, link out of reset, no LPM (CTRL {r.get(HS):#04x})")
    check(r.get(HS + 1) == 0x01, "high speed asked for (BASE_MODE 1)")
    check(r.get(HS + 2) == 0x13, f"interrupts: bus reset, suspend, transfer (INT_EN {r.get(HS + 2):#04x})")
    check(u16(r, HS + 0x14) == 0 and u16(r, HS + 0x16) == 0, "toggles kept by hand (auto toggle off)")
    d0 = u32(r, RXDMA(0))
    check(RAM_BASE <= d0 < RAM_BASE + 96 * 1024 and d0 % 4 == 0 and u32(r, HS + 0x5C) == 64,
          f"endpoint 0 buffer in RAM ({d0:#x}), 64 bytes")
    check(r.get(TXC(0)) & 0x03 == 0 and r.get(RXC(0)) & 0x03 == 0, "endpoint 0 NAKs until a SETUP")
    ienr1 = r.regs.get(PFIC + 0x104, 0)
    check(ienr1 & (1 << 5) and not r.regs.get(PFIC + 0x100, 0) & (1 << 22),
          "interrupt 37 (high-speed device) on, 22 (full speed) off")
    check(r.get(USB) & 0x06 == 0x06 and not r.get(USB) & 0x20, "full-speed controller held in reset, no pull-up")


def main() -> None:
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "soul-ch58x-hs"
    if not folder.is_absolute():
        folder = ROOT / folder
    elf, binf = folder / "firmware.elf", folder / "firmware.bin"
    if not elf.exists():
        print(f"{folder} not built (python3 build.py -k soul-ch58x-hs)")
        sys.exit(1)
    syms = base.symbols(elf)
    image = binf.read_bytes()
    sites = base.qingke_csr_sites(elf)
    own = syms["_ch58x_own_flash"]
    print(f"== {folder.name}: image {len(image)} bytes at {RY_APP:#x}, own pages {own:#x}")

    # 1. image
    check(image[0x1A0:0x1A8] == b"SOULCH58" and image[0x1A9] & 0x0A == 0x0A,
          f"info block: RongYuan boot image with the high-speed driver (flags {image[0x1A9]:#04x})")
    check(image[0x300:0x310] == base.LABEL and RY_APP + len(image) <= own, "label at 0x5300, image before Soul's pages")
    check(base.boot_model(base.Chip(image).flash) == "app", "boot model starts it")

    # 2. CH585, PC on the high-speed pins
    print(" -- CH585, a PC on PB12 / PB13")
    chip = base.Chip(image)
    r = Run(chip, syms, sites, chip_id=0x85, pc="hs")
    stop = r.go(RY_APP)
    check(stop == "loop", f"reaches the main loop ({stop})")
    if stop != "loop":
        print(f"\n{len(FAILS)} failed")
        sys.exit(1)
    hs_setup_state(r, syms)
    # 3. a PC enumerates it (second boot: the settings are in place)
    r2 = Run(chip, syms, sites, chip_id=0x85, pc="hs")
    check(r2.go(RY_APP) == "loop", "second boot reaches the main loop")
    hs_enumerate(r2, syms)
    stop, _ = r2.call("ch58x_rescue_task")
    check(stop == "returned" and chip.keep == 0xA0, f"set up by the PC: the safety net's count cleared ({chip.keep:#04x})")

    # 4. CH585, PC on the full-speed pins
    print(" -- CH585, a PC on PB10 / PB11")
    chip = base.Chip(image)
    r = Run(chip, syms, sites, chip_id=0x85, pc="fs")
    stop = r.go(RY_APP)
    pin = u16(r, SYS + 0x1A)
    check(stop == "loop" and pin & 0x80 and not pin & 0x20 and r.get(USB) & 0x21 == 0x21,
          f"full-speed controller chosen (PIN_CONFIG {pin:#06x}, USB_CTRL {r.get(USB):#04x})")
    check(r.get(HS) & 0x07 == 0x07 and not r.get(HS) & 0x20 and r.get(HS + 0x200) == 0,
          "high-speed controller held in reset, PLL off")
    check(r.regs.get(PFIC + 0x100, 0) & (1 << 22) and not r.regs.get(PFIC + 0x104, 0) & (1 << 5),
          "interrupt 22 (full speed) on, 37 off")
    base.usb_host(r, quiet=True)
    stop, mounted = r.call("tud_mounted")
    check(stop == "returned" and mounted == 1, "enumerated through the full-speed driver: mounted")
    buf = RAM_BASE + 96 * 1024 - 0x400
    r.call("sa_hw_usb_rate", buf)
    rate = bytes(r.uc.mem_read(buf, 2))
    check(rate[0] == 1 and rate[1] == 1, f"  rate report: full speed, {rate[1]} kHz")

    # 5. no PC: the other port every 2 s, no reset
    print(" -- CH585, no PC heard")
    chip = base.Chip(image)
    r = Run(chip, syms, sites, chip_id=0x85, pc=None, loops=10**9)
    r.time_scale = 200
    hs_sym, resets_sym = syms["board_hs"], syms["ch58x_usb_bus_resets"]
    seen: list[int] = []
    t_switch: list[int] = []
    heard: dict[str, int] = {}

    def ms() -> int:
        return r.cycles * 1000 // F_CPU

    def watch(uc, addr, size, _):
        v = r.uc.mem_read(hs_sym, 1)[0]
        if not seen or seen[-1] != v:
            seen.append(v)
            t_switch.append(ms())
        if "at" not in heard and len(seen) >= 3 and ms() > t_switch[-1] + 300:
            # A PC resets the bus on the port in use (the driver's counter,
            # as the interrupt would leave it)
            r.uc.mem_write(resets_sym, (1).to_bytes(4, "little"))
            heard["at"], heard["port"], heard["switches"] = ms(), v, len(seen)
        if "at" in heard and ms() > heard["at"] + 3000:
            r.stop = "watched"
            uc.emu_stop()
    r.uc.hook_add(base.UC_HOOK_CODE, watch, begin=syms["board_task"], end=syms["board_task"])
    stop = r.go(RY_APP, 900_000_000)
    gaps = [b - a for a, b in zip(t_switch, t_switch[1:])]
    check(stop == "watched" and seen[:3] == [1, 0, 1],
          f"high speed first, then full speed, then high speed again ({seen[:3]}, {stop})")
    # (time runs 200 times too fast here: one pass of the main loop is up to 0.4 s)
    check(len(gaps) >= 2 and all(1600 <= g <= 2800 for g in gaps[:2]), f"  about 2 s apart ({gaps[:2]} ms)")
    check("reset" not in r.events and chip.keep == 0xA1 and not r.bad,
          f"  no reset, no flash write outside Soul's pages (keep {chip.keep:#04x})")
    check(heard.get("switches") == len(seen) and heard.get("port") == 1,
          f"a bus reset heard on the high-speed port: stays there 3 s later ({len(seen)} states seen)")
    pin = u16(r, SYS + 0x1A)
    check(pin & 0x20 and not pin & 0x80 and r.get(HS) & 0x20 and r.get(USB) & 0x06 == 0x06,
          "  high-speed controller on the bus, full-speed one in reset")

    # 6. CH584: full speed only
    print(" -- CH584 (no high-speed block)")
    chip = base.Chip(image)
    r = Run(chip, syms, sites, chip_id=0x84, pc="hs")
    stop = r.go(RY_APP)
    pin = u16(r, SYS + 0x1A)
    check(stop == "loop" and pin & 0x80 and not pin & 0x20, f"full-speed controller (PIN_CONFIG {pin:#06x})")
    check(r.hs_touched == 0, f"high-speed registers never touched ({r.hs_touched} accesses)")
    base.usb_host(r, quiet=True)
    stop, mounted = r.call("tud_mounted")
    check(stop == "returned" and mounted == 1 and r.hs_touched == 0, "enumerated through the full-speed driver")

    # 7. update mode from the high-speed port
    print(" -- update mode on the high-speed port")
    chip = base.Chip(image)
    r = Run(chip, syms, sites, chip_id=0x85, pc="hs")
    r.go(RY_APP)
    r.events.clear()
    r.time_scale = 50
    stop, _ = r.call("board_enter_bootloader")
    check(stop == "reset" and r.events[:1] == ["pullup-off"],
          f"off the bus first (device enable off), then a software reset ({r.events})")
    check(chip.snap(base.RY_FLAG, 8) == struct.pack("<I", 0x55AA55AA) + base.DEV_ID and
          base.boot_model(chip.flash) == "boot", "flag written, board id kept: RongYuan's boot next")

    print(f"\n{len(FAILS)} failed" if FAILS else "\nall checks passed")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    main()
