#!/usr/bin/env python3
"""SparkLink XS117 firmware files (the container SparkLink's loader takes).

  inspect FILE                    show the head, check length and CRC-32
  pack PROGRAM BOARD OUT          wrap a program for 0x80021000 (e.g. Soul's
                                  soul-hpm-sparklink.bin) for board BOARD
                                  (hex, as DeviceInfo / the stock file says)
  pack PROGRAM --like STOCK OUT   take the board from the maker's stock file
  unpack FILE OUT                 write the program without the head

The container: 0xBEAF5AA5, board ID, 0x1000, program length, zlib CRC-32 of
the program, zeros up to 4096 bytes, then the program. At most 256 KB in all;
the program must end before the backup bank (252 KB). Sources: the AE64 Pro
web driver's FLASH_PROTOCOL.md and SparkLink's own stock files (facts only);
docs/SPARKLINK.md. Same rules as app/sparklink.mjs.

Standard library only. Reads files, writes one file; never talks to a keyboard.
Run with python3 -I.
"""
import struct
import sys
import zlib

MAGIC = 0xBEAF5AA5
HEADER = 0x1000
MAX_CONTAINER = 0x40000
MAX_PROGRAM = 0x80060000 - 0x80021000
SOUL_INFO = 0x40


def parse(b):
    errors = []
    if len(b) <= HEADER:
        return None, ["file too short for a SparkLink firmware file"]
    magic, board, hdr, length, crc = struct.unpack_from("<5I", b, 0)
    if magic != MAGIC:
        errors.append("no 0xBEAF5AA5 at the start: not a SparkLink file")
    if hdr != HEADER:
        errors.append("head says the program starts at 0x%X, not 0x1000" % hdr)
    if len(b) > MAX_CONTAINER:
        errors.append("%d bytes; the program bank holds 262144" % len(b))
    if length != len(b) - HEADER:
        errors.append("head says %d program bytes, the file has %d" % (length, len(b) - HEADER))
    actual = zlib.crc32(b[HEADER:]) & 0xFFFFFFFF
    if actual != crc:
        errors.append("CRC-32 mismatch: head 0x%08X, program 0x%08X" % (crc, actual))
    if any(b[20:HEADER]):
        errors.append("data in the head after its 20 bytes")
    return {"board": board, "length": len(b) - HEADER, "crc": actual}, errors


def pack(program, board):
    if not program:
        raise SystemExit("the program is empty")
    if len(program) > MAX_PROGRAM:
        raise SystemExit("the program is %d bytes; at most %d fit before the backup bank" % (len(program), MAX_PROGRAM))
    head = struct.pack("<5I", MAGIC, board, HEADER, len(program), zlib.crc32(program) & 0xFFFFFFFF)
    return head + bytes(HEADER - len(head)) + program


def soul_info(program):
    if len(program) < SOUL_INFO + 32 or program[SOUL_INFO:SOUL_INFO + 8] != b"SOULSPRK":
        return None
    app, vendor, version, bank, size, backup = struct.unpack_from("<6I", program, SOUL_INFO + 8)
    return {"app": app, "vendor": vendor, "version": version, "bank": bank, "bank_size": size, "backup": backup}


def read(path):
    with open(path, "rb") as f:
        return f.read()


def write_new(path, data):
    with open(path, "xb") as f:   # never overwrite
        f.write(data)


def main(argv):
    if len(argv) >= 2 and argv[0] == "inspect":
        b = read(argv[1])
        info, errors = parse(b)
        if info:
            print("board 0x%08X, program %d bytes, CRC-32 0x%08X, file %d bytes" % (info["board"], info["length"], info["crc"], len(b)))
            s = soul_info(b[HEADER:])
            print("Soul for SparkLink, runs at 0x%08X" % s["app"] if s else "not Soul (a stock or other program)")
        for e in errors:
            print("problem:", e)
        return 1 if errors else 0
    if len(argv) == 4 and argv[0] == "pack":
        program = read(argv[1])
        if program[:4] == struct.pack("<I", MAGIC):
            raise SystemExit("this is already a SparkLink file; give the bare program")
        board = int(argv[2], 16)
        out = pack(program, board)
        write_new(argv[3], out)
        print("wrote %s: board 0x%08X, %d bytes, CRC-32 0x%08X" % (argv[3], board, len(out), zlib.crc32(program) & 0xFFFFFFFF))
        return 0
    if len(argv) == 5 and argv[0] == "pack" and argv[2] == "--like":
        info, errors = parse(read(argv[3]))
        if errors:
            raise SystemExit("stock file: " + errors[0])
        return main(["pack", argv[1], "%08X" % info["board"], argv[4]])
    if len(argv) == 3 and argv[0] == "unpack":
        b = read(argv[1])
        info, errors = parse(b)
        if errors:
            raise SystemExit(errors[0])
        write_new(argv[2], b[HEADER:])
        print("wrote %s: %d program bytes" % (argv[2], info["length"]))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
