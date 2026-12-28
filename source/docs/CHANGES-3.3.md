# Less delay in Soul 2.16 and Soul AT32 1.19.0 (Soul HE 3.2.0, 2026-12-27)

The repairs of 3.2.0 are in `CHANGES-3.2.0.md`.

Asked for: as little delay as the firmware can give.

**Nothing here has run on a real keyboard.** Every number comes from a PC model of a finger and a noisy
sensor, or from the real firmware image in an emulator.

## In short

| Keyboard | Let-go, 3.1.1 -> 3.2 | Press again, 3.1.1 -> 3.2 |
|---|---|---|
| MAD Light 60 HE | 0.07 -> about 0 ms | 0.14 -> 0.03 ms |
| MAD68 HE Limited | 0.21 -> 0.02 ms | 0.52 -> 0.02 ms |
| Attack Shark X68 HE | 0.45 -> 0.17 ms | 0.91 -> 0.19 ms |
| Keychron Q1 HE | 0.33 -> 0.03 ms | 0.73 -> 0.02 ms |

Rapid Trigger 0.1 mm, a finger at 150 mm/s. It is the time from the moment the finger has really moved that far
to the moment the keyboard decides, on average. The wait for the PC is not in it.
**These were measured on an earlier joined version of the same day (9e845a2), and not again on the final one, which has more
guards against false presses. Expect them to be close, not exact.**

## What changed in the firmware

1. **The key filter no longer trails behind.** It takes the sensor's noise out of each reading. Until now it
   stayed about 2 counts behind a moving finger: half a millisecond on a slow one. Now what it is behind by is
   added back. It never goes past where the key was just read. (`matrix_filter2.h`, `matrix.c`)
2. **Early presses decide sooner** (Intent Trigger, Ultra Click, Lowest point mode) on keyboards that always
   read a pressed key. Place and speed are followed on the readings themselves. A press well over your speed
   limit needs no extra wait, one right at it half the old one. (`matrix_track.h`)
3. **Always reading on more keyboards:** the MAD68 HE Limited, the other MadLions V1 boards, and 32 Keychron and
   Lemokey boards. A pressed key is read again between the others. Not on the Q0, Q6 ISO and Q6 JIS.
4. **Always reading is quicker on RongYuan boards with row power** (X68 HE). The keyboard measures by itself how
   early a pressed key can be read. That takes about a minute without typing. Until then it is as before.
5. **In step with the PC** (MAD Light 60 HE, 8,000 Hz). A fast key's last reading ends just before the PC asks.
   A change at any moment reaches the PC after 89 instead of 108 us. (`SA_USB_LOCK`)
6. **Lights no longer hold keys up** (all Soul AT32). A picture of the lights could keep the MAD Light from
   looking at any key for 0.42 ms.
7. **Keychron and Lemokey:** the scan is a little shorter, and waits when the main program falls behind. Before,
   it could stay a whole scan (0.37 ms) behind.

Always reading checks itself. If its readings don't match the normal ones it stops until the keyboard is
plugged in again, and the keys are read the normal way. Settings and their layout are unchanged.

## Before and after

Rapid Trigger 0.1 mm, us after the finger is really there, mean at 50 / 150 / 350 mm/s, noise 1.5, 100 strokes:

| | | 3.1.1 | 3.2 |
|---|---|---|---|
| MAD Light 60 HE | let-go | 145 / 72 / 49 | -51 / -14 / 20 |
| | press again | 306 / 135 / 121 | 147 / 32 / 43 |
| MAD68 HE Limited | let-go | 355 / 214 / 224 | -105 / 17 / 13 |
| | press again | 588 / 515 / 542 | 26 / 19 / 41 |
| Attack Shark X68 HE | let-go | 415 / 448 / 749 | 120 / 169 / 326 |
| | press again | 1267 / 912 / 900 | 346 / 185 / 458 |
| Keychron Q1 HE | let-go | 447 / 330 / 326 | -7 / 26 / 100 |
| | press again | 814 / 733 / 770 | 42 / 23 / 147 |

Below 0: decided a little before the true point, because of noise. It does not look ahead.

First presses:

| | 3.1.1 | 3.2 |
|---|---|---|
| MAD Light, plain press at 1.0 mm | 526 / 224 / 113 | 411 / 76 / 53 |
| MAD Light, Intent Trigger as it comes | 408 / 651 / 1162 | not measured again (237 / 881 / 911 before the second wave) |
| MAD Light, Intent Trigger, 0.1 mm and a low speed limit | 2399 / 2054 / 1151 | not measured again (2220 / 1929 / 993 before the second wave) |
| MAD68, Intent Trigger as it comes | 270 / 824 / 1651 | not measured again (-55 / -60 / 517 before the second wave) |

The 150 mm/s press with Intent Trigger as it comes is **not** sooner on the MAD Light. Before, noise in the
speed fired many of those before the finger was fast enough.

Presses that were not meant (made-up brushes, dead stops, dragged neighbours, resting fingers, knocks), per 1,000,
MAD Light, Intent Trigger as it comes: 117 / 163 / 110 / 155 / 69 before, not measured again (34 / 57 / 32 / 46 / 26 before
the second wave). Most of the rest really are past the point and over the limit.

Wrong presses or let-gos of whole strokes on the final code: see the checks below.

## The program

- **8000 Hz in one press.** The MAD68 HE Limited and the other MadLions V1 boards start at 1000 Hz. The wait for the
  PC is then the largest part of the delay: about 0.4 ms on average and up to 1 ms, in place of about 0.06 and up to
  0.13. A bar on the Actuation page and a button in Settings, Keyboard speed switch it. "Don't ask again" is for good,
  and picking a rate by hand counts as an answer. Nothing is switched by itself. Every other keyboard that can do
  8000 Hz starts with it.
- **Always reading** shows wherever the keyboard says it has it (STATS [23] bit 2). There is no list of keyboards.
- **When it stopped by itself**, Keyboard speed says so in one line, and so does the saved report (STATS [39] = 3,
  or SCAN 22 [6] = 2 on RongYuan boards). A RongYuan board's own shorter wait is under "All the numbers".
- **Fingers or settings?** reckons an early press by the new rule if the keyboard runs 2.16 or newer and says it
  reads a pressed key at most 180 us apart. For all others the old 0.75 + 0.48 ms stays.

## Tried and dropped

| | Why |
|---|---|
| Firing ahead of the finger | false presses 12 -> 76 per 1,000 dead stops (2.28) |
| Two close readings right before the PC asks | fastest of all, but 32 wrong strokes in 10,800 instead of 0 |
| Replacing a report that already waits | could lose a press, for a gain only when two keys change within one poll |
| A lower noise floor for early presses | a trembling finger at the point: 4.7 changes a second |
| Early readings for the whole scan on the X68 | a mistake there would be a ghost press |
| Always reading on the N32H build | every other key 38 % later |
| 8000 Hz by itself on the MAD68 | not proven enough on the real board, and "never chosen" and "chose 1000" look the same |

## What got worse, or did not get better

- **X68 HE:** a finger that trembles right on the point changes the key more often: 0.50 -> 0.72 a second at 1.0 mm, 0.38 -> 0.65
  with Rapid Trigger 0.1 mm. Not with Intent Trigger as it comes. (Before the last guards.)
- **Other keys** are read less often while one moves: up to 41 % on the MAD68, with no later press in the model.
- **Sensors twice as noisy** as measured ones: 5 extra presses in 51,500 very quick taps at 0.05 mm, 0 before.
- **Lowest point mode:** a learned 0.10 mm point drifts to about 0.33 mm after some hundred presses. Older than 3.2,
  and not fixed.
- Boards without always reading get the filter, but not the quicker early press.

## Checks

@@CHECKS@@

## What only the keyboard can confirm

- **All of the above.** First the real noise, real lights and real fingers.
- **MAD68 and V1:** Settings, Keyboard speed, Measure: "a key you press every 0.10 ms" or less, and no line that
  Always reading stopped. 8000 Hz: does it stay on, and do keys read 0 after the restart? Keep your hands off the
  keys while it restarts. It calibrates then.
- **X68 HE:** leave it alone for a minute. "All the numbers" should then say a pressed key is read after about 65 us.
- **Keychron:** the shorter edges on the real shift register. The check at every start decides.
- If a key presses by itself: turn **Always reading** off and compare.
