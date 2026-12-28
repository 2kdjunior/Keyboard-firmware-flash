# Soul Instant 68 in the Soul HE program

The self-built keyboard: one USB processor (AT32F405) and three key processors
(STM32G431). The PC loads **one file into one processor**. The USB processor
carries the other three's program and writes it into them at the next start, so
nothing has to be picked. Checked with pretend devices only, never on a board.

## First load

1. Plug the board in with BOOT held. Windows needs *Install the recovery
   driver* once, the same step as every other board in recovery mode.
2. Press **Load Soul Instant 68** on the recovery-mode card and say yes.
3. The program reads the chip, writes, reads it back, restarts the board, waits
   up to 30 seconds for it and shows all four processors.

What it writes over:

| On the chip | What happens |
|---|---|
| nothing (new chip) | loaded |
| a load of this keyboard that stopped half way | finished |
| the same, with something after the program | replaced when it is the saved copy's; else its settings are kept (asks when another firmware was being replaced) |
| a Soul Instant 68 | loaded again, settings kept |
| another firmware | refused; only after *Save the whole chip* and a second yes, and then the whole chip is replaced |
| all zeros or a locked chip | refused |
| another chip than the AT32F405 with 256 KB, or two boards in recovery mode | refused |

An empty chip cannot say which board it is on. The card and the question before
the load say so in plain words; that is as far as it can be checked.

## Update

One press on the keyboard's card or the bar at the top. The keyboard goes to its
loader by itself. Only the program (from 0x08000800) is written: the start-up
check in the first 2 KB, the learnt key direction (0x08033800) and the settings
(0x08034000 and up) are not touched. If it stops half way, the start-up check
sends the keyboard back to the loader at the next plug-in, without BOOT, and the
card offers **Finish loading**.

## Processors

On the Settings page always; on Home after a load or when something is wrong.
Two readings of raw HID 0xBA half a second apart (`PROTOCOL.md`), so old trouble
is told apart from trouble now. The words for each load error are in
`app/instant.mjs` (`LOAD_ERRORS`), from `instant/loader/instant_loader.h`.

## Putting a new build in the program

    python3 build.py -k soul-instant          # makes build/soul-instant/soul-instant.bin
    python3 tools/bundle_instant.py           # the same version, not released yet
    python3 tools/bundle_instant.py --version 0.2.0
    node app/tests/instant_check.mjs

The script refuses a file that is damaged, for another board or without the key
processors' program. A build that has been released needs a new `--version`:
that is what makes the program offer it as an update.

Files: `app/instant.mjs` (rules), `app/instantui.mjs` (screens),
`app/instantbuild.mjs` (made by the script), `app/firmware/soul-instant/`.
Tests: `app/tests/instant_check.mjs`, `app/tests/instant_ui.cjs`.
