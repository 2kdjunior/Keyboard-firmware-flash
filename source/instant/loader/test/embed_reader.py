#!/usr/bin/env python3
"""Turn the readers' program (.bin, linked at 0x08000000) into a C file the talker carries. GPL-3.0-or-later.
usage: embed_reader.py reader.bin reader_image.c"""
import struct, sys, zlib
src, dst = sys.argv[1:3]
b = open(src, 'rb').read()
b += b'\xff' * (-len(b) % 8)
sp, pc = struct.unpack('<II', b[:8])
if not (512 <= len(b) <= 128 * 1024 and sp & 0xFFFF0003 in (0x20000000, 0x10000000) and pc & 1 and 0x08000000 <= pc < 0x08000000 + len(b)):
    sys.exit(f'{src}: not a program for the readers (stack {sp:#x}, start {pc:#x}, {len(b)} bytes)')
rows = '\n'.join('  ' + ' '.join('0x%02x,' % x for x in b[i:i + 16]) for i in range(0, len(b), 16))
open(dst, 'w').write(f'/* made by embed_reader.py from the readers\' program: {len(b)} bytes, CRC-32 {zlib.crc32(b):08x}. Do not edit. */\n#include "instant_loader.h"\n'
                     f'__attribute__((aligned(4))) const uint8_t instant_reader_image[] = {{\n{rows}\n}};\nconst uint32_t instant_reader_image_size = sizeof instant_reader_image;\n')
print(f'{dst}: {len(b)} bytes')
