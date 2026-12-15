# Firmware 2.07 (Soul HE 2.12.0)

What changed from 2.06, and why. Everything here was found by the six-part review of
2026-12-15 ("Soul firmware: what to fix and what to add") and checked in the emulator and
the core tests. None of it has run on a real keyboard yet (see `NOT-TESTED.md`).

The aim of this release: play on the lowest actuation point on every key without
misclicks, with every feature working together.

## Bugs fixed

| What went wrong in 2.06 | Fix |
|---|---|
| The bump guard switched itself on about 36 minutes after plug-in and stayed on for about 36 minutes (the microsecond clock wraps; an idle guard read as tripped). Every key then waited for its firm point, so the lowest point stopped working mid-game. | The guard only believes time left within one guard window and parks at "now" when idle. Core test runs past the wrap. |
| Full press (Dynamic Keystroke) turned Intent Trigger and Lowest point mode off on that key, so W with Sprint fired late and could chatter, and a deferred press could stay stuck. | Full press now only rests that key's Rapid Trigger; Intent Trigger / Lowest point still decide when it fires. A queued press is cancelled when the key is let go first. |
| Lowest point mode never saved with a finger resting on a key (the stroke never ended). | A stroke with no movement for 1 s ends and counts as rest (sets the top dead zone). |
| The Lowest point learner tightened a key 25 % per misclick but loosened it only 1/32 per clean press, so keys ratcheted stricter for good. | Even small steps both ways: two misclicks within the last 20 presses tighten one step, 8 clean presses in a row loosen one step, and every 64 presses it drifts a step back towards the defaults. Bounds: speed limit 4-12, firm point 0.4-0.8 mm. |
| Switching profile while holding a SOCD, Full press or plain key left keys stuck down. | Everything held is let go on a profile switch; Rapid Trigger comes back on. |
| SOCD "deeper key wins": both keys all the way down went to whichever key had the lower number. | A tie goes to the key pressed last. |
| Quick Stop and Multi-tap sent the wrong key with the WASD swap on. | They send what the key sends. |
| The top dead zone made a key look like it moved fast the moment it left the zone (a fake speed spike for Intent Trigger). | Intent Trigger measures speed from the raw distance. |
| Key Print learned "rest wobble" from real presses (it kept growing). | Wobble only counts in the first 50 ms of a stroke and up to 20 units. |
| The settings log clean-up erased 128 KB with the watchdog not fed (could reset the board). | The watchdog is stretched during the erase, and the clean-up waits for 2 s with no key moving (or USB suspend) when there's still room. |
| A power cut while saving could leave a half-written setting. | Data first, header last; migrations and factory reset are one transaction. |
| Sliders allowed Intent speed 1 (sensor noise alone fired 2,878 presses in 10 s in the emulator) and Intent point 1. | The firmware raises speed to at least 3 and the point to at least 4 (and 2 above the top dead zone); the app's sliders start there. |

## Feel

- Sensor smoothing keeps fractional bits (it used to drop up to 15 counts), filters once
  per new sensor reading instead of once per loop, follows big moves faster, and throws
  out single wild readings. About 0.5-0.7 ms less delay in the emulator.
- Rest level follows slow drift (warm-up) by 1 count per 100 ms, up to 10.
- The bottom of each key is learned as you play and saved after 30 s with no key moving
  (at most every 5 minutes). Before, it was learned and forgotten at every plug-in.
- Calibration starts from the real rest reading at plug-in, not a fixed guess.

## New: Tournament mode

One switch for the whole keyboard (Game keys tab, or a **TOURNAMENT** key on the keymap,
keycode 0xF8). While it is on every key sends only its own press and release:

- SOCD (Key Priority) pairs, Full press and macro keys act as plain keys
- Quick Stop and Multi-tap stop
- Rapid Trigger, Intent Trigger, Ultra Click and Lowest point mode stay on (each still
  only decides when that one key presses)

Switching lets go of every held key first. Your settings are kept and come back when you
turn it off. It is saved on the keyboard (settings version 3; 2.06 settings are kept on
update). Why: Counter-Strike 2 kicks for SOCD, Quick Stop and one-press-many-keys on
official servers (Valve, August 2024); VCT allows SOCD but bans macros and Full press. No
rule found names Intent Trigger or learned actuation.

## Checks

- `make -C core test`: 20,224 checks
- Emulator, real firmware file: `check_soul_emu.py`, `check_206_emu.py`, `check_mad68_emu.py`,
  `check_207_keys_emu.py` (17-22), `check_207_matrix_emu.py`, `check_207_store_emu.py`,
  `check_207_tournament_emu.py` (23-27)
- Soul AT32: `sa_host_test` 199, `check_vendor_emu.py` MadLions V2 42 / RongYuan 45
- Auto-build for other V1 boards: `check_autobuild_emu.py` (105C and a 66-key 1057)
- App: `protocol_vs_firmware.mjs` 43 against the real firmware, every page test

## Not done yet

- A/B settings sectors (two copies, so a cut during the 128 KB clean-up can never lose
  settings). The clean-up is now rare and protected, but not doubled.
- A live "which feature fired" view in the Live tab.
