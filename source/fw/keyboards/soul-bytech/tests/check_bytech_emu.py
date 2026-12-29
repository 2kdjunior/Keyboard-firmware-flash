#!/usr/bin/env python3
"""Soul BY HE (research) on a model of the chip (Unicorn, the MAD60 HE harness
fw/keyboards/mad60he/tests/hmk_emu.py with the app moved to 0x08010000).

usage: python3 check_bytech_emu.py firmware.elf   (raw.bin or firmware.bin next to it)

Flash holds what the BY bootloader would have written from a wrapped file: a
made-up "KB" + UUID header at 0x08008000 and tags at 0x0800BFF8, 0x0800C000
and the trailer at 0x0802FFF1 (as on the HERO 68 HE). No vendor bytes.

1 boots: our vector table, no pin but PB14/PB15 (USB) touched, watchdog on,
  no flash written outside sector 6, HS PHY registers untouched
2 enumerates: TinyUSB's own control path answers a host's GET_DESCRIPTOR
  (device, configuration, raw HID report), SET_ADDRESS, SET_CONFIGURATION,
  ends up mounted, and the start counts as good
3 answers 7F AA 55 (report 09, sum 0xFF) as one raw HID packet: USB off, the
  8 trailer bytes programmed to 0x00 (and no other flash byte), reset; a bad
  checksum or another report ID is not taken; Soul's own BOOTLOADER command
  does the same
4 safety net: damaged image, watchdog reset, failed starts, no USB in 10 s,
  a fault, a 256 KB chip -> the same way back; a power-on start or USB within
  10 s does not; no header / two trailers -> plain reset, nothing written
Never: a write below 0x08010000, to the option-byte registers, or an erase.
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import Board  # noqa: E402
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R1, \
    UC_ARM_REG_R2, UC_ARM_REG_R3  # noqa: E402

ELF = Path(sys.argv[1])
# The harness loads raw.bin next to the ELF; build.py writes firmware.bin (CRC
# filled in), so a fresh build is copied over a stale raw.bin
_fw, _raw = ELF.parent / "firmware.bin", ELF.parent / "raw.bin"
if _fw.exists() and (not _raw.exists() or _raw.read_bytes() != _fw.read_bytes()):
    _raw.write_bytes(_fw.read_bytes())
APP = 0x08010000
TAG = b"KB" + bytes([0x11, 0, 0, 0, 0, 0x03])
HEADER = TAG + bytes([0x2E, 0x37, 0x3E, 0x10])
TRAILER = 0x0802FFF1
AIRCR = 0xE000ED0C
FLASH_CR, FLASH_KEYR, FLASH_OPTKEYR, FLASH_OPTCR = 0x40023C10, 0x40023C04, 0x40023C08, 0x40023C14
RCC_CSR = 0x40023874
RESCUE = 0x2001FFF0                      # magic, failed boots, boot count, flag
CMD_BUF, EVT = 0x2001F000, 0x2001F100
passed = []


def resets(b):
    return any(a == AIRCR and v & 0xFFFF0004 == 0x05FA0004 for a, v in b.log)


def flash_bytes(b, lo, hi):
    return [a for a in b.flash_writes if lo <= a < hi]


def never(b, what):
    """The rules for every run."""
    assert not [a for a in b.flash_writes if a < APP], f"{what}: wrote below 0x08010000"
    assert not [a for a, v in b.log if a in (FLASH_OPTKEYR, FLASH_OPTCR)], f"{what}: option bytes"
    assert not [v for a, v in b.log if a == FLASH_CR and v & 0x6], f"{what}: erase (SER/MER)"


# Instructions a start may take before it has left for the updater. The image
# check is a bit-by-bit CRC of the whole image (about 250 instructions a word),
# so this grows with the image: 80 KB needs 5 million, and 5 million was the
# limit here until 4.0.
BOOT_STEPS = 12_000_000


class ByBoard(Board):
    def __init__(self, img=None, tags=True, trailer_twice=False, flash_kb=1024, regs=None, ram=None):
        super().__init__(ELF, regs)
        if img is not None:
            self.img = img
        uc = self.uc
        uc.mem_write(0x08020000, b"\xff" * len(self.img))       # undo the harness's 0x08020000
        uc.mem_write(APP, self.img)
        if tags:
            uc.mem_write(0x08008000, HEADER)
            uc.mem_write(0x0800BFF8, TAG)
            uc.mem_write(0x0800C000, TAG + b"\x00" * 8)
            uc.mem_write(TRAILER, TAG)
            if trailer_twice:
                uc.mem_write(0x08031000, TAG)
        uc.mem_write(0x1FFF7A22, struct.pack("<H", flash_kb))
        for a, v in (ram or {}).items():
            self.w32(a, v)
        self.flash_writes.clear()
        self.S = self.syms
        # time passes with the main loop (the stub ADC's task, once per pass)
        self.calls[self.S["analog_task"]] = lambda bd: bd.w32(bd.S["uwTick"], bd.r32(bd.S["uwTick"]) + 1)
        self.xfers = []
        self.calls[self.S["dcd_edpt_xfer"]] = self._xfer
        self.opened = []
        self.calls[self.S["dcd_edpt_open"]] = self._open   # the DWC2 FIFO set-up is not modelled

    def _open(self, bd):
        u = self.uc
        self.opened.append(bytes(u.mem_read(u.reg_read(UC_ARM_REG_R1), 7)))
        u.reg_write(UC_ARM_REG_R0, 1)
        u.reg_write(UC_ARM_REG_PC, u.reg_read(UC_ARM_REG_LR))

    def _xfer(self, bd):
        u = self.uc
        ep, buf, n = u.reg_read(UC_ARM_REG_R1), u.reg_read(UC_ARM_REG_R2), u.reg_read(UC_ARM_REG_R3) & 0xFFFF
        self.xfers.append((ep, bytes(u.mem_read(buf, n)) if buf and n else b""))
        u.reg_write(UC_ARM_REG_R0, 1)
        u.reg_write(UC_ARM_REG_PC, u.reg_read(UC_ARM_REG_LR))

    def boot(self, count=40_000_000):
        self.stop.add(self.S["board_task"])
        self.run(None, count)
        self.stop.discard(self.S["board_task"])
        return self.reg(UC_ARM_REG_PC) == self.S["board_task"]

    def call(self, name, *args, count=2_000_000):
        self.run(self.S[name], count, args)

    def event(self, raw):
        self.uc.mem_write(EVT, raw.ljust(12, b"\0"))
        self.call("dcd_event_handler", EVT, 0)
        self.call("tud_task_ext", 0xFFFFFFFF, 0)

    def setup(self, *req):
        self.xfers.clear()
        self.event(bytes([1, 6, 0, 0]) + bytes(req))
        return self.xfers

    def done(self, ep, n):
        self.xfers.clear()
        self.event(bytes([1, 7, 0, 0, ep, 0, 0, 0]) + struct.pack("<I", n))
        return self.xfers

    def control_in(self, *req):
        """A control read: data comes in EP0-sized pieces; then the status stage."""
        x = self.setup(*req)
        data = b""
        while x and x[0][0] == 0x80 and x[0][1]:
            data += x[0][1]
            x = self.done(0x80, len(x[0][1]))
        self.done(0x00, 0)
        return data


def by_frame(report=0x09, good=True):
    f = bytearray(64)
    f[0:4] = bytes([report, 0x7F, 0xAA, 0x55])
    f[63] = (0xFF - sum(f[:63])) & 0xFF
    if not good:
        f[63] ^= 1
    return bytes(f)


def fresh(b, snap):
    """Back to the mounted state, the trailer as the BY bootloader wrote it."""
    b.restore(snap)
    b.uc.mem_write(TRAILER, TAG)
    b.log.clear()
    b.flash_writes.clear()


def command(b, frame, count=8_000_000):
    b.uc.mem_write(CMD_BUF, frame)
    b.call("command_enqueue", CMD_BUF, 64, count=100_000)
    b.call("command_task", count=count)


def left(b, what):
    """Sent back to the BY updater: trailer zeroed, reset, nothing else."""
    assert resets(b), f"{what}: no reset"
    got = sorted(set(flash_bytes(b, 0x08000000, 0x08040000)))     # sector 6 is Soul's settings
    assert got == list(range(TRAILER, TRAILER + 8)), f"{what}: flash writes {[hex(a) for a in got[:12]]}"
    assert bytes(b.uc.mem_read(TRAILER, 8)) == bytes(8), f"{what}: trailer not zeroed"
    assert bytes(b.uc.mem_read(0x08008000, 12)) == HEADER, f"{what}: header touched"
    never(b, what)


# 1 boots ------------------------------------------------------------------
b = ByBoard()
assert b.boot(), f"did not reach the main loop (pc {b.reg(UC_ARM_REG_PC):#x})"
S = b.S
sh = b.shadow
assert not resets(b), "reset during start"
assert sh.get(0xE000ED08) == APP, f"VTOR {sh.get(0xE000ED08)}"
assert sh.get(0x40020000, 0) == 0xA8000000, f"GPIOA MODER {sh.get(0x40020000, 0):#x}"
assert sh.get(0x40020400, 0) == 0xA0000280, f"GPIOB MODER {sh.get(0x40020400, 0):#x} (PB14/PB15 AF only)"
assert (sh.get(0x40020424, 0) >> 24) == 0xCC, "PB14/PB15 not AF12 (OTG_HS)"
for port in range(2, 9):
    assert sh.get(0x40020000 + 0x400 * port, 0) == 0, f"GPIO{'ABCDEFGHI'[port]} MODER touched"
assert any(a == 0x40003000 and v == 0xCCCC for a, v in b.log), "watchdog not started"
assert not [a for a, v in b.log if 0x40040200 <= a < 0x40040300], "HS PHY registers written"
assert all(0x08040000 <= a < 0x08060000 for a in b.flash_writes), "flash written outside sector 6"
never(b, "boot")
assert b.r32(RESCUE + 4) == 1, "start not counted"
passed.append("1 boots at 0x08010000: VTOR ours, only PB14/PB15 (AF12) touched, watchdog on, "
              f"flash only in sector 6 ({len(b.flash_writes)} writes), HS PHY off")

# 2 enumerates --------------------------------------------------------------
b.event(bytes([1, 1, 0, 0, 0]))                                     # bus reset, full speed
dev = b.control_in(0x80, 6, 0, 1, 0, 0, 64, 0)
assert len(dev) == 18 and dev[1] == 1, f"device descriptor {dev.hex()}"
vid, pid = struct.unpack_from("<HH", dev, 8)
assert (vid, pid) == (0x1209, 0x0001), f"VID:PID {vid:04x}:{pid:04x}"
b.setup(0x00, 5, 7, 0, 0, 0, 0, 0)                                 # SET_ADDRESS 7
b.done(0x80, 0)
cfg = b.control_in(0x80, 6, 0, 2, 0, 0, 0xFF, 0x01)
total = struct.unpack_from("<H", cfg, 2)[0]
assert cfg[1] == 2 and len(cfg) == total, f"configuration descriptor {len(cfg)} of {total}"
itfs, i = [], 0
while i < len(cfg):
    if cfg[i + 1] == 4:
        itfs.append((cfg[i + 2], cfg[i + 5]))
    i += cfg[i]
assert sum(1 for _, cls in itfs if cls == 3) >= 3, f"HID interfaces {itfs}"
b.setup(0x00, 9, 1, 0, 0, 0, 0, 0)                                 # SET_CONFIGURATION 1
b.done(0x80, 0)
b.call("tud_mounted")
assert b.reg(UC_ARM_REG_R0) == 1, "not configured"
assert len(b.opened) >= 3, f"endpoints opened {b.opened}"
rep = None
for itf, _ in itfs:
    r = b.control_in(0x81, 6, 0, 0x22, itf, 0, 0xFF, 0x01)
    if r[:3] == bytes([0x06, 0xAB, 0xFF]):
        rep = r
assert rep, "no raw HID report descriptor with usage page FFAB"
b.call("board_task")
assert b.r32(RESCUE + 4) == 0, "start not counted as good after mount"
passed.append(f"2 enumerates through TinyUSB: device 1209:0001, configuration {total} bytes with "
              f"{len(itfs)} interfaces, SET_CONFIGURATION -> mounted, raw HID report descriptor "
              f"(usage page FFAB) {len(rep)} bytes, start counted good")
mounted = b.snapshot()
never(b, "enumerate")

# 3 answers 7F AA 55 --------------------------------------------------------
for frame, what in ((by_frame(good=False), "bad checksum"), (by_frame(report=0x08), "report 08")):
    fresh(b, mounted)
    command(b, frame)
    assert not resets(b) and not b.flash_writes, f"{what}: taken"
fresh(b, mounted)
command(b, by_frame())
dctl = [v for a, v in b.log if a == 0x40040804]
assert dctl and dctl[-1] & 2, "USB not disconnected (DCTL SDIS) before leaving"
left(b, "7F AA 55")
fresh(b, mounted)
command(b, bytes([2]).ljust(64, b"\0"))                             # COMMAND_BOOTLOADER
left(b, "BOOTLOADER command")
passed.append("3 7F AA 55 (report 09, sum 0xFF): USB off, the 8 trailer bytes at 0x0802FFF1 programmed "
              "to 0x00, reset; bad checksum / report 08 refused; Soul's BOOTLOADER command the same")

# 4 safety net --------------------------------------------------------------
img = bytearray(b.img)
img[0x400] ^= 0xFF
b2 = ByBoard(img=bytes(img))
b2.boot(BOOT_STEPS)
left(b2, "damaged image")
assert not any(0x40040000 <= a < 0x40080000 for a, v in b2.log), "damaged image: USB started"

valid = {RESCUE: 0x52534355, RESCUE + 4: 0, RESCUE + 8: 1}
b2 = ByBoard(regs={RCC_CSR: 1 << 29}, ram=valid)                 # IWDGRSTF, our counters
b2.boot(BOOT_STEPS)
left(b2, "watchdog reset")
b2 = ByBoard(regs={RCC_CSR: 1 << 29})                             # stock left the flag
assert b2.boot() and not resets(b2), "a watchdog flag without our counters sent it back"
b2 = ByBoard(ram={**valid, RESCUE + 4: 2})
b2.boot(BOOT_STEPS)
left(b2, "2 failed starts")
b2 = ByBoard(regs={RCC_CSR: 1 << 27}, ram={**valid, RESCUE + 4: 2})   # PORRSTF
assert b2.boot() and not resets(b2), "power-on start sent back"

b2 = ByBoard()
assert b2.boot()
b2.w32(b2.S["uwTick"], 9_990)
b2.call("board_task")
assert not resets(b2), "left before 10 s"
b2.w32(b2.S["uwTick"], 10_001)
b2.call("board_task", count=3_000_000)
left(b2, "no USB in 10 s")
fresh(b, mounted)
b.w32(S["uwTick"], 600_000)
b.call("board_task")
assert not resets(b) and not b.flash_writes, "left after USB was up"

b2 = ByBoard()
assert b2.boot()
b2.call("HardFault_Handler", count=3_000_000)
left(b2, "hard fault")
b2 = ByBoard()
assert b2.boot()
b2.call("UsageFault_Handler", count=3_000_000)
left(b2, "usage fault")
b2 = ByBoard(flash_kb=256)
b2.boot(BOOT_STEPS)
left(b2, "256 KB chip")

for kw, what in (({"tags": False}, "no header"), ({"trailer_twice": True}, "two trailers")):
    b2 = ByBoard(**kw)
    assert b2.boot()
    b2.call("HardFault_Handler", count=3_000_000)
    assert resets(b2) and not flash_bytes(b2, 0x08000000, 0x08040000), f"{what}: wrote flash"
    never(b2, what)
passed.append("4 safety net: damaged image, watchdog reset (ours), 2 failed starts, no USB in 10 s, hard "
              "and usage fault, 256 KB chip -> trailer zeroed + reset; power-on start, a stock watchdog "
              "flag, 9.99 s, and no limit after USB was up -> runs; no header / two trailers -> plain reset")

for p in passed:
    print(p)
print("never: a write below 0x08010000, option bytes or an erase")
print(f"all ok ({len(passed)} groups)")
