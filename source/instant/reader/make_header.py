#!/usr/bin/env python3
"""reader.bin -> reader_image.h: the readers' program as the talker carries it. GPL-3.0-or-later."""
import struct, sys, zlib
raw, out_bin, out_h = sys.argv[1:4]
b = open(raw, 'rb').read()
b += b'\xff' * (-len(b) % 8)                      # the flash is written in 8 byte steps
magic, build = struct.unpack_from('<2I', b, 0x1D8)
assert magic == 0x31524953 and 1 <= build <= 4095
open(out_bin, 'wb').write(b)
rows = [' '.join('0x%02X,' % x for x in b[i:i + 16]) for i in range(0, len(b), 16)]
open(out_h, 'w').write('''/*
 * Made by reader/make_header.py. Do not edit: run "make" in reader/.
 * The readers' program (STM32G431RBT6), written to 0x08000000. Length is a multiple of 8. CRC-32 as in zlib. GPL-3.0-or-later.
 */
#pragma once
#include <stdint.h>
#define INSTANT_READER_IMAGE_BUILD %d
#define INSTANT_READER_IMAGE_BYTES %du
#define INSTANT_READER_IMAGE_CRC32 0x%08Xu
#define INSTANT_READER_IMAGE_ADDRESS 0x08000000u
__attribute__((aligned(8))) static const uint8_t instant_reader_image[INSTANT_READER_IMAGE_BYTES] = {
  %s
};
''' % (build, len(b), zlib.crc32(b), '\n  '.join(rows)))
print('build %d, %d bytes, CRC-32 %08x' % (build, len(b), zlib.crc32(b)))
