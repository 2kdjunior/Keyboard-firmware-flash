# Less delay, on every keyboard (Soul HE 3.3.0: Soul 2.17, Soul AT32 1.20.0, 2026-12-28)

It holds everything of 3.2.0 (`CHANGES-3.2.0.md`): the repairs and the Blind test. New is the firmware, and what the
program says about it.

Asked for: as little delay as the firmware can give, and Always reading on every keyboard Soul runs on.

**Nothing here has run on a real keyboard.** Every number comes from a PC model of a finger and a noisy
sensor, or from the real firmware image in an emulator.

## In short

@@SHORT@@

**Always reading** is now on 413 of the 427 keyboards Soul can be installed on today. The list, and why 14 don't have
it: `ALWAYS-READING.md`.

## What changed in the firmware

1. **The key filter no longer trails behind.** It takes the sensor's noise out of each reading. Until now it
   stayed about 2 counts behind a moving finger: half a millisecond on a slow one. Now what it is behind by is
   added back. It never goes past where the key was just read. (`matrix_filter2.h`, `matrix.c`)
2. **Early presses decide sooner** (Intent Trigger, Ultra Click, Lowest point mode). Place and speed are followed on
   the readings themselves. A press well over your speed limit needs no extra wait. (`matrix_track.h`)
3. **Always reading on all other chips too:** MAD68 HE and the other MadLions V1 boards, Keychron and Lemokey, Wooting,
   NuPhy, W669, N32H, M480, CH32V, CH58x, HPM and the movable files for STM32F4, GD32F303 and N32G43x.
4. **The movable files read faster.** The reading now runs by itself, beside the program: with plain multiplexers one
   round over all keys takes 298 us in place of 611 (STM32F405) and 273 in place of 611 (GD32F303). NuPhy Air75 HE: 178 in place
   of 485. Any AT32F405 through recovery mode: 258 in place of 347. Counter chips: 4 % slower.
5. **Always reading is quicker on RongYuan boards with row power** (X68 HE). The keyboard measures by itself how
   early a pressed key can be read. That takes about a minute without typing. Until then it is as before.
6. **In step with the PC** (MAD Light 60 HE, RongYuan with plain rows, W669, 8,000 Hz). A key's last reading ends just before
   the PC asks. A change at any moment reaches the PC after about 90 us, in place of 108 (MAD Light) and 113 (RongYuan).
7. **Lights no longer hold keys up** (all Soul AT32). A picture of the lights could keep the MAD Light from
   looking at any key for 0.42 ms.
8. **Fewer presses you didn't mean with a very shallow point.** The first press at a point of up to 0.5 mm takes one count
   more (about 0.02 mm), unless the key comes down fast.

Settings and their layout are unchanged.

## Faults of 3.1.1 repaired here

| Audit | What it was | Now | Seen by |
|---|---|---|---|
| S1 | A key held still and not deep let go by itself after about 25 s, in the first minute after plugging in. The same with W held while the lights change, and with a key held while plugging in (after 3 s) | A key a finger pressed keeps its rest until it is let go. A key held at plug-in lets go after 25 s, not 3 | 14 of the first 17 holds let go, now 0 of 340 (`sa_steady_run.sh`) |
| S2 | When all sensors move at once (lights come on), very shallow keys flickered | No key is worked on until the readings have stood still for 3 rounds | X68 186 of 320 cases, now 10; MAD Light 228, now 9 (`sa_edges_run.sh`) |
| R2 | Not every board has the protection above | Said for each in the list below | |
| C1 | Cancel in Check my keys left the half learnt depths in the keyboard | The keyboard takes them back at once | `check_r9_capture_emu.py` |
| C3 | A knock while the keyboard starts made every key deaf to light presses until the next plug-in | The start is measured in four parts, and one that was far noisier is left out | 17 of 17 light presses missed, now 0 |
| F7 | In the BIOS and boot menu a very quick tap could get lost | Taps that are over go out first | `r9_tests.h`, 40,206 reports |

Found on the way and repaired too: a hand laid flat on most of the keys could leave keys pressed that nobody
touched, and a command's answer could hold leftovers of the command before it.

**Protection when all sensors move at once** needs lights or sensors that move together. MadLions V2 and RongYuan have
all of it. W669 and Soul Instant take the movement off, but their very shallow keys can still flicker in that moment
(W669: no room left). The other boards don't have it: MAD68, MadLions V1, Keychron, Wooting, NuPhy, N32H, M480, CH32V, CH58x, HPM and
the movable files. In 3.1.1 it was the same.

## Before and after

@@TABLE@@

Below 0: decided a little before the true point, because of noise. It does not look ahead.

Presses you didn't mean, a very shallow setup (point 0.19 mm, early point 0.09 mm), per 1,000 made-up brushes, dead stops, dragged
neighbours, shifting fingers and knocks (noise 0.8):

| | 3.1.1 | 3.3 |
|---|---|---|
| MAD Light 60 HE | 18.4 | 1.9 |
| MAD68 HE | 42.2 | 5.4 |
| Keychron Q1 HE | 35.8 | 11.0 |
| X68 HE | 5.1 | 2.5 |
| FUN60 | 6.9 | 1.9 |

## The program

- **8000 Hz in one press.** The MAD68 HE Limited and the other MadLions V1 boards start at 1000 Hz. The wait for the
  PC is then the largest part of the delay: about 0.4 ms on average and up to 1 ms, in place of about 0.06 and up to
  0.13. A bar on the Actuation page and a button in Settings, Keyboard speed switch it. "Don't ask again" is for good,
  and picking a rate by hand counts as an answer. Nothing is switched by itself. Every other keyboard that can do
  8000 Hz starts with it.
- **Always reading** shows wherever the keyboard says it has it. There is no list of keyboards in the program.
- **When it stopped by itself**, Keyboard speed says so in one line, and so does the saved report.
- **Blind test:** with this firmware the number of the profile no longer lights up during the test.
- **Cancel in Check my keys** now really stops it in the keyboard.

## Tried and dropped

| | Why |
|---|---|
| Firing ahead of the finger | false presses 12 -> 76 per 1,000 dead stops (2.28) |
| Two close readings right before the PC asks | fastest of all, but 32 wrong strokes in 10,800 instead of 0 |
| Replacing a report that already waits | could lose a press, for a gain only when two keys change within one poll |
| A lower noise floor for early presses | a trembling finger at the point: 4.7 changes a second |
| Early readings for the whole scan on the X68 | a mistake there would be a ghost press |
| 8000 Hz by itself on the MAD68 | not proven enough on the real board, and "never chosen" and "chose 1000" look the same |

## What got worse, or did not get better

- **A stroke in the very moment the lights change** waits for it: about 1 ms, about 5 on the X68. With lights that change all the
  time and a slow finger that is 0.1 to 0.3 ms on average with a very shallow setup.
- **Other keys** are read less often while one is held or moves: about 10 % while held, up to 41 % while one moves (MAD68).
- **CH32V and HPM, a press right at the speed limit** (150 mm/s, as it comes): 0.2 to 1.3 ms later. Faster ones are sooner.
- **CH58x and power row boards, very shallow setup:** up to a quarter more slow touches press.
- **Always reading switched off, Q1 HE:** 0.8 ms later at 200 mm/s, sooner at most other speeds.
- **X68 HE, Lowest point mode at 100 mm/s:** 0.25 to 0.9 ms later. 3.1.1 pressed before the finger was there.
- **A key held while you plug in** stays pressed for up to 25 s if you never let go. Let go and it is right.
- **NuPhy and N32H** can press by themselves while they warm up from cold, in the model. Less than before on the NuPhy.

## Known and left open

- Both hands on the keys while the lights change: a key pressed only lightly can stay held (2 of 260 made-up runs). Tap it once.
- After a light touch on most of the keys a few others can read 0.2 to 0.35 mm for up to a minute. They don't press at 1.0 mm.
- MAD Light: many keys held through a recalibration and then let go gave hundreds of presses for half a second in one
  of 230 random runs. The code is the same in 3.1.1.
- A key held through a recalibration can stay deaf for a while. As in 3.1.1.

## Checks

@@CHECKS@@

## What only the keyboard can confirm

- **All of the above.** First the real noise, real lights and real fingers.
- **MAD68 and V1:** Settings, Keyboard speed, Measure: "a key you press every 0.10 ms" or less, and no line that
  Always reading stopped. 8000 Hz: does it stay on, and do keys read 0 after the restart? Keep your hands off the
  keys while it restarts. It calibrates then.
- **X68 HE:** leave it alone for a minute. "All the numbers" should then say a pressed key is read after about 65 us.
- **MAD Light 60 HE and X68 HE:** hold W still for a minute right after plugging in. Lay both hands flat on the keys and
  lift them. Switch the lights on and off while you hold a key.
- **Any AT32F405 through recovery mode:** this file is now put together another way to make room. Try it on one keyboard
  before anyone else gets it.
- If a key presses by itself: turn **Always reading** off and compare.
