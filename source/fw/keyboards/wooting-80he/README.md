# Soul 80HE (Wooting 80HE)

Soul for the Wooting 80HE: a GigaDevice GD32F425 with a USB3300-class ULPI
transceiver, behind Wooting's own bootloader. The board's pins, its sensor map
and the bootloader's rules come from openwoot
(https://github.com/Mewski/openwoot, MIT, see `NOTICE`).

**This build has never run on a keyboard.** It compiles, and a Unicorn
emulator test (`tests/check_80he_emu.py`) runs it from the reset vector to the
main loop and checks the scan, flash and update-mode code. A real 80HE may
still not start, not enumerate, or read keys wrongly. The way back to stock
below does not depend on Soul working.

## Build

    python3 build.py -k wooting-80he --deps /home/claude/deps
    python3 fw/keyboards/wooting-80he/tests/check_80he_emu.py   # optional

Output in `build/wooting-80he/`:

| File | What it is |
| --- | --- |
| `wooting-80he.bin` | The file to install: the app padded with 0xFF to whole 256-byte blocks. Block 0 goes to **0x08008000**. |
| `wooting-80he.json` | Start address, size, block count, CRC-24 and sha256 of that file. |
| `firmware.elf`, `firmware.bin` | Linker output (unpadded). |

`keyboard.json` is made by `gen_keyboard.py` from openwoot's tables. Edit the
script, not the JSON.

## How it installs (for the Soul HE program)

Soul is installed by Wooting's bootloader, the same way Wootility installs
stock firmware. The program needs to:

1. Put the board in update mode. From stock firmware: feature report 1
   `01 D1 DA 02 00 00 00 00` on 31E3:1400, interface 2, usage page 0xFF55.
   From Soul: the program's normal "update mode" command (Soul then writes
   0x504 to RTC backup register 0 and resets). Or by hand: the key
   combination below.
2. Wait for **31E3:140F** (usage page 0xFFFF), up to 20 s.
3. `Ping`, `Version`, `Unlock(0xFFAAFFBB)`, `StartUpload(blocks)`, then each
   256-byte block followed by `WriteBlock(i)`, block 0 at 0x08008000.
4. Read `LastBlock` (must be blocks - 1) and `GetAppCrc`. The CRC must equal
   the `crc24` in `wooting-80he.json`: an XMEGA-style CRC-24 over the padded
   file as 16-bit little-endian words,
   `crc = ((crc << 1) & 0xFFFFFE) ^ word ^ (0x80001B if crc & 0x800000 else 0)`,
   starting at 0. Test values: bytes 1,2,3,4 give 0x000001, and bytes 0..255
   give 0xEF3F62.
5. Only if both match, `Reboot(1)` to mark the upload complete.

The bootloader does not check the image itself. The CRC check in step 4 is the
only check. Until step 5 the board stays in update mode, even when it is
unplugged and plugged in again. At most 3936 blocks fit. Soul uses about 257.

After that the keyboard comes up as **1209:0001 "Soul 80HE"** (Soul's own
IDs, raw HID usage page 0xFFAB). It does not answer as a Wooting
(31E3:1400). Wootility does not see it as a Wooting while Soul runs.

## Getting back to update mode and to stock firmware

- **Key combination, works whatever the firmware does:** unplug, hold
  **Pause** (the top-right key) and **Right arrow**, and plug in. Wooting's
  bootloader reads these keys before it starts any app and stays in update
  mode (31E3:140F).
- **Back to stock:** do the above, close the Soul HE program, and open
  Wootility. It sees a keyboard that needs an update and installs the stock
  firmware. openwoot's author confirmed this on hardware with openwoot
  installed (openwoot `docs/flashing.md`). It has not been tried with Soul,
  but Soul leaves the bootloader alone, so it is the same path.
- From Soul: hold **Esc** while plugging in, or use the program's update
  mode button.
- Automatic: two starts in a row that never reach USB (resets without a power
  cut), a watchdog reset, or a crash (HardFault) send the keyboard to update
  mode. Since 2.12 the start counters live in RTC backup register 19, which
  keeps its value through any reset short of a power cut; before, they were
  in RAM, which Wooting's bootloader probably overwrote. The bootloader uses
  backup registers 0-2; that it leaves register 19 alone is likely but not
  proven.

A 0x504 update-mode request covers one start only. After an interrupted
upload the bootloader stays in update mode on every start until an upload
completes.

## Flash map and what Soul writes

| Area | Contents | Soul |
| --- | --- | --- |
| 0x08000000-0x08007FFF (sectors 0-1) | Wooting bootloader | never written; readable through the program's memory read |
| 0x08008000-0x0807FFFF | the app (zero-wait flash) | installed by the bootloader. The link fails if Soul grows past 0x08080000. |
| 0x08080000-0x080BFFFF | rest of the app area | unused |
| 0x080C0000-0x080DFFFF (sector 10) | **Soul settings** (wear levelling: 16 KB virtual, 64 KB log) | the only sector Soul erases or writes |
| 0x080E0000-0x080FFFFF (sector 11) | Wooting serial page (0x080FE000), bootloader completion marker (0x080FF000) | outside Soul's flash map, never erased |
| Option bytes | | never touched: no option-byte code is linked in, and the build fails if the option-byte unlock keys appear in the image |
| W25Q64 NOR (SPI) | Wooting profiles, device info | Soul has no SPI flash code |

Installing stock again leaves sector 10 holding Soul's settings. Stock firmware
keeps its settings in the NOR, so this should not matter, but that has not been
checked.

`flash.c` refuses any erase or write below 0x080C0000 or in sector 11. It
turns off GD32F425 page-erase mode (FMC_PECFG) before every sector erase,
because the bootloader may leave it on. It stretches the watchdog while a
sector erase runs.

## What works and what does not

Done (built, and checked in the emulator only):

- 200 MHz from the 25 MHz crystal (PLL /25 x400 /2), regulator high-drive mode.
- USB high speed through the ULPI PHY (TinyUSB DWC2, XCVRDLY, VBUS sensing
  off with the VBUS-ignore bit left clear as stock firmware and openwoot have
  it, PHY line PC10), with Wooting's own GD32F4 TinyUSB fixes (no wrong
  STALL, in-order EP0, reset seen at its start, resume on the first SOF,
  mode-mismatch interrupt cleared at once, Wooting's FIFO layout):
  fw/hardware/gd32f4xx/tinyusb_wooting.py, listed in docs/WOOTING.md. The
  IN/OUT livelock fix and the HID OUT re-arm are already in TinyUSB 0.20.0;
  the emulator test checks both.
- Scan: 6 x 16:1 multiplexers on PA8-PA11, all enabled together. ADC0 inputs
  PA0, PA1, PA2, PC1, PC5, PC4, 2x oversampled. Readings are folded around
  2048 because a sensor moves either way from 2048 depending on the magnet. 4
  us settle time.
- 84 keys, the ANSI layout, with openwoot's default keymap. The Wooting Mode
  key (right of F12) is `PF_NEXT`, which cycles through the profiles. Fn layer:
  Fn+1-4 select profiles 1-4. Fn+M/,/. and Fn+Mode/PrtSc/Pause give mute,
  volume down and volume up. Fn+J/K/L and Fn+Ins/PgUp/Del/PgDn are media
  keys. Fn+arrows give PgUp, Home, PgDn and End. Fn+Win locks the Windows key.
- Settings in sector 10, watchdog, unique ID as the USB serial number, update
  mode through the RTC backup register.
- 8 kHz reports at high speed (interval 125 us), and the program is told the
  link runs at high speed (STATS and the skipped-poll counter use it).
- State left behind by the bootloader, which jumps to Soul without a reset,
  is cleared at start: interrupt mask and priorities, the process stack,
  fault traps.
- Today's Soul (2.12 core, not the lean build): live learning, event log,
  Echo Guard, tournament profiles, statistics.

Not done or not known:

- **No RGB.** The IS31FL3741 enable line (PB8) is held low, so the LEDs stay
  dark.
- **ISO:** the extra key left of Z is not scanned. The ANSI map leaves its
  sensor out, and an unused input might float. The ISO key next to Enter
  works: it reads the same sensor as ANSI `\` and sends the same code.
  **JIS:** the three extra keys are not scanned, and a few keys have ANSI
  codes. Remap them in the program.
- **Wootility identification is not answered.** Soul runs as 1209:0001, so
  Wootility does not see a Wooting until the key combination puts the board in
  update mode.
- Sensor levels have not been measured. The rest level calibrates itself. The
  bottom-out threshold (400) is a guess, and so is the Esc bootmagic margin.
- The DWC2 ID and hardware registers on the GD32F425 are assumed to read as
  zero, as on other GigaDevice parts, so the build supplies them as constants
  (`hardware/gd32f4xx/dwc2_gd32f4.h`). The FIFO size (4 KB) and endpoint count
  (6) are from openwoot.
- Nothing about timing (scan rate, 8 kHz polling) has been measured.
