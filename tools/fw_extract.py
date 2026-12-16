#!/usr/bin/env python3
"""Find the firmware in a keyboard maker's updater (.exe, .zip, an installer
folder, or any file), read as bytes only. The Python twin of
app/fwextract.mjs: app/tests/fwextract_check.mjs checks both give the same
answer. Nothing in the files is ever run, decrypted or changed.

    python3 -I tools/fw_extract.py [--json] [--out DIR] FILE_OR_FOLDER...

--out DIR writes each firmware image found (as the maker framed it, e.g. a
MadLions file with its header) into DIR. Only the standard library. Run it
isolated, on files in their own folder. Big files are slow here (the
browser reader is the fast one); this one is for checks.
"""
import argparse
import hashlib
import json
import math
import os
import re
import struct
import sys
import zlib

LIMITS = dict(maxFile=64 << 20, maxFiles=2000, maxFolder=512 << 20, maxDepth=5, maxEntry=64 << 20, maxTotalOut=256 << 20,
              maxPieces=4000, maxImages=64, maxImage=4 << 20, maxStream=4 << 20, scanAll=16 << 20, maxTries=20000)

WHY = {
    "too-big": "It would unpack to more than 64 MB, which no keyboard updater needs (a zip bomb, or not an updater). It was not unpacked.",
    "bomb": "It unpacks to more than it says it does (a zip bomb, or a damaged file). It was not used.",
    "budget": "Stopped unpacking: this file has already unpacked to more than 256 MB.",
    "too-deep": "It is packed inside too many other files. It was not opened.",
    "too-many": "Stopped: this file has too many parts to look through.",
    "locked": "It is locked with a password, so it can't be read.",
    "damaged": "It is damaged (its check number is wrong). Get the file again.",
    "method": "It is packed in a way Soul HE does not read.",
    "file-too-big": "It is bigger than 64 MB, too big to be a keyboard updater. It was not read.",
}


NOTE = {
    "nsis": "an NSIS installer: install the updater (or unpack it with 7-Zip), then read its folder",
    "inno": "an Inno Setup installer: install the updater (or unpack it with 7-Zip), then read its folder",
    "signed-exe": "the updater program is signed by its maker (normal; nothing was changed)",
}


def le16(b, o):
    return b[o] | (b[o + 1] << 8) if o + 1 < len(b) else (b[o] if o < len(b) else 0)


def le32(b, o):
    if o + 4 <= len(b):
        return struct.unpack_from("<I", b, o)[0]
    return int.from_bytes(bytes(b[o:o + 4]) + b"\0" * 4, "little") & 0xFFFFFFFF if o < len(b) else 0


def be16(b, o):
    return (b[o] << 8) | b[o + 1]


def be32(b, o):
    return struct.unpack_from(">I", b, o)[0]


def hex4(v):
    return "%04X" % v


def hexo(v):
    return "0x%X" % v


class TooBig(Exception):
    pass


class Bad(Exception):
    pass


# ---------------------------------------------------------------- inflate
def inflate_at(d, at, rest=None, end=None, cap=LIMITS["maxEntry"], stop=None):
    """(out, done, cut, used) like inflateAt in fwextract.mjs. Raises Bad / TooBig."""
    rest = at + 1 if rest is None else rest
    end = len(d) if end is None else end
    stream = bytes(d[at:at + 1]) + bytes(d[rest:end]) if rest != at + 1 else bytes(d[at:end])
    z = zlib.decompressobj(-15)
    try:
        if stop is not None:
            out = z.decompress(stream, stop)
            return out, z.eof, False, 0
        out = z.decompress(stream, cap + 1)
    except zlib.error:
        raise Bad("bad")
    if len(out) > cap:
        raise TooBig("too big")
    if z.eof:
        return out, True, False, len(stream) - len(z.unused_data)
    if z.unconsumed_tail:
        raise TooBig("too big")
    return out, False, True, len(stream)


def quick_dynamic(d, at, rest):
    n = len(d)
    st = [0, 0, 0]  # pos, buf, cnt

    def bits(need):
        while st[2] < need:
            i = at if st[0] == 0 else rest + st[0] - 1
            st[1] |= (d[i] if i < n else 0) << st[2]
            st[0] += 1
            st[2] += 8
        v = st[1] & ((1 << need) - 1)
        st[1] >>= need
        st[2] -= need
        return v

    if bits(3) >> 1 != 2:
        return False
    nlen, ndist, ncode = bits(5) + 257, bits(5) + 1, bits(4) + 4
    if nlen > 286 or ndist > 30:
        return False
    kraft = anyl = 0
    for _ in range(ncode):
        ln = bits(3)
        if ln:
            kraft += 1 << (7 - ln)
            anyl += 1
    return anyl > 0 and kraft == 128


# ---------------------------------------------------------------- vectors
def in_ram(sp):
    return (0x20000000 <= sp <= 0x20100000) or (0x10000000 <= sp <= 0x10010000) or (0x24000000 <= sp <= 0x24080000) or (0x30000000 <= sp <= 0x30040000)


BASES = [0x08000000 + k * 0x800 for k in range(129)] + [0x08005200, 0x00000000, 0x10000000, 0x80000000]
USUAL = {0x08000000, 0x08004000, 0x08005000, 0x08005200, 0x08008000, 0x08010000, 0x08020000, 0x00000000, 0x10000000, 0x80000000}


def vector_score(b, o):
    if o + 64 > len(b):
        return 0
    w = struct.unpack_from("<16I", b, o)
    sp, reset = w[0], w[1]
    if not in_ram(sp) or sp & 3 or not reset & 1 or reset < 0x100:
        return 0

    def near(h):
        return abs(h - reset) < 0x100000
    nmi, hf = w[2], w[3]
    if not nmi & 1 or not hf & 1 or not near(nmi) or not near(hf):
        return 0
    good = 0
    for i in range(2, 16):
        h = w[i]
        if 7 <= i <= 10:
            if h == 0:
                good += 1
            continue
        if h == 0 or (h & 1 and near(h)):
            good += 1
    if sum(1 for i in (11, 12, 14, 15) if w[i] != 0) < 3:
        return 0
    return good


def weak_vector(b, o):
    if o + 16 > len(b):
        return False
    sp, r, n, h = struct.unpack_from("<4I", b, o)
    return in_ram(sp) and not sp & 3 and all(x & 1 and x >= 0x100 and abs(x - r) < 0x100000 for x in (r, n, h))


def looks_like_code(img, off):
    if off < 0 or off + 4 > len(img) or off & 1:
        return False
    hw = le16(img, off)
    return (hw == 0xE7FE or (hw & 0xFE00) == 0xB400 or hw == 0xE92D or (hw & 0xF800) == 0x4800 or hw == 0xF8DF or hw == 0xB672 or hw == 0xB662
            or (hw & 0xFF00) == 0xBF00 or (hw & 0xFF80) == 0xB080 or (hw & 0xF800) == 0x2000 or (hw & 0xFFC0) == 0x4600 or hw == 0x4770 or (hw & 0xF800) == 0xF000)


def vector_at(b, o, avail=None):
    avail = len(b) - o if avail is None else avail
    if vector_score(b, o) < 12:
        return None
    w = struct.unpack_from("<16I", b, o)
    reset = w[1]
    must = [w[1] & ~1, w[2] & ~1, w[3] & ~1]
    uniq = []
    for i in range(1, 16):
        h = w[i]
        if h & 1 and abs(h - reset) < 0x100000 and (h & ~1) not in uniq:
            uniq.append(h & ~1)
    best, best_score = None, -1
    for base in BASES:
        if not all(base + 0x40 <= h < base + avail for h in must):
            continue
        sc = sum(1 for h in uniq if looks_like_code(b, o + (h - base))) * 2 + (1 if base in USUAL else 0)
        if sc > best_score or (sc == best_score and base > best):
            best, best_score = base, sc
    if best is None:
        return None
    return dict(base=best, sp=w[0], reset=reset, top=max(uniq) - best)


def riscv_start(b):
    if len(b) < 0x1000:
        return None
    w0 = le32(b, 0)
    nops = sum(1 for i in range(4, 0x200, 4) if le32(b, i) == 0x00000013)
    if (w0 & 0x7F) == 0x6F and ((w0 >> 7) & 31) == 0 and nops >= 8:
        return dict(base=0, family="WCH")
    if le32(b, 0x400) == 0xFCF90001:
        return dict(base=0x80000000, family="HPMicro")
    return None


# ---------------------------------------------------------------- facts
def usb_ids(img):
    out = []
    i = img.find(b"\x12")
    while 0 <= i and i + 18 <= len(img):
        if img[i + 1] == 0x01:
            bcd, mps, nconf, cls = le16(img, i + 2), img[i + 7], img[i + 17], img[i + 4]
            if bcd in (0x0100, 0x0110, 0x0200, 0x0201, 0x0210) and mps in (8, 16, 32, 64) and 1 <= nconf <= 3 and cls in (0, 2, 3, 9, 0xEF, 0xFF):
                vid, pid = le16(img, i + 8), le16(img, i + 10)
                if vid not in (0, 0xFFFF):
                    s = "%s:%s" % (hex4(vid), hex4(pid))
                    if s not in out:
                        out.append(s)
                    if len(out) >= 8:
                        break
        i = img.find(b"\x12", i + 1)
    return out


VERSION_RE = re.compile(r"(?<![A-Za-z0-9_])[Vv](?:er(?:sion)?)?[ ._:-]?([0-9]{1,2}\.[0-9]{1,2}(?:\.[0-9]{1,3})?)(?!\.?[0-9])")


def versions(img):
    t = bytes(img[:LIMITS["maxImage"]]).decode("latin1")
    out = []
    for m in VERSION_RE.finditer(t):
        if m.group(1) not in out:
            out.append(m.group(1))
        if len(out) >= 4:
            break
    return out


def entropy(b):
    if not len(b):
        return 0.0
    n = [0] * 256
    for x in b:
        n[x] += 1
    h = 0.0
    for c in n:
        if c:
            p = c / len(b)
            h -= p * math.log2(p)
    return h


def random_share(b):
    n = hot = 0
    o = 0
    while o + 4096 <= len(b) and n < 512:
        blk = b[o:o + 4096]
        o += 4096
        if blk.count(blk[0]) == len(blk):
            continue
        n += 1
        if entropy(blk) > 7.9:
            hot += 1
    return hot / n if n else (1 if entropy(b) > 7.6 else 0)


def looks_text(b):
    n = min(len(b), 4096)
    p = sum(1 for c in b[:n] if 32 <= c < 127 or c in (9, 10, 13))
    return n > 0 and p >= n * 0.95


def has_cert(b):
    i = b.find(b"\x30")
    while 0 <= i and i + 16 <= len(b):
        if b[i + 1] == 0x82 and b[i + 4] == 0x30 and b[i + 5] == 0x82 and b[i + 8:i + 12] == b"\xa0\x03\x02\x01":
            return True
        i = b.find(b"\x30", i + 1)
    return False


def assemble(parts):
    if not parts:
        return None
    parts = sorted([(a, d, i) for i, (a, d) in enumerate(parts)], key=lambda p: (p[0], p[2]))
    start = parts[0][0]
    end = start
    keep = []
    for a, d, _ in parts:
        if a - end > 0x100000:
            break
        keep.append((a, d))
        end = max(end, a + len(d))
    if end - start > LIMITS["maxImage"]:
        return None
    img = bytearray(b"\xff" * (end - start))
    for a, d in keep:
        img[a - start:a - start + len(d)] = d
    return dict(start=start, img=bytes(img), dropped=len(parts) - len(keep))


# ---------------------------------------------------------------- text records
HEXCH = set(b"0123456789ABCDEFabcdef")


def is_eol(c):
    return c in (10, 13, 0)


def record_at(b, i, lead, cont=False):
    if b[i] != lead or not (cont or i == 0 or is_eol(b[i - 1]) or b[i - 1] == 0x22):
        return None
    j = i + 1 + (1 if lead == 0x53 else 0)
    k0 = j
    while j < len(b) and j - k0 < 600 and b[j] in HEXCH:
        j += 1
    n = j - k0
    if n < 8 or n & 1 or not (j == len(b) or is_eol(b[j]) or b[j] in (0x22, 0x5C)):
        return None
    data = bytes.fromhex(bytes(b[k0:j]).decode())
    nxt = j
    while nxt < len(b) and nxt - j < 8 and (is_eol(b[nxt]) or b[nxt] in (0x22, 0x5C, 0x6E, 0x72, 0x2C, 0x20)):
        nxt += 1
    return dict(bytes=data, next=nxt, type=(b[i + 1] - 48) if lead == 0x53 else None)


SREC_ALEN = {0: 2, 1: 2, 2: 3, 3: 4, 5: 2, 6: 3, 7: 4, 8: 3, 9: 2}


def text_runs(b, lead):
    runs = []
    i = b.find(bytes([lead]))
    while 0 <= i < len(b):
        r = record_at(b, i, lead)
        if not r:
            i = b.find(bytes([lead]), i + 1)
            continue
        start, parts, upper, end, header = i, [], 0, i, ""
        while r:
            x = r["bytes"]
            ok = False
            if lead == 0x3A:
                ln, typ = x[0], x[3]
                if len(x) == ln + 5 and sum(x) & 255 == 0:
                    ok = True
                    if typ == 0:
                        parts.append(((upper + ((x[1] << 8) | x[2])) & 0xFFFFFFFF, x[4:4 + ln]))
                    elif typ == 4 and ln == 2:
                        upper = ((x[4] << 24) | (x[5] << 16)) & 0xFFFFFFFF
                    elif typ == 2 and ln == 2:
                        upper = ((x[4] << 12) | (x[5] << 4)) & 0xFFFFFFFF
                    elif typ == 1:
                        end = r["next"]
                        break
                    elif typ not in (3, 5):
                        ok = False
            else:
                t, cnt = r["type"], x[0]
                alen = SREC_ALEN.get(t)
                if alen and len(x) == cnt + 1 and (~sum(x)) & 255 == 0 and cnt >= alen + 1:
                    ok = True
                    a = 0
                    for k in range(1, alen + 1):
                        a = a * 256 + x[k]
                    data = x[1 + alen:len(x) - 1]
                    if 1 <= t <= 3:
                        parts.append((a, data))
                    elif t == 0:
                        header = "".join(chr(c) for c in data if 32 <= c < 127)
                    elif t >= 7:
                        end = r["next"]
                        break
            if not ok:
                break
            end = r["next"]
            r = record_at(b, r["next"], lead, True) if r["next"] < len(b) else None
        if len(parts) >= 4:
            runs.append(dict(start=start, end=end, parts=parts, header=header))
        i = b.find(bytes([lead]), max(end, i + 1))
    return runs


# ---------------------------------------------------------------- containers
def zip_at(b, e):
    if e + 22 > len(b) or le32(b, e) != 0x06054B50:
        return None
    count, cd_size, cd_off = le16(b, e + 10), le32(b, e + 12), le32(b, e + 16)
    if count in (0, 0xFFFF) or cd_off == 0xFFFFFFFF:
        return None
    shift = e - cd_size - cd_off
    if shift < 0:
        return None
    o, lo, lst = e - cd_size, e, []
    for _ in range(count):
        if o + 46 > len(b) or le32(b, o) != 0x02014B50:
            break
        flags, method, crc, csize, usize = le16(b, o + 8), le16(b, o + 10), le32(b, o + 16), le32(b, o + 20), le32(b, o + 24)
        nlen, xlen, clen, lho = le16(b, o + 28), le16(b, o + 30), le16(b, o + 32), le32(b, o + 42) + shift
        name = bytes(b[o + 46:o + 46 + nlen]).decode("utf-8", "replace")
        o += 46 + nlen + xlen + clen
        if lho + 30 > len(b) or le32(b, lho) != 0x04034B50:
            continue
        start = lho + 30 + le16(b, lho + 26) + le16(b, lho + 28)
        if start + csize > len(b):
            continue
        lo = min(lo, lho)
        lst.append(dict(name=name, flags=flags, method=method, crc=crc, csize=csize, usize=usize, start=start))
    return dict(list=lst, start=lo, end=min(len(b), e + 22 + le16(b, e + 20))) if lst else None


def pe_info(b):
    if len(b) < 0x40 or b[0:2] != b"MZ":
        return None
    pe = le32(b, 0x3C)
    if pe + 24 > len(b) or le32(b, pe) != 0x00004550:
        return None
    nsec, opt_size, opt = le16(b, pe + 6), le16(b, pe + 20), pe + 24
    if opt + opt_size > len(b) or nsec > 96:
        return None
    magic = le16(b, opt)
    dd = opt + 112 if magic == 0x20B else opt + 96 if magic == 0x10B else -1
    ndd = le32(b, opt + 108) if magic == 0x20B else le32(b, opt + 92) if magic == 0x10B else 0

    def dirent(i):
        if dd > 0 and i < ndd and dd + i * 8 + 8 <= opt + opt_size:
            return le32(b, dd + i * 8), le32(b, dd + i * 8 + 4)
        return 0, 0
    sections = []
    for i in range(nsec):
        s = opt + opt_size + i * 40
        if s + 40 > len(b):
            break
        nm = bytes(b[s:s + 8]).split(b"\0")[0].decode("latin1")
        sections.append(dict(name=nm, vsize=le32(b, s + 8), va=le32(b, s + 12), rsize=le32(b, s + 16), raw=le32(b, s + 20)))

    def to_off(rva):
        for s in sections:
            if s["va"] <= rva < s["va"] + max(s["vsize"], s["rsize"]) and rva - s["va"] < s["rsize"]:
                return s["raw"] + (rva - s["va"])
        return -1
    end = 0
    for s in sections:
        if s["rsize"]:
            end = max(end, s["raw"] + s["rsize"])
    rsrc_rva, rsrc_size = dirent(2)
    cert_off, cert_size = dirent(4)
    ov_end = len(b)
    if cert_size and cert_off >= end and cert_off + cert_size <= len(b) and cert_off + cert_size >= len(b) - 8:
        ov_end = cert_off
    rs = next((s for s in sections if rsrc_rva and s["va"] <= rsrc_rva < s["va"] + max(s["vsize"], s["rsize"])), None)
    return dict(sections=sections, to_off=to_off, rsrc=dict(off=to_off(rsrc_rva), sec=rs) if rsrc_rva else None,
                overlay=(end, ov_end) if end and end < ov_end else None, signed=cert_size > 0, end=end)


RT = {1: "CURSOR", 2: "BITMAP", 3: "ICON", 4: "MENU", 5: "DIALOG", 6: "STRING", 9: "ACCELERATOR", 10: "RCDATA", 12: "GROUP_CURSOR", 14: "GROUP_ICON", 16: "VERSION", 24: "MANIFEST"}
RT_SKIP = {1, 2, 3, 4, 5, 6, 9, 12, 14, 16, 24}


def pe_resources(b, pe):
    r = pe["rsrc"]
    if not r or r["off"] < 0:
        return []
    base, out, seen = r["off"], [], set()

    def name_of(v):
        if not v & 0x80000000:
            return "#%d" % v
        o = base + (v & 0x7FFFFFFF)
        if o + 2 > len(b):
            return "?"
        n = min(le16(b, o), 64)
        s = ""
        for i in range(n):
            if not o + 2 + i * 2 + 1 < len(b):
                break
            s += chr(le16(b, o + 2 + i * 2))
        return s

    def walk(o, level, path):
        if o in seen or o + 16 > len(b) or len(out) >= 4096 or level > 2:
            return
        seen.add(o)
        n = le16(b, o + 12) + le16(b, o + 14)
        for i in range(min(n, 4096)):
            e = o + 16 + i * 8
            if e + 8 > len(b):
                return
            ident, off = le32(b, e), le32(b, e + 4)
            if level == 0 and not ident & 0x80000000:
                nm = RT.get(ident, "#%d" % ident)
                if ident in RT_SKIP:
                    continue
            else:
                nm = name_of(ident)
            p = path + [nm] if level < 2 else path
            if off & 0x80000000:
                walk(base + (off & 0x7FFFFFFF), level + 1, p)
            else:
                d = base + off
                if d + 16 > len(b):
                    continue
                at, size = pe["to_off"](le32(b, d)), le32(b, d + 4)
                if at < 0 or at + size > len(b) or size == 0:
                    continue
                out.append(dict(type=p[0], name=p[1] if len(p) > 1 else "?", off=at, size=size))
    walk(base, 0, [])
    return out


def _no_constant(name):
    raise ValueError(name)  # NaN / Infinity: JSON.parse refuses them too


def asar_files(b):
    if len(b) < 16 or le32(b, 0) != 4:
        return None
    hsize, psize, jlen = le32(b, 4), le32(b, 8), le32(b, 12)
    if hsize != psize + 4 or jlen + 4 > psize or 16 + jlen > len(b) or not bytes(b[16:25]) == b'{"files":':
        return None
    try:
        j = json.loads(bytes(b[16:16 + jlen]).decode("utf-8", "replace"), parse_constant=_no_constant)
    except (ValueError, RecursionError):
        return None
    base, out = 8 + hsize, []

    def walk(node, prefix, depth):
        if not isinstance(node, dict) or depth > 32:
            return
        for name, v in node.items():
            if len(out) >= 20000 or not isinstance(v, dict):
                continue
            p = prefix + "/" + name if prefix else name
            if v.get("files"):
                walk(v["files"], p, depth + 1)
            elif not v.get("unpacked") and isinstance(v.get("size"), int) and not isinstance(v.get("size"), bool) and v["size"] > 0 and re.fullmatch(r"\d+", str(v.get("offset"))):
                off = base + int(v["offset"])
                if off + v["size"] <= len(b):
                    out.append(dict(path=p, off=off, size=v["size"]))
    walk(j.get("files") if isinstance(j, dict) else None, "", 0)
    out.sort(key=lambda x: (x["off"], x["path"]))
    return out


def parse_uf2_run(b, o):
    parts, family, i = [], None, o
    while i + 512 <= len(b) and le32(b, i) == 0x0A324655 and le32(b, i + 4) == 0x9E5D5157 and le32(b, i + 508) == 0x0AB16F30:
        flags, addr, size = le32(b, i + 8), le32(b, i + 12), min(le32(b, i + 16), 476)
        if flags & 0x2000 and family is None:
            family = le32(b, i + 28)
        if not flags & 1:
            parts.append((addr, bytes(b[i + 32:i + 32 + size])))
        i += 512
    return dict(parts=parts, family=family, end=i)


def parse_dfuse(b, o):
    if o + 11 + 274 > len(b) or bytes(b[o:o + 5]) != b"DfuSe" or b[o + 5] != 1:
        return None
    total = le32(b, o + 6)
    if total < 11 + 274 or o + total > len(b) + 16:
        return None
    parts, p = [], o + 11
    for _ in range(b[o + 10]):
        if p + 274 > len(b):
            break
        if bytes(b[p:p + 6]) != b"Target":
            return None
        n = le32(b, p + 270)
        p += 274
        for _ in range(n):
            if p + 8 > len(b):
                break
            addr, size = le32(b, p), le32(b, p + 4)
            if p + 8 + size > len(b):
                return None
            parts.append((addr, bytes(b[p + 8:p + 8 + size])))
            p += 8 + size
    return dict(parts=parts, end=min(len(b), o + total + 16))


def dfu_suffix(b):
    n = len(b)
    if n < 32 or bytes(b[n - 8:n - 5]) != b"UFD" or b[n - 5] != 16:
        return None
    if (~zlib.crc32(bytes(b[:n - 4]))) & 0xFFFFFFFF != le32(b, n - 4):
        return None
    return dict(pid=le16(b, n - 14), vid=le16(b, n - 12))


def parse_elf(b):
    if len(b) < 52 or bytes(b[:4]) != b"\x7fELF" or b[4] != 1 or b[5] != 1:
        return None
    phoff, phentsize, phnum = le32(b, 28), le16(b, 42), le16(b, 44)
    parts = []
    for i in range(min(phnum, 64)):
        p = phoff + i * phentsize
        if p + 32 > len(b) or le32(b, p) != 1:
            continue
        off, paddr, filesz = le32(b, p + 4), le32(b, p + 12), le32(b, p + 16)
        if filesz and off + filesz <= len(b):
            parts.append((paddr, bytes(b[off:off + filesz])))
    return dict(parts=parts) if parts else None


def madlions_at(b, o, exact=False):
    if o + 18 + 0x400 > len(b):
        return None
    vid, bvid, ln = be16(b, o), be16(b, o + 4), be32(b, o + 10)
    if vid != bvid or vid in (0, 0xFFFF) or ln < 0x400 or ln > LIMITS["maxImage"] or ln & 3 or o + 14 + ln + 4 > len(b):
        return None
    if exact and 14 + ln + 4 != len(b) - o:
        return None
    if not in_ram(le32(b, o + 14)):
        return None
    s = sum(b[o + 14:o + 14 + ln]) & 0xFFFFFFFF
    if be32(b, o + 14 + ln) != (0x55555555 - s) & 0xFFFFFFFF:
        return None
    return dict(normal=(vid, be16(b, o + 2)), boot=(bvid, be16(b, o + 6)), version="%d.%02x" % (b[o + 8], b[o + 9]), len=ln, end=o + 18 + ln)


def bytech_at(b, o):
    if o + 0x8040 > len(b) or b[o] != 0x4B or b[o + 1] != 0x42 or b[o + 2] not in (0x11, 0x12):
        return None
    for t in (0x3FF8, 0x4000):
        if bytes(b[o + t:o + t + 8]) != bytes(b[o:o + 8]):
            return None
    sp, reset = le32(b, o + 0x8000), le32(b, o + 0x8004)
    if not (0x20000000 < sp <= 0x20020000 and sp % 4 == 0) or not reset & 1 or reset <= 0x08010000:
        return None
    lim = min(len(b), o + 0x38000)
    tag = bytes(b[o + 2:o + 8])
    i = o + 0x8000
    while i + 8 <= lim:
        i = b.find(b"KB", i, lim)
        if i < 0 or i + 8 > lim:
            break
        if bytes(b[i + 2:i + 8]) == tag and i - o >= 0x20000:
            return dict(end=i + 8, vid=le16(b, o + 8), pid=le16(b, o + 10))
        i += 1
    return None


RY_MARK, RY_DONGLE = b"AT32F405 8KMKB", b"AT32F405 8K-DGKB"
NUPHY_ID = 0x08020000 - 0x08005000
OTHER_ARCHIVES = [(b"7z\xbc\xaf\x27\x1c", "7-Zip"), (b"Rar!\x1a\x07", "RAR"), (b"MSCF\0\0\0\0", "CAB"), (b"\xfd7zXZ\0", "xz"), (b"BZh", "bzip2"),
                  (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", "MSI")]
NOT_FIRMWARE = [b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"\x00\x00\x01\x00", b"wOFF", b"wOF2", b"OTTO", b"\x00\x01\x00\x00\x00", b"%PDF", b"RIFF"]


def adler32(b):
    return zlib.adler32(b) & 0xFFFFFFFF


def extent(d, o, v, limit):
    mx = min(limit, o + LIMITS["maxImage"])
    frm = min(mx, o + (v["top"] + 2 if v else 0x400))
    run, prev = 0, -1
    for i in range(frm, mx):
        c = d[i]
        if c == prev and c in (0, 0xFF):
            run += 1
            if run >= 4096:
                return (i - run + 1 + 3) & ~3
        else:
            run, prev = 1, c
    return mx


# ---------------------------------------------------------------- reading
def extract_file(top, name="file", limits=LIMITS):
    res = dict(images=[], unreadable=[], refused=[], notes=[])
    st = dict(pieces=0, out=0, stopped=False)

    def refuse(where, why):
        r = dict(where=where, why=why)
        if r not in res["refused"]:
            res["refused"].append(r)

    def note(code):
        if code not in res["notes"]:
            res["notes"].append(code)

    if len(top) > limits["maxFile"]:
        refuse(name, "file-too-big")
        return res

    def spend(n, where):
        if st["out"] + n > limits["maxTotalOut"]:
            if not st["stopped"]:
                refuse(where, "budget")
            st["stopped"] = True
            return False
        st["out"] += n
        return True

    def keep(kind, where, base, img, file=None, usb=(), vers=(), size_guess=False, signed=False, arch="arm", extra=None):
        img = bytes(img)
        file = bytes(file) if file is not None else img
        for x in res["images"]:
            if x["file"] == file:
                x["also"] += 1
                return
        if len(res["images"]) >= limits["maxImages"]:
            return
        u = []
        for s in list(usb) + usb_ids(img):
            if s not in u:
                u.append(s)
        vv = []
        for s in list(vers) + versions(img):
            if s not in vv:
                vv.append(s)
        res["images"].append(dict(kind=kind, where=where, base=base, size=len(img), bytes=img, file=file, arch=arch, usb=u[:8], versions=vv[:4],
                                  sizeGuess=bool(size_guess), signed=bool(signed), also=0, extra=extra or {}))

    def as_image(d, where):
        for at in (0, 0x5000):
            if len(d) < at + 0x400 or bytes(d[at:at + 11]) != b"AT32F405 8K":
                continue
            if bytes(d[at:at + len(RY_DONGLE)]) == RY_DONGLE:
                keep("rongyuan-dongle", where, 0x08000000 if at else 0x08005000, d, extra=dict(dongle=True))
                return True
            if bytes(d[at:at + len(RY_MARK)]) != RY_MARK or not weak_vector(d, at + 0x200):
                continue
            keep("rongyuan", where, 0x08000000 if at else 0x08005000, d, extra=dict(whole=at == 0x5000))
            return True
        ml = madlions_at(d, 0, True)
        if ml:
            image = d[14:14 + ml["len"]]
            v = vector_at(image, 0)
            keep("madlions", where, v["base"] if v else None, image, file=d, usb=["%s:%s" % (hex4(a), hex4(b)) for a, b in (ml["normal"], ml["boot"])],
                 vers=[ml["version"]])
            return True
        by = bytech_at(d, 0) if len(d) <= 0x38000 else None
        if by and by["end"] >= len(d) - 0x1000:
            keep("bytech", where, 0x08008000, d, usb=["%s:%s" % (hex4(by["vid"]), hex4(by["pid"]))])
            return True
        if len(d) > limits["maxImage"] or len(d) < 0x400:
            return False
        suf = dfu_suffix(d)
        img = d[:len(d) - 16] if suf else d
        v = vector_at(img, 0)
        if v:
            usb = ["%s:%s" % (hex4(suf["vid"]), hex4(suf["pid"]))] if suf and suf["vid"] != 0xFFFF else []
            nu = v["base"] == 0x08005000 and len(img) > NUPHY_ID + 8 and img[NUPHY_ID] == 0xF5 and img[NUPHY_ID + 1] == 0x19
            if nu:
                usb.append("19F5:%s" % hex4(le16(img, NUPHY_ID + 2)))
            keep("nuphy" if nu else "dfu" if suf else "plain", where, v["base"], img, usb=usb, signed=has_cert(d))
            return True
        rv = riscv_start(img)
        if rv:
            keep("riscv", where, rv["base"], img, arch="riscv", extra=dict(family=rv["family"]))
            return True
        return False

    def from_parts(parts, where, kind, header=""):
        a = assemble(parts)
        if not a or len(a["img"]) < 0x100:
            return False
        v = vector_at(a["img"], 0, len(a["img"]))
        rv = None if v else riscv_start(a["img"])
        keep(kind, where, a["start"], a["img"], arch="riscv" if rv else "arm" if v else "unknown", vers=versions(header.encode("latin1")) if header else [])
        return True

    def gunzip(d, o, where):
        flg = d[o + 3]
        if flg & 0xE0:
            return None
        p, nm = o + 10, ""
        if flg & 4:
            if p + 2 > len(d):
                return None
            p += 2 + le16(d, p)
        if flg & 8:
            z = d.find(b"\0", p)
            if z < 0 or z - p > 255:
                return None
            nm = "".join(c if 0x20 <= ord(c) <= 0x7E else "?" for c in bytes(d[p:z]).decode("latin1"))
            p = z + 1
        if flg & 16:
            z = d.find(b"\0", p)
            if z < 0:
                return None
            p = z + 1
        if flg & 2:
            p += 2
        if p >= len(d):
            return None
        try:
            out, done, cut, used = inflate_at(d, p, cap=limits["maxEntry"])
        except TooBig:
            refuse("%s > gzip stream at %s" % (where, hexo(o)), "too-big")
            return None
        except Bad:
            return None
        t = p + used
        if not done or t + 8 > len(d) or le32(d, t) != zlib.crc32(out) or le32(d, t + 4) != len(out) & 0xFFFFFFFF:
            return None
        if not spend(len(out), where):
            return None
        return dict(out=out, name=nm, end=t + 8)

    def zip_members(d, z, where, depth):
        for ent in z["list"]:
            if st["stopped"]:
                return
            w = "%s > %s" % (where, ent["name"])
            if ent["name"].endswith("/"):
                continue
            if ent["flags"] & 1:
                refuse(w, "locked")
                continue
            if ent["method"] not in (0, 8):
                refuse(w, "method")
                continue
            if ent["usize"] > limits["maxEntry"]:
                refuse(w, "too-big")
                continue
            if not spend(ent["usize"], w):
                return
            if ent["method"] == 0:
                out = bytes(d[ent["start"]:ent["start"] + ent["csize"]])
            else:
                try:
                    out, done, cut, used = inflate_at(d, ent["start"], end=ent["start"] + ent["csize"], cap=ent["usize"])
                except TooBig:
                    refuse(w, "bomb")
                    continue
                except Bad:
                    refuse(w, "damaged")
                    continue
                if not done:
                    refuse(w, "damaged")
                    continue
            if len(out) != ent["usize"] or zlib.crc32(out) != ent["crc"]:
                refuse(w, "damaged")
                continue
            walk(out, w, depth + 1, "member")

    def walk(d, where, depth, origin):
        if st["stopped"]:
            return
        st["pieces"] += 1
        if st["pieces"] > limits["maxPieces"]:
            refuse(where, "too-many")
            st["stopped"] = True
            return
        if depth > limits["maxDepth"]:
            refuse(where, "too-deep")
            return
        if len(d) < 16:
            return
        before = len(res["images"])
        if le32(d, 0) == 0x04034B50:
            e = d.rfind(b"PK\x05\x06", max(0, len(d) - 22 - 0xFFFF), len(d) - 18)
            z = zip_at(d, e) if e >= 0 else None
            if z:
                zip_members(d, z, where, depth)
                return
            refuse(where, "damaged")
            return
        if d[0:3] == b"\x1f\x8b\x08":
            g = gunzip(d, 0, where)
            if g:
                walk(g["out"], "%s > %s" % (where, g["name"] or "unpacked"), depth + 1, "stream")
                return
        asar = asar_files(d)
        if asar is not None:
            for f in asar:
                if st["stopped"]:
                    return
                walk(d[f["off"]:f["off"] + f["size"]], "%s > %s" % (where, f["path"]), depth + 1, "member")
            return
        for mag, kind in OTHER_ARCHIVES:
            if bytes(d[:len(mag)]) == mag:
                refuse(where, "other:" + kind)
                return
        if any(bytes(d[:len(m)]) == m for m in NOT_FIRMWARE):
            return
        if le32(d, 0) == 0x0A324655 and le32(d, 4) == 0x9E5D5157:
            u = parse_uf2_run(d, 0)
            if u["parts"] and from_parts(u["parts"], where, "uf2"):
                return
        if bytes(d[:5]) == b"DfuSe":
            p = parse_dfuse(d, 0)
            if p and p["parts"] and from_parts(p["parts"], where, "dfuse"):
                return
        if bytes(d[:4]) == b"\x7fELF":
            e = parse_elf(d)
            if e and from_parts(e["parts"], where, "elf"):
                return
        if as_image(d, where):
            return
        pe = pe_info(d)
        text = not pe and looks_text(d)
        claimed = bytearray(len(d))

        def claim(a, b):
            a, b = max(0, a), min(len(d), b)
            if b > a:
                claimed[a:b] = b"\x01" * (b - a)
        if pe:
            if pe["signed"]:
                note("signed-exe")
            if d.find(b"NullsoftInst") >= 0:
                note("nsis")
            if d.find(b"Inno Setup Setup Data") >= 0:
                note("inno")
            for r in pe_resources(d, pe):
                if st["stopped"]:
                    return
                claim(r["off"], r["off"] + r["size"])
                walk(d[r["off"]:r["off"] + r["size"]], "%s > resource %s/%s" % (where, r["type"], r["name"]), depth + 1, "member")
            if pe["rsrc"] and pe["rsrc"]["sec"]:
                s = pe["rsrc"]["sec"]
                claim(s["raw"], s["raw"] + s["rsize"])
            if pe["overlay"]:
                a, b = pe["overlay"]
                claim(a, b)
                if b - a >= 64:
                    walk(d[a:b], "%s > data after the program" % where, depth + 1, "member")
        scan(d, where, depth, claimed, claim, pe, text)
        if len(res["images"]) > before or pe or text:
            return
        if len(d) >= 4096 and origin in ("member", "file", "stream") and random_share(d) >= 0.75:
            res["unreadable"].append(dict(where=where, size=len(d)))

    def scan(d, where, depth, claimed, claim, pe, text):
        def free(a, b):
            return not any(claimed[max(0, a):min(len(d), b)])

        def section_end(o):
            if pe:
                for s in pe["sections"]:
                    if s["raw"] <= o < s["raw"] + s["rsize"]:
                        return s["raw"] + s["rsize"]
            return len(d)
        tries = 0
        for lead, kind in ((0x3A, "hex"), (0x53, "srec")):
            for r in text_runs(d, lead):
                if not free(r["start"], r["end"]):
                    continue
                w = where if r["start"] == 0 and r["end"] >= len(d) - 2 else "%s > %s text at %s" % (where, "Intel HEX" if kind == "hex" else "S-record", hexo(r["start"]))
                if from_parts(r["parts"], w, kind, r["header"]):
                    claim(r["start"], r["end"])
        if text:
            return
        # zips inside
        e, n = d.find(b"PK\x05\x06"), 0
        while e >= 0 and n < 16:
            if not claimed[e] and not st["stopped"]:
                z = zip_at(d, e)
                if z:
                    claim(z["start"], z["end"])
                    zip_members(d, z, "%s > zip at %s" % (where, hexo(z["start"])), depth + 1)
            e, n = d.find(b"PK\x05\x06", e + 4), n + 1
        # maker frames
        o = d.find(b"\x37")
        while o >= 0:
            ml = None if claimed[o] else madlions_at(d, o)
            if ml:
                image = d[o + 14:o + 14 + ml["len"]]
                v = vector_at(image, 0)
                keep("madlions", "%s > MadLions file at %s" % (where, hexo(o)), v["base"] if v else None, image, file=d[o:ml["end"]],
                     usb=["%s:%s" % (hex4(a), hex4(b)) for a, b in (ml["normal"], ml["boot"])], vers=[ml["version"]])
                claim(o, ml["end"])
                o = ml["end"] - 1
            o = d.find(b"\x37", o + 1)
        o = d.find(b"KB")
        while o >= 0:
            by = None if claimed[o] else bytech_at(d, o)
            if by:
                keep("bytech", "%s > Bytech file at %s" % (where, hexo(o)), 0x08008000, d[o:by["end"]], usb=["%s:%s" % (hex4(by["vid"]), hex4(by["pid"]))])
                claim(o, by["end"])
                o = by["end"] - 1
            o = d.find(b"KB", o + 1)
        o = d.find(RY_MARK)
        while o >= 0:
            if not claimed[o] and weak_vector(d, o + 0x200):
                whole = o >= 0x5000 and not claimed[o - 0x5000] and weak_vector(d, o - 0x5000)
                s = o - 0x5000 if whole else o
                end = extent(d, o + 0x200, vector_at(d, o + 0x200, min(section_end(o), o + 0x40000) - o - 0x200), section_end(o))
                if end > o + 0x400:
                    keep("rongyuan", "%s > RongYuan image at %s" % (where, hexo(s)), 0x08000000 if whole else 0x08005000, d[s:end], size_guess=True)
                    claim(s, end)
                    o = end - 1
            o = d.find(RY_MARK, o + 1)
        o = d.find(b"UF2\n")
        while o >= 0:
            if not claimed[o]:
                u = parse_uf2_run(d, o)
                if u["parts"]:
                    if from_parts(u["parts"], "%s > UF2 at %s" % (where, hexo(o)), "uf2"):
                        claim(o, u["end"])
                    o = u["end"] - 1
            o = d.find(b"UF2\n", o + 1)
        o = d.find(b"DfuSe\x01")
        while o >= 0:
            if not claimed[o]:
                p = parse_dfuse(d, o)
                if p and p["parts"] and from_parts(p["parts"], "%s > DfuSe at %s" % (where, hexo(o)), "dfuse"):
                    claim(o, p["end"])
            o = d.find(b"DfuSe\x01", o + 1)
        o = d.find(b"\x1f\x8b\x08")
        while o >= 0 and tries < limits["maxTries"]:
            if not claimed[o] and not st["stopped"]:
                tries += 1
                g = gunzip(d, o, where)
                if g:
                    claim(o, g["end"])
                    walk(g["out"], "%s > gzip stream at %s%s" % (where, hexo(o), " (%s)" % g["name"] if g["name"] else ""), depth + 1, "stream")
                    o = g["end"] - 1
            o = d.find(b"\x1f\x8b\x08", o + 1)
        o = d.find(b"\x78")
        while o >= 0 and o + 6 < len(d) and tries < limits["maxTries"]:
            f = d[o + 1]
            if not claimed[o] and not st["stopped"] and f in (0x01, 0x5E, 0x9C, 0xDA):
                bt = (d[o + 2] >> 1) & 3
                if bt != 3 and not (bt == 2 and not quick_dynamic(d, o + 2, o + 3)):
                    tries += 1
                    try:
                        out, done, cut, used = inflate_at(d, o + 2, cap=limits["maxEntry"])
                        t = o + 2 + used
                        if done and len(out) >= 64 and t + 4 <= len(d) and be32(d, t) == adler32(out):
                            if not spend(len(out), where):
                                return
                            claim(o, t + 4)
                            walk(out, "%s > zlib stream at %s" % (where, hexo(o)), depth + 1, "stream")
                            o = t + 3
                    except TooBig:
                        refuse("%s > zlib stream at %s" % (where, hexo(o)), "too-big")
                    except Bad:
                        pass
            o = d.find(b"\x78", o + 1)
        if len(d) <= limits["scanAll"]:
            def start_ok(b):
                return len(b) >= 64 and (weak_vector(b, 0) or b[:len(RY_MARK)] == RY_MARK or b[:len(RY_DONGLE)] == RY_DONGLE
                                         or (b[0] == 0x4B and b[1] == 0x42 and b[2] in (0x11, 0x12))
                                         or (be16(b, 0) == be16(b, 4) and be16(b, 0) not in (0, 0xFFFF) and in_ram(le32(b, 14))))
            o = 0
            while o + 16 < len(d) and tries < limits["maxTries"]:
                if not claimed[o] and not st["stopped"] and (d[o] & 6) == 4:
                    for x1 in ((True, False) if (d[o] & 0xFE) == 0xEC else (False,)):
                        rest = o + 0xCB if x1 else o + 1
                        if rest + 16 >= len(d) or not quick_dynamic(d, o, rest):
                            continue
                        tries += 1
                        try:
                            head = inflate_at(d, o, rest=rest, end=min(len(d), rest + 4096), stop=64)[0]
                            if not start_ok(head):
                                continue
                            out, done, cut, used = inflate_at(d, o, rest=rest, cap=limits["maxStream"])
                        except (Bad, TooBig):
                            continue
                        if not done and not cut:
                            continue
                        if not spend(len(out), where):
                            return
                        end = rest + used - 1
                        claim(o, end)
                        walk(out, "%s > %s at %s" % (where, "x1 payload" if x1 else "packed data", hexo(o)), depth + 1, "stream")
                        o = end - 1
                        break
                o += 1
        lim = min(len(d) - 64, limits["scanAll"])
        o = 0
        while o < lim:
            if not claimed[o] and in_ram(le32(d, o)):
                se = section_end(o)
                v = vector_at(d, o, min(se, o + limits["maxImage"]) - o)
                if v:
                    end = extent(d, o, v, se)
                    piece = d[o:end]
                    if len(piece) >= 0x400:
                        whole = o == 0 and end == len(d)
                        nu = v["base"] == 0x08005000 and len(piece) > NUPHY_ID + 8 and piece[NUPHY_ID] == 0xF5 and piece[NUPHY_ID + 1] == 0x19
                        keep("nuphy" if nu else "plain", where if whole else "%s > program at %s" % (where, hexo(o)), v["base"], piece, size_guess=not whole,
                             usb=["19F5:%s" % hex4(le16(piece, NUPHY_ID + 2))] if nu else [], signed=has_cert(d[end:end + 4096]))
                        claim(o, end)
                        o = ((end + 3) & ~3) - 4
            o += 4
        if pe:
            run, at, o = 0, 0, 0
            while o + 4096 <= len(d) and o < limits["scanAll"]:
                if not claimed[o] and not claimed[o + 4095] and entropy(d[o:o + 4096]) > 7.9:
                    if not run:
                        at = o
                    run += 1
                else:
                    if run >= 8:
                        res["unreadable"].append(dict(where="%s > data at %s" % (where, hexo(at)), size=run * 4096))
                    run = 0
                o += 4096
            if run >= 8:
                res["unreadable"].append(dict(where="%s > data at %s" % (where, hexo(at)), size=run * 4096))

    walk(bytes(top), name, 0, "file")
    return res


def summary(res):
    return dict(
        images=[dict(kind=x["kind"], where=x["where"], base=x["base"], size=x["size"], fileSize=len(x["file"]), crc="%08x" % zlib.crc32(x["file"]),
                     arch=x["arch"], usb=x["usb"], versions=x["versions"], sizeGuess=x["sizeGuess"], signed=x["signed"], also=x["also"]) for x in res["images"]],
        unreadable=[dict(where=u["where"], size=u["size"]) for u in res["unreadable"]],
        refused=res["refused"], notes=res["notes"])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("paths", nargs="+")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--out")
    a = ap.parse_args()
    files = []
    for p in a.paths:
        if os.path.isdir(p):
            for root, dirs, names in os.walk(p):
                dirs.sort()
                for n in sorted(names):
                    files.append((os.path.join(root, n), os.path.relpath(os.path.join(root, n), os.path.dirname(os.path.abspath(p)))))
        else:
            files.append((p, os.path.basename(p)))
    report = {}
    for path, name in files[:LIMITS["maxFiles"]]:
        if os.path.getsize(path) > LIMITS["maxFile"]:
            report[name] = dict(images=[], unreadable=[], refused=[dict(where=name, why="file-too-big")], notes=[])
            continue
        with open(path, "rb") as f:
            r = extract_file(f.read(), name)
        report[name] = summary(r)
        for i, x in enumerate(r["images"]):
            report[name]["images"][i]["sha256"] = hashlib.sha256(x["file"]).hexdigest()
            if a.out:
                os.makedirs(a.out, exist_ok=True)
                safe = re.sub(r"[^\w.-]+", "_", name)[:60]
                with open(os.path.join(a.out, "%s-%d-%s.bin" % (safe, i + 1, x["kind"])), "wb") as f:
                    f.write(x["file"])
    if a.json:
        print(json.dumps(report, indent=1))
        return 0
    for name, r in report.items():
        print("%s: %d firmware image%s" % (name, len(r["images"]), "" if len(r["images"]) == 1 else "s"))
        for i, x in enumerate(r["images"]):
            print("  %d. %s, %d bytes at %s%s, USB %s, version %s, sha256 %s, in %s" % (
                i + 1, x["kind"], x["size"], hexo(x["base"]) if x["base"] is not None else "?", " (size is a guess)" if x["sizeGuess"] else "",
                ", ".join(x["usb"]) or "-", ", ".join(x["versions"]) or "-", x["sha256"], x["where"]))
        for u in r["unreadable"]:
            print("  encrypted or scrambled: %s (%d bytes): this part can't be read" % (u["where"], u["size"]))
        for x in r["refused"]:
            why = x["why"]
            print("  not opened: %s: %s" % (x["where"], "a %s archive: unpack it first" % why[6:] if why.startswith("other:") else WHY.get(why, why)))
        for x in r["notes"]:
            print("  note: %s" % NOTE.get(x, x))
    return 0


if __name__ == "__main__":
    sys.exit(main())
