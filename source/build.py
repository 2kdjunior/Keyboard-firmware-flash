#!/usr/bin/env python3
"""Build the Soul 68 HE firmware without PlatformIO.

    python build.py                    # default keyboard (mad68he-limited)
    python build.py -k mad60he         # any folder under fw/keyboards/
    python build.py --deps DIR         # where the SDKs live (default ../deps)
    python tools/build_all.py --deps DIR   # every bundled file, named and checked

The same sources give the same bytes, in any folder: versions come from
tools/fwversions.py, and each build writes only into its own build/<keyboard>/,
so several can run at once (not two of the same keyboard). ccache is used if
it is installed: many builds of the same chip then go twice as fast.

It runs the firmware's own PlatformIO helper scripts (validate, make, metadata)
with a stand-in for PlatformIO's `env`, then compiles with arm-none-eabi-gcc.
Outputs land in build/<keyboard>/: firmware.elf, firmware.bin (raw image for
the app address) and, when the keyboard allows it, the updater file
<keyboard>-<version>.bin in the vendor's container format. For a board behind
the Wooting bootloader (keyboard.json `_soul.wooting`): <keyboard>.bin, the
image padded to 256-byte blocks for 0x08008000, and <keyboard>.json with its
size, block count, CRC-24 and sha256.

SDKs it needs in --deps (git clone, no network at build time):
  tinyusb (tag 0.20.0), cmsis-core, cmsis-device-f4, stm32f4xx-hal-driver
  (STMicroelectronics GitHub), AT32F402_405_Firmware_Library (ArteryTek),
  gd32firmware (CommunityGD32Cores/GD32Firmware, folder GD32F4xx: GigaDevice's
  GD32F4xx firmware library, BSD-3) for the gd32f4xx driver, folder GD32F30x
  for the gd32f30x driver, hpm_sdk (HPMicro), m480bsp (OpenNuvoton, headers
  only), n32g43x-sdk (Nations, headers only).

The toolchain prefix, the core flags and TinyUSB's USB driver sources come
from the keyboard's driver in fw/scripts/drivers.py.
"""

from __future__ import annotations

import argparse
import fnmatch
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import fcntl
except ImportError:  # Windows: one build at a time
    fcntl = None

ROOT = Path(__file__).resolve().parent
FW = ROOT / "fw"
sys.path.insert(0, str(ROOT / "tools"))
import fwfile  # noqa: E402
import fwversions  # noqa: E402


class FakeEnv(dict):
    """Just enough of SCons' env for the libhmk helper scripts."""

    def __init__(self, keyboard: str):
        super().__init__(PIOENV=keyboard, PYTHONEXE=sys.executable,
                         SOUL_VERSION=fwversions.version_of(keyboard),
                         SOUL_GEN_DIR=str(ROOT / "build" / keyboard / "gen"))
        self.build_flags: list[str] = []
        self.src_filter: list[str] = []

    def Append(self, **kw):  # noqa: N802 (SCons name)
        self.build_flags += kw.get("BUILD_FLAGS", [])
        self.src_filter += kw.get("SRC_FILTER", [])

    def Execute(self, *_a, **_k):  # noqa: N802
        return 0


def run_helper(script: str, env: FakeEnv) -> None:
    code = (FW / "scripts" / script).read_text()
    g = {"__name__": "__main__", "__file__": str(FW / "scripts" / script), "Import": lambda _n: None, "env": env}
    exec(compile(code, script, "exec"), g)


def unquote(flag: str) -> str:
    # The helpers write -DNAME='value' for a shell; we call gcc without one.
    m = re.match(r"^(-D[^=]+=)'(.*)'$", flag, re.S)
    return m.group(1) + m.group(2) if m else flag


# GCC prefix of the keyboard's driver (drivers.py Toolchain), set in main()
TOOL_PREFIX = "arm-none-eabi-"


def tool(name: str) -> str:
    return f"{TOOL_PREFIX}{name}"


def make_key_variant(base: str, n: int) -> str:
    """A generated keyboard folder for a board-block build with n keys.

    Only the key count differs between variants: pins, key order and keymap
    come from the board block at run time, so the placeholder matrix, layout
    and keymap written here never reach a keyboard."""
    src = FW / "keyboards" / base
    kb_json = json.loads((src / "keyboard.json").read_text())
    if not kb_json.get("_soul", {}).get("board_block"):
        sys.exit(f"{base} is not a board-block build; --keys needs one")
    if not 1 <= n <= 75:
        sys.exit("--keys must be 1..75")
    name = f"{base}-k{n}"
    out = FW / "keyboards" / name
    out.mkdir(exist_ok=True)
    kb_json["keyboard"]["num_keys"] = n
    rows, cols = 5, 15
    kb_json["analog"]["mux"]["matrix"] = [
        [(r * cols + c + 1) if r * cols + c < n else 0 for c in range(cols)] for r in range(rows)]
    kb_json["layout"] = {"keymap": [[{"key": k} for k in range(r * cols, min(n, (r + 1) * cols))]
                                    for r in range(rows) if r * cols < n]}
    kb_json["keymap"] = [["KC_NO"] * n for _ in range(kb_json["keyboard"]["num_layers"])]
    kb_json["actuation"]["keys"] = []
    kb_json["_soul"]["generated_from"] = base
    (out / "keyboard.json").write_text(json.dumps(kb_json, indent=2) + "\n")
    (out / "config.h").write_text(f'// Generated by build.py --keys {n}. Do not edit.\n'
                                  f'#pragma once\n#include "../{base}/config.h"\n')
    return name


def stm32_device_include(cdev: Path) -> Path:
    """CMSIS device headers with FLASH_SIZE renamed, so Soul's -DFLASH_SIZE stays."""
    src = cdev / "Include"
    stamp = hashlib.sha256()
    files = sorted(src.glob("*.h"))
    for p in files:
        stamp.update(p.name.encode())
        stamp.update(p.read_bytes())
    dest = ROOT / "build" / "shared" / ("cmsis-f4-" + stamp.hexdigest()[:16])
    marker = dest / "stm32f405xx.h"
    if not marker.exists():
        dest.mkdir(parents=True, exist_ok=True)
        for p in files:
            text = p.read_text()
            (dest / p.name).write_text(text.replace("#define FLASH_SIZE ", "#define STM32_CMSIS_FLASH_SIZE "))
    return dest


def limit_flash(flags: list[str], size: int, kb_json: dict) -> list[str]:
    """Lay the build out for a smaller chip than the driver's (soul-at32 runs
    on 128 KB and 256 KB AT32F405 parts): flash size, sector count and the
    wear-leveling area move to the end of the first `size` bytes."""
    wl = kb_json.get("wear_leveling") or {}
    store = wl.get("virtual_size", 8192) + wl.get("write_log_size", 65536)
    sector = 2048
    wl_base = size - (store + sector - 1) // sector * sector
    out = []
    for f in flags:
        f = re.sub(r"^(-DFLASH_SIZE=).*", rf"\g<1>{size}", f)
        f = re.sub(r"^(-Wl,--defsym,FLASH_SIZE=).*", rf"\g<1>{size}", f)
        f = re.sub(r"^(-DFLASH_NUM_SECTORS=).*", rf"\g<1>{size // sector}", f)
        f = re.sub(r"^(-DWL_BASE_ADDRESS=).*", rf"\g<1>{wl_base}", f)
        f = re.sub(r"^(-Wl,--defsym,WL_BASE_ADDRESS=).*", rf"\g<1>{wl_base}", f)
        out.append(f)
    return out


def symbols(elf: Path) -> dict[str, tuple[int, int]]:
    out = subprocess.run([tool("nm"), "-S", str(elf)], check=True, capture_output=True, text=True).stdout
    syms = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 4:
            syms[parts[3]] = (int(parts[0], 16), int(parts[1], 16))
        elif len(parts) == 3:
            syms[parts[2]] = (int(parts[0], 16), 0)
    return syms


def no_constructors(elf: Path, driver: str) -> None:
    """AT32F405 builds start without running constructors (small_libc.c)"""
    if driver == "at32f405xx":
        out = subprocess.run([tool("objdump"), "-h", str(elf)], check=True, capture_output=True, text=True).stdout
        if any(int(size, 16) for size in re.findall(r"^\s*\d+ \.(?:pre)?init_array\s+([0-9a-f]+)", out, re.M)):
            sys.exit("a constructor is linked in (.init_array), and nothing would run it")


def soul_crc(words: list[int]) -> int:
    """STM32-style CRC-32 (fw/src/soul_rescue.c soul_image_crc_sw)."""
    crc = 0xFFFFFFFF
    for w in words:
        crc ^= w
        for _ in range(32):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else (crc << 1) & 0xFFFFFFFF
    return crc


def finish_vendor_image(elf: Path, raw: Path, vendor: dict, kb: str) -> None:
    """Fill in the soul_image header (length + CRC) the start-up code checks,
    and check the layout the maker's bootloader expects."""
    import struct
    app_origin = int(vendor["app_origin"], 16)
    hdr = int(vendor["header_size"], 16)
    origin = app_origin - hdr
    syms = symbols(elf)
    img = bytearray(raw.read_bytes())
    img += b"\xff" * (-len(img) % 4)
    assert syms["g_pfnVectors"][0] == app_origin, "vector table not at the app address"
    # VTOR needs the table aligned to its size rounded up to a power of two
    vsize = syms["g_pfnVectors"][1]
    align = 1 << (vsize - 1).bit_length()
    assert app_origin % align == 0, f"vector table ({vsize} B) needs {align}-byte alignment"
    end = syms["_soul_app_end"][0]
    assert origin + len(img) >= end, "image shorter than the linker says"
    at, size = syms["soul_image"]
    assert size == 16
    off = at - origin
    magic, _len, _crc, ven = struct.unpack_from("<4I", img, off)
    assert magic == 0x4C554F53, "soul_image magic missing"
    if "entry_sp" in vendor:
        # The stack word the maker's bootloader reads (Soul's own
        # Reset_Handler sets the real one before it uses any stack): the
        # start-up test build gives it the stock firmware's value
        struct.pack_into("<I", img, app_origin - origin, int(vendor["entry_sp"], 16))
    length = len(img) - hdr
    struct.pack_into("<I", img, off + 4, length)
    words = list(struct.unpack_from(f"<{length // 4}I", img, hdr))
    k = (at - app_origin) // 4
    words[k + 1] = 0
    words[k + 2] = 0
    crc = soul_crc(words)
    struct.pack_into("<I", img, off + 8, crc)
    if vendor["name"] == "rongyuan":
        assert img[:14] == b"AT32F405 8KMKB", "RongYuan header missing"
        # The updater erases 0x08005000-0x08027FFF; nothing may go further
        assert origin + len(img) <= 0x08028000, "image runs into the RongYuan settings"
    if "app_limit" in vendor:
        # The code must end before the maker's own blocks (NuPhy: identity
        # block at 0x08020000)
        limit = int(vendor["app_limit"], 16)
        assert origin + len(img) <= limit, f"code runs past {limit:#x}"
        sp, reset = struct.unpack_from("<II", img, app_origin - origin)
        ram_top = int(vendor.get("ram_top", "0x20018000"), 16)
        assert 0x20000000 < sp <= ram_top, "stack pointer not in RAM"
        assert reset & 1 and app_origin <= (reset & ~1) < origin + len(img), "reset vector"
    for block in vendor.get("tail", []):
        # The maker's blocks after the code (NuPhy: identity block, flag
        # byte), the gap filled with erased flash; not under the CRC
        at = int(block["at"], 16)
        data = bytes.fromhex(block["hex"])
        assert at >= origin + len(img), "tail block overlaps the image"
        img += b"\xff" * (at - origin - len(img)) + data
    if "header_sha256" in vendor:
        # What is before the program also starts it, and is what goes back to
        # the USB loader after an update that was cut off. An update writes
        # the same bytes over it, so losing power then is harmless as long as
        # they never change between two builds
        import hashlib
        got = hashlib.sha256(img[:hdr]).hexdigest()
        if got != vendor["header_sha256"]:
            sys.exit(f"the first {hdr} bytes have changed (sha256 {got}): boards out there would not survive "
                     "an update that is cut off while they are written")
    raw.write_bytes(bytes(img))
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    import hashlib
    print(f"vendor image: {named} ({len(img)} bytes at {origin:#010x}, crc {crc:#010x}, vendor {ven}, "
          f"sha256 {hashlib.sha256(img).hexdigest()})")


def move_app(flags: list[str], offset: int) -> list[str]:
    """Put the app at another offset than the driver's bootloader says
    (soul-bytech: 0x10000 behind the BY bootloader, the same STM32F405
    driver as the MadLions V1 builds at 0x20000)."""
    out = []
    for f in flags:
        f = re.sub(r"^(-DAPP_OFFSET=).*", rf"\g<1>{offset}", f)
        f = re.sub(r"^(-Wl,--defsym,APP_OFFSET=).*", rf"\g<1>{offset}", f)
        f = re.sub(r"^(-DVECT_TAB_OFFSET=).*", rf"\g<1>{offset}", f)
        out.append(f)
    return out


def keep_sectors(flags: list[str], n: int, driver_sectors: list[int], kb_json: dict) -> list[str]:
    """Use only the first n flash sectors of the driver's map (soul-bytech:
    sectors 0-6, so the wear-leveling store lands in sector 6 at 0x08040000,
    which a 512 KB part has too, past everything the maker's file covers)."""
    wl = kb_json.get("wear_leveling") or {}
    store = wl.get("virtual_size", 8192) + wl.get("write_log_size", 65536)
    sizes = driver_sectors[:n]
    size = sum(sizes)
    total = 0
    for s in reversed(sizes):
        total += s
        if total >= store:
            break
    wl_base = size - total
    out = []
    for f in flags:
        f = re.sub(r"^(-DFLASH_SIZE=).*", rf"\g<1>{size}", f)
        f = re.sub(r"^(-Wl,--defsym,FLASH_SIZE=).*", rf"\g<1>{size}", f)
        f = re.sub(r"^(-DFLASH_NUM_SECTORS=).*", rf"\g<1>{n}", f)
        f = re.sub(r"^(-DWL_BASE_ADDRESS=).*", rf"\g<1>{wl_base}", f)
        f = re.sub(r"^(-Wl,--defsym,WL_BASE_ADDRESS=).*", rf"\g<1>{wl_base}", f)
        out.append(f)
    return out


def finish_bytech_image(elf: Path, raw: Path, by: dict, kb: str) -> None:
    """Behind the BY bootloader (include/soul_bytech.h): image CRC as the
    vendor builds, then the BY rules. The result is the bare app image for
    0x08010000; tools/bytech_image.py wraps it in the owner's own stock
    header and trailer."""
    import hashlib
    import struct
    finish_vendor_image(elf, raw, by, kb)
    img = (raw.parent / f"{kb}.bin").read_bytes()
    syms = symbols(elf)
    base = int(by["app_origin"], 16)
    assert base == 0x08010000, "the BY bootloader starts the app at 0x08010000"
    end = base + len(img)
    assert end <= int(by["app_limit"], 16), f"image ends at {end:#x}, past the trailer limit"
    # Option bytes: their unlock keys must not appear anywhere in the image,
    # and no option-byte or mass-erase code may be linked in
    for key in (0x08192A3B, 0x4C5D6E7F):
        assert struct.pack("<I", key) not in img, f"option byte key {key:#010x} in the image"
    bad = [n for n in syms if re.match(r"HAL_FLASHEx_OB|HAL_FLASH_OB|FLASH_OB_", n) or "MassErase" in n]
    assert not bad, f"option-byte / mass-erase code linked in: {bad}"
    # The BY info block (flags the wrapper reads)
    at = img.find(b"SOULBY01")
    assert 0 < at < 0x400, "BY info block missing"
    flags, window_end = struct.unpack_from("<II", img, at + 8)
    info = {"file": f"{kb}.bin", "app_base": f"{base:#010x}", "size": len(img),
            "sha256": hashlib.sha256(img).hexdigest(), "flags": flags,
            "offer": bool(flags & 1), "board": bool(flags & 2), "hs_phy": bool(flags & 4),
            "window_end": f"{window_end:#010x}"}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"BY image: {kb}.bin {len(img)} bytes at {base:#010x}..{end:#010x}, flags {flags:#x}")
    if not flags & 1:
        print("RESEARCH BUILD: not offered to owners (the BY image wrapper refuses it). See docs/BYTECH.md.")


def wooting_crc24(data: bytes) -> int:
    """CRC-24 the Wooting bootloader reports for the app (GetAppCrc): XMEGA NVM
    style over 16-bit little-endian words. Test values from openwoot
    (crates/openwoot-host/src/bootloader/upload.rs, MIT)."""
    crc = 0
    for i in range(0, len(data), 2):
        w = int.from_bytes(data[i:i + 2], "little")
        fb = 0x80001B if crc & 0x800000 else 0
        crc = (((crc << 1) & 0xFFFFFE) ^ w ^ fb) & 0xFFFFFF
    return crc


def finish_wooting_image(elf: Path, raw: Path, w: dict, kb: str) -> None:
    """Check the image against the Wooting bootloader's rules and write the
    file the Soul HE program uploads: the app padded with 0xFF to whole
    256-byte blocks, block 0 at app_base (0x08008000)."""
    import hashlib
    import struct
    assert wooting_crc24(bytes([1, 2, 3, 4])) == 0x000001
    assert wooting_crc24(bytes(range(256))) == 0xEF3F62
    base = int(w["app_base"], 16)
    block = int(w["block_size"])
    syms = symbols(elf)
    img = bytearray(raw.read_bytes())
    # Never below the app area: the bootloader lives below it (80HE:
    # 0x08000000-0x08007FFF, 60HE+: 0x08000000-0x08006FFF)
    known = {0x1400: 0x08008000, 0x1320: 0x08007000}
    assert known.get(int(w["stock_pid"], 16)) == base, "app_base is not the Wooting app area of this model"
    zero_wait_end = int(w.get("zero_wait_end", "0x08080000"), 16)
    ram_end = int(w.get("ram_end", "0x20030000"), 16)
    assert syms["g_pfnVectors"][0] == base, "vector table not at the app address"
    vsize = syms["g_pfnVectors"][1]
    assert base % (1 << (vsize - 1).bit_length()) == 0, "vector table misaligned for VTOR"
    sp, reset = struct.unpack_from("<II", img, 0)
    assert 0x20000000 < sp <= ram_end, f"initial stack pointer {sp:#010x} not in RAM"
    assert reset & 1 and base <= (reset & ~1) < base + len(img), f"reset vector {reset:#010x} outside the image"
    img += b"\xff" * (-len(img) % block)
    end = base + len(img)
    assert syms["_app_end"][0] <= end, "image shorter than the linker says"
    # Code past the zero-wait limit (80HE 0x08080000, 60HE+ 0x08040000) runs
    # from the slow flash area; the settings and Wooting's serial pages come
    # later still
    assert end <= zero_wait_end, f"image ends at {end:#010x}, past the zero-wait flash"
    blocks = len(img) // block
    assert 1 <= blocks <= int(w["max_blocks"]), f"{blocks} blocks"
    # Option bytes: their unlock keys must not appear anywhere in the image,
    # and no option-byte or mass-erase code may be linked in
    for key in (0x08192A3B, 0x4C5D6E7F):
        assert struct.pack("<I", key) not in img, f"option byte key {key:#010x} in the image"
    # (ob_* here are Soul's own on-board actuation steps, core/soul_core.h and
    # fw/src/soul_live.c, not GigaDevice's option-byte calls)
    own = {"ob_move", "ob_shift", "ob_add", "ob_readout", "ob_ref", "ob_step", "ob_save", "ob_task", "ob_press", "ob_release"}
    bad = [n for n in syms if (re.match(r"(fmc_|ob_)", n) and n not in own) or "mass_erase" in n]
    assert not bad, f"flash library functions linked in: {bad}"
    crc = wooting_crc24(bytes(img))
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    info = {"file": named.name, "start_address": f"{base:#010x}", "size": len(img),
            "block_size": block, "blocks": blocks, "crc24": f"{crc:#08x}",
            "sha256": hashlib.sha256(img).hexdigest()}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"wooting image: {named} ({len(img)} bytes = {blocks} blocks at {base:#010x}, "
          f"crc24 {crc:#08x}, sha256 {info['sha256']})")


def finish_hpm_image(elf: Path, raw: Path, kb: str) -> None:
    """The whole flash image for an HPM5300 from 0x80000000 (what the ROM ISP
    writes, app/hpmisp.mjs), checked against what the chip's ROM reads: the
    XPI NOR option block at 0x400, the boot header at 0x1000 (unsigned,
    unencrypted, one image run in place at 0x80003000), and nothing past
    Soul's own pages. Writes <kb>.bin and <kb>.json."""
    import hashlib
    import struct
    base = 0x80000000
    syms = symbols(elf)
    tmp = raw.parent / "hpm_from_400.bin"
    subprocess.run([tool("objcopy"), "-O", "binary", "--gap-fill", "0xff", str(elf), str(tmp)], check=True)
    img = bytearray(b"\xff" * 0x400) + bytearray(tmp.read_bytes())
    tmp.unlink()
    img += b"\xff" * (-len(img) % 256)
    hdr, opt0, opt1 = struct.unpack_from("<3I", img, 0x400)
    assert hdr >> 12 == 0xFCF90 and (hdr & 0xF) >= 2, f"XPI NOR option block {hdr:#x}"
    tag, ver, length, flags, sw_ver, fuse_ver, count, dc, sig = struct.unpack_from("<BBHIHBBHH", img, 0x1000)
    assert tag == 0xBF and ver == 0x10 and count == 1, "boot header"
    assert flags == 0 and sig == 0 and dc == 0, "boot header asks for signing / device config"
    off, size, fflags, _r0, load, _r1, entry = struct.unpack_from("<7I", img, 0x1010)
    assert length == 16 + 0x80, f"boot header length {length}"
    assert fflags == 0, "firmware info flags (hash / type) must be 0"
    assert off == 0x2000 and load == base + 0x3000 and entry == base + 0x3000, "app at 0x80003000"
    assert syms["_start"][0] == entry, "entry is not _start"
    assert 0x3000 + size <= len(img), "firmware info size runs past the image"
    sa_page = syms["_sa_page"][0]
    assert base + len(img) <= sa_page, f"image ends at {base + len(img):#x}, past Soul's pages at {sa_page:#x}"
    # Never anything that writes fuses or sets up encryption
    bad = [n for n in syms if re.search(r"otp|exip|sdp_|keystore", n, re.I)]
    assert not bad, f"fuse / encryption code linked in: {bad}"
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    info = {"file": named.name, "base": f"{base:#010x}", "size": len(img), "app": f"{entry:#010x}",
            "fw_size": size, "wiring_page": f"{sa_page:#010x}", "nor_option": [f"{hdr:#010x}", f"{opt0:#010x}", f"{opt1:#010x}"],
            "sha256": hashlib.sha256(img).hexdigest()}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"HPM image: {named} ({len(img)} bytes at {base:#010x}, app {entry:#010x}, sha256 {info['sha256']})")
    print("RESEARCH BUILD: untested on a keyboard. See docs/HPM.md.")


def finish_sparklink_image(elf: Path, raw: Path, kb: str) -> None:
    """Soul HPM behind the SparkLink XS117 bootloader (docs/SPARKLINK.md):
    the program alone, linked at 0x80021000, checked against what the
    bootloader and the PC side expect (info block at +0x40, end before the
    backup bank, nothing that writes fuses). The PC wraps it in a SparkLink
    app file with the keyboard's board ID (app/sparklink.mjs,
    tools/sparklink_pack.py). Writes <kb>.bin (the program) and <kb>.json."""
    import hashlib
    import struct
    import zlib
    app, backup = 0x80021000, 0x80060000
    syms = symbols(elf)
    img = bytearray(raw.read_bytes())
    img += b"\x00" * (-len(img) % 4)
    assert syms["_start"][0] == app, f"_start at {syms['_start'][0]:#x}, not {app:#x}"
    tag0, tag1, link, vendor = struct.unpack_from("<4I", img, 0x40)
    assert (tag0, tag1, link) == (0x4C554F53, 0x4B525053, app), "info block at +0x40"
    assert app + len(img) <= backup, f"program ends at {app + len(img):#x}, in the backup bank"
    assert syms["_sa_page"][0] >= 0x800C0000, "Soul's pages below the stock settings"
    for n in ("nor_cfg_option", "boot_header", "fw_info_table"):
        assert f"hpm_{n}" not in syms and n not in syms, f"{n} linked in"
    bad = [n for n in syms if re.search(r"otp|exip|sdp_|keystore", n, re.I)]
    assert not bad, f"fuse / encryption code linked in: {bad}"
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    crc = zlib.crc32(bytes(img)) & 0xFFFFFFFF
    info = {"file": named.name, "kind": "sparklink-program", "app": f"{app:#010x}", "size": len(img),
            "max_size": backup - app, "crc32": f"{crc:#010x}", "vendor": vendor,
            "wiring_page": f"{syms['_sa_page'][0]:#010x}", "sha256": hashlib.sha256(img).hexdigest()}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"SparkLink program: {named} ({len(img)} bytes at {app:#010x}, crc32 {crc:#010x}); "
          f"the PC adds the 4 KB header with the keyboard's board ID")
    print("Built and checked in the emulator only: untested on a keyboard. See docs/SPARKLINK.md.")


def patch_dcd_hpm(src: Path, out: Path) -> Path:
    """A copy of HPMicro's TinyUSB device driver (hpm_sdk) for TinyUSB 0.20.0:
    HPMicro's own TinyUSB copy has a DCD_EVENT_PLUGGED event carrying the
    link speed; 0.20.0 takes the speed from the bus reset event instead (which
    this driver also sends), so the extra event is left out. The replacement
    is counted, so an hpm_sdk update that moves it stops the build."""
    text = src.read_text()
    old = """            dcd_event_t event = {.rhport = rhport, .event_id = DCD_EVENT_PLUGGED};
            if (usb_device_get_port_reset_status(handle) == 0) {
                event.plugged.speed = usb_device_get_port_speed(handle);
                dcd_event_handler(&event, true);
            }
"""
    assert text.count(old) == 1, "hpm_sdk dcd_hpm.c changed (PLUGGED event)"
    text = text.replace(old, "            /* plugged: the bus reset that follows carries the speed */\n")
    out.write_text(text)
    return out


def load_dwc2_fixes(path: Path) -> list[tuple[str, str, str, str]]:
    """The FIXES list of a fixes file (fw/hardware/<driver>/*.py)."""
    import importlib.util
    spec = importlib.util.spec_from_file_location(path.stem, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return list(mod.FIXES)


def patch_dwc2(tusb: Path, out: Path, port_header: str,
               fixes: list[tuple[str, str, str, str]] = ()) -> list[Path]:
    """Copies of TinyUSB's DWC2 device driver for a core whose ID and
    hardware-configuration registers read zero (GD32F4): the driver includes
    `port_header` (the chip's controller table, PHY set-up and the values
    those registers would hold) instead of TinyUSB's own port header, and
    reads GSNPSID, GHWCFG2 and GHWCFG4 through its macros. Then `fixes`
    ((commit, file, old, new) each) are applied to the copies. Every
    replacement is counted, so a TinyUSB update that moves things stops the
    build."""
    src = tusb / "portable" / "synopsys" / "dwc2"
    out.mkdir()
    reads = {"dwc2->gsnpsid": "DWC2_GSNPSID(dwc2)", "dwc2->ghwcfg2": "DWC2_GHWCFG2(dwc2)",
             "dwc2->ghwcfg4": "DWC2_GHWCFG4(dwc2)"}
    expect = {"dwc2_common.h": {}, "dwc2_common.c": {"dwc2->gsnpsid": 2, "dwc2->ghwcfg2": 2,
                                                     "dwc2->ghwcfg4": 1},
              "dcd_dwc2.c": {"dwc2->gsnpsid": 1, "dwc2->ghwcfg2": 3}}
    for name, counts in expect.items():
        text = (src / name).read_text()
        for old, new in reads.items():
            assert text.count(old) == counts.get(old, 0), f"TinyUSB {name} changed ({old})"
            text = text.replace(old, new)
        if name == "dwc2_common.h":
            old = '#if defined(TUP_USBIP_DWC2_STM32)\n  #include "dwc2_stm32.h"'
            assert text.count(old) == 1, "TinyUSB dwc2_common.h changed"
            text = text.replace(old, f'#if 1\n  #include "{port_header}"')
        for commit, fname, old, new in fixes:
            if fname == name:
                assert text.count(old) == 1, f"TinyUSB {name} changed (fix {commit})"
                text = text.replace(old, new)
        (out / name).write_text(text)
    return [out / "dcd_dwc2.c", out / "dwc2_common.c"]


def patch_fsdev(tusb: Path, out: Path, port_header: str) -> list[Path]:
    """A copy of TinyUSB's FSDEV device driver for a chip TinyUSB 0.20.0 has
    no port header for (GD32F30x): the driver includes `port_header` (the
    chip's register addresses, interrupts and D+ pull-up) instead of
    TinyUSB's STM32 one. The replaced text is counted, so a TinyUSB update
    that moves it stops the build."""
    src = tusb / "portable" / "st" / "stm32_fsdev" / "dcd_stm32_fsdev.c"
    out.mkdir()
    text = src.read_text()
    old = '#if defined(TUP_USBIP_FSDEV_STM32)\n  #include "fsdev_stm32.h"'
    assert text.count(old) == 1, "TinyUSB dcd_stm32_fsdev.c changed"
    text = text.replace(old, f'#if 1\n  #include "{port_header}"')
    (out / "dcd_stm32_fsdev.c").write_text(text)
    return [out / "dcd_stm32_fsdev.c"]


# Images with a fixed start for app/anyfw.mjs (docs/ANY-CHIP.md): RISC-V code
# holds addresses inside its instructions, and the N32H48x and M480 builds are
# tied to what sits in front of them. One file per start address.
# keyboard: (chip, start address, address of the file's first byte, flash KB
# it needs, RAM KB)
ANY_FIXED = {
    "soul-ch32v": ("ch32v30x", 0x08000000, 0x08000000, 192, 64),
    "soul-ch32v-96k": ("ch32v30x", 0x08000000, 0x08000000, 192, 96),
    "soul-ch32v-xsyd": ("ch32v30x", 0x08004000, 0x08004000, 192, 64),
    "soul-ch32v-mchose": ("ch32v30x", 0x08005000, 0x08005000, 192, 64),
    "soul-hpm": ("hpm5300", 0x80003000, 0x80000000, 1024, 128),
    "soul-hpm-sparklink": ("hpm5300", 0x80021000, 0x80021000, 1024, 128),
    "soul-n32h": ("n32h48x", 0x08008000, 0x08008000, 512, 160),
    "soul-m480": ("m480", 0x00000000, 0x00000000, 512, 160),
    "soul-ch58x": ("ch584", 0x00005000, 0x00005000, 448, 96),
    "soul-ch58x-hs": ("ch585", 0x00005000, 0x00005000, 448, 96),
}


# Where the images for any keyboard go (build_all.py takes them from build/any)
ANY_DEST = Path(os.environ.get("SOUL_ANY_DEST") or ROOT / "app" / "firmware" / "any")


def copy_fixed(kb: str) -> None:
    """After a build that worked: its file into app/firmware/any, and its
    entry in fixed.json"""
    out = ROOT / "build" / kb
    file = out / f"{kb}.bin"
    if not file.exists():
        file = out / "firmware.bin"
    if not file.exists():
        return
    chip, app, base, flash_kb, ram_kb = ANY_FIXED[kb]
    dest = ANY_DEST
    data = file.read_bytes()
    dest.mkdir(parents=True, exist_ok=True)
    (dest / f"{kb}.bin").write_bytes(data)
    index = dest / "fixed.json"
    (ROOT / "build").mkdir(parents=True, exist_ok=True)
    with open(ROOT / "build" / "fixed.lock", "w") as lock:
        if fcntl:
            fcntl.flock(lock, fcntl.LOCK_EX)  # several builds may finish at once
        have = json.loads(index.read_text()) if index.exists() else {}
        have[kb] = {"chip": chip, "app": f"{app:#010x}", "base": f"{base:#010x}", "flashKB": flash_kb, "ramKB": ram_kb,
                    "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        index.write_text(json.dumps({k: have[k] for k in ANY_FIXED if k in have}, indent=1) + "\n")


def main() -> None:
    global TOOL_PREFIX
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-k", "--keyboard", default="mad68he-limited")
    ap.add_argument("--deps", type=Path, default=ROOT.parent / "deps")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count() or 4)
    ap.add_argument("--keys", type=int, help="board-block builds (soul-v1): build for this many keys")
    args = ap.parse_args()
    deps = args.deps.resolve()
    kb = args.keyboard
    if args.keys is not None:
        kb = make_key_variant(kb, args.keys)

    kb_json = json.loads((FW / "keyboards" / kb / "keyboard.json").read_text())
    driver = kb_json["hardware"]["driver"]

    out = ROOT / "build" / kb
    obj_dir = out / "obj"
    if out.exists():
        shutil.rmtree(out)
    obj_dir.mkdir(parents=True)

    os.chdir(FW)
    sys.path.insert(0, str(FW / "scripts"))
    env = FakeEnv(kb)
    for s in ("validate.py", "make.py", "metadata.py"):
        run_helper(s, env)
    # The generated metadata.h first, and no folder name of this PC in the image
    flags = [f"-I{out / 'gen'}", f"-ffile-prefix-map={ROOT}=.", f"-ffile-prefix-map={deps}=deps",
             f"-DSOUL_INFO_REV={fwversions.info_revision()}"] + [unquote(f) for f in env.build_flags]
    # Defines every file must see alike (core/ structure sizes): config.h is
    # not included by core/soul_core.h
    for name, value in kb_json.get("_soul", {}).get("defines", {}).items():
        flags.append(f"-D{name}={value}")
    import utils  # fw/scripts, after the helpers (it reads keyboards/ from FW)
    drv = utils.get_driver(kb)
    TOOL_PREFIX = drv.toolchain.prefix
    soul_cfg = kb_json.get("_soul", {})
    if soul_cfg.get("app_offset"):
        flags = move_app(flags, int(soul_cfg["app_offset"], 16))
    if soul_cfg.get("flash_sectors"):
        flags = keep_sectors(flags, int(soul_cfg["flash_sectors"]), drv.metadata.flash.sector_sizes.sizes, kb_json)
    flash_kb = kb_json.get("_soul", {}).get("flash_kb")
    if flash_kb:
        flags = limit_flash(flags, int(flash_kb) * 1024, kb_json)
    # Soul AT32 with lighting: the light page sits right after the settings
    # (FLASH_SIZE), and the LED driver is built in (src/soul_light.c)
    light_page = 2048 if soul_cfg.get("light_page") else 0
    if light_page:
        flags.append("-DSOUL_LIGHT=1")
    # ... and the AW20216S LED driver chip on SPI3 (MadLions' 60% boards)
    if soul_cfg.get("light_chip"):
        flags.append("-DSOUL_LIGHT_CHIP=1")
    vendor = kb_json.get("_soul", {}).get("vendor")
    if vendor:
        # Behind a maker's own updater (include/soul_vendor.h)
        app_origin = int(vendor["app_origin"], 16)
        hdr = int(vendor["header_size"], 16)
        flags += [f"-Wl,--defsym,APP_ORIGIN={app_origin:#x}", f"-Wl,--defsym,VENDOR_HDR_SIZE={hdr:#x}",
                  f"-DVECT_TAB_OFFSET={app_origin - 0x08000000:#x}"]

    if kb in ANY_FIXED:
        import atexit
        atexit.register(copy_fixed, kb)

    # A movable image (fw/scripts/movable.py): the flash layout comes from
    # linker symbols (include/soul_any_link.h), not from the compiler
    any_cfg = soul_cfg.get("any")
    link_header: list[str] = []
    if any_cfg:
        flags = [f for f in flags if not re.match(r"-D(FLASH_SIZE|FLASH_NUM_SECTORS|WL_BASE_ADDRESS)=", f)]
        link_header = ["-include", str(FW / "include" / any_cfg.get("link_header", "soul_any_link.h"))]

    tusb = deps / "tinyusb" / "src"
    srcs = sorted(glob.glob(str(FW / "src" / "*.c")))
    srcs += sorted(glob.glob(str(FW / "src" / "hardware" / driver / "*.c")))
    # Soul logic, shared with the PC tests in core/
    srcs += [str(FW.parent / "core" / "soul_core.c"), str(FW.parent / "core" / "soul_rtp.c")]
    tusb_srcs = [
        tusb / "tusb.c", tusb / "common" / "tusb_fifo.c", tusb / "device" / "usbd.c",
        tusb / "device" / "usbd_control.c", tusb / "class" / "hid" / "hid_device.c",
    ]
    if soul_cfg.get("usb_hs_phy"):
        # Geehy APM32F405 (MAD68 HE Limited): the on-chip high-speed PHY, used
        # when the saved setting asks for it (fw/include/soul_usb.h)
        if driver != "stm32f405xx":
            sys.exit("usb_hs_phy is for the stm32f405xx driver")
        drv.tinyusb.dwc2_port_header = "dwc2_apm32f4.h"
        drv.tinyusb.dwc2_fixes = "tinyusb_apm32.py"
        flags.append("-DBOARD_USB_HS_OPT=1")
    if soul_cfg.get("container"):
        # bcdDevice = the firmware version, so Windows reads each release's
        # descriptors afresh (its per-device USB data is keyed on it)
        major, minor = (int(x, 16) for x in fwversions.version_of(kb).split("."))
        flags.append(f"-DSOUL_BCD_DEVICE={major << 8 | minor:#06x}")
    if drv.tinyusb.dwc2_port_header:
        fixes = []
        if drv.tinyusb.dwc2_fixes:
            fixes = load_dwc2_fixes(FW / "hardware" / driver / drv.tinyusb.dwc2_fixes)
            assert all(f in {"dwc2_common.h", "dwc2_common.c", "dcd_dwc2.c"} for _, f, _, _ in fixes)
        tusb_srcs += patch_dwc2(tusb, obj_dir / "tusb_dwc2", drv.tinyusb.dwc2_port_header, fixes)
    elif getattr(drv.tinyusb, "fsdev_port_header", None):
        tusb_srcs += patch_fsdev(tusb, obj_dir / "tusb_fsdev", drv.tinyusb.fsdev_port_header)
    else:
        tusb_srcs += [tusb / p for p in drv.tinyusb.portable]
    inc = [f"-I{tusb}", f"-I{FW.parent / 'core'}"]
    if drv.tinyusb.dwc2_port_header:
        inc += [f"-I{tusb / 'portable' / 'synopsys' / 'dwc2'}"]
    if getattr(drv.tinyusb, "fsdev_port_header", None):
        inc += [f"-I{tusb / 'portable' / 'st' / 'stm32_fsdev'}", f"-I{FW / 'hardware' / driver}"]
    if soul_cfg.get("instant"):
        inc += [f"-I{ROOT / 'instant' / 'loader'}", f"-I{ROOT / 'instant' / 'common'}"]
    mcu = list(drv.toolchain.mcu_flags)
    sdk_srcs: list[Path] = []
    asm: list[Path] = []

    # STM32F4 drivers: CMSIS device define, core clock, startup file.
    # stm32f401xx is built for the F401xE (512 KB flash, 96 KB RAM) at 84 MHz;
    # the same image runs on an F411xE, which is a superset of it.
    stm32f4 = {
        "stm32f405xx": ("STM32F405xx", 168000000, "startup_stm32f405xx.s"),
        "stm32f446xx": ("STM32F446xx", 180000000, "startup_stm32f446xx.s"),
        "stm32f401xx": ("STM32F401xE", 84000000, "startup_stm32f401xe.s"),
    }
    hw = kb_json["hardware"]
    if driver == "stm32f401xx" and hw.get("chip") == "stm32f401xc":
        # 256 KB flash / 64 KB RAM (Keychron / Lemokey HE boards)
        stm32f4[driver] = ("STM32F401xC", 84000000, "startup_stm32f401xc.s")
    if driver in stm32f4:
        dev, f_cpu, startup = stm32f4[driver]
        if hw.get("sysclk"):
            if driver != "stm32f401xx" or hw["sysclk"] not in (72000000, 84000000):
                sys.exit(f"hardware.sysclk {hw['sysclk']} is not supported by {driver}")
            f_cpu = hw["sysclk"]
        hal = deps / "stm32f4xx-hal-driver"
        cdev = deps / "cmsis-device-f4"
        conf = obj_dir / "conf"
        conf.mkdir()
        # (one copy for every build, so ccache sees the same library each time)
        hal_conf = (hal / "Inc" / "stm32f4xx_hal_conf_template.h").read_bytes()
        shared = ROOT / "build" / "shared" / hashlib.sha256(hal_conf).hexdigest()[:16]
        shared.mkdir(parents=True, exist_ok=True)
        if not (shared / "stm32f4xx_hal_conf.h").exists():
            (conf / "stm32f4xx_hal_conf.h").write_bytes(hal_conf)
            os.replace(conf / "stm32f4xx_hal_conf.h", shared / "stm32f4xx_hal_conf.h")
        # CMSIS v2.6.12 defines FLASH_SIZE from the chip register. Soul already
        # passes -DFLASH_SIZE as the part's flash length, and -Werror stops
        # the build. A copy of the device headers renames only that macro.
        cmsis_inc = stm32_device_include(cdev)
        inc += [f"-I{shared}", f"-I{hal / 'Inc'}", f"-I{cmsis_inc}", f"-I{cdev / 'Include'}", f"-I{deps / 'cmsis-core' / 'CMSIS' / 'Core' / 'Include'}"]
        defs = [f"-D{dev}", "-DUSE_HAL_DRIVER", f"-DF_CPU={f_cpu}L"]
        sdk_srcs += [p for p in sorted((hal / "Src").glob("*.c")) if "template" not in p.name]
        # Older templates force VECT_TAB_OFFSET to 0, which would leave the
        # vector table on the vendor bootloader's (caught by the emulator
        # check). Use a copy that takes the offset from the build flags.
        # CMSIS v2.6.12 already guards that define; SystemInit still has to
        # honour USER_VECT_TAB_ADDRESS from make.py, and must not force VTOR
        # back to FLASH_BASE when that define is off (older templates left
        # VTOR alone).
        sysfile = (cdev / "Source" / "Templates" / "system_stm32f4xx.c").read_text()
        forced = "#define VECT_TAB_OFFSET         0x00000000U"
        n_forced = sysfile.count(forced)
        already = "#if !defined(VECT_TAB_OFFSET)" in sysfile
        if n_forced == 2 and not already:
            sysfile = sysfile.replace(forced, "#ifndef VECT_TAB_OFFSET\n" + forced + "\n#endif")
        elif n_forced == 1 and already:
            pass
        else:
            raise SystemExit("system_stm32f4xx.c changed")
        fresh = (
            "#else\n"
            "  SCB->VTOR = FLASH_BASE; /* Default Vector Table Location at the base address of Internal Flash */\n"
            "#endif /* USER_VECT_TAB_ADDRESS */"
        )
        old_vtor = "#endif /* USER_VECT_TAB_ADDRESS */"
        if fresh in sysfile:
            sysfile = sysfile.replace(
                fresh,
                "#endif /* USER_VECT_TAB_ADDRESS */",
                1,
            )
        elif sysfile.count(old_vtor) < 1:
            raise SystemExit("system_stm32f4xx.c changed")
        (conf / "system_stm32f4xx.c").write_text(sysfile)
        sdk_srcs += [conf / "system_stm32f4xx.c"]
        asm += [cdev / "Source" / "Templates" / "gcc" / startup]
    elif driver == "at32f405xx":
        lib = deps / "at32lib" / "libraries"
        inc += [f"-I{lib / 'drivers' / 'inc'}", f"-I{lib / 'cmsis' / 'cm4' / 'core_support'}",
                f"-I{lib / 'cmsis' / 'cm4' / 'device_support'}", f"-I{FW / 'hardware' / driver}"]
        defs = ["-DAT32F405RCT7", "-DUSE_STDPERIPH_DRIVER", "-DF_CPU=216000000L"]
        sdk_srcs += sorted((lib / "drivers" / "src").glob("*.c"))
        # Same as the STM32 template: VECT_TAB_OFFSET is forced to 0, which
        # behind a maker's bootloader would point the vectors at its table.
        conf = obj_dir / "conf"
        conf.mkdir()
        sysfile = (lib / "cmsis" / "cm4" / "device_support" / "system_at32f402_405.c").read_text()
        forced = "#define VECT_TAB_OFFSET                  0x0"
        assert sysfile.count(forced) == 1, "system_at32f402_405.c changed"
        sysfile = sysfile.replace(forced, "#ifndef VECT_TAB_OFFSET\n" + forced + "\n#endif")
        (conf / "system_at32f402_405.c").write_text(sysfile)
        sdk_srcs += [conf / "system_at32f402_405.c"]
        asm += [lib / "cmsis" / "cm4" / "device_support" / "startup" / "gcc" / "startup_at32f402_405.s"]
    elif driver == "gd32f4xx":
        # GigaDevice's library and CMSIS (3.20) as system headers: our own
        # sources build with -Werror, the SDK's are not ours to fix. The
        # vector table, start-up and clock set-up are Soul's own
        # (src/hardware/gd32f4xx/startup.c, board.c), not GigaDevice's
        # Keil/IAR start-up files or system_gd32f4xx.c.
        gd = deps / "gd32firmware" / "GD32F4xx"
        inc += [f"-isystem{gd / 'CMSIS'}", f"-isystem{gd / 'CMSIS' / 'GD' / 'GD32F4xx' / 'Include'}",
                f"-isystem{gd / 'GD32F4xx_standard_peripheral' / 'Include'}"]
        defs = ["-DGD32F425", "-DUSE_STDPERIPH_DRIVER", "-DF_CPU=200000000L", "-DHXTAL_VALUE=25000000"]
        # Only the library parts the driver calls. Not the FMC part: flash.c
        # has its own sector erase/program code, so no library mass-erase or
        # option-byte function can end up in the image.
        sdk_srcs += [gd / "GD32F4xx_standard_peripheral" / "Source" / f"gd32f4xx_{n}.c"
                     for n in ("adc", "dma", "gpio", "rcu")]
    elif driver == "gd32f30x":
        # GigaDevice's GD32F30x library and CMSIS as system headers, as for
        # gd32f4xx. XD = the 1 MB parts (the 60HE+'s Wooting pages sit at
        # 0x080FD000-0x080FFFFF); only bank 0 is used. STM32F103xE makes
        # TinyUSB pick its FSDEV driver (tusb_mcu.h); no ST header is used.
        gd = deps / "gd32firmware" / "GD32F30x"
        inc += [f"-isystem{gd / 'CMSIS'}", f"-isystem{gd / 'CMSIS' / 'GD' / 'GD32F30x' / 'Include'}",
                f"-isystem{gd / 'GD32F30x_standard_peripheral' / 'Include'}"]
        defs = ["-DGD32F30X_XD", "-DUSE_STDPERIPH_DRIVER", "-DF_CPU=120000000L", "-DSTM32F103xE"]
        # Not the FMC part: flash.c has its own page erase / word program code
        sdk_srcs += [gd / "GD32F30x_standard_peripheral" / "Source" / f"gd32f30x_{n}.c"
                     for n in ("adc", "dma", "gpio", "rcu")]
    elif driver == "ch32v30x":
        # WCH CH32V30x (docs/CH32V.md): no vendor SDK, see ch32v_setup
        defs = ch32v_setup(kb_json)
    elif driver == "hpm5300":
        # HPMicro's hpm_sdk (BSD-3, github.com/hpmicro/hpm_sdk) as system
        # headers: our sources build with -Werror, the SDK's are not ours to
        # fix. Start-up, boot header and trap handler are Soul's own
        # (src/hardware/hpm5300/startup.c); only the SDK drivers Soul calls
        # are built. No OTP or EXIP driver: Soul never writes fuses.
        hpm = deps / "hpm_sdk"
        soc = hpm / "soc" / "HPM5300"
        inc += [f"-isystem{d}" for d in (
            soc / "HPM5361", soc / "HPM5361" / "boot", soc / "ip", hpm / "arch", hpm / "arch" / "riscv",
            hpm / "arch" / "riscv" / "intc", hpm / "arch" / "riscv" / "l1c", hpm / "drivers" / "inc",
            hpm / "components" / "usb" / "device")]
        defs = ["-DHPM5361", "-DF_CPU=480000000L", "-DFLASH_XIP=1"]
        sdk_srcs += [hpm / "drivers" / "src" / f"hpm_{n}_drv.c" for n in ("adc16", "pllctlv2", "pcfg", "usb")]
        sdk_srcs += [soc / "HPM5361" / f"hpm_{n}_drv.c" for n in ("clock", "sysctl")]
        sdk_srcs += [hpm / "arch" / "riscv" / "l1c" / "hpm_l1c_drv.c",
                     hpm / "components" / "usb" / "device" / "hpm_usb_device.c",
                     # TinyUSB device driver for the HPM USB controller (MIT + BSD-3),
                     # fitted to TinyUSB 0.20.0
                     patch_dcd_hpm(hpm / "middleware" / "tinyusb" / "src" / "portable" / "hpm" / "dcd_hpm.c",
                                   obj_dir / "dcd_hpm.c")]
    elif driver == "m480":
        # Nuvoton M480 (docs/NUVOTON.md): OpenNuvoton M480BSP's device
        # headers (Apache-2.0, deps/m480bsp, register definitions only) as
        # system headers. Start-up, clocks, flash and USB are Soul's own
        # (src/hardware/m480); the USB device driver is TinyUSB's NUC505 one
        # moved to the M480's HSUSBD (fw/hardware/m480/dcd_m480_hsusbd.c).
        bsp = deps / "m480bsp" / "Library"
        inc += [f"-isystem{bsp / 'Device' / 'Nuvoton' / 'M480' / 'Include'}",
                f"-isystem{bsp / 'StdDriver' / 'inc'}",
                f"-isystem{deps / 'cmsis-core' / 'CMSIS' / 'Core' / 'Include'}",
                f"-I{FW / 'hardware' / driver}"]
        defs = ["-DF_CPU=192000000L"]
        sdk_srcs += [FW / "hardware" / driver / "dcd_m480_hsusbd.c"]
    elif driver == "any_f4":
        # The movable STM32F4-class image (docs/ANY-CHIP.md): ST's CMSIS
        # device header only (Apache-2.0), no HAL, no ST start-up file
        chips = {"stm32f405": ("STM32F405xx", 168000000), "stm32f401": ("STM32F401xE", 84000000)}
        dev, f_cpu = chips[hw["chip"]]
        inc += [f"-isystem{deps / 'cmsis-device-f4' / 'Include'}",
                f"-isystem{deps / 'cmsis-core' / 'CMSIS' / 'Core' / 'Include'}",
                f"-I{FW / 'hardware' / driver}"]
        defs = [f"-D{dev}", f"-DF_CPU={f_cpu}L"]
    elif driver == "any_gd32f303":
        # The movable GD32F303 image (docs/ANY-CHIP.md): GigaDevice's device
        # and register headers only (BSD-3), none of their code
        gd = deps / "gd32firmware" / "GD32F30x"
        inc += [f"-isystem{gd / 'CMSIS'}", f"-isystem{gd / 'CMSIS' / 'GD' / 'GD32F30x' / 'Include'}",
                f"-isystem{gd / 'GD32F30x_standard_peripheral' / 'Include'}", f"-isystem{FW / 'hardware' / 'gd32f30x'}"]
        defs = ["-DGD32F30X_HD", "-DUSE_STDPERIPH_DRIVER", "-DF_CPU=120000000L", "-DSTM32F103xE"]
    elif driver in ("n32g43x", "any_n32g43x"):
        # Nations N32G43x (docs/MCHOSE.md): Nations' N32G43x SDK device header
        # (BSD-style licence, deps/n32g43x-sdk, register definitions only) as a
        # system header. Start-up, clocks, flash, ADC are Soul's own
        # (src/hardware/n32g43x). STM32F103xE makes TinyUSB pick its FSDEV
        # driver (tusb_mcu.h); no ST header is used.
        n32 = deps / "n32g43x-sdk" / "firmware"
        inc += [f"-isystem{n32 / 'CMSIS' / 'device'}", f"-isystem{n32 / 'CMSIS' / 'core'}",
                f"-isystem{n32 / 'n32g43x_std_periph_driver' / 'inc'}"]
        defs = ["-DN32G43X", "-DF_CPU=96000000L", "-DSTM32F103xE"]
    elif driver == "n32h48x":
        # Nations N32H48x (docs/NATIONS.md): no Nations file at all (their
        # licence forbids copying); Soul's own register header
        # (fw/hardware/n32h48x/n32h48x.h) on CMSIS core, Soul's own start-up,
        # flash and board code (src/hardware/n32h48x), TinyUSB's DWC2 driver
        # through the port header dwc2_n32h48x.h. Clocks: the maker's
        # bootloader leaves the core at 240 MHz.
        inc += [f"-isystem{deps / 'cmsis-core' / 'CMSIS' / 'Core' / 'Include'}",
                f"-I{FW / 'hardware' / driver}"]
        defs = ["-DF_CPU=240000000L"]
    elif driver == "ch58x":
        # WCH CH584 / CH585 behind RongYuan's boot (docs/CH58X.md): no
        # vendor SDK, see ch58x_setup
        defs = ch58x_setup(kb_json)
    else:
        sys.exit(f"unknown driver {driver}")

    common = mcu + ["-O2", "-g", "-ffunction-sections", "-fdata-sections", "-std=gnu17"] + defs + inc + [
        f for f in flags if not f.startswith("-Wl,")]
    warn_src = ["-Wall", "-Wextra", "-Werror", "-Wno-unused-parameter",
                "-Wdouble-promotion", "-Wstrict-prototypes", "-Wswitch-default"]

    # Cold code a board at its flash limit builds for size (keyboard.json
    # _soul.size_opt: file-name patterns, e.g. the key finder and the chip
    # library's set-up code; never the scan or USB path)
    size_opt = kb_json.get("_soul", {}).get("size_opt", [])
    # _soul.size_flags: {flag: [file-name patterns]}, one more flag for those
    # of them it names. For what costs time in every function of the file, so
    # only a file with nothing in it that a scan, a key press or a USB frame
    # runs (-msave-restore on a CH32V: a function's saved registers go through
    # one shared routine)
    size_flags = kb_json.get("_soul", {}).get("size_flags", {})

    def opt(src: Path, flags: list[str]) -> list[str]:
        if any(fnmatch.fnmatch(src.stem, pat) for pat in size_opt):
            more = [f for f, pats in size_flags.items() if any(fnmatch.fnmatch(src.stem, pat) for pat in pats)]
            # (Without the last two gcc makes it longer, to save a cycle)
            return [("-Os" if f == "-O2" else f) for f in flags] + ["-fno-move-loop-invariants", "-fno-schedule-insns2"] + more
        return flags

    jobs = []
    for s in srcs:
        jobs.append((Path(s), opt(Path(s), common + warn_src + link_header)))
    for s in tusb_srcs + sdk_srcs:
        jobs.append((Path(s), opt(Path(s), common + ["-w"])))
    for s in asm:
        jobs.append((Path(s), mcu + ["-x", "assembler-with-cpp"]))

    if soul_cfg.get("instant"):
        # Soul Instant 68: the readers' programmer and the readers' program
        # it carries (instant/PLAN.md)
        inst = ROOT / "instant"
        for s in sorted((inst / "loader").glob("*.c")):
            jobs.append((s, common + warn_src))
    # ccache, where it is installed: the chip library compiles once for all the
    # boards with that chip
    cc = ([shutil.which("ccache")] if shutil.which("ccache") else []) + [tool("gcc")]
    # The compact images (_soul.lto): the compiler sees the whole program at once.
    # Without SRA the AT32F405 one is 164 bytes shorter, without moving blocks
    # about another 84: it has to stay under 64 KB
    lto = ["-flto", "-fno-fat-lto-objects", "-fno-tree-sra", "-fno-reorder-blocks", "-DSOUL_LTO"] if soul_cfg.get("lto") else []
    if lto:
        jobs = [(s, f + lto if s.suffix == ".c" else f) for s, f in jobs]

    objs = []
    procs = []

    def stop_compilers() -> None:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            p.wait()

    for i, (src, cflags) in enumerate(jobs):
        o = obj_dir / f"{i:03d}_{src.stem}.o"
        objs.append(o)
        procs.append(subprocess.Popen(cc + cflags + ["-c", str(src), "-o", str(o)]))
        if len(procs) >= args.jobs:
            done = procs.pop(0)
            if done.wait():
                stop_compilers()
                sys.exit("compile failed")
    failed = False
    for p in procs:
        if p.wait():
            failed = True
    if failed:
        sys.exit("compile failed")

    ld = FW / "linker" / (kb_json.get("_soul", {}).get("ldscript") or fwfile.default_ldscript(driver, hw.get("chip")))
    elf = out / "firmware.elf"
    link = [tool("gcc")] + mcu + ["-Wl,--gc-sections", "-specs=nano.specs", "-specs=nosys.specs",
                                  f"-T{ld}", f"-Wl,-Map={out / 'firmware.map'}", "-Wl,--print-memory-usage"]
    link += [f for f in flags if f.startswith("-Wl,")]
    if driver == "ch32v30x":
        link += ch32v_link(kb_json)
    if driver == "ch58x":
        link += ch58x_link(kb_json)
    if ld.name.startswith("at32f405-soul"):
        # Soul AT32 key finder builds keep the universal finder's SOULWIRE
        # page right after the wiring block page; fixed boards have none
        sw_page = 2048 if kb_json.get("_soul", {}).get("at32_universal") else 0
        link += [f"-Wl,--defsym,SW_PAGE_SIZE={sw_page}", f"-Wl,--defsym,LIGHT_PAGE_SIZE={light_page}"]
    if ld.name == "at32f405-soul-w669.ld":
        # Witmod W669: the code goes on both sides of the bootloader's header
        # sector at 0x08010000 (fw/linker/at32f405-soul-w669.ld)
        link += ["-Wl,--enable-non-contiguous-regions"]

    if lto:
        link += ["-flto=2", "-flto-partition=one", "-fuse-linker-plugin", "-Os", "-ffunction-sections", "-fdata-sections"]
    if driver == "at32f405xx":
        # No crti / crtbegin: they hold a constructor that does nothing here,
        # and the start-up's walk over them is an empty function (small_libc.c)
        link += ["-nostartfiles"]
    link += [str(o) for o in objs] + ["-o", str(elf), "-lm"]
    if any_cfg:
        import movable
        flash0 = int(any_cfg["flash_base"], 16)
        wl = kb_json["wear_leveling"]
        wl_size = wl["virtual_size"] + wl["write_log_size"]

        def link_at(app: int, pages: int):
            # The settings come after the pages in front of them (the last
            # one, the lights', after the settings)
            wl_off = pages - flash0 + int(any_cfg.get("wl_at", 4096))
            cmd = [f for f in link if not re.search(
                r"--defsym,(APP_ORIGIN|FLASH_SIZE|WL_BASE_ADDRESS)=|print-memory-usage", f)]
            if any_cfg.get("max_kb"):
                cmd[1:1] = [f"-Wl,--defsym,ANY_RAM_KB={any_cfg['ram_kb']}", f"-Wl,--defsym,ANY_MAX_KB={any_cfg['max_kb']}"]
            cmd[1:1] = [f"-Wl,--defsym,APP_ORIGIN={app:#x}", f"-Wl,--defsym,WL_BASE_ADDRESS={wl_off:#x}",
                        f"-Wl,--defsym,FLASH_SIZE={wl_off + wl_size:#x}"]
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode:
                sys.exit(f"linking at {app:#x} / {pages:#x} failed:\n" + "\n".join(
                    x for x in r.stderr.splitlines() if "newlib" not in x and "libc_nano" not in x and x.strip()))
            to = out / "link.bin"
            no_constructors(elf, driver)
            subprocess.run([tool("objcopy"), "-O", "binary", str(elf), str(to)], check=True)
            return to.read_bytes(), elf

        movable.build(kb, any_cfg, link_at, symbols, out, ANY_DEST, fwversions.version_of(kb))
        subprocess.run([tool("size"), str(elf)], check=True)
        print(f"built {elf}")
        return
    subprocess.run(link, check=True)
    no_constructors(elf, driver)
    raw = out / "firmware.bin"
    subprocess.run([tool("objcopy"), "-O", "binary", str(elf), str(raw)], check=True)
    subprocess.run([tool("size"), str(elf)], check=True)

    soul = kb_json.get("_soul", {})
    if vendor:
        finish_vendor_image(elf, raw, vendor, kb)
        if vendor["name"] == "w669":
            finish_w669_image(elf, raw, kb)
    if soul.get("bytech"):
        finish_bytech_image(elf, raw, soul["bytech"], kb)
    if soul.get("ch32v"):
        finish_ch32v_image(elf, raw, soul["ch32v"], kb)
    if driver == "ch58x":
        finish_ch58x_image(elf, raw, ch58x_cfg(kb_json), kb)
    if soul.get("wooting"):
        finish_wooting_image(elf, raw, soul["wooting"], kb)
        if not soul.get("pins_verified"):
            print("WARNING: this board's pins come from openwoot and have NOT been tried on a keyboard.")
    if driver == "hpm5300" and not soul.get("sparklink"):
        finish_hpm_image(elf, raw, kb)
    if driver == "n32g43x":
        finish_n32g_image(elf, raw, kb)
    if soul.get("sparklink"):
        finish_sparklink_image(elf, raw, kb)
    if soul.get("container"):
        c = soul["container"]
        image = raw.read_bytes()
        fwfile.check_image(image, int(c["app_base"], 16), int(c["max_image"], 16))
        version = fwversions.version_of(kb)
        ver = tuple(int(x, 16) for x in version.split("."))
        blob = fwfile.pack(image, (int(c["app_vid"], 16), int(c["app_pid"], 16)),
                           (int(c["boot_vid"], 16), int(c["boot_pid"], 16)), ver)
        name = out / f"{kb}-v{version}.bin"
        name.write_bytes(blob)
        print(f"updater file: {name} ({len(blob)} bytes)")
        if not soul.get("pins_verified"):
            print("WARNING: this board's pin map is NOT verified against the stock firmware. Do not flash.")
    print(f"built {elf}")


# --- WCH CH32V30x (Soul CH32V, docs/CH32V.md) ---------------------------

def ch32v_cfg(kb_json: dict) -> dict:
    """keyboard.json _soul.ch32v: app_origin (flash offset, "0x0" at the
    bottom of flash), ram_kb (RAM the build links for), offer (false for
    research builds behind a maker's bootloader)."""
    c = dict(kb_json.get("_soul", {}).get("ch32v") or {})
    c.setdefault("app_origin", "0x0")
    c.setdefault("ram_kb", 64)
    c.setdefault("offer", True)
    return c


def ch32v_setup(kb_json: dict) -> list[str]:
    """Defines for a CH32V30x build. No WCH SDK file is compiled: the
    registers come from fw/hardware/ch32v30x/ch32v30x.h, the start-up from
    fw/src/hardware/ch32v30x/startup.c, USB from TinyUSB's own WCH drivers
    (both, fw/src/hardware/ch32v30x/usb_dual.c)."""
    c = ch32v_cfg(kb_json)
    origin = int(c["app_origin"], 16)
    flags = 0x01 if origin == 0 else 0x02
    if c["offer"]:
        flags |= 0x04
    return ["-DF_CPU=96000000L", f"-DCH32V_IMAGE_FLAGS={flags:#x}", "-DCH32V_APP_ORIGIN=" + hex(origin)]


def ch32v_link(kb_json: dict) -> list[str]:
    c = ch32v_cfg(kb_json)
    return [f"-Wl,--defsym,APP_ORIGIN={int(c['app_origin'], 16):#x}",
            f"-Wl,--defsym,RAM_SIZE={int(c['ram_kb']) * 1024}", "-nostartfiles"]


def finish_ch32v_image(elf: Path, raw: Path, cfg: dict, kb: str) -> None:
    """Check the image against the CH32V layout (docs/CH32V.md, "Image
    layout") and fill in its info block (size, CRC); write <kb>.bin and
    <kb>.json for the PC-side flashers."""
    import hashlib
    import struct
    import zlib
    syms = symbols(elf)
    origin = int(cfg["app_origin"], 16)
    img = bytearray(raw.read_bytes())
    img += b"\xff" * (-len(img) % 4)
    vec = syms["_ch32_vectors"][0]
    assert vec == origin, f"vector table at {vec:#x}, not at the app address {origin:#x}"
    # Entry 0: a 32-bit `jal x0, _ch32_reset` (what a reset or a bootloader runs)
    ins = struct.unpack_from("<I", img, 0)[0]
    assert ins & 0xFFF == 0x06F, f"image does not start with a jump ({ins:#010x})"
    imm = (((ins >> 31) & 1) << 20) | (((ins >> 12) & 0xFF) << 12) | (((ins >> 20) & 1) << 11) | (((ins >> 21) & 0x3FF) << 1)
    if imm & (1 << 20):
        imm -= 1 << 21
    assert origin + imm == syms["_ch32_reset"][0], "entry 0 does not jump to the reset code"
    info_at = 0x1A0
    assert syms["ch32v_image"][0] == origin + info_at, "image info block not at offset 0x1A0"
    assert img[info_at:info_at + 8] == b"SOULCH32", "image info block missing"
    own = syms["_ch32_own_flash"][0] - 0x08000000
    end = origin + len(img)
    assert end <= own, f"image ends at {end:#x}, past the first Soul page {own:#x}"
    assert syms["_ch32_app_end"][0] <= end, "image shorter than the linker says"
    # Option bytes / flash protection: no unlock key for them may be in the
    # image, and nothing but flash.c's page erase and half-word program
    for key in (0x08192A3B, 0x4C5D6E7F):
        assert struct.pack("<I", key) not in img, f"option byte key {key:#010x} in the image"
    bad = [n for n in syms if re.search(r"(?i)(option_?byte|obkey|mass_?erase|erase_?all|readout|rdp)", n)]
    assert not bad, f"option-byte / mass-erase code linked in: {bad}"
    ram_kb = syms["_ch32_ram_kb"][0]
    struct.pack_into("<BBHIIII", img, info_at + 8, 1, struct.unpack_from("<B", img, info_at + 9)[0],
                     ram_kb, origin, len(img), 0, own)
    crc = zlib.crc32(bytes(img)) & 0xFFFFFFFF
    struct.pack_into("<I", img, info_at + 20, crc)
    raw.write_bytes(bytes(img))
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    settings_end = struct.unpack_from("<I", img, info_at + 28)[0]
    info = {"file": named.name, "chip": "ch32v30x", "app_origin": f"{origin:#x}",
            "flash_address": f"{0x08000000 + origin:#010x}", "size": len(img),
            "max_size": own - origin, "ram_kb": ram_kb, "soul_pages": f"{own:#x}..{settings_end:#x}",
            "crc32": f"{crc:#010x}", "sha256": hashlib.sha256(img).hexdigest(),
            "offer": bool(cfg["offer"]), "route": "wch-isp" if origin == 0 else "vendor-bootloader"}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"ch32v image: {named} ({len(img)} bytes at {0x08000000 + origin:#010x}, limit {own - origin} bytes, "
          f"RAM {ram_kb} KB, crc32 {crc:#010x})")
    if not cfg["offer"]:
        print("RESEARCH BUILD: not offered to owners (the maker's bootloader is not known well enough). See docs/CH32V.md.")


# --- Witmod W669 (Soul AT32 behind 2E3C:2F00, docs/W669.md) -------------------

def finish_w669_image(elf: Path, raw: Path, kb: str) -> None:
    """Check what Witmod's bootloader needs (include/soul_vendor.h) and
    write <kb>.json beside the image. The image is for 0x08004000; the Soul HE
    program puts the owner's stock info block into it before writing
    (app/w669.mjs), and works out the CRC again."""
    import hashlib
    import struct
    img = (raw.parent / f"{kb}.bin").read_bytes()
    base = 0x08004000
    syms = symbols(elf)
    assert syms["g_pfnVectors"][0] == base, "vector table not at 0x08004000"
    sp, reset = struct.unpack_from("<II", img, 0)
    assert 0x20000000 < sp <= 0x20018000, "stack pointer not in RAM"
    assert reset & 1 and base <= (reset & ~1) < 0x08010000, "reset handler must sit before the header sector"
    hdr = 0x08010000 - base
    magic, info = struct.unpack_from("<II", img, hdr)
    assert magic == 0x5AA57733 and info == 0x08010040, "W669 header missing"
    assert struct.unpack_from("<I", img, info - base + 0x50)[0] == 0x5AA5FFFF, "W669 info block magic"
    # The header sector holds nothing else
    assert all(b == 0 for b in img[hdr + 0xC0:hdr + 0x800]), "something else in the header sector"
    for name in ("soul_reset_c", "soul_image_crc_sw", "HardFault_Handler"):
        if name in syms:
            assert syms[name][0] < 0x08010000, f"{name} must come before the header sector"
    end = base + len(img)
    assert end <= 0x08021800, "image runs into Witmod's identity record (0x08021800)"
    assert syms["_sa_page"][0] >= 0x08022000, "Soul's pages below 0x08022000"
    at, _ = syms["soul_image"]
    length, crc = struct.unpack_from("<II", img, at - base + 4)
    info_d = {"file": f"{kb}.bin", "chip": "at32f405", "vendor": "w669", "app_origin": f"{base:#x}",
              "size": len(img), "end": f"{end:#x}", "header": "0x08010000", "info": f"{info:#x}",
              "soul_image": f"{at:#x}", "length": length, "crc": f"{crc:#010x}",
              "sa_page": f"{syms['_sa_page'][0]:#x}", "sha256": hashlib.sha256(img).hexdigest()}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info_d, indent=2) + "\n")
    print(f"w669 image: {kb}.bin ends at {end:#010x} (limit 0x08021800), header 0x08010000, info {info:#x}")


# --- Nations N32G43x (Soul N32G, docs/MCHOSE.md) ------------------------

def finish_n32g_image(elf: Path, raw: Path, kb: str) -> None:
    """Check the image against the Ace 60 layout (app at 0x08004000, below
    Soul's own pages) and write <kb>.bin and <kb>.json for app/mchose.mjs."""
    import hashlib
    import struct
    syms = symbols(elf)
    img = bytearray(raw.read_bytes())
    img += b"\xff" * (-len(img) % 32)  # the bootloader writes 32-byte blocks
    base = 0x08004000
    assert syms["g_pfnVectors"][0] == base, "vector table not at 0x08004000"
    sp, reset = struct.unpack_from("<II", img, 0)
    assert 0x20000000 < sp <= 0x20008000, f"stack {sp:#x} not in the 32 KB RAM"
    assert reset & 1 and base <= (reset & ~1) < base + len(img), "reset address not in the image"
    end_max = syms["_n32g_app_end_max"][0]
    assert base + len(img) <= end_max, f"image ends at {base + len(img):#x}, past Soul's first page {end_max:#x}"
    # No option-byte key (FLASH->OPTKEY) in the image, no option-byte code
    bad = [n for n in syms if re.search(r"(?i)(option_?byte|optkey|mass_?erase|erase_?all|readout|rdp)", n)]
    assert not bad, f"option-byte / mass-erase code linked in: {bad}"
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    info = {"file": named.name, "chip": "n32g43x", "board": "mchose-ace60",
            "flash_address": f"{base:#010x}", "size": len(img), "max_size": end_max - base,
            "soul_pages": f"{end_max:#x}..0x8020000", "boot_vid": "0x41e4", "boot_pid": "0x2102",
            "sha256": hashlib.sha256(img).hexdigest(), "offer": False, "route": "mchose-bootloader"}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"n32g image: {named} ({len(img)} bytes at {base:#010x}, limit {end_max - base} bytes)")
    print("RESEARCH BUILD: not offered to owners (the Ace 60 bootloader's checks are not known well enough). "
          "See docs/MCHOSE.md.")


# --- WCH CH584 / CH585 behind RongYuan's boot (docs/CH58X.md) -------------

CH58X_APP = 0x5000
CH58X_APP_END = 0x60000


def ch58x_cfg(kb_json: dict) -> dict:
    """keyboard.json _soul.ch58x: ram_kb (96 for CH584, 128 for CH585),
    label (the 16-byte chip label RongYuan's boot checks at 0x5300),
    offer (false while the route is research), usb ("fs": the full-speed
    controller only; "dual": Soul CH58x HS, the CH585's high-speed one too,
    chosen at start-up, src/hardware/ch58x/usb_dual.c)."""
    c = dict(kb_json.get("_soul", {}).get("ch58x") or {})
    c.setdefault("ram_kb", 96)
    c.setdefault("label", "CH584M 1KKB 1M  ")
    c.setdefault("offer", False)
    c.setdefault("usb", "fs")
    assert c["usb"] in ("fs", "dual"), "ch58x usb must be fs or dual"
    assert len(c["label"]) == 16 and c["label"].isascii(), "ch58x label must be 16 ASCII characters"
    return c


def ch58x_setup(kb_json: dict) -> list[str]:
    c = ch58x_cfg(kb_json)
    flags = 0x02 | (0x04 if c["offer"] else 0) | (0x08 if c["usb"] == "dual" else 0)
    label = c["label"].replace("\\", "\\\\").replace('"', '\\"')
    usb = (["-DCFG_TUD_WCH_USBIP_USBFS=0", "-DCFG_TUD_WCH_USBIP_USBHS=1", "-DCH58X_USBHS=1"]
           if c["usb"] == "dual" else ["-DCFG_TUD_WCH_USBIP_USBFS=1"])
    return ["-DF_CPU=62400000L"] + usb + [f"-DCH58X_IMAGE_FLAGS={flags:#x}", f'-DCH58X_LABEL="{label}"']


def ch58x_link(kb_json: dict) -> list[str]:
    c = ch58x_cfg(kb_json)
    return [f"-Wl,--defsym,RAM_SIZE={int(c['ram_kb']) * 1024}", "-nostartfiles"]


def finish_ch58x_image(elf: Path, raw: Path, cfg: dict, kb: str) -> None:
    """Check the image against the RongYuan boot's layout (docs/CH58X.md,
    "Image layout") and fill in its info block (size, CRC); write <kb>.bin
    and <kb>.json for the PC side (app/ry6602.mjs)."""
    import hashlib
    import struct
    import zlib
    syms = symbols(elf)
    img = bytearray(raw.read_bytes())
    img += b"\xff" * (-len(img) % 4)
    assert syms["_ch58x_vectors"][0] == CH58X_APP, "vector table not at 0x5000"
    ins = struct.unpack_from("<I", img, 0)[0]
    assert ins & 0xFFF == 0x06F, f"image does not start with a jump ({ins:#010x})"
    imm = (((ins >> 31) & 1) << 20) | (((ins >> 12) & 0xFF) << 12) | (((ins >> 20) & 1) << 11) | (((ins >> 21) & 0x3FF) << 1)
    if imm & (1 << 20):
        imm -= 1 << 21
    assert CH58X_APP + imm == syms["_ch58x_reset"][0], "entry 0 does not jump to the reset code"
    assert syms["_ch58x_vector_base"][0] == CH58X_APP + 4, "vector table not at 0x5004"
    assert struct.unpack_from("<I", img, 0x14)[0] == 0xF3F9BDA9, "WCH's word not at image offset 0x14"
    info_at, label_at = 0x1A0, 0x300
    assert syms["ch58x_image"][0] == CH58X_APP + info_at, "image info block not at offset 0x1A0"
    assert img[info_at:info_at + 8] == b"SOULCH58", "image info block missing"
    assert syms["ch58x_label"][0] == CH58X_APP + label_at, "chip label not at 0x5300"
    assert img[label_at:label_at + 16] == cfg["label"].encode(), "chip label differs from keyboard.json"
    own = syms["_ch58x_own_flash"][0]
    end = CH58X_APP + len(img)
    assert end <= own, f"image ends at {end:#x}, past the first Soul page {own:#x}"
    assert syms["_ch58x_app_end"][0] <= end, "image shorter than the linker says"
    # Nothing that could touch the boot, the flash lock bits or the chip's
    # configuration: no ROM ISP entry, no status-register write, no
    # option / mass erase code
    bad = [n for n in syms if re.search(r"(?i)(option_?byte|mass_?erase|erase_?all|readout|rdp|write_?status|"
                                         r"reboot_?to_?bootloader|lock_?flash|cfg_?info_?write)", n)]
    assert not bad, f"chip-configuration code linked in: {bad}"
    ram_kb = syms["_ch58x_ram_kb"][0]
    struct.pack_into("<BBHIIII", img, info_at + 8, 1, struct.unpack_from("<B", img, info_at + 9)[0],
                     ram_kb, CH58X_APP, len(img), 0, own)
    crc = zlib.crc32(bytes(img)) & 0xFFFFFFFF
    struct.pack_into("<I", img, info_at + 20, crc)
    raw.write_bytes(bytes(img))
    named = raw.parent / f"{kb}.bin"
    named.write_bytes(bytes(img))
    settings_end = struct.unpack_from("<I", img, info_at + 28)[0]
    assert settings_end == CH58X_APP_END, "settings must end where the boot's area ends"
    info = {"file": named.name, "chip": "ch58x", "app_origin": f"{CH58X_APP:#x}",
            "flash_address": f"{CH58X_APP:#x}", "size": len(img), "max_size": own - CH58X_APP,
            "ram_kb": ram_kb, "label": cfg["label"], "soul_pages": f"{own:#x}..{settings_end:#x}",
            "crc32": f"{crc:#010x}", "sha256": hashlib.sha256(img).hexdigest(),
            "offer": bool(cfg["offer"]), "route": "rongyuan-boot"}
    (raw.parent / f"{kb}.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"ch58x image: {named} ({len(img)} bytes at {CH58X_APP:#x}, limit {own - CH58X_APP} bytes, "
          f"RAM {ram_kb} KB, crc32 {crc:#010x})")
    if not cfg["offer"]:
        print("RESEARCH BUILD: not offered to owners (untested on a keyboard). See docs/CH58X.md.")


if __name__ == "__main__":
    main()
