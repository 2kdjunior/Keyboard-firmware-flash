---
name: flasher-limits
description: Decide whether this machine can do a real Soul HE USB flash. Use when asked to flash, restore, prove a USB install, or record USBPcap. Apply the Linux cloud-VM limit only when the current machine cannot do a real USB flash. On Windows with the board attached, follow the repo's normal flash, backup, and restore path.
---

# Flasher limits

Soul HE is a **Windows** flasher. First check the **current machine**. Do not assume every session is a Linux cloud VM.

Read `source/docs/NOT-TESTED.md`, `source/README.md`, `source/desktop/README.md`, and `guide/Soul-HE-guide.md`. Pair this skill with `firmware-review` when a change touches images, backups, or hardware claims.

## Check the current machine

A real USB flash, backup, or restore is possible only when **all** of these are true:

- the OS is Windows
- Soul HE can run (the Windows program, or the documented Windows path)
- the Hall-effect keyboard is attached by cable

If any of those is missing, this machine cannot prove a real USB flash. That includes a Linux host, a cloud VM with no keyboard, and a Windows PC with no board plugged in.

If they are all true, follow the next section. Do not refuse a real install or restore just because some other workspace was a Linux VM.

## Windows with the board attached

Follow the repo's normal path. Do not invent a second flashing procedure.

1. Use Soul HE as the product documents it: `guide/Soul-HE-guide.md`, `source/docs/FLASHING.md`, and the Windows program.
2. Save the way back first. Stock copies belong in `Documents\Soul HE\stock-backup`. If a required copy cannot be kept, the program stops and writes nothing. Keep that stop.
3. Install or restore only through the product's own flash, backup, and restore path.
4. Report what this machine actually did. Untried boards stay **Not tried on a real one yet** until that model has run on real hardware.

Do not skip the stock backup, swap copies between keyboards, or weaken a refuse-on-mismatch check.

## When this machine cannot do a real USB flash

This is the Linux cloud-VM case, and any other host that lacks Windows plus the attached board.

On that machine you can:

- read source, docs, coverage, and release notes
- run checks the repo already runs there, including `python3 source/tools/test_all.py --quick` from `source/` when Node, Playwright, and Python deps are present
- run Unicorn firmware checks and pretend USB devices when the fuller suite and toolchains are available (`python3 source/tools/test_all.py --deps ~/deps`)
- rebuild the owner guide PDF (see `guide-pdf`)

Those runs use **pretend keyboards**, **pretend chips**, and **chip emulators**. They screen the program. They are **not a real keyboard**.

Do not claim any of the following happened on a machine that cannot do a real USB flash:

- a real Hall-effect keyboard was detected over USB
- Soul, or stock firmware, was written to a real board
- stock firmware was saved from a real maker server or a real chip
- a real restore put a keyboard back to typing
- Windows USBPcap recording of a maker updater
- the Windows `.exe` running on a real Windows desktop
- driver install, two real keyboards on a hub, or Windows sign-out during a write

`source/docs/NOT-TESTED.md` already records that many of these were checked only with pretend devices, including on Linux. Keep that honesty.

If the task needs a real flash or restore and this machine cannot do it, say so and stop at source review, local tests, and a list of what a Windows PC with the keyboard still has to show. Do not invent a flash result.

## What not to write

Do not provide:

- flash bypass or skip-the-backup steps
- exploits, lock picking, or signature defeat
- unsigned-firmware install recipes
- a new flashing procedure that is not the product's own path

Owner install and restore steps already live in `guide/Soul-HE-guide.md`. Point there. Do not expand them into bypass steps, and do not weaken the product's "stop and write nothing" rules.

## How to report results

- Name the machine you checked: Windows with the board attached, or a host that cannot do a real USB flash
- Name the checks or product steps you actually ran
- If you used pretend devices or emulators, say so
- Leave untried boards marked **Not tried on a real one yet**
- Leave real USB flash unproven until a Windows machine with that keyboard has done it
