# Soul CH58x: RongYuan "RY6602" boards (WCH CH584)

**Status: research. Built and checked in an emulator and in host tests.
It has never run on a keyboard, and the program does not offer it.**

Some newer RongYuan boards (Attack Shark K86 HE dev 4094, X85, M86, AK029 V2,
the Epomaker TH80 V2, the COOLKILLER CK75SE) carry a chip printed "RY6602".
It is a WCH CH584M: a RISC-V chip with 448 KB of program flash, 96 KB of RAM
and full-speed USB. RongYuan's own boot sits in the first 20 KB and takes a
new program over USB with the case shut. It checks nothing but a 16-byte
chip label, so it starts Soul too.

This page says what was built, how the install would work, how the way back
works, and what is still missing.

## What was built

| Part | Where |
|---|---|
| Chip layer: registers, start-up, clocks, flash, ADC, watchdog, safety net | `fw/hardware/ch58x/`, `fw/src/hardware/ch58x/` |
| USB driver for the CH58x full-speed controller (TinyUSB has none) | `fw/src/hardware/ch58x/dcd_ch58x.c` |
| Linker script for RongYuan's layout | `fw/linker/ch58x-soul.ld` |
| The keyboard build (110 keys, 4 profiles, the universal key finder) | `fw/keyboards/soul-ch58x` |
| Emulator check (78 checks) | `fw/keyboards/soul-ch58x/tests/check_ch58x_emu.py` |
| PC side: the write through RongYuan's boot, research only | `app/ry6602.mjs` |
| Pretend keyboard and its test (69 checks) | `app/fake_ry6602.mjs`, `app/tests/ry6602_check.mjs` |
| Catalogue rows (all "research") | `app/routes_ry6602.mjs`; `app/devices.mjs` lists the boot 3151:5057 |

Build it:

```
PATH=/path/to/xpack-riscv-none-elf-gcc/bin:$PATH python3 build.py -k soul-ch58x --deps ../deps
python3 -I fw/keyboards/soul-ch58x/tests/check_ch58x_emu.py build/soul-ch58x
node app/tests/ry6602_check.mjs
```

`build.py` writes `build/soul-ch58x/soul-ch58x.bin` (the program from flash
0x5000) and `soul-ch58x.json` (size, CRC, route `rongyuan-boot`,
`offer: false`).

Soul's key logic (`src/soul_at32.c`, the finder, the scan) is the same code
as Soul AT32 HE, unchanged. The chip layer turns the finder's pin numbers into
CH58x pins with one fixed table (`soul_ch58x_hw.c`; `app/ry6602.mjs` has the
same table and the test checks they agree). Finder analog channel *n* is the
CH584's analog input AIN*n*. The USB pins (PB10, PB11) and the boot pin
(PB22) are never used.

## Flash layout

| Flash | What | Who writes it |
|---|---|---|
| 0x00000-0x03FFF | RongYuan's boot | nobody (Soul refuses) |
| 0x04000-0x04FFF | flag page: 0x55AA55AA at 0x4000 = "stay in the boot"; board id at 0x4004 | the stock firmware or Soul, only to go to the boot |
| 0x05000 | Soul's program: a jump, then the vector table from 0x5004 | RongYuan's boot |
| 0x051A0 | Soul's info block "SOULCH58" (size, CRC, own pages) | build.py |
| 0x05300 | the 16-byte chip label the boot checks: `CH584M 1KKB 1M  ` | build.py |
| 0x54000-0x5FFFF | Soul's own pages: wiring block, SOULWIRE, settings | Soul |
| 0x60000-0x6FFFF | the stock firmware's own area | nobody (Soul refuses) |

The boot erases 0x5000-0x5FFFF before it writes, so Soul's own pages go
with it. The PC reads them from Soul first (read-memory command) and sends
them back inside the next program, so an update keeps the wiring and the
settings. Soul never writes outside its own pages and the flag page.

## How the install would work

1. The stock firmware is asked who it is (`8F`): its board id says the
   model (`app/ry_platforms.mjs`). Only RY6602 boards are considered.
2. **The maker's stock file has to be loaded first.** The chip's read-out is
   locked and the boot has no read command, so nothing can save the stock
   program from the keyboard. The stock file (from RongYuan's server, or the
   maker's update package) is the only way back. `flashRy6602()` refuses
   without it, refuses a Soul file in its place, and refuses a file with no
   CH58x label.
3. The stock firmware is sent `7F 55 AA 55 AA` (byte 7 = the inverted sum).
   It writes the flag and restarts in RongYuan's boot, USB 3151:5057. The
   boot erases the program at once.
4. The program goes over: `BA C0` (chunk count, length), the program in
   64-byte chunks (the last one padded with zeros), `BA C2` (count, 32-bit
   byte sum, length). The boot answers `55` (written and read back), `AA`
   (sum wrong), `BB` (label wrong) or `CC` (read-back error). Nothing else is
   ever sent to it; `BA FF` (which writes 0x4004) never.
5. After a good write the boot clears its flag and starts the program.

If the label of the stock program differs from Soul's, Soul is sent with the
stock program's label (the boot compares against its own copy). A stock
program for a CH585 is refused: Soul CH58x is built for the CH584.

## The way back

- **Soul to stock:** Soul's leave command (mode 1) erases its wiring page,
  writes the flag and restarts in the boot; the PC sends the stock program
  through the same boot (`restoreStock()`).
- **Soul update:** leave (mode 0), read Soul's pages first, send the new
  Soul with them.
- **An install cut short** (cable pulled, PC asleep): the flag stays set
  until a good write, so the keyboard comes back in the boot on every power
  up. Write again, or put the stock file back.
- **Case open, last resort:** the PB22 pad ("J2" on the TH80 V2) starts WCH's
  own ROM loader (1A86:55E0). It can rewrite everything, but it can't read
  the chip either.

## Safety net (so a Soul that does not work on a board can be replaced with the case shut)

`fw/src/hardware/ch58x/rescue.c`:

- A start counts as failed until a PC has set the keyboard up over USB. The
  count lives in `R8_GLOB_RESET_KEEP`, which every reset but a power-on
  keeps. After 3 failed starts in a row the keyboard goes to RongYuan's boot
  by itself.
- A PC that resets the bus but has not set the keyboard up 5 s later: a
  restart (the next failed start). With no PC at all (a charger) nothing
  happens: Soul never erases itself for want of a PC.
- The chip's 8-bit watchdog (about 0.54 s at 62.4 MHz) resets a hang. A
  100 ms SysTick interrupt feeds it only while the main loop has run in the
  last 4 s, so a long recalibration goes through but a stuck main loop does
  not. Flash writing, the ADC and the main loop feed it too.
- A fault, or Soul's error handler: the boot at once.
- The watchdog reset is switched off in the same write as every software
  reset, so it can never run on into RongYuan's boot (which does not feed
  it). The independent watchdog (IWDG) is not used: once started it may keep
  running after a reset and would restart the boot in the middle of a write.

Not covered: a hang after the PC set the keyboard up that keeps feeding the
watchdog, a crash before `board_init`, and a board whose USB never sees a bus
reset. Those need the PB22 pad. Also unproven: whether RongYuan's boot leaves
`R8_GLOB_RESET_KEEP` alone. If it clears it, only faults and the leave
command reach the boot.

## What the checks cover

Emulator (`check_ch58x_emu.py`, Unicorn RISC-V, 78 checks): the image
layout (also against the CK75SE stock image's label and first words when that
file is given); start-up from 0x5000 with the boot's registers; the 62.4 MHz
clock setting; USB pins and controller set-up; the main loop; settings
written only in Soul's pages, with write enable, onto erased flash; the boot,
the flag page, the code and the stock area untouched; the serial number from
the chip's MAC; read-memory refusing the boot; a PC enumerating the keyboard
through Soul's USB driver (device and configuration descriptors in 64-byte
packets, SET_ADDRESS after its status stage, SET_CONFIGURATION, data
toggles); update mode (flag written, board id kept, only the flag page
erased); leave to stock; every safety-net rule above.

Host test (`ry6602_check.mjs`, 69 checks): the "not offered" gate; the
stock-file-first rule; image checks and CRC; the boot's reports byte for
byte against the published protocol; a full round trip on the pretend
keyboard (stock, Soul, a Soul update that keeps the settings, stock again);
a cable pulled mid-write, a wrong sum, a read-back error, another chip
label, a CH585 board; the pin table against the firmware's; the catalogue
rows.

What no check covers: anything on a real chip. The clock sequence, the USB
driver, the flash controller commands and the ADC settings come from WCH's
public datasheet and ch32fun's tested code, but this build has never run on
a CH584.

## Before it can be offered

1. Soul CH58x running on one real RY6602 board: USB enumerates, settings
   save, the leave command and the safety net work, the stock file goes back.
2. One Hall-effect RY6602 board's wiring found with the key finder.
3. Then the catalogue rows can move to "beta" and `RY6602_OFFERED` to true.

## The "ry6609" boards (R86 Ultra, R96 Pro / Ultra, X87 Ultra)

Most likely a WCH CH585 [guess]: the 8000 Hz boards need high-speed USB,
which the CH585 has and the CH584 lacks. That USB block ("USB2") is a
different design with no TinyUSB driver, and the label its boot wants is not
known. Soul CH58x is full speed only. Needed: the chip confirmed (a board
photo or one stock file), a high-speed USB driver, the label. Until then
`ry6602Verdict()` refuses these boards.

## Sources and licences

- WCH CH585/CH584 datasheet V1.6 (public PDF, openwch/ch585): registers,
  pins, ADC, reset, watchdog, SysTick.
- ch32fun (MIT, cnlohr and contributors): CH5xx register names, the flash
  controller sequence (`extralibs/ch5xx_flash.h`), the USB set-up order and
  toggle rules (`extralibs/fsusb.c`). Followed, not copied; credited in the
  files.
- TinyUSB (MIT): the structure of `dcd_ch58x.c` follows its WCH USBFS driver.
- tapir/epomaker-th80-v2-patches (no licence stated, so facts only, no code
  or bytes taken): the RY6602 = CH584M marking, the boot's protocol and start
  rule, the stock app's commands, the CK75SE image used as a reference.
- openwch/ch585 EVT (files restricted to WCH chips): read for facts only
  (the vector table layout with 0xF3F9BDA9 at offset 0x14); nothing copied.
