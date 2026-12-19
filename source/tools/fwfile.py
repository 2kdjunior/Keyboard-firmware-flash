#!/usr/bin/env python3
"""MadLions (DuckBread) updater file: read, check, write.

The file the official web updater (hub.f.gg) flashes, all big-endian:

    0  u16 firmware VID     2  u16 firmware PID
    4  u16 bootloader VID   6  u16 bootloader PID
    8  u8 major             9  u8 minor (shown as hex, 1.06 = 01 06)
    10 u32 image length N
    14 image (N bytes, loaded at the app address)
    14+N u32 checksum = 0x55555555 - byte sum of the image

    python tools/fwfile.py info FILE
    python tools/fwfile.py unpack FILE raw.bin
    python tools/fwfile.py check FILE --board mad68he-limited

Format confirmed by three independent projects that flashed real boards
(unmad-firmware fwtool.py, mad60he-cfw flash.py, Leiifa60-HE).
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

HEADER = ">HHHHBBI"
HEADER_LEN = 14


def checksum(image: bytes) -> int:
    return (0x55555555 - sum(image)) & 0xFFFFFFFF


def parse(blob: bytes) -> dict:
    if len(blob) < HEADER_LEN + 4:
        raise ValueError("file too small")
    nv, np_, bv, bp, ma, mi, n = struct.unpack_from(HEADER, blob, 0)
    if len(blob) != HEADER_LEN + n + 4:
        raise ValueError(f"length mismatch: header says {n} image bytes, file holds {len(blob) - HEADER_LEN - 4}")
    image = blob[HEADER_LEN:HEADER_LEN + n]
    stored = struct.unpack_from(">I", blob, HEADER_LEN + n)[0]
    if stored != checksum(image):
        raise ValueError(f"checksum mismatch: stored {stored:#010x}, computed {checksum(image):#010x}")
    return {"app": (nv, np_), "boot": (bv, bp), "version": f"{ma:x}.{mi:02x}", "ver_raw": (ma, mi),
            "image": image, "checksum": stored}


def pack(image: bytes, app: tuple[int, int], boot: tuple[int, int], ver_raw: tuple[int, int]) -> bytes:
    hdr = struct.pack(HEADER, app[0], app[1], boot[0], boot[1], ver_raw[0], ver_raw[1], len(image))
    return hdr + image + struct.pack(">I", checksum(image))


def check_image(image: bytes, app_base: int, max_image: int) -> None:
    """Refuse images that would obviously not start: wrong base, bad stack, too big."""
    if not 1024 <= len(image) <= max_image:
        raise ValueError(f"image size {len(image)} outside 1024..{max_image}")
    if len(image) % 4:
        raise ValueError("image length not a multiple of 4 (the vendor bootloader drops the tail)")
    sp, reset = struct.unpack_from("<II", image, 0)
    if not 0x20000000 <= sp <= 0x20020000:
        raise ValueError(f"initial stack pointer {sp:#010x} is not in RAM")
    if not (reset & 1) or not app_base <= (reset & ~1) < app_base + len(image):
        raise ValueError(f"reset vector {reset:#010x} is not a Thumb address inside the image at {app_base:#010x}")


def default_ldscript(driver: str, chip: str | None = None) -> str:
    if driver == "stm32f401xx" and chip == "stm32f401xc":
        return "stm32f401xc.ld"
    if driver == "m480":
        return "m480-soul.ld"
    return {"stm32f405xx": "stm32f405xg.ld", "stm32f446xx": "stm32f446retx.ld", "stm32f401xx": "stm32f401xe.ld",
            "at32f405xx": "at32f405xc.ld", "gd32f4xx": "gd32f4xx-wooting.ld",
            "gd32f30x": "gd32f30x-wooting.ld",
            "hpm5300": "hpm5300-soul.ld"}[driver]


def board_container(board: str) -> dict:
    root = Path(__file__).resolve().parents[1]
    kb = json.loads((root / "fw" / "keyboards" / board / "keyboard.json").read_text())
    return kb["_soul"]["container"]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("info").add_argument("file", type=Path)
    p = sub.add_parser("unpack")
    p.add_argument("file", type=Path)
    p.add_argument("out", type=Path)
    p = sub.add_parser("check")
    p.add_argument("file", type=Path)
    p.add_argument("--board", default="mad68he-limited")
    a = ap.parse_args()

    info = parse(a.file.read_bytes())
    if a.cmd == "info":
        sp, reset = struct.unpack_from("<II", info["image"], 0)
        print(f"firmware {info['app'][0]:04X}:{info['app'][1]:04X}  bootloader {info['boot'][0]:04X}:{info['boot'][1]:04X}  "
              f"version {info['version']}  image {len(info['image'])} bytes  checksum {info['checksum']:#010x}  "
              f"stack {sp:#010x}  reset {reset:#010x}")
    elif a.cmd == "unpack":
        a.out.write_bytes(info["image"])
        print(f"wrote {a.out} ({len(info['image'])} bytes)")
    elif a.cmd == "check":
        c = board_container(a.board)
        want_app = (int(c["app_vid"], 16), int(c["app_pid"], 16))
        want_boot = (int(c["boot_vid"], 16), int(c["boot_pid"], 16))
        problems = []
        if info["boot"] != want_boot:
            problems.append(f"bootloader id {info['boot'][0]:04X}:{info['boot'][1]:04X}, this board's is {want_boot[0]:04X}:{want_boot[1]:04X}")
        if info["app"] != want_app:
            problems.append(f"firmware id {info['app'][0]:04X}:{info['app'][1]:04X}, this board's is {want_app[0]:04X}:{want_app[1]:04X}")
        try:
            check_image(info["image"], int(c["app_base"], 16), int(c["max_image"], 16))
        except ValueError as e:
            problems.append(str(e))
        if problems:
            print("NOT OK for", a.board)
            for p_ in problems:
                print(" -", p_)
            sys.exit(1)
        print("OK for", a.board)


if __name__ == "__main__":
    main()
