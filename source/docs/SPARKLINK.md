# SparkLink / XSYD bootloader (research only, not offered)

SparkLink ("XSYD", "PlayJoy") is a keyboard platform behind more than 500 USB
IDs: AULA WIN 60/68 HE PRO and MAX, Everglide, IROK, EWEADN, Weikav, Chilkey,
GravaStar and more. Its boards update through a bootloader that shows up as
USB **1C4F:EE88**, with no case opening.

`app/xsyd.mjs` holds the start of a Soul HE route through that bootloader. It
is **switched off**: `XSYD_OFFERED` is false, the user interface does not show
it, and it refuses to send anything unless a test asks for research mode.

## What is known

- The bootloader steps, from public notes: a handshake (BL_SIGN, using TEA
  with keys that sit in the maker's public program), erase (BL_ERASE), writes
  of 244 bytes (BL_WRITE), a check number (BL_RCRC, CRC-16 with polynomial
  0x8408) and a jump back to the program (BL_TOAPP).
- The maker's updater takes any file in offline mode, so there is no signature
  on the firmware.
- **Going into the bootloader erases the keyboard's program.**
- The AULA WIN HE program is RISC-V and sits 16 KB into the flash, behind the
  bootloader. Settings live from 0x08020000. Its chip looks like a WCH
  CH32V30x, but that is a guess.

## What is missing

1. **The command bytes.** No public source gives the opcodes or field layout
   of the five steps. Every one is `null` in `XSYD_WIRE`, and nothing is sent
   while any is unknown. One USB recording (USBPcap) of the maker's updater
   would fill them in. `xsydFrames()` in `app/usbcap.mjs` lists the frames of
   such a recording.
2. **Which chip.** No SparkLink board has a confirmed chip. Some are Arm, some
   RISC-V, and some use several chips.
3. **A Soul build** for that chip, placed at 0x4000 behind the bootloader.

## The rules it already follows

- The maker's stock file for the board must be loaded and checked **before**
  anything is sent, because entering the bootloader erases the program.
- Writes stay between 0x4000 and the settings (0x08020000). The bootloader
  and the settings are never written.
- Only the five steps can be sent; anything else is refused before sending.
- The check number is compared after writing. If it doesn't match, the
  keyboard stays in the bootloader and the stock file can go back with the
  maker's updater (offline mode).

## Tests

`node app/tests/xsyd_check.mjs` runs the whole flow against a pretend
bootloader (`app/fake_xsyd.mjs`). That pretend bootloader uses **invented**
command bytes, so the tests check the logic and the safety rules, not the
real wire format.

## Sources

- shizunavn/OpenAula (Apache-2.0): `docs/xsyd_knownstate.md` (0x5C frame,
  checksum, TEA keys found in `XSYD_UPDATE_LZ.exe`), `docs/xsyd-protocol.md`.
- Soul's own research: `any-keyboard-2026-12-16/chip-families.md` section 3,
  `any-keyboard-r2/other-brands.md` section F.
- The SparkLink web drivers (for example the WLMOUSE and IROK pages) could not
  be reached from here.
