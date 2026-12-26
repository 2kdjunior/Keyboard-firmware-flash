#!/usr/bin/env python3
"""Make the file for the FIRST load of the talker: the talker program filled up with blanks to the whole 256 KB chip.
Soul HE's "Put a saved copy back..." takes it as it is; it also wipes any old settings. GPL-3.0-or-later.
usage: make_load_file.py talker.bin soul-instant-first-load.bin"""
import struct, sys
src, dst = sys.argv[1:3]
b = open(src, 'rb').read()
sp, pc = struct.unpack('<II', b[:8])
if not (sp >> 17 == 0x20000000 >> 17 and pc & 1 and 0x08000000 <= pc < 0x08000000 + len(b) <= 0x08040000):
    sys.exit(f'{src}: not a program for the talker (stack {sp:#x}, start {pc:#x}, {len(b)} bytes)')
open(dst, 'wb').write(b.ljust(256 * 1024, b'\xff'))
print(f'{dst}: {len(b)} bytes of program, filled up to 256 KB')
