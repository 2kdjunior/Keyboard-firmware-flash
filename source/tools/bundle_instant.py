#!/usr/bin/env python3
"""Put a Soul Instant 68 talker build into the Soul HE program.

Checks the .bin the way the keyboard's own start-up check does (the 2 KB check
at 0x08000000, the SOUL header behind the vector table, its CRC, board number
5), copies it to app/firmware/soul-instant/ and writes app/instantbuild.mjs:
its version, its check number, the readers' program it carries, and the
keyboard's picture and keymap (fw/keyboards/soul-instant/keyboard.json).

Run it again after every build; the same version may be bundled again while it
is not released yet (a keyboard with the earlier build is then offered the
new one). Give a new version once a build has been released.

usage: python3 tools/bundle_instant.py [--version 0.1.0] [build/soul-instant/soul-instant.bin]
"""
import argparse
import json
import pathlib
import re
import struct
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "app/instantbuild.mjs"
DIR = ROOT / "app/firmware/soul-instant"
STUB = 0x800            # the start-up check: the same bytes in every version
APP_END = 0x33000       # keys' direction (0x33800) and settings (0x34000) follow
HEADER_AT = STUB + 0x1E0
BOARD_ID = 5            # fw/include/soul_vendor.h SOUL_VENDOR_INSTANT


def die(text):
    sys.exit("not bundled: " + text)


def crc_words(words):
    crc = 0xFFFFFFFF
    for w in words:
        crc ^= w
        for _ in range(32):
            crc = ((crc << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if crc & 0x80000000 else crc << 1
    return crc


def check(b):
    """-> (length, crc) of the program, or stop."""
    if len(b) % 4 or not HEADER_AT + 16 < len(b) <= APP_END:
        die(f"{len(b)} bytes does not fit the keyboard's program area")
    sp, reset = struct.unpack_from("<II", b)
    if sp >> 20 != 0x200 or not (reset & 1 and 0x08000000 < reset < 0x08000000 + STUB):
        die("it does not start with the start-up check at 0x08000000")
    magic, length, crc, board = struct.unpack_from("<4s3I", b, HEADER_AT)
    if magic != b"SOUL" or board != BOARD_ID:
        die("no Soul Instant 68 header behind the vector table (build.py -k soul-instant makes it)")
    if length != len(b) - STUB:
        die(f"its header says {length} bytes, the file holds {len(b) - STUB}")
    words = list(struct.unpack_from(f"<{length // 4}I", b, STUB))
    k = (HEADER_AT - STUB) // 4
    words[k + 1] = words[k + 2] = 0
    if crc_words(words) != crc:
        die("its check number is wrong: the file is damaged")
    return length, crc


def reader_build(b):
    """The readers' program is carried whole: "SIR1", build, length at +0x1D8."""
    at = [m.start() for m in re.finditer(b"SIR1", b)]
    for i in at:
        build, length = struct.unpack_from("<II", b, i + 4)
        if 0 < build < 4096 and 1024 < length <= 128 * 1024:
            return build
    die("the readers' program was not found in it")


def board():
    app = (ROOT / "app/board.js").read_text()
    base = json.loads(app[app.index("{"):app.rindex("}") + 1])
    codes = dict(base["keycodes"])
    codes["KC_TRNS"] = codes.get("KC_TRNS", codes["KC_TRANSPARENT"])
    kb = json.loads((ROOT / "fw/keyboards/soul-instant/keyboard.json").read_text())

    def code(name):
        m = re.fullmatch(r"MO\((\d)\)", name)
        if m:
            return base["moMin"] + int(m[1])
        if name not in codes:
            die(f"the program has no key called {name} (app/board.js)")
        return codes[name]
    keymap = [[code(c) for c in layer] for layer in kb["keymap"]]
    at = {c: i for i, c in reversed(list(enumerate(kb["keymap"][0])))}
    return {
        "name": kb["name"], "numKeys": kb["keyboard"]["num_keys"], "layout": kb["layout"]["keymap"], "defaultKeymap": keymap,
        "pairs": [[at["KC_A"], at["KC_D"]], [at["KC_W"], at["KC_S"]]], "generic": True, "instant": True, "stockSlot": None, "stockPid": None,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("bin", nargs="?", default=str(ROOT / "build/soul-instant/soul-instant.bin"))
    ap.add_argument("--version", help="default: the version bundled now")
    a = ap.parse_args()
    old = OUT.read_text() if OUT.exists() else ""
    now = re.search(r'version: "([\d.]+)"', old)
    version = a.version or (now[1] if now else "0.1.0")
    if not re.fullmatch(r"\d+(\.\d+){1,2}", version):
        die(f"{version} is not a version number")
    b = pathlib.Path(a.bin).read_bytes()
    length, crc = check(b)
    builds = dict(re.findall(r'"([0-9a-f]{8})": "([\d.]+)"', old))
    # One build for each version: an earlier try of this version is forgotten
    builds = {c: v for c, v in builds.items() if v != version}
    if f"{crc:08x}" in builds:
        die(f"this very build is already bundled as {builds[f'{crc:08x}']}")
    builds[f"{crc:08x}"] = version
    DIR.mkdir(parents=True, exist_ok=True)
    for f in DIR.glob("*.bin"):
        f.unlink()
    name = f"Soul-Instant-68-v{version}.bin"
    (DIR / name).write_bytes(b)
    nums = lambda v: [int(x) for x in v.split(".")]
    lines = ["// Generated by tools/bundle_instant.py: the Soul Instant 68 build this program carries. Do not edit.",
             "export const FIRMWARE_INSTANT = {",
             f'  version: "{version}", file: "firmware/soul-instant/{name}",',
             f'  size: {len(b)}, crc: "{crc:08x}", readerBuild: {reader_build(b)},',
             "};",
             "// Every bundled build, by the check number in its header",
             "export const INSTANT_BUILDS = {",
             *[f'  "{c}": "{v}",' for c, v in sorted(builds.items(), key=lambda x: nums(x[1]))],
             "};",
             "// Its picture and keymap (fw/keyboards/soul-instant/keyboard.json)",
             "export const INSTANT_BOARD = " + json.dumps(board(), separators=(",", ":")) + ";", ""]
    OUT.write_text("\n".join(lines))
    print(f"bundled {name}: {len(b)} bytes, check number {crc:08x}, readers' program {reader_build(b)}")


if __name__ == "__main__":
    main()
