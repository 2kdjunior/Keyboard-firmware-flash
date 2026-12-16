#!/usr/bin/env python3
"""Read a RongYuan keyboard maker's offline update package (ry_upgrade .zip,
ry_upgrade.exe or its resources/x1 file) as bytes, and get the stock keyboard
firmware out of it. The Python twin of app/rypackage.mjs, used by
app/tests/casefree_check.mjs to check the page's reader.

Nothing in the package is ever run. Run it isolated, on a file in its own
folder:

    python3 -I tools/ry_package.py [--dev-id N] [--out SLICE.bin] [--json] FILE

The payload is compressed, not encrypted (echtzeit-solutions/
monsgeek-akko-linux, UPGRADE_DUMMY.md): x1 = raw DEFLATE with 202 junk bytes
after its first byte, stream = data[:1] + data[0xCB:]. It decodes to
bootloader (0x5000) + "AT32F405 8KMKB" header + program from 0x5200 + a
trailer. --out writes only the part from 0x08005000 (what RongYuan's updater
takes); the bootloader is never written anywhere.

Only the standard library. Exit code 0 = a keyboard firmware was found (and,
with --dev-id, matched); 1 = refused (the reason is printed).
"""
import argparse
import hashlib
import io
import json
import re
import struct
import sys
import zipfile
import zlib

X1_SKIP = 0xCB
MAX_FILE = 64 << 20
MAX_IMAGE = 0x40000
MAX_ENTRY = 64 << 20
CHIP_ID = b"AT32F405 8KMKB"
DONGLE = b"AT32F405 8K-DGKB"
RY_BASE, RY_APP, RY_END = 0x08005000, 0x08005200, 0x08028000
TAGS = {"ry5088": "ry5088", "ry5008": "ry5088", "yc3121": "yc3121", "yc3123": "yc3123", "yc500": "yc500",
        "ry6602": "ry6602", "ry6609": "ry6609", "pan1086": "pan1086"}


class Refused(Exception):
    pass


def le32(b, o):
    return struct.unpack_from("<I", b, o)[0]


# ---------------------------------------------------------------- decoding
def inflate(stream, cap=MAX_IMAGE, stop_at=None):
    """Raw DEFLATE. Returns (out, cut): cut = the data ended before the last
    block did (zlib's decompressobj gives what it decoded, as RongYuan's x1
    needs). Raises zlib.error or Refused('too big')."""
    d = zlib.decompressobj(-15)
    want = stop_at if stop_at is not None else cap + 1
    out = d.decompress(stream, want)
    if stop_at is not None:
        return out, False
    if len(out) > cap:
        raise Refused("too big")
    if d.eof:
        return out, False
    if d.unconsumed_tail:
        raise Refused("too big")
    return out, True


def quick_dynamic(d, at, rest):
    """Cheap first look at a dynamic block header: complete code-length code."""
    pos, buf, cnt = 0, 0, 0

    def bits(need):
        nonlocal pos, buf, cnt
        while cnt < need:
            i = at if pos == 0 else rest + pos - 1
            buf |= (d[i] if i < len(d) else 0) << cnt
            pos += 1
            cnt += 8
        v = buf & ((1 << need) - 1)
        buf >>= need
        cnt -= need
        return v

    if bits(3) >> 1 != 2:
        return False
    nlen, ndist, ncode = bits(5) + 257, bits(5) + 1, bits(4) + 4
    if nlen > 286 or ndist > 30:
        return False
    kraft = anyc = 0
    for _ in range(ncode):
        n = bits(3)
        if n:
            kraft += 1 << (7 - n)
            anyc += 1
    return anyc > 0 and kraft == 128


def looks_like_start(b):
    if len(b) < 8:
        return False
    if b[:4] == b"AT32":
        return True
    sp, reset = struct.unpack_from("<II", b, 0)
    return 0x20000000 <= sp <= 0x20018000 and reset & 1 and 0x08000000 <= reset < 0x08005000


def scan_blob(data):
    """Every compressed image in data, as x1 (with the junk) or plain."""
    found = []

    def try_at(at, form):
        rest = at + X1_SKIP if form == "x1" else at + 1
        if rest + 16 >= len(data) or not quick_dynamic(data, at, rest):
            return
        stream = data[at:at + 1] + data[rest:]
        try:
            head, _ = inflate(stream[:8192], stop_at=8)
            if not looks_like_start(head):
                return
            out, cut = inflate(stream)
        except (zlib.error, Refused):
            return
        found.append({"at": at, "form": form, "out": out, "cut": cut})

    for first in (0xEC, 0xED):
        at = data.find(bytes([first]))
        while at >= 0:
            try_at(at, "x1")
            try_at(at, "raw")
            at = data.find(bytes([first]), at + 1)
    found.sort(key=lambda f: (f["at"], f["form"] != "x1"))
    if not found:
        for at in range(len(data)):
            b = data[at]
            if b & 6 == 4 and b & 0xFE != 0xEC:
                try_at(at, "x1")
                try_at(at, "raw")
    return found


# ---------------------------------------------------------------- names
def name_hints(name):
    h = {"ids": [], "tags": [], "version": None}
    for m in re.finditer(r"(?:^|[^A-Za-z0-9])ID[_ -]?(\d{2,5})(?:[_ -]([A-Za-z]{2,3}\d{3,4}))?(?=$|[^0-9])", name or "", re.I):
        h["ids"].append(int(m.group(1)))
        if m.group(2) and m.group(2).lower() in TAGS:
            h["tags"].append(TAGS[m.group(2).lower()])
    for m in re.finditer(r"RongYuan-(\d{2,5})-stock", name or ""):
        h["ids"].append(int(m.group(1)))
    v = re.search(r"(?:^|[_ -])[Vv](\d{3})(?=$|[_ .-])", name or "")
    if v:
        h["version"] = "v" + v.group(1)
    return h


def blob_hints(b):
    h = {"ids": [], "tags": [], "version": None}
    text = b.decode("latin1")
    for m in re.finditer(r"ID_(\d{2,5})_(RY5088|RY5008|YC3121|YC3123|YC500|RY6602|RY6609|PAN1086)_[ -~]{0,80}", text, re.I):
        h["ids"].append(int(m.group(1)))
        h["tags"].append(TAGS[m.group(2).lower()])
        v = re.search(r"_V(\d{3})(?=_|$)", m.group(0), re.I)
        if v and not h["version"]:
            h["version"] = "v" + v.group(1)
    return h


# ---------------------------------------------------------------- checks
def vec_ok(b, o, lo, hi):
    sp = le32(b, o)
    if sp < 0x20000000 or sp > 0x20018000 or sp & 3:
        return False
    for k in (1, 2, 3):
        v = le32(b, o + 4 * k)
        if not (v & 1) or v < lo or v >= hi:
            return False
    return True


def ry_slice(b):
    """The part RongYuan's updater writes from 0x08005000 (app/casefree.mjs rySlice)."""
    if len(b) >= 0x5200 and b[0x5000:0x5000 + len(CHIP_ID)] == CHIP_ID:
        s, whole = b[0x5000:], True
    elif b[:len(CHIP_ID)] == CHIP_ID:
        s, whole = b, False
    else:
        raise Refused('not a RongYuan keyboard firmware image (no "AT32F405 8KMKB" header)')
    if len(s) > RY_END - RY_BASE:
        tail = s[RY_END - RY_BASE:]
        if not whole and any(x != 0xFF for x in tail):
            raise Refused("bigger than the area RongYuan's updater erases")
        s = s[:RY_END - RY_BASE]
    n = len(s)
    while n > 0x200 and s[n - 1] == 0xFF:
        n -= 1
    s = s[:(n + 3) & ~3]
    sp, reset = struct.unpack_from("<II", s, 0x200)
    if sp < 0x20000000 or sp > 0x20020000 or not (reset & 1) or reset < RY_APP or reset >= RY_END:
        raise Refused("does not start like a keyboard program")
    return s


def check_image(img):
    if len(img) > MAX_IMAGE:
        raise Refused("bigger than the whole chip")
    at = 0x5000 if len(img) >= 0x5400 and img[0x5000:0x5004] == b"AT32" else 0 if img[:4] == b"AT32" else -1
    if at >= 0 and img[at:at + len(DONGLE)] == DONGLE:
        raise Refused("the wireless receiver's firmware, not the keyboard's")
    if at < 0 or img[at:at + len(CHIP_ID)] != CHIP_ID:
        raise Refused("not a RongYuan keyboard firmware on an Artery AT32F405")
    if at == 0x5000 and not vec_ok(img, 0, 0x08000000, 0x08005000):
        raise Refused("the bootloader part does not look like an AT32F405 bootloader")
    if len(img) < at + 0x400 or not vec_ok(img, at + 0x200, 0x08005200, 0x08028000):
        raise Refused("the keyboard program does not start like an AT32F405 program")
    return ry_slice(img), at == 0x5000


# ---------------------------------------------------------------- reading
def read_package(data, file_name=""):
    if len(data) > MAX_FILE:
        raise Refused("too big to be an update package")
    if len(data) < 16:
        raise Refused("empty or cut short")
    hints = {"ids": [], "tags": [], "version": None, "tool_ids": []}

    def add(h):
        hints["ids"] += h["ids"]
        hints["tags"] += h["tags"]
        hints["version"] = hints["version"] or h["version"]

    add(name_hints(re.split(r"[\\/]", file_name)[-1]))
    images, flags = [], {"locked": False, "dongle": False, "damaged": False}

    def take(out, fmt):
        if out[0x5000:0x5000 + len(DONGLE)] == DONGLE or out[:len(DONGLE)] == DONGLE:
            flags["dongle"] = True
            return
        images.append({"out": out, "format": fmt})

    def from_blob(d, fmt):
        for f in scan_blob(d):
            take(f["out"], f"{fmt}, x1 payload" if f["form"] == "x1" else f"{fmt}, compressed payload")

    def is_zip(d):
        return d[:4] == b"PK\x03\x04"

    def is_exe(d):
        return d[:2] == b"MZ"

    def walk(d, depth, where):
        before = len(images)
        zf = None
        if is_zip(d) or is_exe(d):
            try:
                zf = zipfile.ZipFile(io.BytesIO(d))
            except (zipfile.BadZipFile, ValueError, OSError):
                zf = None
        if zf is not None:
            for info in zf.infolist():
                add(name_hints(info.filename))
                base = info.filename.split("/")[-1]
                if not base:
                    continue
                kind = ("x1" if re.fullmatch(r"x\d+(\.dat)?", base, re.I) else "image" if re.fullmatch(r"firmwareFile\.bin", base, re.I)
                        else "bin" if base.lower().endswith(".bin") else "exe" if base.lower().endswith(".exe")
                        else "zip" if base.lower().endswith(".zip") else "tool" if base.lower() == "tool_config.json" else None)
                if not kind:
                    continue
                if info.flag_bits & 1:
                    flags["locked"] = True
                    continue
                cap = 1 << 16 if kind == "tool" else MAX_ENTRY if kind in ("exe", "zip") else 4 << 20
                if info.file_size > cap or info.compress_type not in (0, 8):
                    continue
                try:
                    with zf.open(info) as f:
                        member = f.read(cap + 1)
                except (zipfile.BadZipFile, zlib.error, OSError, EOFError):
                    flags["damaged"] = True
                    continue
                if len(member) > cap:
                    continue
                if kind == "tool":
                    try:
                        j = json.loads(member.decode("utf-8"))
                        i = (j.get("dev_info") or {}).get("id", j.get("id")) if isinstance(j, dict) else None
                        if isinstance(i, int) and not isinstance(i, bool) and i > 0:
                            hints["tool_ids"].append(i)
                    except (ValueError, UnicodeDecodeError):
                        pass
                elif kind == "zip":
                    if depth < 2:
                        walk(member, depth + 1, f"{where} > {base}")
                elif kind == "exe":
                    add(blob_hints(member))
                    from_blob(member, f"{where} > {base}")
                elif kind in ("image", "bin"):
                    if len(member) <= MAX_IMAGE and (member[:4] == b"AT32" or member[0x5000:0x5004] == b"AT32"):
                        take(member, f"{where} > {base}")
                    else:
                        from_blob(member, f"{where} > {base}")
                else:
                    from_blob(member, f"{where} > {base}")
            # a ZIP's members are read as members only (CRC-32 checked); a
            # program with a ZIP glued on is scanned only if the ZIP had nothing
            if is_zip(d) or len(images) > before:
                return
        if is_exe(d):
            add(blob_hints(d))
        if len(d) <= MAX_IMAGE and (d[:4] == b"AT32" or d[0x5000:0x5004] == b"AT32"):
            take(d, where)
            return
        from_blob(d, where)

    walk(data, 0, "zip" if is_zip(data) else "exe" if is_exe(data) else "file")
    uniq = []
    for im in images:
        if not any(u["out"] == im["out"] for u in uniq):
            uniq.append(im)
    if not uniq:
        if flags["damaged"]:
            raise Refused("part of the package is damaged")
        if flags["locked"]:
            raise Refused("locked with a password")
        if flags["dongle"]:
            raise Refused("the wireless receiver's firmware, not the keyboard's")
        raise Refused("no keyboard firmware found")
    if len(uniq) > 1:
        raise Refused("more than one keyboard firmware in the package")
    image = uniq[0]["out"]
    sl, whole = check_image(image)
    return {"image": image, "slice": sl, "whole": whole, "format": uniq[0]["format"],
            "ids": sorted(set(hints["ids"])), "tags": sorted(set(hints["tags"])),
            "tool_ids": sorted(set(hints["tool_ids"])), "version": hints["version"]}


def match(pkg, dev_id, published=None):
    if any(t != "ry5088" for t in pkg["tags"]):
        raise Refused("for a keyboard on a different chip (not AT32F405)")
    named = sorted(set(pkg["ids"]) | set(pkg["tool_ids"]))
    if len(named) > 1:
        raise Refused(f"names more than one model ({named})")
    if named and named[0] != dev_id:
        raise Refused(f"for model {named[0]}, not model {dev_id}")
    if named:
        return "the package's settings file" if dev_id in pkg["tool_ids"] else "the package's name"
    if published and hashlib.sha256(pkg["image"]).hexdigest() == published:
        return "the published checksum"
    raise Refused("does not say which model it is for")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("file")
    ap.add_argument("--dev-id", type=int, help="the keyboard's dev_id (GET_INFOR 0x8F): the package must be for it")
    ap.add_argument("--published", help="sha256 of the stock image RongYuan's server lists for that dev_id")
    ap.add_argument("--out", help="write the part from 0x08005000 here")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    with open(a.file, "rb") as f:
        data = f.read(MAX_FILE + 1)
    res = {"file": a.file}
    try:
        pkg = read_package(data, a.file)
        res.update(ok=True, format=pkg["format"], whole=pkg["whole"], image_len=len(pkg["image"]),
                   image_sha256=hashlib.sha256(pkg["image"]).hexdigest(), slice_len=len(pkg["slice"]),
                   slice_sha256=hashlib.sha256(pkg["slice"]).hexdigest(), ids=pkg["ids"], tags=pkg["tags"],
                   tool_ids=pkg["tool_ids"], version=pkg["version"])
        if a.dev_id is not None:
            res["matched_by"] = match(pkg, a.dev_id, a.published)
        if a.out:
            with open(a.out, "wb") as f:
                f.write(pkg["slice"])
    except Refused as e:
        res.update(ok=False, error=str(e))
    if a.json:
        print(json.dumps(res))
    else:
        for k, v in res.items():
            print(f"{k}: {v}")
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
