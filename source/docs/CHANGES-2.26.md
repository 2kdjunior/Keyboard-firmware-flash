# Soul HE 2.26.0: Tournament mode removed (2026-12-22)

Abel: "tournament mode, like just get rid of that whole kind of tab". Profiles stay.

Program-only release. The bundled firmware files are the same as in 2.25.1 (firmware 2.13,
Soul AT32 1.15.0). Tournament mode is also gone from the firmware source; the next firmware
build ships that part.

## Program

- Games has three tabs: **SOCD**, **Extra keys**, **Switch by game** (with the Windows key lock).
- Gone: the Tournament tab, its per-profile switches, its column in Switch by game, the
  TOURNAMENT key in the keymap picker, and the mode in game setups, status lines and What fired.
- **On connect** (`app/tournoff.mjs`): if the keyboard has the mode on, for everything or for some
  profiles, the program switches it off and says so once. Key code 0xF8 is cleared from every
  keymap layer. This matters because firmware 2.07 to 2.13 still obeys the stored setting, and
  nothing in the program could switch it off any more.
- **Game setups** no longer switch anything off except Quick Stop. If the profile still has
  SOCD, Multi-tap, Full press or macros that the game's rules forbid, the panel says which.
- Old backups, share codes and Switch by game rules still load; the Tournament part is skipped.

## Firmware source (not built into this release)

- The settings struct keeps its size and version. The two old bytes are reserved and set to 0 at
  start, so a keyboard that had the mode on comes up with it off after the update.
- Command 0xD5 stays as a stub that always answers "off", so older programs keep working.
- Key code 0xF8 is reserved and does nothing. Fn + T is free on the MAD68 HE Limited.
- INFO byte 22 still says 1 and byte 23 is always 0.
- Flash saved: about 1.1 to 1.3 KB on most boards, 536 bytes on the generic Soul AT32
  (99.97% to 99.36% full). RAM is unchanged.

## Checks

- Firmware: emulator checks for the MAD68 HE Limited and the ports, plus the host tests. New:
  `check_226_no_tournament_emu.py`.
- Program: all page tests with the pretend keyboard. New: `tournoff_ui.cjs` (mode on for all, on for
  one profile, firmware 2.07 and 2.09, and four cases where it was already off).
- The packed program was started and driven on Linux.
- Not run on Windows or on a real keyboard.
