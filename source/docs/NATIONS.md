# Nations N32H48x keyboards (Luminkey Magger60 HE, MCHOSE Ace 68 Turbo 8K and its sisters)

Soul N32H HE is Soul for keyboards built on the Nations N32H48x chip. It is the
same universal Soul as Soul AT32 (the key finder or a ready-made key map sets up
the keys), on its own chip layer. It goes on **through the maker's own update mode, with the case shut**.

**Not yet run on a real keyboard.** It is checked in an emulator and against a
pretend keyboard only. Treat it as beta.

## Which keyboards

| Keyboard | USB ID | Status | Why |
| --- | --- | --- | --- |
| Luminkey Magger60 HE | 19F5:FB49, update mode 19F5:AF1F | **Beta, case shut** | The stock firmware can read the whole chip out, and the update mode checks no signature. Both proven on a real Magger60 by open-magger60. |
| MCHOSE Ace 68 Turbo **8K** | 3837:3028, update mode 3837:3029 | **Beta, case shut** | MCHOSE's own update file (V1.14), run in an emulator, reads back the whole chip and restarts in the same update mode. The key map is ready-made. |
| MCHOSE Mix 87 III, Ace 68 III, Ace 68 Air III, Ace 68 Air 2, Ace 68 V2 III, Ace 75 8K | 3837:300D, 3837:3003, 41E4:2132, 3837:300A, 3837:3024, 3837:303C | Research | Most likely the same chip and layout. Nobody has looked at their own firmware files yet. Not offered. |

The MCHOSE Ace 60 (41E4:2101) is a different chip (N32G43x). It is not covered here.
The Ace 68 Turbo **16K** (3837:3026, update mode 3837:3027) looks the same from
outside but has a WCH chip with two RISC-V cores: see the end of the MCHOSE part.

## How it works

All of this happens in the **box of the keyboard's maker** on the Home page. The
words below are the Magger60's; the Ace 68 Turbo 8K goes the same way.

1. **Save the whole chip.** The stock firmware reads the chip out (512 KB). The
   first 264 KB (bootloader, program, settings) are read **twice**. Both reads must
   be the same. The rest must be empty. The copy is kept in the program and saved
   as a file (`Magger60HE-whole-chip-xxxxxxxx.bin`). Keep that file safe.
2. **Install Soul.** The keyboard restarts in Luminkey's update mode. Soul goes on,
   followed by the keyboard's **own settings pages, unchanged** (its calibration
   stays). Every byte is checked. Then Soul starts and the key finder runs.
3. **Put the stock firmware back.** On Soul's card press "Put the stock Luminkey
   firmware back". Soul wipes its own pages and restarts in update mode. The stock
   program, settings and data from the saved copy go back, byte for byte.

You can also get to update mode by hand: unplug, hold **Esc + left Ctrl**, plug in.
From there the box can install Soul or put the stock firmware back. If the program
no longer has the copy, press "Load a saved whole-chip copy" and pick the file.

## Safety

- Nothing is erased before the whole chip is saved and checked.
- To the stock firmware this program only sends read requests (commands 03 and E0,
  no data) and the one packet that restarts it in update mode. Every packet is
  checked just before it leaves. Anything else is refused.
- To the update mode it only sends erase, write, check, end and start. Every data
  packet must match the image byte for byte.
- If anything goes wrong, it stops at once. It does not send "start". The keyboard
  stays in update mode, so you can try again or put the stock firmware back.
- The bootloader itself is never written. The update mode can't reach it.
- No option bytes, no read protection, nothing else.
- Safety net in Soul: if Soul fails to start three times in a row, or the chip's
  watchdog fires, or Soul's own image is damaged, Soul goes back to the update mode
  by itself.

## MCHOSE Ace 68 Turbo 8K

Everything here was read out of MCHOSE's own update file (V1.14, 28 July 2026,
229,720 bytes, SHA-256 `861f7bce...fc0a9a`) and its web updater M HUB. Neither is
in this repository.

- **Layout**: the Magger60's. Vectors at 0x08008000, ID block at 0x08028000
  (VID 3837, PID 3028), settings up to 0x08040000, data tail 0x158 bytes.
- **Reading the chip**: run in an emulator, the E0 command gave back the right
  bytes at every address tried from 0x08000000 to the end of the 512 KB.
- **Talking to it**: the command interface is the Magger60's (usage page 1, usage 0,
  64 bytes, no report number), read from its USB descriptors.
- **Update mode**: the same packet as the Magger60 sets the flag at 0x0802C000 and
  restarts. It comes back as 3837:3029 and takes the same erase, write, check, end
  and start commands. The erase packet carries that ID: `81 07 37 38 29 30`.
- **Keys**: 68 keys on 16 ADC inputs through 4-way switches, select pins PB3 and
  PB4. Two keys and four inputs sit elsewhere than on the Magger60; the firmware
  knows this keyboard by its ID block. Soul treats "which group of 16" as a third
  select pin (shown as PB5 in the finder).
- **Ready-made key map**: `mchose-turbo8k` in `app/at32maps.mjs`, from the table of
  default keys in that file. Five key presses confirm it; the key finder is still
  there if one does not fit.
- **Pins the stock firmware holds**: PA15 low, PB5 low, PF10 low (open drain). Soul
  does the same. PF5 switches the lights; Soul leaves it alone, so they stay off.

Not known without a real one: its bootloader was not seen (only MCHOSE's updater
for it), so which key to hold for update mode is not certain (Esc is what is reported for
its sister, the Ace 68 GT). Starting it from the running firmware needs no key. **Do only "Save the whole chip" first**: it writes nothing, and the copy
holds the bootloader, so it can be checked before anything is installed.

## MCHOSE's other N32H boards

These are research. This program does not write to them. Their update mode's USB
IDs are known (M HUB's list): Mix 87 III 3837:302C, Ace 68 III 3837:302A, Ace 68
Air III 41E4:2133, Ace 68 Air 2 3837:300B, Ace 68 V2 III 3837:3025, Ace 75 8K
3837:303D. Each one's firmware file still has to be read the way the Turbo's was:
the chip, whether E0 reads back, and where its keys are. Until then the code
**refuses to erase anything** on them.

## The 16K version of the Ace 68 Turbo

USB 3837:3026, update mode 3837:3027. Its update file (V1.26) holds two RISC-V
programs, one per core, for a WCH chip of the CH32H417 class. Soul has no version
for that chip. It would need a new chip layer: clocks, ADC, flash, high-speed USB
and the start of both cores. The update protocol is the same and the stock file is
public, so once that exists it can go on with the case shut.

## What Soul N32H does on the chip

- Program at 0x08008000 (behind the maker's bootloader), up to 128 KB.
- Soul's own pages at 0x0806C000-0x0807FFFF. The stock firmware does not use this
  part of the chip (the copy is checked for that).
- High-speed USB (8 kHz polling) on the chip's built-in high-speed PHY.
- Restart in update mode: Soul sets the maker's update flag (0x0802C000, bit 0)
  and restarts, the same way the stock firmware does.

## Not known yet (needs a real keyboard)

- High-speed USB start-up on this chip (TinyUSB's DWC2 driver, set up from
  open-magger60's findings; MCHOSE's file sets the same values).
- Which pin goes with which ADC input on this chip (taken from open-magger60's
  tables; the key finder checks the keys anyway).
- How the reset flags behave after the bootloader starts Soul.

## Files

- `fw/hardware/n32h48x/`, `fw/src/hardware/n32h48x/`: the chip layer (own register
  header from public facts; no Nations SDK code).
- `fw/keyboards/soul-n32h/`: the keyboard; `tests/check_n32h_emu.py` is the
  emulator check (start, watchdog, flash, the way to update mode, the safety net,
  ADC, USB set-up); `tests/check_n32h_turbo_emu.py` is an Ace 68 Turbo 8K with all
  68 keys, the ready-made map included.
- `app/nations.mjs`: the protocols, checks and image builders. `app/nationsui.mjs`:
  the box. `app/fake_nations.mjs`: the pretend keyboard.
- Tests: `node app/tests/nations_check.mjs`, `PORT=8768 node app/tests/nations_ui.cjs`.

## Sources

- oliverwang1107/open-magger60 (Apache-2.0): the chip, the flash layout, the
  bootloader study, the read commands and the update protocol. Its own firmware
  runs on a real Magger60.
- PashOK7/HallJoy notes on MCHOSE's ARM boards (layout and command set).
- MCHOSE's update files and M HUB (facts only).
