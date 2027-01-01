---
name: flasher-limits
description: Decide whether this machine can do a real Soul HE USB flash. Use when asked to flash, restore, prove a USB install, or record USBPcap. Apply the Linux cloud-VM limit only on Linux. A Windows PC with no keyboard is not a Linux host. On Windows with the board attached, follow the product path for that board.
---

# Flasher limits

Soul HE is a **Windows** flasher. First check the **current machine**. Do not assume every session is a Linux cloud VM. A Windows PC with no keyboard is still Windows.

Read `source/docs/NOT-TESTED.md`, `source/README.md`, `source/desktop/README.md`, `source/app/README.md`, and `guide/Soul-HE-guide.md`. Pair this skill with `firmware-review` when a change touches images, backups, or hardware claims.

## Check the current machine

A real USB flash or restore is possible only when **all** of these are true:

- the OS is Windows
- Soul HE can run (the Windows program, or the documented Windows path)
- the Hall-effect keyboard is attached by cable

If the board is missing, this machine cannot prove a real USB flash. That is true on Linux and on Windows. It does **not** make a Windows PC a Linux host.

If they are all true, follow **Windows with the board attached**. Do not refuse a real install or restore just because some other workspace was a Linux VM.

## Windows with the board attached

Follow the product's own path for **this** board. Do not invent a second flashing procedure.

1. Use Soul HE as the product documents it: `guide/Soul-HE-guide.md`, `source/docs/FLASHING.md`, and the Windows program.
2. Read the way back for this board from the guide table **Can I go back?** and from `BACK` in `source/app/route.mjs`.
3. Keep a stock firmware copy only where the product requires one. Copies that the product does keep belong in `Documents\Soul HE\stock-backup`. If a **required** copy cannot be kept, the program stops and writes nothing. Keep that stop.
4. Install or restore only through the product's own path for that board.
5. Report what this machine actually did. Untried boards stay **Not tried on a real one yet** until that model has run on real hardware.

Do not require a stock firmware backup on every board. The product already documents boards that do not keep a stock copy:

- **Wooting and NuPhy:** their firmware cannot be saved. The way back is the maker's own updater. The owner ticks that they know this.
- **Settings-only boards:** nothing is installed. There is **Undo**, not a stock firmware write.
- **RongYuan:** follow `ryVerdict` in `source/app/casefree.mjs` and the card in `source/app/casefreeui.mjs`. Do not treat every missing-file RongYuan board as a no-way-back install.
  - On RongYuan's own USB ID (`3151`), if no stock copy is saved, the product may offer **Install Soul AT32 with no way back…** after the owner agrees. That is the only no-way-back case-shut install. The open-case path still saves the whole chip first.
  - On a brand's own USB ID (`ryCheck` boards such as MonsGeek/Akko `38EE`, Attack Shark `39AB`, VKMS, Hator, Cherry, MSI, VGN), a missing stock file does **not** allow that no-way-back install. Case-shut install stops until a **whole** stock copy is saved. That copy is the way back and also names the update mode. Without it, the product offers open the case once, and the whole chip is saved first.
  - A program-only stock file is not a whole copy on a brand's own USB ID.

Where the product does require a copy, do not skip it, swap copies between keyboards, or weaken a refuse-on-mismatch check.

## Windows without the board

This machine cannot prove a real USB flash. It is still Windows.

Do **not** offer `python3 source/tools/test_all.py` or `~/deps` on Windows. `source/tools/test_all.py` imports `fcntl`, which Windows Python does not provide, and `~/deps` is the Linux SDK path.

On Windows without the board, use the Windows checks the repo already documents:

- open the pages with `source/app/run.bat` (or `python run.py`) in Chrome or Edge, as `source/app/README.md` says
- press **Look around with a pretend keyboard** when there is no board
- read source, docs, coverage, and the owner guide

Those pretend-keyboard runs are **not a real keyboard**. Do not claim that Soul or stock firmware was written to a real board.

## Linux

Linux cannot prove a real USB flash. On Linux you can:

- read source, docs, coverage, and release notes
- run the Linux checks: `python3 source/tools/test_all.py --quick` from `source/` when Node, Playwright, and Python deps are present
- run Unicorn firmware checks and pretend USB devices when the fuller suite and toolchains are available (`python3 source/tools/test_all.py --deps ~/deps`)
- rebuild the owner guide PDF (see `guide-pdf`)

Those runs use **pretend keyboards**, **pretend chips**, and **chip emulators**. They screen the program. They are **not a real keyboard**.

## What not to claim without a real flash

Do not claim any of the following unless a Windows machine with that keyboard actually did it:

- a real Hall-effect keyboard was detected over USB
- Soul, or stock firmware, was written to a real board
- stock firmware was saved from a real maker server or a real chip
- a real restore put a keyboard back to typing
- Windows USBPcap recording of a maker updater
- driver install, two real keyboards on a hub, or Windows sign-out during a write

`source/docs/NOT-TESTED.md` already records that many of these were checked only with pretend devices, including on Linux. Keep that honesty.

If the task needs a real flash or restore and this machine cannot do it, say so and stop at source review, the checks that match this OS, and a list of what a Windows PC with the keyboard still has to show. Do not invent a flash result.

## What not to write

Do not provide:

- flash bypass steps
- a skip of a stock copy the product requires
- exploits, lock picking, or signature defeat
- unsigned-firmware install recipes
- a new flashing procedure that is not the product's own path

Owner install and restore steps already live in `guide/Soul-HE-guide.md`. Point there. Do not expand them into bypass steps, and do not weaken the product's "stop and write nothing" rules on boards that require a copy.

## How to report results

- Name the machine you checked: Windows with the board attached, Windows without the board, or Linux
- Name the checks or product steps you actually ran
- If you used pretend devices or emulators, say so
- Leave untried boards marked **Not tried on a real one yet**
- Leave real USB flash unproven until a Windows machine with that keyboard has done it
