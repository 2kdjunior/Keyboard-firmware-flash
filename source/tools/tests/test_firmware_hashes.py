"""Committed firmware files match the hashes the docs and sidecar files name.

No rebuild: this only reads the files already in the tree.

Run: python3 tools/tests/test_firmware_hashes.py
"""
import hashlib
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPO = ROOT.parent
DOC = ROOT / "docs" / "FIRMWARE-3.0.md"
APP_FW = ROOT / "app" / "firmware"
ROOT_FW = REPO / "firmware"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class FirmwareHashes(unittest.TestCase):
    def test_firmware_doc_matches_files(self):
        rows = re.findall(r"\| `([^`]+)` \| .* \| `([0-9a-f]{64})` \|", DOC.read_text())
        self.assertGreaterEqual(len(rows), 90)
        for rel, want in rows:
            path = APP_FW / rel
            self.assertTrue(path.is_file(), rel)
            self.assertEqual(sha256(path), want, rel)

    def test_root_firmware_sidecars(self):
        bins = sorted(ROOT_FW.glob("Soul68HE-v*.bin"))
        self.assertTrue(bins)
        for path in bins:
            sidecar = path.with_suffix(".sha256")
            self.assertTrue(sidecar.is_file(), sidecar.name)
            want = sidecar.read_text().split()[0]
            self.assertEqual(sha256(path), want, path.name)
        current = APP_FW / "Soul68HE-v2.19.bin"
        self.assertEqual(current.read_bytes(), (ROOT_FW / "Soul68HE-v2.19.bin").read_bytes())

    def test_any_json_hashes(self):
        folder = APP_FW / "any"
        for meta in sorted(folder.glob("*.json")):
            if meta.name == "fixed.json":
                data = json.loads(meta.read_text())
                for name, info in data.items():
                    path = folder / f"{name}.bin"
                    self.assertEqual(sha256(path), info["sha256"], path.name)
                    self.assertEqual(path.stat().st_size, info["size"], path.name)
                continue
            info = json.loads(meta.read_text())
            if "sha256" not in info:
                continue
            path = folder / info.get("file", meta.with_suffix(".bin").name)
            self.assertEqual(sha256(path), info["sha256"], path.name)


if __name__ == "__main__":
    unittest.main()
