# One Soul per chip, for any keyboard with that chip

Until 2.28 every Soul image was built for one start address, and most for one
board. This is the general way: **one image per chip**, put at whatever
address the maker's bootloader starts its program from, with no board built
in. The key finder (`AT32-KEY-FINDER.md`) learns the wiring on the keyboard.

**None of this has run on a real keyboard yet.** "Emulator" below means: the
real image ran in the unicorn emulator against a model of the chip, came up on
USB with unknown wiring and answered the key finder.

## The table

| Chip | Image | Start address | Limits | How it gets on | Checked | Not proven |
|---|---|---|---|---|---|---|
| Artery AT32F402 / F405 | `any/at32f405` 126 KB | any, in steps of 512 bytes | 192 KB flash, 96 KB RAM, 110 keys | maker's updater, chip's ROM recovery, probe | emulator at 0x08005200 and 0x08010000 | each maker's bootloader |
| STM32F405 / F407, Geehy APM32F405 / F407 | `any/stm32f405` 98 KB | any sector start | 512 KB flash, 128 KB RAM, 110 keys | the same | emulator at 0x08004000 and 0x08020000 | Geehy's fast USB part is not used: 1000 Hz only |
| STM32F401 / F411 | `any/stm32f401` 97 KB | any sector start | 512 KB flash (not the 256 KB ones), 110 keys | the same | emulator at 0x08004000 and 0x08020000 | - |
| GigaDevice GD32F303 | `any/gd32f303` 87 KB | any 2 KB page | 256 KB flash, 48 KB RAM, 110 keys, 1 profile, 2 layers | maker's updater, probe (first 512 KB) | emulator at 0x08004000 and 0x0800A000 | the search for the USB pull-up pin, and USB on the inner oscillator |
| Nations N32G432 / G435 | `any/n32g43x` 86 KB | any 2 KB page | 128 KB flash, 32 KB RAM, **61 keys**, 1 profile, 2 layers | maker's updater, probe | emulator at 0x08002000 and 0x08004000 | USB on the inner oscillator |
| Nations N32H487 / H488 | `any/soul-n32h` | only 0x08008000 | 512 KB flash | Nations box; the probe can save it and put the save back | that build's own emulator test | how the probe recognises it: no ID word is published |
| Nuvoton M480 | `any/soul-m480` | only 0 | 512 KB flash | "Open the case once" box | own emulator test | see `NUVOTON.md` |
| WCH CH32V303 / V305 / V307 | `any/soul-ch32v*` (4 files) | 0x08000000, 0x08004000, 0x08005000 | 192 KB flash, 64 or 96 KB RAM | "Open the case once" box | own emulator test | see `CH32V.md` |
| HPMicro HPM5300 | `any/soul-hpm`, `any/soul-hpm-sparklink` | 0x80003000, 0x80021000 | 1 MB flash | "Open the case once" and SparkLink boxes | own emulator test | see `HPM.md`, `SPARKLINK.md` |
| WCH CH584 / CH585 | `any/soul-ch58x`, `any/soul-ch58x-hs` | only 0x5000 | 448 KB flash | RongYuan box | own emulator test | see `CH58X.md` |

The key finder is in every one of them.

The last five rows are not movable. On RISC-V an address is split over two
instructions, so there is one file per start address. The N32H48x build
shares its clock set-up and its start flag with the bootloader at
0x08008000, so another address needs another look at that bootloader.

## How an image moves

`fw/scripts/movable.py`, run by `build.py`:

1. The same object files are linked twice, at two start addresses. The words
   that differ are the list of words that hold an address. `-mword-relocations`
   keeps the compiler from splitting an address over two ARM instructions.
2. The list is applied and compared with **another real link** at several more
   addresses. One byte of difference stops the build. The SHA-256 of each of
   those links is in the `.json` under `proof`.
3. `app/anyfw.mjs` does the same moving in the program.
   `app/tests/anyfw_check.mjs` compares its result with those SHA-256 values.

`soulFor()` then fills in the image's settings block and works out the length
and CRC that Soul checks at every start. The settings block says where Soul's
own pages are, the ways back, and the crystal and USB port if known.

If the maker's file has a header, or a length or checksum the program
recognises, those are worked out again. An ending it can see but not work out
is refused. Encrypted files are refused.

### Where Soul's own pages go

Settings, wiring and light pages go behind the program, never in front of it.
Soul erases them itself, so it does not matter how far the maker's updater
erases. Pages the stock firmware names (its own settings and calibration) are
left alone when there is room. If there is no room, a note says so.

## The clock and the USB port

No image assumes a crystal.

- AT32F405: runs from its inner oscillator. The crystal is only for the fast
  USB port.
- F405 and F401 class: the crystal is worked out from the clock setting the
  bootloader left, else measured against an inner oscillator. With no crystal
  the inner oscillator runs USB.
- GD32F303 and N32G43x: the bootloader has already started the clock, so its
  setting tells the crystal. If it did not, the inner oscillator is used and
  kept in step with the PC's USB frames.
- If the PC does not answer, the next start tries the next clock source or the
  other USB port.

## The way back to the maker's updater

`app/bootentry.mjs` reads the stock program (it does not run it) and looks for
what it writes just before it restarts: a word in RAM, a backup register, a
flag in flash, a page it erases, or a jump. It found `0x96969696` at
`0x20017FFC` in the MAD Light 60 HE file. Soul then uses the same way for
"back to the updater" and for its rescue after failed starts.

When nothing is found, `soulFor()` says no and explains the last resort. If
the owner agrees (`selfErase: true`), Soul deletes its own first page when
asked for the updater. Most bootloaders then find no program and wait for one.
**If this one does not, the keyboard stays off until its case is opened.**

Not covered: Bytech's own way (it blanks a mark behind the program). Those
boards have their own box and their own build.

## The probe (case open once)

`app/probe/` over a CMSIS-DAP probe. It only reads until the whole chip has
been read twice and both reads match.

| Chip | Recognise | Save, write, put back | Soul for any keyboard |
|---|---|---|---|
| AT32F402 / F405 | yes | yes | yes |
| STM32F401 / F405 / F407 / F411, APM32F4 | yes | yes | yes |
| GD32F303 | yes | yes, first 512 KB | yes |
| N32G43x | yes | yes | yes |
| N32H48x | by its memory map | yes | no |
| M480 | its own path in the "Open the case once" box | yes | - |

- Soul goes behind the maker's bootloader. If the saved copy shows only one
  program, at the very start of the chip, nothing is written: it may be the
  maker's updater.
- A locked chip is refused. There is no mass erase and no unlock.
- The guard (`app/probe/guard.mjs`) checks every write on its own, whatever
  the flash code asks for.
- N32H48x flash needs 8 bytes in one store, which a probe cannot do from
  outside. A small routine of our own runs in the chip's RAM. The guard lets
  only that exact routine run, and only on the range being written.

## Known risks

- A maker's bootloader may check more than the file shows, and then not start
  Soul. By the updater: send the stock file again. By the probe: put the save
  back. An updater that stays closed needs the case opened.
- An updater may refuse a file longer than its own. `soulFor()` says when Soul
  is longer.
- The models of the chips were written from the makers' manuals and headers.
  A mistake there would be in the model and in Soul alike.

## Checks

    node app/tests/bootentry_check.mjs      # ways back, on built samples
    node app/tests/anyfw_check.mjs          # moving, checksums, refusals
    node app/tests/probe_more_check.mjs     # pretend chips on the probe
    python3 app/tests/n32h_stub_check.py    # the N32H48x routine, really run
    python3 fw/keyboards/soul-any-<chip>/tests/check_any_emu.py

`build.py --deps <SDKs> -k soul-any-<chip>` makes the movable images
again. The fixed files are copied from the normal build of each keyboard. The
N32G43x build needs the N32G43x SDK in `<SDKs>/n32g43x-sdk`.
