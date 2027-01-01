# Soul HE 2.27.0: key readings at 273,000 a second, and a cleaner filter (2026-12-22)

Abel asked for a higher report rate, more accurate readings and a scan rate of 256,000 key
readings a second or more. Firmware 2.14 for the MAD68 HE Limited, Soul AT32 1.16.0.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). Every number on this page comes from the emulator or the PC
model, unless it says otherwise. "Key readings a second" counts every real key once per scan
(61 keys on the MAD Light 60 HE).

## MAD Light 60 HE, before and after

| | 1.15.0 | 1.16.0 |
|---|---|---|
| One scan of all keys | 418 us | 223 us |
| Scans a second | 2,389 | 4,486 |
| Key readings a second | 146,000 | 273,000 |
| Finger starts moving to the PC knows, 80 mm/s | 15.9 ms | 11.9 ms |
| the same, 150 mm/s | 8.0 ms | 5.7 ms |
| the same, 250 mm/s | 4.9 ms | 3.7 ms |
| Let-go, the same three speeds | 28.8 / 16.4 / 10.9 ms | 26.2 / 14.1 / 8.4 ms |
| Where the keyboard thinks a moving key is, error (rms, normal press) | 0.195 mm | 0.021 mm |
| Shake of a resting key | about 0.011 mm | about 0.011 mm |

- The finger times are four simulated strokes at each speed on Key Print settings
  (`chain_emu.py --finger`). Most of each time is the finger travelling to the point where the
  key fires; the difference is what the firmware saves.
- The 1.15.0 column takes its code as written. Because of the clock fault below, a real 1.15.0
  keyboard probably scanned faster than that (about 350 us, 175,000 readings a second) with
  poorer samples. The gain in readings is then nearer 1.6 times than 1.9.
- Lights cost about 1%: one frame is 0.24 ms of chip time, 50 times a second. The scan goes on
  by itself meanwhile; only looking at the readings waits.

## What was built

1. **The scan runs by itself** (`SA_CHAIN`, soul_at32.c "The chain"; MAD Light 60 HE build only).
   A timer starts the sensor chip after each switch of the select pins, and the readings are
   stored without the processor. The maker's own firmware drives the same parts.
   If it doesn't start, or stops for 20 ms, it is started again; after three failures the old
   scan takes over until the next power-up. Every fault that could be modelled ends that way
   with working keys.
2. **Keys that aren't moving cost a tenth** (`MATRIX_QUIET_KEYS`; MAD Light 60 HE and the
   RongYuan build, X68 HE). A key whose reading stays within its own noise at rest skips the
   work that can't change anything. With the background statistics taken at the same scans, all
   28,044 presses and let-gos of a random play came out identical.
3. **Key filter 2** (`matrix_filter2.h`, `MATRIX_FILTER2`; the same two builds). The old filter
   smoothed at one strength, so a fast key was always about 1.8 ms behind. The new one follows
   position and speed, and is only strong when the key is slow. The constants are worked out
   for the scan time (223 us, and 1,200 us on the RongYuan build).
4. **A key change goes out in the middle of a scan** (`MATRIX_CHANGE_HOOK`, MAD Light 60 HE):
   the report no longer waits for the rest of the keys.
5. **Settle time 16 us instead of 20** on this board. The maker's firmware uses about 9 to 15 us
   (estimated from its code). Self-test and setting: SCAN 0xDE ops 20 and 21, not in the
   program yet.

## Fixed

- **The sensor chip's clock.** The divider was set before the chip's sensor part was reset, which
  very likely put it back to its start value: 108 MHz where 28 MHz is the limit, and a sample of
  0.26 us instead of 1.06 us. Set after the reset now. (`soul_at32_hw.c`. The same order is in
  `fw/src/hardware/at32f405xx/analog.c`, used by the he60 and NuPhy type boards: left alone
  here, needs its own test.)
- With the new filter, lights switching on could press a resting key for 3 ms. A resting key now
  needs two scans in the same direction before the filter speeds up.

## What it costs

- **Rapid Trigger at 0.1 mm is not more sensitive than before.** The sensor's own noise is the
  limit there, and more readings don't remove it. What improves is the delay.
- The MAD Light image is 128,848 bytes with 176 left, so the next feature there needs room made.
  (`rgb` in `_soul.size_opt` would free about 5.5 KB; what it does to the lights isn't measured.)
- The biggest error left is the travel curve: turning a sensor level into millimetres assumes one
  switch type and can be 0.3 to 0.8 mm out in the middle of the travel. It needs a switch choice
  or a guided check.

## Report rate

8000 Hz stays the most. The keys are read 4,486 times a second, so a faster rate would send
nothing new. The time from a reading to the PC fell from 0.31 to 0.12 ms on average.
On the MAD68 HE Limited, 8000 Hz has to be picked in Settings; it starts at 1000 Hz.

## MAD68 HE Limited (firmware 2.14)

Tournament mode is out of the firmware. The scan is as before: about 112,000 readings a second.
A build that reads with three sensor channels at once does 233,000 in the emulator
(`ADC_PARALLEL`, off): the stock firmware never uses the other two, so nothing proves they work
on this board. Turn it on only for a test build with the stock file at hand.

## Program

The USB link card on Settings is now **Keyboard speed**: key readings a second, time to read all
keys, how often the PC asks, and the time from a reading to the PC, all counted by the keyboard.

## What only the keyboard can confirm

- The self-running scan starts at all: Keyboard speed then shows about 270,000. If it shows about
  210,000 or less, the old scan has taken over (it is faster than in 1.15.0 too, from part 2).
- 16 us is enough for every key. If keys next to a held key move, it isn't (Ghost check shows it).
- The clock fault was read from the code and the chip's library, not measured.

## Not rebuilt

Keychron, NuPhy, Soul V1, Wooting, W669, N32H, CH32V, HPM and M480 files are those of 2.26.0.
