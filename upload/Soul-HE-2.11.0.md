# Soul HE 2.11.0
Soul HE 2.11.0 for Windows: one .exe, nothing to install. Soul 68 HE firmware unchanged (2.06).

**New: Soul AT32 with no case opening.** For MadLions V2 boards (MAD68 HE V2, MAD60 HE V2, ...) and 34 RongYuan-made models whose stock firmware is on RongYuan's own server (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75, Hator, ...). **Not yet tried on a real keyboard.**

- **Through the maker's own updater**, the same way their firmware updates go on. The case stays shut.
- **Stock firmware first.** Install only unlocks after the keyboard's own firmware is saved (downloaded from MadLions or RongYuan, or chosen by hand). That is the way back.
- **One button back**: Put the stock firmware back, from the Soul card.
- **Safety net in Soul AT32**: if it is damaged, crashes, hangs or fails to start three times, the keyboard sends itself back to the maker's updater by itself.
- RongYuan models with no stock firmware on the server keep the recovery-mode route (2.10.0, open the case once), because there would be no way back otherwise. The card says which route your keyboard gets.
- MadLions V2: the stock firmware's settings are cleared, the same as any MadLions update. RongYuan: stock key maps reset; key calibration is never touched.

The guide's part 8 is now 8A (no case opening) and 8B (recovery mode), with new pictures, plus Discord post 14. How it works: `source/docs/CASE-FREE.md`.

sha256: `c712a0db1ff25e375ee2854a14bbeebdc0ed64029ae488d5c6f4e09ac5357f03`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
