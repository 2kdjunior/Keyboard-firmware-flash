# Soul HE 2.17.0: your keyboard tunes itself while you play
Soul HE 2.17.0 for Windows: one .exe, nothing to install. It brings MAD68 HE Limited firmware 2.10, Soul V1 2.10 (the other MadLions V1 boards) and Soul AT32 1.11.0. **None of this has been tried on a real keyboard yet.**

## What's new for the MAD68 HE Limited
- **Tune it from the keyboard.** Lowest point mode already learns each key while you play. Now you can steer it with Fn keys, with Soul HE closed. The keys light up to show what changed.
- **8000 Hz, if you want it.** Keyboard page, Polling rate. If your PC or USB port can't keep up, the keyboard goes back to 1000 Hz by itself within 3 seconds. Your choice is kept, and the program tells you it fell back.
- **Lower points that stay clean.** Each key now measures its own noise and ignores it. On a quiet key you can go as low as 0.06 mm without ghost presses. A key held halfway no longer flips on and off, and a key bouncing back up no longer presses twice.
- **Fn, layer and profile keys never fire early.** A brush on Fn no longer opens the Fn layer.
- **"Check my keys" also finds keys that bottom out higher than expected,** so every key reads full at the bottom.
- **New cards:** "What fired and why" (each press in plain words, with a score for the session), "USB link" (is your port slowing the keyboard down?), "Tournament mode in this profile", and a Windows check (desktop program).
- **Faster:** the keyboard does about a fifth less work every scan.

## Attack Shark X68 HE and other RongYuan / MadLions V2 boards
Soul AT32 1.11.0 gives these boards everything above except the 8000 Hz switch (RongYuan boards already pick their fast port by themselves).
1. Update through Soul HE as before. Your wiring and settings stay.
2. Open the Key Print page. On the **Live learning from the keyboard** card press **Add the keyboard-only controls to my Fn layer**. The Fn keys below then work. It only uses empty Fn keys, tells you which ones it left alone, and has Undo.

Boards installed through recovery mode (case opened) get the fixes but not live learning. There is no room for it on that build.

## Fn key cheat sheet
| Keys | What it does |
|---|---|
| Fn+L | Tap: learning on or off. Hold 1 s: lock or unlock what it learned. While held, keys show how strict each one is (green loose, red strict). |
| Fn+[ | Every key a bit looser (fires earlier) |
| Fn+] | Every key a bit stricter (fewer misclicks). Keys 1 to 9 show the level, 5 is normal. |
| Fn+K | Tap, then press a key: it forgets what it learned. Hold 3 s: every key forgets. |
| Fn+J | Hold: each key shows its noise as a colour |
| Fn+Enter | "I pressed that and it didn't fire": that key gets a bit looser |
| Fn+Backspace | "That was a misclick": that key gets a bit stricter |
| Fn+T | Tournament mode (learning pauses) |

## Fixes
- A finger resting on the actuation point no longer makes the key chatter.
- W no longer keeps walking after a light hold in Lowest point mode.
- A key held while the PC resets USB is sent again.
- If the key scan ever stalls, it restarts itself and lets go of every key.
- Saving settings never pauses the keyboard mid-game.
- Changing the lights in the first second after plugging in could cause phantom holds. Fixed.
- Setting up a keyboard with the key finder could lose the settings reset. Fixed.
- A finger hovering over a key no longer moves that key's rest point.

## Not tried on a real keyboard yet
Everything is tested with pretend keyboards and the firmware in an emulator. 8000 Hz especially needs a real try: if the keyboard ever gets stuck, unplug it and plug it back in. Picking 1000 Hz turns it off for good. Details: `source/docs/CHANGES-2.10.md`. Research: https://claude.ai/artifact/XjJ2VXJnB9SB3Dsb1JBBef

## Files
- `Soul-HE-2.17.0.exe` sha256: `5dc13c604662afbbaac315036ac45959e82c7486f00e2c18040ef253c7995652`
- `firmware/Soul68HE-v2.10.bin` (MadLions web updater) sha256: `ee18185d0b0809f579ea1ddfbc11b7e13100812f0e6675d0f107b6c9c45b1c63`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
