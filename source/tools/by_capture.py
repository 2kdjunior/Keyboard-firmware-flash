#!/usr/bin/env python3
"""Print the HID reports a Windows USB capture shows going to and from a BY board.

Record one stock update with the maker's own tool under USBPcap (Wireshark's
USB capture on Windows, docs/BYTECH.md), save it as .pcapng (or .pcap), then:

  by_capture.py update.pcapng                    # the BY bootloader, 314B:03EC
  by_capture.py update.pcapng -d 372E:103E       # the board in normal mode too
  by_capture.py update.pcapng --devices          # every device the capture saw
  by_capture.py update.pcapng --stock firmware.bin   # mark where the file's bytes are

With --stock (the firmware.bin the maker's tool wrote in that recording), each
frame that carries part of the file is marked "file 0x....+n @b" (the file
offset, how many bytes, and where in the frame they start), and a summary says
how the data frames are laid out. node tools/by_learn.mjs goes further: it
works out every other byte and checks the result against the whole recording.

Devices are told apart by bus + address; which VID:PID an address belongs to
comes from the device descriptor replies in the capture (USBPcap also writes
them for devices already plugged in when the capture starts). Interrupt
transfers and HID SET_REPORT / GET_REPORT control transfers are printed, one
line each: time, direction, endpoint or request, the bytes in hex.

Reads only: it never talks to a USB device. To rebuild the firmware an updater
wrote (MadLions, RongYuan, NuPhy, Wooting, ROM DFU, or a guess for unknown
protocols), use "Read a USB recording" in the app (app/usbcap.mjs), which reads
the same files the same way; docs/GET-STOCK-FIRMWARE.md.

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later
version. See <https://www.gnu.org/licenses/>.
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

LINKTYPE_USBPCAP = 249
BY_BOOTLOADER = (0x314B, 0x03EC)
USBPCAP_HDR = struct.Struct("<HQIHBHHBBI")      # 27 bytes, then the stage byte for control
XFER_ISO, XFER_INTERRUPT, XFER_CONTROL, XFER_BULK = 0, 1, 2, 3
STAGE_SETUP, STAGE_DATA, STAGE_STATUS, STAGE_COMPLETE = 0, 1, 2, 3


class BadCapture(ValueError):
    pass


def packets(data: bytes):
    """(time in seconds, link type, packet bytes) from a pcapng or pcap file."""
    if len(data) < 24:
        raise BadCapture("too short for a capture file")
    magic = struct.unpack_from("<I", data, 0)[0]
    if magic == 0x0A0D0D0A:
        yield from _pcapng(data)
    elif magic in (0xA1B2C3D4, 0xA1B23C4D, 0xD4C3B2A1, 0x4D3CB2A1):
        yield from _pcap(data)
    else:
        raise BadCapture(f"not a pcapng or pcap file (starts {data[:4].hex()})")


def _pcap(data):
    e = "<" if struct.unpack_from("<I", data, 0)[0] in (0xA1B2C3D4, 0xA1B23C4D) else ">"
    magic = struct.unpack_from(e + "I", data, 0)[0]
    scale = 1e-9 if magic == 0xA1B23C4D else 1e-6
    link = struct.unpack_from(e + "I", data, 20)[0] & 0xFFFF
    o = 24
    while o + 16 <= len(data):
        sec, frac, cap, _ = struct.unpack_from(e + "IIII", data, o)
        if o + 16 + cap > len(data):
            raise BadCapture(f"packet at {o} runs past the end of the file")
        yield sec + frac * scale, link, data[o + 16:o + 16 + cap]
        o += 16 + cap


def _pcapng(data):
    e, ifaces, o = "<", [], 0
    while o + 12 <= len(data):
        btype = struct.unpack_from(e + "I", data, o)[0]
        if btype == 0x0A0D0D0A:                              # section header: byte order
            bom = data[o + 8:o + 12]
            e = {b"\x4d\x3c\x2b\x1a": "<", b"\x1a\x2b\x3c\x4d": ">"}.get(bom)
            if e is None:
                raise BadCapture("bad pcapng byte-order magic")
            ifaces = []
        blen = struct.unpack_from(e + "I", data, o + 4)[0]
        if blen < 12 or blen % 4 or o + blen > len(data):
            raise BadCapture(f"bad pcapng block length {blen} at {o}")
        body = data[o + 8:o + blen - 4]
        if btype == 1:                                       # interface description
            link = struct.unpack_from(e + "H", body, 0)[0]
            tsres = 1e-6
            p = 8
            while p + 4 <= len(body):
                code, ln = struct.unpack_from(e + "HH", body, p)
                if code == 0:
                    break
                if code == 9 and ln >= 1:
                    r = body[p + 4]
                    tsres = 2.0 ** -(r & 0x7F) if r & 0x80 else 10.0 ** -r
                p += 4 + ((ln + 3) & ~3)
            ifaces.append((link, tsres))
        elif btype == 6:                                     # enhanced packet
            iface, hi, lo, cap = struct.unpack_from(e + "IIII", body, 0)
            if iface >= len(ifaces) or 20 + cap > len(body):
                raise BadCapture(f"bad enhanced packet block at {o}")
            link, tsres = ifaces[iface]
            yield ((hi << 32) | lo) * tsres, link, body[20:20 + cap]
        elif btype == 3:                                     # simple packet
            if not ifaces:
                raise BadCapture("simple packet before any interface")
            orig = struct.unpack_from(e + "I", body, 0)[0]
            yield 0.0, ifaces[0][0], body[4:4 + orig]
        o += blen


def usbpcap(pkt: bytes) -> dict | None:
    if len(pkt) < USBPCAP_HDR.size:
        return None
    hlen, irp, status, func, info, bus, dev, ep, xfer, dlen = USBPCAP_HDR.unpack_from(pkt, 0)
    if hlen < USBPCAP_HDR.size or hlen > len(pkt):
        return None
    stage = pkt[27] if xfer == XFER_CONTROL and hlen >= 28 else None
    return {"irp": irp, "status": status, "from_device": bool(info & 1), "bus": bus, "dev": dev,
            "ep": ep, "xfer": xfer, "stage": stage, "data": bytes(pkt[hlen:hlen + dlen])}


def reports(data: bytes, wanted: set[tuple[int, int]]):
    """Lines (dicts) for HID traffic to and from the wanted VID:PIDs, plus the device map."""
    devices: dict[tuple[int, int], tuple[int, int]] = {}
    pending: dict[tuple[int, int, int], bytes] = {}         # control setups by IRP
    out, t0 = [], None
    for t, link, pkt in packets(data):
        if link != LINKTYPE_USBPCAP:
            continue
        u = usbpcap(pkt)
        if u is None:
            continue
        t0 = t if t0 is None else t0
        key = (u["bus"], u["dev"])
        d = u["data"]
        if u["xfer"] == XFER_CONTROL:
            if u["stage"] == STAGE_SETUP and not u["from_device"] and len(d) >= 8:
                if d[0] == 0x21 and d[1] == 0x09 and len(d) > 8:     # SET_REPORT, data with the setup
                    if key in devices and devices[key] in wanted:
                        out.append({"t": t - t0, "dir": "OUT", "what": f"SET_REPORT {d[3]:02X}:{d[2]:02X}",
                                    "dev": key, "data": d[8:]})
                else:
                    pending[(u["bus"], u["dev"], u["irp"])] = d[:8]
                continue
            if u["from_device"] and len(d) >= 12 and d[0] == 18 and d[1] == 1:
                devices[key] = struct.unpack_from("<HH", d, 8)
                continue
            setup = pending.pop((u["bus"], u["dev"], u["irp"]), None)
            if setup and u["from_device"] and d and key in devices and devices[key] in wanted:
                if setup[0] == 0xA1 and setup[1] == 0x01:
                    out.append({"t": t - t0, "dir": "IN", "what": f"GET_REPORT {setup[3]:02X}:{setup[2]:02X}",
                                "dev": key, "data": d})
            elif setup and not u["from_device"] and setup[0] == 0x21 and setup[1] == 0x09 and d \
                    and key in devices and devices[key] in wanted:
                out.append({"t": t - t0, "dir": "OUT", "what": f"SET_REPORT {setup[3]:02X}:{setup[2]:02X}",
                            "dev": key, "data": d})
        elif u["xfer"] == XFER_INTERRUPT and d and key in devices and devices[key] in wanted:
            into = bool(u["ep"] & 0x80)
            if into == u["from_device"]:                     # the completion that carries data
                out.append({"t": t - t0, "dir": "IN" if into else "OUT", "what": f"ep {u['ep']:#04x}",
                            "dev": key, "data": d})
    return out, devices


def file_runs(stock: bytes):
    """A finder for runs of the stock file inside frames: f(frame) -> (byte, offset, length) or None."""
    k = 8
    idx: dict[bytes, list[int]] = {}
    for f in range(len(stock) - k + 1):
        lst = idx.setdefault(stock[f:f + k], [])
        if len(lst) < 6:
            lst.append(f)

    def find(d: bytes):
        best = None
        for p in range(len(d) - k + 1):
            lst = idx.get(d[p:p + k])
            if not lst or len(lst) > 4:
                continue
            for f in lst:
                n = 0
                while p + n < len(d) and f + n < len(stock) and d[p + n] == stock[f + n]:
                    n += 1
                if best is None or n > best[2]:
                    best = (p, f, n)
        return best if best and best[2] >= 16 else None
    return find


def summary(lines, find, stock_len: int) -> str:
    hits = [(r, find(r["data"])) for r in lines if r["dir"] == "OUT"]
    data = [(r, h) for r, h in hits if h]
    if not data:
        return "no frame carries the stock file's bytes (another file, or packed / encrypted data)"
    starts = sorted({h[0] for _, h in data}, key=lambda b: -sum(1 for _, x in data if x[0] == b))
    offs = sorted(h[1] for _, h in data)
    steps = [b - a for a, b in zip(offs, offs[1:]) if b > a]
    step = max(set(steps), key=steps.count) if steps else 0
    return (f"{len(data)} of {len(hits)} frames sent carry the file (found by its unique bytes); "
            f"they start at byte {starts[0]} of the frame, about {step} bytes per frame; "
            f"file offsets seen {offs[0]:#x}..{offs[-1]:#x} of {stock_len:#x}")


def parse_id(s: str) -> tuple[int, int]:
    try:
        v, p = s.split(":")
        return int(v, 16), int(p, 16)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{s!r} is not VID:PID in hex") from None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("capture", type=Path)
    ap.add_argument("-d", "--device", type=parse_id, action="append",
                    help="VID:PID to show (repeatable; default 314B:03EC, the BY bootloader)")
    ap.add_argument("--devices", action="store_true", help="list the devices the capture saw")
    ap.add_argument("--json", action="store_true", help="one JSON object per report")
    ap.add_argument("--stock", type=Path, help="the firmware.bin the recording wrote: mark where its bytes are")
    a = ap.parse_args(argv)
    wanted = set(a.device or [BY_BOOTLOADER])
    try:
        lines, devices = reports(a.capture.read_bytes(), wanted)
    except (BadCapture, OSError) as e:
        print(f"refused: {e}", file=sys.stderr)
        return 1
    if a.devices:
        for (bus, dev), (vid, pid) in sorted(devices.items()):
            print(f"bus {bus} address {dev}: {vid:04X}:{pid:04X}")
        return 0
    if not any(v in wanted for v in devices.values()):
        names = ", ".join(f"{v:04X}:{p:04X}" for v, p in sorted(wanted))
        print(f"no {names} in this capture (no device descriptor seen for it); try --devices", file=sys.stderr)
        return 2
    find = None
    if a.stock:
        try:
            stock = a.stock.read_bytes()
        except OSError as e:
            print(f"refused: {e}", file=sys.stderr)
            return 1
        find = file_runs(stock)
    for r in lines:
        vid, pid = devices[r["dev"]]
        hit = find(r["data"]) if find and r["dir"] == "OUT" else None
        mark = f"  file {hit[1]:#07x}+{hit[2]} @{hit[0]}" if hit else ""
        if a.json:
            o = {"t": round(r["t"], 6), "device": f"{vid:04X}:{pid:04X}", "dir": r["dir"],
                 "what": r["what"], "data": r["data"].hex()}
            if hit:
                o["file"] = {"offset": hit[1], "length": hit[2], "at": hit[0]}
            print(json.dumps(o))
        else:
            print(f"{r['t']:12.6f} {vid:04X}:{pid:04X} {r['dir']:<3} {r['what']:<16} {r['data'].hex(' ')}{mark}")
    print(f"{len(lines)} reports", file=sys.stderr)
    if find:
        print(summary(lines, find, len(stock)), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
