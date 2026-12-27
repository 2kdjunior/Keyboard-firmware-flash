# Soul HE 3.1.1 / Soul AT32 1.18.1: keys that read as held after a start (2026-12-27)

The owner's Attack Shark X68 HE read every key about 2 mm down after each firmware load.

**Reproduced and fixed on the PC model only.** What moves the sensors on the real board is not proven. The lights
coming on after the start-up calibration is the likely one: the calibration runs with the lights dark. The fix does
not depend on the cause.

## What went wrong

The keyboard learns where each key rests in the first half second. After that, a movement all sensors share (supply,
lights) is measured from the keys that are at rest, and taken out of every reading (`MATRIX_COMMON_MODE`, 120 counts).

1. **A shift of more than 120 counts at once.** No key counted as at rest any more, so nothing measured the shift, and
   nothing ever took it out. 170 counts read as 1.99 mm on all 68 keys, for good.
2. **A key that looked pressed at the start** should have been put right after 3 seconds. The timer started again
   every 100 ms, so it never was.
3. **Slow creep.** Rest values and the shared movement moved apart by about half a count a minute with a noisy sensor,
   towards the same 120.

## What it does now (`source/fw/src/matrix.c`)

- **`matrix_common_lost`**: when more than half of the keys are not at rest, it checks if three quarters of them are off
  by the same amount. If that lasts 40 ms (`MATRIX_LOST_MS`), every rest value moves by that amount (`matrix_rebase`).
  A key that is really down stays down. Hands are not that even. A flat thing lying on the keyboard is not taken
  for it either, because it presses the keys all the way.
- **A lasting shared movement** of 48 counts or more goes into the rest values after a second. No key's travel changes,
  and there is always room for the next shift.
- **Sensors don't all move by the same amount.** What is left over goes at the next moment a key is still, or after
  25 s in one place, within 0.2 mm, less than half way down, and only in the minute after a shift.

Side effect: a key held steadily less than half way down for 25 s, in the minute after a shift, is let go.

## Which keyboards

Builds that take out the shared movement: Soul AT32 for RongYuan boards (Attack Shark, MonsGeek, Akko, ...), MadLions V2
(and the MAD Light 60 HE), the movable AT32F405 file and Soul Instant 68. The MAD68 HE Limited, the MadLions V1 boards
and the Keychron files are the same bytes as in 3.1.0. Other Soul AT32 files only get the new number.

## Checks

- `fw/keyboards/soul-at32/tests/sa_shift_run.sh` (new; `WIRING=ml2` for the MAD Light 60 HE): shifts of 40 to 250 counts up
  and down, at once and over 0.3 s, even and 25 % uneven, six kinds of settings; W held through one; two hands and a
  book on the keys; breathing lights; 40 minutes alone. 188 runs on each wiring, 0 with a fault. 3.1.0 on the X68 HE wiring: 105 with a fault.
- Presses against 3.1.0, same model and seeds: 7,248 presses, none wrong, 18.56 ms (3.1.0: 7,242, one wrong, 18.55 ms).

## Room

The MadLions V2 file has 80 bytes of flash left. `board`, `xinput` and `usbd_control` are now built small there, and so
are four functions in `soul.c` that never run while you play.
