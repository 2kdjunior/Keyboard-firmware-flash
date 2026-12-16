"""Stock firmware peripheral trace: run a keyboard's stock Cortex-M image in
the Unicorn emulator with a pretend peripheral bus and log what its start-up
code does to GPIO, ADC and SPI registers. From the log: which pins become
analog inputs (sensors), which become outputs and in what order (select
lines, column drives), the ADC conversion sequence, which SPI blocks are set
up. No disassembler and no per-firmware patterns needed.

Research tool for docs/research (not shipped in Soul HE). Needs
`pip install unicorn` (GPL-2.0; run as a separate tool, not linked into Soul).
ST-F4-style memory map (STM32F4, APM32F4, GD32F4, AT32F4xx); other families
need their own register table.

usage: python3 -I tools/stock_trace.py IMAGE BASE [blocks] [irq_rounds]
  IMAGE  raw app image (no vendor header), BASE its link address
  e.g.   python3 -I tools/stock_trace.py app_0x08020000.bin 0x08020000 300000 0

The pretend bus: every register reads what was last written, except
  - RCC/CRM: clocks report ready, the switch status follows the request;
  - the DWT cycle counter runs;
  - a register polled 3 times in a row at the same place flips all its bits
    (ends wait-for-flag loops whatever the flag's sense);
  - a small RAM variable polled 3000 times steps by one (waits on a state an
    interrupt would set).
After the main code runs out of its budget, each interrupt handler is
called once per round as if it fired.

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See <https://www.gnu.org/licenses/>.
"""
import struct, sys, collections
from unicorn import *
from unicorn.arm_const import *

img = open(sys.argv[1], 'rb').read()
base = int(sys.argv[2], 0)
budget = int(sys.argv[3]) if len(sys.argv) > 3 else 3_000_000

uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
FL = 0x08000000
uc.mem_map(FL, 0x100000)
uc.mem_write(base, img)
uc.mem_map(0x0, 0x100000)
uc.mem_write(base - FL, img) if base > FL else None
uc.mem_map(0x10000000, 0x10000)          # CCM
uc.mem_map(0x1FFF0000, 0x10000)          # system memory / option bytes
uc.mem_map(0x20000000, 0x80000)          # SRAM
uc.mem_map(0x40000000, 0x20000000)       # peripherals
uc.mem_map(0xE0000000, 0x100000)         # PPB
# chip facts firmware reads at start: flash size (ST F4 / Artery), UID
uc.mem_write(0x1FFF7A22, struct.pack('<H', 1024))
uc.mem_write(0x1FFFF7E0, struct.pack('<H', 256))
uc.mem_write(0xE0042000, struct.pack('<I', 0x10076413))
TRAP = 0x1FFFF000
uc.mem_write(TRAP, b'\x00\xbf' * 8)

GPIO = {0x40020000 + 0x400 * i: 'ABCDEFGHI'[i] for i in range(9)}
REG = {0x00: 'MODE', 0x04: 'OTYPE', 0x0C: 'PULL', 0x14: 'ODR', 0x18: 'BSRR', 0x28: 'CLR',
       0x20: 'AFRL', 0x24: 'AFRH'}
ADCS = {0x40012000: 'ADC1', 0x40012100: 'ADC2', 0x40012200: 'ADC3'}
SPIS = {0x40013000: 'SPI1', 0x40003800: 'SPI2', 0x40003C00: 'SPI3', 0x40013400: 'SPI4'}

state = {'blocks': 0}
log = []
mode = collections.defaultdict(lambda: None)   # (port,pin) -> last mode
last_rd = {'key': None, 'n': 0}
reads = collections.Counter()

hot = collections.Counter()
def on_block(uc, addr, size, ud):
    state['blocks'] += 1
    if state['blocks'] > budget - 20000:
        hot[addr] += 1
    if state['blocks'] > budget:
        uc.emu_stop()
uc.hook_add(UC_HOOK_BLOCK, on_block)

def on_trap(uc, addr, size, ud):
    uc.emu_stop()
uc.hook_add(UC_HOOK_CODE, on_trap, begin=TRAP, end=TRAP + 16)

def on_read(uc, access, addr, size, value, ud):
    pc = uc.reg_read(UC_ARM_REG_PC)
    key = (pc, addr)
    if last_rd['key'] == key:
        last_rd['n'] += 1
    else:
        last_rd['key'], last_rd['n'] = key, 0
    reads[addr & ~3] += 1
    # RCC (ST) / CRM (Artery) at 0x40023800: clocks are ready at once, the
    # switch status mirrors the switch request
    if addr == 0x40023800:
        v = int.from_bytes(uc.mem_read(addr, 4), 'little')
        for on in (0, 16, 24, 26, 28):
            if v >> on & 1:
                v |= 1 << (on + 1)
        uc.mem_write(addr, v.to_bytes(4, 'little'))
        return
    if addr == 0xE0001004:   # DWT cycle counter: about 16 cycles a block
        state['cyc'] = state.get('cyc', 0) + 20000
        uc.mem_write(addr, (state['cyc'] & 0xFFFFFFFF).to_bytes(4, 'little'))
        return
    if addr == 0x40023808:
        v = int.from_bytes(uc.mem_read(addr, 4), 'little')
        v = (v & ~0xC) | ((v & 3) << 2)
        uc.mem_write(addr, v.to_bytes(4, 'little'))
        return
    if last_rd['n'] >= 3:   # a polling loop: flip every bit once
        cur = int.from_bytes(uc.mem_read(addr, size), 'little')
        uc.mem_write(addr, (cur ^ ((1 << (8 * size)) - 1)).to_bytes(size, 'little'))
        last_rd['n'] = 0
    p = addr & ~0x3FF
    if p in ADCS and (addr & 0xFF) == 0x4C:
        log.append((state['blocks'], 'ADCREAD', ADCS[p], 0))
    if p in SPIS and (addr & 0xFF) == 0x0C:
        log.append((state['blocks'], 'SPIREAD', SPIS[p], 0))

ram_polls = collections.Counter()
def on_ram_read(uc, access, addr, size, value, ud):
    # A loop waiting for an interrupt to change a RAM variable (USB state,
    # a DMA-done flag): after many reads, step the value
    pc = uc.reg_read(UC_ARM_REG_PC)
    k = (pc, addr)
    ram_polls[k] += 1
    if ram_polls[k] % 3000 == 0:
        cur = int.from_bytes(uc.mem_read(addr, size), 'little')
        if cur >= 0x100:
            return
        uc.mem_write(addr, ((cur + 1) & ((1 << (8 * size)) - 1)).to_bytes(size, 'little'))
        log.append((state['blocks'], 'RAMPOKE', '%08X' % addr, cur + 1))
uc.hook_add(UC_HOOK_MEM_READ, on_ram_read, begin=0x20000000, end=0x2007FFFF)

def on_write(uc, access, addr, size, value, ud):
    p = addr & ~0x3FF
    off = addr & 0x3FF
    t = state['blocks']
    if p in GPIO and off in REG:
        log.append((t, 'GPIO', GPIO[p] + ':' + REG[off], value & 0xFFFFFFFF, size))
    elif p in ADCS or (p == 0x40012000 and off >= 0x300):
        log.append((t, 'ADC', ADCS.get(p, 'ADCC') + ':%02X' % off, value & 0xFFFFFFFF, size))
    elif p in SPIS:
        log.append((t, 'SPI', SPIS[p] + ':%02X' % off, value & 0xFFFFFFFF, size))
uc.hook_add(UC_HOOK_MEM_READ, on_read, begin=0x40000000, end=0x5FFFFFFF)
uc.hook_add(UC_HOOK_MEM_READ, on_read, begin=0xE0000000, end=0xE00FFFFF)
uc.hook_add(UC_HOOK_MEM_WRITE, on_write, begin=0x40000000, end=0x5FFFFFFF)

def on_intr(uc, intno, ud):
    # SVC / exceptions: skip the instruction
    uc.emu_stop()
    state['intr'] = intno
uc.hook_add(UC_HOOK_INTR, on_intr)

sp, reset = struct.unpack('<2I', img[:8])
vect = struct.unpack('<%dI' % 128, img[:512])

def run(pc, steps):
    state['blocks'] = 0
    global budget
    budget = steps
    try:
        uc.emu_start(pc | 1, 0xFFFFFFFF)
    except UcError as e:
        log.append((state['blocks'], 'STOP', str(e), uc.reg_read(UC_ARM_REG_PC)))

uc.reg_write(UC_ARM_REG_SP, sp)
uc.reg_write(UC_ARM_REG_MSP, sp)
run(reset, budget)
print('# hot', [(hex(a), n) for a, n in hot.most_common(12)], file=sys.stderr)
print('# main stopped after', state['blocks'], 'blocks at', hex(uc.reg_read(UC_ARM_REG_PC)), 'intr', state.get('intr'), file=sys.stderr)
log.append((0, 'PHASE', 'irq', 0))
# Then call each distinct IRQ handler a few times as if it fired
default = collections.Counter(vect[2:]).most_common(1)[0][0]
for rnd in range(int(sys.argv[4]) if len(sys.argv) > 4 else 3):
    for i, h in enumerate(vect[16:], 16):
        if h in (0, default) or not (base <= h < base + len(img)):
            continue
        uc.reg_write(UC_ARM_REG_LR, TRAP | 1)
        uc.reg_write(UC_ARM_REG_SP, sp - 0x200)
        log.append((0, 'IRQ', i - 16, h))
        run(h, 200000)

# Summary: final pin modes from MODE writes (2 bits per pin), analog pins, outputs
def decode(log):
    modes = {}
    for e in log:
        if e[1] == 'GPIO' and e[2].endswith(':MODE'):
            port = e[2][0]
            v = e[3]
            for pin in range(16):
                modes[port + str(pin)] = (v >> (2 * pin)) & 3
    return modes
if __name__ == '__main__':
    for e in log:
        print(e[0], e[1], e[2], hex(e[3]) if isinstance(e[3], int) else e[3], *e[4:])
    m = decode(log)
    names = {0: 'in', 1: 'out', 2: 'af', 3: 'analog'}
    for k in (1, 3, 2):
        print(names[k], sorted(p for p, v in m.items() if v == k))
    # Outputs in the order they were first made outputs (select / column order)
    order, seen, prev = [], set(), {}
    for e in log:
        if e[1] == 'GPIO' and e[2].endswith(':MODE'):
            port, v = e[2][0], e[3]
            for pin in range(16):
                now = (v >> (2 * pin)) & 3
                if now in (1, 3) and prev.get(port + str(pin)) != now and port + str(pin) not in seen:
                    seen.add(port + str(pin))
                    order.append(('out ' if now == 1 else 'analog ') + port + str(pin))
                prev[port + str(pin)] = now
    print('first set, in order:', ' '.join(order))
    # ADC regular sequence (ST SQR1..3 / Artery OSQ1..3 at 0x2C..0x34)
    regs = {}
    for e in log:
        if e[1] == 'ADC' and e[2].startswith('ADC'):
            regs[e[2]] = e[3]
    for adc in ('ADC1', 'ADC2', 'ADC3'):
        sq1, sq2, sq3 = (regs.get('%s:%02X' % (adc, o)) for o in (0x2C, 0x30, 0x34))
        if sq3 is None:
            continue
        n = ((sq1 or 0) >> 20 & 15) + 1
        seq = [((sq3 if k < 6 else sq2 if k < 12 else sq1) >> (5 * (k % 6))) & 31 for k in range(n)]
        print(adc, 'sequence (channels):', seq)
