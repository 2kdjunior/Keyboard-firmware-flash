# Nations N32H48x keyboards (Luminkey Magger60 HE, MCHOSE N32H boards)

Soul N32H HE is Soul for keyboards built on the Nations N32H48x chip. It is the
same universal Soul as Soul AT32 (the key finder sets up the keys), on a new chip
layer. It goes on **through the maker's own update mode, with the case shut**.

**Not yet run on a real keyboard.** It is checked in an emulator and against a
pretend keyboard only. Treat it as beta.

## Which keyboards

| Keyboard | USB ID | Status | Why |
| --- | --- | --- | --- |
| Luminkey Magger60 HE | 19F5:FB49, update mode 19F5:AF1F | **Beta, case shut** | The stock firmware can read the whole chip out, and the update mode checks no signature. Both proven on a real Magger60 by open-magger60. |
| MCHOSE Mix 87 III, Ace 68 III, Ace 68 Air III, Ace 68 Air 2, Ace 68 V2 III, Ace 68 Turbo 8K, Ace 75 8K | 3837:300D, 3837:3003, 41E4:2132, 3837:300A, 3837:3024, 3837:3028, 3837:303C | Research | Most likely the same chip and layout. But the update-mode USB ID and the chip read-back are not confirmed. Not offered. |

The MCHOSE Ace 60 (41E4:2101) is a different chip (N32G43x). It is not covered here.

## How it works on the Magger60

All of this happens in the **Luminkey box** on the Home page.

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

## MCHOSE N32H boards

These are research. This program does not write to them. Two things are missing:

- The update mode's USB ID. One recording of an M HUB update would give it and
  show whether it is the same update protocol.
- Whether the stock firmware answers chip reads (E0) like the Magger60.

Until the second is proven, the way back is the maker's own stock file. The code
already **refuses to erase anything without that file** for these boards.

## What Soul N32H does on the chip

- Program at 0x08008000 (behind the maker's bootloader), up to 128 KB.
- Soul's own pages at 0x0806C000-0x0807FFFF. The stock firmware does not use this
  part of the chip (the copy is checked for that).
- High-speed USB (8 kHz polling) on the chip's built-in high-speed PHY.
- Restart in update mode: Soul sets Luminkey's update flag (0x0802C000, bit 0)
  and restarts, the same way the stock firmware does.

## Not known yet (needs a real keyboard)

- High-speed USB start-up on this chip (TinyUSB's DWC2 driver, set up from
  open-magger60's findings).
- Which pin goes with which ADC input on this chip (taken from open-magger60's
  tables; the key finder checks the keys anyway).
- How the reset flags behave after the bootloader starts Soul.

## Files

- `fw/hardware/n32h48x/`, `fw/src/hardware/n32h48x/`: the chip layer (own register
  header from public facts; no Nations SDK code).
- `fw/keyboards/soul-n32h/`: the keyboard; `tests/check_n32h_emu.py` is the
  emulator check (start, watchdog, flash, the way to update mode, the safety net,
  ADC, USB set-up).
- `app/nations.mjs`: the protocols, checks and image builders. `app/nationsui.mjs`:
  the Luminkey box. `app/fake_nations.mjs`: the pretend keyboard.
- Tests: `node app/tests/nations_check.mjs`, `PORT=8768 node app/tests/nations_ui.cjs`.

## Sources

- oliverwang1107/open-magger60 (Apache-2.0): the chip, the flash layout, the
  bootloader study, the read commands and the update protocol. Its own firmware
  runs on a real Magger60.
- PashOK7/HallJoy notes on MCHOSE's ARM boards (layout and command set).
