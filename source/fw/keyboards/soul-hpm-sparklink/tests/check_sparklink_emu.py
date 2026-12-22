"""Run Soul HPM behind the SparkLink XS117 bootloader in Unicorn.

usage: python3 check_sparklink_emu.py build/soul-hpm-sparklink/firmware.elf
(reads soul-hpm-sparklink.bin, the program for 0x80021000, from the same
folder)

The flash is laid out as an AE64 Pro's (fw/hardware/hpm5300/sparklink.h),
with made-up contents: no SparkLink code is run or included. The bootloader
region holds only an XPI NOR option block and the bootloader record (magic,
board ID); the active bank holds a SparkLink app file around the Soul
program; the backup bank a made-up "stock" app file; the stock settings a
pattern. The program is started at _start as the bootloader would, on the
same machine model as soul-hpm's check (ROM API stubs for the XPI NOR
driver, peripherals as plain registers, no interrupts).

What it checks:
 1. the program: _start at 0x80021000, info block at +0x40, fits the bank;
 2. a new program's start is armed: the header sector is erased before
    USB, Soul still reaches its main loop;
 3. once USB has been set up for 1.5 s the 20 header bytes come back
    exactly, with Soul's record (tag, CRC, one good start);
 4. starts 2 and 3 are armed again, start 4 writes nothing (trusted);
 5. a start that never gets USB leaves the bank invalid (so the
    bootloader would restore the stock backup);
 6. no bootloader record / a bank that was not started by the bootloader:
    nothing is written;
 7. update mode writes exactly the update marker D6 C7 B8 A9 00 00 00 00
    and resets; a fault does the same; LEAVE 2 asks the ROM ISP;
 8. over every run: flash written only in the bank's header sector and
    Soul's own pages; the bootloader, the program, the backup bank and the
    stock settings are never touched; no OTP function called.
"""
import struct
import subprocess
import sys
import zlib
from pathlib import Path

from unicorn import (UC_ARCH_RISCV, UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_INTR, UC_MODE_RISCV32, Uc,
                     UcError)
from unicorn.riscv_const import (UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_A3,
                                 UC_RISCV_REG_A4, UC_RISCV_REG_A5, UC_RISCV_REG_PC, UC_RISCV_REG_RA,
                                 UC_RISCV_REG_SP, UC_RISCV_REG_X0)

ELF = Path(sys.argv[1]).resolve()
PROG = ELF.with_name("soul-hpm-sparklink.bin").read_bytes()
FLASH, FLASH_SIZE = 0x80000000, 0x100000
ILM, DLM = 0x00000000, 0x00080000
ROM, ROM_TABLE = 0x20000000, 0x2001FF00
STOP = 0x2000F000
IOC, PLL, PPOR, PCFG = 0xF4040000, 0xF40C0000, 0xF4100000, 0xF4104000
USB0, OTP, ADC0 = 0xF300C000, 0xF3050000, 0xF3080000
PLIC, MCHTMR = 0xE4000000, 0xE6000000
CONFIG, BANK, APP, BACKUP, SETTINGS = 0x8001F000, 0x80020000, 0x80021000, 0x80060000, 0x800A0000
MAGIC, BOARD = 0xBEAF5AA5, 0x0030000A
MARKER = bytes([0xD6, 0xC7, 0xB8, 0xA9, 0, 0, 0, 0])

fails = checks = 0


def ok(cond, msg):
    global fails, checks
    checks += 1
    if not cond:
        fails += 1
        print("FAIL", msg)


def symbols(elf):
    out = subprocess.run(["riscv-none-elf-nm", str(elf)], capture_output=True, text=True, check=True).stdout
    return {p[2]: int(p[0], 16) for p in (l.split() for l in out.splitlines()) if len(p) == 3}


S = symbols(ELF)
SA_PAGE = S["_sa_page"]

# --- 1. the program ---------------------------------------------------------
ok(S["_start"] == APP, f"_start at {S['_start']:#x}")
t0, t1, link, vendor = struct.unpack_from("<4I", PROG, 0x40)
ok((t0, t1, link, vendor) == (0x4C554F53, 0x4B525053, APP, 16), "info block SOUL SPRK 0x80021000 vendor 16")
ok(APP + len(PROG) <= BACKUP, f"program ends at {APP + len(PROG):#x}, before the backup bank")
ok(SA_PAGE >= 0x800C0000, f"Soul's pages at {SA_PAGE:#x}, above the stock settings")


def container(payload, board=BOARD):
    hdr = struct.pack("<5I", MAGIC, board, 0x1000, len(payload), zlib.crc32(payload) & 0xFFFFFFFF)
    return hdr + b"\x00" * (0x1000 - len(hdr)) + payload


STOCK = bytes((i * 7 + 3) & 0xFF for i in range(100_000))
SOUL_FILE = container(PROG)


def fresh_flash(config=True):
    f = bytearray(b"\xff" * FLASH_SIZE)
    f[0x400:0x40C] = struct.pack("<3I", 0xFCF90002, 5, 0x1000)
    f[0x3000:0x3100] = bytes(range(256))          # stands in for the bootloader's code
    if config:
        f[CONFIG - FLASH:CONFIG - FLASH + 20] = struct.pack("<5I", MAGIC, BOARD, 0x1CA6300A, 0, 0)
    f[BANK - FLASH:BANK - FLASH + len(SOUL_FILE)] = SOUL_FILE
    sf = container(STOCK)
    f[BACKUP - FLASH:BACKUP - FLASH + len(sf)] = sf
    f[SETTINGS - FLASH:SETTINGS - FLASH + 0x2000] = bytes((i * 13) & 0xFF for i in range(0x2000))
    return f


class Machine:
    """One start of the chip with the given flash contents"""

    def __init__(self, flash):
        uc = self.uc = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
        uc.mem_map(FLASH, FLASH_SIZE)
        uc.mem_write(FLASH, bytes(flash))
        uc.mem_map(ILM, 0x20000)
        uc.mem_map(DLM, 0x20000)
        uc.mem_map(ROM, 0x20000)
        self.regs, self.writes, self.rom_calls, self.boot_arg = {}, [], [], []
        self.icount, self.time_add, self.loops, self.reset = 0, 0, 0, False
        self.block_hits = {}
        for base, size in ((PLIC, 0x400000), (MCHTMR, 0x1000), (0xF0000000, 0x100000),
                           (0xF3000000, 0x100000), (0xF4000000, 0x200000)):
            uc.mmio_map(base, size, self._rd(base), None, self._wr(base), None)
        self.stubs = {}
        nor_if = ROM + 0x1000
        nor_table = [0, self.stub("get_config", self.nor_get_config), self.stub("init", self.forbid("nor_init")),
                     self.stub("enable_write", self.forbid("enable_write")),
                     self.stub("get_status", self.forbid("get_status")), self.stub("wait_busy", self.forbid("wait_busy")),
                     self.stub("erase", self.forbid("erase")), self.stub("erase_chip", self.forbid("erase_chip")),
                     self.stub("erase_sector", self.nor_erase_sector), self.stub("erase_block", self.forbid("erase_block")),
                     self.stub("program", self.nor_program)]
        uc.mem_write(nor_if, struct.pack(f"<{len(nor_table)}I", *nor_table))
        otp_if = ROM + 0x1100
        uc.mem_write(otp_if, struct.pack("<8I", *[self.stub(f"otp{i}", self.forbid(f"otp{i}")) for i in range(8)]))
        table = [1, 0, self.stub("run_bootloader", self.run_bootloader), otp_if, 0, nor_if]
        uc.mem_write(ROM_TABLE, struct.pack(f"<{len(table)}I", *table))
        uc.hook_add(UC_HOOK_CODE, self.on_stub, begin=ROM, end=ROM + 0x2000)
        uc.hook_add(UC_HOOK_INTR, self.on_intr)
        uc.hook_add(UC_HOOK_BLOCK, self.on_block)

    def flash(self):
        return bytes(self.uc.mem_read(FLASH, FLASH_SIZE))

    def _rd(self, base):
        def rd(_uc, offset, size, _ud):
            a = base + offset
            v = self.regs.get(a & ~3, 0)
            if a - PLL in (0x0, 0x80, 0x180, 0xC0, 0xC4, 0xC8, 0x1C0, 0x1C4, 0x1C8):
                v = (v & ~0x80000000) | 0x30000000
            if a == PCFG + 0x10:
                v |= 0x10000000
            if a == ADC0 + 0x1210:
                v &= ~0x80
            ticks = self.icount * 4 + self.time_add
            if a == MCHTMR:
                v = ticks & 0xFFFFFFFF
            if a == MCHTMR + 4:
                v = ticks >> 32
            if ADC0 + 0x400 <= a < ADC0 + 0x440:
                v = (1 << 16) | 0x8000
            if OTP + 88 * 4 <= a < OTP + 92 * 4:
                v = 0x12345678 + a - OTP
            return (v >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)
        return rd

    def _wr(self, base):
        def wr(_uc, offset, size, value, _ud):
            a = base + offset
            old = self.regs.get(a & ~3, 0)
            sh = (a & 3) * 8
            mask = ((1 << (size * 8)) - 1) << sh
            v = (old & ~mask) | ((value << sh) & mask)
            if a == USB0 + 0x140:
                v &= ~2
            self.regs[a & ~3] = v
            self.writes.append((a, value))
            if a == PPOR + 0x1C and value:      # software reset
                self.reset = True
                self.uc.emu_stop()
        return wr

    def stub(self, name, fn):
        addr = ROM + 0x100 + 0x10 * len(self.stubs)
        self.uc.mem_write(addr, struct.pack("<I", 0x00008067))
        self.stubs[addr] = (name, fn)
        return addr

    def a(self, i):
        return self.uc.reg_read((UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_A3,
                                 UC_RISCV_REG_A4, UC_RISCV_REG_A5)[i])

    def nor_get_config(self):
        self.rom_calls.append(("get_config", struct.unpack("<3I", self.uc.mem_read(self.a(2), 12))))
        return 0

    def nor_erase_sector(self):
        addr = self.a(3)
        self.rom_calls.append(("erase_sector", addr))
        if addr % 4096 or addr >= FLASH_SIZE:
            return 1
        self.uc.mem_write(FLASH + addr, b"\xff" * 4096)
        return 0

    def nor_program(self):
        src, dst, n = self.a(3), self.a(4), self.a(5)
        self.rom_calls.append(("program", dst, n))
        if not (ILM <= src < ILM + 0x20000 or DLM <= src < DLM + 0x20000):
            ok(False, f"program source {src:#x} is not RAM")
        data = bytes(self.uc.mem_read(src, n))
        cur = bytes(self.uc.mem_read(FLASH + dst, n))
        self.uc.mem_write(FLASH + dst, bytes(x & y for x, y in zip(cur, data)))
        return 0

    def run_bootloader(self):
        self.boot_arg.append(struct.unpack("<I", self.uc.mem_read(self.a(0), 4))[0])
        self.rom_calls.append(("run_bootloader",))
        self.uc.emu_stop()
        return 0

    def forbid(self, name):
        def f():
            self.rom_calls.append((name,))
            ok(False, f"ROM function {name} called")
            return 1
        return f

    def on_stub(self, _uc, address, _size, _ud):
        if address in self.stubs:
            r = self.stubs[address][1]()
            self.uc.reg_write(UC_RISCV_REG_A0, r & 0xFFFFFFFF)

    def on_intr(self, _uc, intno, _ud):
        pc = self.uc.reg_read(UC_RISCV_REG_PC)

        def is_csr(i):
            return i & 0x7F == 0x73 and (i >> 12) & 7 in (1, 2, 3, 5, 6, 7)
        insn = 0
        for at, nxt in ((pc, pc + 4), (pc - 4, pc)):
            insn = struct.unpack("<I", self.uc.mem_read(at, 4))[0]
            if intno == 2 and is_csr(insn):
                rd = (insn >> 7) & 0x1F
                if rd:
                    self.uc.reg_write(UC_RISCV_REG_X0 + rd, 0)
                self.uc.reg_write(UC_RISCV_REG_PC, nxt)
                return
        ok(False, f"trap {intno} at {pc:#x} insn {insn:#010x}")
        self.uc.emu_stop()

    def on_block(self, _uc, address, size, _ud):
        self.icount += max(1, size // 3)
        n = self.block_hits[address] = self.block_hits.get(address, 0) + 1
        if n == 3_000_000 and self.loops == 0:
            ok(False, f"stuck at {address:#x}")
            self.uc.emu_stop()
        if address == S["matrix_scan"]:
            self.loops += 1
            if self.loops >= self.stop_after:
                self.uc.emu_stop()

    def run(self, loops, start=None):
        self.stop_after = self.loops + loops
        try:
            if start is not None:
                self.uc.emu_start(start, 0xFFFFFFF0, count=400_000_000)
            else:
                self.uc.emu_start(self.uc.reg_read(UC_RISCV_REG_PC), 0xFFFFFFF0, count=400_000_000)
        except UcError as e:
            ok(False, f"run: {e} at {self.uc.reg_read(UC_RISCV_REG_PC):#x}")

    def call(self, fn, *args, count=50_000_000):
        for i, v in enumerate(args):
            self.uc.reg_write(UC_RISCV_REG_A0 + i, v)
        self.uc.reg_write(UC_RISCV_REG_RA, STOP)
        self.uc.reg_write(UC_RISCV_REG_SP, S["_stack"] - 0x100)
        try:
            self.uc.emu_start(fn, STOP, count=count)
        except UcError as e:
            ok(False, f"call {fn:#x}: {e}")
        return self.uc.reg_read(UC_RISCV_REG_A0)

    def status(self):
        return struct.unpack("<4I", self.uc.mem_read(S["spark_status"], 16))

    def mount(self, on=True):
        self.uc.mem_write(S["_usbd_dev"] + 1, bytes([1 if on else 0]))


all_writes = []


def boot(flash, mount=True):
    """One start from _start; USB 'set up' after the first loops, then 2 s"""
    m = Machine(flash)
    m.run(60, start=S["_start"])
    st0 = m.status()
    hdr_after_start = m.flash()[BANK - FLASH:BANK - FLASH + 0x1000]
    if mount:
        m.mount()
        m.run(20)
        m.time_add += 24_000_000 * 2      # 2 s later
        m.run(20)
    all_writes.extend(c for c in m.rom_calls if c[0] in ("erase_sector", "program"))
    return m, st0, hdr_after_start


def header(f):
    return f[BANK - FLASH:BANK - FLASH + 20]


# --- 2./3. first start of a new program -----------------------------------
flash = fresh_flash()
m, st0, hdr0 = boot(flash)
ok(m.loops >= 60, f"main loop ran ({m.loops})")
ok(st0[0] == 2 and st0[1] == 0 and st0[2] == BOARD, f"start 1 armed: status {st0}")
ok(hdr0 == b"\xff" * 0x1000, "start 1: header sector erased before USB")
gets = [c for c in m.rom_calls if c[0] == "get_config"]
ok(gets and gets[0][1] == (0xFCF90002, 5, 0x1000), "flash set up from the bootloader's option block")
f1 = m.flash()
ok(m.status()[0] == 3, f"start 1 committed after USB set-up: {m.status()}")
ok(header(f1) == SOUL_FILE[:20], "header bytes written back exactly")
rec = struct.unpack_from("<10I", f1, BANK - FLASH + 0x100)
ok(rec[0] == 0x4B525053 and rec[1] == zlib.crc32(PROG) & 0xFFFFFFFF and rec[2] == 0 and rec[3] == 0xFFFFFFFF,
   f"record: tag, CRC, one good start {[hex(x) for x in rec[:4]]}")
ok(f1[APP - FLASH:APP - FLASH + len(PROG)] == PROG, "program bytes unchanged")
crc_ok = zlib.crc32(f1[APP - FLASH:APP - FLASH + len(PROG)]) & 0xFFFFFFFF == struct.unpack_from("<I", f1, BANK - FLASH + 16)[0]
ok(crc_ok, "the bank passes the bootloader's check again (magic, board, CRC)")

# --- 4. starts 2 and 3 armed again, 4 trusted ------------------------------
f = f1
for n in (2, 3):
    m, st, h = boot(f)
    ok(st[0] == 2 and st[1] == n - 1, f"start {n} armed with {n - 1} good starts: {st}")
    f = m.flash()
    ok(m.status()[0] == 3 and header(f) == SOUL_FILE[:20], f"start {n} committed")
good = sum(1 for i in range(8) if struct.unpack_from("<I", f, BANK - FLASH + 0x108 + 4 * i)[0] == 0)
ok(good == 3, f"3 good starts recorded ({good})")
m, st, h = boot(f)
ok(st[0] == 1 and st[1] == 3, f"start 4 trusted: {st}")
ok(not [c for c in m.rom_calls if c[0] in ("erase_sector", "program") and c[1] < 0xF0000],
   "start 4 writes nothing in the bank")
ok(m.flash()[:0xF0000] == f[:0xF0000], "start 4: flash below Soul's pages unchanged")
f_trusted = m.flash()

# --- 5. a start that never gets USB ----------------------------------------
m, st, h = boot(fresh_flash(), mount=False)
f5 = m.flash()
ok(st[0] == 2 and header(f5)[:4] == b"\xff" * 4, "no USB: the header stays erased (next power-up restores the stock backup)")
ok(f5[BACKUP - FLASH:BACKUP - FLASH + 0x1000 + len(STOCK)] == container(STOCK), "backup bank untouched")

# --- 6. not started by SparkLink's bootloader ------------------------------
m, st, h = boot(fresh_flash(config=False))
ok(st[0] == 0 and not [c for c in m.rom_calls if c[0] == "erase_sector" and c[1] < 0xF0000],
   f"no bootloader record: nothing done ({st})")
other = fresh_flash()
other[CONFIG - FLASH + 4:CONFIG - FLASH + 8] = struct.pack("<I", 0x00300099)
m, st, h = boot(other)
ok(st[0] == 0 and header(m.flash()) == SOUL_FILE[:20], "board ID differs from the bootloader's: nothing done")

# --- 7. update mode, fault, LEAVE 2 ----------------------------------------
m = Machine(f_trusted)
m.run(30, start=S["_start"])
m.call(S["board_enter_bootloader"], count=100_000_000)
fm = m.flash()
ok(m.reset, "update mode resets the chip")
ok(fm[BANK - FLASH:BANK - FLASH + 8] == MARKER and fm[BANK - FLASH + 8:BANK - FLASH + 0x1000] == b"\xff" * (0x1000 - 8),
   "update mode: exactly the update marker in the header sector")
ok(fm[APP - FLASH:APP - FLASH + len(PROG)] == PROG, "update mode: program untouched")
all_writes.extend(c for c in m.rom_calls if c[0] in ("erase_sector", "program"))

m = Machine(f_trusted)
m.run(30, start=S["_start"])
m.call(S["spark_fault"], count=100_000_000)
ok(m.reset and m.flash()[BANK - FLASH:BANK - FLASH + 8] == MARKER, "a fault: update marker, then reset")
all_writes.extend(c for c in m.rom_calls if c[0] in ("erase_sector", "program"))
dis = subprocess.run(["riscv-none-elf-objdump", "-d", str(ELF)], capture_output=True, text=True).stdout
trap = dis[dis.index("<hpm_trap>:"):]
trap = trap[:trap.find("\n\n") if "\n\n" in trap else len(trap)]
ok("<spark_fault>" in trap, "the trap handler goes to spark_fault")

m = Machine(f_trusted)
m.run(30, start=S["_start"])
m.call(S["sa_hw_leave"], 2, count=100_000_000)
ok(m.boot_arg == [0xEB030200], f"LEAVE 2: the chip's ROM ISP ({[hex(x) for x in m.boot_arg]})")
ok(m.flash()[BANK - FLASH:BANK - FLASH + 20] == SOUL_FILE[:20], "LEAVE 2 leaves the bank alone")
m = Machine(f_trusted)
m.run(30, start=S["_start"])
m.call(S["sa_hw_leave"], 1, count=100_000_000)
fl = m.flash()
ok(m.reset and fl[BANK - FLASH:BANK - FLASH + 8] == MARKER and fl[SA_PAGE - FLASH:SA_PAGE - FLASH + 4096] == b"\xff" * 4096,
   "LEAVE 1: wiring page wiped, update marker, reset")
all_writes.extend(c for c in m.rom_calls if c[0] in ("erase_sector", "program"))

# --- 8. where the flash was written, over every run ------------------------
own = SA_PAGE - FLASH


def allowed(addr, n):
    return (0x20000 <= addr and addr + n <= 0x21000) or addr >= own


bad = [c for c in all_writes if not allowed(c[1], 4096 if c[0] == "erase_sector" else c[2])]
ok(not bad, f"flash written outside the header sector and Soul's pages: {bad[:5]}")
ok(fl[:0x20000] == fresh_flash()[:0x20000], "bootloader region untouched")
ok(fl[BACKUP - FLASH:SETTINGS - FLASH + 0x2000] == fresh_flash()[BACKUP - FLASH:SETTINGS - FLASH + 0x2000],
   "backup bank and stock settings untouched")
ok(not any(c[0].startswith("otp") for c in all_writes), "no OTP function called")

print(f"{checks - fails}/{checks} checks passed")
sys.exit(1 if fails else 0)
