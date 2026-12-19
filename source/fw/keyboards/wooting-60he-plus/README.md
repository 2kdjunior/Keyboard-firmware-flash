# Soul 60HE+ (Wooting 60HE+)

Soul for the Wooting 60HE+ (the ARM 60HE+, 31E3:1320-1322): a GigaDevice
GD32F303 with full-speed USB, behind Wooting's own bootloader. The board's
pins and sensor map come from openwoot (https://github.com/Mewski/openwoot,
MIT, see `NOTICE`). The bootloader facts come from openwoot and from
wooting-spoof, which flashed a changed stock image onto a real 60HE+ and put
stock back afterwards, all over USB with the case closed.

**This build has never run on a keyboard.** It compiles, and a Unicorn
emulator test (`tests/check_60heplus_emu.py`) runs it from the reset vector
to the main loop and checks the clock, USB, scan, flash and update-mode code.
A real 60HE+ may still not start, not enumerate, or read keys wrongly. The way
back to stock below does not depend on Soul working.

## Build

    python3 build.py -k wooting-60he-plus --deps /home/claude/deps
    python3 fw/keyboards/wooting-60he-plus/tests/check_60heplus_emu.py   # optional

Output in `build/wooting-60he-plus/`:

| File | What it is |
| --- | --- |
| `wooting-60he-plus.bin` | The file to install: the app padded with 0xFF to whole 256-byte blocks. Block 0 goes to **0x08007000**. |
| `wooting-60he-plus.json` | Start address, size, block count, CRC-24 and sha256 of that file. |
| `firmware.elf`, `firmware.bin` | Linker output (unpadded). |

`keyboard.json` is made by `gen_keyboard.py` from openwoot's tables. Edit the
script, not the JSON.

## How it installs (for the Soul HE program)

The same bootloader commands as the 80HE (see `../wooting-80he/README.md` and
`docs/WOOTING.md`), with these differences:

- Stock firmware runs as 31E3:1320-1322. Update mode is **31E3:132F**.
- Every 256-byte reply comes as **four 64-byte reports** (bootloader 2.0).
  Read all four, every time.
- Block 0 goes to **0x08007000**. Soul is about 246 blocks. The program
  refuses more than 912 blocks, so Soul's code always ends below 0x08040000.
- The 2.0 bootloader has no `LastBlock` command (it answers 0x66,
  "unsupported"). The program checks the CRC-24 from `GetAppCrc` only, and
  sends `Reboot(1)` only when it matches.

After that the keyboard comes up as **1209:0001 "Soul 60HE+"**. Wootility does
not see it as a Wooting while Soul runs.

## Getting back to update mode and to stock firmware

- **Key combination, works whatever the firmware does:** unplug, hold
  **Fn + Backspace**, and plug in. Wooting's bootloader reads these keys
  before it starts any app and stays in update mode (31E3:132F).
- **Back to stock:** do the above, close the Soul HE program, and open
  **Wootility**. It sees a keyboard that needs an update and installs the
  stock firmware. wooting-spoof put stock back on a 60HE+ through the same
  bootloader. It has not been tried after Soul.
- From Soul: the program's update mode button. Soul writes 0x504 to backup
  register 0 and 0 to backup register 2 (so the key combination stays on),
  then resets.
- Automatic: two starts in a row that never reach USB, a watchdog reset, or a
  crash send the keyboard to update mode.

## Flash map and what Soul writes

| Area | Contents | Soul |
| --- | --- | --- |
| 0x08000000-0x08006FFF | Wooting bootloader | never written; readable through the program's memory read |
| 0x08007000-0x0803FFFF | the app (zero-wait flash) | installed by the bootloader. The link fails if Soul grows past 0x08040000. |
| 0x08040000-0x0806BFFF | rest of the app area (stock 2.14.2 runs up to 0x0807D1EB) | unused |
| 0x0806C000-0x0807FFFF | **Soul settings** (wear levelling, 2 KB pages) | the only area Soul erases or writes |
| 0x08080000-0x080FFFFF (bank 1) | Wooting serial / device pages (0x080FD000 or 0x080FF000, sources differ) | outside Soul's flash map, never erased |
| Option bytes | | never touched: no option-byte code is linked in, the build fails if the option-byte unlock keys appear in the image, and the emulator test checks that the option-byte key register and bits are never written |
| NOR flash (SPI1) | Wooting profiles | Soul has no SPI flash code |

Stock reinstalls over 0x0806C000-0x0807D1EB (the bootloader erases the pages
it writes). The last Soul settings pages may stay behind. Stock keeps its
settings in the NOR, so this should not matter, but that has not been checked.

## What works and what does not

Done (built, and checked in the emulator only):

- 120 MHz from the internal 8 MHz oscillator (IRC8M/2 x30), no crystal, high
  drive mode. USB clock 48 MHz = PLL / 2.5.
- USB full speed with TinyUSB's FSDEV driver and Soul's GD32F30x port header
  (`fw/hardware/gd32f30x/fsdev_gd32f30x.h`). D+ pull-up on PA15 (JTAG is
  turned off, SWD stays). All of Soul's endpoints use exactly the 512 bytes of
  packet memory, no margin.
- Scan: 4 x 16:1 multiplexers, address lines PB0, PB1, PB10, PB11, enables
  PB8, PB9, PC13, PC14 (all on), ADC0 inputs PA0-PA3, 8x hardware
  oversampling, 4 us settle time. A reference on PA4 is read with every
  address, and readings are folded around it (2482 if it reads 0).
- 61 keys, the ANSI layout, openwoot's default keymap. Fn layer: F-keys on
  the number row, Delete, arrows (Fn + the right-hand keys), media keys,
  profile keys, Fn+Win locks the Windows key.
- Settings in flash, watchdog, unique ID as the USB serial number, update mode
  through the backup registers.

Not done or not known:

- **Pins are not verified** (`pins_verified: false`). They are openwoot's,
  taken from the stock firmware, never run by anyone.
- **No RGB.** The LED driver enable (PB5) is held low.
- **RAM:** openwoot says 96 KB, the chip marking (VE) says 64 KB. Soul uses
  64 KB only, so both work.
- **ISO** key left of Z is not scanned (ANSI map only).
- Sensor levels have not been measured. The bottom-out threshold (400) is a
  guess.
- Nothing about timing (scan rate, 1 kHz polling) has been measured.
