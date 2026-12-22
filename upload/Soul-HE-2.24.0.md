# Soul HE 2.24.0: more keyboards, and the Wooting 80HE brought up to date

## What's changed

- **Wooting 80HE (case shut, beta):** new firmware with today's Soul (2.12) instead of the old 2.09.1 file, and four faults fixed (USB set-up, safety net, start-up wait, 8000 Hz report). The program now calls it a Wooting 80HE and never offers it the MAD68 file. Way back: unplug, hold Pause + Right arrow, plug in, let go, and Wootility puts Wooting's firmware back.
- **Open the case once (beta):** a new box under "Other keyboards and other ways in" for HPMicro boards (MelGeek MADE68 Pro / Air, Real67, WLMOUSE Ying75, Chilkey Slice75 HE) and Nuvoton M484 boards (IROK, E-YOOSO, AJAZZ AK820 MAX HE). The whole chip is saved first; a locked chip is refused.
- **Case shut, beta, first released here:** Wooting 60HE+, AULA MINI 60 HE PRO and MAX, W669 boards (AULA WIN 60/68 HE, Redragon K673 / K686 / K617 / K552-M), Luminkey Magger60 HE, Everglide AE64 Pro and SU75 Pro V1 (Soul is now built in, no file to find).
- **Settings for your keyboard (no flashing)** for about 700 RongYuan boards.
- **Every Hall effect keyboard listed:** 572 models from 148 brands with what each one needs (docs/COVERAGE.md). Boards that can't take Soul yet now say why, and nothing is sent to them.

Firmware: Soul 2.12, Soul AT32 1.14.0 (unchanged for MadLions and RongYuan boards).

Checked in emulators and with pretend keyboards. Not tested on a real keyboard yet, apart from the boards that already ran Soul before.

## Files

- `Soul-HE-2.24.0.exe` sha256: `c6c51ead69034cc9186030291ba2bb6a9d51db8c18660a3674b6061c0feeab46`
