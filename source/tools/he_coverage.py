#!/usr/bin/env python3
"""Rebuild what is made from tools/he_coverage.csv, the master list of keyboards:
the counts and tables in docs/COVERAGE.md, and app/kblist.mjs (the list people
search in Soul HE).

    python3 tools/he_coverage.py            write both
    python3 tools/he_coverage.py --check    exit 1 if either is out of date

Edit a row in the CSV (`way` = known / open / learn / settings / never), run
`node app/tests/he_coverage_check.mjs --write` (checks it against the program
and refills the catalogue column), then run this.
In the page only the text between the <!-- coverage:... --> markers is replaced.
"""
import csv
import json
import os
import re
import sys
from collections import Counter, OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "he_coverage.csv")
DOC = os.path.join(HERE, "..", "docs", "COVERAGE.md")
LIST = os.path.join(HERE, "..", "app", "kblist.mjs")
LETTER = {"known": "A", "open": "B", "learn": "L", "settings": "S", "never": "X"}

TITLE = {
    "A": "A. Case shut",
    "B": "B. Open the case once",
    "L": "L. Learn it from the maker's updater",
    "S": "S. Settings only",
    "X": "X. Can't",
}
BLURB = {
    "A": "Soul HE knows how these keyboards update and offers it on screen. Only the MAD68 HE Limited, the MAD Light "
         "60 HE and (after opening the case once) the Attack Shark X68 HE have run Soul on a real one. All others "
         "pass in the emulator and in tests on a PC, and are marked \"Not tried on a real one yet\". \"Needs\" says "
         "what the owner must have. \"stock copy or one-way\" means: a stock file from the maker or from another owner "
         "of the same model, or a tick that says stock firmware can't come back.",
    "B": "The chip's own loader or a small USB probe puts Soul on, and the whole chip is saved first. RongYuan boards "
         "in this group go case shut as soon as a whole stock copy of the model is at hand.",
    "L": "Soul HE has no fixed route for these. The owner runs the maker's own updater once while Soul HE watches. "
         "The recording shows the stock firmware, the chip and how updates are sent. Soul is offered only if the "
         "chip fits and the stock firmware could be put back first. For keyboards whose chip nobody knows yet, "
         "the answer can still be no.",
    "S": "Soul can't go on (no Soul for the chip, or scrambled updates), but Soul HE can change the maker's own "
         "settings: press depth and Rapid Trigger. Nothing is installed.",
    "X": "Signed or scrambled updates, several chips, an 8-bit chip, no way back, or a chip Soul has no version for.",
}


def load():
    with open(CSV, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def counts_text(rows):
    c = Counter(r["status"] for r in rows)
    brands = len({r["brand"] for r in rows})
    return (f"**{len(rows)} models from {brands} brands.** "
            f"A (case shut): **{c['A']}**. B (open the case once): **{c['B']}**. "
            f"L (learn from the maker's updater): **{c['L']}**. S (settings only): **{c['S']}**. "
            f"X (can't): **{c['X']}**.")


def cell(s):
    return s.replace("|", "/").strip()


def tables(rows):
    out = []
    for st in "ABLSX":
        group = [r for r in rows if r["status"] == st]
        if not group:
            continue
        out.append(f"### {TITLE[st]} ({len(group)})\n")
        out.append(BLURB[st] + "\n")
        out.append("| Brand | Models | Chip | Needs | What's owed | Next step |")
        out.append("|---|---|---|---|---|---|")
        lines = OrderedDict()
        for r in sorted(group, key=lambda r: (r["brand"].lower(), r["chip"], r["needs"], r["owed"], r["next_step"], r["model"].lower())):
            k = (r["brand"], r["chip"], r["needs"], r["owed"], r["next_step"])
            lines.setdefault(k, []).append(r["model"])
        for (brand, chip, needs, owed, nxt), models in lines.items():
            out.append(f"| {cell(brand)} | {cell(', '.join(models))} | {cell(chip)} | {cell(needs)} | {cell(owed)} | {cell(nxt)} |")
        out.append("")
    return "\n".join(out)


def owed_text(rows):
    c = Counter((r["status"], r["owed"].split(":")[0]) for r in rows)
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


# ---- app/kblist.mjs: the list people search ----
SOUL_CHIP = re.compile(r"AT32F40[25]|APM32F405|CH32V30|HPM5\d|M48[04]|N32H4|N32G4|STM32F401|CH584|RY6602|W669", re.I)
UNSURE = re.compile(r"not known|probabl|likely|guess|maybe|not public|not checked|not published| or ", re.I)
WHY = [
    ("razer", r"impossible: Razer"), ("signed", r"impossible: signed"), ("encrypted", r"impossible: encrypted"),
    ("multi", r"impossible: multi"), ("small", r"impossible: 8-bit"), ("locked", r"impossible: no way back"),
    ("nothall", r"impossible: not Hall"), ("nochip", r"^port$"),
]


def code(r):
    """The verdict of one row, as a key of VERDICTS in app/kblist.mjs."""
    way = r["way"]
    if way == "known":
        return {"": "known", "stock file": "known-file", "stock copy or one-way": "known-copy"}[r["needs"]]
    if way == "open":
        return "open-ry" if "RY5088" in r["chip"] else "open"
    if way == "learn":
        return "learn" if SOUL_CHIP.search(r["chip"]) and not UNSURE.search(r["chip"]) else "learn-unknown"
    if way == "settings":
        return "settings"
    for k, pat in WHY:
        if re.search(pat, r["owed"]):
            return k
    raise SystemExit(f"{r['brand']} {r['model']}: no plain reason for owed \"{r['owed']}\"")


def tidy(name):
    return re.sub(r"\s*\[guess\]|\s*\(model code\)", "", name).strip()


def kblist(rows, old):
    m = re.search(r"// BEGIN LIST.*?\n(.*)// END LIST", old, re.S)
    if not m:
        raise SystemExit("app/kblist.mjs has no BEGIN LIST / END LIST markers")
    codes = []
    brands = OrderedDict()
    for r in sorted(rows, key=lambda r: (r["brand"].lower(), r["model"].lower())):
        c = code(r) + ("!" if r["tested"] == "real" else "")
        if c not in codes:
            codes.append(c)
        brands.setdefault(r["brand"], []).append((tidy(r["model"]), codes.index(c)))
    js = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    out = [f"const CODES = {js(codes)};", "const LIST = ["]
    for b, ms in brands.items():
        out.append(f"[{js(b)},{','.join(js(n) + ',' + str(c) for n, c in ms)}],")
    out += ["];", ""]
    return old[:m.start(1)] + "\n".join(out) + old[m.end(1):]


def main():
    rows = load()
    for r in rows:
        if LETTER.get(r["way"]) != r["status"]:
            raise SystemExit(f"{r['brand']} {r['model']}: letter {r['status']} does not match way {r['way']}")
    late = False
    for path, make in ((DOC, lambda old: render(old, rows)), (LIST, lambda old: kblist(rows, old))):
        with open(path, encoding="utf-8") as f:
            old = f.read()
        new = make(old)
        if "--check" in sys.argv:
            if new != old:
                late = True
                print(f"{os.path.basename(path)} is out of date: run python3 tools/he_coverage.py")
        else:
            with open(path, "w", encoding="utf-8") as f:
                f.write(new)
    if late:
        sys.exit(1)
    print("docs/COVERAGE.md and app/kblist.mjs are up to date" if "--check" in sys.argv else counts_text(rows).replace("**", ""))


if __name__ == "__main__":
    main()
