# Soul on Wooting keyboards

Soul goes onto some Wooting keyboards through **Wooting's own bootloader**.
That bootloader sits at the start of the chip and an update never writes it.
So the case stays shut, and a held key combination at plug-in always gets the
keyboard back to Wooting's update mode. **The way back to stock is Wootility**
(its own update, or its restore).

**Nothing here has run on a real keyboard.** Each build compiles and runs in
an emulator test. The app's install steps run against a pretend keyboard in
tests. A real keyboard may still not start, not show up, or read keys wrongly.
The way back does not depend on Soul working.

## Which models

| Model | USB (stock / update mode) | Chip | Soul | Recovery keys at plug-in |
| --- | --- | --- | --- | --- |
| 80HE | 31E3:1400-1402 / 140F | GigaDevice GD32F425 | **Beta**, offered (`fw/keyboards/wooting-80he`) | Pause + Right arrow |
| 60HE+ | 31E3:1320-1322 / 132F | GigaDevice GD32F303 | **Beta**, offered (`fw/keyboards/wooting-60he-plus`) | Fn + Backspace |
| 60HE (ARM) | 31E3:1310-1312 / 131F? | not published (guess: GD32F303) | **Not offered**: the chip is a guess | Fn + Backspace |
| Two HE (ARM) | 31E3:1230-1232 / 123F? | not published | **Not offered**: the chip is a guess | not documented |
| 60HE v2 | 31E3:1340-1342 | not published | **Not offered**: updates reported signed (below) | not documented |
| 80HE+ | 31E3:1410-1412 | not published | **Not offered**: updates reported signed (below) | not documented |
| 60HE (AVR), Two HE (AVR), One, Two | various | ATxmega128A4U (8-bit) | Not possible (Soul is ARM only) | |

"Not offered" models have a card in the app that says why. The Install
button stays off and nothing is sent to the keyboard.

## How an install goes

1. **Save first.** The app reads what the stock firmware reports (version,
   serial, settings) and saves it. You agree to the way back: the stock
   firmware cannot be copied off a Wooting, so the way back is Wootility.
2. **Update mode.** The app sends the stock firmware's own "enter update mode"
   command (`D1 DA 02`, option bits 0, so the recovery keys stay on). If the
   keyboard does not switch, the app asks you to hold the recovery keys while
   plugging in.
3. **Write.** Unlock, start the upload with the block count, then each
   256-byte block and a "write block" command.
4. **Check.** The 80HE's bootloader reports the last block it wrote. The
   60HE+'s older bootloader (2.0) does not have that command (it answers
   "unsupported"), so there the CRC-24 alone is the check. In both, the
   bootloader's CRC-24 over what it wrote must equal the file's.
5. **Start.** Only if the check passes does the app tell the bootloader the
   upload is complete. Until then the keyboard stays in update mode, even
   after unplugging. An interrupted install is safe.

The 60HE+ bootloader sends each reply as four 64-byte reports and takes each
block as four 64-byte reports. The 80HE's (2.3) uses one 256-byte report. The
app reads every report of every reply, and refuses a 60HE+ update mode that
answers in 256-byte reports.

## What Soul never touches

- The bootloader (80HE: 0x08000000-0x08007FFF, 60HE+: 0x08000000-0x08006FFF).
- Wooting's serial and device pages near the end of the flash.
- Option bytes, read-out protection, write protection. No option-byte code is
  in the image. The build fails if the option-byte unlock keys are in the
  image. The emulator tests check that no option-byte register is written.

Soul writes only its own settings area (80HE: sector 10 at 0x080C0000;
60HE+: 0x0806C000-0x0807FFFF).

## First try on a real 80HE

Soul 2.12 for the 80HE is built and checked in the emulator and in the app's
tests only. Nobody has run it on a keyboard yet. This is what to do the first
time.

**Before you start**

1. Install Wootility (wootility.io or the Wootility app) and open it with the
   80HE plugged in. Check that it sees the keyboard.
2. Write down the firmware version Wootility shows. The Soul HE program also
   saves it in step 1 of the install.
3. Have a second keyboard or a mouse at hand, in case the 80HE stops typing.

**Install**

1. Close Wootility. Open the Soul HE program with the 80HE plugged in.
2. On the "Wooting 80HE" card, press **1. Save its details and the way back**
   and read the box that pops up.
3. Press **Install Soul 2.12 (no case opening, beta)**. The keyboard drops off
   USB, comes back in Wooting's update mode, gets written and checked, then
   restarts. If it does not switch by itself, the program asks you to unplug
   it, hold **Pause + Right arrow**, and plug it back in.
4. Wait for "Soul 2.12 is on the Wooting 80HE". The card changes to "Soul on
   your Wooting 80HE".

**What to look for**

- **Keys:** every key types, including the top row and the arrow keys. Press
  each key slowly and fast. Check that none repeats or sticks.
- **Lights:** none. The LEDs stay off in this build. That is expected.
- **8 kHz:** on the Settings page, under **Keyboard speed** press **Measure**, type for 4 seconds and open
  "The numbers". It should say the PC asks every 0.125 ms (8000 Hz). If it
  says 1 ms (1000 Hz), the keyboard is on a full-speed port or hub: try a USB
  port on the back of the PC. The program shows no 1000/8000 Hz choice for the
  80HE: Soul asks for 8000 Hz whenever the port runs at high speed.
- **Restarts:** unplug it and plug it back in a few times. Soul should start
  each time.

**The way back (works whatever Soul does)**

1. Unplug the keyboard.
2. Hold **Pause** (the top-right key) and **Right arrow**.
3. Plug it in while holding them. Then let go.
4. Close the Soul HE program and open Wootility. It offers to restore the
   keyboard. Let it finish.

While Soul works, **Put it in Wooting's update mode** on the "Soul on your
Wooting 80HE" card does steps 1-3 for you. Soul also goes to update mode by
itself after a watchdog reset, a crash, or two starts in a row that never
reach USB.

**If something is wrong, send back**

- The program's report: **Save keyboard info** on the keyboard's card on the
  Home page (USB IDs and HID interfaces). It may call the keyboard a MAD68 HE:
  the main card does not know the 80HE yet; the USB IDs are what matter.
- The file saved in step 2 of the install (Documents\Soul HE\keyboard-info).
- The **Keyboard speed** numbers from the Settings page, if Soul starts.
- What you saw: which keys failed, whether it showed up at all, and what
  Wootility said afterwards.

## Going back to stock

1. Close the Soul HE program.
2. Open Wootility with the keyboard plugged in.
3. If Wootility shows the keyboard and offers an update, accept it.
4. If it does not show it: unplug, hold the recovery keys (table above), plug
   in while holding them, let go. Wootility then offers to restore it.

Wootility downloads Wooting's firmware and writes it through the same
bootloader. On the 80HE, openwoot's author did this on real keyboards. On the
60HE+, wooting-spoof wrote a changed stock image and put stock back this way.
Nobody has done it after Soul yet.

## Wooting's own USB fixes (80HE)

Wooting keeps a TinyUSB fork with fixes for the GD32F4 USB block
(github.com/WootingKb/tinyusb, MIT). Soul applies them at build time from
`fw/hardware/gd32f4xx/tinyusb_wooting.py`. The TinyUSB folder in `deps` is
never changed.

| Wooting commit | What it fixes | In Soul |
| --- | --- | --- |
| 058624043 | wrong STALL (NZLSOHSK left off) | patched |
| 7c2565e42 | out-of-order EP0 OUT / SETUP | patched |
| 3bf09cc8c | bus reset seen at its start | patched |
| a7c8b8c91, db2002e4b | resume on the first SOF (fallback SOF) | patched |
| 9e908e651 | 80HE deadlock: mode-mismatch interrupt never cleared | patched |
| 173b3f87d | IN/OUT endpoint flag livelock | already in TinyUSB 0.20.0 |
| 106d433ac | HID OUT not re-armed after a failed transfer | already in TinyUSB 0.20.0 |
| 6a2de82ae | manual HID OUT re-arm API | not ported (changes a shared callback; not needed for Soul's HID use) |
| (FIFO layout) | Wooting's RX/TX FIFO sizes | patched |
| c66f00e3c | SOF flag cleared in the right register | already in TinyUSB 0.20.0 |
| e90a40975 | HID instance bounds | not needed (Soul passes valid instances) |
| 0bd4978c2, c2ca503ed, 4e5b66f67 | TX FIFO flushes | already in TinyUSB 0.20.0 (all flushed at bus reset and before endpoints reopen) |
| 83bc77074 | ULPI turnaround time 9 | already in TinyUSB 0.20.0 |
| bff9440d9, 05a34347e, 60560925f | USB state on a configuration reset | covered by TinyUSB 0.20.0 (all endpoints closed before a new configuration) |

The 80HE emulator test checks each of these on the built firmware.

Soul 2.12 also changed these for the 80HE (all checked in the emulator):

- The VBUS-ignore bit (GCCFG bit 21) is now left clear, as Wooting's fork
  and openwoot both have it. The earlier bundled build (2.09.1) set it.
- The safety-net counters moved from the top of RAM to RTC backup register
  19. The bootloader runs before Soul with its own stack, so the RAM copy
  probably never survived a reset.
- At start Soul undoes what the bootloader may leave behind (it jumps to Soul
  without a reset): interrupt mask and priorities, the process stack, fault
  traps.
- The program is told the link runs at high speed, so its statistics and
  skipped-poll counter count 125 µs frames.

The 60HE+ uses a different USB block (the STM32F1-style "FSDEV"). Soul uses
TinyUSB 0.20.0's FSDEV driver with its own GD32F30x port header. Wooting's
fork has a "GD32F303 support" commit for this block; Soul did not copy it,
but it agrees on the packet memory layout (512 bytes).

## The 60HE v2 and 80HE+: verdict

**Not offered, and nothing is ever sent to them.**

- The only public source for "signed updates" is wooting-spoof's README
  (section 13, "Constraints"): "The 60HE v2 and 80HE+ use a different reader
  and a secure bootloader with certificate attestation." It gives no detail
  and no evidence.
- Wootility's public changelogs (5.2.1 "60HE v2 support", 5.4.0-beta.2
  "Guided Restore flow", 5.4.2 "80HE+ support") say nothing about signing,
  certificates or a new bootloader. They do not deny it either.
- Neither chip has been published. openwoot has no support for either.
- So the claim is **unconfirmed but plausible**, and nothing shows they are
  unsigned. They stay "not offered" until someone examines one of their
  update files and shows the bootloader takes an unsigned image.

## Facts the sources disagree on

- **60HE+ RAM:** openwoot says 96 KB. The chip marking in a photo (GD32F303
  **VE**) means 64 KB. Soul uses 64 KB, which works either way.
- **60HE+ flash size:** the VE marking means 512 KB, but Wooting's pages sit
  near 0x080FFFFF (1 MB). Soul keeps code below 0x08040000 and its settings
  below 0x08080000, so it works either way. The program's memory read refuses
  anything past the chip's real size.
- **60HE+ serial page:** openwoot says 0x080FD000. wooting-spoof says
  0x080FF000 (and a PID word at 0x080FFFFC). Both are in the second half of
  the flash, which Soul never writes.

## Sources

- openwoot, github.com/Mewski/openwoot, commit 0a2e4d0, MIT: pins, sensor
  maps, keymaps, bootloader protocol (code adapted with notice in each
  keyboard's `NOTICE`).
- wooting-spoof, github.com/iris8721/wooting-spoof, commit 977f9c4, **no
  licence**: read as documentation only. No code or text was taken.
- WootingKb/tinyusb, MIT: the 80HE USB fixes.
- GigaDevice GD32F4xx / GD32F30x firmware libraries via
  CommunityGD32Cores/GD32Firmware (BSD-3).
- Wootility changelogs on wooting.io (5.2.1, 5.2.4, 5.4.0-beta.2).
