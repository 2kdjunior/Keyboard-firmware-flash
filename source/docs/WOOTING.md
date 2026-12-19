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

The 80HE emulator test checks each of these on the built firmware.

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
