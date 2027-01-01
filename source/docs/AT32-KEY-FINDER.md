# Soul AT32: Soul on any Artery AT32F405 keyboard

Soul HE 2.10.0 adds a second way onto a keyboard. The first way (MadLions V1)
goes through the maker's updater and reads the wiring out of the stock
firmware file. Soul AT32 does not need either: it goes through the **chip's
own recovery mode** and learns the wiring with the **key finder**.

It is for keyboards whose controller is an **Artery AT32F405**: every
RongYuan Hall effect board (most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5
HE, Akko, Ajazz, Epomaker, Gamakay, VKMS and more) and the MadLions V2 boards
(MAD68 HE V2, MAD60 HE V2).

Soul HE 2.11.0 adds a route with no case opening for MadLions V2 and some
RongYuan models: see `CASE-FREE.md`.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Other AT32 keyboards were checked against
pretend keyboards (see Checks).

## The user's steps

1. **Open the case once** and find the chip's BOOT0 pad (often marked BOOT or
   B0). Hold it to 3.3 V while plugging the cable in. The chip starts its own
   USB recovery mode (USB 2E3C:DF11). It is in the chip's ROM: nothing written
   to flash can remove it, so a keyboard that went wrong can always come back.
2. Windows only, once: **Install the recovery driver** (WinUSB for 2E3C:DF11,
   from the bundled `qmk_driver_installer.exe`).
3. **Save the whole chip.** The program reads all of the flash twice and
   compares (bootloader, firmware, settings and key calibration). It refuses
   a chip whose memory is locked (reads fail or come back as zeros) or empty.
   The copy goes to `Documents\Soul HE\stock-backup` and into the program.
4. **Install Soul AT32.** Only offered after a save in this session. Writes
   128 KB from 0x08000000 (Soul + blank wiring and settings pages), reads it
   back, then starts it. Flash above 128 KB is not touched. The option bytes
   (DFU alt 1) are never written.
5. **The key finder.** Soul AT32 comes up on USB with no key working. The
   finder watches the board for about a minute (hands off), then asks for each
   key of the picked shape (60%, 65%, 75%, TKL, full size) in turn. Keys the
   board doesn't have are skipped; extra keys are added at the end. Finish and
   save writes the wiring block, the keyboard restarts, and every Soul page
   works with the board's real layout.
6. **Put the saved copy back** from the same recovery mode at any time
   (Home: "Restart in recovery mode", or the BOOT pad). The size must match the
   chip, and what is on the chip is compared with the copy first: flash above
   128 KB is still the keyboard's own. Another keyboard's firmware is refused,
   and when the chip can't tell which keyboard it is, the program asks. The
   last stock copy is never replaced by a copy of a chip with Soul on it.

## The firmware (`fw/keyboards/soul-at32`)

- Linked at 0x08000000 and uses the first 128 KB only (fits the 128 KB and
  256 KB AT32F405 parts). Wiring block page at 0x08015800, the SOULWIRE
  page (universal finder) at 0x08016000, settings (wear levelling) from
  0x08016800 to 0x0801BFFF. MadLions V2 build: 0x0802F800 / 0x08030000 /
  settings 0x08030800 to 0x0803B7FF, light page 0x0803B800 (below the stock
  settings at 0x0803C000); RongYuan build: 0x08028000 / 0x08028800 /
  settings 0x08029000 to 0x080317FF, light page 0x08031800 (past the area
  RongYuan's updater erases, below its key calibration at 0x08032000). The
  bootloader area and the option bytes are never written.
- Clock: HICK (internal 48 MHz) PLL to 216 MHz, always, so it starts on any
  board. If a 12 MHz crystal answers it is noted (needed only for the
  high-speed USB PHY).
- USB: tries the full-speed core (PA11/PA12, clock trimmed from USB SOF) or
  the high-speed core's built-in PHY (PB14/PB15), guessed from which pair the
  board pulls down. If the PC has not configured it within 2 s it restarts on
  the other core (a `.noinit` word remembers the try). A saved block
  remembers the port that worked. The RongYuan updater build does the same,
  keeping the try with its failed-start counter instead (docs/CASE-FREE.md,
  "The USB port on RongYuan boards"); the MadLions V2 build stays on the
  high-speed core.
- Lighting: the RongYuan and MadLions V2 builds drive a WS2812 chain on PA10
  (SPI2 with DMA) once the program has saved a light block (which pin, the
  LED count, colour order, brightness ceiling and each key's LED); with none
  saved the LEDs stay dark. The generic build has no room for it. See
  PROTOCOL.md, "Soul AT32: lighting". No wireless: Soul AT32 works by cable.
  Both come back in full when the saved copy is put back.

### Safety rules the firmware enforces

- USB (the pair in use), SWD (PA13/PA14) and crystal pins (PF0/PF1) are
  never touched. PC14/PC15 (32 kHz crystal) are never touched by the first
  finder; the universal finder uses them only while that crystal is off.
  The program can add pins a board keeps off limits (SCAN op 5).
- A pin is driven push-pull only after it proved nothing else drives it: it
  followed both the weak pull-up and the weak pull-down. The finder itself
  only drives with the weak pulls (about 40 kOhm, harmless).
- At every power-up each control pin of the saved block must pass that proof
  again, or the scan does not start (the keyboard still answers on USB).
- An ADC input pin can never also be a control pin.
- Finder commands are refused while a working block is active, except read
  and erase.

## Two files (Soul HE 4.0)

The key finder runs once in the life of a keyboard, and it takes 7 KB. Three keyboards had no room left for
what 4.0 adds, so they have two files that share the same places in flash:

| Everyday file | Setup file | Everyday, flash free | Setup, flash free |
|---|---|---|---|
| `soul-at32-ml2` (MadLions V2) | `soul-at32-ml2-setup` | 7,036 B | 7,580 B |
| `soul-at32` (recovery mode) | `soul-at32-setup` | 8,436 B | 8,200 B |
| `w669-at32` (Witmod W669) | `w669-at32-setup` | 200 + 7,496 B | 1,032 + 7,008 B |

- **Everyday** (`SOUL_NO_FINDER`): everything but the universal finder.
- **Setup**: the finder and the whole keyboard, without the gamepad, Dynamic Keystroke, macros, Tap Dance and
  Lowest point mode. It types, so a keyboard left on it still works.
- The program picks (`app/soulparts.mjs`): keys not known yet = setup file, then the keys, then the everyday file
  over it, the same way as any update in place. The key map, settings and lights are in pages both files leave
  alone. A keyboard whose keys are known never sees the setup file.
- INFO (0xC0) says which one is on: byte 60, bit 64 = everyday; bits 1, 2 and 4 without 64 = setup.
- The RongYuan build, NuPhy and the "any keyboard" images keep one file.
- **Both files must be in the program.** With a setup file missing it falls back to the everyday one, which can't
  find keys: never ship it like that.

## The wiring block ("SOULAT32", 880 bytes, `fw/include/soul_at32.h`)

magic, size, version, key count, USB port, Esc / Caps / A / D / W / S key
indexes, key travel, stock USB VID / PID, the scan description (`sa_scan_t`:
address pins, hold pins, column-counter clock / reset, shift data / latch,
ADC inputs, steps, settle times, flags), each key's site
(`((step * 64 + addr) * 16 + input)`), two keymap layers, each key's
position for the picture, a name, and an FNV-1a check over it all.

What the scan can describe:

- binary multiplexer address pins (up to 6), or one-hot select lines (up to 16)
- a column counter (CD4017 style) with clock and reset, up to 20 steps
- up to 16 ADC inputs (PA0-PA7, PB0, PB1, PC0-PC5)
- keys that read lower or higher when pressed

What the first finder can **not** work out (it says so, and the program
then asks the universal finder in the keyboard): one-hot column drives,
shift registers (74HC164), a counter without a reset pin, a select pin on
PC14/PC15, fewer than 16 places.

## The SOULWIRE block (703 bytes, `fw/include/soul_wiring.h`, own page)

Written by the universal finder. Up to 3 select stages (binary address
pins, one-hot lines, shift register with clock / data / reset, counter with
clock and optional reset), held pins and their levels, the sensor source
(ADC inputs, or a bit-banged ADS795x SPI chip), the value mode, each key's
place and rest value (to line up a counter without reset), a name, FNV-1a
check. A wiring block with scan flags 0x80 (`SA_FLAG_WIRE`) says "scan from
the SOULWIRE page"; both must match (key count, key places). At every start
each control pin is proved again (weak pulls only until then); a counter
without reset lines itself up from the keys' rest values (state 4 if it
cannot).

Row power switches (stage flag `SW_SF_POWER` 0x10, a one-hot stage): one
switched supply per row of sensors, the sensors' outputs shared per column
(Attack Shark X68 HE: PC6 PC7 PC8 PC9 and PA8 each drive a transistor that
powers one row; 15 column inputs). The finder spots them because, with
nothing held, each of several pins wakes inputs on its own with its weak
pull. They are never held on and never driven: the scan pulls one row up
at a time (the others pulled down), so they need no proof, and their settle
counts 10 us steps (the finder walks them at 1 ms a row; the program's
timing check then tries 50 us .. 1.6 ms a row). A 68-key scan is five row
settles plus ~70 us of conversions: ~1 ms (about 900 scans a second) at
200 us a row, ~0.6 ms at 100 us.

## The universal finder (`src/soul_finder.c`, in the keyboard)

Runs when the first finder refuses (or the program asks). The program sends
SCAN op 5 and polls op 6 for plain-words progress (`app/at32wire.mjs`):
every pin probed, each free pin tried idling low and idling high, an SPI
sensor chip looked for, the scan checked. The finder only uses the weak
pulls; its RAM (about 8 KB) is shared with the first finder's buffers. Then
op 9 makes SCAN ops 1-4 walk its result, so the same press-each-key steps
follow; timing is tuned with push-pull on proven pins; BOARD op 4 writes the
SOULWIRE page, then the wiring block. See `PROTOCOL.md`.

Prototype only (from `research/any-keyboard-r2/universal-finder.md`, not
built here): 595-style latch discovery, retrying a fake bit, a quarantine
word, hardware SPI (bit-bang only), per-stage settle times (one value for
all), reading the stock firmware's own scan, chip descriptors. The NuPhy
build keeps its fixed scan and has no SOULWIRE page.

## Commands (raw HID, 64 bytes, 0xD8-0xDF)

| Cmd | Name | What it does |
| --- | --- | --- |
| D8 | INFO | version, block state (0 none, 1 active, 2 written not yet started, 3 pin proof failed, 4 counter could not line up), USB port, crystal, max keys, keys, flash KB, usable pin mask, max sites, [22] SOULWIRE version, [23] scanning from SOULWIRE |
| D9 | PROBE | up to 40 pins: weak pull-up read, weak pull-down read |
| DA | SET | pin modes in pairs, all or nothing (push-pull only on proven pins) |
| DB | ADC | one channel: average and spread |
| DC | PULSE | weak pulse on a pin |
| DD | PLAN | a scan description in chunks |
| DE | SCAN | check / baseline / top / read values / scan the plan; 5-9 universal finder: start, status, read / stage the working block, use it as the plan |
| DF | BOARD | read the block, stage a part, commit (validate, prove pins, write, verify), erase (both pages); 4 commit with the SOULWIRE block, 5 read the SOULWIRE page |

Refusal reasons 0-21: OK, MAGIC, SIZE, VERSION, KEYS, COUNTS, PINS, INPUTS,
COUNTER, SITES, KEY_SITES, SPECIAL, NAME, CHECK, TIMING, PROOF, FLASH, ACTIVE,
PARAM, WIRE, SYNC, BUSY.

Soul's own INFO (0xC0) byte 20 = 2 means "Soul AT32".

## The key finder (`app/at32finder.mjs`)

1. Probe every usable pin twice. Driven ADC pins are sensor candidates;
   floating pins are control candidates.
2. Measure each sensor's noise (two 32-sample snapshots); a change counts
   only above max(8, 3 x noise).
3. Pulse each control pin with the weak pulls: a pin whose effect stays while
   held and goes away is an address bit; one that moves things again on
   another pulse is a counter clock; one that brings the counter back to the
   start is its reset (tried idle low and idle high).
4. Send the plan, take a baseline, then wait for each key: the site that
   moves most (at least 250 counts), held for 2 polls and let go.
5. Before saving, find the fastest push-pull settle time (5-80 us) that reads
   the same as the slow weak-pull reference, then build and commit the block.

## Ready-made key maps (`app/at32maps.mjs`, Soul HE 2.17.7)

A board whose wiring is already known skips the finder. On a MadLions Artery
board the setup box offers **Use the ready-made key map**; the owner says which
keyboard it is. `At32Finder.useMap` checks that the select pins are free and
that every key's sensor rests where a sensor can, then the owner presses four
keys (A, O, Space, Backspace: every select pin low and high). Only if all four
are where the map says are the timing check and the commit run. The map goes
on the keyboard as an ordinary wiring block; the firmware is not changed.

`ml-60` (61 keys: MAD Light 60 HE 10F6, MAD60 HE V2 1120 / 1121 / 1122 / 11C2):
select PB3 PB4 PB5 (1, 2, 4), inputs PB1 PC5 PA0 PA1 PA2 PA3 PA5 PA6 PA7, a
pressed key reads lower. From the tables in the 10F6 1.03 stock firmware (pins
0x0802AB50, keys 0x0802AB74), key for key the same as Leiifa60-HE's MAD60 HE
V2. A finder report from a real MAD Light 60 HE (2026-12-22) shows the same
nine steady inputs and that only PB3 PB4 PB5 move them. Fn is the corner key,
as in the stock keymap.

**Its lights** (Soul HE 2.18.0, Soul AT32 1.12.0). The map also carries the board's 65
lights: an AW20216S LED driver chip on SPI3 (PC10 clock, PC11 out, PC12 in, PC8 select, PC9
enable), from the same stock firmware (start-up at 0x080218DC, registers of each light at
0x0802B388, light of each key at 0x0802C25C). The open MAD60 HE V2 firmware has the same
registers for all 61 keys. Nothing is asked: the program matches each saved key to its place
by select pins and input, so a wiring saved by the key finder works too, writes the light
block (docs/PROTOCOL.md) and reads back whether the chip answers. The lights come on by
themselves after the map, or with **Turn on the lights** on the Home page.

That report also showed why the finder failed there, fixed in 2.17.7:

- All its sensors rest within about 100 counts, so a select pin moves an input
  by only 20 to 100. One noise figure for all inputs (PC4, no sensor, jumps by
  1100) hid that. Each input now has its own, and jumpy ones are not watched.
- A pin is a select pin if some input moves the same way each of three times it
  is held and comes back; drift on the others no longer makes it a "counter".
- Inputs that jump by themselves at most of their places are left out of the
  scan: they looked like key presses.
- A multiplexer place with no sensor keeps the reading of the place before it,
  so a key could be saved at the empty place next to it. The first of the two
  is taken.

## Find the lights (`app/at32light.mjs`, Home: Lights)

Shown once the keyboard is set up and INFO byte 28 = 1 (the light command;
its id, op bytes and the light block layout sit at the top of
`app/at32light.mjs`) and light INFO says a driver is there.

1. The light pin: PA10 alone, then PA10 with a power switch pin the key
   wiring does not use (PC10..PC13, PB13, PB12, PA9 with the weak pull-up,
   then the first four with the pull-down): at most 12 tries, each lights the
   first 128 (or max) dim white and asks "Did the keyboard's lights come on?",
   stopping at the first yes. A pin the keyboard refuses is skipped without a
   question; "data pin held by another chip" stops at once. Push-pull power
   (high, then low, at most 6 tries) only after a separate yes. Not found:
   "Soul couldn't find the lights on this keyboard" and a lights report
   (what was tried) to send in.
2. Colour order: light 1 red, "Is it red?" (GRB), else "Is it green?" (RGB).
3. Each light alone: the owner presses the key under it (read with LIVE,
   0xCA), or No key under this light (underglow), There's no light on now
   (the chain ends: count), Back one light, Stop.
4. Points from the key positions in the wiring block (x 0..224, y 0..64);
   lights with no key sit between their neighbours in the chain, or along the
   bottom edge at the chain's start or end. Flags: modifiers (Esc, Tab, Caps,
   Shift, Ctrl, Win, Alt, Fn, Menu, Enter, Backspace) 1, other keys 4, no key 2.
5. Stage (op 3, 56 bytes a part), commit (op 4), read back (op 5). The
   Lighting tab is there while light INFO says a block is saved; Forget the
   lights (op 6) takes it away again.

## Checks

- `fw/keyboards/soul-at32/tests/sa_host_test.c`: the firmware code on two
  pretend boards (RongYuan-style counter + mux, MadLions-V2-style 9 inputs +
  mux), plus the universal finder through SCAN 5-9 / BOARD 4-5 on the
  RongYuan board (busy refusals, weak and push-pull walks, commit refusals,
  power cycle, damaged SOULWIRE page, forget): 321 checks, including no
  driven pin ever driven and no USB / SWD pin touched.
- `fw/keyboards/soul-at32/tests/sa_universal_test.c`: the universal finder
  through the firmware's commands on nine pretend boards (74HC164, one-hot,
  counter without reset, mux on the crystal pins, Wooting-style, ...): found,
  every key, both pages committed, three power cycles: 638 checks.
- `fw/tests/finder/run.sh`: the finder core on the pretend boards: 925 checks.
- `app/tests/at32_finder_check.mjs`: the JavaScript finder against the real
  firmware code (`sa_bridge`, `sa_ubridge`): the first finder as before, and
  the fallback to the universal finder on five boards (74HC164, one-hot,
  counter without reset, mux on PC13-PC15, Wooting-style) end to end; a board
  the first finder handles stays with it: 154 checks.
- The same script: the finder and the ready-made map on a pretend MAD Light 60
  HE (`board_ml60`, readings from the real report): all 61 keys each way. The
  finder before 2.17.7 gets at most 3 of them right there.
- `app/tests/at32_map_ui.cjs`: the ready-made map in the program: Stop, a wrong
  key, the four check keys, restart, all 61 keys, then the finder on the same
  board.
- `app/tests/dfu_check.mjs`: the recovery-mode flasher against a pretend
  chip (locked, empty, write, verify, option bytes never written).
- `app/tests/recovery_target_check.mjs`: two keyboards mixed up in recovery
  mode (put back, a half-done update, a half-done Soul Instant 68 load), the
  same things on the right one, and the last stock copy kept.
- `app/tests/at32_ui.cjs`: the whole flow in the program: save the chip,
  install, the finder on a 60% board, settings pages, back to recovery mode,
  the saved copy put back byte for byte.
- `app/tests/at32_wire_ui.cjs`: the program falling back to the universal
  finder on a pretend 74HC164 board: plain-words progress and wiring, the
  same press-each-key steps, restart scanning from the SOULWIRE page.
- `app/tests/at32_lights_check.mjs`: Find the lights against a pretend
  keyboard in JS (`at32_lights_mock.mjs`: 70 lights on PA10, serpentine, 2
  underglow): try order and first yes, a PC10 / PC12 power switch, refusals,
  push-pull only after a yes, colour order swap, the mapping with a wrong key,
  Back and a taken key, the block round trip and check, the Lighting page
  flag, both other command framings: 151 checks.
- `app/tests/at32_lights_ui.cjs`: the whole flow in the program against the
  real firmware in `sa_ubridge` (the key finder on the X68, then the lights,
  the Lighting page, Forget); `MOCK=js` runs it against the JS keyboard.
- `fw/keyboards/soul-at32/tests/check_vendor_emu.py`: the MadLions V2 and
  RongYuan builds in Unicorn, including where the SOULWIRE page sits and that
  LEAVE 1 erases it.

## Not checked (needs a real board)

- USB on the internal clock (HICK + SOF trim) and on the high-speed core's PHY
  when the CPU runs from HICK.
- The 2 s port swap on a real PC.
- Real sensor noise, settle times and wiring the pretend boards don't have.
- Whether a given board's BOOT0 pad is reachable without soldering.
