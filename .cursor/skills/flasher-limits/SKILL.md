---
name: flasher-limits
description: Limits of Soul HE flasher verification. Use when asked to flash a keyboard, prove USB install or restore, record USBPcap, or treat this Linux VM as a real Windows flash host. Real USB flash cannot be proven on this Linux VM.
---

# Flasher limits

Soul HE is a **Windows** flasher. This workspace is a **Linux cloud VM**. Real USB flash, restore, and Windows USBPcap recording **cannot be proven here**.

Read `source/docs/NOT-TESTED.md`, `source/README.md`, and `guide/Soul-HE-guide.md` for what the product already treats as unproven. Pair this skill with `firmware-review` when a change touches images, backups, or hardware claims.

## What this VM can do

- Read source, docs, coverage, and release notes
- Run checks the repo already runs on Linux, including `python3 source/tools/test_all.py --quick` from `source/` when Node, Playwright, and Python deps are present
- Run Unicorn firmware checks and pretend USB devices when the fuller suite and toolchains are available (`python3 source/tools/test_all.py --deps ~/deps`)
- Rebuild the owner guide PDF (see `guide-pdf`)

Those runs use **pretend keyboards**, **pretend chips**, and **chip emulators**. They screen the program. They are **not a real keyboard**.

## What this VM cannot prove

Do not claim any of the following happened, or can be confirmed, on this machine:

- A real Hall-effect keyboard was detected over USB
- Soul, or stock firmware, was written to a real board
- Stock firmware was saved from a real maker server or a real chip
- A real restore put a keyboard back to typing
- Windows USBPcap recording of a maker updater
- The unsigned Windows `.exe` running on a real Windows desktop
- Driver install, two real keyboards on a hub, or Windows sign-out during a write

`source/docs/NOT-TESTED.md` already records that many of these were checked only with pretend devices, including on Linux. Keep that honesty.

If a task needs a real flash or a real restore, say so and stop at source review, Linux tests, and a list of what a Windows PC with the keyboard still has to show. Do not invent a flash result.

## What not to write

Do not provide:

- flash bypass or skip-the-backup steps
- exploits, lock picking, or signature defeat
- unsigned-firmware install recipes
- commands whose purpose is to write a real keyboard from this VM

Owner install and restore steps already live in `guide/Soul-HE-guide.md`. Point there. Do not expand them into a new flashing procedure, and do not weaken the product’s “stop and write nothing” rules.

## How to report results

When you finish work in this repo from this VM:

- Name the checks you actually ran
- Say they used pretend devices and/or emulators when that is true
- Leave untried boards marked **Not tried on a real one yet**
- Leave real USB flash unproven until a Windows machine with that keyboard has done it
