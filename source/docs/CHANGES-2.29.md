# Soul HE 2.29.0: the self-built Soul Instant 68 (2026-12-26)

Abel asked for a keyboard with several processors that is always reading. Its board is a
separate project; this is its firmware, and the button in Soul HE that loads it.

**Nothing here has run on a real board.** Every check is a PC model or an emulator.

## What is new

- **The keyboard's firmware**, Soul Instant 68 0.1.0: three STM32G431 read 23 sensors each,
  all the time (each key every 7 us), and one AT32F405 does the rest and is the USB keyboard.
  About 0.05 ms from the sensor to a report that is ready; the PC fetches one every 0.125 ms.
- **Load Soul Instant 68** on the recovery-mode card. One press loads all four processors: the
  PC writes the first one, and that one writes the three readers when it starts. A load that
  was cut off is finished with one press.
- **Updates** on the running keyboard: one press, no BOOT button, settings kept.
- **Processors** on the Settings page: whether each of the four works, and why not.

For the owner: `instant/loader/LOADING.md`. How the program does it: `docs/INSTANT-68.md`.

## Other keyboards

Their firmware is unchanged, and so is what Soul HE does with them. The recovery-mode card of
Artery keyboards now first asks whether you built the keyboard yourself; the two steps for
bought keyboards are the same as before, right below that.
