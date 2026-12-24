Soul HE 2.28.0: always reading, and a 16,000 Hz try-out

## What's changed

**Firmware** (Soul AT32 1.17.0; one press from the bar at the top)

- **MAD Light 60 HE: always reading.** A key you move is now read about 22,000 times a second instead of 4,486, in between the reading of all the other keys. With W, A, S and D moving it is about 8,700 times a second each. In the simulated test at a fast finger speed, presses reached the PC about 0.5 ms sooner and let-gos about 0.3 ms sooner. It is on from the start; the switch is under Settings > Keyboard speed.
- **MAD Light 60 HE: 16,000 Hz to try out**, under Polling rate, off from the start. The keyboard shows up as two keyboards at 8,000 Hz each. One key alone doesn't get faster; the second of two keys pressed at almost the same moment does, by about 0.07 ms. Windows will list two keyboards, and anti-cheat programs' view of that was not looked into.
- **Fixed: wrong presses.** A very light press could count twice, a key on its way up could press again with Rapid Trigger, and a sudden change of the lights could press a resting key.

The MAD68 HE Limited firmware stays at 2.14.

These numbers come from an emulator, not from a real keyboard yet.

**Program**

- **Keyboard speed** shows how many times a second a key you press is read, and has the Always reading switch.
- **Polling rate** has 16,000 Hz for the MAD Light 60 HE, with a button that measures what your PC really does with it.

**First thing to check:** update the firmware and open Settings > Keyboard speed. It should show about 270,000. Then press Measure and type: a key you press should show about 20,000 times a second.

The packed program was started on Linux and its pages were tried with a pretend keyboard. Not tested on Windows or on a real keyboard yet.

## Files

- `Soul-HE-2.28.0.exe` sha256: `ef07080cf401cc54f539eb356f414f540eebbe5ac6c17639b738d128a3991b2f`
