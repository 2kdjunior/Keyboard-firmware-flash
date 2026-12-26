# Soul AT32 HE for the NuPhy Air75 HE (`soul-at32-nuphy`)

Soul (firmware 2.09 / Soul AT32 1.4 features) for the **NuPhy Air75 HE (ANSI)**,
installed **through NuPhy's own bootloader over USB: no case opening, no
probe**. NuPhy's bootloader stays on the chip and is never written, so NuPhy's
updater (or the program, with an archived stock file) can always put the
stock firmware back.

**Nothing here has run on a real keyboard yet.** It was built and checked in
an emulator (see Checks). The route and every hardware fact come from
[androettop/open-air75he](https://github.com/androettop/open-air75he)
(GPL-3.0-or-later), a firmware that ships for this board and installs the
same way; see `open-air75he/NOTICE.md`.

## The board

| Part | Details (from open-air75he) |
| --- | --- |
| MCU | Artery AT32F405, 256 KB flash, 96 KB RAM, 12 MHz crystal, run at 216 MHz |
| USB | high-speed core (OTG_HS) with its built-in PHY on PB14/PB15 |
| Keys | 84 Hall effect keys (ANSI 75%), 3.5 mm travel; rest about 2900, a full press about 1400 lower (12-bit) |
| Key sensing | two external 12-bit 16-channel SPI ADCs (ADS795x type, manual mode): SPI1 (PA5-PA7) and SPI3 (PB3-PB5), one chip-select PC4, 8:1 analog multiplexers selected by PA0/PA1/PA3; PA2 held low, PA11/PA12 held high |
| LEDs | two IS31FL3733 on I2C2 (PF6/PF7, 0x50 / 0x53) |
| Switch | 3 positions on PC8/PC9 |
| Bootloader | NuPhy's, 20 KB at 0x08000000, USB 19F5:6F10 in update mode |

The key finder (`docs/AT32-KEY-FINDER.md`) only learns boards that read their
sensors with the chip's own ADC, so this build is a **fixed board profile**:
the wiring is compiled in (`nuphy_wiring.h`, made by
`tools/gen_nuphy_air75he.py` from open-air75he's `keymap.json`) and read by
`src/hardware/at32f405xx/spi_adc_scan.c`.

## Files

| File | What |
| --- | --- |
| `keyboard.json` | layout, keymap, settings sizes, `_soul.vendor` (image layout); generated |
| `config.h` | build switches: NuPhy vendor build, SPI ADC scan, Soul defaults |
| `nuphy_wiring.h` | ADC / multiplexer position / channel of each key, Esc / WASD keys; generated |
| `soul_neighbours.h` | neighbour table for the neighbour shadow; `tools/gen_neighbours.py` |
| `open-air75he/keymap.json`, `NOTICE.md` | the wiring source, unchanged, with its GPL notice |
| `tests/check_nuphy_emu.py` | the emulator checks |
| `../../src/hardware/at32f405xx/spi_adc_scan.c` | the SPI ADC + multiplexer scan |
| `../../src/hardware/at32f405xx/soul_vendor_hw.c` | start-up, armed boot, LEAVE, LEDs off |

Build: `python3 build.py -k soul-at32-nuphy --deps <deps>` ->
`build/soul-at32-nuphy/soul-at32-nuphy.bin` (the file NuPhy's bootloader
takes) and `firmware.elf`. To remake the generated files:
`python3 tools/gen_nuphy_air75he.py && python3 tools/gen_neighbours.py fw/keyboards/soul-at32-nuphy`.

## Memory map

| Address | Size | What | Soul writes it? |
| --- | --- | --- | --- |
| 0x08000000 | 20 KB | NuPhy bootloader | never (`flash.c` refuses) |
| 0x08005000 | up to 0x1B000 | Soul (vector table first, then `soul_image` with length + CRC) | only through NuPhy's updater |
| 0x08020000 | 8 B | NuPhy identity block `f5 19 20 61 10 01 f5 08` (in the image) | never |
| 0x08020800 | 2 KB sector | NuPhy flag byte (in the image as 0x50 + 63 x FF) | **only this sector**: erased at every start (armed), 0x50 written back after 3 s of USB |
| 0x08037000 | 2 KB | Soul's spare page (unused, erased by LEAVE 1) | Soul |
| 0x08037800 | 32 KB | Soul settings (16 KB, wear-levelled, 16 KB log) | Soul |
| 0x0803F800 | 2 KB | NuPhy "application valid" marker `BC FA` at 0x0803F802 | never (`flash.c` refuses) |

0x08037000-0x0803F7FF is exactly the area open-air75he keeps its own settings
in, so it is proven not to upset the bootloader. Soul uses 66 KB of code
(about 61 % of the 108 KB slot) and 53 KB of the 96 KB RAM.

## Safety net (armed boot)

NuPhy's bootloader has **no key of its own** to stay in update mode. It
starts the app when bit 0 of the byte at 0x08020800 is 0, and stays in update
mode (19F5:6F10) when it is 1 (an erased sector); it then writes 0xFE, so that
happens **once**: the next plug-in starts the app again. Soul uses that as a
dead-man switch, as open-air75he does (`safety.rs`), on top of the other
vendor builds' net (`include/soul_vendor.h`):

1. First thing at every start (`Reset_Handler`, before the image check):
   **erase the flag sector** = armed. From here any reset lands in NuPhy's
   updater.
2. Image CRC check (`soul_image`), damaged -> NuPhy's updater.
3. Failed-start counter (3 starts without USB) and the watchdog (~6.5 s) ->
   NuPhy's updater.
4. USB set up (configured) for **3 s in a row** -> the flag byte 0x50 is
   written back = disarmed: the next start runs Soul.
5. **No USB set-up within 10 s** of a start -> NuPhy's updater. (Once USB has
   been up there is no limit: Windows may reset the bus while it installs
   drivers. A replug starts the 10 s again.)
6. HardFault, BusFault, UsageFault, MemManage, NMI, the error handler, main()
   returning -> NuPhy's updater.
7. Esc held at plug-in, COMMAND_BOOTLOADER (0x02), LEAVE 0xD7, NuPhy's own
   update packet -> NuPhy's updater.

"NuPhy's updater" always means: erase the flag sector, reset. Nothing else is
written. The chip's ROM recovery mode (LEAVE 2) is refused. Artery's datasheet
(V2.03, section 2.5) says the ROM loader also listens on the high-speed pins
when the chip has a 12 MHz crystal, so it may well work on this board, but
nobody has tried it here.

Not covered: a crash in the first instructions before the flag sector is
erased (needs SWD, as for open-air75he), and a hang after USB has been up for
3 s that keeps feeding the watchdog (unplug, hold Esc, plug in).

## What works / what doesn't

Works (same core code as every Soul board): Rapid Trigger, Intent Trigger,
Key Print, Soul Press, SOCD pairs (A/D, W/S by default), Quick Stop,
Multi-tap, Lowest point mode, neighbour shadow, misclick key, per-key noise, the hold guard, dead zones, 4 profiles x 4 layers, advanced
keys, macros, gamepad / XInput, NKRO, Mac mode, GUI lock. USB high speed, so
the 8 kHz polling option is there.

Default keymap: the board's ANSI layout; Fn (MO 1) + F1/F2 brightness, F7-F9
media, F10 mute, F11/F12 volume, Fn + \ WASD swap, Fn + N NKRO, Fn + M Mac
mode, Fn + Win GUI lock.

Not in this build:
- **Lights are off** (Soul puts both LED drivers in shutdown at start). They
  come back with the stock firmware.
- The 3-position switch on the back does nothing.
- No wireless (the Air75 HE is wired-only anyway).
- ISO boards: the wiring table is from an ANSI board; an ISO board's extra
  key would be missing and Enter/Shift may sit elsewhere. Not offered for ISO.
- NuPhy Air60 HE: same family [strong inference] but a different identity
  block (`f5 19 e0 fe 20 01 f5 08`, PID FEE0) and an unknown pin map. Not
  this build.

## Update protocol (for the program's installer)

All reports are **64 bytes, no report ID** (send a leading 0 report ID with
HidD_SetOutputReport / hidraw / WebHID `sendReport(0, ...)`).

### Device IDs

| State | VID:PID | Interface to use |
| --- | --- | --- |
| Stock firmware | **19F5:6120** (Air75 HE only; other NuPhy / DrunkDeer boards share VID 19F5) | interface 1, usage page **0x0001**, usage **0x00** |
| Update mode (NuPhy bootloader) | **19F5:6F10** | interface 0, usage page **0xFF00** |
| Soul on the Air75 HE | **1209:0001**, product "Soul AT32 HE (NuPhy Air75 HE)" | Soul's raw HID, usage page **0xFFAB**, usage **0xAB** |

### Stock -> update mode

Send `55 06 00 02 01 00 00 00 01` (rest of the 64 bytes 0) to the stock
firmware's interface 1. No reply; the keyboard leaves USB and comes back as
19F5:6F10 (open-air75he's flasher waits up to 10 s).

### Soul -> update mode

Any of:
- **LEAVE `D7 00`** on Soul's raw HID: NuPhy's updater, Soul's settings kept.
- **LEAVE `D7 01`**: Soul's settings pages (0x08037000-0x0803F7FF) erased
  first. Use this on the way back to stock.
- NuPhy's own packet `55 06 00 02 01 00 00 00 01` on Soul's raw HID (same as
  D7 00).
- COMMAND_BOOTLOADER (`02`) or Esc held while plugging in (same as D7 00).

No reply: the keyboard leaves USB (30 ms) and comes back as 19F5:6F10.
`D7 02` is refused on this board (reply command byte 0xFF).

Soul INFO (`C0`) on this build: byte [25] = **3** (fixed board behind NuPhy's
bootloader), byte [26] = 1 while armed (a reset now lands in the updater;
USB not up for 3 s yet), 0 when disarmed. Byte [20] = 0 (no key finder).

### Flashing in update mode (19F5:6F10, interface 0)

Offsets are from 0x08005000, little-endian. A reply is OK when
`reply[0] == 0 && reply[1] == 0` (the bootloader does not echo the command).

| Step | Packet | Timeout |
| --- | --- | --- |
| ERASE | `81 07 00 00 00 00 00` (last byte 0 = the app only; 2 would also erase NuPhy's configuration) | 10 s |
| PROGRAM, every 32-byte chunk in order | `80 <len<=32> <offset u32 LE> <data>` | 2 s each |
| VERIFY, every chunk again, same data | `82 <len> <offset u32 LE> <data>` | 2 s each |
| END | `83 02 00 00` | 2 s |
| SUCCESS | `84 01 01`: reboot into the app, ignoring the flag. It usually disconnects before replying: don't wait for one | - |

- Flash **without unplugging**: the update-mode flag is one-shot. If the
  keyboard is unplugged in update mode it starts whatever app is there on the
  next plug-in; if that app is broken it comes back to update mode by itself
  (Soul's armed boot), else send the entry packet again.
- After SUCCESS Soul comes up as 1209:0001 within about 1 s (USB high speed).
  It is armed until USB has been up for 3 s: wait at least that long before
  sending anything that resets it, or the next start lands in update mode
  (harmless: flash again or replug).

### The image (`soul-at32-nuphy.bin`)

A flat image for 0x08005000, **0x1B840 = 112704 bytes**:

| Offset | Address | Contents |
| --- | --- | --- |
| 0x00000 | 0x08005000 | vector table (SP 0x20017FE0, Thumb reset vector inside the code), code; the rest of the slot 0xFF |
| 0x1B000 | 0x08020000 | `f5 19 20 61 10 01 f5 08` |
| 0x1B800 | 0x08020800 | `50`, then 63 x `FF` |

Checks the program should make before sending any image (open-air75he's
rules): size a multiple of 4 and at most 0x3A800 (to 0x0803F800); SP word in
0x20000000-0x20018000; reset vector odd (Thumb) and inside the image; the
identity block at 0x1B000; the byte at 0x1B800 present with bit 0 = 0. For
the Soul image also: `soul_image` magic "SOUL" with vendor 3 (build.py fills
in length and CRC; the firmware refuses to run a damaged image).

### Back to stock

1. Soul: LEAVE `D7 01` (wipes Soul's settings) -> 19F5:6F10.
2. Either NuPhy's own web updater (nuphy.io, "Firmware Update", Air75 HE)
   while the keyboard is in update mode, **or** the program flashes a stock
   image the same way as Soul (ERASE 0 / PROGRAM / VERIFY / END / SUCCESS).
   Stock images: <https://github.com/LOVECHEN/nuphy-firmware>, release
   `official-air75-he` (8 versions archived). They are flat images for
   0x08005000 with the identity block at offset 0x1B000; check it, and check
   the size is at most 0x3A800.
3. If a stock file stops before offset 0x1B800 (no flag byte), the flag
   sector stays erased after flashing and the first plug-in after that may
   show update mode once; a second plug-in starts stock [inference from the
   bootloader rules, not seen].

There is no known way to read the stock firmware back off the keyboard over
USB (NuPhy's IAP has no read command), so "save the stock firmware" means
download the archived file for this model and check it, as for MadLions V2.

## Checks

- `tests/check_nuphy_emu.py build/soul-at32-nuphy/firmware.elf`: **78 checks**
  in Unicorn: the image layout; power-on (armed before anything else, only
  the flag sector and Soul's pages written, VTOR, watchdog, LEDs put in
  shutdown, pins: PA0-3/PA11/PA12 outputs at the right levels, SPI1/SPI3 set
  up as open-air75he, SWD and USB pins untouched); a damaged image; 3 failed
  starts; a watchdog reset; a stale ROM request; 7 fault/exit paths; LEAVE 0,
  1 (erases exactly 0x08037000-0x0803F7FF), 2 refused; NuPhy's packet; INFO
  [25]/[26]; the flash guard (bootloader, identity, flag, marker sectors
  refused); disarm after 3 s of USB, a USB drop restarting the 3 s, the 10 s
  fallback, no limit once USB was up; the scan against a model of two
  ADS795x with their 2-frame latency behind 8:1 multiplexers: all 84 keys
  read their own sensor, chip-select low on every frame, 3 us after every
  multiplexer change, only used channels clocked, one key pressed changes
  only that key, a dead SPI bus still ends the scan.
- `core && make test` (shared Soul logic): 20333 checks.

## Not checked (needs a real board)

- Anything on real hardware: USB high speed on this board under Soul's clock
  set-up (the same code path as the libhmk HE60 / HE16 AT32 boards), real
  sensor noise, the scan rate (estimated 52 SPI frames, about 85 us a scan),
  the LED shutdown.
- Whether NuPhy's bootloader ERASE (flag 0) also clears 0x08037000+ (Soul
  then starts with default settings, which is fine either way).
- Whether the stock firmware keeps its own settings in 0x08037000+ (Soul
  wipes that area with LEAVE 1 before going back).
- What PA2 / PA11 / PA12 do on the board (held as open-air75he holds them).
