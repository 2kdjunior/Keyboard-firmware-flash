# Soul HE 2.15.0 (get the stock firmware, 2026-12-16)

Firmware for the MAD68 HE Limited and MadLions V1 boards is unchanged (2.09).
**None of this has run on a real keyboard yet.** Everything is tested with
pretend keyboards in the program and with the firmware in an emulator.

## Get any keyboard's firmware file (new)

Home, **Other ways in**, **Get any keyboard's firmware file**. Many makers
don't post their firmware. These are the ways to get a copy anyway. They all
read files only: nothing is unlocked, decrypted or sent to the keyboard. Full
guide: docs/GET-STOCK-FIRMWARE.md.

1. **Search this PC** (program only). Looks in Temp, Downloads, the folders
   of keyboard driver apps and their download caches for a firmware image,
   and says whether each one fits the keyboard plugged in. It never reads
   cookies, sign-ins, passwords or browser storage (one deny list,
   desktop/pcscan.js).
2. **Find the firmware in the maker's updater.** Drop the updater (.exe,
   zip, app.asar, HEX, UF2, DFU, RongYuan x1 and more) and the program finds
   the firmware images inside it. Same reader in tools/fw_extract.py.
3. **Catch it while the updater runs** (program only). Watches Temp,
   AppData and Downloads for 15 minutes while you run the maker's update and
   keeps a copy of every firmware file that appears
   (Documents\Soul HE\caught-firmware).
4. **Read a USB recording.** A USBPcap / Wireshark recording of the maker's
   update is turned back into the firmware file for MadLions, RongYuan,
   NuPhy, Wooting and chip ROM update modes (Bytech is a best guess).

When none of these can work, it says so plainly. For example, the Attack Shark
X68 HE has no copy on RongYuan's server, and an up-to-date board won't run an
update to catch.

## Soul AT32 files 1.6

- **RongYuan boards: both USB ports.** Some RongYuan boards wire USB-C to the
  chip's high-speed port, which is the one their 8 kHz models use. Soul-AT32-RY
  now picks the port at start-up from the saved wiring, then from which pair
  the PC pulls down. If the PC doesn't answer within 2 s, it tries the other
  port. The swap survives the maker's bootloader and doesn't count as a
  failed start. On the high-speed port Soul reports at 8000 Hz.
- NuPhy Air75 HE (2.09.1) uses the same port picking, kept across its
  bootloader.
- MadLions V2 (ML2) stays on its fixed port.

## Wooting 80HE 2.09.1: Wooting's own USB fixes

Fixes from Wooting's open TinyUSB fork for this chip's USB core (MIT,
WootingKb/tinyusb c66f00e3c5ed) are applied to the 80HE build only:

- a stuck receive after a short packet is cleared;
- control packets are armed before setup;
- bus reset is handled when it starts;
- wake-up or start-of-frame ends suspend;
- a bigger receive buffer (60 to 284 words).

Every other keyboard's build is byte-for-byte unchanged by this.

## Checks

Firmware: sa_host_test 334, sa_universal 638, finder 925, core 20,333,
vendor emulator ML2 49 and RY 82, NuPhy 78, 80HE 32, MAD68 2.07-2.09 suites.
App: fwextract 136, usbcap 88, pcscan 44, updwatch 46, protocol 54, and all
19 page tests (getstock 32, pcscan 39, fwextract 25, wooting 40, nuphy 39).

## 2.15.1: ask RongYuan's server anyway

The list of RongYuan models whose stock firmware is on RongYuan's server is a
snapshot. A model not on it (for example the Attack Shark X68 HE) now gets an
**Ask RongYuan's server anyway** button on its card. It only downloads, by the
model number the keyboard reports, and nothing is sent to the keyboard. If the
server has a copy, it is checked (RongYuan AT32F405 image), saved as that
model's way back, and Soul AT32 can go on with no case opening. If the server
has nothing, it says so and nothing changes. Page test: casefree_ui 74.

## 2.15.2: install with no way back (the owner's choice)

For a RongYuan Artery model with no stock copy anywhere (not on RongYuan's
server, no update file), the card now also offers **Install Soul AT32 with no
way back…**. Two plain warnings come first: the stock firmware is erased for
good, with wireless, the lights and the maker's app. Soul goes on through
RongYuan's own updater, which is never written, so the keyboard can always go
back to update mode and take Soul again, or a stock copy if one ever turns up.
The Soul card then shows no "put the stock firmware back" button, and in
update mode there is **Install Soul AT32 again**. Page test: casefree_ui 82.

From dot-agi/ry5088-flasher (re-read 2026-12-16): all three X68 HE models are
8 kHz designs (2270 x68rt004, 2472 x682, 2902 x68v2), so they use the chip's
high-speed USB port (2.15.0 picks it by itself). No pin profile for them is
published; the key finder learns the wiring.

## 2.15.3: finder report

The key finder panel has **Save a finder report**. For about a minute Soul
holds each free pin with its weak pull-up, then pull-down, and pulses it 12
times each way, reading the sensor inputs after each step (the finder's own
commands, weak pulls only, nothing written). The text file lists which pins
float, which are driven, every ADC input, and what each pin does to them, so a
board the finder can't learn (first case: Attack Shark X68 HE) can be worked
out and the finder taught. Page test: at32_ui 27.
