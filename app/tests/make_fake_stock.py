#!/usr/bin/env python3
"""Make a pretend stock firmware for "another MadLions V1 keyboard" out of the
MAD68 HE Limited stock file, for the auto-build tests (never for a keyboard).

Changes, all made consistently in every table the program reads:
  - USB IDs 373B:1057 / updater 2023 (the MAD68 HE)
  - the 15 column pins in reverse order
  - rows 2 and 3 on swapped pins (ioline table AND the ADC read order)
  - the last two keys (row 4, columns 13 and 14) removed: keymap (4 layers),
    LED table and the Vial layout -> 66 keys
With --break NAME one table is left disagreeing, to check the refusal:
  rows (ioline rows swapped, ADC order not), vial (Vial keeps the 2 keys),
  leds (LED table keeps the 2 keys), keymap2 (a second, different keymap).

usage: make_fake_stock.py STOCK.bin OUT.bin [--break NAME]
"""
import json
import lzma
import struct
import sys

src, out = sys.argv[1], sys.argv[2]
brk = sys.argv[4] if len(sys.argv) > 4 and sys.argv[3] == "--break" else None
f = bytearray(open(src, "rb").read())
img = f[14:-4]
BASE = 0x08020000
o = lambda a: a - BASE

# pins
io = o(0x08030848)
words = list(struct.unpack_from("<20I", img, io))
cols, rows = words[:15], words[15:]
cols = cols[::-1]
rows[2], rows[3] = rows[3], rows[2]
struct.pack_into("<20I", img, io, *(cols + rows))
# ADC read order: SQ5 <-> SQ6 in SQR3 (channels 1 and 0)
sq = o(0x08031F3C)
sqr3 = struct.unpack_from("<I", img, sq)[0]
seq = [(sqr3 >> (5 * i)) & 31 for i in range(6)]
assert seq == [17, 9, 3, 2, 1, 0], seq
if brk != "rows":
    seq[4], seq[5] = seq[5], seq[4]
struct.pack_into("<I", img, sq, sum(c << (5 * i) for i, c in enumerate(seq)))

# remove the keys in slots 73 and 74
gone = (73, 74)
km = o(0x0803104C)
for layer in range(4):
    for s in gone:
        struct.pack_into("<H", img, km + layer * 150 + s * 2, 0)
if brk == "keymap2":
    # a second, different full layout somewhere else in the image
    other = bytearray(img[km:km + 150])
    moved = struct.unpack_from("<H", other, 50 * 2)[0]   # a key moved to an empty slot
    struct.pack_into("<H", other, 46 * 2, moved)
    struct.pack_into("<H", other, 50 * 2, 0)
    img += bytes(8) + other + bytes(2)
led = o(0x08031F42)
if brk != "leds":
    for s in gone:
        img[led + s] = 255
x = img.find(bytes.fromhex("fd377a585a00"))
d = lzma.LZMADecompressor()
vial = json.loads(d.decompress(bytes(img[x:])))
old_len = len(img) - x - len(d.unused_data)
if brk != "vial":
    for row in vial["layouts"]["keymap"]:
        row[:] = [k for k in row if not (isinstance(k, str) and k.split("\n")[0] in ("4,13", "4,14"))]
blob = lzma.compress(json.dumps(vial, separators=(",", ":")).encode(), preset=9)
assert len(blob) <= old_len, (len(blob), old_len)
img[x:x + old_len] = blob + bytes(old_len - len(blob))

f = bytearray(f[:14]) + img + bytes(4)
struct.pack_into(">HHHHBBI", f, 0, 0x373B, 0x1057, 0x373B, 0x2023, f[8], f[9], len(img))
struct.pack_into(">I", f, len(f) - 4, (0x55555555 - sum(img)) & 0xFFFFFFFF)
open(out, "wb").write(f)
print("wrote", out, "break=" + str(brk))
