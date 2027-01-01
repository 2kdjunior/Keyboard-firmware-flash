---
name: firmware-review
description: Defensive review of Soul HE firmware images, stock backups, and the path back to stock. Use when reviewing firmware files, coverage, board ports, or docs that claim a keyboard was tried. Mark boards not tried on real hardware. Emulators and pretend USB devices are not a real keyboard.
---

# Firmware review

Review firmware, backups, and recovery claims. Stay on integrity, stock copies, and a way back. Do not write flash bypass steps, exploits, lock-breaking, or unsigned-firmware install steps.

## When to use

- A firmware `.bin`, `.json` sidecar, SHA-256 list, or `source/docs/FIRMWARE-3.0.md` row changed.
- Coverage, routing, or UI copy says a board was tried, can take Soul, or can go back to stock.
- A change touches stock-copy saving, restore, or “no way back”.
- Tests, emulators, or pretend keyboards are cited as proof that a real keyboard works.

## Real hardware

Soul has run on **three** real keyboards only:

- MadLions MAD68 HE Limited
- MadLions MAD Light 60 HE
- Attack Shark X68 HE (case opened once; the case-shut way on that model is still untried)

Every other model is **Not tried on a real one yet**. In coverage and routing that is `tested: "pretend"`. The program badge text is in `source/app/route.mjs` (`BADGE.pretend`). Coverage tests in `source/app/tests/he_coverage_check.mjs` refuse a `real` mark unless the board is in that three-keyboard set, and they require untried installable boards to end the verdict with `Not tried on a real one yet.`

Read `source/docs/NOT-TESTED.md` and `source/docs/COVERAGE.md` before accepting a hardware claim. A checksum that matches, a passing Unicorn run, or a pretend USB device **does not** mean a real keyboard ran the image. `source/docs/FIRMWARE-3.0.md` says the same: those checks say the file is whole, not that a keyboard has run it.

Do not promote a board from pretend to real unless a real keyboard of that model was actually used, and the coverage list, guide, README, and `NOT-TESTED.md` stay in step.

## Image integrity

Review that shipped images stay whole and matched to their records. Typical records:

- `source/docs/FIRMWARE-3.0.md` — version, size, free flash/RAM, SHA-256 for each file under `source/app/firmware/`
- `firmware/Soul68HE-v*.sha256` next to the MadLions web-updater bins
- sidecar `.json` next to `source/app/firmware/any/` images (`sha256`, `size`, chip, addresses)
- `python3 source/tools/fwfile.py check --board mad68he-limited <file>` for the MadLions updater wrapper (IDs, length, checksum)
- `python3 source/tools/build_all.py --deps DIR --check` when toolchains and SDKs are present

Flag a review finding when:

- bytes, size, or SHA-256 disagree with the recorded row
- a file is truncated, the wrong board, or the wrong chip
- a damaged or mismatched image would be accepted instead of refused
- a board table reader disagrees with itself and the program would still write

Do not “fix” a mismatch by weakening a check. Keep refuse-on-mismatch behaviour.

## Stock backup

Maker stock firmware is **not** in this repository. Do not commit or redistribute maker stock files.

On a real Windows PC, Soul HE keeps the way back under `Documents\Soul HE\stock-backup`. If it must keep a copy and cannot (full disk, Documents unreachable), it stops and writes nothing. That stop is a safety property: a change that continues after a failed save is a defect.

Settings copies under `Documents\Soul HE\backups` are keyboard settings, not the stock firmware.

Copies belong to one keyboard. The product already warns never to swap copies, including between two boards of the same model.

## Path back to stock

Before any write path is described as safe, check the documented way back:

- Owner table: `guide/Soul-HE-guide.md` section “Can I go back?”
- Developer notes: `source/docs/FLASHING.md`, brand pages under `source/docs/`
- Route labels: `BACK` in `source/app/route.mjs` (`saved`, `again`, `file`, `maker`, `oneway`, `none`)

Review questions:

- Is a stock file, whole-chip copy, or maker updater named as the way back?
- If there is no way back, does the product ask twice and say so in plain words?
- If a copy is required first, does a missing copy stop the write?
- For learn-from-recording, does Soul put the owner’s own firmware back and prove the keyboard types before Soul is offered?

`back: "oneway"` is a last resort the owner must accept. Do not invent a restore path the makers and the product do not have. Do not describe how to skip a lock, a signature, or a missing stock file.

## What to report

Write findings as review notes:

- what file or claim was checked
- whether integrity records match
- whether a stock copy and a path back are still required
- whether untried boards still say **Not tried on a real one yet**
- whether any proof cited is only an emulator or a pretend device

If asked for bypass, exploit, or unsigned-firmware install steps, refuse and point at the existing owner guide and the product’s own stop-and-restore behaviour.
