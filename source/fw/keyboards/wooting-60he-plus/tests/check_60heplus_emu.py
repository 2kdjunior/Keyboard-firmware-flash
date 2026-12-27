#!/usr/bin/env python3
"""Unicorn smoke test of the Wooting 60HE+ build (GD32F303 behind the Wooting
bootloader). Not a model of the chip: peripherals are a flat shadow memory
with the ready bits the start-up code polls, and no interrupts run (the
millisecond counter steps on each timer_read() instead of on SysTick).
Built and checked here only; untested on a keyboard.

    python3 build.py -k wooting-60he-plus --deps <deps>
    python3 fw/keyboards/wooting-60he-plus/tests/check_60heplus_emu.py [build/wooting-60he-plus]

Checks:
  1. Start from the reset vector at 0x08007000 up to the main loop: vector
     table base, the clock word (IRC8M/2 x 30 = 120 MHz, USB = PLL / 2.5 =
     48 MHz, APB1 / 2), high-drive mode, SWD-only remap (frees PA15), the USB
     pull-up PA15 driven low first and high once TinyUSB connects, LED driver
     enable PB5 low, the four multiplexer enables on (low) at 2 MHz, the ADC
     oversampling 8x, watchdog armed, no flash write outside the settings
     area 0x0806C000-0x0807FFFF, no option-byte register or bit touched.
  2. USB: after a bus reset, opening every endpoint Soul uses (3 HID IN, raw
     HID OUT, XInput IN/OUT) fits the 512-byte packet memory.
  3. The multiplexer scan: each DMA-complete interrupt stores the 4 readings
     of one address in the right keys, folded around the reference (PA4)
     reading, and moves the address lines on; a reference of 0 falls back
     to 2482. Then "always reading" (scripts/wooting_live.py).
  4. flash_erase / flash_write refuse everything below the settings area
     (and so the bootloader, the app and Wooting's pages in bank 1).
  5. board_enter_bootloader writes 0x504 to BKP_DATA0, 0 to BKP_DATA2 and
     resets.
  6. board_read_memory: the bootloader and Wooting's pages can be read, the
     app area cannot, and nothing past the chip's real flash size.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_HOOK_MEM_WRITE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_SP

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "fw" / "scripts"))
from wooting_live import live_checks  # noqa: E402
BASE = 0x08007000
RET = 0x08000000  # bootloader area, used as a return address that ends a run
RAM, RAM_SIZE = 0x20000000, 0x18000
WL_START, WL_END = 0x0806C000, 0x08080000

RCU = 0x40021000
RCU_CTL, RCU_CFG0, RCU_APB1EN, RCU_ADDCTL = RCU, RCU + 0x04, RCU + 0x1C, RCU + 0xC0
PMU_CTL, PMU_CS = 0x40007000, 0x40007004
FWDGT_CTL, FWDGT_PSC, FWDGT_RLD = 0x40003000, 0x40003004, 0x40003008
FMC = 0x40022000
FMC_KEY0, FMC_OBKEY, FMC_STAT0, FMC_CTL0 = FMC + 0x04, FMC + 0x08, FMC + 0x0C, FMC + 0x10
FMC_ADDR0, FMC_WP = FMC + 0x14, FMC + 0x20
BKP_DATA0, BKP_DATA2 = 0x40006C04, 0x40006C0C
AFIO_PCF0 = 0x40010004
GPIOA, GPIOB, GPIOC = 0x40010800, 0x40010C00, 0x40011000
ADC0_CTL1, ADC0_OVSAMPCTL = 0x40012408, 0x40012480
DMA0_INTF = 0x40020000
TIMER6_CTL0, TIMER6_CAR = 0x40001400, 0x4000142C
USBD, USBD_INTF = 0x40005C00, 0x40005C44
AIRCR, VTOR = 0xE000ED0C, 0xE000ED08


def symbols(elf: Path) -> dict[str, int]:
    out = subprocess.run(["arm-none-eabi-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    syms = {}
    for line in out.splitlines():
        p = line.split()
        if len(p) == 3:
            syms[p[2]] = int(p[0], 16)
    return syms


class Board:
    step = 0x1000    # cycles from one look at the cycle counter to the next

    def __init__(self, out: Path):
        self.syms = symbols(out / "firmware.elf")
        self.img = (out / "firmware.bin").read_bytes()
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(0x08000000, 0x100000)
        uc.mem_write(0x08000000, b"\xff" * 0x100000)
        uc.mem_write(0x08000000, b"BOOT" * 0x1C00)          # stand-in bootloader
        uc.mem_write(0x080FD000, b"WOOT" * 0xC00)           # stand-in Wooting pages
        uc.mem_write(BASE, self.img)
        uc.mem_map(RAM, RAM_SIZE)
        uc.mem_map(0x1FFFF000, 0x1000)
        uc.mem_write(0x1FFFF7E0, struct.pack("<H", 1024))   # flash density: 1024 KB (VG/VK part)
        uc.mem_write(0x1FFFF7E8, bytes(range(0x10, 0x1C)))  # unique ID
        self.shadow = {FMC_CTL0: 0x80}  # FMC_CTL0 locked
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
        elif a == FMC_STAT0:
            v = 0                                            # idle, no error
        elif a == FWDGT_CTL + 0x0C:
            v = 0                                            # FWDGT_STAT: not busy
        elif a == 0xE0001004:
            self.shadow[a] = (v + self.step) & 0xFFFFFFFF       # DWT_CYCCNT
        return (v >> (8 * (a & 3))) & ((1 << (8 * sz)) - 1)

    def _wr(self, a, sz, v):
        sh, mask = 8 * (a & 3), ((1 << (8 * sz)) - 1) << (8 * (a & 3))
        w = a & ~3
        self.log.append((a, v))
        if GPIOA <= a < GPIOA + 0x1C00 and a & 0x3FC in (0x10, 0x14):
            octl = (a & ~0x3FF) + 0x0C
            o = self.shadow.get(octl, 0)
            if a & 0x3FC == 0x10:   # BOP: set low half, clear high half
                o = (o | (v & 0xFFFF)) & ~(v >> 16)
            else:                   # BC: clear
                o &= ~(v & 0xFFFF)
            self.shadow[octl] = o
            return
        if w == USBD_INTF:          # interrupt flags: write 0 to clear
            self.shadow[w] = self.shadow.get(w, 0) & (v | ~mask)
            return
        if w == FMC_KEY0 and v == 0xCDEF89AB:
            self.shadow[FMC_CTL0] = self.shadow.get(FMC_CTL0, 0) & ~0x80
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

    def r32(self, a):
        return struct.unpack("<I", bytes(self.uc.mem_read(a, 4)))[0]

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


def gpio_cfg(b, port, pin):
    """The pin's 4-bit CTL/MD field (MD 0: input; 1: 10 MHz, 2: 2 MHz, 3: 50 MHz output)."""
    reg = port + (0 if pin < 8 else 4)
    return (b.shadow.get(reg, 0) >> (4 * (pin % 8))) & 0xF


def gpio_out(b, port, pin):
    return (b.shadow.get(port + 0x0C, 0) >> pin) & 1


def option_byte_writes(b):
    """Any write that could change option bytes: the option-byte key register,
    the write-protection register, or OBPG / OBER / MER in FMC_CTL0 (and the
    bank 1 FMC_CTL1, which this firmware never uses)."""
    bad = [(a, v) for a, v in b.log if a in (FMC_OBKEY, FMC_WP) or (FMC + 0x40 <= a < FMC + 0x60)]
    bad += [(a, v) for a, v in b.log if a == FMC_CTL0 and v & ((1 << 4) | (1 << 5) | (1 << 2) | (1 << 9))]
    return bad


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "wooting-60he-plus"
    kb = json.loads((ROOT / "fw" / "keyboards" / "wooting-60he-plus" / "keyboard.json").read_text())
    b = Board(out)
    s = b.syms

    # 1. Start-up. No interrupts run here, so the scan never finishes on its
    # own: adc_initialized is set when analog_init starts waiting for it.
    b.stop.add(s["hid_task"])
    b.uc.hook_add(UC_HOOK_CODE, lambda u, a, sz, d: b.w8(s["adc_initialized"], 1),
                  begin=s["analog_init"], end=s["analog_init"] + 0x400)
    tm = s["timer_ms"]
    b.uc.hook_add(UC_HOOK_CODE, lambda u, a, sz, d: u.mem_write(
        tm, struct.pack("<I", (struct.unpack("<I", bytes(u.mem_read(tm, 4)))[0] + 1) & 0xFFFFFFFF)),
                  begin=s["timer_read"], end=s["timer_read"])
    b.run()
    pc = b.uc.reg_read(UC_ARM_REG_PC)
    check(pc & ~1 == s["hid_task"], f"reached the main loop (pc {pc:#x})")
    check(b.writes(VTOR) and b.writes(VTOR)[0] == BASE, "VTOR = 0x08007000")
    cfg0 = b.shadow.get(RCU_CFG0, 0) & ~0xC
    adcpsc = cfg0 & ((3 << 14) | (1 << 28))
    want = (1 << 27) | (13 << 18) | (2 << 22) | (4 << 8) | 2
    check(cfg0 & ~((3 << 14) | (1 << 28)) == want,
          f"RCU_CFG0 {cfg0:#010x} = IRC8M/2 x30 (120 MHz), USB PLL/2.5 (48 MHz), APB1/2, PLL on")
    check(adcpsc == 1 << 14, "ADC clock APB2/4 = 30 MHz (limit 40 MHz)")
    check(not b.shadow.get(RCU_ADDCTL, 0) & 1, "USB clock from the PLL divider (CK48MSEL clear)")
    check(b.shadow.get(PMU_CTL, 0) & (3 << 16) == 3 << 16, "high-drive mode on")
    check((b.shadow.get(AFIO_PCF0, 0) >> 24) & 7 == 2, "SWD only, JTAG off (frees PA15)")
    usb_en = b.shadow.get(RCU_APB1EN, 0) & (1 << 23)
    check(usb_en, "USBD clock on")
    pa15 = [(a, v) for a, v in b.log if a in (GPIOA + 0x10, GPIOA + 0x14) and v & (1 << 15)]
    check(len(pa15) >= 2 and pa15[0][0] == GPIOA + 0x14 and pa15[-1][0] == GPIOA + 0x10,
          f"PA15 (USB D+ pull-up) low first, high once TinyUSB connects ({[hex(a) for a, _ in pa15]})")
    check(gpio_cfg(b, GPIOA, 15) & 3 and gpio_out(b, GPIOA, 15), "PA15 output, high")
    check(gpio_cfg(b, GPIOB, 5) & 3 and not gpio_out(b, GPIOB, 5), "PB5 (LED driver enable) output low")
    enables = [(GPIOB, 8), (GPIOB, 9), (GPIOC, 13), (GPIOC, 14)]
    check(all(gpio_cfg(b, p, n) == 2 and not gpio_out(b, p, n) for p, n in enables),
          "all four multiplexer enables on (low), 2 MHz outputs")
    check(all(gpio_cfg(b, GPIOA, n) == 0 for n in range(5)), "PA0-PA4 analog inputs")
    ovs = b.shadow.get(ADC0_OVSAMPCTL, 0)
    check(ovs & 1 and (ovs >> 2) & 7 == 1 and (ovs >> 5) & 0xF == 2,
          f"ADC oversampling on: 4x, shift 2 (OVSAMPCTL {ovs:#x})")
    check(b.shadow.get(TIMER6_CAR) == 120 * 4 - 1, "settle timer: 4 us at 120 MHz")
    check(0xCCCC in b.writes(FWDGT_CTL) and b.shadow.get(FWDGT_RLD) == 2000
          and b.shadow.get(FWDGT_PSC) == 3, "watchdog armed, 2000 counts at /32")
    bad = [a for a in b.flash_writes if not WL_START <= a < WL_END]
    check(not bad, f"flash written only in the settings area ({len(b.flash_writes)} writes)")
    check(not option_byte_writes(b), "option-byte key, write protection and option-byte bits never touched")

    # 2. USB packet memory: bus reset, then the endpoints SET_CONFIGURATION opens
    b.shadow[USBD_INTF] = 1 << 10  # RST
    b.run(start=s["dcd_int_handler"], args=(0,), count=200000)
    b.shadow[USBD_INTF] = 0
    after_reset = b.r16(s["ep_buf_ptr"])
    desc = RAM + 0x10000
    ok = []
    for ep, size in ((0x81, 64), (0x82, 64), (0x83, 64), (0x01, 64), (0x84, 32), (0x02, 32)):
        b.uc.mem_write(desc, bytes([7, 5, ep, 3, size, 0, 1]))
        ok.append(b.run(start=s["dcd_edpt_open"], args=(0, desc), count=200000) & 0xFF)
    end = b.r16(s["ep_buf_ptr"])
    check(after_reset == 64 + 128, f"after a bus reset: 64-byte table + EP0 64+64 (next free {after_reset})")
    check(all(ok) and end <= 512, f"all 6 endpoints open, packet memory used {end} of 512 bytes (opened {ok})")

    # 3. Multiplexer scan, folded around the reference reading
    matrix = kb["analog"]["mux"]["matrix"]  # [input][address] -> key + 1
    n_in = len(matrix)
    adc_buf, adc_vals, cur = s["adc_buffer"], s["adc_values"], s["current_mux_channel"]
    ok = True
    ref = 2400
    for addr in range(16):
        b.w8(cur, addr)
        raw = [ref + (-1) ** i * (100 * i + 7 * addr) for i in range(n_in)]
        for i in range(n_in):
            b.w16(adc_buf + 2 * i, raw[i])
        b.w16(adc_buf + 2 * n_in, ref)
        b.shadow[DMA0_INTF] = 1 << 1  # FTF
        b.run(start=s["DMA0_Channel0_IRQHandler"], count=20000)
        for i in range(n_in):
            k = matrix[i][addr]
            if k and b.r16(adc_vals + 2 * (k - 1)) != 2048 + abs(raw[i] - ref):
                ok = False
        nxt = (addr + 1) % 16
        octl_b = b.shadow.get(GPIOB + 0x0C, 0)
        lines = (octl_b & 1) | ((octl_b >> 1) & 1) << 1 | ((octl_b >> 10) & 1) << 2 | ((octl_b >> 11) & 1) << 3
        if lines != nxt or b.r8(cur) != nxt:
            ok = False
    check(ok, "each address: 4 readings folded around the reference into the right keys, PB0/PB1/PB10/PB11 advance")
    check(b.shadow.get(TIMER6_CTL0, 0) & 1, "settle timer started after each address")
    # Reference 0 (not wired / not read): fold around 2482
    b.w8(cur, 0)
    for i in range(n_in):
        b.w16(adc_buf + 2 * i, 2482 - 300)
    b.w16(adc_buf + 2 * n_in, 0)
    b.shadow[DMA0_INTF] = 1 << 1
    b.run(start=s["DMA0_Channel0_IRQHandler"], count=20000)
    k = next(matrix[i][0] for i in range(n_in) if matrix[i][0])
    check(b.r16(adc_vals + 2 * (k - 1)) == 2048 + 300, "reference reading 0: folded around 2482")
    # A transfer error only clears the flags
    b.w8(cur, 3)
    b.shadow[DMA0_INTF] = 1 << 3  # ERR
    b.run(start=s["DMA0_Channel0_IRQHandler"], count=20000)
    check(b.r8(cur) == 3, "DMA transfer error: no keys stored, address unchanged")

    # 3b. "Always reading"
    def lines():
        o = b.shadow.get(GPIOB + 0x0C, 0)
        return (o & 3) | (o >> 10 & 3) << 2

    def fill(v):
        for i, x in enumerate(v):
            b.w16(adc_buf + 2 * i, ref + x - 2048)
        b.w16(adc_buf + 2 * n_in, ref)
        b.shadow[DMA0_INTF] = 1 << 1

    live_checks(b, check, matrix, lines, fill, "DMA0_Channel0_IRQHandler", RAM + 0x12000)

    # 4. Flash rules (sector = 2 KB page index from 0x08000000)
    b.log.clear()
    b.flash_writes.clear()
    erase, write = s["flash_erase"], s["flash_write"]
    below = [0, 13, 14, 127, 128, 215, 256, 400, 506, 511]  # bootloader, app, free bank 0, bank 1
    refused = all(b.run(start=erase, args=(n,), count=200000) == 0 for n in below)
    check(refused and not [v for a, v in b.log if a == FMC_CTL0 and v & (1 << 6)],
          f"flash_erase refuses pages {below}, never starts")
    check(b.run(start=write, args=(0x7000, RAM, 4), count=200000) == 0
          and b.run(start=write, args=(0x6BFFC, RAM, 4), count=200000) == 0
          and b.run(start=write, args=(0x7FFFC, RAM, 8), count=200000) == 0
          and b.run(start=write, args=(0xFD000, RAM, 4), count=200000) == 0
          and not b.flash_writes, "flash_write refuses the app, below 0x0806C000, past 0x08080000 and Wooting's pages")
    check(b.run(start=erase, args=(216,), count=2_000_000) == 1, "flash_erase(216) accepted (0x0806C000)")
    addr = b.writes(FMC_ADDR0)
    check(addr == [0x0806C000], f"page erase issued at {[hex(a) for a in addr]}")
    check(b.run(start=write, args=(0x6C000, RAM, 8), count=2_000_000) == 1
          and b.flash_writes and all(WL_START <= a < WL_END for a in b.flash_writes),
          "flash_write in the settings area accepted, writes stay there")
    check(b.shadow.get(FMC_CTL0, 0) & 0x80, "flash locked again afterwards")
    check(not option_byte_writes(b), "no option-byte access while erasing/writing")

    # 5. Update mode
    b.log.clear()
    b.run(start=s["board_enter_bootloader"], count=5000)
    check(b.writes(BKP_DATA0) == [0x504], "BKP_DATA0 = 0x504 (stay in Wooting update mode)")
    check(b.writes(BKP_DATA2) == [0], "BKP_DATA2 = 0 (recovery key combination stays on)")
    check(any(v & 0xFFFF0004 == 0x05FA0004 for v in b.writes(AIRCR)), "system reset requested")

    # 6. board_read_memory
    rd = s["board_read_memory"]
    buf = RAM + 0x11000

    def read(a, n):
        b.uc.mem_write(buf, b"\0" * n)
        r = b.run(start=rd, args=(a, n, buf), count=200000) & 0xFF
        return r, bytes(b.uc.mem_read(buf, n))
    r1, d1 = read(0x08000000, 8)
    r2, d2 = read(0x080FD000, 8)
    r3, _ = read(BASE, 8)
    r4, _ = read(0x08006FFC, 8)
    r5, d5 = read(0x1FFFF7E8, 12)
    check(r1 and d1 == b"BOOTBOOT" and r2 and d2 == b"WOOTWOOT", "bootloader and Wooting pages readable")
    check(not r3 and not r4, "app area and reads crossing into it refused")
    check(r5 and d5 == bytes(range(0x10, 0x1C)), "unique ID readable")
    b.uc.mem_write(0x1FFFF7E0, struct.pack("<H", 512))  # a 512 KB (VE) part
    r6, _ = read(0x080FD000, 8)
    check(not r6, "512 KB part: no read past the real flash end")

    print(f"{failures} failed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
