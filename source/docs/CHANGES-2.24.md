# Soul HE 2.24.0: more keyboards, and the Wooting 80HE brought up to date

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Every build in this release runs in an
emulator test and every install step runs against a pretend keyboard.

## Wooting 80HE (case shut, beta)

- New firmware for it: today's Soul (2.12, with live learning, the event log,
  Echo Guard and tournament profiles) instead of the old 2.09.1 file.
- Four real faults fixed after a second look against public 80HE work
  (openwoot, Wooting's own USB code): the USB set-up now leaves VBUS handling
  as Wooting's firmware does; the safety net's restart count is kept where the
  bootloader can't overwrite it; the start-up wait is shorter than the
  watchdog; the board now reports 8000 Hz properly.
- The program calls it "Wooting 80HE running the Soul firmware" (before, any
  Soul keyboard was called a MAD68 HE) and never offers it the MAD68 file.
- The Wooting card has a "Put it in Wooting's update mode" button.
- Way back to stock: unplug, hold Pause + Right arrow, plug in, let go.
  Wootility then puts Wooting's firmware back. docs/WOOTING.md has a short
  "First try on a real 80HE" list.

## Open the case once (beta)

New box under "Other keyboards and other ways in":
- HPMicro boards (MelGeek MADE68 Pro / Air, Real67, WLMOUSE Ying75, Chilkey
  Slice75 HE) through the chip's recovery mode. The whole chip is read twice
  and kept before anything is written; a locked chip is refused.
- Nuvoton M484 boards (Witmod: IROK, E-YOOSO, AJAZZ AK820 MAX HE) through a
  debug probe, or Nuvoton's own loader with the maker's stock file first.
- WCH CH32V boards, for owners who have a whole-chip copy of their own board.

## Researched this round (not offered)

- YiChip boards (about 63 RongYuan models): the boot checks nothing, but the
  chip's USB is not documented, so no port yet.
- Bytech boards (AULA HERO, Redragon K709, RK68 HE...): half the key wiring
  read from a public file; still one USB recording of the updater owed.
- Royal Kludge HE: goes through SparkLink's V1 loader, which this program
  already knows; one RK stock file owed.
- Big brands (SteelSeries, Corsair, Logitech, Razer, ASUS, Glorious): no route,
  each for a stated reason (signed, encrypted, locked or no port). Razer boards
  are still sent nothing.
- DrunkDeer (encrypted, or NXP LPC55), Pulsar, NuPhy newer boards, Keychron
  8K boards (most likely HPMicro, not Artery), MadLions 28E9 boards.
- CH585 high-speed USB driver for 8000 Hz on RongYuan "RY6609" boards.

## Every Hall effect keyboard

docs/COVERAGE.md lists 572 models from 148 brands and what each needs:
83 work with the case shut, 220 with the case opened once, 96 have a Soul
build that isn't offered yet, and 173 have no route (39 of those never can).

## Also first released here (rounds 3 and 4, docs/CHANGES-2.16.md)

Case shut, beta: Wooting 60HE+, AULA MINI 60 HE PRO (V1.53) and MAX (V1.52)
through Soul features added to AULA's firmware, W669 boards (AULA WIN 60/68 HE,
Redragon K673 / K686 / K617 / K552-M), Luminkey Magger60 HE, Everglide AE64 Pro
and SU75 Pro V1. Plus "Settings for your keyboard (no flashing)" for about 700
RongYuan boards.
