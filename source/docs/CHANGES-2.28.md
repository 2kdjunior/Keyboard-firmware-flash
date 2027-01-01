# Soul HE 2.28.0: always reading, and a 16,000 Hz try-out (2026-12-24)

Abel asked for more than 8,000 reports a second, or for a keyboard that is "always reading",
so a movement is sensed the moment it happens. Soul AT32 1.17.0, both for the MAD Light 60 HE
build (`soul-at32-ml2`).

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Every number on this page comes from the emulator or a PC model.

## Always reading (on by default)

The scan reads all keys in 223 us. A key that moves, is pressed or was just let go is now read
again in between, after every address of the scan ("Live read" in `matrix.c`, `MATRIX_LIVE`).

| | 1.16.0 | 1.17.0 |
|---|---|---|
| One moving key is read every | 223 us | 45 us (about 22,000 times a second) |
| W, A, S and D moving, each | 223 us | 115 us |
| The other keys meanwhile | 223 us | about 410 us (up to 455) |
| Nothing pressed: readings a second, all keys | 273,000 | 273,000 |
| Finger starts moving to the PC knows, 150 mm/s | 5.97 ms | 5.45 ms |
| Let-go, the same speed | 14.21 ms | 13.94 ms |

- The finger times are 16 simulated strokes, paired, on Key Print settings. Presses gained 0.04
  to 1.1 ms, let-gos between 0.1 ms lost and 1.3 ms gained.
- The first touch is still found by the normal scan, so it can wait up to 223 us (about 410 us
  while other keys are moving).
- Every address keeps its full settle time, also after a live reading.
- Up to 6 keys at once. Settings > Keyboard speed has the switch and shows the live rate; SCAN
  0xDE op 22 (`PROTOCOL.md`).

## 16,000 Hz try-out (off by default)

One USB keyboard can be asked at most 8,000 times a second. With "16,000 Hz" picked under
Polling rate the keyboard shows up as two keyboards, each asked 8,000 times a second, with the
keys shared out between them (`soul_lanes.h`, command 0xBC). If the PC doesn't take the second
one, it goes back to 8,000 Hz.

- One key alone is **not** faster (94 to 93 us from reading to PC).
- The second of two keys within about 0.1 ms: 157 to 87 us.
- The two halves may come right after each other instead of evenly spread; the try-out button
  measures that on the real PC.
- Two changes less than 125 us apart may arrive in either order.
- In the emulator's 2 s try-out the second half came about 3% short (15,491 of 15,996 reports).
  Not explained.
- What anti-cheats make of a keyboard that shows up twice was not looked into.

## Fixed (old faults, found with the new test)

In a PC model with the sensor's noise (`sa_live_test.c`), wrong presses or let-gos in about
1,800 strokes went from 8 (Rapid Trigger 0.05 mm), 1 (defaults) and 6 (keen Rapid Trigger) to 0
in about 14,000 strokes together.

- A very shallow press, near the point where the key counts as up, could count twice.
- With Rapid Trigger, a key on its way up could press again from the sensor's noise.
- A sudden change of the lights could press a resting key. In 10 minutes with large light steps:
  82 to 216 wrong presses before, 0 now.

The first is in `core/soul_core.c` and the second partly in `matrix.c`, so other boards get them
with their next build.

## Looked at and not built

- **Firing ahead of the finger:** false presses went from 12 to 76 per 1,000 movements that stop
  short of the point.
- **More than two halves:** they come about 2 us apart in the same USB slot, so nothing arrives
  sooner.
- Games are the next limit: CS2 stamps a key with the picture that saw it, Valorant works in 128
  steps a second, Unreal games look once a picture. A 0.1 mm higher actuation point saves about
  1 ms, more than everything here.
- Left for later: reading in step with the PC's questions (about 25 us).

## What it costs

- The MAD Light image is 128,252 bytes of 129,024, RAM 97,936 of 98,272.
- While keys move, the others are read about half as often.

## What only the keyboard can confirm

- Settings > Keyboard speed: about 270,000 with nothing pressed; press Measure and type, and
  "Times a second a key you press is read" should be about 20,000 with one key.
- No wrong presses with it on. If there are any, turn "Always reading" off and compare.
- Whether the PC takes both halves of 16,000 Hz, and whether they come evenly.

## Not rebuilt

MAD68 HE Limited stays on 2.14. Keychron, NuPhy, Soul V1, Wooting, W669, N32H, CH32V, HPM and
M480 files are those of 2.27.0. The generic and RongYuan AT32 files are 1.17.0 with the fixes
above, without always reading and 16,000 Hz.
