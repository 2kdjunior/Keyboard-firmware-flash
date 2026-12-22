Soul HE 2.18.1: fixes the install that stopped at the erase step

## What's changed

- **Installing Soul AT32 on MadLions keyboards no longer stops at the erase step.** MadLions' updater answers only once it has erased the keyboard's old firmware. On the MAD Light 60 HE that takes about 2.01 seconds for Soul AT32 1.12.0, and Soul HE 2.18.0 gave up after 2 seconds. It now waits as long as the erase needs.
- If your keyboard is still in update mode from 2.18.0, leave it plugged in, open 2.18.1 and press **Install Soul AT32** again.
- Everything else is the same as 2.18.0, including the lights for the MAD Light 60 HE. When the keyboard is back, press **Turn on the lights** on the Home page.

The erase time comes from a real MAD Light 60 HE's updater logs. The fix is checked on a pretend updater that takes just as long. It has not been run on a real keyboard yet, and neither have the lights.

## Files

- `Soul-HE-2.18.1.exe` sha256: `f8126f85f012d4845fec693bbba0b4b13f16ff0bac2ba0ee080d801e1c6feaa7`
