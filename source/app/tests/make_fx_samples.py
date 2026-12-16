#!/usr/bin/env python3
"""Make pretend maker updaters for the firmware finder checks
(app/fwextract.mjs, tools/fw_extract.py). Every byte is made up here: no
vendor firmware is in them, and the .exe files are only the shape of a
Windows program (headers, sections, resources), with no code to run.

    python3 -I app/tests/make_fx_samples.py OUT_DIR

Writes the files and OUT_DIR/manifest.json: what each one should give.
"""
import gzip
import io
import json
import os
import struct
import sys
import zipfile
import zlib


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
            out += b"\xff" * (300 + r % 200)
        elif r % 3:
            out.append(common[r % len(common)])
        else:
            out.append(r & 0xFF)
    return bytes(out[:n])


def noise(n, seed):
    """Bytes that look random (an encrypted file)."""
    out = bytearray()
    x = seed
    while len(out) < n:
        x = (x * 6364136223846793005 + 1442695040888963407) & 0xFFFFFFFFFFFFFFFF
        out += (x >> 32).to_bytes(4, "little")
    return bytes(out[:n])


# AT32F405 addresses a stock program uses (STM32F4-style map, chip ID at
# 0x1FFFF7E0, high-speed USB at 0x40040000): as app/tests/casefree_check.mjs
AT32F405 = [0x40023800, 0x40023C00, 0x40020000, 0x40020800, 0x40012000, 0x40012300, 0x40040000, 0x40026400, 0x40013C00, 0x1FFFF7E0, 0x1FFFF7E8]
USB_DESC = lambda vid, pid: bytes([0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40]) + struct.pack("<HHH", vid, pid, 0x0100) + bytes([1, 2, 3, 1])


def program(base, length=0x8000, sp=0x20018000, consts=AT32F405, usb=None, text=b"", seed=1):
    """A program laid out as a compiler does: vector table, handlers, code
    (no-ops), a literal pool with the addresses it uses, a USB descriptor."""
    a = bytearray(length)
    for i in range(0x200, length, 2):
        a[i:i + 2] = b"\x00\xbf"
    h = base + 0x201
    struct.pack_into("<II", a, 0, sp, base + 0x211)
    for i in range(2, 64):
        if not 7 <= i <= 10:
            struct.pack_into("<I", a, i * 4, 0 if i == 13 else h)
    a[0x200:0x202] = b"\x10\xb5"
    a[0x210:0x212] = b"\x10\xb5"
    for i, c in enumerate(consts):
        struct.pack_into("<I", a, 0x400 + i * 4, c)
    if usb:
        a[0x500:0x512] = USB_DESC(*usb)
    if text:
        a[0x600:0x600 + len(text)] = text
    a[0x1000:0x1000 + 0x800] = skewed(0x800, seed)
    return bytes(a)


def madlions_file(image, normal, boot, ver=(1, 3)):
    s = sum(image) & 0xFFFFFFFF
    return struct.pack(">HHHHBBI", 0x373B, normal, 0x373B, boot, ver[0], ver[1], len(image)) + image + struct.pack(">I", (0x55555555 - s) & 0xFFFFFFFF)


def ry_image(seed):
    """bootloader (0x5000) + "AT32F405 8KMKB" header + program + trailer (app/tests/make_ry_packages.py)."""
    boot = bytearray(skewed(0x4000, seed) + b"\xff" * 0x1000)
    struct.pack_into("<IIII", boot, 0, 0x20004EB0, 0x080002C1, 0x08000301, 0x08000305)
    hdr = b"AT32F405 8KMKB  " + bytes(0x200 - 16)
    app = bytearray(skewed(0x1A000, seed + 1))
    struct.pack_into("<IIII", app, 0, 0x2000D510, 0x080054F9, 0x08005501, 0x08005505)
    return bytes(boot) + hdr + bytes(app) + skewed(700, seed + 2)


def deflate(data):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(data) + c.flush()


def x1_of(data, seed):
    s = deflate(data)
    assert s[0] & 0xFE == 0xEC, "RongYuan's streams start with EC/ED"
    g = rng(seed)
    return s[:1] + bytes(next(g) & 0xFF for _ in range(0xCB - 1)) + s[1:]


def zip_of(members, method=zipfile.ZIP_DEFLATED):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", method) as z:
        for name, data in members:
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0)), data, compress_type=method)
    return b.getvalue()


def intel_hex(img, base, width=16, sep=b"\r\n"):
    lines = []
    upper = None
    for o in range(0, len(img), width):
        a = base + o
        if a >> 16 != upper:
            upper = a >> 16
            rec = bytes([2, 0, 0, 4, upper >> 8, upper & 255])
            lines.append(rec)
        chunk = img[o:o + width]
        lines.append(bytes([len(chunk), (a >> 8) & 255, a & 255, 0]) + chunk)
    lines.append(bytes([0, 0, 0, 1]))
    return sep.join(b":" + (r + bytes([(-sum(r)) & 255])).hex().upper().encode() for r in lines) + sep


def srec(img, base, header=b"FW V2.4.1"):
    def rec(t, body):
        x = bytes([len(body) + 1]) + body
        return b"S%d" % t + (x + bytes([(~sum(x)) & 255])).hex().upper().encode()
    out = [rec(0, b"\0\0" + header)]
    for o in range(0, len(img), 32):
        out.append(rec(3, struct.pack(">I", base + o) + img[o:o + 32]))
    out.append(rec(7, struct.pack(">I", base)))
    return b"\n".join(out) + b"\n"


def uf2(img, base, family):
    blocks = []
    n = (len(img) + 255) // 256
    for i in range(n):
        data = img[i * 256:(i + 1) * 256].ljust(476, b"\0")
        blocks.append(struct.pack("<IIIIIIII", 0x0A324655, 0x9E5D5157, 0x2000, base + i * 256, 256, i, n, family) + data + struct.pack("<I", 0x0AB16F30))
    return b"".join(blocks)


def dfu_suffix(img, vid, pid):
    body = img + struct.pack("<HHHH", 0xFFFF, pid, vid, 0x0100) + b"UFD" + bytes([16])
    return body + struct.pack("<I", (~zlib.crc32(body)) & 0xFFFFFFFF)


def resources(rva, entries):
    """A .rsrc section: entries = [(type, name, data)] (int ids or str names); language 0x409."""
    types = {}
    for t, n, d in entries:
        types.setdefault(t, []).append((n, d))
    tlist = sorted(types.items(), key=lambda kv: (isinstance(kv[0], int), kv[0] if isinstance(kv[0], int) else 0, str(kv[0])))
    dirs, strings, datas = bytearray(), bytearray(), bytearray()
    # sizes first
    root_size = 16 + 8 * len(tlist)
    type_dirs = []
    off = root_size
    for t, names in tlist:
        type_dirs.append(off)
        off += 16 + 8 * len(names)
    name_dirs = []
    for t, names in tlist:
        for _ in names:
            name_dirs.append(off)
            off += 16 + 8
    data_entries = off
    nent = len(name_dirs)
    off += 16 * nent
    str_base = off
    str_offs = {}
    for t, names in tlist:
        for s in [t] + [n for n, _ in names]:
            if isinstance(s, str) and s not in str_offs:
                str_offs[s] = str_base + len(strings)
                strings += struct.pack("<H", len(s)) + s.encode("utf-16-le")
    off = str_base + len(strings)
    off = (off + 15) & ~15
    data_base = off

    def dirhdr(named, ids):
        return struct.pack("<IIHHHH", 0, 0, 4, 0, named, ids)

    def ident(x):
        return (0x80000000 | str_offs[x]) if isinstance(x, str) else x
    out = bytearray()
    out += dirhdr(sum(isinstance(t, str) for t, _ in tlist), sum(isinstance(t, int) for t, _ in tlist))
    for (t, names), td in zip(tlist, type_dirs):
        out += struct.pack("<II", ident(t), 0x80000000 | td)
    k = 0
    blobs = []
    for t, names in tlist:
        out += dirhdr(sum(isinstance(n, str) for n, _ in names), sum(isinstance(n, int) for n, _ in names))
        for n, _ in names:
            out += struct.pack("<II", ident(n), 0x80000000 | name_dirs[k])
            k += 1
    k = 0
    for t, names in tlist:
        for n, d in names:
            out += dirhdr(0, 1) + struct.pack("<II", 0x409, data_entries + 16 * k)
            blobs.append(d)
            k += 1
    pos = data_base
    entries_b = bytearray()
    data_b = bytearray()
    for d in blobs:
        entries_b += struct.pack("<IIII", rva + pos + len(data_b), len(d), 0, 0)
        data_b += d + bytes((-len(d)) % 16)
    out += entries_b
    assert len(out) == str_base
    out += strings
    out += bytes(data_base - len(out))
    out += data_b
    return bytes(out)


def pe(sections, rsrc=None, overlay=b"", cert=None):
    """A Windows program's shape: DOS header, PE32 headers, sections, an
    optional .rsrc, data glued on the end, an optional certificate table.
    The .text section holds only filler (no code)."""
    secs = list(sections)
    nsec = len(secs) + (1 if rsrc is not None else 0)
    hdr_size = (0x80 + 4 + 20 + 0xE0 + 40 * nsec + 0x1FF) & ~0x1FF
    va, raw = 0x1000, hdr_size
    table, body = [], bytearray()
    rsrc_dir = (0, 0)
    for name, data in secs + ([(".rsrc", None)] if rsrc is not None else []):
        if data is None:
            data = resources(va, rsrc)
            rsrc_dir = (va, len(data))
        rsize = (len(data) + 0x1FF) & ~0x1FF
        table.append(struct.pack("<8sIIIIIIHHI", name.encode(), len(data), va, rsize, raw, 0, 0, 0, 0, 0x40000040))
        body += data + bytes(rsize - len(data))
        va += (len(data) + 0xFFF) & ~0xFFF
        raw += rsize
    dos = bytearray(0x80)
    dos[0:2] = b"MZ"
    struct.pack_into("<I", dos, 0x3C, 0x80)
    dos[0x40:0x40 + 39] = b"This program cannot be run in DOS mode."
    fh = struct.pack("<HHIIIHH", 0x14C, nsec, 0, 0, 0, 0xE0, 0x102)
    opt = bytearray(0xE0)
    struct.pack_into("<H", opt, 0, 0x10B)
    struct.pack_into("<I", opt, 32, 0x1000)  # section alignment
    struct.pack_into("<I", opt, 36, 0x200)   # file alignment
    struct.pack_into("<I", opt, 56, va)
    struct.pack_into("<I", opt, 60, hdr_size)
    struct.pack_into("<I", opt, 92, 16)
    struct.pack_into("<II", opt, 96 + 2 * 8, *rsrc_dir)
    head = bytes(dos) + b"PE\0\0" + fh + bytes(opt) + b"".join(table)
    out = bytearray(head + bytes(hdr_size - len(head)) + bytes(body) + overlay)
    if cert is not None:
        struct.pack_into("<II", out, 0x80 + 4 + 20 + 96 + 4 * 8, len(out), len(cert))
        out += cert
    return bytes(out)


def main():
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    man = {}

    def put(name, data, **expect):
        with open(os.path.join(out_dir, name), "wb") as f:
            f.write(data)
        man[name] = expect

    filler = lambda n, s: skewed(n, s)

    # 1. A MadLions updater: a program with a zip glued on its end, holding
    #    the MAD68 R stock file (373B:10A7, update mode 204E), version 1.03
    ml_img = program(0x08010000, 0x9000, usb=(0x373B, 0x10A7), seed=3)
    ml = madlions_file(ml_img, 0x10A7, 0x204E)
    put("MAD68R_Updater.exe", pe([(".text", filler(0x3000, 5)), (".data", filler(0x800, 6))], overlay=zip_of([("readme.txt", b"MadLions updater"), ("firmware/MAD68R.bin", ml)])),
        images=[dict(kind="madlions", base=0x08010000, usb=["373B:10A7", "373B:204E"], versions=["1.03"], whereEnds="firmware/MAD68R.bin", stock="madlions:10A7")])

    # 2. Intel HEX as text in a program's data (C strings), for 0x08004000
    hx_img = program(0x08004000, 0x2000, consts=[0x40021000, 0x40022000, 0x40010800, 0x40010C00, 0x40005C00], usb=(0x0483, 0x5750), text=b"Firmware V3.2", seed=7)
    hx = intel_hex(hx_img, 0x08004000)
    put("hex_in_exe.exe", pe([(".text", filler(0x2000, 8)), (".rdata", filler(0x300, 9) + b"\0" + hx + b"\0" + filler(0x200, 10))]),
        images=[dict(kind="hex", base=0x08004000, usb=["0483:5750"], versions=["3.2"], whereHas="Intel HEX text at")])

    # 3. RongYuan: x1 inside a zip whose name has the model number
    ry = ry_image(21)
    put("ID_2949_RY5088_AKKO_M1V5_TMR_V407.zip", zip_of([("ry_upgrade/resources/x1", x1_of(ry, 22)), ("ry_upgrade/ry_upgrade.exe", b"MZ" + filler(0x400, 23))]),
        images=[dict(kind="rongyuan", base=0x08000000, size=len(ry), whereHas="x1 payload at 0x0", stock="rongyuan:2949")])

    # 4. Electron app.asar with a firmware file, a hex and some web files
    asar_fw = program(0x08010000, 0x6000, usb=(0x1234, 0x5678), text=b"build V2.1.0 (keyboard)", seed=11)
    files = [("package.json", b'{"name":"updater"}'), ("index.js", b"console.log('updater');\n" * 20), ("resources/fw/keyboard.bin", asar_fw)]
    tree, blob, off = {}, bytearray(), 0
    for path, data in files:
        node = tree
        parts = path.split("/")
        for p in parts[:-1]:
            node = node.setdefault(p, {"files": {}})["files"]
        node[parts[-1]] = {"size": len(data), "offset": str(off)}
        blob += data
        off += len(data)
    js = json.dumps({"files": tree}).encode()
    jpad = js + bytes((-len(js)) % 4)
    pickle = struct.pack("<II", 4 + len(jpad), len(js)) + jpad
    asar = struct.pack("<II", 4, len(pickle)) + pickle + bytes(blob)
    put("app.asar", asar, images=[dict(kind="plain", base=0x08010000, usb=["1234:5678"], versions=["2.1.0"], whereEnds="resources/fw/keyboard.bin")])

    # 5. A program with resources: an RCDATA firmware, an icon, and an
    #    encrypted blob under its own type name; signed (certificate table)
    rc_fw = program(0x08000000, 0x4000, usb=(0x3434, 0x0B60), seed=13)
    enc = noise(0x18000, 99)
    put("rsrc_updater.exe", pe([(".text", filler(0x2000, 14))], rsrc=[(10, 101, rc_fw), (3, 1, b"\x28" + bytes(0x127)), ("FWENC", "KEYBOARD", enc)], cert=bytes(8) + noise(0x200, 5)),
        images=[dict(kind="plain", base=0x08000000, usb=["3434:0B60"], whereEnds="resource RCDATA/#101")],
        unreadable=["resource FWENC/KEYBOARD"], notes=["signed-exe"])

    # 6. UF2 (STM32F401 family)
    uf_img = program(0x08008000, 0x3000, consts=[0x40023800, 0x40023C00, 0x40020000], seed=17)
    put("board.uf2", uf2(uf_img, 0x08008000, 0x57755A57), images=[dict(kind="uf2", base=0x08008000)])

    # 7. An encrypted firmware in a zip: reported as unreadable, nothing else
    put("encrypted_update.zip", zip_of([("update.bin", noise(0x20000, 7))]), images=[], unreadable=["update.bin"])

    # 8. Zip bombs: one honest (80 MB of zeros), one that lies about its size
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        zi = zipfile.ZipInfo("big.bin", date_time=(2026, 1, 1, 0, 0, 0))
        zi.compress_type = zipfile.ZIP_DEFLATED
        with z.open(zi, "w", force_zip64=False) as f:
            chunk = bytes(1 << 20)
            for _ in range(80):
                f.write(chunk)
    put("bomb.zip", b.getvalue(), images=[], refused=[["big.bin", "too-big"]])
    lie = bytearray(zip_of([("small.bin", bytes(2 << 20))]))
    for sig, at in ((b"PK\x03\x04", 22), (b"PK\x01\x02", 24)):
        p = lie.find(sig)
        struct.pack_into("<I", lie, p + at, 4096)
    put("bomb_lie.zip", bytes(lie), images=[], refused=[["small.bin", "bomb"]])
    # nested 7 deep: refused as too deep
    deep = zip_of([("fw.bin", rc_fw)])
    for i in range(7):
        deep = zip_of([("level%d.zip" % i, deep)])
    put("deep.zip", deep, images=[], refused=[["level1.zip", "too-deep"]])

    # 9. gzip'd S-record text and a zlib-packed Bytech file inside a program
    sr_img = program(0x08008000, 0x2800, consts=[0x40023800, 0x40020000], seed=19)
    gz = gzip.compress(srec(sr_img, 0x08008000), mtime=0)
    gz = gz[:3] + bytes([8]) + gz[4:10] + b"fw.s19\0" + gz[10:]
    by = bytearray(skewed(0x28000, 31))
    tag = b"KB\x11\xa1\xb2\xc3\x2e\x37"
    by[0:8] = tag
    struct.pack_into("<HH", by, 8, 0x372E, 0x103E)
    by[0x3FF8:0x4000] = tag
    by[0x4000:0x4008] = tag
    for o in range(8, len(by) - 1):      # the tag only where it belongs
        if by[o:o + 2] == b"KB" and o not in (0x3FF8, 0x4000):
            by[o] = 0x4A
    struct.pack_into("<IIII", by, 0x8000, 0x20010000, 0x08010201, 0x08010301, 0x08010305)
    trailer = 0x27FF0
    by = by[:trailer] + tag
    zb = zlib.compress(bytes(by), 9)
    put("pack_in_exe.exe", pe([(".text", filler(0x1800, 32)), (".data", filler(0x100, 33) + gz + filler(0x100, 34) + zb + filler(0x80, 35))]),
        images=[dict(kind="srec", base=0x08008000, versions=["2.4.1"], whereHas="gzip stream at"), dict(kind="bytech", base=0x08008000, usb=["372E:103E"], whereHas="zlib stream at")])

    # 10. A DFU file (suffix with Keychron's IDs) and a NuPhy-style image
    put("q6.dfu", dfu_suffix(program(0x08000000, 0x2000, seed=37), 0x3434, 0x0B60), images=[dict(kind="dfu", base=0x08000000, usb=["3434:0B60"])])
    nu = bytearray(program(0x08005000, 0x1C000, seed=41))
    nu[0x1B000:0x1B008] = bytes([0xF5, 0x19, 0x20, 0x61, 0x10, 0x01, 0xF5, 0x08])
    put("air75he.bin", bytes(nu), images=[dict(kind="nuphy", base=0x08005000, usb=["19F5:6120"])])

    # 11. A RISC-V (WCH-style) program, and a 7-Zip file
    rv = bytearray(skewed(0x3000, 43))
    struct.pack_into("<I", rv, 0, 0x0400006F)
    for i in range(1, 64):
        struct.pack_into("<I", rv, i * 4, 0x00000013)
    put("wch.bin", bytes(rv), images=[dict(kind="riscv", base=0)])
    put("tools.7z", b"7z\xbc\xaf\x27\x1c" + filler(0x400, 44), images=[], refused=[["tools.7z", "other:7-Zip"]])

    with open(os.path.join(out_dir, "manifest.json"), "w") as f:
        json.dump(man, f, indent=1)


if __name__ == "__main__":
    main()
