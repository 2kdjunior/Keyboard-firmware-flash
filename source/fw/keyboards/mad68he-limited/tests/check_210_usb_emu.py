"""Soul 68 HE 2.10 USB in Unicorn, on the real build: 8000 Hz on the
high-speed PHY (opt-in, with its own way back), the boot-protocol report and
bcdDevice.

usage: python check_210_usb_emu.py firmware.elf   (raw.bin next to it)

Each "start" boots the firmware from its reset vector up to tud_init and runs
TinyUSB's start (tud_rhport_init) to its end, with the OTG core's ID
registers as an STM32F4 OTG_HS has them. A restart carries RAM (the words at
the top survive a reset) and the settings flash over to the next start.

0 setting off (fresh board): the OTG register writes of USB start are the
  2.09 build's, write for write (full-speed PHY); no Geehy PHY register is
  touched; no device qualifier (a full-speed-only device, as before)
1 0xB7 set 1: saved, the reply says the keyboard restarts; it restarts
  250 ms later without counting a failed start; bad requests refused
2 the next start: the high-speed PHY switched on as the stock 105C v1.01
  firmware does it (clock and reset, PHY registers 0x200/0x204/0x210 bit 0,
  0x224 = 5, GUSBCFG 0x40002400, DCFG 0x02200000, GCCFG 0x00210000), then
  TinyUSB on the UTMI+ PHY at high speed; qualifier and other-speed
  descriptors; every endpoint bInterval 1 (8000 Hz)
3 a PC sets it up at high speed: the try counts as working; 0xB7 reports the
  link; the turnaround time follows the link speed as stock (9 / 5)
4 no PC within 3 s: a restart at full speed (not a failed start); a PC that
  talked at 2 s gets 3 s from then
5 the start after: full speed, the 2.09 writes again; 0xB7 says it fell back
6 power off and on: high speed is tried again (the setting was never changed)
7 a watchdog reset during a try: full speed, not the updater; a watchdog reset
  otherwise still goes to the updater (unchanged)
8 a PHY that never starts (core reset never finishes): full speed in the same
  start, within 30 ms, the 2.09 writes after it
9 a fault during a try: restart at full speed; otherwise the updater
10 the updater (0x96969696 at 0x2001FFFC) on the high-speed PHY too; set 0 on
  high speed restarts, set 1 on high speed does not
11 boot protocol (set by the host): the keyboard report is 8 bytes; otherwise 28
12 bcdDevice is the firmware version (keyboard.json's container version)
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mad60he" / "tests"))
from hmk_emu import RAM, RAM_SIZE, Board  # noqa: E402
from unicorn.arm_const import UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_R0, UC_ARM_REG_R3  # noqa: E402

ELF = Path(sys.argv[1])
BOARD_DIR = Path(__file__).resolve().parents[1]
OTG = 0x40040000
GUSBCFG, GRSTCTL, GCCFG, DCFG, DSTS, PCGCCTL = OTG + 0xC, OTG + 0x10, OTG + 0x38, OTG + 0x800, OTG + 0x808, OTG + 0xE00
GINTSTS = OTG + 0x14
PHY = OTG + 0x200
ID_REGS = {OTG + 0x40: 0x4F54281A, OTG + 0x48: 0x229ED590, OTG + 0x50: 0x17F00030}  # STM32F4 OTG_HS
RCC_CSR = 0x40023874
SOFT, POWER_ON, WATCHDOG = 1 << 28, (1 << 27) | (1 << 26), (1 << 29) | (1 << 26)
WL, WL_SIZE = 0x080E0000, 0x20000
USB_WORD, RESCUE, FAILS, FLAG = 0x2001FFE0, 0x2001FFF0, 0x2001FFF4, 0x2001FFFC
RESCUE_MAGIC, BOOT_MAGIC = 0x52534355, 0x96969696
TRYING, FELL = 1, 2
CMD_BUF = 0x20018000
USB_SPEED = 0xB7
AIRCR_RESET = lambda a, v: a == 0xE000ED0C and v & 0xFFFF0004 == 0x05FA0004

# The 2.09 build's OTG / RCC / NVIC register writes in tud_rhport_init (full
# speed): (address, value)
FS_SEQ = [
    (0x40040008, 0x0), (0x4004000C, 0x40), (0x40040038, 0x210000), (0x40023850, 0x0),
    (0x40040010, 0x80000001), (0x4004000C, 0x1440), (0x4004000C, 0x1840), (0x4004000C, 0x1847),
    (0x40040E00, 0x0), (0x40040010, 0x420), (0x40040010, 0x10), (0x40040014, 0xFFFFFFFF),
    (0x40040004, 0xFFFFFFFF), (0x40040018, 0x0), (0x40040018, 0x10), (0x40040800, 0x7),
    (0x40040804, 0x2), (0x4004000C, 0x40001847), (0x40040000, 0xC0), (0x40040018, 0x80003014),
    (0x40040008, 0x81), (0x40040804, 0x0), (0xE000E108, 0x2000),
]


def usb_regs(log):
    return [(a, v) for a, v in log if OTG <= a < OTG + 0x1000 or 0x40023800 <= a < 0x40023900
            or 0xE000E100 <= a < 0xE000E500]


class Kb(Board):
    """The board model plus the OTG_HS reset (RCC AHB1RSTR bit 29): every
    core register back to 0, the ID registers stay."""

    def _wr(self, off, sz, v, base):
        super()._wr(off, sz, v, base)
        if base + off == 0x40023810 and v & (1 << 29):
            for k in [k for k in self.shadow if OTG <= k < OTG + 0x40000 and k not in ID_REGS]:
                del self.shadow[k]


class DeadPhyBoard(Kb):
    """The core reset never finishes while the high-speed PHY is selected
    (GUSBCFG PHYSEL clear): a PHY without a clock."""

    def _rd(self, off, sz, base):
        v = super()._rd(off, sz, base)
        a = base + off
        if a == GRSTCTL and not self.shadow.get(GUSBCFG, 0) & 0x40:
            v |= self.shadow.get(GRSTCTL, 0) & 1
        return v


class Start:
    """One start of the keyboard, up to the end of TinyUSB's start."""

    def __init__(self, prev=None, csr=SOFT, ram=None, dead_phy=False, run_usb=True):
        cls = DeadPhyBoard if dead_phy else Kb
        b = self.b = cls(ELF, {**ID_REGS, RCC_CSR: csr})
        if prev is not None:
            b.uc.mem_write(RAM, bytes(prev.b.uc.mem_read(RAM, RAM_SIZE)))
            b.uc.mem_write(WL, bytes(prev.b.uc.mem_read(WL, WL_SIZE)))
        for a, v in (ram or {}).items():
            b.w32(a, v)
        S = self.S = b.syms
        b.skip |= {S["analog_init"], S["matrix_init"], S["hid_send_reports"]}
        b.stop |= {S["tud_rhport_init"]}
        b.run(count=30_000_000)
        self.reached = b.reg(UC_ARM_REG_PC) == S["tud_rhport_init"]
        b.stop.discard(S["tud_rhport_init"])
        self.boot_log = list(b.log)
        if not (self.reached and run_usb):
            return
        lr = b.reg(UC_ARM_REG_LR)
        b.stop.add(lr & ~1)
        n0 = len(b.log)
        c0 = self.cycles()
        b.uc.emu_start(S["tud_rhport_init"] | 1, 0xFFFFFFFF, count=20_000_000)
        assert b.reg(UC_ARM_REG_PC) == lr & ~1, "tud_rhport_init did not return"
        b.stop.discard(lr & ~1)
        self.usb_ms = (self.cycles() - c0) / 168_000
        self.usb_log = usb_regs(b.log[n0:])

    def cycles(self):
        return self.b.shadow.get(0xE0001004, 0)

    def r32(self, a):
        return self.b.r32(a)

    def flags(self):
        w = self.r32(USB_WORD)
        assert w & 0xFFFFFF00 == 0x48535500 and self.r32(USB_WORD + 4) == ~w & 0xFFFFFFFF, hex(w)
        return w & 3

    def call(self, name, *args, count=2_000_000):
        b = self.b
        n0 = len(b.log)
        b.run(self.S[name], count=count, args=args)
        return b.reg(UC_ARM_REG_R0), b.log[n0:]

    def command(self, *payload, expect=True):
        b, S = self.b, self.S
        b.uc.mem_write(CMD_BUF, bytes(payload).ljust(64, b"\0"))
        b.run(S["command_enqueue"], count=100_000, args=(CMD_BUF, 64))
        b.run(S["command_task"], count=5_000_000)
        out = bytes(b.uc.mem_read(S["out_buf"], 64))
        b.uc.mem_write(S["command_response_pending"], b"\0")
        assert (out[0] == payload[0]) == expect, f"command {payload[0]:#x} {'refused' if expect else 'accepted'}"
        return out

    def usb(self, connected=None, cfg=None, speed=None):
        a = self.S["_usbd_dev"]
        cur = bytearray(self.b.uc.mem_read(a, 3))
        if connected is not None:
            cur[0] = (cur[0] & ~1) | int(connected)
        if cfg is not None:
            cur[1] = cfg
        if speed is not None:
            cur[2] = speed
        self.b.uc.mem_write(a, bytes(cur))

    def tick(self, ms):
        self.b.w32(self.S["uwTick"], ms)

    def task(self, ms):
        """board_task at `ms`; True when it restarted the keyboard."""
        self.tick(ms)
        _, log = self.call("board_task", count=300_000)
        return any(AIRCR_RESET(a, v) for a, v in log)

    def setting(self):
        """usb_speed as saved (soul_settings_t in the settings cache)."""
        return self.b.uc.mem_read(self.r32(self.S["soul_settings"]) + USB_SPEED_OFF, 1)[0]

    def descriptor(self, name, *args):
        p, _ = self.call(name, *args)
        if p == 0:
            return None
        n = self.b.uc.mem_read(p, 4)
        total = struct.unpack_from("<H", n, 2)[0] if n[1] in (2, 7) else n[0]
        return bytes(self.b.uc.mem_read(p, total))


def intervals(cfg):
    """bInterval of every endpoint in a configuration descriptor."""
    out, i = [], 0
    while i < len(cfg):
        if cfg[i + 1] == 5:
            out.append(cfg[i + 6])
        i += cfg[i]
    return out


def enum_done(s, dsts_speed):
    """End of a bus reset at a speed (DSTS.ENUMSPD): ENUMDNE through the
    interrupt handler. Returns GUSBCFG.TRDT after it."""
    b = s.b
    b.shadow[DSTS] = dsts_speed << 1
    b.shadow[GINTSTS] = 1 << 13
    s.call("dcd_int_handler", 1)
    b.shadow[GINTSTS] = 0
    return (b.shadow[GUSBCFG] >> 10) & 0xF


syms = Board(ELF).syms
# soul_settings_t: usb_speed is the byte after reserved5a, 25 bytes from
# the end (reserved5[24] after it)
N_KEYS, N_PROFILES = 68, 4
V4_SIZE = 8 + 6 * N_KEYS * N_PROFILES + 8 + 3 * N_PROFILES + 12 * N_PROFILES + 3 * N_KEYS + 1 + N_PROFILES
USB_SPEED_OFF = V4_SIZE + N_PROFILES + 1

# 0. setting off
s0 = Start(csr=POWER_ON)
assert s0.reached, "never reached tud_init"
assert s0.usb_log == FS_SEQ, "full-speed USB start differs from 2.09:\n" + "\n".join(
    f"{a:#x} {v:#x}" for a, v in s0.usb_log)
assert not any(PHY <= a < PHY + 0x30 for a, _ in s0.b.log), "a Geehy PHY register was written"
assert s0.flags() == 0 and s0.setting() == 0
assert s0.descriptor("tud_descriptor_device_qualifier_cb") is None
assert s0.descriptor("tud_descriptor_other_speed_configuration_cb", 0) is None
FS_CFG = s0.descriptor("tud_descriptor_configuration_cb", 0)
N_EP = len(intervals(FS_CFG))
assert N_EP >= 4 and intervals(FS_CFG) == [1] * N_EP, list(FS_CFG)
out = s0.command(USB_SPEED, 0)
assert list(out[1:6]) == [0, 0, 1, 0, 0], list(out[:8])
trdt0 = (s0.b.shadow[GUSBCFG] >> 10) & 0xF
assert enum_done(s0, 3) == trdt0 == 6, "full-speed PHY: TRDT left as TinyUSB set it"
recal0 = []
s0.b.calls[s0.S["matrix_recalibrate"]] = lambda bd: recal0.append(1)
s0.b.skip.add(s0.S["matrix_recalibrate"])
s0.usb(connected=True, cfg=1, speed=0)
for ms in (1000, 2500, 9000):
    s0.task(ms)
assert recal0 == [], "full speed: the resting points are not measured again"
print("0 setting off: USB start writes the same registers as 2.09 (full-speed PHY), no Geehy PHY "
      "register, no device qualifier, bInterval 1; 0xB7 get: setting 0, full speed, can do high speed")

# 1. set 1
s0.usb(cfg=1)
assert not s0.task(5000) and s0.r32(FAILS) == 0, "a mounted start counts as good"
s0.usb(cfg=0)
s0.command(USB_SPEED, 2, expect=False)
s0.command(USB_SPEED, 1, 2, expect=False)
out = s0.command(USB_SPEED, 1, 1)
assert out[1] == 1 and out[6] == 1 and s0.setting() == 1, list(out[:8])
assert all(a >= WL for a in s0.b.flash_writes), "flash written outside the settings sector"
assert not s0.task(5000 + 249), "restarted before the reply could go out"
assert s0.task(5000 + 250), "no restart after set"
assert s0.r32(FAILS) == 0 and s0.flags() == 0
print("1 0xB7 set 1: saved, reply says it restarts; restart 250 ms later, not counted as a failed "
      "start; [1]=2 and a speed of 2 refused")

# 2. high-speed start
s1 = Start(s0)
log = s1.usb_log
full = s1.b.log
pw = [(a, v) for a, v in full if PHY <= a < PHY + 0x30]
assert [a for a, _ in pw] == [PHY, PHY + 4, PHY + 0x10, PHY + 0x24] and all(v & 1 for _, v in pw[:3]) \
    and pw[3][1] & 7 == 5, [(hex(a), hex(v)) for a, v in pw]
i_rst = [i for i, (a, v) in enumerate(log) if a == 0x40023810]
assert len(i_rst) >= 2 and log[i_rst[0]][1] & (1 << 29) and not log[i_rst[1]][1] & (1 << 29), "OTG_HS reset pulse"
assert s1.b.shadow[0x40023830] & (1 << 29) and s1.b.shadow[0x40023850] & (1 << 29), "OTG_HS clock"
for reg, val in ((GUSBCFG, 0x40002400), (DCFG, 0x02200000), (PCGCCTL, 0), (GCCFG, 0x00210000)):
    assert (reg, val) in log, f"{reg:#x} = {val:#x} as stock"
assert log.index((GUSBCFG, 0x40002400)) < log.index((GCCFG, 0x00210000))
g = s1.b.shadow[GUSBCFG]
assert not g & 0x40 and not g & 0x10 and not g & 0x8 and (g >> 10) & 0xF == 9 and g & (1 << 30), hex(g)
d = s1.b.shadow[DCFG]
assert d & 3 == 0 and d & 0x02200000 == 0x02200000, hex(d)
assert s1.b.shadow[GCCFG] == 0x00210000, hex(s1.b.shadow[GCCFG])
assert s1.flags() == TRYING
q = s1.descriptor("tud_descriptor_device_qualifier_cb")
assert q is not None and q[:4] == bytes([10, 6, 0x10, 0x02]), q
s1.usb(speed=2)
hs_cfg = s1.descriptor("tud_descriptor_configuration_cb", 0)
assert hs_cfg[1] == 2 and intervals(hs_cfg) == [1] * N_EP, list(hs_cfg)
other = s1.descriptor("tud_descriptor_other_speed_configuration_cb", 0)
assert other[1] == 7 and intervals(other) == [1] * N_EP
out = s1.command(USB_SPEED, 0)
assert list(out[1:6]) == [1, 1, 1, 0, 1], list(out[:8])
snap_try = s1.b.snapshot()
print(f"2 setting on: high-speed PHY on as stock (clock, reset, PHY 0x200/0x204/0x210 |= 1, 0x224 = 5, "
      f"GUSBCFG 0x40002400, DCFG 0x02200000, GCCFG 0x00210000); TinyUSB on UTMI+ at high speed "
      f"(GUSBCFG {g:#x}, DCFG {d:#x}); qualifier and other-speed descriptors; bInterval 1 = 8000 Hz")

# 3. a PC sets it up at high speed
recal = []
s1.b.calls[s1.S["matrix_recalibrate"]] = lambda bd: recal.append(bd.reg(UC_ARM_REG_R0))
s1.b.skip.add(s1.S["matrix_recalibrate"])
s1.usb(connected=True, cfg=1, speed=2)
assert not s1.task(1000) and s1.flags() == 0 and s1.r32(FAILS) == 0
# 2.10.1: the resting points are measured again 1 s after the PC set it up
# with the PHY on (the PHY shifts every reading), once
assert not s1.task(1500) and recal == [], recal
assert not s1.task(2100) and recal == [0], recal
assert not s1.task(9000) and recal == [0], recal
out = s1.command(USB_SPEED, 0)
assert list(out[1:6]) == [1, 1, 1, 0, 1], list(out[:8])
assert enum_done(s1, 0) == 9 and enum_done(s1, 3) == 5 and enum_done(s1, 0) == 9, "TRDT by link speed"
assert not s1.task(60_000), "restarted after a good high-speed start"
print("3 set up at high speed: the try counts as working, 0xB7 says high speed; TRDT 9 at high speed, "
      "5 at full speed (stock); the resting points measured again once, 1 s after set-up (2.10.1)")

# 4. no PC within 3 s
s1.b.restore(snap_try)
t0 = s1.r32(s1.S["usb_hs_since"])
fails = s1.r32(FAILS)
assert fails == 1
assert not s1.task(t0 + 2999)
snap_wait = s1.b.snapshot()
assert s1.task(t0 + 3000), "no fall-back after 3 s"
assert s1.flags() == FELL and s1.r32(FAILS) == 0, (s1.flags(), s1.r32(FAILS))
s_after = s1
s1.b.restore(snap_wait)
s1.usb(connected=True)
assert not s1.task(t0 + 2000) and not s1.task(t0 + 4999), "a PC that talks gets 3 s from then"
assert s1.task(t0 + 5000)
print("4 no PC within 3 s: restart at full speed (not a failed start); a PC that talked at 2 s "
      "gets until 5 s")

# 5. the start after the fall-back
s2 = Start(s1)
assert s2.usb_log == FS_SEQ, "full speed after a fall-back differs from 2.09"
assert not any(PHY <= a < PHY + 0x30 for a, _ in s2.b.log)
assert s2.flags() == FELL and s2.setting() == 1
out = s2.command(USB_SPEED, 0)
assert list(out[1:6]) == [1, 0, 1, 1, 0], list(out[:8])
assert s2.descriptor("tud_descriptor_device_qualifier_cb") is None
print("5 after the fall-back: full speed, the 2.09 writes; setting still 1; 0xB7 says it fell back")

# 6. power off and on: tried again
s3 = Start(s2, csr=POWER_ON)
assert s3.flags() == TRYING and any(PHY <= a < PHY + 0x30 for a, _ in s3.b.log)
print("6 power off and on: high speed tried again")

# 7. watchdog reset during a try
s4 = Start(s3, csr=WATCHDOG)
assert s4.reached and s4.r32(FLAG) != BOOT_MAGIC, "watchdog during a try went to the updater"
assert s4.usb_log == FS_SEQ and s4.flags() == FELL
s5 = Start(s4, csr=WATCHDOG, ram={FAILS: 0}, run_usb=False)
assert not s5.reached and s5.r32(FLAG) == BOOT_MAGIC and any(AIRCR_RESET(a, v) for a, v in s5.boot_log), \
    "a watchdog reset outside a try no longer goes to the updater"
print("7 watchdog reset during a try: full speed, not the updater; otherwise the updater (as before)")

# 8. a PHY that never starts
s6 = Start(s3, csr=POWER_ON, dead_phy=True)
# (the try left the OTG_HS low-power clock bit on, as it is out of reset)
tail = [(a, v & ~(1 << 29) if a == 0x40023850 else v) for a, v in s6.usb_log[-len(FS_SEQ):]]
assert tail == FS_SEQ, "\n".join(f"{a:#x} {v:#x}" for a, v in s6.usb_log)
assert s6.flags() == FELL and s6.usb_ms < 40, s6.usb_ms
assert s6.call("board_usb_hs_on")[0] == 0
assert s6.descriptor("tud_descriptor_device_qualifier_cb") is None
assert not any(AIRCR_RESET(a, v) for a, v in s6.b.log)
print(f"8 a PHY that never starts: full speed in the same start after {s6.usb_ms:.0f} ms, the 2.09 writes")

# 9. a fault
s7 = Start(s3, csr=POWER_ON)
assert s7.flags() == TRYING
_, flog = s7.call("HardFault_Handler", count=200_000)
assert any(AIRCR_RESET(a, v) for a, v in flog) and s7.r32(FLAG) != BOOT_MAGIC and s7.flags() == FELL
s8 = Start(s2)
assert s8.flags() == FELL
_, flog = s8.call("HardFault_Handler", count=200_000)
assert s8.r32(FLAG) == BOOT_MAGIC, "a fault outside a try no longer goes to the updater"
print("9 a fault during a try: restart at full speed; outside a try: the updater (as before)")

# 10. the updater on high speed; set 0 / set 1 on high speed
s9 = Start(s3, csr=POWER_ON)
s9.usb(connected=True, cfg=1, speed=2)
s9.task(100)
snap_hs = s9.b.snapshot()
_, blog = s9.call("board_enter_bootloader", count=2_000_000)
assert s9.r32(FLAG) == BOOT_MAGIC and any(AIRCR_RESET(a, v) for a, v in blog), "updater"
s9.b.restore(snap_hs)
out = s9.command(USB_SPEED, 1, 1)
assert out[6] == 0 and not s9.task(1000), "set 1 on high speed restarted"
out = s9.command(USB_SPEED, 1, 0)
assert out[1] == 0 and out[6] == 1 and s9.setting() == 0
assert s9.task(1000 + 250) and s9.flags() == 0
s10 = Start(s9)
assert s10.usb_log == FS_SEQ and s10.flags() == 0
print("10 the updater flag and reset work on high speed; set 0 there restarts at full speed "
      "(the 2.09 writes), set 1 there changes nothing")

# 11. boot protocol report
s = s10
S = s.S
sent = []


def fake_ready(bd):
    bd.uc.reg_write(UC_ARM_REG_R0, 1)
    bd.uc.reg_write(UC_ARM_REG_PC, bd.reg(UC_ARM_REG_LR))


def fake_report(bd):
    sent.append(bd.reg(UC_ARM_REG_R3))
    fake_ready(bd)


s.b.calls[S["tud_hid_n_ready"]] = fake_ready
s.b.calls[S["tud_hid_n_report"]] = fake_report
s.b.skip.discard(S["hid_send_reports"])
s.usb(connected=True, cfg=1)
lengths = {}
# "unopened": TinyUSB's protocol byte is 0 (boot) before the interface opens,
# but the host never asked for boot -> the full report (the other checks run
# the firmware like that). "report" / "boot": what SET_PROTOCOL leaves.
for mode, name, asked in ((0, "unopened", False), (1, "report", True), (0, "boot", True)):
    s.b.uc.mem_write(S["_hidd_itf"] + 6, bytes([mode]))
    assert s.call("tud_hid_n_get_protocol", 0)[0] == mode
    if asked:
        s.call("tud_hid_set_protocol_cb", 0, mode)
    sent.clear()
    kb = S["kb_report"]
    s.b.uc.mem_write(kb, bytes([s.b.uc.mem_read(kb, 1)[0] ^ 0x02]))   # Left Shift
    s.call("hid_send_reports")
    assert sent, f"{name}: no keyboard report"
    lengths[name] = sent[0]
assert lengths == {"unopened": 28, "report": 28, "boot": 8}, lengths
print("11 keyboard report: 8 bytes once the host sets boot protocol, 28 in report protocol "
      "and before any SET_PROTOCOL")

# 12. bcdDevice
sys.path.insert(0, str(BOARD_DIR.parents[2] / "tools"))
import fwversions  # noqa: E402
ver = fwversions.SOUL
major, minor = (int(x, 16) for x in ver.split("."))
dev = s.descriptor("tud_descriptor_device_cb")
assert struct.unpack_from("<H", dev, 12)[0] == major << 8 | minor, dev.hex()
print(f"12 bcdDevice {major << 8 | minor:#06x} = firmware {ver}")
print("check_210_usb: all passed")
