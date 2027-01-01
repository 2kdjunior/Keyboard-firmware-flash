#!/usr/bin/env python3
"""Make or inspect a UF2 file (the "copy it to the keyboard's drive" update).

Same format and output as app/uf2.mjs (byte for byte), for builds made outside
the program. Nothing here talks to a keyboard.

  uf2pack.py info FILE.uf2
  uf2pack.py pack SOUL.bin OUT.uf2 --base 0x08008000 --family 0x57755a57
  uf2pack.py pack SOUL.bin OUT.uf2 --like STOCK.uf2      (family and base from
                                                          the maker's own file)

With --like, the output must use the stock file's family ID and stay inside the
address range the stock file writes, so it cannot reach the maker's loader, and
copying the stock file back undoes it. The program must also be linked for the
base it is put at (its reset vector must point inside it). Any problem stops it.

Format: github.com/microsoft/uf2 (MIT). This file is our own code.
"""
import argparse
import struct
import sys

MAGIC0, MAGIC1, MAGIC_END = 0x0A324655, 0x9E5D5157, 0x0AB16F30
FLAG_NOT_MAIN, FLAG_FAMILY = 0x1, 0x2000
FAMILIES = {  # names Soul builds for -> official UF2 family IDs (uf2families.json)
    "STM32F4": 0x57755A57, "STM32F407": 0x6D0922FA, "STM32F411XE": 0x2DC309C5, "STM32F411XC": 0x06D1097B,
}


def pack(data, base, family, payload=256):
    if base % 4 or base < 0:
        raise ValueError("base must be 4-byte aligned")
    if not 0 <= family <= 0xFFFFFFFF:
        raise ValueError("family must be 32-bit")
    if payload % 4 or not 4 <= payload <= 476:
        raise ValueError("payload must be a multiple of 4, up to 476")
    if not data:
        raise ValueError("empty program")
    n = (len(data) + payload - 1) // payload
    out = bytearray()
    for i in range(n):
        chunk = data[i * payload:(i + 1) * payload]
        blk = struct.pack("<8I", MAGIC0, MAGIC1, FLAG_FAMILY, (base + i * payload) & 0xFFFFFFFF, payload, i, n, family)
        blk += chunk + bytes(476 - len(chunk)) + struct.pack("<I", MAGIC_END)
        out += blk
    return bytes(out)


def read(data):
    problems, blocks, families, total = [], [], set(), None
    if not data or len(data) % 512:
        problems.append("size %d is not a whole number of 512-byte blocks" % len(data))
    for o in range(0, len(data) - 511, 512):
        m0, m1, flags, addr, size, no, count, fam = struct.unpack_from("<8I", data, o)
        (mend,) = struct.unpack_from("<I", data, o + 508)
        if m0 != MAGIC0 or m1 != MAGIC1 or mend != MAGIC_END:
            problems.append("block at byte %d has bad magic" % o)
            continue
        if size > 476:
            problems.append("block %d claims %d data bytes" % (no, size))
            continue
        if flags & FLAG_NOT_MAIN:
            continue
        if flags & FLAG_FAMILY:
            families.add(fam)
        if total is None:
            total = count
        elif count != total:
            problems.append("block %d says %d blocks, the first said %d" % (no, count, total))
        blocks.append((no, addr, size, fam if flags & FLAG_FAMILY else None, data[o + 32:o + 32 + size]))
    if not blocks:
        problems.append("no usable blocks")
    if len(families) > 1:
        problems.append("more than one family ID")
    if any(b[3] is None for b in blocks):
        problems.append("some blocks have no family ID")
    if total is not None and len({b[0] for b in blocks}) != total:
        problems.append("%d of %d blocks present" % (len({b[0] for b in blocks}), total))
    start = min((b[1] for b in blocks), default=None)
    end = max((b[1] + b[2] for b in blocks), default=None)
    return {"problems": problems, "blocks": blocks, "family": next(iter(families)) if len(families) == 1 else None,
            "start": start, "end": end}


def linked_for(data, base):
    if len(data) < 8:
        return False
    sp, reset = struct.unpack_from("<2I", data, 0)
    return 0x20000000 <= sp < 0x30000000 and reset & 1 and base <= reset - 1 < base + len(data)


def num(s):
    s = s.strip()
    if s.upper() in FAMILIES:
        return FAMILIES[s.upper()]
    return int(s, 0)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    i = sub.add_parser("info")
    i.add_argument("file")
    p = sub.add_parser("pack")
    p.add_argument("bin")
    p.add_argument("out")
    p.add_argument("--base", type=num)
    p.add_argument("--family", type=num)
    p.add_argument("--like", help="the maker's stock .uf2: take family and base from it and stay inside its range")
    p.add_argument("--payload", type=int, default=256)
    a = ap.parse_args(argv)

    if a.cmd == "info":
        with open(a.file, "rb") as f:
            r = read(f.read())
        fam = "none" if r["family"] is None else "0x%08X" % r["family"]
        print("blocks %d, family %s, writes 0x%08X..0x%08X" % (len(r["blocks"]), fam, r["start"] or 0, r["end"] or 0))
        for pr in r["problems"]:
            print("problem:", pr)
        return 1 if r["problems"] else 0

    with open(a.bin, "rb") as f:
        data = f.read()
    base, family = a.base, a.family
    if a.like:
        with open(a.like, "rb") as f:
            s = read(f.read())
        if s["problems"] or s["family"] is None:
            print("stock file is not usable:", "; ".join(s["problems"]) or "no family ID", file=sys.stderr)
            return 2
        if family is not None and family != s["family"]:
            print("--family 0x%X differs from the stock file's 0x%X" % (family, s["family"]), file=sys.stderr)
            return 2
        family = s["family"]
        base = s["start"] if base is None else base
        padded = -(-len(data) // a.payload) * a.payload    # the last block is padded to a full payload
        if base < s["start"] or base + padded > s["end"]:
            print("program 0x%X..0x%X does not fit inside the stock file's 0x%X..0x%X"
                  % (base, base + padded, s["start"], s["end"]), file=sys.stderr)
            return 2
    if base is None or family is None:
        print("need --base and --family, or --like STOCK.uf2", file=sys.stderr)
        return 2
    if not linked_for(data, base):
        print("the program is not linked for 0x%X (its reset vector points elsewhere)" % base, file=sys.stderr)
        return 2
    out = pack(data, base, family, a.payload)
    with open(a.out, "wb") as f:
        f.write(out)
    print("wrote %s: %d blocks, family 0x%08X, 0x%08X..0x%08X" % (a.out, len(out) // 512, family, base, base + len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
