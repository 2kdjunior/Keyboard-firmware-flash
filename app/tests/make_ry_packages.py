#!/usr/bin/env python3
"""Make pretend RongYuan maker update packages (ry_upgrade .zip / .exe / x1)
for the checks. Every byte is made up here: there is no vendor firmware in
them, and the ".exe" files are not programs (an MZ mark and filler).

    python3 -I app/tests/make_ry_packages.py OUT_DIR

Writes the files and OUT_DIR/manifest.json: what each one should give.
"""
import hashlib
import io
import json
import os
import struct
import sys
import zipfile
import zlib

X1_SKIP = 0xCB


def rng(seed):
    x = seed & 0xFFFFFFFF
    while True:
        x = (x * 1103515245 + 12345) & 0xFFFFFFFF
        yield x >> 16


def skewed(n, seed):
    """Bytes that compress like a program: few common values, some runs."""
    g = rng(seed)
    common = [0x00, 0x20, 0x08, 0x46, 0x68, 0x4B, 0xBD, 0xF0, 0x70, 0x47, 0x1C, 0x60]
    out = bytearray()
    while len(out) < n:
        r = next(g)
        if r % 97 == 0:
            out += b"\xff" * (300 + r % 200)          # erased runs: the 258-byte match code is used
        elif r % 3:
            out.append(common[r % len(common)])
        else:
            out.append(r & 0xFF)
    return bytes(out[:n])


def image(seed, app_len=0x1A000, sp_app=0x2000D510, reset_app=0x080054F9, header=b"AT32F405 8KMKB  ", trailer=700):
    """bootloader (0x5000) + header (0x200) + program + trailer, as RongYuan's packages decode to."""
    boot = bytearray(skewed(0x4000, seed) + b"\xff" * 0x1000)
    struct.pack_into("<IIII", boot, 0, 0x20004EB0, 0x080002C1, 0x08000301, 0x08000305)
    hdr = header + bytes(0x200 - len(header))
    app = bytearray(skewed(app_len, seed + 1))
    struct.pack_into("<IIII", app, 0, sp_app, reset_app, 0x08005501, 0x08005505)
    return bytes(boot) + hdr + bytes(app) + skewed(trailer, seed + 2)


def ry_slice(img):
    s = img[0x5000:] if img[0x5000:0x5004] == b"AT32" else img
    s = s[:0x23000]
    n = len(s)
    while n > 0x200 and s[n - 1] == 0xFF:
        n -= 1
    return s[:(n + 3) & ~3]


def deflate(data):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(data) + c.flush()


def deflate_unfinished(data, seed):
    """Like RongYuan's own x1: the stream stops before its last block ends
    (a compressor that was never told to finish)."""
    full = deflate(data + skewed(0x20000, seed))
    lo, hi = 1, len(full)
    while lo < hi:                       # the shortest piece that gives the whole image and a bit more
        mid = (lo + hi) // 2
        if len(zlib.decompressobj(-15).decompress(full[:mid])) > len(data) + 0x400:
            hi = mid
        else:
            lo = mid + 1
    s = full[:lo]
    d = zlib.decompressobj(-15)
    out = d.decompress(s)
    assert not d.eof and len(data) < len(out) <= 0x40000, "the unfinished stream must cover the whole image and fit the chip"
    return s, out


def x1(stream, seed):
    assert stream[0] & 0xFE == 0xEC, "RongYuan's streams start with EC/ED"
    g = rng(seed)
    junk = bytes(next(g) & 0xFF for _ in range(X1_SKIP - 1))
    return stream[:1] + junk + stream[1:]


def zip_of(members, method=zipfile.ZIP_DEFLATED):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", method) as z:
        for name, data in members:
            z.writestr(name, data)
    return b.getvalue()


def fake_exe(size, seed, inside=b"", at=None, text=b""):
    g = rng(seed)
    body = bytearray(next(g) & 0xFF for _ in range(size))
    body[0:2] = b"MZ"
    if text:
        body[0x400:0x400 + len(text)] = text
    if inside:
        at = at if at is not None else size // 2
        body[at:at + len(inside)] = inside
    return bytes(body)


def main():
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    manifest = []
    sha = lambda b: hashlib.sha256(b).hexdigest()

    def put(name, data, **expect):
        with open(os.path.join(out_dir, name), "wb") as f:
            f.write(data)
        manifest.append({"file": name, **expect})

    img = image(2949)
    img_b = image(2270)
    stream = deflate(img)
    cut_stream, cut_out = deflate_unfinished(img, 77)
    x1_done, x1_cut = x1(stream, 5), x1(cut_stream, 6)
    tool = json.dumps({"upgrade_methods": ["usb"], "dev_info": {"id": -1, "merge_upgrade": True}}).encode()
    support = json.dumps({"support": [{"vid": "3151", "pid": "502a", "usage_page": "ff01", "method": ["RY5088"]}]}).encode()
    bundle = "ID_2949_RY5088_TEST_M1V5 TMR_RY1033_KB_V408_20260101"
    good = {"ok": True, "dev": 2949, "slice_sha256": sha(ry_slice(img))}
    cut = {"ok": True, "dev": 2949, "image_sha256": sha(cut_out)}

    # 1. The maker's zip, as support sends it: folder named for the model, x1 that never ends (like the real one)
    put(bundle + ".zip", zip_of([(f"{bundle}/ry_upgrade.exe", fake_exe(4096, 1)), (f"{bundle}/resources/x1", x1_cut),
                                  (f"{bundle}/resources/tool_config.json", tool), (f"{bundle}/resources/support_config.json", support)]),
        **cut, matched_by="the package's name", version="v408", other_dev=2270)
    # 2. The updater program with the firmware inside it (and its bundle name)
    put("ry_upgrade.exe", fake_exe(1 << 20, 2, inside=x1_done, at=600001, text=(bundle + "_x").encode()),
        **good, matched_by="the package's name", version="v408")
    # 3. A bare x1 that names no model: decodes, but can't be matched
    os.makedirs(os.path.join(out_dir, "bare"), exist_ok=True)
    put("bare/x1", x1_cut, **cut, match_error="does not say", py_error="does not say")
    # 4. Epomaker-style name, firmwareFile.bin inside (stored)
    put("TH80SE_tri_V502_ID_2949_upgrade_tool.zip", zip_of([("firmwareFile.bin", img)], zipfile.ZIP_STORED),
        **good, matched_by="the package's name", version="v502")
    # 5. RongYuan's server form (raw DEFLATE, EC BD ...) under a name with no model: matched by the published checksum
    put("fw_raw.bin", stream, **good, published=sha(img), matched_by="the published checksum")
    # 6. Another model's package
    put("ID_2270_RY5088_X68HE_V101.zip", zip_of([("resources/x1", x1(deflate(img_b), 8))]),
        ok=True, dev=2949, slice_sha256=sha(ry_slice(img_b)), match_error="for model 2270", py_error="for model 2270")
    # 7. A YiChip board's package
    put("ID_2949_YC3121_TEST_V101.zip", zip_of([("resources/x1", x1_done)]), **good, match_error="different chip", py_error="different chip")
    # 8. The wireless receiver's firmware
    put("ID_2949_RY5088_DONGLE.zip", zip_of([("resources/x1", x1(deflate(image(5, header=b"AT32F405 8K-DGKB")), 9))]),
        ok=False, dev=2949, error="wireless receiver", py_error="wireless receiver")
    # 9. A program that starts outside the updater's area
    put("ID_2949_RY5088_BADVEC.zip", zip_of([("resources/x1", x1(deflate(image(6, reset_app=0x08030001)), 10))]),
        ok=False, dev=2949, error="does not start like", py_error="does not start like")
    # 10. Something that inflates to far more than a chip (8 MB of zeros)
    put("ID_2949_RY5088_BIG.zip", zip_of([("resources/x1", x1(deflate(b"\x00" * (8 << 20)), 11))]),
        ok=False, dev=2949, error="No keyboard firmware", py_error="no keyboard firmware")
    # 11. Two different keyboard firmwares in one package
    put("ID_2949_RY5088_TWO.zip", zip_of([("resources/x1", x1_done), ("resources/x2", x1(deflate(img_b), 12))]),
        ok=False, dev=2949, error="more than one keyboard firmware", py_error="more than one keyboard firmware")
    # 12. A password-locked member (flag bit 0 set; the data is not real)
    z = bytearray(zip_of([("resources/x1", b"\x00" * 64)], zipfile.ZIP_STORED))
    for sig, off in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):
        i = z.find(sig)
        struct.pack_into("<H", z, i + off, struct.unpack_from("<H", z, i + off)[0] | 1)
    put("ID_2949_RY5088_LOCKED.zip", bytes(z), ok=False, dev=2949, error="locked", py_error="locked")
    # 13. A damaged download (one byte of the x1 changed: its CRC-32 no longer fits)
    z = bytearray(zip_of([("resources/x1", x1_done)], zipfile.ZIP_STORED))
    z[z.find(b"resources/x1") + 12 + 5000] ^= 0x40
    put("ID_2949_RY5088_DAMAGED.zip", bytes(z), ok=False, dev=2949, error="damaged", py_error="damaged")
    # 14. No model in any name, but tool_config.json names it
    put("package.zip", zip_of([("resources/x1", x1_done), ("resources/tool_config.json", json.dumps({"dev_info": {"id": 2949}}).encode())]),
        **good, matched_by="the package's settings file")
    # 15. Soul's own saved copy (already the part from 0x08005000)
    put("RongYuan-2949-stock-v408.bin", ry_slice(img), **good, matched_by="the package's name", version="v408")
    # 16. A self-extracting program: a ZIP glued on the end of an MZ file
    put("ry_upgrade_sfx.exe", fake_exe(8192, 3) + zip_of([(f"{bundle}/resources/x1", x1_done)]), **good, matched_by="the package's name")
    # 17. Not a package at all
    put("notes.txt", b"hello " * 4000, ok=False, dev=2949, error="No keyboard firmware", py_error="no keyboard firmware")

    with open(os.path.join(out_dir, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print(f"{len(manifest)} packages in {out_dir}")


if __name__ == "__main__":
    main()
