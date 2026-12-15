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

Nothing here has run on a real keyboard yet. Everything was checked against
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
   chip, so a copy from another keyboard is refused.

## The firmware (`fw/keyboards/soul-at32`)

- Linked at 0x08000000 and uses the first 128 KB only (fits the 128 KB and
  256 KB AT32F405 parts). Wiring block page at 0x08013800, settings
  (wear levelling) from 0x08014000.
- Clock: HICK (internal 48 MHz) PLL to 216 MHz, always, so it starts on any
  board. If a 12 MHz crystal answers it is noted (needed only for the
  high-speed USB PHY).
- USB: tries the full-speed core (PA11/PA12, clock trimmed from USB SOF) or
  the high-speed core's built-in PHY (PB14/PB15), guessed from which pair the
  board pulls down. If the PC has not configured it within 2 s it restarts on
  the other core (a `.noinit` word remembers the try). A saved block
  remembers the port that worked.
- No lighting (the LED wiring is not known) and no wireless: Soul AT32 works by
  cable. Both come back when the saved copy is put back.

### Safety rules the firmware enforces

- USB, SWD (PA13/PA14) and crystal pins (PF0/PF1, PC14/PC15) are never
  touched.
- A pin is driven push-pull only after it proved nothing else drives it: it
  followed both the weak pull-up and the weak pull-down. The finder itself
  only drives with the weak pulls (about 40 kOhm, harmless).
- At every power-up each control pin of the saved block must pass that proof
  again, or the scan does not start (the keyboard still answers on USB).
- An ADC input pin can never also be a control pin.
- Finder commands are refused while a working block is active, except read
  and erase.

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

What the finder can **not** work out yet (it says so and writes nothing):
one-hot column drives, shift registers, a counter without a reset pin.

## Commands (raw HID, 64 bytes, 0xD8-0xDF)

| Cmd | Name | What it does |
| --- | --- | --- |
| D8 | INFO | version, block state (0 none, 1 active, 2 written not yet started, 3 pin proof failed), USB port, crystal, max keys, keys, flash KB, usable pin mask, max sites |
| D9 | PROBE | up to 40 pins: weak pull-up read, weak pull-down read |
| DA | SET | pin modes in pairs, all or nothing (push-pull only on proven pins) |
| DB | ADC | one channel: average and spread |
| DC | PULSE | weak pulse on a pin |
| DD | PLAN | a scan description in chunks |
| DE | SCAN | check / baseline / top / read values / scan the plan |
| DF | BOARD | read the block, stage a part, commit (validate, prove pins, write, verify), erase |

Refusal reasons 0-18: OK, MAGIC, SIZE, VERSION, KEYS, COUNTS, PINS, INPUTS,
COUNTER, SITES, KEY_SITES, SPECIAL, NAME, CHECK, TIMING, PROOF, FLASH, ACTIVE,
PARAM.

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

## Checks

- `fw/keyboards/soul-at32/tests/sa_host_test.c`: the firmware code on two
  pretend boards (RongYuan-style counter + mux, MadLions-V2-style 9 inputs +
  mux): 172 checks, including no driven pin ever driven and no USB / SWD pin
  touched.
- `app/tests/at32_finder_check.mjs`: the JavaScript finder against the real
  firmware code (`sa_bridge`): pins found, every key found, block accepted
  after a power cycle, 48 checks.
- `app/tests/dfu_check.mjs`: the recovery-mode flasher against a pretend
  chip (locked, empty, write, verify, option bytes never written).
- `app/tests/at32_ui.cjs`: the whole flow in the program: save the chip,
  install, the finder on a 60% board, settings pages, back to recovery mode,
  the saved copy put back byte for byte.

## Not checked (needs a real board)

- USB on the internal clock (HICK + SOF trim) and on the high-speed core's PHY
  when the CPU runs from HICK.
- The 2 s port swap on a real PC.
- Real sensor noise, settle times and wiring the pretend boards don't have.
- Whether a given board's BOOT0 pad is reachable without soldering.
