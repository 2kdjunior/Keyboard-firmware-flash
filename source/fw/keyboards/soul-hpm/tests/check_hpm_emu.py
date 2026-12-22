"""Run the Soul HPM build (HPMicro HPM5300, RISC-V) in Unicorn.

usage: python3 check_hpm_emu.py build/soul-hpm/firmware.elf
(reads soul-hpm.bin, the whole flash image from 0x80000000, from the same
folder)

The chip is modelled only as far as Soul uses it:
 - flash at 0x80000000 holding the image, ILM / DLM RAM;
 - the ROM API table (0x2001FF00) with stub functions for the XPI NOR
   driver (get_config, erase_sector, program change the emulated flash) and
   run_bootloader (records its argument and stops);
 - peripherals as plain registers, with the few status bits start-up polls
   (PLL lock, DCDC, ADC calibration and conversions, USB controller reset);
 - the Andes custom CSRs (cache and misc control) read as 0 and ignore
   writes; machine timer from the instruction count.
No interrupts run.

What it checks:
 1. the image the ROM sees: XPI NOR option block, boot header, entry;
 2. start-up reaches the main loop and runs it (matrix_scan many times);
 3. flash: the settings are written only into Soul's own sectors, never the
    option block, the boot header or the program; a write below Soul's
    pages is refused without reaching the ROM;
 4. pins: no pad outside the allowed set is ever configured (BOOT straps,
    JTAG, the flash bus, port X / Y), at start-up or for any pin id 0..111
    in any mode; the AT32 pin id -> HPM pad map moves the right pad with the
    right pulls, each pad from one id only, an id with no pad touches
    nothing;
 5. ADC: a one-shot read on channel 13 reads ADC0 channel 13 and scales
    16 -> 12 bits;
 6. update mode: board_enter_bootloader asks the ROM for its USB HID ISP
    (api_boot_arg_t 0xEB030200).
"""
import struct
import subprocess
import sys
from pathlib import Path

from unicorn import (UC_ARCH_RISCV, UC_HOOK_BLOCK, UC_HOOK_CODE, UC_HOOK_INTR, UC_MODE_RISCV32, Uc,
                     UcError)
from unicorn.riscv_const import (UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_A3,
                                 UC_RISCV_REG_A4, UC_RISCV_REG_A5, UC_RISCV_REG_PC, UC_RISCV_REG_RA,
                                 UC_RISCV_REG_SP, UC_RISCV_REG_X0)

ELF = Path(sys.argv[1]).resolve()
IMG = ELF.with_name("soul-hpm.bin").read_bytes()
FLASH, FLASH_SIZE = 0x80000000, 0x100000
ILM, DLM = 0x00000000, 0x00080000
ROM, ROM_TABLE = 0x20000000, 0x2001FF00
STOP = 0x2000F000          # return address that ends a direct call
SYSCTL, IOC, PLL, PPOR, PCFG = 0xF4000000, 0xF4040000, 0xF40C0000, 0xF4100000, 0xF4104000
GPIO0, USB0, OTP, ADC0, XPI0 = 0xF00D0000, 0xF300C000, 0xF3050000, 0xF3080000, 0xF3000000
PLIC, MCHTMR = 0xE4000000, 0xE6000000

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
WL_END = FLASH + FLASH_SIZE

# --- 1. the image the ROM reads ------------------------------------------
hdr, o0, o1 = struct.unpack_from("<3I", IMG, 0x400)
ok(hdr == 0xFCF90002 and o1 == 0x1000, f"NOR option block {hdr:#x} {o0:#x} {o1:#x}")
tag, ver, length, flags, _sv, _fv, cnt, dc, sig = struct.unpack_from("<BBHIHBBHH", IMG, 0x1000)
ok((tag, ver, cnt, flags, dc, sig) == (0xBF, 0x10, 1, 0, 0, 0), "boot header")
off, size, fflags, _r, load, _r2, entry = struct.unpack_from("<7I", IMG, 0x1010)
ok(off == 0x2000 and load == entry == FLASH + 0x3000 == S["_start"], "fw info: app at 0x80003000")
ok(fflags == 0 and 0x3000 + size <= len(IMG), f"fw info flags {fflags} size {size}")

# --- the machine ---------------------------------------------------------
uc = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
flash = bytearray(b"\xff" * FLASH_SIZE)
flash[:len(IMG)] = IMG
uc.mem_map(FLASH, FLASH_SIZE)
uc.mem_write(FLASH, bytes(flash))
uc.mem_map(ILM, 0x20000)
uc.mem_map(DLM, 0x20000)
uc.mem_map(ROM, 0x20000)

regs = {}            # peripheral registers by address
last_read = [0]
writes = []          # (address, value) of every peripheral write
icount = [0]


def reg_read(base):
    def rd(_uc, offset, size, _ud):
        a = base + offset
        last_read[0] = a
        v = regs.get(a & ~3, 0)
        # Status bits start-up waits for
        if a - PLL in (0x0, 0x80, 0x180, 0xC0, 0xC4, 0xC8, 0x1C0, 0x1C4, 0x1C8):
            # XTAL / PLL MFI / PLL DIV: enabled, not busy, responded
            v = (v & ~0x80000000) | 0x30000000
        if a == PCFG + 0x10:
            v |= 0x10000000  # DCDC ready
        if a == ADC0 + 0x1210:
            v &= ~0x80       # calibration done
        if a == MCHTMR:
            v = (icount[0] * 4) & 0xFFFFFFFF
        if a == MCHTMR + 4:
            v = (icount[0] * 4) >> 32
        if ADC0 + 0x400 <= a < ADC0 + 0x440:  # BUS_RESULT[ch]: valid + value
            ch = (a - ADC0 - 0x400) // 4
            v = (1 << 16) | (0xABC0 if ch == 13 else 0x8000)
        if OTP + 88 * 4 <= a < OTP + 92 * 4:     # UUID shadow words
            v = 0x12345678 + a - OTP
        return (v >> ((a & 3) * 8)) & ((1 << (size * 8)) - 1)
    return rd


def reg_write(base):
    def wr(_uc, offset, size, value, _ud):
        a = base + offset
        old = regs.get(a & ~3, 0)
        sh = (a & 3) * 8
        mask = ((1 << (size * 8)) - 1) << sh
        v = (old & ~mask) | ((value << sh) & mask)
        if a == USB0 + 0x140:      # USBCMD: the reset bit clears itself
            v &= ~2
        regs[a & ~3] = v
        writes.append((a, value))
    return wr


for base, size in ((PLIC, 0x400000), (MCHTMR, 0x1000), (0xF0000000, 0x100000),
                   (0xF3000000, 0x100000), (0xF4000000, 0x200000)):
    uc.mmio_map(base, size, reg_read(base), None, reg_write(base), None)

# --- ROM API stubs --------------------------------------------------------
STUBS = {}
rom_calls = []


def stub(name, fn):
    addr = ROM + 0x100 + 0x10 * len(STUBS)
    uc.mem_write(addr, struct.pack("<I", 0x00008067))  # ret
    STUBS[addr] = (name, fn)
    return addr


def a(i):
    return uc.reg_read((UC_RISCV_REG_A0, UC_RISCV_REG_A1, UC_RISCV_REG_A2, UC_RISCV_REG_A3,
                        UC_RISCV_REG_A4, UC_RISCV_REG_A5)[i])


def nor_get_config():
    opt = uc.mem_read(a(2), 12)
    rom_calls.append(("get_config", struct.unpack("<3I", opt)))
    return 0


def nor_erase_sector():
    addr = a(3)
    rom_calls.append(("erase_sector", addr))
    if addr % 4096 or addr >= FLASH_SIZE:
        return 1
    uc.mem_write(FLASH + addr, b"\xff" * 4096)
    return 0


def nor_program():
    src, dst, n = a(3), a(4), a(5)
    rom_calls.append(("program", dst, n))
    data = bytes(uc.mem_read(src, n))
    cur = bytes(uc.mem_read(FLASH + dst, n))
    uc.mem_write(FLASH + dst, bytes(x & y for x, y in zip(cur, data)))  # NOR: 1 -> 0 only
    return 0


boot_arg = []


def run_bootloader():
    boot_arg.append(struct.unpack("<I", uc.mem_read(a(0), 4))[0])
    rom_calls.append(("run_bootloader",))
    uc.emu_stop()
    return 0


def forbidden(name):
    def f():
        rom_calls.append((name,))
        ok(False, f"ROM function {name} called")
        return 1
    return f


nor_if = ROM + 0x1000
nor_table = [0, stub("get_config", nor_get_config), stub("init", forbidden("nor_init")),
             stub("enable_write", forbidden("enable_write")), stub("get_status", forbidden("get_status")),
             stub("wait_busy", forbidden("wait_busy")), stub("erase", forbidden("erase")),
             stub("erase_chip", forbidden("erase_chip")), stub("erase_sector", nor_erase_sector),
             stub("erase_block", forbidden("erase_block")), stub("program", nor_program)]
uc.mem_write(nor_if, struct.pack(f"<{len(nor_table)}I", *nor_table))
otp_if = ROM + 0x1100
uc.mem_write(otp_if, struct.pack("<8I", *[stub(f"otp{i}", forbidden(f"otp{i}")) for i in range(8)]))
table = [1, 0, stub("run_bootloader", run_bootloader), otp_if, 0, nor_if]
uc.mem_write(ROM_TABLE, struct.pack(f"<{len(table)}I", *table))


def on_stub(_uc, address, _size, _ud):
    if address in STUBS:
        name, fn = STUBS[address]
        r = fn()
        uc.reg_write(UC_RISCV_REG_A0, r & 0xFFFFFFFF)


# Andes custom CSRs (mcache_ctl, mmisc_ctl ...) trap as illegal in Unicorn:
# read as 0, writes ignored, carry on with the next instruction
csr_skips = [0]


def on_intr(_uc, intno, _ud):
    pc = uc.reg_read(UC_RISCV_REG_PC)

    def is_csr(i):
        return i & 0x7F == 0x73 and (i >> 12) & 7 in (1, 2, 3, 5, 6, 7)
    # Unicorn reports the trap with pc at the faulting instruction or just
    # past it: take whichever is the CSR access
    for at, nxt in ((pc, pc + 4), (pc - 4, pc)):
        insn = struct.unpack("<I", uc.mem_read(at, 4))[0]
        if intno == 2 and is_csr(insn):
            rd = (insn >> 7) & 0x1F
            if rd:
                uc.reg_write(UC_RISCV_REG_X0 + rd, 0)
            uc.reg_write(UC_RISCV_REG_PC, nxt)
            csr_skips[0] += 1
            return
    ok(False, f"trap {intno} at {pc:#x} insn {insn:#010x}")
    uc.emu_stop()


uc.hook_add(UC_HOOK_CODE, on_stub, begin=ROM, end=ROM + 0x2000)
uc.hook_add(UC_HOOK_INTR, on_intr)

loops = [0]


block_hits = {}


def on_block(_uc, address, _size, _ud):
    icount[0] += max(1, _size // 3)
    n = block_hits[address] = block_hits.get(address, 0) + 1
    if n == 3_000_000 and loops[0] == 0:
        ok(False, f"stuck at {address:#x}, last register read {last_read[0]:#x}")
        uc.emu_stop()
    if address == S["matrix_scan"]:
        loops[0] += 1
        if loops[0] >= 300:
            uc.emu_stop()


uc.hook_add(UC_HOOK_BLOCK, on_block)

# --- 2. boot to the main loop ---------------------------------------------
try:
    uc.emu_start(S["_start"], 0xFFFFFFF0, count=400_000_000)
except UcError as e:
    ok(False, f"boot: {e} at {uc.reg_read(UC_RISCV_REG_PC):#x}")
ok(loops[0] >= 300, f"main loop ran {loops[0]} times (pc {uc.reg_read(UC_RISCV_REG_PC):#x})")
print(f"boot: ~{icount[0]} instructions, main loop x{loops[0]}, {csr_skips[0]} custom CSR accesses skipped")

# --- 3. flash --------------------------------------------------------------
gets = [c for c in rom_calls if c[0] == "get_config"]
ok(gets and gets[0][1] == (0xFCF90002, 5, 0x1000), f"flash set up from the boot option block: {gets}")
erased = [c[1] for c in rom_calls if c[0] == "erase_sector"]
programmed = [(c[1], c[2]) for c in rom_calls if c[0] == "program"]
ok(erased and programmed, f"settings written at first start ({len(erased)} erases, {len(programmed)} programs)")
low = [x for x in erased if FLASH + x < SA_PAGE] + [d for d, _ in programmed if FLASH + d < SA_PAGE]
ok(not low, f"flash written below Soul's pages: {low}")
ok(bytes(uc.mem_read(FLASH, len(IMG))) == IMG, "the program, boot header and option block are unchanged")


def call(fn, *args, count=2_000_000):
    for i, v in enumerate(args):
        uc.reg_write(UC_RISCV_REG_A0 + i, v)
    uc.reg_write(UC_RISCV_REG_RA, STOP)
    uc.reg_write(UC_RISCV_REG_SP, S["_stack"] - 0x100)
    uc.emu_start(fn, STOP, count=count)
    return uc.reg_read(UC_RISCV_REG_A0)


n = len(rom_calls)
buf = DLM + 0x10000
uc.mem_write(buf, b"\x00" * 16)
ok(call(S["flash_write"], 0x1000, buf, 4) == 0, "flash_write over the boot header refused")
ok(call(S["flash_erase"], 0) == 0, "flash_erase of sector 0 refused")
ok(len(rom_calls) == n, "refused writes never reached the ROM")

# --- 4. pins ---------------------------------------------------------------
PAD_FUNC = lambda p: IOC + p * 8
PAD_CTL = lambda p: IOC + p * 8 + 4
ALLOWED = set(range(0, 2)) | set(range(9, 24)) | set(range(32, 48)) | {24, 25}


def pads_touched(ws):
    return {(adr - IOC) // 8 for adr, _ in ws if IOC <= adr < IOC + 0x1000}


bad = sorted(p for p in pads_touched(writes) if p not in ALLOWED)
ok(not bad, f"forbidden pads configured during start-up: {bad}")
usb = {(adr - IOC) // 8 for adr, v in writes if adr in (PAD_FUNC(24), PAD_FUNC(25)) and v == 0x100}
ok(usb == {24, 25}, "PA24 / PA25 switched to USB (analog) for the flash in the package")

w0 = len(writes)
call(S["sa_hw_pin_mode"], 8, 1)              # AT32 PA8 -> HPM PA00, pull-up
pa0_ctl = regs.get(PAD_CTL(0), 0)
ok(pa0_ctl & 0x60000 == 0x60000 and (pa0_ctl >> 20) & 3 == 1, f"PA00 pull-up 47k: {pa0_ctl:#x}")
ok(regs.get(PAD_FUNC(0), 1) == 0, "PA00 as GPIO")
ok(pads_touched(writes[w0:]) == {0}, f"only PA00 moved: {pads_touched(writes[w0:])}")
w0 = len(writes)
call(S["sa_hw_pin_mode"], 16 + 13, 5)        # AT32 PB13: no HPM pad
call(S["sa_hw_pin_mode"], 13, 5)             # AT32 PA13 (SWD there): none either
ok(len(writes) == w0, "ids without a pad touch nothing")
ok(call(S["sa_hw_pin_read"], 13) == 0, "an id without a pad reads low")
call(S["sa_hw_pin_mode"], 9, 5)              # AT32 PA9 -> HPM PA01, driven high
ok(regs.get(GPIO0 + 0x204, 0) & 2 and regs.get(GPIO0 + 0x104, 0) & 2, "PA01 output, high")
call(S["sa_hw_pin_mode"], 9, 0)
ok(regs.get(GPIO0 + 0x208, 0) & 2, "PA01 back to input")
call(S["sa_hw_pin_mode"], 34, 3)             # AT32 PC2 = ADC ch 12 -> HPM PB04, analog
ok(regs.get(PAD_FUNC(32 + 4), 0) == 0x100, "ADC channel 12 pad PB04 analog")
# Every id the finder could name (0..111), every mode: only allowed pads,
# and each pad reached from exactly one id
w0 = len(writes)
seen = {}
for pin in range(112):
    for mode in (1, 2, 3, 0):
        w1 = len(writes)
        call(S["sa_hw_pin_mode"], pin, mode)
        for p in pads_touched(writes[w1:]):
            seen.setdefault(p, set()).add(pin)
bad = sorted(p for p in pads_touched(writes) if p not in ALLOWED)
ok(not bad, f"forbidden pads configured: {bad}")
ok(all(len(v) == 1 for v in seen.values()), f"a pad reached from two ids: {seen}")
ok(len(seen) == 33, f"{len(seen)} pads reachable (want 16 ADC + 17 plain)")

# --- 5. ADC ----------------------------------------------------------------
v = call(S["sa_hw_adc"], 13, count=5_000_000)
ok(v == 0xABC, f"ADC channel 13 read {v:#x} (want 0xabc)")

# --- 6. update mode --------------------------------------------------------
try:
    call(S["board_enter_bootloader"], count=50_000_000)
except UcError as e:
    ok(False, f"enter bootloader: {e}")
ok(boot_arg == [0xEB030200], f"ROM ISP asked for: {[hex(x) for x in boot_arg]}")
ok(not any(c[0].startswith("otp") for c in rom_calls), "no OTP function called")

print(f"{checks - fails}/{checks} checks passed")
sys.exit(1 if fails else 0)
