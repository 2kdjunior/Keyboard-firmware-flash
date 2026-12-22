#!/usr/bin/env python3
"""Rebuild the generated parts of docs/COVERAGE.md from tools/he_coverage.csv.

    python3 tools/he_coverage.py            rewrite the tables and counts in docs/COVERAGE.md
    python3 tools/he_coverage.py --check    exit 1 if docs/COVERAGE.md is out of date

The CSV is the master list. Edit a row's status there (A/B/C/D), run
`node app/tests/he_coverage_check.mjs --write` (checks it against app/devices.mjs
and refills the catalogue column), then run this.
Only the text between the <!-- coverage:... --> markers is replaced.
"""
import csv
import os
import re
import sys
from collections import Counter, OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "he_coverage.csv")
DOC = os.path.join(HERE, "..", "docs", "COVERAGE.md")

TITLE = {
    "A": "A. Works with the case shut (beta in Soul HE)",
    "B": "B. Works after opening the case once",
    "C": "C. Soul is built for the chip, but the route is still research",
    "D": "D. No route yet",
}
BLURB = {
    "A": "Soul HE offers these today through the maker's own updater or the chip's own update mode. "
         "Only the MAD68 HE Limited and the MAD Light 60 HE have run Soul on a real keyboard so far; "
         "the rest are built and checked in the emulator and host tests, untested on hardware.",
    "B": "Soul AT32 goes on through the Artery chip's own recovery mode: open the case once, hold the BOOT pad "
         "while plugging in. The whole chip is saved first. Most of these become A when Soul HE has a stock copy "
         "(the maker's update file) or knows the maker's update-mode ID.",
    "C": "A Soul build exists for the chip (CH32V, HPM, M480, N32G, N32H, CH58x, Bytech, Sonix overlay, Soul AT32), "
         "but Soul HE does not offer it on screen yet. The last column says what is missing.",
    "D": "No Soul build fits yet, or nothing is known about the chip. \"impossible\" means the maker locked it "
         "(signed or encrypted updates), it is not one chip, or there is no way back to stock.",
}


def load():
    with open(CSV, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def counts_text(rows):
    c = Counter(r["status"] for r in rows)
    brands = len({r["brand"] for r in rows})
    return (f"**{len(rows)} models from {brands} brands.** "
            f"A (case shut): **{c['A']}**. B (open case once): **{c['B']}**. "
            f"C (built, research): **{c['C']}**. D (no route): **{c['D']}**.")


def cell(s):
    return s.replace("|", "/").strip()


def tables(rows):
    out = []
    for st in "ABCD":
        group = [r for r in rows if r["status"] == st]
        if not group:
            continue
        out.append(f"### {TITLE[st]} ({len(group)})\n")
        out.append(BLURB[st] + "\n")
        out.append("| Brand | Models | Chip | What's owed | Next step |")
        out.append("|---|---|---|---|---|")
        lines = OrderedDict()
        for r in sorted(group, key=lambda r: (r["brand"].lower(), r["chip"], r["owed"], r["model"].lower())):
            k = (r["brand"], r["chip"], r["owed"], r["next_step"])
            lines.setdefault(k, []).append(r["model"])
        for (brand, chip, owed, nxt), models in lines.items():
            out.append(f"| {cell(brand)} | {cell(', '.join(models))} | {cell(chip)} | {cell(owed)} | {cell(nxt)} |")
        out.append("")
    return "\n".join(out)


def owed_text(rows):
    c = Counter((r["status"], r["owed"].split(":")[0]) for r in rows if r["status"] != "A")
    out = ["| Status | What's owed | Models |", "|---|---|---|"]
    for (st, owed), n in sorted(c.items(), key=lambda kv: (kv[0][0], -kv[1])):
        out.append(f"| {st} | {owed} | {n} |")
    return "\n".join(out)


def render(doc, rows):
    parts = {"counts": counts_text(rows), "tables": tables(rows), "owed": owed_text(rows)}
    for name, body in parts.items():
        pat = re.compile(rf"(<!-- coverage:{name} -->\n)(?:.*?\n)?(<!-- /coverage:{name} -->)", re.S)
        if not pat.search(doc):
            raise SystemExit(f"COVERAGE.md has no <!-- coverage:{name} --> markers")
        doc = pat.sub(lambda m: m.group(1) + body.rstrip("\n") + "\n" + m.group(2), doc)
    return doc


def main():
    rows = load()
    with open(DOC, encoding="utf-8") as f:
        old = f.read()
    new = render(old, rows)
    if "--check" in sys.argv:
        if new != old:
            print("docs/COVERAGE.md is out of date: run python3 tools/he_coverage.py")
            sys.exit(1)
        print("docs/COVERAGE.md is up to date")
        return
    with open(DOC, "w", encoding="utf-8") as f:
        f.write(new)
    print(counts_text(rows).replace("**", ""))


if __name__ == "__main__":
    main()
