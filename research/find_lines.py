"""Find ChibiOS ioline_t tables (GPIO port base | pin) in a stock image."""
import struct, sys
img = open(sys.argv[1], 'rb').read(); base = int(sys.argv[2], 16)
ports = {0x40020000 + 0x400 * i: "ABCDEFGHI"[i] for i in range(9)}
def line(w):
    p = w & ~0xF
    return f"P{ports[p]}{w & 0xF}" if p in ports else None
runs = []; i = 0
while i + 4 <= len(img):
    j = i; names = []
    while j + 4 <= len(img):
        n = line(struct.unpack_from('<I', img, j)[0])
        if not n: break
        names.append(n); j += 4
    if len(names) >= 3:
        runs.append((base + i, names)); i = j
    else:
        i += 4
for a, n in runs: print(hex(a), len(n), ' '.join(n))
