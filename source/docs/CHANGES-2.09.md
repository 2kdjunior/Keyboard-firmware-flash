# Firmware 2.09 (Soul HE 2.13.1)

One fix, from Abel's report: "sometimes if I'm holding W it'll stop holding it down and
I have to press it again". Soul has run on three real keyboards: the MadLions MAD68 HE
Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). See
`NOT-TESTED.md`.

## Why a held key let go

- **Rapid Trigger lets go on any rise past its let-go distance, at any speed.** Auto
  optimise (Key Print) writes a let-go of 0.06-0.56 mm, the game setups 0.15-0.3 mm, the
  default is 0.17 mm. A finger holding W is never perfectly still: it floats up a little,
  presses harder and eases off, tenses when another key goes down. Any of that past the
  let-go distance let W go, and Rapid Trigger then waits for a push back down before it
  presses again. Shown in the emulator on 2.08: W held with 0.06 mm let go after a slow
  float of 7 units (about 0.1 mm).
- **Pressure at the bottom counted as lift.** Easing off a bottomed-out key reads as a
  small rise.
- **Lowest point mode, gentle holds:** with Rapid Trigger not Continuous (the default),
  a slow press fires at the learned firm point (0.4-0.8 mm) and was let go as soon as the
  key rose back over that point, though the key was still well past the lowest point.

## The fix: hold guard

Once a key has been down for 0.15 s (a hold, not a tap):

- it lets go on a **quick** rise (the spring pushing the key up, faster than 6 units/ms
  = about 0.09 mm/ms), or on a **slow rise of 0.25 mm**; a slow float or wobble smaller
  than that keeps it held;
- the bottom 0.15 mm counts as one point, so pressing harder and easing off at the
  bottom is not a lift;
- Rapid Trigger let-go distances over 0.25 mm work as before.

Taps (down under 0.15 s) are unchanged. In Lowest point mode a press stays a press until
the key is back near the top or lets go as above, whichever point it fired at.

Cost: a let-go after a hold comes about 0.5 ms later (at most about 1 ms from the very
bottom with a slow let-go), measured in the core and the emulator at the real scan rate.

Applies to Intent Trigger / Ultra Click / Lowest point keys and to plain Rapid Trigger
keys, on every Soul board (Soul 68 HE, Soul V1, Soul AT32 1.4). INFO byte 24 = 2 on 2.09.
No new commands; settings unchanged (v4).

## Checks

- core: `test_hold_guard` (float, wobble, quick eases, bottom, let-go time, taps) and the
  older Rapid Trigger tests updated to the new rule for holds.
- `check_209_hold_emu.py` on the real build: fails on 2.08, passes on 2.09.
- `check_soul_emu.py` test 10: a slow rise of a held key lets go after 16 units (0.25 mm).
