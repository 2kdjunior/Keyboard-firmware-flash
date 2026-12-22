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
| 8000 Hz build for the CH585 (high-speed USB driver, port choice) | `fw/keyboards/soul-ch58x-hs`, `fw/src/hardware/ch58x/dcd_ch58x_hs.c`, `usb_dual.c` |
| Emulator check of the high-speed build (63 checks) | `fw/keyboards/soul-ch58x-hs/tests/check_ch58x_hs_emu.py` |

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

## 8000 Hz: the high-speed build (CH585 only)

**Status: research. Built and checked in the emulator, untested on
hardware. Not offered.**

Only the CH585 has high-speed USB (480 Mbit/s). WCH's datasheet says so:

> "The CH584 is simplified based on the CH585 by removing a set of USBHS and
> SPI1 modules with 96KB of RAM."
> — *CH585/CH584 datasheet V1.6*

So an RY6602 board (CH584M) stays at full speed: 1000 Hz at most. 8000 Hz
needs a 125 us report interval, and only high speed has that.

### How the CH585 high-speed block works

- Its own pins: PB12 = D-, PB13 = D+ (the full-speed block uses PB10/PB11).
  `R16_PIN_CONFIG` bit 0x20 (`RB_PIN_USB2_EN`) gives the pins to it.
- Its own clock: a PHY PLL at 0x40009200. Bit 0x04 turns it on; it runs from
  the 32 MHz crystal.
- Device registers at 0x40009000. `CTRL` turns on the device, the DMA and
  the PHY, and holds the link in reset until set-up is done. `BASE_MODE`
  picks full (0) or high (1) speed. The chirp is done by the hardware;
  `MIS_ST` bit 0x80 says high speed was reached.
- Interrupt 37. One flag (`TRANSFER`) for all endpoints; `INT_ST` says which
  endpoint and which direction. That flag drops when the endpoint's DONE bit
  is cleared.
- Endpoints 0..7, each with its own DMA address in RAM (4-byte aligned),
  a receive limit, a send length, and a control byte per direction: DONE,
  the DATA0/1 toggle, and the answer (ACK, NAK, STALL). Endpoint 0's receive
  byte also says "this was a SETUP".
- The toggle is kept by hand here (auto toggle off), as WCH's own example and
  ch32fun do. A packet with the wrong toggle is a repeat and is dropped.

### What Soul does with it

| Part | Where |
|---|---|
| Register names (from the datasheet, chapter 18) | `fw/hardware/ch58x/ch58x.h` |
| High-speed device driver for TinyUSB | `fw/src/hardware/ch58x/dcd_ch58x_hs.c` |
| Picks one of the two drivers at start-up; switches between them | `fw/src/hardware/ch58x/usb_dual.c` |
| The full-speed driver, renamed in this build only | `fw/hardware/ch58x/ch58x_dcd_names.h` |
| Port choice and the watch | `fw/src/hardware/ch58x/board.c` (`CH58X_USBHS` part) |
| The keyboard build | `fw/keyboards/soul-ch58x-hs` (`"usb": "dual"`, `usb.port "hs"`) |

It follows the CH32V307 dual-port build (`usb_hs_dcd.c`): one image with
both drivers, one chosen at start.

1. The chip id says CH584: full speed only. The high-speed registers are
   never touched.
2. CH585: if the key finder's wiring block names a port, that port.
3. Otherwise Soul turns on the pull-ups on both pin pairs and reads them.
   A PC holds the pair it is plugged into low. Only PB10/PB11 low: full
   speed. Anything else: high speed.
4. If no bus reset comes, Soul swaps to the other port every 2 s, with no
   chip reset, until one does.

At high speed every report endpoint asks for an interval of 1, which is
125 us, so 8000 Hz. The device qualifier and other-speed descriptors are
sent, so a full-speed PC sees 1 ms. The app's rate report says "high speed,
8 kHz". Packets are at most 64 bytes, so a full-speed PC reads the same
descriptors.

The image carries flag 0x08 (high-speed driver) in its info block. It uses
96 KB of RAM at most (92848 bytes now), so it also runs on a CH584.

Build and check it:

```
PATH=/path/to/xpack-riscv-none-elf-gcc/bin:$PATH python3 build.py -k soul-ch58x-hs --deps ../deps
python3 -I fw/keyboards/soul-ch58x-hs/tests/check_ch58x_hs_emu.py build/soul-ch58x-hs
python3 -I fw/keyboards/soul-ch58x/tests/check_ch58x_emu.py build/soul-ch58x-hs
```

The first check (63 checks, under a minute) runs the image on a model
CH585 with a PC on the high-speed pins. It covers: the set-up order, the
device descriptor, the address set only after its status stage, the
qualifier, the configuration with interval 1 on every endpoint, the
other-speed configuration, "mounted" at speed HIGH, two keyboard reports
with DATA0 then DATA1, an OUT repeat dropped, a second bus reset. It also
runs a PC on the full-speed pins, no PC (the 2 s swaps), a CH584 (no
high-speed access at all) and update mode. The second command is the
full-speed check from round 4 run on this image as a CH584 (76 checks).

Not covered: a real CH585. Also open:

- The speed is read at the first SETUP, not at the bus reset (the chirp
  ends after the reset flag). The emulator models that order, nothing else
  confirms it.
- LPM (link power management) is off. A PC that wants it gets plain suspend.
- RongYuan's boot on a CH585 is not known: its label, its layout, whether it
  leaves the high-speed block in some state. This build uses the CH584
  label and layout as a placeholder.

## The "ry6609" boards (R86 Ultra, R96 Pro / Ultra, X87 Ultra)

Most likely a WCH CH585 [guess]: the 8000 Hz boards need high-speed USB,
which the CH585 has and the CH584 lacks. The high-speed driver now exists
(above). Still needed: the chip confirmed (a board photo or one stock file),
the label and layout RongYuan's boot uses on it, one stock file for the way
back, and a run on a real board. Until then `ry6602Verdict()` refuses these
boards.

Sharkfin's board list (see below) names many "ry6609" boards with "8k_8k"
in their build names: Attack Shark X87 / R86 / R96 / X83 Ultra, Akko
5075 / 5087 / 5098 / 5108 V5 8K, VGN S87, Keydous NJ80 / NJ81 / AJ68 / AJ100,
Feiling NX87 Pro / NX98 Pro / TX87 Pro. None of them is marked Hall effect
there. Some "ry6602" names also say 8k (Akko 5098 V5, Keydous AJ100,
YUNZII WOOD98, GK7030GW). So the name is a firmware family, not always the
chip [unsure].

## RY6602 board wiring (what is public)

No public teardown gives the Hall sensor wiring (the analog switches and
which ADC input reads them) of any RY6602 Hall-effect board. Web searches
found nothing. The key finder has to learn it on the board.

The only full pin map is for a mechanical board, the Epomaker TH80 V2
(CH584M), from tapir/epomaker-th80-v2-patches (facts only):

| Use | Pins |
|---|---|
| Matrix rows (6) | PA5 PA6 PA0 PA1 PA2 PA3 |
| Matrix columns (15) | PA13 PA12 PA11 PA10 PA7 PA8 PA9 PB9 PB8 PB17 PB16 PB15 PB14 PB7 PB6 |
| Knob | PB3 / PB2, push on PB4 |
| Mode switch (USB / 2.4 G / BT) | PB20 / PB21 |
| Win / Mac switch | PB1 |
| RGB (WS2812, SPI0 MOSI) | PA14; PA15 turns the LED power on |
| Battery sense | PA4 (AIN0) |
| USB power seen | PB0 |
| USB | PB10 / PB11 |
| Boot pin (J2) | PB22 |

The COOLKILLER CK75SE has a 3-position switch on PB1 / PB2.

The CH584's analog inputs, for the finder: AIN0..AIN13 = PA4 PA5 PA12 PA13
PA14 PA15 PA3 PA2 PA1 PA0 PA6 PA7 PA8 PA9. A Hall board needs at least one
of these for its sensors. On the TH80 V2 most of them are matrix pins, so a
Hall board must be wired quite differently.

Boards in the "ry6602" family that Sharkfin marks as Hall effect, with the
USB product id where it lists one (vendor id is RongYuan's): Hator HE180
(0xa011), JINGSU SK75 (0x506c), SK750 (0x9013), Hator HE165, SK80,
XINMENGV5 AL75, rongyuan K81 V3, HE180-ND / FR, Z75HE (0x0024), GS75B,
GK8773GW, AJAZZ AK029 V2 (0x5029), Beat75, AL75 PRO, GDriver DG75, T75,
GK8775GW, GK7030GW (0x9018, build name "3m_8k_8k"), GK6952GW, OUSAID HE67,
A75HE. Sharkfin's own note says most of these come from the vendor's web
tool tables. Which of them are really a CH584 is not confirmed.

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
  (the vector table layout with 0xF3F9BDA9 at offset 0x14; the high-speed
  set-up order and the SETUP and toggle handling in
  `ch585_usbhs_device.c`); nothing copied.
- ch32fun `extralibs/hsusb.c` / `hsusb.h` (MIT): the CH585 high-speed
  set-up order and register names. Followed, not copied.
- TinyUSB (MIT): `dcd_ch58x_hs.c` follows the shape of its WCH USBHS driver
  and Soul's own CH32V307 `usb_hs_dcd.c`.
- Sharkfin (github.com/dniminenn/sharkfin, GPL-3): board names, firmware
  families and product ids only, as facts; no code taken.
