"""A strict model of the parts of an STM32G431 that the reader uses, round the real program in Unicorn. GPL-3.0-or-later.

It stops with an error when the program does something the reference manual (RM0440) forbids: a peripheral touched without its
clock, too few flash wait states, the ADC set up while it runs, too short a wait, a frame cut by CS, and so on.
Time is counted with the Cortex-M4 instruction timings, plus a few clocks for every peripheral access (on the slow side).
"""
import re, struct, subprocess, os, tempfile
from unicorn import *
from unicorn.arm_const import *

HERE = os.path.dirname(os.path.abspath(__file__)); ELF = os.path.join(HERE, '..', 'build', 'reader.elf'); BIN = os.path.join(HERE, '..', 'reader.bin')
def costs(*args):
    out = {}
    for l in subprocess.run(['arm-none-eabi-objdump', *(args or ('-d', ELF))], capture_output=True, text=True, check=True).stdout.splitlines():
        m = re.match(r'\s*([0-9a-f]+):\t([0-9a-f ]+?)\s*\t(\S+)\t?(.*)', l)
        if not m: continue
        op, args = m[3].split('.')[0], m[4]; c = 1
        if op.startswith(('ldm', 'stm', 'push', 'pop')): c = 1 + args[args.index('{'):].count(',') + 1 + (3 if 'pc' in args else 0)
        elif op in ('ldrd', 'strd'): c = 3
        elif op.startswith('ldr'): c = 2
        elif op.startswith('str'): c = 1
        elif op in ('udiv', 'sdiv'): c = 12
        elif op in ('dsb', 'dmb', 'isb'): c = 4
        out[int(m[1], 16)] = (c, len(m[2].replace(' ', '')) // 2)
    return out
COSTS = costs()

class Costs(dict):
    """The same for a program without its .elf: read from the chip's memory as it gets there"""
    def __init__(s, u): s.u = u
    def __missing__(s, a):
        with tempfile.NamedTemporaryFile() as f:
            f.write(s.u.mem_read(a, 64)); f.flush()
            new = costs('-D', '-b', 'binary', '-marm', '-Mforce-thumb', '--adjust-vma=%#x' % a, f.name)
        for x in sorted(new)[:-1]: s.setdefault(x, new[x])
        return s[a]

class Bad(Exception): pass
RCC, FLASH, PWR, IWDG = 0x40021000, 0x40022000, 0x40007000, 0x40003000
GPIO = {0x48000000: 'A', 0x48000400: 'B', 0x48000800: 'C'}
ADC1, ADC2, ADCC, DMA, MUX, SPI = 0x50000000, 0x50000100, 0x50000300, 0x40020000, 0x40020800, 0x40013000
VREFBUF, DBG, CRC, BKP = 0x40010030, 0xE0042000, 0x40023000, 0x40002500

class Chip:
    """volts(adc, channel, time in ns) gives the 12 bit reading. break_ names things that never happen."""
    def __init__(s, reader=1, volts=lambda a, c, t: 0, break_=(), ids=None, hook=None, csr=0x0C000000, backup=0, image=None):
        s.volts, s.broken, s.hook = volts, set(break_), hook
        s.ids = ids if ids is not None else {1: 0, 2: 1, 3: 2}[reader]
        s.ns = 0.0; s.cyc = 0; s.hz = 16e6; s.events = []; s.reset = None; s.frames = []; s.feeds = []; s.log = []; s.laps = []
        s.cyccnt0 = None; s.starts = []; s.adc_starts = 0; s.last = None; s.cs = 1; s.cs_rise = -1e9; s.cs_fall = None
        s.r = {RCC + 0: 0x00000500, RCC + 8: 0x5, RCC + 0xC: 0x1000, RCC + 0x48: 0x100, FLASH: 0x00040600, PWR + 0x80: 0x100, PWR + 8: 0x8000,
               0x48000000: 0xABFFFFFF, 0x4800000C: 0x64000000, 0x48000008: 0x0C000000, 0x48000400: 0xFFFFFEBF, 0x48000408: 0xC0, 0x4800040C: 0x100, 0x48000800: 0xFFFFFFFF,
               0x48000014: 0, VREFBUF: 2, SPI + 4: 0x700, SPI + 8: 2, ADC1 + 8: 0x20000000, ADC2 + 8: 0x20000000, ADC1 + 0xC: 0x80000000, ADC2 + 0xC: 0x80000000}
        s.r[RCC + 0x94] = csr; s.r[BKP] = backup
        s.wd = None; s.kr_open = False; s.wd_deadline = None; s.boost_ns = None; s.half_ns = None
        s.vreg = {}; s.cal_end = {}; s.running = False; s.dma_i = 0; s.tx = None
        u = s.u = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS); u.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
        img = image or open(BIN, 'rb').read(); s.img = img             # image: other bytes with the same code (instant/tests)
        u.mem_map(0x08000000, 0x20000); u.mem_write(0x08000000, b'\xff' * 0x20000); u.mem_write(0x08000000, img)
        u.mem_map(0x20000000, 0x5800 + 0x800); u.mem_write(0x20000000, b'\xA5' * 0x5800); u.mem_map(0x10000000, 0x2800 + 0x800); u.mem_write(0x10000000, b'\xA5' * 0x2800)
        for base, size in ((0x40000000, 0x30000), (0x48000000, 0x2000), (0x50000000, 0x1000), (0xE0000000, 0x100000)):
            u.mmio_map(base, size, lambda u, o, n, b: s.read(b + o, n), base, lambda u, o, n, v, b: s.write(b + o, n, v), base)
        s.costs = COSTS if img == open(BIN, 'rb').read() else Costs(u)
        u.hook_add(UC_HOOK_CODE, s.code)
        sp, pc = struct.unpack_from('<2I', img); u.reg_write(UC_ARM_REG_SP, sp); s.pc = pc
        if not sp == 0x20005800: raise Bad('stack')
    # ---- time
    def code(s, u, a, n, _):
        c, l = s.costs[a]
        if s.last is not None and s.last != a: c += 2                    # the last instruction jumped
        s.last = a + l; s.tick(c)
        if s.ns > s.end: s.u.emu_stop()                                  # here and not in a register access: that instruction would run twice
    def tick(s, c):
        s.cyc += c; s.ns += c * 1e9 / s.hz
        while s.events and s.events[0][0] <= s.ns: s.events.pop(0)[1]()
        if s.wd_deadline and s.ns > s.wd_deadline: s.stop('watchdog')
    def at(s, ns, f): s.events.append((ns, f)); s.events.sort(key=lambda e: e[0])
    def stop(s, why):
        if not s.reset: s.reset = (why, s.ns)
        s.u.emu_stop()
    def run(s, us):  # WFI: nothing can wake the chip, so the rest of the time just passes
        s.end = us * 1000; s.err = None
        try: s.u.emu_start(s.pc | 1, 0xFFFFFFFF)
        except UcError as e:
            if not s.err and not s.reset: raise Bad('%s at pc %08x' % (e, s.u.reg_read(UC_ARM_REG_PC)))
        if s.err: raise Bad(s.err)
        s.pc = s.u.reg_read(UC_ARM_REG_PC)
        return s
    def need(s, ok, text):
        if not ok and not s.err: s.err = '%s (pc %08x, %.2f us)' % (text, s.u.reg_read(UC_ARM_REG_PC), s.ns / 1000); s.u.emu_stop()
    # ---- registers
    def clocked(s, a):
        g = lambda r, b: s.r.get(RCC + r, 0) >> b & 1
        if 0x48000000 <= a < 0x48002000: return g(0x4C, (a - 0x48000000) >> 10)
        if 0x50000000 <= a < 0x50000400: return g(0x4C, 13)
        if DMA <= a < DMA + 0x400: return g(0x48, 0)
        if CRC <= a < CRC + 0x400: return g(0x48, 12)
        if MUX <= a < MUX + 0x400: return g(0x48, 2)
        if SPI <= a < SPI + 0x400: return g(0x60, 12)
        if VREFBUF <= a < VREFBUF + 8: return g(0x60, 0)
        if a == BKP: return g(0x58, 10)
        if PWR <= a < PWR + 0x400: return g(0x58, 28)
        return a < 0x40004000 or RCC <= a < RCC + 0x400 or FLASH <= a < FLASH + 0x400 or a >= 0xE0000000
    def read(s, a, n):
        s.tick(3); s.need(s.clocked(a), 'read of %08x without its clock' % a); v = s.r.get(a, 0)
        if a == 0xE0001004: return s.cyc & 0xFFFFFFFF if s.cyccnt0 else 0
        if a == RCC:
            if 'HSIRDY' in s.broken: v &= ~0x400
        if a == IWDG + 0xC: return 1 if s.wd and s.ns < s.wd else 0
        if a == PWR + 0x14: return 0x400 if 'VOSF' in s.broken else 0
        if a == 0x48000810: return ((s.ids & 3) if s.r[0x4800080C] >> 16 & 0xF == 5 else 0) << 8
        if a == SPI + 8: return 2 | (0x80 if (s.tx and s.ns < s.tx) or 'SPI' in s.broken else 0)
        return v
    def write(s, a, n, v):
        s.tick(2); s.need(s.clocked(a), 'write of %08x without its clock' % a); old = s.r.get(a, 0)
        s.need(n == 4 or a == CRC, 'odd size write'); s.r[a] = v
        if a == 0xE000ED0C:
            if v & 0xFFFF0004 == 0x05FA0004: s.stop('software')
            else: s.need(0, 'AIRCR %08x' % v)
        elif a == 0xE0001000: s.cyccnt0 = v & 1 and s.r.get(0xE000EDFC, 0) >> 24 & 1
        elif a >= 0xE0000000: s.need(a in (0xE0001004, 0xE000EDFC, DBG + 8), 'core register %08x' % a)
        elif a == IWDG:
            if v == 0xCCCC: s.wd_on = True; s.wd_deadline = s.ns + 4096 * 4 / 32e3 * 1e9
            elif v == 0x5555: s.kr_open = True
            elif v == 0xAAAA: s.kr_open = False; s.feeds.append(s.ns); s.wd_deadline = s.ns + (s.r.get(IWDG + 8, 0xFFF) + 1) * 4 / 34e3 * 1e9 * (1 << s.r.get(IWDG + 4, 0))
            else: s.need(0, 'IWDG key')
        elif a in (IWDG + 4, IWDG + 8): s.need(s.kr_open, 'IWDG locked'); s.wd = s.ns + 200e3
        elif a == RCC:
            v = v & ~0x02000400 | (0x400 if v & 0x100 else 0) | old & 0x02000000; s.r[a] = v
            if v >> 24 & 1 and not old >> 24 & 1 and 'PLL' not in s.broken: s.at(s.ns + 40e3, lambda: s.r.__setitem__(RCC, s.r[RCC] | 1 << 25))
            if not v >> 24 & 1: s.r[a] &= ~(1 << 25)
        elif a == RCC + 0x94: s.r[a] = v & ~0xFF800000
        elif a == BKP: s.need(s.r.get(PWR, 0) >> 8 & 1, 'backup register locked')
        elif a == RCC + 0xC:
            s.need(not s.r[RCC] >> 24 & 1, 'PLL changed while on'); m, n_, r = (v >> 4 & 15) + 1, v >> 8 & 127, ((v >> 25 & 3) + 1) * 2
            vin = 16e6 / m; s.need(v & 3 == 2 and 2.66e6 <= vin <= 16e6 and 96e6 <= vin * n_ <= 344e6 and v >> 24 & 1, 'PLL settings'); s.pll = vin * n_ / r
        elif a == RCC + 8:
            sw = v & 3; h = v >> 4 & 15; s.need(v & 0x3F00 == 0, 'APB dividers')
            if sw == 3: s.need(s.r[RCC] >> 25 & 1, 'switch to a PLL that is not ready')
            f = (s.pll if sw == 3 else 16e6) / (1 if h < 8 else 2 << (h - 8)); ws = s.r[FLASH] & 15
            s.need(f <= 34e6 * (ws + 1), 'flash wait states'); s.need(f <= 150e6 or not s.r[PWR + 0x80] & 0x100, '170 MHz without boost')
            if f > 85e6: s.need(s.half_ns is not None and s.ns - s.half_ns >= 990, 'less than 1 us between the two clock steps')
            elif f > 80e6: s.half_ns = s.ns
            s.hz = f; s.r[a] = v & ~12 | (0 if 'SWS' in s.broken else sw << 2)
        elif a == FLASH: s.need(v & 0x700 == 0x700, 'flash caches'); s.need(v >> 18 & 1, 'debug access switched off')
        elif a == RCC + 0x2C:
            if v >> 13 & 1:
                for b in (ADC1, ADC2):
                    for o in range(0, 0x100, 4): s.r.pop(b + o, None)
                    s.r[b + 8] = 0x20000000; s.r[b + 0xC] = 0x80000000
                s.r.pop(ADCC + 8, None); s.vreg.clear(); s.cal_end.clear(); s.running = False
        elif a & 0xFFFFFE00 == ADC1 and a & 0x3FF < 0x200: s.adc(a & 0xFFFFFF00, a & 0xFF, v, old)
        elif a == ADCC + 8:
            s.need(not (s.r[ADC1 + 8] | s.r[ADC2 + 8]) & 0x80000001, 'common ADC setting with an ADC on'); s.need(v >> 16 & 3 == 3, 'ADC clock')
        elif a == CRC + 8: s.need(v == 9, 'CRC CR %x' % v); s.crc = s.r.get(CRC + 0x10, 0xFFFFFFFF); s.r[CRC] = s.crc
        elif a == CRC:
            s.need(s.r.get(CRC + 0x14) == 0x1021 and s.crc < 0x10000, 'CRC settings'); s.tick(n)
            for i in range(8 * n - 1, -1, -1): s.crc = (s.crc << 1 ^ (0x1021 if (s.crc >> 15 ^ v >> i) & 1 else 0)) & 0xFFFF
            s.r[CRC] = s.crc
        elif a == DMA + 4: s.r[DMA] = s.r.get(DMA, 0) & ~v
        elif DMA + 8 <= a < DMA + 0x30: s.need(not s.r.get(DMA + 8 + (a - DMA - 8) // 20 * 20, 0) & 1 or (a - DMA - 8) % 20 == 0, 'DMA channel changed while on')
        elif SPI <= a < SPI + 0x20: s.spi(a - SPI, v, old)
        elif a & 0x3FF == 0x18 and a in (0x48000018,):
            new = 1 if v >> 15 & 1 else 0 if v >> 31 & 1 else s.cs; s.need(v in (1 << 15, 1 << 31), 'other pins of port A')
            s.r[0x48000014] = new << 15
            if s.r[0x48000000] >> 30 == 1 and new != s.cs: s.edge(new)
        elif a == 0x48000000:
            s.need(v >> 26 & 15 == 0b1010, 'debug wires taken'); s.need(v >> 30 != 1 or s.r[0x48000014] >> 15 & 1, 'CS dips when it becomes an output')
        elif a == 0x48000400: s.need(v >> 6 & 3 != 2 or s.r.get(SPI, 0) & 0x40, 'SPI legs before the SPI is on')
    def adc(s, b, o, v, old):
        cr = s.r[b + 8]
        if o == 0: s.r[b] = old & ~v; return
        if o != 8: s.need(not cr & 0x8000000C, 'ADC register %x while busy' % o); return
        s.need(not (v & 0x20000000 and v & 0x10000000), 'ADC power')
        s.r[b + 8] = v
        if v >> 28 & 1 and b not in s.vreg: s.need(not old >> 29 & 1, 'regulator on in deep power-down'); s.vreg[b] = s.ns
        if v >> 31 & 1:
            s.need(s.ns - s.vreg.get(b, 1e18) >= 20e3 and not v & 1 and not v >> 30 & 1, 'calibration too early or wrong')
            s.need(s.r.get(ADCC + 8, 0) >> 16 & 3 == 3, 'calibration without the ADC clock')
            def done(): s.r[b + 8] &= 0x7FFFFFFF; s.cal_end[b] = s.ns
            if 'ADCAL' not in s.broken: s.at(s.ns + 116 / 42.5e6 * 1e9, done)
        if v & 1 and not old & 1:
            s.need(s.ns - s.cal_end.get(b, 1e18) >= 4 / 42.5e6 * 1e9, 'ADC on too soon after calibration')
            if 'ADRDY' not in s.broken: s.at(s.ns + 1000, lambda: s.r.__setitem__(b, s.r.get(b, 0) | 1))
        elif old & 1: s.r[b + 8] |= 1
        if v & 4: s.start()
    def seq(s, b):
        q = [s.r.get(b + 0x30, 0), s.r.get(b + 0x34, 0), s.r.get(b + 0x38, 0)]; L = (q[0] & 15) + 1
        return [q[i // 5] >> 6 * (i % 5) & 31 for i in range(1, L + 1)]
    def start(s):
        r = s.r; c = r[ADCC + 8]; s.adc_starts += 1
        s.need(r[ADC1] & 1 and r[ADC2] & 1, 'start before both ADCs are ready'); s.need(c & 31 == 6 and c >> 14 & 3 == 2 and c >> 13 & 1, 'dual mode or its DMA')
        s.q = [s.seq(ADC1), s.seq(ADC2)]; s.need(len(s.q[0]) == len(s.q[1]) == 12, 'lengths'); s.need(all(x != y or y == 10 for x, y in zip(*s.q)), 'same leg on both ADCs at once (channel 10 is two different legs)')
        for b in (ADC1, ADC2):
            s.need(r[b + 0xC] & 0x7FFFFFFF == 0x2000, 'CFGR %08x' % r[b + 0xC])
            for ch in s.q[b == ADC2]: s.need((r[b + 0x14] >> 3 * ch if ch < 10 else r[b + 0x18] >> 3 * (ch - 10)) & 7 == 2, 'sampling time')
            s.need(r.get(b + 0xB0, 0) == 0 and r.get(b + 0x10, 0) == 0, 'DIFSEL or CFGR2')
        ccr = r[DMA + 8]; s.need(ccr & 0x7FFF == 0x3AA1, 'ADC DMA %04x' % ccr); s.need(r[DMA + 0xC] == 24 and r[DMA + 0x10] == ADCC + 0xC and r[MUX] == 5, 'ADC DMA wiring')
        s.need(abs(s.hz - 170e6) < 1, 'clock'); s.buf = r[DMA + 0x14]; s.dma_i = 0; s.step_ns = 25 / 42.5e6 * 1e9; s.running = True; s.gen = getattr(s, 'gen', 0) + 1; g = s.gen
        s.t0 = s.ns; s.n = 0; s.at(s.ns + s.step_ns, lambda: s.conv(g))
    def conv(s, g):
        if g != s.gen or not s.running or not s.r[DMA + 8] & 1 or 'STALL' in s.broken: return
        i = s.n % 12; t = s.t0 + s.n * s.step_ns + 12.5 / 42.5e6 * 1e9; s.n += 1
        if s.hook: s.hook(s)
        if s.r[ADC1] >> 4 & 1: return                                    # after a lost reading the DMA is not asked any more
        w = s.volts(1, s.q[0][i], t) | s.volts(2, s.q[1][i], t) << 16
        s.u.mem_write(s.buf + 4 * s.dma_i, struct.pack('<I', w)); s.dma_i += 1
        if s.dma_i == 12: s.r[DMA] = s.r.get(DMA, 0) | 4; s.laps.append(s.ns)
        if s.dma_i == 24: s.r[DMA] = s.r.get(DMA, 0) | 2; s.dma_i = 0; s.laps.append(s.ns)
        s.at(s.t0 + (s.n + 1) * s.step_ns, lambda: s.conv(g))
    # ---- the wire
    def edge(s, new):
        s.cs = new
        if new:
            s.need(s.cur is not None and s.ns >= s.cur_end, 'CS rises inside a frame'); s.frames.append((s.first, s.ns, bytes(s.cur))); s.hold = min(getattr(s, 'hold', 1e9), s.ns - s.cur_end); s.cur = None; s.cs_rise = s.ns
        else: s.gap = min(getattr(s, 'gap', 1e9), s.ns - s.cs_rise); s.cs_fall = s.ns; s.starts.append((s.ns, s.laps[-1])); s.cur = None
    cur = None
    def spi(s, o, v, old):
        r = s.r
        if o == 0: s.need(v & ~0x40 == 0x314, 'SPI CR1 %04x' % v); s.need(not v & 0x40 or s.r[SPI + 4] & 0x1F01 == 0x1701, 'SPI CR2 before it is on')
        if o == 4:
            s.need(v & ~2 == 0x1701, 'SPI CR2 %04x' % v)
            if v & 2 and not old & 2:
                s.need(s.cs == 0, 'frame without CS'); s.setup = min(getattr(s, 'setup', 1e9), s.ns - s.cs_fall)
                tx, rx = DMA + 0x1C, DMA + 0x30
                s.need(r[tx] & 0x7FFF == 0x1091 and r[rx] & 0x7FFF == 0x2001, 'SPI DMA %04x %04x' % (r[tx], r[rx])); s.need(r[tx + 4] == 16 == r[rx + 4] and r[tx + 8] == r[rx + 8] == SPI + 0xC and r[MUX + 4] == 11 and r[MUX + 8] == 10, 'SPI DMA wiring')
                s.need(r[0x48000400] >> 6 & 63 == 0b101110 and r[0x48000420] & 0xF0F000 == 0x505000, 'SPI pins')
                s.first = s.ns; s.cur = bytearray(); a = r[tx + 12]; bit = 8 / s.hz * 1e9; s.cur_end = s.ns + 128 * bit; s.tx = s.cur_end
                for i in range(16): s.at(s.ns + max(0, i - 4) * 8 * bit, lambda i=i: s.cur.extend(s.u.mem_read(a + i, 1)))
                if 'SPI' not in s.broken: s.at(s.cur_end, lambda: r.__setitem__(DMA, r[DMA] | 0x200))
