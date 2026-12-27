#!/usr/bin/env python3
"""The real ARM code of the readers' programmer, run in Unicorn on a pretend AT32F405: its GPIO registers drive the same
strict model of the three readers as the PC tests. Checks pins, levels (RRST and S_EN are never driven low) and the result.
usage: arm_test.py arm_test.elf   GPL-3.0-or-later"""
import ctypes, subprocess, sys
from unicorn import *
from unicorn.arm_const import *
elf = sys.argv[1]
syms = {l.split()[2]: int(l.split()[0], 16) for l in subprocess.check_output(['arm-none-eabi-nm', elf], text=True).splitlines() if len(l.split()) == 3}
subprocess.check_call(['arm-none-eabi-objcopy', '-O', 'binary', '-j', '.text', elf, '/tmp/arm_t.bin'])
subprocess.check_call(['arm-none-eabi-objcopy', '-O', 'binary', '-j', '.data', '--set-section-flags', '.bss=alloc,load,contents', elf, '/tmp/arm_d.bin'])
text, data = open('/tmp/arm_t.bin', 'rb').read(), open('/tmp/arm_d.bin', 'rb').read()
m = ctypes.CDLL(sys.argv[2] if len(sys.argv) > 2 else './model.so')
m.board_flash.restype = ctypes.POINTER(ctypes.c_uint8)
B, C = 0x40020400, 0x40020800
class Port:
    def __init__(s): s.r = {0: 0, 4: 0, 8: 0, 12: 0, 0x14: 0}
    def drives(s, p): return (s.r[0] >> (2 * p)) & 3 == 1
    def level(s, p): return (s.r[0x14] >> p) & 1
ports = {B: Port(), C: Port()}
used = {B: set(), C: set()}
bad = []; cyc = [0]; ns = [0.0]
def apply():
    c, b = ports[C], ports[B]
    m.board_host_enable(int(c.drives(7))); m.board_host_level(c.level(7))
    for r, (p, n) in {1: (c, 8), 2: (c, 9), 3: (b, 5)}.items(): m.board_clk(r, p.level(n) if p.drives(n) else 0)
    for n, f, name in ((6, m.board_rrst, 'RRST'), (1, m.board_s_en, 'S_EN')):
        on = c.drives(n)
        if on and not c.level(n): bad.append(f'{name} driven low')
        key = (name, on)
        if last.get(name) != on: f(int(on)); last[name] = on
last = {}
def rd(uc, off, size, base):
    p = ports[base]
    if off == 0x10:
        return (m.board_line() << 7) if base == C else 0
    return p.r.get(off, 0)
def wr(uc, off, size, val, base):
    p = ports[base]
    before = dict(p.r)
    if off == 0x18: p.r[0x14] = (p.r[0x14] & ~(val >> 16) & 0xFFFF) | (val & 0xFFFF)
    elif off == 0x28: p.r[0x14] &= ~val & 0xFFFF
    else: p.r[off] = val
    for i in range(16):
        if ((before[0] ^ p.r[0]) >> (2 * i)) & 3 or ((before[0x14] ^ p.r[0x14]) >> i) & 1: used[base].add(i)
    apply()
def dwt_r(uc, off, size, _):
    if off == 4:
        cyc[0] += 12                      # about what one pass of the waiting loop costs
        m.board_time(int(cyc[0] / 0.216) - int((cyc[0] - 12) / 0.216))
    return cyc[0] & 0xFFFFFFFF if off == 4 else 0
uc = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
uc.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
uc.mem_map(0x08000000, 0x20000); uc.mem_map(0x20000000, 0x10000)
uc.mem_write(0x08000000, text); uc.mem_write(0x20000000, data)
# each port's 0x400 block sits inside a 4 KB page: one handler shares it out
def gr(uc, off, size, _):
    base = 0x40020000 + (off & ~0x3FF)
    if base not in ports: bad.append(f'read of {base + (off & 0x3FF):#x}'); return 0
    return rd(uc, off & 0x3FF, size, base)
def gw(uc, off, size, val, _):
    base = 0x40020000 + (off & ~0x3FF)
    if base not in ports: bad.append(f'write to {base + (off & 0x3FF):#x}'); return
    wr(uc, off & 0x3FF, size, val, base)
crm = {}
uc.mmio_map(0x40020000, 0x1000, gr, None, gw, None)
uc.mmio_map(0x40023000, 0x1000, lambda u, o, s, d: crm.get(o, 0), None, lambda u, o, s, v, d: crm.__setitem__(o, v), None)
uc.mmio_map(0xE0001000, 0x1000, dwt_r, None, lambda *a: None, None)
scs = {}
uc.mmio_map(0xE000E000, 0x1000, lambda u, o, s, d: scs.get(o, 0), None, lambda u, o, s, v, d: scs.__setitem__(o, v), None)
def word(name): return int.from_bytes(uc.mem_read(syms[name], 4), 'little')
def run(title, mask=7):
    uc.mem_write(syms['arm_mask'], mask.to_bytes(4, 'little'))
    uc.mem_write(syms['arm_result'], bytes(4))
    uc.reg_write(UC_ARM_REG_SP, 0x2000F000)
    t0 = ctypes.c_uint64.in_dll(m, 'board_ns').value
    try: uc.emu_start(syms['arm_entry'] | 1, 0, timeout=0, count=0)
    except UcError as e:
        if word('arm_result') & 0x100 == 0: raise
    t = (ctypes.c_uint64.in_dll(m, 'board_ns').value - t0) / 1e9
    v = ctypes.c_uint32.in_dll(m, 'board_violations').value
    print(f'{title}: result {word("arm_result") & 1}, {t:.2f} s on the board, rules broken {v}, clashes {ctypes.c_uint32.in_dll(m, "board_pushes").value}')
    return word('arm_result') & 1, v
img = uc.mem_read(syms['instant_reader_image'], word('instant_reader_image_size')) if 'instant_reader_image' in syms else None
def holds(r): return bytes(m.board_flash(r)[:len(img)]) == bytes(img) and m.board_running(r)
m.board_new(1)
ok, v = run('three blank readers')
assert ok and not v and all(holds(r) for r in (1, 2, 3)), ctypes.string_at(ctypes.addressof(ctypes.c_char.in_dll(m, 'board_violation_text')))
m.board_flash(3)[4100] ^= 1
ok, v = run('one wrong bit in reader 3', 4)
assert ok and not v and holds(3)
assert not bad, bad[:5]
names = {B: 'PB', C: 'PC'}
print('pins used:', ' '.join(f'{names[b]}{p}' for b in (B, C) for p in sorted(used[b])))
assert used == {B: {5}, C: {1, 6, 7, 8, 9}}
print('all good')
