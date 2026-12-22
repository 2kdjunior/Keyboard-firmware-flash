# Soul HPM: HPMicro HPM5300 keyboards (MelGeek and others)

**Status: beta (round 5). Built and checked in the emulator and in host tests.
Not yet run on a real keyboard. It is on screen in the open-the-case box on
the Home page (`app/opencaseui.mjs`).**

## How to install (beta, open the case once)

1. Unplug the keyboard and open the case.
2. Find the HPMicro chip and its two BOOT pins (on the HPM5300: PA02 and
   PA03). Boards often bring them out to pads marked BOOT, B0 / B1 or BT.
3. Pull PA03 (BOOT1) to 3.3 V through a resistor of about 1 to 10 kΩ, keep
   PA02 low, and plug in. The chip shows up as HPMicro recovery mode
   (USB 34B7:0005).
4. In Soul HE, Home page, "HPMicro HPM5300 keyboards" box: press **Find the
   chip in recovery mode**.
5. Press **Save the whole chip**. It reads all 1 MB twice; both must match.
   It stops if the chip is locked, signed, encrypted, or reads blank. Keep
   the file it saves.
6. Press **Install Soul HPM**. It first checks, in one blank part of the
   flash, that the chip erases before it writes. Then it writes Soul, reads
   everything back, and restarts. The key finder opens.

The way back: the same recovery mode, then **Put the saved copy back**
(from this session, the kept copy, or the saved file).

If you can't find the pins: send a sharp photo of the whole board (both
sides, chip markings readable) first. Don't guess with a wire.

## Which keyboards

MelGeek's Hall effect keyboards run on an HPMicro chip. It is a RISC-V
chip, most likely the HPM5300 family (HPM5361 or HPM5321 with 1 MB of flash
inside the package). Only the MADE68 Pro's update file has been looked at
closely. The others most likely use the same chip:

| Keyboard | USB ID | No case opening? | Open the case once? |
|---|---|---|---|
| MelGeek MADE68 Pro | 0416:0110 | No | Yes, beta (if not locked) |
| MelGeek MADE68 Air | 0416:0114 | No | Yes, beta (if not locked) |
| MelGeek Real67 | 0416:0112 | No | Yes, beta (if not locked) |
| WLMOUSE Ying75, Chilkey Slice75 HE (SparkLink XS117) | 36A7:F887, 1CA3:0701 | Later (older SparkLink loader) | Yes, beta (if not locked) |
| MelGeek Mojo, CYBER, Pixel HE and others | various 0416:xxxx | No | Maybe, if the chip is the same |
| ATK BITYUAN | - | No | Out of scope: it has several chips |

## Why there is no install with the case shut

MelGeek's updater (Hive) only takes MelGeek's own `.mg` files, and part of
each `.mg` is encrypted. There is no known way to give it a file MelGeek
didn't make.

## The open-the-case-once route

Every HPMicro chip has a recovery mode in its ROM. Nobody can erase it. The
chip picks it at start-up from two pins:

- On the HPM5300 the pins are PA02 and PA03 (BOOT0 and BOOT1).
- Both low: normal start from flash.
- PA03 high and PA02 low: ROM recovery mode ("ISP"). The chip then shows up
  on USB as an HID device, 34B7:0005.

So you open the case once, pull PA03 high (for example with a wire from a
3.3 V pad, through a resistor of about 1 to 10 kΩ), and plug in.

After the first install, no more case opening. Soul HPM can start the ROM
recovery mode by itself (the same "update mode" command as Soul AT32), and
updates go on the same way.

Where the pins sit on each MelGeek board is not known yet. A photo of the
board is needed.

## What the PC side does (app/hpmisp.mjs)

It only uses three ROM commands: set up flash, write memory and read memory.
These are the commands the open hpm_isp tool uses. It never reads or writes
the chip's OTP fuses, and it never sends any other command.

1. **Check the chip.** USB 34B7:0005 means HPM5300. Any other HPMicro chip
   is refused before anything is sent.
2. **Read the whole flash twice.** Both reads must give the same 1 MB. If the
   chip will not let the flash be read, we stop. MelGeek's own update file
   cannot be the way back, because part of it is encrypted. So no full copy
   means no install.
3. **Check the stock firmware.** We stop if:
   - the boot header is missing or is a kind we don't know;
   - the stock firmware is signed. That means secure boot is on, and Soul
     cannot be signed with MelGeek's key;
   - the program looks encrypted (very high entropy). That means the chip
     decrypts its flash as it runs (EXIP), and Soul would not run;
   - the flash reads as all blank or all zeros.
4. **Build the image.** We keep the stock flash set-up block (the first
   4 KB). Soul's boot header takes the stock version numbers, so a version
   floor in the chip still lets Soul start.
5. **Write the whole 1 MB**, then read it all back. If one byte is wrong,
   it says so and the saved copy can go back on.
6. **Put stock back** (`restoreStock`): writes the saved copy and reads it
   all back.

Why "signed stock = stop" is safe: if the stock program is not signed and
the keyboard starts, the chip is not enforcing secure boot. If it is signed,
we cannot know, so we stop.

The install refuses unless it is called with `beta: true` (or `research:
true`). Only the open-the-case box calls it, after its own checks
(`app/opencase.mjs`): whole chip read twice, stock checked, and a one-sector
erase-before-write test in a blank part of the flash (at or above 256 KB).
If that test fails, nothing else is written; the test sector may be left
holding a pattern, which is a blank area the stock firmware does not use.

## The firmware (fw/keyboards/soul-hpm)

- **Chip layer:** `fw/hardware/hpm5300/` and `fw/src/hardware/hpm5300/`.
  It is built with hpm_sdk (BSD-3) and runs at 480 MHz. USB is high speed
  through hpm_sdk's TinyUSB driver.
- **Flash:** flash writes go through the chip's ROM functions. The firmware
  can never write below its own settings pages.
- **Key finder:** the same one as Soul AT32. The keyboard learns its wiring
  when it runs, so the same key finder screen works. Pins have AT32-style
  names inside the firmware. `app/hpmpins.mjs` turns them into real
  HPM5300 pad names.
- **Pins never used:**
  - PA02/PA03 (BOOT)
  - PA04 to PA08 (debug port)
  - PA24 to PA31 (USB and the flash)
  - ports X and Y

## Checks run

- `python3 build.py -k soul-hpm` builds. The image is 124,928 bytes.
- `fw/keyboards/soul-hpm/tests/check_hpm_emu.py` passes 28 of 28 checks. It
  boots the real image in a RISC-V emulator up to the main loop, with stand-in
  chip parts. It checks:
  - flash writes stay inside Soul's own pages;
  - the pin map;
  - the ADC;
  - the recovery-mode jump;
  - that the OTP is never touched.
- `node app/tests/hpmisp_check.mjs` passes 58 of 58 checks, against a pretend
  ROM. It covers back-up, install, verify and restore, plus every refusal.
- Round 5: `node app/tests/opencase_hpm_check.mjs` (31 checks) and the
  page test `app/tests/opencase_hpm_ui.cjs` (11 checks): save twice, install,
  hand-over to the key finder, way back from the session copy, the kept copy
  and a file, a locked / signed / blank chip, a ROM that does not erase.
- The Soul AT32 builds are unchanged, and their host tests still pass.

## Not known yet (needed before anyone tries it)

- Which exact chip, and where PA02/PA03 are on each board. A board photo is
  needed.
- Whether MelGeek turned on secure boot or blocked flash reads. Steps 2 and 3
  above find this out safely.
- Whether the ROM erases flash before writing. We think it does, because
  hpm_isp has no erase command. The box now tests it on one blank sector
  before writing Soul, and the read-back catches it too.
- The pin map is a guess: which ADC channel is on which pad, and the pull
  resistor setting.
- MelGeek may have changed the recovery-mode USB ID in OTP. The program then
  won't see the chip, and does nothing.
- The data cache is off for now, and USB has only been checked in the
  emulator.
