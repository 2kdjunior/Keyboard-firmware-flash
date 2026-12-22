# MCHOSE Ace 60 (Nations N32G43x): Soul N32G HE

Status: **research**. Not offered in the program. Built and checked in an
emulator only. It has never run on a real keyboard.

## The short version

- The MCHOSE Ace 60 (USB 41E4:2101) uses a Nations N32G43x chip. This is an
  ARM Cortex-M4F with 128 KB of flash and 32 KB of RAM.
- Hold **Fn + Esc** while you plug it in and it starts MCHOSE's own update
  mode (USB 41E4:2102). That mode takes a new program with no signature
  check. Its commands are public (backaround/ace60-re, MIT licence).
- Soul now has a build for this chip, **Soul N32G HE**
  (`fw/keyboards/soul-n32g`), and a writer for the update mode
  (`app/mchose.mjs`).
- It is not offered yet, because one thing is still not known: does Fn + Esc
  still work when the program on the keyboard is not MCHOSE's? (See "What is
  still not known".)

## How it would work

1. Save the maker's stock file first. This is the update file MCHOSE's web
   driver (M HUB) sends to the keyboard. Version 1.20 is known by its SHA-256
   (`ac7707b4…6835`). Soul will not erase anything until a stock file passes
   its checks.
2. Unplug the keyboard. Hold Fn + Esc and plug it in. It shows up as
   41E4:2102.
3. Soul sends five kinds of report, and nothing else:
   - erase: `81 07 E4 41 02 21 00`
   - write: `80 20` + offset (4 bytes) + 32 bytes
   - verify: `82 20` + offset + the same 32 bytes
   - end: `83 01 00 00 00`
   - exit: `84 01 00 00 00`

   The keyboard answers each one with `00 00` when it worked.
4. The update mode puts the file at 0x08004000. Its own code sits below that
   (0x08000000 to 0x08003FFF), and it cannot write there.
5. If any step fails, Soul stops and does **not** send "exit". The keyboard
   stays in update mode, so you can write the stock file straight away.

## The way back to stock

- **Neither the update mode nor MCHOSE's firmware can read the chip back.**
  The flash-read command (E0) that other MCHOSE boards answer is not handled
  in Ace 60 firmware 1.20 (HallJoy notes, MCHOSE_ACE60 LOG53). So the stock
  file is the only way back. That is why it must be saved first.
- From Soul: Soul's "leave" command (back to stock) erases Soul's whole
  program and all its own pages. It does this from RAM, erasing the first
  page (the vector table) **first**, then resets. The flash above the
  bootloader is then blank, as before the maker's file was first written. So
  MCHOSE's firmware will find its settings pages blank, not Soul's code. Then
  write the stock file through the update mode as above.
- By hand: Fn + Esc at plug-in, then the stock file. (This only works if the
  bootloader reads Fn + Esc itself. See below.)

## Safety net in Soul N32G

- The very first thing Soul does after reset is feed the watchdog. MCHOSE's
  bootloader may have started it already, and once started it can't be
  stopped (true of the sister Magger60 bootloader).
- Soul runs its own watchdog of about 2 seconds.
- If Soul is reset by the watchdog **twice in a row** without reaching a
  working USB connection, it erases its own first page and resets. A crash
  (HardFault) does the same. With no valid program to start, the bootloader
  should stay in update mode (this is how the sister Magger60 bootloader
  behaves [likely]).
- A start with no USB host (a charger, a switch box) is not counted.
- Soul only erases its own pages, never the bootloader. It never touches
  option bytes or read protection. The option-byte key register is never
  written. The emulator check confirms all of this for this build.

## What is still not known

1. **Who reads Fn + Esc?** If MCHOSE's program reads it (and not the
   bootloader), then once Soul is on, Fn + Esc does nothing. The only ways
   back are then Soul's own "leave" command and the safety net above. If
   those also failed and the bootloader does not check the program before
   starting it, the keyboard would need a debug probe (SWD) to fix. The
   sister Magger60 bootloader reads its keys itself (by ADC). That is a good
   sign, but it is not proof for the Ace 60.
2. **What the bootloader checks before it starts a program.** The Magger60
   bootloader looks for an "app-ID" word at a fixed place and checks the
   vector table. The Ace 60 may do the same. If it wants an ID that Soul's
   file lacks, Soul simply won't start. That is safe (the keyboard stays in
   update mode), but Soul would then need to copy that ID from the stock
   file.
3. **How far the erase goes.** The writer works either way (see
   `app/tests/mchose_check.mjs`). But it matters for what MCHOSE's firmware
   finds in its settings pages (0x08017000, 0x08017800, 0x0801A800) after a
   way back.

One look at the stock 1.20 image settles 1 and 2 for the most part. The
image is public, but this sandbox could not download it (cdn.mchose.com.cn
was blocked). One owner test settles the rest: put a harmless test program
on through the update mode and see whether Fn + Esc still brings the update
mode back.

## Limits of the build (32 KB of RAM)

The N32G43x has 32 KB of RAM, a third of what the AT32 boards have. To fit:

- up to 61 keys (the Ace 60 has 54 Hall keys per ace60-re), 1 profile, 2
  layers, 8 advanced keys, 16 macro steps;
- no Key Print recording (`SOUL_KP_KEYS=1`);
- no rest-noise measuring: a fixed noise floor instead (`SOUL_NOISE_KEYS=1`).

The finder refuses a wiring block with more keys than the build has room for.

Other open points: the clock assumes an 8 MHz crystal. Without one, it falls
back to the internal oscillator and the USB "crystal-less" mode. That mode is
from Nations' SDK headers and has not been tried.

## Pins

The key finder uses AT32 pin numbers. On this chip:

- PA, PB and PC are the same pins, except PA11 / PA12 (USB), PA13 / PA14
  (SWD) and PB14 / PB15 / PC14 / PC15, which are never used.
- PD2 is PD2.
- AT32 PF4 / PF5 are the N32G43x's PB14 / PB15.
- AT32 PF6 / PF7 are PD0 / PD1, but only on a board with no crystal.

The table is in `fw/src/hardware/n32g43x/soul_n32g_hw.c` and
`app/mchose.mjs` (`n32gPinName`). Both tests check it.

## Files

| File | What it is |
| --- | --- |
| `fw/hardware/n32g43x/` | board settings and TinyUSB's FSDEV port header (the USB block is the STM32F103 type) |
| `fw/src/hardware/n32g43x/` | start-up, clocks, flash, watchdog, safety net, pins, ADC |
| `fw/linker/n32g43x-mchose.ld` | program at 0x08004000, Soul's pages at the top of the flash |
| `fw/keyboards/soul-n32g/` | the build; `tests/check_n32g_emu.py` is the emulator check |
| `app/mchose.mjs` | file checks and the update-mode writer (research, not on screen) |
| `app/fake_mchose.mjs`, `app/tests/mchose_check.mjs` | pretend update mode and its test |
| `app/routes_mchose.mjs` | the catalogue rows (research) |

Build: `python3 build.py -k soul-n32g --deps <deps>`. Check:
`python3 fw/keyboards/soul-n32g/tests/check_n32g_emu.py build/soul-n32g/firmware.elf`
and `node app/tests/mchose_check.mjs`.

## Sources

- backaround/ace60-re (MIT): the chip name, the update-mode commands, 41E4:2102.
- Luminkey open-magger60 (Apache-2.0), BOOTLOADER_ANALYSIS.md: the same update
  protocol on a sister bootloader, how it decides to stay in update mode.
- HallJoy docs (AGPL; facts only, no code taken): the program at 0x08004000,
  2 KB pages, settings addresses, E0 not handled, the 1.20 file and its hash.
- Nations N32G43x SDK (BSD-style licence): register names and addresses.
  Used as headers only.
- TinyUSB (MIT): the FSDEV USB driver.
