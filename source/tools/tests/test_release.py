"""The scripts in .github/workflows/release.yml with a pretend gh and made-up programs.

Run: python3 tools/tests/test_release.py
"""
import hashlib
import json
import os
import re
import subprocess
import tempfile
import textwrap
import unittest
import unittest.mock
from pathlib import Path

FLOW = Path(__file__).resolve().parents[3] / ".github/workflows/release.yml"
CHECKS = FLOW.with_name("checks.yml")
# gh as far as the script uses it. releases.json: { tag: [[name, state, digest or null], ...] }
GH = r'''#!/usr/bin/env python3
import json, os, re, subprocess, sys
a, d = sys.argv[1:], os.environ["FAKE"]
rel = json.load(open(d + "/releases.json"))
open(d + "/calls", "a").write(json.dumps(a) + "\n")
if a[:2] == ["release", "view"]: sys.exit(0 if a[2] in rel else 1)
if a[:2] == ["release", "create"] and a[a.index("--target") + 1] in os.environ.get("REFUSE", "").split(): sys.exit("HTTP 403: Resource not accessible by integration")
if a[:2] in (["release", "create"], ["release", "upload"]): sys.exit(0)
if a[0] == "api":
    m = re.search(r"/releases/tags/(.+)$", a[1])
    out = {"assets": [dict(name=n, state=s, digest=g) for n, s, g in rel[m[1]]]} if m else [{"sha": "commit-of-" + re.search(r"path=([^&]+)", a[1])[1]}]
    sys.exit(subprocess.run(["jq", "-r", a[a.index("--jq") + 1]], input=json.dumps(out), text=True).returncode)
sys.exit(9)
'''


def job(name, text=None):
    """One job's lines, by its indent"""
    out, on = [], False
    for x in (text or FLOW.read_text()).split("\njobs:\n")[1].splitlines():
        if x[:2] == "  " and x[2:3] not in (" ", "#", ""):
            on = x == f"  {name}:"
        if on:
            out.append(x)
    return "\n".join(out) + "\n"


def script(name):
    return textwrap.dedent(job(name).split("        run: |\n")[1])


@unittest.skipUnless(FLOW.exists(), "no .github in this copy")
class Release(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)
        (self.dir / "bin").mkdir()
        (self.dir / "bin/gh").write_text(GH)
        (self.dir / "bin/gh").chmod(0o755)
        self.up = self.dir / "upload"
        self.up.mkdir()
        self.sums = {}
        for v in ("9.9.0", "9.10.0", "9.2.0"):
            name, parts = f"Soul-HE-{v}.exe", [f"{v} part {i};".encode() for i in range(1, 12)]
            for i, b in enumerate(parts, 1):
                (self.up / f"{name}.part{i}").write_bytes(b)
            self.sums[v] = hashlib.sha256(b"".join(parts)).hexdigest()
            (self.up / f"{name}.sha256").write_text(f"{self.sums[v]}  {name}\n")
            (self.up / f"Soul-HE-{v}.md").write_text(f"# Soul HE {v}\nnotes\n")
        self.addCleanup(lambda: [Path(f"/tmp/Soul-HE-{v}.exe").unlink(missing_ok=True) for v in self.sums])

    def go(self, releases, version="", checks="success"):
        """The jobs in their order. checks: how they end, when they run"""
        (self.dir / "releases.json").write_text(json.dumps(releases))
        (self.dir / "calls").write_text("")
        env = {**os.environ, "PATH": f"{self.dir}/bin:{os.environ['PATH']}", "FAKE": str(self.dir), "VERSION": version,
               "GITHUB_SHA": "todays-push", "GITHUB_REPOSITORY": "me/it", "GH_TOKEN": "x"}
        (self.dir / "out").write_text("")
        run = lambda name, **more: subprocess.run(["bash", "-c", script(name)], cwd=self.dir, env={**env, **more}, capture_output=True, text=True)
        r = run("which", GITHUB_OUTPUT=str(self.dir / "out"))
        self.out = dict(x.split("=", 1) for x in (self.dir / "out").read_text().splitlines())
        if r.returncode == 0:
            r = run("release", COMMIT=self.out["commit"], CHECKS=checks if self.out["check"] == "true" else "skipped")
        calls = [json.loads(x) for x in (self.dir / "calls").read_text().splitlines()]
        return r, [c for c in calls if c[:2] in (["release", "create"], ["release", "upload"])]

    def good(self, v):
        return [[f"Soul-HE-{v}.exe", "uploaded", f"sha256:{self.sums[v]}"]]

    def test_newest_only_on_its_own_commit(self):
        r, did = self.go({})          # 9.9.0 and 9.2.0 are gone as well: they stay gone
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(len(did), 1)
        self.assertEqual(did[0][2:4], ["v9.10.0", "/tmp/Soul-HE-9.10.0.exe"])
        self.assertIn("commit-of-upload/Soul-HE-9.10.0.exe.sha256", did[0])
        self.assertIn("--latest=true", did[0])

    def test_a_refused_commit_goes_on_the_push(self):
        own = "commit-of-upload/Soul-HE-9.10.0.exe.sha256"
        with unittest.mock.patch.dict(os.environ, REFUSE=own):
            r, did = self.go({})
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([d[d.index("--target") + 1] for d in did], [own, "todays-push"])
        self.assertEqual(did[0][2:4], did[1][2:4])
        with unittest.mock.patch.dict(os.environ, REFUSE=own + " todays-push"):
            r, did = self.go({})
        self.assertNotEqual(r.returncode, 0)          # refused twice: said, not hidden
        with unittest.mock.patch.dict(os.environ, REFUSE=own):
            r, did = self.go({}, checks="failure")
        self.assertEqual((r.returncode, did), (1, []))   # no way round the checks

    def test_there_already(self):
        r, did = self.go({"v9.10.0": self.good("9.10.0")})
        self.assertEqual((r.returncode, did), (0, []), r.stdout + r.stderr)

    def test_missing_exe_is_added(self):
        for assets in ([], [["notes.txt", "uploaded", None]], [["Soul-HE-9.10.0.exe", "starter", None]]):
            r, did = self.go({"v9.10.0": assets})
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertEqual([d[:4] for d in did], [["release", "upload", "v9.10.0", "/tmp/Soul-HE-9.10.0.exe"]])

    def test_another_exe_is_an_error(self):
        r, did = self.go({"v9.10.0": [["Soul-HE-9.10.0.exe", "uploaded", "sha256:0"]]})
        self.assertEqual((r.returncode, did), (1, []))
        self.assertIn("::error::", r.stdout)

    def test_an_older_one_only_when_asked(self):
        r, did = self.go({"v9.10.0": self.good("9.10.0")}, "9.2.0")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(did[0][2], "v9.2.0")
        self.assertIn("commit-of-upload/Soul-HE-9.2.0.exe.sha256", did[0])
        self.assertIn("--latest=false", did[0])   # the program asks GitHub for the latest release
        r, did = self.go({}, "1.2.3")
        self.assertEqual((r.returncode, did), (1, []))

    def test_waits_for_the_checks(self):
        r, did = self.go({})
        self.assertEqual(self.out, {"commit": "commit-of-upload/Soul-HE-9.10.0.exe.sha256", "check": "true"})
        for bad in ("failure", "cancelled", "skipped", ""):
            for there in ({}, {"v9.10.0": []}):       # not there, or there without its .exe
                r, did = self.go(there, checks=bad)
                self.assertEqual((r.returncode, did), (1, []), bad)
                self.assertIn("the checks on commit-of-upload/Soul-HE-9.10.0.exe.sha256 did not pass", r.stdout)
            r, did = self.go({}, "9.10.0", bad)       # typed in is no way round them
            self.assertEqual((r.returncode, did), (1, []), bad)
            r, did = self.go({"v9.10.0": self.good("9.10.0")}, checks=bad)
            self.assertEqual((r.returncode, did), (0, []), "out already: nothing to stop")
        r, did = self.go({}, "9.2.0", "failure")      # out before: today's checks say nothing about it
        self.assertEqual((r.returncode, self.out["check"], did[0][2]), (0, "false", "v9.2.0"))

    def test_the_jobs_fit_together(self):
        which, checks, release = job("which"), job("checks"), job("release")
        for x in ("commit: ${{ steps.which.outputs.commit }}", "check: ${{ steps.which.outputs.check }}", "id: which"):
            self.assertIn(x, which)
        for x in ("needs: which", "if: ${{ needs.which.outputs.check == 'true' }}", "uses: ./.github/workflows/checks.yml", "ref: ${{ needs.which.outputs.commit }}"):
            self.assertIn(x, checks)
        for x in ("needs: [which, checks]", "!cancelled()", "COMMIT: ${{ needs.which.outputs.commit }}", "CHECKS: ${{ needs.checks.result }}", "contents: write"):
            self.assertIn(x, release)
        self.assertNotIn("contents: write", FLOW.read_text().replace(release.strip(), ""))
        self.assertNotIn("secrets", re.sub(r"(?m)#.*", "", FLOW.read_text() + CHECKS.read_text()))
        called = CHECKS.read_text()
        for x in ("workflow_call:", "ref: ${{ inputs.ref }}", "|| github.run_id }}"):   # a second release doesn't stop the first one's checks
            self.assertIn(x, called)
        self.assertIn("fetch-tags: true", called)
        self.assertIn("fetch-depth: 0", called)
        self.assertIn("firmware", called)

    def test_broken_parts(self):
        (self.up / "Soul-HE-9.10.0.exe.part3").write_bytes(b"x")
        r, did = self.go({})
        self.assertEqual((r.returncode, did), (1, []))


if __name__ == "__main__":
    unittest.main()
