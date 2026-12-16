# Soul HE 2.15.0
Soul HE 2.15.0 for Windows: one .exe, nothing to install. **New: get a keyboard's stock firmware even when its maker doesn't post the file.** None of this has been tried on a real keyboard yet. The MAD68 HE Limited firmware is unchanged (2.09).

**Get any keyboard's firmware file** (Home, Other ways in):
- **Search this PC**: looks in Temp, Downloads, keyboard apps' folders and their download caches for a firmware image, and says whether it fits the keyboard plugged in. It never reads cookies, sign-ins, passwords or browser storage.
- **Find the firmware in the maker's updater**: drop the updater (.exe, zip, app.asar, HEX, UF2, DFU, RongYuan files...) and it finds the firmware inside.
- **Catch it while the updater runs**: keeps a copy of every firmware file the maker's update writes in the next 15 minutes.
- **Read a USB recording**: turns a USBPcap / Wireshark recording of the maker's update back into the firmware file.

**Soul AT32 1.6:** RongYuan boards now find the right USB port by themselves, including the high-speed port on 8 kHz boards (Soul reports at 8000 Hz there). The NuPhy Air75 HE uses the same port picking.

**Wooting 80HE 2.09.1:** Wooting's own open-source USB fixes for this chip.

Details: `source/docs/CHANGES-2.15.md` and `source/docs/GET-STOCK-FIRMWARE.md`.

sha256: `b7f8ea7683ff30358ca7b5f09d5c6961f6bd0b4626ebc6d1c8dc110f3c01dc9c`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
