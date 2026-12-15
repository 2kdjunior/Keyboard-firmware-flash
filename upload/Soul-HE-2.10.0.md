# Soul HE 2.10.0
Soul HE 2.10.0 for Windows: one .exe, nothing to install. Soul 68 HE firmware unchanged (2.06).

**New: Soul AT32 for keyboards with an Artery AT32F405 chip.** That covers most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay and VKMS boards (RongYuan's board), and the MadLions V2 boards. **Not yet tried on a real keyboard.**

- **Through the chip's own recovery mode.** Open the case once and hold the BOOT pad while plugging in. This mode is built into the chip, so nothing written can lock you out. Windows needs a driver for it once (one button in the program).
- **Save the whole chip first.** It is read twice and checked: firmware, settings and key calibration. A locked chip is refused and nothing changes. Soul only installs after a save.
- **The key finder.** Soul AT32 doesn't need to know the keyboard in advance. Pick the shape (60% to full size), keep your hands off for a minute, then press each key once. The keyboard restarts with every key working, and all of Soul's pages work on it.
- **One button back.** Use Restart in recovery mode, then Put the saved copy back.
- With Soul AT32 the keyboard works by cable only, with the lights off. Both come back with the saved copy.

The guide has a new part 8 with pictures. How it works: `source/docs/AT32-KEY-FINDER.md`.

sha256: `213a11684b0e97058d1366f231b48c726f68625913395898de7212160619e03c`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
