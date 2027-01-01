# Soul HE (Windows program)

`Soul-HE-<version>.exe` is a single file: double-click it, nothing is installed.
The current release is **4.1.0**. The owner steps are in the [guide](../../guide/Soul-HE-guide.md).

When it opens it looks at the USB keyboards plugged in. For each one it says which way
fits: known, learn, open the case once, settings only, or can't. The list has 704 models
from 182 brands (`../docs/COVERAGE.md`).

- **Known**: Soul HE speaks this maker's updater. It saves the way back, then installs Soul.
  The MadLions MAD68 HE Limited is one of these (USB 373B:105C, updater 373B:2027). Its
  stock file is downloaded from MadLions' own update server into
  `Documents\Soul HE\stock-backup`.
- **In update mode**: the maker's updater is waiting. Install Soul, or a stock file.
- **Soul firmware is on it**: the settings pages open. **Put the stock firmware back**
  is on Settings, Firmware.
- **Learn / open once / settings only / can't**: the wizard says why, and what the owner
  must do. The full list and sources are in `../app/devices.mjs` and `../docs/OTHER-BRANDS.md`.

Installing is done by the program itself. For a known maker it switches the keyboard to
update mode, writes the file, checks the replies, and starts the new firmware. A file
for a different keyboard is refused before anything is written. If writing stops half way,
the keyboard stays in update mode and the program can install again (Soul or stock).
The stock firmware is kept first, or the program asks twice when there is no way back.

## Settings kept by itself, and new versions (3.0)

- `backups.js`: copies of the keyboard's settings in `Documents\Soul HE\backups`: on connecting, 12 s after your
  last change, and before an update, a restore, a factory reset or other firmware. For each keyboard the newest
  6 plain ones and the newest 6 "before" ones stay. The file name has a short number made from the chip ID, never the ID.
- `newver.js`: at most once a day asks GitHub which Soul HE is the latest. Nothing about you or the keyboard is
  sent. It only shows a line with a button to the release page. Off in Settings.

## Record my keyboard's own update (3.0)

For a keyboard whose update Soul HE does not know yet: the owner puts the maker's own
firmware on once, and the program writes down how (`app/recordui.mjs` is the card).

- **Maker's website** (`catcher.js`, `recpreload.js`, `recorder.js`, `record.js`): the page
  opens in a window of this program. Before its scripts run, the browser's WebHID, WebUSB
  and WebSerial functions get a listener (a Proxy of themselves; the page gets the same
  promises, errors and order). Every packet goes to `Documents\Soul HE\recordings`, over
  reloads and over the keyboard coming back as another USB device. Reports of keyboard,
  mouse and media-key parts are dropped in the page. Not seen: USB used from a web worker.
- **Windows program** (`usbrec.js`, `pcapfilter.js`): needs USBPcap, which the owner
  installs (github.com/desowin/usbpcap: driver GPL-2.0, USBPcapCMD BSD-2-Clause; not
  bundled). One Windows permission question starts it on every USB hub; Stop ends it. Only
  the keyboard and what showed up while recording is kept, without typing. The updater
  watcher (`updwatch.js`) runs along.

**Save a report** (Alt, Soul HE menu, or `soulDesktop.saveReport`) writes one text file with
the version, the devices seen and the program's log, without names, folders or serial
numbers (`logbook.js`).

The page may see any HID device that has a part of its maker's own (usage page FF00 and up),
not only the makers in `VENDORS`; `app/devices.mjs` decides what is shown.

## Build

A release: `../tools/package_all.sh` (add `--deps DIR` to check the firmware files too) does all of
this, runs the checks on the packed program, and writes the parts, the sha256 and the README row.
Step by step:

    npm ci
    node node_modules/electron/install.js  # only to run the checks; the .exe build gets its own
    ./build-web.sh                         # copies ../app into web/ and checks nothing is missing
    npx electron-builder --win portable --x64

On Linux this needs no wine (`signAndEditExecutable` is false; `set-icon.js` sets the icon):
about 5 minutes on 4 busy cores, 109 MB. Check the packed program before every release:

    E=$PWD/node_modules/electron/dist/electron
    APP=dist/win-unpacked/resources/app.asar ELECTRON=$E xvfb-run -a node tests/program_electron_check.js
    APP=dist/win-unpacked/resources/app.asar ELECTRON=$E xvfb-run -a node tests/tray_electron_check.js

The `.exe` is not code-signed, so Windows SmartScreen shows "Windows protected your PC" the
first time: **More info -> Run anyway**.

## Checked here (Linux container)

- `../app/tests/flasher_check.mjs`: the program's installer sends byte for byte the same
  packets as `tools/fwtool68.py` for the Soul file and the stock file, refuses damaged or
  wrong files, and a pretend updater ends up holding exactly the image.
- `../app/tests/install_ui.cjs`: the page with pretend USB devices: finds a stock MAD68 HE
  Limited (and ignores a mouse), installs through a pretend updater, ends with the Soul
  firmware connected and its settings shown.
- `install_ui.cjs` also reads a pretend stock keyboard's settings (per-key actuation and
  Rapid Trigger, dead zones, SOCD and Rappy Snappy, a remapped key), checks nothing was
  written to it, brings them across after the install, and undoes it.
- `../app/tests/auto_optimise_ui.cjs`: Key Print's Auto optimise against the pretend
  keyboard: refuses before a recording, then sets dead zones, Ultra Click and SOCD on the
  movement keys, lists what it changed, and Undo puts it all back.
- The packaged program starts (Electron 45, from its archive) and reads its bundled file.
- `tests/tray_check.js` (plain Node, stand-ins for Electron): with Switch by game on,
  closing the window hides it to the tray (Open Soul HE / Switch by game / Quit); Quit
  and Windows shutting down really quit; "Start with Windows (in the tray)" is a sign-in
  entry for the portable .exe with `--hidden`. `tests/tray_electron_check.js` runs the
  real Electron 45 on Linux under `xvfb-run`: `--hidden` shows no window and the page's
  timers keep running, a second copy only brings the first forward.

- `tests/record_electron_check.js` (inside Electron): a pretend maker's page and pretend
  WebHID / WebUSB / WebSerial: the page sees the same with and without the recorder, the
  recording has every call in order and byte for byte, also over a reload. `tests/record_usb_check.js`
  (plain Node): the USBPcap side with a pretend Windows. `tests/program_electron_check.js`:
  the whole program. `../app/tests/record_ui.cjs`: the card.

## Running in the tray (2.25)

While Switch by game is on, or Start with Windows is ticked, closing the window leaves the
program in the tray, so the keyboard keeps following the game in front. The window is
hidden, not closed: the keyboard link (WebHID) lives in the page, which already
reconnects after a replug or sleep. Quit it from the tray icon's menu. Only one copy runs;
opening it again shows the one in the tray.

## Not checked

The recorder has never run on Windows, with real USBPcap, or on a real keyboard. The MadLions stock download could not be tried
from here (their server is blocked), and the "Mad68" file name it asks for is a guess.
