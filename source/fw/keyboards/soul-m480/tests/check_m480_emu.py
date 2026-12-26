"""Run the Soul M480 build (Nuvoton M480, Witmod "M484" boards) in Unicorn.

usage: python3 check_m480_emu.py build/soul-m480/firmware.elf
(reads firmware.bin from the same folder)

NOT a test on a chip. The M480 is modelled only as far as this firmware
uses it, from the register maps in OpenNuvoton M480BSP (Apache-2.0):

  - SYS: part number (PDID), the register lock (0x59 0x16 0x88), USBPHY,
    the pin function registers. Writes to locked registers (CLK PWRCTL,
    CLKSEL0, PLLCTL, FMC ISPCTL / ISPTRG) are dropped as on a chip, and
    counted: there must be none.
  - CLK: STATUS ready bits (the crystal can be left out).
  - FMC: the ISP commands run on a model of the APROM, the LDROM, the
    CONFIG words and the unique ID. Every command is logged with ISPCTL.
  - EADC: one sample module, software trigger, a value per channel.
  - GPIO: mode / pull / digital-input registers and the bit-band data
    registers (a pin reads back the level it drives).
  - HSUSBD: the control endpoint and endpoints A..L as the driver sees
    them; a small host in this file plays bus reset, GET_DESCRIPTOR,
    SET_ADDRESS, SET_CONFIGURATION and one raw HID command (INFO 0xD8).
  - Cortex-M: DWT cycle counter, AIRCR system reset (ends a run).

No interrupts run: the USB interrupt handler is called by hand after each
event the host model raises, then TinyUSB's task, as the main loop would.
"""
import struct
import subprocess
import shutil
import sys
from pathlib import Path

from unicorn import UC_ARCH_ARM, UC_HOOK_CODE, UC_MODE_MCLASS, UC_MODE_THUMB, Uc, UcError
from unicorn.arm_const import (UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1,
                               UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_SP)

NM = shutil.which("arm-none-eabi-nm") or "arm-none-eabi-nm"
APROM = 0x80000
LDROM, LDROM_SIZE = 0x00100000, 0x1000
CONFIG = 0x00300000
RAM, RAM_SIZE = 0x20000000, 0x28000
RET = 0x0007FFF0           # erased flash, used as a return address
SYSB, CLKB, FMCB = 0x40000000, 0x40000200, 0x4000C000
GPIOB_, PDIO, EADCB, USBB = 0x40004000, 0x40004800, 0x40043000, 0x40019000
AIRCR, CYCCNT = 0xE000ED0C, 0xE0001004
# Registers a chip ignores while the register lock is on
PROTECTED = {CLKB + 0x00: "CLK_PWRCTL", CLKB + 0x10: "CLK_CLKSEL0", CLKB + 0x40: "CLK_PLLCTL",
             FMCB + 0x00: "FMC_ISPCTL", FMCB + 0x10: "FMC_ISPTRG"}
ISPEN, BS, APUEN, CFGUEN, LDUEN, ISPFF = 1, 2, 8, 0x10, 0x20, 0x40
PORT_NAMES = "ABCDEFGH"

fails: list[str] = []
checks = 0


def check(cond, what):
    global checks
    checks += 1
    if not cond:
        fails.append(what)
        print("FAIL", what)


def symbols(elf: Path) -> dict[str, int]:
    syms = {}
    out = subprocess.run([NM, str(elf)], capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 3:
            syms[parts[2]] = int(parts[0], 16)
    return syms


def c_pin_map(src: Path) -> dict[int, int]:
    """The finder pin -> M480 pin table of soul_m480_hw.c (M480_PIN_MAP)."""
    import re
    text = src.read_text()
    body = text.split("M480_PIN_MAP begin")[1].split("M480_PIN_MAP end")[0]
    out = {}
    for port, n, mport, mn in re.findall(
            r"\{SA_PIN\((\d+),\s*(\d+)\),\s*M480_PIN\('([A-H])',\s*(\d+)\)\}", body):
        out[int(port) * 16 + int(n)] = (ord(mport) - 65) * 16 + int(mn)
    return out


class Usb:
    """HSUSBD as its driver sees it, plus the host side."""

    def __init__(self):
        self.r: dict[int, int] = {}
        self.cep_in = bytearray()
        self.cep_out = bytearray()
        self.cep_packets: list[bytes] = []
        self.ep_in = [bytearray() for _ in range(12)]
        self.ep_out = [bytearray() for _ in range(12)]
        self.ep_packets: list[tuple[int, bytes]] = []

    W1C = {0x10, 0x34}

    def ep_of(self, off):
        if 0x64 <= off < 0x64 + 12 * 0x28:
            return (off - 0x64) // 0x28, (off - 0x64) % 0x28
        return None, None

    def read(self, off, size):
        i, sub = self.ep_of(off)
        if off == 0x28:
            return self.cep_out.pop(0) if self.cep_out else 0
        if off == 0x3C:
            return len(self.cep_out)
        if i is not None and sub == 0:
            return self.ep_out[i].pop(0) if self.ep_out[i] else 0
        if i is not None and sub == 0xC:
            return len(self.ep_out[i])
        return self.r.get(off & ~3, 0)

    def write(self, off, size, v):
        i, sub = self.ep_of(off)
        if off == 0x28:
            self.cep_in += v.to_bytes(4, "little")[:size]
            return
        if off == 0x38:
            self.cep_packets.append(bytes(self.cep_in[:v]))
            del self.cep_in[:v]
            return
        if i is not None and sub == 0:
            self.ep_in[i] += v.to_bytes(4, "little")[:size]
            return
        if i is not None and sub == 0x18:
            self.ep_packets.append((i, bytes(self.ep_in[i][:v])))
            del self.ep_in[i][:v]
            return
        if i is not None and sub == 0x10 and v & 0x40:       # SHORTTXEN
            self.ep_packets.append((i, bytes(self.ep_in[i])))
            self.ep_in[i].clear()
        if off in self.W1C or (i is not None and sub == 4):
            self.r[off] = self.r.get(off, 0) & ~v
            return
        self.r[off & ~3] = v


class Chip:
    def __init__(self, elf: Path, hxt=True, ldrom: bytes | None = None, config0=0xFFFFFFFF):
        self.syms = symbols(elf)
        img = (elf.parent / "firmware.bin").read_bytes()
        self.img_len = len(img)
        uc = self.uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        uc.mem_map(0, APROM)
        uc.mem_write(0, b"\xff" * APROM)
        uc.mem_write(0, img)
        uc.mem_map(RAM, RAM_SIZE)
        self.ldrom = bytearray(ldrom or b"\xff" * LDROM_SIZE)
        self.config = [config0, 0xFFFFFFFF, 0xFFFFFFFF, 0xFFFFFFFF]
        self.hxt = hxt
        self.sh: dict[int, int] = {CLKB + 0x40: 0x00050000}  # PLLCTL: powered down
        self.unlocked = False
        self.unlock_step = 0
        self.locked_writes: list[str] = []
        self.isp_log: list[tuple[int, int, int]] = []     # (cmd, addr, ISPCTL)
        self.isp_fail = False
        self.ctl_writes: list[int] = []                   # every ISPCTL value written
        self.pin_writes: list[tuple[int, int]] = []       # (M480 pin, level) through PDIO
        self.pin_level: dict[int, int] = {}
        self.reg_writes: list[tuple[int, int, int]] = []  # (addr, old, new) GPIO / MFP
        self.adc_values = {n: 1000 + n * 100 for n in range(16)}
        self.adc_conversions: list[int] = []
        self.resets = 0
        self.cyc = 0
        self.usb = Usb()
        self.calls = {}
        uc.mmio_map(0x40000000, 0x100000, self._rd, None, self._wr, None)
        uc.mmio_map(0xE0000000, 0x100000, self._ppb_rd, None, self._ppb_wr, None)
        if "timer_read" in self.syms:
            self.calls[self.syms["timer_read"] & ~1] = self._tick
        uc.hook_add(UC_HOOK_CODE, self._on_code)

    # helpers

    def r32(self, a):
        return struct.unpack("<I", self.uc.mem_read(a, 4))[0]

    def w32(self, a, v):
        self.uc.mem_write(a, struct.pack("<I", v & 0xFFFFFFFF))

    def _tick(self):
        if "counter" not in self.syms:      # (milliseconds from the cycle counter)
            self.cyc = (self.cyc + 192_000) & 0xFFFFFFFF
            return
        a = self.syms["counter"]
        self.w32(a, self.r32(a) + 1)

    def _on_code(self, uc, addr, size, _):
        fn = self.calls.get(addr)
        if fn:
            fn()

    # Cortex-M private bus

    def _ppb_rd(self, uc, off, size, _):
        a = 0xE0000000 + off
        if a == CYCCNT:
            self.cyc = (self.cyc + 1000) & 0xFFFFFFFF
            return self.cyc
        return self.sh.get(a & ~3, 0)

    def _ppb_wr(self, uc, off, size, v, _):
        a = 0xE0000000 + off
        if a == AIRCR and (v >> 16) == 0x05FA and v & 4:
            self.resets += 1
            uc.emu_stop()
        self.sh[a & ~3] = v

    # peripherals

    def _rd(self, uc, off, size, _):
        a = 0x40000000 + off
        if USBB <= a < USBB + 0x800:
            v = self.usb.read(a - USBB, size)
            return v
        if a == SYSB:
            return self.pdid
        if a == SYSB + 0x100:
            return 1 if self.unlocked else 0
        if a == CLKB + 0x50:          # STATUS
            pll = self.sh.get(CLKB + 0x40, 0)
            v = 0x10 | 0x08
            if self.hxt and self.sh.get(CLKB, 0) & 1:
                v |= 1
            if not pll & (1 << 16) and (self.hxt or pll & (1 << 19)):
                v |= 4
            return v
        if a == FMCB:
            return self.sh.get(a, 0) | (ISPFF if self.isp_fail else 0)
        if a == FMCB + 0x10:
            return 0                  # ISPGO is done at once
        if a == EADCB:                # DAT[0]: valid, channel of SCTL[0]
            ch = self.sh.get(EADCB + 0x80, 0) & 0xF
            return (1 << 17) | self.adc_values[ch]
        if PDIO <= a < PDIO + 0x200:
            return self.pin_level.get((a - PDIO) // 4, 0)
        return self.sh.get(a & ~3, 0)

    def _wr(self, uc, off, size, v, _):
        a = 0x40000000 + off
        if USBB <= a < USBB + 0x800:
            self.usb.write(a - USBB, size, v)
            return
        if a == SYSB + 0x100:
            seq = (0x59, 0x16, 0x88)
            if v == 0:
                self.unlocked, self.unlock_step = False, 0
            elif v == seq[self.unlock_step]:
                self.unlock_step += 1
                if self.unlock_step == 3:
                    self.unlocked, self.unlock_step = True, 0
            else:
                self.unlock_step = 0
            return
        if a in PROTECTED and not self.unlocked:
            self.locked_writes.append(PROTECTED[a])
            return
        if a == FMCB:
            self.ctl_writes.append(v)
            if v & ISPFF:
                self.isp_fail = False
            self.sh[a] = v & ~ISPFF
            return
        if a == FMCB + 0x10:
            if v & 1:
                self._isp()
            return
        if a == EADCB + 0x54:
            self.adc_conversions.append(self.sh.get(EADCB + 0x80, 0) & 0xF)
            return
        if PDIO <= a < PDIO + 0x200:
            pin = (a - PDIO) // 4
            self.pin_writes.append((pin, v & 1))
            self.pin_level[pin] = v & 1
            return
        if GPIOB_ <= a < GPIOB_ + 0x200 or SYSB + 0x30 <= a < SYSB + 0x70:
            self.reg_writes.append((a, self.sh.get(a, 0), v))
        self.sh[a & ~3] = v

    def _isp(self):
        ctl = self.sh.get(FMCB, 0)
        cmd = self.sh.get(FMCB + 0x0C, 0)
        addr = self.sh.get(FMCB + 0x04, 0)
        dat = self.sh.get(FMCB + 0x08, 0)
        self.isp_log.append((cmd, addr, ctl))
        ok = bool(ctl & ISPEN)
        out = None
        if ok and cmd == 0x00:
            if addr < APROM:
                out = self.r32(addr)
            elif LDROM <= addr < LDROM + LDROM_SIZE:
                out = struct.unpack_from("<I", self.ldrom, addr - LDROM)[0]
            elif CONFIG <= addr < CONFIG + 16:
                out = self.config[(addr - CONFIG) // 4]
            else:
                ok = False
        elif ok and cmd == 0x04:
            out = [0x4D343834, 0x12345678, 0x9ABCDEF0][addr // 4 % 3]
        elif ok and cmd == 0x21:
            if addr < APROM and ctl & APUEN:
                self.w32(addr, self.r32(addr) & dat)
            else:
                ok = False
        elif ok and cmd == 0x22:
            if addr < APROM and ctl & APUEN and addr % 4096 == 0:
                self.uc.mem_write(addr, b"\xff" * 4096)
            else:
                ok = False
        else:
            ok = False
        if out is not None:
            self.sh[FMCB + 0x08] = out
        self.isp_fail = not ok

    pdid = 0x00D48410

    # running code

    def call(self, name, *args, limit=20_000_000, sp=None):
        uc = self.uc
        for reg, v in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), args):
            uc.reg_write(reg, v & 0xFFFFFFFF)
        uc.reg_write(UC_ARM_REG_SP, sp or self.call_sp)
        uc.reg_write(UC_ARM_REG_LR, RET | 1)
        start = self.syms[name] | 1
        uc.emu_start(start, RET, count=limit)
        return uc.reg_read(UC_ARM_REG_R0)

    def boot(self, limit=50_000_000):
        """From the reset vector to the first main loop pass (board_task)."""
        uc = self.uc
        sp, pc = struct.unpack("<II", uc.mem_read(0, 8))
        uc.reg_write(UC_ARM_REG_SP, sp)
        stop = self.syms["board_task"] & ~1
        try:
            uc.emu_start(pc, stop, count=limit)
        except UcError as e:
            return f"fault {e} at {uc.reg_read(UC_ARM_REG_PC):#x}"
        self.call_sp = (uc.reg_read(UC_ARM_REG_SP) - 0x200) & ~7
        return uc.reg_read(UC_ARM_REG_PC)

    # the USB host

    def irq(self, gint):
        self.usb.r[0x00] = gint
        self.call("USBD20_IRQHandler")
        self.usb.r[0x00] = 0

    def task(self):
        self.call("tud_task_ext", 0, 0)

    def bus_reset(self, high=True):
        u = self.usb.r
        u[0x10] = u.get(0x10, 0) | 2                    # RSTIF
        u[0x18] = (u.get(0x18, 0) & ~4) | (4 if high else 0)
        self.irq(1)
        self.task()

    def control_in(self, setup: bytes, want: int) -> bytes:
        u = self.usb
        for k in range(4):
            u.r[0x44 + 4 * k] = setup[2 * k] | setup[2 * k + 1] << 8
        u.r[0x34] = u.r.get(0x34, 0) | 2                # SETUPPKIF
        self.irq(2)
        self.task()
        got = bytearray()
        for _ in range(64):
            en = u.r.get(0x30, 0)
            if en & 8:                                  # IN token
                u.r[0x34] = u.r.get(0x34, 0) | 8
                self.irq(2)
            elif en & 0x20:                             # packet went
                u.r[0x34] = u.r.get(0x34, 0) | 0x20
                self.irq(2)
                self.task()
            else:
                break
            while u.cep_packets:
                got += u.cep_packets.pop(0)
            if len(got) >= want and not u.r.get(0x30, 0) & 0x28:
                break
        if u.r.get(0x30, 0) & 0x400:                    # status stage done
            u.r[0x34] = u.r.get(0x34, 0) | 0x400
            self.irq(2)
        return bytes(got)

    def control_nodata(self, setup: bytes):
        u = self.usb
        for k in range(4):
            u.r[0x44 + 4 * k] = setup[2 * k] | setup[2 * k + 1] << 8
        u.r[0x34] = u.r.get(0x34, 0) | 2
        self.irq(2)
        self.task()
        if u.r.get(0x30, 0) & 0x400:                    # driver waits for status
            u.r[0x34] = u.r.get(0x34, 0) | 0x400
            self.irq(2)
            return True
        return False

    def ep_index(self, addr):
        for i in range(12):
            cfg = self.usb.r.get(0x64 + 0x28 * i + 0x1C, 0)
            if cfg & 1 and (cfg >> 4) & 0xF == addr & 0xF and bool(cfg & 8) == bool(addr & 0x80):
                return i
        return None

    def raw_hid(self, out_ep, in_ep, data: bytes) -> bytes | None:
        u = self.usb
        o, i = self.ep_index(out_ep), self.ep_index(in_ep)
        u.ep_out[o] += data
        base = 0x64 + 0x28 * o
        u.r[base + 4] = u.r.get(base + 4, 0) | 0x10     # RXPKIF
        self.irq(1 << (2 + o))
        self.task()
        for _ in range(4):
            self.call("command_task")
            self.task()
        base = 0x64 + 0x28 * i
        for _ in range(8):
            en = u.r.get(base + 8, 0)
            if en & 2:
                u.r[base + 4] = u.r.get(base + 4, 0) | 2
            elif en & 8:
                u.r[base + 4] = u.r.get(base + 4, 0) | 8
            else:
                break
            self.irq(1 << (2 + i))
            self.task()
        for k, (ep, pkt) in enumerate(u.ep_packets):
            if ep == i:
                del u.ep_packets[k]
                return pkt
        return None


def pin_name(p):
    return f"P{PORT_NAMES[p // 16]}{p % 16}"


def touched_pins(chip: Chip) -> set[int]:
    """M480 pins whose mode, pull, input path, function or level changed."""
    pins = set()
    for a, old, new in chip.reg_writes:
        diff = old ^ new
        if GPIOB_ <= a < GPIOB_ + 0x200:
            port, reg = (a - GPIOB_) // 0x40, (a - GPIOB_) % 0x40
            for n in range(16):
                if reg in (0x00, 0x30) and diff >> (2 * n) & 3:
                    pins.add(port * 16 + n)
                if reg == 0x04 and diff >> (16 + n) & 1:
                    pins.add(port * 16 + n)
        else:
            r = (a - (SYSB + 0x30)) // 4
            port, half = r // 2, r % 2
            for k in range(8):
                if diff >> (4 * k) & 0xF:
                    pins.add(port * 16 + half * 8 + k)
    pins |= {p for p, _ in chip.pin_writes}
    return pins


def main():
    elf = Path(sys.argv[1] if len(sys.argv) > 1 else "build/soul-m480/firmware.elf").resolve()
    here = Path(__file__).resolve()
    src = here.parents[3] / "src/hardware/m480/soul_m480_hw.c"
    pin_map = c_pin_map(src)
    check(len(pin_map) == 49 and len(set(pin_map.values())) == 49,
          f"pin table: 49 finder pins on 49 different M480 pins (got {len(pin_map)})")
    never = {5 * 16 + n for n in (0, 1, 4, 5)} | {12, 13, 14, 15}   # ICE, LXT, USB FS
    check(not never & set(pin_map.values()), "pin table leaves out PF0/PF1 (ICE), PF4/PF5, PA12..PA15")

    # 1. Boot with the crystal
    c = Chip(elf)
    syms = c.syms
    vec_sp, vec_pc = struct.unpack("<II", c.uc.mem_read(0, 8))
    check(vec_sp % 8 == 0 and RAM < vec_sp <= RAM + 0x20000, f"initial stack {vec_sp:#x} in SRAM, 8-byte aligned")
    check(vec_pc & 1 and (vec_pc & ~1) == syms["Reset_Handler"], "reset vector = Reset_Handler (Thumb)")
    usb_vec = c.r32(4 * (16 + 65))
    check(usb_vec & ~1 == syms["USBD20_IRQHandler"], "vector 16+65 = USBD20_IRQHandler")
    pc = c.boot()
    check(pc == syms["board_task"] & ~1, f"boot reaches the main loop (stopped at {pc})")
    check(not c.locked_writes, f"no write to a locked register ({sorted(set(c.locked_writes))})")
    check(c.resets == 0, "no reset on a normal start")
    pll = c.sh.get(CLKB + 0x40, 0)
    check(not pll & ((1 << 19) | (1 << 16)), f"PLL on, from the crystal (PLLCTL {pll:#x})")
    check(c.sh.get(CLKB + 0x10, 0) & 7 == 2, "HCLK from the PLL")
    check((c.sh.get(FMCB + 0x4C, 0) & 0xF) == 8, "flash access cycles 8 for 192 MHz")
    check(c.sh.get(SYSB + 0x2C, 0) & (3 << 24) == 3 << 24, "HS PHY on (USBPHY HSUSBEN + HSUSBACT)")
    check(c.sh.get(CLKB + 0x04, 0) & (1 << 10), "HSUSBD clock on (AHBCLK HSUSBDCKEN)")
    phy = c.usb.r.get(0x704, 0)
    check(phy & (1 << 9) and phy & (1 << 8), f"HSUSBD PHYCTL PHYEN + DPPUEN ({phy:#x})")
    check(c.usb.r.get(0x18, 0) & 2, "HSUSBD high speed allowed (OPER HISPDEN)")
    check(c.r32(syms["board_hxt_ok"]) & 0xFF == 1 if "board_hxt_ok" in syms else True, "crystal seen")
    check(all(not ctl & (CFGUEN | LDUEN) for ctl in c.ctl_writes) and
          all(not ctl & (CFGUEN | LDUEN) for _, _, ctl in c.isp_log),
          "CONFIG / LDROM update never enabled")
    own = syms["_sa_page"]
    bad = [(hex(cmd), hex(a)) for cmd, a, _ in c.isp_log
           if cmd not in (0x00, 0x04) and not (cmd in (0x21, 0x22) and own <= a < 0x40000)]
    check(not bad, f"ISP writes only to Soul's own pages {own:#x}..0x40000 ({bad[:4]})")
    check(all(cmd in (0x00, 0x04, 0x21, 0x22) for cmd, _, _ in c.isp_log), "only ISP read / UID / program / page erase")
    n_boot_isp = len(c.isp_log)
    print(f"boot: {n_boot_isp} ISP commands, ISPCTL writes {len(c.ctl_writes)}")
    check(not touched_pins(c) - {5 * 16 + 2, 5 * 16 + 3},
          f"boot touches no pin but XT1 PF2/PF3 ({[pin_name(p) for p in touched_pins(c)]})")

    # 2. USB: enumerate, then one raw HID command
    c.bus_reset(high=True)
    dev = c.control_in(bytes([0x80, 6, 0, 1, 0, 0, 18, 0]), 18)
    check(len(dev) == 18 and dev[0] == 18 and dev[1] == 1, f"device descriptor over EP0 ({dev.hex()})")
    if len(dev) == 18:
        vid, pid = struct.unpack_from("<HH", dev, 8)
        check(dev[7] == 64, "bMaxPacketSize0 64")
        check((vid, pid) == (0x1209, 0x0001), f"VID:PID 1209:0001 ({vid:04x}:{pid:04x})")
        check(struct.unpack_from("<H", dev, 2)[0] >= 0x200, "bcdUSB 2.00 or later")
    c.control_nodata(bytes([0x00, 5, 7, 0, 0, 0, 0, 0]))
    check(c.usb.r.get(0x20, 0) == 7, f"SET_ADDRESS 7 lands in FADDR after the status stage ({c.usb.r.get(0x20, 0)})")
    head = c.control_in(bytes([0x80, 6, 0, 2, 0, 0, 9, 0]), 9)
    total = struct.unpack_from("<H", head, 2)[0] if len(head) >= 4 else 0
    cfg = c.control_in(bytes([0x80, 6, 0, 2, 0, 0, total & 0xFF, total >> 8]), total)
    check(total > 9 and len(cfg) == total, f"configuration descriptor, {total} bytes in {-(-total // 64)} packets (got {len(cfg)})")
    eps = []
    k = 0
    while k + 2 <= len(cfg) and cfg[k]:
        if cfg[k + 1] == 5:
            eps.append((cfg[k + 2], cfg[k + 3] & 3, struct.unpack_from("<H", cfg, k + 4)[0]))
        k += cfg[k]
    c.control_nodata(bytes([0x00, 9, 1, 0, 0, 0, 0, 0]))
    check(c.call("tud_mounted") & 0xFF == 1, "TinyUSB mounted after SET_CONFIGURATION")
    opened = [c.ep_index(a) for a, _, _ in eps]
    check(eps and None not in opened, f"every endpoint of the descriptor opened ({[hex(a) for a, _, _ in eps]})")
    spans = []
    for (a, _, mps), i in zip(eps, opened):
        if i is None:
            continue
        b = 0x64 + 0x28 * i
        st, en = c.usb.r.get(b + 0x20, 0), c.usb.r.get(b + 0x24, 0)
        check(c.usb.r.get(b + 0x14, 0) == mps and en - st + 1 == mps,
              f"EP {a:#x}: max packet {mps} and a buffer of that size")
        spans.append((st, en))
    spans.sort()
    check(all(spans[j][1] < spans[j + 1][0] for j in range(len(spans) - 1)) and
          (not spans or (spans[0][0] >= 64 and spans[-1][1] < 4096)),
          "endpoint buffers do not overlap EP0 or each other, inside 4 KB")
    raw_out = next((a for a, t, m in eps if a == 0x01), None)
    raw_in = next((a for a, t, m in eps if a & 0x80 and t == 3 and m == 64 and
                   c.ep_index(a) is not None and a != 0x81), None)
    resp = None
    for cand in [a for a, t, m in eps if a & 0x80 and t == 3 and m == 64]:
        resp = c.raw_hid(0x01, cand, bytes([0xD8]) + bytes(63))
        if resp and resp[0] == 0xD8:
            raw_in = cand
            break
    check(raw_out == 0x01 and resp is not None and len(resp) == 64 and resp[0] == 0xD8,
          f"raw HID INFO 0xD8 answered over the interrupt endpoints ({resp.hex() if resp else None})")
    if resp and resp[0] == 0xD8:
        check(resp[1] == 1 and resp[3] == 2, "INFO: finder version 1, USB port reported as HS")
        check(resp[4] == 1, "INFO: crystal running")
        check(struct.unpack_from("<H", resp, 7)[0] == 512, "INFO: 512 KB flash (M484 part number)")
        usable = {p for p in range(80) if resp[9 + p // 8] >> (p % 8) & 1}
        usable |= {80 + p for p in range(8) if resp[24] >> p & 1}
        # INFO lists the scan's pins (soul_at32.c sa_pin_usable): the table
        # without AT32 PA11/PA12/PC14/PC15, which only the universal finder uses
        want = set(pin_map) - {11, 12, 32 + 14, 32 + 15}
        check(usable == want, f"INFO: usable pins = the M480 pin table less PA11/PA12/PC14/PC15 ({len(usable)} vs {len(want)})")

    # 3. The HAL: pins, ADC, flash guards
    c.reg_writes.clear()
    sample_fp, sample_mp = next(iter(sorted(pin_map.items())))
    c.reg_writes.clear()
    c.pin_writes.clear()
    c.call("sa_hw_pin_mode", sample_fp, 4)              # SA_MODE_LOW
    check((sample_mp, 0) in c.pin_writes, f"finder pin {sample_fp} drives {pin_name(sample_mp)} low")
    gm = c.sh.get(GPIOB_ + 0x40 * (sample_mp // 16), 0) >> (2 * (sample_mp % 16)) & 3
    check(gm == 1, f"{pin_name(sample_mp)} is a push-pull output")
    c.call("sa_hw_pin_mode", sample_fp, 0)              # SA_MODE_FLOAT
    gm = c.sh.get(GPIOB_ + 0x40 * (sample_mp // 16), 0) >> (2 * (sample_mp % 16)) & 3
    check(gm == 0, f"{pin_name(sample_mp)} back to input")
    c.reg_writes.clear()
    c.pin_writes.clear()
    for fp in (13, 14, 30, 31, 80, 95):                 # PA13/PA14/PB14/PB15/PF0/... not in the table
        if fp not in pin_map:
            for m in (0, 1, 2, 3, 4, 5):
                c.call("sa_hw_pin_mode", fp, m)
            c.call("sa_hw_pin_write", fp, 1)
    check(not c.reg_writes and not c.pin_writes, "a finder pin without an M480 pin writes nothing")
    pb3 = next(fp for fp, mp in pin_map.items() if mp == 16 + 3)
    c.call("sa_hw_pin_mode", pb3, 3)                    # SA_MODE_ANALOG
    mfpl_b = c.sh.get(SYSB + 0x38, 0)
    check((mfpl_b >> 12) & 0xF == 1, f"analog on PB3 selects EADC0_CH3 (GPB_MFPL {mfpl_b:#x})")
    check(c.sh.get(GPIOB_ + 0x40 + 4, 0) >> (16 + 3) & 1, "PB3 digital input path off while analog")
    v = c.call("sa_hw_adc", 3) & 0xFFFF
    check(v == c.adc_values[3] and c.adc_conversions[-1] == 3, f"sa_hw_adc(3) = EADC channel 3 ({v})")
    check(c.sh.get(EADCB + 0x50, 0) & 1, "EADC on")
    check(c.call("sa_hw_flash_kb") & 0xFFFF == 512, "flash size from PDID: 512 KB")

    c.isp_log.clear()
    check(c.call("flash_erase", 0) & 0xFF == 0, "flash_erase(0) refused (the program)")
    check(c.call("flash_erase", own // 4096 - 1) & 0xFF == 0, "flash_erase below Soul's own pages refused")
    check(not c.isp_log, "a refused erase sends no ISP command")
    check(c.call("sa_hw_page_erase") & 0xFF == 1, "the wiring block page erases")
    check(c.isp_log and c.isp_log[-1][:2] == (0x22, own), "through ISP page erase at _sa_page")
    check(c.isp_log[-1][2] & APUEN, "with APROM update on for that command")
    ctl_after = c.sh.get(FMCB, 0)
    check(not ctl_after & APUEN, "APROM update off again afterwards")
    c.w32(c.call_sp - 0x100, 0x11223344)
    check(c.call("flash_write", own, c.call_sp - 0x100, 1) & 0xFF == 1 and c.r32(own) == 0x11223344,
          "flash_write of one word in the wiring page")
    check(c.call("flash_write", 0x100, c.call_sp - 0x100, 1) & 0xFF == 0, "flash_write into the program refused")
    rm = c.call_sp - 0x400
    check(c.call("board_read_memory", 0, 16, rm) & 0xFF == 1 and
          bytes(c.uc.mem_read(rm, 8)) == bytes(c.uc.mem_read(0, 8)), "read-back of the APROM start")
    check(c.call("board_read_memory", CONFIG, 8, rm) & 0xFF == 1 and c.r32(rm) == c.config[0],
          "read-back of CONFIG0 through ISP")
    check(c.call("board_read_memory", 0x200000, 4, rm) & 0xFF == 0, "read-back elsewhere refused")
    check(all(not ctl & (CFGUEN | LDUEN) for ctl in c.ctl_writes), "still never CONFIG / LDROM update")
    check(not c.locked_writes, f"still no locked-register write ({sorted(set(c.locked_writes))})")

    # 4. The way out: LDROM empty -> plain reset; LDROM with a program -> BS=1
    c.ctl_writes.clear()
    c.resets = 0
    try:
        c.call("board_enter_bootloader", limit=2_000_000)
    except UcError:
        pass
    check(c.resets == 1 and not c.sh.get(FMCB, 0) & BS, "empty LDROM: a plain reset, boot select untouched")
    ld = bytearray(b"\xff" * LDROM_SIZE)
    struct.pack_into("<II", ld, 0, 0x20004000, LDROM + 0x101)
    c2 = Chip(elf, ldrom=bytes(ld))
    c2.boot()
    c2.ctl_writes.clear()
    try:
        c2.call("board_enter_bootloader", limit=2_000_000)
    except UcError:
        pass
    ctl = c2.sh.get(FMCB, 0)
    check(c2.resets == 1 and ctl & BS and ctl & ISPEN and not ctl & (APUEN | CFGUEN | LDUEN),
          f"LDROM program: ISPCTL BS=1 (no update bits) then reset ({ctl:#x})")
    check(not c2.locked_writes, "the way out unlocks before ISPCTL")

    # 5. No crystal: still starts, PLL on HIRC, INFO says no crystal
    c3 = Chip(elf, hxt=False)
    pc = c3.boot()
    check(pc == syms["board_task"] & ~1, "boot without a crystal reaches the main loop")
    check(c3.sh.get(CLKB + 0x40, 0) & (1 << 19), "no crystal: PLL from HIRC")
    check(c3.call("sa_hw_hext") & 0xFF == 0, "no crystal reported")

    # 6. The 256 KB part (M480LD numbers)
    c4 = Chip(elf)
    c4.pdid = 0x01341000 | 0x10
    c4.boot()
    check(c4.call("sa_hw_flash_kb") & 0xFFFF == 256, "256 KB part reported as 256 KB")

    print(f"{checks} checks, {len(fails)} failed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
