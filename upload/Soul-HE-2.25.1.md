Soul HE 2.25.1: fixes the program not finding any keyboard

## What's changed

- **Fixed: Soul HE 2.24.0 and 2.25.0 didn't find any keyboard.** One folder was missing from the packed program, so its page never started and it stayed on "Looking for keyboards…". Nothing was wrong with the keyboard or its firmware.
- The build now stops if a file is missing, and the packed program itself is started and checked before a release.

Everything new in 2.25.0 comes with it:

**Firmware** (2.13 for the MAD68 HE Limited, Soul AT32 1.15.0 for the MAD Light 60 HE and other AT32 boards; one press from the bar at the top)

- **Fixed: one press could type several times.** It happened when a key's actuation point was set shallower (nearer the top) than its Intent point. A resting finger could even keep typing.
- **MAD Light 60 HE scans almost twice as fast:** about 146,000 key readings a second, up from about 79,000 (worked out in an emulator, 133,000 to 171,000 depending on the chip).
- **Change your keys without the program open:** Fn + , fires sooner, Fn + . fires later, Fn + ; makes Rapid Trigger more sensitive, Fn + ' less. The number row shows the new value. If you already have your own Fn layer, press "Add the keyboard-only controls to my Fn layer" on Key Print > Lowest point mode.
- **Key Print measures better:** it no longer learns a hovering finger as the resting position, and no longer counts one direction change twice.
- The **USB link** card now shows the right speed on AT32 keyboards.
- A dozen smaller fixes to profiles, Grave Escape, Repeat, the Proof Recorder and saving.

**Program**

- **Switch by game keeps working with the window closed.** Soul HE stays by the clock, and can start with Windows.
- **Windows key lock**, by hand or for each game.
- **Back up the whole keyboard** in one file, or copy one profile onto another, with a preview and Undo.
- **Two jobs on one key:** tap for one key and hold for another, or tap to keep a key down.

The packed program was started on Linux and tried with a pretend keyboard. Not tested on Windows or on a real keyboard yet.

## Files

- `Soul-HE-2.25.1.exe` sha256: `17ce2d4c52adc84dd54331d4e2f1a9ced0a0424241d027237f1fc286cf1ba1e0`
