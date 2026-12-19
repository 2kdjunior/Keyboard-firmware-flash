"""tools/by_capture.py against made-up USBPcap captures (pcapng and pcap).

Run: python3 tools/tests/test_by_capture.py
"""
import io
import json
import struct
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools"))
import by_capture as bc  # noqa: E402


def usb(irp, from_dev, bus, dev, ep, xfer, data=b"", stage=None):
    hlen = 28 if xfer == 2 else 27
    h = struct.pack("<HQIHBHHBBI", hlen, irp, 0, 0, 1 if from_dev else 0, bus, dev, ep, xfer, len(data))
    if xfer == 2:
        h += bytes([stage])
    return h + data


def devdesc(vid, pid):
    return bytes([18, 1, 0x00, 0x02, 0, 0, 0, 64]) + struct.pack("<HHH", vid, pid, 0x0100) + bytes([1, 2, 0, 1])


def frame(*head):
    f = bytearray(64)
    f[:len(head)] = bytes(head)
    f[63] = (0xFF - sum(f[:63])) & 0xFF
    return bytes(f)


ENTER = frame(0x09, 0x7F, 0xAA, 0x55)
PASS = frame(0x22, 0x11, 0, 0, 0, 0, 5)
REPLY = frame(0x22, 0x01, 0x4B, 0x42, 0x11, 0, 0, 0, 0, 5)


def session():
    """Normal-mode board on address 3, BY bootloader on address 5, a mouse on 4."""
    return [
        usb(1, False, 1, 3, 0x80, 2, bytes([0x80, 6, 0, 1, 0, 0, 18, 0]), 0),
        usb(1, True, 1, 3, 0x80, 2, devdesc(0x372E, 0x103E), 3),
        usb(2, True, 1, 4, 0x80, 2, devdesc(0x046D, 0xC077), 3),
        usb(3, False, 1, 3, 0x02, 1, ENTER),                        # 7F AA 55 to the board
        usb(3, True, 1, 3, 0x02, 1),
        usb(4, False, 1, 4, 0x81, 1),
        usb(4, True, 1, 4, 0x81, 1, bytes(8)),                     # the mouse
        usb(5, True, 1, 5, 0x80, 2, devdesc(0x314B, 0x03EC), 3),
        usb(6, False, 1, 5, 0x01, 1, PASS),                         # password to the bootloader
        usb(6, True, 1, 5, 0x01, 1),
        usb(7, False, 1, 5, 0x81, 1),
        usb(7, True, 1, 5, 0x81, 1, REPLY),                        # its answer
        usb(8, False, 1, 5, 0x00, 2, bytes([0x21, 9, 0x02, 2, 0, 0, 64, 0]) + frame(2, 0x30), 0),
        usb(8, True, 1, 5, 0x00, 2, b"", 3),
        usb(9, False, 1, 5, 0x80, 2, bytes([0xA1, 1, 0x03, 1, 0, 0, 64, 0]), 0),
        usb(9, True, 1, 5, 0x80, 2, frame(3, 0x31), 3),
        usb(10, False, 2, 5, 0x01, 1, frame(0x55)),                 # bus 2 address 5: unknown device
    ]


def pcapng(pkts, be=False, tsresol=None):
    e = ">" if be else "<"

    def block(t, body):
        body += b"\0" * (-len(body) % 4)
        n = len(body) + 12
        return struct.pack(e + "II", t, n) + body + struct.pack(e + "I", n)
    out = block(0x0A0D0D0A, struct.pack(e + "IHHq", 0x1A2B3C4D, 1, 0, -1))
    opts = b""
    if tsresol is not None:
        opts = struct.pack(e + "HH", 9, 1) + bytes([tsresol, 0, 0, 0]) + struct.pack(e + "HH", 0, 0)
    out += block(1, struct.pack(e + "HHI", bc.LINKTYPE_USBPCAP, 0, 65535) + opts)
    out += block(1, struct.pack(e + "HHI", 1, 0, 65535))           # an Ethernet interface, ignored
    for i, p in enumerate(pkts):
        ts = 1_000_000 + i * 1000
        out += block(6, struct.pack(e + "IIIII", 0, ts >> 32, ts & 0xFFFFFFFF, len(p), len(p)) + p)
    out += block(6, struct.pack(e + "IIIII", 1, 0, 0, 4, 4) + b"\xde\xad\xbe\xef")
    return out


def pcap(pkts):
    out = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, bc.LINKTYPE_USBPCAP)
    for i, p in enumerate(pkts):
        out += struct.pack("<IIII", 1, i * 1000, len(p), len(p)) + p
    return out


class Capture(unittest.TestCase):
    def check(self, data, wanted={bc.BY_BOOTLOADER}):
        lines, devices = bc.reports(data, wanted)
        return [(r["dir"], r["what"], r["data"]) for r in lines], devices

    def test_bootloader_only(self):
        got, devices = self.check(pcapng(session()))
        self.assertEqual(devices[(1, 5)], (0x314B, 0x03EC))
        self.assertEqual(got, [("OUT", "ep 0x01", PASS), ("IN", "ep 0x81", REPLY),
                               ("OUT", "SET_REPORT 02:02", frame(2, 0x30)),
                               ("IN", "GET_REPORT 01:03", frame(3, 0x31))])

    def test_board_too(self):
        got, _ = self.check(pcapng(session()), {bc.BY_BOOTLOADER, (0x372E, 0x103E)})
        self.assertEqual(got[0], ("OUT", "ep 0x02", ENTER))
        self.assertEqual(len(got), 5)

    def test_formats(self):
        ref = self.check(pcapng(session()))[0]
        self.assertEqual(self.check(pcapng(session(), be=True))[0], ref)
        self.assertEqual(self.check(pcapng(session(), tsresol=9))[0], ref)
        self.assertEqual(self.check(pcap(session()))[0], ref)

    def test_times(self):
        lines, _ = bc.reports(pcapng(session()), {bc.BY_BOOTLOADER})
        self.assertAlmostEqual(lines[0]["t"], 0.008, places=6)         # 8 packets after the first
        lines, _ = bc.reports(pcapng(session(), tsresol=9), {bc.BY_BOOTLOADER})
        self.assertAlmostEqual(lines[0]["t"], 8e-6, places=9)

    def test_refuses(self):
        for data in (b"", b"hello world, not a capture file", pcapng(session())[:-3],
                     pcapng(session())[:28] + b"\xff\xff\xff\xff" + pcapng(session())[32:]):
            with self.assertRaises(bc.BadCapture):
                bc.reports(data, {bc.BY_BOOTLOADER})

    def test_cli(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "c.pcapng"
            f.write_bytes(pcapng(session()))
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                self.assertEqual(bc.main([str(f)]), 0)
            self.assertIn("314B:03EC OUT ep 0x01", out.getvalue())
            self.assertIn("4 reports", err.getvalue())
            out = io.StringIO()
            with redirect_stdout(out), redirect_stderr(io.StringIO()):
                self.assertEqual(bc.main([str(f), "--json"]), 0)
            self.assertEqual(json.loads(out.getvalue().splitlines()[0])["data"], PASS.hex())
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(bc.main([str(f), "--devices"]), 0)
            self.assertEqual(out.getvalue().count("bus 1"), 3)
            with redirect_stderr(io.StringIO()):
                self.assertEqual(bc.main([str(f), "-d", "1234:5678"]), 2)
                f.write_bytes(b"junk" * 10)
                self.assertEqual(bc.main([str(f)]), 1)


    def test_stock_marks(self):
        # a made-up file sent 40 bytes per frame from byte 8, little-endian offset at byte 2
        stock = bytes((i * 131 + (i * i >> 7)) & 255 for i in range(4000))
        pkts = [usb(1, True, 1, 5, 0x80, 2, devdesc(0x314B, 0x03EC), 3)]
        for n, off in enumerate(range(0, len(stock), 40)):
            fr = bytearray(64)
            fr[0:2] = b"\x24\x00"
            fr[2:6] = struct.pack("<I", 0x08008000 + off)
            fr[6:8] = b"\xee\xee"
            chunk = stock[off:off + 40]
            fr[8:8 + len(chunk)] = chunk
            pkts += [usb(100 + n, False, 1, 5, 0x01, 1, bytes(fr)), usb(100 + n, True, 1, 5, 0x01, 1)]
        with tempfile.TemporaryDirectory() as d:
            f, s = Path(d) / "c.pcapng", Path(d) / "firmware.bin"
            f.write_bytes(pcapng(pkts))
            s.write_bytes(stock)
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                self.assertEqual(bc.main([str(f), "--stock", str(s)]), 0)
            lines = out.getvalue().splitlines()
            self.assertIn("file 0x00028+40 @8", lines[1])
            self.assertIn("start at byte 8 of the frame, about 40 bytes per frame", err.getvalue())
            self.assertIn("100 of 100 frames", err.getvalue())
            s.write_bytes(bytes(4000))
            err = io.StringIO()
            with redirect_stdout(io.StringIO()), redirect_stderr(err):
                bc.main([str(f), "--stock", str(s)])
            self.assertIn("no frame carries the stock file", err.getvalue())


if __name__ == "__main__":
    unittest.main()
